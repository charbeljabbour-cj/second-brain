import { afterEach, describe, expect, mock, test } from "bun:test";
import { OpenRouterModelCatalogClient } from "@my-second-brain/clients/openrouter";

const originalFetch = globalThis.fetch;
const authorizationHeader = "Authorization";

afterEach(() => {
	globalThis.fetch = originalFetch;
});

describe("OpenRouterModelCatalogClient", () => {
	test("requests every output modality", async () => {
		const fetchMock = mock(() => Promise.resolve(Response.json({ data: [] })));
		globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

		const result = await new OpenRouterModelCatalogClient({
			apiKey: "test-key",
			baseUrl: "https://openrouter.example/api/v1",
		}).listModels();

		expect(result.ok).toBe(true);
		expect(fetchMock).toHaveBeenCalledWith(
			"https://openrouter.example/api/v1/models?output_modalities=all",
			{
				headers: { [authorizationHeader]: "Bearer test-key" },
			},
		);
	});

	test("tolerates non-price metadata inside the pricing object", async () => {
		const fetchMock = mock(() =>
			Promise.resolve(
				Response.json({
					data: [
						{
							id: "openai/example",
							name: "Example",
							description: "An example model.",
							// biome-ignore lint/style/useNamingConvention: OpenRouter response fields are snake_case.
							context_length: 128_000,
							created: 1_700_000_000,
							architecture: {
								// biome-ignore lint/style/useNamingConvention: OpenRouter response fields are snake_case.
								input_modalities: ["text"],
								// biome-ignore lint/style/useNamingConvention: OpenRouter response fields are snake_case.
								output_modalities: ["text"],
							},
							pricing: {
								prompt: "0.000001",
								completion: "0.000002",
								overrides: [{ provider: "example", prompt: "0.0000005" }],
							},
							// biome-ignore lint/style/useNamingConvention: OpenRouter response fields are snake_case.
							supported_parameters: ["temperature"],
						},
					],
				}),
			),
		);
		globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

		const result = await new OpenRouterModelCatalogClient({
			baseUrl: "https://openrouter.example/api/v1",
		}).listModels();

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value).toHaveLength(1);
		expect(result.value[0]?.pricing).toEqual({
			prompt: "0.000001",
			completion: "0.000002",
		});
	});

	test("returns a typed error for an invalid catalog response", async () => {
		globalThis.fetch = mock(() =>
			Promise.resolve(Response.json({ data: [{ id: "", name: "Invalid" }] })),
		) as unknown as typeof globalThis.fetch;

		const result = await new OpenRouterModelCatalogClient().listModels();

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("AI_MODEL_CATALOG_ERROR");
		expect(result.error.message).toContain("response was invalid");
	});

	test("preserves the HTTP status when OpenRouter rejects the request", async () => {
		globalThis.fetch = mock(() =>
			Promise.resolve(new Response("rate limited", { status: 429 })),
		) as unknown as typeof globalThis.fetch;

		const result = await new OpenRouterModelCatalogClient().listModels();

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.statusCode).toBe(429);
		expect(result.error.message).toContain("rate limited");
	});

	test("returns a typed error when the catalog request fails", async () => {
		globalThis.fetch = mock(() =>
			Promise.reject(new Error("network unavailable")),
		) as unknown as typeof globalThis.fetch;

		const result = await new OpenRouterModelCatalogClient().listModels();

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("AI_MODEL_CATALOG_ERROR");
		expect(result.error.message).toBe("network unavailable");
	});
});
