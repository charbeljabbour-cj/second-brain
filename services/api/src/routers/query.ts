import { notebook } from "./notebook.ts";
/**
 * Query Router
 *
 * tRPC procedures for search and question answering:
 * - Hybrid search over indexed content
 * - Question answering with citations
 * - Knowledge graph queries
 * - Find similar documents
 * - Get related concepts
 */

import type { DateRangeFilter } from "@my-second-brain/app/ports/vector-store";
import {
	ask,
	findSimilarDocuments,
	getDocumentGraph,
	getGraphOverview,
	getRelatedConcepts,
	getSubgraph,
	queryGraph,
	search,
} from "@my-second-brain/app/use-cases/query";
import { ASK_QUESTION_MAX_LENGTH } from "@my-second-brain/shared/contracts/query";
import { z } from "zod";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { loggedProcedure, router } from "../trpc/trpc.ts";

// =============================================================================
// Input Schemas
// =============================================================================

const modalityHintSchema = z.enum(["text", "visual", "audio", "video", "document"]);

const dateRangeSchema = z
	.object({
		from: z.coerce.date().optional(),
		to: z.coerce.date().optional(),
	})
	.optional();

const searchInputSchema = z.object({
	query: z.string().min(1, "Query required").max(1000, "Query too long"),
	pointTypes: z
		.array(
			z.enum([
				"raw_chunk",
				"highlight",
				"summary",
				"concept",
				"figure",
				"table",
				"scene_embedding",
				"embedded_image",
			]),
		)
		.optional(),
	documentIds: z.array(z.string()).optional(),
	tags: z.array(z.string()).optional(),
	limit: z.number().int().min(1).max(100).default(20),
	offset: z.number().int().min(0).default(0),
	rerank: z.boolean().default(true),
	scoreThreshold: z.number().min(0).max(1).default(0),
	modalityHint: modalityHintSchema.optional(),
	multimodal: z.boolean().default(false),
	dateRange: dateRangeSchema,
	categories: z.array(z.string()).optional(),
	locations: z.array(z.string()).optional(),
});

const conversationMessageSchema = z.object({
	role: z.enum(["user", "assistant"]),
	content: z.string(),
});

const askInputSchema = z.object({
	threadId: z.string().uuid().optional(),
	mode: z.enum(["quick", "research", "compare", "explore"]).default("quick"),
	question: z
		.string()
		.min(1, "Question required")
		.max(ASK_QUESTION_MAX_LENGTH, "Question too long"),
	contextDocumentIds: z.array(z.string()).optional(),
	maxContextChunks: z.number().int().min(1).max(50).default(10),
	expandGraph: z.boolean().default(true),
	graphDepth: z.number().int().min(1).max(3).default(1),
	conversationHistory: z.array(conversationMessageSchema).optional(),
	modalityHint: modalityHintSchema.optional(),
	multimodal: z.boolean().default(false),
	dateRange: dateRangeSchema,
	categories: z.array(z.string()).optional(),
	locations: z.array(z.string()).optional(),
});

const graphQueryInputSchema = z.object({
	focus: z.string().min(1, "Focus required"),
	focusType: z.enum(["concept", "document"]),
	depth: z.number().int().min(1).max(5).default(1),
	limit: z.number().int().min(1).max(200).default(50),
});

const graphNodeTypeSchema = z.enum([
	"Document",
	"Chunk",
	"Highlight",
	"Concept",
	"Entity",
	"Community",
]);
const graphEdgeTypeSchema = z.enum([
	"HAS_CHUNK",
	"HAS_HIGHLIGHT",
	"MENTIONS",
	"ABOUT",
	"RELATED_TO",
	"CAUSES",
	"CONTRADICTS",
	"SUPPORTS",
	"BELONGS_TO",
	"CROSS_MODAL_LINK",
]);

const graphOverviewInputSchema = z.object({
	nodeTypes: z.array(graphNodeTypeSchema).optional(),
	edgeTypes: z.array(graphEdgeTypeSchema).optional(),
	nodeLimit: z.number().int().min(1).max(1000).default(1000),
	edgeLimit: z.number().int().min(0).max(5000).default(5000),
});

const similarDocumentsInputSchema = z.object({
	documentId: z.string().min(1, "Document ID required"),
	limit: z.number().int().min(1).max(20).default(5),
});

const relatedConceptsInputSchema = z.object({
	query: z.string().min(1, "Query required"),
	limit: z.number().int().min(1).max(50).default(10),
});

const subgraphInputSchema = z.object({
	focusId: z.string().min(1, "Focus ID required"),
	focusType: z.enum(["concept", "document", "chunk", "highlight"]),
	depth: z.number().int().min(1).max(5).default(2),
	limit: z.number().int().min(1).max(200).default(100),
	edgeTypes: z.array(z.string()).optional(),
});

const documentGraphInputSchema = z.object({
	documentId: z.string().min(1, "Document ID required"),
	depth: z.number().int().min(1).max(5).default(2),
	includeChunks: z.boolean().default(true),
	includeHighlights: z.boolean().default(true),
	includeConcepts: z.boolean().default(true),
});

// =============================================================================
// Helpers
// =============================================================================

/**
 * Convert Zod-parsed dateRange (with `T | undefined` optional properties)
 * to a proper DateRangeFilter (with `T` optional properties).
 * Required because exactOptionalPropertyTypes treats these differently.
 */
function toDateRangeFilter(
	input: { from?: Date | undefined; to?: Date | undefined } | undefined,
): DateRangeFilter | undefined {
	if (input === undefined) return undefined;
	const filter: { from?: Date; to?: Date } = {};
	if (input.from !== undefined) filter.from = input.from;
	if (input.to !== undefined) filter.to = input.to;
	if (Object.keys(filter).length === 0) return undefined;
	return filter;
}

// =============================================================================
// Router
// =============================================================================

export const queryRouter = router({
	/**
	 * Perform hybrid search over indexed content
	 *
	 * Combines vector search with optional reranking.
	 */
	search: loggedProcedure.input(searchInputSchema).query(async ({ ctx, input }) => {
		const dateRange = toDateRangeFilter(input.dateRange);
		const result = await search(
			{
				query: input.query,
				limit: input.limit,
				offset: input.offset,
				rerank: input.rerank,
				scoreThreshold: input.scoreThreshold,
				multimodal: input.multimodal,
				...(input.pointTypes !== undefined && {
					pointTypes: input.pointTypes as readonly (
						| "raw_chunk"
						| "highlight"
						| "summary"
						| "concept"
						| "figure"
						| "table"
					)[],
				}),
				...(input.documentIds !== undefined && { documentIds: input.documentIds }),
				...(input.tags !== undefined && { tags: input.tags }),
				...(input.modalityHint !== undefined && { modalityHint: input.modalityHint }),
				...(dateRange !== undefined && { dateRange }),
				...(input.categories !== undefined && { categories: input.categories }),
				...(input.locations !== undefined && { locations: input.locations }),
			},
			{
				documentRepo: ctx.deps.documentRepo,
				embeddingClient: ctx.deps.embeddingClient,
				...(ctx.deps.queryEmbeddingClients !== undefined && {
					queryEmbeddingClients: ctx.deps.queryEmbeddingClients,
				}),
				rerankClient: ctx.deps.rerankClient,
				vectorStore: ctx.deps.vectorStore,
				graphStore: ctx.deps.graphStore,
				llmClient: ctx.deps.llmClient,
				eventRepo: ctx.deps.eventRepo,
				aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
			},
		);

		return unwrapOrThrow(result);
	}),

	/**
	 * Answer a question using retrieved context
	 *
	 * Performs hybrid search, optionally expands via graph, and synthesizes answer.
	 */
	ask: loggedProcedure.input(askInputSchema).mutation(async ({ ctx, input }) => {
		const dateRange = toDateRangeFilter(input.dateRange);
		const result = await ask(
			{
				question: input.question,
				mode: input.mode,
				enablePlanner: input.mode === "research" || input.mode === "compare",
				enableExpansion: input.mode === "explore",
				maxContextChunks: input.maxContextChunks,
				expandGraph: input.expandGraph,
				graphDepth: input.graphDepth,
				multimodal: input.multimodal || input.mode !== "quick",
				...(input.contextDocumentIds !== undefined && {
					contextDocumentIds: input.contextDocumentIds,
				}),
				...(input.conversationHistory !== undefined && {
					conversationHistory: input.conversationHistory,
				}),
				...(input.modalityHint !== undefined && { modalityHint: input.modalityHint }),
				...(dateRange !== undefined && { dateRange }),
				...(input.categories !== undefined && { categories: input.categories }),
				...(input.locations !== undefined && { locations: input.locations }),
			},
			{
				documentRepo: ctx.deps.documentRepo,
				embeddingClient: ctx.deps.embeddingClient,
				...(ctx.deps.queryEmbeddingClients !== undefined && {
					queryEmbeddingClients: ctx.deps.queryEmbeddingClients,
				}),
				rerankClient: ctx.deps.rerankClient,
				vectorStore: ctx.deps.vectorStore,
				graphStore: ctx.deps.graphStore,
				llmClient: ctx.deps.llmClient,
				eventRepo: ctx.deps.eventRepo,
				aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
			},
		);

		const answer = unwrapOrThrow(result);
		if (input.threadId) {
			try {
				const { repo, owner } = notebook(ctx);
				await repo.append(owner, {
					reference: input.threadId,
					kind: "turn",
					title: input.question,
					body: answer.answer,
					detail: {
						mode: input.mode,
						citations: answer.citations,
						relatedConcepts: answer.relatedConcepts,
						confidence: answer.confidence,
						contextDocumentIds: input.contextDocumentIds ?? [],
					},
				});
			} catch {
				return { ...answer, synced: false };
			}
		}
		return { ...answer, synced: !!input.threadId };
	}),

	/**
	 * Get the default knowledge graph overview.
	 *
	 * Returns current graph nodes and relationships without requiring a focus term.
	 */
	graphOverview: loggedProcedure.input(graphOverviewInputSchema).query(async ({ ctx, input }) => {
		const result = await getGraphOverview(
			{
				nodeLimit: input.nodeLimit,
				edgeLimit: input.edgeLimit,
				...(input.nodeTypes !== undefined && { nodeTypes: input.nodeTypes }),
				...(input.edgeTypes !== undefined && { edgeTypes: input.edgeTypes }),
			},
			{
				graphStore: ctx.deps.graphStore,
			},
		);

		return unwrapOrThrow(result);
	}),

	/**
	 * Query the knowledge graph
	 *
	 * Get a subgraph centered on a concept or document.
	 */
	graph: loggedProcedure.input(graphQueryInputSchema).query(async ({ ctx, input }) => {
		const result = await queryGraph(
			{
				focus: input.focus,
				focusType: input.focusType,
				depth: input.depth,
				limit: input.limit,
			},
			{
				graphStore: ctx.deps.graphStore,
			},
		);

		return unwrapOrThrow(result);
	}),

	/**
	 * Find similar documents
	 *
	 * Uses vector similarity to find related documents.
	 */
	similarDocuments: loggedProcedure
		.input(similarDocumentsInputSchema)
		.query(async ({ ctx, input }) => {
			const result = await findSimilarDocuments(
				input.documentId,
				{
					vectorStore: ctx.deps.vectorStore,
					embeddingClient: ctx.deps.embeddingClient,
				},
				input.limit,
			);

			return unwrapOrThrow(result);
		}),

	/**
	 * Get related concepts for a query
	 *
	 * Uses graph similarity to find related concepts.
	 */
	relatedConcepts: loggedProcedure
		.input(relatedConceptsInputSchema)
		.query(async ({ ctx, input }) => {
			const result = await getRelatedConcepts(
				input.query,
				{
					graphStore: ctx.deps.graphStore,
				},
				input.limit,
			);

			return unwrapOrThrow(result);
		}),

	/**
	 * Get a subgraph centered on a focus node
	 *
	 * Returns nodes and edges for visualization.
	 */
	subgraph: loggedProcedure.input(subgraphInputSchema).query(async ({ ctx, input }) => {
		const result = await getSubgraph(
			{
				focusId: input.focusId,
				focusType: input.focusType,
				depth: input.depth,
				limit: input.limit,
				...(input.edgeTypes !== undefined && { edgeTypes: input.edgeTypes }),
			},
			{
				graphStore: ctx.deps.graphStore,
			},
		);

		return unwrapOrThrow(result);
	}),

	/**
	 * Get the knowledge graph around a document
	 *
	 * Returns subgraph centered on a document with related nodes.
	 */
	documentGraph: loggedProcedure.input(documentGraphInputSchema).query(async ({ ctx, input }) => {
		const result = await getDocumentGraph(
			{
				documentId: input.documentId,
				depth: input.depth,
				includeChunks: input.includeChunks,
				includeHighlights: input.includeHighlights,
				includeConcepts: input.includeConcepts,
			},
			{
				graphStore: ctx.deps.graphStore,
			},
		);

		return unwrapOrThrow(result);
	}),
});

export type QueryRouter = typeof queryRouter;
