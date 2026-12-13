/**
 * OpenRouter Clients
 *
 * Exports for LLM and Embedding API clients via OpenRouter.
 */

// LLM Client
export {
	DEFAULT_OPENROUTER_MODEL,
	LLMClient,
	createLLMClient,
	resolveOpenRouterModelId,
} from "./llm-client.ts";

// Model Catalog Client
export {
	OpenRouterModelCatalogClient,
	createOpenRouterModelCatalogClient,
} from "./models-client.ts";

// Embedding Client
export { EmbeddingClient, createEmbeddingClient } from "./embedding-client.ts";
export {
	VoyageMultimodalEmbeddingClient,
	createVoyageMultimodalEmbeddingClient,
	type VoyageMultimodalBatchResult,
	type VoyageMultimodalEmbeddingClientConfig,
} from "./voyage-multimodal-embedding-client.ts";

export {
	OpenRouterRadarResearchClient,
	createOpenRouterRadarResearchClient,
	type OpenRouterRadarResearchClientConfig,
} from "./radar-research-client.ts";

// Errors
export {
	type LLMError,
	type LLMFailureError,
	type LLMRateLimitError,
	type LLMParseError,
	type EmbeddingError,
	type EmbeddingTransientError,
	llmFailureError,
	llmRateLimitError,
	llmParseError,
	embeddingError,
	embeddingTransientError,
} from "./errors.ts";

// Schemas (for testing and validation)
export {
	ChatCompletionResponseSchema,
	ChatMessageSchema,
	ChatCompletionRequestSchema,
	EmbeddingResponseSchema,
	EmbeddingRequestSchema,
	ProposalGenerationResponseSchema,
	AnswerGenerationResponseSchema,
	type ChatCompletionResponse,
	type ChatMessage,
	type ChatCompletionRequest,
	type EmbeddingResponse,
	type EmbeddingRequest,
	type ProposalGenerationResponse,
	type AnswerGenerationResponse,
} from "./schemas.ts";
