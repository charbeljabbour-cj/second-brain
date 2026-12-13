/**
 * Metrics Utilities
 *
 * Provides helper functions for creating and recording OpenTelemetry metrics.
 */

import {
	type Attributes,
	type Counter,
	type Histogram,
	type UpDownCounter,
	metrics,
} from "@opentelemetry/api";

const METER_NAME = "my-second-brain";

/**
 * Options for creating metrics
 */
export interface MetricOptions {
	/** Metric description */
	readonly description?: string;
	/** Unit of measurement */
	readonly unit?: string;
}

/**
 * Get the meter instance
 */
function getMeter() {
	return metrics.getMeter(METER_NAME);
}

/**
 * Build options object conditionally to satisfy exactOptionalPropertyTypes
 */
function buildMetricOptions(options?: MetricOptions): { description?: string; unit?: string } {
	const result: { description?: string; unit?: string } = {};
	if (options?.description !== undefined) {
		result.description = options.description;
	}
	if (options?.unit !== undefined) {
		result.unit = options.unit;
	}
	return result;
}

/**
 * Create a counter metric (monotonically increasing)
 * Use for: request counts, error counts, events processed
 */
export function createCounter(name: string, options?: MetricOptions): Counter {
	return getMeter().createCounter(name, buildMetricOptions(options));
}

/**
 * Create a histogram metric (distribution of values)
 * Use for: request duration, payload sizes, batch sizes
 */
export function createHistogram(name: string, options?: MetricOptions): Histogram {
	return getMeter().createHistogram(name, buildMetricOptions(options));
}

/**
 * Create an up-down counter (can increase or decrease)
 * Use for: queue depth, active connections, in-flight requests
 */
export function createUpDownCounter(name: string, options?: MetricOptions): UpDownCounter {
	return getMeter().createUpDownCounter(name, buildMetricOptions(options));
}

/**
 * Create an observable gauge (async callback-based)
 * Use for: current memory usage, CPU usage, connection pool size
 */
export function createObservableGauge(
	name: string,
	callback: () => number | Promise<number>,
	options?: MetricOptions,
): void {
	getMeter()
		.createObservableGauge(name, buildMetricOptions(options))
		.addCallback(async (observableResult) => {
			const value = await callback();
			observableResult.observe(value);
		});
}

// Pre-defined application metrics
let operationCounter: Counter | null = null;
let operationDuration: Histogram | null = null;
let operationErrors: Counter | null = null;
let aiTokensUsed: Counter | null = null;
let aiCostUsd: Counter | null = null;

/**
 * Initialize standard application metrics
 */
function ensureMetricsInitialized(): void {
	if (operationCounter === null) {
		operationCounter = createCounter("operation_total", {
			description: "Total number of operations executed",
			unit: "1",
		});
	}
	if (operationDuration === null) {
		operationDuration = createHistogram("operation_duration_ms", {
			description: "Duration of operations in milliseconds",
			unit: "ms",
		});
	}
	if (operationErrors === null) {
		operationErrors = createCounter("operation_errors_total", {
			description: "Total number of operation errors",
			unit: "1",
		});
	}
	if (aiTokensUsed === null) {
		aiTokensUsed = createCounter("ai_tokens_total", {
			description: "Total AI tokens used",
			unit: "1",
		});
	}
	if (aiCostUsd === null) {
		aiCostUsd = createCounter("ai_cost_usd_total", {
			description: "Total AI cost in USD",
			unit: "USD",
		});
	}
}

/**
 * Record a metric value with standard attributes
 */
export function recordMetric(
	type: "operation" | "duration" | "error" | "ai_tokens" | "ai_cost",
	value: number,
	attributes?: Attributes,
): void {
	ensureMetricsInitialized();

	switch (type) {
		case "operation":
			operationCounter?.add(value, attributes);
			break;
		case "duration":
			operationDuration?.record(value, attributes);
			break;
		case "error":
			operationErrors?.add(value, attributes);
			break;
		case "ai_tokens":
			aiTokensUsed?.add(value, attributes);
			break;
		case "ai_cost":
			aiCostUsd?.add(value, attributes);
			break;
	}
}

/**
 * Convenience function to increment a counter by 1
 */
export function incrementCounter(counter: Counter, attributes?: Attributes): void {
	counter.add(1, attributes);
}
