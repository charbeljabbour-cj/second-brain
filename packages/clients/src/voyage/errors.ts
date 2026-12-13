/**
 * Voyage AI Client Errors
 *
 * Typed errors for Voyage AI Embedding API client.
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
// Embedding Errors
// =============================================================================

export interface VoyageEmbeddingError extends BaseClientError {
	readonly code: "EMBEDDING_ERROR";
	readonly model?: string;
}

export interface VoyageRateLimitError extends BaseClientError {
	readonly code: "VOYAGE_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface VoyageAuthError extends BaseClientError {
	readonly code: "VOYAGE_AUTH_ERROR";
}

export type VoyageError = VoyageEmbeddingError | VoyageRateLimitError | VoyageAuthError;

// =============================================================================
// Error Constructors
// =============================================================================

export function voyageEmbeddingError(
	message: string,
	model?: string,
	cause?: unknown,
): VoyageEmbeddingError {
	return {
		code: "EMBEDDING_ERROR",
		message,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}

export function voyageRateLimitError(retryAfterMs?: number, cause?: unknown): VoyageRateLimitError {
	return {
		code: "VOYAGE_RATE_LIMIT",
		message: `Voyage AI rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function voyageAuthError(cause?: unknown): VoyageAuthError {
	return {
		code: "VOYAGE_AUTH_ERROR",
		message: "Voyage AI API authentication failed. Check your API key.",
		...(cause !== undefined && { cause }),
	};
}
