import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { LLMClient } from "@my-second-brain/clients/openrouter/llm-client";

function makeChatCompletion(
	content: unknown,
	options: {
		readonly id?: string;
		readonly finishReason?: "stop" | "length" | "content_filter" | "tool_calls" | "error";
		readonly rawContent?: boolean;
	} = {},
) {
	return {
		id: options.id ?? "chatcmpl-test",
		object: "chat.completion",
		created: 1_788_000_000,
		model: "google/gemini-3-flash-preview",
		choices: [
			{
				index: 0,
				message: {
					role: "assistant",
					content: options.rawContent ? String(content) : JSON.stringify(content),
				},
				finish_reason: options.finishReason ?? "stop",
			},
		],
		usage: {
			prompt_tokens: 100,
			completion_tokens: 80,
			total_tokens: 180,
		},
	};
}

function jsonResponse(content: unknown, options?: Parameters<typeof makeChatCompletion>[1]) {
	return new Response(JSON.stringify(makeChatCompletion(content, options)), {
		status: 200,
		headers: { "Content-Type": "application/json" },
	});
}

describe("LLMClient.generateJSON", () => {
	let originalFetch: typeof globalThis.fetch;

	beforeEach(() => {
		originalFetch = globalThis.fetch;
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	test("requests strict JSON Schema output from capable providers", async () => {
		const fetchMock = mock(() =>
			Promise.resolve(jsonResponse({ answer: "ok", evidence: [] })),
		) as unknown as typeof globalThis.fetch;
		globalThis.fetch = fetchMock;

		const client = new LLMClient({ apiKey: "test-key" });
		const result = await client.generateJSON<{ answer: string; evidence: unknown[] }>(
			[{ role: "user", content: "Return an answer." }],
			{
				schema: {
					type: "object",
					properties: {
						answer: { type: "string" },
						evidence: {
							type: "array",
							items: {
								type: "object",
								properties: {
									excerpt: { type: "string" },
									confidence: { type: "number" },
								},
								required: ["excerpt"],
							},
						},
					},
					required: ["answer"],
				},
				maxTokens: 2400,
			},
		);

		expect(result.ok).toBe(true);
		const call = (fetchMock as unknown as ReturnType<typeof mock>).mock.calls[0];
		expect(call).toBeDefined();
		if (call === undefined) return;
		const body = JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;
		const responseFormat = body["response_format"] as Record<string, unknown>;
		const jsonSchema = responseFormat["json_schema"] as Record<string, unknown>;

		expect(responseFormat["type"]).toBe("json_schema");
		expect(jsonSchema["name"]).toBe("structured_response");
		expect(jsonSchema["strict"]).toBe(true);
		expect(jsonSchema["schema"]).toEqual({
			type: "object",
			properties: {
				answer: { type: "string" },
				evidence: {
					type: "array",
					items: {
						type: "object",
						properties: {
							excerpt: { type: "string" },
							confidence: { type: "number" },
						},
						required: ["excerpt", "confidence"],
						additionalProperties: false,
					},
				},
			},
			required: ["answer", "evidence"],
			additionalProperties: false,
		});
		expect(body["provider"]).toBeUndefined();
	});

	test("retries a length-truncated JSON response once with a larger bounded budget", async () => {
		const fetchMock = mock()
			.mockResolvedValueOnce(
				jsonResponse('{"answer":"unfinished', {
					id: "gen-truncated",
					finishReason: "length",
					rawContent: true,
				}),
			)
			.mockResolvedValueOnce(
				jsonResponse({ answer: "complete" }, { id: "gen-complete" }),
			) as unknown as typeof globalThis.fetch;
		globalThis.fetch = fetchMock;

		const client = new LLMClient({ apiKey: "test-key" });
		const result = await client.generateJSON<{ answer: string }>(
			[{ role: "user", content: "Return an answer." }],
			{
				schema: {
					type: "object",
					properties: { answer: { type: "string" } },
					required: ["answer"],
				},
				maxTokens: 2400,
			},
		);

		expect(result).toEqual({
			ok: true,
			value: {
				data: { answer: "complete" },
				model: "google/gemini-3-flash-preview",
				usage: { promptTokens: 100, completionTokens: 80, totalTokens: 180 },
				finishReason: "stop",
				generationId: "gen-complete",
			},
		});
		const calls = (fetchMock as unknown as ReturnType<typeof mock>).mock.calls;
		expect(calls).toHaveLength(2);
		expect(JSON.parse(String((calls[0]?.[1] as RequestInit).body)).max_tokens).toBe(2400);
		expect(JSON.parse(String((calls[1]?.[1] as RequestInit).body)).max_tokens).toBe(4800);
	});

	test("exposes completion reason and generation ID when the bounded retry is also truncated", async () => {
		const fetchMock = mock()
			.mockResolvedValueOnce(
				jsonResponse('{"answer":"unfinished', {
					id: "gen-truncated-1",
					finishReason: "length",
					rawContent: true,
				}),
			)
			.mockResolvedValueOnce(
				jsonResponse('{"answer":"still unfinished', {
					id: "gen-truncated-2",
					finishReason: "length",
					rawContent: true,
				}),
			) as unknown as typeof globalThis.fetch;
		globalThis.fetch = fetchMock;

		const client = new LLMClient({ apiKey: "test-key" });
		const result = await client.generateJSON<{ answer: string }>(
			[{ role: "user", content: "Return an answer." }],
			{
				schema: {
					type: "object",
					properties: { answer: { type: "string" } },
					required: ["answer"],
				},
				maxTokens: 2400,
			},
		);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toMatchObject({
			code: "LLM_PARSE_ERROR",
			finishReason: "length",
			generationId: "gen-truncated-2",
		});
		expect(result.error.message).toContain("finish_reason=length");
		expect(result.error.message).toContain("generation_id=gen-truncated-2");
	});
});

describe("LLMClient.generateProposals", () => {
	let originalFetch: typeof globalThis.fetch;

	beforeEach(() => {
		originalFetch = globalThis.fetch;
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	test("does not impose a highlight count or output-token cap", async () => {
		const fetchMock = mock(() =>
			Promise.resolve(
				new Response(
					JSON.stringify(
						makeChatCompletion({
							candidates: [
								{
									text: "A useful passage",
									rationale: "Worth saving",
									confidence: 0.9,
									suggestedTags: ["taste"],
									suggestedConcepts: ["taste"],
									isSummary: false,
								},
							],
							suggestedTags: ["taste"],
						}),
					),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			),
		) as unknown as typeof globalThis.fetch;
		globalThis.fetch = fetchMock;

		const client = new LLMClient({ apiKey: "test-key" });
		const result = await client.generateProposals({
			documentId: "doc-1",
			title: "Defining Taste",
			author: null,
			content: "A useful passage",
			wordCount: 3,
			category: "article",
			existingTags: [],
		});

		expect(result.ok).toBe(true);
		const mockRef = fetchMock as unknown as ReturnType<typeof mock>;
		const call = mockRef.mock.calls[0];
		expect(call).toBeDefined();
		if (call === undefined) return;

		const options = call[1] as RequestInit;
		const body = JSON.parse(String(options.body)) as {
			max_tokens?: number;
			messages: { role: string; content: string }[];
		};
		const prompt = body.messages.map((message) => message.content).join("\n");

		expect(body.max_tokens).toBeUndefined();
		expect(prompt).not.toContain("3-7 highlights");
		expect(prompt).not.toContain("1-3 highlights");
		expect(prompt).toContain("Extract every valuable, non-duplicative highlight");
		expect(prompt).toContain("Do not stop at an arbitrary target count");
	});
});
