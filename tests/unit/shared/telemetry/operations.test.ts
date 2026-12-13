/**
 * Unit tests for telemetry operations utilities.
 */

import { describe, expect, test } from "bun:test";
import {
	type OperationContext,
	createOperationLogger,
	withOperation,
	withOperationAsync,
} from "@my-second-brain/shared";

describe("Telemetry Operations", () => {
	describe("createOperationLogger", () => {
		test("should create a logger with operation context", () => {
			const ctx: OperationContext = {
				operation: "test-op",
				module: "test-module",
			};

			const logger = createOperationLogger(ctx);

			expect(logger).toBeDefined();
			expect(typeof logger.info).toBe("function");
			expect(typeof logger.error).toBe("function");
		});

		test("should include documentId in logger context", () => {
			const ctx: OperationContext = {
				operation: "test-op",
				module: "test-module",
				documentId: "doc-123",
			};

			const logger = createOperationLogger(ctx);

			// Logger should be created successfully with documentId
			expect(logger).toBeDefined();
		});

		test("should include runId in logger context", () => {
			const ctx: OperationContext = {
				operation: "test-op",
				module: "test-module",
				runId: "run-456",
			};

			const logger = createOperationLogger(ctx);

			expect(logger).toBeDefined();
		});

		test("should include custom attributes in logger context", () => {
			const ctx: OperationContext = {
				operation: "test-op",
				module: "test-module",
				attributes: {
					customKey: "customValue",
					numericAttr: 42,
				},
			};

			const logger = createOperationLogger(ctx);

			expect(logger).toBeDefined();
		});
	});

	describe("withOperation", () => {
		test("should execute sync operation and return result", () => {
			const ctx: OperationContext = {
				operation: "sync-test",
				module: "test-module",
			};

			const result = withOperation(ctx, (logger, span) => {
				expect(logger).toBeDefined();
				expect(span).toBeDefined();
				return "sync-result";
			});

			expect(result).toBe("sync-result");
		});

		test("should propagate errors from sync operation", () => {
			const ctx: OperationContext = {
				operation: "failing-sync",
				module: "test-module",
			};

			expect(() =>
				withOperation(ctx, () => {
					throw new Error("Sync operation failed");
				}),
			).toThrow("Sync operation failed");
		});

		test("should work with complex return types", () => {
			const ctx: OperationContext = {
				operation: "complex-sync",
				module: "test-module",
			};

			const result = withOperation(ctx, () => {
				return { items: [1, 2, 3], total: 3 };
			});

			expect(result).toEqual({ items: [1, 2, 3], total: 3 });
		});

		test("should support all context fields", () => {
			const ctx: OperationContext = {
				operation: "full-context",
				module: "test-module",
				documentId: "doc-789",
				runId: "run-012",
				attributes: {
					source: "test",
				},
			};

			const result = withOperation(ctx, () => "done");

			expect(result).toBe("done");
		});
	});

	describe("withOperationAsync", () => {
		test("should execute async operation and return result", async () => {
			const ctx: OperationContext = {
				operation: "async-test",
				module: "test-module",
			};

			const result = await withOperationAsync(ctx, async (logger, span) => {
				expect(logger).toBeDefined();
				expect(span).toBeDefined();
				await new Promise((resolve) => setTimeout(resolve, 10));
				return "async-result";
			});

			expect(result).toBe("async-result");
		});

		test("should propagate errors from async operation", async () => {
			const ctx: OperationContext = {
				operation: "failing-async",
				module: "test-module",
			};

			await expect(
				withOperationAsync(ctx, async () => {
					throw new Error("Async operation failed");
				}),
			).rejects.toThrow("Async operation failed");
		});

		test("should work with promises", async () => {
			const ctx: OperationContext = {
				operation: "promise-test",
				module: "test-module",
			};

			const result = await withOperationAsync(ctx, async () => {
				return Promise.resolve({ success: true });
			});

			expect(result).toEqual({ success: true });
		});

		test("should support all context fields", async () => {
			const ctx: OperationContext = {
				operation: "full-async-context",
				module: "test-module",
				documentId: "doc-abc",
				runId: "run-def",
				attributes: {
					priority: 1,
				},
			};

			const result = await withOperationAsync(ctx, async () => "async-done");

			expect(result).toBe("async-done");
		});
	});
});
