/**
 * Knowledge Atlas Router
 *
 * Composed reading surfaces for synthesized knowledge.
 */

import { exportKnowledgeAtlasTopicPage, getKnowledgeAtlasSourcePage } from "@my-second-brain/app";
import { z } from "zod";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { protectedProcedure, router } from "../trpc/trpc.ts";

const sourcePageInput = z.object({
	documentId: z.string().trim().min(1),
});

const topicPageExportInput = z.object({
	topicPageId: z.string().uuid(),
	format: z.enum(["markdown", "html"]),
	baseUrl: z.string().trim().url().optional(),
});

export const knowledgeAtlasRouter = router({
	sourcePage: protectedProcedure.input(sourcePageInput).query(async ({ ctx, input }) => {
		const result = await getKnowledgeAtlasSourcePage(input.documentId, {
			documentRepo: ctx.deps.documentRepo,
			sourceProfileRepo: ctx.deps.sourceProfileRepo,
			gapQueueRepo: ctx.deps.gapQueueRepo,
			synthesisRepo: ctx.deps.synthesisRepo,
		});
		return unwrapOrThrow(result);
	}),

	exportTopicPage: protectedProcedure
		.input(topicPageExportInput)
		.mutation(async ({ ctx, input }) => {
			const result = await exportKnowledgeAtlasTopicPage(
				{
					topicPageId: input.topicPageId,
					format: input.format,
					...(input.baseUrl !== undefined && { baseUrl: input.baseUrl }),
				},
				{ synthesisRepo: ctx.deps.synthesisRepo },
			);
			return unwrapOrThrow(result);
		}),
});

export type KnowledgeAtlasRouter = typeof knowledgeAtlasRouter;
