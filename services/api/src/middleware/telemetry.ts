/**
 * Telemetry Middleware
 *
 * OpenTelemetry-based request tracing and metrics for API endpoints.
 */

import {
	getActiveSpan,
	getTraceId,
	logger,
	recordException,
	recordMetric,
	withSpanAsync,
} from "@my-second-brain/shared";
import type { MiddlewareHandler } from "hono";

// =============================================================================
// Middleware
// =============================================================================

/**
 * Generate a unique request ID
 */
function generateRequestId(): string {
	return `req_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Create telemetry middleware with OpenTelemetry tracing and metrics
 */
export function createTelemetryMiddleware(): MiddlewareHandler {
	return async (c, next) => {
		const requestId = generateRequestId();
		const method = c.req.method;
		const path = c.req.path;

		// Set request ID on context for use in handlers
		c.set("requestId", requestId);

		// Add request ID to response headers
		c.header("X-Request-Id", requestId);

		await withSpanAsync(
			`HTTP ${method} ${path}`,
			async () => {
				const start = Date.now();
				const traceId = getTraceId();
				let error: Error | undefined;

				// Add trace ID to response headers for correlation
				if (traceId) {
					c.header("X-Trace-Id", traceId);
				}

				try {
					await next();
				} catch (e) {
					error = e instanceof Error ? e : new Error(String(e));
					const span = getActiveSpan();
					if (span) {
						recordException(span, error);
					}
					throw e;
				} finally {
					const duration = Date.now() - start;
					const status = c.res.status;

					// Record metrics
					recordMetric("operation", 1, {
						module: "api",
						operation: `${method} ${path}`,
						status: String(status),
					});
					recordMetric("duration", duration, {
						module: "api",
						operation: `${method} ${path}`,
					});

					if (status >= 400) {
						recordMetric("error", 1, {
							module: "api",
							operation: `${method} ${path}`,
							errorType: status >= 500 ? "server_error" : "client_error",
						});
					}

					// Structured log with trace correlation
					const logLevel = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
					logger[logLevel]({
						type: "http_request",
						requestId,
						traceId,
						method,
						path,
						status,
						duration,
						ip: c.req.header("x-forwarded-for") ?? c.req.header("x-real-ip") ?? null,
						userAgent: c.req.header("user-agent") ?? null,
						...(error && { error: error.message }),
					});
				}
			},
			{
				attributes: {
					"http.method": method,
					"http.route": path,
					"http.request_id": requestId,
					"http.client_ip":
						c.req.header("x-forwarded-for") ?? c.req.header("x-real-ip") ?? "unknown",
				},
			},
		);
	};
}

// =============================================================================
// Health Check Middleware
// =============================================================================

/**
 * Create a simple health check handler
 */
export function healthCheck(): MiddlewareHandler {
	return async (c, next) => {
		if (c.req.path === "/health" || c.req.path === "/healthz") {
			return c.json({
				status: "healthy",
				timestamp: new Date().toISOString(),
				uptime: process.uptime(),
			});
		}
		return next();
	};
}
