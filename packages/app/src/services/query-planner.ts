/**
 * Query Planner: Intelligent Query Decomposition & Planning
 *
 * Before search, decomposes complex queries into sub-queries that can be
 * run in parallel, identifies applicable filters, classifies query complexity,
 * and decides if graph expansion is needed via Neo4j.
 *
 * Uses a lightweight LLM call (~$0.001 per query) for decomposition.
 * Falls back to a pass-through plan (single query, no decomposition) on failure.
 */

import {
	type QueryPlan,
	QueryPlanSchema,
	createPassthroughPlan,
} from "@my-second-brain/domain/services/query-plan";
import { isErr } from "@my-second-brain/shared/result";
import type { ILLMClient } from "../ports/llm.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Result of query planning, including metadata about how the plan was produced.
 */
export interface QueryPlanResult {
	/** The query plan with sub-queries, filters, and strategy decisions */
	readonly plan: QueryPlan;
	/** Whether the plan came from LLM decomposition or the fallback pass-through */
	readonly source: "llm" | "passthrough";
}

export interface QueryPlannerOptions {
	readonly model?: string;
}

// =============================================================================
// LLM Decomposition
// =============================================================================

const PLANNER_SYSTEM_PROMPT = `You are a query planner for a personal knowledge management system. Given a user's search query, produce a JSON query plan.

Your job:
1. DECOMPOSE complex queries into 1-3 focused sub-queries to search in parallel
2. IDENTIFY any implicit filters (date ranges, content categories, modalities)
3. CLASSIFY query complexity as "factual", "synthesis", or "comparison"
4. DECIDE if graph expansion is needed (concept relationships via knowledge graph)

Rules:
- For simple factual queries (e.g., "What is X?", "Who wrote Y?"), return 1 sub-query with weight 1.0
- For synthesis queries that span multiple topics, decompose into 2-3 sub-queries with appropriate weights
- For comparison queries ("X vs Y", "compare A and B"), create one sub-query per item being compared
- Sub-query weights should sum to approximately 1.0
- Only extract filters when the query explicitly or strongly implies them
- Set needsGraphExpansion=true when the query asks about relationships, connections, or "related to"
- Categories include: article, book, tweet, podcast, email, pdf, video, highlight, note
- Modalities: text, audio, image, video, document

Respond with ONLY valid JSON matching this schema:
{
  "subQueries": [{ "query": string, "weight": number, "intent": string }],
  "filters": {
    "dateRange": { "from": ISO-date-string, "to": ISO-date-string } | undefined,
    "categories": string[] | undefined,
    "modalities": ("text"|"audio"|"image"|"video"|"document")[] | undefined
  },
  "complexity": "factual" | "synthesis" | "comparison",
  "needsGraphExpansion": boolean
}`;

/**
 * Attempt to decompose a query using a lightweight LLM call.
 *
 * @param query - The user's raw search query
 * @param llmClient - LLM client for decomposition
 * @returns A validated QueryPlan, or null if decomposition fails
 */
async function decomposeWithLLM(
	query: string,
	llmClient: ILLMClient,
	options: QueryPlannerOptions,
): Promise<QueryPlan | null> {
	const result = await llmClient.generate(
		[
			{ role: "system", content: PLANNER_SYSTEM_PROMPT },
			{ role: "user", content: query },
		],
		{
			model: options.model ?? "gemini-3-flash-preview",
			temperature: 0,
			maxTokens: 500,
		},
	);

	if (isErr(result)) {
		return null;
	}

	const content = result.value.content.trim();

	// Try to parse the JSON response
	let parsed: unknown;
	try {
		parsed = JSON.parse(content);
	} catch {
		// The LLM may have returned markdown-wrapped JSON
		const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
		if (jsonMatch?.[1]) {
			try {
				parsed = JSON.parse(jsonMatch[1].trim());
			} catch {
				return null;
			}
		} else {
			return null;
		}
	}

	// Validate against the Zod schema
	const parseResult = QueryPlanSchema.safeParse(parsed);
	if (!parseResult.success) {
		return null;
	}

	return parseResult.data;
}

// =============================================================================
// Heuristic Fallback
// =============================================================================

const COMPARISON_PATTERNS = [
	/\bvs\.?\b/i,
	/\bversus\b/i,
	/\bcompare\b/i,
	/\bcompar(?:ed|ing|ison)\b/i,
	/\bdifference(?:s)?\s+between\b/i,
	/\bhow\s+(?:does|do|is|are)\s+.+\s+differ\b/i,
	/\bpros?\s+(?:and|&)\s+cons?\b/i,
	/\badvantages?\s+(?:and|&|over)\b/i,
];

const SYNTHESIS_PATTERNS = [
	/\bhow\s+(?:does|do|can|could|would|should)\b/i,
	/\bwhat\s+(?:are|is)\s+the\s+(?:relationship|connection|link)\b/i,
	/\bexplain\s+(?:how|why|the)\b/i,
	/\bsummarize\b/i,
	/\boverview\s+of\b/i,
	/\bwhat\s+have\s+I\b/i,
	/\beverything\s+(?:about|on|related)\b/i,
	/\bwhat\s+do\s+(?:I|we)\s+know\s+about\b/i,
];

const GRAPH_EXPANSION_PATTERNS = [
	/\brelat(?:ed|ion|ionship)\b/i,
	/\bconnect(?:ed|ion|ions)\b/i,
	/\blink(?:ed|s)?\s+(?:to|between|with)\b/i,
	/\bassociat(?:ed|ion)\b/i,
	/\bsimilar\s+to\b/i,
	/\brelated\s+(?:to|concepts|topics)\b/i,
];

/**
 * Classify query complexity using pattern matching as a fast heuristic.
 *
 * @param query - The user's raw search query
 * @returns A basic QueryPlan based on heuristic classification
 */
function classifyWithHeuristic(query: string): QueryPlan {
	// Check for comparison patterns
	for (const pattern of COMPARISON_PATTERNS) {
		if (pattern.test(query)) {
			return {
				subQueries: [{ query, weight: 1.0, intent: "Direct search" }],
				filters: {},
				complexity: "comparison",
				needsGraphExpansion: matchesAnyPattern(query, GRAPH_EXPANSION_PATTERNS),
			};
		}
	}

	// Check for synthesis patterns
	for (const pattern of SYNTHESIS_PATTERNS) {
		if (pattern.test(query)) {
			return {
				subQueries: [{ query, weight: 1.0, intent: "Direct search" }],
				filters: {},
				complexity: "synthesis",
				needsGraphExpansion: matchesAnyPattern(query, GRAPH_EXPANSION_PATTERNS),
			};
		}
	}

	// Default: factual
	return {
		subQueries: [{ query, weight: 1.0, intent: "Direct search" }],
		filters: {},
		complexity: "factual",
		needsGraphExpansion: matchesAnyPattern(query, GRAPH_EXPANSION_PATTERNS),
	};
}

function matchesAnyPattern(text: string, patterns: readonly RegExp[]): boolean {
	for (const pattern of patterns) {
		if (pattern.test(text)) {
			return true;
		}
	}
	return false;
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Plan a query: decompose it into sub-queries, identify filters,
 * classify complexity, and decide on graph expansion.
 *
 * Attempts LLM-based decomposition first. On failure, falls back to a
 * heuristic classification with the original query as a single sub-query.
 *
 * @param query - The user's raw search query
 * @param llmClient - LLM client for decomposition
 * @returns QueryPlanResult with the plan and its source
 */
export async function planQuery(
	query: string,
	llmClient: ILLMClient,
	options: QueryPlannerOptions = {},
): Promise<QueryPlanResult> {
	// Short queries (< 10 words) are almost always simple factual lookups.
	// Skip the LLM call to save cost and latency.
	const wordCount = query.trim().split(/\s+/).length;
	if (wordCount <= 5) {
		return {
			plan: classifyWithHeuristic(query),
			source: "passthrough",
		};
	}

	// Try LLM decomposition
	const llmPlan = await decomposeWithLLM(query, llmClient, options);
	if (llmPlan !== null) {
		return {
			plan: llmPlan,
			source: "llm",
		};
	}

	// Fallback: heuristic classification with single sub-query
	return {
		plan: classifyWithHeuristic(query),
		source: "passthrough",
	};
}

/**
 * Create a pass-through plan that skips decomposition entirely.
 * Useful when the caller already knows the query is simple.
 *
 * @param query - The query to wrap in a single-sub-query plan
 * @returns QueryPlanResult with source "passthrough"
 */
export function createSimplePlan(query: string): QueryPlanResult {
	return {
		plan: createPassthroughPlan(query),
		source: "passthrough",
	};
}
