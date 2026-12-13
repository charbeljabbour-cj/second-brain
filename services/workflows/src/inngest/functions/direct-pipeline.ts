/**
 * Direct Document Pipeline
 *
 * Runs the no-review path for manual/automatic Reader tag ingestion:
 * proposal generation -> auto-approval -> Readwise highlight creation ->
 * curated highlight indexing -> synthesis extraction -> Topic Page generation.
 */

import {
	type ApprovalInput,
	type ClaimWithEvidence,
	READER_INGESTION_TAGS,
	type SynthesisInsightWithEvidence,
	type TopicResolution,
	extractClaimsForDocument,
	extractSynthesisInsightsForDocument,
	generateTopicPage,
	getImportedUserHighlights,
	listGapQueueItems,
	processApprovals,
	resolveGapQueueItem,
	resolveTopicLabels,
	syncCommittedHighlightsToGraph,
	syncGapQueueForSourceProfile,
	syncSynthesisToGraph,
	upsertSourceProfileForDocument,
} from "@my-second-brain/app";
import { isErr } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import { type WorkflowDeps, createDistillDeps, createTopicPageGenerationDeps } from "../../deps.ts";
import { inngest } from "../client.ts";
import {
	type EventMetadata,
	type SourceReadyForSynthesisData,
	createEventMetadata,
} from "../events.ts";
import { inngestLogger as logger } from "../logger.ts";
import { toReaderWorkflowError } from "../reader-workflow-error.ts";
import { executeCommitWithDeps } from "./autopublish.ts";
import { executeProposalGenerationWithDeps } from "./proposal-precompute.ts";

const DIRECT_PIPELINE_MAX_TOPIC_PAGES = 8;
const DIRECT_PIPELINE_COMPLETED_GAP_TYPES = new Set([
	"fetch_reader_html",
	"rerun_graph_extraction",
	"rerun_topic_synthesis",
]);
const RAW_INDEX_COMPLETED_GAP_TYPES = new Set([
	"fetch_reader_html",
	"rerun_enrichment",
	"rerun_embeddings",
]);
const READER_FINAL_TAGS = new Set<string>([
	READER_INGESTION_TAGS.done,
	READER_INGESTION_TAGS.manualDone,
]);
const READER_SYSTEM_TAGS = new Set<string>(Object.values(READER_INGESTION_TAGS));

export interface DirectPipelineInput {
	readonly documentId: string;
	readonly force?: boolean;
	readonly correlationId?: string;
	readonly readerFinalTag?: string;
}

export interface KnowledgeAssemblyInput extends DirectPipelineInput {
	readonly sourceMaterialKind?: SourceReadyForSynthesisData["sourceMaterialKind"];
	readonly modality?: SourceReadyForSynthesisData["modality"];
}

export interface DirectPipelineResult {
	readonly documentId: string;
	readonly proposalId: string | null;
	readonly autoApproved: number;
	readonly highlightsCreated: number;
	readonly userHighlightsImported: number;
	readonly highlightStatus: "created" | "no_candidates" | "proposal_failed" | "commit_failed";
	readonly highlightError: string | null;
	readonly rawIndexRequested: boolean;
	readonly curatedIndexRequested: boolean;
	readonly claimsCreated: number;
	readonly evidenceCreated: number;
	readonly insightsCreated: number;
	readonly topicPagesCreated: number;
	readonly topicPagesQueued: number;
	readonly graphNodesUpserted: number;
	readonly graphEdgesUpserted: number;
	readonly gapsResolved: readonly string[];
}

interface TopicPageGenerationSummary {
	readonly created: number;
	readonly queued: number;
}

interface TopicPageContinuationEvent {
	readonly name: "pkm/topic_page.generate_requested";
	readonly data: {
		readonly topicId: string;
		readonly sourceDocumentId: string;
		readonly refreshReason: string;
		readonly triggeredBy: string;
		readonly metadata: EventMetadata;
	};
}

type TopicPageContinuationSender = (
	events: readonly TopicPageContinuationEvent[],
) => Promise<unknown>;

interface OptionalHighlightStageResult {
	readonly proposalId: string | null;
	readonly autoApproved: number;
	readonly highlightsCreated: number;
	readonly status: DirectPipelineResult["highlightStatus"];
	readonly error: string | null;
}

export const directDocumentPipeline = inngest.createFunction(
	{
		id: "direct-document-pipeline",
		name: "Direct Document Pipeline",
		concurrency: { limit: 2 },
		retries: 2,
		triggers: { event: "pkm/direct_pipeline.requested" },
	},
	async ({ event, step }) => {
		const { documentId, force, metadata, readerFinalTag } = event.data;

		logger.info("Starting direct document pipeline", {
			documentId,
			force,
			correlationId: metadata.correlationId,
		});

		await step.run("request-raw-index", async () => {
			await inngest.send({
				name: "pkm/index.requested",
				data: {
					documentId,
					scope: "raw",
					force: true,
					...(readerFinalTag !== undefined && { readerFinalTag }),
					metadata: createEventMetadata("workflow", metadata.correlationId),
				},
			});
		});

		const result = await step.run("run-direct-pipeline", async () =>
			executeTrackedKnowledgeAssemblyWithDeps(
				{
					documentId,
					force,
					correlationId: metadata.correlationId,
					...(readerFinalTag !== undefined && { readerFinalTag }),
				},
				getWorkflowDeps(),
			),
		);

		if (result.curatedIndexRequested) {
			await step.run("request-curated-index", async () => {
				await inngest.send({
					name: "pkm/index.requested",
					data: {
						documentId,
						scope: "curated",
						force: true,
						...(readerFinalTag !== undefined && { readerFinalTag }),
						metadata: createEventMetadata("workflow", metadata.correlationId),
					},
				});
			});
		} else if (readerFinalTag !== undefined) {
			await step.run("finalize-reader-tag", async () =>
				finalizeReaderIngestionTag(documentId, readerFinalTag, getWorkflowDeps()),
			);
		}

		logger.info("Direct document pipeline completed", {
			...result,
			correlationId: metadata.correlationId,
		});

		return {
			status: "completed",
			correlationId: metadata.correlationId,
			...result,
		};
	},
);

export const knowledgeAssemblyPipeline = inngest.createFunction(
	{
		id: "knowledge-assembly-pipeline",
		name: "Knowledge Assembly Pipeline",
		concurrency: { limit: 2 },
		retries: 2,
		triggers: { event: "pkm/source.ready_for_synthesis" },
	},
	async ({ event, step }) => {
		const { documentId, sourceMaterialKind, modality, force, metadata, readerFinalTag } =
			event.data;

		logger.info("Starting Knowledge Assembly pipeline", {
			documentId,
			sourceMaterialKind,
			modality,
			force,
			correlationId: metadata.correlationId,
		});

		if (shouldRequestCanonicalRawIndex(modality)) {
			await step.run("request-raw-index", async () => {
				await inngest.send({
					name: "pkm/index.requested",
					data: {
						documentId,
						scope: "raw",
						force: force ?? true,
						...(readerFinalTag !== undefined && { readerFinalTag }),
						metadata: createEventMetadata("workflow", metadata.correlationId),
					},
				});
			});
		}

		const result = await step.run("run-knowledge-assembly", async () =>
			executeTrackedKnowledgeAssemblyWithDeps(
				{
					documentId,
					sourceMaterialKind,
					modality,
					force,
					correlationId: metadata.correlationId,
					...(readerFinalTag !== undefined && { readerFinalTag }),
				},
				getWorkflowDeps(),
			),
		);

		if (result.curatedIndexRequested) {
			await step.run("request-curated-index", async () => {
				await inngest.send({
					name: "pkm/index.requested",
					data: {
						documentId,
						scope: "curated",
						force: true,
						...(readerFinalTag !== undefined && { readerFinalTag }),
						metadata: createEventMetadata("workflow", metadata.correlationId),
					},
				});
			});
		} else if (readerFinalTag !== undefined) {
			await step.run("finalize-reader-tag", async () =>
				finalizeReaderIngestionTag(documentId, readerFinalTag, getWorkflowDeps()),
			);
		}

		logger.info("Knowledge Assembly pipeline completed", {
			...result,
			sourceMaterialKind,
			modality,
			correlationId: metadata.correlationId,
		});

		return {
			status: "completed",
			correlationId: metadata.correlationId,
			sourceMaterialKind,
			modality,
			...result,
		};
	},
);

export const bridgeAudioCompletionToKnowledgeAssembly = createSourceReadyBridge({
	id: "audio-completion-to-knowledge-assembly",
	name: "Audio Completion to Knowledge Assembly",
	eventName: "pkm/audio.process_completed",
	sourceMaterialKind: "transcript",
	modality: "audio",
});

export const bridgeVideoCompletionToKnowledgeAssembly = createSourceReadyBridge({
	id: "video-completion-to-knowledge-assembly",
	name: "Video Completion to Knowledge Assembly",
	eventName: "pkm/video.process_completed",
	sourceMaterialKind: "transcript",
	modality: "video",
});

export const bridgeDocumentCompletionToKnowledgeAssembly = createSourceReadyBridge({
	id: "document-completion-to-knowledge-assembly",
	name: "Document Completion to Knowledge Assembly",
	eventName: "pkm/document.process_completed",
	sourceMaterialKind: "parsed_document",
	modality: "document",
	resolveModality: (data) => (data["canonicalTextIndex"] === true ? "text" : "document"),
});

export const bridgeImageCompletionToKnowledgeAssembly = createSourceReadyBridge({
	id: "image-completion-to-knowledge-assembly",
	name: "Image Completion to Knowledge Assembly",
	eventName: "pkm/image.process_completed",
	sourceMaterialKind: "vision_description",
	modality: "image",
});

export const bridgeEmbeddedImagesCompletionToKnowledgeAssembly = createSourceReadyBridge({
	id: "embedded-images-completion-to-knowledge-assembly",
	name: "Embedded Images Completion to Knowledge Assembly",
	eventName: "pkm/embedded_images.process_completed",
	sourceMaterialKind: "vision_description",
	modality: "image",
});

export const resolveIndexCompletedGaps = inngest.createFunction(
	{
		id: "resolve-index-completed-gaps",
		name: "Resolve Index Completed Gaps",
		concurrency: { limit: 5 },
		retries: 2,
		triggers: { event: "pkm/index.completed" },
	},
	async ({ event, step }) => {
		const { documentId, scope, chunkCount, metadata } = event.data;
		if (scope !== "raw" || chunkCount <= 0) {
			return { status: "skipped", reason: "not_raw_index_completion", documentId, scope };
		}

		const resolved = await step.run("resolve-raw-index-gaps", async () =>
			resolveOpenGapsForDocument(
				documentId,
				RAW_INDEX_COMPLETED_GAP_TYPES,
				"Raw document indexing completed.",
				getWorkflowDeps(),
			),
		);

		logger.info("Resolved raw index completion gaps", {
			documentId,
			resolved,
			correlationId: metadata.correlationId,
		});

		return { status: "completed", documentId, resolved };
	},
);

export const finalizeReaderTagAfterCuratedIndex = inngest.createFunction(
	{
		id: "finalize-reader-tag-after-curated-index",
		name: "Finalize Reader Tag After Curated Index",
		concurrency: { limit: 5 },
		retries: 2,
		triggers: { event: "pkm/index.completed" },
	},
	async ({ event, step }) => {
		const { documentId, scope, readerFinalTag, metadata } = event.data;
		if (scope !== "curated" || readerFinalTag === undefined) {
			return {
				status: "skipped",
				reason: "not_curated_reader_ingestion",
				documentId,
				scope,
			};
		}

		const result = await step.run("finalize-reader-tag", async () =>
			finalizeReaderIngestionTag(documentId, readerFinalTag, getWorkflowDeps()),
		);

		logger.info("Finalized Reader tag after curated indexing", {
			...result,
			correlationId: metadata.correlationId,
		});

		return result;
	},
);

export async function executeDirectPipelineWithDeps(
	input: DirectPipelineInput,
	deps: WorkflowDeps,
): Promise<DirectPipelineResult> {
	return executeKnowledgeAssemblyWithDeps(input, deps);
}

/**
 * Owns the persisted processing lifecycle for Knowledge Assembly.
 * Callers get one retriable interface instead of coordinating status writes.
 */
export async function executeTrackedKnowledgeAssemblyWithDeps(
	input: KnowledgeAssemblyInput,
	deps: WorkflowDeps,
	options: { readonly sendTopicPageContinuationEvents?: TopicPageContinuationSender } = {},
): Promise<DirectPipelineResult> {
	const started = await deps.documentRepo.updateProcessingStatus(input.documentId, "processing");
	if (isErr(started)) {
		throw new Error(`Failed to mark ${input.documentId} as processing: ${started.error.message}`);
	}

	try {
		const result = await executeKnowledgeAssemblyWithDeps(input, deps, options);
		const completed = await deps.documentRepo.updateProcessingStatus(input.documentId, "completed");
		if (isErr(completed)) {
			throw new Error(
				`Failed to mark ${input.documentId} as processing-complete: ${completed.error.message}`,
			);
		}
		return result;
	} catch (cause) {
		const message = cause instanceof Error ? cause.message : String(cause);
		const failed = await deps.documentRepo.updateProcessingStatus(
			input.documentId,
			"failed",
			message,
		);
		if (isErr(failed)) {
			throw new Error(
				`Processing failed for ${input.documentId}: ${message}; status update also failed: ${failed.error.message}`,
				{ cause },
			);
		}
		throw cause;
	}
}

export async function finalizeReaderIngestionTag(
	documentId: string,
	readerFinalTag: string,
	deps: Pick<WorkflowDeps, "readerClient" | "documentRepo">,
): Promise<{
	readonly status: "finalized" | "skipped";
	readonly reason?: string;
	readonly documentId: string;
	readonly readerFinalTag: string;
}> {
	if (!READER_FINAL_TAGS.has(readerFinalTag)) {
		return {
			status: "skipped",
			reason: "invalid_final_tag",
			documentId,
			readerFinalTag,
		};
	}

	const readerDoc = await deps.readerClient.getDocument(documentId);
	if (isErr(readerDoc)) throw toReaderWorkflowError(readerDoc.error);
	if (readerDoc.value === null) {
		return {
			status: "skipped",
			reason: "reader_document_missing",
			documentId,
			readerFinalTag,
		};
	}

	const currentTags = new Set(Object.keys(readerDoc.value.tags));
	if (
		currentTags.has(READER_INGESTION_TAGS.remove) ||
		currentTags.has(READER_INGESTION_TAGS.removed)
	) {
		return {
			status: "skipped",
			reason: "remove_tag_present",
			documentId,
			readerFinalTag,
		};
	}

	const tags = [
		...Object.keys(readerDoc.value.tags).filter((tag) => !READER_SYSTEM_TAGS.has(tag)),
		readerFinalTag,
	];
	const updatedReaderDoc = await deps.readerClient.updateDocument(documentId, { tags });
	if (isErr(updatedReaderDoc)) throw toReaderWorkflowError(updatedReaderDoc.error);

	const updateLocal = await deps.documentRepo.update(documentId, {
		tags: updatedReaderDoc.value.tags,
	});
	if (isErr(updateLocal)) throw new Error(updateLocal.error.message);

	return {
		status: "finalized",
		documentId,
		readerFinalTag,
	};
}

export async function executeKnowledgeAssemblyWithDeps(
	input: KnowledgeAssemblyInput,
	deps: WorkflowDeps,
	options: { readonly sendTopicPageContinuationEvents?: TopicPageContinuationSender } = {},
): Promise<DirectPipelineResult> {
	await ensureSourceProfile(input, deps);
	const highlightStage = await runOptionalHighlightStage(input, deps);
	const extraction = await runSynthesisExtraction(input.documentId, deps);
	const importedHighlightSync = await syncImportedHighlightsKnowledgeGraph(input.documentId, deps);
	const synthesisGraphSync = await syncSynthesisKnowledgeGraph(input.documentId, extraction, deps);
	const topicPageGeneration = await generateTopicPages(
		extraction.topicResolutions,
		deps,
		input.documentId,
		input.correlationId,
		options.sendTopicPageContinuationEvents ?? sendTopicPageContinuationEvents,
	);
	const gapsResolved = await resolveSourceReadyGaps(input.documentId, deps);

	return {
		documentId: input.documentId,
		proposalId: highlightStage.proposalId,
		autoApproved: highlightStage.autoApproved,
		highlightsCreated: highlightStage.highlightsCreated,
		userHighlightsImported: importedHighlightSync.highlightsImported,
		highlightStatus: highlightStage.status,
		highlightError: highlightStage.error,
		rawIndexRequested: shouldRequestCanonicalRawIndex(input.modality),
		curatedIndexRequested:
			highlightStage.highlightsCreated > 0 || importedHighlightSync.highlightsImported > 0,
		claimsCreated: extraction.claimsCreated,
		evidenceCreated: extraction.evidenceCreated,
		insightsCreated: extraction.insightsCreated,
		topicPagesCreated: topicPageGeneration.created,
		topicPagesQueued: topicPageGeneration.queued,
		graphNodesUpserted: importedHighlightSync.nodesUpserted + synthesisGraphSync.nodesUpserted,
		graphEdgesUpserted: importedHighlightSync.edgesUpserted + synthesisGraphSync.edgesUpserted,
		gapsResolved,
	};
}

function shouldRequestCanonicalRawIndex(modality: KnowledgeAssemblyInput["modality"]): boolean {
	return modality === undefined || modality === "text" || modality === "audio";
}

async function syncImportedHighlightsKnowledgeGraph(
	documentId: string,
	deps: WorkflowDeps,
): Promise<{
	readonly highlightsImported: number;
	readonly nodesUpserted: number;
	readonly edgesUpserted: number;
}> {
	if (
		typeof deps.graphStore.createNodes !== "function" ||
		typeof deps.graphStore.createEdges !== "function"
	) {
		return { highlightsImported: 0, nodesUpserted: 0, edgesUpserted: 0 };
	}

	const document = await deps.documentRepo.findById(documentId);
	if (isErr(document)) {
		throw new Error(
			`Failed to load imported highlights for ${documentId}: ${document.error.message}`,
		);
	}
	if (document.value === null) {
		return { highlightsImported: 0, nodesUpserted: 0, edgesUpserted: 0 };
	}

	const imported = getImportedUserHighlights(document.value);
	if (imported.length === 0) {
		return { highlightsImported: 0, nodesUpserted: 0, edgesUpserted: 0 };
	}

	let searchFrom = 0;
	const content = document.value.content ?? "";
	const highlights = imported.flatMap((highlight) => {
		const foundAt = content.indexOf(highlight.text, searchFrom);
		if (foundAt < 0) {
			logger.warn("Skipping imported highlight with no validated source span", {
				documentId,
				highlightId: highlight.id,
			});
			return [];
		}
		const charStart = foundAt;
		const charEnd = charStart + highlight.text.length;
		searchFrom = charEnd;
		return [
			{
				id: `highlight_readwise_${highlight.id}`,
				text: highlight.text,
				charStart,
				charEnd,
				readwiseId: highlight.id,
				origin: "user_highlight" as const,
				confidence: 1,
				suggestedConcepts: [] as readonly string[],
			},
		];
	});
	if (highlights.length === 0) {
		return { highlightsImported: imported.length, nodesUpserted: 0, edgesUpserted: 0 };
	}

	const sync = await syncCommittedHighlightsToGraph(
		{ document: document.value, highlights },
		{ graphStore: deps.graphStore },
	);
	if (isErr(sync)) {
		throw new Error(
			`Failed to sync imported user highlights for ${documentId}: ${sync.error.message}`,
		);
	}

	return {
		highlightsImported: imported.length,
		nodesUpserted: sync.value.nodesUpserted,
		edgesUpserted: sync.value.edgesUpserted,
	};
}

async function ensureSourceProfile(
	input: Pick<KnowledgeAssemblyInput, "documentId" | "correlationId">,
	deps: WorkflowDeps,
): Promise<void> {
	const document = await deps.documentRepo.findById(input.documentId);
	if (isErr(document)) throw new Error(document.error.message);
	if (document.value === null) throw new Error(`Document not found: ${input.documentId}`);

	const sourceProfile = await upsertSourceProfileForDocument(
		document.value,
		deps.sourceProfileRepo,
		{
			llmClient: deps.llmClient,
			decisionRecordRepo: deps.decisionRecordRepo,
			aiModelSettingsRepo: deps.aiModelSettingsRepo,
			...(input.correlationId !== undefined && { correlationId: input.correlationId }),
		},
	);
	if (isErr(sourceProfile)) throw new Error(sourceProfile.error.message);

	const gaps = await syncGapQueueForSourceProfile(sourceProfile.value, {
		gapQueueRepo: deps.gapQueueRepo,
	});
	if (isErr(gaps)) throw new Error(gaps.error.message);
}

async function runOptionalHighlightStage(
	input: Pick<KnowledgeAssemblyInput, "documentId" | "correlationId">,
	deps: WorkflowDeps,
): Promise<OptionalHighlightStageResult> {
	const document = await deps.documentRepo.findById(input.documentId);
	if (isErr(document)) throw new Error(document.error.message);
	if (document.value?.modalityMetadata?.["sourceCoverage"] === "highlights_only") {
		const status = await deps.documentRepo.updateStatus(input.documentId, "skipped");
		if (isErr(status)) {
			throw new Error(
				`Failed to mark imported-highlight curation as not required: ${status.error.message}`,
			);
		}
		return {
			proposalId: null,
			autoApproved: 0,
			highlightsCreated: 0,
			status: "no_candidates",
			error: null,
		};
	}

	const existingApprovals = await deps.approvalRepo.findByDocumentId(input.documentId);
	if (isErr(existingApprovals)) throw new Error(existingApprovals.error.message);
	if (existingApprovals.value.some((approval) => approval.readwiseHighlightId !== null)) {
		return {
			proposalId: null,
			autoApproved: 0,
			highlightsCreated: 0,
			status: "no_candidates",
			error: null,
		};
	}

	const proposal = await executeProposalGenerationWithDeps(
		{
			documentId: input.documentId,
			triggeredBy: "knowledge_assembly",
			...(input.correlationId !== undefined && { correlationId: input.correlationId }),
		},
		deps,
	);

	if (proposal.error !== null) {
		return {
			proposalId: null,
			autoApproved: 0,
			highlightsCreated: 0,
			status: "proposal_failed",
			error: proposal.error,
		};
	}
	if (proposal.proposalId === null) {
		return {
			proposalId: null,
			autoApproved: 0,
			highlightsCreated: 0,
			status: "proposal_failed",
			error: "Proposal generation did not return a proposal ID.",
		};
	}

	const autoApproved = await autoApproveProposalCandidates(proposal.proposalId, deps);
	if (autoApproved === 0) {
		return {
			proposalId: proposal.proposalId,
			autoApproved,
			highlightsCreated: 0,
			status: "no_candidates",
			error: null,
		};
	}

	const commit = await executeCommitWithDeps(input.documentId, deps);
	if (commit.error !== null) {
		return {
			proposalId: proposal.proposalId,
			autoApproved,
			highlightsCreated: 0,
			status: "commit_failed",
			error: commit.error,
		};
	}

	return {
		proposalId: proposal.proposalId,
		autoApproved,
		highlightsCreated: commit.highlightsCreated,
		status: commit.highlightsCreated > 0 ? "created" : "no_candidates",
		error: null,
	};
}

function createSourceReadyBridge(input: {
	readonly id: string;
	readonly name: string;
	readonly eventName:
		| "pkm/audio.process_completed"
		| "pkm/video.process_completed"
		| "pkm/document.process_completed"
		| "pkm/image.process_completed"
		| "pkm/embedded_images.process_completed";
	readonly sourceMaterialKind: SourceReadyForSynthesisData["sourceMaterialKind"];
	readonly modality: SourceReadyForSynthesisData["modality"];
	readonly resolveModality?: (
		data: Record<string, unknown>,
	) => SourceReadyForSynthesisData["modality"];
}) {
	return inngest.createFunction(
		{
			id: input.id,
			name: input.name,
			concurrency: { limit: 10 },
			retries: 2,
			triggers: { event: input.eventName },
		},
		async ({ event, step }) => {
			const eventData = event.data as unknown as Record<string, unknown>;
			const { documentId, metadata } = event.data as {
				readonly documentId: string;
				readonly readerFinalTag?: string;
				readonly metadata: EventMetadata;
			};
			const readerFinalTag = (event.data as { readonly readerFinalTag?: string }).readerFinalTag;
			const modality = input.resolveModality?.(eventData) ?? input.modality;
			const sourceReadyEvent = buildSourceReadyEvent({
				documentId,
				sourceMaterialKind: input.sourceMaterialKind,
				modality,
				force: true,
				...(readerFinalTag !== undefined && { readerFinalTag }),
				metadata: createEventMetadata("workflow", metadata.correlationId),
			});

			await step.run("emit-source-ready", async () => {
				await inngest.send(sourceReadyEvent);
			});

			return {
				status: "queued",
				documentId,
				sourceMaterialKind: input.sourceMaterialKind,
				modality,
			};
		},
	);
}

export function buildSourceReadyEvent(data: SourceReadyForSynthesisData): {
	readonly name: "pkm/source.ready_for_synthesis";
	readonly data: SourceReadyForSynthesisData;
} {
	return {
		name: "pkm/source.ready_for_synthesis",
		data,
	};
}

async function autoApproveProposalCandidates(
	proposalId: string,
	deps: WorkflowDeps,
): Promise<number> {
	const proposal = await deps.proposalRepo.findById(proposalId);
	if (isErr(proposal)) throw new Error(proposal.error.message);
	if (proposal.value === null) throw new Error(`Proposal not found: ${proposalId}`);

	const approvalInputs: ApprovalInput[] = proposal.value.candidates
		.filter((candidate) => !candidate.isSummary)
		.map((candidate) => ({
			candidateIndex: candidate.index,
			action: "approve" as const,
			notes: "Auto-approved by direct Reader tag pipeline.",
		}));

	if (approvalInputs.length === 0) return 0;

	const approvals = await processApprovals(proposalId, approvalInputs, createDistillDeps(deps));
	if (isErr(approvals)) throw new Error(approvals.error.message);
	return approvals.value.filter((approval) => approval.status === "approved").length;
}

interface SynthesisExtractionSummary {
	readonly claimsCreated: number;
	readonly evidenceCreated: number;
	readonly insightsCreated: number;
	readonly topicResolutions: readonly TopicResolution[];
	readonly claims: readonly ClaimWithEvidence[];
	readonly insights: readonly SynthesisInsightWithEvidence[];
}

async function runSynthesisExtraction(
	documentId: string,
	deps: WorkflowDeps,
): Promise<SynthesisExtractionSummary> {
	const extractionDeps = {
		documentRepo: deps.documentRepo,
		sourceProfileRepo: deps.sourceProfileRepo,
		synthesisRepo: deps.synthesisRepo,
		aiUsageRepo: deps.aiUsageRepo,
		llmClient: deps.llmClient,
		aiModelSettingsRepo: deps.aiModelSettingsRepo,
	};

	const claims = await extractClaimsForDocument({ documentId }, extractionDeps);
	if (isErr(claims)) throw new Error(claims.error.message);

	const insights = await extractSynthesisInsightsForDocument({ documentId }, extractionDeps);
	if (isErr(insights)) throw new Error(insights.error.message);

	const rawTopicTitles = await deriveTopicTitles(
		documentId,
		extractTopicTitles(claims.value.claims, insights.value.insights),
		deps,
	);
	const topicResolutions = await resolveTopicLabels(
		rawTopicTitles.map((rawLabel) => ({
			rawLabel,
			documentId,
			sourceProfileId: claims.value.sourceProfileId,
			metadata: { source: "direct_pipeline" },
		})),
		{
			synthesisRepo: deps.synthesisRepo,
			llmClient: deps.llmClient,
			decisionRecordRepo: deps.decisionRecordRepo,
			aiModelSettingsRepo: deps.aiModelSettingsRepo,
		},
	);
	if (isErr(topicResolutions)) throw new Error(topicResolutions.error.message);

	return {
		claimsCreated: claims.value.claimsCreated,
		evidenceCreated: claims.value.evidenceCreated + insights.value.evidenceCreated,
		insightsCreated:
			insights.value.examplesCreated +
			insights.value.openQuestionsCreated +
			insights.value.tensionsCreated,
		topicResolutions: topicResolutions.value,
		claims: claims.value.claims,
		insights: insights.value.insights,
	};
}

async function syncSynthesisKnowledgeGraph(
	documentId: string,
	extraction: SynthesisExtractionSummary,
	deps: WorkflowDeps,
): Promise<{ readonly nodesUpserted: number; readonly edgesUpserted: number }> {
	if (
		typeof deps.graphStore.createNodes !== "function" ||
		typeof deps.graphStore.createEdges !== "function"
	) {
		return { nodesUpserted: 0, edgesUpserted: 0 };
	}

	const document = await deps.documentRepo.findById(documentId);
	if (isErr(document)) throw new Error(document.error.message);
	if (document.value === null) {
		throw new Error(`Missing document for graph sync: ${documentId}`);
	}

	const sync = await syncSynthesisToGraph(
		{
			document: document.value,
			claims: extraction.claims,
			insights: extraction.insights,
			topicResolutions: extraction.topicResolutions,
		},
		{ graphStore: deps.graphStore },
	);
	if (isErr(sync)) {
		throw new Error(
			`Failed to sync synthesis knowledge graph for ${documentId}: ${sync.error.message}`,
		);
	}

	return sync.value;
}

async function deriveTopicTitles(
	documentId: string,
	extractedTitles: readonly string[],
	deps: Pick<WorkflowDeps, "documentRepo">,
): Promise<readonly string[]> {
	if (extractedTitles.length > 0) return extractedTitles;

	const document = await deps.documentRepo.findById(documentId);
	if (isErr(document)) throw new Error(document.error.message);
	const title = document.value?.title.trim();
	return title && title.length > 0 ? [title] : [];
}

function extractTopicTitles(
	claims: readonly { readonly claim: { readonly metadata: Record<string, unknown> } }[],
	insights: readonly { readonly insight: { readonly topicLabels: readonly string[] } }[],
): readonly string[] {
	const titles = new Set<string>();

	for (const item of claims) {
		const value = item.claim.metadata["topicLabels"];
		if (!Array.isArray(value)) continue;
		for (const label of value) {
			if (typeof label === "string" && label.trim().length > 0) {
				titles.add(label.trim());
			}
		}
	}

	for (const item of insights) {
		for (const label of item.insight.topicLabels) {
			if (label.trim().length > 0) titles.add(label.trim());
		}
	}

	return [...titles];
}

async function generateTopicPages(
	topicResolutions: readonly TopicResolution[],
	deps: WorkflowDeps,
	documentId: string,
	correlationId: string | undefined,
	sendContinuationEvents: TopicPageContinuationSender,
): Promise<TopicPageGenerationSummary> {
	let created = 0;
	let queued = 0;
	const topicDeps = createTopicPageGenerationDeps(deps);
	const topicIds = [...new Set(topicResolutions.map((resolution) => resolution.topic.id))];
	const immediateTopicIds = topicIds.slice(0, DIRECT_PIPELINE_MAX_TOPIC_PAGES);
	const continuationTopicIds = topicIds.slice(DIRECT_PIPELINE_MAX_TOPIC_PAGES);

	for (const topicId of immediateTopicIds) {
		const page = await generateTopicPage(
			{
				topicId,
				generationTrigger: "workflow_refresh",
				refreshReason: "Generated by direct Reader tag pipeline.",
			},
			topicDeps,
		);
		if (isErr(page)) throw new Error(page.error.message);
		if (page.value.status === "created") created++;
	}

	if (continuationTopicIds.length > 0) {
		const events: TopicPageContinuationEvent[] = [];
		const now = new Date();
		for (const topicId of continuationTopicIds) {
			const pending = await deps.synthesisRepo.updateTopicRefreshState({
				topicId,
				freshnessStatus: "stale",
				staleReason: `Queued for continuation after Knowledge Assembly generated the first ${DIRECT_PIPELINE_MAX_TOPIC_PAGES} Topic Pages.`,
				staleSince: now,
				nextRefreshAfter: now,
			});
			if (isErr(pending)) throw new Error(pending.error.message);
			events.push({
				name: "pkm/topic_page.generate_requested",
				data: {
					topicId,
					sourceDocumentId: documentId,
					refreshReason: "Generated by Knowledge Assembly continuation.",
					triggeredBy: "knowledge_assembly",
					metadata: createEventMetadata("workflow", correlationId),
				},
			});
		}
		await sendContinuationEvents(events);
		queued = events.length;
	}

	return { created, queued };
}

async function sendTopicPageContinuationEvents(
	events: readonly TopicPageContinuationEvent[],
): Promise<unknown> {
	if (events.length === 0) return undefined;
	return inngest.send([...events]);
}

async function resolveSourceReadyGaps(
	documentId: string,
	deps: WorkflowDeps,
): Promise<readonly string[]> {
	const document = await deps.documentRepo.findById(documentId);
	if (isErr(document)) throw new Error(document.error.message);

	const gapTypes =
		document.value?.content || document.value?.htmlContent
			? DIRECT_PIPELINE_COMPLETED_GAP_TYPES
			: new Set(["rerun_topic_synthesis"]);

	return resolveOpenGapsForDocument(
		documentId,
		gapTypes,
		"Direct Reader tag pipeline completed this stage.",
		deps,
	);
}

export async function resolveOpenGapsForDocument(
	documentId: string,
	gapTypes: ReadonlySet<string>,
	reason: string,
	deps: Pick<WorkflowDeps, "gapQueueRepo" | "sourceProfileRepo">,
): Promise<readonly string[]> {
	const gaps = await listGapQueueItems(
		{ gapQueueRepo: deps.gapQueueRepo },
		{ limit: 100, offset: 0 },
		{ documentId, status: "open" },
	);
	if (isErr(gaps)) throw new Error(gaps.error.message);

	const resolved: string[] = [];
	for (const item of gaps.value.items) {
		if (!gapTypes.has(item.gapType)) continue;
		const result = await resolveGapQueueItem(item.id, reason, {
			gapQueueRepo: deps.gapQueueRepo,
			sourceProfileRepo: deps.sourceProfileRepo,
		});
		if (isErr(result)) throw new Error(result.error.message);
		resolved.push(item.gapType);
	}

	return resolved;
}
