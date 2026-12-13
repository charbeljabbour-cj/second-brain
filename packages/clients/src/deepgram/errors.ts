/**
 * Deepgram Client Errors
 *
 * Typed errors for Deepgram Transcription API client.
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
// Transcription Errors
// =============================================================================

export interface TranscriptionError extends BaseClientError {
	readonly code: "TRANSCRIPTION_ERROR";
	readonly model?: string;
}

export interface DeepgramRateLimitError extends BaseClientError {
	readonly code: "DEEPGRAM_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface DeepgramAuthError extends BaseClientError {
	readonly code: "DEEPGRAM_AUTH_ERROR";
}

export type DeepgramError = TranscriptionError | DeepgramRateLimitError | DeepgramAuthError;

// =============================================================================
// Error Constructors
// =============================================================================

export function transcriptionError(
	message: string,
	model?: string,
	cause?: unknown,
): TranscriptionError {
	return {
		code: "TRANSCRIPTION_ERROR",
		message,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}

export function deepgramRateLimitError(
	retryAfterMs?: number,
	cause?: unknown,
): DeepgramRateLimitError {
	return {
		code: "DEEPGRAM_RATE_LIMIT",
		message: `Deepgram rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function deepgramAuthError(cause?: unknown): DeepgramAuthError {
	return {
		code: "DEEPGRAM_AUTH_ERROR",
		message: "Deepgram API authentication failed. Check your DEEPGRAM_API_KEY.",
		...(cause !== undefined && { cause }),
	};
}
