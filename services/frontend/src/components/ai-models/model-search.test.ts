import { describe, expect, test } from "bun:test";
import { filterModelOptions } from "./model-search";

const models = [
	{ id: "google/gemini-3-flash-preview", name: "Google: Gemini 3 Flash Preview" },
	{ id: "openai/gpt-5.6-luna", name: "OpenAI: GPT-5.6 Luna" },
	{ id: "anthropic/claude-sonnet-4", name: "Anthropic: Claude Sonnet 4" },
] as const;

describe("filterModelOptions", () => {
	test("matches a model by a partial display name", () => {
		expect(filterModelOptions(models, "luna")).toEqual([models[1]]);
	});

	test("matches model IDs case-insensitively", () => {
		expect(filterModelOptions(models, "OPENAI/GPT-5.6")).toEqual([models[1]]);
	});

	test("requires every search term to match", () => {
		expect(filterModelOptions(models, "gpt luna")).toEqual([models[1]]);
		expect(filterModelOptions(models, "gpt claude")).toEqual([]);
	});

	test("returns all models for blank input", () => {
		expect(filterModelOptions(models, "  ")).toBe(models);
	});
});
