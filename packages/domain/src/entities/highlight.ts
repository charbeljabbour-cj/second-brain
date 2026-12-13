/**
 * Highlight Entity
 *
 * Represents a curated highlight extracted from a document.
 * Highlights are verbatim text passages that have been approved by the user.
 */

import type { DocId } from "./doc.ts";

/**
 * Unique identifier for a highlight
 */
export type HighlightId = string & { readonly __brand: "HighlightId" };

/**
 * Create a HighlightId from a string
 */
export function highlightId(id: string): HighlightId {
	return id as HighlightId;
}

/**
 * Text position within a document
 */
export interface TextPosition {
	/** Character offset from start of document content */
	readonly charStart: number;
	/** Character offset to end of text (exclusive) */
	readonly charEnd: number;
}

/**
 * Hash of the highlight text for validation
 * Format: SHA-1 hash of the verbatim text
 */
export type TextHash = string & { readonly __brand: "TextHash" };

/**
 * Create a TextHash from a string
 */
export function textHash(hash: string): TextHash {
	return hash as TextHash;
}

/**
 * Provenance information for AI-generated content
 */
export interface Provenance {
	/** AI model that generated this content */
	readonly modelId: string;
	/** Version of the prompt/method used */
	readonly promptVersion: string;
	/** Confidence score (0-1) */
	readonly confidence: number;
	/** Optional rationale for the extraction */
	readonly rationale: string | undefined;
	/** Timestamp of generation */
	readonly generatedAt: Date;
}

/**
 * Highlight entity - a curated text passage from a document
 */
export interface Highlight {
	/** Unique identifier */
	readonly id: HighlightId;

	/** Parent document ID */
	readonly documentId: DocId;

	/** The verbatim text of the highlight */
	readonly text: string;

	/** Position within the document */
	readonly position: TextPosition;

	/** Hash for verbatim validation */
	readonly textHash: TextHash;

	/** User-assigned tags */
	readonly tags: readonly string[];

	/** User note attached to the highlight */
	readonly note: string | undefined;

	/** AI provenance (if AI-generated) */
	readonly provenance: Provenance | undefined;

	/** Readwise highlight ID after publishing */
	readonly readwiseId: string | undefined;

	/** Timestamps */
	readonly createdAt: Date;
	readonly publishedAt: Date | undefined;
}

/**
 * Input for creating a highlight from an approved proposal
 */
export interface CreateHighlightInput {
	readonly id: HighlightId;
	readonly documentId: DocId;
	readonly text: string;
	readonly position: TextPosition;
	readonly textHash: TextHash;
	readonly tags?: readonly string[];
	readonly note?: string;
	readonly provenance?: Provenance;
}

/**
 * Create a new highlight entity
 */
export function createHighlight(input: CreateHighlightInput): Highlight {
	return {
		id: input.id,
		documentId: input.documentId,
		text: input.text,
		position: input.position,
		textHash: input.textHash,
		tags: input.tags ?? [],
		note: input.note,
		provenance: input.provenance,
		readwiseId: undefined,
		createdAt: new Date(),
		publishedAt: undefined,
	};
}

/**
 * Mark highlight as published to Readwise
 */
export function markPublished(highlight: Highlight, readwiseId: string): Highlight {
	return {
		...highlight,
		readwiseId,
		publishedAt: new Date(),
	};
}

/**
 * Get the length of the highlight text
 */
export function getHighlightLength(highlight: Highlight): number {
	return highlight.text.length;
}

/**
 * Check if highlight has been published to Readwise
 */
export function isPublished(highlight: Highlight): boolean {
	return highlight.readwiseId !== undefined;
}
