/**
 * Pipeline Module
 *
 * Document indexing pipeline: fetch → chunk → embed → store.
 */

// Types
export type {
	PipelineConfig,
	ResolvedPipelineConfig,
	FetchResult,
	ChunkResult,
	ChunkEmbedding,
	EmbedResult,
	StoreResult,
	PipelineResult,
	PipelineError,
	PipelineErrorCode,
	PipelineDeps,
	IDocumentFetcher,
	IEmbedder,
	IVectorStorer,
	IGraphStorer,
	IEmbeddingsCache,
	IJobTracker,
	IChunkEnricher,
} from "./types.ts";

export { DEFAULT_PIPELINE_CONFIG, pipelineError } from "./types.ts";

// Pipeline
export { IndexingPipeline, createIndexingPipeline } from "./pipeline.ts";

// Adapters
export {
	DocumentFetcherAdapter,
	EmbedderAdapter,
	VectorStorerAdapter,
	GraphStorerAdapter,
	EmbeddingsCacheAdapter,
	JobTrackerAdapter,
	ChunkEnricherAdapter,
	NoOpJobTracker,
	NoOpEmbeddingsCache,
} from "./adapters.ts";

// Utilities
export {
	hashContent,
	hashContentSync,
	createTextPreview,
	estimateTokens,
	estimateTotalTokens,
	batch,
	processBatches,
	generateVectorId,
	parseVectorId,
	withTiming,
	createTimer,
	withRetry,
	sleep,
	createProgressTracker,
	updateProgress,
	type RetryOptions,
	type ProgressTracker,
} from "./utils.ts";
