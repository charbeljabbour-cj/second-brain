/**
 * Voyage AI API Zod Schemas
 *
 * Validation schemas for Voyage AI Embedding API requests and responses.
 */

import { z } from "zod";

const totalTokensKey = "total_tokens" as const;
const inputTypeKey = "input_type" as const;
const outputDimensionKey = "output_dimension" as const;

// =============================================================================
// Embedding Schemas
// =============================================================================

/**
 * Input type for embedding requests.
 * "document" for indexing content, "query" for search queries.
 */
export const VoyageInputTypeSchema = z.enum(["document", "query"]);

export type VoyageInputType = z.infer<typeof VoyageInputTypeSchema>;

/**
 * Single embedding from response
 */
export const VoyageEmbeddingDataSchema = z.object({
	object: z.literal("embedding"),
	embedding: z.array(z.number()),
	index: z.number(),
});

export type VoyageEmbeddingData = z.infer<typeof VoyageEmbeddingDataSchema>;

/**
 * Usage statistics from embedding response
 */
export const VoyageUsageSchema = z.object({
	[totalTokensKey]: z.number(),
});

export type VoyageUsage = z.infer<typeof VoyageUsageSchema>;

/**
 * Voyage AI embedding response
 */
export const VoyageEmbeddingResponseSchema = z.object({
	object: z.literal("list"),
	data: z.array(VoyageEmbeddingDataSchema),
	model: z.string(),
	usage: VoyageUsageSchema,
});

export type VoyageEmbeddingResponse = z.infer<typeof VoyageEmbeddingResponseSchema>;

/**
 * Voyage AI embedding request body
 */
export const VoyageEmbeddingRequestSchema = z.object({
	model: z.string(),
	input: z.union([z.string(), z.array(z.string())]),
	[inputTypeKey]: VoyageInputTypeSchema.optional(),
	[outputDimensionKey]: z.number().optional(),
});

export type VoyageEmbeddingRequest = z.infer<typeof VoyageEmbeddingRequestSchema>;

// =============================================================================
// Error Schemas
// =============================================================================

/**
 * Voyage AI error response
 */
export const VoyageErrorSchema = z.object({
	detail: z.string(),
});

export type VoyageErrorResponse = z.infer<typeof VoyageErrorSchema>;
