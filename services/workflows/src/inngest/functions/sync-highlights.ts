/**
 * Sync Highlights Workflow
 *
 * Scheduled and manually triggerable. Fetches highlights from Readwise Core
 * (readwise.io/api/v2), groups them by source book/article, and upserts
 * them as documents. New documents are routed through Knowledge Assembly,
 * where highlights are optional and no owner approval is required.
 */

import {
	type HighlightSyncResultDoc,
	type IngestHighlightsInput,
	ingestHighlights,
} from "@my-second-brain/app";
import { isErr, ok, recordMetric, withOperationAsync } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import {
	type WorkflowDeps,
	createHighlightIngestDeps,
	createRunLoggerFromDeps,
} from "../../deps.ts";
import { inngest } from "../client.ts";
import { createEventMetadata } from "../events.ts";
import { inngestLogger as logger } from "../logger.ts";
import { type SyncResultDoc, buildRoutingEvents } from "./sync-reader.ts";

const HIGHLIGHTS_SYNC_CRON = "*/15 * * * *";
const HIGHLIGHTS_SYNC_OVERLAP_MS = 5 * 60 * 1000;

// =============================================================================
// Manual Trigger Function
// =============================================================================

/**
 * Manual highlights sync
 *
 * Triggered via "pkm/highlights.sync_triggered" from the bot/API.
 * Steps:
 *   1. Fetch highlights from Readwise Core and upsert source documents
 *   2. Emit pkm/highlights.sync_completed + pkm/sync.completed (→ batch indexer)
 *   3. Route newly inserted documents through Knowledge Assembly
 */
export const syncHighlightsManual = inngest.createFunction(
	{
		id: "sync-highlights-manual",
		name: "Sync Highlights (Manual)",
		concurrency: { limit: 1 },
		retries: 3,
		triggers: { event: "pkm/highlights.sync_triggered" },
	},
	async ({ event, step }) => {
		const { fullResync, updatedAfter, bookIds, triggeredBy, metadata } = event.data;

		logger.info("Starting manual Highlights sync", {
			fullResync,
			updatedAfter,
			bookIds,
			triggeredBy,
			correlationId: metadata.correlationId,
		});

		// Step 1: Fetch highlights and upsert source documents
		const result = await step.run("sync-highlights", async () => {
			return executeHighlightsSyncWithDeps(
				{
					...(fullResync !== undefined && { fullResync }),
					...(updatedAfter !== undefined && { updatedAfter: new Date(updatedAfter) }),
					...(bookIds !== undefined && { bookIds }),
				},
				getWorkflowDeps(),
			);
		});

		// Imported user highlights do not depend on synthesis. Index them before
		// the slower Knowledge Assembly queue so highlights-only sources become
		// searchable as soon as the Readwise sync finishes.
		if (result.importedHighlightIndexIds.length > 0) {
			await step.run("index-imported-highlights", async () => {
				const indexMetadata = createEventMetadata("workflow", metadata.correlationId);
				await inngest.send(
					result.importedHighlightIndexIds.map((documentId) => ({
						name: "pkm/index.requested" as const,
						data: {
							documentId,
							scope: "curated" as const,
							force: true,
							metadata: indexMetadata,
						},
					})),
				);
				return { requested: result.importedHighlightIndexIds.length };
			});
		}

		// Step 2: Emit completion events
		await step.run("emit-completion-event", async () => {
			const completionMetadata = createEventMetadata("workflow", metadata.correlationId);
			const booksTotal = result.booksInserted + result.booksUpdated + result.booksUnchanged;

			await inngest.send([
				{
					name: "pkm/highlights.sync_completed" as const,
					data: {
						booksInserted: result.booksInserted,
						booksUpdated: result.booksUpdated,
						booksUnchanged: result.booksUnchanged,
						highlightsTotal: result.highlightsTotal,
						insertedIds: result.insertedIds,
						updatedIds: result.updatedIds,
						metadata: completionMetadata,
					},
				},
				{
					// pkm/sync.completed triggers the batch index handler in the worker,
					// which fires pkm/index.requested { scope: "raw" } per inserted doc.
					name: "pkm/sync.completed" as const,
					data: {
						inserted: result.booksInserted,
						updated: result.booksUpdated,
						unchanged: result.booksUnchanged,
						total: booksTotal,
						insertedIds: result.insertedIds,
						latestUpdate: null,
						metadata: completionMetadata,
					},
				},
			]);

			return { booksTotal, highlightsTotal: result.highlightsTotal };
		});

		// Step 3: Route newly inserted documents through Knowledge Assembly.
		if (result.routableDocs.length > 0) {
			await step.run("trigger-multimodal-routing", async () => {
				const routeMetadata = createEventMetadata("workflow", metadata.correlationId);
				// HighlightSyncResultDoc is structurally compatible with SyncResultDoc
				const events = buildRoutingEvents(
					result.routableDocs as readonly SyncResultDoc[],
					routeMetadata,
				);

				if (events.length > 0) {
					await inngest.send(events);
				}

				return { triggered: events.length };
			});
		}

		logger.info("Manual Highlights sync completed", {
			booksInserted: result.booksInserted,
			booksUpdated: result.booksUpdated,
			highlightsTotal: result.highlightsTotal,
			correlationId: metadata.correlationId,
		});

		return {
			status: result.error !== null ? "error" : "completed",
			correlationId: metadata.correlationId,
			...result,
		};
	},
);

/** Poll Readwise with overlap so Snipd-created highlights ingest automatically. */
export const syncHighlightsScheduled = inngest.createFunction(
	{
		id: "sync-highlights-scheduled",
		name: "Sync Highlights (Scheduled)",
		concurrency: { limit: 1 },
		retries: 3,
		triggers: { cron: HIGHLIGHTS_SYNC_CRON },
	},
	async ({ step }) => {
		const cursor = await step.run("resolve-highlights-sync-cursor", async () => {
			const input = await resolveScheduledHighlightsSyncInput(getWorkflowDeps());
			return {
				fullResync: input.fullResync ?? false,
				updatedAfter: input.updatedAfter?.toISOString(),
			};
		});
		const metadata = createEventMetadata("workflow");
		await step.run("trigger-incremental-highlights-sync", async () => {
			await inngest.send({
				name: "pkm/highlights.sync_triggered",
				data: {
					fullResync: cursor.fullResync,
					...(cursor.updatedAfter !== undefined && { updatedAfter: cursor.updatedAfter }),
					triggeredBy: "cron",
					metadata,
				},
			});
		});
		return { status: "queued", ...cursor, correlationId: metadata.correlationId };
	},
);

/** Resume from the latest successful sync; overlap protects writes at the completion boundary. */
export async function resolveScheduledHighlightsSyncInput(
	deps: Pick<WorkflowDeps, "runRepo">,
): Promise<IngestHighlightsInput> {
	const latest = await deps.runRepo.findAll(
		{ limit: 1, offset: 0 },
		{ workflowName: "sync-highlights", status: "completed" },
	);
	if (isErr(latest)) {
		throw new Error(`Failed to resolve Readwise highlights sync cursor: ${latest.error.message}`);
	}
	const run = latest.value.items[0];
	if (run === undefined) return { fullResync: true };

	const watermark = run.completedAt ?? run.createdAt;
	return { updatedAfter: new Date(watermark.getTime() - HIGHLIGHTS_SYNC_OVERLAP_MS) };
}

// =============================================================================
// Execute with Dependencies (testable)
// =============================================================================

/**
 * Return shape for executeHighlightsSyncWithDeps
 */
export interface HighlightsSyncResult {
	readonly booksInserted: number;
	readonly booksUpdated: number;
	readonly booksUnchanged: number;
	readonly highlightsTotal: number;
	readonly insertedIds: readonly string[];
	readonly updatedIds: readonly string[];
	readonly insertedDocs: readonly HighlightSyncResultDoc[];
	readonly routableDocs: readonly HighlightSyncResultDoc[];
	readonly importedHighlightIndexIds: readonly string[];
	readonly error: string | null;
	readonly runId: string | null;
	readonly durationMs: number | null;
}

/**
 * Execute highlights sync with injected dependencies
 *
 * Exported for testing and for use by the Inngest function.
 * Mirrors executeSyncWithDeps from sync-reader.ts.
 */
export async function executeHighlightsSyncWithDeps(
	input: IngestHighlightsInput,
	deps: WorkflowDeps,
): Promise<HighlightsSyncResult> {
	return withOperationAsync(
		{
			operation: "sync-highlights",
			module: "workflows",
			attributes: {
				fullResync: String(input.fullResync ?? false),
				triggeredBy: "manual",
			},
		},
		async () => {
			const runLogger = createRunLoggerFromDeps(deps);
			const highlightDeps = createHighlightIngestDeps(deps);

			const { result, runId, durationMs } = await runLogger.withRunLogging(
				{
					workflowName: "sync-highlights",
					workflowVersion: "1.0.0",
					triggeredBy: "manual",
					input: {
						fullResync: input.fullResync ?? false,
						updatedAfter: input.updatedAfter?.toISOString(),
						bookIds: input.bookIds,
					},
					totalSteps: 3, // fetch → process → emit events
				},
				async (ctx) => {
					// Step 1: Fetch and ingest highlights
					await ctx.updateProgress(1, 3);
					const ingestResult = await ingestHighlights(input, highlightDeps);

					if (isErr(ingestResult)) {
						return ingestResult;
					}

					// Step 2: Process results
					await ctx.updateProgress(2, 3);

					// Step 3: Prepare output
					await ctx.updateProgress(3, 3);

					return ok(ingestResult.value);
				},
			);

			if (isErr(result)) {
				recordMetric("error", 1, {
					operation: "sync-highlights",
					module: "workflows",
					["error_type"]: "sync_failed",
				});
				return {
					booksInserted: 0,
					booksUpdated: 0,
					booksUnchanged: 0,
					highlightsTotal: 0,
					insertedIds: [],
					updatedIds: [],
					insertedDocs: [],
					routableDocs: [],
					importedHighlightIndexIds: [],
					error: result.error.message,
					runId,
					durationMs,
				};
			}

			recordMetric("operation", result.value.booksInserted, {
				operation: "sync-highlights",
				module: "workflows",
				metric: "books_inserted",
			});
			recordMetric("operation", result.value.highlightsTotal, {
				operation: "sync-highlights",
				module: "workflows",
				metric: "highlights_total",
			});

			return {
				...result.value,
				error: null,
				runId,
				durationMs,
			};
		},
	);
}
