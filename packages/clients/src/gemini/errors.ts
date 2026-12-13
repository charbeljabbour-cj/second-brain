/**
 * Gemini Client Errors
 *
 * Typed errors for Gemini Vision API client.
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
// Vision Errors
// =============================================================================

export interface GeminiVisionError extends BaseClientError {
	readonly code: "GEMINI_VISION_ERROR";
	readonly model?: string;
}

export interface GeminiRateLimitError extends BaseClientError {
	readonly code: "GEMINI_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface GeminiAuthError extends BaseClientError {
	readonly code: "GEMINI_AUTH_ERROR";
}

export interface GeminiSafetyError extends BaseClientError {
	readonly code: "GEMINI_SAFETY_BLOCKED";
	readonly categories?: readonly string[];
}

export type GeminiError =
	| GeminiVisionError
	| GeminiRateLimitError
	| GeminiAuthError
	| GeminiSafetyError;

// =============================================================================
// Error Constructors
// =============================================================================

export function geminiVisionError(
	message: string,
	model?: string,
	cause?: unknown,
): GeminiVisionError {
	return {
		code: "GEMINI_VISION_ERROR",
		message,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}

export function geminiRateLimitError(retryAfterMs?: number, cause?: unknown): GeminiRateLimitError {
	return {
		code: "GEMINI_RATE_LIMIT",
		message: `Gemini API rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function geminiAuthError(cause?: unknown): GeminiAuthError {
	return {
		code: "GEMINI_AUTH_ERROR",
		message: "Vision API authentication failed. Check your OPENROUTER_API_KEY.",
		...(cause !== undefined && { cause }),
	};
}

export function geminiSafetyError(
	categories?: readonly string[],
	cause?: unknown,
): GeminiSafetyError {
	return {
		code: "GEMINI_SAFETY_BLOCKED",
		message: `Gemini response blocked by safety filters${categories !== undefined ? `: ${categories.join(", ")}` : ""}`,
		...(categories !== undefined && { categories }),
		...(cause !== undefined && { cause }),
	};
}
