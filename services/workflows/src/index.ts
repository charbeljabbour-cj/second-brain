/**
 * Workflows Service Entry Point
 *
 * Hono server with Inngest integration for background workflows.
 */

import { initTelemetry, shutdownTelemetry } from "@my-second-brain/shared";
import { Hono } from "hono";
import { serve } from "inngest/hono";
import { setWorkflowDeps } from "./context.ts";
import { createWorkflowDeps, getDepsConfigFromEnv } from "./deps.ts";
import { inngest } from "./inngest/client.ts";
import { allFunctions } from "./inngest/functions/index.ts";

// =============================================================================
// Configuration
// =============================================================================

const PORT = Number(process.env["PORT"]) || 3002;
const HOST = process.env["HOST"] || "0.0.0.0";
const ENABLE_PROMETHEUS = process.env["ENABLE_PROMETHEUS"] !== "false";
const PROMETHEUS_PORT = Number(process.env["PROMETHEUS_PORT"]) || 9465;

// =============================================================================
// Telemetry Initialization
// =============================================================================

initTelemetry({
	serviceName: "my-second-brain-workflows",
	serviceVersion: "0.1.0",
	environment: process.env["NODE_ENV"] ?? "development",
	enablePrometheus: ENABLE_PROMETHEUS,
	prometheusPort: PROMETHEUS_PORT,
	enableConsoleSpans: process.env["NODE_ENV"] === "development",
});

// =============================================================================
// Hono App
// =============================================================================

const app = new Hono();

// Health check endpoint
app.get("/health", (c) => {
	return c.json({
		status: "ok",
		service: "workflows",
		timestamp: new Date().toISOString(),
		functions: allFunctions.length,
	});
});

// Inngest endpoint (handles GET for dashboard discovery and POST for function invocations)
app.on(
	["GET", "PUT", "POST"],
	"/api/inngest",
	serve({
		client: inngest,
		functions: allFunctions,
	}),
);

// =============================================================================
// Server Startup
// =============================================================================

// Initialize dependencies
const { deps: workflowDeps, close: closeWorkflowDeps } = createWorkflowDeps(getDepsConfigFromEnv());
setWorkflowDeps(workflowDeps);

console.log("🚀 Workflows service starting...");
console.log(`📋 Registered ${allFunctions.length} Inngest functions`);
console.log(`🌐 Listening on http://${HOST}:${PORT}`);
console.log(`🔗 Inngest endpoint: http://${HOST}:${PORT}/api/inngest`);
if (ENABLE_PROMETHEUS) {
	console.log(`📊 Prometheus metrics on port ${PROMETHEUS_PORT}`);
}

const server = Bun.serve({
	port: PORT,
	hostname: HOST,
	fetch: app.fetch,
});

// Graceful shutdown
const shutdown = async () => {
	console.log("🛑 Workflows service shutting down...");
	server.stop();
	await closeWorkflowDeps();
	await shutdownTelemetry();
	process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

export { inngest, workflowDeps };
