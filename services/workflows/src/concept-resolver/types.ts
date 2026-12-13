/**
 * Concept Resolver Types
 *
 * Type definitions for the concept resolution pipeline.
 */

import type { ConceptSource, ConfidenceLevel, Modality } from "@my-second-brain/domain";

// =============================================================================
// Configuration
// =============================================================================

/**
 * Thresholds for concept resolution decisions
 */
export interface ResolutionThresholds {
	/** Similarity score above which concepts auto-merge (default: 0.85) */
	readonly autoMerge: number;
	/** Similarity score below which concepts are definitely different (default: 0.3) */
	readonly definitelyDifferent: number;
	/** Similarity score above which human review is needed (default: 0.5) */
	readonly humanReviewMin: number;
}

export const DEFAULT_THRESHOLDS: ResolutionThresholds = {
	autoMerge: 0.85,
	definitelyDifferent: 0.3,
	humanReviewMin: 0.5,
};

/**
 * Configuration for candidate search
 */
export interface CandidateSearchConfig {
	/** Maximum candidates to retrieve from vector search */
	readonly vectorSearchLimit: number;
	/** Maximum candidates to retrieve from graph search */
	readonly graphSearchLimit: number;
	/** Number of top candidates to rerank */
	readonly rerankTopN: number;
	/** Final number of candidates to consider */
	readonly finalCandidateLimit: number;
}

export const DEFAULT_CANDIDATE_CONFIG: CandidateSearchConfig = {
	vectorSearchLimit: 50,
	graphSearchLimit: 30,
	rerankTopN: 20,
	finalCandidateLimit: 5,
};

// =============================================================================
// Input Types
// =============================================================================

/**
 * Concept to be resolved
 */
export interface ConceptInput {
	readonly id: string;
	readonly name: string;
	readonly normalizedName: string;
	readonly source: ConceptSource;
	readonly description?: string;
	readonly aliases?: readonly string[];
	readonly embedding?: readonly number[];
	readonly sourceDocumentId?: string;
	/** The modality of the source document this concept was extracted from */
	readonly sourceModality?: Modality;
	/** Speaker who mentioned this concept (audio/video only) */
	readonly speakerAttribution?: string;
}

/**
 * Options for concept resolution
 */
export interface ResolutionOptions {
	readonly thresholds?: Partial<ResolutionThresholds>;
	readonly candidateConfig?: Partial<CandidateSearchConfig>;
	readonly correlationId?: string;
	readonly skipAIArbitration?: boolean;
}

// =============================================================================
// Candidate Types
// =============================================================================

/**
 * Candidate concept match from search
 */
export interface CandidateMatch {
	readonly conceptId: string;
	readonly conceptName: string;
	readonly normalizedName: string;
	/** Combined similarity score (0-1) */
	readonly similarityScore: number;
	/** Vector similarity score from Qdrant */
	readonly vectorScore?: number;
	/** Graph-based similarity from Neo4j */
	readonly graphScore?: number;
	/** Reranked score from Cohere */
	readonly rerankScore?: number;
	/** Reasons why this is a potential match */
	readonly matchReasons: readonly string[];
	/** Source of this candidate (vector, graph, or both) */
	readonly source: "vector" | "graph" | "both";
}

/**
 * Search results from candidate retrieval
 */
export interface CandidateSearchResult {
	/** All candidates found */
	readonly candidates: readonly CandidateMatch[];
	/** Number found from vector search */
	readonly vectorCount: number;
	/** Number found from graph search */
	readonly graphCount: number;
	/** Search timing metrics */
	readonly timing: {
		readonly vectorSearchMs: number;
		readonly graphSearchMs: number;
		readonly rerankMs: number;
		readonly totalMs: number;
	};
}

// =============================================================================
// AI Arbitration Types
// =============================================================================

/**
 * AI arbitration decision
 */
export interface AIArbitrationDecision {
	readonly action: "merge" | "create" | "review";
	readonly confidence: number;
	readonly rationale: string;
	/** If action is merge, the concept ID to merge into */
	readonly mergeTargetId?: string;
	/** Model used for arbitration */
	readonly model: string;
	/** Token usage */
	readonly usage: {
		readonly promptTokens: number;
		readonly completionTokens: number;
		readonly totalTokens: number;
	};
}

/**
 * Input for AI arbitration
 */
export interface AIArbitrationInput {
	readonly concept: ConceptInput;
	readonly candidates: readonly CandidateMatch[];
	readonly context?: string;
}

// =============================================================================
// Resolution Result Types
// =============================================================================

/**
 * Resolution action
 */
export type ResolutionAction = "merged" | "created" | "pending_review";

/**
 * Resolution result
 */
export interface ResolutionResult {
	readonly conceptId: string;
	readonly action: ResolutionAction;
	readonly confidence: ConfidenceLevel;
	readonly rationale: string;
	readonly resolvedBy: "threshold" | "ai" | "no_matches";
	/** If merged, the target concept ID */
	readonly mergedIntoId?: string;
	/** Search result metrics */
	readonly search?: CandidateSearchResult;
	/** AI arbitration details (if used) */
	readonly aiArbitration?: AIArbitrationDecision;
	/** Timing information */
	readonly timing: {
		readonly totalMs: number;
		readonly searchMs?: number;
		readonly arbitrationMs?: number;
	};
}

// =============================================================================
// Error Types
// =============================================================================

export type ConceptResolverErrorCode =
	| "SEARCH_FAILED"
	| "EMBEDDING_FAILED"
	| "RERANK_FAILED"
	| "AI_ARBITRATION_FAILED"
	| "INVALID_INPUT"
	| "TIMEOUT";

export interface ConceptResolverError {
	readonly code: ConceptResolverErrorCode;
	readonly message: string;
	readonly cause?: unknown;
}

export function conceptResolverError(
	code: ConceptResolverErrorCode,
	message: string,
	cause?: unknown,
): ConceptResolverError {
	return { code, message, cause };
}
