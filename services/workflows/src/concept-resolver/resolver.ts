/**
 * Concept Resolver
 *
 * Main module that orchestrates concept resolution:
 * 1. Candidate search (Qdrant + Neo4j)
 * 2. Reranking (Cohere)
 * 3. AI arbitration (LLM)
 * 4. Decision making
 */

import { resolveAiModelForTask } from "@my-second-brain/app";
import type { IEmbeddingClient } from "@my-second-brain/app/ports/embedding";
import type { IGraphStore } from "@my-second-brain/app/ports/graph-store";
import type { ILLMClient } from "@my-second-brain/app/ports/llm";
import type { IAiModelSettingsRepository } from "@my-second-brain/app/ports/repositories";
import type { IRerankClient } from "@my-second-brain/app/ports/reranker";
import type { IVectorStore } from "@my-second-brain/app/ports/vector-store";
import type { ConfidenceLevel } from "@my-second-brain/domain";
import { type Result, err, ok } from "@my-second-brain/shared";
import { performAIArbitration, tryQuickDecision } from "./ai-arbitration.ts";
import { type CandidateSearchDeps, searchCandidates } from "./candidate-search.ts";
import {
	type CandidateSearchConfig,
	type ConceptInput,
	type ConceptResolverError,
	DEFAULT_CANDIDATE_CONFIG,
	DEFAULT_THRESHOLDS,
	type ResolutionAction,
	type ResolutionOptions,
	type ResolutionResult,
	type ResolutionThresholds,
	conceptResolverError,
} from "./types.ts";

// =============================================================================
// Dependencies Interface
// =============================================================================

export interface ConceptResolverDeps {
	readonly vectorStore: IVectorStore;
	readonly graphStore: IGraphStore;
	readonly embeddingClient: IEmbeddingClient;
	readonly rerankClient: IRerankClient;
	readonly llmClient: ILLMClient;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
}

// =============================================================================
// Concept Resolver Class
// =============================================================================

export class ConceptResolver {
	private readonly deps: ConceptResolverDeps;
	private readonly thresholds: ResolutionThresholds;
	private readonly candidateConfig: CandidateSearchConfig;

	constructor(
		deps: ConceptResolverDeps,
		thresholds: ResolutionThresholds = DEFAULT_THRESHOLDS,
		candidateConfig: CandidateSearchConfig = DEFAULT_CANDIDATE_CONFIG,
	) {
		this.deps = deps;
		this.thresholds = thresholds;
		this.candidateConfig = candidateConfig;
	}

	/**
	 * Resolve a concept against the existing knowledge graph
	 */
	async resolve(
		concept: ConceptInput,
		options?: ResolutionOptions,
	): Promise<Result<ResolutionResult, ConceptResolverError>> {
		const startTime = performance.now();

		// Validate input
		const validation = this.validateInput(concept);
		if (!validation.ok) {
			return validation;
		}

		// Merge options with defaults
		const thresholds: ResolutionThresholds = {
			...this.thresholds,
			...options?.thresholds,
		};
		const candidateConfig: CandidateSearchConfig = {
			...this.candidateConfig,
			...options?.candidateConfig,
		};

		// Step 1: Search for candidates
		const searchDeps: CandidateSearchDeps = {
			vectorStore: this.deps.vectorStore,
			graphStore: this.deps.graphStore,
			embeddingClient: this.deps.embeddingClient,
			rerankClient: this.deps.rerankClient,
		};

		const searchResult = await searchCandidates(concept, searchDeps, candidateConfig);
		if (!searchResult.ok) {
			return searchResult;
		}

		const candidates = searchResult.value.candidates;
		const searchMs = searchResult.value.timing.totalMs;

		// Step 2: Try quick decision based on thresholds
		const quickDecision = tryQuickDecision(
			candidates,
			thresholds.autoMerge,
			thresholds.definitelyDifferent,
		);

		if (quickDecision !== null && options?.skipAIArbitration !== true) {
			// Quick decision possible
			const totalMs = performance.now() - startTime;
			return ok(
				this.buildResult(
					concept.id,
					quickDecision.action === "merge" ? "merged" : "created",
					this.confidenceToLevel(quickDecision.confidence),
					quickDecision.rationale,
					quickDecision.action === "merge" ? "threshold" : "no_matches",
					quickDecision.mergeTargetId,
					searchResult.value,
					undefined,
					{ totalMs, searchMs },
				),
			);
		}

		// Step 3: AI arbitration for ambiguous cases
		if (options?.skipAIArbitration === true) {
			// Skip AI, mark for review
			const totalMs = performance.now() - startTime;
			return ok(
				this.buildResult(
					concept.id,
					"pending_review",
					"low",
					"AI arbitration skipped. Human review required.",
					"threshold",
					undefined,
					searchResult.value,
					undefined,
					{ totalMs, searchMs },
				),
			);
		}

		const arbitrationStart = performance.now();
		const arbitrationModel = await resolveAiModelForTask("concept_resolver_arbitration", {
			...(this.deps.aiModelSettingsRepo !== undefined && {
				aiModelSettingsRepo: this.deps.aiModelSettingsRepo,
			}),
		});
		const arbitrationResult = await performAIArbitration(
			{
				concept,
				candidates,
			},
			this.deps.llmClient,
			{ model: arbitrationModel },
		);
		const arbitrationMs = performance.now() - arbitrationStart;

		if (!arbitrationResult.ok) {
			return arbitrationResult;
		}

		const aiDecision = arbitrationResult.value;
		const totalMs = performance.now() - startTime;

		// Step 4: Map AI decision to resolution result
		const action = this.mapAIActionToResolution(
			aiDecision.action,
			aiDecision.confidence,
			thresholds,
		);

		return ok(
			this.buildResult(
				concept.id,
				action,
				this.confidenceToLevel(aiDecision.confidence),
				aiDecision.rationale,
				"ai",
				aiDecision.mergeTargetId,
				searchResult.value,
				aiDecision,
				{ totalMs, searchMs, arbitrationMs },
			),
		);
	}

	// ===========================================================================
	// Private Helpers
	// ===========================================================================

	private validateInput(concept: ConceptInput): Result<void, ConceptResolverError> {
		if (concept.id.length === 0) {
			return err(conceptResolverError("INVALID_INPUT", "Concept ID is required"));
		}
		if (concept.name.length === 0) {
			return err(conceptResolverError("INVALID_INPUT", "Concept name is required"));
		}
		if (concept.name.length > 500) {
			return err(conceptResolverError("INVALID_INPUT", "Concept name exceeds 500 characters"));
		}
		return ok(undefined);
	}

	private buildResult(
		conceptId: string,
		action: ResolutionAction,
		confidence: ConfidenceLevel,
		rationale: string,
		resolvedBy: ResolutionResult["resolvedBy"],
		mergedIntoId: string | undefined,
		search: ResolutionResult["search"],
		aiArbitration: ResolutionResult["aiArbitration"],
		timing: { totalMs: number; searchMs?: number; arbitrationMs?: number },
	): ResolutionResult {
		return {
			conceptId,
			action,
			confidence,
			rationale,
			resolvedBy,
			...(mergedIntoId !== undefined && { mergedIntoId }),
			...(search !== undefined && { search }),
			...(aiArbitration !== undefined && { aiArbitration }),
			timing,
		};
	}

	private confidenceToLevel(confidence: number): ConfidenceLevel {
		if (confidence >= 0.85) return "high";
		if (confidence >= 0.5) return "medium";
		return "low";
	}

	private mapAIActionToResolution(
		aiAction: "merge" | "create" | "review",
		confidence: number,
		thresholds: ResolutionThresholds,
	): ResolutionAction {
		switch (aiAction) {
			case "merge":
				// Only auto-merge if confidence is high enough
				if (confidence >= thresholds.humanReviewMin) {
					return "merged";
				}
				return "pending_review";
			case "create":
				// Only auto-create if confidence is high enough
				if (confidence >= thresholds.humanReviewMin) {
					return "created";
				}
				return "pending_review";
			case "review":
				return "pending_review";
		}
	}
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a concept resolver instance
 */
export function createConceptResolver(
	deps: ConceptResolverDeps,
	options?: {
		thresholds?: Partial<ResolutionThresholds>;
		candidateConfig?: Partial<CandidateSearchConfig>;
	},
): ConceptResolver {
	const thresholds: ResolutionThresholds = {
		...DEFAULT_THRESHOLDS,
		...options?.thresholds,
	};
	const candidateConfig: CandidateSearchConfig = {
		...DEFAULT_CANDIDATE_CONFIG,
		...options?.candidateConfig,
	};
	return new ConceptResolver(deps, thresholds, candidateConfig);
}
