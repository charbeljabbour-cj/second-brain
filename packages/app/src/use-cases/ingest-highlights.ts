/**
 * Ingest Highlights Use Case
 *
 * Fetches all highlights from the Readwise Core API (v2), groups them by
 * source book/article, and upserts them as documents in the database.
 * Each source becomes one document (modality: text, category: highlight)
 * that flows through the same proposal → commit → index pipeline as Reader docs.
 */

import { getBookSourceAttachment } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import {
	type HighlightIngestError,
	highlightIngestDbError,
	highlightIngestValidationError,
} from "../errors.ts";
import type { ILLMClient } from "../ports/llm.ts";
import {
	type IReadwiseClient,
	READWISE_SYSTEM_HIGHLIGHT_NOTE_MARKER,
	READWISE_SYSTEM_HIGHLIGHT_TAG,
	type ReadwiseHighlight,
	type ReadwiseListOptions,
} from "../ports/readwise.ts";
import type {
	Document,
	DocumentCategory,
	IAiModelSettingsRepository,
	IDecisionRecordRepository,
	IDocumentRepository,
	IEventRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	NewDocument,
} from "../ports/repositories.ts";
import type { ISnipdClient, SnipdEpisodeExport } from "../ports/snipd.ts";
import {
	type ImportedUserHighlight,
	appendImportedHighlightsAppendix,
} from "./imported-highlights.ts";
import { upsertSourceProfileIfAvailable } from "./source-profiles.ts";

const HIGHLIGHT_GROUP_BATCH_SIZE = 8;

// =============================================================================
// Types
// =============================================================================

/**
 * Metadata shape for inserted documents — used by routing step to fire
 * multimodal processing events (same shape as IngestResult.insertedDocs).
 */
export interface HighlightSyncResultDoc {
	readonly id: string;
	readonly modality: "text" | "audio";
	readonly url: string;
	readonly sourceUrl?: string;
	readonly category: "highlight" | "podcast";
	readonly htmlContent: null;
	readonly approvalMode: "direct";
}

/**
 * Input for highlight ingestion
 */
export interface IngestHighlightsInput {
	/** Only fetch highlights updated after this date (for incremental sync) */
	readonly updatedAfter?: Date;
	/** When true, ignores updatedAfter and fetches everything */
	readonly fullResync?: boolean;
	/** Restrict the sync to specific Readwise user_book_id values. */
	readonly bookIds?: readonly string[];
}

/**
 * Result of highlight ingestion
 */
export interface IngestHighlightsResult {
	/** Number of new source documents inserted */
	readonly booksInserted: number;
	/** Number of existing source documents updated (newer highlights found) */
	readonly booksUpdated: number;
	/** Number of sources already up-to-date */
	readonly booksUnchanged: number;
	/** Total individual highlights fetched from the API */
	readonly highlightsTotal: number;
	/** IDs of newly inserted source documents */
	readonly insertedIds: readonly string[];
	/** IDs of updated source documents */
	readonly updatedIds: readonly string[];
	/** Full metadata for newly inserted docs, used for routing */
	readonly insertedDocs: readonly HighlightSyncResultDoc[];
	/** New and changed documents that must run through Knowledge Assembly. */
	readonly routableDocs: readonly HighlightSyncResultDoc[];
	/** Highlights-only sources that can index imported highlights without waiting for synthesis. */
	readonly importedHighlightIndexIds: readonly string[];
}

/**
 * Dependencies for the ingest-highlights use case
 */
export interface IngestHighlightsDeps {
	readonly readwiseClient: IReadwiseClient;
	readonly documentRepo: IDocumentRepository;
	readonly eventRepo: IEventRepository;
	readonly sourceProfileRepo?: ISourceProfileRepository;
	readonly gapQueueRepo?: IGapQueueRepository;
	readonly llmClient?: ILLMClient;
	readonly decisionRecordRepo?: IDecisionRecordRepository;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
	readonly snipdClient?: ISnipdClient;
}

// =============================================================================
// Use Case Implementation
// =============================================================================

/**
 * Ingest all highlights from Readwise Core
 *
 * Fetches highlights from readwise.io/api/v2, groups by source (bookId),
 * and creates/updates documents with status "queued" (DB default).
 * New documents are routed through the proposal pipeline automatically
 * via the insertedDocs return value.
 */
export async function ingestHighlights(
	input: IngestHighlightsInput,
	deps: IngestHighlightsDeps,
): Promise<Result<IngestHighlightsResult, HighlightIngestError>> {
	// Validate: fullResync and updatedAfter are mutually exclusive
	if (input.fullResync === true && input.updatedAfter !== undefined) {
		return err(
			highlightIngestValidationError(
				"fullResync and updatedAfter are mutually exclusive — use one or the other",
				"fullResync",
			),
		);
	}

	// Build fetch options: apply updatedAfter filter unless fullResync is requested
	const fetchOptions: Omit<ReadwiseListOptions, "page"> = {
		...(input.fullResync !== true && input.updatedAfter !== undefined
			? { updatedAfter: input.updatedAfter }
			: {}),
		...(input.bookIds !== undefined && input.bookIds.length > 0 ? { bookIds: input.bookIds } : {}),
	};

	// Fetch all highlights (auto-paginated)
	const fetchResult = await deps.readwiseClient.fetchAllHighlights(fetchOptions);

	if (isErr(fetchResult)) {
		return err(fetchResult.error);
	}

	const allHighlights = fetchResult.value;
	const grouped = groupHighlightsByBook(allHighlights);
	const accumulator = createHighlightAccumulator(allHighlights.length);
	const groups = [...grouped.entries()];

	for (let start = 0; start < groups.length; start += HIGHLIGHT_GROUP_BATCH_SIZE) {
		const batch = groups.slice(start, start + HIGHLIGHT_GROUP_BATCH_SIZE);
		const batchResults = await Promise.all(
			batch.map(async ([bookId, highlights]) => ({
				bookId,
				result: await processHighlightGroup(bookId, highlights, input.fullResync === true, deps),
			})),
		);

		for (const group of batchResults) {
			if (isErr(group.result)) return group.result;
			applyHighlightGroupResult(accumulator, group.bookId, group.result.value);
		}
	}

	return ok(toIngestHighlightsResult(accumulator));
}

// =============================================================================
// Private Helpers
// =============================================================================

type HighlightGroupAction = "inserted" | "updated" | "unchanged";

interface HighlightGroupResult {
	readonly action: HighlightGroupAction;
	readonly insertedDoc?: HighlightSyncResultDoc;
	readonly routableDoc?: HighlightSyncResultDoc;
	readonly importedHighlightIndexId?: string;
}

interface HighlightAccumulator {
	booksInserted: number;
	booksUpdated: number;
	booksUnchanged: number;
	highlightsTotal: number;
	insertedIds: string[];
	updatedIds: string[];
	insertedDocs: HighlightSyncResultDoc[];
	routableDocs: HighlightSyncResultDoc[];
	importedHighlightIndexIds: string[];
}

function groupHighlightsByBook(
	highlights: readonly ReadwiseHighlight[],
): Map<string, ReadwiseHighlight[]> {
	const grouped = new Map<string, ReadwiseHighlight[]>();
	for (const h of highlights) {
		if (h.bookId === null || isSystemGeneratedHighlight(h)) continue;
		const existing = grouped.get(h.bookId);
		if (existing !== undefined) {
			existing.push(h);
		} else {
			grouped.set(h.bookId, [h]);
		}
	}
	return grouped;
}

function isSystemGeneratedHighlight(highlight: ReadwiseHighlight): boolean {
	const note = highlight.note?.trim() ?? "";
	return (
		highlight.tags.includes(READWISE_SYSTEM_HIGHLIGHT_TAG) ||
		note.includes(READWISE_SYSTEM_HIGHLIGHT_NOTE_MARKER) ||
		note.startsWith("Auto-approved by direct Reader tag pipeline.")
	);
}

function createHighlightAccumulator(highlightsTotal: number): HighlightAccumulator {
	return {
		booksInserted: 0,
		booksUpdated: 0,
		booksUnchanged: 0,
		highlightsTotal,
		insertedIds: [],
		updatedIds: [],
		insertedDocs: [],
		routableDocs: [],
		importedHighlightIndexIds: [],
	};
}

async function processHighlightGroup(
	bookId: string,
	highlights: readonly ReadwiseHighlight[],
	forceEnrichment: boolean,
	deps: IngestHighlightsDeps,
): Promise<Result<HighlightGroupResult, HighlightIngestError>> {
	const docId = `readwise_book_${bookId}`;

	const existingResult = await deps.documentRepo.findById(docId);
	if (isErr(existingResult)) {
		return err(
			highlightIngestDbError(
				`Failed to check existing document ${docId}: ${existingResult.error.message}`,
				existingResult.error,
			),
		);
	}

	const existing = existingResult.value;
	if (existing === null) {
		const snipdExport = await fetchSnipdExport(highlights, deps.snipdClient);
		return insertHighlightDocument(bookId, highlights, snipdExport, deps);
	}
	if (isBookNewer(existing, highlights)) {
		const snipdExport = await fetchSnipdExport(highlights, deps.snipdClient);
		return updateHighlightDocument(docId, highlights, snipdExport, existing, deps);
	}
	if (forceEnrichment && isPodcastHighlightGroup(highlights) && deps.snipdClient !== undefined) {
		const snipdExport = await fetchSnipdExport(highlights, deps.snipdClient);
		if (snipdExport !== null) {
			return updateHighlightDocument(docId, highlights, snipdExport, existing, deps);
		}
	}
	return refreshUnchangedHighlightProfile(docId, existing, forceEnrichment, deps);
}

async function insertHighlightDocument(
	bookId: string,
	highlights: readonly ReadwiseHighlight[],
	snipdExport: SnipdEpisodeExport | null,
	deps: IngestHighlightsDeps,
): Promise<Result<HighlightGroupResult, HighlightIngestError>> {
	const docId = `readwise_book_${bookId}`;
	const createResult = await deps.documentRepo.create(
		buildBookDocument(bookId, highlights, snipdExport),
	);
	if (isErr(createResult)) {
		return err(
			highlightIngestDbError(
				`Failed to create document ${docId}: ${createResult.error.message}`,
				createResult.error,
			),
		);
	}

	const profileResult = await upsertSourceProfileIfAvailable(
		createResult.value,
		deps.sourceProfileRepo,
		buildHighlightSourceProfileOptions(deps, docId),
		deps.gapQueueRepo,
	);
	if (!profileResult.ok) return err(sourceProfileHighlightError("create", docId, profileResult));

	await emitHighlightIngestedEvent(docId, highlights, deps);
	tagHighlightsSynced(highlights, deps);

	return ok({
		action: "inserted",
		insertedDoc: buildRoutableHighlightDocument(docId, bookId, highlights, snipdExport),
		routableDoc: buildRoutableHighlightDocument(docId, bookId, highlights, snipdExport),
		...(hasHighlightsOnlyCoverage(createResult.value) && { importedHighlightIndexId: docId }),
	});
}

async function updateHighlightDocument(
	docId: string,
	highlights: readonly ReadwiseHighlight[],
	snipdExport: SnipdEpisodeExport | null,
	existing: Document,
	deps: IngestHighlightsDeps,
): Promise<Result<HighlightGroupResult, HighlightIngestError>> {
	const bookId = getBookIdFromDocumentId(docId);
	const document = buildBookDocument(bookId, highlights, snipdExport, existing);
	const updateResult = await deps.documentRepo.update(docId, {
		url: document.url,
		title: document.title,
		author: document.author,
		source: document.source,
		category: document.category,
		modality: document.modality,
		modalityMetadata: document.modalityMetadata,
		tags: document.tags,
		wordCount: document.wordCount,
		content: document.content,
	});
	if (isErr(updateResult)) {
		return err(
			highlightIngestDbError(
				`Failed to update document ${docId}: ${updateResult.error.message}`,
				updateResult.error,
			),
		);
	}

	if (updateResult.value !== null) {
		const profileResult = await upsertSourceProfileIfAvailable(
			updateResult.value,
			deps.sourceProfileRepo,
			buildHighlightSourceProfileOptions(deps, docId),
			deps.gapQueueRepo,
		);
		if (!profileResult.ok) return err(sourceProfileHighlightError("update", docId, profileResult));
	}
	const queued = await deps.documentRepo.updateProcessingStatus(docId, "queued");
	if (isErr(queued)) {
		return err(
			highlightIngestDbError(
				`Failed to queue document processing for ${docId}: ${queued.error.message}`,
				queued.error,
			),
		);
	}

	tagHighlightsSynced(highlights, deps);
	return ok({
		action: "updated",
		routableDoc: buildRoutableHighlightDocument(docId, bookId, highlights, snipdExport, existing),
		...(hasHighlightsOnlyCoverage(document) && { importedHighlightIndexId: docId }),
	});
}

async function refreshUnchangedHighlightProfile(
	docId: string,
	existing: Document,
	forceReindex: boolean,
	deps: IngestHighlightsDeps,
): Promise<Result<HighlightGroupResult, HighlightIngestError>> {
	const profileResult = await upsertSourceProfileIfAvailable(
		existing,
		deps.sourceProfileRepo,
		buildHighlightSourceProfileOptions(deps, docId),
		deps.gapQueueRepo,
	);
	if (!profileResult.ok) return err(sourceProfileHighlightError("refresh", docId, profileResult));
	return ok({
		action: "unchanged",
		...(forceReindex && hasHighlightsOnlyCoverage(existing) && { importedHighlightIndexId: docId }),
	});
}

async function emitHighlightIngestedEvent(
	docId: string,
	highlights: readonly ReadwiseHighlight[],
	deps: IngestHighlightsDeps,
): Promise<void> {
	const eventResult = await deps.eventRepo.create({
		type: "document_ingested",
		payload: {
			documentId: docId,
			title: getBookTitle(highlights),
			location: "later",
			category: getDocumentCategory(highlights),
			source: "readwise",
		},
	});
	if (isErr(eventResult)) {
		console.warn(
			`Failed to emit document_ingested event for ${docId}: ${eventResult.error.message}`,
		);
	}
}

function tagHighlightsSynced(
	highlights: readonly ReadwiseHighlight[],
	deps: IngestHighlightsDeps,
): void {
	void Promise.allSettled(highlights.map((h) => deps.readwiseClient.addTags(h.id, ["pkm-synced"])));
}

function buildHighlightSourceProfileOptions(deps: IngestHighlightsDeps, correlationId: string) {
	return {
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

function sourceProfileHighlightError(
	action: "create" | "refresh" | "update",
	docId: string,
	result: { readonly message: string; readonly cause: unknown },
): HighlightIngestError {
	return highlightIngestDbError(
		`Failed to ${action} Source Profile for ${docId}: ${result.message}`,
		result.cause,
	);
}

function applyHighlightGroupResult(
	accumulator: HighlightAccumulator,
	bookId: string,
	result: HighlightGroupResult,
): void {
	if (result.importedHighlightIndexId !== undefined) {
		accumulator.importedHighlightIndexIds.push(result.importedHighlightIndexId);
	}
	switch (result.action) {
		case "inserted":
			accumulator.booksInserted++;
			accumulator.insertedIds.push(`readwise_book_${bookId}`);
			if (result.insertedDoc !== undefined) accumulator.insertedDocs.push(result.insertedDoc);
			if (result.routableDoc !== undefined) accumulator.routableDocs.push(result.routableDoc);
			break;
		case "updated":
			accumulator.booksUpdated++;
			accumulator.updatedIds.push(`readwise_book_${bookId}`);
			if (result.routableDoc !== undefined) accumulator.routableDocs.push(result.routableDoc);
			break;
		case "unchanged":
			accumulator.booksUnchanged++;
			break;
	}
}

function toIngestHighlightsResult(accumulator: HighlightAccumulator): IngestHighlightsResult {
	return {
		booksInserted: accumulator.booksInserted,
		booksUpdated: accumulator.booksUpdated,
		booksUnchanged: accumulator.booksUnchanged,
		highlightsTotal: accumulator.highlightsTotal,
		insertedIds: accumulator.insertedIds,
		updatedIds: accumulator.updatedIds,
		insertedDocs: accumulator.insertedDocs,
		routableDocs: accumulator.routableDocs,
		importedHighlightIndexIds: accumulator.importedHighlightIndexIds,
	};
}

function hasHighlightsOnlyCoverage(document: Pick<Document, "modalityMetadata">): boolean {
	return document.modalityMetadata?.["sourceCoverage"] === "highlights_only";
}

/**
 * Determine whether any highlight in the group is newer than our stored document.
 */
function isBookNewer(existing: Document, highlights: readonly ReadwiseHighlight[]): boolean {
	const maxUpdatedAt = highlights.reduce<Date | null>((max, h) => {
		if (max === null || h.updatedAt > max) return h.updatedAt;
		return max;
	}, null);
	return maxUpdatedAt !== null && maxUpdatedAt > existing.updatedAt;
}

/**
 * Build the NewDocument record for a source (book/article/etc.)
 */
type HighlightDocument = NewDocument &
	Required<
		Pick<
			NewDocument,
			"author" | "source" | "modality" | "modalityMetadata" | "tags" | "wordCount" | "content"
		>
	>;

function buildBookDocument(
	bookId: string,
	highlights: readonly ReadwiseHighlight[],
	snipdExport: SnipdEpisodeExport | null,
	existing?: Document,
): HighlightDocument {
	const podcast = isPodcastHighlightGroup(highlights);
	const context = buildPodcastDocumentContext(highlights, snipdExport, existing);
	const importedHighlights = highlights.map(toImportedHighlightMetadata);
	const completedBookSource =
		!podcast && getBookSourceAttachment(existing?.modalityMetadata)?.status === "completed";
	const content =
		completedBookSource && existing?.content !== null && existing?.content !== undefined
			? appendImportedHighlightsAppendix(existing.content, importedHighlights)
			: context.content;
	const sourceCoverage = resolveHighlightSourceCoverage(
		podcast,
		context.hasFullTranscript,
		snipdExport !== null,
		completedBookSource,
	);
	return {
		id: `readwise_book_${bookId}`,
		url: getBookUrl(bookId, highlights),
		title: getBookTitle(highlights),
		author: highlights.find((h) => h.author !== null)?.author ?? null,
		source: podcast ? getBookSource(highlights) : "readwise",
		category:
			completedBookSource && existing !== undefined
				? existing.category
				: (getDocumentCategory(highlights) as DocumentCategory),
		location: "later",
		modality:
			completedBookSource && existing !== undefined
				? existing.modality
				: context.sourceAudioUrl === undefined
					? "text"
					: "audio",
		modalityMetadata: {
			...(completedBookSource ? existing?.modalityMetadata : context.preservedMetadata),
			readwiseBookId: bookId,
			readwiseCategory:
				highlights.find((highlight) => highlight.category !== null)?.category ?? null,
			readwiseSource:
				highlights.find((highlight) => highlight.sourceType !== null)?.sourceType ?? null,
			readwiseHighlights: importedHighlights,
			sourceCoverage,
			...(podcast && {
				transcriptCoverage: context.hasFullTranscript ? "full" : "snippets",
			}),
			...(context.sourceAudioUrl !== undefined && { sourceAudioUrl: context.sourceAudioUrl }),
			...(context.sourceFeedUrl !== undefined && { sourceFeedUrl: context.sourceFeedUrl }),
			...(snipdExport !== null && {
				snipdEpisodeId: snipdExport.episodeId,
				snipdExportMetadata: snipdExport.metadata,
			}),
		},
		content,
		wordCount: content.split(/\s+/).filter(Boolean).length,
		htmlContent: null,
		savedAt: new Date(),
		tags:
			completedBookSource && existing !== undefined
				? existing.tags
				: podcast
					? { podcast: "podcast", snipd: "snipd" }
					: {},
	};
}

function resolveHighlightSourceCoverage(
	podcast: boolean,
	hasFullTranscript: boolean,
	hasSnipdExport: boolean,
	hasCompletedBookSource: boolean,
):
	| "full_book_source"
	| "full_transcript"
	| "snipd_export"
	| "snippet_transcripts"
	| "highlights_only" {
	if (!podcast) return hasCompletedBookSource ? "full_book_source" : "highlights_only";
	if (hasFullTranscript) return "full_transcript";
	return hasSnipdExport ? "snipd_export" : "snippet_transcripts";
}

function buildPodcastDocumentContext(
	highlights: readonly ReadwiseHighlight[],
	snipdExport: SnipdEpisodeExport | null,
	existing: Document | undefined,
): {
	readonly hasFullTranscript: boolean;
	readonly sourceAudioUrl: string | undefined;
	readonly sourceFeedUrl: string | undefined;
	readonly preservedMetadata: Record<string, unknown>;
	readonly content: string;
} {
	const existingMetadata = existing?.modalityMetadata ?? null;
	const acquiredTranscript = snipdExport?.transcript;
	const hasFullTranscript =
		acquiredTranscript !== undefined || existingMetadata?.["transcriptCoverage"] === "full";
	const sourceAudioUrl =
		snipdExport?.audioUrl ?? getMetadataString(existingMetadata, "sourceAudioUrl");
	const sourceFeedUrl =
		snipdExport?.feedUrl ?? getMetadataString(existingMetadata, "sourceFeedUrl");
	const importedContent = buildBookContent(highlights, snipdExport);
	const existingFullTranscript =
		acquiredTranscript === undefined && hasFullTranscript
			? extractFullEpisodeTranscript(existing?.content ?? null)
			: null;
	const fullTranscript = acquiredTranscript?.transcript ?? existingFullTranscript;
	return {
		hasFullTranscript,
		sourceAudioUrl,
		sourceFeedUrl,
		preservedMetadata: {
			...(hasFullTranscript && existingMetadata !== null ? existingMetadata : {}),
			...(acquiredTranscript !== undefined && {
				transcriptSegments: acquiredTranscript.segments,
				...(acquiredTranscript.chapters !== undefined && {
					transcriptChapters: acquiredTranscript.chapters,
				}),
				durationSec: acquiredTranscript.durationSec,
				speakerCount: acquiredTranscript.speakerCount,
				language: acquiredTranscript.language,
				transcriptProvider: acquiredTranscript.provider,
				transcriptSourceUrl: acquiredTranscript.sourceUrl,
			}),
		},
		content:
			fullTranscript === null || fullTranscript === undefined
				? importedContent
				: appendFullEpisodeTranscript(importedContent, fullTranscript),
	};
}

function getMetadataString(
	metadata: Record<string, unknown> | null,
	key: string,
): string | undefined {
	const value = metadata?.[key];
	return typeof value === "string" ? value : undefined;
}

/**
 * Build the `---`-delimited content string for a source document.
 * Each highlight becomes an atomic chunk for the chunker.
 */
function buildBookContent(
	highlights: readonly ReadwiseHighlight[],
	snipdExport: SnipdEpisodeExport | null,
): string {
	const title = getBookTitle(highlights);
	const author = highlights.find((h) => h.author !== null)?.author ?? null;
	const sourceType = highlights.find((h) => h.sourceType !== null)?.sourceType ?? null;

	const lines: string[] = [];
	const podcast = isPodcastHighlightGroup(highlights);
	lines.push(`[${podcast ? "Podcast snippets" : "Highlights"} from: ${title}]`);
	if (author !== null) lines.push(`[Author: ${author}]`);
	if (sourceType !== null) lines.push(`[Source: ${sourceType}]`);
	lines.push("");

	for (const highlight of highlights) lines.push(...formatHighlightContent(highlight, podcast));

	const importedHighlights = lines.join("\n");
	return snipdExport === null
		? importedHighlights
		: `${snipdExport.content.trim()}\n\n## Imported Readwise highlights\n\n${importedHighlights}`;
}

function formatHighlightContent(highlight: ReadwiseHighlight, podcast: boolean): readonly string[] {
	const lines = ["---", ""];
	if (podcast) {
		lines.push(`[User highlight: ${highlight.id}]`);
		if (highlight.locationType === "time_offset" && highlight.location !== null) {
			lines.push(`[Start: ${formatTimeOffset(highlight.location)}]`);
		}
		if (highlight.highlightUrl !== null) lines.push(`[Snip: ${highlight.highlightUrl}]`);
		lines.push(extractPodcastTranscript(highlight.text));
	} else {
		lines.push(`"${highlight.text}"`);
	}
	if (highlight.note !== null) lines.push(`Note: ${highlight.note}`);
	if (highlight.location !== null) lines.push(`Location: ${highlight.location}`);
	if (highlight.highlightedAt !== null) {
		lines.push(`Highlighted: ${formatHighlightDate(highlight.highlightedAt)}`);
	}
	lines.push("");
	return lines;
}

function formatHighlightDate(date: Date): string {
	return date.toLocaleDateString("en-US", {
		year: "numeric",
		month: "short",
		day: "numeric",
	});
}

async function fetchSnipdExport(
	highlights: readonly ReadwiseHighlight[],
	client: ISnipdClient | undefined,
): Promise<SnipdEpisodeExport | null> {
	if (client === undefined || !isPodcastHighlightGroup(highlights)) return null;
	const episodeId = getSnipdEpisodeId(highlights);
	if (episodeId === null) return null;

	const result = await client.exportEpisode(episodeId);
	if (isErr(result)) {
		console.warn(`Failed to enrich Snipd episode ${episodeId}: ${result.error.message}`);
		return null;
	}
	return result.value;
}

function getSnipdEpisodeId(highlights: readonly ReadwiseHighlight[]): string | null {
	for (const value of highlights.flatMap((highlight) => [
		highlight.sourceUrl,
		highlight.highlightUrl,
	])) {
		if (value === null) continue;
		const match = value.match(/share\.snipd\.com\/episode\/([0-9a-f-]{36})(?:[/?#]|$)/i);
		if (match?.[1] !== undefined) return match[1];
	}
	return null;
}

function buildRoutableHighlightDocument(
	docId: string,
	bookId: string,
	highlights: readonly ReadwiseHighlight[],
	snipdExport: SnipdEpisodeExport | null,
	existing?: Document,
): HighlightSyncResultDoc {
	const existingHasFullTranscript = existing?.modalityMetadata?.["transcriptCoverage"] === "full";
	const acquiredFullTranscript = snipdExport?.transcript !== undefined;
	const audioUrl =
		snipdExport?.audioUrl ??
		(typeof existing?.modalityMetadata?.["sourceAudioUrl"] === "string"
			? existing.modalityMetadata["sourceAudioUrl"]
			: undefined);
	return {
		id: docId,
		modality:
			audioUrl !== undefined && !existingHasFullTranscript && !acquiredFullTranscript
				? "audio"
				: "text",
		url: getBookUrl(bookId, highlights),
		...(audioUrl !== undefined &&
			!existingHasFullTranscript &&
			!acquiredFullTranscript && { sourceUrl: audioUrl }),
		category: getDocumentCategory(highlights),
		htmlContent: null,
		approvalMode: "direct",
	};
}

const FULL_EPISODE_TRANSCRIPT_HEADING = "## Full episode transcript";

function extractFullEpisodeTranscript(content: string | null): string | null {
	if (content === null) return null;
	const headingIndex = content.indexOf(FULL_EPISODE_TRANSCRIPT_HEADING);
	if (headingIndex < 0) return null;
	const transcript = content.slice(headingIndex + FULL_EPISODE_TRANSCRIPT_HEADING.length).trim();
	return transcript.length > 0 ? transcript : null;
}

function appendFullEpisodeTranscript(content: string, transcript: string): string {
	return `${content.trim()}\n\n${FULL_EPISODE_TRANSCRIPT_HEADING}\n\n${transcript.trim()}`;
}

function getDocumentCategory(highlights: readonly ReadwiseHighlight[]): "highlight" | "podcast" {
	return isPodcastHighlightGroup(highlights) ? "podcast" : "highlight";
}

function isPodcastHighlightGroup(highlights: readonly ReadwiseHighlight[]): boolean {
	return highlights.some(
		(highlight) =>
			highlight.category?.toLowerCase() === "podcasts" ||
			highlight.sourceType?.toLowerCase() === "snipd",
	);
}

function getBookSource(highlights: readonly ReadwiseHighlight[]): string {
	return highlights.find((highlight) => highlight.sourceType !== null)?.sourceType ?? "readwise";
}

function toImportedHighlightMetadata(highlight: ReadwiseHighlight): ImportedUserHighlight {
	return {
		id: highlight.id,
		text: extractPodcastTranscript(highlight.text),
		rawText: highlight.text,
		note: highlight.note,
		startSec: highlight.locationType === "time_offset" ? highlight.location : null,
		location: highlight.location,
		locationType: highlight.locationType,
		url: highlight.highlightUrl,
		highlightedAt: highlight.highlightedAt?.toISOString() ?? null,
		tags: highlight.tags,
		origin: "user_highlight",
	};
}

function extractPodcastTranscript(text: string): string {
	const match = text.match(/(?:^|\n)Transcript:\s*([\s\S]+)$/i);
	return (match?.[1] ?? text).trim();
}

function formatTimeOffset(seconds: number): string {
	const rounded = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(rounded / 3600);
	const minutes = Math.floor((rounded % 3600) / 60);
	const remaining = rounded % 60;
	return hours > 0
		? `${hours}:${minutes.toString().padStart(2, "0")}:${remaining.toString().padStart(2, "0")}`
		: `${minutes}:${remaining.toString().padStart(2, "0")}`;
}

function getBookIdFromDocumentId(documentId: string): string {
	return documentId.replace(/^readwise_book_/, "");
}

/**
 * Derive the canonical URL for a source document.
 * Uses the first non-null sourceUrl from the highlights, falling back to
 * the Readwise book review page.
 */
function getBookUrl(bookId: string, highlights: readonly ReadwiseHighlight[]): string {
	const sourceUrl = highlights.find((h) => h.sourceUrl !== null)?.sourceUrl ?? null;
	return sourceUrl ?? `https://readwise.io/bookreview/${bookId}`;
}

/**
 * Derive the display title from highlights metadata.
 */
function getBookTitle(highlights: readonly ReadwiseHighlight[]): string {
	return highlights.find((h) => h.title !== null)?.title ?? "Untitled";
}
