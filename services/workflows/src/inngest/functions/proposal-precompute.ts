/**
 * Proposal Precompute Workflow
 *
 * Background job that generates highlight proposals for documents.
 * Triggered by document ingestion or manual request.
 */

import { createRequire } from "node:module";
import { proposeHighlights } from "@my-second-brain/app";
import { isErr, ok, recordMetric, withOperationAsync } from "@my-second-brain/shared";
import { NonRetriableError, RetryAfterError } from "inngest";
import { getWorkflowDeps } from "../../context.ts";
import { type WorkflowDeps, createDistillDeps, createRunLoggerFromDeps } from "../../deps.ts";
import type { InngestClient } from "../client.ts";
import { createEventMetadata } from "../events.ts";
import { inngestLogger as logger } from "../logger.ts";

const require = createRequire(import.meta.url);

function getInngest(): InngestClient {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

// =============================================================================
// Constants
// =============================================================================

/** Maximum concurrent proposal generation jobs */
const MAX_CONCURRENT_PROPOSALS = 3;

/** Delay between batch processing to avoid rate limits */
const BATCH_DELAY_MS = 2000;

// =============================================================================
// Proposal Generation Function
// =============================================================================

/**
 * Generate proposals for a document
 *
 * Triggered by "pkm/proposal.requested" event.
 * Uses LLM to generate highlight candidates.
 */
function createProposalPrecompute() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "proposal-precompute",
				name: "Precompute Proposals",
				concurrency: { limit: MAX_CONCURRENT_PROPOSALS },
				retries: 2,
				triggers: { event: "pkm/proposal.requested" },
			},
			async ({ event, step }) => {
				const { documentId, force, metadata } = event.data;

				logger.info("Starting proposal generation", {
					documentId,
					force,
					correlationId: metadata.correlationId,
				});

				const eligible = await step.run("check-curation-eligibility", async () =>
					prepareDocumentForProposal(documentId, getWorkflowDeps()),
				);
				if (!eligible) {
					return { status: "skipped", reason: "imported_highlights_already_curated" };
				}

				// Step 1: Check if proposal already exists (unless force=true)
				const existingProposal = await step.run("check-existing-proposal", async () => {
					if (force) {
						return null;
					}

					const deps = getWorkflowDeps();
					const proposalResult = await deps.proposalRepo.findByDocumentId(documentId);
					if (isErr(proposalResult) || proposalResult.value === null) {
						return null;
					}

					const proposal = proposalResult.value;
					// Skip only if the proposal is not yet expired
					if (proposal.expiresAt !== undefined && proposal.expiresAt <= new Date()) {
						return null;
					}

					return proposal.id;
				});

				if (existingProposal) {
					logger.info("Proposal already exists, skipping", {
						documentId,
						proposalId: existingProposal,
					});

					return {
						status: "skipped",
						reason: "proposal_exists",
						proposalId: existingProposal,
					};
				}

				// Step 2: Generate proposals via LLM
				const result = await step.run("generate-proposals", async () => {
					return executeProposalGenerationWithDeps(
						{
							documentId,
							triggeredBy: "workflow",
							...(metadata.correlationId !== undefined && {
								correlationId: metadata.correlationId,
							}),
						},
						getWorkflowDeps(),
					);
				});

				if (result.error) {
					logger.error("Proposal generation failed", {
						documentId,
						error: result.error,
					});

					throw toProposalWorkflowError(result);
				}

				// Step 3: Emit completion event
				await step.run("emit-completion-event", async () => {
					if (result.proposalId === null) {
						return;
					}

					const completionMetadata = createEventMetadata("workflow", metadata.correlationId);

					await inngest.send({
						name: "pkm/proposals.generated",
						data: {
							documentId,
							proposalId: result.proposalId,
							candidateCount: result.candidateCount,
							modelId: result.modelId,
							promptVersion: "distiller_v1",
							metadata: completionMetadata,
						},
					});
				});

				logger.info("Proposal generation completed", {
					documentId,
					proposalId: result.proposalId,
					candidateCount: result.candidateCount,
					validCandidates: result.validCandidates,
					invalidCandidates: result.invalidCandidates,
				});

				return {
					status: "completed",
					proposalId: result.proposalId,
					candidateCount: result.candidateCount,
					validCandidates: result.validCandidates,
					invalidCandidates: result.invalidCandidates,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const proposalPrecompute = createProposalPrecompute();

// =============================================================================
// Batch Proposal Processing
// =============================================================================

/**
 * Process proposals for multiple documents on ingestion
 *
 * Triggered when sync completes with new documents.
 * Staggers proposal generation to avoid rate limits.
 */
function createProposalBatchProcessor() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "proposal-batch-processor",
				name: "Batch Proposal Processor",
				concurrency: { limit: 1 },
				retries: 1,
				triggers: { event: "pkm/sync.completed" },
			},
			async ({ event, step }) => {
				const { insertedIds, metadata } = event.data;

				if (insertedIds.length === 0) {
					logger.info("No new documents to process");
					return { status: "skipped", reason: "no_new_documents" };
				}

				logger.info("Starting batch proposal processing", {
					documentCount: insertedIds.length,
					correlationId: metadata.correlationId,
				});

				// Process in batches to avoid overwhelming the LLM
				const batchSize = MAX_CONCURRENT_PROPOSALS;
				let processed = 0;

				for (let i = 0; i < insertedIds.length; i += batchSize) {
					const batch = insertedIds.slice(i, i + batchSize);

					// Trigger proposal generation for each document in the batch
					await step.run(`trigger-batch-${i}`, async () => {
						const batchMetadata = createEventMetadata("workflow", metadata.correlationId);

						const events = batch.map((documentId: string) => ({
							name: "pkm/proposal.requested" as const,
							data: {
								documentId,
								force: false,
								metadata: batchMetadata,
							},
						}));

						await inngest.send(events);

						return { triggered: events.length };
					});

					processed += batch.length;

					// Delay between batches (except for the last batch)
					if (i + batchSize < insertedIds.length) {
						await step.sleep(`delay-after-batch-${i}`, `${BATCH_DELAY_MS}ms`);
					}
				}

				logger.info("Batch proposal processing completed", {
					processed,
					correlationId: metadata.correlationId,
				});

				return {
					status: "completed",
					processed,
					batches: Math.ceil(insertedIds.length / batchSize),
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const proposalBatchProcessor = createProposalBatchProcessor();

// =============================================================================
// Generate Proposals with Dependencies (for testing and integration)
// =============================================================================

/**
 * Proposal generation result type
 */
export interface ProposalGenerationResult {
	readonly proposalId: string | null;
	readonly candidateCount: number;
	readonly modelId: string;
	readonly validCandidates: number;
	readonly invalidCandidates: number;
	readonly error: string | null;
	readonly errorCode: string | null;
	readonly retryAfterMs: number | null;
	readonly runId: string | null;
	readonly durationMs: number | null;
}

export async function prepareDocumentForProposal(
	documentId: string,
	deps: Pick<WorkflowDeps, "documentRepo">,
): Promise<boolean> {
	const document = await deps.documentRepo.findById(documentId);
	if (isErr(document)) throw new Error(document.error.message);
	if (document.value === null) throw new NonRetriableError(`Document not found: ${documentId}`);
	if (document.value.modalityMetadata?.["sourceCoverage"] !== "highlights_only") return true;

	const updated = await deps.documentRepo.updateStatus(documentId, "skipped");
	if (isErr(updated)) throw new Error(updated.error.message);
	return false;
}

export function toProposalWorkflowError(result: ProposalGenerationResult): Error {
	const message = result.error ?? "Proposal generation failed";
	if (result.errorCode === "LLM_RATE_LIMIT") {
		return new RetryAfterError(message, result.retryAfterMs ?? 10_000);
	}
	if (
		result.errorCode === "DOCUMENT_NOT_FOUND" ||
		result.errorCode === "DISTILL_VALIDATION_ERROR"
	) {
		return new NonRetriableError(message);
	}
	return new Error(message);
}

/**
 * Execute proposal generation with injected dependencies
 *
 * This is the actual generation logic that uses the app use case.
 * Called by the Inngest functions with real dependencies.
 * Automatically logs the run to the database.
 */
export async function executeProposalGenerationWithDeps(
	input: {
		documentId: string;
		triggeredBy?: string;
		correlationId?: string;
	},
	deps: WorkflowDeps,
): Promise<ProposalGenerationResult> {
	return withOperationAsync(
		{
			operation: "proposal-precompute",
			module: "workflows",
			documentId: input.documentId,
			attributes: {
				triggeredBy: input.triggeredBy ?? "unknown",
			},
		},
		async () => {
			const runLogger = createRunLoggerFromDeps(deps);
			const distillDeps = createDistillDeps(deps);

			// Use run logging to track the proposal generation
			const { result, runId, durationMs } = await runLogger.withRunLogging(
				{
					workflowName: "proposal-precompute",
					workflowVersion: "1.0.0",
					triggeredBy: input.triggeredBy ?? "unknown",
					documentId: input.documentId,
					input: {
						documentId: input.documentId,
						correlationId: input.correlationId,
					},
					totalSteps: 2, // generate → validate
				},
				async (ctx) => {
					// Step 1: Generate proposals via LLM
					await ctx.updateProgress(1, 2);
					const proposeResult = await proposeHighlights(input.documentId, distillDeps);

					if (isErr(proposeResult)) {
						return proposeResult;
					}

					// Step 2: Format results
					await ctx.updateProgress(2, 2);

					return ok({
						proposalId: proposeResult.value.proposalId,
						candidateCount: proposeResult.value.candidates.length,
						modelId: proposeResult.value.modelId,
						validCandidates: proposeResult.value.validCandidates,
						invalidCandidates: proposeResult.value.invalidCandidates,
					});
				},
			);

			if (isErr(result)) {
				recordMetric("error", 1, {
					operation: "proposal-precompute",
					module: "workflows",
					error_type: "proposal_failed",
				});
				return {
					proposalId: null,
					candidateCount: 0,
					modelId: "",
					validCandidates: 0,
					invalidCandidates: 0,
					error: result.error.message,
					errorCode: result.error.code,
					retryAfterMs: "retryAfterMs" in result.error ? (result.error.retryAfterMs ?? null) : null,
					runId,
					durationMs,
				};
			}

			// Record success metrics
			recordMetric("operation", result.value.candidateCount, {
				operation: "proposal-precompute",
				module: "workflows",
				metric: "candidates_generated",
			});
			recordMetric("operation", result.value.validCandidates, {
				operation: "proposal-precompute",
				module: "workflows",
				metric: "candidates_valid",
			});

			return {
				...result.value,
				error: null,
				errorCode: null,
				retryAfterMs: null,
				runId,
				durationMs,
			};
		},
	);
}
