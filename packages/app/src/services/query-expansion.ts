/**
 * Query Expansion: Multi-Query Generation via Semantic Paraphrasing
 *
 * Before embedding a query, generates 2-3 paraphrases/expansions using a
 * lightweight LLM call. These capture semantic variations a single embedding
 * might miss: synonyms, acronyms, alternate phrasings, related terminology.
 *
 * Works alongside the Query Planner (structural decomposition) -- the planner
 * breaks complex queries into sub-queries, while expansion generates semantic
 * variants of each individual sub-query.
 *
 * Uses GPT-4.1-mini (~$0.001 per call) for expansion.
 * Falls back to the original query on failure (no expansion).
 */

import { isErr } from "@my-second-brain/shared/result";
import { z } from "zod";
import type { ILLMClient } from "../ports/llm.ts";

// =============================================================================
// Zod Schemas
// =============================================================================

/**
 * Schema for a single query expansion variant.
 */
export const QueryVariantSchema = z.object({
	/** The rewritten/paraphrased query */
	query: z.string().min(1).max(500),
	/** How the variant differs from the original (e.g., "synonym substitution") */
	strategy: z.string().min(1).max(200),
});

/**
 * Schema for the complete expansion result from the LLM.
 */
export const QueryExpansionResponseSchema = z.object({
	/** 1-3 expanded variants of the original query */
	variants: z.array(QueryVariantSchema).min(1).max(3),
});

// =============================================================================
// Types
// =============================================================================

/**
 * A single expanded variant of the original query.
 */
export interface QueryVariant {
	/** The paraphrased/expanded query text */
	readonly query: string;
	/** Strategy used to generate this variant (e.g., "synonym substitution") */
	readonly strategy: string;
	/** Weight for result fusion (original = 1.0, expansions = 0.5-0.7) */
	readonly weight: number;
}

/**
 * Complete expansion result including the original query and its variants.
 */
export interface ExpandedQuery {
	/** The original query text, always included as the primary variant */
	readonly original: string;
	/** All query variants to search (original + expansions) */
	readonly variants: readonly QueryVariant[];
	/** Whether LLM expansion was used or it fell back to original-only */
	readonly source: "llm" | "original";
}

/**
 * Options for query expansion.
 */
export interface QueryExpansionOptions {
	/** Whether expansion is enabled (default: true) */
	readonly enabled?: boolean;
	/** Weight assigned to LLM-generated expansions (default: 0.6) */
	readonly expansionWeight?: number;
	/** OpenRouter model id or supported legacy alias for LLM expansion. */
	readonly model?: string;
}

// =============================================================================
// Constants
// =============================================================================

/** Default weight for LLM-generated expansion variants */
const DEFAULT_EXPANSION_WEIGHT = 0.6;

/** Original query always gets weight 1.0 */
const ORIGINAL_WEIGHT = 1.0;

/** Minimum query length (in words) to trigger LLM expansion */
const MIN_WORDS_FOR_EXPANSION = 2;

// =============================================================================
// LLM Expansion
// =============================================================================

const EXPANSION_SYSTEM_PROMPT = `You are a query expansion engine for a personal knowledge management system. Given a user's search query, generate 2-3 alternative phrasings that capture the same intent using different words.

Your job is to produce semantically equivalent queries that capture variations a single embedding might miss:
- SYNONYMS: Replace key terms with synonyms (e.g., "machine learning" -> "ML", "artificial intelligence")
- ALTERNATE PHRASINGS: Rephrase the question structure (e.g., "how does X work" -> "X mechanism explained")
- RELATED TERMS: Add closely related terminology (e.g., "neural networks" -> "deep learning architectures")
- ACRONYMS/EXPANSIONS: Expand or contract acronyms (e.g., "NLP" -> "natural language processing")

Rules:
- Generate 2-3 variants (not more)
- Each variant must preserve the original query's intent
- Variants should be meaningfully different from each other (not trivial rewording)
- Keep variants concise (similar length to original)
- Do NOT add filters, dates, or metadata -- just rephrase the semantic content

Respond with ONLY valid JSON matching this schema:
{
  "variants": [
    { "query": "rephrased query text", "strategy": "brief description of how this differs" }
  ]
}`;

/**
 * Generate query expansions using a lightweight LLM call.
 *
 * @param query - The original query to expand
 * @param llmClient - LLM client for expansion
 * @returns Array of expanded variants, or null if expansion fails
 */
async function expandWithLLM(
	query: string,
	llmClient: ILLMClient,
	options: QueryExpansionOptions,
): Promise<readonly { query: string; strategy: string }[] | null> {
	const result = await llmClient.generate(
		[
			{ role: "system", content: EXPANSION_SYSTEM_PROMPT },
			{ role: "user", content: query },
		],
		{
			model: options.model ?? "gemini-3-flash-preview",
			temperature: 0.3, // Slight creativity for diverse paraphrases
			maxTokens: 300,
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
	const parseResult = QueryExpansionResponseSchema.safeParse(parsed);
	if (!parseResult.success) {
		return null;
	}

	return parseResult.data.variants;
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Expand a query into multiple semantic variants for parallel search.
 *
 * Attempts LLM-based expansion to generate 2-3 paraphrases. On failure
 * (or when disabled), returns only the original query as a single variant.
 *
 * The original query always receives weight 1.0, while LLM-generated
 * expansions receive a lower weight (default 0.6) since they are
 * approximations of the user's intent.
 *
 * @param query - The user's original search query
 * @param llmClient - LLM client for expansion
 * @param options - Expansion configuration
 * @returns ExpandedQuery with all variants and their weights
 */
export async function expandQuery(
	query: string,
	llmClient: ILLMClient,
	options: QueryExpansionOptions = {},
): Promise<ExpandedQuery> {
	const { enabled = true, expansionWeight = DEFAULT_EXPANSION_WEIGHT } = options;

	// Original query is always included with weight 1.0
	const originalVariant: QueryVariant = {
		query,
		strategy: "original",
		weight: ORIGINAL_WEIGHT,
	};

	// Skip expansion if disabled
	if (!enabled) {
		return {
			original: query,
			variants: [originalVariant],
			source: "original",
		};
	}

	// Skip expansion for very short queries (single words)
	const wordCount = query.trim().split(/\s+/).length;
	if (wordCount < MIN_WORDS_FOR_EXPANSION) {
		return {
			original: query,
			variants: [originalVariant],
			source: "original",
		};
	}

	// Attempt LLM expansion
	const llmVariants = await expandWithLLM(query, llmClient, options);

	if (llmVariants === null || llmVariants.length === 0) {
		// Fallback: return original query only
		return {
			original: query,
			variants: [originalVariant],
			source: "original",
		};
	}

	// Build the complete variant list: original first, then expansions
	const expansions: QueryVariant[] = llmVariants.map((v) => ({
		query: v.query,
		strategy: v.strategy,
		weight: expansionWeight,
	}));

	return {
		original: query,
		variants: [originalVariant, ...expansions],
		source: "llm",
	};
}

/**
 * Create a non-expanded query (single variant, original only).
 * Convenience function for when expansion is known to be unnecessary.
 *
 * @param query - The query text
 * @returns ExpandedQuery with only the original variant
 */
export function createOriginalOnly(query: string): ExpandedQuery {
	return {
		original: query,
		variants: [
			{
				query,
				strategy: "original",
				weight: ORIGINAL_WEIGHT,
			},
		],
		source: "original",
	};
}
