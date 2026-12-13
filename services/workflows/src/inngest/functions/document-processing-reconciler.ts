/**
 * Repairs documents whose durable processing lifecycle never reached completion.
 *
 * The pass is intentionally bounded. Repeated scheduled invocations drain old
 * work without creating a traffic spike, while an operator-triggered pass can
 * include fresh rows immediately after a backfill migration.
 */

import { READER_INGESTION_TAGS } from "@my-second-brain/app";
import type { Document } from "@my-second-brain/app/ports/repositories";
import { getBookSourceAttachment } from "@my-second-brain/domain";
import { isErr } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import type { WorkflowDeps } from "../../deps.ts";
import { inngest } from "../client.ts";
import { type InngestEvents, createEventMetadata } from "../events.ts";
import { inngestLogger as logger } from "../logger.ts";
import { type SyncResultDoc, buildRoutingEvents } from "./sync-reader.ts";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
const STALE_AFTER_MS = 30 * 60 * 1000;
const MAX_PROCESSING_ATTEMPTS = 5;
const TERMINAL_PROCESSING_ERROR_PREFIXES = ["REDUCTO_AUTH_ERROR:"] as const;

interface ReconcileInput {
	readonly limit?: number;
	readonly includeFresh?: boolean;
	readonly documentIds?: readonly string[];
	readonly now?: Date;
}

type ReaderTagRepairEvent = {
	readonly name: "pkm/index.completed";
	readonly data: InngestEvents["pkm/index.completed"]["data"];
};

type ReconciliationEvent = ReturnType<typeof buildRoutingEvents>[number] | ReaderTagRepairEvent;
type ReconciliationEventSender = (events: readonly ReconciliationEvent[]) => Promise<unknown>;

export interface DocumentProcessingReconcileResult {
	readonly inspected: number;
	readonly enqueued: number;
	readonly failed: number;
	readonly hasMore: boolean;
}

export async function executeDocumentProcessingReconciliationWithDeps(
	input: ReconcileInput,
	deps: Pick<WorkflowDeps, "documentRepo">,
	sendEvents: ReconciliationEventSender,
): Promise<DocumentProcessingReconcileResult> {
	const now = input.now ?? new Date();
	const limit = Math.min(Math.max(input.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
	const explicitDocumentIds = input.documentIds
		? [...new Set(input.documentIds.map((id) => id.trim()))]
		: null;
	const candidates = await findReconciliationCandidates(
		input,
		deps,
		limit,
		now,
		explicitDocumentIds,
	);

	let enqueued = 0;
	let failed = 0;
	for (const document of candidates.items) {
		const outcome = await reconcileDocumentCandidate(
			document,
			explicitDocumentIds !== null,
			deps,
			sendEvents,
		);
		if (outcome === "enqueued") enqueued++;
		if (outcome === "failed") failed++;
	}

	return {
		inspected: candidates.items.length,
		enqueued,
		failed,
		hasMore: candidates.hasMore,
	};
}

async function reconcileDocumentCandidate(
	document: Document,
	isExplicitRetry: boolean,
	deps: Pick<WorkflowDeps, "documentRepo">,
	sendEvents: ReconciliationEventSender,
): Promise<"skipped" | "enqueued" | "failed"> {
	if (!isExplicitRetry && hasTerminalProcessingFailure(document)) return "skipped";
	try {
		if (isExplicitRetry && isCompletedReaderTagRepairCandidate(document)) {
			await enqueueReaderTagFinalizationRepair(document, sendEvents);
			return "enqueued";
		}
		if (isExplicitRetry) await resetFailedDocumentForExplicitRetry(document, deps);
		await enqueueDocumentRepair(document, isExplicitRetry, deps, sendEvents);
		return "enqueued";
	} catch (cause) {
		const message = cause instanceof Error ? cause.message : String(cause);
		const updated = await deps.documentRepo.updateProcessingStatus(document.id, "failed", message);
		if (isErr(updated)) {
			logger.error("Failed to persist document repair failure", {
				documentId: document.id,
				error: updated.error.message,
			});
		}
		return "failed";
	}
}

function hasTerminalBookSourceFailure(document: Document): boolean {
	const bookSource = getBookSourceAttachment(document.modalityMetadata);
	return bookSource?.status === "failed" && bookSource.retryable === false;
}

function hasTerminalProcessingFailure(document: Document): boolean {
	if (hasTerminalBookSourceFailure(document)) return true;
	return TERMINAL_PROCESSING_ERROR_PREFIXES.some((prefix) =>
		document.processingError?.startsWith(prefix),
	);
}

function findReconciliationCandidates(
	input: ReconcileInput,
	deps: Pick<WorkflowDeps, "documentRepo">,
	limit: number,
	now: Date,
	explicitDocumentIds: readonly string[] | null,
): Promise<{ readonly items: readonly Document[]; readonly hasMore: boolean }> {
	return explicitDocumentIds === null
		? findAutomaticCandidates(input, deps, limit, now)
		: findExplicitRetryCandidates(explicitDocumentIds, deps);
}

async function findAutomaticCandidates(
	input: ReconcileInput,
	deps: Pick<WorkflowDeps, "documentRepo">,
	limit: number,
	now: Date,
): Promise<{ readonly items: readonly Document[]; readonly hasMore: boolean }> {
	const staleBefore = input.includeFresh
		? new Date(now.getTime() + 1)
		: new Date(now.getTime() - STALE_AFTER_MS);
	const candidates = await deps.documentRepo.findAll(
		{ limit, offset: 0 },
		{
			processingStatus: ["queued", "processing", "failed"],
			processingUpdatedBefore: staleBefore,
			processingAttemptsLessThan: MAX_PROCESSING_ATTEMPTS,
			automaticRepair: true,
		},
	);
	if (isErr(candidates)) throw new Error(candidates.error.message);
	return { items: candidates.value.items, hasMore: candidates.value.hasMore };
}

async function findExplicitRetryCandidates(
	documentIds: readonly string[],
	deps: Pick<WorkflowDeps, "documentRepo">,
): Promise<{ readonly items: readonly Document[]; readonly hasMore: false }> {
	if (documentIds.length === 0 || documentIds.some((id) => id.length === 0)) {
		throw new Error("Explicit document retries require at least one non-empty document ID.");
	}
	if (documentIds.length > MAX_LIMIT) {
		throw new Error(`Explicit document retries are limited to ${MAX_LIMIT} documents per pass.`);
	}

	const documents: Document[] = [];
	for (const documentId of documentIds) {
		const result = await deps.documentRepo.findById(documentId);
		if (isErr(result)) throw new Error(result.error.message);
		if (result.value === null) throw new Error(`Document ${documentId} was not found.`);
		if (
			result.value.processingStatus !== "failed" &&
			!hasTerminalBookSourceFailure(result.value) &&
			!isCompletedReaderTagRepairCandidate(result.value)
		) {
			throw new Error(
				`Document ${documentId} is ${result.value.processingStatus}; only failed documents, terminal book-source failures, or completed Reader documents with stale processing tags can be explicitly reconciled.`,
			);
		}
		documents.push(result.value);
	}

	return { items: documents, hasMore: false };
}

async function resetFailedDocumentForExplicitRetry(
	document: Document,
	deps: Pick<WorkflowDeps, "documentRepo">,
): Promise<void> {
	const queued = await deps.documentRepo.updateProcessingStatus(document.id, "queued");
	if (isErr(queued)) throw new Error(queued.error.message);
	if (queued.value === null) throw new Error(`Document ${document.id} disappeared before retry.`);
}

async function enqueueDocumentRepair(
	document: Document,
	isExplicitRetry: boolean,
	deps: Pick<WorkflowDeps, "documentRepo">,
	sendEvents: ReconciliationEventSender,
): Promise<void> {
	if (isImportedHighlightNeedingCurationNormalization(document)) {
		const status = await deps.documentRepo.updateStatus(document.id, "skipped");
		if (isErr(status)) throw new Error(status.error.message);
	}

	const events = buildRoutingEvents(
		[toRoutingDocument(document, isExplicitRetry)],
		createEventMetadata("workflow"),
		{ deferVideosToQueue: isDeferredReaderVideo(document) },
	);
	await sendEvents(events);
}

function isCompletedReaderTagRepairCandidate(document: Document): boolean {
	if (document.processingStatus !== "completed" || document.status !== "committed") {
		return false;
	}

	const tags = new Set(Object.keys(document.tags));
	if (
		tags.has(READER_INGESTION_TAGS.done) ||
		tags.has(READER_INGESTION_TAGS.manualDone) ||
		tags.has(READER_INGESTION_TAGS.removed)
	) {
		return false;
	}

	return (
		tags.has(READER_INGESTION_TAGS.processing) ||
		tags.has(READER_INGESTION_TAGS.manualTrigger) ||
		tags.has(READER_INGESTION_TAGS.legacyManualTrigger)
	);
}

async function enqueueReaderTagFinalizationRepair(
	document: Document,
	sendEvents: ReconciliationEventSender,
): Promise<void> {
	await sendEvents([
		{
			name: "pkm/index.completed",
			data: {
				documentId: document.id,
				scope: "curated",
				chunkCount: 0,
				highlightCount: 0,
				conceptCount: 0,
				readerFinalTag: READER_INGESTION_TAGS.manualDone,
				metadata: createEventMetadata("workflow"),
			},
		},
	]);
}

function isDeferredReaderVideo(document: Document): boolean {
	if (document.modality !== "video") return false;
	const tags = new Set(Object.keys(document.tags));
	return Object.values(READER_INGESTION_TAGS).some((tag) => tags.has(tag));
}

function isImportedHighlightNeedingCurationNormalization(document: Document): boolean {
	if (document.modalityMetadata?.["sourceCoverage"] !== "highlights_only") return false;
	return (
		document.status === "queued" || document.status === "proposing" || document.status === "error"
	);
}

function toRoutingDocument(document: Document, isExplicitRetry: boolean): SyncResultDoc {
	const readerFinalTag = getReaderFinalTagForRepair(document, isExplicitRetry);
	return {
		id: document.id,
		modality: hasStoredFullTranscript(document) ? "text" : document.modality,
		url: document.url ?? "",
		category: document.category,
		htmlContent: document.htmlContent,
		approvalMode: "direct",
		...(readerFinalTag !== undefined && { readerFinalTag }),
	};
}

function getReaderFinalTagForRepair(
	document: Document,
	isExplicitRetry: boolean,
): string | undefined {
	if (document.source !== "reader") return undefined;
	const tags = new Set(Object.keys(document.tags));
	if (tags.has(READER_INGESTION_TAGS.manualDone)) return READER_INGESTION_TAGS.manualDone;
	if (tags.has(READER_INGESTION_TAGS.done)) return READER_INGESTION_TAGS.done;
	if (tags.has(READER_INGESTION_TAGS.new)) return READER_INGESTION_TAGS.done;
	if (
		tags.has(READER_INGESTION_TAGS.processing) ||
		tags.has(READER_INGESTION_TAGS.manualTrigger) ||
		tags.has(READER_INGESTION_TAGS.legacyManualTrigger)
	) {
		return isExplicitRetry ? READER_INGESTION_TAGS.manualDone : READER_INGESTION_TAGS.done;
	}
	return undefined;
}

function hasStoredFullTranscript(document: {
	readonly content: string | null;
	readonly modalityMetadata: Record<string, unknown> | null;
}): boolean {
	return (
		document.modalityMetadata?.["transcriptCoverage"] === "full" &&
		document.content?.includes("## Full episode transcript") === true
	);
}

export const documentProcessingReconciler = inngest.createFunction(
	{
		id: "document-processing-reconciler",
		name: "Document Processing Reconciler",
		concurrency: { limit: 1 },
		retries: 2,
		triggers: [{ cron: "*/15 * * * *" }, { event: "pkm/document_processing.reconcile_requested" }],
	},
	async ({ event, step }) => {
		const data = event.name === "pkm/document_processing.reconcile_requested" ? event.data : {};
		return step.run("enqueue-stale-documents", () =>
			executeDocumentProcessingReconciliationWithDeps(
				{
					...(typeof data["limit"] === "number" ? { limit: data["limit"] } : {}),
					...(data["includeFresh"] === true ? { includeFresh: true } : {}),
					...(Array.isArray(data["documentIds"]) ? { documentIds: data["documentIds"] } : {}),
				},
				getWorkflowDeps(),
				(events) => inngest.send([...events]),
			),
		);
	},
);
