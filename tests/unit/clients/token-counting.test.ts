/**
 * Unit tests for embedding token counter adapters.
 */

import { describe, expect, mock, test } from "bun:test";
import {
	createBestEffortEmbeddingTokenCounter,
	createCohereHostedTokenCounter,
	createEmbeddingTokenCounter,
	createOpenAiEmbeddingTokenCounter,
} from "@my-second-brain/clients/token-counting";

describe("token counting adapters", () => {
	test("counts OpenAI embedding tokens with cl100k_base", () => {
		const result = createOpenAiEmbeddingTokenCounter("openai/text-embedding-3-small");

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.accuracy).toBe("exact");
			expect(result.value.provider).toBe("openai");
			expect(result.value.count("Hello world")).toBe(2);
		}
	});

	test("returns an unsupported result for sync Cohere chunk counting", async () => {
		const result = await createEmbeddingTokenCounter("embed-v4.0");

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("TOKEN_COUNTER_UNSUPPORTED");
		}
	});

	test("falls back to estimated counting when exact tokenizer setup fails", async () => {
		const fetcher = mock(async () => new Response("not found", { status: 404 }));
		const counter = await createBestEffortEmbeddingTokenCounter("voyage-4-large", {
			fetch: fetcher,
		});

		expect(counter.accuracy).toBe("estimated");
		expect(counter.provider).toBe("estimated");
		expect(counter.count("This is fallback text.")).toBeGreaterThan(0);
	});

	test("counts Cohere tokens through the hosted tokenize endpoint", async () => {
		const calls: string[] = [];
		const fetcher = mock(async (url: string | URL | Request, init?: RequestInit) => {
			calls.push(String(url));
			expect(init?.method).toBe("POST");
			expect(init?.body).toBe(JSON.stringify({ text: "tokenize me", model: "embed-v4.0" }));
			return new Response(JSON.stringify({ tokens: [1, 2, 3] }));
		});
		const counter = createCohereHostedTokenCounter("test-key", "embed-v4.0", {
			fetch: fetcher,
			baseUrl: "https://api.example.test/v1",
		});

		const result = await counter.count("tokenize me");

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toBe(3);
		}
		expect(calls).toEqual(["https://api.example.test/v1/tokenize"]);
	});
});
