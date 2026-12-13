/**
 * Query Plan Domain Types
 *
 * Pure types and Zod schemas for query decomposition and planning.
 * The query planner decomposes complex queries into sub-queries,
 * identifies applicable filters, classifies query complexity,
 * and decides if graph expansion is needed.
 *
 * No IO or external dependencies -- domain layer only.
 */

import { z } from "zod";
import type { Modality } from "../enums/index.ts";

// =============================================================================
// Constants
// =============================================================================

/** Maximum number of sub-queries a plan can contain */
export const MAX_SUB_QUERIES = 3;

/** Minimum weight for a sub-query (must be positive) */
export const MIN_SUB_QUERY_WEIGHT = 0.1;

// =============================================================================
// Enums
// =============================================================================

/**
 * Query complexity classification.
 * Determines how aggressively the planner decomposes the query.
 */
export const QueryComplexity = {
	/** Simple factual lookup, single concept or entity */
	Factual: "factual",
	/** Requires synthesizing information from multiple sources */
	Synthesis: "synthesis",
	/** Requires comparing or contrasting multiple items */
	Comparison: "comparison",
} as const;

export type QueryComplexity = (typeof QueryComplexity)[keyof typeof QueryComplexity];

// =============================================================================
// Zod Schemas
// =============================================================================

/**
 * Schema for a single sub-query within a query plan.
 */
export const SubQuerySchema = z.object({
	/** The rewritten sub-query text */
	query: z.string().min(1).max(500),
	/** Relative weight for result fusion (0.1 - 1.0) */
	weight: z.number().min(0.1).max(1.0),
	/** Brief description of what this sub-query targets */
	intent: z.string().min(1).max(200),
});

/**
 * Schema for filter hints extracted from the query.
 */
export const FilterHintsSchema = z.object({
	/** Optional date range filter */
	dateRange: z
		.object({
			from: z.string().datetime().optional(),
			to: z.string().datetime().optional(),
		})
		.optional(),
	/** Optional content category filter (article, tweet, podcast, etc.) */
	categories: z.array(z.string()).optional(),
	/** Optional modality filter */
	modalities: z.array(z.enum(["text", "audio", "image", "video", "document"])).optional(),
});

/**
 * Schema for the complete query plan returned by the LLM.
 */
export const QueryPlanSchema = z.object({
	/** Decomposed sub-queries (1-3) */
	subQueries: z.array(SubQuerySchema).min(1).max(3),
	/** Filter hints extracted from the query */
	filters: FilterHintsSchema,
	/** Classified complexity level */
	complexity: z.enum(["factual", "synthesis", "comparison"]),
	/** Whether the query would benefit from Neo4j graph expansion */
	needsGraphExpansion: z.boolean(),
});

// =============================================================================
// Types (derived from schemas)
// =============================================================================

/**
 * A single sub-query within a query plan.
 */
export type SubQuery = z.infer<typeof SubQuerySchema>;

/**
 * Filter hints extracted from the original query.
 */
export type FilterHints = z.infer<typeof FilterHintsSchema>;

/**
 * Complete query plan produced by the query planner.
 */
export type QueryPlan = z.infer<typeof QueryPlanSchema>;

/**
 * Parsed filter hints with Date objects instead of ISO strings.
 * Used internally after schema validation.
 */
export interface ResolvedFilterHints {
	readonly dateRange?: {
		readonly from?: Date;
		readonly to?: Date;
	};
	readonly categories?: readonly string[];
	readonly modalities?: readonly Modality[];
}

// =============================================================================
// Validation
// =============================================================================

/**
 * Validate a query plan against the schema.
 * Returns the validated data or throws on invalid input.
 */
export function parseQueryPlan(data: unknown): QueryPlan {
	return QueryPlanSchema.parse(data);
}

/**
 * Safely validate a query plan.
 * Returns a Zod SafeParseResult (success/error, no throw).
 */
export function safeParseQueryPlan(data: unknown) {
	return QueryPlanSchema.safeParse(data);
}

/**
 * Create a simple pass-through plan for queries that don't need decomposition.
 * Used as a fallback when the LLM decomposition fails or for trivially simple queries.
 */
export function createPassthroughPlan(query: string): QueryPlan {
	return {
		subQueries: [
			{
				query,
				weight: 1.0,
				intent: "Direct search",
			},
		],
		filters: {},
		complexity: "factual",
		needsGraphExpansion: false,
	};
}

/**
 * Resolve ISO date strings in FilterHints to Date objects.
 */
export function resolveFilterHints(hints: FilterHints): ResolvedFilterHints {
	const resolved: ResolvedFilterHints = {};

	if (hints.dateRange !== undefined) {
		const dateRange: { from?: Date; to?: Date } = {};
		if (hints.dateRange.from !== undefined) {
			dateRange.from = new Date(hints.dateRange.from);
		}
		if (hints.dateRange.to !== undefined) {
			dateRange.to = new Date(hints.dateRange.to);
		}
		if (dateRange.from !== undefined || dateRange.to !== undefined) {
			return {
				...resolved,
				dateRange,
				...(hints.categories !== undefined && { categories: hints.categories }),
				...(hints.modalities !== undefined && {
					modalities: hints.modalities as readonly Modality[],
				}),
			};
		}
	}

	return {
		...(hints.categories !== undefined && { categories: hints.categories }),
		...(hints.modalities !== undefined && { modalities: hints.modalities as readonly Modality[] }),
	};
}
