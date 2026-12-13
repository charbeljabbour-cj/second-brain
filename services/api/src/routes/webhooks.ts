/**
 * Webhook Route Handlers
 *
 * Handles inbound webhooks from external services.
 * Currently supports Readwise Reader tag-based document processing.
 */

import { READER_ACTION_TAGS } from "@my-second-brain/app/use-cases/ingest";
import { Hono } from "hono";
import { inngest } from "../inngest.ts";

// =============================================================================
// Route Config
// =============================================================================

export interface WebhookRouteConfig {
	/** The webhook secret from Readwise dashboard settings */
	readonly webhookSecret: string;
}

// =============================================================================
// Route Factory
// =============================================================================

/**
 * Create the webhook route group
 *
 * Registers:
 *   POST /webhooks/reader — receives Readwise Reader `tags_updated` events
 */
export function createWebhookRoutes(config: WebhookRouteConfig): Hono {
	const app = new Hono();

	/**
	 * POST /reader
	 *
	 * Receives `reader.document.tags_updated` events from Readwise.
	 * Verifies the payload secret, checks for an ingestion action tag, and enqueues
	 * a `pkm/reader.document_tagged` Inngest event.
	 *
	 * Always responds quickly (≤ 5ms after verification) so Readwise does not
	 * time out and retry the delivery.
	 */
	app.post("/reader", async (c) => {
		let body: Record<string, unknown>;
		try {
			body = await c.req.json<Record<string, unknown>>();
		} catch {
			// Readwise test pings send an empty/non-JSON body — treat as a no-op
			return c.json({ ok: true, skipped: true, reason: "empty or non-JSON body" });
		}

		// Timing-safe secret verification
		const payloadSecret = typeof body["secret"] === "string" ? body["secret"] : "";
		if (!timingSafeEqual(payloadSecret, config.webhookSecret)) {
			return c.json({ error: "Unauthorized" }, 401);
		}

		// Only process tags_updated events; silently ack everything else
		if (body["event_type"] !== "reader.document.tags_updated") {
			return c.json({ ok: true, skipped: true, reason: "event_type not handled" });
		}

		// Check that an action tag is present (tags is an object keyed by tag name)
		const tags =
			typeof body["tags"] === "object" && body["tags"] !== null
				? (body["tags"] as Record<string, unknown>)
				: {};
		const matchedTags = READER_ACTION_TAGS.filter((tag) => tag in tags);
		if (matchedTags.length === 0) {
			return c.json({ ok: true, skipped: true, reason: "action tag not present" });
		}

		const documentId = typeof body["id"] === "string" ? body["id"] : null;
		const documentUrl = typeof body["url"] === "string" ? body["url"] : "";

		if (documentId === null || documentId === "") {
			return c.json({ error: "Missing document id" }, 400);
		}

		await inngest.send({
			name: "pkm/reader.document_tagged",
			data: {
				documentId,
				documentUrl,
				matchedTags,
				metadata: {
					correlationId: crypto.randomUUID(),
					source: "webhook",
					timestamp: new Date().toISOString(),
				},
			},
		});

		return c.json({ ok: true, queued: true, documentId }, 202);
	});

	return app;
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Timing-safe string comparison to prevent timing attacks on secret verification.
 *
 * Returns false immediately for length mismatches (length is not secret, so
 * this does not leak information beyond what the attacker already knows).
 */
function timingSafeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let result = 0;
	for (let i = 0; i < a.length; i++) {
		result |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return result === 0;
}
