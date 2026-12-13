/**
 * Reranker Client Port
 *
 * Interface for reranking search results.
 * Infrastructure layer implements this interface (ZeroEntropy zerank-2, Cohere legacy).
 */

import type { Result } from "@my-second-brain/shared";
import type { RerankError } from "../errors.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Document to be reranked
 */
export interface RerankDocument {
	readonly id: string;
	readonly text: string;
	readonly metadata?: Record<string, unknown>;
}

/**
 * Reranked result with score
 */
export interface RerankResult {
	readonly id: string;
	readonly text: string;
	readonly score: number;
	readonly index: number;
	readonly metadata?: Record<string, unknown>;
}

/**
 * Options for reranking
 */
export interface RerankOptions {
	readonly model?: string;
	readonly topN?: number;
	readonly returnDocuments?: boolean;
}

/**
 * Response from reranking
 */
export interface RerankResponse {
	readonly results: readonly RerankResult[];
	readonly model: string;
}

// =============================================================================
// Port Interface
// =============================================================================

/**
 * Reranker Client Port Interface
 *
 * Defines the contract for reranking operations.
 * Infrastructure layer provides the concrete implementation (default: ZeroEntropy zerank-2).
 */
export interface IRerankClient {
	/**
	 * Rerank documents based on relevance to query
	 */
	rerank(
		query: string,
		documents: readonly RerankDocument[],
		options?: RerankOptions,
	): Promise<Result<RerankResponse, RerankError>>;
}
