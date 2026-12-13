/**
 * Reader Client Port
 *
 * Interface for Readwise Reader API operations.
 * Infrastructure layer implements this interface.
 */

import type { DocCategory, DocLocation } from "@my-second-brain/domain";
import type { Result } from "@my-second-brain/shared";
import type { ReaderApiError, ReaderAuthError, ReaderRateLimitError } from "../errors.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Reader document as returned by the API
 */
export interface ReaderDocument {
	readonly id: string;
	readonly url: string;
	readonly sourceUrl: string | null;
	readonly rawSourceUrl: string | null;
	readonly title: string;
	readonly author: string | null;
	readonly source: string | null;
	readonly category: DocCategory;
	readonly location: DocLocation;
	readonly tags: Record<string, string>;
	readonly siteName: string | null;
	readonly wordCount: number | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
	readonly publishedDate: Date | null;
	readonly summary: string | null;
	readonly imageUrl: string | null;
	readonly content: string | null;
	readonly htmlContent: string | null;
	readonly readingProgress: number;
	readonly firstOpenedAt: Date | null;
	readonly lastOpenedAt: Date | null;
	readonly savedAt: Date;
	readonly lastMovedAt: Date;
	readonly notes: string | null;
	readonly parentId: string | null;
}

/**
 * Cursor-based pagination result
 */
export interface ReaderListResult {
	readonly documents: readonly ReaderDocument[];
	readonly nextCursor: string | null;
	readonly count: number;
}

/**
 * Filter options for listing documents
 */
export interface ReaderListOptions {
	readonly location?: DocLocation | readonly DocLocation[];
	readonly category?: DocCategory | readonly DocCategory[];
	/** Only return documents that have this Reader tag */
	readonly tag?: string;
	readonly updatedAfter?: Date;
	readonly cursor?: string;
	readonly pageSize?: number;
	readonly withHtmlContent?: boolean;
	readonly withRawSourceUrl?: boolean;
}

/**
 * Update document options
 */
export interface ReaderUpdateOptions {
	readonly location?: DocLocation;
	/** Tags to set on the document (replaces the full tag list) */
	readonly tags?: readonly string[];
}

export type ReaderError = ReaderRateLimitError | ReaderAuthError | ReaderApiError;

// =============================================================================
// Port Interface
// =============================================================================

/**
 * Reader Client Port Interface
 *
 * Defines the contract for interacting with Readwise Reader API.
 * Infrastructure layer provides the concrete implementation.
 */
export interface IReaderClient {
	/**
	 * List documents from Reader with optional filters
	 */
	listDocuments(options?: ReaderListOptions): Promise<Result<ReaderListResult, ReaderError>>;

	/**
	 * Fetch all documents matching filters (handles pagination internally)
	 */
	fetchAllDocuments(
		options?: Omit<ReaderListOptions, "cursor">,
	): Promise<Result<readonly ReaderDocument[], ReaderError>>;

	/**
	 * Get a single document by ID
	 */
	getDocument(id: string): Promise<Result<ReaderDocument | null, ReaderError>>;

	/**
	 * Update a document (e.g., move to archive, add tags)
	 */
	updateDocument(
		id: string,
		options: ReaderUpdateOptions,
	): Promise<Result<ReaderDocument, ReaderError>>;

	/**
	 * Archive a document (move to archive location)
	 */
	archiveDocument(id: string): Promise<Result<ReaderDocument, ReaderError>>;

	/**
	 * Delete a document
	 */
	deleteDocument(id: string): Promise<Result<boolean, ReaderError>>;
}
