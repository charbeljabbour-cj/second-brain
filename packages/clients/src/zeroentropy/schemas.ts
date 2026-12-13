/**
 * ZeroEntropy API Zod Schemas
 *
 * Validation schemas for ZeroEntropy Rerank API requests and responses.
 */

import { z } from "zod";

// =============================================================================
// Rerank Schemas
// =============================================================================

/**
 * Latency mode for controlling speed/throughput tradeoff
 */
export const LatencyModeSchema = z.enum(["fast", "slow"]);

export type LatencyMode = z.infer<typeof LatencyModeSchema>;

/**
 * Rerank request body
 */
export const RerankRequestSchema = z.object({
	model: z.string(),
	query: z.string(),
	documents: z.array(z.string()),
	top_n: z.number().int().positive().optional(),
	latency: LatencyModeSchema.optional(),
});

export type RerankRequest = z.infer<typeof RerankRequestSchema>;

/**
 * Rerank result item from ZeroEntropy API
 */
export const RerankResultSchema = z.object({
	index: z.number().int(),
	relevance_score: z.number(),
});

export type RerankResult = z.infer<typeof RerankResultSchema>;

/**
 * Rerank API response
 */
export const RerankResponseSchema = z.object({
	results: z.array(RerankResultSchema),
	total_bytes: z.number().optional(),
	total_tokens: z.number().optional(),
	actual_latency_mode: LatencyModeSchema.optional(),
	e2e_latency: z.number().optional(),
	inference_latency: z.number().optional(),
});

export type RerankResponse = z.infer<typeof RerankResponseSchema>;

// =============================================================================
// Error Schemas
// =============================================================================

/**
 * ZeroEntropy error response
 */
export const ZeroEntropyErrorSchema = z.object({
	detail: z
		.union([
			z.string(),
			z.array(
				z.object({
					loc: z.array(z.union([z.string(), z.number()])),
					msg: z.string(),
					type: z.string(),
				}),
			),
		])
		.optional(),
	message: z.string().optional(),
});

export type ZeroEntropyErrorResponse = z.infer<typeof ZeroEntropyErrorSchema>;
