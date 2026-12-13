/**
 * Unit tests for Voyage AI Embedding Client.
 *
 * Tests the VoyageEmbeddingClient implementation against mocked fetch responses.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
	VoyageEmbeddingClient,
	VoyageEmbeddingResponseSchema,
	createVoyageEmbeddingClient,
} from "../../../../packages/clients/src/voyage/index.ts";

const inputTypeKey = "input_type" as const;

// =============================================================================
// Test Fixtures
// =============================================================================

function makeEmbeddingResponse(opts?: {
	embeddings?: number[][];
	model?: string;
	totalTokens?: number;
}) {
	const embeddings = opts?.embeddings ?? [[0.1, 0.2, 0.3]];
	return {
		object: "list" as const,
		data: embeddings.map((embedding, index) => ({
			object: "embedding" as const,
			embedding,
			index,
		})),
		model: opts?.model ?? "voyage-4-large",
		usage: {
			total_tokens: opts?.totalTokens ?? 10,
		},
	};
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

describe("VoyageEmbeddingClient", () => {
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
			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });

			expect(client.getModel()).toBe("voyage-4-large");
			expect(client.getDefaultDimensions()).toBe(1024);
		});

		test("should accept custom dimensions", () => {
			const client = new VoyageEmbeddingClient({
				apiKey: "test-key",
				defaultDimensions: 2048,
			});

			expect(client.getDefaultDimensions()).toBe(2048);
		});

		test("should accept all valid Matryoshka dimensions", () => {
			for (const dim of [256, 512, 1024, 2048]) {
				const client = new VoyageEmbeddingClient({
					apiKey: "test-key",
					defaultDimensions: dim,
				});
				expect(client.getDefaultDimensions()).toBe(dim);
			}
		});

		test("should throw on invalid dimensions", () => {
			expect(
				() => new VoyageEmbeddingClient({ apiKey: "test-key", defaultDimensions: 768 }),
			).toThrow("Invalid dimensions 768");
		});
	});

	// -------------------------------------------------------------------------
	// embed()
	// -------------------------------------------------------------------------

	describe("embed", () => {
		test("should return embedding for single text", async () => {
			const mockResponse = makeEmbeddingResponse({
				embeddings: [[0.1, 0.2, 0.3, 0.4]],
			});
			globalThis.fetch = mockFetchSuccess(mockResponse);

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embed("hello world");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.vector).toEqual([0.1, 0.2, 0.3, 0.4]);
				expect(result.value.model).toBe("voyage-4-large");
				expect(result.value.dimensions).toBe(4);
			}
		});

		test("should send correct request body", async () => {
			const fetchMock = mockFetchSuccess(makeEmbeddingResponse());
			globalThis.fetch = fetchMock;

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			await client.embed("test text");

			expect(fetchMock).toHaveBeenCalledTimes(1);
			const call = fetchMock.mock.calls[0];
			const url = call[0] as string;
			const options = call[1] as RequestInit;

			expect(url).toBe("https://api.voyageai.com/v1/embeddings");
			expect(options.method).toBe("POST");

			const headers = options.headers as Record<string, string>;
			expect(headers["Authorization"]).toBe("Bearer test-key");
			expect(headers["Content-Type"]).toBe("application/json");

			const body = JSON.parse(options.body as string);
			expect(body.model).toBe("voyage-4-large");
			expect(body.input).toEqual(["test text"]);
			expect(body.input_type).toBe("document");
			expect(body.output_dimension).toBe(1024);
		});

		test("should respect custom dimensions in options", async () => {
			const fetchMock = mockFetchSuccess(makeEmbeddingResponse());
			globalThis.fetch = fetchMock;

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			await client.embed("test", { dimensions: 512 });

			const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
			expect(body.output_dimension).toBe(512);
		});

		test("should return error when no embedding in response", async () => {
			const response = {
				object: "list",
				data: [],
				model: "voyage-4-large",
				usage: { total_tokens: 0 },
			};
			globalThis.fetch = mockFetchSuccess(response);

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embed("test");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("EMBEDDING_ERROR");
				expect(result.error.message).toContain("No embedding returned");
			}
		});
	});

	// -------------------------------------------------------------------------
	// embedBatch()
	// -------------------------------------------------------------------------

	describe("embedBatch", () => {
		test("should return embeddings for multiple texts", async () => {
			const mockResponse = makeEmbeddingResponse({
				embeddings: [
					[0.1, 0.2],
					[0.3, 0.4],
					[0.5, 0.6],
				],
				totalTokens: 30,
			});
			globalThis.fetch = mockFetchSuccess(mockResponse);

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedBatch(["text1", "text2", "text3"]);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.embeddings).toHaveLength(3);
				expect(result.value.embeddings[0].vector).toEqual([0.1, 0.2]);
				expect(result.value.embeddings[1].vector).toEqual([0.3, 0.4]);
				expect(result.value.embeddings[2].vector).toEqual([0.5, 0.6]);
				expect(result.value.totalTokens).toBe(30);
				expect(result.value.model).toBe("voyage-4-large");
			}
		});

		test("should return empty result for empty input", async () => {
			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedBatch([]);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.embeddings).toHaveLength(0);
				expect(result.value.totalTokens).toBe(0);
				expect(result.value.model).toBe("voyage-4-large");
			}
		});

		test("should sort results by index", async () => {
			// Return out-of-order indices
			const response = {
				object: "list",
				data: [
					{ object: "embedding", embedding: [0.3, 0.4], index: 1 },
					{ object: "embedding", embedding: [0.1, 0.2], index: 0 },
				],
				model: "voyage-4-large",
				usage: { total_tokens: 20 },
			};
			globalThis.fetch = mockFetchSuccess(response);

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedBatch(["first", "second"]);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.embeddings[0].vector).toEqual([0.1, 0.2]);
				expect(result.value.embeddings[1].vector).toEqual([0.3, 0.4]);
			}
		});
	});

	// -------------------------------------------------------------------------
	// embedWithInputType()
	// -------------------------------------------------------------------------

	describe("embedWithInputType", () => {
		test("should use query input_type for search queries", async () => {
			const fetchMock = mockFetchSuccess(makeEmbeddingResponse());
			globalThis.fetch = fetchMock;

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			await client.embedWithInputType("search query", "query");

			const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
			expect(body.input_type).toBe("query");
		});

		test("should use document input_type for indexing", async () => {
			const fetchMock = mockFetchSuccess(makeEmbeddingResponse());
			globalThis.fetch = fetchMock;

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			await client.embedWithInputType("document content", "document");

			const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
			expect(body.input_type).toBe("document");
		});
	});

	// -------------------------------------------------------------------------
	// embedBatchWithInputType()
	// -------------------------------------------------------------------------

	describe("embedBatchWithInputType", () => {
		test("should use specified input_type for batch", async () => {
			const fetchMock = mockFetchSuccess(
				makeEmbeddingResponse({
					embeddings: [[0.1], [0.2]],
				}),
			);
			globalThis.fetch = fetchMock;

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedBatchWithInputType(["a", "b"], "query");

			expect(result.ok).toBe(true);
			const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
			expect(body.input_type).toBe("query");
		});

		test("should return empty result for empty input", async () => {
			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedBatchWithInputType([], "query");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.embeddings).toHaveLength(0);
			}
		});
	});

	// -------------------------------------------------------------------------
	// Error Handling
	// -------------------------------------------------------------------------

	describe("error handling", () => {
		test("should handle 401 authentication errors", async () => {
			globalThis.fetch = mockFetchError(401, '{"detail": "Invalid API key"}');

			const client = new VoyageEmbeddingClient({ apiKey: "bad-key" });
			const result = await client.embed("test");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("EMBEDDING_ERROR");
				expect(result.error.message).toContain("authentication failed");
			}
		});

		test("should handle 403 forbidden errors", async () => {
			globalThis.fetch = mockFetchError(403, '{"detail": "Forbidden"}');

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embed("test");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("EMBEDDING_ERROR");
				expect(result.error.message).toContain("authentication failed");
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
					new Response(JSON.stringify(makeEmbeddingResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});

			const client = new VoyageEmbeddingClient({
				apiKey: "test-key",
				baseDelayMs: 10, // Fast retry for tests
			});
			const result = await client.embed("test");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(3);
		});

		test("should survive a full exponential rate limit window", async () => {
			let callCount = 0;
			globalThis.fetch = mock(() => {
				callCount++;
				if (callCount <= 6) {
					return Promise.resolve(
						new Response('{"detail": "Rate limited"}', {
							status: 429,
							headers: { "Retry-After": "0" },
						}),
					);
				}
				return Promise.resolve(
					new Response(JSON.stringify(makeEmbeddingResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});

			const client = new VoyageEmbeddingClient({
				apiKey: "test-key",
				baseDelayMs: 1,
			});
			const result = await client.embed("test");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(7);
		});

		test("should fail after max retries on rate limit", async () => {
			globalThis.fetch = mockFetchError(429, '{"detail": "Rate limited"}', {
				"Retry-After": "1",
			});

			const client = new VoyageEmbeddingClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.embed("test");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("EMBEDDING_ERROR");
				expect(result.error.message).toContain("rate limit");
			}
		});

		test("should fall back to the same Voyage model through OpenRouter on rate limit", async () => {
			const fetchMock = mock((url: string | URL | Request) => {
				if (String(url).startsWith("https://api.voyageai.com")) {
					return Promise.resolve(
						new Response('{"detail": "Rate limited"}', {
							status: 429,
							headers: { "Retry-After": "0" },
						}),
					);
				}

				return Promise.resolve(
					new Response(
						JSON.stringify(
							makeEmbeddingResponse({ model: "voyageai/voyage-4-large", totalTokens: 3 }),
						),
						{ status: 200, headers: { "Content-Type": "application/json" } },
					),
				);
			});
			globalThis.fetch = fetchMock as unknown as typeof fetch;

			const client = new VoyageEmbeddingClient({
				apiKey: "voyage-key",
				openRouterFallbackApiKey: "openrouter-key",
				maxRetries: 2,
				baseDelayMs: 1,
			});
			const result = await client.embed("test text", { dimensions: 512 });

			expect(result.ok).toBe(true);
			expect(fetchMock).toHaveBeenCalledTimes(2);

			const fallbackCall = fetchMock.mock.calls[1];
			expect(fallbackCall?.[0]).toBe("https://openrouter.ai/api/v1/embeddings");
			const options = fallbackCall?.[1] as RequestInit;
			const headers = options.headers as Record<string, string>;
			expect(headers.Authorization).toBe("Bearer openrouter-key");
			const body = JSON.parse(options.body as string);
			expect(body).toEqual({
				model: "voyageai/voyage-4-large",
				input: ["test text"],
				[inputTypeKey]: "document",
				dimensions: 512,
			});
		});

		test("should fall back immediately when direct Voyage credits are depleted", async () => {
			let requestCount = 0;
			globalThis.fetch = mock(() => {
				requestCount++;
				if (requestCount === 1) {
					return Promise.resolve(new Response('{"detail": "Payment required"}', { status: 402 }));
				}

				return Promise.resolve(
					new Response(JSON.stringify(makeEmbeddingResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});

			const client = new VoyageEmbeddingClient({
				apiKey: "voyage-key",
				openRouterFallbackApiKey: "openrouter-key",
			});
			const result = await client.embedBatch(["one", "two"]);

			expect(result.ok).toBe(true);
			expect(requestCount).toBe(2);
		});

		test("should not fall back for direct Voyage authentication failures", async () => {
			const fetchMock = mockFetchError(401, '{"detail": "Invalid API key"}');
			globalThis.fetch = fetchMock;

			const client = new VoyageEmbeddingClient({
				apiKey: "bad-voyage-key",
				openRouterFallbackApiKey: "openrouter-key",
			});
			const result = await client.embed("test");

			expect(result.ok).toBe(false);
			expect(fetchMock).toHaveBeenCalledTimes(1);
		});

		test("should preserve both provider errors when the fallback also fails", async () => {
			let requestCount = 0;
			globalThis.fetch = mock(() => {
				requestCount++;
				return Promise.resolve(
					new Response(
						requestCount === 1
							? '{"detail": "Payment required"}'
							: '{"error": {"message": "No endpoints available"}}',
						{ status: requestCount === 1 ? 402 : 404 },
					),
				);
			});

			const client = new VoyageEmbeddingClient({
				apiKey: "voyage-key",
				openRouterFallbackApiKey: "openrouter-key",
			});
			const result = await client.embed("test");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.message).toContain("Voyage AI API error (402)");
				expect(result.error.message).toContain("OpenRouter fallback also failed");
				expect(result.error.message).toContain("No endpoints available");
			}
		});

		test("should handle 500 server errors", async () => {
			globalThis.fetch = mockFetchError(500, "Internal Server Error");

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embed("test");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("EMBEDDING_ERROR");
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
					new Response(JSON.stringify(makeEmbeddingResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});

			const client = new VoyageEmbeddingClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.embed("test");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(2);
		});

		test("should fail after max retries on network error", async () => {
			globalThis.fetch = mockFetchNetworkError("Connection refused");

			const client = new VoyageEmbeddingClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.embed("test");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("EMBEDDING_ERROR");
				expect(result.error.message).toContain("Network error");
				expect(result.error.message).toContain("Connection refused");
			}
		});

		test("should handle invalid response structure", async () => {
			globalThis.fetch = mockFetchSuccess({ invalid: "response" });

			const client = new VoyageEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embed("test");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("EMBEDDING_ERROR");
				expect(result.error.message).toContain("Invalid Voyage AI response structure");
			}
		});
	});

	// -------------------------------------------------------------------------
	// Factory Function
	// -------------------------------------------------------------------------

	describe("createVoyageEmbeddingClient", () => {
		test("should create client with defaults", () => {
			const client = createVoyageEmbeddingClient("test-key");

			expect(client).toBeInstanceOf(VoyageEmbeddingClient);
			expect(client.getModel()).toBe("voyage-4-large");
			expect(client.getDefaultDimensions()).toBe(1024);
		});

		test("should create client with custom options", () => {
			const client = createVoyageEmbeddingClient("test-key", {
				defaultDimensions: 512,
				defaultInputType: "query",
			});

			expect(client.getDefaultDimensions()).toBe(512);
		});
	});

	// -------------------------------------------------------------------------
	// Schema Validation
	// -------------------------------------------------------------------------

	describe("VoyageEmbeddingResponseSchema", () => {
		test("should validate correct response", () => {
			const response = makeEmbeddingResponse();
			const result = VoyageEmbeddingResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});

		test("should reject response with missing fields", () => {
			const response = { object: "list", data: [] };
			const result = VoyageEmbeddingResponseSchema.safeParse(response);

			expect(result.success).toBe(false);
		});

		test("should reject response with wrong object type", () => {
			const response = {
				...makeEmbeddingResponse(),
				object: "not-list",
			};
			const result = VoyageEmbeddingResponseSchema.safeParse(response);

			expect(result.success).toBe(false);
		});
	});
});
