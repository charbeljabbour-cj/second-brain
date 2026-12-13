/**
 * Ingest Use Case
 *
 * Orchestrates fetching documents from Readwise Reader and storing them
 * in the database. Handles incremental sync via updatedAfter cursor.
 */

import type { DocCategory, DocLocation, Modality } from "@my-second-brain/domain";
import { detectModalityFromReaderDoc } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import {
	type IngestError,
	ingestDbError,
	ingestValidationError,
	readerApiError,
	readerAuthError,
	readerRateLimitError,
} from "../errors.ts";
import type { IGraphStore } from "../ports/graph-store.ts";
import type { ILLMClient } from "../ports/llm.ts";
import type {
	IReaderClient,
	ReaderDocument,
	ReaderError,
	ReaderListOptions,
} from "../ports/reader.ts";
import type { IReadwiseClient } from "../ports/readwise.ts";
import type {
	Document,
	DocumentCategory,
	DocumentLocation,
	IAiModelSettingsRepository,
	IApprovalRepository,
	IDecisionRecordRepository,
	IDocumentRepository,
	IEventRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	NewDocument,
} from "../ports/repositories.ts";
import type { IVectorStore } from "../ports/vector-store.ts";
import { upsertSourceProfileIfAvailable } from "./source-profiles.ts";

// =============================================================================
// Types
// =============================================================================

export type ReaderIngestMode = "all" | "manual_tag" | "automatic_tag";
export type IngestApprovalMode = "review" | "direct";

export const READER_INGESTION_TAGS = {
	new: "msb:new",
	manualTrigger: "msb:manual-trigger",
	legacyManualTrigger: "process",
	processing: "msb:processing",
	done: "msb:done",
	manualDone: "msb:manual-done",
	remove: "msb:remove",
	removed: "msb:removed",
} as const;

export const DEFAULT_READER_INGEST_MODE: ReaderIngestMode = "manual_tag";

export const READER_MANUAL_TRIGGER_TAGS = [
	READER_INGESTION_TAGS.manualTrigger,
	READER_INGESTION_TAGS.legacyManualTrigger,
] as const;

export const READER_ACTION_TAGS = [
	...READER_MANUAL_TRIGGER_TAGS,
	READER_INGESTION_TAGS.remove,
] as const;

const READER_SYSTEM_TAGS = new Set<string>(Object.values(READER_INGESTION_TAGS));

/**
 * Input for document ingestion
 */
export interface IngestInput {
	/** Locations to sync from (e.g., 'new', 'later') */
	readonly locations: readonly DocLocation[];
	/**
	 * Ingestion mode:
	 * - all: legacy bulk sync, routes new docs through review
	 * - manual_tag: default operational mode, only ingests manual trigger tags
	 * - automatic_tag: scans Reader inbox items and advances every unprocessed item
	 */
	readonly mode?: ReaderIngestMode;
	/** Only fetch documents updated after this date */
	readonly updatedAfter?: Date;
	/** Maximum documents to fetch per location */
	readonly maxPerLocation?: number;
	/** Include HTML content in fetched documents */
	readonly withHtmlContent?: boolean;
	/** Include temporary raw file URLs for owned Reader documents such as PDFs */
	readonly withRawSourceUrl?: boolean;
}

/**
 * Result of document ingestion
 */
export interface IngestResult {
	/** Number of newly inserted documents */
	readonly inserted: number;
	/** Number of updated documents */
	readonly updated: number;
	/** Number of documents that were already up-to-date */
	readonly unchanged: number;
	/** Total documents processed */
	readonly total: number;
	/** Latest update timestamp (for next sync) */
	readonly latestUpdate: Date | null;
	/** IDs of newly inserted documents */
	readonly insertedIds: readonly string[];
	/** IDs of updated documents */
	readonly updatedIds: readonly string[];
	/** IDs removed from the local knowledge base by the remove tag */
	readonly removedIds: readonly string[];
	/** Number of documents skipped by the selected ingestion mode */
	readonly skipped: number;
	/** Number of documents removed from the local knowledge base */
	readonly removed: number;
	/** Number of successful Reader tag-state transitions */
	readonly tagTransitions: number;
	/** Metadata for newly inserted documents (id, modality, url, category) */
	readonly insertedDocs: readonly {
		readonly id: string;
		readonly modality: Modality;
		readonly url: string;
		readonly sourceUrl?: string;
		readonly rawSourceUrl?: string;
		readonly category: DocCategory;
		readonly htmlContent: string | null;
		readonly approvalMode: IngestApprovalMode;
		readonly readerFinalTag?: string;
	}[];
	/** Documents that should be routed to downstream processing/indexing */
	readonly routableDocs: readonly IngestRoutableDoc[];
}

export interface IngestRoutableDoc {
	readonly id: string;
	readonly modality: Modality;
	readonly url: string;
	readonly sourceUrl?: string;
	readonly rawSourceUrl?: string;
	readonly category: DocCategory;
	readonly htmlContent: string | null;
	readonly approvalMode: IngestApprovalMode;
	readonly readerFinalTag?: string;
}

/**
 * Dependencies for the ingest use case
 */
export interface IngestDeps {
	readonly readerClient: IReaderClient;
	readonly documentRepo: IDocumentRepository;
	readonly eventRepo: IEventRepository;
	readonly sourceProfileRepo?: ISourceProfileRepository;
	readonly gapQueueRepo?: IGapQueueRepository;
	readonly llmClient?: ILLMClient;
	readonly decisionRecordRepo?: IDecisionRecordRepository;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
	readonly vectorStore?: Pick<IVectorStore, "deleteByFilter">;
	readonly graphStore?: Pick<IGraphStore, "deleteNodesByDocument">;
	readonly approvalRepo?: Pick<IApprovalRepository, "findByDocumentId">;
	readonly readwiseClient?: Pick<IReadwiseClient, "deleteHighlight">;
	readonly embeddingCache?: {
		deleteByDocumentId(documentId: string): Promise<Result<number, { readonly message: string }>>;
	};
}

// =============================================================================
// Use Case Implementation
// =============================================================================

/**
 * Ingest documents from Readwise Reader
 *
 * Fetches documents from specified locations and stores/updates them in the database.
 * Emits `document_ingested` events for downstream processing.
 *
 * @param input - Ingestion parameters
 * @param deps - External dependencies (injected)
 * @returns Result with ingestion statistics
 */
export async function ingestDocuments(
	input: IngestInput,
	deps: IngestDeps,
): Promise<Result<IngestResult, IngestError>> {
	const validationResult = validateIngestInput(input);
	if (isErr(validationResult)) return validationResult;

	const accumulator = createIngestAccumulator();

	// Process each location
	for (const location of input.locations) {
		const locationResult = await processLocation(input, location, deps, accumulator);
		if (isErr(locationResult)) return locationResult;
	}

	return ok(toIngestResult(accumulator));
}

// =============================================================================
// Helper Functions
// =============================================================================

type ProcessAction = "inserted" | "updated" | "unchanged" | "skipped" | "removed";

interface ProcessResult {
	readonly action: ProcessAction;
	readonly id: string;
	readonly routeDoc?: IngestRoutableDoc;
	readonly tagTransitions?: number;
}

interface IngestAccumulator {
	inserted: number;
	updated: number;
	unchanged: number;
	skipped: number;
	removed: number;
	tagTransitions: number;
	latestUpdate: Date | null;
	insertedIds: string[];
	updatedIds: string[];
	removedIds: string[];
	insertedDocs: Array<{
		id: string;
		modality: Modality;
		url: string;
		sourceUrl?: string;
		rawSourceUrl?: string;
		category: DocCategory;
		htmlContent: string | null;
		approvalMode: IngestApprovalMode;
		readerFinalTag?: string;
	}>;
	routableDocs: IngestRoutableDoc[];
}

function validateIngestInput(input: IngestInput): Result<void, IngestError> {
	if (input.locations.length === 0) {
		return err(ingestValidationError("At least one location must be specified", "locations"));
	}

	const validLocations: readonly DocLocation[] = ["new", "later", "shortlist", "archive", "feed"];
	for (const loc of input.locations) {
		if (!validLocations.includes(loc)) {
			return err(ingestValidationError(`Invalid location: ${loc}`, "locations"));
		}
	}

	return ok(undefined);
}

function createIngestAccumulator(): IngestAccumulator {
	return {
		inserted: 0,
		updated: 0,
		unchanged: 0,
		skipped: 0,
		removed: 0,
		tagTransitions: 0,
		latestUpdate: null,
		insertedIds: [],
		updatedIds: [],
		removedIds: [],
		insertedDocs: [],
		routableDocs: [],
	};
}

async function processLocation(
	input: IngestInput,
	location: DocLocation,
	deps: IngestDeps,
	accumulator: IngestAccumulator,
): Promise<Result<void, IngestError>> {
	const fetchResult = await fetchDocumentsForLocation(input, location, deps);
	if (isErr(fetchResult)) return err(readerErrorToIngestError(fetchResult.error));

	for (const readerDoc of fetchResult.value) {
		const processResult = await processFetchedDocument(readerDoc, input.mode ?? "all", deps);
		if (isErr(processResult)) return processResult;

		applyProcessResult(accumulator, processResult.value, readerDoc);
	}

	return ok(undefined);
}

async function fetchDocumentsForLocation(
	input: IngestInput,
	location: DocLocation,
	deps: Pick<IngestDeps, "readerClient">,
): Promise<Result<readonly ReaderDocument[], ReaderError>> {
	const mode = input.mode ?? "all";
	if (mode !== "manual_tag") {
		return deps.readerClient.fetchAllDocuments(createReaderOptions(input, location));
	}

	const docsById = new Map<string, ReaderDocument>();
	for (const tag of READER_ACTION_TAGS) {
		const result = await deps.readerClient.fetchAllDocuments(
			createReaderOptions(input, location, tag),
		);
		if (isErr(result)) return result;

		for (const doc of result.value) {
			docsById.set(doc.id, doc);
		}
	}

	return ok([...docsById.values()]);
}

function createReaderOptions(
	input: IngestInput,
	location: DocLocation,
	tag?: string,
): ReaderListOptions {
	return {
		location: location as DocumentLocation,
		...(tag !== undefined && { tag }),
		...(input.updatedAfter !== undefined && { updatedAfter: input.updatedAfter }),
		withHtmlContent: input.withHtmlContent ?? true,
		withRawSourceUrl: input.withRawSourceUrl ?? true,
		...(input.maxPerLocation !== undefined && { pageSize: input.maxPerLocation }),
	};
}

function readerErrorToIngestError(readerError: ReaderError): IngestError {
	switch (readerError.code) {
		case "READER_RATE_LIMIT":
			return readerRateLimitError(readerError.retryAfterMs, readerError.cause);
		case "READER_AUTH_ERROR":
			return readerAuthError(readerError.cause);
		case "READER_API_ERROR":
			return readerApiError(readerError.message, readerError.statusCode, readerError.cause);
	}
}

function applyProcessResult(
	accumulator: IngestAccumulator,
	processResult: ProcessResult,
	readerDoc: ReaderDocument,
): void {
	accumulator.tagTransitions += processResult.tagTransitions ?? 0;

	switch (processResult.action) {
		case "inserted":
			accumulator.inserted++;
			accumulator.insertedIds.push(processResult.id);
			accumulator.insertedDocs.push(
				processResult.routeDoc ?? buildRoutableDoc(readerDoc, "review"),
			);
			break;
		case "updated":
			accumulator.updated++;
			accumulator.updatedIds.push(processResult.id);
			break;
		case "unchanged":
			accumulator.unchanged++;
			break;
		case "skipped":
			accumulator.skipped++;
			break;
		case "removed":
			accumulator.removed++;
			accumulator.removedIds.push(processResult.id);
			break;
	}

	if (processResult.routeDoc !== undefined) {
		accumulator.routableDocs.push(processResult.routeDoc);
	}

	if (accumulator.latestUpdate === null || readerDoc.updatedAt > accumulator.latestUpdate) {
		accumulator.latestUpdate = readerDoc.updatedAt;
	}
}

function toIngestResult(accumulator: IngestAccumulator): IngestResult {
	return {
		inserted: accumulator.inserted,
		updated: accumulator.updated,
		unchanged: accumulator.unchanged,
		skipped: accumulator.skipped,
		removed: accumulator.removed,
		tagTransitions: accumulator.tagTransitions,
		total:
			accumulator.inserted +
			accumulator.updated +
			accumulator.unchanged +
			accumulator.skipped +
			accumulator.removed,
		latestUpdate: accumulator.latestUpdate,
		insertedIds: accumulator.insertedIds,
		updatedIds: accumulator.updatedIds,
		removedIds: accumulator.removedIds,
		insertedDocs: accumulator.insertedDocs,
		routableDocs: accumulator.routableDocs,
	};
}

type TagDecision =
	| { readonly type: "remove" }
	| {
			readonly type: "process";
			readonly finalTag?: string;
			readonly approvalMode: IngestApprovalMode;
			readonly shouldRoute: boolean;
			readonly markNewFirst: boolean;
	  }
	| { readonly type: "skip" };

async function processFetchedDocument(
	readerDoc: ReaderDocument,
	mode: ReaderIngestMode,
	deps: IngestDeps,
): Promise<Result<ProcessResult, IngestError>> {
	const decision = getTagDecision(readerDoc, mode);

	if (decision.type === "skip") {
		return ok({ action: "skipped", id: readerDoc.id });
	}

	if (decision.type === "remove") {
		return removeReaderDocumentFromKnowledge(readerDoc, deps);
	}

	let currentDoc = readerDoc;
	let tagTransitions = 0;

	if (decision.markNewFirst) {
		const newTagResult = await updateReaderTags(currentDoc, READER_INGESTION_TAGS.new, deps);
		if (isErr(newTagResult)) return newTagResult;
		currentDoc = newTagResult.value;
		tagTransitions++;
	}

	if (decision.finalTag !== undefined) {
		const processingResult = await updateReaderTags(
			currentDoc,
			READER_INGESTION_TAGS.processing,
			deps,
		);
		if (isErr(processingResult)) return processingResult;
		currentDoc = processingResult.value;
		tagTransitions++;
	}

	const processResult = await processDocument(currentDoc, deps);
	if (isErr(processResult)) return processResult;

	if (decision.finalTag !== undefined) {
		const tagSyncResult = await syncReaderTagsToLocalDocument(currentDoc, deps);
		if (isErr(tagSyncResult)) return tagSyncResult;
	}

	const queueResult = await queueDocumentProcessingIfRoutable(
		currentDoc.id,
		decision.shouldRoute,
		deps,
	);
	if (isErr(queueResult)) return queueResult;

	return ok({
		...processResult.value,
		tagTransitions,
		...(decision.shouldRoute
			? {
					routeDoc: buildRoutableDoc(currentDoc, decision.approvalMode, decision.finalTag),
				}
			: {}),
	});
}

async function queueDocumentProcessingIfRoutable(
	documentId: string,
	shouldRoute: boolean,
	deps: Pick<IngestDeps, "documentRepo">,
): Promise<Result<void, IngestError>> {
	if (!shouldRoute) return ok(undefined);
	const queued = await deps.documentRepo.updateProcessingStatus(documentId, "queued");
	if (isErr(queued)) {
		return err(
			ingestDbError(
				`Failed to queue document processing for ${documentId}: ${queued.error.message}`,
				queued.error,
			),
		);
	}
	return ok(undefined);
}

function getTagDecision(readerDoc: ReaderDocument, mode: ReaderIngestMode): TagDecision {
	const tags = new Set(Object.keys(readerDoc.tags));

	if (tags.has(READER_INGESTION_TAGS.remove)) {
		return { type: "remove" };
	}

	const hasManualTrigger = READER_MANUAL_TRIGGER_TAGS.some((tag) => tags.has(tag));
	if (hasManualTrigger) {
		return {
			type: "process",
			finalTag: READER_INGESTION_TAGS.manualDone,
			approvalMode: "direct",
			shouldRoute: true,
			markNewFirst: false,
		};
	}

	switch (mode) {
		case "manual_tag":
			return { type: "skip" };
		case "automatic_tag":
			if (
				tags.has(READER_INGESTION_TAGS.done) ||
				tags.has(READER_INGESTION_TAGS.manualDone) ||
				tags.has(READER_INGESTION_TAGS.removed)
			) {
				return { type: "skip" };
			}
			return {
				type: "process",
				finalTag: READER_INGESTION_TAGS.done,
				approvalMode: "direct",
				shouldRoute: true,
				markNewFirst: !hasAnyIngestionStateTag(tags),
			};
		case "all":
			return {
				type: "process",
				approvalMode: "review",
				shouldRoute: false,
				markNewFirst: false,
			};
	}
}

function hasAnyIngestionStateTag(tags: ReadonlySet<string>): boolean {
	for (const tag of READER_SYSTEM_TAGS) {
		if (tags.has(tag)) return true;
	}
	return false;
}

async function removeReaderDocumentFromKnowledge(
	readerDoc: ReaderDocument,
	deps: IngestDeps,
): Promise<Result<ProcessResult, IngestError>> {
	const readwiseDeleteResult = await deletePublishedReadwiseHighlights(readerDoc.id, deps);
	if (isErr(readwiseDeleteResult)) return readwiseDeleteResult;

	const vectorDeleteResult = deps.vectorStore
		? await deps.vectorStore.deleteByFilter({ documentId: readerDoc.id })
		: ok(0);
	if (isErr(vectorDeleteResult)) {
		return err(
			ingestDbError(
				`Failed to delete vector knowledge for ${readerDoc.id}: ${vectorDeleteResult.error.message}`,
				vectorDeleteResult.error,
			),
		);
	}

	const graphDeleteResult = deps.graphStore
		? await deps.graphStore.deleteNodesByDocument(readerDoc.id)
		: ok(0);
	if (isErr(graphDeleteResult)) {
		return err(
			ingestDbError(
				`Failed to delete graph knowledge for ${readerDoc.id}: ${graphDeleteResult.error.message}`,
				graphDeleteResult.error,
			),
		);
	}

	const embeddingCacheDeleteResult = deps.embeddingCache
		? await deps.embeddingCache.deleteByDocumentId(readerDoc.id)
		: ok(0);
	if (isErr(embeddingCacheDeleteResult)) {
		return err(
			ingestDbError(
				`Failed to delete embedding cache entries for ${readerDoc.id}: ${embeddingCacheDeleteResult.error.message}`,
				embeddingCacheDeleteResult.error,
			),
		);
	}

	const deleteResult = await deps.documentRepo.delete(readerDoc.id);
	if (isErr(deleteResult)) {
		return err(
			ingestDbError(
				`Failed to delete document ${readerDoc.id}: ${deleteResult.error.message}`,
				deleteResult.error,
			),
		);
	}

	const removedTagResult = await updateReaderTags(readerDoc, READER_INGESTION_TAGS.removed, deps);
	if (isErr(removedTagResult)) return removedTagResult;

	return ok({ action: "removed", id: readerDoc.id, tagTransitions: 1 });
}

async function deletePublishedReadwiseHighlights(
	documentId: string,
	deps: IngestDeps,
): Promise<Result<number, IngestError>> {
	if (!(deps.approvalRepo && deps.readwiseClient)) return ok(0);

	const approvals = await deps.approvalRepo.findByDocumentId(documentId);
	if (isErr(approvals)) {
		return err(
			ingestDbError(
				`Failed to load published highlight approvals for ${documentId}: ${approvals.error.message}`,
				approvals.error,
			),
		);
	}

	const readwiseHighlightIds = new Set(
		approvals.value
			.map((approval) => approval.readwiseHighlightId)
			.filter((id): id is string => typeof id === "string" && id.length > 0),
	);

	let deleted = 0;
	for (const highlightId of readwiseHighlightIds) {
		const result = await deps.readwiseClient.deleteHighlight(highlightId);
		if (isErr(result)) {
			return err(
				ingestDbError(
					`Failed to delete Readwise highlight ${highlightId} for ${documentId}: ${result.error.message}`,
					result.error,
				),
			);
		}
		deleted++;
	}

	return ok(deleted);
}

async function updateReaderTags(
	readerDoc: ReaderDocument,
	nextSystemTag: string,
	deps: Pick<IngestDeps, "readerClient">,
): Promise<Result<ReaderDocument, IngestError>> {
	const tags = buildTagReplacement(readerDoc.tags, nextSystemTag);
	const updateResult = await deps.readerClient.updateDocument(readerDoc.id, { tags });
	if (isErr(updateResult)) return err(readerErrorToIngestError(updateResult.error));
	return updateResult;
}

async function syncReaderTagsToLocalDocument(
	readerDoc: ReaderDocument,
	deps: Pick<IngestDeps, "documentRepo">,
): Promise<Result<void, IngestError>> {
	const tagSyncResult = await deps.documentRepo.update(readerDoc.id, { tags: readerDoc.tags });
	if (isErr(tagSyncResult)) {
		return err(
			ingestDbError(
				`Failed to sync Reader processing tags for ${readerDoc.id}: ${tagSyncResult.error.message}`,
				tagSyncResult.error,
			),
		);
	}
	return ok(undefined);
}

function buildTagReplacement(tags: Record<string, string>, nextSystemTag: string): string[] {
	return [...Object.keys(tags).filter((tag) => !READER_SYSTEM_TAGS.has(tag)), nextSystemTag];
}

function buildRoutableDoc(
	readerDoc: ReaderDocument,
	approvalMode: IngestApprovalMode,
	readerFinalTag?: string,
): IngestRoutableDoc {
	return {
		id: readerDoc.id,
		modality: detectModalityFromReaderDoc(readerDoc.category, getReaderSourceUrl(readerDoc)),
		url: readerDoc.url,
		...(readerDoc.sourceUrl !== null && { sourceUrl: readerDoc.sourceUrl }),
		...(readerDoc.rawSourceUrl !== null && { rawSourceUrl: readerDoc.rawSourceUrl }),
		category: readerDoc.category,
		htmlContent: readerDoc.htmlContent,
		approvalMode,
		...(readerFinalTag !== undefined && { readerFinalTag }),
	};
}

function getReaderSourceUrl(readerDoc: ReaderDocument): string {
	return readerDoc.sourceUrl ?? readerDoc.url;
}

/**
 * Process a single document from Reader
 */
async function processDocument(
	readerDoc: ReaderDocument,
	deps: IngestDeps,
): Promise<Result<ProcessResult, IngestError>> {
	const { documentRepo } = deps;

	// Check if document already exists
	const existingResult = await documentRepo.findById(readerDoc.id);

	if (isErr(existingResult)) {
		return err(
			ingestDbError(
				`Failed to check existing document: ${existingResult.error.message}`,
				existingResult.error,
			),
		);
	}

	const existing = existingResult.value;

	// Convert Reader document to our format
	const docData = readerDocToNewDocument(readerDoc);

	if (existing === null) {
		return insertReaderDocument(readerDoc, docData, deps);
	}

	// Check if document needs update
	// Also update if htmlContent is now available but was missing — can happen when
	// the document was previously synced without withHtmlContent=true.
	if (isReaderDocumentCurrent(existing, readerDoc))
		return refreshUnchangedReaderDocument(readerDoc, existing, deps);

	return updateReaderDocument(readerDoc, docData, existing, deps);
}

async function insertReaderDocument(
	readerDoc: ReaderDocument,
	docData: NewDocument,
	deps: IngestDeps,
): Promise<Result<ProcessResult, IngestError>> {
	const createResult = await deps.documentRepo.create(docData);
	if (isErr(createResult)) {
		return err(
			ingestDbError(`Failed to create document: ${createResult.error.message}`, createResult.error),
		);
	}

	const profileResult = await upsertSourceProfileIfAvailable(
		createResult.value,
		deps.sourceProfileRepo,
		buildSourceProfileOptions(deps, "reader", readerDoc.id),
		deps.gapQueueRepo,
	);
	if (!profileResult.ok) return err(sourceProfileIngestError("create", profileResult));

	await emitReaderDocumentIngested(readerDoc, deps);
	return ok({ action: "inserted", id: readerDoc.id });
}

async function refreshUnchangedReaderDocument(
	readerDoc: ReaderDocument,
	existing: Document,
	deps: IngestDeps,
): Promise<Result<ProcessResult, IngestError>> {
	const profileResult = await upsertSourceProfileIfAvailable(
		existing,
		deps.sourceProfileRepo,
		buildSourceProfileOptions(deps, "reader", readerDoc.id),
		deps.gapQueueRepo,
	);
	if (!profileResult.ok) return err(sourceProfileIngestError("refresh", profileResult));
	return ok({ action: "unchanged", id: readerDoc.id });
}

async function updateReaderDocument(
	readerDoc: ReaderDocument,
	docData: NewDocument,
	existing: Document,
	deps: IngestDeps,
): Promise<Result<ProcessResult, IngestError>> {
	const updateResult = await deps.documentRepo.update(readerDoc.id, docData);
	if (isErr(updateResult)) {
		return err(
			ingestDbError(`Failed to update document: ${updateResult.error.message}`, updateResult.error),
		);
	}

	if (updateResult.value !== null) {
		const profileResult = await upsertSourceProfileIfAvailable(
			updateResult.value,
			deps.sourceProfileRepo,
			buildSourceProfileOptions(deps, "reader", readerDoc.id),
			deps.gapQueueRepo,
		);
		if (!profileResult.ok) return err(sourceProfileIngestError("update", profileResult));
	}

	// Reset status to queued if document has moved to a new location
	if (readerDoc.location !== existing.location) {
		await deps.documentRepo.updateStatus(readerDoc.id, "queued");
	}

	return ok({ action: "updated", id: readerDoc.id });
}

function buildSourceProfileOptions(deps: IngestDeps, originHint: "reader", correlationId: string) {
	return {
		originHint,
		correlationId,
		...(deps.llmClient !== undefined && { llmClient: deps.llmClient }),
		...(deps.decisionRecordRepo !== undefined && {
			decisionRecordRepo: deps.decisionRecordRepo,
		}),
		...(deps.aiModelSettingsRepo !== undefined && {
			aiModelSettingsRepo: deps.aiModelSettingsRepo,
		}),
	};
}

function isReaderDocumentCurrent(existing: Document, readerDoc: ReaderDocument): boolean {
	const contentNowAvailable = existing.htmlContent === null && readerDoc.htmlContent !== null;
	return existing.updatedAt >= readerDoc.updatedAt && !contentNowAvailable;
}

async function emitReaderDocumentIngested(
	readerDoc: ReaderDocument,
	deps: IngestDeps,
): Promise<void> {
	const eventResult = await deps.eventRepo.create({
		type: "document_ingested",
		payload: {
			documentId: readerDoc.id,
			title: readerDoc.title,
			location: readerDoc.location,
			category: readerDoc.category,
			wordCount: readerDoc.wordCount,
		},
	});

	if (isErr(eventResult)) {
		// Log but don't fail - document was created
		console.warn(`Failed to emit document_ingested event: ${eventResult.error.message}`);
	}
}

function sourceProfileIngestError(
	action: "create" | "refresh" | "update",
	result: { readonly message: string; readonly cause: unknown },
): IngestError {
	return ingestDbError(`Failed to ${action} Source Profile: ${result.message}`, result.cause);
}

/**
 * Convert Reader API document to database format
 */
function readerDocToNewDocument(doc: ReaderDocument): NewDocument {
	return {
		id: doc.id,
		url: getReaderSourceUrl(doc),
		title: doc.title,
		author: doc.author,
		source: doc.source,
		category: doc.category as DocumentCategory,
		location: doc.location as DocumentLocation,
		modality: detectModalityFromReaderDoc(doc.category, getReaderSourceUrl(doc)),
		tags: doc.tags,
		siteName: doc.siteName,
		wordCount: doc.wordCount,
		summary: doc.summary,
		content: doc.content,
		htmlContent: doc.htmlContent,
		imageUrl: doc.imageUrl,
		readingProgress: doc.readingProgress,
		savedAt: doc.savedAt,
		publishedAt: doc.publishedDate,
		firstOpenedAt: doc.firstOpenedAt,
		lastOpenedAt: doc.lastOpenedAt,
	};
}

// =============================================================================
// Additional Ingest Functions
// =============================================================================

/**
 * Sync a single document by ID
 */
export async function syncDocument(
	documentId: string,
	deps: IngestDeps,
): Promise<Result<ProcessResult, IngestError>> {
	return syncReaderDocumentById(documentId, deps, "all");
}

/**
 * Sync a single Reader document because its ingestion tags changed.
 */
export async function syncTaggedDocument(
	documentId: string,
	deps: IngestDeps,
): Promise<Result<ProcessResult, IngestError>> {
	return syncReaderDocumentById(documentId, deps, "manual_tag");
}

async function syncReaderDocumentById(
	documentId: string,
	deps: IngestDeps,
	mode: ReaderIngestMode,
): Promise<Result<ProcessResult, IngestError>> {
	const { readerClient } = deps;

	// Fetch document from Reader
	const fetchResult = await readerClient.getDocument(documentId);

	if (isErr(fetchResult)) {
		const readerError = fetchResult.error;
		switch (readerError.code) {
			case "READER_RATE_LIMIT":
				return err(readerRateLimitError(readerError.retryAfterMs, readerError.cause));
			case "READER_AUTH_ERROR":
				return err(readerAuthError(readerError.cause));
			case "READER_API_ERROR":
				return err(readerApiError(readerError.message, readerError.statusCode, readerError.cause));
		}
	}

	const readerDoc = fetchResult.value;

	if (readerDoc === null) {
		return err(ingestValidationError(`Document not found in Reader: ${documentId}`, "documentId"));
	}

	return mode === "all"
		? processDocument(readerDoc, deps)
		: processFetchedDocument(readerDoc, mode, deps);
}

/**
 * Get ingestion statistics
 */
export async function getIngestStats(deps: Pick<IngestDeps, "documentRepo">): Promise<
	Result<
		{
			counts: Record<string, number>;
			processingCounts: Record<string, number>;
			total: number;
		},
		IngestError
	>
> {
	const { documentRepo } = deps;

	const countsResult = await documentRepo.countByStatus();

	if (isErr(countsResult)) {
		return err(
			ingestDbError(
				`Failed to get document counts: ${countsResult.error.message}`,
				countsResult.error,
			),
		);
	}

	const counts = countsResult.value;
	const processingCountsResult = await documentRepo.countByProcessingStatus();
	if (isErr(processingCountsResult)) {
		return err(
			ingestDbError(
				`Failed to get processing counts: ${processingCountsResult.error.message}`,
				processingCountsResult.error,
			),
		);
	}
	const total = Object.values(counts).reduce((sum, count) => sum + count, 0);

	return ok({ counts, processingCounts: processingCountsResult.value, total });
}
