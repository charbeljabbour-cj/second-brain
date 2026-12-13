/**
 * Hono Application
 *
 * Main HTTP server setup with tRPC integration, middleware, and route configuration.
 */

import { trpcServer } from "@hono/trpc-server";
import type { Context as HonoContext } from "hono";
import { Hono } from "hono";
import { cors } from "hono/cors";

import type { ClerkAuthConfig } from "./auth/clerk.ts";
import { createAuthMiddleware } from "./middleware/auth.ts";
import { createTelemetryMiddleware, healthCheck } from "./middleware/telemetry.ts";
import { appRouter } from "./routers/app.ts";
import { createChunkedUploadRoutes } from "./routes/chunked-uploads.ts";
import {
	SOURCE_ASSET_PUBLIC_PREFIX,
	createAssetPublicRoutes,
	createUploadApiRoutes,
	createUploadPublicRoutes,
} from "./routes/uploads.ts";
import { createWebhookRoutes } from "./routes/webhooks.ts";
import { type Dependencies, createContext } from "./trpc/context.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Application configuration
 */
export interface AppConfig {
	/** Dependencies for use cases */
	readonly deps: Dependencies;
	/** HMAC shared secret for authentication */
	readonly hmacSecret: string;
	/** Readwise webhook secret for verifying inbound webhook payloads */
	readonly readwiseWebhookSecret: string;
	/** Directory where browser uploads are stored */
	readonly uploadDir: string;
	/** Directory where extracted source assets are stored */
	readonly assetDir: string;
	/** Optional public base URL for uploaded file links */
	readonly publicBaseUrl?: string;
	/** Optional Clerk bearer auth configuration */
	readonly clerk?: ClerkAuthConfig;
	/** Enable CORS (default: false) */
	readonly enableCors?: boolean;
	/** Allowed CORS origins (default: all) */
	readonly corsOrigins?: readonly string[];
}

// =============================================================================
// Hono App Factory
// =============================================================================

/**
 * Create the Hono application with tRPC and middleware
 */
export function createApp(config: AppConfig): Hono {
	const app = new Hono();

	// ==========================================================================
	// Global Middleware
	// ==========================================================================

	// Health check endpoint (bypasses all other middleware)
	app.use("*", healthCheck());

	// Telemetry/logging middleware
	app.use("*", createTelemetryMiddleware());

	// CORS middleware (if enabled)
	if (config.enableCors) {
		app.use(
			"*",
			cors({
				origin: config.corsOrigins ? [...config.corsOrigins] : "*",
				allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
				allowHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
				exposeHeaders: ["X-Request-Id"],
				maxAge: 86400,
			}),
		);
	}

	// Authentication middleware
	app.use(
		"/trpc/*",
		createAuthMiddleware({
			hmacSecret: config.hmacSecret,
			publicPaths: ["/trpc/health"],
			...(config.clerk ? { clerk: config.clerk } : {}),
		}),
	);
	app.use(
		"/api/uploads",
		createAuthMiddleware({
			hmacSecret: config.hmacSecret,
			...(config.clerk ? { clerk: config.clerk } : {}),
		}),
	);
	app.use(
		"/api/uploads/*",
		createAuthMiddleware({
			hmacSecret: config.hmacSecret,
			...(config.clerk ? { clerk: config.clerk } : {}),
		}),
	);

	// ==========================================================================
	// tRPC Handler
	// ==========================================================================

	app.use(
		"/trpc/*",
		trpcServer({
			router: appRouter,
			// @hono/trpc-server passes both opts and the Hono context (c)
			createContext: (_opts: unknown, c: HonoContext): Record<string, unknown> => {
				const ctx = createContext({
					honoContext: c,
					deps: config.deps,
				});
				// Cast to Record for @hono/trpc-server compatibility
				return ctx as unknown as Record<string, unknown>;
			},
		}),
	);

	// ==========================================================================
	// REST Endpoints (Convenience Wrappers)
	// ==========================================================================

	// These provide REST-style endpoints that forward to tRPC procedures.
	// Useful for simple integrations that don't want to use tRPC client.

	// Health check (REST)
	app.get("/api/health", (c) => {
		return c.json({
			status: "ok",
			timestamp: new Date().toISOString(),
			version: "0.1.0",
		});
	});

	// ==========================================================================
	// Webhook Endpoints
	// ==========================================================================

	app.route("/webhooks", createWebhookRoutes({ webhookSecret: config.readwiseWebhookSecret }));
	app.route(
		"/api/uploads",
		createChunkedUploadRoutes({
			uploadDir: config.uploadDir,
			...(config.publicBaseUrl ? { publicBaseUrl: config.publicBaseUrl } : {}),
		}),
	);
	app.route(
		"/api/uploads",
		createUploadApiRoutes({
			uploadDir: config.uploadDir,
			...(config.publicBaseUrl ? { publicBaseUrl: config.publicBaseUrl } : {}),
		}),
	);
	app.route(
		"/uploads",
		createUploadPublicRoutes({
			uploadDir: config.uploadDir,
			...(config.publicBaseUrl ? { publicBaseUrl: config.publicBaseUrl } : {}),
		}),
	);
	app.route(
		SOURCE_ASSET_PUBLIC_PREFIX.slice(0, -1),
		createAssetPublicRoutes({
			assetDir: config.assetDir,
			publicPathPrefix: SOURCE_ASSET_PUBLIC_PREFIX,
		}),
	);

	// ==========================================================================
	// Error Handling
	// ==========================================================================

	app.onError((err, c) => {
		console.error(
			JSON.stringify({
				level: "error",
				type: "unhandled_error",
				error: err.message,
				stack: err.stack,
				path: c.req.path,
				method: c.req.method,
				timestamp: new Date().toISOString(),
			}),
		);

		return c.json(
			{
				error: "INTERNAL_SERVER_ERROR",
				message: "An unexpected error occurred",
			},
			500,
		);
	});

	// 404 handler
	app.notFound((c) => {
		return c.json(
			{
				error: "NOT_FOUND",
				message: `Route not found: ${c.req.method} ${c.req.path}`,
			},
			404,
		);
	});

	return app;
}

// =============================================================================
// Type Exports
// =============================================================================

export type { AppRouter } from "./routers/app.ts";
export { appRouter } from "./routers/app.ts";
