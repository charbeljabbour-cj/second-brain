/**
 * Unit tests for telemetry metrics utilities.
 */

import { describe, expect, test } from "bun:test";
import {
	createCounter,
	createHistogram,
	createObservableGauge,
	createUpDownCounter,
	incrementCounter,
	recordMetric,
} from "@my-second-brain/shared";

const errorTypeKey = "error_type" as const;

describe("Telemetry Metrics", () => {
	describe("createCounter", () => {
		test("should create a counter without options", () => {
			const counter = createCounter("test_counter_basic");

			expect(counter).toBeDefined();
			expect(typeof counter.add).toBe("function");
		});

		test("should create a counter with options", () => {
			const counter = createCounter("test_counter_options", {
				description: "A test counter",
				unit: "requests",
			});

			expect(counter).toBeDefined();
		});

		test("should allow adding values", () => {
			const counter = createCounter("test_counter_add");

			expect(() => counter.add(1)).not.toThrow();
			expect(() => counter.add(5)).not.toThrow();
		});

		test("should allow adding values with attributes", () => {
			const counter = createCounter("test_counter_attrs");

			expect(() =>
				counter.add(1, {
					method: "GET",
					status: 200,
				}),
			).not.toThrow();
		});
	});

	describe("createHistogram", () => {
		test("should create a histogram without options", () => {
			const histogram = createHistogram("test_histogram_basic");

			expect(histogram).toBeDefined();
			expect(typeof histogram.record).toBe("function");
		});

		test("should create a histogram with options", () => {
			const histogram = createHistogram("test_histogram_options", {
				description: "A test histogram",
				unit: "ms",
			});

			expect(histogram).toBeDefined();
		});

		test("should allow recording values", () => {
			const histogram = createHistogram("test_histogram_record");

			expect(() => histogram.record(100)).not.toThrow();
			expect(() => histogram.record(250.5)).not.toThrow();
		});

		test("should allow recording values with attributes", () => {
			const histogram = createHistogram("test_histogram_attrs");

			expect(() =>
				histogram.record(150, {
					operation: "query",
					success: true,
				}),
			).not.toThrow();
		});
	});

	describe("createUpDownCounter", () => {
		test("should create an up-down counter without options", () => {
			const counter = createUpDownCounter("test_updown_basic");

			expect(counter).toBeDefined();
			expect(typeof counter.add).toBe("function");
		});

		test("should create an up-down counter with options", () => {
			const counter = createUpDownCounter("test_updown_options", {
				description: "A test up-down counter",
				unit: "connections",
			});

			expect(counter).toBeDefined();
		});

		test("should allow adding and subtracting values", () => {
			const counter = createUpDownCounter("test_updown_add");

			expect(() => counter.add(1)).not.toThrow();
			expect(() => counter.add(-1)).not.toThrow();
			expect(() => counter.add(10)).not.toThrow();
			expect(() => counter.add(-5)).not.toThrow();
		});
	});

	describe("createObservableGauge", () => {
		test("should create an observable gauge with sync callback", () => {
			expect(() =>
				createObservableGauge("test_gauge_sync", () => 42, {
					description: "A test gauge",
					unit: "items",
				}),
			).not.toThrow();
		});

		test("should create an observable gauge with async callback", () => {
			expect(() =>
				createObservableGauge(
					"test_gauge_async",
					async () => {
						return 100;
					},
					{
						description: "An async test gauge",
					},
				),
			).not.toThrow();
		});
	});

	describe("recordMetric", () => {
		test("should record operation metric", () => {
			expect(() =>
				recordMetric("operation", 1, {
					operation: "test",
					module: "test-module",
				}),
			).not.toThrow();
		});

		test("should record duration metric", () => {
			expect(() =>
				recordMetric("duration", 150, {
					operation: "test",
					module: "test-module",
				}),
			).not.toThrow();
		});

		test("should record error metric", () => {
			expect(() =>
				recordMetric("error", 1, {
					operation: "test",
					module: "test-module",
					[errorTypeKey]: "ValidationError",
				}),
			).not.toThrow();
		});

		test("should record AI tokens metric", () => {
			expect(() =>
				recordMetric("ai_tokens", 1500, {
					model: "gpt-4",
					operation: "generate",
				}),
			).not.toThrow();
		});

		test("should record AI cost metric", () => {
			expect(() =>
				recordMetric("ai_cost", 0.0025, {
					model: "gpt-4",
					operation: "generate",
				}),
			).not.toThrow();
		});
	});

	describe("incrementCounter", () => {
		test("should increment counter by 1", () => {
			const counter = createCounter("test_increment");

			expect(() => incrementCounter(counter)).not.toThrow();
		});

		test("should increment counter with attributes", () => {
			const counter = createCounter("test_increment_attrs");

			expect(() =>
				incrementCounter(counter, {
					type: "request",
				}),
			).not.toThrow();
		});
	});
});
