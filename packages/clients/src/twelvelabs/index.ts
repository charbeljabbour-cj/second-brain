/**
 * TwelveLabs Clients
 *
 * Exports for TwelveLabs Video Embedding API client.
 */

// Video Embedding Client
export {
	TwelveLabsClient,
	createTwelveLabsClient,
	MARENGO_3_EMBEDDING_DIMENSIONS,
	type VideoEmbeddingResult,
	type VideoEmbeddingSegment,
	type VideoEmbeddingOptions,
} from "./twelvelabs-client.ts";

// Errors
export {
	type TwelveLabsError,
	type TwelveLabsVideoError,
	type TwelveLabsRateLimitError,
	type TwelveLabsAuthError,
	type TwelveLabsTaskFailedError,
	type TwelveLabsTimeoutError,
	twelveLabsVideoError,
	twelveLabsRateLimitError,
	twelveLabsAuthError,
	twelveLabsTaskFailedError,
	twelveLabsTimeoutError,
} from "./errors.ts";

// Schemas (for testing and validation)
export {
	TwelveLabsEmbeddingOptionSchema,
	TwelveLabsEmbeddingScopeSchema,
	TwelveLabsTaskStatusSchema,
	TwelveLabsCreateTaskRequestSchema,
	TwelveLabsEmbeddingSegmentSchema,
	TwelveLabsVideoEmbeddingMetadataSchema,
	TwelveLabsVideoEmbeddingSchema,
	TwelveLabsTaskResponseSchema,
	TwelveLabsCreateTaskResponseSchema,
	TwelveLabsErrorResponseSchema,
	type TwelveLabsEmbeddingOption,
	type TwelveLabsEmbeddingScope,
	type TwelveLabsTaskStatus,
	type TwelveLabsCreateTaskRequest,
	type TwelveLabsEmbeddingSegment,
	type TwelveLabsVideoEmbeddingMetadata,
	type TwelveLabsVideoEmbedding,
	type TwelveLabsTaskResponse,
	type TwelveLabsCreateTaskResponse,
	type TwelveLabsErrorResponse,
} from "./schemas.ts";
