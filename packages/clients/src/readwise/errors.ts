/**
 * Readwise Client Errors
 *
 * Typed errors for Readwise Reader and Highlights API clients.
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
// Reader API Errors
// =============================================================================

export interface ReaderRateLimitError extends BaseClientError {
	readonly code: "READER_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface ReaderAuthError extends BaseClientError {
	readonly code: "READER_AUTH_ERROR";
}

export interface ReaderApiError extends BaseClientError {
	readonly code: "READER_API_ERROR";
	readonly statusCode?: number;
}

export type ReaderError = ReaderRateLimitError | ReaderAuthError | ReaderApiError;

// =============================================================================
// Readwise Highlights API Errors
// =============================================================================

export interface ReadwiseRateLimitError extends BaseClientError {
	readonly code: "READWISE_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface ReadwiseAuthError extends BaseClientError {
	readonly code: "READWISE_AUTH_ERROR";
}

export interface ReadwiseApiError extends BaseClientError {
	readonly code: "READWISE_API_ERROR";
	readonly statusCode?: number;
}

export type ReadwiseError = ReadwiseRateLimitError | ReadwiseAuthError | ReadwiseApiError;

// =============================================================================
// Error Constructors
// =============================================================================

export function readerRateLimitError(retryAfterMs?: number, cause?: unknown): ReaderRateLimitError {
	return {
		code: "READER_RATE_LIMIT",
		message: `Reader API rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function readerAuthError(cause?: unknown): ReaderAuthError {
	return {
		code: "READER_AUTH_ERROR",
		message: "Reader API authentication failed. Check your API token.",
		...(cause !== undefined && { cause }),
	};
}

export function readerApiError(
	message: string,
	statusCode?: number,
	cause?: unknown,
): ReaderApiError {
	return {
		code: "READER_API_ERROR",
		message,
		...(statusCode !== undefined && { statusCode }),
		...(cause !== undefined && { cause }),
	};
}

export function readwiseRateLimitError(
	retryAfterMs?: number,
	cause?: unknown,
): ReadwiseRateLimitError {
	return {
		code: "READWISE_RATE_LIMIT",
		message: `Readwise API rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function readwiseAuthError(cause?: unknown): ReadwiseAuthError {
	return {
		code: "READWISE_AUTH_ERROR",
		message: "Readwise API authentication failed. Check your API token.",
		...(cause !== undefined && { cause }),
	};
}

export function readwiseApiError(
	message: string,
	statusCode?: number,
	cause?: unknown,
): ReadwiseApiError {
	return {
		code: "READWISE_API_ERROR",
		message,
		...(statusCode !== undefined && { statusCode }),
		...(cause !== undefined && { cause }),
	};
}
