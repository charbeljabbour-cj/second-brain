/**
 * TwelveLabs Client Errors
 *
 * Typed errors for TwelveLabs Embed API client.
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
// Video Embedding Errors
// =============================================================================

export interface TwelveLabsVideoError extends BaseClientError {
	readonly code: "TWELVELABS_VIDEO_ERROR";
	readonly taskId?: string;
}

export interface TwelveLabsRateLimitError extends BaseClientError {
	readonly code: "TWELVELABS_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface TwelveLabsAuthError extends BaseClientError {
	readonly code: "TWELVELABS_AUTH_ERROR";
}

export interface TwelveLabsTaskFailedError extends BaseClientError {
	readonly code: "TWELVELABS_TASK_FAILED";
	readonly taskId: string;
}

export interface TwelveLabsTimeoutError extends BaseClientError {
	readonly code: "TWELVELABS_TIMEOUT";
	readonly taskId: string;
	readonly elapsedMs: number;
}

export type TwelveLabsError =
	| TwelveLabsVideoError
	| TwelveLabsRateLimitError
	| TwelveLabsAuthError
	| TwelveLabsTaskFailedError
	| TwelveLabsTimeoutError;

// =============================================================================
// Error Constructors
// =============================================================================

export function twelveLabsVideoError(
	message: string,
	taskId?: string,
	cause?: unknown,
): TwelveLabsVideoError {
	return {
		code: "TWELVELABS_VIDEO_ERROR",
		message,
		...(taskId !== undefined && { taskId }),
		...(cause !== undefined && { cause }),
	};
}

export function twelveLabsRateLimitError(
	retryAfterMs?: number,
	cause?: unknown,
): TwelveLabsRateLimitError {
	return {
		code: "TWELVELABS_RATE_LIMIT",
		message: `TwelveLabs API rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function twelveLabsAuthError(cause?: unknown): TwelveLabsAuthError {
	return {
		code: "TWELVELABS_AUTH_ERROR",
		message: "TwelveLabs API authentication failed. Check your TWELVELABS_API_KEY.",
		...(cause !== undefined && { cause }),
	};
}

export function twelveLabsTaskFailedError(
	taskId: string,
	message?: string,
	cause?: unknown,
): TwelveLabsTaskFailedError {
	return {
		code: "TWELVELABS_TASK_FAILED",
		message: message ?? `TwelveLabs embedding task ${taskId} failed`,
		taskId,
		...(cause !== undefined && { cause }),
	};
}

export function twelveLabsTimeoutError(taskId: string, elapsedMs: number): TwelveLabsTimeoutError {
	return {
		code: "TWELVELABS_TIMEOUT",
		message: `TwelveLabs task ${taskId} timed out after ${Math.round(elapsedMs / 1000)}s`,
		taskId,
		elapsedMs,
	};
}
