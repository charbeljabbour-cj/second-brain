/**
 * Pipeline Types
 *
 * Type definitions for the document indexing pipeline.
 */

import type { VectorPoint } from "@my-second-brain/app/ports/vector-store";
import { DEFAULT_CHUNK_OVERLAP, DEFAULT_CHUNK_SIZE } from "@my-second-brain/domain";
import type { Chunk, ChunkEnrichment, TokenCounter } from "@my-second-brain/domain";
import type { Result } from "@my-second-brain/shared";
import type {
	TranscriptChunkNormalizer,
	TranscriptNormalizationDecision,
} from "../transcript-normalization.ts";

// =============================================================================
// Pipeline Configuration
// =============================================================================

/**
 * Pipeline configuration options
 */
export interface PipelineConfig {
	/** Chunk size in embedding-model tokens */
	readonly chunkSize?: number;
	/** Overlap between chunks in embedding-model tokens */
	readonly chunkOverlap?: number;
	/** Embedding model to use */
	readonly embeddingModel?: string;
	/** Batch size for embedding operations */
	readonly embeddingBatchSize?: number;
	/** Estimated token ceiling for one embedding request */
	readonly embeddingBatchTokenLimit?: number;
	/** Delay between embedding requests to respect provider token windows */
	readonly embeddingBatchDelayMs?: number;
	/** Whether to use embedding cache */
	readonly useCache?: boolean;
	/** Whether to store chunks in graph (Neo4j) */
	readonly storeInGraph?: boolean;
	/** Scope: raw content or curated highlights */
	readonly scope?: "raw" | "curated";
	/** Whether to enrich chunks with LLM-generated summaries, keywords, and HyDE questions */
	readonly enrichChunks?: boolean;
	/** Token counter used for chunk budgeting */
	readonly tokenCounter?: TokenCounter;
}

export type ResolvedPipelineConfig = Required<Omit<PipelineConfig, "tokenCounter">> &
	Pick<PipelineConfig, "tokenCounter">;

/**
 * Default pipeline configuration
 */
export const DEFAULT_PIPELINE_CONFIG: ResolvedPipelineConfig = {
	chunkSize: DEFAULT_CHUNK_SIZE,
	chunkOverlap: DEFAULT_CHUNK_OVERLAP,
	embeddingModel: "voyage-4-large",
	embeddingBatchSize: 128,
	embeddingBatchTokenLimit: 6_000,
	embeddingBatchDelayMs: 61_000,
	useCache: true,
	storeInGraph: true,
	scope: "raw",
	enrichChunks: false,
};

// =============================================================================
// Pipeline Stages
// =============================================================================

/**
 * Result of the fetch stage
 */
export interface FetchResult {
	readonly documentId: string;
	readonly title: string;
	readonly content: string;
	readonly wordCount: number;
	readonly metadata: Record<string, unknown>;
}

/**
 * Result of the chunk stage
 */
export interface ChunkResult {
	readonly documentId: string;
	readonly chunks: readonly PipelineChunk[];
	readonly totalCharacters: number;
	readonly sectionsDetected: number;
}

export type PipelineChunk = Chunk & {
	readonly rawText?: string;
	readonly transcriptNormalization?: TranscriptNormalizationDecision;
};

/**
 * Embedding with metadata
 */
export interface ChunkEmbedding {
	readonly chunkId: string;
	readonly chunkIndex: number;
	readonly vector: readonly number[];
	readonly text: string;
	readonly contentHash: string;
	readonly cached: boolean;
}

/**
 * Result of the embed stage
 */
export interface EmbedResult {
	readonly documentId: string;
	readonly embeddings: readonly ChunkEmbedding[];
	readonly cachedCount: number;
	readonly generatedCount: number;
	readonly totalTokens: number;
}

/**
 * Result of the enrich stage
 */
export interface EnrichResult {
	readonly documentId: string;
	readonly enrichedCount: number;
	readonly failedCount: number;
	readonly totalTokensUsed: number;
	readonly enrichments: ReadonlyMap<string, ChunkEnrichment>;
}

/**
 * Result of the store stage
 */
export interface StoreResult {
	readonly documentId: string;
	readonly vectorPointsStored: number;
	readonly graphNodesCreated: number;
	readonly graphEdgesCreated: number;
	readonly cacheEntriesCreated: number;
}

// =============================================================================
// Pipeline Result
// =============================================================================

/**
 * Complete pipeline result
 */
export interface PipelineResult {
	readonly documentId: string;
	readonly scope: "raw" | "curated";
	readonly stages: {
		readonly fetch: FetchResult;
		readonly chunk: ChunkResult;
		readonly enrich?: EnrichResult;
		readonly embed: EmbedResult;
		readonly store: StoreResult;
	};
	readonly metrics: {
		readonly totalChunks: number;
		readonly cachedChunks: number;
		readonly totalTokens: number;
		readonly enrichmentTokens: number;
		readonly durationMs: number;
	};
}

// =============================================================================
// Pipeline Errors
// =============================================================================

/**
 * Pipeline error codes
 */
export type PipelineErrorCode =
	| "DOCUMENT_NOT_FOUND"
	| "EMPTY_CONTENT"
	| "CHUNKING_FAILED"
	| "ENRICHMENT_FAILED"
	| "EMBEDDING_FAILED"
	| "VECTOR_STORE_FAILED"
	| "GRAPH_STORE_FAILED"
	| "CACHE_FAILED"
	| "PIPELINE_FAILED";

/**
 * Pipeline error
 */
export interface PipelineError {
	readonly code: PipelineErrorCode;
	readonly message: string;
	readonly stage?: "fetch" | "chunk" | "enrich" | "embed" | "store";
	readonly cause?: unknown;
}

/**
 * Create a pipeline error
 */
export function pipelineError(
	code: PipelineErrorCode,
	message: string,
	stage?: "fetch" | "chunk" | "enrich" | "embed" | "store",
	cause?: unknown,
): PipelineError {
	const error: PipelineError = { code, message };
	if (stage !== undefined) {
		return { ...error, stage, cause };
	}
	if (cause !== undefined) {
		return { ...error, cause };
	}
	return error;
}

// =============================================================================
// Pipeline Dependencies
// =============================================================================

/**
 * Dependencies required by the pipeline
 */
export interface PipelineDeps {
	readonly documentRepo: IDocumentFetcher;
	readonly embeddingClient: IEmbedder;
	readonly vectorStore: IVectorStorer;
	readonly graphStore?: IGraphStorer;
	readonly embeddingsCache: IEmbeddingsCache;
	readonly jobRepo: IJobTracker;
	readonly chunkEnricher?: IChunkEnricher;
	readonly transcriptNormalizer?: TranscriptChunkNormalizer;
	readonly wait?: (milliseconds: number) => Promise<void>;
}

/**
 * Interface for fetching documents
 */
export interface IDocumentFetcher {
	getById(id: string): Promise<Result<FetchResult | null, PipelineError>>;
}

/**
 * Interface for generating embeddings
 */
export interface IEmbedder {
	embedBatch(
		texts: readonly string[],
		model?: string,
	): Promise<
		Result<{ vectors: readonly (readonly number[])[]; totalTokens: number }, PipelineError>
	>;
	getDefaultDimensions(): number;
	getModel(): string;
}

/**
 * Interface for storing vectors
 */
export interface IVectorStorer {
	upsertBatch(points: readonly VectorPoint[]): Promise<Result<void, PipelineError>>;
	deleteRawChunksByDocumentId(documentId: string): Promise<Result<number, PipelineError>>;
}

/**
 * Interface for storing graph nodes
 */
export interface IGraphStorer {
	createChunkNodes(
		document: {
			readonly id: string;
			readonly title: string;
			readonly author: string | null;
			readonly sourceUrl: string | null;
			readonly category: string | null;
		},
		chunks: readonly { chunkId: string; text: string; index: number }[],
	): Promise<
		Result<{ readonly nodesCreated: number; readonly edgesCreated: number }, PipelineError>
	>;
}

/**
 * Interface for embeddings cache
 */
export interface IEmbeddingsCache {
	lookupByHashes(
		hashes: readonly string[],
	): Promise<
		Result<{ hits: Map<string, { vectorId: string }>; misses: readonly string[] }, PipelineError>
	>;
	storeBatch(
		entries: readonly {
			contentHash: string;
			documentId: string;
			chunkId: string;
			chunkIndex: number;
			model: string;
			dimensions: number;
			vectorId: string;
			textPreview: string;
			tokenCount?: number;
		}[],
	): Promise<Result<void, PipelineError>>;
	touchBatch(hashes: readonly string[]): Promise<Result<void, PipelineError>>;
}

/**
 * Interface for tracking job progress
 */
export interface IJobTracker {
	updateProgress(
		jobId: string,
		progress: { processedChunks?: number; cachedChunks?: number; totalChunks?: number },
	): Promise<Result<void, PipelineError>>;
	updateStatus(jobId: string, status: string): Promise<Result<void, PipelineError>>;
}

/**
 * Interface for enriching chunks with LLM-generated metadata.
 * Produces summaries, keywords, and hypothetical questions (HyDE).
 */
export interface IChunkEnricher {
	enrichBatch(
		inputs: readonly {
			readonly chunkId: string;
			readonly text: string;
			readonly section?: string;
			readonly documentTitle?: string;
		}[],
	): Promise<{
		readonly enrichments: readonly {
			readonly chunkId: string;
			readonly enrichment: ChunkEnrichment;
			readonly tokensUsed: number;
		}[];
		readonly totalTokensUsed: number;
		readonly failedChunkIds: readonly string[];
	}>;
}
