import { afterEach, beforeEach, expect, test } from "bun:test";
import { getDepsConfigFromEnv } from "../deps.ts";

const required = new Map([
	["POSTGRES_URL", "postgresql://test:test@localhost/test"],
	["READWISE_TOKEN", "test-readwise"],
	["OPENROUTER_API_KEY", "test-openrouter"],
	["VOYAGE_API_KEY", "test-voyage"],
	["COHERE_API_KEY", "test-cohere"],
	["QDRANT_URL", "http://localhost:6333"],
	["NEO4J_URI", "bolt://localhost:7687"],
	["NEO4J_USER", "test"],
	["NEO4J_PASSWORD", "test-password"],
]);
const keys = [...required.keys(), "ZEROENTROPY_API_KEY"];
const previous = new Map<string, string | undefined>();

beforeEach(() => {
	for (const key of keys) previous.set(key, process.env[key]);
	for (const [key, value] of required) process.env[key] = value;
	Reflect.deleteProperty(process.env, "ZEROENTROPY_API_KEY");
});

afterEach(() => {
	for (const [key, value] of previous) {
		if (value === undefined) Reflect.deleteProperty(process.env, key);
		else process.env[key] = value;
	}
	previous.clear();
});

test("workflow startup accepts Cohere credentials without retired ZeroEntropy credentials", () => {
	expect(getDepsConfigFromEnv().cohereApiKey).toBe("test-cohere");
});

test("workflow startup fails clearly when the active reranker credential is missing", () => {
	Reflect.deleteProperty(process.env, "COHERE_API_KEY");
	expect(() => getDepsConfigFromEnv()).toThrow("COHERE_API_KEY");
});
