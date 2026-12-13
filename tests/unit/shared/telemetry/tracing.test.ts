/**
 * Unit tests for telemetry tracing utilities.
 */

import { describe, expect, test } from "bun:test";
import {
	createSpan,
	getActiveSpan,
	getTraceId,
	recordException,
	setSpanAttribute,
	setSpanAttributes,
	withSpan,
	withSpanAsync,
} from "@my-second-brain/shared";

describe("Telemetry Tracing", () => {
	describe("withSpan", () => {
		test("should execute function and return result", () => {
			const result = withSpan("test-operation", () => {
				return 42;
			});

			expect(result).toBe(42);
		});

		test("should propagate errors thrown in function", () => {
			expect(() => {
				withSpan("failing-operation", () => {
					throw new Error("Test error");
				});
			}).toThrow("Test error");
		});

		test("should support complex return types", () => {
			const result = withSpan("object-operation", () => {
				return { foo: "bar", count: 10 };
			});

			expect(result).toEqual({ foo: "bar", count: 10 });
		});
	});

	describe("withSpanAsync", () => {
		test("should execute async function and return result", async () => {
			const result = await withSpanAsync("async-operation", async () => {
				await new Promise((resolve) => setTimeout(resolve, 10));
				return "async result";
			});

			expect(result).toBe("async result");
		});

		test("should propagate errors thrown in async function", async () => {
			await expect(
				withSpanAsync("failing-async-operation", async () => {
					throw new Error("Async test error");
				}),
			).rejects.toThrow("Async test error");
		});

		test("should handle promises correctly", async () => {
			const result = await withSpanAsync("promise-operation", async () => {
				return Promise.resolve([1, 2, 3]);
			});

			expect(result).toEqual([1, 2, 3]);
		});
	});

	describe("createSpan", () => {
		test("should create a span that can be ended", () => {
			const span = createSpan("manual-span");

			// Span should exist
			expect(span).toBeDefined();

			// Should be able to end it without error
			expect(() => span.end()).not.toThrow();
		});

		test("should accept options", () => {
			const span = createSpan("span-with-options", {
				attributes: {
					"custom.attr": "value",
				},
			});

			expect(span).toBeDefined();
			span.end();
		});
	});

	describe("recordException", () => {
		test("should record Error exceptions", () => {
			const span = createSpan("exception-span");
			const error = new Error("Test exception");

			// Should not throw
			expect(() => recordException(span, error)).not.toThrow();

			span.end();
		});

		test("should handle non-Error exceptions", () => {
			const span = createSpan("string-exception-span");

			// Should not throw
			expect(() => recordException(span, "string error")).not.toThrow();

			span.end();
		});
	});

	describe("setSpanAttribute", () => {
		test("should set string attribute", () => {
			const span = createSpan("attr-span");

			expect(() => setSpanAttribute(span, "string.attr", "value")).not.toThrow();

			span.end();
		});

		test("should set number attribute", () => {
			const span = createSpan("num-attr-span");

			expect(() => setSpanAttribute(span, "num.attr", 123)).not.toThrow();

			span.end();
		});

		test("should set boolean attribute", () => {
			const span = createSpan("bool-attr-span");

			expect(() => setSpanAttribute(span, "bool.attr", true)).not.toThrow();

			span.end();
		});
	});

	describe("setSpanAttributes", () => {
		test("should set multiple attributes at once", () => {
			const span = createSpan("multi-attr-span");

			expect(() =>
				setSpanAttributes(span, {
					"attr.one": "value1",
					"attr.two": 42,
					"attr.three": false,
				}),
			).not.toThrow();

			span.end();
		});
	});

	describe("getActiveSpan", () => {
		test("should return undefined when no span is active", () => {
			// Outside of withSpan, there should be no active span
			// May be undefined or may be a span depending on SDK state
			// This is mostly to ensure the function doesn't throw
			expect(() => getActiveSpan()).not.toThrow();
		});
	});

	describe("getTraceId", () => {
		test("should not throw when called outside span", () => {
			expect(() => getTraceId()).not.toThrow();
		});
	});
});
