import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { NamedVectorPoint } from "@my-second-brain/app/ports/vector-store";
import { err, ok } from "@my-second-brain/shared";
import {
	type EmbeddedImageProcessDeps,
	executeEmbeddedImagesProcessWithDeps,
} from "../inngest/functions/process-embedded-images.ts";

const originalFetch = globalThis.fetch;

function setFetchMock(mockFn: ReturnType<typeof mock>): void {
	globalThis.fetch = mockFn as unknown as typeof globalThis.fetch;
}

function createMockDeps(captured: { points: NamedVectorPoint[] }): EmbeddedImageProcessDeps {
	return {
		geminiVision: {
			analyzeImage: mock(() =>
				Promise.resolve(
					ok({
						description: {
							description: "A diagram showing a queue-based ingestion pipeline",
							extractedText: "OCR text: ingest -> embed -> store",
							objects: ["queue", "database", "worker"],
							layout: "Left to right architecture diagram",
							dominantColors: ["blue", "white"],
							imageType: "diagram",
						},
						model: "gemini-2.5-flash",
						promptTokens: 100,
						completionTokens: 40,
						totalTokens: 140,
					}),
				),
			),
		},
		voyageEmbedding: {
			embedWithInputType: mock(() =>
				Promise.resolve(
					ok({
						vector: [0.1, 0.2, 0.3],
						model: "voyage-4-large",
						dimensions: 3,
					}),
				),
			),
		},
		cohereEmbedding: {
			embedImage: mock(() =>
				Promise.resolve(
					ok({
						vector: [0.4, 0.5, 0.6],
						model: "embed-v4.0",
						dimensions: 3,
					}),
				),
			),
		},
		vectorStore: {
			upsertNamedVectors: mock((points: readonly NamedVectorPoint[]) => {
				captured.points = [...points];
				return Promise.resolve(ok(undefined));
			}),
		},
	} as unknown as EmbeddedImageProcessDeps;
}

describe("executeEmbeddedImagesProcessWithDeps", () => {
	beforeEach(() => {
		setFetchMock(
			mock(() =>
				Promise.resolve(
					new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
						status: 200,
						headers: { "Content-Type": "image/png" },
					}),
				),
			),
		);
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	test("stores text and image vectors with sparse keyword vector for searchable image text", async () => {
		const captured: { points: NamedVectorPoint[] } = { points: [] };
		const result = await executeEmbeddedImagesProcessWithDeps(
			{
				documentId: "doc-embedded-1",
				images: [
					{
						url: "https://example.com/diagram.png",
						altText: "Architecture diagram",
						nearbyText: "Nearby context about ingestion workers",
					},
				],
				correlationId: "correlation-1",
			},
			createMockDeps(captured),
		);

		expect(result.ok).toBe(true);
		expect(captured.points).toHaveLength(1);

		const point = captured.points[0];
		expect(point).toBeDefined();
		if (point === undefined) return;

		expect(point.vectors).toHaveProperty("text_dense");
		expect(point.vectors).toHaveProperty("image_dense");
		expect(point.sparseVector?.indices.length).toBeGreaterThan(0);
		expect(point.sparseVector?.values.length).toBe(point.sparseVector?.indices.length);
		expect(point.payload["text"]).toContain("Nearby context");
		expect(point.payload["text"]).toContain("OCR text");
	});

	test("queues a durable backfill while retaining the searchable text vector", async () => {
		const captured: { points: NamedVectorPoint[] } = { points: [] };
		const deps = createMockDeps(captured);
		const enqueueImageEmbeddingBackfill = mock(async () => undefined);
		const result = await executeEmbeddedImagesProcessWithDeps(
			{
				documentId: "doc-embedded-2",
				images: [
					{
						url: "https://example.com/diagram.png",
						altText: "Architecture diagram",
						nearbyText: null,
					},
				],
				correlationId: "correlation-2",
			},
			{
				...deps,
				cohereEmbedding: {
					embedImage: mock(async () =>
						err({ code: "COHERE_EMBEDDING_ERROR", message: "rate limited" }),
					),
				} as never,
				enqueueImageEmbeddingBackfill,
			},
		);

		expect(result.ok).toBe(true);
		expect(captured.points[0]?.vectors).toHaveProperty("text_dense");
		expect(captured.points[0]?.vectors).not.toHaveProperty("image_dense");
		expect(enqueueImageEmbeddingBackfill).toHaveBeenCalledWith(
			expect.objectContaining({
				documentId: "doc-embedded-2",
				pointId: expect.any(String),
				source: { kind: "url", url: "https://example.com/diagram.png" },
			}),
		);
	});
});
