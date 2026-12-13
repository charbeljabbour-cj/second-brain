/**
 * Document Entity
 *
 * Represents a source document from Readwise Reader.
 * This is a pure domain representation, independent of database schema.
 */

import type { DocCategory, DocLocation, DocStatus, Modality } from "../enums/index.ts";

/**
 * Unique identifier for a document (Readwise Reader document ID)
 */
export type DocId = string & { readonly __brand: "DocId" };

/**
 * Create a DocId from a string
 */
export function docId(id: string): DocId {
	return id as DocId;
}

/**
 * Document metadata from Readwise Reader
 */
export interface DocMetadata {
	readonly author: string | undefined;
	readonly sourceUrl: string | undefined;
	readonly siteName: string | undefined;
	readonly wordCount: number | undefined;
	readonly readingProgress: number;
	readonly imageUrl: string | undefined;
}

// =============================================================================
// Modality-Specific Metadata
// =============================================================================

/**
 * A segment of a transcript with timing and optional speaker info
 */
export interface TranscriptSegment {
	readonly start: number;
	readonly end: number;
	readonly text: string;
	readonly speaker?: string;
}

/**
 * Metadata for audio content (podcasts, voice notes, meeting recordings)
 */
export interface AudioMeta {
	readonly modality: "audio";
	readonly durationSec: number;
	readonly speakerCount: number;
	readonly language: string;
	readonly transcriptSegments: readonly TranscriptSegment[];
}

/**
 * Metadata for image content (screenshots, diagrams, infographics, photos)
 */
export interface ImageMeta {
	readonly modality: "image";
	readonly width: number;
	readonly height: number;
	readonly format: string;
	readonly description?: string;
	readonly altText?: string;
}

/**
 * Metadata for video content (YouTube videos, lectures, tutorials)
 */
export interface VideoMeta {
	readonly modality: "video";
	readonly durationSec: number;
	readonly sceneCount: number;
	readonly hasSubtitles: boolean;
	readonly sourcePlatform?: string;
	readonly sourceUrl?: string;
	readonly sceneEmbeddingStatus?:
		| "completed"
		| "deferred_media_unavailable"
		| "deferred_provider_error"
		| "deferred_storage_error"
		| "not_requested";
	readonly sceneEmbeddingError?: string;
	readonly sceneEmbeddingUpdatedAt?: string;
	readonly transcriptNormalization?: {
		readonly status: "not_configured" | "completed" | "partial" | "skipped";
		readonly normalizedChunkCount: number;
		readonly failedChunkCount: number;
		readonly rejectedChunkCount: number;
		readonly model?: string;
		readonly totalTokensUsed: number;
	};
}

/**
 * Metadata for visual documents with layout (PDFs, slides, handwritten notes)
 */
export interface DocumentMeta {
	readonly modality: "document";
	readonly pageCount: number;
	readonly hasTables: boolean;
	readonly hasCharts: boolean;
	readonly format: "pdf" | "pptx" | "docx";
}

/**
 * Discriminated union of modality-specific metadata.
 * Discriminated on the `modality` field.
 */
export type ModalityMeta = AudioMeta | ImageMeta | VideoMeta | DocumentMeta;

// =============================================================================
// Timestamps
// =============================================================================

/**
 * Timestamps associated with a document
 */
export interface DocTimestamps {
	readonly publishedAt: Date | undefined;
	readonly firstOpenedAt: Date | undefined;
	readonly lastOpenedAt: Date | undefined;
	readonly savedAt: Date | undefined;
	readonly createdAt: Date;
	readonly updatedAt: Date;
	readonly processedAt: Date | undefined;
}

/**
 * Document entity - represents a source document from Readwise Reader
 */
export interface Doc {
	/** Unique identifier (Readwise Reader document ID) */
	readonly id: DocId;

	/** Document title */
	readonly title: string;

	/** Document category from Reader */
	readonly category: DocCategory;

	/** Current location in Reader */
	readonly location: DocLocation;

	/** Processing status */
	readonly status: DocStatus;

	/** Content modality (text, audio, image, video, document) */
	readonly modality: Modality;

	/** User-assigned tags */
	readonly tags: readonly string[];

	/** Document content (HTML or plain text) */
	readonly content: string | undefined;

	/** AI-generated or user-provided summary */
	readonly summary: string | undefined;

	/** Last error message if status is 'error' */
	readonly lastError: string | undefined;

	/** Additional metadata */
	readonly metadata: DocMetadata;

	/** Modality-specific metadata (audio duration, image dimensions, etc.) */
	readonly modalityMetadata: ModalityMeta | undefined;

	/** Timestamps */
	readonly timestamps: DocTimestamps;
}

/**
 * Input for creating a new document
 */
export interface CreateDocInput {
	readonly id: DocId;
	readonly title: string;
	readonly category: DocCategory;
	readonly location: DocLocation;
	readonly modality?: Modality;
	readonly tags?: readonly string[];
	readonly content?: string;
	readonly summary?: string;
	readonly metadata?: Partial<DocMetadata>;
	readonly modalityMetadata?: ModalityMeta;
	readonly publishedAt?: Date;
	readonly savedAt?: Date;
}

/**
 * Create a new document entity
 */
export function createDoc(input: CreateDocInput): Doc {
	const now = new Date();

	return {
		id: input.id,
		title: input.title,
		category: input.category,
		location: input.location,
		status: "queued",
		modality: input.modality ?? "text",
		tags: input.tags ?? [],
		content: input.content,
		summary: input.summary,
		lastError: undefined,
		modalityMetadata: input.modalityMetadata,
		metadata: {
			author: input.metadata?.author,
			sourceUrl: input.metadata?.sourceUrl,
			siteName: input.metadata?.siteName,
			wordCount: input.metadata?.wordCount,
			readingProgress: input.metadata?.readingProgress ?? 0,
			imageUrl: input.metadata?.imageUrl,
		},
		timestamps: {
			publishedAt: input.publishedAt,
			firstOpenedAt: undefined,
			lastOpenedAt: undefined,
			savedAt: input.savedAt,
			createdAt: now,
			updatedAt: now,
			processedAt: undefined,
		},
	};
}

/**
 * Update document status
 */
export function updateDocStatus(doc: Doc, status: DocStatus, error?: string): Doc {
	return {
		...doc,
		status,
		lastError: error,
		timestamps: {
			...doc.timestamps,
			updatedAt: new Date(),
			processedAt:
				status === "committed" || status === "skipped" ? new Date() : doc.timestamps.processedAt,
		},
	};
}

/**
 * Check if document can be processed (is in a valid state for proposal generation)
 */
export function canProcess(doc: Doc): boolean {
	return doc.status === "queued" || doc.status === "error";
}

/**
 * Check if document has content
 */
export function hasContent(doc: Doc): boolean {
	return doc.content !== undefined && doc.content.length > 0;
}

/**
 * Get document text content, stripping HTML if necessary
 */
export function getPlainText(doc: Doc): string {
	if (doc.content === undefined) {
		return "";
	}

	// Simple HTML tag stripping (more robust implementation in services)
	return doc.content
		.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
		.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}
