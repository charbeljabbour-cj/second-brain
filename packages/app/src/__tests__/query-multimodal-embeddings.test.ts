import { describe, expect, mock, test } from "bun:test";
import type { NamedVectorType } from "@my-second-brain/domain";
import { err, ok } from "@my-second-brain/shared/result";
import { search } from "../use-cases/query.ts";

const textVector = [1, 1, 1];
const imageVector = [2, 2, 2, 2];
const videoVector = [3, 3];

function createResult(vectorName: NamedVectorType) {
	return {
		id: `${vectorName}-result`,
		score: 0.9,
		payload: {
			pointType: "raw_chunk" as const,
			documentId: `${vectorName}-document`,
			text: `${vectorName} result`,
			createdAt: new Date("2026-08-15T00:00:00.000Z"),
		},
	};
}

describe("multimodal query embeddings", () => {
	test("embeds each named vector query in the model space used to index it", async () => {
		const searchedVectors = new Map<NamedVectorType, readonly number[]>();
		const textQueryEmbedder = {
			embedQuery: mock(async () =>
				ok({ vector: textVector, model: "voyage-4-large", dimensions: textVector.length }),
			),
			getDefaultDimensions: () => textVector.length,
			getModel: () => "voyage-4-large",
		};
		const imageQueryEmbedder = {
			embedQuery: mock(async () =>
				ok({ vector: imageVector, model: "embed-v4.0", dimensions: imageVector.length }),
			),
			getDefaultDimensions: () => imageVector.length,
			getModel: () => "embed-v4.0",
		};
		const videoQueryEmbedder = {
			embedQuery: mock(async () =>
				ok({ vector: videoVector, model: "marengo3.0", dimensions: videoVector.length }),
			),
			getDefaultDimensions: () => videoVector.length,
			getModel: () => "marengo3.0",
		};

		const result = await search(
			{
				query: "show me the architecture diagram from the video",
				multimodal: true,
				modalityHint: "text",
				rerank: false,
			},
			{
				embeddingClient: {
					embed: mock(async () =>
						ok({ vector: textVector, model: "voyage-4-large", dimensions: textVector.length }),
					),
				},
				queryEmbeddingClients: {
					text_dense: textQueryEmbedder,
					audio_text: textQueryEmbedder,
					image_dense: imageQueryEmbedder,
					video_scene_voyage_mm35: videoQueryEmbedder,
				},
				vectorStore: {
					searchNamedVector: mock(
						async (vectorName: NamedVectorType, vector: readonly number[]) => {
							searchedVectors.set(vectorName, vector);
							return ok([createResult(vectorName)]);
						},
					),
				},
				eventRepo: { create: mock(async () => ok({})) },
				rerankClient: {},
				graphStore: {},
				llmClient: {},
			} as never,
		);

		expect(result.ok).toBe(true);
		expect(searchedVectors.get("text_dense")).toEqual(textVector);
		expect(searchedVectors.get("audio_text")).toEqual(textVector);
		expect(searchedVectors.get("image_dense")).toEqual(imageVector);
		expect(searchedVectors.get("video_scene_voyage_mm35")).toEqual(videoVector);
		expect(imageQueryEmbedder.embedQuery).toHaveBeenCalledWith(
			"show me the architecture diagram from the video",
		);
		expect(videoQueryEmbedder.embedQuery).toHaveBeenCalledWith(
			"show me the architecture diagram from the video",
		);
		expect(textQueryEmbedder.embedQuery).toHaveBeenCalledTimes(1);
	});

	test("returns and records a failed modality instead of silently discarding it", async () => {
		const createEvent = mock(async () => ok({}));
		const successfulEmbedder = {
			embedQuery: mock(async () =>
				ok({ vector: textVector, model: "voyage-4-large", dimensions: textVector.length }),
			),
			getDefaultDimensions: () => textVector.length,
			getModel: () => "voyage-4-large",
		};
		const result = await search(
			{
				query: "show me the architecture diagram",
				multimodal: true,
				modalityHint: "visual",
				rerank: false,
			},
			{
				embeddingClient: successfulEmbedder,
				queryEmbeddingClients: {
					text_dense: successfulEmbedder,
					audio_text: successfulEmbedder,
					image_dense_voyage_mm35: successfulEmbedder,
					image_dense: {
						embedQuery: mock(async () =>
							err({ message: "Cohere is rate limited", model: "embed-v4.0" }),
						),
						getDefaultDimensions: () => imageVector.length,
						getModel: () => "embed-v4.0",
					},
					video_scene_voyage_mm35: successfulEmbedder,
				},
				vectorStore: {
					searchNamedVector: mock(async (vectorName: NamedVectorType) =>
						ok([createResult(vectorName)]),
					),
				},
				eventRepo: { create: createEvent },
				rerankClient: {},
				graphStore: {},
				llmClient: {},
			} as never,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.modalityFailures).toEqual([
			{
				vectorName: "image_dense",
				stage: "embedding",
				message: "Cohere is rate limited",
				model: "embed-v4.0",
			},
		]);
		expect(createEvent).toHaveBeenCalledWith(
			expect.objectContaining({
				payload: expect.objectContaining({ modalityFailures: result.value.modalityFailures }),
			}),
		);
	});
});
