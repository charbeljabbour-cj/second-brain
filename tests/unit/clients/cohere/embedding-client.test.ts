/**
 * Unit tests for Cohere Embedding Client (Embed v4).
 *
 * Tests the CohereEmbeddingClient implementation against mocked fetch responses.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
	CohereEmbeddingClient,
	createCohereEmbeddingClient,
} from "@my-second-brain/clients/cohere/embedding-client";
import { CohereEmbedResponseSchema } from "@my-second-brain/clients/cohere/schemas";

// =============================================================================
// Test Fixtures
// =============================================================================

function makeEmbedResponse(opts?: {
	embeddings?: number[][];
	id?: string;
}) {
	const embeddings = opts?.embeddings ?? [[0.1, 0.2, 0.3, 0.4]];
	return {
		id: opts?.id ?? "emb_abc123",
		embeddings: {
			float: embeddings,
		},
		meta: {
			api_version: { version: "2" },
			billed_units: {
				images: embeddings.length,
			},
		},
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- fetch mock assignment requires cast
type MockFetch = ReturnType<typeof mock> & ((...args: any[]) => any);

function mockFetchSuccess(body: unknown): MockFetch {
	return mock(() =>
		Promise.resolve(
			new Response(JSON.stringify(body), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		),
	) as MockFetch;
}

function mockFetchError(status: number, body: string, headers?: Record<string, string>): MockFetch {
	return mock(() =>
		Promise.resolve(
			new Response(body, {
				status,
				headers: { "Content-Type": "application/json", ...headers },
			}),
		),
	) as MockFetch;
}

function mockFetchNetworkError(message: string): MockFetch {
	return mock(() => Promise.reject(new Error(message))) as MockFetch;
}

function setFetch(mockFn: MockFetch): void {
	globalThis.fetch = mockFn as unknown as typeof globalThis.fetch;
}

// =============================================================================
// Tests
// =============================================================================

describe("CohereEmbeddingClient", () => {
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
			const client = new CohereEmbeddingClient({ apiKey: "test-key" });

			expect(client.getModel()).toBe("embed-v4.0");
			expect(client.getDefaultDimensions()).toBe(1536);
		});

		test("should accept custom model and dimensions", () => {
			const client = new CohereEmbeddingClient({
				apiKey: "test-key",
				defaultModel: "embed-v3.0",
				defaultDimensions: 768,
			});

			expect(client.getModel()).toBe("embed-v3.0");
			expect(client.getDefaultDimensions()).toBe(768);
		});
	});

	// -------------------------------------------------------------------------
	// embedImage()
	// -------------------------------------------------------------------------

	describe("embedImage", () => {
		test("should return embedding for a single image", async () => {
			const mockResponse = makeEmbedResponse({
				embeddings: [[0.1, 0.2, 0.3, 0.4, 0.5]],
			});
			setFetch(mockFetchSuccess(mockResponse));

			const client = new CohereEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.vector).toEqual([0.1, 0.2, 0.3, 0.4, 0.5]);
				expect(result.value.model).toBe("embed-v4.0");
				expect(result.value.dimensions).toBe(5);
			}
		});

		test("should send correct request body for image embedding", async () => {
			const fetchMock = mockFetchSuccess(makeEmbedResponse());
			setFetch(fetchMock);

			const client = new CohereEmbeddingClient({ apiKey: "test-key" });
			await client.embedImage("aW1hZ2VkYXRh", "image/png");

			expect(fetchMock).toHaveBeenCalledTimes(1);
			const call = fetchMock.mock.calls[0]!;
			const url = call[0] as string;
			const options = call[1] as RequestInit;

			expect(url).toBe("https://api.cohere.com/v2/embed");
			expect(options.method).toBe("POST");

			const headers = options.headers as Record<string, string>;
			expect(headers["Authorization"]).toBe("Bearer test-key");
			expect(headers["Content-Type"]).toBe("application/json");

			const body = JSON.parse(options.body as string) as Record<string, unknown>;
			expect(body["model"]).toBe("embed-v4.0");
			expect(body["input_type"]).toBe("image");
			expect(body["embedding_types"]).toEqual(["float"]);
			expect(body["images"]).toHaveLength(1);
			expect((body["images"] as string[])[0]).toBe("data:image/png;base64,aW1hZ2VkYXRh");
		});

		test("should return error when no embedding in response", async () => {
			const response = {
				id: "emb_empty",
				embeddings: { float: [] },
			};
			setFetch(mockFetchSuccess(response));

			const client = new CohereEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("COHERE_EMBEDDING_ERROR");
				expect(result.error.message).toContain("No float embeddings");
			}
		});
	});

	// -------------------------------------------------------------------------
	// embedImageBatch()
	// -------------------------------------------------------------------------

	describe("embedImageBatch", () => {
		test("should return embeddings for multiple images", async () => {
			const mockResponse = makeEmbedResponse({
				embeddings: [
					[0.1, 0.2],
					[0.3, 0.4],
					[0.5, 0.6],
				],
			});
			setFetch(mockFetchSuccess(mockResponse));

			const client = new CohereEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedImageBatch([
				{ base64: "aW1n", mimeType: "image/jpeg" },
				{ base64: "aW1n", mimeType: "image/png" },
				{ base64: "aW1n", mimeType: "image/webp" },
			]);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.embeddings).toHaveLength(3);
				expect(result.value.embeddings[0]?.vector).toEqual([0.1, 0.2]);
				expect(result.value.embeddings[1]?.vector).toEqual([0.3, 0.4]);
				expect(result.value.embeddings[2]?.vector).toEqual([0.5, 0.6]);
				expect(result.value.model).toBe("embed-v4.0");
			}
		});

		test("should return empty result for empty input", async () => {
			const client = new CohereEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedImageBatch([]);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.embeddings).toHaveLength(0);
				expect(result.value.model).toBe("embed-v4.0");
			}
		});

		test("should send data URIs for all images", async () => {
			const fetchMock = mockFetchSuccess(
				makeEmbedResponse({
					embeddings: [[0.1], [0.2]],
				}),
			);
			setFetch(fetchMock);

			const client = new CohereEmbeddingClient({ apiKey: "test-key" });
			await client.embedImageBatch([
				{ base64: "YQ==", mimeType: "image/jpeg" },
				{ base64: "Yg==", mimeType: "image/png" },
			]);

			const body = JSON.parse(
				(fetchMock.mock.calls[0]?.[1] as RequestInit).body as string,
			) as Record<string, unknown>;
			expect(body["images"]).toEqual(["data:image/jpeg;base64,YQ==", "data:image/png;base64,Yg=="]);
		});
	});

	// -------------------------------------------------------------------------
	// embedText()
	// -------------------------------------------------------------------------

	describe("embedText", () => {
		test("should embed text for cross-modal search", async () => {
			const fetchMock = mockFetchSuccess(
				makeEmbedResponse({
					embeddings: [[0.1, 0.2, 0.3]],
				}),
			);
			setFetch(fetchMock);

			const client = new CohereEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedText("a cat sitting on a couch");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.vector).toEqual([0.1, 0.2, 0.3]);
				expect(result.value.model).toBe("embed-v4.0");
			}

			const body = JSON.parse(
				(fetchMock.mock.calls[0]?.[1] as RequestInit).body as string,
			) as Record<string, unknown>;
			expect(body["input_type"]).toBe("search_document");
			expect(body["texts"]).toEqual(["a cat sitting on a couch"]);
		});

		test("should use search_query input type when specified", async () => {
			const fetchMock = mockFetchSuccess(makeEmbedResponse());
			setFetch(fetchMock);

			const client = new CohereEmbeddingClient({ apiKey: "test-key" });
			await client.embedText("find images of cats", "search_query");

			const body = JSON.parse(
				(fetchMock.mock.calls[0]?.[1] as RequestInit).body as string,
			) as Record<string, unknown>;
			expect(body["input_type"]).toBe("search_query");
		});
	});

	// -------------------------------------------------------------------------
	// Error Handling
	// -------------------------------------------------------------------------

	describe("error handling", () => {
		test("should handle 401 authentication errors", async () => {
			setFetch(mockFetchError(401, '{"message": "Invalid API key"}'));

			const client = new CohereEmbeddingClient({ apiKey: "bad-key" });
			const result = await client.embedImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("COHERE_EMBEDDING_ERROR");
				expect(result.error.message).toContain("authentication failed");
			}
		});

		test("should handle 429 rate limit with retry", async () => {
			let callCount = 0;
			globalThis.fetch = mock(() => {
				callCount++;
				if (callCount <= 2) {
					return Promise.resolve(
						new Response('{"message": "Rate limited"}', {
							status: 429,
							headers: { "Retry-After": "1" },
						}),
					);
				}
				return Promise.resolve(
					new Response(JSON.stringify(makeEmbedResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			}) as unknown as typeof globalThis.fetch;

			const client = new CohereEmbeddingClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.embedImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(3);
		});

		test("should fail after max retries on rate limit", async () => {
			setFetch(
				mockFetchError(429, '{"message": "Rate limited"}', {
					"Retry-After": "1",
				}),
			);

			const client = new CohereEmbeddingClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.embedImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("COHERE_RATE_LIMIT");
				expect(result.error.message).toContain("rate limit");
				if (result.error.code === "COHERE_RATE_LIMIT") {
					expect(result.error.retryAfterMs).toBe(1_000);
				}
			}
		});

		test("should handle 500 server errors", async () => {
			setFetch(mockFetchError(500, "Internal Server Error"));

			const client = new CohereEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("COHERE_EMBEDDING_ERROR");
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
					new Response(JSON.stringify(makeEmbedResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			}) as unknown as typeof globalThis.fetch;

			const client = new CohereEmbeddingClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.embedImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(2);
		});

		test("should fail after max retries on network error", async () => {
			setFetch(mockFetchNetworkError("Connection refused"));

			const client = new CohereEmbeddingClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.embedImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("COHERE_EMBEDDING_ERROR");
				expect(result.error.message).toContain("Network error");
			}
		});

		test("should handle invalid response structure", async () => {
			setFetch(mockFetchSuccess({ invalid: "response" }));

			const client = new CohereEmbeddingClient({ apiKey: "test-key" });
			const result = await client.embedImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("COHERE_EMBEDDING_ERROR");
				expect(result.error.message).toContain("Invalid Cohere Embed response");
			}
		});
	});

	// -------------------------------------------------------------------------
	// Factory Function
	// -------------------------------------------------------------------------

	describe("createCohereEmbeddingClient", () => {
		test("should create client with defaults", () => {
			const client = createCohereEmbeddingClient("test-key");

			expect(client).toBeInstanceOf(CohereEmbeddingClient);
			expect(client.getModel()).toBe("embed-v4.0");
			expect(client.getDefaultDimensions()).toBe(1536);
		});

		test("should create client with custom options", () => {
			const client = createCohereEmbeddingClient("test-key", {
				defaultModel: "embed-v3.0",
				defaultDimensions: 768,
			});

			expect(client.getModel()).toBe("embed-v3.0");
			expect(client.getDefaultDimensions()).toBe(768);
		});
	});

	// -------------------------------------------------------------------------
	// Schema Validation
	// -------------------------------------------------------------------------

	describe("CohereEmbedResponseSchema", () => {
		test("should validate correct response with float embeddings", () => {
			const response = makeEmbedResponse();
			const result = CohereEmbedResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});

		test("should validate response with multiple embedding types", () => {
			const response = {
				id: "emb_multi",
				embeddings: {
					float: [[0.1, 0.2]],
					int8: [[1, 2]],
				},
			};
			const result = CohereEmbedResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});

		test("should reject response missing id", () => {
			const response = {
				embeddings: {
					float: [[0.1, 0.2]],
				},
			};
			const result = CohereEmbedResponseSchema.safeParse(response);

			expect(result.success).toBe(false);
		});

		test("should reject response missing embeddings", () => {
			const response = {
				id: "emb_missing",
			};
			const result = CohereEmbedResponseSchema.safeParse(response);

			expect(result.success).toBe(false);
		});
	});
});
