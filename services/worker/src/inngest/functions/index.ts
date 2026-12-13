/**
 * Inngest Functions Export
 *
 * All worker Inngest functions for document indexing.
 */

import { allImageEmbeddingsBackfillHandler } from "./backfill-all-image-embeddings.ts";
import { imageEmbeddingBackfillHandler } from "./backfill-image-embedding.ts";
import { batchIndexHandler, reindexAllHandler } from "./batch-index.ts";
import { cacheCleanupHandler, jobCleanupHandler, retryFailedJobsHandler } from "./cleanup.ts";
import { indexDocumentHandler } from "./index-document.ts";
import { processAudioHandler } from "./process-audio.ts";
import { processDocumentHandler } from "./process-document.ts";
import { processEmbeddedImagesHandler } from "./process-embedded-images.ts";
import { processEpubBookHandler } from "./process-epub-book.ts";
import { processImageHandler } from "./process-image.ts";
import { processVideoHandler } from "./process-video.ts";

/**
 * All worker Inngest functions
 */
export const allFunctions = [
	// Document indexing
	indexDocumentHandler,
	batchIndexHandler,
	reindexAllHandler,
	// Audio processing
	processAudioHandler,
	// Image processing
	processImageHandler,
	imageEmbeddingBackfillHandler,
	allImageEmbeddingsBackfillHandler,
	// Video processing
	processVideoHandler,
	// Document processing (structured parsing)
	processDocumentHandler,
	// Reader EPUBs and EPUBs attached to Readwise highlight collections
	processEpubBookHandler,
	// Embedded image processing (for images within text documents)
	processEmbeddedImagesHandler,
	// Cleanup
	cacheCleanupHandler,
	jobCleanupHandler,
	retryFailedJobsHandler,
].filter(<T>(handler: T | undefined): handler is T => handler !== undefined);

// Re-export individual functions
export { indexDocumentHandler, executeIndexDocumentWithDeps } from "./index-document.ts";
export { batchIndexHandler, reindexAllHandler } from "./batch-index.ts";
export { cacheCleanupHandler, jobCleanupHandler, retryFailedJobsHandler } from "./cleanup.ts";
export { processAudioHandler, executeProcessAudioWithDeps } from "./process-audio.ts";
export type { AudioProcessDeps, AudioProcessResult } from "./process-audio.ts";
export { processImageHandler, executeImageProcessWithDeps } from "./process-image.ts";
export {
	imageEmbeddingBackfillHandler,
	executeImageEmbeddingBackfillWithDeps,
} from "./backfill-image-embedding.ts";
export { allImageEmbeddingsBackfillHandler } from "./backfill-all-image-embeddings.ts";
export type {
	ImageEmbeddingBackfillDeps,
	ImageEmbeddingBackfillRequest,
	ImageEmbeddingBackfillResult,
} from "./backfill-image-embedding.ts";
export type {
	ImageProcessDeps,
	ImageProcessResult,
	IImageDocumentRepo,
	IImageVectorStore,
} from "./process-image.ts";
export {
	processVideoHandler,
	executeVideoProcessWithDeps,
	chunkTranscriptForVideo,
	detectVideoPlatform,
	extractYouTubeVideoId,
} from "./process-video.ts";
export type { VideoProcessDeps, VideoProcessResult } from "./process-video.ts";
export {
	processDocumentHandler,
	executeDocumentProcessWithDeps,
	buildTextChunks,
	analyzeBlocks,
	detectDocumentFormat,
} from "./process-document.ts";
export type { DocumentProcessDeps, DocumentProcessResult } from "./process-document.ts";
export {
	processEpubBookHandler,
	executeEpubBookProcessWithDeps,
} from "./process-epub-book.ts";
export type {
	EpubBookProcessDeps,
	EpubBookProcessResult,
} from "./process-epub-book.ts";
export {
	processEmbeddedImagesHandler,
	executeEmbeddedImagesProcessWithDeps,
} from "./process-embedded-images.ts";
export type {
	EmbeddedImageProcessDeps,
	EmbeddedImagesProcessResult,
	EmbeddedImageInput,
} from "./process-embedded-images.ts";
