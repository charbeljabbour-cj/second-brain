/**
 * Cohere Client Errors
 *
 * Typed errors for Cohere Reranker and Embedding API clients.
 */

// =============================================================================
// Base Error Type
// =============================================================================

interface BaseClientError {
	readonly code: string;
	readonly message: string;
	readonly cause?: unknown;
}

// =============================================================================
// Rerank Errors
// =============================================================================

export interface RerankError extends BaseClientError {
	readonly code: "RERANK_ERROR";
	readonly model?: string;
}

export interface RerankRateLimitError extends BaseClientError {
	readonly code: "RERANK_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface RerankAuthError extends BaseClientError {
	readonly code: "RERANK_AUTH_ERROR";
}

// =============================================================================
// Embedding Errors
// =============================================================================

export interface CohereEmbeddingApiError extends BaseClientError {
	readonly code: "COHERE_EMBEDDING_ERROR";
	readonly model?: string;
}

export interface CohereEmbeddingRateLimitError extends BaseClientError {
	readonly code: "COHERE_RATE_LIMIT";
	readonly model?: string;
	readonly retryAfterMs: number;
}

export interface CohereMonthlyLimitError extends BaseClientError {
	readonly code: "COHERE_MONTHLY_LIMIT";
	readonly model?: string;
	readonly retryAt: string;
	readonly used: number;
	readonly limit: number;
}

export type CohereEmbeddingError =
	| CohereEmbeddingApiError
	| CohereEmbeddingRateLimitError
	| CohereMonthlyLimitError;

export type CohereError =
	| RerankError
	| RerankRateLimitError
	| RerankAuthError
	| CohereEmbeddingError;

// =============================================================================
// Error Constructors
// =============================================================================

export function rerankError(message: string, model?: string, cause?: unknown): RerankError {
	return {
		code: "RERANK_ERROR",
		message,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}

export function rerankRateLimitError(retryAfterMs?: number, cause?: unknown): RerankRateLimitError {
	return {
		code: "RERANK_RATE_LIMIT",
		message: `Cohere rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function rerankAuthError(cause?: unknown): RerankAuthError {
	return {
		code: "RERANK_AUTH_ERROR",
		message: "Cohere API authentication failed. Check your API key.",
		...(cause !== undefined && { cause }),
	};
}

export function cohereEmbeddingError(
	message: string,
	model?: string,
	cause?: unknown,
): CohereEmbeddingApiError {
	return {
		code: "COHERE_EMBEDDING_ERROR",
		message,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}

export function cohereEmbeddingRateLimitError(
	retryAfterMs: number,
	model?: string,
): CohereEmbeddingRateLimitError {
	return {
		code: "COHERE_RATE_LIMIT",
		message: `Cohere rate limit exceeded, retry after ${retryAfterMs}ms`,
		retryAfterMs,
		...(model !== undefined && { model }),
	};
}

export function cohereMonthlyLimitError(input: {
	readonly model: string;
	readonly retryAt: string;
	readonly used: number;
	readonly limit: number;
}): CohereMonthlyLimitError {
	return {
		code: "COHERE_MONTHLY_LIMIT",
		message: `Cohere free monthly request limit reached (${input.used}/${input.limit}); deferred until ${input.retryAt}`,
		model: input.model,
		retryAt: input.retryAt,
		used: input.used,
		limit: input.limit,
	};
}
