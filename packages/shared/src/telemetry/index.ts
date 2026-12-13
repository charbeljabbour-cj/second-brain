/**
 * Telemetry Module
 *
 * Lazily loads OpenTelemetry helpers so importing `@my-second-brain/shared`
 * does not immediately pull observability dependencies into unrelated tests.
 */

import { createRequire } from "node:module";
import type { Attributes, Counter, Histogram, Span } from "@opentelemetry/api";
import type { UpDownCounter } from "@opentelemetry/api";
import type { Logger } from "pino";

const require = createRequire(import.meta.url);

type SetupModule = typeof import("./setup.ts");
type TracingModule = typeof import("./tracing.ts");
type MetricsModule = typeof import("./metrics.ts");
type OperationsModule = typeof import("./operations.ts");

function loadSetupModule(): SetupModule {
	return require("./setup.ts") as SetupModule;
}

function loadTracingModule(): TracingModule {
	return require("./tracing.ts") as TracingModule;
}

function loadMetricsModule(): MetricsModule {
	return require("./metrics.ts") as MetricsModule;
}

function loadOperationsModule(): OperationsModule {
	return require("./operations.ts") as OperationsModule;
}

export type { TelemetryConfig } from "./setup.ts";
export type { SpanOptions } from "./tracing.ts";
export type { MetricOptions } from "./metrics.ts";
export type { OperationContext, OperationResult } from "./operations.ts";

export function initTelemetry(config?: Partial<import("./setup.ts").TelemetryConfig>): void {
	loadSetupModule().initTelemetry(config);
}

export async function shutdownTelemetry(): Promise<void> {
	return loadSetupModule().shutdownTelemetry();
}

export function withSpan<T>(
	name: string,
	fn: (span: Span) => T,
	options?: import("./tracing.ts").SpanOptions,
): T {
	return loadTracingModule().withSpan(name, fn, options);
}

export async function withSpanAsync<T>(
	name: string,
	fn: (span: Span) => Promise<T>,
	options?: import("./tracing.ts").SpanOptions,
): Promise<T> {
	return loadTracingModule().withSpanAsync(name, fn, options);
}

export function createSpan(name: string, options?: import("./tracing.ts").SpanOptions): Span {
	return loadTracingModule().createSpan(name, options);
}

export function recordException(span: Span, error: unknown): void {
	loadTracingModule().recordException(span, error);
}

export function setSpanAttribute(span: Span, key: string, value: string | number | boolean): void {
	loadTracingModule().setSpanAttribute(span, key, value);
}

export function setSpanAttributes(span: Span, attributes: Attributes): void {
	loadTracingModule().setSpanAttributes(span, attributes);
}

export function getActiveSpan(): Span | undefined {
	return loadTracingModule().getActiveSpan();
}

export function getTraceId(): string | undefined {
	return loadTracingModule().getTraceId();
}

export function createCounter(
	name: string,
	options?: import("./metrics.ts").MetricOptions,
): Counter {
	return loadMetricsModule().createCounter(name, options);
}

export function createHistogram(
	name: string,
	options?: import("./metrics.ts").MetricOptions,
): Histogram {
	return loadMetricsModule().createHistogram(name, options);
}

export function createUpDownCounter(
	name: string,
	options?: import("./metrics.ts").MetricOptions,
): UpDownCounter {
	return loadMetricsModule().createUpDownCounter(name, options);
}

export function createObservableGauge(
	name: string,
	callback: () => number | Promise<number>,
	options?: import("./metrics.ts").MetricOptions,
): void {
	loadMetricsModule().createObservableGauge(name, callback, options);
}

export function recordMetric(
	type: Parameters<MetricsModule["recordMetric"]>[0],
	value: number,
	attributes?: Attributes,
): void {
	loadMetricsModule().recordMetric(type, value, attributes);
}

export function incrementCounter(counter: Counter, attributes?: Attributes): void {
	loadMetricsModule().incrementCounter(counter, attributes);
}

export function createOperationLogger(ctx: import("./operations.ts").OperationContext): Logger {
	return loadOperationsModule().createOperationLogger(ctx);
}

export function withOperation<T>(
	ctx: import("./operations.ts").OperationContext,
	fn: (logger: Logger, span: Span) => T,
): T {
	return loadOperationsModule().withOperation(ctx, fn);
}

export async function withOperationAsync<T>(
	ctx: import("./operations.ts").OperationContext,
	fn: (logger: Logger, span: Span) => Promise<T>,
): Promise<T> {
	return loadOperationsModule().withOperationAsync(ctx, fn);
}
