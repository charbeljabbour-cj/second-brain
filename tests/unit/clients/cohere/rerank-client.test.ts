import { afterEach, expect, mock, test } from "bun:test";
import { createRerankClient } from "../../../../packages/clients/src/cohere/rerank-client.ts";

const relevanceScoreKey = "relevance_score";
const topNKey = "top_n";
const returnDocumentsKey = "return_documents";

const originalFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = originalFetch;
});

test("Cohere reranking uses the supported multilingual model and preserves document identity", async () => {
	const requests: Array<{ url: string; body: unknown }> = [];
	globalThis.fetch = mock(async (input: string | URL | Request, init?: RequestInit) => {
		requests.push({
			url: String(input),
			body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
		});
		return Response.json({ results: [{ index: 1, [relevanceScoreKey]: 0.95 }] });
	});
	const result = await createRerankClient("synthetic-key").rerank(
		"encrypted traffic",
		[
			{ id: "unrelated", text: "Apples grow on trees." },
			{ id: "transport", text: "TLS encrypts network traffic.", metadata: { source: "test" } },
		],
		{ topN: 1 },
	);
	expect(requests).toEqual([
		{
			url: "https://api.cohere.com/v1/rerank",
			body: {
				query: "encrypted traffic",
				documents: [{ text: "Apples grow on trees." }, { text: "TLS encrypts network traffic." }],
				model: "rerank-v3.5",
				[topNKey]: 1,
				[returnDocumentsKey]: true,
			},
		},
	]);
	expect(result.ok).toBe(true);
	if (!result.ok) throw new Error(result.error.message);
	expect(result.value.results).toEqual([
		{
			id: "transport",
			text: "TLS encrypts network traffic.",
			score: 0.95,
			index: 1,
			metadata: { source: "test" },
		},
	]);
});
