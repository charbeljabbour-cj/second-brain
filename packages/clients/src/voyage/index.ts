/**
 * Voyage AI Clients
 *
 * Exports for Voyage AI Embedding API client.
 */

// Embedding Client
export { VoyageEmbeddingClient, createVoyageEmbeddingClient } from "./voyage-embedding-client.ts";

// Errors
export {
	type VoyageError,
	type VoyageEmbeddingError,
	type VoyageRateLimitError,
	type VoyageAuthError,
	voyageEmbeddingError,
	voyageRateLimitError,
	voyageAuthError,
} from "./errors.ts";

// Schemas (for testing and validation)
export {
	VoyageEmbeddingResponseSchema,
	VoyageEmbeddingRequestSchema,
	VoyageEmbeddingDataSchema,
	VoyageUsageSchema,
	VoyageInputTypeSchema,
	type VoyageEmbeddingResponse,
	type VoyageEmbeddingRequest,
	type VoyageEmbeddingData,
	type VoyageUsage,
	type VoyageInputType,
} from "./schemas.ts";

export {
	VoyageMultimodalClient,
	type VoyageFrame,
	VOYAGE_MULTIMODAL_MODEL,
	VOYAGE_MULTIMODAL_DIMENSIONS,
} from "./voyage-multimodal-client.ts";
