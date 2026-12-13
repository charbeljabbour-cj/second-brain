/**
 * ZeroEntropy Client Errors
 *
 * Typed errors for ZeroEntropy Reranker API client.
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

export interface RerankValidationError extends BaseClientError {
	readonly code: "RERANK_VALIDATION_ERROR";
}

export type ZeroEntropyError =
	| RerankError
	| RerankRateLimitError
	| RerankAuthError
	| RerankValidationError;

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
		message: `ZeroEntropy rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function rerankAuthError(cause?: unknown): RerankAuthError {
	return {
		code: "RERANK_AUTH_ERROR",
		message: "ZeroEntropy API authentication failed. Check your API key.",
		...(cause !== undefined && { cause }),
	};
}

export function rerankValidationError(message: string, cause?: unknown): RerankValidationError {
	return {
		code: "RERANK_VALIDATION_ERROR",
		message,
		...(cause !== undefined && { cause }),
	};
}
