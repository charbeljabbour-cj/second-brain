/**
 * Process Tagged Reader Document
 *
 * Triggered when a Readwise Reader document receives an ingestion action tag.
 * The app use case owns tag-state transitions, direct routing metadata, and
 * remove-tag cleanup.
 */

import { READER_ACTION_TAGS, syncTaggedDocument } from "@my-second-brain/app";
import { isErr } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import { createIngestDeps } from "../../deps.ts";
import { inngest } from "../client.ts";
import { createEventMetadata } from "../events.ts";
import { inngestLogger as logger } from "../logger.ts";
import { toReaderWorkflowError } from "../reader-workflow-error.ts";
import { buildRoutingEvents } from "./sync-reader.ts";

// =============================================================================
// Function Definition
// =============================================================================

/**
 * Process a Reader document that was tagged with the action tag.
 *
 * Steps:
 *   1. sync-tagged-document — fetch from Reader, advance tags, upsert/remove locally
 *   2. trigger-routing      — fire downstream processing only when ingestion produced a route
 */
export const processTaggedReaderDocument = inngest.createFunction(
	{
		id: "process-tagged-reader-document",
		name: "Process Tagged Reader Document",
		concurrency: { limit: 5 },
		retries: 3,
		triggers: { event: "pkm/reader.document_tagged" },
	},
	async ({ event, step }) => {
		const { documentId, documentUrl, metadata, matchedTags } = event.data;

		logger.info("Processing tagged Reader document", {
			documentId,
			documentUrl,
			matchedTags,
			correlationId: metadata.correlationId,
		});

		// -----------------------------------------------------------------------
		// Step 1: Fetch document from Reader, advance tags, and upsert/remove locally
		// -----------------------------------------------------------------------

		const syncResult = await step.run("sync-tagged-document", async () => {
			const deps = createIngestDeps(getWorkflowDeps());

			const result = await syncTaggedDocument(documentId, deps);
			if (isErr(result)) {
				throw toReaderWorkflowError(result.error, "syncTaggedDocument failed");
			}

			return result.value;
		});

		// -----------------------------------------------------------------------
		// Step 2: Route document to the appropriate processing pipeline
		// -----------------------------------------------------------------------

		const routingResult = await step.run("trigger-routing", async () => {
			if (syncResult.routeDoc === undefined) {
				return { routed: 0, action: syncResult.action };
			}

			const routeMetadata = createEventMetadata("workflow", metadata.correlationId);
			const events = buildTaggedReaderRoutingEvents(syncResult.routeDoc, routeMetadata);

			if (events.length > 0) {
				await inngest.send(events);
			}

			return { routed: events.length, action: syncResult.action };
		});

		logger.info("Tagged document ingestion completed", {
			documentId,
			action: syncResult.action,
			actionTags: READER_ACTION_TAGS,
			routed: routingResult.routed,
			correlationId: metadata.correlationId,
		});

		return {
			status: syncResult.action,
			documentId,
			routed: routingResult.routed,
		};
	},
);

export function buildTaggedReaderRoutingEvents(
	document: Parameters<typeof buildRoutingEvents>[0][number],
	metadata: Parameters<typeof buildRoutingEvents>[1],
): ReturnType<typeof buildRoutingEvents> {
	return buildRoutingEvents([document], metadata, { deferVideosToQueue: true });
}
