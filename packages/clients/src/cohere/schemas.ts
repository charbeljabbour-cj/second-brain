/**
 * Cohere API Zod Schemas
 *
 * Validation schemas for Cohere Rerank and Embed v4 API responses.
 */

import { z } from "zod";

export const relevanceScoreKey = "relevance_score" as const;
export const apiVersionKey = "api_version" as const;
export const billedUnitsKey = "billed_units" as const;
export const searchUnitsKey = "search_units" as const;
export const topNKey = "top_n" as const;
export const returnDocumentsKey = "return_documents" as const;
export const maxChunksPerDocKey = "max_chunks_per_doc" as const;
export const inputTokensKey = "input_tokens" as const;

// =============================================================================
// Rerank Schemas
// =============================================================================

/**
 * Rerank result item
 */
export const RerankResultSchema = z.object({
	index: z.number(),
	[relevanceScoreKey]: z.number(),
	document: z
		.object({
			text: z.string(),
		})
		.optional(),
});

export type RerankResult = z.infer<typeof RerankResultSchema>;

/**
 * Rerank API response
 */
export const RerankResponseSchema = z.object({
	id: z.string().optional(),
	results: z.array(RerankResultSchema),
	meta: z
		.object({
			[apiVersionKey]: z
				.object({
					version: z.string(),
				})
				.optional(),
			[billedUnitsKey]: z
				.object({
					[searchUnitsKey]: z.number().optional(),
				})
				.optional(),
		})
		.optional(),
});

export type RerankResponse = z.infer<typeof RerankResponseSchema>;

/**
 * Rerank request body
 */
export const RerankRequestSchema = z.object({
	query: z.string(),
	documents: z.array(z.union([z.string(), z.object({ text: z.string() })])),
	model: z.string().optional(),
	[topNKey]: z.number().optional(),
	[returnDocumentsKey]: z.boolean().optional(),
	[maxChunksPerDocKey]: z.number().optional(),
});

export type RerankRequest = z.infer<typeof RerankRequestSchema>;

// =============================================================================
// Embed v4 Schemas
// =============================================================================

/**
 * Input type for Cohere Embed v4 requests
 */
export const CohereEmbedInputTypeSchema = z.enum([
	"search_document",
	"search_query",
	"classification",
	"clustering",
	"image",
]);

export type CohereEmbedInputType = z.infer<typeof CohereEmbedInputTypeSchema>;

/**
 * Cohere Embed v4 API response
 */
export const CohereEmbedResponseSchema = z.object({
	id: z.string(),
	embeddings: z.object({
		float: z.array(z.array(z.number())).optional(),
		int8: z.array(z.array(z.number())).optional(),
		uint8: z.array(z.array(z.number())).optional(),
		binary: z.array(z.array(z.number())).optional(),
		ubinary: z.array(z.array(z.number())).optional(),
	}),
	texts: z.array(z.string()).optional(),
	images: z
		.array(
			z.object({
				width: z.number().optional(),
				height: z.number().optional(),
				format: z.string().optional(),
			}),
		)
		.optional(),
	meta: z
		.object({
			[apiVersionKey]: z
				.object({
					version: z.string(),
				})
				.optional(),
			[billedUnitsKey]: z
				.object({
					images: z.number().optional(),
					[inputTokensKey]: z.number().optional(),
				})
				.optional(),
		})
		.optional(),
});

export type CohereEmbedResponse = z.infer<typeof CohereEmbedResponseSchema>;

// =============================================================================
// Error Schemas
// =============================================================================

/**
 * Cohere error response
 */
export const CohereErrorSchema = z.object({
	message: z.string(),
});

export type CohereErrorResponse = z.infer<typeof CohereErrorSchema>;
