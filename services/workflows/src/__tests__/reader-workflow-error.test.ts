import { describe, expect, test } from "bun:test";
import { NonRetriableError, RetryAfterError } from "inngest";
import { toReaderWorkflowError } from "../inngest/reader-workflow-error.ts";

describe("toReaderWorkflowError", () => {
	test("preserves Reader retry delays for Inngest", () => {
		const error = toReaderWorkflowError({
			code: "READER_RATE_LIMIT",
			message: "Reader API rate limit exceeded",
			retryAfterMs: 12_000,
		});

		expect(error).toBeInstanceOf(RetryAfterError);
	});

	test("does not retry invalid tagged document requests", () => {
		const error = toReaderWorkflowError({
			code: "INGEST_VALIDATION_ERROR",
			message: "Document not found",
		});

		expect(error).toBeInstanceOf(NonRetriableError);
	});
});
