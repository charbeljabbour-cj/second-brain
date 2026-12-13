/**
 * Chunk Enrichment Domain Types
 *
 * Pure types and Zod schemas for chunk enrichment data (summary, keywords,
 * hypothetical questions). These are used by the app-layer enrichment service
 * and stored alongside chunk payloads in the vector store.
 *
 * No IO or external dependencies -- domain layer only.
 */

import { z } from "zod";

// =============================================================================
// Zod Schemas
// =============================================================================

/**
 * Schema for enrichment data produced by the LLM for a single chunk.
 */
export const ChunkEnrichmentSchema = z.object({
	/** 1-2 sentence summary of the chunk content */
	summary: z.string().min(1).max(500),
	/** 3-5 keywords that capture the chunk's key topics */
	keywords: z.array(z.string().min(1).max(100)).min(1).max(10),
	/** 2-3 hypothetical questions the chunk answers (HyDE) */
	hypotheticalQuestions: z.array(z.string().min(1).max(300)).min(1).max(5),
});

/**
 * Schema for a batch enrichment result (multiple chunks).
 */
export const ChunkEnrichmentBatchSchema = z.array(
	z.object({
		chunkId: z.string().min(1),
		enrichment: ChunkEnrichmentSchema,
	}),
);

// =============================================================================
// Types (derived from schemas)
// =============================================================================

/**
 * Enrichment data for a single chunk.
 */
export type ChunkEnrichment = z.infer<typeof ChunkEnrichmentSchema>;

/**
 * A batch enrichment result entry: chunkId paired with its enrichment.
 */
export type ChunkEnrichmentBatchEntry = z.infer<typeof ChunkEnrichmentBatchSchema>[number];

// =============================================================================
// Input Types
// =============================================================================

/**
 * Input for enriching a single chunk.
 * Contains the chunk text plus metadata for LLM context.
 */
export interface ChunkEnrichmentInput {
	readonly chunkId: string;
	readonly text: string;
	readonly section?: string;
	readonly documentTitle?: string;
}

// =============================================================================
// Validation
// =============================================================================

/**
 * Validate enrichment data against the schema.
 * Returns the validated data or throws on invalid input.
 */
export function parseChunkEnrichment(data: unknown): ChunkEnrichment {
	return ChunkEnrichmentSchema.parse(data);
}

/**
 * Safely validate enrichment data.
 * Returns a Zod SafeParseResult (success/error, no throw).
 */
export function safeParseChunkEnrichment(data: unknown) {
	return ChunkEnrichmentSchema.safeParse(data);
}
