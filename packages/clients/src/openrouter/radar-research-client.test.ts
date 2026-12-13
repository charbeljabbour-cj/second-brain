import { expect, mock, test } from "bun:test";
import type { RadarResearchScope } from "@my-second-brain/app";
import { OpenRouterRadarResearchClient } from "./radar-research-client.ts";

const scope: RadarResearchScope = {
	domains: ["ai"],
	platforms: ["x", "linkedin"],
	lookbackHours: 72,
	keywords: ["agent evaluation"],
	excludedTerms: ["crypto"],
	watchedAccounts: [],
	language: "en",
	region: null,
	maxCandidates: 10,
	minConfidence: 0.65,
};

test("OpenRouter Radar research returns only source-cited observations", async () => {
	const fetchImpl = mock(async (_input: RequestInfo | URL, init?: RequestInit) => {
		const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
		expect(body["tools"]).toEqual([
			{
				type: "openrouter:web_search",
				parameters: { max_results: 10, max_total_results: 30, search_context_size: "medium" },
			},
		]);
		return new Response(
			JSON.stringify({
				id: "generation-1",
				model: "x-ai/grok-4.1-fast",
				choices: [
					{
						finish_reason: "stop",
						message: {
							role: "assistant",
							content: JSON.stringify({
								candidates: [
									{
										title: "Evidence traces are becoming standard in agent evaluation",
										summary:
											"Teams are asking for auditable evidence behind agent evaluation scores.",
										domain: "ai",
										observedAt: "2026-08-01T05:00:00.000Z",
										confidence: 0.82,
										momentumScore: 0.73,
										relevanceScore: 0.9,
										whyTrending: "Two independent professional networks are discussing it.",
										observations: [
											{
												platform: "x",
												externalId: "101",
												url: "https://x.com/example/status/101",
												title: "Evidence traces",
												excerpt: "Aggregate scores are not enough.",
												author: "Builder",
												publishedAt: "2026-08-01T04:00:00.000Z",
												metrics: { likes: 12 },
											},
											{
												platform: "linkedin",
												externalId: "not-cited",
												url: "https://www.linkedin.com/posts/not-cited",
												title: "Invented result",
												excerpt: "This URL was not in search results.",
												author: null,
												publishedAt: null,
												metrics: {},
											},
										],
									},
								],
							}),
							annotations: [
								{
									type: "url_citation",
									url_citation: {
										url: "https://x.com/example/status/101",
										title: "Evidence traces",
									},
								},
							],
						},
					},
				],
				usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
			}),
			{ status: 200, headers: { "content-type": "application/json" } },
		);
	});
	const client = new OpenRouterRadarResearchClient({ apiKey: "test", fetch: fetchImpl });

	const result = await client.research(scope);

	expect(result.ok).toBe(true);
	if (!result.ok) return;
	expect(result.value.candidates).toHaveLength(1);
	expect(result.value.candidates[0]?.observations).toHaveLength(1);
	expect(result.value.candidates[0]?.observations[0]?.platform).toBe("x");
	expect(result.value.candidates[0]?.observations[0]?.metrics).toEqual({});
});

test("OpenRouter Radar research exposes provider rate limits as retryable errors", async () => {
	const client = new OpenRouterRadarResearchClient({
		apiKey: "test",
		fetch: mock(async () => new Response(null, { status: 429, headers: { "retry-after": "12" } })),
	});

	const result = await client.research(scope);

	expect(result.ok).toBe(false);
	if (result.ok) return;
	expect(result.error).toEqual({
		code: "RATE_LIMITED",
		message: "OpenRouter rate-limited Radar research.",
		retryAfterMs: 12_000,
	});
});
