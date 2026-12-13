/**
 * Unit tests for the concept canonicalization service.
 */

import { describe, expect, test } from "bun:test";
import {
	AUTO_MERGE_THRESHOLD,
	type Concept,
	type ConceptProvenance,
	DEFINITELY_DIFFERENT_THRESHOLD,
	MAX_ALIASES,
	computeAliasOverlap,
	computeConceptSimilarity,
	computeCosineSimilarity,
	computeStringSimilarity,
	conceptId,
	createConcept,
	findMatchCandidates,
	getMergeDecision,
	mergeConcepts,
	processCanonalization,
	validateConcept,
} from "@my-second-brain/domain";
import { isErr, isOk } from "@my-second-brain/shared";

describe("Concept Canonicalization Service", () => {
	// Helper to create test concepts
	const createTestProvenance = (overrides?: Partial<ConceptProvenance>): ConceptProvenance => ({
		source: "ai_extracted",
		modelId: "gpt-4",
		confidence: 0.9,
		method: "ner",
		sourcePointIds: [],
		mergedFromIds: [],
		userId: undefined,
		timestamp: new Date(),
		...overrides,
	});

	const createTestConcept = (id: string, name: string, overrides?: Partial<Concept>): Concept => {
		const concept = createConcept({
			id: conceptId(id),
			name,
			provenance: createTestProvenance(),
		});
		return { ...concept, ...overrides };
	};

	describe("computeStringSimilarity", () => {
		test("should return 1.0 for identical strings", () => {
			expect(computeStringSimilarity("hello", "hello")).toBe(1.0);
		});

		test("should return 1.0 for case-insensitive match", () => {
			expect(computeStringSimilarity("Hello", "hello")).toBe(1.0);
		});

		test("should return 0.0 for completely different strings", () => {
			const similarity = computeStringSimilarity("abc", "xyz");
			expect(similarity).toBe(0.0);
		});

		test("should return high similarity for similar strings", () => {
			const similarity = computeStringSimilarity("machine learning", "machine learnng");
			expect(similarity).toBeGreaterThan(0.8);
		});

		test("should handle empty strings", () => {
			expect(computeStringSimilarity("", "")).toBe(1.0);
			expect(computeStringSimilarity("test", "")).toBe(0.0);
			expect(computeStringSimilarity("", "test")).toBe(0.0);
		});
	});

	describe("computeCosineSimilarity", () => {
		test("should return 1.0 for identical vectors", () => {
			const vector = [1, 2, 3, 4, 5];
			expect(computeCosineSimilarity(vector, vector)).toBeCloseTo(1.0);
		});

		test("should return -1.0 for opposite vectors", () => {
			const v1 = [1, 0, 0];
			const v2 = [-1, 0, 0];
			expect(computeCosineSimilarity(v1, v2)).toBeCloseTo(-1.0);
		});

		test("should return 0.0 for orthogonal vectors", () => {
			const v1 = [1, 0];
			const v2 = [0, 1];
			expect(computeCosineSimilarity(v1, v2)).toBeCloseTo(0.0);
		});

		test("should return 0.0 for different length vectors", () => {
			const v1 = [1, 2, 3];
			const v2 = [1, 2];
			expect(computeCosineSimilarity(v1, v2)).toBe(0.0);
		});

		test("should handle empty vectors", () => {
			expect(computeCosineSimilarity([], [])).toBe(0.0);
		});
	});

	describe("computeAliasOverlap", () => {
		test("should return 1.0 for identical aliases", () => {
			const aliases = ["AI", "Machine Learning"];
			expect(computeAliasOverlap(aliases, aliases)).toBe(1.0);
		});

		test("should return 0.0 for no overlap", () => {
			const a1 = ["AI", "ML"];
			const a2 = ["Computer Vision", "NLP"];
			expect(computeAliasOverlap(a1, a2)).toBe(0.0);
		});

		test("should compute partial overlap", () => {
			const a1 = ["AI", "ML", "Deep Learning"];
			const a2 = ["AI", "Machine Learning"];
			const overlap = computeAliasOverlap(a1, a2);
			expect(overlap).toBeGreaterThan(0);
			expect(overlap).toBeLessThan(1);
		});

		test("should handle empty arrays", () => {
			expect(computeAliasOverlap([], [])).toBe(0.0);
			expect(computeAliasOverlap(["test"], [])).toBe(0.0);
		});

		test("should be case-insensitive", () => {
			const a1 = ["AI", "ml"];
			const a2 = ["ai", "ML"];
			expect(computeAliasOverlap(a1, a2)).toBe(1.0);
		});
	});

	describe("computeConceptSimilarity", () => {
		test("should return high similarity for similar concepts", () => {
			const c1 = createTestConcept("1", "Machine Learning");
			const c2 = createTestConcept("2", "machine learning");

			const similarity = computeConceptSimilarity(c1, c2);
			expect(similarity).toBeGreaterThan(0.5);
		});

		test("should return low similarity for different concepts", () => {
			const c1 = createTestConcept("1", "Machine Learning");
			const c2 = createTestConcept("2", "Cooking Recipes");

			const similarity = computeConceptSimilarity(c1, c2);
			expect(similarity).toBeLessThan(0.5);
		});

		test("should consider type match", () => {
			const c1 = createTestConcept("1", "Python", { type: "programming_language" });
			const c2 = createTestConcept("2", "Python", { type: "programming_language" });
			const c3 = createTestConcept("3", "Python", { type: "snake" });

			const sameType = computeConceptSimilarity(c1, c2);
			const diffType = computeConceptSimilarity(c1, c3);

			expect(sameType).toBeGreaterThan(diffType);
		});

		test("should consider embedding similarity when available", () => {
			const embedding1 = {
				vector: [1, 0, 0, 0],
				modelId: "test",
				generatedAt: new Date(),
			};
			const embedding2 = {
				vector: [0.9, 0.1, 0, 0],
				modelId: "test",
				generatedAt: new Date(),
			};
			const embedding3 = {
				vector: [0, 1, 0, 0],
				modelId: "test",
				generatedAt: new Date(),
			};

			const c1 = createTestConcept("1", "Test", { embedding: embedding1 });
			const c2 = createTestConcept("2", "Test", { embedding: embedding2 });
			const c3 = createTestConcept("3", "Test", { embedding: embedding3 });

			const similar = computeConceptSimilarity(c1, c2);
			const different = computeConceptSimilarity(c1, c3);

			expect(similar).toBeGreaterThan(different);
		});
	});

	describe("findMatchCandidates", () => {
		test("should find similar concepts", () => {
			const newConcept = createTestConcept("new", "Machine Learning");
			const existing = [
				createTestConcept("1", "ML"),
				createTestConcept("2", "machine learning"),
				createTestConcept("3", "Cooking"),
			];

			const candidates = findMatchCandidates(newConcept, existing);

			expect(candidates.length).toBeGreaterThan(0);
			// Machine learning should be top match
			expect(candidates[0]?.concept.name.toLowerCase()).toBe("machine learning");
		});

		test("should not include self in matches", () => {
			const concept = createTestConcept("1", "Test");
			const existing = [concept];

			const candidates = findMatchCandidates(concept, existing);

			expect(candidates).toHaveLength(0);
		});

		test("should filter out very dissimilar concepts", () => {
			const newConcept = createTestConcept("new", "Machine Learning");
			const existing = [
				createTestConcept("1", "Completely Different Topic"),
				createTestConcept("2", "Another Random Subject"),
			];

			const candidates = findMatchCandidates(newConcept, existing);

			// Low similarity should be filtered
			for (const candidate of candidates) {
				expect(candidate.similarityScore).toBeGreaterThanOrEqual(DEFINITELY_DIFFERENT_THRESHOLD);
			}
		});

		test("should respect limit", () => {
			const newConcept = createTestConcept("new", "Test");
			const existing = Array.from({ length: 50 }, (_, i) => createTestConcept(`${i}`, `Test ${i}`));

			const candidates = findMatchCandidates(newConcept, existing, 10);

			expect(candidates.length).toBeLessThanOrEqual(10);
		});

		test("should sort by similarity descending", () => {
			const newConcept = createTestConcept("new", "Machine Learning");
			const existing = [
				createTestConcept("1", "Deep Learning"),
				createTestConcept("2", "Machine Learning Algorithms"),
				createTestConcept("3", "Machine Learning"),
			];

			const candidates = findMatchCandidates(newConcept, existing);

			for (let i = 1; i < candidates.length; i++) {
				const prev = candidates[i - 1];
				const curr = candidates[i];
				if (prev !== undefined && curr !== undefined) {
					expect(prev.similarityScore).toBeGreaterThanOrEqual(curr.similarityScore);
				}
			}
		});
	});

	describe("getMergeDecision", () => {
		test("should auto-merge for high similarity", () => {
			expect(getMergeDecision(AUTO_MERGE_THRESHOLD)).toBe("auto_merge");
			expect(getMergeDecision(0.9)).toBe("auto_merge");
		});

		test("should require review for moderate similarity", () => {
			expect(getMergeDecision(0.6)).toBe("human_review");
		});

		test("should keep separate for low similarity", () => {
			expect(getMergeDecision(0.3)).toBe("keep_separate");
			expect(getMergeDecision(DEFINITELY_DIFFERENT_THRESHOLD)).toBe("keep_separate");
		});
	});

	describe("mergeConcepts", () => {
		test("should merge concepts successfully", () => {
			const target = createTestConcept("target", "Machine Learning", {
				mentionCount: 5,
			});
			const source = createTestConcept("source", "ML", {
				aliases: ["Artificial Learning"],
				mentionCount: 3,
			});

			const result = mergeConcepts(target, source);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.id).toBe(target.id);
				expect(result.value.name).toBe("Machine Learning");
				expect(result.value.aliases).toContain("ML");
				expect(result.value.mentionCount).toBe(8);
			}
		});

		test("should not add duplicate aliases", () => {
			const target = createTestConcept("target", "ML", {
				aliases: ["Machine Learning"],
			});
			const source = createTestConcept("source", "machine learning");

			const result = mergeConcepts(target, source);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				// Should not add "machine learning" since it's normalized-equal to existing alias
				expect(result.value.aliases).toHaveLength(1);
			}
		});

		test("should prevent self-merge", () => {
			const concept = createTestConcept("1", "Test");

			const result = mergeConcepts(concept, concept);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("MERGE_CONFLICT");
			}
		});

		test("should prevent cyclic merge", () => {
			const target = createTestConcept("target", "A", {
				provenance: createTestProvenance({ mergedFromIds: [] }),
			});
			const source = createTestConcept("source", "B", {
				provenance: createTestProvenance({ mergedFromIds: [conceptId("target")] }),
			});

			const result = mergeConcepts(target, source);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("CYCLIC_MERGE");
			}
		});

		test("should track merged IDs", () => {
			const target = createTestConcept("target", "A");
			const source = createTestConcept("source", "B");

			const result = mergeConcepts(target, source);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.provenance.mergedFromIds).toContain(source.id);
			}
		});

		test("should use source description if target lacks one", () => {
			const target = createTestConcept("target", "A");
			const source = createTestConcept("source", "B", {
				description: "Source description",
			});

			const result = mergeConcepts(target, source);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.description).toBe("Source description");
			}
		});
	});

	describe("processCanonalization", () => {
		test("should create new concept when no candidates", () => {
			const newConcept = createTestConcept("new", "Unique Concept");

			const result = processCanonalization(newConcept, []);

			expect(result.action).toBe("created");
			expect(result.concept.isCanonical).toBe(true);
			expect(result.confidence).toBe(1.0);
		});

		test("should auto-merge with high confidence AI decision", () => {
			const newConcept = createTestConcept("new", "ML");
			const existing = createTestConcept("existing", "Machine Learning");

			const result = processCanonalization(
				newConcept,
				[{ concept: existing, similarityScore: 0.8, matchReasons: ["name_similarity"] }],
				{ chosenId: existing.id, confidence: 0.9, rationale: "Same concept" },
			);

			expect(result.action).toBe("merged");
			expect(result.confidence).toBe(0.9);
		});

		test("should require review for low confidence AI decision", () => {
			const newConcept = createTestConcept("new", "ML");
			const existing = createTestConcept("existing", "Machine Learning");

			const result = processCanonalization(
				newConcept,
				[{ concept: existing, similarityScore: 0.6, matchReasons: [] }],
				{ chosenId: existing.id, confidence: 0.5, rationale: "Uncertain" },
			);

			expect(result.action).toBe("pending_review");
		});

		test("should auto-merge based on similarity when no AI decision", () => {
			const newConcept = createTestConcept("new", "machine learning");
			const existing = createTestConcept("existing", "Machine Learning");

			const result = processCanonalization(newConcept, [
				{ concept: existing, similarityScore: 0.95, matchReasons: ["name_similarity: 0.95"] },
			]);

			expect(result.action).toBe("merged");
		});

		test("should create new when best match has low similarity", () => {
			const newConcept = createTestConcept("new", "Unique Topic");
			const existing = createTestConcept("existing", "Different Subject");

			const result = processCanonalization(newConcept, [
				{ concept: existing, similarityScore: 0.2, matchReasons: [] },
			]);

			expect(result.action).toBe("created");
		});
	});

	describe("validateConcept", () => {
		test("should pass for valid concept", () => {
			const concept = createTestConcept("1", "Valid Concept");

			const result = validateConcept(concept);

			expect(isOk(result)).toBe(true);
		});

		test("should fail for empty name", () => {
			const concept = createTestConcept("1", "");

			const result = validateConcept(concept);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("INVALID_CONCEPT");
			}
		});

		test("should fail for name too long", () => {
			const concept = createTestConcept("1", "a".repeat(501));

			const result = validateConcept(concept);

			expect(isErr(result)).toBe(true);
		});

		test("should fail for too many aliases", () => {
			const aliases = Array.from({ length: MAX_ALIASES + 1 }, (_, i) => `alias_${i}`);
			const concept = createTestConcept("1", "Test", { aliases });

			const result = validateConcept(concept);

			expect(isErr(result)).toBe(true);
		});

		test("should fail for invalid confidence", () => {
			const concept = createTestConcept("1", "Test", {
				provenance: createTestProvenance({ confidence: 1.5 }),
			});

			const result = validateConcept(concept);

			expect(isErr(result)).toBe(true);
		});
	});

	describe("Constants", () => {
		test("should have reasonable thresholds", () => {
			expect(AUTO_MERGE_THRESHOLD).toBe(0.75);
			expect(DEFINITELY_DIFFERENT_THRESHOLD).toBe(0.3);
			expect(MAX_ALIASES).toBe(50);
		});
	});
});
