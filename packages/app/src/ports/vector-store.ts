/**
 * Vector Store Port
 *
 * Interface for vector database operations.
 * Infrastructure layer implements this interface using Qdrant.
 */

import type { NamedVectorType, PointType, SparseVector } from "@my-second-brain/domain";
import type { Result } from "@my-second-brain/shared";
import type { VectorStoreError } from "../errors.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Point payload stored in vector DB
 */
export interface VectorPointPayload {
	readonly pointType: PointType;
	readonly documentId: string;
	readonly chunkId?: string;
	readonly highlightId?: string;
	readonly text: string;
	readonly charStart?: number;
	readonly charEnd?: number;
	readonly tokenCount?: number;
	readonly section?: string;
	readonly tags?: readonly string[];
	readonly concepts?: readonly string[];
	readonly createdAt: Date;
	/** Document last-updated timestamp (for temporal filtering) */
	readonly updatedAt?: Date;
	/** Document category from Readwise Reader (for category filtering) */
	readonly category?: string;
	/** Document location in Readwise Reader (for location filtering) */
	readonly location?: string;
	readonly metadata?: Record<string, unknown>;
	/** LLM-generated summary of the chunk content */
	readonly summary?: string;
	/** LLM-generated keywords for the chunk */
	readonly keywords?: readonly string[];
	/** LLM-generated hypothetical questions the chunk answers (HyDE) */
	readonly hypotheticalQuestions?: readonly string[];
}

/**
 * Point to upsert into vector store
 */
export interface VectorPoint {
	readonly id: string;
	readonly vector: readonly number[];
	readonly payload: VectorPointPayload;
	/** Optional BM25 sparse vector for keyword search */
	readonly sparseVector?: SparseVector;
}

/**
 * Point to upsert into a named-vector collection.
 */
export interface NamedVectorPoint {
	readonly id: string;
	readonly vectors: Record<string, readonly number[]>;
	readonly payload: Record<string, unknown>;
	/** Optional BM25 sparse vector for keyword search over text-bearing points */
	readonly sparseVector?: SparseVector;
}

/**
 * Partial named-vector update for an existing point.
 *
 * Unlike an upsert, this preserves every unspecified named vector already stored
 * on the point.
 */
export interface NamedVectorUpdatePoint {
	readonly id: string;
	readonly vectors: Record<string, readonly number[]>;
}

export type VectorSnapshot = readonly number[] | Record<string, readonly number[] | SparseVector>;

/**
 * Search result from vector store
 */
export interface VectorSearchResult {
	readonly id: string;
	readonly score: number;
	readonly payload: VectorPointPayload;
	readonly vector?: VectorSnapshot;
}

/**
 * Date range filter for temporal queries.
 * At least one of `from` or `to` should be provided.
 */
export interface DateRangeFilter {
	/** Inclusive lower bound */
	readonly from?: Date;
	/** Inclusive upper bound */
	readonly to?: Date;
}

/**
 * Filter conditions for vector search
 */
export interface VectorFilter {
	readonly pointType?: PointType | readonly PointType[];
	readonly documentId?: string | readonly string[];
	readonly tags?: readonly string[];
	readonly concepts?: readonly string[];
	/** Filter by document updatedAt timestamp range */
	readonly dateRange?: DateRangeFilter;
	/** Filter by document categories (match any) */
	readonly categories?: readonly string[];
	/** Filter by document locations (match any) */
	readonly locations?: readonly string[];
}

/**
 * Options for vector search
 */
export interface VectorSearchOptions {
	readonly limit?: number;
	readonly filter?: VectorFilter;
	readonly scoreThreshold?: number;
	readonly withPayload?: boolean;
}

/**
 * Options for scroll (list) operations
 */
export interface VectorScrollOptions {
	readonly limit?: number;
	readonly filter?: VectorFilter;
	readonly withPayload?: boolean;
	readonly withVector?: boolean;
	readonly offset?: string;
}

/**
 * Scroll result with pagination
 */
export interface VectorScrollResult {
	readonly points: readonly VectorSearchResult[];
	readonly nextOffset: string | null;
}

// =============================================================================
// Port Interface
// =============================================================================

/**
 * Vector Store Port Interface
 *
 * Defines the contract for vector database operations.
 * Infrastructure layer provides the concrete implementation via Qdrant.
 */
export interface IVectorStore {
	/**
	 * Upsert a single point
	 */
	upsert(point: VectorPoint): Promise<Result<void, VectorStoreError>>;

	/**
	 * Upsert multiple points in batch
	 */
	upsertBatch(points: readonly VectorPoint[]): Promise<Result<void, VectorStoreError>>;

	/**
	 * Upsert multiple points with named vectors (for multimodal content).
	 * Each point can carry multiple named vectors (e.g. audio_text, text_dense, image_dense).
	 * Text-bearing points can also carry a sparse vector for hybrid keyword search.
	 * Optional: implementations that don't support named vectors may leave this undefined.
	 */
	upsertNamedVectors?(points: readonly NamedVectorPoint[]): Promise<Result<void, VectorStoreError>>;

	/**
	 * Update selected named vectors on existing points without replacing the
	 * whole point or clearing unspecified vectors.
	 */
	updateNamedVectors?(
		points: readonly NamedVectorUpdatePoint[],
	): Promise<Result<void, VectorStoreError>>;

	/**
	 * Search for similar vectors
	 */
	search(
		vector: readonly number[],
		options?: VectorSearchOptions,
	): Promise<Result<readonly VectorSearchResult[], VectorStoreError>>;

	/**
	 * Search by text (requires embedding first)
	 * Note: This method requires the embedding client to be available
	 */
	searchByText?(
		text: string,
		options?: VectorSearchOptions,
	): Promise<Result<readonly VectorSearchResult[], VectorStoreError>>;

	/**
	 * Scroll through points (pagination)
	 */
	scroll(options?: VectorScrollOptions): Promise<Result<VectorScrollResult, VectorStoreError>>;

	/**
	 * Get a point by ID
	 */
	get(id: string): Promise<Result<VectorSearchResult | null, VectorStoreError>>;

	/**
	 * Get multiple points by IDs
	 */
	getMany(ids: readonly string[]): Promise<Result<readonly VectorSearchResult[], VectorStoreError>>;

	/**
	 * Delete a point by ID
	 */
	delete(id: string): Promise<Result<void, VectorStoreError>>;

	/**
	 * Delete multiple points by IDs
	 */
	deleteMany(ids: readonly string[]): Promise<Result<void, VectorStoreError>>;

	/**
	 * Delete points matching a filter
	 */
	deleteByFilter(filter: VectorFilter): Promise<Result<number, VectorStoreError>>;

	/**
	 * Count points matching a filter
	 */
	count(filter?: VectorFilter): Promise<Result<number, VectorStoreError>>;

	/**
	 * Search a specific named vector in the collection.
	 * Used for multimodal retrieval where each modality has a separate named vector.
	 * Optional: implementations that don't support named vectors may leave this undefined.
	 */
	searchNamedVector?(
		vectorName: NamedVectorType,
		vector: readonly number[],
		options?: VectorSearchOptions,
	): Promise<Result<readonly VectorSearchResult[], VectorStoreError>>;

	/**
	 * Search using a sparse vector (BM25 keyword matching).
	 * Optional: implementations that don't support sparse vectors may leave this undefined.
	 */
	searchSparse?(
		sparseVector: SparseVector,
		options?: VectorSearchOptions,
	): Promise<Result<readonly VectorSearchResult[], VectorStoreError>>;

	/**
	 * Check if collection exists and is ready
	 */
	isReady(): Promise<Result<boolean, VectorStoreError>>;
}
