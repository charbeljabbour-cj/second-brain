import { afterEach, describe, expect, mock, test } from "bun:test";
import { VoyageMultimodalEmbeddingClient } from "./voyage-multimodal-embedding-client.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = originalFetch;
});

describe("VoyageMultimodalEmbeddingClient", () => {
	test("sends image documents and text queries through OpenRouter with pinned dimensions", async () => {
		const fetchMock = mock(async (_url: string, init?: RequestInit) => {
			const body = JSON.parse(init?.body as string) as { input_type: string };
			const hasSupportedInputType = body.input_type === "document" || body.input_type === "query";
			return new Response(
				JSON.stringify({
					object: "list",
					model: "voyageai/voyage-multimodal-3.5",
					data: [{ object: "embedding", index: 0, embedding: Array(1024).fill(0.01) }],
				}),
				{ status: hasSupportedInputType ? 200 : 400 },
			);
		});
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		const client = new VoyageMultimodalEmbeddingClient({ apiKey: "test", maxRetries: 1 });

		const image = await client.embedImage("ZmFrZQ==", "image/jpeg");
		const query = await client.embedQuery("architecture diagram");

		expect(image.ok).toBe(true);
		expect(query.ok).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		const imageBody = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string);
		const queryBody = JSON.parse((fetchMock.mock.calls[1]?.[1] as RequestInit).body as string);
		expect(imageBody).toMatchObject({
			model: "voyageai/voyage-multimodal-3.5",
			input_type: "document",
			dimensions: 1024,
		});
		expect(imageBody.input[0].content[0].type).toBe("image_url");
		expect(queryBody.input_type).toBe("query");
		expect(queryBody.input[0].content[0]).toEqual({ type: "text", text: "architecture diagram" });
	});

	test("embeds stored image descriptions as documents in the same multimodal space", async () => {
		const fetchMock = mock(
			async () =>
				new Response(
					JSON.stringify({
						model: "voyageai/voyage-multimodal-3.5",
						data: [{ index: 0, embedding: Array(1024).fill(0.01) }],
					}),
					{ status: 200 },
				),
		);
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		const client = new VoyageMultimodalEmbeddingClient({ apiKey: "test", maxRetries: 1 });

		const result = await client.embedDocument("A latency chart comparing two systems");

		expect(result.ok).toBe(true);
		const body = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string);
		expect(body.input_type).toBe("document");
		expect(body.input[0].content[0]).toEqual({
			type: "text",
			text: "A latency chart comparing two systems",
		});
	});
});
