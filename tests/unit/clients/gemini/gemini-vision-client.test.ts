/**
 * Unit tests for Gemini Vision Client (via OpenRouter).
 *
 * Tests the GeminiVisionClient implementation against mocked fetch responses
 * using the OpenAI-compatible chat completions format.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
	GeminiVisionClient,
	createGeminiVisionClient,
} from "@my-second-brain/clients/gemini/gemini-vision-client";
import {
	ImageDescriptionSchema,
	OpenRouterResponseSchema,
} from "@my-second-brain/clients/gemini/schemas";

// =============================================================================
// Test Fixtures
// =============================================================================

function makeImageDescription(
	overrides?: Partial<{
		description: string;
		extractedText: string;
		objects: string[];
		layout: string;
		dominantColors: string[];
		imageType: string;
	}>,
) {
	return {
		description: overrides?.description ?? "A screenshot of a code editor showing TypeScript code",
		extractedText: overrides?.extractedText ?? "const x = 42;",
		objects: overrides?.objects ?? ["code editor", "syntax highlighting", "line numbers"],
		layout: overrides?.layout ?? "Full-screen IDE with sidebar navigation",
		dominantColors: overrides?.dominantColors ?? ["dark gray", "blue", "white"],
		imageType: overrides?.imageType ?? "screenshot",
	};
}

function makeOpenRouterResponse(opts?: {
	description?: ReturnType<typeof makeImageDescription>;
	promptTokens?: number;
	completionTokens?: number;
	totalTokens?: number;
	finishReason?: string;
}) {
	const description = opts?.description ?? makeImageDescription();

	return {
		id: "chatcmpl-test",
		choices: [
			{
				message: {
					role: "assistant",
					content: JSON.stringify(description),
				},
				finish_reason: opts?.finishReason ?? "stop",
				index: 0,
			},
		],
		usage: {
			prompt_tokens: opts?.promptTokens ?? 500,
			completion_tokens: opts?.completionTokens ?? 200,
			total_tokens: opts?.totalTokens ?? 700,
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

describe("GeminiVisionClient", () => {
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
			const client = new GeminiVisionClient({ apiKey: "test-key" });

			expect(client.getModel()).toBe("google/gemini-3-flash-preview");
		});

		test("should accept custom model", () => {
			const client = new GeminiVisionClient({
				apiKey: "test-key",
				model: "google/gemini-2.5-pro",
			});

			expect(client.getModel()).toBe("google/gemini-2.5-pro");
		});
	});

	// -------------------------------------------------------------------------
	// analyzeImage()
	// -------------------------------------------------------------------------

	describe("analyzeImage", () => {
		test("should return structured description for base64 image", async () => {
			globalThis.fetch = mockFetchSuccess(makeOpenRouterResponse());

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.description.description).toContain("screenshot");
				expect(result.value.description.imageType).toBe("screenshot");
				expect(result.value.description.objects).toHaveLength(3);
				expect(result.value.description.extractedText).toBe("const x = 42;");
				expect(result.value.model).toBe("google/gemini-3-flash-preview");
				expect(result.value.totalTokens).toBe(700);
			}
		});

		test("should send correct request body and headers", async () => {
			const fetchMock = mockFetchSuccess(makeOpenRouterResponse());
			globalThis.fetch = fetchMock;

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			await client.analyzeImage("aW1hZ2VkYXRh", "image/png");

			expect(fetchMock).toHaveBeenCalledTimes(1);
			const mockRef = fetchMock as unknown as ReturnType<typeof mock>;
			const call = mockRef.mock.calls[0]!;
			const url = call[0] as string;
			const options = call[1] as RequestInit;

			expect(url).toContain("openrouter.ai");
			expect(url).not.toContain("generativelanguage.googleapis.com");
			expect(options.method).toBe("POST");

			const headers = options.headers as Record<string, string>;
			expect(headers["Authorization"]).toBe("Bearer test-key");
			expect(headers["Content-Type"]).toBe("application/json");

			// eslint-disable-next-line @typescript-eslint/no-explicit-any -- deeply nested API body assertion
			const body = JSON.parse(options.body as string) as any;
			expect(body.model).toBe("google/gemini-3-flash-preview");
			expect(body.messages).toHaveLength(2);
			expect(body.messages[0].role).toBe("system");
			expect(body.messages[0].content).toBeDefined();
			expect(body.messages[1].role).toBe("user");
			expect(body.messages[1].content).toHaveLength(2);
			expect(body.messages[1].content[0].type).toBe("image_url");
			expect(body.messages[1].content[0].image_url.url).toContain(
				"data:image/png;base64,aW1hZ2VkYXRh",
			);
			expect(body.messages[1].content[1].type).toBe("text");
			expect(body.response_format).toBeDefined();
		});

		test("should handle description without optional fields", async () => {
			const description = {
				description: "A simple photo",
				objects: ["sky", "tree"],
				imageType: "photo",
			};
			globalThis.fetch = mockFetchSuccess(
				makeOpenRouterResponse({
					description: description as ReturnType<typeof makeImageDescription>,
				}),
			);

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.description.description).toBe("A simple photo");
				expect(result.value.description.extractedText).toBeUndefined();
				expect(result.value.description.layout).toBeUndefined();
			}
		});

		test("should return error when no choices in response", async () => {
			globalThis.fetch = mockFetchSuccess({
				choices: [],
				usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
			});

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_VISION_ERROR");
				expect(result.error.message).toContain("No content returned");
			}
		});

		test("should return error when response is blocked by content filter", async () => {
			const response = {
				choices: [
					{
						message: { role: "assistant", content: "" },
						finish_reason: "content_filter",
						index: 0,
					},
				],
				usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
			};
			globalThis.fetch = mockFetchSuccess(response);

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_SAFETY_BLOCKED");
			}
		});

		test("should return error when content is null in response", async () => {
			const response = {
				choices: [
					{
						message: { role: "assistant", content: null },
						finish_reason: "stop",
						index: 0,
					},
				],
				usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
			};
			globalThis.fetch = mockFetchSuccess(response);

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_VISION_ERROR");
				expect(result.error.message).toContain("No text content");
			}
		});

		test("should return error for invalid JSON in response text", async () => {
			const response = {
				choices: [
					{
						message: { role: "assistant", content: "This is not JSON" },
						finish_reason: "stop",
						index: 0,
					},
				],
				usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
			};
			globalThis.fetch = mockFetchSuccess(response);

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_VISION_ERROR");
				expect(result.error.message).toContain("Failed to parse");
			}
		});

		test("should return error for invalid description structure", async () => {
			const response = {
				choices: [
					{
						message: { role: "assistant", content: JSON.stringify({ foo: "bar" }) },
						finish_reason: "stop",
						index: 0,
					},
				],
				usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
			};
			globalThis.fetch = mockFetchSuccess(response);

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_VISION_ERROR");
				expect(result.error.message).toContain("Invalid image description structure");
			}
		});
	});

	// -------------------------------------------------------------------------
	// analyzeImageFromUrl()
	// -------------------------------------------------------------------------

	describe("analyzeImageFromUrl", () => {
		test("should download image and analyze it", async () => {
			const imageBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]); // JPEG header
			let callCount = 0;

			globalThis.fetch = mock((url: string | URL | Request) => {
				callCount++;
				const urlStr =
					typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;

				if (urlStr.includes("example.com/image.jpg")) {
					return Promise.resolve(
						new Response(imageBytes, {
							status: 200,
							headers: { "Content-Type": "image/jpeg" },
						}),
					);
				}

				// OpenRouter API call
				return Promise.resolve(
					new Response(JSON.stringify(makeOpenRouterResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			}) as unknown as typeof globalThis.fetch;

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImageFromUrl("https://example.com/image.jpg");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(2); // download + OpenRouter API
		});

		test("should return error when download fails", async () => {
			globalThis.fetch = mock(() =>
				Promise.resolve(new Response("Not Found", { status: 404 })),
			) as unknown as typeof globalThis.fetch;

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImageFromUrl("https://example.com/missing.jpg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_VISION_ERROR");
				expect(result.error.message).toContain("Failed to download");
			}
		});

		test("should return error when URL returns non-image content", async () => {
			globalThis.fetch = mock(() =>
				Promise.resolve(
					new Response("<html>not an image</html>", {
						status: 200,
						headers: { "Content-Type": "text/html" },
					}),
				),
			) as unknown as typeof globalThis.fetch;

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImageFromUrl("https://example.com/page.html");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_VISION_ERROR");
				expect(result.error.message).toContain("did not return an image");
			}
		});
	});

	// -------------------------------------------------------------------------
	// Error Handling
	// -------------------------------------------------------------------------

	describe("error handling", () => {
		test("should handle 401 authentication errors", async () => {
			globalThis.fetch = mockFetchError(
				401,
				'{"error": {"message": "Invalid API key", "code": 401}}',
			);

			const client = new GeminiVisionClient({ apiKey: "bad-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_AUTH_ERROR");
				expect(result.error.message).toContain("authentication failed");
			}
		});

		test("should handle 403 forbidden errors", async () => {
			globalThis.fetch = mockFetchError(403, '{"error": {"message": "Forbidden", "code": 403}}');

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_AUTH_ERROR");
			}
		});

		test("should handle 429 rate limit with retry", async () => {
			let callCount = 0;
			globalThis.fetch = mock(() => {
				callCount++;
				if (callCount <= 2) {
					return Promise.resolve(
						new Response('{"error": {"message": "Rate limited", "code": 429}}', {
							status: 429,
							headers: { "Retry-After": "1" },
						}),
					);
				}
				return Promise.resolve(
					new Response(JSON.stringify(makeOpenRouterResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			}) as unknown as typeof globalThis.fetch;

			const client = new GeminiVisionClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(3);
		});

		test("should fail after max retries on rate limit", async () => {
			globalThis.fetch = mockFetchError(
				429,
				'{"error": {"message": "Rate limited", "code": 429}}',
				{
					"Retry-After": "1",
				},
			);

			const client = new GeminiVisionClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_VISION_ERROR");
				expect(result.error.message).toContain("rate limit");
			}
		});

		test("should handle 500 server errors", async () => {
			globalThis.fetch = mockFetchError(500, "Internal Server Error");

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_VISION_ERROR");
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
					new Response(JSON.stringify(makeOpenRouterResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			}) as unknown as typeof globalThis.fetch;

			const client = new GeminiVisionClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(2);
		});

		test("should fail after max retries on network error", async () => {
			globalThis.fetch = mockFetchNetworkError("Connection refused");

			const client = new GeminiVisionClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_VISION_ERROR");
				expect(result.error.message).toContain("Network error");
			}
		});

		test("should handle invalid response structure", async () => {
			globalThis.fetch = mockFetchSuccess({ invalid: "response" });

			const client = new GeminiVisionClient({ apiKey: "test-key" });
			const result = await client.analyzeImage("dGVzdA==", "image/jpeg");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("GEMINI_VISION_ERROR");
			}
		});
	});

	// -------------------------------------------------------------------------
	// Factory Function
	// -------------------------------------------------------------------------

	describe("createGeminiVisionClient", () => {
		test("should create client with defaults", () => {
			const client = createGeminiVisionClient("test-key");

			expect(client).toBeInstanceOf(GeminiVisionClient);
			expect(client.getModel()).toBe("google/gemini-3-flash-preview");
		});

		test("should create client with custom model", () => {
			const client = createGeminiVisionClient("test-key", {
				model: "google/gemini-2.5-pro",
			});

			expect(client.getModel()).toBe("google/gemini-2.5-pro");
		});
	});

	// -------------------------------------------------------------------------
	// Schema Validation
	// -------------------------------------------------------------------------

	describe("OpenRouterResponseSchema", () => {
		test("should validate correct response", () => {
			const response = makeOpenRouterResponse();
			const result = OpenRouterResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});

		test("should validate response with usage information", () => {
			const response = {
				choices: [
					{
						message: { role: "assistant", content: '{"ok":true}' },
						finish_reason: "stop",
						index: 0,
					},
				],
				usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
			};
			const result = OpenRouterResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});

		test("should validate minimal response (no usage)", () => {
			const response = {
				choices: [
					{
						message: { role: "assistant", content: "hello" },
						finish_reason: "stop",
					},
				],
			};
			const result = OpenRouterResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});
	});

	describe("ImageDescriptionSchema", () => {
		test("should validate complete description", () => {
			const description = makeImageDescription();
			const result = ImageDescriptionSchema.safeParse(description);

			expect(result.success).toBe(true);
		});

		test("should validate minimal description", () => {
			const description = {
				description: "A photo",
				objects: [],
				imageType: "photo",
			};
			const result = ImageDescriptionSchema.safeParse(description);

			expect(result.success).toBe(true);
		});

		test("should reject description with invalid imageType", () => {
			const description = {
				description: "A photo",
				objects: [],
				imageType: "invalid_type",
			};
			const result = ImageDescriptionSchema.safeParse(description);

			expect(result.success).toBe(false);
		});

		test("should reject description missing required fields", () => {
			const description = { description: "A photo" };
			const result = ImageDescriptionSchema.safeParse(description);

			expect(result.success).toBe(false);
		});
	});
});
