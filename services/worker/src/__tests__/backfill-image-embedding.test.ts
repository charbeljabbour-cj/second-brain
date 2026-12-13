import { describe, expect, mock, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared";
import { executeImageEmbeddingBackfillWithDeps } from "../inngest/functions/backfill-image-embedding.ts";

const passThroughNormalizer = async (input: { readonly base64: string }) =>
	ok({ base64: input.base64, mimeType: "image/jpeg" as const, inputType: "image" as const });

const unusedCohereTextEmbedding = async () =>
	ok({ vector: [0.1], model: "embed-v4.0", dimensions: 1 });

const unusedVoyageDocumentEmbedding = async () =>
	ok({ vector: [0.1], model: "voyage-multimodal-3.5", dimensions: 1 });

describe("image embedding backfill", () => {
	test("repairs only image_dense and preserves an existing point", async () => {
		const updateNamedVectors = mock(async () => ok(undefined));
		const upsertNamedVectors = mock(async () => ok(undefined));
		const setPayload = mock(async () => ok(undefined));
		const result = await executeImageEmbeddingBackfillWithDeps(
			{
				documentId: "doc-1",
				pointId: "image-1",
				source: { kind: "storage", storageKey: "documents/doc-1/figure.png" },
				contentType: "image/png",
				pointPayload: { documentId: "doc-1", pointType: "figure", text: "Diagram" },
				correlationId: "corr-1",
			},
			{
				cohereEmbedding: {
					embedImage: mock(async () =>
						ok({ vector: [0.1, 0.2], model: "embed-v4.0", dimensions: 2 }),
					),
					embedText: unusedCohereTextEmbedding,
				},
				voyageEmbedding: {
					embedImage: mock(async () =>
						ok({ vector: [0.1, 0.2], model: "voyage-multimodal-3.5", dimensions: 2 }),
					),
					embedDocument: unusedVoyageDocumentEmbedding,
				},
				imageNormalizer: passThroughNormalizer,
				assetStorage: {
					put: mock(),
					get: mock(async () => ok({ bytes: new Uint8Array([1, 2, 3]) })),
				},
				vectorStore: {
					get: mock(async () => ok({ id: "image-1" })),
					updateNamedVectors,
					upsertNamedVectors,
					setPayload,
				},
			},
		);

		expect(result.ok).toBe(true);
		expect(updateNamedVectors).toHaveBeenCalledWith([
			{ id: "image-1", vectors: { image_dense: [0.1, 0.2] } },
		]);
		expect(upsertNamedVectors).not.toHaveBeenCalled();
		expect(setPayload).toHaveBeenCalledWith(
			["image-1"],
			expect.objectContaining({
				hasImageEmbedding: true,
				imageEmbeddingModel: "embed-v4.0",
			}),
		);
	});

	test("creates a missing visual point from the durable request payload", async () => {
		const upsertNamedVectors = mock(async () => ok(undefined));
		const result = await executeImageEmbeddingBackfillWithDeps(
			{
				documentId: "doc-2",
				pointId: "figure-2",
				source: { kind: "storage", storageKey: "documents/doc-2/figure.png" },
				contentType: "image/png",
				pointPayload: { documentId: "doc-2", pointType: "figure", text: "Chart" },
				correlationId: "corr-2",
			},
			{
				cohereEmbedding: {
					embedImage: mock(async () =>
						ok({ vector: [0.3, 0.4], model: "embed-v4.0", dimensions: 2 }),
					),
					embedText: unusedCohereTextEmbedding,
				},
				voyageEmbedding: {
					embedImage: mock(async () =>
						ok({ vector: [0.3, 0.4], model: "voyage-multimodal-3.5", dimensions: 2 }),
					),
					embedDocument: unusedVoyageDocumentEmbedding,
				},
				imageNormalizer: passThroughNormalizer,
				assetStorage: {
					put: mock(),
					get: mock(async () => ok({ bytes: new Uint8Array([4, 5, 6]) })),
				},
				vectorStore: {
					get: mock(async () => ok(null)),
					updateNamedVectors: mock(async () => ok(undefined)),
					upsertNamedVectors,
					setPayload: mock(async () => ok(undefined)),
				},
			},
		);

		expect(result.ok).toBe(true);
		expect(upsertNamedVectors).toHaveBeenCalledWith([
			expect.objectContaining({
				id: "figure-2",
				vectors: { image_dense: [0.3, 0.4] },
				payload: expect.objectContaining({ hasImageEmbedding: true }),
			}),
		]);
	});

	test("normalizes stored images before sending them to Voyage", async () => {
		const embedImage = mock(async () =>
			ok({ vector: [0.7, 0.8], model: "voyage-multimodal-3.5", dimensions: 2 }),
		);
		const normalizeImage = mock(async () =>
			ok({ base64: "bm9ybWFsaXplZA==", mimeType: "image/jpeg", inputType: "image" as const }),
		);

		const result = await executeImageEmbeddingBackfillWithDeps(
			{
				target: "voyage",
				documentId: "doc-3",
				pointId: "figure-3",
				source: { kind: "storage", storageKey: "documents/doc-3/oversized.png" },
				contentType: "image/png",
				pointPayload: { documentId: "doc-3", pointType: "figure", text: "Architecture" },
				correlationId: "corr-3",
			},
			{
				cohereEmbedding: {
					embedImage: mock(async () => ok({ vector: [0.1], model: "embed-v4.0", dimensions: 1 })),
					embedText: unusedCohereTextEmbedding,
				},
				voyageEmbedding: { embedImage, embedDocument: unusedVoyageDocumentEmbedding },
				imageNormalizer: normalizeImage,
				assetStorage: {
					put: mock(),
					get: mock(async () => ok({ bytes: new Uint8Array([1, 2, 3]) })),
				},
				vectorStore: {
					get: mock(async () => ok({ id: "figure-3" })),
					updateNamedVectors: mock(async () => ok(undefined)),
					upsertNamedVectors: mock(async () => ok(undefined)),
					setPayload: mock(async () => ok(undefined)),
				},
			} as never,
		);

		expect(result.ok).toBe(true);
		expect(normalizeImage).toHaveBeenCalledTimes(1);
		expect(embedImage).toHaveBeenCalledWith("bm9ybWFsaXplZA==", "image/jpeg");
	});

	test("falls back to the stored description when image bytes cannot be decoded", async () => {
		const embedDocument = mock(async () =>
			ok({ vector: [0.4, 0.5], model: "voyage-multimodal-3.5", dimensions: 2 }),
		);
		const result = await executeImageEmbeddingBackfillWithDeps(
			{
				target: "voyage",
				documentId: "doc-4",
				pointId: "figure-4",
				source: { kind: "storage", storageKey: "documents/doc-4/corrupt.png" },
				contentType: "image/png",
				pointPayload: {
					documentId: "doc-4",
					pointType: "figure",
					text: "A latency chart comparing two systems",
				},
				correlationId: "corr-4",
			},
			{
				cohereEmbedding: {
					embedImage: mock(async () => ok({ vector: [0.1], model: "embed-v4.0", dimensions: 1 })),
					embedText: unusedCohereTextEmbedding,
				},
				voyageEmbedding: {
					embedImage: mock(async () =>
						ok({ vector: [0.2], model: "voyage-multimodal-3.5", dimensions: 1 }),
					),
					embedDocument,
				},
				imageNormalizer: mock(async () =>
					err({ code: "IMAGE_DECODE_ERROR", message: "unsupported image bytes" }),
				),
				assetStorage: {
					put: mock(),
					get: mock(async () => ok({ bytes: new Uint8Array([1, 2, 3]) })),
				},
				vectorStore: {
					get: mock(async () => ok({ id: "figure-4" })),
					updateNamedVectors: mock(async () => ok(undefined)),
					upsertNamedVectors: mock(async () => ok(undefined)),
					setPayload: mock(async () => ok(undefined)),
				},
			} as never,
		);

		expect(result.ok).toBe(true);
		expect(embedDocument).toHaveBeenCalledWith("A latency chart comparing two systems");
	});
});
