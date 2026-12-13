/**
 * Inngest Event Schemas
 *
 * Defines all events that can trigger Inngest functions.
 * Mirrors domain events for event-driven workflow orchestration.
 */

import type { ReaderIngestMode } from "@my-second-brain/app";
import type {
	ConceptSource,
	ConfidenceLevel,
	DocCategory,
	DocLocation,
} from "@my-second-brain/domain";
import { z } from "zod";

// =============================================================================
// Base Event Types
// =============================================================================

/**
 * Base event metadata included in all events
 */
export interface EventMetadata {
	/** Correlation ID for tracing related events */
	readonly correlationId: string;
	/** Source of the event (api, bot, workflow, etc.) */
	readonly source: string;
	/** Timestamp of event creation */
	readonly timestamp: string;
}

// =============================================================================
// Sync Events
// =============================================================================

/**
 * Trigger a sync from Readwise Reader
 */
export interface SyncTriggeredData {
	/** Locations to sync (new, later, shortlist, archive, feed) */
	readonly locations: readonly DocLocation[];
	/** Reader ingestion mode to use for this run */
	readonly mode?: ReaderIngestMode;
	/** Only fetch documents updated after this date */
	readonly updatedAfter?: string;
	/** Maximum documents to fetch per Reader location/tag query */
	readonly maxPerLocation?: number;
	/** Include Reader HTML content in fetched documents */
	readonly withHtmlContent?: boolean;
	/** Keep Reader videos in the Video Queue instead of starting visual processing */
	readonly deferVideosToQueue?: boolean;
	/** User who triggered the sync (if manual) */
	readonly triggeredBy?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Sync completed successfully
 */
export interface SyncCompletedData {
	/** Documents inserted */
	readonly inserted: number;
	/** Documents updated */
	readonly updated: number;
	/** Documents unchanged */
	readonly unchanged: number;
	/** Documents skipped by selected ingestion mode */
	readonly skipped?: number;
	/** Documents removed from the local knowledge base */
	readonly removed?: number;
	/** Total documents processed */
	readonly total: number;
	/** IDs of newly inserted documents */
	readonly insertedIds: readonly string[];
	/** IDs removed from the local knowledge base */
	readonly removedIds?: readonly string[];
	/** Latest update timestamp */
	readonly latestUpdate: string | null;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Document Events
// =============================================================================

/**
 * Document was ingested from Reader
 */
export interface DocumentIngestedData {
	/** Document ID */
	readonly documentId: string;
	/** Document title */
	readonly title: string;
	/** Document category */
	readonly category: DocCategory;
	/** Document location */
	readonly location: DocLocation;
	/** Word count */
	readonly wordCount?: number;
	/** Source (reader or manual) */
	readonly source: "reader" | "manual";
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Document status changed
 */
export interface DocumentStatusChangedData {
	/** Document ID */
	readonly documentId: string;
	/** Previous status */
	readonly previousStatus: string;
	/** New status */
	readonly newStatus: string;
	/** Reason for status change */
	readonly reason?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/** Request a bounded repair pass over stale or failed document processing. */
export interface DocumentProcessingReconcileRequestedData {
	/** Maximum documents to enqueue in this pass. */
	readonly limit?: number;
	/** Include newly queued records; intended for an explicit operator backfill. */
	readonly includeFresh?: boolean;
	/** Exact failed documents to retry, bypassing the automatic attempt ceiling. */
	readonly documentIds?: readonly string[];
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Proposal Events
// =============================================================================

/**
 * Request proposal generation for a document
 */
export interface ProposalRequestedData {
	/** Document ID */
	readonly documentId: string;
	/** Force regeneration even if proposal exists */
	readonly force?: boolean;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Request the no-review direct processing pipeline for a document.
 */
export interface DirectPipelineRequestedData {
	/** Document ID */
	readonly documentId: string;
	/** Force all idempotent stages to rerun */
	readonly force?: boolean;
	/** Reader system tag to apply only after the no-review pipeline is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

export type SourceReadyMaterialKind =
	| "text"
	| "html"
	| "transcript"
	| "vision_description"
	| "parsed_document";

export type SourceReadyModality = "text" | "audio" | "video" | "image" | "document";

/**
 * Source material is ready to enter the shared Knowledge Assembly workflow.
 */
export interface SourceReadyForSynthesisData {
	/** Document ID */
	readonly documentId: string;
	/** The source-backed material now available for synthesis */
	readonly sourceMaterialKind: SourceReadyMaterialKind;
	/** Document modality that produced the source material */
	readonly modality: SourceReadyModality;
	/** Force idempotent downstream stages to rerun */
	readonly force?: boolean;
	/** Reader system tag to apply only after downstream processing is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Proposals were generated for a document
 */
export interface ProposalsGeneratedData {
	/** Document ID */
	readonly documentId: string;
	/** Proposal ID */
	readonly proposalId: string;
	/** Number of valid candidates */
	readonly candidateCount: number;
	/** Model used for generation */
	readonly modelId: string;
	/** Prompt version used */
	readonly promptVersion: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Approval Events
// =============================================================================

/**
 * Candidate was approved
 */
export interface CandidateApprovedData {
	/** Proposal ID */
	readonly proposalId: string;
	/** Document ID */
	readonly documentId: string;
	/** Candidate index */
	readonly candidateIndex: number;
	/** Whether candidate was edited */
	readonly wasEdited: boolean;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Candidate was rejected
 */
export interface CandidateRejectedData {
	/** Proposal ID */
	readonly proposalId: string;
	/** Document ID */
	readonly documentId: string;
	/** Candidate index */
	readonly candidateIndex: number;
	/** Rejection reason */
	readonly reason?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Commit Events
// =============================================================================

/**
 * Request commit of approved highlights
 */
export interface CommitRequestedData {
	/** Document ID */
	readonly documentId: string;
	/** Auto-archive after commit */
	readonly autoArchive?: boolean;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Highlights were published to Readwise
 */
export interface HighlightsPublishedData {
	/** Document ID */
	readonly documentId: string;
	/** Highlight IDs from Readwise */
	readonly highlightIds: readonly string[];
	/** Number of highlights created */
	readonly count: number;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Index Events
// =============================================================================

/**
 * Request document indexing
 */
export interface IndexRequestedData {
	/** Document ID */
	readonly documentId: string;
	/** Scope: raw content or curated highlights */
	readonly scope: "raw" | "curated";
	/** Force reindexing even if already indexed */
	readonly force?: boolean;
	/** Reader system tag to apply after this indexing stage is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Document was indexed
 */
export interface IndexCompletedData {
	/** Document ID */
	readonly documentId: string;
	/** Scope: raw content or curated highlights */
	readonly scope: "raw" | "curated";
	/** Number of chunks created */
	readonly chunkCount: number;
	/** Number of highlights indexed */
	readonly highlightCount: number;
	/** Number of concepts extracted */
	readonly conceptCount: number;
	/** Reader system tag to apply after this indexing stage is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Graph Events
// =============================================================================

/**
 * Concept canonicalization is needed
 */
export interface CanonicalizationNeededData {
	/** New concept ID */
	readonly conceptId: string;
	/** Concept name */
	readonly conceptName: string;
	/** Concept source */
	readonly conceptSource: ConceptSource;
	/** Match candidates with similarity scores */
	readonly matchCandidates: readonly {
		readonly conceptId: string;
		readonly conceptName: string;
		readonly similarityScore: number;
	}[];
	/** Source document ID */
	readonly sourceDocumentId?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Concept canonicalization was resolved
 */
export interface CanonicalizationResolvedData {
	/** Concept ID */
	readonly conceptId: string;
	/** Resolution action */
	readonly action: "merged" | "created" | "pending_review";
	/** ID of concept merged into (if merged) */
	readonly mergedIntoId?: string;
	/** Confidence in resolution */
	readonly confidence: ConfidenceLevel;
	/** Resolved by AI or human */
	readonly resolvedBy: "ai" | "human";
	/** Rationale for resolution */
	readonly rationale: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Human review requested for canonicalization
 */
export interface HumanReviewRequestedData {
	/** Concept ID */
	readonly conceptId: string;
	/** Concept name */
	readonly conceptName: string;
	/** Match candidates for review */
	readonly matchCandidates: readonly {
		readonly conceptId: string;
		readonly conceptName: string;
		readonly similarityScore: number;
	}[];
	/** User ID to notify */
	readonly notifyUserId: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Notification Events
// =============================================================================

/**
 * Send a digest notification
 */
export interface DigestRequestedData {
	/** User ID to send digest to */
	readonly userId: string;
	/** Digest type */
	readonly digestType: "daily" | "weekly";
	/** Pre-formatted message to send */
	readonly message?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Reminder notification
 */
export interface ReminderData {
	/** User ID to remind */
	readonly userId: string;
	/** Reminder type */
	readonly reminderType: "pending_reviews" | "stale_proposals" | "unindexed_documents";
	/** Count of items */
	readonly itemCount: number;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Audio Processing Events
// =============================================================================

/**
 * Request audio processing for a document
 */
export interface AudioProcessRequestedData {
	/** Document ID */
	readonly documentId: string;
	/** URL to the audio file */
	readonly audioUrl: string;
	/** MIME type of the audio (e.g., "audio/mpeg", "audio/wav") */
	readonly contentType: string;
	/** Force reprocessing even if already processed */
	readonly force?: boolean;
	/** Parse with Reducto, then use the canonical structure-aware text indexer. */
	readonly canonicalTextIndex?: boolean;
	/** Language hint for transcription */
	readonly language?: string;
	/** Reader system tag to apply only after downstream processing is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Audio processing completed
 */
export interface AudioProcessCompletedData {
	/** Document ID */
	readonly documentId: string;
	/** Duration of the audio in seconds */
	readonly durationSec: number;
	/** Number of speakers detected */
	readonly speakerCount: number;
	/** Number of transcript segments created */
	readonly segmentCount: number;
	/** Number of chunks created for embedding */
	readonly chunkCount: number;
	/** Detected or specified language */
	readonly language: string;
	/** Reader system tag to apply only after downstream processing is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Image Processing Events
// =============================================================================

/**
 * Request image processing (vision analysis + embedding)
 */
export interface ImageProcessRequestedData {
	/** Document ID associated with the image */
	readonly documentId: string;
	/** URL of the image to process */
	readonly imageUrl: string;
	/** MIME type of the image (e.g., "image/jpeg", "image/png") */
	readonly mimeType?: string;
	/** Force reprocessing even if already processed */
	readonly force?: boolean;
	/** Reader system tag to apply only after downstream processing is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Image processing completed
 */
export interface ImageProcessCompletedData {
	/** Document ID */
	readonly documentId: string;
	/** Image description generated by vision model */
	readonly description: string;
	/** Number of objects identified */
	readonly objectCount: number;
	/** Whether OCR text was extracted */
	readonly hasExtractedText: boolean;
	/** Whether text embedding was generated */
	readonly hasTextEmbedding: boolean;
	/** Whether image embedding was generated */
	readonly hasImageEmbedding: boolean;
	/** Reader system tag to apply only after downstream processing is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

export interface ImageEmbeddingBackfillRequestedData {
	readonly target?: "cohere" | "voyage";
	readonly documentId: string;
	readonly pointId: string;
	readonly source:
		| { readonly kind: "url"; readonly url: string }
		| { readonly kind: "storage"; readonly storageKey: string };
	readonly contentType: string;
	readonly pointPayload: Record<string, unknown>;
	readonly correlationId: string;
}

export interface ImageEmbeddingBackfillCompletedData {
	readonly documentId: string;
	readonly pointId: string;
	readonly model: string;
	readonly dimensions: number;
	readonly createdPoint: boolean;
	readonly target?: "cohere" | "voyage";
	readonly vectorName?: "image_dense" | "image_dense_voyage_mm35";
	readonly metadata: EventMetadata;
}

export interface AllImageEmbeddingsBackfillRequestedData {
	readonly correlationId?: string;
}

// =============================================================================
// Video Processing Events
// =============================================================================

/**
 * Request video processing (scene embeddings + audio transcription)
 */
export interface VideoProcessRequestedData {
	/** Document ID associated with the video */
	readonly documentId: string;
	/** URL of the video to process (YouTube, Vimeo, or direct link) */
	readonly videoUrl: string;
	/** Source platform hint (youtube, vimeo, direct) */
	readonly sourcePlatform?: string;
	/** Force reprocessing even if already processed */
	readonly force?: boolean;
	/** Process only visual scene embeddings, leaving transcript and synthesis untouched */
	readonly sceneOnly?: boolean;
	/** Extract missing keyframes from existing scene records without rerunning TwelveLabs */
	readonly keyframesOnly?: boolean;
	/** Embed stored keyframes and repair existing scene points without reprocessing media */
	readonly keyframeImagesOnly?: boolean;
	/** Canonical source URL to keep in scene metadata when videoUrl is a temporary upload */
	readonly originalSourceUrl?: string;
	/** Language hint for audio transcription */
	readonly language?: string;
	/** Reader system tag to apply only after downstream processing is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Video processing completed
 */
export interface VideoProcessCompletedData {
	/** Document ID */
	readonly documentId: string;
	/** Video duration in seconds */
	readonly durationSec: number;
	/** Number of scene embedding segments created */
	readonly sceneCount: number;
	/** Number of audio transcript chunks embedded */
	readonly audioChunkCount: number;
	/** Whether subtitles were detected */
	readonly hasSubtitles: boolean;
	/** Source platform */
	readonly sourcePlatform: string;
	/** Detected or specified language */
	readonly language: string;
	/** Scene embedding stage status */
	readonly sceneEmbeddingStatus?:
		| "completed"
		| "deferred_media_unavailable"
		| "deferred_provider_error"
		| "deferred_storage_error"
		| "not_requested";
	/** Scene embedding error when the transcript pipeline completed without visual vectors */
	readonly sceneEmbeddingError?: string;
	/** Reader system tag to apply only after downstream processing is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Document Processing Events
// =============================================================================

/**
 * Request document processing (structured parsing + embedding)
 */
export interface DocumentProcessRequestedData {
	/** Document ID associated with the document */
	readonly documentId: string;
	/** URL of the document to process (PDF, DOCX, PPTX) */
	readonly documentUrl: string;
	/** Document format hint */
	readonly format?: "pdf" | "docx" | "pptx";
	/** Force reprocessing even if already processed */
	readonly force?: boolean;
	/** Reader system tag to apply only after downstream processing is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Document processing completed
 */
export interface DocumentProcessCompletedData {
	/** Document ID */
	readonly documentId: string;
	/** Number of pages in the document */
	readonly pageCount: number;
	/** Number of chunks created for embedding */
	readonly chunkCount: number;
	/** Whether the document contains tables */
	readonly hasTables: boolean;
	/** Whether the document contains figures/charts */
	readonly hasCharts: boolean;
	/** Whether text embeddings were generated */
	readonly hasTextEmbedding: boolean;
	/** Whether image embeddings were generated for figure pages */
	readonly hasImageEmbeddings: boolean;
	/** Document format */
	readonly format: "pdf" | "pptx" | "docx";
	/** Whether downstream indexing should use the canonical text chunker. */
	readonly canonicalTextIndex?: boolean;
	/** Reader system tag to apply only after downstream processing is complete */
	readonly readerFinalTag?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Request EPUB processing with the shared chapter-aware parser.
 *
 * Used both for EPUBs uploaded to Reader and for full-book sources attached to
 * highlights-only Readwise books.
 */
export const EpubProcessRequestedDataSchema = z
	.object({
		documentId: z.string().min(1),
		documentUrl: z.string().url(),
		origin: z.enum(["reader", "book_queue"]),
		force: z.boolean().optional(),
		readerFinalTag: z.string().min(1).optional(),
		metadata: z.object({
			correlationId: z.string().min(1),
			source: z.string().min(1),
			timestamp: z.string().min(1),
		}),
	})
	.strict();

export type EpubProcessRequestedData = z.infer<typeof EpubProcessRequestedDataSchema>;

// =============================================================================
// Embedded Image Processing Events
// =============================================================================

/**
 * An image extracted from an article's HTML content
 */
export interface EmbeddedImageData {
	/** Absolute URL of the image */
	readonly url: string;
	/** Alt text from the img tag, if any */
	readonly altText: string | null;
	/** Nearby text context (figure caption or enclosing paragraph) */
	readonly nearbyText: string | null;
}

/**
 * Request processing of images embedded within an article or email.
 * Triggered alongside pkm/proposal.requested for text documents that have embedded images.
 */
export interface EmbeddedImagesProcessRequestedData {
	/** Document ID of the parent article */
	readonly documentId: string;
	/** Extracted embedded images from the document's HTML */
	readonly images: readonly EmbeddedImageData[];
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Embedded image processing completed
 */
export interface EmbeddedImagesProcessCompletedData {
	/** Document ID of the parent article */
	readonly documentId: string;
	/** Number of images successfully processed */
	readonly processedCount: number;
	/** Number of images that failed processing */
	readonly failedCount: number;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Webhook Events
// =============================================================================

/**
 * A Reader document was tagged with an ingestion action tag.
 */
export interface ReaderDocumentTaggedData {
	/** Reader document ID */
	readonly documentId: string;
	/** Reader document URL */
	readonly documentUrl: string;
	/** Matching action tags present on the webhook payload */
	readonly matchedTags?: readonly string[];
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Highlights Sync Events
// =============================================================================

/**
 * Trigger a highlights sync from Readwise Core
 */
export interface HighlightsSyncTriggeredData {
	/** When true, fetches all highlights regardless of updatedAfter */
	readonly fullResync?: boolean;
	/** Only fetch highlights updated after this ISO date string */
	readonly updatedAfter?: string;
	/** Restrict the sync to specific Readwise user_book_id values. */
	readonly bookIds?: readonly string[];
	/** User who triggered the sync (if manual) */
	readonly triggeredBy?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Highlights sync completed successfully
 */
export interface HighlightsSyncCompletedData {
	/** Number of new source documents inserted */
	readonly booksInserted: number;
	/** Number of existing source documents updated */
	readonly booksUpdated: number;
	/** Number of sources already up-to-date */
	readonly booksUnchanged: number;
	/** Total individual highlights fetched */
	readonly highlightsTotal: number;
	/** IDs of newly inserted source documents */
	readonly insertedIds: readonly string[];
	/** IDs of updated source documents */
	readonly updatedIds: readonly string[];
	/** Event metadata */
	readonly metadata: EventMetadata;
}

// =============================================================================
// Gap Queue Events
// =============================================================================

/**
 * Request safe automatic Gap Queue processing.
 */
export interface GapQueueRunRequestedData {
	/** Maximum number of eligible queue items to inspect */
	readonly limit?: number;
	/** Optional exact queue item for owner-triggered execution */
	readonly itemId?: string;
	/** Optional source origin filter */
	readonly sourceOrigin?:
		| "reader"
		| "readwise"
		| "upload"
		| "url"
		| "podcast"
		| "video"
		| "book_highlights"
		| "chatgpt_to_readwise"
		| "future_connector"
		| "unknown";
	/** Optional exact gap type filter for targeted repair runs */
	readonly gapType?: string;
	/** User or system actor that requested the run */
	readonly triggeredBy?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Safe automatic Gap Queue processing completed.
 */
export interface GapQueueRunCompletedData {
	readonly scanned: number;
	readonly succeeded: number;
	readonly retryableFailed: number;
	readonly terminalFailed: number;
	readonly refused: number;
	readonly skippedBySourceOrigin: number;
	readonly metadata: EventMetadata;
}

// =============================================================================
// Topic Page Refresh Events
// =============================================================================

/**
 * Request bounded refresh of stale High-Value Topic Pages.
 */
export interface TopicPageRefreshRequestedData {
	/** Maximum High-Value Topics to inspect */
	readonly maxTopics?: number;
	/** Estimated-token ceiling for the run */
	readonly maxEstimatedTokens?: number;
	/** Minimum delay before the same Topic can refresh again */
	readonly minRefreshIntervalHours?: number;
	/** User or system actor that requested the refresh */
	readonly triggeredBy?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Request generation or refresh of one Topic Page.
 */
export interface TopicPageGenerateRequestedData {
	/** Topic to generate or refresh */
	readonly topicId: string;
	/** Optional source document that caused this continuation */
	readonly sourceDocumentId?: string;
	/** Reason persisted on the Topic Page and refresh state */
	readonly refreshReason: string;
	/** User or system actor that requested generation */
	readonly triggeredBy?: string;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * High-Value Topic Page refresh run completed.
 */
export interface TopicPageRefreshCompletedData {
	readonly scanned: number;
	readonly stale: number;
	readonly refreshed: number;
	readonly skippedFresh: number;
	readonly skippedBudget: number;
	readonly skippedEmpty: number;
	readonly failed: number;
	readonly pending: number;
	readonly hasMore: boolean;
	readonly estimatedTokens: number;
	readonly refreshedTopicIds: readonly string[];
	readonly metadata: EventMetadata;
}

export interface ResearchRadarRunRequestedData {
	readonly runId: string;
	readonly metadata: EventMetadata;
}

// =============================================================================
// Inngest Event Record
// =============================================================================

/**
 * All Inngest events for the PKM system
 */
export type InngestEvents = {
	// Sync events
	"pkm/sync.triggered": { data: SyncTriggeredData };
	"pkm/sync.completed": { data: SyncCompletedData };

	// Highlights sync events
	"pkm/highlights.sync_triggered": { data: HighlightsSyncTriggeredData };
	"pkm/highlights.sync_completed": { data: HighlightsSyncCompletedData };

	// Gap Queue events
	"pkm/gap_queue.run_requested": { data: GapQueueRunRequestedData };
	"pkm/gap_queue.run_completed": { data: GapQueueRunCompletedData };

	// Topic Page refresh events
	"pkm/topic_page.generate_requested": { data: TopicPageGenerateRequestedData };
	"pkm/topic_pages.refresh_requested": { data: TopicPageRefreshRequestedData };
	"pkm/topic_pages.refresh_completed": { data: TopicPageRefreshCompletedData };

	// Research Radar events
	"pkm/research_radar.run_requested": { data: ResearchRadarRunRequestedData };

	// Document events
	"pkm/document.ingested": { data: DocumentIngestedData };
	"pkm/document.status_changed": { data: DocumentStatusChangedData };
	"pkm/document_processing.reconcile_requested": {
		data: DocumentProcessingReconcileRequestedData;
	};

	// Proposal events
	"pkm/proposal.requested": { data: ProposalRequestedData };
	"pkm/proposals.generated": { data: ProposalsGeneratedData };
	"pkm/direct_pipeline.requested": { data: DirectPipelineRequestedData };
	"pkm/source.ready_for_synthesis": { data: SourceReadyForSynthesisData };

	// Approval events
	"pkm/candidate.approved": { data: CandidateApprovedData };
	"pkm/candidate.rejected": { data: CandidateRejectedData };

	// Commit events
	"pkm/commit.requested": { data: CommitRequestedData };
	"pkm/highlights.published": { data: HighlightsPublishedData };

	// Index events
	"pkm/index.requested": { data: IndexRequestedData };
	"pkm/index.completed": { data: IndexCompletedData };

	// Audio events
	"pkm/audio.process_requested": { data: AudioProcessRequestedData };
	"pkm/audio.process_completed": { data: AudioProcessCompletedData };

	// Image events
	"pkm/image.process_requested": { data: ImageProcessRequestedData };
	"pkm/image.process_completed": { data: ImageProcessCompletedData };
	"pkm/image_embedding.backfill_requested": { data: ImageEmbeddingBackfillRequestedData };
	"pkm/image_embedding.backfill_completed": { data: ImageEmbeddingBackfillCompletedData };
	"pkm/image_embeddings.backfill_all_requested": {
		data: AllImageEmbeddingsBackfillRequestedData;
	};

	// Video events
	"pkm/video.process_requested": { data: VideoProcessRequestedData };
	"pkm/video.process_completed": { data: VideoProcessCompletedData };

	// Document events (structured parsing)
	"pkm/document.process_requested": { data: DocumentProcessRequestedData };
	"pkm/document.process_completed": { data: DocumentProcessCompletedData };
	"pkm/book.epub_process_requested": { data: EpubProcessRequestedData };

	// Embedded image processing events
	"pkm/embedded_images.process_requested": { data: EmbeddedImagesProcessRequestedData };
	"pkm/embedded_images.process_completed": { data: EmbeddedImagesProcessCompletedData };

	// Graph events
	"pkm/canonicalization.needed": { data: CanonicalizationNeededData };
	"pkm/canonicalization.resolved": { data: CanonicalizationResolvedData };
	"pkm/human_review.requested": { data: HumanReviewRequestedData };

	// Notification events
	"pkm/digest.requested": { data: DigestRequestedData };
	"pkm/reminder": { data: ReminderData };

	// Webhook events
	"pkm/reader.document_tagged": { data: ReaderDocumentTaggedData };
};

// =============================================================================
// Event Factory Functions
// =============================================================================

/**
 * Create event metadata
 */
export function createEventMetadata(source: string, correlationId?: string): EventMetadata {
	return {
		correlationId: correlationId ?? generateCorrelationId(),
		source,
		timestamp: new Date().toISOString(),
	};
}

/**
 * Generate a correlation ID (UUID v4)
 */
function generateCorrelationId(): string {
	return crypto.randomUUID();
}
