/**
 * Operation Logging & Instrumentation
 *
 * Combines structured logging with OpenTelemetry tracing and metrics
 * for comprehensive operation observability.
 */

import type { Attributes, Span } from "@opentelemetry/api";
import type { Logger } from "pino";
import { createModuleLogger, logError, logTiming } from "../logger.ts";
import { recordMetric } from "./metrics.ts";
import {
	getTraceId,
	recordException,
	setSpanAttributes,
	withSpan,
	withSpanAsync,
} from "./tracing.ts";

/**
 * Context for an operation
 */
export interface OperationContext {
	/** Operation name (e.g., "ingest", "distill", "index") */
	readonly operation: string;
	/** Module/service name */
	readonly module: string;
	/** Document ID if applicable */
	readonly documentId?: string;
	/** Run ID for workflow correlation */
	readonly runId?: string;
	/** Additional context attributes */
	readonly attributes?: Record<string, string | number | boolean>;
}

/**
 * Result of an operation (for metrics/logging)
 */
export interface OperationResult {
	/** Whether the operation succeeded */
	readonly success: boolean;
	/** Number of items processed */
	readonly itemCount?: number;
	/** Any error that occurred */
	readonly error?: Error;
	/** Additional result metadata */
	readonly metadata?: Record<string, unknown>;
}

/**
 * Creates a logger configured for operation tracking
 */
export function createOperationLogger(ctx: OperationContext): Logger {
	const baseLogger = createModuleLogger(ctx.module);
	const childContext: Record<string, unknown> = {
		operation: ctx.operation,
	};
	if (ctx.documentId !== undefined) {
		childContext["documentId"] = ctx.documentId;
	}
	if (ctx.runId !== undefined) {
		childContext["runId"] = ctx.runId;
	}
	if (ctx.attributes !== undefined) {
		Object.assign(childContext, ctx.attributes);
	}
	return baseLogger.child(childContext);
}

/**
 * Build span attributes from operation context
 */
function buildSpanAttributes(ctx: OperationContext): Attributes {
	const attrs: Attributes = {
		"operation.name": ctx.operation,
		"operation.module": ctx.module,
	};
	if (ctx.documentId !== undefined) {
		attrs["document.id"] = ctx.documentId;
	}
	if (ctx.runId !== undefined) {
		attrs["run.id"] = ctx.runId;
	}
	if (ctx.attributes !== undefined) {
		Object.assign(attrs, ctx.attributes);
	}
	return attrs;
}

/**
 * Execute a synchronous operation with full instrumentation
 */
export function withOperation<T>(ctx: OperationContext, fn: (logger: Logger, span: Span) => T): T {
	const logger = createOperationLogger(ctx);
	const startTime = Date.now();

	return withSpan(`${ctx.module}.${ctx.operation}`, (span) => {
		// Add context to span
		setSpanAttributes(span, buildSpanAttributes(ctx));

		const traceId = getTraceId();
		const loggerWithTrace = traceId !== undefined ? logger.child({ traceId }) : logger;

		loggerWithTrace.info("Operation started");

		try {
			const result = fn(loggerWithTrace, span);

			// Record success metrics
			const duration = Date.now() - startTime;
			recordMetric("operation", 1, {
				operation: ctx.operation,
				module: ctx.module,
				status: "success",
			});
			recordMetric("duration", duration, {
				operation: ctx.operation,
				module: ctx.module,
			});

			logTiming(loggerWithTrace, ctx.operation, startTime);
			return result;
		} catch (error) {
			// Record error metrics
			const duration = Date.now() - startTime;
			recordMetric("operation", 1, {
				operation: ctx.operation,
				module: ctx.module,
				status: "error",
			});
			recordMetric("error", 1, {
				operation: ctx.operation,
				module: ctx.module,
				error_type: error instanceof Error ? error.name : "Unknown",
			});
			recordMetric("duration", duration, {
				operation: ctx.operation,
				module: ctx.module,
			});

			if (error instanceof Error) {
				logError(loggerWithTrace, error, `Operation failed: ${ctx.operation}`);
				recordException(span, error);
			}

			throw error;
		}
	});
}

/**
 * Execute an async operation with full instrumentation
 */
export async function withOperationAsync<T>(
	ctx: OperationContext,
	fn: (logger: Logger, span: Span) => Promise<T>,
): Promise<T> {
	const logger = createOperationLogger(ctx);
	const startTime = Date.now();

	return withSpanAsync(`${ctx.module}.${ctx.operation}`, async (span) => {
		// Add context to span
		setSpanAttributes(span, buildSpanAttributes(ctx));

		const traceId = getTraceId();
		const loggerWithTrace = traceId !== undefined ? logger.child({ traceId }) : logger;

		loggerWithTrace.info("Operation started");

		try {
			const result = await fn(loggerWithTrace, span);

			// Record success metrics
			const duration = Date.now() - startTime;
			recordMetric("operation", 1, {
				operation: ctx.operation,
				module: ctx.module,
				status: "success",
			});
			recordMetric("duration", duration, {
				operation: ctx.operation,
				module: ctx.module,
			});

			logTiming(loggerWithTrace, ctx.operation, startTime);
			return result;
		} catch (error) {
			// Record error metrics
			const duration = Date.now() - startTime;
			recordMetric("operation", 1, {
				operation: ctx.operation,
				module: ctx.module,
				status: "error",
			});
			recordMetric("error", 1, {
				operation: ctx.operation,
				module: ctx.module,
				error_type: error instanceof Error ? error.name : "Unknown",
			});
			recordMetric("duration", duration, {
				operation: ctx.operation,
				module: ctx.module,
			});

			if (error instanceof Error) {
				logError(loggerWithTrace, error, `Operation failed: ${ctx.operation}`);
				recordException(span, error);
			}

			throw error;
		}
	});
}

/**
 * Record operation result metrics (useful for more detailed tracking)
 */
export function recordOperationResult(ctx: OperationContext, result: OperationResult): void {
	const attrs: Attributes = {
		operation: ctx.operation,
		module: ctx.module,
		status: result.success ? "success" : "error",
	};
	if (result.error !== undefined) {
		attrs["error_type"] = result.error.name;
	}

	recordMetric("operation", 1, attrs);

	if (result.itemCount !== undefined) {
		recordMetric("operation", result.itemCount, {
			operation: ctx.operation,
			module: ctx.module,
			metric: "items_processed",
		});
	}
}
