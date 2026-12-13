import { notebookRouter } from "./notebook.ts";
/**
 * App Router
 *
 * Main tRPC router combining all sub-routers.
 */

import { publicProcedure, router } from "../trpc/trpc.ts";
import { aiModelsRouter } from "./ai-models.ts";
import { communityRouter } from "./community.ts";
import { creatorRouter } from "./creator.ts";
import { distillRouter } from "./distill.ts";
import { documentsRouter } from "./documents.ts";
import { eventsRouter } from "./events.ts";
import { feedbackRouter } from "./feedback.ts";
import { gapQueueRouter } from "./gap-queue.ts";
import { indexRouter } from "./indexing.ts";
import { ingestRouter } from "./ingest.ts";
import { knowledgeAtlasRouter } from "./knowledge-atlas.ts";
import { mediaIngestRouter } from "./media-ingest.ts";
import { queryRouter } from "./query.ts";
import { synthesisRouter } from "./synthesis.ts";
import { vectorKbRouter } from "./vector-kb.ts";

// =============================================================================
// App Router
// =============================================================================

export const appRouter = router({
	notebook: notebookRouter,
	/**
	 * Health check - public endpoint
	 */
	health: publicProcedure.query(() => ({
		status: "ok",
		timestamp: new Date().toISOString(),
		version: "0.1.0",
	})),

	/**
	 * AI Models procedures - configurable OpenRouter model choices by LLM task.
	 */
	aiModels: aiModelsRouter,

	/**
	 * Ingest procedures - document ingestion from Reader
	 */
	ingest: ingestRouter,

	/**
	 * Distill procedures - highlight proposal workflow
	 */
	distill: distillRouter,

	/**
	 * Index procedures - document indexing
	 */
	index: indexRouter,

	/**
	 * Query procedures - search and Q&A
	 */
	query: queryRouter,

	/**
	 * Vector KB procedures - inspect raw vector-store points.
	 */
	vectorKb: vectorKbRouter,

	/**
	 * Feedback procedures - rejection analytics and prompt improvement
	 */
	feedback: feedbackRouter,

	/**
	 * Community procedures - community detection and visualization
	 */
	community: communityRouter,

	/**
	 * Media ingest procedures - multimodal content ingestion
	 */
	mediaIngest: mediaIngestRouter,

	/**
	 * Documents procedures - document listing and detail
	 */
	documents: documentsRouter,

	/**
	 * Gap Queue procedures - source completion backlog and audit trail
	 */
	gapQueue: gapQueueRouter,

	/**
	 * Synthesis procedures - Claim/Evidence extraction and inspection
	 */
	synthesis: synthesisRouter,

	/**
	 * Knowledge Atlas procedures - composed reading surfaces
	 */
	knowledgeAtlas: knowledgeAtlasRouter,

	/**
	 * Creator procedures - Content Idea inbox and mining
	 */
	creator: creatorRouter,

	/**
	 * Events procedures - activity feed and event analytics
	 */
	events: eventsRouter,
});

// =============================================================================
// Type Exports
// =============================================================================

/**
 * App router type - used for client type inference
 */
export type AppRouter = typeof appRouter;
export type { AiModelsModelsOutput, AiModelsTasksOutput } from "./ai-models.ts";
