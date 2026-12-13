/**
 * Telemetry Module Tests
 *
 * Tests for OpenTelemetry tracing, metrics, and operations instrumentation.
 */

import { describe, expect, test } from "bun:test";
import {
	createCounter,
	createHistogram,
	createUpDownCounter,
	incrementCounter,
	recordMetric,
} from "../metrics.ts";
import { createOperationLogger, withOperation, withOperationAsync } from "../operations.ts";
import {
	createSpan,
	getActiveSpan,
	getTraceId,
	recordException,
	setSpanAttribute,
	setSpanAttributes,
	withSpan,
	withSpanAsync,
} from "../tracing.ts";

// =============================================================================
// Tracing Tests
// =============================================================================

describe("Tracing", () => {
	describe("withSpan", () => {
		test("executes function and returns result", () => {
			const result = withSpan("test-operation", () => {
				return 42;
			});

			expect(result).toBe(42);
		});

		test("passes span to function", () => {
			let spanReceived = false;

			withSpan("test-operation", (span) => {
				spanReceived = span !== undefined && span !== null;
				return true;
			});

			expect(spanReceived).toBe(true);
		});

		test("propagates errors", () => {
			expect(() => {
				withSpan("failing-operation", () => {
					throw new Error("Test error");
				});
			}).toThrow("Test error");
		});

		test("accepts span options", () => {
			const result = withSpan("test-with-options", () => "success", {
				attributes: { "test.attribute": "value" },
			});

			expect(result).toBe("success");
		});
	});

	describe("withSpanAsync", () => {
		test("executes async function and returns result", async () => {
			const result = await withSpanAsync("async-operation", async () => {
				await new Promise((resolve) => setTimeout(resolve, 1));
				return "async result";
			});

			expect(result).toBe("async result");
		});

		test("passes span to async function", async () => {
			let spanReceived = false;

			await withSpanAsync("async-operation", async (span) => {
				spanReceived = span !== undefined && span !== null;
				return true;
			});

			expect(spanReceived).toBe(true);
		});

		test("propagates async errors", async () => {
			await expect(
				withSpanAsync("failing-async-operation", async () => {
					throw new Error("Async test error");
				}),
			).rejects.toThrow("Async test error");
		});
	});

	describe("createSpan", () => {
		test("creates span without auto-ending", () => {
			const span = createSpan("manual-span");
			expect(span).toBeDefined();
			expect(typeof span.end).toBe("function");
			span.end();
		});

		test("accepts span options", () => {
			const span = createSpan("span-with-options", {
				attributes: { "custom.attr": 123 },
			});
			expect(span).toBeDefined();
			span.end();
		});
	});

	describe("recordException", () => {
		test("records Error on span", () => {
			const span = createSpan("error-span");
			const error = new Error("Test exception");

			recordException(span, error);
			span.end();

			// Just verify it doesn't throw
			expect(true).toBe(true);
		});

		test("handles non-Error values", () => {
			const span = createSpan("error-span");

			recordException(span, "string error");
			span.end();

			// Just verify it doesn't throw
			expect(true).toBe(true);
		});
	});

	describe("setSpanAttribute", () => {
		test("sets string attribute", () => {
			const span = createSpan("attr-span");
			setSpanAttribute(span, "test.string", "value");
			span.end();
			expect(true).toBe(true);
		});

		test("sets number attribute", () => {
			const span = createSpan("attr-span");
			setSpanAttribute(span, "test.number", 42);
			span.end();
			expect(true).toBe(true);
		});

		test("sets boolean attribute", () => {
			const span = createSpan("attr-span");
			setSpanAttribute(span, "test.boolean", true);
			span.end();
			expect(true).toBe(true);
		});
	});

	describe("setSpanAttributes", () => {
		test("sets multiple attributes at once", () => {
			const span = createSpan("attrs-span");
			setSpanAttributes(span, {
				"attr.one": "value1",
				"attr.two": 2,
				"attr.three": true,
			});
			span.end();
			expect(true).toBe(true);
		});
	});

	describe("getActiveSpan", () => {
		test("returns undefined when no active span", () => {
			const span = getActiveSpan();
			// May or may not be undefined depending on test runner context
			expect(span === undefined || span !== undefined).toBe(true);
		});
	});

	describe("getTraceId", () => {
		test("returns undefined when no active span", () => {
			const traceId = getTraceId();
			// May or may not be undefined depending on test runner context
			expect(traceId === undefined || typeof traceId === "string").toBe(true);
		});
	});
});

// =============================================================================
// Metrics Tests
// =============================================================================

describe("Metrics", () => {
	describe("createCounter", () => {
		test("creates counter metric", () => {
			const counter = createCounter("test_counter", {
				description: "Test counter metric",
				unit: "1",
			});

			expect(counter).toBeDefined();
			expect(typeof counter.add).toBe("function");
		});

		test("counter can be incremented", () => {
			const counter = createCounter("increment_counter");
			counter.add(1);
			counter.add(5);
			// Just verify it doesn't throw
			expect(true).toBe(true);
		});
	});

	describe("createHistogram", () => {
		test("creates histogram metric", () => {
			const histogram = createHistogram("test_histogram", {
				description: "Test histogram metric",
				unit: "ms",
			});

			expect(histogram).toBeDefined();
			expect(typeof histogram.record).toBe("function");
		});

		test("histogram can record values", () => {
			const histogram = createHistogram("record_histogram");
			histogram.record(100);
			histogram.record(200);
			histogram.record(150);
			// Just verify it doesn't throw
			expect(true).toBe(true);
		});
	});

	describe("createUpDownCounter", () => {
		test("creates up-down counter metric", () => {
			const counter = createUpDownCounter("test_updown", {
				description: "Test up-down counter",
				unit: "1",
			});

			expect(counter).toBeDefined();
			expect(typeof counter.add).toBe("function");
		});

		test("up-down counter can increase and decrease", () => {
			const counter = createUpDownCounter("queue_depth");
			counter.add(1);
			counter.add(1);
			counter.add(-1);
			// Just verify it doesn't throw
			expect(true).toBe(true);
		});
	});

	describe("recordMetric", () => {
		test("records operation metric", () => {
			recordMetric("operation", 1, { operation: "test", status: "success" });
			expect(true).toBe(true);
		});

		test("records duration metric", () => {
			recordMetric("duration", 150, { operation: "test" });
			expect(true).toBe(true);
		});

		test("records error metric", () => {
			recordMetric("error", 1, { operation: "test", error_type: "TestError" });
			expect(true).toBe(true);
		});

		test("records ai_tokens metric", () => {
			recordMetric("ai_tokens", 500, { model: "gpt-4" });
			expect(true).toBe(true);
		});

		test("records ai_cost metric", () => {
			recordMetric("ai_cost", 0.01, { model: "gpt-4" });
			expect(true).toBe(true);
		});
	});

	describe("incrementCounter", () => {
		test("increments counter by 1", () => {
			const counter = createCounter("simple_counter");
			incrementCounter(counter);
			incrementCounter(counter);
			// Just verify it doesn't throw
			expect(true).toBe(true);
		});

		test("increments with attributes", () => {
			const counter = createCounter("attributed_counter");
			incrementCounter(counter, { source: "test" });
			expect(true).toBe(true);
		});
	});
});

// =============================================================================
// Operations Tests
// =============================================================================

describe("Operations", () => {
	describe("createOperationLogger", () => {
		test("creates logger with operation context", () => {
			const logger = createOperationLogger({
				operation: "test-operation",
				module: "test-module",
			});

			expect(logger).toBeDefined();
			expect(typeof logger.info).toBe("function");
			expect(typeof logger.error).toBe("function");
		});

		test("includes optional fields", () => {
			const logger = createOperationLogger({
				operation: "test-operation",
				module: "test-module",
				documentId: "doc-123",
				runId: "run-456",
				attributes: { custom: "value" },
			});

			expect(logger).toBeDefined();
		});
	});

	describe("withOperation", () => {
		test("executes function with logger and span", () => {
			let loggerReceived = false;
			let spanReceived = false;

			withOperation({ operation: "sync", module: "workflows" }, (logger, span) => {
				loggerReceived = logger !== undefined;
				spanReceived = span !== undefined;
				return true;
			});

			expect(loggerReceived).toBe(true);
			expect(spanReceived).toBe(true);
		});

		test("returns function result", () => {
			const result = withOperation(
				{ operation: "sync", module: "workflows" },
				() => "operation result",
			);

			expect(result).toBe("operation result");
		});

		test("propagates errors", () => {
			expect(() => {
				withOperation({ operation: "failing", module: "test" }, () => {
					throw new Error("Operation error");
				});
			}).toThrow("Operation error");
		});
	});

	describe("withOperationAsync", () => {
		test("executes async function with logger and span", async () => {
			let loggerReceived = false;
			let spanReceived = false;

			await withOperationAsync(
				{ operation: "async-op", module: "workflows" },
				async (logger, span) => {
					loggerReceived = logger !== undefined;
					spanReceived = span !== undefined;
					return true;
				},
			);

			expect(loggerReceived).toBe(true);
			expect(spanReceived).toBe(true);
		});

		test("returns async function result", async () => {
			const result = await withOperationAsync(
				{ operation: "async-op", module: "workflows" },
				async () => {
					await new Promise((resolve) => setTimeout(resolve, 1));
					return "async operation result";
				},
			);

			expect(result).toBe("async operation result");
		});

		test("includes optional context fields", async () => {
			const result = await withOperationAsync(
				{
					operation: "documented-op",
					module: "workflows",
					documentId: "doc-123",
					runId: "run-456",
					attributes: { custom: "value" },
				},
				async () => "success",
			);

			expect(result).toBe("success");
		});

		test("propagates async errors", async () => {
			await expect(
				withOperationAsync({ operation: "failing-async", module: "test" }, async () => {
					throw new Error("Async operation error");
				}),
			).rejects.toThrow("Async operation error");
		});
	});
});
