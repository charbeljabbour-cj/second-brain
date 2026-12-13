/**
 * Tracing Utilities
 *
 * Provides helper functions for creating and managing OpenTelemetry spans.
 */

import {
	type Attributes,
	type Span,
	type SpanKind,
	SpanStatusCode,
	context,
	trace,
} from "@opentelemetry/api";

const TRACER_NAME = "my-second-brain";

/**
 * Options for creating a span
 */
export interface SpanOptions {
	/** Span kind (internal, server, client, producer, consumer) */
	readonly kind?: SpanKind;
	/** Initial attributes */
	readonly attributes?: Attributes;
	/** Parent span (if not using automatic context propagation) */
	readonly parent?: Span;
}

/**
 * Get the tracer instance
 */
function getTracer() {
	return trace.getTracer(TRACER_NAME);
}

/**
 * Execute a synchronous function within a span
 */
export function withSpan<T>(name: string, fn: (span: Span) => T, options?: SpanOptions): T {
	const tracer = getTracer();

	const spanOptions: { kind?: SpanKind; attributes?: Attributes } = {};
	if (options?.kind !== undefined) {
		spanOptions.kind = options.kind;
	}
	if (options?.attributes !== undefined) {
		spanOptions.attributes = options.attributes;
	}

	return tracer.startActiveSpan(name, spanOptions, (span): T => {
		try {
			const result = fn(span);
			span.setStatus({ code: SpanStatusCode.OK });
			return result;
		} catch (error) {
			recordException(span, error);
			throw error;
		} finally {
			span.end();
		}
	});
}

/**
 * Execute an async function within a span
 */
export async function withSpanAsync<T>(
	name: string,
	fn: (span: Span) => Promise<T>,
	options?: SpanOptions,
): Promise<T> {
	const tracer = getTracer();

	const spanOptions: { kind?: SpanKind; attributes?: Attributes } = {};
	if (options?.kind !== undefined) {
		spanOptions.kind = options.kind;
	}
	if (options?.attributes !== undefined) {
		spanOptions.attributes = options.attributes;
	}

	return tracer.startActiveSpan(name, spanOptions, async (span): Promise<T> => {
		try {
			const result = await fn(span);
			span.setStatus({ code: SpanStatusCode.OK });
			return result;
		} catch (error) {
			recordException(span, error);
			throw error;
		} finally {
			span.end();
		}
	});
}

/**
 * Create a span without automatically ending it
 * Caller is responsible for calling span.end()
 */
export function createSpan(name: string, options?: SpanOptions): Span {
	const tracer = getTracer();

	const spanOptions: { kind?: SpanKind; attributes?: Attributes } = {};
	if (options?.kind !== undefined) {
		spanOptions.kind = options.kind;
	}
	if (options?.attributes !== undefined) {
		spanOptions.attributes = options.attributes;
	}

	return tracer.startSpan(name, spanOptions);
}

/**
 * Record an exception on a span
 */
export function recordException(span: Span, error: unknown): void {
	if (error instanceof Error) {
		span.recordException(error);
		span.setStatus({
			code: SpanStatusCode.ERROR,
			message: error.message,
		});
	} else {
		span.setStatus({
			code: SpanStatusCode.ERROR,
			message: String(error),
		});
	}
}

/**
 * Set a single attribute on a span
 */
export function setSpanAttribute(span: Span, key: string, value: string | number | boolean): void {
	span.setAttribute(key, value);
}

/**
 * Set multiple attributes on a span
 */
export function setSpanAttributes(span: Span, attributes: Attributes): void {
	span.setAttributes(attributes);
}

/**
 * Get the currently active span (if any)
 */
export function getActiveSpan(): Span | undefined {
	return trace.getActiveSpan();
}

/**
 * Get the current trace ID (useful for correlation)
 */
export function getTraceId(): string | undefined {
	const span = getActiveSpan();
	if (span === undefined) {
		return undefined;
	}
	const spanContext = span.spanContext();
	return spanContext.traceId;
}

/**
 * Run a function with a specific span as the active context
 */
export function withActiveSpan<T>(span: Span, fn: () => T): T {
	return context.with(trace.setSpan(context.active(), span), fn);
}
