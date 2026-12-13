/**
 * Unit tests for Deepgram Transcription Client.
 *
 * Tests the DeepgramTranscriptionClient implementation against mocked fetch responses.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
	DeepgramTranscriptionClient,
	DeepgramTranscriptionResponseSchema,
	createDeepgramClient,
} from "../../../../packages/clients/src/deepgram/index.ts";

// =============================================================================
// Test Fixtures
// =============================================================================

function makeTranscriptionResponse(opts?: {
	transcript?: string;
	confidence?: number;
	duration?: number;
	requestId?: string;
	words?: Array<{
		word: string;
		start: number;
		end: number;
		confidence: number;
		speaker?: number;
		punctuated_word?: string;
	}>;
	utterances?: Array<{
		start: number;
		end: number;
		confidence: number;
		channel: number;
		transcript: string;
		speaker?: number;
		words: Array<{
			word: string;
			start: number;
			end: number;
			confidence: number;
			speaker?: number;
			punctuated_word?: string;
		}>;
	}>;
}) {
	const transcript = opts?.transcript ?? "Hello world, this is a test.";
	const words = opts?.words ?? [
		{ word: "hello", start: 0.0, end: 0.5, confidence: 0.99, punctuated_word: "Hello", speaker: 0 },
		{
			word: "world",
			start: 0.5,
			end: 1.0,
			confidence: 0.98,
			punctuated_word: "world,",
			speaker: 0,
		},
		{ word: "this", start: 1.2, end: 1.5, confidence: 0.97, punctuated_word: "this", speaker: 0 },
		{ word: "is", start: 1.5, end: 1.7, confidence: 0.99, punctuated_word: "is", speaker: 0 },
		{ word: "a", start: 1.7, end: 1.8, confidence: 0.98, punctuated_word: "a", speaker: 0 },
		{ word: "test", start: 1.8, end: 2.2, confidence: 0.99, punctuated_word: "test.", speaker: 0 },
	];

	return {
		metadata: {
			request_id: opts?.requestId ?? "req_test_123",
			duration: opts?.duration ?? 2.5,
			channels: 1,
			models: ["nova-3"],
		},
		results: {
			channels: [
				{
					alternatives: [
						{
							transcript,
							confidence: opts?.confidence ?? 0.98,
							words,
						},
					],
				},
			],
			...(opts?.utterances !== undefined && { utterances: opts.utterances }),
		},
	};
}

function makeMultiSpeakerResponse() {
	return makeTranscriptionResponse({
		transcript: "Hey how are you? I'm doing great thanks.",
		duration: 5.0,
		utterances: [
			{
				start: 0.0,
				end: 2.0,
				confidence: 0.97,
				channel: 0,
				transcript: "Hey how are you?",
				speaker: 0,
				words: [
					{
						word: "hey",
						start: 0.0,
						end: 0.3,
						confidence: 0.99,
						punctuated_word: "Hey",
						speaker: 0,
					},
					{
						word: "how",
						start: 0.3,
						end: 0.6,
						confidence: 0.98,
						punctuated_word: "how",
						speaker: 0,
					},
					{
						word: "are",
						start: 0.6,
						end: 0.8,
						confidence: 0.99,
						punctuated_word: "are",
						speaker: 0,
					},
					{
						word: "you",
						start: 0.8,
						end: 1.2,
						confidence: 0.97,
						punctuated_word: "you?",
						speaker: 0,
					},
				],
			},
			{
				start: 2.5,
				end: 5.0,
				confidence: 0.96,
				channel: 0,
				transcript: "I'm doing great thanks.",
				speaker: 1,
				words: [
					{
						word: "i'm",
						start: 2.5,
						end: 2.8,
						confidence: 0.98,
						punctuated_word: "I'm",
						speaker: 1,
					},
					{
						word: "doing",
						start: 2.8,
						end: 3.2,
						confidence: 0.99,
						punctuated_word: "doing",
						speaker: 1,
					},
					{
						word: "great",
						start: 3.2,
						end: 3.6,
						confidence: 0.97,
						punctuated_word: "great",
						speaker: 1,
					},
					{
						word: "thanks",
						start: 3.6,
						end: 4.2,
						confidence: 0.98,
						punctuated_word: "thanks.",
						speaker: 1,
					},
				],
			},
		],
	});
}

function mockFetchSuccess(body: unknown) {
	const fn = mock(() =>
		Promise.resolve(
			new Response(JSON.stringify(body), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		),
	) as unknown as typeof globalThis.fetch;
	return fn;
}

function mockFetchError(status: number, body: string, headers?: Record<string, string>) {
	const fn = mock(() =>
		Promise.resolve(
			new Response(body, {
				status,
				headers: { "Content-Type": "application/json", ...headers },
			}),
		),
	) as unknown as typeof globalThis.fetch;
	return fn;
}

// =============================================================================
// Tests
// =============================================================================

describe("DeepgramTranscriptionClient", () => {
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
		test("rejects plaintext API endpoints before sending audio", () => {
			expect(
				() =>
					new DeepgramTranscriptionClient({ apiKey: "test-key", baseUrl: "http://localhost/v1" }),
			).toThrow("HTTPS");
		});

		test("should create client with default configuration", () => {
			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			expect(client.getModel()).toBe("nova-3");
		});

		test("should accept custom model", () => {
			const client = new DeepgramTranscriptionClient({
				apiKey: "test-key",
				defaultModel: "nova-2",
			});
			expect(client.getModel()).toBe("nova-2");
		});
	});

	// -------------------------------------------------------------------------
	// transcribeUrl()
	// -------------------------------------------------------------------------

	describe("transcribeUrl", () => {
		test("should return transcription result for audio URL", async () => {
			globalThis.fetch = mockFetchSuccess(makeTranscriptionResponse());

			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			const result = await client.transcribeUrl("https://example.com/audio.mp3");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.transcript).toBe("Hello world, this is a test.");
				expect(result.value.confidence).toBe(0.98);
				expect(result.value.durationSec).toBe(2.5);
				expect(result.value.model).toBe("nova-3");
				expect(result.value.requestId).toBe("req_test_123");
			}
		});

		test("should send correct request with URL body", async () => {
			let capturedUrl = "";
			let capturedOptions: RequestInit | undefined;
			globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
				capturedUrl = String(url);
				capturedOptions = init;
				return new Response(JSON.stringify(makeTranscriptionResponse()), {
					status: 200,
					headers: { "Content-Type": "application/json" },
				});
			}) as typeof globalThis.fetch;

			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			await client.transcribeUrl("https://example.com/audio.mp3");

			expect(capturedUrl).toContain("https://api.deepgram.com/v1/listen");
			expect(capturedUrl).toContain("model=nova-3");
			expect(capturedUrl).toContain("smart_format=true");
			expect(capturedUrl).toContain("punctuate=true");
			expect(capturedUrl).toContain("diarize=true");
			expect(capturedUrl).toContain("utterances=true");

			const headers = capturedOptions?.headers as Record<string, string>;
			expect(headers["Authorization"]).toBe("Token test-key");
			expect(headers["Content-Type"]).toBe("application/json");

			const body = JSON.parse(capturedOptions?.body as string) as { url: string };
			expect(body.url).toBe("https://example.com/audio.mp3");
		});

		test("should pass language parameter when specified", async () => {
			let capturedUrl = "";
			const fetchFn = mock((url: string | URL | Request) => {
				capturedUrl = String(url);
				return Promise.resolve(
					new Response(JSON.stringify(makeTranscriptionResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});
			globalThis.fetch = fetchFn as unknown as typeof globalThis.fetch;

			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			await client.transcribeUrl("https://example.com/audio.mp3", { language: "fr" });

			expect(capturedUrl).toContain("language=fr");
			expect(capturedUrl).not.toContain("detect_language");
		});

		test("should enable language detection when no language specified", async () => {
			let capturedUrl = "";
			const fetchFn = mock((url: string | URL | Request) => {
				capturedUrl = String(url);
				return Promise.resolve(
					new Response(JSON.stringify(makeTranscriptionResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});
			globalThis.fetch = fetchFn as unknown as typeof globalThis.fetch;

			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			await client.transcribeUrl("https://example.com/audio.mp3");

			expect(capturedUrl).toContain("detect_language=true");
		});

		test("should extract segments from utterances with speaker labels", async () => {
			globalThis.fetch = mockFetchSuccess(makeMultiSpeakerResponse());

			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			const result = await client.transcribeUrl("https://example.com/audio.mp3");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.segments).toHaveLength(2);
				expect(result.value.segments[0]?.text).toBe("Hey how are you?");
				expect(result.value.segments[0]?.speaker).toBe("Speaker 0");
				expect(result.value.segments[0]?.start).toBe(0.0);
				expect(result.value.segments[0]?.end).toBe(2.0);
				expect(result.value.segments[1]?.text).toBe("I'm doing great thanks.");
				expect(result.value.segments[1]?.speaker).toBe("Speaker 1");
				expect(result.value.speakerCount).toBe(2);
			}
		});

		test("should fall back to word-based segments when no utterances", async () => {
			globalThis.fetch = mockFetchSuccess(makeTranscriptionResponse());

			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			const result = await client.transcribeUrl("https://example.com/audio.mp3");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.segments.length).toBeGreaterThan(0);
				// All words have speaker 0, so should be one segment
				expect(result.value.segments[0]?.text).toContain("Hello");
			}
		});
	});

	// -------------------------------------------------------------------------
	// transcribeBuffer()
	// -------------------------------------------------------------------------

	describe("transcribeBuffer", () => {
		test("requires PQ TLS for uploaded audio and prevents connection reuse and redirects", async () => {
			const fetchFn = mockFetchSuccess(makeTranscriptionResponse());
			globalThis.fetch = fetchFn;
			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			await client.transcribeBuffer(new ArrayBuffer(8), "audio/wav");
			expect(fetchFn).toHaveBeenCalledWith(
				expect.stringContaining("https://api.deepgram.com/v1/listen?"),
				expect.objectContaining({
					redirect: "error",
					keepalive: false,
					tls: {
						minVersion: 0x0304,
						ecdhCurve: "X25519MLKEM768",
						rejectUnauthorized: true,
					},
				}),
			);
		});

		test("should send buffer with correct content type", async () => {
			let capturedOptions: RequestInit | undefined;
			const fetchFn = mock((_url: string | URL | Request, init?: RequestInit) => {
				capturedOptions = init;
				return Promise.resolve(
					new Response(JSON.stringify(makeTranscriptionResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});
			globalThis.fetch = fetchFn as unknown as typeof globalThis.fetch;

			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			const buffer = new ArrayBuffer(8);
			await client.transcribeBuffer(buffer, "audio/wav");

			expect(capturedOptions).toBeDefined();
			const headers = capturedOptions?.headers as Record<string, string>;

			expect(headers["Content-Type"]).toBe("audio/wav");
			expect(capturedOptions?.body).toBe(buffer);
		});
	});

	// -------------------------------------------------------------------------
	// Error Handling
	// -------------------------------------------------------------------------

	describe("error handling", () => {
		test("retries TLS failures without relaxing the required group", async () => {
			const fetchFn = mock(() => Promise.reject(new Error("No shared TLS group")));
			globalThis.fetch = fetchFn;
			const client = new DeepgramTranscriptionClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 1,
			});
			const result = await client.transcribeUrl("https://example.com/synthetic.wav");
			expect(result.ok).toBe(false);
			expect(fetchFn).toHaveBeenCalledTimes(2);
			for (const call of fetchFn.mock.calls) {
				expect(call).toEqual([
					expect.any(String),
					expect.objectContaining({
						tls: expect.objectContaining({ ecdhCurve: "X25519MLKEM768" }),
					}),
				]);
			}
		});

		test("should handle 401 authentication errors", async () => {
			globalThis.fetch = mockFetchError(401, '{"err_msg": "Invalid API key"}');

			const client = new DeepgramTranscriptionClient({ apiKey: "bad-key" });
			const result = await client.transcribeUrl("https://example.com/audio.mp3");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("TRANSCRIPTION_ERROR");
				expect(result.error.message).toContain("authentication failed");
			}
		});

		test("should handle 429 rate limit with retry", async () => {
			let callCount = 0;
			globalThis.fetch = (() => {
				callCount++;
				if (callCount <= 2) {
					return Promise.resolve(
						new Response('{"err_msg": "Rate limited"}', {
							status: 429,
							headers: { "Retry-After": "1" },
						}),
					);
				}
				return Promise.resolve(
					new Response(JSON.stringify(makeTranscriptionResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			}) as unknown as typeof globalThis.fetch;

			const client = new DeepgramTranscriptionClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.transcribeUrl("https://example.com/audio.mp3");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(3);
		});

		test("should fail after max retries on rate limit", async () => {
			globalThis.fetch = mockFetchError(429, '{"err_msg": "Rate limited"}', {
				"Retry-After": "1",
			});

			const client = new DeepgramTranscriptionClient({
				apiKey: "test-key",
				maxRetries: 2,
				baseDelayMs: 10,
			});
			const result = await client.transcribeUrl("https://example.com/audio.mp3");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("TRANSCRIPTION_ERROR");
				expect(result.error.message).toContain("rate limit");
			}
		});

		test("should handle 500 server errors", async () => {
			globalThis.fetch = mockFetchError(500, "Internal Server Error");

			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			const result = await client.transcribeUrl("https://example.com/audio.mp3");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("TRANSCRIPTION_ERROR");
				expect(result.error.message).toContain("500");
			}
		});

		test("should handle network errors with retry", async () => {
			let callCount = 0;
			globalThis.fetch = (() => {
				callCount++;
				if (callCount === 1) {
					return Promise.reject(new Error("Connection reset"));
				}
				return Promise.resolve(
					new Response(JSON.stringify(makeTranscriptionResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			}) as unknown as typeof globalThis.fetch;

			const client = new DeepgramTranscriptionClient({
				apiKey: "test-key",
				baseDelayMs: 10,
			});
			const result = await client.transcribeUrl("https://example.com/audio.mp3");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(2);
		});

		test("should handle invalid response structure", async () => {
			globalThis.fetch = mockFetchSuccess({ invalid: "response" });

			const client = new DeepgramTranscriptionClient({ apiKey: "test-key" });
			const result = await client.transcribeUrl("https://example.com/audio.mp3");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("TRANSCRIPTION_ERROR");
				expect(result.error.message).toContain("Invalid Deepgram response structure");
			}
		});
	});

	// -------------------------------------------------------------------------
	// Factory Function
	// -------------------------------------------------------------------------

	describe("createDeepgramClient", () => {
		test("should create client with defaults", () => {
			const client = createDeepgramClient("test-key");

			expect(client).toBeInstanceOf(DeepgramTranscriptionClient);
			expect(client.getModel()).toBe("nova-3");
		});

		test("should create client with custom options", () => {
			const client = createDeepgramClient("test-key", {
				defaultModel: "nova-2",
				defaultLanguage: "fr",
			});

			expect(client.getModel()).toBe("nova-2");
		});
	});

	// -------------------------------------------------------------------------
	// Schema Validation
	// -------------------------------------------------------------------------

	describe("DeepgramTranscriptionResponseSchema", () => {
		test("should validate correct response", () => {
			const response = makeTranscriptionResponse();
			const result = DeepgramTranscriptionResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});

		test("should validate response with utterances", () => {
			const response = makeMultiSpeakerResponse();
			const result = DeepgramTranscriptionResponseSchema.safeParse(response);

			expect(result.success).toBe(true);
		});

		test("should reject response with missing metadata", () => {
			const response = { results: { channels: [] } };
			const result = DeepgramTranscriptionResponseSchema.safeParse(response);

			expect(result.success).toBe(false);
		});

		test("should reject response with missing results", () => {
			const response = {
				metadata: {
					request_id: "req_123",
					duration: 1.0,
					channels: 1,
				},
			};
			const result = DeepgramTranscriptionResponseSchema.safeParse(response);

			expect(result.success).toBe(false);
		});
	});
});
