/**
 * Cohere Clients
 *
 * Exports for Cohere Rerank and Embedding API clients.
 */

// Rerank Client
export { RerankClient, createRerankClient } from "./rerank-client.ts";

// Embedding Client (Embed v4 - multimodal)
export {
	CohereEmbeddingClient,
	createCohereEmbeddingClient,
	type CohereEmbeddingResult,
	type CohereBatchEmbeddingResult,
	type CohereRequestBudget,
	type CohereRequestBudgetReservation,
} from "./embedding-client.ts";

// Errors
export {
	type CohereError,
	type RerankError,
	type RerankRateLimitError,
	type RerankAuthError,
	type CohereEmbeddingError,
	type CohereEmbeddingRateLimitError,
	type CohereMonthlyLimitError,
	rerankError,
	rerankRateLimitError,
	rerankAuthError,
	cohereEmbeddingError,
	cohereEmbeddingRateLimitError,
	cohereMonthlyLimitError,
} from "./errors.ts";

// Schemas (for testing and validation)
export {
	RerankResponseSchema,
	RerankRequestSchema,
	RerankResultSchema,
	CohereEmbedResponseSchema,
	CohereEmbedInputTypeSchema,
	CohereErrorSchema,
	type RerankResponse,
	type RerankRequest,
	type RerankResult,
	type CohereEmbedResponse,
	type CohereEmbedInputType,
	type CohereErrorResponse,
} from "./schemas.ts";
