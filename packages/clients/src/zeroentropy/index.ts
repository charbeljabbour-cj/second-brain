/**
 * ZeroEntropy Clients
 *
 * Exports for ZeroEntropy Rerank API client.
 *
 * Error types and constructors are prefixed with "ZeroEntropy" to avoid
 * name collisions with the Cohere reranker exports.
 */

// Rerank Client
export { ZeroEntropyRerankClient, createZeroEntropyRerankClient } from "./rerank-client.ts";

// Errors (prefixed to avoid collision with Cohere exports)
export type { ZeroEntropyError } from "./errors.ts";
export {
	type RerankError as ZeroEntropyRerankError,
	type RerankRateLimitError as ZeroEntropyRerankRateLimitError,
	type RerankAuthError as ZeroEntropyRerankAuthError,
	type RerankValidationError as ZeroEntropyRerankValidationError,
	rerankError as zeroEntropyRerankError,
	rerankRateLimitError as zeroEntropyRerankRateLimitError,
	rerankAuthError as zeroEntropyRerankAuthError,
	rerankValidationError as zeroEntropyRerankValidationError,
} from "./errors.ts";

// Schemas (prefixed to avoid collision with Cohere exports)
export {
	RerankResponseSchema as ZeroEntropyRerankResponseSchema,
	RerankRequestSchema as ZeroEntropyRerankRequestSchema,
	RerankResultSchema as ZeroEntropyRerankResultSchema,
	type RerankResponse as ZeroEntropyRerankResponse,
	type RerankRequest as ZeroEntropyRerankRequest,
	type RerankResult as ZeroEntropyRerankResult,
	type LatencyMode as ZeroEntropyLatencyMode,
} from "./schemas.ts";
