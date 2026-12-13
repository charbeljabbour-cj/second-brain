import { afterEach, describe, expect, mock, test } from "bun:test";
import { createQdrantClient } from "./qdrant-client.ts";

const originalFetch = globalThis.fetch;
const imageDenseVectorName = "image_dense";

afterEach(() => {
	globalThis.fetch = originalFetch;
});

describe("QdrantClient.updateNamedVectors", () => {
	test("updates selected vectors without upserting the whole point", async () => {
		const fetchMock = mock(async () => {
			return new Response(
				JSON.stringify({
					result: { status: "completed" },
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		});
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		const client = createQdrantClient("https://qdrant.example", {
			apiKey: "secret",
			collection: "test_collection",
		});

		const result = await client.updateNamedVectors([
			{
				id: "6d11b97f-b19f-45d6-9f44-dca2834e738b",
				vectors: { [imageDenseVectorName]: [0.1, 0.2, 0.3] },
			},
		]);

		expect(result.ok).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit & { body: string; headers: Record<string, string> },
		];
		expect(url).toBe("https://qdrant.example/collections/test_collection/points/vectors?wait=true");
		expect(init.method).toBe("PUT");
		expect(init.headers["api-key"]).toBe("secret");
		expect(JSON.parse(init.body)).toEqual({
			points: [
				{
					id: "6d11b97f-b19f-45d6-9f44-dca2834e738b",
					vector: { [imageDenseVectorName]: [0.1, 0.2, 0.3] },
				},
			],
		});
	});
});

describe("QdrantClient.ensureCollection", () => {
	test("adds the Voyage named vector to an existing collection without recreating it", async () => {
		const fetchMock = mock(async (url: string) => {
			if (url.endsWith("/vectors/image_dense_voyage_mm35?wait=true")) {
				return new Response(JSON.stringify({ result: { status: "acknowledged" } }), {
					status: 200,
				});
			}
			return new Response(
				JSON.stringify({
					result: {
						status: "green",
						config: {
							params: {
								vectors: {
									text_dense: {},
									image_dense: {},
									video_scene: {},
									video_scene_voyage_mm35: {},
									audio_text: {},
								},
							},
						},
					},
				}),
				{ status: 200 },
			);
		});
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		const client = createQdrantClient("https://qdrant.example", { collection: "test_collection" });

		const result = await client.ensureCollection();

		expect(result.ok).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(3);
		const [url, init] = fetchMock.mock.calls[2] as unknown as [string, RequestInit];
		expect(url).toEndWith("/collections/test_collection/vectors/image_dense_voyage_mm35?wait=true");
		expect(JSON.parse(init.body as string)).toEqual({
			dense: { size: 1024, distance: "Cosine" },
		});
	});
});

describe("QdrantClient.setPayload", () => {
	test("merges backfill metadata without replacing vectors", async () => {
		const fetchMock = mock(
			async () =>
				new Response(JSON.stringify({ result: { status: "completed" } }), {
					status: 200,
					headers: { "Content-Type": "application/json" },
				}),
		);
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		const client = createQdrantClient("https://qdrant.example", {
			collection: "test_collection",
		});

		const result = await client.setPayload(["point-1"], {
			hasImageEmbedding: true,
			imageEmbeddingModel: "embed-v4.0",
		});

		expect(result.ok).toBe(true);
		const [url, init] = fetchMock.mock.calls[0] as unknown as [
			string,
			RequestInit & { body: string },
		];
		expect(url).toBe("https://qdrant.example/collections/test_collection/points/payload?wait=true");
		expect(init.method).toBe("POST");
		expect(JSON.parse(init.body)).toEqual({
			payload: { hasImageEmbedding: true, imageEmbeddingModel: "embed-v4.0" },
			points: ["point-1"],
		});
	});
});
