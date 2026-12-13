/**
 * Telemetry Setup
 *
 * Initializes OpenTelemetry with tracing, metrics, and exporters.
 */

import { DiagConsoleLogger, DiagLogLevel, diag } from "@opentelemetry/api";
import { PrometheusExporter } from "@opentelemetry/exporter-prometheus";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ConsoleMetricExporter, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { BatchSpanProcessor, ConsoleSpanExporter } from "@opentelemetry/sdk-trace-node";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";

/**
 * Telemetry configuration options
 */
export interface TelemetryConfig {
	/** Service name for identification */
	readonly serviceName: string;
	/** Service version */
	readonly serviceVersion: string;
	/** Deployment environment (development, staging, production) */
	readonly environment: string;
	/** Enable Prometheus metrics endpoint */
	readonly enablePrometheus: boolean;
	/** Prometheus port (default: 9464) */
	readonly prometheusPort: number;
	/** Enable console span export (for debugging) */
	readonly enableConsoleSpans: boolean;
	/** Enable console metric export (for debugging) */
	readonly enableConsoleMetrics: boolean;
	/** Enable OpenTelemetry debug logging */
	readonly enableDebug: boolean;
}

const defaultConfig: TelemetryConfig = {
	serviceName: "my-second-brain",
	serviceVersion: "0.1.0",
	environment: process.env["NODE_ENV"] ?? "development",
	enablePrometheus: true,
	prometheusPort: 9464,
	enableConsoleSpans: false,
	enableConsoleMetrics: false,
	enableDebug: false,
};

let sdk: NodeSDK | null = null;
let prometheusExporter: PrometheusExporter | null = null;

/**
 * Initialize OpenTelemetry SDK with tracing and metrics
 */
export function initTelemetry(config: Partial<TelemetryConfig> = {}): void {
	const mergedConfig = { ...defaultConfig, ...config };

	// Enable debug logging if requested
	if (mergedConfig.enableDebug) {
		diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.DEBUG);
	}

	// Create resource with service information
	const resource = resourceFromAttributes({
		[ATTR_SERVICE_NAME]: mergedConfig.serviceName,
		[ATTR_SERVICE_VERSION]: mergedConfig.serviceVersion,
		"deployment.environment": mergedConfig.environment,
	});

	// Configure span processors
	const spanProcessors = [];
	if (mergedConfig.enableConsoleSpans) {
		spanProcessors.push(new BatchSpanProcessor(new ConsoleSpanExporter()));
	}

	// Configure metric readers
	const metricReaders: Array<PrometheusExporter | PeriodicExportingMetricReader> = [];

	if (mergedConfig.enablePrometheus) {
		prometheusExporter = new PrometheusExporter({
			port: mergedConfig.prometheusPort,
			preventServerStart: false,
		});
		metricReaders.push(prometheusExporter);
	}

	if (mergedConfig.enableConsoleMetrics) {
		metricReaders.push(
			new PeriodicExportingMetricReader({
				exporter: new ConsoleMetricExporter(),
				exportIntervalMillis: 10000,
			}),
		);
	}

	// Initialize SDK with conditional configuration
	const firstMetricReader = metricReaders[0];
	if (spanProcessors.length > 0 && firstMetricReader !== undefined) {
		sdk = new NodeSDK({
			resource,
			spanProcessors,
			metricReader: firstMetricReader,
		});
	} else if (spanProcessors.length > 0) {
		sdk = new NodeSDK({
			resource,
			spanProcessors,
		});
	} else if (firstMetricReader !== undefined) {
		sdk = new NodeSDK({
			resource,
			metricReader: firstMetricReader,
		});
	} else {
		sdk = new NodeSDK({
			resource,
		});
	}

	sdk.start();
}

/**
 * Gracefully shutdown telemetry
 */
export async function shutdownTelemetry(): Promise<void> {
	if (sdk !== null) {
		await sdk.shutdown();
		sdk = null;
	}

	if (prometheusExporter !== null) {
		await prometheusExporter.shutdown();
		prometheusExporter = null;
	}
}
