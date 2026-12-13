/**
 * Candidate Search Module
 *
 * Searches for potential concept matches using both vector similarity (Qdrant)
 * and graph-based similarity (Neo4j).
 */

import type { IEmbeddingClient } from "@my-second-brain/app/ports/embedding";
import type { ConceptNode, IGraphStore } from "@my-second-brain/app/ports/graph-store";
import type { IRerankClient, RerankDocument } from "@my-second-brain/app/ports/reranker";
import type { IVectorStore, VectorSearchResult } from "@my-second-brain/app/ports/vector-store";
import { type Result, err, ok } from "@my-second-brain/shared";
import {
	type CandidateMatch,
	type CandidateSearchConfig,
	type CandidateSearchResult,
	type ConceptInput,
	type ConceptResolverError,
	DEFAULT_CANDIDATE_CONFIG,
	conceptResolverError,
} from "./types.ts";

// =============================================================================
// Dependencies Interface
// =============================================================================

export interface CandidateSearchDeps {
	readonly vectorStore: IVectorStore;
	readonly graphStore: IGraphStore;
	readonly embeddingClient: IEmbeddingClient;
	readonly rerankClient: IRerankClient;
}

// =============================================================================
// Main Search Function
// =============================================================================

/**
 * Search for candidate concept matches using vector and graph similarity
 */
export async function searchCandidates(
	concept: ConceptInput,
	deps: CandidateSearchDeps,
	config: CandidateSearchConfig = DEFAULT_CANDIDATE_CONFIG,
): Promise<Result<CandidateSearchResult, ConceptResolverError>> {
	const startTime = performance.now();
	const timing = {
		vectorSearchMs: 0,
		graphSearchMs: 0,
		rerankMs: 0,
		totalMs: 0,
	};

	// Generate embedding if not provided
	let embedding: readonly number[];
	if (concept.embedding !== undefined && concept.embedding.length > 0) {
		embedding = concept.embedding;
	} else {
		const embedResult = await deps.embeddingClient.embed(concept.name);
		if (!embedResult.ok) {
			return err(
				conceptResolverError(
					"EMBEDDING_FAILED",
					`Failed to generate embedding for concept "${concept.name}": ${embedResult.error.message}`,
					embedResult.error,
				),
			);
		}
		embedding = embedResult.value.vector;
	}

	// Run vector and graph searches in parallel
	const vectorStart = performance.now();
	const [vectorResult, graphResult] = await Promise.all([
		searchVectorCandidates(embedding, deps.vectorStore, config.vectorSearchLimit),
		searchGraphCandidates(concept.name, deps.graphStore, config.graphSearchLimit),
	]);
	timing.vectorSearchMs = performance.now() - vectorStart;
	timing.graphSearchMs = timing.vectorSearchMs; // Parallel, so same time

	// Check for errors
	if (!vectorResult.ok) {
		return err(vectorResult.error);
	}
	if (!graphResult.ok) {
		return err(graphResult.error);
	}

	// Merge and deduplicate candidates
	const mergedCandidates = mergeCandidates(vectorResult.value, graphResult.value);

	// Skip reranking if no candidates
	if (mergedCandidates.length === 0) {
		timing.totalMs = performance.now() - startTime;
		return ok({
			candidates: [],
			vectorCount: vectorResult.value.length,
			graphCount: graphResult.value.length,
			timing,
		});
	}

	// Rerank candidates using Cohere
	const rerankStart = performance.now();
	const rerankResult = await rerankCandidates(
		concept.name,
		concept.description,
		mergedCandidates,
		deps.rerankClient,
		config.rerankTopN,
	);
	timing.rerankMs = performance.now() - rerankStart;

	if (!rerankResult.ok) {
		return err(rerankResult.error);
	}

	// Take top N candidates after reranking
	const finalCandidates = rerankResult.value.slice(0, config.finalCandidateLimit);

	timing.totalMs = performance.now() - startTime;

	return ok({
		candidates: finalCandidates,
		vectorCount: vectorResult.value.length,
		graphCount: graphResult.value.length,
		timing,
	});
}

// =============================================================================
// Vector Search
// =============================================================================

interface VectorCandidate {
	readonly conceptId: string;
	readonly conceptName: string;
	readonly normalizedName: string;
	readonly score: number;
}

async function searchVectorCandidates(
	embedding: readonly number[],
	vectorStore: IVectorStore,
	limit: number,
): Promise<Result<readonly VectorCandidate[], ConceptResolverError>> {
	const searchResult = await vectorStore.search(embedding, {
		limit,
		filter: { pointType: "concept" },
		scoreThreshold: 0.3, // Only return somewhat similar results
		withPayload: true,
	});

	if (!searchResult.ok) {
		return err(
			conceptResolverError(
				"SEARCH_FAILED",
				`Vector search failed: ${searchResult.error.message}`,
				searchResult.error,
			),
		);
	}

	// Transform to VectorCandidate format
	const candidates: VectorCandidate[] = searchResult.value
		.filter(isConceptSearchResult)
		.map((result) => ({
			conceptId: result.payload.concepts?.[0] ?? result.id,
			conceptName: result.payload.text,
			normalizedName: normalizeConceptName(result.payload.text),
			score: result.score,
		}));

	return ok(candidates);
}

function isConceptSearchResult(result: VectorSearchResult): boolean {
	return result.payload.pointType === "concept";
}

// =============================================================================
// Graph Search
// =============================================================================

interface GraphCandidate {
	readonly conceptId: string;
	readonly conceptName: string;
	readonly normalizedName: string;
	readonly score: number;
	readonly aliases: readonly string[];
}

async function searchGraphCandidates(
	conceptName: string,
	graphStore: IGraphStore,
	limit: number,
): Promise<Result<readonly GraphCandidate[], ConceptResolverError>> {
	const searchResult = await graphStore.findSimilarConcepts(conceptName, limit);

	if (!searchResult.ok) {
		return err(
			conceptResolverError(
				"SEARCH_FAILED",
				`Graph search failed: ${searchResult.error.message}`,
				searchResult.error,
			),
		);
	}

	// Transform to GraphCandidate format with similarity scoring
	const normalizedQuery = normalizeConceptName(conceptName);
	const candidates: GraphCandidate[] = searchResult.value.map((node: ConceptNode) => ({
		conceptId: node.id,
		conceptName: node.name,
		normalizedName: node.normalizedName,
		score: computeGraphSimilarity(normalizedQuery, node),
		aliases: node.aliases,
	}));

	// Sort by score and take top N
	return ok(candidates.sort((a, b) => b.score - a.score).slice(0, limit));
}

/**
 * Compute similarity score for graph candidates based on:
 * - Name similarity (Levenshtein)
 * - Alias matches
 * - Mention count (higher is better as a tiebreaker)
 */
function computeGraphSimilarity(normalizedQuery: string, node: ConceptNode): number {
	// Name similarity using Levenshtein
	const nameSim = computeStringSimilarity(normalizedQuery, node.normalizedName);

	// Check for exact alias match
	const aliasMatch = node.aliases
		.map(normalizeConceptName)
		.some((alias) => alias === normalizedQuery);

	// Boost score if alias matches
	const aliasBoost = aliasMatch ? 0.2 : 0;

	// Small boost for popular concepts (mention count)
	const popularityBoost = Math.min(node.mentionCount / 100, 0.1);

	return Math.min(nameSim + aliasBoost + popularityBoost, 1.0);
}

// =============================================================================
// Candidate Merging
// =============================================================================

/**
 * Merge candidates from vector and graph searches, deduplicating by concept ID
 */
function mergeCandidates(
	vectorCandidates: readonly VectorCandidate[],
	graphCandidates: readonly GraphCandidate[],
): CandidateMatch[] {
	const candidateMap = new Map<string, CandidateMatch>();

	// Add vector candidates
	for (const vc of vectorCandidates) {
		candidateMap.set(vc.conceptId, {
			conceptId: vc.conceptId,
			conceptName: vc.conceptName,
			normalizedName: vc.normalizedName,
			similarityScore: vc.score,
			vectorScore: vc.score,
			source: "vector",
			matchReasons: [`vector_similarity: ${vc.score.toFixed(3)}`],
		});
	}

	// Merge or add graph candidates
	for (const gc of graphCandidates) {
		const existing = candidateMap.get(gc.conceptId);
		if (existing !== undefined) {
			// Merge: combine scores and mark as both sources
			const combinedScore = (existing.vectorScore ?? 0) * 0.6 + gc.score * 0.4;
			candidateMap.set(gc.conceptId, {
				...existing,
				similarityScore: combinedScore,
				graphScore: gc.score,
				source: "both",
				matchReasons: [...existing.matchReasons, `graph_similarity: ${gc.score.toFixed(3)}`],
			});
		} else {
			// Add new graph candidate
			candidateMap.set(gc.conceptId, {
				conceptId: gc.conceptId,
				conceptName: gc.conceptName,
				normalizedName: gc.normalizedName,
				similarityScore: gc.score,
				graphScore: gc.score,
				source: "graph",
				matchReasons: [`graph_similarity: ${gc.score.toFixed(3)}`],
			});
		}
	}

	// Sort by similarity score
	return Array.from(candidateMap.values()).sort((a, b) => b.similarityScore - a.similarityScore);
}

// =============================================================================
// Cohere Reranking
// =============================================================================

/**
 * Rerank candidates using Cohere for more accurate relevance scoring
 */
async function rerankCandidates(
	conceptName: string,
	conceptDescription: string | undefined,
	candidates: readonly CandidateMatch[],
	rerankClient: IRerankClient,
	topN: number,
): Promise<Result<CandidateMatch[], ConceptResolverError>> {
	if (candidates.length === 0) {
		return ok([]);
	}

	// Build query with concept name and optional description
	const query =
		conceptDescription !== undefined ? `${conceptName}: ${conceptDescription}` : conceptName;

	// Prepare documents for reranking
	const documents: RerankDocument[] = candidates.map((c, index) => ({
		id: c.conceptId,
		text: c.conceptName,
		metadata: { index },
	}));

	const rerankResult = await rerankClient.rerank(query, documents, {
		topN: Math.min(topN, candidates.length),
		returnDocuments: true,
	});

	if (!rerankResult.ok) {
		return err(
			conceptResolverError(
				"RERANK_FAILED",
				`Cohere reranking failed: ${rerankResult.error.message}`,
				rerankResult.error,
			),
		);
	}

	// Map reranked results back to candidates with updated scores
	const rerankedCandidates: CandidateMatch[] = rerankResult.value.results.map((result) => {
		const originalCandidate = candidates[result.index];
		if (originalCandidate === undefined) {
			// Fallback if index is out of bounds
			return {
				conceptId: result.id,
				conceptName: result.text,
				normalizedName: normalizeConceptName(result.text),
				similarityScore: result.score,
				rerankScore: result.score,
				source: "vector" as const,
				matchReasons: [`rerank_score: ${result.score.toFixed(3)}`],
			};
		}
		return {
			...originalCandidate,
			// Blend original score with rerank score
			similarityScore: originalCandidate.similarityScore * 0.3 + result.score * 0.7,
			rerankScore: result.score,
			matchReasons: [...originalCandidate.matchReasons, `rerank_score: ${result.score.toFixed(3)}`],
		};
	});

	return ok(rerankedCandidates);
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Normalize concept name for comparison
 */
function normalizeConceptName(name: string): string {
	return name
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9\s]/g, "")
		.replace(/\s+/g, " ");
}

/**
 * Compute string similarity using Levenshtein distance
 */
function computeStringSimilarity(a: string, b: string): number {
	if (a === b) return 1.0;
	if (a.length === 0 || b.length === 0) return 0.0;

	const distance = levenshteinDistance(a, b);
	const maxLength = Math.max(a.length, b.length);
	return 1 - distance / maxLength;
}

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
