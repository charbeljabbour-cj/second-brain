import { afterEach, describe, expect, mock, test } from "bun:test";
import { CohereEmbeddingClient } from "./embedding-client.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = originalFetch;
});

describe("CohereEmbeddingClient", () => {
	test("does not call Cohere after the durable monthly budget is exhausted", async () => {
		const fetchMock = mock(async () => new Response("should not be called", { status: 500 }));
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		const client = new CohereEmbeddingClient({
			apiKey: "test",
			maxRetries: 1,
			requestBudget: {
				reserve: async () => ({
					allowed: false,
					used: 1000,
					limit: 1000,
					resetAt: new Date("2026-09-01T00:00:00.000Z"),
				}),
			},
		});

		const result = await client.embedImage("ZmFrZQ==", "image/jpeg");

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("COHERE_MONTHLY_LIMIT");
		expect(fetchMock).not.toHaveBeenCalled();
	});
	test("pins image and query embeddings to the configured output dimension", async () => {
		const requestBodies: Record<string, unknown>[] = [];
		globalThis.fetch = mock(async (_input, init) => {
			requestBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
			return new Response(
				JSON.stringify({ id: "embed-1", embeddings: { float: [Array(1536).fill(0.1)] } }),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		}) as unknown as typeof fetch;

		const client = new CohereEmbeddingClient({ apiKey: "test-key" });
		const imageResult = await client.embedImage("base64", "image/png");
		const queryResult = await client.embedQuery("architecture diagram");

		expect(imageResult.ok).toBe(true);
		expect(queryResult.ok).toBe(true);
		expect(client.getDefaultDimensions()).toBe(1536);
		expect(requestBodies[0]).toMatchObject({ input_type: "image", output_dimension: 1536 });
		expect(requestBodies[1]).toMatchObject({
			input_type: "search_query",
			output_dimension: 1536,
			texts: ["architecture diagram"],
		});
	});

	test("preserves Retry-After metadata when image embedding is rate limited", async () => {
		globalThis.fetch = mock(
			async () => new Response("rate limited", { status: 429, headers: { "Retry-After": "4" } }),
		) as unknown as typeof fetch;
		const client = new CohereEmbeddingClient({ apiKey: "test-key", maxRetries: 1 });

		const result = await client.embedImage("base64", "image/png");

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toMatchObject({
			code: "COHERE_RATE_LIMIT",
			retryAfterMs: 4_000,
		});
	});
});
