/**
 * tRPC Initialization
 *
 * Sets up the tRPC instance with context, error handling, and middleware.
 */

import { createRequire } from "node:module";
import { TRPCError, initTRPC } from "@trpc/server";
import type { TRPCContext } from "./context.ts";

const require = createRequire(import.meta.url);

function createFallbackTransformer() {
	return {
		serialize(value: unknown) {
			return { json: value };
		},
		deserialize(value: unknown) {
			if (typeof value === "object" && value !== null && "json" in value) {
				return (value as { json: unknown }).json;
			}
			return value;
		},
	};
}

function getTransformer() {
	try {
		return (require("superjson") as typeof import("superjson")).default;
	} catch {
		return createFallbackTransformer();
	}
}

// =============================================================================
// tRPC Initialization
// =============================================================================

/**
 * Initialize tRPC with our context type
 */
const t = initTRPC.context<TRPCContext>().create({
	transformer: getTransformer(),
	errorFormatter({ shape, error }) {
		return {
			...shape,
			data: {
				...shape.data,
				// Include error code from application errors
				appErrorCode:
					error.cause instanceof Object && "code" in error.cause
						? (error.cause as { code: string }).code
						: undefined,
			},
		};
	},
});

// =============================================================================
// Exports
// =============================================================================

/**
 * Create a new router
 */
export const router = t.router;

/**
 * Create a caller for testing/internal use
 */
export const createCallerFactory = t.createCallerFactory;

/**
 * Merge routers
 */
export const mergeRouters = t.mergeRouters;

// =============================================================================
// Procedures
// =============================================================================

/**
 * Public procedure - no authentication required
 * Use sparingly, mainly for health checks
 */
export const publicProcedure = t.procedure;

/**
 * Middleware to check authentication
 */
const isAuthenticated = t.middleware(({ ctx, next }) => {
	if (!ctx.auth.authenticated) {
		throw new TRPCError({
			code: "UNAUTHORIZED",
			message: "Authentication required",
		});
	}
	return next({
		ctx: {
			...ctx,
			auth: ctx.auth as { authenticated: true; source: "hmac" | "bearer" },
		},
	});
});

/**
 * Protected procedure - requires HMAC or bearer authentication
 */
export const protectedProcedure = t.procedure.use(isAuthenticated);

/**
 * Middleware for logging procedure calls
 */
const withLogging = t.middleware(async ({ ctx, type, path, next }) => {
	const start = Date.now();

	const result = await next();

	const duration = Date.now() - start;
	const success = result.ok;

	// Log procedure execution
	console.log(
		JSON.stringify({
			level: success ? "info" : "error",
			type: "trpc_call",
			requestId: ctx.request.requestId,
			procedure: path,
			procedureType: type,
			duration,
			success,
			timestamp: new Date().toISOString(),
		}),
	);

	return result;
});

/**
 * Logged procedure - adds execution logging
 */
export const loggedProcedure = protectedProcedure.use(withLogging);
