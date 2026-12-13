/**
 * Reducto Client Errors
 *
 * Typed errors for Reducto document parsing API client.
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
// Reducto Errors
// =============================================================================

export interface ReductoParseError extends BaseClientError {
	readonly code: "REDUCTO_PARSE_ERROR";
	readonly jobId?: string;
}

export interface ReductoRateLimitError extends BaseClientError {
	readonly code: "REDUCTO_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface ReductoAuthError extends BaseClientError {
	readonly code: "REDUCTO_AUTH_ERROR";
}

export interface ReductoTimeoutError extends BaseClientError {
	readonly code: "REDUCTO_TIMEOUT";
	readonly jobId?: string;
	readonly elapsedMs?: number;
}

export type ReductoError =
	| ReductoParseError
	| ReductoRateLimitError
	| ReductoAuthError
	| ReductoTimeoutError;

// =============================================================================
// Error Constructors
// =============================================================================

export function reductoParseError(
	message: string,
	jobId?: string,
	cause?: unknown,
): ReductoParseError {
	return {
		code: "REDUCTO_PARSE_ERROR",
		message,
		...(jobId !== undefined && { jobId }),
		...(cause !== undefined && { cause }),
	};
}

export function reductoRateLimitError(
	retryAfterMs?: number,
	cause?: unknown,
): ReductoRateLimitError {
	return {
		code: "REDUCTO_RATE_LIMIT",
		message: `Reducto API rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function reductoAuthError(cause?: unknown): ReductoAuthError {
	return {
		code: "REDUCTO_AUTH_ERROR",
		message: "Reducto API authentication failed. Check your REDUCTO_API_KEY.",
		...(cause !== undefined && { cause }),
	};
}

export function reductoTimeoutError(
	jobId?: string,
	elapsedMs?: number,
	cause?: unknown,
): ReductoTimeoutError {
	return {
		code: "REDUCTO_TIMEOUT",
		message: `Reducto async parse timed out${jobId !== undefined ? ` (job: ${jobId})` : ""}${elapsedMs !== undefined ? ` after ${elapsedMs}ms` : ""}`,
		...(jobId !== undefined && { jobId }),
		...(elapsedMs !== undefined && { elapsedMs }),
		...(cause !== undefined && { cause }),
	};
}
