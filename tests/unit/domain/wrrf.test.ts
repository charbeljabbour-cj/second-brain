/**
 * Unit tests for the WRRF (Weighted Reciprocal Rank Fusion) service.
 */

import { describe, expect, test } from "bun:test";
import {
	DEFAULT_K,
	type ModalityResults,
	type ModalityWeights,
	type NamedVectorType,
	WEIGHT_PRESETS,
	getActiveVectors,
	getWeightPreset,
	wrrf,
} from "@my-second-brain/domain/services/wrrf";

const textDense = "text_dense" as const;
const imageDense = "image_dense" as const;
const audioText = "audio_text" as const;
const videoScene = "video_scene_voyage_mm35" as const;

// =============================================================================
// Test Helpers
// =============================================================================

function makeItem(id: string, score: number, text?: string) {
	return {
		id,
		score,
		text: text ?? `text for ${id}`,
		payload: {
			pointType: "raw_chunk",
			documentId: `doc-${id}`,
		},
	};
}

function makeModalityResults(
	vectorName: NamedVectorType,
	items: Array<{ id: string; score: number; text?: string }>,
): ModalityResults {
	return {
		vectorName,
		items: items.map((i) => makeItem(i.id, i.score, i.text)),
	};
}

// =============================================================================
// Tests
// =============================================================================

describe("WRRF Fusion", () => {
	describe("wrrf", () => {
		test("returns empty array for empty input", () => {
			const result = wrrf([], { [textDense]: 1.0 });
			expect(result).toEqual([]);
		});

		test("returns empty array when all weights are zero", () => {
			const results = [
				makeModalityResults("text_dense", [
					{ id: "a", score: 0.9 },
					{ id: "b", score: 0.8 },
				]),
			];
			const result = wrrf(results, { [textDense]: 0 });
			expect(result).toEqual([]);
		});

		test("calculates correct WRRF score for single modality", () => {
			const results = [
				makeModalityResults("text_dense", [
					{ id: "a", score: 0.9 },
					{ id: "b", score: 0.8 },
					{ id: "c", score: 0.7 },
				]),
			];
			const weights: ModalityWeights = { [textDense]: 1.0 };
			const fused = wrrf(results, weights, DEFAULT_K);

			// Rank 1: 1.0 / (60 + 1) = 0.016393...
			// Rank 2: 1.0 / (60 + 2) = 0.016129...
			// Rank 3: 1.0 / (60 + 3) = 0.015873...
			expect(fused).toHaveLength(3);
			expect(fused[0]?.id).toBe("a");
			expect(fused[0]?.score).toBeCloseTo(1.0 / (DEFAULT_K + 1), 10);
			expect(fused[1]?.id).toBe("b");
			expect(fused[1]?.score).toBeCloseTo(1.0 / (DEFAULT_K + 2), 10);
			expect(fused[2]?.id).toBe("c");
			expect(fused[2]?.score).toBeCloseTo(1.0 / (DEFAULT_K + 3), 10);
		});

		test("fuses overlapping documents from multiple modalities", () => {
			const results = [
				makeModalityResults("text_dense", [
					{ id: "a", score: 0.9 },
					{ id: "b", score: 0.8 },
				]),
				makeModalityResults("image_dense", [
					{ id: "b", score: 0.95 }, // b is rank 1 in image
					{ id: "c", score: 0.7 },
				]),
			];
			const weights: ModalityWeights = { [textDense]: 1.0, [imageDense]: 0.5 };
			const fused = wrrf(results, weights, DEFAULT_K);

			// "b" appears in both: text_dense rank 2 + image_dense rank 1
			// b_score = 1.0/(60+2) + 0.5/(60+1) = 0.016129... + 0.008196... = 0.024326...
			// "a" only in text_dense rank 1: 1.0/(60+1) = 0.016393...
			// "c" only in image_dense rank 2: 0.5/(60+2) = 0.008064...
			expect(fused).toHaveLength(3);

			// b should be ranked highest (appears in both)
			expect(fused[0]?.id).toBe("b");
			const expectedBScore = 1.0 / (DEFAULT_K + 2) + 0.5 / (DEFAULT_K + 1);
			expect(fused[0]?.score).toBeCloseTo(expectedBScore, 10);

			// a should be second
			expect(fused[1]?.id).toBe("a");
			expect(fused[1]?.score).toBeCloseTo(1.0 / (DEFAULT_K + 1), 10);

			// c should be last
			expect(fused[2]?.id).toBe("c");
			expect(fused[2]?.score).toBeCloseTo(0.5 / (DEFAULT_K + 2), 10);
		});

		test("contributions track which modalities contributed", () => {
			const results = [
				makeModalityResults("text_dense", [
					{ id: "a", score: 0.9 },
					{ id: "b", score: 0.8 },
				]),
				makeModalityResults("audio_text", [{ id: "a", score: 0.85 }]),
			];
			const weights: ModalityWeights = { [textDense]: 1.0, [audioText]: 0.7 };
			const fused = wrrf(results, weights, DEFAULT_K);

			// "a" should have contributions from both
			const docA = fused.find((r) => r.id === "a");
			expect(docA).toBeDefined();
			expect(docA?.contributions).toHaveLength(2);
			expect(docA?.contributions.map((c) => c.vectorName).sort()).toEqual([
				"audio_text",
				"text_dense",
			]);

			// "b" should have contribution from text_dense only
			const docB = fused.find((r) => r.id === "b");
			expect(docB).toBeDefined();
			expect(docB?.contributions).toHaveLength(1);
			expect(docB?.contributions[0]?.vectorName).toBe("text_dense");
		});

		test("uses payload from highest-weighted modality", () => {
			const results: ModalityResults[] = [
				{
					vectorName: "text_dense",
					items: [
						{
							id: "a",
							score: 0.9,
							text: "text version",
							payload: { pointType: "raw_chunk", documentId: "doc1", source: "text" },
						},
					],
				},
				{
					vectorName: "image_dense",
					items: [
						{
							id: "a",
							score: 0.85,
							text: "image description",
							payload: { pointType: "raw_chunk", documentId: "doc1", source: "image" },
						},
					],
				},
			];

			// text_dense has higher weight -> its payload should be used
			const fused = wrrf(results, { [textDense]: 1.0, [imageDense]: 0.5 }, DEFAULT_K);
			expect(fused[0]?.text).toBe("text version");
			expect(fused[0]?.payload["source"]).toBe("text");

			// Swap: image_dense has higher weight -> its payload should be used
			const fused2 = wrrf(results, { [textDense]: 0.3, [imageDense]: 1.0 }, DEFAULT_K);
			expect(fused2[0]?.text).toBe("image description");
			expect(fused2[0]?.payload["source"]).toBe("image");
		});

		test("custom k value changes scores", () => {
			const results = [makeModalityResults("text_dense", [{ id: "a", score: 0.9 }])];
			const weights: ModalityWeights = { [textDense]: 1.0 };

			const fusedK10 = wrrf(results, weights, 10);
			const fusedK60 = wrrf(results, weights, 60);
			const fusedK100 = wrrf(results, weights, 100);

			// Lower k gives higher scores
			expect(fusedK10[0]?.score).toBeGreaterThan(fusedK60[0]?.score);
			expect(fusedK60[0]?.score).toBeGreaterThan(fusedK100[0]?.score);

			// Verify exact values
			expect(fusedK10[0]?.score).toBeCloseTo(1.0 / (10 + 1), 10);
			expect(fusedK100[0]?.score).toBeCloseTo(1.0 / (100 + 1), 10);
		});

		test("skips modalities not present in weights", () => {
			const results = [
				makeModalityResults("text_dense", [{ id: "a", score: 0.9 }]),
				makeModalityResults("video_scene_voyage_mm35", [{ id: "b", score: 0.8 }]),
			];
			// Only text_dense weight provided, video_scene_voyage_mm35 has no weight -> excluded
			const fused = wrrf(results, { [textDense]: 1.0 }, DEFAULT_K);
			expect(fused).toHaveLength(1);
			expect(fused[0]?.id).toBe("a");
		});

		test("handles large result sets correctly", () => {
			const items = Array.from({ length: 100 }, (_, i) => ({
				id: `doc-${i}`,
				score: 1 - i * 0.01,
			}));
			const results = [makeModalityResults("text_dense", items)];
			const fused = wrrf(results, { [textDense]: 1.0 }, DEFAULT_K);

			expect(fused).toHaveLength(100);
			// First result should have highest score
			expect(fused[0]?.id).toBe("doc-0");
			// Last result should have lowest score
			expect(fused[99]?.id).toBe("doc-99");
		});

		test("handles deduplication when same doc appears in many modalities", () => {
			const results = [
				makeModalityResults("text_dense", [{ id: "shared", score: 0.9 }]),
				makeModalityResults("image_dense", [{ id: "shared", score: 0.85 }]),
				makeModalityResults("audio_text", [{ id: "shared", score: 0.8 }]),
				makeModalityResults("video_scene_voyage_mm35", [{ id: "shared", score: 0.7 }]),
			];
			const weights: ModalityWeights = {
				[textDense]: 1.0,
				[imageDense]: 0.5,
				[audioText]: 0.7,
				[videoScene]: 0.3,
			};
			const fused = wrrf(results, weights, DEFAULT_K);

			expect(fused).toHaveLength(1);
			expect(fused[0]?.contributions).toHaveLength(4);

			// Verify total score
			const expectedScore =
				1.0 / (DEFAULT_K + 1) +
				0.5 / (DEFAULT_K + 1) +
				0.7 / (DEFAULT_K + 1) +
				0.3 / (DEFAULT_K + 1);
			expect(fused[0]?.score).toBeCloseTo(expectedScore, 10);
		});
	});

	describe("getActiveVectors", () => {
		test("returns only vectors with positive weights", () => {
			const weights: ModalityWeights = {
				[textDense]: 1.0,
				sparse: 0.0,
				[imageDense]: 0.5,
				[audioText]: 0,
				[videoScene]: 0.3,
			};
			const active = getActiveVectors(weights);
			expect(active).toContain("text_dense");
			expect(active).toContain("image_dense");
			expect(active).toContain("video_scene_voyage_mm35");
			expect(active).not.toContain("sparse");
			expect(active).not.toContain("audio_text");
		});

		test("returns empty array for all-zero weights", () => {
			const active = getActiveVectors({
				[textDense]: 0,
				[imageDense]: 0,
			});
			expect(active).toHaveLength(0);
		});

		test("returns empty array for empty weights", () => {
			const active = getActiveVectors({});
			expect(active).toHaveLength(0);
		});
	});

	describe("getWeightPreset", () => {
		test("returns correct preset for 'general' query type", () => {
			const weights = getWeightPreset("general");
			expect(weights.text_dense).toBe(1.0);
			expect(weights.sparse).toBe(0.8);
			expect(weights.image_dense).toBe(0.3);
			expect(weights.audio_text).toBe(0.5);
			expect(weights.video_scene_voyage_mm35).toBe(0.3);
		});

		test("returns correct preset for 'visual' query type", () => {
			const weights = getWeightPreset("visual");
			expect(weights.image_dense).toBe(0.5);
			expect(weights.text_dense).toBe(0.3);
		});

		test("returns correct preset for 'audio' query type", () => {
			const weights = getWeightPreset("audio");
			expect(weights.audio_text).toBe(1.0);
			expect(weights.image_dense).toBe(0.0);
		});

		test("returns correct preset for 'video' query type", () => {
			const weights = getWeightPreset("video");
			expect(weights.video_scene_voyage_mm35).toBe(1.0);
		});

		test("returns correct preset for 'document' query type", () => {
			const weights = getWeightPreset("document");
			expect(weights.text_dense).toBe(0.5);
			expect(weights.video_scene_voyage_mm35).toBe(0.0);
		});

		test("returns a copy (not a reference to the original)", () => {
			const weights1 = getWeightPreset("general");
			const weights2 = getWeightPreset("general");
			expect(weights1).toEqual(weights2);
			expect(weights1).not.toBe(weights2);
		});
	});

	describe("WEIGHT_PRESETS", () => {
		test("all presets have weights for all five named vectors", () => {
			const vectorNames: NamedVectorType[] = [
				"text_dense",
				"sparse",
				"image_dense",
				"audio_text",
				"video_scene_voyage_mm35",
			];
			for (const [, preset] of Object.entries(WEIGHT_PRESETS)) {
				for (const vectorName of vectorNames) {
					expect(typeof preset[vectorName]).toBe("number");
				}
			}
		});

		test("all weights are between 0 and 1", () => {
			for (const [, preset] of Object.entries(WEIGHT_PRESETS)) {
				for (const [, weight] of Object.entries(preset)) {
					expect(weight).toBeGreaterThanOrEqual(0);
					expect(weight).toBeLessThanOrEqual(1);
				}
			}
		});

		test("each preset has at least one non-zero weight", () => {
			for (const [, preset] of Object.entries(WEIGHT_PRESETS)) {
				const maxWeight = Math.max(...Object.values(preset));
				expect(maxWeight).toBeGreaterThan(0);
			}
		});
	});
});
