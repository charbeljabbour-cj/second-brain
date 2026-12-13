/**
 * Unit tests for the Query Planner service.
 *
 * Tests query decomposition, filter extraction, complexity classification,
 * graph expansion detection, and fallback behavior.
 */

import { describe, expect, mock, test } from "bun:test";
import {
	createPassthroughPlan,
	resolveFilterHints,
	safeParseQueryPlan,
} from "@my-second-brain/domain/services/query-plan";
import { err, ok } from "@my-second-brain/shared/result";
import type { Result } from "@my-second-brain/shared/result";

import { createSimplePlan, planQuery } from "../services/query-planner.ts";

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
			usage: { promptTokens: 50, completionTokens: 80, totalTokens: 130 },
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

function createLLMClientWithPlan(plan: Record<string, unknown>): ILLMClient {
	return createMockLLMClient(JSON.stringify(plan));
}

// =============================================================================
// Domain Type Tests
// =============================================================================

describe("Query Plan Domain Types", () => {
	describe("QueryPlanSchema validation", () => {
		test("validates a minimal valid plan", () => {
			const result = safeParseQueryPlan({
				subQueries: [{ query: "test", weight: 1.0, intent: "Direct search" }],
				filters: {},
				complexity: "factual",
				needsGraphExpansion: false,
			});
			expect(result.success).toBe(true);
		});

		test("validates a plan with multiple sub-queries", () => {
			const result = safeParseQueryPlan({
				subQueries: [
					{ query: "concept A", weight: 0.6, intent: "Find concept A" },
					{ query: "concept B", weight: 0.4, intent: "Find concept B" },
				],
				filters: {},
				complexity: "comparison",
				needsGraphExpansion: true,
			});
			expect(result.success).toBe(true);
		});

		test("validates a plan with full filters", () => {
			const result = safeParseQueryPlan({
				subQueries: [{ query: "test", weight: 1.0, intent: "Search" }],
				filters: {
					dateRange: {
						from: "2025-01-01T00:00:00.000Z",
						to: "2025-06-30T23:59:59.000Z",
					},
					categories: ["article", "pdf"],
					modalities: ["text", "document"],
				},
				complexity: "synthesis",
				needsGraphExpansion: false,
			});
			expect(result.success).toBe(true);
		});

		test("rejects plan with empty sub-queries", () => {
			const result = safeParseQueryPlan({
				subQueries: [],
				filters: {},
				complexity: "factual",
				needsGraphExpansion: false,
			});
			expect(result.success).toBe(false);
		});

		test("rejects plan with more than 3 sub-queries", () => {
			const result = safeParseQueryPlan({
				subQueries: [
					{ query: "a", weight: 0.25, intent: "A" },
					{ query: "b", weight: 0.25, intent: "B" },
					{ query: "c", weight: 0.25, intent: "C" },
					{ query: "d", weight: 0.25, intent: "D" },
				],
				filters: {},
				complexity: "factual",
				needsGraphExpansion: false,
			});
			expect(result.success).toBe(false);
		});

		test("rejects sub-query with weight below 0.1", () => {
			const result = safeParseQueryPlan({
				subQueries: [{ query: "test", weight: 0.05, intent: "Search" }],
				filters: {},
				complexity: "factual",
				needsGraphExpansion: false,
			});
			expect(result.success).toBe(false);
		});

		test("rejects sub-query with weight above 1.0", () => {
			const result = safeParseQueryPlan({
				subQueries: [{ query: "test", weight: 1.5, intent: "Search" }],
				filters: {},
				complexity: "factual",
				needsGraphExpansion: false,
			});
			expect(result.success).toBe(false);
		});

		test("rejects invalid complexity value", () => {
			const result = safeParseQueryPlan({
				subQueries: [{ query: "test", weight: 1.0, intent: "Search" }],
				filters: {},
				complexity: "invalid",
				needsGraphExpansion: false,
			});
			expect(result.success).toBe(false);
		});

		test("rejects invalid modality in filters", () => {
			const result = safeParseQueryPlan({
				subQueries: [{ query: "test", weight: 1.0, intent: "Search" }],
				filters: {
					modalities: ["text", "invalid_modality"],
				},
				complexity: "factual",
				needsGraphExpansion: false,
			});
			expect(result.success).toBe(false);
		});
	});

	describe("createPassthroughPlan", () => {
		test("creates a single sub-query plan with the original query", () => {
			const plan = createPassthroughPlan("What is TypeScript?");

			expect(plan.subQueries).toHaveLength(1);
			expect(plan.subQueries[0]?.query).toBe("What is TypeScript?");
			expect(plan.subQueries[0]?.weight).toBe(1.0);
			expect(plan.complexity).toBe("factual");
			expect(plan.needsGraphExpansion).toBe(false);
			expect(plan.filters).toEqual({});
		});
	});

	describe("resolveFilterHints", () => {
		test("resolves ISO date strings to Date objects", () => {
			const resolved = resolveFilterHints({
				dateRange: {
					from: "2025-01-01T00:00:00.000Z",
					to: "2025-06-30T23:59:59.000Z",
				},
			});

			expect(resolved.dateRange).toBeDefined();
			expect(resolved.dateRange?.from).toBeInstanceOf(Date);
			expect(resolved.dateRange?.to).toBeInstanceOf(Date);
			expect(resolved.dateRange?.from?.toISOString()).toBe("2025-01-01T00:00:00.000Z");
		});

		test("handles empty filters", () => {
			const resolved = resolveFilterHints({});
			expect(resolved.dateRange).toBeUndefined();
			expect(resolved.categories).toBeUndefined();
			expect(resolved.modalities).toBeUndefined();
		});

		test("preserves categories and modalities", () => {
			const resolved = resolveFilterHints({
				categories: ["article", "pdf"],
				modalities: ["text", "document"],
			});

			expect(resolved.categories).toEqual(["article", "pdf"]);
			expect(resolved.modalities).toEqual(["text", "document"]);
		});

		test("handles partial date range (from only)", () => {
			const resolved = resolveFilterHints({
				dateRange: { from: "2025-01-01T00:00:00.000Z" },
			});

			expect(resolved.dateRange).toBeDefined();
			expect(resolved.dateRange?.from).toBeInstanceOf(Date);
			expect(resolved.dateRange?.to).toBeUndefined();
		});

		test("handles partial date range (to only)", () => {
			const resolved = resolveFilterHints({
				dateRange: { to: "2025-06-30T23:59:59.000Z" },
			});

			expect(resolved.dateRange).toBeDefined();
			expect(resolved.dateRange?.from).toBeUndefined();
			expect(resolved.dateRange?.to).toBeInstanceOf(Date);
		});
	});
});

// =============================================================================
// Query Planner Service Tests
// =============================================================================

describe("Query Planner Service", () => {
	describe("planQuery - short queries skip LLM", () => {
		test("queries with 5 or fewer words use passthrough (no LLM call)", async () => {
			const llm = createMockLLMClient("{}");
			const result = await planQuery("What is React?", llm as never);

			expect(result.source).toBe("passthrough");
			expect(result.plan.subQueries).toHaveLength(1);
			expect(result.plan.subQueries[0]?.query).toBe("What is React?");
			expect(llm.generate).not.toHaveBeenCalled();
		});

		test("single-word query uses passthrough", async () => {
			const llm = createMockLLMClient("{}");
			const result = await planQuery("TypeScript", llm as never);

			expect(result.source).toBe("passthrough");
			expect(llm.generate).not.toHaveBeenCalled();
		});

		test("5-word query uses passthrough", async () => {
			const llm = createMockLLMClient("{}");
			const result = await planQuery("How does React hooks work", llm as never);

			expect(result.source).toBe("passthrough");
			expect(llm.generate).not.toHaveBeenCalled();
		});
	});

	describe("planQuery - LLM decomposition", () => {
		test("decomposes complex query with LLM returning valid JSON", async () => {
			const plan = {
				subQueries: [
					{ query: "machine learning fundamentals", weight: 0.6, intent: "Core ML concepts" },
					{ query: "deep learning vs traditional ML", weight: 0.4, intent: "Comparison aspect" },
				],
				filters: {},
				complexity: "synthesis",
				needsGraphExpansion: false,
			};
			const llm = createLLMClientWithPlan(plan);
			const result = await planQuery(
				"What have I learned about machine learning and how does deep learning compare to traditional approaches?",
				llm as never,
			);

			expect(result.source).toBe("llm");
			expect(result.plan.subQueries).toHaveLength(2);
			expect(result.plan.complexity).toBe("synthesis");
		});

		test("handles LLM returning JSON wrapped in markdown code block", async () => {
			const planJson = JSON.stringify({
				subQueries: [{ query: "test query", weight: 1.0, intent: "Direct search" }],
				filters: {},
				complexity: "factual",
				needsGraphExpansion: false,
			});
			const llm = createMockLLMClient(`\`\`\`json\n${planJson}\n\`\`\``);
			const result = await planQuery(
				"This is a longer query that has more than five words in it",
				llm as never,
			);

			expect(result.source).toBe("llm");
			expect(result.plan.subQueries).toHaveLength(1);
		});

		test("extracts date range filters from LLM response", async () => {
			const plan = {
				subQueries: [{ query: "articles from last month", weight: 1.0, intent: "Temporal search" }],
				filters: {
					dateRange: {
						from: "2026-01-01T00:00:00.000Z",
						to: "2026-01-31T23:59:59.000Z",
					},
				},
				complexity: "factual",
				needsGraphExpansion: false,
			};
			const llm = createLLMClientWithPlan(plan);
			const result = await planQuery(
				"What articles did I read in January about distributed systems and microservices?",
				llm as never,
			);

			expect(result.source).toBe("llm");
			expect(result.plan.filters.dateRange).toBeDefined();
			expect(result.plan.filters.dateRange?.from).toBe("2026-01-01T00:00:00.000Z");
		});

		test("extracts category filters from LLM response", async () => {
			const plan = {
				subQueries: [{ query: "podcast episodes about AI", weight: 1.0, intent: "Podcast search" }],
				filters: {
					categories: ["podcast"],
					modalities: ["audio"],
				},
				complexity: "factual",
				needsGraphExpansion: false,
			};
			const llm = createLLMClientWithPlan(plan);
			const result = await planQuery(
				"Find all the podcast episodes I have saved about artificial intelligence and machine learning",
				llm as never,
			);

			expect(result.source).toBe("llm");
			expect(result.plan.filters.categories).toEqual(["podcast"]);
			expect(result.plan.filters.modalities).toEqual(["audio"]);
		});

		test("detects graph expansion need from LLM", async () => {
			const plan = {
				subQueries: [
					{
						query: "concepts related to graph databases",
						weight: 0.7,
						intent: "Graph DB concepts",
					},
					{ query: "knowledge graph applications", weight: 0.3, intent: "Applications" },
				],
				filters: {},
				complexity: "synthesis",
				needsGraphExpansion: true,
			};
			const llm = createLLMClientWithPlan(plan);
			const result = await planQuery(
				"What concepts are related to graph databases and how are knowledge graphs applied in practice?",
				llm as never,
			);

			expect(result.source).toBe("llm");
			expect(result.plan.needsGraphExpansion).toBe(true);
		});

		test("correctly uses LLM call parameters", async () => {
			const llm = createLLMClientWithPlan({
				subQueries: [{ query: "test", weight: 1.0, intent: "Test" }],
				filters: {},
				complexity: "factual",
				needsGraphExpansion: false,
			});

			await planQuery(
				"This query is long enough to trigger the LLM decomposition path",
				llm as never,
			);

			expect(llm.generate).toHaveBeenCalledTimes(1);
			const calls = (llm.generate as ReturnType<typeof mock>).mock.calls;
			const firstCall = calls[0];
			expect(firstCall).toBeDefined();
			if (!firstCall) {
				throw new Error("Expected planQuery to make an LLM call");
			}
			// Should have system + user messages
			expect(firstCall[0]).toHaveLength(2);
			expect(firstCall[0][0].role).toBe("system");
			expect(firstCall[0][1].role).toBe("user");
			// Should use gemini-3-flash-preview with temperature 0
			expect(firstCall[1].model).toBe("gemini-3-flash-preview");
			expect(firstCall[1].temperature).toBe(0);
			expect(firstCall[1].maxTokens).toBe(500);
		});
	});

	describe("planQuery - fallback behavior", () => {
		test("falls back to passthrough when LLM fails", async () => {
			const llm = createMockLLMClient(null);
			const result = await planQuery(
				"This is a longer query that would normally trigger LLM decomposition",
				llm as never,
			);

			expect(result.source).toBe("passthrough");
			expect(result.plan.subQueries).toHaveLength(1);
			expect(result.plan.subQueries[0]?.query).toBe(
				"This is a longer query that would normally trigger LLM decomposition",
			);
		});

		test("falls back to passthrough when LLM returns invalid JSON", async () => {
			const llm = createMockLLMClient("This is not JSON at all");
			const result = await planQuery(
				"This is a longer query that would normally trigger LLM decomposition",
				llm as never,
			);

			expect(result.source).toBe("passthrough");
			expect(result.plan.subQueries).toHaveLength(1);
		});

		test("falls back to passthrough when LLM returns JSON that fails schema validation", async () => {
			const llm = createMockLLMClient(
				JSON.stringify({
					subQueries: [], // Empty array violates min(1)
					filters: {},
					complexity: "factual",
					needsGraphExpansion: false,
				}),
			);
			const result = await planQuery(
				"This is a longer query that would normally trigger LLM decomposition",
				llm as never,
			);

			expect(result.source).toBe("passthrough");
			expect(result.plan.subQueries).toHaveLength(1);
		});

		test("falls back to passthrough when LLM returns partial/incomplete JSON", async () => {
			const llm = createMockLLMClient('{"subQueries": [{"query": "test"');
			const result = await planQuery(
				"This is a longer query that would normally trigger LLM decomposition",
				llm as never,
			);

			expect(result.source).toBe("passthrough");
		});
	});

	describe("planQuery - heuristic classification", () => {
		test("detects comparison queries", async () => {
			const llm = createMockLLMClient(null); // Force heuristic
			const result = await planQuery(
				"What are the differences between React and Vue and how do they compare",
				llm as never,
			);

			expect(result.source).toBe("passthrough");
			expect(result.plan.complexity).toBe("comparison");
		});

		test("detects comparison with 'vs' keyword", async () => {
			const llm = createMockLLMClient(null);
			const result = await planQuery(
				"TypeScript vs JavaScript which one should I use for this project",
				llm as never,
			);

			expect(result.plan.complexity).toBe("comparison");
		});

		test("detects comparison with 'pros and cons' keyword", async () => {
			const llm = createMockLLMClient(null);
			const result = await planQuery(
				"What are the pros and cons of using microservices architecture here",
				llm as never,
			);

			expect(result.plan.complexity).toBe("comparison");
		});

		test("detects synthesis queries", async () => {
			const llm = createMockLLMClient(null);
			const result = await planQuery(
				"Explain how distributed systems handle consistency and availability at scale",
				llm as never,
			);

			expect(result.source).toBe("passthrough");
			expect(result.plan.complexity).toBe("synthesis");
		});

		test("detects synthesis with 'summarize' keyword", async () => {
			const llm = createMockLLMClient(null);
			const result = await planQuery(
				"Can you summarize everything I have read about functional programming",
				llm as never,
			);

			expect(result.plan.complexity).toBe("synthesis");
		});

		test("detects synthesis with 'what have I' keyword", async () => {
			const llm = createMockLLMClient(null);
			const result = await planQuery(
				"What have I learned about machine learning and neural networks recently",
				llm as never,
			);

			expect(result.plan.complexity).toBe("synthesis");
		});

		test("defaults to factual for simple queries", async () => {
			const llm = createMockLLMClient(null);
			const result = await planQuery(
				"I would like to find information about the Rust programming language please",
				llm as never,
			);

			expect(result.source).toBe("passthrough");
			expect(result.plan.complexity).toBe("factual");
		});

		test("detects graph expansion need from 'related' keyword", async () => {
			const llm = createMockLLMClient(null);
			const result = await planQuery(
				"What concepts are related to functional programming in my knowledge base",
				llm as never,
			);

			expect(result.plan.needsGraphExpansion).toBe(true);
		});

		test("detects graph expansion need from 'connected' keyword", async () => {
			const llm = createMockLLMClient(null);
			const result = await planQuery(
				"How is machine learning connected to statistics and probability theory here",
				llm as never,
			);

			expect(result.plan.needsGraphExpansion).toBe(true);
		});

		test("no graph expansion for simple factual queries", async () => {
			const llm = createMockLLMClient(null);
			const result = await planQuery(
				"I would like to find information about the Rust programming language please",
				llm as never,
			);

			expect(result.plan.needsGraphExpansion).toBe(false);
		});
	});

	describe("createSimplePlan", () => {
		test("creates a passthrough plan with source marker", () => {
			const result = createSimplePlan("test query");

			expect(result.source).toBe("passthrough");
			expect(result.plan.subQueries).toHaveLength(1);
			expect(result.plan.subQueries[0]?.query).toBe("test query");
			expect(result.plan.subQueries[0]?.weight).toBe(1.0);
			expect(result.plan.complexity).toBe("factual");
			expect(result.plan.needsGraphExpansion).toBe(false);
		});
	});
});
