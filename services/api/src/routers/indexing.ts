/**
 * Index Router
 *
 * tRPC procedures for document indexing:
 * - Index document content into vector store and knowledge graph
 * - Reindex all documents
 * - Get index statistics
 */

import { getIndexStats, indexDocument, reindexAll } from "@my-second-brain/app/use-cases/indexing";
import { repairVectorIndex } from "@my-second-brain/app/use-cases/vector-repair";
import { PointType } from "@my-second-brain/domain";
import { z } from "zod";
import { inngest } from "../inngest.ts";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { loggedProcedure, router } from "../trpc/trpc.ts";

// =============================================================================
// Input Schemas
// =============================================================================

const indexDocumentInputSchema = z.object({
	documentId: z.string().min(1, "Document ID required"),
	scope: z.enum(["raw", "curated", "both"]).default("both"),
	force: z.boolean().default(false),
});

const reindexAllInputSchema = z.object({
	scope: z.enum(["raw", "curated", "both"]).default("both"),
});

const enqueueDocumentsInputSchema = z.object({
	documentIds: z.array(z.string().trim().min(1)).min(1).max(50),
	scope: z.enum(["raw", "curated"]).default("curated"),
	force: z.boolean().default(true),
});

const batchStatusInputSchema = z
	.object({
		correlationId: z.string().uuid().optional(),
		documentIds: z.array(z.string().trim().min(1)).min(1).max(50).optional(),
		scope: z.enum(["raw", "curated"]).optional(),
	})
	.refine((input) => input.correlationId !== undefined || input.documentIds !== undefined, {
		message: "A correlation ID or document IDs are required",
	});

const vectorRepairKindSchema = z.enum(["payload_text", "sparse"]);
const vectorPointTypeSchema = z.enum([
	PointType.RawChunk,
	PointType.Highlight,
	PointType.Summary,
	PointType.Concept,
	PointType.Figure,
	PointType.Table,
	PointType.SceneEmbedding,
	PointType.EmbeddedImage,
]);

const repairVectorIndexInputSchema = z.object({
	repairs: z.array(vectorRepairKindSchema).min(1).default(["payload_text", "sparse"]),
	dryRun: z.boolean().default(true),
	batchSize: z.number().int().min(1).max(500).default(100),
	limit: z.number().int().min(1).optional(),
	pointTypes: z.array(vectorPointTypeSchema).min(1).optional(),
	documentIds: z.array(z.string().min(1)).min(1).optional(),
});

// =============================================================================
// Router
// =============================================================================

export const indexRouter = router({
	/** Report durable worker status and safe completion reasons for a queued batch. */
	batchStatus: loggedProcedure.input(batchStatusInputSchema).query(async ({ ctx, input }) => {
		const result = input.documentIds
			? {
					items: (
						await Promise.all(
							[...new Set(input.documentIds)].map(async (documentId) =>
								unwrapOrThrow(
									await ctx.deps.indexingJobRepo.getLatestForDocument(documentId, input.scope),
								),
							),
						)
					).filter((job) => job !== null),
				}
			: unwrapOrThrow(
					await ctx.deps.indexingJobRepo.list(
						{ correlationId: input.correlationId as string },
						{ limit: 50, offset: 0 },
					),
				);
		const summary: Record<string, number> = {};
		for (const job of result.items) {
			summary[job.status] = (summary[job.status] ?? 0) + 1;
		}

		return {
			total: "total" in result ? result.total : result.items.length,
			summary,
			jobs: result.items.map((job) => ({
				id: job.id,
				documentId: job.documentId,
				scope: job.scope,
				status: job.status,
				error: job.errorMessage,
				retryCount: job.retryCount,
				maxRetries: job.maxRetries,
				createdAt: job.createdAt,
				startedAt: job.startedAt,
				completedAt: job.completedAt,
			})),
		};
	}),

	/** Queue an explicit, bounded batch through the production worker indexer. */
	enqueueDocuments: loggedProcedure
		.input(enqueueDocumentsInputSchema)
		.mutation(async ({ input }) => {
			const documentIds = [...new Set(input.documentIds)];
			const correlationId = crypto.randomUUID();
			const timestamp = new Date().toISOString();

			await inngest.send(
				documentIds.map((documentId) => ({
					name: "pkm/index.requested",
					data: {
						documentId,
						scope: input.scope,
						force: input.force,
						metadata: {
							correlationId,
							source: "api",
							timestamp,
						},
					},
				})),
			);

			return {
				queued: documentIds.length,
				scope: input.scope,
				force: input.force,
				correlationId,
			};
		}),

	/**
	 * Index a document's content
	 *
	 * Chunks the document, generates embeddings, and stores in vector/graph stores.
	 */
	indexDocument: loggedProcedure
		.input(indexDocumentInputSchema)
		.mutation(async ({ ctx, input }) => {
			const result = await indexDocument(
				{
					documentId: input.documentId,
					scope: input.scope,
					force: input.force,
				},
				{
					embeddingClient: ctx.deps.embeddingClient,
					vectorStore: ctx.deps.vectorStore,
					graphStore: ctx.deps.graphStore,
					documentRepo: ctx.deps.documentRepo,
					eventRepo: ctx.deps.eventRepo,
				},
			);

			return unwrapOrThrow(result);
		}),

	/**
	 * Reindex all documents
	 *
	 * WARNING: This is a long-running operation.
	 */
	reindexAll: loggedProcedure.input(reindexAllInputSchema).mutation(async ({ ctx, input }) => {
		const result = await reindexAll(input.scope, {
			embeddingClient: ctx.deps.embeddingClient,
			vectorStore: ctx.deps.vectorStore,
			graphStore: ctx.deps.graphStore,
			documentRepo: ctx.deps.documentRepo,
			eventRepo: ctx.deps.eventRepo,
		});

		return unwrapOrThrow(result);
	}),

	/**
	 * Repair/backfill derived fields on existing vector points.
	 *
	 * Defaults to dry-run mode. Set dryRun=false only after reviewing the report.
	 */
	repairVectorIndex: loggedProcedure
		.input(repairVectorIndexInputSchema)
		.mutation(async ({ ctx, input }) => {
			const result = await repairVectorIndex(
				{
					repairs: input.repairs,
					dryRun: input.dryRun,
					batchSize: input.batchSize,
					...(input.limit !== undefined && { limit: input.limit }),
					...(input.pointTypes !== undefined && { pointTypes: input.pointTypes }),
					...(input.documentIds !== undefined && { documentIds: input.documentIds }),
				},
				{
					vectorStore: ctx.deps.vectorStore,
				},
			);

			return unwrapOrThrow(result);
		}),

	/**
	 * Get index statistics
	 *
	 * Returns counts of vectors and graph nodes/edges.
	 */
	stats: loggedProcedure.query(async ({ ctx }) => {
		const result = await getIndexStats({
			vectorStore: ctx.deps.vectorStore,
			graphStore: ctx.deps.graphStore,
		});

		return unwrapOrThrow(result);
	}),
});

export type IndexRouter = typeof indexRouter;
