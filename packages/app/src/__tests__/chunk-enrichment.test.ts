/**
 * Unit tests for the chunk enrichment app service.
 *
 * Uses inline port types to avoid transitive opentelemetry dependency
 * from @my-second-brain/shared (preexisting EISDIR issue with bun test).
 */

import { describe, expect, mock, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared/result";
import type { Result } from "@my-second-brain/shared/result";
import { enrichChunk, enrichChunkBatch } from "../services/chunk-enrichment.ts";

// =============================================================================
// Inline Port Types
// =============================================================================

interface LLMMessage {
	readonly role: "system" | "user" | "assistant";
	readonly content: string;
}

interface LLMError {
	readonly code: string;
	readonly message: string;
	readonly model?: string;
}

interface ILLMClient {
	generate: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
	generateJSON: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
	generateProposals: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
	generateAnswer: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
}

// =============================================================================
// Mock Helpers
// =============================================================================

function createMockLLMClient(overrides?: Partial<ILLMClient>): ILLMClient {
	return {
		generate: mock(async () =>
			ok({
				content: "",
				model: "gpt-4.1-mini",
				usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
				finishReason: "stop" as const,
			}),
		),
		generateJSON: mock(async () =>
			ok({
				data: {
					summary: "This chunk discusses testing patterns.",
					keywords: ["testing", "patterns", "software"],
					hypotheticalQuestions: [
						"What are common testing patterns?",
						"How do you test software effectively?",
					],
				},
				model: "gpt-4.1-mini",
				usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
			}),
		),
		generateProposals: mock(async () => ok({})),
		generateAnswer: mock(async () => ok({})),
		...overrides,
	};
}

function createValidEnrichmentResponse(
	overrides?: Partial<{
		summary: string;
		keywords: string[];
		hypotheticalQuestions: string[];
	}>,
) {
	return {
		summary: overrides?.summary ?? "This chunk discusses testing patterns.",
		keywords: overrides?.keywords ?? ["testing", "patterns", "software"],
		hypotheticalQuestions: overrides?.hypotheticalQuestions ?? [
			"What are common testing patterns?",
			"How do you test software effectively?",
		],
	};
}

// =============================================================================
// enrichChunk Tests
// =============================================================================

describe("enrichChunk", () => {
	test("successfully enriches a chunk with valid LLM response", async () => {
		const llmClient = createMockLLMClient();

		const result = await enrichChunk(
			{
				chunkId: "chunk_001",
				text: "Software testing is the process of evaluating a system.",
				section: "Introduction",
				documentTitle: "Testing Guide",
			},
			llmClient as unknown as Parameters<typeof enrichChunk>[1],
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.chunkId).toBe("chunk_001");
			expect(result.value.enrichment.summary).toBe("This chunk discusses testing patterns.");
			expect(result.value.enrichment.keywords).toEqual(["testing", "patterns", "software"]);
			expect(result.value.enrichment.hypotheticalQuestions).toHaveLength(2);
			expect(result.value.tokensUsed).toBe(150);
		}
	});

	test("passes document title and section in the prompt", async () => {
		let capturedMessages: readonly LLMMessage[] = [];

		const llmClient = createMockLLMClient({
			generateJSON: mock(async (...args: unknown[]) => {
				capturedMessages = args[0] as readonly LLMMessage[];
				return ok({
					data: createValidEnrichmentResponse(),
					model: "gpt-4.1-mini",
					usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
				});
			}),
		});

		await enrichChunk(
			{
				chunkId: "chunk_001",
				text: "Some text.",
				section: "Methods",
				documentTitle: "Research Paper",
			},
			llmClient as unknown as Parameters<typeof enrichChunk>[1],
		);

		expect(capturedMessages.length).toBeGreaterThan(0);
		const userMessage = capturedMessages.find((m) => m.role === "user");
		expect(userMessage?.content).toContain("Research Paper");
		expect(userMessage?.content).toContain("Methods");
		expect(userMessage?.content).toContain("Some text.");
	});

	test("works without optional section and documentTitle", async () => {
		const llmClient = createMockLLMClient();

		const result = await enrichChunk(
			{
				chunkId: "chunk_001",
				text: "Standalone text without context.",
			},
			llmClient as unknown as Parameters<typeof enrichChunk>[1],
		);

		expect(result.ok).toBe(true);
	});

	test("returns error when LLM call fails", async () => {
		const llmClient = createMockLLMClient({
			generateJSON: mock(async () =>
				err({
					code: "LLM_FAILURE",
					message: "Rate limit exceeded",
					model: "gpt-4.1-mini",
				}),
			),
		});

		const result = await enrichChunk(
			{
				chunkId: "chunk_001",
				text: "Some text.",
			},
			llmClient as unknown as Parameters<typeof enrichChunk>[1],
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("ENRICHMENT_LLM_ERROR");
			expect(result.error.chunkId).toBe("chunk_001");
		}
	});

	test("returns parse error when LLM returns invalid enrichment data", async () => {
		const llmClient = createMockLLMClient({
			generateJSON: mock(async () =>
				ok({
					data: {
						summary: "", // Invalid: empty string
						keywords: [],
						hypotheticalQuestions: [],
					},
					model: "gpt-4.1-mini",
					usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
				}),
			),
		});

		const result = await enrichChunk(
			{
				chunkId: "chunk_001",
				text: "Some text.",
			},
			llmClient as unknown as Parameters<typeof enrichChunk>[1],
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("ENRICHMENT_PARSE_ERROR");
			expect(result.error.chunkId).toBe("chunk_001");
		}
	});

	test("uses gemini-3-flash-preview model for cost efficiency", async () => {
		let capturedOptions: Record<string, unknown> = {};

		const llmClient = createMockLLMClient({
			generateJSON: mock(async (...args: unknown[]) => {
				capturedOptions = args[1] as Record<string, unknown>;
				return ok({
					data: createValidEnrichmentResponse(),
					model: "gemini-3-flash-preview",
					usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
				});
			}),
		});

		await enrichChunk(
			{
				chunkId: "chunk_001",
				text: "Some text.",
			},
			llmClient as unknown as Parameters<typeof enrichChunk>[1],
		);

		expect(capturedOptions["model"]).toBe("gemini-3-flash-preview");
	});
});

// =============================================================================
// enrichChunkBatch Tests
// =============================================================================

describe("enrichChunkBatch", () => {
	test("enriches multiple chunks successfully", async () => {
		let callCount = 0;
		const llmClient = createMockLLMClient({
			generateJSON: mock(async () => {
				callCount++;
				return ok({
					data: createValidEnrichmentResponse({
						summary: `Summary for chunk ${callCount}`,
					}),
					model: "gpt-4.1-mini",
					usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
				});
			}),
		});

		const result = await enrichChunkBatch(
			[
				{ chunkId: "chunk_001", text: "First chunk text." },
				{ chunkId: "chunk_002", text: "Second chunk text." },
				{ chunkId: "chunk_003", text: "Third chunk text." },
			],
			llmClient as unknown as Parameters<typeof enrichChunkBatch>[1],
		);

		expect(result.enrichments).toHaveLength(3);
		expect(result.totalTokensUsed).toBe(450); // 150 * 3
		expect(result.failedChunkIds).toHaveLength(0);
	});

	test("handles partial failures gracefully", async () => {
		let callCount = 0;
		const llmClient = createMockLLMClient({
			generateJSON: mock(async () => {
				callCount++;
				if (callCount === 2) {
					return err({
						code: "LLM_FAILURE",
						message: "Temporary error",
					});
				}
				return ok({
					data: createValidEnrichmentResponse(),
					model: "gpt-4.1-mini",
					usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
				});
			}),
		});

		const result = await enrichChunkBatch(
			[
				{ chunkId: "chunk_001", text: "First chunk." },
				{ chunkId: "chunk_002", text: "Second chunk (will fail)." },
				{ chunkId: "chunk_003", text: "Third chunk." },
			],
			llmClient as unknown as Parameters<typeof enrichChunkBatch>[1],
		);

		expect(result.enrichments).toHaveLength(2);
		expect(result.failedChunkIds).toEqual(["chunk_002"]);
		expect(result.totalTokensUsed).toBe(300); // 150 * 2
	});

	test("handles all failures gracefully", async () => {
		const llmClient = createMockLLMClient({
			generateJSON: mock(async () =>
				err({
					code: "LLM_FAILURE",
					message: "Service unavailable",
				}),
			),
		});

		const result = await enrichChunkBatch(
			[
				{ chunkId: "chunk_001", text: "First." },
				{ chunkId: "chunk_002", text: "Second." },
			],
			llmClient as unknown as Parameters<typeof enrichChunkBatch>[1],
		);

		expect(result.enrichments).toHaveLength(0);
		expect(result.failedChunkIds).toEqual(["chunk_001", "chunk_002"]);
		expect(result.totalTokensUsed).toBe(0);
	});

	test("handles empty input", async () => {
		const llmClient = createMockLLMClient();

		const result = await enrichChunkBatch(
			[],
			llmClient as unknown as Parameters<typeof enrichChunkBatch>[1],
		);

		expect(result.enrichments).toHaveLength(0);
		expect(result.failedChunkIds).toHaveLength(0);
		expect(result.totalTokensUsed).toBe(0);
	});

	test("processes chunks sequentially to avoid rate limits", async () => {
		const callOrder: string[] = [];
		const llmClient = createMockLLMClient({
			generateJSON: mock(async (...args: unknown[]) => {
				const messages = args[0] as readonly LLMMessage[];
				const userMsg = messages.find((m) => m.role === "user");
				callOrder.push(userMsg?.content ?? "unknown");
				return ok({
					data: createValidEnrichmentResponse(),
					model: "gpt-4.1-mini",
					usage: { promptTokens: 50, completionTokens: 25, totalTokens: 75 },
				});
			}),
		});

		await enrichChunkBatch(
			[
				{ chunkId: "chunk_001", text: "AAA" },
				{ chunkId: "chunk_002", text: "BBB" },
			],
			llmClient as unknown as Parameters<typeof enrichChunkBatch>[1],
		);

		// Verify sequential processing by checking call order
		expect(callOrder).toHaveLength(2);
		expect(callOrder[0]).toContain("AAA");
		expect(callOrder[1]).toContain("BBB");
	});
});
