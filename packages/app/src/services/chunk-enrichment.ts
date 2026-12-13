/**
 * Chunk Enrichment Service
 *
 * Enriches chunks with LLM-generated summaries, keywords, and hypothetical
 * questions (HyDE). Uses a cheap model (GPT-4.1-mini) to keep costs at
 * ~$0.002 per chunk.
 *
 * The hypothetical questions are embedded alongside chunk text so that
 * user queries match against "question-to-question" similarity, which
 * dramatically improves retrieval precision.
 */

import {
	type ChunkEnrichment,
	type ChunkEnrichmentInput,
	ChunkEnrichmentSchema,
} from "@my-second-brain/domain/services/chunk-enrichment";
import { type Result, err, isErr, ok } from "@my-second-brain/shared/result";
import type { ILLMClient, LLMError } from "../ports/llm.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Result of enriching a single chunk.
 */
export interface EnrichChunkResult {
	readonly chunkId: string;
	readonly enrichment: ChunkEnrichment;
	readonly tokensUsed: number;
}

/**
 * Result of enriching a batch of chunks.
 */
export interface EnrichBatchResult {
	readonly enrichments: readonly EnrichChunkResult[];
	readonly totalTokensUsed: number;
	readonly failedChunkIds: readonly string[];
}

/**
 * Enrichment error wrapping LLM errors with chunk context.
 */
export interface EnrichmentError {
	readonly code: "ENRICHMENT_LLM_ERROR" | "ENRICHMENT_PARSE_ERROR";
	readonly message: string;
	readonly chunkId?: string;
	readonly cause?: unknown;
}

export interface ChunkEnrichmentOptions {
	readonly model?: string;
}

// =============================================================================
// Prompts
// =============================================================================

const ENRICHMENT_SYSTEM_PROMPT = `You are a document analysis assistant. Given a text chunk from a document, produce structured enrichment data.

You MUST respond with valid JSON matching this exact schema:
{
  "summary": "1-2 sentence summary of the chunk's main content",
  "keywords": ["keyword1", "keyword2", "keyword3"],
  "hypotheticalQuestions": ["question1?", "question2?"]
}

Rules:
- summary: 1-2 sentences, capture the core information in the chunk
- keywords: 3-5 keywords or short phrases capturing key topics, entities, and concepts
- hypotheticalQuestions: 2-3 questions that a user might ask which this chunk would answer. Write them as natural questions a person would type into a search bar.

Do NOT include any text outside the JSON object.`;

function buildUserPrompt(input: ChunkEnrichmentInput): string {
	const parts: string[] = [];

	if (input.documentTitle !== undefined) {
		parts.push(`Document: "${input.documentTitle}"`);
	}
	if (input.section !== undefined) {
		parts.push(`Section: "${input.section}"`);
	}
	parts.push(`\nText chunk:\n"""\n${input.text}\n"""`);

	return parts.join("\n");
}

// =============================================================================
// Core Functions
// =============================================================================

/**
 * Enrich a single chunk with summary, keywords, and hypothetical questions.
 *
 * @param input - Chunk text and metadata
 * @param llmClient - LLM client for generation
 * @returns Enrichment data or error
 */
export async function enrichChunk(
	input: ChunkEnrichmentInput,
	llmClient: ILLMClient,
	options: ChunkEnrichmentOptions = {},
): Promise<Result<EnrichChunkResult, EnrichmentError>> {
	const userPrompt = buildUserPrompt(input);

	const result = await llmClient.generateJSON<ChunkEnrichment>(
		[
			{ role: "system", content: ENRICHMENT_SYSTEM_PROMPT },
			{ role: "user", content: userPrompt },
		],
		{
			model: options.model ?? "gemini-3-flash-preview",
			temperature: 0.3,
			maxTokens: 500,
			schema: {
				type: "object",
				properties: {
					summary: { type: "string", description: "1-2 sentence summary" },
					keywords: {
						type: "array",
						items: { type: "string" },
						description: "3-5 keywords",
					},
					hypotheticalQuestions: {
						type: "array",
						items: { type: "string" },
						description: "2-3 hypothetical questions",
					},
				},
				required: ["summary", "keywords", "hypotheticalQuestions"],
			},
		},
	);

	if (isErr(result)) {
		return err(llmErrorToEnrichmentError(result.error, input.chunkId));
	}

	// Validate against the Zod schema for type safety
	const parsed = ChunkEnrichmentSchema.safeParse(result.value.data);
	if (!parsed.success) {
		return err({
			code: "ENRICHMENT_PARSE_ERROR",
			message: `LLM returned invalid enrichment data: ${parsed.error.message}`,
			chunkId: input.chunkId,
			cause: parsed.error,
		});
	}

	return ok({
		chunkId: input.chunkId,
		enrichment: parsed.data,
		tokensUsed: result.value.usage.totalTokens,
	});
}

/**
 * Enrich a batch of chunks. Processes sequentially to avoid rate limits
 * on the cheap model. Failed chunks are skipped and reported in the result.
 *
 * @param inputs - Chunk texts and metadata
 * @param llmClient - LLM client for generation
 * @returns Batch enrichment results including any failures
 */
export async function enrichChunkBatch(
	inputs: readonly ChunkEnrichmentInput[],
	llmClient: ILLMClient,
	options: ChunkEnrichmentOptions = {},
): Promise<EnrichBatchResult> {
	const enrichments: EnrichChunkResult[] = [];
	const failedChunkIds: string[] = [];
	let totalTokensUsed = 0;

	for (const input of inputs) {
		const result = await enrichChunk(input, llmClient, options);

		if (isErr(result)) {
			failedChunkIds.push(input.chunkId);
			continue;
		}

		enrichments.push(result.value);
		totalTokensUsed += result.value.tokensUsed;
	}

	return {
		enrichments,
		totalTokensUsed,
		failedChunkIds,
	};
}

// =============================================================================
// Helpers
// =============================================================================

function llmErrorToEnrichmentError(error: LLMError, chunkId?: string): EnrichmentError {
	return {
		code: "ENRICHMENT_LLM_ERROR",
		message: error.message,
		...(chunkId !== undefined && { chunkId }),
		cause: error,
	};
}
