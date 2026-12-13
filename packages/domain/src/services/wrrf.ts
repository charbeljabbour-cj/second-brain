/**
 * Weighted Reciprocal Rank Fusion (WRRF)
 *
 * Pure domain service that fuses ranked result lists from multiple modalities
 * into a single unified ranking. Each modality's contribution is weighted
 * and combined using the Reciprocal Rank Fusion formula.
 *
 * Formula: Score(doc) = SUM( weight_m / (k + rank_m(doc)) )
 *
 * This is a pure function with no IO, no side effects, and no external dependencies.
 */

import type { Modality } from "../enums/index.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Named vector types used in Qdrant for multimodal search.
 * Maps to the NAMED_VECTOR_CONFIG in the Qdrant client.
 */
export type NamedVectorType =
	| "text_dense"
	| "image_dense"
	| "image_dense_voyage_mm35"
	| "video_scene"
	| "video_scene_voyage_mm35"
	| "audio_text"
	| "sparse";

/**
 * A single search result from one modality's ranked list.
 */
export interface ModalityResultItem {
	/** Unique document/point ID */
	readonly id: string;
	/** Original score from the vector search */
	readonly score: number;
	/** Text content of the result */
	readonly text: string;
	/** Arbitrary payload from the vector store */
	readonly payload: Record<string, unknown>;
}

/**
 * Ranked results from a single modality search.
 */
export interface ModalityResults {
	/** Which named vector produced these results */
	readonly vectorName: NamedVectorType;
	/** Ordered results (index 0 = rank 1) */
	readonly items: readonly ModalityResultItem[];
}

/**
 * Weights for each named vector type. Values between 0 and 1.
 * A weight of 0 means the modality is excluded from fusion.
 */
export type ModalityWeights = Partial<Record<NamedVectorType, number>>;

/**
 * A single result after WRRF fusion.
 */
export interface FusedResult {
	/** Unique document/point ID */
	readonly id: string;
	/** Fused WRRF score */
	readonly score: number;
	/** Text content */
	readonly text: string;
	/** Payload from the highest-weighted modality that found this result */
	readonly payload: Record<string, unknown>;
	/** Which modalities contributed to this result and their individual contributions */
	readonly contributions: readonly ModalityContribution[];
}

/**
 * An individual modality's contribution to a fused result.
 */
export interface ModalityContribution {
	/** Named vector that produced this contribution */
	readonly vectorName: NamedVectorType;
	/** Rank in the modality's result list (1-indexed) */
	readonly rank: number;
	/** Original score from vector search */
	readonly originalScore: number;
	/** Weighted RRF contribution: weight / (k + rank) */
	readonly rrrContribution: number;
}

// =============================================================================
// Constants
// =============================================================================

/**
 * Default smoothing constant for RRF.
 * Standard value from the original RRF paper (Cormack et al., 2009).
 * Higher values reduce the influence of top-ranked results.
 */
export const DEFAULT_K = 60;

/**
 * Default modality weight presets per query type.
 */
export const WEIGHT_PRESETS = {
	general: {
		text_dense: 1.0,
		sparse: 0.8,
		image_dense: 0.3,
		image_dense_voyage_mm35: 0.6,
		audio_text: 0.5,
		video_scene_voyage_mm35: 0.3,
	},
	visual: {
		text_dense: 0.3,
		sparse: 0.3,
		image_dense: 0.5,
		image_dense_voyage_mm35: 1.0,
		audio_text: 0.0,
		video_scene_voyage_mm35: 0.5,
	},
	audio: {
		text_dense: 0.5,
		sparse: 0.5,
		image_dense: 0.0,
		image_dense_voyage_mm35: 0.0,
		audio_text: 1.0,
		video_scene_voyage_mm35: 0.3,
	},
	video: {
		text_dense: 0.3,
		sparse: 0.3,
		image_dense: 0.3,
		image_dense_voyage_mm35: 0.5,
		audio_text: 0.5,
		video_scene_voyage_mm35: 1.0,
	},
	document: {
		text_dense: 0.5,
		sparse: 0.5,
		image_dense: 0.3,
		image_dense_voyage_mm35: 0.6,
		audio_text: 0.0,
		video_scene_voyage_mm35: 0.0,
	},
} as const satisfies Record<string, ModalityWeights>;

export type QueryType = keyof typeof WEIGHT_PRESETS;

/**
 * Maps each content modality to its primary named vector type.
 */
export const MODALITY_TO_VECTOR: Record<Modality, NamedVectorType> = {
	text: "text_dense",
	audio: "audio_text",
	image: "image_dense_voyage_mm35",
	video: "video_scene_voyage_mm35",
	document: "text_dense",
} as const;

// =============================================================================
// WRRF Fusion
// =============================================================================

/**
 * Perform Weighted Reciprocal Rank Fusion across multiple modality result lists.
 *
 * For each document, the fused score is:
 *   Score(doc) = SUM_m( weight_m / (k + rank_m(doc)) )
 *
 * where:
 *   - weight_m is the modality weight (0-1)
 *   - k is the smoothing constant (default 60)
 *   - rank_m(doc) is the 1-indexed rank of the document in modality m's results
 *
 * Documents not present in a modality's results receive no contribution from that modality.
 *
 * @param results - Per-modality ranked result lists
 * @param weights - Weight for each modality (0 = excluded)
 * @param k - Smoothing constant (default 60)
 * @returns Fused results sorted by WRRF score descending
 */
export function wrrf(
	results: readonly ModalityResults[],
	weights: ModalityWeights,
	k: number = DEFAULT_K,
): readonly FusedResult[] {
	if (results.length === 0) {
		return [];
	}

	// Accumulator: docId -> { score, text, payload, contributions }
	const fusedMap = new Map<
		string,
		{
			score: number;
			text: string;
			payload: Record<string, unknown>;
			contributions: ModalityContribution[];
			bestWeight: number;
		}
	>();

	for (const modalityResult of results) {
		const weight = weights[modalityResult.vectorName] ?? 0;
		if (weight <= 0) {
			continue;
		}

		for (let i = 0; i < modalityResult.items.length; i++) {
			const item = modalityResult.items[i];
			if (item === undefined) {
				continue;
			}

			const rank = i + 1; // 1-indexed rank
			const contribution = weight / (k + rank);

			const existing = fusedMap.get(item.id);

			if (existing !== undefined) {
				existing.score += contribution;
				existing.contributions.push({
					vectorName: modalityResult.vectorName,
					rank,
					originalScore: item.score,
					rrrContribution: contribution,
				});
				// Use payload from the modality with the highest weight
				if (weight > existing.bestWeight) {
					existing.text = item.text;
					existing.payload = item.payload;
					existing.bestWeight = weight;
				}
			} else {
				fusedMap.set(item.id, {
					score: contribution,
					text: item.text,
					payload: item.payload,
					contributions: [
						{
							vectorName: modalityResult.vectorName,
							rank,
							originalScore: item.score,
							rrrContribution: contribution,
						},
					],
					bestWeight: weight,
				});
			}
		}
	}

	// Convert to array and sort by fused score descending
	const fusedResults: FusedResult[] = [];
	for (const [id, entry] of fusedMap) {
		fusedResults.push({
			id,
			score: entry.score,
			text: entry.text,
			payload: entry.payload,
			contributions: entry.contributions,
		});
	}

	fusedResults.sort((a, b) => b.score - a.score);

	return fusedResults;
}

/**
 * Get the active named vectors (weight > 0) from a weight configuration.
 * Useful for determining which Qdrant searches to run in parallel.
 *
 * @param weights - Modality weights
 * @returns Array of named vector types with positive weights
 */
export function getActiveVectors(weights: ModalityWeights): readonly NamedVectorType[] {
	const active: NamedVectorType[] = [];
	for (const [vectorName, weight] of Object.entries(weights)) {
		if (weight !== undefined && weight > 0) {
			active.push(vectorName as NamedVectorType);
		}
	}
	return active;
}

/**
 * Get the weight preset for a given query type.
 *
 * @param queryType - The classified query type
 * @returns Modality weights for the query type
 */
export function getWeightPreset(queryType: QueryType): ModalityWeights {
	return { ...WEIGHT_PRESETS[queryType] };
}
