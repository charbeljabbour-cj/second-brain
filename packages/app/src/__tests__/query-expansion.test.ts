/**
 * Unit tests for the Query Expansion service.
 *
 * Tests expansion generation, weight assignment, LLM integration,
 * fallback behavior, and Zod schema validation.
 */

import { describe, expect, mock, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared/result";
import type { Result } from "@my-second-brain/shared/result";

import {
	QueryExpansionResponseSchema,
	QueryVariantSchema,
	createOriginalOnly,
	expandQuery,
} from "../services/query-expansion.ts";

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
			content: generateResponse ?? "{}",
			model: "gpt-4.1-mini",
			usage: { promptTokens: 40, completionTokens: 60, totalTokens: 100 },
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

function createLLMClientWithExpansion(
	variants: readonly { query: string; strategy: string }[],
): ILLMClient {
	return createMockLLMClient(JSON.stringify({ variants }));
}

// =============================================================================
// Schema Validation Tests
// =============================================================================

describe("Query Expansion Schemas", () => {
	describe("QueryVariantSchema", () => {
		test("validates a valid variant", () => {
			const result = QueryVariantSchema.safeParse({
				query: "machine learning algorithms",
				strategy: "synonym substitution",
			});
			expect(result.success).toBe(true);
		});

		test("rejects empty query", () => {
			const result = QueryVariantSchema.safeParse({
				query: "",
				strategy: "synonym",
			});
			expect(result.success).toBe(false);
		});

		test("rejects missing strategy", () => {
			const result = QueryVariantSchema.safeParse({
				query: "test query",
			});
			expect(result.success).toBe(false);
		});

		test("rejects query over 500 characters", () => {
			const result = QueryVariantSchema.safeParse({
				query: "x".repeat(501),
				strategy: "test",
			});
			expect(result.success).toBe(false);
		});

		test("rejects strategy over 200 characters", () => {
			const result = QueryVariantSchema.safeParse({
				query: "test",
				strategy: "x".repeat(201),
			});
			expect(result.success).toBe(false);
		});
	});

	describe("QueryExpansionResponseSchema", () => {
		test("validates response with 2 variants", () => {
			const result = QueryExpansionResponseSchema.safeParse({
				variants: [
					{ query: "ML algorithms", strategy: "acronym" },
					{ query: "artificial intelligence techniques", strategy: "broader term" },
				],
			});
			expect(result.success).toBe(true);
		});

		test("validates response with 3 variants (max)", () => {
			const result = QueryExpansionResponseSchema.safeParse({
				variants: [
					{ query: "variant 1", strategy: "s1" },
					{ query: "variant 2", strategy: "s2" },
					{ query: "variant 3", strategy: "s3" },
				],
			});
			expect(result.success).toBe(true);
		});

		test("validates response with 1 variant (min)", () => {
			const result = QueryExpansionResponseSchema.safeParse({
				variants: [{ query: "variant 1", strategy: "s1" }],
			});
			expect(result.success).toBe(true);
		});

		test("rejects empty variants array", () => {
			const result = QueryExpansionResponseSchema.safeParse({
				variants: [],
			});
			expect(result.success).toBe(false);
		});

		test("rejects more than 3 variants", () => {
			const result = QueryExpansionResponseSchema.safeParse({
				variants: [
					{ query: "v1", strategy: "s1" },
					{ query: "v2", strategy: "s2" },
					{ query: "v3", strategy: "s3" },
					{ query: "v4", strategy: "s4" },
				],
			});
			expect(result.success).toBe(false);
		});

		test("rejects missing variants field", () => {
			const result = QueryExpansionResponseSchema.safeParse({});
			expect(result.success).toBe(false);
		});
	});
});

// =============================================================================
// expandQuery Tests
// =============================================================================

describe("Query Expansion Service", () => {
	describe("expandQuery - expansion disabled", () => {
		test("returns only original variant when disabled", async () => {
			const llm = createMockLLMClient("should not be called");
			const result = await expandQuery("machine learning", llm as never, {
				enabled: false,
			});

			expect(result.source).toBe("original");
			expect(result.original).toBe("machine learning");
			expect(result.variants).toHaveLength(1);
			expect(result.variants[0]?.query).toBe("machine learning");
			expect(result.variants[0]?.weight).toBe(1.0);
			expect(result.variants[0]?.strategy).toBe("original");
			expect(llm.generate).not.toHaveBeenCalled();
		});
	});

	describe("expandQuery - short queries skip LLM", () => {
		test("single-word query returns original only", async () => {
			const llm = createMockLLMClient("should not be called");
			const result = await expandQuery("TypeScript", llm as never);

			expect(result.source).toBe("original");
			expect(result.variants).toHaveLength(1);
			expect(result.variants[0]?.query).toBe("TypeScript");
			expect(llm.generate).not.toHaveBeenCalled();
		});

		test("empty-ish query returns original only", async () => {
			const llm = createMockLLMClient("should not be called");
			const result = await expandQuery("React", llm as never);

			expect(result.source).toBe("original");
			expect(result.variants).toHaveLength(1);
			expect(llm.generate).not.toHaveBeenCalled();
		});
	});

	describe("expandQuery - LLM expansion", () => {
		test("generates variants from LLM response", async () => {
			const llm = createLLMClientWithExpansion([
				{ query: "ML algorithms and models", strategy: "acronym expansion" },
				{ query: "artificial intelligence techniques", strategy: "broader terminology" },
			]);

			const result = await expandQuery("machine learning approaches", llm as never);

			expect(result.source).toBe("llm");
			expect(result.original).toBe("machine learning approaches");
			expect(result.variants).toHaveLength(3); // original + 2 expansions
		});

		test("original query is always the first variant with weight 1.0", async () => {
			const llm = createLLMClientWithExpansion([
				{ query: "deep learning neural networks", strategy: "related terms" },
			]);

			const result = await expandQuery("machine learning models", llm as never);

			expect(result.variants[0]?.query).toBe("machine learning models");
			expect(result.variants[0]?.weight).toBe(1.0);
			expect(result.variants[0]?.strategy).toBe("original");
		});

		test("expansion variants get default weight 0.6", async () => {
			const llm = createLLMClientWithExpansion([
				{ query: "ML models", strategy: "acronym" },
				{ query: "AI approaches", strategy: "synonym" },
			]);

			const result = await expandQuery("machine learning techniques", llm as never);

			expect(result.variants[1]?.weight).toBe(0.6);
			expect(result.variants[2]?.weight).toBe(0.6);
		});

		test("expansion variants get custom weight when specified", async () => {
			const llm = createLLMClientWithExpansion([{ query: "ML models", strategy: "acronym" }]);

			const result = await expandQuery("machine learning techniques", llm as never, {
				expansionWeight: 0.7,
			});

			expect(result.variants[0]?.weight).toBe(1.0); // original unchanged
			expect(result.variants[1]?.weight).toBe(0.7); // custom weight
		});

		test("handles LLM returning JSON wrapped in markdown code block", async () => {
			const responseJson = JSON.stringify({
				variants: [{ query: "data structures", strategy: "synonym" }],
			});
			const llm = createMockLLMClient(`\`\`\`json\n${responseJson}\n\`\`\``);

			const result = await expandQuery("data structures and algorithms", llm as never);

			expect(result.source).toBe("llm");
			expect(result.variants).toHaveLength(2); // original + 1 expansion
			expect(result.variants[1]?.query).toBe("data structures");
		});

		test("preserves strategy metadata from LLM", async () => {
			const llm = createLLMClientWithExpansion([
				{ query: "NLP techniques", strategy: "acronym substitution" },
				{ query: "text analysis methods", strategy: "related terminology" },
			]);

			const result = await expandQuery("natural language processing", llm as never);

			expect(result.variants[1]?.strategy).toBe("acronym substitution");
			expect(result.variants[2]?.strategy).toBe("related terminology");
		});

		test("correctly uses LLM call parameters", async () => {
			const llm = createLLMClientWithExpansion([{ query: "test variant", strategy: "test" }]);

			await expandQuery("distributed systems architecture", llm as never);

			expect(llm.generate).toHaveBeenCalledTimes(1);
			const calls = (llm.generate as ReturnType<typeof mock>).mock.calls;
			const firstCall = calls[0];
			expect(firstCall).toBeDefined();
			if (!firstCall) {
				throw new Error("Expected expandQuery to make an LLM call");
			}
			// Should have system + user messages
			expect(firstCall[0]).toHaveLength(2);
			expect(firstCall[0][0].role).toBe("system");
			expect(firstCall[0][1].role).toBe("user");
			expect(firstCall[0][1].content).toBe("distributed systems architecture");
			// Should use gemini-3-flash-preview with slight temperature for diversity
			expect(firstCall[1].model).toBe("gemini-3-flash-preview");
			expect(firstCall[1].temperature).toBe(0.3);
			expect(firstCall[1].maxTokens).toBe(300);
		});
	});

	describe("expandQuery - fallback behavior", () => {
		test("falls back to original when LLM fails", async () => {
			const llm = createMockLLMClient(null);
			const result = await expandQuery("machine learning techniques", llm as never);

			expect(result.source).toBe("original");
			expect(result.variants).toHaveLength(1);
			expect(result.variants[0]?.query).toBe("machine learning techniques");
			expect(result.variants[0]?.weight).toBe(1.0);
		});

		test("falls back to original when LLM returns invalid JSON", async () => {
			const llm = createMockLLMClient("This is not JSON at all");
			const result = await expandQuery("machine learning techniques", llm as never);

			expect(result.source).toBe("original");
			expect(result.variants).toHaveLength(1);
		});

		test("falls back to original when LLM returns JSON failing schema validation", async () => {
			const llm = createMockLLMClient(
				JSON.stringify({
					variants: [], // Empty array violates min(1)
				}),
			);
			const result = await expandQuery("machine learning techniques", llm as never);

			expect(result.source).toBe("original");
			expect(result.variants).toHaveLength(1);
		});

		test("falls back to original when LLM returns partial/incomplete JSON", async () => {
			const llm = createMockLLMClient('{"variants": [{"query": "test"');
			const result = await expandQuery("machine learning techniques", llm as never);

			expect(result.source).toBe("original");
		});

		test("falls back to original when LLM returns valid JSON but wrong shape", async () => {
			const llm = createMockLLMClient(
				JSON.stringify({
					expansions: ["variant1", "variant2"], // Wrong key name
				}),
			);
			const result = await expandQuery("machine learning techniques", llm as never);

			expect(result.source).toBe("original");
			expect(result.variants).toHaveLength(1);
		});
	});

	describe("expandQuery - options", () => {
		test("defaults to enabled when no options provided", async () => {
			const llm = createLLMClientWithExpansion([{ query: "test variant", strategy: "test" }]);

			const result = await expandQuery("search for information", llm as never);

			expect(result.source).toBe("llm");
			expect(llm.generate).toHaveBeenCalledTimes(1);
		});

		test("explicit enabled=true calls LLM", async () => {
			const llm = createLLMClientWithExpansion([{ query: "test variant", strategy: "test" }]);

			const result = await expandQuery("search for information", llm as never, { enabled: true });

			expect(result.source).toBe("llm");
			expect(llm.generate).toHaveBeenCalledTimes(1);
		});

		test("enabled=false skips LLM entirely", async () => {
			const llm = createLLMClientWithExpansion([{ query: "should not appear", strategy: "test" }]);

			const result = await expandQuery("search for information", llm as never, { enabled: false });

			expect(result.source).toBe("original");
			expect(result.variants).toHaveLength(1);
			expect(llm.generate).not.toHaveBeenCalled();
		});
	});
});

// =============================================================================
// createOriginalOnly Tests
// =============================================================================

describe("createOriginalOnly", () => {
	test("creates a single-variant result with correct structure", () => {
		const result = createOriginalOnly("test query");

		expect(result.original).toBe("test query");
		expect(result.source).toBe("original");
		expect(result.variants).toHaveLength(1);
		expect(result.variants[0]?.query).toBe("test query");
		expect(result.variants[0]?.weight).toBe(1.0);
		expect(result.variants[0]?.strategy).toBe("original");
	});

	test("preserves the exact query text", () => {
		const query = "  What is the relationship between X and Y?  ";
		const result = createOriginalOnly(query);

		expect(result.original).toBe(query);
		expect(result.variants[0]?.query).toBe(query);
	});
});
