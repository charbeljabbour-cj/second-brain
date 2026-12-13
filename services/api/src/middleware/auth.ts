/**
 * Authentication Middleware
 *
 * HMAC-based authentication for API requests.
 * Used by internal/background clients to authenticate with the API.
 */

import type { Context, MiddlewareHandler } from "hono";
import type { ClerkAuthConfig } from "../auth/clerk.ts";
import { verifyClerkBearerToken } from "../auth/clerk.ts";
import type { AuthInfo } from "../trpc/context.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * HMAC signature components
 */
interface HMACSignature {
	readonly timestamp: string;
	readonly signature: string;
}

/**
 * Auth middleware options
 */
export interface AuthMiddlewareOptions {
	/** Shared secret for HMAC verification */
	readonly hmacSecret: string;
	/** Optional Clerk bearer-token verification config */
	readonly clerk?: ClerkAuthConfig;
	/** Maximum age of signature in milliseconds (default: 5 minutes) */
	readonly maxAgeMs?: number;
	/** Paths that don't require authentication */
	readonly publicPaths?: readonly string[];
}

// =============================================================================
// HMAC Helpers
// =============================================================================

/**
 * Parse HMAC authorization header
 *
 * Expected format: `HMAC timestamp:signature`
 */
function parseHMACHeader(authHeader: string): HMACSignature | null {
	if (!authHeader.startsWith("HMAC ")) {
		return null;
	}

	const parts = authHeader.slice(5).split(":");
	if (parts.length !== 2) {
		return null;
	}

	const [timestamp, signature] = parts;
	if (!(timestamp && signature)) {
		return null;
	}

	return { timestamp, signature };
}

/**
 * Generate HMAC signature
 */
async function generateHMAC(
	secret: string,
	timestamp: string,
	method: string,
	path: string,
	body: string,
): Promise<string> {
	const message = `${timestamp}:${method}:${path}:${body}`;

	const encoder = new TextEncoder();
	const keyData = encoder.encode(secret);
	const messageData = encoder.encode(message);

	const cryptoKey = await crypto.subtle.importKey(
		"raw",
		keyData,
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);

	const signatureBuffer = await crypto.subtle.sign("HMAC", cryptoKey, messageData);

	// Convert to hex string
	const signatureArray = new Uint8Array(signatureBuffer);
	return Array.from(signatureArray)
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

/**
 * Constant-time string comparison to prevent timing attacks
 */
function secureCompare(a: string, b: string): boolean {
	if (a.length !== b.length) {
		return false;
	}

	let result = 0;
	for (let i = 0; i < a.length; i++) {
		result |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}

	return result === 0;
}

// =============================================================================
// Middleware
// =============================================================================

/**
 * Create HMAC authentication middleware
 */
export function createAuthMiddleware(options: AuthMiddlewareOptions): MiddlewareHandler {
	const { hmacSecret, clerk, maxAgeMs = 5 * 60 * 1000, publicPaths = [] } = options;

	return async (c, next) => {
		const path = c.req.path;

		// Check if path is public
		const isPublicPath = publicPaths.some((p) => {
			if (p.endsWith("*")) {
				return path.startsWith(p.slice(0, -1));
			}
			return path === p;
		});

		if (isPublicPath) {
			// Set unauthenticated auth info
			c.set("auth", { authenticated: false, source: "none" } satisfies AuthInfo);
			return next();
		}

		// Get authorization header
		const authHeader = c.req.header("authorization");

		if (!authHeader) {
			return c.json(
				{
					error: "UNAUTHORIZED",
					message: "Authorization header required",
				},
				401,
			);
		}

		// Try HMAC authentication
		if (authHeader.startsWith("HMAC ")) {
			const hmacResult = await verifyHMAC(c, authHeader, hmacSecret, maxAgeMs);

			if (!hmacResult.valid) {
				return c.json(
					{
						error: "UNAUTHORIZED",
						message: hmacResult.error,
					},
					401,
				);
			}

			c.set("auth", { authenticated: true, source: "hmac", actor: "machine" } satisfies AuthInfo);
			return next();
		}

		// Try Bearer token (browser/user auth)
		if (authHeader.startsWith("Bearer ")) {
			const token = authHeader.slice("Bearer ".length).trim();
			if (!token) {
				return c.json(
					{
						error: "UNAUTHORIZED",
						message: "Bearer token missing",
					},
					401,
				);
			}

			try {
				const verified = await verifyClerkBearerToken(token, clerk ?? {});
				c.set("auth", {
					authenticated: true,
					source: "bearer",
					actor: "user",
					userId: verified.userId,
					sessionId: verified.sessionId,
				} satisfies AuthInfo);
				return next();
			} catch (error) {
				const message = error instanceof Error ? error.message : "Invalid bearer token";
				return c.json(
					{
						error: "UNAUTHORIZED",
						message,
					},
					401,
				);
			}
		}

		return c.json(
			{
				error: "UNAUTHORIZED",
				message: "Invalid authorization format",
			},
			401,
		);
	};
}

/**
 * Verify HMAC signature
 */
async function verifyHMAC(
	c: Context,
	authHeader: string,
	secret: string,
	maxAgeMs: number,
): Promise<{ valid: true } | { valid: false; error: string }> {
	const parsed = parseHMACHeader(authHeader);

	if (!parsed) {
		return { valid: false, error: "Invalid HMAC header format" };
	}

	const { timestamp, signature } = parsed;

	// Check timestamp age
	const timestampMs = Number.parseInt(timestamp, 10);
	if (Number.isNaN(timestampMs)) {
		return { valid: false, error: "Invalid timestamp" };
	}

	const now = Date.now();
	if (Math.abs(now - timestampMs) > maxAgeMs) {
		return { valid: false, error: "Signature expired" };
	}

	// Get request body for signature verification
	let body = "";
	if (c.req.method !== "GET" && c.req.method !== "HEAD") {
		try {
			const contentType = c.req.header("content-type") ?? "";
			if (contentType.startsWith("multipart/form-data")) {
				// Multipart uploads are browser-only in this app. We sign them without
				// the raw body so the browser can upload files without hashing the file.
				body = "";
			} else {
				body = await c.req.text();
				// Store body for later use since we've consumed it
				// Hono handles this automatically with .json() calls
			}
		} catch {
			body = "";
		}
	}

	// Generate expected signature
	const expectedSignature = await generateHMAC(secret, timestamp, c.req.method, c.req.path, body);

	// Compare signatures
	if (!secureCompare(signature, expectedSignature)) {
		return { valid: false, error: "Invalid signature" };
	}

	return { valid: true };
}

// =============================================================================
// Signature Generation Helper (for clients)
// =============================================================================

/**
 * Generate an HMAC signature for a request
 *
 * This is exported for use by clients (bot, workflows) to sign requests.
 */
export async function signRequest(
	secret: string,
	method: string,
	path: string,
	body = "",
): Promise<{ timestamp: string; signature: string; header: string }> {
	const timestamp = Date.now().toString();
	const signature = await generateHMAC(secret, timestamp, method, path, body);

	return {
		timestamp,
		signature,
		header: `HMAC ${timestamp}:${signature}`,
	};
}
