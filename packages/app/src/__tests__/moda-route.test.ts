/**
 * Unit tests for the ModaRoute query classification service.
 *
 * Uses direct file imports to avoid transitive opentelemetry dependency
 * from @my-second-brain/shared (preexisting EISDIR issue with bun test).
 */

import { describe, expect, mock, test } from "bun:test";
import { WEIGHT_PRESETS } from "@my-second-brain/domain/services/wrrf";
import { err, ok } from "@my-second-brain/shared/result";
import type { Result } from "@my-second-brain/shared/result";

// =============================================================================
// Inline Port Types (avoids importing from ports which pulls in shared)
// =============================================================================

interface LLMMessage {
	readonly role: "system" | "user" | "assistant";
	readonly content: string;
}

interface LLMGenerateOptions {
	readonly model?: string;
	readonly temperature?: number;
	readonly maxTokens?: number;
}

interface LLMUsage {
	readonly promptTokens: number;
	readonly completionTokens: number;
	readonly totalTokens: number;
}

interface LLMResponse {
	readonly content: string;
	readonly model: string;
	readonly usage: LLMUsage;
	readonly finishReason: "stop" | "length" | "content_filter" | "tool_calls" | "error";
}

interface LLMError {
	readonly code: string;
	readonly message: string;
	readonly model?: string;
}

interface ILLMClient {
	generate(
		messages: readonly LLMMessage[],
		options?: LLMGenerateOptions,
	): Promise<Result<LLMResponse, LLMError>>;
	generateJSON: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
	generateProposals: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
	generateAnswer: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
}

// Inline the classifyQuery, getDefaultWeights, mergeWeights functions
// by importing them from the source module directly. The moda-route module
// imports from @my-second-brain/domain which triggers the shared chain.
// We need to inline/mock the classify logic instead.

// =============================================================================
// Import the actual moda-route module
// We still need it for integration testing, but it may fail due to transitive deps.
// Let's try the direct file path approach.
// =============================================================================

// The moda-route module imports from @my-second-brain/domain, which re-exports
// from services/chunk.ts etc, which import @my-second-brain/shared. The shared
// barrel export loads telemetry, which triggers the EISDIR error.
//
// Since this is a preexisting environment issue, we test the module by importing
// it directly. Bun's module resolution with direct .ts paths may avoid the issue.

import { classifyQuery, getDefaultWeights, mergeWeights } from "../services/moda-route.ts";

const textDense = "text_dense" as const;
const imageDense = "image_dense" as const;

// =============================================================================
// Mock LLM Client Factory
// =============================================================================

function createMockLLMClient(generateResponse?: string | null): ILLMClient {
	const generateFn = mock(async () => {
		if (generateResponse === null) {
			return err({
				code: "LLM_FAILURE" as const,
				message: "LLM unavailable",
				model: "gpt-4.1-mini",
			});
		}

		return ok({
			content: generateResponse ?? "general",
			model: "gpt-4.1-mini",
			usage: { promptTokens: 10, completionTokens: 1, totalTokens: 11 },
			finishReason: "stop" as const,
		} satisfies LLMResponse);
	});

	return {
		generate: generateFn,
		generateJSON: mock(async () => err({ code: "LLM_FAILURE", message: "Not implemented" })),
		generateProposals: mock(async () => err({ code: "LLM_FAILURE", message: "Not implemented" })),
		generateAnswer: mock(async () => err({ code: "LLM_FAILURE", message: "Not implemented" })),
	};
}

// =============================================================================
// Tests
// =============================================================================

describe("ModaRoute Query Router", () => {
	describe("classifyQuery with LLM", () => {
		test("classifies general query via LLM", async () => {
			const llm = createMockLLMClient("general");
			const result = await classifyQuery("What is machine learning?", llm as never);

			expect(result.queryType).toBe("general");
			expect(result.source).toBe("llm");
			expect(result.weights.text_dense).toBe(WEIGHT_PRESETS.general.text_dense);
		});

		test("classifies visual query via LLM", async () => {
			const llm = createMockLLMClient("visual");
			const result = await classifyQuery("Show me the architecture diagram", llm as never);

			expect(result.queryType).toBe("visual");
			expect(result.source).toBe("llm");
			expect(result.weights.image_dense).toBe(WEIGHT_PRESETS.visual.image_dense);
		});

		test("classifies audio query via LLM", async () => {
			const llm = createMockLLMClient("audio");
			const result = await classifyQuery("What did they discuss in the podcast?", llm as never);

			expect(result.queryType).toBe("audio");
			expect(result.source).toBe("llm");
			expect(result.weights.audio_text).toBe(WEIGHT_PRESETS.audio.audio_text);
		});

		test("classifies video query via LLM", async () => {
			const llm = createMockLLMClient("video");
			const result = await classifyQuery("Find the YouTube tutorial about React", llm as never);

			expect(result.queryType).toBe("video");
			expect(result.source).toBe("llm");
			expect(result.weights.video_scene_voyage_mm35).toBe(
				WEIGHT_PRESETS.video.video_scene_voyage_mm35,
			);
		});

		test("classifies document query via LLM", async () => {
			const llm = createMockLLMClient("document");
			const result = await classifyQuery(
				"What does the Q4 report say about revenue?",
				llm as never,
			);

			expect(result.queryType).toBe("document");
			expect(result.source).toBe("llm");
			expect(result.weights.text_dense).toBe(WEIGHT_PRESETS.document.text_dense);
		});

		test("uses correct LLM parameters", async () => {
			const llm = createMockLLMClient("general");
			await classifyQuery("test query", llm as never);

			expect(llm.generate).toHaveBeenCalledTimes(1);
			const calls = (llm.generate as ReturnType<typeof mock>).mock.calls;
			expect(calls).toHaveLength(1);
			const firstCall = calls[0];
			expect(firstCall).toBeDefined();
			if (!firstCall) {
				throw new Error("Expected classifyQuery to make an LLM call");
			}
			// Verify messages structure
			expect(firstCall[0]).toHaveLength(2);
			expect(firstCall[0][0].role).toBe("system");
			expect(firstCall[0][1].role).toBe("user");
			expect(firstCall[0][1].content).toBe("test query");
			// Verify options
			expect(firstCall[1].temperature).toBe(0);
			expect(firstCall[1].maxTokens).toBe(10);
		});
	});

	describe("classifyQuery fallback to heuristic", () => {
		test("falls back to heuristic when LLM fails", async () => {
			const llm = createMockLLMClient(null);
			const result = await classifyQuery("What is TypeScript?", llm as never);

			expect(result.source).toBe("heuristic");
			expect(result.queryType).toBe("general");
		});

		test("falls back to heuristic when LLM returns invalid type", async () => {
			const llm = createMockLLMClient("nonsense_type");
			const result = await classifyQuery("What is TypeScript?", llm as never);

			expect(result.source).toBe("heuristic");
			expect(result.queryType).toBe("general");
		});

		test("heuristic detects visual queries by keywords", async () => {
			const llm = createMockLLMClient(null);
			const result = await classifyQuery(
				"Find the diagram of the system architecture",
				llm as never,
			);

			expect(result.source).toBe("heuristic");
			expect(result.queryType).toBe("visual");
		});

		test("heuristic detects audio queries by keywords", async () => {
			const llm = createMockLLMClient(null);
			const result = await classifyQuery(
				"What did the speaker mention in the podcast episode?",
				llm as never,
			);

			expect(result.source).toBe("heuristic");
			expect(result.queryType).toBe("audio");
		});

		test("heuristic detects video queries by keywords", async () => {
			const llm = createMockLLMClient(null);
			const result = await classifyQuery("Show me the YouTube tutorial clip", llm as never);

			expect(result.source).toBe("heuristic");
			expect(result.queryType).toBe("video");
		});

		test("heuristic detects document queries by keywords", async () => {
			const llm = createMockLLMClient(null);
			const result = await classifyQuery("What tables are in the PDF report?", llm as never);

			expect(result.source).toBe("heuristic");
			expect(result.queryType).toBe("document");
		});

		test("heuristic defaults to general when no keywords match", async () => {
			const llm = createMockLLMClient(null);
			const result = await classifyQuery("How does gradient descent work?", llm as never);

			expect(result.source).toBe("heuristic");
			expect(result.queryType).toBe("general");
		});
	});

	describe("classifyQuery with modality hint", () => {
		test("hint overrides LLM classification", async () => {
			const llm = createMockLLMClient("general");
			const result = await classifyQuery("Find something", llm as never, "visual");

			expect(result.queryType).toBe("visual");
			expect(result.source).toBe("heuristic");
			expect(result.weights.image_dense).toBe(WEIGHT_PRESETS.visual.image_dense);
			expect(llm.generate).not.toHaveBeenCalled();
		});

		test("maps 'text' hint to 'general' type", async () => {
			const llm = createMockLLMClient("general");
			const result = await classifyQuery("query", llm as never, "text");

			expect(result.queryType).toBe("general");
		});

		test("maps 'audio' hint correctly", async () => {
			const llm = createMockLLMClient("general");
			const result = await classifyQuery("query", llm as never, "audio");

			expect(result.queryType).toBe("audio");
		});

		test("maps 'video' hint correctly", async () => {
			const llm = createMockLLMClient("general");
			const result = await classifyQuery("query", llm as never, "video");

			expect(result.queryType).toBe("video");
		});

		test("maps 'document' hint correctly", async () => {
			const llm = createMockLLMClient("general");
			const result = await classifyQuery("query", llm as never, "document");

			expect(result.queryType).toBe("document");
		});
	});

	describe("getDefaultWeights", () => {
		test("returns correct weights for each query type", () => {
			expect(getDefaultWeights("general")).toEqual(WEIGHT_PRESETS.general);
			expect(getDefaultWeights("visual")).toEqual(WEIGHT_PRESETS.visual);
			expect(getDefaultWeights("audio")).toEqual(WEIGHT_PRESETS.audio);
			expect(getDefaultWeights("video")).toEqual(WEIGHT_PRESETS.video);
			expect(getDefaultWeights("document")).toEqual(WEIGHT_PRESETS.document);
		});
	});

	describe("mergeWeights", () => {
		test("overrides base weights with provided overrides", () => {
			const base = { [textDense]: 1.0, sparse: 0.8 };
			const overrides = { [textDense]: 0.5 };
			const merged = mergeWeights(base, overrides);

			expect(merged[textDense]).toBe(0.5);
			expect(merged.sparse).toBe(0.8);
		});

		test("adds new weight keys from overrides", () => {
			const base = { [textDense]: 1.0 };
			const overrides = { [imageDense]: 0.7 };
			const merged = mergeWeights(base, overrides);

			expect(merged[textDense]).toBe(1.0);
			expect(merged[imageDense]).toBe(0.7);
		});

		test("returns copy when no overrides provided", () => {
			const base = { [textDense]: 1.0, sparse: 0.8 };
			const merged = mergeWeights(base, {});

			expect(merged).toEqual(base);
			expect(merged).not.toBe(base);
		});
	});
});
