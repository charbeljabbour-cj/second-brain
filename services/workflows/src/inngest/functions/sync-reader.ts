/**
 * Sync Reader Workflow
 *
 * Scheduled cron job that syncs documents from Readwise Reader.
 * Also handles manual sync triggers.
 */

import { createRequire } from "node:module";
import {
	DEFAULT_READER_INGEST_MODE,
	type IngestInput,
	type ReaderIngestMode,
	ingestDocuments,
} from "@my-second-brain/app";
import type { DocLocation } from "@my-second-brain/domain";
import {
	detectDocumentFormatFromUrl,
	detectVideoPlatformFromUrl,
	extractImagesFromHtml,
} from "@my-second-brain/domain";
import { isErr, ok, recordMetric, withOperationAsync } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import { type WorkflowDeps, createIngestDeps, createRunLoggerFromDeps } from "../../deps.ts";
import type { InngestClient } from "../client.ts";
import { type InngestEvents, createEventMetadata } from "../events.ts";
import { inngestLogger as logger } from "../logger.ts";

const require = createRequire(import.meta.url);

function getInngest(): InngestClient {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

// =============================================================================
// Constants
// =============================================================================

/** Cron schedule: Every 6 hours */
const SYNC_CRON = "0 */6 * * *";

function resolveScheduledReaderIngestMode(): ReaderIngestMode {
	const configuredMode = process.env["MSB_READER_INGEST_MODE"];
	if (configuredMode === "automatic_tag" || configuredMode === "all") {
		return configuredMode;
	}
	return DEFAULT_READER_INGEST_MODE;
}

type RoutingEventName =
	| "pkm/video.process_requested"
	| "pkm/audio.process_requested"
	| "pkm/image.process_requested"
	| "pkm/document.process_requested"
	| "pkm/book.epub_process_requested"
	| "pkm/index.requested"
	| "pkm/proposal.requested"
	| "pkm/direct_pipeline.requested"
	| "pkm/source.ready_for_synthesis"
	| "pkm/embedded_images.process_requested";

type RoutingEvent = {
	[K in RoutingEventName]: {
		name: K;
		data: InngestEvents[K]["data"];
	};
}[RoutingEventName];

// =============================================================================
// Sync Reader Cron Function
// =============================================================================

/**
 * Scheduled sync from Readwise Reader
 *
 * Runs every 6 hours to fetch new/updated documents from Reader.
 * Syncs "new" and "later" locations by default.
 */
function createSyncReaderCron() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "sync-reader-cron",
				name: "Sync Reader (Scheduled)",
				concurrency: { limit: 1 }, // Only one sync at a time
				retries: 3,
				triggers: { cron: SYNC_CRON },
			},
			async ({ step }) => {
				logger.info("Starting scheduled Reader sync");

				// Step 1: Perform the sync using real Reader API
				const result = await step.run("sync-documents", async () => {
					return executeSyncWithDeps(
						{
							locations: ["new", "later"],
							triggeredBy: "cron",
							mode: resolveScheduledReaderIngestMode(),
						},
						getWorkflowDeps(),
					);
				});

				// Step 2: Emit completion event
				await step.run("emit-completion-event", async () => {
					const metadata = createEventMetadata("workflow");

					await inngest.send({
						name: "pkm/sync.completed",
						data: {
							inserted: result.inserted,
							updated: result.updated,
							unchanged: result.unchanged,
							skipped: result.skipped,
							removed: result.removed,
							total: result.total,
							insertedIds: result.insertedIds,
							removedIds: result.removedIds,
							latestUpdate: result.latestUpdate,
							metadata,
						},
					});
				});

				// Step 3: Route new documents to the appropriate processing pipeline
				const docsToRoute =
					result.routableDocs.length > 0 ? result.routableDocs : result.insertedDocs;
				if (docsToRoute.length > 0) {
					await step.run("trigger-multimodal-routing", async () => {
						const metadata = createEventMetadata("workflow");
						const events = buildRoutingEvents(docsToRoute, metadata, {
							deferVideosToQueue: true,
						});

						if (events.length > 0) {
							await inngest.send(events);
						}

						return { triggered: events.length, docs: docsToRoute.length };
					});
				}

				logger.info("Scheduled Reader sync completed", {
					inserted: result.inserted,
					updated: result.updated,
					skipped: result.skipped,
					removed: result.removed,
					total: result.total,
				});

				return {
					status: "completed",
					...result,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const syncReaderCron = createSyncReaderCron();

// =============================================================================
// Manual Sync Trigger Function
// =============================================================================

/**
 * Manual sync trigger
 *
 * Allows triggering a sync via the "pkm/sync.triggered" event.
 * Useful for on-demand syncs from the bot or API.
 */
function createSyncReaderManual() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "sync-reader-manual",
				name: "Sync Reader (Manual)",
				concurrency: { limit: 1 }, // Only one sync at a time
				retries: 3,
				triggers: { event: "pkm/sync.triggered" },
			},
			async ({ event, step }) => {
				const {
					locations,
					updatedAfter,
					maxPerLocation,
					withHtmlContent,
					deferVideosToQueue,
					triggeredBy,
					metadata,
					mode,
				} = event.data;

				logger.info("Starting manual Reader sync", {
					locations,
					updatedAfter,
					maxPerLocation,
					withHtmlContent,
					deferVideosToQueue,
					triggeredBy,
					mode,
					correlationId: metadata.correlationId,
				});

				// Step 1: Perform the sync
				const result = await step.run("sync-documents", async () => {
					return executeSyncWithDeps(
						{
							locations,
							...(updatedAfter !== undefined && { updatedAfter }),
							...(maxPerLocation !== undefined && { maxPerLocation }),
							...(withHtmlContent !== undefined && { withHtmlContent }),
							...(triggeredBy !== undefined && { triggeredBy }),
							...(mode !== undefined && { mode }),
						},
						getWorkflowDeps(),
					);
				});

				// Step 2: Emit completion event
				await step.run("emit-completion-event", async () => {
					const completionMetadata = createEventMetadata("workflow", metadata.correlationId);

					await inngest.send({
						name: "pkm/sync.completed",
						data: {
							inserted: result.inserted,
							updated: result.updated,
							unchanged: result.unchanged,
							skipped: result.skipped,
							removed: result.removed,
							total: result.total,
							insertedIds: result.insertedIds,
							removedIds: result.removedIds,
							latestUpdate: result.latestUpdate,
							metadata: completionMetadata,
						},
					});
				});

				// Step 3: Route new documents to the appropriate processing pipeline
				const docsToRoute =
					result.routableDocs.length > 0 ? result.routableDocs : result.insertedDocs;
				if (docsToRoute.length > 0) {
					await step.run("trigger-multimodal-routing", async () => {
						const routeMetadata = createEventMetadata("workflow", metadata.correlationId);
						const events = buildRoutingEvents(docsToRoute, routeMetadata, {
							deferVideosToQueue: deferVideosToQueue ?? true,
						});

						if (events.length > 0) {
							await inngest.send(events);
						}

						return { triggered: events.length, docs: docsToRoute.length };
					});
				}

				logger.info("Manual Reader sync completed", {
					inserted: result.inserted,
					updated: result.updated,
					skipped: result.skipped,
					removed: result.removed,
					total: result.total,
					correlationId: metadata.correlationId,
				});

				return {
					status: "completed",
					correlationId: metadata.correlationId,
					...result,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const syncReaderManual = createSyncReaderManual();

// =============================================================================
// Routing Helpers
// =============================================================================

/**
 * Build routing events for newly inserted documents
 *
 * Maps each document to the appropriate multimodal processing event
 * based on its modality (video, audio, image, document, text).
 * Exported so that sibling workflow functions (e.g. sync-highlights) can reuse
 * the same routing logic without duplication.
 */
export function buildRoutingEvents(
	docs: readonly SyncResultDoc[],
	metadata: ReturnType<typeof createEventMetadata>,
	options: { readonly deferVideosToQueue?: boolean } = {},
): RoutingEvent[] {
	const events: RoutingEvent[] = [];

	for (const doc of docs) {
		const directIngest = doc.approvalMode === "direct";
		const sourceUrl = getSourceUrl(doc);
		switch (doc.modality) {
			case "video":
				if (options.deferVideosToQueue === true) {
					events.push({
						name: "pkm/source.ready_for_synthesis" as const,
						data: {
							documentId: doc.id,
							sourceMaterialKind: "transcript",
							modality: "video",
							force: directIngest,
							...(doc.readerFinalTag !== undefined && {
								readerFinalTag: doc.readerFinalTag,
							}),
							metadata,
						},
					});
					break;
				}
				events.push({
					name: "pkm/video.process_requested" as const,
					data: {
						documentId: doc.id,
						videoUrl: sourceUrl,
						sourcePlatform: detectVideoPlatformFromUrl(sourceUrl),
						...(doc.readerFinalTag !== undefined && { readerFinalTag: doc.readerFinalTag }),
						metadata,
					},
				});
				break;

			case "audio":
				events.push({
					name: "pkm/audio.process_requested" as const,
					data: {
						documentId: doc.id,
						audioUrl: sourceUrl,
						contentType: "audio/mpeg",
						...(doc.readerFinalTag !== undefined && { readerFinalTag: doc.readerFinalTag }),
						metadata,
					},
				});
				break;

			case "image":
				events.push({
					name: "pkm/image.process_requested" as const,
					data: {
						documentId: doc.id,
						imageUrl: sourceUrl,
						...(doc.readerFinalTag !== undefined && { readerFinalTag: doc.readerFinalTag }),
						metadata,
					},
				});
				break;

			case "document": {
				const documentUrl = getDocumentProcessingUrl(doc);
				if (doc.category === "epub") {
					events.push({
						name: "pkm/book.epub_process_requested" as const,
						data: {
							documentId: doc.id,
							documentUrl,
							origin: "reader",
							force: directIngest,
							...(doc.readerFinalTag !== undefined && { readerFinalTag: doc.readerFinalTag }),
							metadata,
						},
					});
					break;
				}
				const format = detectDocumentFormatForRoute(doc, documentUrl);
				events.push({
					name: "pkm/document.process_requested" as const,
					data: {
						documentId: doc.id,
						documentUrl,
						...(format !== undefined && { format }),
						...(doc.readerFinalTag !== undefined && { readerFinalTag: doc.readerFinalTag }),
						metadata,
					},
				});
				break;
			}
			default:
				events.push({
					name: "pkm/source.ready_for_synthesis" as const,
					data: {
						documentId: doc.id,
						sourceMaterialKind: doc.htmlContent ? "html" : "text",
						modality: "text",
						force: directIngest,
						...(doc.readerFinalTag !== undefined && { readerFinalTag: doc.readerFinalTag }),
						metadata,
					},
				});
				if (doc.htmlContent) {
					const embeddedImages = extractImagesFromHtml(doc.htmlContent);
					if (embeddedImages.length > 0) {
						events.push({
							name: "pkm/embedded_images.process_requested" as const,
							data: {
								documentId: doc.id,
								images: embeddedImages,
								metadata,
							},
						});
					}
				}
				break;
		}
	}

	return events;
}

function getSourceUrl(doc: SyncResultDoc): string {
	return doc.sourceUrl ?? doc.url;
}

function getDocumentProcessingUrl(doc: SyncResultDoc): string {
	return doc.rawSourceUrl ?? getSourceUrl(doc);
}

function detectDocumentFormatForRoute(
	doc: SyncResultDoc,
	documentUrl: string,
): "pdf" | "docx" | "pptx" | undefined {
	if (doc.category === "pdf") return "pdf";
	return (
		detectDocumentFormatFromUrl(documentUrl) ??
		detectDocumentFormatFromUrl(getSourceUrl(doc)) ??
		undefined
	);
}

// =============================================================================
// Sync with Dependencies (for testing and integration)
// =============================================================================

/**
 * Sync result type
 */
export interface SyncResultDoc {
	readonly id: string;
	readonly modality: string;
	readonly url: string;
	readonly sourceUrl?: string;
	readonly rawSourceUrl?: string;
	readonly category: string;
	readonly htmlContent: string | null;
	readonly approvalMode?: "review" | "direct";
	readonly readerFinalTag?: string;
}

export interface SyncResult {
	readonly inserted: number;
	readonly updated: number;
	readonly unchanged: number;
	readonly skipped: number;
	readonly removed: number;
	readonly tagTransitions: number;
	readonly total: number;
	readonly insertedIds: readonly string[];
	readonly updatedIds: readonly string[];
	readonly removedIds: readonly string[];
	/** Full metadata for newly inserted documents, used for multimodal routing */
	readonly insertedDocs: readonly SyncResultDoc[];
	/** Full metadata for documents that should be routed, including tag-triggered updates */
	readonly routableDocs: readonly SyncResultDoc[];
	readonly latestUpdate: string | null;
	readonly error: string | null;
	readonly runId: string | null;
	readonly durationMs: number | null;
}

/**
 * Execute sync with injected dependencies
 *
 * This is the actual sync logic that uses the app use case.
 * Called by the Inngest functions with real dependencies.
 * Automatically logs the run to the database.
 */
export async function executeSyncWithDeps(
	input: {
		locations: readonly DocLocation[];
		updatedAfter?: string;
		maxPerLocation?: number;
		withHtmlContent?: boolean;
		triggeredBy?: string;
		mode?: ReaderIngestMode;
	},
	deps: WorkflowDeps,
): Promise<SyncResult> {
	return withOperationAsync(
		{
			operation: "sync-reader",
			module: "workflows",
			attributes: {
				locations: input.locations.join(","),
				triggeredBy: input.triggeredBy ?? "unknown",
				mode: input.mode ?? DEFAULT_READER_INGEST_MODE,
			},
		},
		async () => {
			const runLogger = createRunLoggerFromDeps(deps);
			const ingestDeps = createIngestDeps(deps);

			const ingestInput: IngestInput = {
				locations: input.locations,
				mode: input.mode ?? DEFAULT_READER_INGEST_MODE,
				...(input.updatedAfter !== undefined && { updatedAfter: new Date(input.updatedAfter) }),
				...(input.maxPerLocation !== undefined && { maxPerLocation: input.maxPerLocation }),
				withHtmlContent: input.withHtmlContent ?? true,
			};

			// Use run logging to track the sync execution
			const { result, runId, durationMs } = await runLogger.withRunLogging(
				{
					workflowName: "sync-reader",
					workflowVersion: "1.0.0",
					triggeredBy: input.triggeredBy ?? "unknown",
					input: {
						locations: input.locations,
						updatedAfter: input.updatedAfter,
						maxPerLocation: input.maxPerLocation,
						withHtmlContent: ingestInput.withHtmlContent,
						mode: ingestInput.mode,
					},
					totalSteps: 3, // fetch → process → emit events
				},
				async (ctx) => {
					// Step 1: Fetch and ingest documents
					await ctx.updateProgress(1, 3);
					const ingestResult = await ingestDocuments(ingestInput, ingestDeps);

					if (isErr(ingestResult)) {
						return ingestResult;
					}

					// Step 2: Process results
					await ctx.updateProgress(2, 3);

					// Step 3: Prepare output
					await ctx.updateProgress(3, 3);

					return ok({
						inserted: ingestResult.value.inserted,
						updated: ingestResult.value.updated,
						unchanged: ingestResult.value.unchanged,
						skipped: ingestResult.value.skipped,
						removed: ingestResult.value.removed,
						tagTransitions: ingestResult.value.tagTransitions,
						total: ingestResult.value.total,
						insertedIds: ingestResult.value.insertedIds,
						updatedIds: ingestResult.value.updatedIds,
						removedIds: ingestResult.value.removedIds,
						insertedDocs: ingestResult.value.insertedDocs,
						routableDocs: ingestResult.value.routableDocs,
						latestUpdate: ingestResult.value.latestUpdate?.toISOString() ?? null,
					});
				},
			);

			if (isErr(result)) {
				recordMetric("error", 1, {
					operation: "sync-reader",
					module: "workflows",
					error_type: "sync_failed",
				});
				return {
					inserted: 0,
					updated: 0,
					unchanged: 0,
					skipped: 0,
					removed: 0,
					tagTransitions: 0,
					total: 0,
					insertedIds: [],
					updatedIds: [],
					removedIds: [],
					insertedDocs: [],
					routableDocs: [],
					latestUpdate: null,
					error: result.error.message,
					runId,
					durationMs,
				};
			}

			// Record success metrics
			recordMetric("operation", result.value.inserted, {
				operation: "sync-reader",
				module: "workflows",
				metric: "documents_inserted",
			});
			recordMetric("operation", result.value.updated, {
				operation: "sync-reader",
				module: "workflows",
				metric: "documents_updated",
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
