/**
 * Documents Router
 *
 * Exposes document listing and detail for the frontend library view.
 */

import { PointType } from "@my-second-brain/domain";
import { z } from "zod";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { protectedProcedure, router } from "../trpc/trpc.ts";

// =============================================================================
// Input Schemas
// =============================================================================

const statusValues = [
	"queued",
	"proposing",
	"awaiting_approval",
	"committed",
	"skipped",
	"error",
] as const;

const processingStatusValues = ["queued", "processing", "completed", "failed"] as const;

const categoryValues = [
	"article",
	"email",
	"rss",
	"highlight",
	"note",
	"pdf",
	"epub",
	"tweet",
	"video",
	"podcast",
] as const;

const locationValues = ["new", "later", "shortlist", "archive", "feed"] as const;

const sourceCompletenessValues = [
	"complete",
	"partial",
	"transcript_only",
	"metadata_only",
	"missing_source",
	"unknown",
] as const;

const sourceOriginValues = [
	"reader",
	"readwise",
	"upload",
	"url",
	"podcast",
	"video",
	"book_highlights",
	"chatgpt_to_readwise",
	"future_connector",
	"unknown",
] as const;

const listInput = z
	.object({
		limit: z.number().int().min(1).max(200).default(50),
		search: z.string().trim().max(180).optional(),
		offset: z.number().int().min(0).default(0),
		status: z.union([z.enum(statusValues), z.array(z.enum(statusValues))]).optional(),
		processingStatus: z
			.union([z.enum(processingStatusValues), z.array(z.enum(processingStatusValues))])
			.optional(),
		category: z.union([z.enum(categoryValues), z.array(z.enum(categoryValues))]).optional(),
		location: z.union([z.enum(locationValues), z.array(z.enum(locationValues))]).optional(),
		sourceCompleteness: z
			.union([z.enum(sourceCompletenessValues), z.array(z.enum(sourceCompletenessValues))])
			.optional(),
		sourceOrigin: z
			.union([z.enum(sourceOriginValues), z.array(z.enum(sourceOriginValues))])
			.optional(),
	})
	.prefault({});

const getByIdInput = z.object({
	id: z.string().min(1),
});

const highlightsInput = z.object({
	id: z.string().min(1),
	limit: z.number().int().min(1).max(100).default(100),
	offset: z.string().min(1).optional(),
});

// =============================================================================
// Router
// =============================================================================

export const documentsRouter = router({
	/**
	 * List documents — paginated with optional filters.
	 *
	 * Returns documents without heavy content fields (content, htmlContent)
	 * to keep the response lean for table views.
	 */
	list: protectedProcedure.input(listInput).query(async ({ ctx, input }) => {
		const { documentRepo, sourceProfileRepo } = ctx.deps;
		const filters = {
			...(input.search && { search: input.search }),
			...(input.status ? { status: input.status } : {}),
			...(input.processingStatus ? { processingStatus: input.processingStatus } : {}),
			...(input.category ? { category: input.category } : {}),
			...(input.location ? { location: input.location } : {}),
			...(input.sourceCompleteness ? { sourceCompleteness: input.sourceCompleteness } : {}),
			...(input.sourceOrigin ? { sourceOrigin: input.sourceOrigin } : {}),
		};

		const result = unwrapOrThrow(
			await documentRepo.findAll({ limit: input.limit, offset: input.offset }, filters),
		);
		const profiles = unwrapOrThrow(
			await sourceProfileRepo.findByDocumentIds(result.items.map((doc) => doc.id)),
		);
		const profileByDocumentId = new Map(profiles.map((profile) => [profile.documentId, profile]));

		return {
			items: result.items.map((doc) => ({
				id: doc.id,
				title: doc.title,
				author: doc.author,
				category: doc.category,
				location: doc.location,
				status: doc.status,
				lastError: doc.lastError,
				processingStatus: doc.processingStatus,
				processingError: doc.processingError,
				processingAttempts: doc.processingAttempts,
				processingStartedAt: doc.processingStartedAt,
				processingCompletedAt: doc.processingCompletedAt,
				processingUpdatedAt: doc.processingUpdatedAt,
				modality: doc.modality,
				tags: doc.tags,
				wordCount: doc.wordCount,
				summary: doc.summary,
				imageUrl: doc.imageUrl,
				url: doc.url,
				siteName: doc.siteName,
				readingProgress: doc.readingProgress,
				savedAt: doc.savedAt,
				publishedAt: doc.publishedAt,
				createdAt: doc.createdAt,
				updatedAt: doc.updatedAt,
				sourceProfile: profileByDocumentId.get(doc.id) ?? null,
			})),
			total: result.total,
			hasMore: result.hasMore,
		};
	}),

	/**
	 * Get a single document by ID — includes full content.
	 */
	get: protectedProcedure.input(getByIdInput).query(async ({ ctx, input }) => {
		const { documentRepo, sourceProfileRepo } = ctx.deps;

		const doc = unwrapOrThrow(await documentRepo.findById(input.id));
		if (doc === null) return null;
		const sourceProfile = unwrapOrThrow(await sourceProfileRepo.findByDocumentId(input.id));

		return {
			...doc,
			sourceProfile,
		};
	}),

	/**
	 * List embedded KB highlights for a document.
	 *
	 * This reads directly from the vector store instead of going through semantic
	 * search, so the document page can show what is actually embedded in the KB.
	 */
	highlights: protectedProcedure.input(highlightsInput).query(async ({ ctx, input }) => {
		const result = unwrapOrThrow(
			await ctx.deps.vectorStore.scroll({
				limit: input.limit,
				withPayload: true,
				filter: {
					documentId: input.id,
					pointType: PointType.Highlight,
				},
				...(input.offset !== undefined && { offset: input.offset }),
			}),
		);

		const items = result.points
			.map((point) => ({
				id: point.id,
				score: point.score,
				pointType: point.payload.pointType,
				documentId: point.payload.documentId,
				highlightId: point.payload.highlightId ?? null,
				text: point.payload.text,
				charStart: point.payload.charStart ?? null,
				charEnd: point.payload.charEnd ?? null,
				section: point.payload.section ?? null,
				tags: point.payload.tags ?? [],
				concepts: point.payload.concepts ?? [],
				createdAt: point.payload.createdAt,
				updatedAt: point.payload.updatedAt ?? null,
				metadata: point.payload.metadata ?? {},
			}))
			.sort(
				(a, b) =>
					(a.charStart ?? Number.MAX_SAFE_INTEGER) - (b.charStart ?? Number.MAX_SAFE_INTEGER) ||
					a.id.localeCompare(b.id),
			);

		return {
			items,
			nextOffset: result.nextOffset,
			hasMore: result.nextOffset !== null,
		};
	}),

	/**
	 * Get document count breakdown by status.
	 */
	countByStatus: protectedProcedure.query(async ({ ctx }) => {
		const { documentRepo } = ctx.deps;

		return unwrapOrThrow(await documentRepo.countByStatus());
	}),

	/** Get document count breakdown by durable processing status. */
	countByProcessingStatus: protectedProcedure.query(async ({ ctx }) => {
		return unwrapOrThrow(await ctx.deps.documentRepo.countByProcessingStatus());
	}),

	/**
	 * Corpus Coverage summary derived from Source Profiles.
	 */
	coverage: protectedProcedure.query(async ({ ctx }) => {
		return unwrapOrThrow(await ctx.deps.sourceProfileRepo.getCoverageSummary());
	}),
});

export type DocumentsRouter = typeof documentsRouter;
