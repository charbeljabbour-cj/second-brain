/**
 * Embedding Client Port
 *
 * Interface for text embedding operations.
 * Infrastructure layer implements this interface using Voyage AI or OpenRouter embeddings.
 */

import type { Result } from "@my-second-brain/shared";
import type { EmbeddingError } from "../errors.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Model identifiers for embeddings
 */
export type EmbeddingModel =
	| "text-embedding-3-large"
	| "text-embedding-3-small"
	| "text-embedding-ada-002"
	| "voyage-3.5"
	| "voyage-4-large";

/**
 * Single embedding result
 */
export interface EmbeddingResult {
	readonly vector: readonly number[];
	readonly model: string;
	readonly dimensions: number;
}

/**
 * Batch embedding result
 */
export interface BatchEmbeddingResult {
	readonly embeddings: readonly EmbeddingResult[];
	readonly model: string;
	readonly totalTokens: number;
}

/**
 * Options for embedding generation
 */
export interface EmbeddingOptions {
	readonly model?: EmbeddingModel;
	readonly dimensions?: number;
}

/**
 * Provider-neutral failure returned while embedding a retrieval query.
 *
 * Multimodal providers use different error codes, but the application layer
 * only needs stable diagnostic fields to report a failed modality safely.
 */
export interface QueryEmbeddingError {
	readonly message: string;
	readonly model?: string;
	readonly cause?: unknown;
}

// =============================================================================
// Port Interface
// =============================================================================

/**
 * Embedding Client Port Interface
 *
 * Defines the contract for embedding operations.
 * Infrastructure layer provides the concrete implementation via Voyage AI or OpenRouter.
 */
export interface IEmbeddingClient {
	/**
	 * Generate embedding for a single text
	 */
	embed(text: string, options?: EmbeddingOptions): Promise<Result<EmbeddingResult, EmbeddingError>>;

	/**
	 * Generate embeddings for multiple texts in batch
	 */
	embedBatch(
		texts: readonly string[],
		options?: EmbeddingOptions,
	): Promise<Result<BatchEmbeddingResult, EmbeddingError>>;

	/**
	 * Get the default model's vector dimensions
	 */
	getDefaultDimensions(): number;

	/**
	 * Get the current model being used
	 */
	getModel(): EmbeddingModel;
}

/**
 * Embeds search queries in one specific model/vector space.
 *
 * A client registered for a named vector must use the exact model family,
 * version, dimensions, and query input mode that correspond to the vectors
 * stored in that Qdrant slot.
 */
export interface IQueryEmbeddingClient {
	embedQuery(text: string): Promise<Result<EmbeddingResult, QueryEmbeddingError>>;
	getDefaultDimensions(): number;
	getModel(): string;
}
