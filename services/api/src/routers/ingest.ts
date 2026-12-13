/**
 * Ingest Router
 *
 * tRPC procedures for document ingestion from Readwise Reader.
 */

import {
	DEFAULT_READER_INGEST_MODE,
	getIngestStats,
	ingestDocuments,
	syncDocument,
} from "@my-second-brain/app/use-cases/ingest";
import { z } from "zod";
import { inngest } from "../inngest.ts";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { loggedProcedure, router } from "../trpc/trpc.ts";

// =============================================================================
// Helpers
// =============================================================================

/**
 * Generate a correlation ID for event tracing
 */
function generateCorrelationId(): string {
	return crypto.randomUUID();
}

// =============================================================================
// Input Schemas
// =============================================================================

const syncInputSchema = z.object({
	locations: z
		.array(z.enum(["new", "later", "shortlist", "archive", "feed"]))
		.min(1, "At least one location required")
		.default(["new", "later"]),
	mode: z.enum(["manual_tag", "automatic_tag", "all"]).default(DEFAULT_READER_INGEST_MODE),
	updatedAfter: z.coerce.date().optional(),
	maxPerLocation: z.number().int().min(1).max(1000).optional(),
	withHtmlContent: z.boolean().default(true),
	deferVideosToQueue: z.boolean().default(true),
});

const syncDocumentInputSchema = z.object({
	documentId: z.string().min(1, "Document ID required"),
});

const syncHighlightsInputSchema = z.object({
	/** When true, fetches all highlights instead of only recently-updated ones */
	fullResync: z.boolean().default(false),
	/** Optional lower bound for updated highlights in incremental sync mode */
	updatedAfter: z.coerce.date().optional(),
	/** Optional targeted Readwise user_book_id list for retries and backfills. */
	bookIds: z.array(z.string().min(1)).min(1).max(100).optional(),
});

const reconcileDocumentsInputSchema = z.object({
	limit: z.number().int().min(1).max(50).default(25),
	includeFresh: z.boolean().default(false),
	documentIds: z.array(z.string().min(1)).min(1).max(50).optional(),
});

// =============================================================================
// Router
// =============================================================================

export const ingestRouter = router({
	/**
	 * Sync documents from Readwise Reader
	 *
	 * Fetches documents from specified locations and stores/updates them.
	 * Emits document_ingested events for downstream processing.
	 */
	sync: loggedProcedure.input(syncInputSchema).mutation(async ({ ctx, input }) => {
		const result = await ingestDocuments(
			{
				locations: input.locations,
				mode: input.mode,
				withHtmlContent: input.withHtmlContent,
				...(input.updatedAfter !== undefined && { updatedAfter: input.updatedAfter }),
				...(input.maxPerLocation !== undefined && { maxPerLocation: input.maxPerLocation }),
			},
			{
				readerClient: ctx.deps.readerClient,
				documentRepo: ctx.deps.documentRepo,
				eventRepo: ctx.deps.eventRepo,
				sourceProfileRepo: ctx.deps.sourceProfileRepo,
				gapQueueRepo: ctx.deps.gapQueueRepo,
				llmClient: ctx.deps.llmClient,
				...(ctx.deps.decisionRecordRepo !== undefined && {
					decisionRecordRepo: ctx.deps.decisionRecordRepo,
				}),
				aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
				vectorStore: ctx.deps.vectorStore,
				graphStore: ctx.deps.graphStore,
				approvalRepo: ctx.deps.approvalRepo,
				readwiseClient: ctx.deps.readwiseClient,
				embeddingCache: ctx.deps.embeddingCacheRepo,
			},
		);

		return unwrapOrThrow(result);
	}),

	/**
	 * Trigger an asynchronous Reader sync through Inngest.
	 *
	 * This is the preferred UI/API entry point because workflow sync also routes
	 * newly/directly ingested documents into indexing or multimodal processing.
	 */
	triggerReaderSync: loggedProcedure.input(syncInputSchema).mutation(async ({ input }) => {
		const correlationId = generateCorrelationId();

		await (
			inngest.send as (event: {
				name: string;
				data: {
					locations: readonly string[];
					mode: "manual_tag" | "automatic_tag" | "all";
					updatedAfter?: string;
					maxPerLocation?: number;
					withHtmlContent?: boolean;
					deferVideosToQueue?: boolean;
					triggeredBy: string;
					metadata: { correlationId: string; source: string; timestamp: string };
				};
			}) => Promise<unknown>
		)({
			name: "pkm/sync.triggered",
			data: {
				locations: input.locations,
				mode: input.mode,
				...(input.updatedAfter !== undefined
					? { updatedAfter: input.updatedAfter.toISOString() }
					: {}),
				...(input.maxPerLocation !== undefined ? { maxPerLocation: input.maxPerLocation } : {}),
				withHtmlContent: input.withHtmlContent,
				deferVideosToQueue: input.deferVideosToQueue,
				triggeredBy: "api",
				metadata: {
					correlationId,
					source: "api",
					timestamp: new Date().toISOString(),
				},
			},
		});

		return {
			started: true,
			mode: input.mode,
			locations: input.locations,
			deferVideosToQueue: input.deferVideosToQueue,
			correlationId,
		};
	}),

	/**
	 * Sync a single document by ID
	 *
	 * Fetches and updates a specific document from Reader.
	 */
	syncDocument: loggedProcedure.input(syncDocumentInputSchema).mutation(async ({ ctx, input }) => {
		const result = await syncDocument(input.documentId, {
			readerClient: ctx.deps.readerClient,
			documentRepo: ctx.deps.documentRepo,
			eventRepo: ctx.deps.eventRepo,
			sourceProfileRepo: ctx.deps.sourceProfileRepo,
			gapQueueRepo: ctx.deps.gapQueueRepo,
			llmClient: ctx.deps.llmClient,
			...(ctx.deps.decisionRecordRepo !== undefined && {
				decisionRecordRepo: ctx.deps.decisionRecordRepo,
			}),
			aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
			vectorStore: ctx.deps.vectorStore,
			graphStore: ctx.deps.graphStore,
			approvalRepo: ctx.deps.approvalRepo,
			readwiseClient: ctx.deps.readwiseClient,
			embeddingCache: ctx.deps.embeddingCacheRepo,
		});

		return unwrapOrThrow(result);
	}),

	/**
	 * Get ingestion statistics
	 *
	 * Returns document counts by status.
	 */
	stats: loggedProcedure.query(async ({ ctx }) => {
		const result = await getIngestStats({
			documentRepo: ctx.deps.documentRepo,
		});

		return unwrapOrThrow(result);
	}),

	/** Trigger a bounded repair pass for queued, stale, or failed processing. */
	reconcileDocuments: loggedProcedure
		.input(reconcileDocumentsInputSchema)
		.mutation(async ({ input }) => {
			const correlationId = generateCorrelationId();
			await inngest.send({
				name: "pkm/document_processing.reconcile_requested",
				data: {
					limit: input.limit,
					includeFresh: input.includeFresh,
					...(input.documentIds !== undefined ? { documentIds: input.documentIds } : {}),
					metadata: {
						correlationId,
						source: "api",
						timestamp: new Date().toISOString(),
					},
				},
			});
			return { status: "queued" as const, correlationId };
		}),

	/**
	 * Trigger a highlights sync from Readwise Core
	 *
	 * Fires a "pkm/highlights.sync_triggered" Inngest event and returns
	 * immediately. The actual sync runs asynchronously in the workflows service.
	 */
	syncHighlights: loggedProcedure.input(syncHighlightsInputSchema).mutation(async ({ input }) => {
		const correlationId = generateCorrelationId();

		await (
			inngest.send as (event: {
				name: string;
				data: {
					fullResync: boolean;
					updatedAfter?: string;
					bookIds?: readonly string[];
					triggeredBy: string;
					metadata: { correlationId: string; source: string; timestamp: string };
				};
			}) => Promise<unknown>
		)({
			name: "pkm/highlights.sync_triggered",
			data: {
				fullResync: input.fullResync,
				...(input.updatedAfter !== undefined
					? { updatedAfter: input.updatedAfter.toISOString() }
					: {}),
				...(input.bookIds !== undefined ? { bookIds: input.bookIds } : {}),
				triggeredBy: "api",
				metadata: {
					correlationId,
					source: "api",
					timestamp: new Date().toISOString(),
				},
			},
		});

		return {
			started: true,
			fullResync: input.fullResync,
			updatedAfter: input.updatedAfter?.toISOString() ?? null,
			bookIds: input.bookIds ?? null,
		};
	}),
});

export type IngestRouter = typeof ingestRouter;
