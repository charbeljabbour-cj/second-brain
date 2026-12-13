/**
 * Unit tests for Reducto Document Parsing Client.
 *
 * Tests the ReductoClient implementation against mocked fetch responses.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
	ReductoClient,
	createReductoClient,
} from "@my-second-brain/clients/reducto/reducto-client";
import {
	ParseBlockSchema,
	ParseChunkSchema,
	ReductoParseResponseSchema,
} from "@my-second-brain/clients/reducto/schemas";

// =============================================================================
// Test Fixtures
// =============================================================================

function makeParseBlock(
	overrides?: Partial<{
		type: string;
		content: string;
		image_url: string;
		confidence: number;
		bbox: { left: number; top: number; width: number; height: number; page: number };
	}>,
) {
	return {
		type: overrides?.type ?? "Text",
		content: overrides?.content ?? "This is a paragraph of text from the document.",
		...(overrides?.image_url !== undefined && { image_url: overrides.image_url }),
		...(overrides?.confidence !== undefined && { confidence: overrides.confidence }),
		...(overrides?.bbox !== undefined && { bbox: overrides.bbox }),
	};
}

function makeParseChunk(
	overrides?: Partial<{
		content: string;
		embed: string;
		blocks: ReturnType<typeof makeParseBlock>[];
	}>,
) {
	return {
		content: overrides?.content ?? "This is a paragraph of text from the document.",
		...(overrides?.embed !== undefined && { embed: overrides.embed }),
		blocks: overrides?.blocks ?? [makeParseBlock()],
	};
}

function makeParseResponse(opts?: {
	jobId?: string;
	duration?: number;
	pageCount?: number;
	chunks?: ReturnType<typeof makeParseChunk>[];
}) {
	return {
		job_id: opts?.jobId ?? "job_abc123",
		duration: opts?.duration ?? 2.5,
		usage: {
			num_pages: opts?.pageCount ?? 3,
		},
		result: {
			chunks: opts?.chunks ?? [
				makeParseChunk(),
				makeParseChunk({
					content: "| Column A | Column B |\n|---|---|\n| value 1 | value 2 |",
					blocks: [
						makeParseBlock({
							type: "Table",
							content: "| Column A | Column B |\n|---|---|\n| value 1 | value 2 |",
							bbox: { left: 0, top: 100, width: 400, height: 200, page: 1 },
						}),
					],
				}),
				makeParseChunk({
					content: "Figure 1: Architecture diagram",
					blocks: [
						makeParseBlock({
							type: "Figure",
							content: "Figure 1: Architecture diagram",
							image_url: "https://reducto-images.example.com/fig1.png",
							bbox: { left: 50, top: 300, width: 500, height: 400, page: 2 },
						}),
					],
				}),
			],
		},
	};
}

function mockFetchSuccess(body: unknown): typeof globalThis.fetch {
	return mock(() =>
		Promise.resolve(
			new Response(JSON.stringify(body), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		),
	) as unknown as typeof globalThis.fetch;
}

function mockFetchError(
	status: number,
	body: string,
	headers?: Record<string, string>,
): typeof globalThis.fetch {
	return mock(() =>
		Promise.resolve(
			new Response(body, {
				status,
				headers: { "Content-Type": "application/json", ...headers },
			}),
		),
	) as unknown as typeof globalThis.fetch;
}

function mockFetchNetworkError(message: string): typeof globalThis.fetch {
	return mock(() => Promise.reject(new Error(message))) as unknown as typeof globalThis.fetch;
}

// =============================================================================
// Tests
// =============================================================================

describe("ReductoClient", () => {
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
			const client = createReductoClient("test-key");
			expect(client).toBeInstanceOf(ReductoClient);
		});

		test("should accept custom base URL", () => {
			const client = createReductoClient("test-key", {
				baseUrl: "https://custom.reducto.ai",
			});
			expect(client).toBeInstanceOf(ReductoClient);
		});
	});

	// -------------------------------------------------------------------------
	// parse() - Synchronous Parsing
	// -------------------------------------------------------------------------

	describe("parse", () => {
		test("should parse document and return chunks", async () => {
			globalThis.fetch = mockFetchSuccess(makeParseResponse());

			const client = new ReductoClient({ apiKey: "test-key" });
			const result = await client.parse("https://example.com/document.pdf");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.jobId).toBe("job_abc123");
				expect(result.value.durationSec).toBe(2.5);
				expect(result.value.pageCount).toBe(3);
				expect(result.value.chunks).toHaveLength(3);
			}
		});

		test("should send correct request body with options", async () => {
			const fetchMock = mockFetchSuccess(makeParseResponse());
			globalThis.fetch = fetchMock;

			const client = new ReductoClient({ apiKey: "test-key" });
			await client.parse("https://example.com/doc.pdf", {
				chunkMode: "variable",
				summarizeFigures: true,
				tableOutputFormat: "md",
				returnImages: ["figure"],
			});

			expect(fetchMock).toHaveBeenCalledTimes(1);
			const mockRef = fetchMock as unknown as ReturnType<typeof mock>;
			const call = mockRef.mock.calls[0]!;
			const url = call[0] as string;
			const options = call[1] as RequestInit;

			expect(url).toContain("platform.reducto.ai/parse");
			expect(options.method).toBe("POST");

			const headers = options.headers as Record<string, string>;
			expect(headers["Authorization"]).toBe("Bearer test-key");
			expect(headers["Content-Type"]).toBe("application/json");

			const body = JSON.parse(options.body as string) as { input: string };
			expect(body.input).toBe("https://example.com/doc.pdf");
		});

		test("should handle URL result for large documents", async () => {
			// First call returns URL result, second call fetches the actual result
			let callCount = 0;
			globalThis.fetch = mock((url: string | URL | Request) => {
				callCount++;
				const urlStr =
					typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;

				if (urlStr.includes("platform.reducto.ai/parse")) {
					const urlResult = {
						job_id: "job_large",
						duration: 10.5,
						usage: { num_pages: 50 },
						result: {
							url: "https://presigned.s3.example.com/result.json",
							type: "url",
						},
					};
					return Promise.resolve(
						new Response(JSON.stringify(urlResult), {
							status: 200,
							headers: { "Content-Type": "application/json" },
						}),
					);
				}

				// Presigned URL fetch
				const fullResult = { chunks: [makeParseChunk()] };
				return Promise.resolve(
					new Response(JSON.stringify(fullResult), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			}) as unknown as typeof globalThis.fetch;

			const client = new ReductoClient({ apiKey: "test-key" });
			const result = await client.parse("https://example.com/large-doc.pdf");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.jobId).toBe("job_large");
				expect(result.value.pageCount).toBe(50);
				expect(result.value.chunks).toHaveLength(1);
			}
			expect(callCount).toBe(2);
		});

		test("should return chunks with various block types", async () => {
			const chunks = [
				makeParseChunk({
					content: "# Document Title",
					blocks: [makeParseBlock({ type: "Title", content: "Document Title" })],
				}),
				makeParseChunk({
					content: "Section content here",
					blocks: [
						makeParseBlock({ type: "SectionHeader", content: "Section 1" }),
						makeParseBlock({ type: "Text", content: "Section content here" }),
					],
				}),
			];

			globalThis.fetch = mockFetchSuccess(makeParseResponse({ chunks }));

			const client = new ReductoClient({ apiKey: "test-key" });
			const result = await client.parse("https://example.com/doc.pdf");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.chunks).toHaveLength(2);
				expect(result.value.chunks[0]?.blocks[0]?.type).toBe("Title");
				expect(result.value.chunks[1]?.blocks).toHaveLength(2);
			}
		});
	});

	// -------------------------------------------------------------------------
	// Error Handling
	// -------------------------------------------------------------------------

	describe("error handling", () => {
		test("should handle 401 authentication errors", async () => {
			globalThis.fetch = mockFetchError(401, '{"detail": "Invalid API key"}');

			const client = new ReductoClient({ apiKey: "bad-key" });
			const result = await client.parse("https://example.com/doc.pdf");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("REDUCTO_AUTH_ERROR");
				expect(result.error.message).toContain("authentication failed");
			}
		});

		test("should handle 403 forbidden errors", async () => {
			globalThis.fetch = mockFetchError(403, '{"detail": "Forbidden"}');

			const client = new ReductoClient({ apiKey: "test-key" });
			const result = await client.parse("https://example.com/doc.pdf");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("REDUCTO_AUTH_ERROR");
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
					new Response(JSON.stringify(makeParseResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			}) as unknown as typeof globalThis.fetch;

			const client = new ReductoClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.parse("https://example.com/doc.pdf");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(3);
		});

		test("should fail after max retries on rate limit", async () => {
			globalThis.fetch = mockFetchError(429, '{"detail": "Rate limited"}', {
				"Retry-After": "1",
			});

			const client = new ReductoClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.parse("https://example.com/doc.pdf");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("REDUCTO_RATE_LIMIT");
			}
		});

		test("should handle 500 server errors", async () => {
			globalThis.fetch = mockFetchError(500, "Internal Server Error");

			const client = new ReductoClient({ apiKey: "test-key" });
			const result = await client.parse("https://example.com/doc.pdf");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("REDUCTO_PARSE_ERROR");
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
					new Response(JSON.stringify(makeParseResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			}) as unknown as typeof globalThis.fetch;

			const client = new ReductoClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.parse("https://example.com/doc.pdf");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(2);
		});

		test("should fail after max retries on network error", async () => {
			globalThis.fetch = mockFetchNetworkError("Connection refused");

			const client = new ReductoClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.parse("https://example.com/doc.pdf");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("REDUCTO_PARSE_ERROR");
				expect(result.error.message).toContain("Network error");
			}
		});

		test("should handle invalid response structure", async () => {
			globalThis.fetch = mockFetchSuccess({ invalid: "response" });

			const client = new ReductoClient({ apiKey: "test-key" });
			const result = await client.parse("https://example.com/doc.pdf");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("REDUCTO_PARSE_ERROR");
				expect(result.error.message).toContain("Invalid Reducto response");
			}
		});
	});

	// -------------------------------------------------------------------------
	// Schema Validation
	// -------------------------------------------------------------------------

	describe("ParseBlockSchema", () => {
		test("should validate text block", () => {
			const block = makeParseBlock({ type: "Text" });
			const result = ParseBlockSchema.safeParse(block);
			expect(result.success).toBe(true);
		});

		test("should validate table block", () => {
			const block = makeParseBlock({ type: "Table" });
			const result = ParseBlockSchema.safeParse(block);
			expect(result.success).toBe(true);
		});

		test("should validate figure block with image URL", () => {
			const block = makeParseBlock({
				type: "Figure",
				image_url: "https://example.com/fig.png",
				bbox: { left: 0, top: 0, width: 100, height: 100, page: 1 },
			});
			const result = ParseBlockSchema.safeParse(block);
			expect(result.success).toBe(true);
		});

		test("should normalize nullable image URL and string confidence", () => {
			const result = ParseBlockSchema.safeParse({
				type: "Figure",
				content: "Architecture diagram",
				image_url: null,
				confidence: "0.92",
				bbox: { left: "1", top: "2", width: "300", height: "400", page: "5" },
			});

			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data.image_url).toBeUndefined();
				expect(result.data.confidence).toBe(0.92);
				expect(result.data.bbox?.page).toBe(5);
			}
		});

		test("should normalize spaced block types and NaN confidence", () => {
			const result = ParseBlockSchema.safeParse({
				type: "List Item",
				content: "Provisioning requirements",
				confidence: "NaN",
			});

			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data.type).toBe("ListItem");
				expect(result.data.confidence).toBeUndefined();
			}
		});

		test("should normalize optional confidence values that coerce to NaN", () => {
			const result = ParseBlockSchema.safeParse({
				type: "Text",
				content: "Provisioning requirements",
				confidence: {},
			});

			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data.confidence).toBeUndefined();
			}
		});

		test("should validate all block types", () => {
			const blockTypes = [
				"Header",
				"Footer",
				"Title",
				"SectionHeader",
				"PageNumber",
				"ListItem",
				"Figure",
				"Table",
				"KeyValue",
				"Text",
				"Comment",
				"Signature",
			];

			for (const type of blockTypes) {
				const block = makeParseBlock({ type });
				const result = ParseBlockSchema.safeParse(block);
				expect(result.success).toBe(true);
			}
		});
	});

	describe("ParseChunkSchema", () => {
		test("should validate chunk with content and blocks", () => {
			const chunk = makeParseChunk();
			const result = ParseChunkSchema.safeParse(chunk);
			expect(result.success).toBe(true);
		});

		test("should validate chunk with embed text", () => {
			const chunk = makeParseChunk({
				content: "Full content",
				embed: "Optimized embed text",
			});
			const result = ParseChunkSchema.safeParse(chunk);
			expect(result.success).toBe(true);
		});

		test("should validate chunk with empty blocks", () => {
			const chunk = makeParseChunk({ blocks: [] });
			const result = ParseChunkSchema.safeParse(chunk);
			expect(result.success).toBe(true);
		});

		test("should normalize nullable enriched text", () => {
			const result = ParseChunkSchema.safeParse({
				content: "Chunk text",
				enriched: null,
				blocks: [],
			});

			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data.enriched).toBeUndefined();
			}
		});
	});

	describe("ReductoParseResponseSchema", () => {
		test("should validate complete parse response", () => {
			const response = makeParseResponse();
			const result = ReductoParseResponseSchema.safeParse(response);
			expect(result.success).toBe(true);
		});

		test("should validate response without usage", () => {
			const response = {
				job_id: "job_123",
				duration: 1.5,
				result: { chunks: [] },
			};
			const result = ReductoParseResponseSchema.safeParse(response);
			expect(result.success).toBe(true);
		});

		test("should validate Reducto full responses with nullable fields", () => {
			const response = {
				job_id: "job_real_pdf",
				duration: "12.5",
				pdf_url: null,
				usage: { num_pages: "24" },
				result: {
					type: "full",
					chunks: [
						{
							content: "State of Infrastructure-as-Code report",
							enriched: null,
							blocks: [
								{
									type: "Figure",
									content: "Report cover",
									image_url: null,
									confidence: "0.88",
								},
								{
									type: "Section Header",
									content: "Executive summary",
									confidence: Number.NaN,
								},
							],
						},
					],
				},
			};

			const result = ReductoParseResponseSchema.safeParse(response);
			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data.duration).toBe(12.5);
				expect(result.data.pdf_url).toBeUndefined();
				expect(result.data.usage?.num_pages).toBe(24);
				const chunk = result.data.result.type === "url" ? undefined : result.data.result.chunks[0];
				expect(chunk?.enriched).toBeUndefined();
				expect(chunk?.blocks[0]?.confidence).toBe(0.88);
				expect(chunk?.blocks[0]?.image_url).toBeUndefined();
				expect(chunk?.blocks[1]?.type).toBe("SectionHeader");
				expect(chunk?.blocks[1]?.confidence).toBeUndefined();
			}
		});
	});

	// -------------------------------------------------------------------------
	// Factory Function
	// -------------------------------------------------------------------------

	describe("createReductoClient", () => {
		test("should create client with defaults", () => {
			const client = createReductoClient("test-key");
			expect(client).toBeInstanceOf(ReductoClient);
		});

		test("should create client with custom base URL", () => {
			const client = createReductoClient("test-key", {
				baseUrl: "https://custom.reducto.ai",
			});
			expect(client).toBeInstanceOf(ReductoClient);
		});
	});
});
