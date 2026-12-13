import { afterEach, describe, expect, mock, test } from "bun:test";
import { VoyageEmbeddingClient } from "./voyage-embedding-client.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = originalFetch;
});

describe("VoyageEmbeddingClient rate-limit recovery", () => {
	test("retries after the seventh 429 instead of failing at the long cooldown boundary", async () => {
		let requestCount = 0;
		const fetchMock = mock(async () => {
			requestCount++;
			if (requestCount <= 7) {
				return new Response(null, { status: 429 });
			}

			return new Response(
				JSON.stringify({
					object: "list",
					data: [{ object: "embedding", embedding: [0.1, 0.2], index: 0 }],
					model: "voyage-4-large",
					usage: { total_tokens: 2 },
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		});
		globalThis.fetch = fetchMock as unknown as typeof fetch;

		const client = new VoyageEmbeddingClient({
			apiKey: "test-key",
			defaultDimensions: 1024,
			baseDelayMs: 1,
		});
		const result = await client.embedBatch(["test document"]);

		expect(result.ok).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(8);
	});
});
