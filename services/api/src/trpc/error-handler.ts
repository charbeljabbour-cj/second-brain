/**
 * Error Handler
 *
 * Maps application errors to tRPC errors with appropriate HTTP status codes.
 */

import { TRPCError } from "@trpc/server";

// =============================================================================
// Error Code Mapping
// =============================================================================

/**
 * Map application error codes to tRPC error codes
 */
type TRPCErrorCode =
	| "BAD_REQUEST"
	| "UNAUTHORIZED"
	| "FORBIDDEN"
	| "NOT_FOUND"
	| "TIMEOUT"
	| "CONFLICT"
	| "PRECONDITION_FAILED"
	| "PAYLOAD_TOO_LARGE"
	| "METHOD_NOT_SUPPORTED"
	| "UNPROCESSABLE_CONTENT"
	| "TOO_MANY_REQUESTS"
	| "CLIENT_CLOSED_REQUEST"
	| "INTERNAL_SERVER_ERROR";

const errorCodeMapping: Record<string, TRPCErrorCode> = {
	// Validation errors -> BAD_REQUEST
	INGEST_VALIDATION_ERROR: "BAD_REQUEST",
	DISTILL_VALIDATION_ERROR: "BAD_REQUEST",
	INDEX_VALIDATION_ERROR: "BAD_REQUEST",
	QUERY_VALIDATION_ERROR: "BAD_REQUEST",
	VERBATIM_MISMATCH: "BAD_REQUEST",
	INVALID_DATA: "BAD_REQUEST",
	INVALID_INPUT: "BAD_REQUEST",
	AI_MODEL_CATALOG_ERROR: "INTERNAL_SERVER_ERROR",

	// Not found errors -> NOT_FOUND
	DOCUMENT_NOT_FOUND: "NOT_FOUND",
	PROPOSAL_NOT_FOUND: "NOT_FOUND",
	NO_RESULTS: "NOT_FOUND",
	NOT_FOUND: "NOT_FOUND",

	// Auth errors -> UNAUTHORIZED
	READER_AUTH_ERROR: "UNAUTHORIZED",
	AUTHENTICATION: "UNAUTHORIZED",

	// Rate limit errors -> TOO_MANY_REQUESTS
	READER_RATE_LIMIT: "TOO_MANY_REQUESTS",
	LLM_RATE_LIMIT: "TOO_MANY_REQUESTS",
	RATE_LIMITED: "TOO_MANY_REQUESTS",

	// State races -> CONFLICT
	INVALID_STATE: "CONFLICT",

	// Precondition errors -> PRECONDITION_FAILED
	NO_APPROVED_HIGHLIGHTS: "PRECONDITION_FAILED",

	// External service errors -> INTERNAL_SERVER_ERROR (but could retry)
	READER_API_ERROR: "INTERNAL_SERVER_ERROR",
	READWISE_API_ERROR: "INTERNAL_SERVER_ERROR",
	LLM_FAILURE: "INTERNAL_SERVER_ERROR",
	LLM_PARSE_ERROR: "INTERNAL_SERVER_ERROR",
	EMBEDDING_ERROR: "INTERNAL_SERVER_ERROR",
	VECTOR_STORE_ERROR: "INTERNAL_SERVER_ERROR",
	GRAPH_ERROR: "INTERNAL_SERVER_ERROR",
	RERANK_ERROR: "INTERNAL_SERVER_ERROR",

	// Database errors -> INTERNAL_SERVER_ERROR
	INGEST_DB_ERROR: "INTERNAL_SERVER_ERROR",
	DISTILL_DB_ERROR: "INTERNAL_SERVER_ERROR",
	INDEX_DB_ERROR: "INTERNAL_SERVER_ERROR",

	// Other errors
	CHUNKING_ERROR: "INTERNAL_SERVER_ERROR",
};

// =============================================================================
// Error Transformation
// =============================================================================

/**
 * Application error structure
 */
interface AppError {
	readonly code: string;
	readonly message: string;
	readonly cause?: unknown;
	readonly [key: string]: unknown;
}

/**
 * Check if an object is an application error
 */
function isAppError(error: unknown): error is AppError {
	return (
		typeof error === "object" &&
		error !== null &&
		"code" in error &&
		"message" in error &&
		typeof (error as AppError).code === "string" &&
		typeof (error as AppError).message === "string"
	);
}

/**
 * Transform an application error into a tRPC error
 */
export function toTRPCError(error: unknown): TRPCError {
	if (error instanceof TRPCError) {
		return error;
	}

	if (isAppError(error)) {
		const trpcCode = errorCodeMapping[error.code] ?? "INTERNAL_SERVER_ERROR";

		return new TRPCError({
			code: trpcCode,
			message: error.message,
			cause: error,
		});
	}

	// Unknown error
	return new TRPCError({
		code: "INTERNAL_SERVER_ERROR",
		message: error instanceof Error ? error.message : "An unexpected error occurred",
		cause: error,
	});
}

/**
 * Extract retry information from an error
 */
export function getRetryInfo(error: unknown): { retryable: boolean; retryAfterMs?: number } {
	if (!isAppError(error)) {
		return { retryable: false };
	}

	const retryableCodes = [
		"READER_RATE_LIMIT",
		"LLM_RATE_LIMIT",
		"READER_API_ERROR",
		"READWISE_API_ERROR",
		"LLM_FAILURE",
		"EMBEDDING_ERROR",
		"VECTOR_STORE_ERROR",
		"GRAPH_ERROR",
		"RERANK_ERROR",
	];

	if (!retryableCodes.includes(error.code)) {
		return { retryable: false };
	}

	const retryAfterMs =
		"retryAfterMs" in error && typeof error["retryAfterMs"] === "number"
			? (error["retryAfterMs"] as number)
			: undefined;

	if (retryAfterMs !== undefined) {
		return { retryable: true, retryAfterMs };
	}
	return { retryable: true };
}

/**
 * Unwrap a Result and throw tRPC error on failure
 *
 * Usage:
 * ```ts
 * const data = unwrapOrThrow(await someUseCase());
 * ```
 */
export function unwrapOrThrow<T, E>(result: { ok: true; value: T } | { ok: false; error: E }): T {
	if (result.ok) {
		return result.value;
	}
	throw toTRPCError(result.error);
}
