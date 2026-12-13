/**
 * Unit tests for the Conversation Rewriter service.
 *
 * Tests coreference resolution, passthrough behavior, LLM fallback,
 * schema validation, and edge cases.
 */

import { describe, expect, mock, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared/result";
import type { Result } from "@my-second-brain/shared/result";

import {
	type ConversationTurn,
	ConversationTurnSchema,
	RewriterInputSchema,
	RewriterOutputSchema,
	rewriteQuery,
} from "../services/conversation-rewriter.ts";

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
			usage: { promptTokens: 40, completionTokens: 30, totalTokens: 70 },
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

function createLLMClientWithRewrite(rewrittenQuery: string, wasRewritten: boolean): ILLMClient {
	return createMockLLMClient(JSON.stringify({ rewrittenQuery, wasRewritten }));
}

// =============================================================================
// Test Helpers
// =============================================================================

const REACT_HISTORY: ConversationTurn[] = [
	{ role: "user", content: "What are React hooks?" },
	{
		role: "assistant",
		content:
			"React hooks are functions that let you use state and lifecycle features in functional components. The most common hooks are useState, useEffect, and useContext.",
	},
];

const DB_HISTORY: ConversationTurn[] = [
	{ role: "user", content: "Tell me about PostgreSQL" },
	{
		role: "assistant",
		content:
			"PostgreSQL is a powerful open-source relational database. It supports ACID transactions, JSON, and full-text search.",
	},
	{ role: "user", content: "And what about MongoDB?" },
	{
		role: "assistant",
		content:
			"MongoDB is a document-oriented NoSQL database. It stores data in flexible JSON-like documents.",
	},
];

const WRRF_HISTORY: ConversationTurn[] = [
	{ role: "user", content: "What is WRRF?" },
	{
		role: "assistant",
		content:
			"WRRF stands for Weighted Reciprocal Rank Fusion. It's a technique for combining search results from multiple retrieval modalities.",
	},
];

// =============================================================================
// Schema Validation Tests
// =============================================================================

describe("Conversation Rewriter Schemas", () => {
	describe("ConversationTurnSchema", () => {
		test("validates a valid user turn", () => {
			const result = ConversationTurnSchema.safeParse({
				role: "user",
				content: "What are React hooks?",
			});
			expect(result.success).toBe(true);
		});

		test("validates a valid assistant turn", () => {
			const result = ConversationTurnSchema.safeParse({
				role: "assistant",
				content: "React hooks are functions...",
			});
			expect(result.success).toBe(true);
		});

		test("rejects invalid role", () => {
			const result = ConversationTurnSchema.safeParse({
				role: "system",
				content: "test",
			});
			expect(result.success).toBe(false);
		});

		test("rejects empty content", () => {
			const result = ConversationTurnSchema.safeParse({
				role: "user",
				content: "",
			});
			expect(result.success).toBe(false);
		});
	});

	describe("RewriterInputSchema", () => {
		test("validates valid input", () => {
			const result = RewriterInputSchema.safeParse({
				query: "tell me more about that",
				conversationHistory: [
					{ role: "user", content: "What is React?" },
					{ role: "assistant", content: "React is a UI library." },
				],
			});
			expect(result.success).toBe(true);
		});

		test("rejects empty query", () => {
			const result = RewriterInputSchema.safeParse({
				query: "",
				conversationHistory: [{ role: "user", content: "test" }],
			});
			expect(result.success).toBe(false);
		});

		test("rejects empty conversation history", () => {
			const result = RewriterInputSchema.safeParse({
				query: "tell me more",
				conversationHistory: [],
			});
			expect(result.success).toBe(false);
		});
	});

	describe("RewriterOutputSchema", () => {
		test("validates valid output with rewrite", () => {
			const result = RewriterOutputSchema.safeParse({
				rewrittenQuery: "tell me more about React hooks",
				wasRewritten: true,
			});
			expect(result.success).toBe(true);
		});

		test("validates valid output without rewrite", () => {
			const result = RewriterOutputSchema.safeParse({
				rewrittenQuery: "What is TypeScript?",
				wasRewritten: false,
			});
			expect(result.success).toBe(true);
		});

		test("rejects empty rewritten query", () => {
			const result = RewriterOutputSchema.safeParse({
				rewrittenQuery: "",
				wasRewritten: true,
			});
			expect(result.success).toBe(false);
		});

		test("rejects missing wasRewritten", () => {
			const result = RewriterOutputSchema.safeParse({
				rewrittenQuery: "test",
			});
			expect(result.success).toBe(false);
		});
	});
});

// =============================================================================
// rewriteQuery - Passthrough Behavior
// =============================================================================

describe("Conversation Rewriter Service", () => {
	describe("rewriteQuery - passthrough when no history", () => {
		test("returns original query when conversationHistory is undefined", async () => {
			const llm = createMockLLMClient();
			const result = await rewriteQuery("What is React?", undefined, llm as never);

			expect(result.rewrittenQuery).toBe("What is React?");
			expect(result.wasRewritten).toBe(false);
			expect(result.source).toBe("passthrough");
			expect(llm.generate).not.toHaveBeenCalled();
		});

		test("returns original query when conversationHistory is empty", async () => {
			const llm = createMockLLMClient();
			const result = await rewriteQuery("What is React?", [], llm as never);

			expect(result.rewrittenQuery).toBe("What is React?");
			expect(result.wasRewritten).toBe(false);
			expect(result.source).toBe("passthrough");
			expect(llm.generate).not.toHaveBeenCalled();
		});

		test("returns original query when rewriting is disabled", async () => {
			const llm = createMockLLMClient();
			const result = await rewriteQuery(
				"tell me more about that",
				REACT_HISTORY,
				llm as never,
				false, // disabled
			);

			expect(result.rewrittenQuery).toBe("tell me more about that");
			expect(result.wasRewritten).toBe(false);
			expect(result.source).toBe("passthrough");
			expect(llm.generate).not.toHaveBeenCalled();
		});
	});

	// =============================================================================
	// rewriteQuery - LLM Rewriting
	// =============================================================================

	describe("rewriteQuery - LLM coreference resolution", () => {
		test("resolves 'tell me more about that' with React history", async () => {
			const llm = createLLMClientWithRewrite(
				"tell me more about React hooks and state management",
				true,
			);
			const result = await rewriteQuery("tell me more about that", REACT_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("tell me more about React hooks and state management");
			expect(result.wasRewritten).toBe(true);
			expect(result.source).toBe("llm");
		});

		test("resolves 'what about the other one?' with DB history", async () => {
			const llm = createLLMClientWithRewrite("what about PostgreSQL compared to MongoDB?", true);
			const result = await rewriteQuery("what about the other one?", DB_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("what about PostgreSQL compared to MongoDB?");
			expect(result.wasRewritten).toBe(true);
			expect(result.source).toBe("llm");
		});

		test("resolves 'how does it work?' with WRRF history", async () => {
			const llm = createLLMClientWithRewrite(
				"how does WRRF (Weighted Reciprocal Rank Fusion) work?",
				true,
			);
			const result = await rewriteQuery("how does it work?", WRRF_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("how does WRRF (Weighted Reciprocal Rank Fusion) work?");
			expect(result.wasRewritten).toBe(true);
			expect(result.source).toBe("llm");
		});

		test("returns unchanged when query is already self-contained", async () => {
			const llm = createLLMClientWithRewrite("What is TypeScript?", false);
			const result = await rewriteQuery("What is TypeScript?", REACT_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("What is TypeScript?");
			expect(result.wasRewritten).toBe(false);
			expect(result.source).toBe("llm");
		});
	});

	// =============================================================================
	// rewriteQuery - LLM Call Parameters
	// =============================================================================

	describe("rewriteQuery - LLM call parameters", () => {
		test("uses gemini-3-flash-preview with temperature 0 and maxTokens 200", async () => {
			const llm = createLLMClientWithRewrite("rewritten query", true);

			await rewriteQuery("tell me more", REACT_HISTORY, llm as never);

			expect(llm.generate).toHaveBeenCalledTimes(1);
			const calls = (llm.generate as ReturnType<typeof mock>).mock.calls;
			const firstCall = calls[0];
			expect(firstCall).toBeDefined();
			if (!firstCall) {
				throw new Error("Expected rewriteQuery to make an LLM call");
			}

			// Should have system + user messages
			expect(firstCall[0]).toHaveLength(2);
			expect(firstCall[0][0].role).toBe("system");
			expect(firstCall[0][1].role).toBe("user");

			// Should use gemini-3-flash-preview
			expect(firstCall[1].model).toBe("gemini-3-flash-preview");
			expect(firstCall[1].temperature).toBe(0);
			expect(firstCall[1].maxTokens).toBe(200);
		});

		test("includes conversation history in user message", async () => {
			const llm = createLLMClientWithRewrite("rewritten query", true);

			await rewriteQuery("tell me more", REACT_HISTORY, llm as never);

			const calls = (llm.generate as ReturnType<typeof mock>).mock.calls;
			const userMessage = calls[0]?.[0][1].content;

			expect(userMessage).toContain("What are React hooks?");
			expect(userMessage).toContain("React hooks are functions");
			expect(userMessage).toContain("tell me more");
		});

		test("limits conversation history to last 6 turns", async () => {
			const longHistory: ConversationTurn[] = [
				{ role: "user", content: "Turn 1" },
				{ role: "assistant", content: "Response 1" },
				{ role: "user", content: "Turn 2" },
				{ role: "assistant", content: "Response 2" },
				{ role: "user", content: "Turn 3" },
				{ role: "assistant", content: "Response 3" },
				{ role: "user", content: "Turn 4" },
				{ role: "assistant", content: "Response 4" },
			];

			const llm = createLLMClientWithRewrite("rewritten", true);
			await rewriteQuery("what about that?", longHistory, llm as never);

			const calls = (llm.generate as ReturnType<typeof mock>).mock.calls;
			const userMessage = calls[0]?.[0][1].content;

			// First two turns should be trimmed
			expect(userMessage).not.toContain("Turn 1");
			expect(userMessage).not.toContain("Response 1");
			// Last six turns should be present
			expect(userMessage).toContain("Turn 2");
			expect(userMessage).toContain("Response 4");
		});
	});

	// =============================================================================
	// rewriteQuery - Fallback Behavior
	// =============================================================================

	describe("rewriteQuery - fallback on LLM failure", () => {
		test("returns original query when LLM fails", async () => {
			const llm = createMockLLMClient(null); // LLM error
			const result = await rewriteQuery("tell me more about that", REACT_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("tell me more about that");
			expect(result.wasRewritten).toBe(false);
			expect(result.source).toBe("passthrough");
		});

		test("returns original query when LLM returns invalid JSON", async () => {
			const llm = createMockLLMClient("This is not valid JSON at all");
			const result = await rewriteQuery("tell me more", REACT_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("tell me more");
			expect(result.wasRewritten).toBe(false);
			expect(result.source).toBe("passthrough");
		});

		test("returns original query when LLM returns JSON failing schema validation", async () => {
			const llm = createMockLLMClient(
				JSON.stringify({
					rewrittenQuery: "", // Empty string violates min(1)
					wasRewritten: true,
				}),
			);
			const result = await rewriteQuery("tell me more", REACT_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("tell me more");
			expect(result.wasRewritten).toBe(false);
			expect(result.source).toBe("passthrough");
		});

		test("returns original query when LLM returns partial JSON", async () => {
			const llm = createMockLLMClient('{"rewrittenQuery": "test"');
			const result = await rewriteQuery("how does it work?", WRRF_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("how does it work?");
			expect(result.wasRewritten).toBe(false);
			expect(result.source).toBe("passthrough");
		});

		test("returns original query when LLM returns missing wasRewritten field", async () => {
			const llm = createMockLLMClient(
				JSON.stringify({
					rewrittenQuery: "some rewritten query",
				}),
			);
			const result = await rewriteQuery("tell me more", REACT_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("tell me more");
			expect(result.wasRewritten).toBe(false);
			expect(result.source).toBe("passthrough");
		});
	});

	// =============================================================================
	// rewriteQuery - Markdown-Wrapped JSON
	// =============================================================================

	describe("rewriteQuery - markdown-wrapped JSON handling", () => {
		test("parses JSON wrapped in markdown code block", async () => {
			const json = JSON.stringify({
				rewrittenQuery: "tell me more about React hooks",
				wasRewritten: true,
			});
			const llm = createMockLLMClient(`\`\`\`json\n${json}\n\`\`\``);
			const result = await rewriteQuery("tell me more about that", REACT_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("tell me more about React hooks");
			expect(result.wasRewritten).toBe(true);
			expect(result.source).toBe("llm");
		});

		test("parses JSON wrapped in plain markdown code block", async () => {
			const json = JSON.stringify({
				rewrittenQuery: "expanded query",
				wasRewritten: true,
			});
			const llm = createMockLLMClient(`\`\`\`\n${json}\n\`\`\``);
			const result = await rewriteQuery("what?", REACT_HISTORY, llm as never);

			expect(result.rewrittenQuery).toBe("expanded query");
			expect(result.wasRewritten).toBe(true);
			expect(result.source).toBe("llm");
		});
	});

	// =============================================================================
	// rewriteQuery - enabled flag
	// =============================================================================

	describe("rewriteQuery - enabled flag defaults", () => {
		test("enabled by default when not specified", async () => {
			const llm = createLLMClientWithRewrite("rewritten", true);
			const result = await rewriteQuery(
				"tell me more",
				REACT_HISTORY,
				llm as never,
				// enabled not provided, should default to true
			);

			expect(result.source).toBe("llm");
			expect(llm.generate).toHaveBeenCalledTimes(1);
		});

		test("explicitly enabled works the same", async () => {
			const llm = createLLMClientWithRewrite("rewritten", true);
			const result = await rewriteQuery("tell me more", REACT_HISTORY, llm as never, true);

			expect(result.source).toBe("llm");
			expect(llm.generate).toHaveBeenCalledTimes(1);
		});
	});

	// =============================================================================
	// rewriteQuery - Single-turn history
	// =============================================================================

	describe("rewriteQuery - single-turn history", () => {
		test("rewrites with just one prior turn", async () => {
			const singleTurn: ConversationTurn[] = [{ role: "user", content: "What is Qdrant?" }];

			const llm = createLLMClientWithRewrite("tell me more about Qdrant vector database", true);
			const result = await rewriteQuery("tell me more about that", singleTurn, llm as never);

			expect(result.rewrittenQuery).toBe("tell me more about Qdrant vector database");
			expect(result.wasRewritten).toBe(true);
			expect(result.source).toBe("llm");
		});
	});
});
