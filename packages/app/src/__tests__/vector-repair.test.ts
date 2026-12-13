import { describe, expect, test } from "bun:test";
import { PointType } from "@my-second-brain/domain";
import { ok } from "@my-second-brain/shared";
import type {
	NamedVectorPoint,
	VectorScrollOptions,
	VectorSearchResult,
} from "../ports/vector-store.ts";
import { type VectorRepairDeps, repairVectorIndex } from "../use-cases/vector-repair.ts";

const createdAt = new Date("2026-01-01T00:00:00.000Z");
const textDenseVectorName = "text_dense";
const imageDenseVectorName = "image_dense";

describe("repairVectorIndex", () => {
	test("dry-runs missing sparse vector repairs without writing", async () => {
		const { vectorStore, upserted } = createVectorStore([
			createPoint({
				text: "Taste is valuable because it is impossible to copy.",
				vector: { [textDenseVectorName]: [0.1, 0.2, 0.3] },
			}),
		]);

		const result = await repairVectorIndex({ dryRun: true }, { vectorStore });

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.error.message);

		expect(result.value.scanned).toBe(1);
		expect(result.value.eligible).toBe(1);
		expect(result.value.wouldRepair).toBe(1);
		expect(result.value.repaired).toBe(0);
		expect(result.value.repairCounts.sparse).toBe(1);
		expect(result.value.repairCounts.payload_text).toBe(0);
		expect(upserted).toHaveLength(0);
	});

	test("applies missing sparse vector repairs while preserving existing dense vectors", async () => {
		const dense = [0.1, 0.2, 0.3];
		const { vectorStore, upserted } = createVectorStore([
			createPoint({
				text: "Hybrid search needs sparse keyword evidence as well as dense semantics.",
				vector: { [textDenseVectorName]: dense },
			}),
		]);

		const result = await repairVectorIndex({ dryRun: false }, { vectorStore });

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.error.message);

		expect(result.value.repaired).toBe(1);
		expect(result.value.wouldRepair).toBe(0);
		expect(upserted).toHaveLength(1);
		expect(upserted[0]?.vectors).toEqual({ [textDenseVectorName]: dense });
		expect(upserted[0]?.sparseVector?.indices.length).toBeGreaterThan(0);
		expect(upserted[0]?.sparseVector?.values.length).toBe(
			upserted[0]?.sparseVector?.indices.length,
		);
		expect(upserted[0]?.payload["text"]).toBe(
			"Hybrid search needs sparse keyword evidence as well as dense semantics.",
		);
	});

	test("repairs missing payload text from metadata before generating sparse vectors", async () => {
		const { vectorStore, upserted } = createVectorStore([
			createPoint({
				text: "",
				vector: { [textDenseVectorName]: [0.4, 0.5, 0.6] },
				payload: {
					pointType: PointType.Figure,
					metadata: {
						description: "Diagram of the ingestion repair path.",
						nearbyText: "Qdrant points can be backfilled without re-embedding.",
					},
				},
			}),
		]);

		const result = await repairVectorIndex({ dryRun: false }, { vectorStore });

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.error.message);

		expect(result.value.repairCounts.payload_text).toBe(1);
		expect(result.value.repairCounts.sparse).toBe(1);
		expect(upserted[0]?.payload["text"]).toBe(
			"Diagram of the ingestion repair path.\n\nQdrant points can be backfilled without re-embedding.",
		);
		expect(upserted[0]?.sparseVector?.indices.length).toBeGreaterThan(0);
	});

	test("skips points that are already complete, non-text, missing vectors, or missing text", async () => {
		const { vectorStore, upserted } = createVectorStore([
			createPoint({
				id: "complete",
				text: "Already has sparse.",
				vector: {
					[textDenseVectorName]: [0.1],
					sparse: { indices: [123], values: [1.2] },
				},
			}),
			createPoint({
				id: "visual",
				text: "Visual-only vectors should not receive sparse text repairs.",
				vector: { [imageDenseVectorName]: [0.2] },
			}),
			createPoint({
				id: "missing-vector",
				text: "No vector snapshot was returned.",
				vector: undefined,
			}),
			createPoint({
				id: "missing-text",
				text: "",
				vector: { [textDenseVectorName]: [0.3] },
			}),
		]);

		const result = await repairVectorIndex({ dryRun: true }, { vectorStore });

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.error.message);

		expect(result.value.scanned).toBe(4);
		expect(result.value.eligible).toBe(0);
		expect(result.value.skipped).toBe(4);
		expect(result.value.skipReasons.already_complete).toBe(1);
		expect(result.value.skipReasons.non_text_vector).toBe(1);
		expect(result.value.skipReasons.missing_vector).toBe(1);
		expect(result.value.skipReasons.missing_text).toBe(1);
		expect(upserted).toHaveLength(0);
	});

	test("fails apply mode clearly when named-vector upserts are unavailable", async () => {
		const vectorStore: VectorRepairDeps["vectorStore"] = {
			scroll: async () => ok({ points: [], nextOffset: null }),
		};

		const result = await repairVectorIndex({ dryRun: false }, { vectorStore });

		expect(result.ok).toBe(false);
		if (result.ok) throw new Error("Expected repair to fail");
		expect(result.error.code).toBe("VECTOR_STORE_ERROR");
		expect(result.error.message).toContain("named-vector upserts");
	});

	test("passes scoped filters to the vector store", async () => {
		const { vectorStore, scrollCalls } = createVectorStore([]);

		const result = await repairVectorIndex(
			{
				dryRun: true,
				pointTypes: [PointType.Highlight],
				documentIds: ["doc-1"],
			},
			{ vectorStore },
		);

		expect(result.ok).toBe(true);
		expect(scrollCalls[0]?.filter).toEqual({
			pointType: [PointType.Highlight],
			documentId: ["doc-1"],
		});
	});
});

function createVectorStore(points: readonly VectorSearchResult[]): {
	vectorStore: VectorRepairDeps["vectorStore"];
	upserted: NamedVectorPoint[];
	scrollCalls: VectorScrollOptions[];
} {
	const upserted: NamedVectorPoint[] = [];
	const scrollCalls: VectorScrollOptions[] = [];

	return {
		upserted,
		scrollCalls,
		vectorStore: {
			scroll: async (options) => {
				scrollCalls.push(options ?? {});
				return ok({ points, nextOffset: null });
			},
			upsertNamedVectors: async (pointsToUpsert) => {
				upserted.push(...pointsToUpsert);
				return ok(undefined);
			},
		},
	};
}

function createPoint(input: {
	readonly id?: string;
	readonly text: string;
	readonly vector?: VectorSearchResult["vector"];
	readonly payload?: Partial<VectorSearchResult["payload"]>;
}): VectorSearchResult {
	return {
		id: input.id ?? "point-1",
		score: 1,
		...(input.vector !== undefined && { vector: input.vector }),
		payload: {
			pointType: PointType.Highlight,
			documentId: "doc-1",
			text: input.text,
			createdAt,
			...input.payload,
		},
	};
}
