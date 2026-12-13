/**
 * Graph Canonicalization Workflow
 *
 * Handles concept resolution with AI arbitration and human-in-the-loop
 * for ambiguous cases.
 *
 * Uses the ConceptResolver module for:
 * 1. Candidate search (Qdrant + Neo4j)
 * 2. Reranking (Cohere)
 * 3. AI arbitration (LLM)
 */

import { createRequire } from "node:module";
import { runDecision } from "@my-second-brain/app";
import type { ConfidenceLevel } from "@my-second-brain/domain";
import { isErr } from "@my-second-brain/shared";
import {
	type ConceptInput,
	DEFAULT_THRESHOLDS,
	type ResolutionResult,
	createConceptResolver,
} from "../../concept-resolver/index.ts";
import { getWorkflowDeps } from "../../context.ts";
import type { WorkflowDeps } from "../../deps.ts";
import { createConceptResolverDeps } from "../../deps.ts";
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

/** Threshold for automatic merge (high confidence) */
const AUTO_MERGE_THRESHOLD = DEFAULT_THRESHOLDS.autoMerge;

/** Threshold for automatic creation (low similarity) */
const AUTO_CREATE_THRESHOLD = DEFAULT_THRESHOLDS.definitelyDifferent;

/** Maximum candidates to consider for merging */
const MAX_MERGE_CANDIDATES = 5;

/** Timeout for human review (7 days) */
const HUMAN_REVIEW_TIMEOUT = "7d";

// =============================================================================
// Canonicalization Needed Handler
// =============================================================================

/**
 * Handle concept canonicalization request
 *
 * Triggered when a new concept needs to be resolved against existing concepts.
 * Uses AI arbitration for clear cases, requests human review for ambiguous ones.
 */
function createGraphCanonicalizationHandler() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "graph-canonicalization-handler",
				name: "Graph Canonicalization Handler",
				concurrency: { limit: 5 },
				retries: 2,
				triggers: { event: "pkm/canonicalization.needed" },
			},
			async ({ event, step }) => {
				const { conceptId, conceptName, matchCandidates, metadata } = event.data;

				logger.info("Processing concept canonicalization", {
					conceptId,
					conceptName,
					candidateCount: matchCandidates.length,
					correlationId: metadata.correlationId,
				});

				// Step 1: Check if there are any match candidates
				if (matchCandidates.length === 0) {
					// No matches - auto-create as new concept
					await step.run("auto-create-concept", async () => {
						const resolveMetadata = createEventMetadata("workflow", metadata.correlationId);

						await inngest.send({
							name: "pkm/canonicalization.resolved",
							data: {
								conceptId,
								action: "created",
								confidence: "high" satisfies ConfidenceLevel,
								resolvedBy: "ai",
								rationale: "No similar concepts found in the knowledge graph.",
								metadata: resolveMetadata,
							},
						});
					});

					logger.info("Concept auto-created (no matches)", { conceptId, conceptName });

					return {
						status: "auto_created",
						conceptId,
						reason: "no_matches",
					};
				}

				// Step 2: Check for high-confidence matches (auto-merge)
				const topMatch = matchCandidates[0];
				if (topMatch && topMatch.similarityScore >= AUTO_MERGE_THRESHOLD) {
					await step.run("auto-merge-concept", async () => {
						const resolveMetadata = createEventMetadata("workflow", metadata.correlationId);

						await inngest.send({
							name: "pkm/canonicalization.resolved",
							data: {
								conceptId,
								action: "merged",
								mergedIntoId: topMatch.conceptId,
								confidence: "high" satisfies ConfidenceLevel,
								resolvedBy: "ai",
								rationale: `High similarity (${(topMatch.similarityScore * 100).toFixed(1)}%) to existing concept "${topMatch.conceptName}".`,
								metadata: resolveMetadata,
							},
						});
					});

					logger.info("Concept auto-merged (high confidence)", {
						conceptId,
						conceptName,
						mergedInto: topMatch.conceptId,
						similarity: topMatch.similarityScore,
					});

					return {
						status: "auto_merged",
						conceptId,
						mergedIntoId: topMatch.conceptId,
						similarity: topMatch.similarityScore,
					};
				}

				// Step 3: Check for low-confidence matches (auto-create)
				const highestSimilarity = topMatch?.similarityScore ?? 0;
				if (highestSimilarity < AUTO_CREATE_THRESHOLD) {
					await step.run("auto-create-distinct", async () => {
						const resolveMetadata = createEventMetadata("workflow", metadata.correlationId);

						await inngest.send({
							name: "pkm/canonicalization.resolved",
							data: {
								conceptId,
								action: "created",
								confidence: "medium" satisfies ConfidenceLevel,
								resolvedBy: "ai",
								rationale: `Low similarity to existing concepts (max ${(highestSimilarity * 100).toFixed(1)}%). Creating as distinct concept.`,
								metadata: resolveMetadata,
							},
						});
					});

					logger.info("Concept auto-created (low similarity)", {
						conceptId,
						conceptName,
						highestSimilarity,
					});

					return {
						status: "auto_created",
						conceptId,
						reason: "low_similarity",
						highestSimilarity,
					};
				}

				// Step 4: Ambiguous case - use AI arbitration
				const aiDecision = await step.run("ai-arbitration", async () => {
					return performAIArbitration(conceptName, matchCandidates, getWorkflowDeps(), {
						correlationId: metadata.correlationId,
					});
				});

				// Step 5: Handle AI decision
				if (aiDecision.action === "merged" || aiDecision.action === "created") {
					// AI made a confident decision
					await step.run("apply-ai-decision", async () => {
						const resolveMetadata = createEventMetadata("workflow", metadata.correlationId);

						await inngest.send({
							name: "pkm/canonicalization.resolved",
							data: {
								conceptId,
								action: aiDecision.action,
								...(aiDecision.action === "merged" &&
									aiDecision.suggestedMergeId !== undefined && {
										mergedIntoId: aiDecision.suggestedMergeId,
									}),
								confidence: aiDecision.confidence,
								resolvedBy: "ai",
								rationale: aiDecision.rationale,
								metadata: resolveMetadata,
							},
						});
					});

					return {
						status: "ai_resolved",
						conceptId,
						action: aiDecision.action,
						confidence: aiDecision.confidence,
					};
				}

				// Step 6: Defer conservatively by keeping a distinct concept.
				await step.run("deferred-auto-create", async () => {
					const resolveMetadata = createEventMetadata("workflow", metadata.correlationId);

					await inngest.send({
						name: "pkm/canonicalization.resolved",
						data: {
							conceptId,
							action: "created",
							confidence: "low" satisfies ConfidenceLevel,
							resolvedBy: "ai",
							rationale: `${aiDecision.rationale} Created as a distinct concept to avoid an unsafe merge.`,
							metadata: resolveMetadata,
						},
					});
				});

				logger.info("Concept auto-created after deferred AI decision", {
					conceptId,
					conceptName,
					candidateCount: matchCandidates.length,
				});

				return {
					status: "deferred_created",
					conceptId,
					matchCandidates: matchCandidates.length,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const graphCanonicalizationHandler = createGraphCanonicalizationHandler();

// =============================================================================
// Human Review Follow-up
// =============================================================================

/**
 * Handle human review request with follow-up
 *
 * Waits for human decision and applies the resolution.
 * Times out after 7 days if no response.
 */
function createHumanReviewFollowup() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "human-review-followup",
				name: "Human Review Follow-up",
				concurrency: { limit: 10 },
				retries: 1,
				triggers: { event: "pkm/human_review.requested" },
			},
			async ({ event, step }) => {
				const { conceptId, conceptName, matchCandidates, notifyUserId, metadata } = event.data;

				logger.info("Starting human review follow-up", {
					conceptId,
					conceptName,
					notifyUserId,
					correlationId: metadata.correlationId,
				});

				// Step 1: Send notification to user
				await step.run("send-review-notification", async () => {
					// TODO: Send Telegram message with review options
					const message = formatReviewMessage(conceptName, matchCandidates);
					logger.info("Review notification sent", {
						conceptId,
						message: message.substring(0, 100),
					});
					return { sent: true };
				});

				// Step 2: Wait for human decision (or timeout)
				const humanDecision = await step.waitForEvent("wait-for-human-decision", {
					event: "pkm/canonicalization.resolved",
					timeout: HUMAN_REVIEW_TIMEOUT,
					match: "data.conceptId",
				});

				if (!humanDecision) {
					// Timeout - auto-create as new concept
					logger.warn("Human review timed out", { conceptId, conceptName });

					await step.run("timeout-auto-create", async () => {
						const resolveMetadata = createEventMetadata("workflow", metadata.correlationId);

						await inngest.send({
							name: "pkm/canonicalization.resolved",
							data: {
								conceptId,
								action: "created",
								confidence: "low" satisfies ConfidenceLevel,
								resolvedBy: "ai",
								rationale: "Human review timed out. Created as new concept.",
								metadata: resolveMetadata,
							},
						});
					});

					return {
						status: "timeout_created",
						conceptId,
					};
				}

				// Step 3: Log the human decision
				logger.info("Human review completed", {
					conceptId,
					action: humanDecision.data["action"],
					resolvedBy: humanDecision.data["resolvedBy"],
				});

				return {
					status: "human_resolved",
					conceptId,
					action: humanDecision.data["action"],
					mergedIntoId: humanDecision.data["mergedIntoId"],
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const humanReviewFollowup = createHumanReviewFollowup();

// =============================================================================
// AI Arbitration Handler
// =============================================================================

/**
 * Perform AI arbitration for concept matching using ConceptResolver
 *
 * Uses the full concept resolver pipeline:
 * 1. Vector + Graph search for candidates
 * 2. Cohere reranking
 * 3. LLM arbitration
 */
export async function performAIArbitrationWithResolver(
	concept: ConceptInput,
	deps: WorkflowDeps,
): Promise<{
	action: "merged" | "created" | "pending_review";
	confidence: ConfidenceLevel;
	rationale: string;
	suggestedMergeId?: string;
	resolution?: ResolutionResult;
}> {
	const resolverDeps = createConceptResolverDeps(deps);
	const resolver = createConceptResolver(resolverDeps);

	const result = await resolver.resolve(concept);

	if (!result.ok) {
		// On error, fall back to human review
		return {
			action: "pending_review",
			confidence: "low",
			rationale: `Resolution failed: ${result.error.message}. Human review required.`,
		};
	}

	const resolution = result.value;

	return {
		action: resolution.action,
		confidence: resolution.confidence,
		rationale: resolution.rationale,
		resolution,
		...(resolution.mergedIntoId !== undefined && {
			suggestedMergeId: resolution.mergedIntoId,
		}),
	};
}

/**
 * Legacy AI arbitration function (without full resolver pipeline)
 *
 * Used when match candidates are already provided in the event.
 * Falls back to simple threshold-based decisions.
 */
export async function performAIArbitration(
	conceptName: string,
	matchCandidates: readonly {
		readonly conceptId: string;
		readonly conceptName: string;
		readonly similarityScore: number;
	}[],
	deps: WorkflowDeps,
	context: { readonly correlationId?: string } = {},
): Promise<{
	action: "merged" | "created" | "pending_review";
	confidence: ConfidenceLevel;
	rationale: string;
	suggestedMergeId?: string;
}> {
	const topMatch = matchCandidates[0];

	if (!topMatch) {
		return {
			action: "created",
			confidence: "high",
			rationale: "No match candidates provided.",
		};
	}

	// Use configured thresholds
	if (topMatch.similarityScore >= AUTO_MERGE_THRESHOLD) {
		return {
			action: "merged",
			confidence: "high",
			rationale: `High confidence match with "${topMatch.conceptName}" (${(topMatch.similarityScore * 100).toFixed(1)}%).`,
			suggestedMergeId: topMatch.conceptId,
		};
	}

	if (topMatch.similarityScore >= 0.7) {
		return {
			action: "merged",
			confidence: "medium",
			rationale: `Moderate confidence match with "${topMatch.conceptName}" (${(topMatch.similarityScore * 100).toFixed(1)}%).`,
			suggestedMergeId: topMatch.conceptId,
		};
	}

	if (topMatch.similarityScore < AUTO_CREATE_THRESHOLD) {
		return {
			action: "created",
			confidence: "medium",
			rationale: `Low similarity to existing concepts (max ${(topMatch.similarityScore * 100).toFixed(1)}%). Creating as distinct concept.`,
		};
	}

	const decision = await runDecision(
		{
			decisionType: "concept_canonicalization",
			...(context.correlationId !== undefined && { correlationId: context.correlationId }),
			input: {
				conceptLabel: conceptName,
				evidenceSnippets: [],
				candidateConcepts: matchCandidates.slice(0, MAX_MERGE_CANDIDATES).map((candidate) => ({
					id: candidate.conceptId,
					label: candidate.conceptName,
					summary: `Similarity score ${(candidate.similarityScore * 100).toFixed(1)}%.`,
				})),
			},
		},
		{
			llmClient: deps.llmClient,
			decisionRecordRepo: deps.decisionRecordRepo,
			aiModelSettingsRepo: deps.aiModelSettingsRepo,
		},
	);

	if (isErr(decision)) {
		return {
			action: "created",
			confidence: "low",
			rationale: `Decision Service failed closed: ${decision.error.message}. Created as a distinct concept to avoid unsafe merge.`,
		};
	}

	const output = decision.value.output;
	if (output.action === "merge" || output.action === "alias") {
		return {
			action: "merged",
			confidence: toConfidenceLevel(output.confidence),
			rationale: output.rationale,
			...(output.targetConceptId.length > 0 && {
				suggestedMergeId: output.targetConceptId,
			}),
		};
	}

	if (output.action === "defer") {
		return {
			action: "pending_review",
			confidence: "low",
			rationale: output.rationale,
			...(output.targetConceptId.length > 0 && {
				suggestedMergeId: output.targetConceptId,
			}),
		};
	}

	return {
		action: "created",
		confidence: toConfidenceLevel(output.confidence),
		rationale: output.rationale,
		...(output.targetConceptId.length > 0 && {
			suggestedMergeId: output.targetConceptId,
		}),
	};
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Format review message for Telegram
 */
function formatReviewMessage(
	conceptName: string,
	matchCandidates: readonly {
		readonly conceptId: string;
		readonly conceptName: string;
		readonly similarityScore: number;
	}[],
): string {
	const lines = [
		"🔗 <b>Concept Resolution Required</b>",
		"",
		`New concept: <b>${escapeHtml(conceptName)}</b>`,
		"",
		"Similar existing concepts:",
	];

	matchCandidates.forEach((candidate, i) => {
		const similarity = (candidate.similarityScore * 100).toFixed(1);
		lines.push(`${i + 1}. ${escapeHtml(candidate.conceptName)} (${similarity}%)`);
	});

	lines.push("");
	lines.push(`Use /resolve ${conceptName} to merge or create.`);

	return lines.join("\n");
}

function toConfidenceLevel(confidence: number): ConfidenceLevel {
	if (confidence >= 0.8) return "high";
	if (confidence >= 0.55) return "medium";
	return "low";
}

/**
 * Escape HTML characters for Telegram
 */
function escapeHtml(text: string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
