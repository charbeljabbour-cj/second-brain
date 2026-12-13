/**
 * Error Handler Tests
 *
 * Tests for error mapping and result unwrapping utilities.
 */

import { describe, expect, test } from "bun:test";
import { TRPCError } from "@trpc/server";
import { getRetryInfo, toTRPCError, unwrapOrThrow } from "../trpc/error-handler.ts";

// =============================================================================
// toTRPCError Tests
// =============================================================================

describe("toTRPCError", () => {
	test("should return TRPCError unchanged", () => {
		const originalError = new TRPCError({
			code: "NOT_FOUND",
			message: "Resource not found",
		});

		const result = toTRPCError(originalError);

		expect(result).toBe(originalError);
	});

	test("should map validation errors to BAD_REQUEST", () => {
		const appError = {
			code: "INGEST_VALIDATION_ERROR",
			message: "Invalid document format",
		};

		const result = toTRPCError(appError);

		expect(result).toBeInstanceOf(TRPCError);
		expect(result.code).toBe("BAD_REQUEST");
		expect(result.message).toBe("Invalid document format");
	});

	test("should map DISTILL_VALIDATION_ERROR to BAD_REQUEST", () => {
		const appError = {
			code: "DISTILL_VALIDATION_ERROR",
			message: "Invalid proposal",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("BAD_REQUEST");
	});

	test("should map INDEX_VALIDATION_ERROR to BAD_REQUEST", () => {
		const appError = {
			code: "INDEX_VALIDATION_ERROR",
			message: "Invalid index params",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("BAD_REQUEST");
	});

	test("should map QUERY_VALIDATION_ERROR to BAD_REQUEST", () => {
		const appError = {
			code: "QUERY_VALIDATION_ERROR",
			message: "Invalid query",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("BAD_REQUEST");
	});

	test("should map VERBATIM_MISMATCH to BAD_REQUEST", () => {
		const appError = {
			code: "VERBATIM_MISMATCH",
			message: "Highlight text does not match source",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("BAD_REQUEST");
	});

	test("should map not found errors to NOT_FOUND", () => {
		const appError = {
			code: "DOCUMENT_NOT_FOUND",
			message: "Document does not exist",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("NOT_FOUND");
	});

	test("should map PROPOSAL_NOT_FOUND to NOT_FOUND", () => {
		const appError = {
			code: "PROPOSAL_NOT_FOUND",
			message: "Proposal not found",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("NOT_FOUND");
	});

	test("should map NO_RESULTS to NOT_FOUND", () => {
		const appError = {
			code: "NO_RESULTS",
			message: "No results found",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("NOT_FOUND");
	});

	test("should map auth errors to UNAUTHORIZED", () => {
		const appError = {
			code: "READER_AUTH_ERROR",
			message: "Invalid API key",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("UNAUTHORIZED");
	});

	test("should map rate limit errors to TOO_MANY_REQUESTS", () => {
		const appError = {
			code: "READER_RATE_LIMIT",
			message: "Rate limit exceeded",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("TOO_MANY_REQUESTS");
	});

	test("should map LLM_RATE_LIMIT to TOO_MANY_REQUESTS", () => {
		const appError = {
			code: "LLM_RATE_LIMIT",
			message: "LLM rate limit exceeded",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("TOO_MANY_REQUESTS");
	});

	test("maps Research Radar boundary errors to client-facing codes", () => {
		expect(toTRPCError({ code: "INVALID_INPUT", message: "bad scope" }).code).toBe("BAD_REQUEST");
		expect(toTRPCError({ code: "INVALID_STATE", message: "already running" }).code).toBe(
			"CONFLICT",
		);
		expect(toTRPCError({ code: "RATE_LIMITED", message: "slow down" }).code).toBe(
			"TOO_MANY_REQUESTS",
		);
		expect(toTRPCError({ code: "AUTHENTICATION", message: "bad key" }).code).toBe("UNAUTHORIZED");
	});

	test("should map precondition errors to PRECONDITION_FAILED", () => {
		const appError = {
			code: "NO_APPROVED_HIGHLIGHTS",
			message: "No highlights have been approved",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("PRECONDITION_FAILED");
	});

	test("should map external service errors to INTERNAL_SERVER_ERROR", () => {
		const appError = {
			code: "LLM_FAILURE",
			message: "LLM service unavailable",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
	});

	test("should map READER_API_ERROR to INTERNAL_SERVER_ERROR", () => {
		const appError = {
			code: "READER_API_ERROR",
			message: "Reader API error",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
	});

	test("should map EMBEDDING_ERROR to INTERNAL_SERVER_ERROR", () => {
		const appError = {
			code: "EMBEDDING_ERROR",
			message: "Embedding service failed",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
	});

	test("should map VECTOR_STORE_ERROR to INTERNAL_SERVER_ERROR", () => {
		const appError = {
			code: "VECTOR_STORE_ERROR",
			message: "Vector store error",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
	});

	test("should map GRAPH_ERROR to INTERNAL_SERVER_ERROR", () => {
		const appError = {
			code: "GRAPH_ERROR",
			message: "Graph database error",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
	});

	test("should map database errors to INTERNAL_SERVER_ERROR", () => {
		const appError = {
			code: "INGEST_DB_ERROR",
			message: "Database write failed",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
	});

	test("should map unknown error codes to INTERNAL_SERVER_ERROR", () => {
		const appError = {
			code: "UNKNOWN_ERROR_CODE",
			message: "Something went wrong",
		};

		const result = toTRPCError(appError);

		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
	});

	test("should handle regular Error objects", () => {
		const error = new Error("Regular error message");

		const result = toTRPCError(error);

		expect(result).toBeInstanceOf(TRPCError);
		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
		expect(result.message).toBe("Regular error message");
	});

	test("should handle non-Error objects", () => {
		const error = "string error";

		const result = toTRPCError(error);

		expect(result).toBeInstanceOf(TRPCError);
		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
		expect(result.message).toBe("An unexpected error occurred");
	});

	test("should handle null", () => {
		const result = toTRPCError(null);

		expect(result).toBeInstanceOf(TRPCError);
		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
	});

	test("should handle undefined", () => {
		const result = toTRPCError(undefined);

		expect(result).toBeInstanceOf(TRPCError);
		expect(result.code).toBe("INTERNAL_SERVER_ERROR");
	});

	test("should preserve cause on app errors", () => {
		const appError = {
			code: "DOCUMENT_NOT_FOUND",
			message: "Document not found",
		};

		const result = toTRPCError(appError);

		// TRPCError wraps the cause - check that the error has a cause
		expect(result.cause).toBeDefined();
		// The cause message should contain our original message
		expect((result.cause as Error).message).toBe("Document not found");
	});
});

// =============================================================================
// getRetryInfo Tests
// =============================================================================

describe("getRetryInfo", () => {
	test("should return retryable true for rate limit errors", () => {
		const error = {
			code: "READER_RATE_LIMIT",
			message: "Rate limit exceeded",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(true);
	});

	test("should return retryable true for LLM rate limit", () => {
		const error = {
			code: "LLM_RATE_LIMIT",
			message: "Rate limit exceeded",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(true);
	});

	test("should return retryable true for API errors", () => {
		const error = {
			code: "READER_API_ERROR",
			message: "Service unavailable",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(true);
	});

	test("should return retryable true for LLM failures", () => {
		const error = {
			code: "LLM_FAILURE",
			message: "LLM failed",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(true);
	});

	test("should return retryable true for embedding errors", () => {
		const error = {
			code: "EMBEDDING_ERROR",
			message: "Embedding failed",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(true);
	});

	test("should return retryable true for vector store errors", () => {
		const error = {
			code: "VECTOR_STORE_ERROR",
			message: "Vector store error",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(true);
	});

	test("should return retryable true for graph errors", () => {
		const error = {
			code: "GRAPH_ERROR",
			message: "Graph error",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(true);
	});

	test("should return retryable true for rerank errors", () => {
		const error = {
			code: "RERANK_ERROR",
			message: "Rerank error",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(true);
	});

	test("should return retryable false for validation errors", () => {
		const error = {
			code: "INGEST_VALIDATION_ERROR",
			message: "Invalid input",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(false);
	});

	test("should return retryable false for not found errors", () => {
		const error = {
			code: "DOCUMENT_NOT_FOUND",
			message: "Not found",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(false);
	});

	test("should extract retryAfterMs when present", () => {
		const error = {
			code: "READER_RATE_LIMIT",
			message: "Rate limit exceeded",
			retryAfterMs: 5000,
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(true);
		expect(result.retryAfterMs).toBe(5000);
	});

	test("should return undefined retryAfterMs when not present", () => {
		const error = {
			code: "READER_RATE_LIMIT",
			message: "Rate limit exceeded",
		};

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(true);
		expect(result.retryAfterMs).toBeUndefined();
	});

	test("should return retryable false for non-app errors", () => {
		const error = new Error("Regular error");

		const result = getRetryInfo(error);

		expect(result.retryable).toBe(false);
	});

	test("should return retryable false for non-object errors", () => {
		const result = getRetryInfo("string error");

		expect(result.retryable).toBe(false);
	});

	test("should return retryable false for null", () => {
		const result = getRetryInfo(null);

		expect(result.retryable).toBe(false);
	});
});

// =============================================================================
// unwrapOrThrow Tests
// =============================================================================

describe("unwrapOrThrow", () => {
	test("should return value on success", () => {
		const result = { ok: true as const, value: { data: "test" } };

		const value = unwrapOrThrow(result);

		expect(value).toEqual({ data: "test" });
	});

	test("should throw TRPCError on failure with app error", () => {
		const result = {
			ok: false as const,
			error: {
				code: "DOCUMENT_NOT_FOUND",
				message: "Document not found",
			},
		};

		expect(() => unwrapOrThrow(result)).toThrow(TRPCError);
		try {
			unwrapOrThrow(result);
		} catch (e) {
			expect((e as TRPCError).code).toBe("NOT_FOUND");
		}
	});

	test("should throw TRPCError on failure with unknown error", () => {
		const result = {
			ok: false as const,
			error: new Error("Unknown error"),
		};

		expect(() => unwrapOrThrow(result)).toThrow(TRPCError);
	});

	test("should preserve value type", () => {
		const result = { ok: true as const, value: 42 };

		const value = unwrapOrThrow(result);

		expect(typeof value).toBe("number");
		expect(value).toBe(42);
	});

	test("should handle complex success values", () => {
		const complexValue = {
			documents: [{ id: "1", title: "Test" }],
			total: 100,
			cursor: "abc123",
		};
		const result = { ok: true as const, value: complexValue };

		const value = unwrapOrThrow(result);

		expect(value).toEqual(complexValue);
	});

	test("should handle null as valid success value", () => {
		const result = { ok: true as const, value: null };

		const value = unwrapOrThrow(result);

		expect(value).toBeNull();
	});

	test("should handle undefined as valid success value", () => {
		const result = { ok: true as const, value: undefined };

		const value = unwrapOrThrow(result);

		expect(value).toBeUndefined();
	});
});
