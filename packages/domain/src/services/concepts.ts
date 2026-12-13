/**
 * Concept Canonicalization Service
 *
 * Pure functions for managing concept merging and canonicalization.
 * This module implements the logic for determining when concepts should be
 * merged vs. kept separate, and how to combine their metadata.
 */

import { type Result, err, ok } from "@my-second-brain/shared";
import type {
	CanonalizationResult,
	Concept,
	ConceptId,
	ConceptMatchCandidate,
} from "../entities/concept.ts";
import { addAlias, markCanonical, normalizeName } from "../entities/concept.ts";
import { AUTO_APPLY_THRESHOLD, HUMAN_REVIEW_THRESHOLD } from "../enums/index.ts";
import {
	type ConceptError,
	cyclicMergeError,
	invalidConceptError,
	mergeConflictError,
} from "../errors.ts";

// =============================================================================
// Configuration
// =============================================================================

/**
 * Similarity threshold for automatic merging
 */
export const AUTO_MERGE_THRESHOLD = AUTO_APPLY_THRESHOLD;

/**
 * Similarity threshold below which concepts are definitely different
 */
export const DEFINITELY_DIFFERENT_THRESHOLD = 0.3;

/**
 * Maximum number of aliases a concept can have
 */
export const MAX_ALIASES = 50;

/**
 * Weights for different similarity factors
 */
export interface SimilarityWeights {
	/** Weight for name similarity (0-1) */
	readonly nameSimilarity: number;
	/** Weight for embedding similarity (0-1) */
	readonly embeddingSimilarity: number;
	/** Weight for type match (0-1) */
	readonly typeMatch: number;
	/** Weight for alias overlap (0-1) */
	readonly aliasOverlap: number;
}

export const DEFAULT_SIMILARITY_WEIGHTS: SimilarityWeights = {
	nameSimilarity: 0.3,
	embeddingSimilarity: 0.5,
	typeMatch: 0.1,
	aliasOverlap: 0.1,
};

// =============================================================================
// Similarity Computation
// =============================================================================

/**
 * Compute Levenshtein distance between two strings
 */
function levenshteinDistance(a: string, b: string): number {
	if (a.length === 0) return b.length;
	if (b.length === 0) return a.length;

	const matrix: number[][] = [];

	// Initialize matrix
	for (let i = 0; i <= b.length; i++) {
		matrix[i] = [i];
	}

	for (let j = 0; j <= a.length; j++) {
		const row = matrix[0];
		if (row !== undefined) {
			row[j] = j;
		}
	}

	// Fill in the rest of the matrix
	for (let i = 1; i <= b.length; i++) {
		for (let j = 1; j <= a.length; j++) {
			const row = matrix[i];
			const prevRow = matrix[i - 1];
			if (row !== undefined && prevRow !== undefined) {
				const bChar = b.charAt(i - 1);
				const aChar = a.charAt(j - 1);
				if (bChar === aChar) {
					row[j] = prevRow[j - 1] ?? 0;
				} else {
					const prevVal = prevRow[j - 1] ?? 0;
					const leftVal = row[j - 1] ?? 0;
					const aboveVal = prevRow[j] ?? 0;
					row[j] = Math.min(prevVal, leftVal, aboveVal) + 1;
				}
			}
		}
	}

	const lastRow = matrix[b.length];
	return lastRow !== undefined ? (lastRow[a.length] ?? 0) : 0;
}

/**
 * Compute string similarity (0-1) using Levenshtein distance
 */
export function computeStringSimilarity(a: string, b: string): number {
	if (a === b) return 1.0;
	if (a.length === 0 || b.length === 0) return 0.0;

	const distance = levenshteinDistance(a.toLowerCase(), b.toLowerCase());
	const maxLength = Math.max(a.length, b.length);
	return 1 - distance / maxLength;
}

/**
 * Compute cosine similarity between two embedding vectors
 */
export function computeCosineSimilarity(a: readonly number[], b: readonly number[]): number {
	if (a.length !== b.length || a.length === 0) {
		return 0.0;
	}

	let dotProduct = 0;
	let normA = 0;
	let normB = 0;

	for (let i = 0; i < a.length; i++) {
		const aVal = a[i] ?? 0;
		const bVal = b[i] ?? 0;
		dotProduct += aVal * bVal;
		normA += aVal * aVal;
		normB += bVal * bVal;
	}

	const denominator = Math.sqrt(normA) * Math.sqrt(normB);
	if (denominator === 0) return 0.0;

	return dotProduct / denominator;
}

/**
 * Compute alias overlap between two concepts (Jaccard similarity)
 */
export function computeAliasOverlap(
	aliases1: readonly string[],
	aliases2: readonly string[],
): number {
	const normalized1 = new Set(aliases1.map(normalizeName));
	const normalized2 = new Set(aliases2.map(normalizeName));

	if (normalized1.size === 0 && normalized2.size === 0) {
		return 0.0;
	}

	let intersection = 0;
	for (const name of normalized1) {
		if (normalized2.has(name)) {
			intersection++;
		}
	}

	const union = normalized1.size + normalized2.size - intersection;
	return intersection / union;
}

/**
 * Compute overall similarity between two concepts
 */
export function computeConceptSimilarity(
	concept1: Concept,
	concept2: Concept,
	weights: SimilarityWeights = DEFAULT_SIMILARITY_WEIGHTS,
): number {
	// Name similarity
	const nameSim = computeStringSimilarity(concept1.normalizedName, concept2.normalizedName);

	// Embedding similarity (if both have embeddings)
	let embeddingSim = 0.5; // Default neutral
	if (concept1.embedding !== undefined && concept2.embedding !== undefined) {
		embeddingSim = computeCosineSimilarity(concept1.embedding.vector, concept2.embedding.vector);
	}

	// Type match
	const typeMatch =
		concept1.type !== undefined && concept2.type !== undefined && concept1.type === concept2.type
			? 1.0
			: 0.5;

	// Alias overlap
	const aliasOverlap = computeAliasOverlap(
		[concept1.name, ...concept1.aliases],
		[concept2.name, ...concept2.aliases],
	);

	// Weighted sum
	const totalWeight =
		weights.nameSimilarity + weights.embeddingSimilarity + weights.typeMatch + weights.aliasOverlap;

	const similarity =
		(nameSim * weights.nameSimilarity +
			embeddingSim * weights.embeddingSimilarity +
			typeMatch * weights.typeMatch +
			aliasOverlap * weights.aliasOverlap) /
		totalWeight;

	return similarity;
}

// =============================================================================
// Match Candidates
// =============================================================================

/**
 * Find matching candidates for a new concept from existing concepts
 *
 * @param newConcept - The new concept to match
 * @param existingConcepts - Pool of existing concepts
 * @param limit - Maximum number of candidates to return
 * @returns Sorted list of match candidates (best first)
 */
export function findMatchCandidates(
	newConcept: Concept,
	existingConcepts: readonly Concept[],
	limit = 20,
): readonly ConceptMatchCandidate[] {
	const candidates: ConceptMatchCandidate[] = [];

	for (const existing of existingConcepts) {
		// Skip self-match
		if (existing.id === newConcept.id) {
			continue;
		}

		const similarity = computeConceptSimilarity(newConcept, existing);

		// Skip very dissimilar concepts
		if (similarity < DEFINITELY_DIFFERENT_THRESHOLD) {
			continue;
		}

		const matchReasons: string[] = [];

		// Analyze why they might match
		const nameSim = computeStringSimilarity(newConcept.normalizedName, existing.normalizedName);
		if (nameSim > 0.8) {
			matchReasons.push(`name_similarity: ${nameSim.toFixed(2)}`);
		}

		if (newConcept.embedding !== undefined && existing.embedding !== undefined) {
			const embSim = computeCosineSimilarity(
				newConcept.embedding.vector,
				existing.embedding.vector,
			);
			if (embSim > 0.8) {
				matchReasons.push(`embedding_similarity: ${embSim.toFixed(2)}`);
			}
		}

		if (newConcept.type === existing.type && newConcept.type !== undefined) {
			matchReasons.push(`same_type: ${newConcept.type}`);
		}

		// Check for alias matches
		const newAliases = new Set([newConcept.name, ...newConcept.aliases].map(normalizeName));
		const existingAliases = new Set([existing.name, ...existing.aliases].map(normalizeName));
		for (const alias of newAliases) {
			if (existingAliases.has(alias)) {
				matchReasons.push(`alias_match: ${alias}`);
			}
		}

		candidates.push({
			concept: existing,
			similarityScore: similarity,
			matchReasons,
		});
	}

	// Sort by similarity (descending) and limit
	return candidates.sort((a, b) => b.similarityScore - a.similarityScore).slice(0, limit);
}

// =============================================================================
// Merge Operations
// =============================================================================

/**
 * Determine if two concepts should be merged based on similarity
 *
 * @param similarity - The computed similarity score
 * @returns Decision: auto_merge, human_review, or keep_separate
 */
export function getMergeDecision(
	similarity: number,
): "auto_merge" | "human_review" | "keep_separate" {
	if (similarity >= AUTO_MERGE_THRESHOLD) {
		return "auto_merge";
	}
	if (similarity >= HUMAN_REVIEW_THRESHOLD - 0.25) {
		// Buffer zone for review
		return "human_review";
	}
	return "keep_separate";
}

/**
 * Merge two concepts into one
 *
 * The target concept is kept as the canonical form, and the source concept's
 * metadata is merged in.
 *
 * @param target - The canonical concept to merge into
 * @param source - The concept being merged
 * @returns Result containing the merged concept or error
 */
export function mergeConcepts(target: Concept, source: Concept): Result<Concept, ConceptError> {
	// Prevent self-merge
	if (target.id === source.id) {
		return err(mergeConflictError(source.id, target.id, "cannot merge concept with itself"));
	}

	// Check for cyclic merge (source was already merged from target)
	if (source.provenance.mergedFromIds.includes(target.id)) {
		return err(cyclicMergeError([target.id, source.id]));
	}

	// Start with target as base
	let merged = target;

	// Add source name as alias if different
	if (source.normalizedName !== target.normalizedName) {
		merged = addAlias(merged, source.name);
	}

	// Merge aliases from source
	for (const alias of source.aliases) {
		const normalizedAlias = normalizeName(alias);
		const existingNormalized = [merged.normalizedName, ...merged.aliases.map(normalizeName)];
		if (!existingNormalized.includes(normalizedAlias) && merged.aliases.length < MAX_ALIASES) {
			merged = addAlias(merged, alias);
		}
	}

	// Update description if target doesn't have one
	if (merged.description === undefined && source.description !== undefined) {
		merged = {
			...merged,
			description: source.description,
		};
	}

	// Update type if target doesn't have one
	if (merged.type === undefined && source.type !== undefined) {
		merged = {
			...merged,
			type: source.type,
		};
	}

	// Use better embedding if available
	if (merged.embedding === undefined && source.embedding !== undefined) {
		merged = {
			...merged,
			embedding: source.embedding,
		};
	}

	// Update provenance to record the merge
	const newMergedFromIds = [
		...merged.provenance.mergedFromIds,
		source.id,
		...source.provenance.mergedFromIds,
	];

	merged = {
		...merged,
		provenance: {
			...merged.provenance,
			mergedFromIds: newMergedFromIds,
		},
		mentionCount: merged.mentionCount + source.mentionCount,
		updatedAt: new Date(),
	};

	// Mark as canonical if both were non-canonical
	if (!merged.isCanonical && source.isCanonical) {
		merged = markCanonical(merged);
	}

	return ok(merged);
}

/**
 * Process a canonicalization decision
 *
 * @param newConcept - The new concept to canonicalize
 * @param candidates - Match candidates from existing concepts
 * @param aiDecision - Optional AI decision (confidence and chosen match)
 * @returns Canonicalization result
 */
export function processCanonalization(
	newConcept: Concept,
	candidates: readonly ConceptMatchCandidate[],
	aiDecision?: {
		readonly chosenId: ConceptId | undefined;
		readonly confidence: number;
		readonly rationale: string;
	},
): CanonalizationResult {
	// No candidates - create new canonical concept
	if (candidates.length === 0) {
		return {
			action: "created",
			concept: markCanonical(newConcept),
			confidence: 1.0,
			rationale: "No matching concepts found; created new canonical concept",
		};
	}

	// AI decision provided
	if (aiDecision !== undefined) {
		// AI chose to create new
		if (aiDecision.chosenId === undefined) {
			if (aiDecision.confidence >= AUTO_APPLY_THRESHOLD) {
				return {
					action: "created",
					concept: markCanonical(newConcept),
					confidence: aiDecision.confidence,
					rationale: aiDecision.rationale,
				};
			}
			return {
				action: "pending_review",
				concept: newConcept,
				confidence: aiDecision.confidence,
				rationale: aiDecision.rationale,
			};
		}

		// AI chose to merge
		const chosenCandidate = candidates.find((c) => c.concept.id === aiDecision.chosenId);
		if (chosenCandidate !== undefined) {
			if (aiDecision.confidence >= AUTO_APPLY_THRESHOLD) {
				const mergeResult = mergeConcepts(chosenCandidate.concept, newConcept);
				if (mergeResult.ok) {
					return {
						action: "merged",
						concept: mergeResult.value,
						confidence: aiDecision.confidence,
						rationale: aiDecision.rationale,
					};
				}
			}
			return {
				action: "pending_review",
				concept: newConcept,
				confidence: aiDecision.confidence,
				rationale: aiDecision.rationale,
			};
		}
	}

	// No AI decision - use similarity-based logic
	const bestCandidate = candidates[0];
	if (bestCandidate === undefined) {
		return {
			action: "created",
			concept: markCanonical(newConcept),
			confidence: 1.0,
			rationale: "No matching concepts found; created new canonical concept",
		};
	}

	const decision = getMergeDecision(bestCandidate.similarityScore);

	if (decision === "auto_merge") {
		const mergeResult = mergeConcepts(bestCandidate.concept, newConcept);
		if (mergeResult.ok) {
			return {
				action: "merged",
				concept: mergeResult.value,
				confidence: bestCandidate.similarityScore,
				rationale: `Auto-merged with "${bestCandidate.concept.name}" (similarity: ${bestCandidate.similarityScore.toFixed(2)}). Reasons: ${bestCandidate.matchReasons.join(", ")}`,
			};
		}
	}

	if (decision === "keep_separate") {
		return {
			action: "created",
			concept: markCanonical(newConcept),
			confidence: 1 - bestCandidate.similarityScore,
			rationale: `Created new concept; best match "${bestCandidate.concept.name}" has low similarity (${bestCandidate.similarityScore.toFixed(2)})`,
		};
	}

	// Human review needed
	return {
		action: "pending_review",
		concept: newConcept,
		confidence: bestCandidate.similarityScore,
		rationale: `Human review needed; best match "${bestCandidate.concept.name}" has moderate similarity (${bestCandidate.similarityScore.toFixed(2)}). Reasons: ${bestCandidate.matchReasons.join(", ")}`,
	};
}

// =============================================================================
// Validation
// =============================================================================

/**
 * Validate a concept before insertion/update
 */
export function validateConcept(concept: Concept): Result<Concept, ConceptError> {
	if (concept.name.length === 0) {
		return err(invalidConceptError("name", "cannot be empty"));
	}

	if (concept.name.length > 500) {
		return err(invalidConceptError("name", "exceeds maximum length of 500 characters"));
	}

	if (concept.aliases.length > MAX_ALIASES) {
		return err(invalidConceptError("aliases", `exceeds maximum of ${MAX_ALIASES}`));
	}

	if (concept.description !== undefined && concept.description.length > 5000) {
		return err(invalidConceptError("description", "exceeds maximum length of 5000 characters"));
	}

	if (concept.provenance.confidence < 0 || concept.provenance.confidence > 1) {
		return err(invalidConceptError("provenance.confidence", "must be between 0 and 1"));
	}

	return ok(concept);
}
