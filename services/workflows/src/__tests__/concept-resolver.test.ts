/**
 * Concept Resolver Tests
 *
 * Unit tests for the concept resolution pipeline:
 * - Candidate search (vector + graph)
 * - AI arbitration
 * - Resolution logic with thresholds
 */

import { describe, expect, mock, test } from "bun:test";
import { ConceptSource } from "@my-second-brain/domain";
import { err, ok } from "@my-second-brain/shared";
import {
	type CandidateMatch,
	type ConceptInput,
	type ConceptResolverDeps,
	DEFAULT_THRESHOLDS,
	createConceptResolver,
	tryQuickDecision,
} from "../concept-resolver/index.ts";

// =============================================================================
// Mock Helpers
// =============================================================================

function createMockDeps(overrides?: Partial<ConceptResolverDeps>): ConceptResolverDeps {
	return {
		vectorStore: {
			search: mock(async () => ok([])),
		} as any,
		graphStore: {
			findSimilarConcepts: mock(async () => ok([])),
		} as any,
		embeddingClient: {
			embed: mock(async () =>
				ok({
					vector: Array(1536).fill(0.1),
					model: "text-embedding-3-small",
					tokenCount: 10,
				}),
			),
		} as any,
		rerankClient: {
			rerank: mock(async (_query, docs) =>
				ok({
					results: docs.map((d: any, i: number) => ({
						id: d.id,
						text: d.text,
						index: i,
						score: 0.9 - i * 0.1,
					})),
					model: "rerank-english-v3.0",
				}),
			),
		} as any,
		llmClient: {
			generateJSON: mock(async () =>
				ok({
					data: {
						action: "create",
						confidence: 0.8,
						rationale: "Creating as new concept",
					},
					model: "gpt-4.1-mini",
					usage: {
						promptTokens: 100,
						completionTokens: 50,
						totalTokens: 150,
					},
				}),
			),
		} as any,
		...overrides,
	};
}

function createTestConcept(overrides?: Partial<ConceptInput>): ConceptInput {
	return {
		id: "concept_123",
		name: "Machine Learning",
		normalizedName: "machine learning",
		source: ConceptSource.AiExtracted,
		...overrides,
	};
}

function createTestCandidates(count: number, baseScore = 0.8): CandidateMatch[] {
	return Array.from({ length: count }, (_, i) => ({
		conceptId: `concept_${i}`,
		conceptName: `Candidate ${i}`,
		normalizedName: `candidate ${i}`,
		similarityScore: Math.max(0.1, baseScore - i * 0.1),
		source: "vector" as const,
		matchReasons: [`vector_similarity: ${(baseScore - i * 0.1).toFixed(3)}`],
	}));
}

// =============================================================================
// tryQuickDecision Tests
// =============================================================================

describe("tryQuickDecision", () => {
	const autoMergeThreshold = DEFAULT_THRESHOLDS.autoMerge;
	const definitelyDifferentThreshold = DEFAULT_THRESHOLDS.definitelyDifferent;

	test("returns create when no candidates", () => {
		const result = tryQuickDecision([], autoMergeThreshold, definitelyDifferentThreshold);

		expect(result).not.toBeNull();
		// AIArbitrationDecision uses "create" | "merge" | "review"
		expect(result?.action).toBe("create");
		expect(result?.confidence).toBe(1.0);
		expect(result?.model).toBe("threshold");
	});

	test("returns merge when top candidate exceeds auto-merge threshold", () => {
		const candidates = createTestCandidates(1, 0.9); // 0.9 > 0.85

		const result = tryQuickDecision(candidates, autoMergeThreshold, definitelyDifferentThreshold);

		expect(result).not.toBeNull();
		expect(result?.action).toBe("merge");
		expect(result?.mergeTargetId).toBe("concept_0");
		expect(result?.confidence).toBe(0.9);
	});

	test("returns create when top candidate below definitely-different threshold", () => {
		const candidates = createTestCandidates(1, 0.2); // 0.2 < 0.3

		const result = tryQuickDecision(candidates, autoMergeThreshold, definitelyDifferentThreshold);

		expect(result).not.toBeNull();
		expect(result?.action).toBe("create");
		expect(result?.confidence).toBe(0.8); // 1 - 0.2
	});

	test("returns null for ambiguous cases (needs AI arbitration)", () => {
		const candidates = createTestCandidates(1, 0.6); // Between 0.3 and 0.85

		const result = tryQuickDecision(candidates, autoMergeThreshold, definitelyDifferentThreshold);

		expect(result).toBeNull();
	});

	test("handles edge case at exact threshold boundaries", () => {
		// At exactly autoMerge threshold
		const highCandidates: CandidateMatch[] = [
			{
				conceptId: "concept_exact",
				conceptName: "Exact Match",
				normalizedName: "exact match",
				similarityScore: 0.85,
				source: "vector",
				matchReasons: ["test"],
			},
		];

		const highResult = tryQuickDecision(highCandidates, 0.85, 0.3);
		expect(highResult?.action).toBe("merge");

		// Just below autoMerge threshold
		const lowCandidates: CandidateMatch[] = [
			{
				conceptId: "concept_below",
				conceptName: "Below Match",
				normalizedName: "below match",
				similarityScore: 0.84,
				source: "vector",
				matchReasons: ["test"],
			},
		];

		const lowResult = tryQuickDecision(lowCandidates, 0.85, 0.3);
		expect(lowResult).toBeNull(); // Needs AI arbitration
	});
});

// =============================================================================
// ConceptResolver Integration Tests
// =============================================================================

describe("ConceptResolver", () => {
	describe("resolve", () => {
		test("creates new concept when no candidates found", async () => {
			const deps = createMockDeps();
			const resolver = createConceptResolver(deps);
			const concept = createTestConcept();

			const result = await resolver.resolve(concept);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.action).toBe("created");
				expect(result.value.resolvedBy).toBe("no_matches");
				expect(result.value.confidence).toBe("high");
			}
		});

		test("auto-merges when high similarity candidate found", async () => {
			const highScoreCandidate = {
				id: "existing_concept",
				payload: {
					pointType: "concept",
					text: "ML",
					concepts: ["existing_concept"],
				},
				score: 0.92,
			};

			const deps = createMockDeps({
				vectorStore: {
					search: mock(async () => ok([highScoreCandidate])),
				} as any,
			});

			const resolver = createConceptResolver(deps);
			const concept = createTestConcept();

			const result = await resolver.resolve(concept);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.action).toBe("merged");
				expect(result.value.resolvedBy).toBe("threshold");
			}
		});

		test("uses AI arbitration for ambiguous cases", async () => {
			const ambiguousCandidate = {
				id: "existing_concept",
				payload: {
					pointType: "concept",
					text: "Machine Learning Systems",
					concepts: ["existing_concept"],
				},
				score: 0.6,
			};

			const deps = createMockDeps({
				vectorStore: {
					search: mock(async () => ok([ambiguousCandidate])),
				} as any,
				llmClient: {
					generateJSON: mock(async () =>
						ok({
							data: {
								action: "review",
								confidence: 0.5,
								rationale: "Ambiguous match, human review recommended",
							},
							model: "gpt-4.1-mini",
							usage: {
								promptTokens: 100,
								completionTokens: 50,
								totalTokens: 150,
							},
						}),
					),
				} as any,
			});

			const resolver = createConceptResolver(deps);
			const concept = createTestConcept();

			const result = await resolver.resolve(concept);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.resolvedBy).toBe("ai");
				expect(result.value.aiArbitration).toBeDefined();
			}
		});

		test("handles ambiguous case with AI response action review", async () => {
			const ambiguousCandidate = {
				id: "existing_concept",
				payload: {
					pointType: "concept",
					text: "Machine Learning Systems",
					concepts: ["existing_concept"],
				},
				score: 0.6,
			};

			const deps = createMockDeps({
				vectorStore: {
					search: mock(async () => ok([ambiguousCandidate])),
				} as any,
				llmClient: {
					generateJSON: mock(async () =>
						ok({
							data: {
								action: "review",
								confidence: 0.4,
								rationale: "Human review needed",
							},
							model: "gpt-4.1-mini",
							usage: {
								promptTokens: 100,
								completionTokens: 50,
								totalTokens: 150,
							},
						}),
					),
				} as any,
			});

			const resolver = createConceptResolver(deps);
			const concept = createTestConcept();

			const result = await resolver.resolve(concept);

			expect(result.ok).toBe(true);
			if (result.ok) {
				// Should return pending_review since AI suggested review
				expect(result.value.action).toBe("pending_review");
				expect(result.value.aiArbitration).toBeDefined();
			}
		});

		test("validates concept input", async () => {
			const deps = createMockDeps();
			const resolver = createConceptResolver(deps);

			// Empty name should fail validation
			const invalidConcept = createTestConcept({ name: "" });
			const result = await resolver.resolve(invalidConcept);

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("INVALID_INPUT");
			}
		});

		test("uses provided embedding instead of generating new one", async () => {
			const existingEmbedding = Array(1536).fill(0.5);
			const embedMock = mock(async () =>
				ok({
					vector: Array(1536).fill(0.1),
					model: "test",
					tokenCount: 10,
				}),
			);

			const deps = createMockDeps({
				embeddingClient: {
					embed: embedMock,
				} as any,
			});

			const resolver = createConceptResolver(deps);
			const concept = createTestConcept({
				embedding: existingEmbedding,
			});

			await resolver.resolve(concept);

			// Embedding should not be called since we provided one
			expect(embedMock).not.toHaveBeenCalled();
		});

		test("tracks timing metrics", async () => {
			const deps = createMockDeps();
			const resolver = createConceptResolver(deps);
			const concept = createTestConcept();

			const result = await resolver.resolve(concept);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.timing).toBeDefined();
				expect(result.value.timing.totalMs).toBeGreaterThan(0);
				expect(result.value.timing.searchMs).toBeGreaterThanOrEqual(0);
			}
		});
	});
});

// =============================================================================
// Confidence Level Mapping Tests
// =============================================================================

describe("Confidence Level Mapping", () => {
	test("high confidence for auto-merge decisions", async () => {
		const highScoreCandidate = {
			id: "existing",
			payload: {
				pointType: "concept",
				text: "ML",
				concepts: ["existing"],
			},
			score: 0.95,
		};

		const deps = createMockDeps({
			vectorStore: {
				search: mock(async () => ok([highScoreCandidate])),
			} as any,
		});

		const resolver = createConceptResolver(deps);
		const result = await resolver.resolve(createTestConcept());

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.confidence).toBe("high");
		}
	});

	test("medium confidence for moderate matches", async () => {
		const moderateCandidate = {
			id: "existing",
			payload: {
				pointType: "concept",
				text: "Deep Learning",
				concepts: ["existing"],
			},
			score: 0.75,
		};

		const deps = createMockDeps({
			vectorStore: {
				search: mock(async () => ok([moderateCandidate])),
			} as any,
			llmClient: {
				generateJSON: mock(async () =>
					ok({
						data: {
							action: "merge",
							confidence: 0.75,
							rationale: "Related concepts",
							mergeTargetId: "existing",
						},
						model: "gpt-4.1-mini",
						usage: {
							promptTokens: 100,
							completionTokens: 50,
							totalTokens: 150,
						},
					}),
				),
			} as any,
		});

		const resolver = createConceptResolver(deps);
		const result = await resolver.resolve(createTestConcept());

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(["high", "medium"]).toContain(result.value.confidence);
		}
	});

	test("low confidence for ambiguous cases requiring review", async () => {
		const ambiguousCandidate = {
			id: "existing",
			payload: {
				pointType: "concept",
				text: "Neural Networks",
				concepts: ["existing"],
			},
			score: 0.5,
		};

		const deps = createMockDeps({
			vectorStore: {
				search: mock(async () => ok([ambiguousCandidate])),
			} as any,
			llmClient: {
				generateJSON: mock(async () =>
					ok({
						data: {
							action: "review",
							confidence: 0.4,
							rationale: "Uncertain match",
						},
						model: "gpt-4.1-mini",
						usage: {
							promptTokens: 100,
							completionTokens: 50,
							totalTokens: 150,
						},
					}),
				),
			} as any,
		});

		const resolver = createConceptResolver(deps);
		const result = await resolver.resolve(createTestConcept());

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.confidence).toBe("low");
		}
	});
});

// =============================================================================
// Error Handling Tests
// =============================================================================

describe("Error Handling", () => {
	test("handles vector store errors gracefully", async () => {
		const deps = createMockDeps({
			vectorStore: {
				search: mock(async () =>
					err({
						code: "QDRANT_ERROR",
						message: "Connection failed",
					}),
				),
			} as any,
		});

		const resolver = createConceptResolver(deps);
		const result = await resolver.resolve(createTestConcept());

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("SEARCH_FAILED");
		}
	});

	test("handles embedding generation errors", async () => {
		const deps = createMockDeps({
			embeddingClient: {
				embed: mock(async () =>
					err({
						code: "OPENROUTER_ERROR",
						message: "Rate limited",
					}),
				),
			} as any,
		});

		const resolver = createConceptResolver(deps);
		// Create concept without embedding by not including the field
		const conceptWithoutEmbedding: ConceptInput = {
			id: "concept_no_embed",
			name: "Test Concept",
			normalizedName: "test concept",
			source: ConceptSource.AiExtracted,
		};
		const result = await resolver.resolve(conceptWithoutEmbedding);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("EMBEDDING_FAILED");
		}
	});

	test("handles LLM arbitration errors", async () => {
		const ambiguousCandidate = {
			id: "existing",
			payload: {
				pointType: "concept",
				text: "ML Systems",
				concepts: ["existing"],
			},
			score: 0.6,
		};

		const deps = createMockDeps({
			vectorStore: {
				search: mock(async () => ok([ambiguousCandidate])),
			} as any,
			llmClient: {
				generateJSON: mock(async () =>
					err({
						code: "LLM_ERROR",
						message: "Model unavailable",
					}),
				),
			} as any,
		});

		const resolver = createConceptResolver(deps);
		const result = await resolver.resolve(createTestConcept());

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("AI_ARBITRATION_FAILED");
		}
	});
});

// =============================================================================
// Configuration Tests
// =============================================================================

describe("Configuration", () => {
	test("respects custom thresholds", async () => {
		// With very low auto-merge threshold, should auto-merge more aggressively
		const candidate = {
			id: "existing",
			payload: {
				pointType: "concept",
				text: "ML",
				concepts: ["existing"],
			},
			score: 0.5,
		};

		const deps = createMockDeps({
			vectorStore: {
				search: mock(async () => ok([candidate])),
			} as any,
		});

		const resolver = createConceptResolver(deps, {
			thresholds: {
				autoMerge: 0.4, // Very low threshold
				definitelyDifferent: 0.2,
				humanReviewMin: 0.3,
			},
		});

		const result = await resolver.resolve(createTestConcept());

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.action).toBe("merged");
			expect(result.value.resolvedBy).toBe("threshold");
		}
	});

	test("uses default thresholds when not specified", () => {
		// Verify defaults are applied (via tryQuickDecision behavior)
		const candidates = createTestCandidates(1, DEFAULT_THRESHOLDS.autoMerge + 0.01);
		const decision = tryQuickDecision(
			candidates,
			DEFAULT_THRESHOLDS.autoMerge,
			DEFAULT_THRESHOLDS.definitelyDifferent,
		);

		// AIArbitrationDecision uses "merge" not "merged"
		expect(decision?.action).toBe("merge");
	});
});

// =============================================================================
// Cross-Modal ConceptInput Tests
// =============================================================================

describe("Cross-Modal ConceptInput", () => {
	test("accepts sourceModality on ConceptInput", () => {
		const concept = createTestConcept({
			sourceModality: "audio",
			speakerAttribution: "Alice",
		});

		expect(concept.sourceModality).toBe("audio");
		expect(concept.speakerAttribution).toBe("Alice");
	});

	test("sourceModality is optional for backwards compatibility", () => {
		const concept = createTestConcept();

		expect(concept.sourceModality).toBeUndefined();
		expect(concept.speakerAttribution).toBeUndefined();
	});

	test("resolves concepts from different modalities using same pipeline", async () => {
		const deps = createMockDeps();
		const resolver = createConceptResolver(deps);

		// A concept from an audio source
		const audioConcept = createTestConcept({
			id: "concept_audio_ml",
			name: "Machine Learning",
			sourceModality: "audio",
			speakerAttribution: "Dr. Smith",
		});

		const result = await resolver.resolve(audioConcept);

		expect(result.ok).toBe(true);
		if (result.ok) {
			// Should be created since no candidates found (mock returns empty)
			expect(result.value.action).toBe("created");
			expect(result.value.conceptId).toBe("concept_audio_ml");
		}
	});

	test("merges concepts across modalities when similarity is high", async () => {
		const highScoreCandidate = {
			id: "text_concept_ml",
			payload: {
				pointType: "concept",
				text: "Machine Learning",
				concepts: ["text_concept_ml"],
			},
			score: 0.95,
		};

		const deps = createMockDeps({
			vectorStore: {
				search: mock(async () => ok([highScoreCandidate])),
			} as any,
		});

		const resolver = createConceptResolver(deps);

		// A concept from a podcast mentioning ML should merge with existing text-sourced ML
		const audioConcept = createTestConcept({
			id: "audio_concept_ml",
			name: "Machine Learning",
			sourceModality: "audio",
			speakerAttribution: "Host",
		});

		const result = await resolver.resolve(audioConcept);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.action).toBe("merged");
			expect(result.value.mergedIntoId).toBe("text_concept_ml");
		}
	});
});
