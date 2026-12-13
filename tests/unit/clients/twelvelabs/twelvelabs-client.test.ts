/**
 * Unit tests for TwelveLabs Video Embedding Client.
 *
 * Tests the TwelveLabsClient implementation against mocked fetch responses.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	MARENGO_3_EMBEDDING_DIMENSIONS,
	TwelveLabsClient,
	TwelveLabsCreateTaskResponseSchema,
	TwelveLabsEmbeddingSegmentSchema,
	TwelveLabsTaskResponseSchema,
	createTwelveLabsClient,
} from "../../../../packages/clients/src/twelvelabs/index.ts";

// =============================================================================
// Test Fixtures
// =============================================================================

function makeCreateTaskResponse(taskId = "task_abc123") {
	return {
		_id: taskId,
		model_name: "marengo3.0",
		status: "processing" as const,
	};
}

function makeTaskReadyResponse(opts?: {
	taskId?: string;
	segments?: Array<{
		embedding: number[];
		start_sec: number;
		end_sec: number;
		embedding_option: "visual" | "audio" | "transcription";
		embedding_scope: string;
	}>;
	duration?: number;
}) {
	const defaultSegments = [
		{
			embedding: Array.from({ length: 512 }, (_, i) => i * 0.001),
			start_sec: 0.0,
			end_sec: 6.0,
			embedding_option: "visual" as const,
			embedding_scope: "clip",
		},
		{
			embedding: Array.from({ length: 512 }, (_, i) => i * 0.002),
			start_sec: 6.0,
			end_sec: 12.0,
			embedding_option: "visual" as const,
			embedding_scope: "clip",
		},
	];

	return {
		_id: opts?.taskId ?? "task_abc123",
		model_name: "marengo3.0",
		status: "ready" as const,
		created_at: "2025-01-01T00:00:00Z",
		updated_at: "2025-01-01T00:01:00Z",
		metadata: {
			input_url: "https://example.com/video.mp4",
			duration: opts?.duration ?? 12.0,
			video_clip_length: 6.0,
			video_embedding_scope: ["clip"],
		},
		data: opts?.segments ?? defaultSegments,
	};
}

function makeTaskProcessingResponse(taskId = "task_abc123") {
	return {
		_id: taskId,
		model_name: "marengo3.0",
		status: "processing" as const,
	};
}

function makeTaskFailedResponse(taskId = "task_abc123") {
	return {
		_id: taskId,
		model_name: "marengo3.0",
		status: "failed" as const,
	};
}

let fetchCallIndex = 0;

function mockFetchSequence(responses: Array<{ status: number; body: unknown }>) {
	fetchCallIndex = 0;
	return mock(() => {
		const response = responses[fetchCallIndex];
		fetchCallIndex++;
		if (response === undefined) {
			return Promise.reject(new Error("No more mocked responses"));
		}
		return Promise.resolve(
			new Response(JSON.stringify(response.body), {
				status: response.status,
				headers: { "Content-Type": "application/json" },
			}),
		);
	});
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

// =============================================================================
// Tests
// =============================================================================

describe("TwelveLabsClient", () => {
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
			const client = new TwelveLabsClient({ apiKey: "test-key" });

			expect(client.getModel()).toBe("marengo3.0");
			expect(client.getEmbeddingDimensions()).toBe(512);
		});

		test("should accept custom model name", () => {
			const client = new TwelveLabsClient({ apiKey: "test-key", model: "marengo2.7" });

			expect(client.getModel()).toBe("marengo2.7");
		});
	});

	// -------------------------------------------------------------------------
	// embedVideoUrl() - Success
	// -------------------------------------------------------------------------

	describe("embedVideoUrl - success", () => {
		test("should create task and poll until ready", async () => {
			const createResponse = makeCreateTaskResponse("task_test1");
			const readyResponse = makeTaskReadyResponse({ taskId: "task_test1" });

			globalThis.fetch = mockFetchSequence([
				// POST /v1.3/embed-v2/tasks - create task
				{ status: 200, body: createResponse },
				// GET /v1.3/embed-v2/tasks/task_test1 - poll status (ready)
				{ status: 200, body: readyResponse },
			]);

			const client = new TwelveLabsClient({
				apiKey: "test-key",
				pollIntervalMs: 10,
			});
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.taskId).toBe("task_test1");
				expect(result.value.model).toBe("marengo3.0");
				expect(result.value.durationSec).toBe(12.0);
				expect(result.value.segments).toHaveLength(2);
				expect(result.value.segments[0]?.startSec).toBe(0.0);
				expect(result.value.segments[0]?.endSec).toBe(6.0);
				expect(result.value.segments[0]?.embeddingType).toBe("visual");
				expect(result.value.segments[0]?.vector).toHaveLength(512);
			}
		});

		test("should poll multiple times until ready", async () => {
			const createResponse = makeCreateTaskResponse("task_poll");
			const processingResponse = makeTaskProcessingResponse("task_poll");
			const readyResponse = makeTaskReadyResponse({ taskId: "task_poll" });

			globalThis.fetch = mockFetchSequence([
				{ status: 200, body: createResponse },
				{ status: 200, body: processingResponse },
				{ status: 200, body: processingResponse },
				{ status: 200, body: readyResponse },
			]);

			const client = new TwelveLabsClient({
				apiKey: "test-key",
				pollIntervalMs: 10,
			});
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.taskId).toBe("task_poll");
				expect(result.value.segments).toHaveLength(2);
			}
		});

		test("should accept in-progress task responses without model name or embeddings", async () => {
			const createResponse = makeCreateTaskResponse("task_processing_sparse");
			const readyResponse = makeTaskReadyResponse({ taskId: "task_processing_sparse" });

			globalThis.fetch = mockFetchSequence([
				{ status: 200, body: createResponse },
				{ status: 200, body: { _id: "task_processing_sparse", status: "processing", data: null } },
				{ status: 200, body: readyResponse },
			]);

			const client = new TwelveLabsClient({
				apiKey: "test-key",
				pollIntervalMs: 10,
			});
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.taskId).toBe("task_processing_sparse");
				expect(result.value.model).toBe("marengo3.0");
			}
		});

		test("should pass embedding options in create task request", async () => {
			const fetchMock = mockFetchSequence([
				{ status: 200, body: makeCreateTaskResponse() },
				{ status: 200, body: makeTaskReadyResponse() },
			]);
			globalThis.fetch = fetchMock;

			const client = new TwelveLabsClient({
				apiKey: "test-key",
				pollIntervalMs: 10,
			});
			await client.embedVideoUrl("https://example.com/video.mp4", {
				embeddingOptions: ["visual", "audio"],
				embeddingScopes: ["clip"],
			});

			// Verify the create task request body
			const createCall = fetchMock.mock.calls[0];
			expect(createCall).toBeDefined();
			if (createCall === undefined) {
				throw new Error("Expected create task request");
			}
			expect(createCall[0]).toBe("https://api.twelvelabs.io/v1.3/embed-v2/tasks");
			const createBody = JSON.parse((createCall[1] as RequestInit).body as string) as Record<
				string,
				unknown
			>;
			const video = createBody["video"] as Record<string, unknown>;
			expect(createBody["model_name"]).toBe("marengo3.0");
			expect(createBody["input_type"]).toBe("video");
			expect((video["media_source"] as Record<string, unknown>)["url"]).toBe(
				"https://example.com/video.mp4",
			);
			expect(video["embedding_option"]).toEqual(["visual", "audio"]);
			expect(video["embedding_scope"]).toEqual(["clip"]);
		});

		test("should send correct authentication header", async () => {
			const fetchMock = mockFetchSequence([
				{ status: 200, body: makeCreateTaskResponse() },
				{ status: 200, body: makeTaskReadyResponse() },
			]);
			globalThis.fetch = fetchMock;

			const client = new TwelveLabsClient({
				apiKey: "my-secret-key",
				pollIntervalMs: 10,
			});
			await client.embedVideoUrl("https://example.com/video.mp4");

			const headers = (fetchMock.mock.calls[0]?.[1] as RequestInit).headers as Record<
				string,
				string
			>;
			expect(headers["x-api-key"]).toBe("my-secret-key");
		});

		test("should upload a local file and create task from asset ID", async () => {
			const tempDir = mkdtempSync(join(tmpdir(), "msb-twelvelabs-test-"));
			const filePath = join(tempDir, "video.mp4");
			writeFileSync(filePath, "fake video bytes");
			const fetchMock = mockFetchSequence([
				{
					status: 201,
					body: {
						_id: "asset_test1",
						method: "direct",
						status: "ready",
						filename: "video.mp4",
						file_type: "video/mp4",
						size: 16,
						duration: 12,
					},
				},
				{
					status: 200,
					body: {
						_id: "asset_test1",
						method: "direct",
						status: "ready",
						filename: "video.mp4",
						file_type: "video/mp4",
						size: 16,
						duration: 12,
					},
				},
				{ status: 200, body: makeCreateTaskResponse("task_from_asset") },
				{ status: 200, body: makeTaskReadyResponse({ taskId: "task_from_asset" }) },
			]);
			globalThis.fetch = fetchMock;

			try {
				const client = new TwelveLabsClient({
					apiKey: "test-key",
					pollIntervalMs: 10,
				});
				const result = await client.embedVideoFile(filePath, {
					embeddingOptions: ["visual"],
					embeddingScopes: ["clip"],
				});

				expect(result.ok).toBe(true);
				expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.twelvelabs.io/v1.3/assets");
				const uploadInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
				expect(uploadInit.headers).toEqual({
					Accept: "application/json",
					"x-api-key": "test-key",
				});
				expect(uploadInit.body).toBeInstanceOf(FormData);

				const createCall = fetchMock.mock.calls[2];
				expect(createCall).toBeDefined();
				if (createCall === undefined) {
					throw new Error("Expected create task request after asset upload");
				}
				expect(createCall[0]).toBe("https://api.twelvelabs.io/v1.3/embed-v2/tasks");
				const createBody = JSON.parse((createCall[1] as RequestInit).body as string) as Record<
					string,
					unknown
				>;
				const video = createBody["video"] as Record<string, unknown>;
				expect(createBody["input_type"]).toBe("video");
				expect((video["media_source"] as Record<string, unknown>)["asset_id"]).toBe("asset_test1");
				expect(video["embedding_option"]).toEqual(["visual"]);
				expect(video["embedding_scope"]).toEqual(["clip"]);
			} finally {
				rmSync(tempDir, { recursive: true, force: true });
			}
		});
	});

	// -------------------------------------------------------------------------
	// getEmbeddingResult() - Existing task recovery
	// -------------------------------------------------------------------------

	describe("getEmbeddingResult - existing task recovery", () => {
		test("should retrieve an existing task without creating a new embedding task", async () => {
			const fetchMock = mockFetchSequence([
				{ status: 200, body: makeTaskReadyResponse({ taskId: "task_existing" }) },
			]);
			globalThis.fetch = fetchMock;

			const client = new TwelveLabsClient({ apiKey: "test-key", pollIntervalMs: 10 });
			const result = await client.getEmbeddingResult("task_existing");

			expect(result.ok).toBe(true);
			expect(fetchMock).toHaveBeenCalledTimes(1);
			const request = fetchMock.mock.calls[0];
			expect(request?.[0]).toBe("https://api.twelvelabs.io/v1.3/embed-v2/tasks/task_existing");
			expect((request?.[1] as RequestInit).method).toBe("GET");
		});
	});

	// -------------------------------------------------------------------------
	// embedVideoUrl() - Errors
	// -------------------------------------------------------------------------

	describe("embedVideoUrl - errors", () => {
		test("should return error when task fails", async () => {
			globalThis.fetch = mockFetchSequence([
				{ status: 200, body: makeCreateTaskResponse("task_fail") },
				{ status: 200, body: makeTaskFailedResponse("task_fail") },
			]);

			const client = new TwelveLabsClient({
				apiKey: "test-key",
				pollIntervalMs: 10,
			});
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("TWELVELABS_TASK_FAILED");
				expect(result.error.message).toContain("task_fail");
			}
		});

		test("should return error on task creation failure (401)", async () => {
			globalThis.fetch = mockFetchError(401, '{"message": "Invalid API key"}');

			const client = new TwelveLabsClient({ apiKey: "bad-key" });
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("TWELVELABS_AUTH_ERROR");
			}
		});

		test("should return error on task creation failure (403)", async () => {
			globalThis.fetch = mockFetchError(403, '{"message": "Forbidden"}');

			const client = new TwelveLabsClient({ apiKey: "test-key" });
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("TWELVELABS_AUTH_ERROR");
			}
		});

		test("should handle 429 rate limit with retry on create", async () => {
			let callCount = 0;
			globalThis.fetch = mock(() => {
				callCount++;
				if (callCount === 1) {
					return Promise.resolve(
						new Response('{"message": "Rate limited"}', {
							status: 429,
							headers: { "Retry-After": "1" },
						}),
					);
				}
				if (callCount === 2) {
					return Promise.resolve(
						new Response(JSON.stringify(makeCreateTaskResponse()), {
							status: 200,
							headers: { "Content-Type": "application/json" },
						}),
					);
				}
				return Promise.resolve(
					new Response(JSON.stringify(makeTaskReadyResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});

			const client = new TwelveLabsClient({
				apiKey: "test-key",
				baseDelayMs: 10,
				pollIntervalMs: 10,
			});
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(3);
		});

		test("should handle 500 server error on create", async () => {
			globalThis.fetch = mockFetchError(500, "Internal Server Error");

			const client = new TwelveLabsClient({ apiKey: "test-key" });
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("TWELVELABS_VIDEO_ERROR");
				expect(result.error.message).toContain("500");
			}
		});

		test("should timeout when task never completes", async () => {
			globalThis.fetch = mockFetchSequence([
				{ status: 200, body: makeCreateTaskResponse("task_timeout") },
				// All subsequent polls return "processing"
				...Array.from({ length: 100 }, () => ({
					status: 200,
					body: makeTaskProcessingResponse("task_timeout"),
				})),
			]);

			const client = new TwelveLabsClient({
				apiKey: "test-key",
				pollIntervalMs: 10,
				taskTimeoutMs: 50, // Very short timeout for test
			});
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("TWELVELABS_TIMEOUT");
				expect(result.error.message).toContain("task_timeout");
			}
		});

		test("should handle network error with retry", async () => {
			let callCount = 0;
			globalThis.fetch = mock(() => {
				callCount++;
				if (callCount === 1) {
					return Promise.reject(new Error("Connection reset"));
				}
				if (callCount === 2) {
					return Promise.resolve(
						new Response(JSON.stringify(makeCreateTaskResponse()), {
							status: 200,
							headers: { "Content-Type": "application/json" },
						}),
					);
				}
				return Promise.resolve(
					new Response(JSON.stringify(makeTaskReadyResponse()), {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
				);
			});

			const client = new TwelveLabsClient({
				apiKey: "test-key",
				baseDelayMs: 10,
				pollIntervalMs: 10,
			});
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(true);
			expect(callCount).toBe(3);
		});

		test("should handle invalid response structure", async () => {
			globalThis.fetch = mockFetchSuccess({ invalid: "response" });

			const client = new TwelveLabsClient({ apiKey: "test-key" });
			const result = await client.embedVideoUrl("https://example.com/video.mp4");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("TWELVELABS_VIDEO_ERROR");
				expect(result.error.message).toContain("Invalid TwelveLabs");
			}
		});
	});

	// -------------------------------------------------------------------------
	// Factory Function
	// -------------------------------------------------------------------------

	describe("createTwelveLabsClient", () => {
		test("should create client with defaults", () => {
			const client = createTwelveLabsClient("test-key");

			expect(client).toBeInstanceOf(TwelveLabsClient);
			expect(client.getModel()).toBe("marengo3.0");
			expect(client.getEmbeddingDimensions()).toBe(512);
		});

		test("should create client with custom options", () => {
			const client = createTwelveLabsClient("test-key", {
				model: "marengo2.7",
				taskTimeoutMs: 30000,
			});

			expect(client.getModel()).toBe("marengo2.7");
		});
	});

	// -------------------------------------------------------------------------
	// Constants
	// -------------------------------------------------------------------------

	describe("constants", () => {
		test("MARENGO_3_EMBEDDING_DIMENSIONS should be 512", () => {
			expect(MARENGO_3_EMBEDDING_DIMENSIONS).toBe(512);
		});
	});

	// -------------------------------------------------------------------------
	// Schema Validation
	// -------------------------------------------------------------------------

	describe("schema validation", () => {
		test("should validate create task response", () => {
			const response = makeCreateTaskResponse();
			const result = TwelveLabsCreateTaskResponseSchema.safeParse(response);
			expect(result.success).toBe(true);
		});

		test("should validate task ready response", () => {
			const response = makeTaskReadyResponse();
			const result = TwelveLabsTaskResponseSchema.safeParse(response);
			expect(result.success).toBe(true);
		});

		test("should validate embedding segment", () => {
			const segment = {
				float: [0.1, 0.2, 0.3],
				start_offset_sec: 0.0,
				end_offset_sec: 6.0,
				embedding_option: "visual",
				embedding_scope: "clip",
			};
			const result = TwelveLabsEmbeddingSegmentSchema.safeParse(segment);
			expect(result.success).toBe(true);
		});

		test("should reject invalid embedding option", () => {
			const segment = {
				float: [0.1],
				start_offset_sec: 0.0,
				end_offset_sec: 6.0,
				embedding_option: "invalid_type",
				embedding_scope: "clip",
			};
			const result = TwelveLabsEmbeddingSegmentSchema.safeParse(segment);
			expect(result.success).toBe(false);
		});

		test("should reject create task response with missing _id", () => {
			const response = { model_name: "marengo3.0" };
			const result = TwelveLabsCreateTaskResponseSchema.safeParse(response);
			expect(result.success).toBe(false);
		});
	});
});
