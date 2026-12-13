/**
 * OpenRouter Client Errors
 *
 * Typed errors for OpenRouter LLM and Embedding API clients.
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
// LLM Errors
// =============================================================================

export interface LLMFailureError extends BaseClientError {
	readonly code: "LLM_FAILURE";
	readonly model?: string;
}

export interface LLMRateLimitError extends BaseClientError {
	readonly code: "LLM_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface LLMParseError extends BaseClientError {
	readonly code: "LLM_PARSE_ERROR";
	readonly rawResponse?: string;
	readonly finishReason?: "stop" | "length" | "content_filter" | "tool_calls" | "error";
	readonly generationId?: string;
}

export type LLMError = LLMFailureError | LLMRateLimitError | LLMParseError;

// =============================================================================
// Embedding Errors
// =============================================================================

export interface EmbeddingApiError extends BaseClientError {
	readonly code: "EMBEDDING_ERROR";
	readonly model?: string;
}

export interface EmbeddingTransientError extends BaseClientError {
	readonly code: "EMBEDDING_TRANSIENT_ERROR";
	readonly model?: string;
	readonly retryAfterMs: number;
}

export type EmbeddingError = EmbeddingApiError | EmbeddingTransientError;

// =============================================================================
// Error Constructors
// =============================================================================

export function llmFailureError(message: string, model?: string, cause?: unknown): LLMFailureError {
	return {
		code: "LLM_FAILURE",
		message,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}

export function llmRateLimitError(retryAfterMs?: number, cause?: unknown): LLMRateLimitError {
	return {
		code: "LLM_RATE_LIMIT",
		message: `OpenRouter rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function llmParseError(
	message: string,
	rawResponse?: string,
	cause?: unknown,
	metadata?: Pick<LLMParseError, "finishReason" | "generationId">,
): LLMParseError {
	return {
		code: "LLM_PARSE_ERROR",
		message,
		...(rawResponse !== undefined && { rawResponse }),
		...(cause !== undefined && { cause }),
		...(metadata?.finishReason !== undefined && { finishReason: metadata.finishReason }),
		...(metadata?.generationId !== undefined && { generationId: metadata.generationId }),
	};
}

export function embeddingError(
	message: string,
	model?: string,
	cause?: unknown,
): EmbeddingApiError {
	return {
		code: "EMBEDDING_ERROR",
		message,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}

export function embeddingTransientError(
	message: string,
	retryAfterMs: number,
	model?: string,
	cause?: unknown,
): EmbeddingTransientError {
	return {
		code: "EMBEDDING_TRANSIENT_ERROR",
		message,
		retryAfterMs,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}
