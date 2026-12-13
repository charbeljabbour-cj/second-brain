import { afterEach, describe, expect, mock, test } from "bun:test";
import { TwelveLabsClient } from "./twelvelabs-client.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = originalFetch;
});

describe("TwelveLabsClient text query embeddings", () => {
	test("uses the synchronous Marengo 3.0 text embedding endpoint", async () => {
		let requestUrl = "";
		let requestBody: Record<string, unknown> = {};
		globalThis.fetch = mock(async (input, init) => {
			requestUrl = String(input);
			requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
			return new Response(JSON.stringify({ data: [{ embedding: Array(512).fill(0.2) }] }), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			});
		}) as unknown as typeof fetch;

		const client = new TwelveLabsClient({ apiKey: "test-key" });
		const result = await client.embedQuery("person presenting an architecture diagram");

		expect(result.ok).toBe(true);
		expect(requestUrl).toBe("https://api.twelvelabs.io/v1.3/embed-v2");
		expect(requestBody).toEqual({
			model_name: "marengo3.0",
			input_type: "text",
			text: { input_text: "person presenting an architecture diagram" },
		});
		if (result.ok) expect(result.value.dimensions).toBe(512);
	});

	test("rejects a response from the wrong vector space dimension", async () => {
		globalThis.fetch = mock(
			async () =>
				new Response(JSON.stringify({ data: [{ embedding: [0.1, 0.2] }] }), {
					status: 200,
					headers: { "Content-Type": "application/json" },
				}),
		) as unknown as typeof fetch;

		const client = new TwelveLabsClient({ apiKey: "test-key" });
		const result = await client.embedQuery("query");

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.message).toContain("expected 512");
	});
});
