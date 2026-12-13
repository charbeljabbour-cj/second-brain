/**
 * Unit tests for ZeroEntropy Rerank Client.
 *
 * Tests the ZeroEntropyRerankClient implementation against mocked fetch responses.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { RerankDocument } from "@my-second-brain/app/ports/reranker";
import {
	ZeroEntropyRerankClient,
	ZeroEntropyRerankResponseSchema,
	createZeroEntropyRerankClient,
} from "../../../../packages/clients/src/zeroentropy/index.ts";

// =============================================================================
// Test Fixtures
// =============================================================================

function makeRerankResponse(opts?: {
	results?: Array<{ index: number; relevance_score: number }>;
	totalTokens?: number;
	totalBytes?: number;
}) {
	return {
		results: opts?.results ?? [
			{ index: 0, relevance_score: 0.95 },
			{ index: 1, relevance_score: 0.72 },
		],
		total_bytes: opts?.totalBytes ?? 256,
		total_tokens: opts?.totalTokens ?? 50,
		actual_latency_mode: "fast" as const,
		e2e_latency: 0.265,
		inference_latency: 0.18,
	};
}

function makeDocuments(count = 3): RerankDocument[] {
	return Array.from({ length: count }, (_, i) => ({
		id: `doc-${i}`,
		text: `This is document number ${i} with some content for reranking.`,
	}));
}

function mockFetchSuccess(body: unknown) {
	return mock(() =>
		Promise.resolve(
			new Response(JSON.stringify(body), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		),
	);
}

function mockFetchError(status: number, body: string, headers?: Record<string, string>) {
	return mock(() =>
		Promise.resolve(
			new Response(body, {
				status,
				headers: { "Content-Type": "application/json", ...headers },
			}),
		),
	);
}

function mockFetchNetworkError(message: string) {
	return mock(() => Promise.reject(new Error(message)));
}

// =============================================================================
// Tests
// =============================================================================

describe("ZeroEntropyRerankClient", () => {
	let originalFetch: typeof globalThis.fetch;

	beforeEach(() => {
		originalFetch = globalThis.fetch;
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	// -------------------------------------------------------------------------
	// Construction
	// -------------------------------------------------------------------------

	describe("constructor", () => {
		test("should create client with default configuration", () => {
			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			expect(client).toBeInstanceOf(ZeroEntropyRerankClient);
		});

		test("should accept custom base URL", () => {
			const fetchMock = mockFetchSuccess(makeRerankResponse());
			globalThis.fetch = fetchMock;

			const client = new ZeroEntropyRerankClient({
				apiKey: "test-key",
				baseUrl: "https://custom.api.dev/v1",
			});

			const docs = makeDocuments(2);
			client.rerank("test query", docs);

			const url = fetchMock.mock.calls[0][0] as string;
			expect(url).toBe("https://custom.api.dev/v1/models/rerank");
		});
	});

	// -------------------------------------------------------------------------
	// rerank()
	// -------------------------------------------------------------------------

	describe("rerank", () => {
		test("should return reranked results for valid input", async () => {
			const response = makeRerankResponse({
				results: [
					{ index: 1, relevance_score: 0.95 },
					{ index: 0, relevance_score: 0.72 },
				],
			});
			globalThis.fetch = mockFetchSuccess(response);

			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const docs = makeDocuments(2);
			const result = await client.rerank("What is machine learning?", docs);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.results).toHaveLength(2);
				expect(result.value.model).toBe("zerank-2");

				// First result should be doc-1 with highest score
				expect(result.value.results[0].id).toBe("doc-1");
				expect(result.value.results[0].score).toBe(0.95);
				expect(result.value.results[0].index).toBe(1);

				// Second result should be doc-0
				expect(result.value.results[1].id).toBe("doc-0");
				expect(result.value.results[1].score).toBe(0.72);
				expect(result.value.results[1].index).toBe(0);
			}
		});

		test("should return empty results for empty documents", async () => {
			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const result = await client.rerank("test query", []);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.results).toHaveLength(0);
				expect(result.value.model).toBe("zerank-2");
			}
		});

		test("should send correct request body", async () => {
			const fetchMock = mockFetchSuccess(makeRerankResponse());
			globalThis.fetch = fetchMock;

			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const docs = makeDocuments(2);
			await client.rerank("What is AI?", docs, { topN: 5 });

			expect(fetchMock).toHaveBeenCalledTimes(1);
			const call = fetchMock.mock.calls[0];
			const url = call[0] as string;
			const options = call[1] as RequestInit;

			expect(url).toBe("https://api.zeroentropy.dev/v1/models/rerank");
			expect(options.method).toBe("POST");

			const headers = options.headers as Record<string, string>;
			expect(headers["Authorization"]).toBe("Bearer test-key");
			expect(headers["Content-Type"]).toBe("application/json");

			const body = JSON.parse(options.body as string);
			expect(body.model).toBe("zerank-2");
			expect(body.query).toBe("What is AI?");
			expect(body.documents).toEqual([docs[0].text, docs[1].text]);
			expect(body.top_n).toBe(5);
		});

		test("should use custom model when specified", async () => {
			const fetchMock = mockFetchSuccess(makeRerankResponse());
			globalThis.fetch = fetchMock;

			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const docs = makeDocuments(2);
			await client.rerank("query", docs, { model: "zerank-1" });

			const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
			expect(body.model).toBe("zerank-1");
		});

		test("should use default model from config", async () => {
			const fetchMock = mockFetchSuccess(makeRerankResponse());
			globalThis.fetch = fetchMock;

			const client = new ZeroEntropyRerankClient({
				apiKey: "test-key",
				defaultModel: "zerank-1-small",
			});
			const docs = makeDocuments(2);
			await client.rerank("query", docs);

			const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
			expect(body.model).toBe("zerank-1-small");
		});

		test("should preserve document metadata in results", async () => {
			const response = makeRerankResponse({
				results: [{ index: 0, relevance_score: 0.9 }],
			});
			globalThis.fetch = mockFetchSuccess(response);

			const docs: RerankDocument[] = [
				{
					id: "custom-id",
					text: "some text",
					metadata: { source: "arxiv", year: 2024 },
				},
			];

			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const result = await client.rerank("query", docs);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.results[0].id).toBe("custom-id");
				expect(result.value.results[0].metadata).toEqual({ source: "arxiv", year: 2024 });
			}
		});

		test("should cap topN to document count", async () => {
			const fetchMock = mockFetchSuccess(
				makeRerankResponse({
					results: [{ index: 0, relevance_score: 0.9 }],
				}),
			);
			globalThis.fetch = fetchMock;

			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const docs = makeDocuments(1);
			await client.rerank("query", docs);

			const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
			expect(body.top_n).toBe(1); // capped to document count
		});

		test("should return text from original document", async () => {
			const response = makeRerankResponse({
				results: [{ index: 0, relevance_score: 0.9 }],
			});
			globalThis.fetch = mockFetchSuccess(response);

			const docs: RerankDocument[] = [
				{
					id: "doc-0",
					text: "Original document text",
				},
			];

			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const result = await client.rerank("query", docs);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.results[0].text).toBe("Original document text");
			}
		});
	});

	// -------------------------------------------------------------------------
	// Error Handling
	// -------------------------------------------------------------------------

	describe("error handling", () => {
		test("should handle 401 authentication errors", async () => {
			globalThis.fetch = mockFetchError(401, '{"detail": "Invalid API key"}');

			const client = new ZeroEntropyRerankClient({ apiKey: "bad-key" });
			const result = await client.rerank("query", makeDocuments(2));

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("RERANK_ERROR");
				expect(result.error.message).toContain("authentication failed");
			}
		});

		test("should handle 403 forbidden errors", async () => {
			globalThis.fetch = mockFetchError(403, '{"detail": "Forbidden"}');

			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const result = await client.rerank("query", makeDocuments(2));

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("RERANK_ERROR");
				expect(result.error.message).toContain("authentication failed");
			}
		});

		test("should handle 422 validation errors", async () => {
			globalThis.fetch = mockFetchError(422, '{"detail": [{"msg": "field required"}]}');

			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const result = await client.rerank("query", makeDocuments(2));

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("RERANK_ERROR");
				expect(result.error.message).toContain("validation error");
			}
		});

		test("should handle 429 rate limit with retry", async () => {
			let callCount = 0;
			globalThis.fetch = mock(() => {
				callCount++;
				if (callCount <= 2) {
					return Promise.resolve(
						new Response('{"detail": "Rate limited"}', {
							status: 429,
							headers: { "Retry-After": "1" },
						}),
					);
				}
				return Promise.resolve(
					new Response(JSON.stringify(makeRerankResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});

			const client = new ZeroEntropyRerankClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.rerank("query", makeDocuments(2));

			expect(result.ok).toBe(true);
			expect(callCount).toBe(3);
		});

		test("should fail after max retries on rate limit", async () => {
			globalThis.fetch = mockFetchError(429, '{"detail": "Rate limited"}', {
				"Retry-After": "1",
			});

			const client = new ZeroEntropyRerankClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.rerank("query", makeDocuments(2));

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("RERANK_ERROR");
				expect(result.error.message).toContain("Rate limit exceeded");
			}
		});

		test("should handle 500 server errors", async () => {
			globalThis.fetch = mockFetchError(500, "Internal Server Error");

			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const result = await client.rerank("query", makeDocuments(2));

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("RERANK_ERROR");
				expect(result.error.message).toContain("500");
			}
		});

		test("should handle network errors with retry", async () => {
			let callCount = 0;
			globalThis.fetch = mock(() => {
				callCount++;
				if (callCount === 1) {
					return Promise.reject(new Error("Connection reset"));
				}
				return Promise.resolve(
					new Response(JSON.stringify(makeRerankResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});

			const client = new ZeroEntropyRerankClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.rerank("query", makeDocuments(2));

			expect(result.ok).toBe(true);
			expect(callCount).toBe(2);
		});

		test("should fail after max retries on network error", async () => {
			globalThis.fetch = mockFetchNetworkError("Connection refused");

			const client = new ZeroEntropyRerankClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.rerank("query", makeDocuments(2));

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("RERANK_ERROR");
				expect(result.error.message).toContain("Network error");
				expect(result.error.message).toContain("Connection refused");
			}
		});

		test("should handle invalid response structure", async () => {
			globalThis.fetch = mockFetchSuccess({ invalid: "response" });

			const client = new ZeroEntropyRerankClient({ apiKey: "test-key" });
			const result = await client.rerank("query", makeDocuments(2));

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("RERANK_ERROR");
				expect(result.error.message).toContain("Invalid response structure");
			}
		});
	});

	// -------------------------------------------------------------------------
	// Factory Function
	// -------------------------------------------------------------------------

	describe("createZeroEntropyRerankClient", () => {
		test("should create client with defaults", () => {
			const client = createZeroEntropyRerankClient("test-key");
			expect(client).toBeInstanceOf(ZeroEntropyRerankClient);
		});

		test("should create client with custom model", async () => {
			const fetchMock = mockFetchSuccess(makeRerankResponse());
			globalThis.fetch = fetchMock;

			const client = createZeroEntropyRerankClient("test-key", {
				defaultModel: "zerank-1",
			});

			await client.rerank("query", makeDocuments(2));

			const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
			expect(body.model).toBe("zerank-1");
		});

		test("should create client with custom base URL", async () => {
			const fetchMock = mockFetchSuccess(makeRerankResponse());
			globalThis.fetch = fetchMock;

			const client = createZeroEntropyRerankClient("test-key", {
				baseUrl: "https://eu-api.zeroentropy.dev/v1",
			});

			await client.rerank("query", makeDocuments(2));

			const url = fetchMock.mock.calls[0][0] as string;
			expect(url).toBe("https://eu-api.zeroentropy.dev/v1/models/rerank");
		});
	});

	// -------------------------------------------------------------------------
	// Schema Validation
	// -------------------------------------------------------------------------

	describe("ZeroEntropyRerankResponseSchema", () => {
		test("should validate correct response", () => {
			const response = makeRerankResponse();
			const result = ZeroEntropyRerankResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});

		test("should validate minimal response (only results)", () => {
			const response = {
				results: [{ index: 0, relevance_score: 0.9 }],
			};
			const result = ZeroEntropyRerankResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});

		test("should reject response with missing results", () => {
			const response = { total_tokens: 10 };
			const result = ZeroEntropyRerankResponseSchema.safeParse(response);

			expect(result.success).toBe(false);
		});

		test("should reject result items with missing relevance_score", () => {
			const response = {
				results: [{ index: 0 }],
			};
			const result = ZeroEntropyRerankResponseSchema.safeParse(response);

			expect(result.success).toBe(false);
		});

		test("should reject result items with missing index", () => {
			const response = {
				results: [{ relevance_score: 0.9 }],
			};
			const result = ZeroEntropyRerankResponseSchema.safeParse(response);

			expect(result.success).toBe(false);
		});

		test("should accept response with all optional fields", () => {
			const response = {
				results: [{ index: 0, relevance_score: 0.9 }],
				total_bytes: 1024,
				total_tokens: 100,
				actual_latency_mode: "slow",
				e2e_latency: 1.5,
				inference_latency: 1.0,
			};
			const result = ZeroEntropyRerankResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});
	});
});
