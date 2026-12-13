import { afterEach, expect, mock, test } from "bun:test";
import { VoyageMultimodalClient } from "./voyage-multimodal-client.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = originalFetch;
});
const vector = (value: number) => Array.from({ length: 1024 }, () => value);
const frame = { base64: "synthetic", mimeType: "image/png" as const, timestampSec: 1.5 };

function client() {
	return new VoyageMultimodalClient({ apiKey: "synthetic", maxRetries: 2, retryDelayMs: 1 });
}

test("direct Voyage preserves scene/frame order and maps out-of-order response indexes", async () => {
	const fetchMock = mock(async () =>
		Response.json({
			data: [
				{ index: 1, embedding: vector(2) },
				{ index: 0, embedding: vector(1) },
			],
		}),
	);
	globalThis.fetch = fetchMock;
	const result = await client().embedFrameSequences([
		[frame, { ...frame, timestampSec: 2.5 }],
		[frame],
	]);
	expect(result.ok).toBe(true);
	if (result.ok) expect(result.value.map((e) => e.vector[0])).toEqual([1, 2]);
	const options = fetchMock.mock.calls[0]?.[1];
	expect(options).toBeDefined();
	const body = JSON.parse(String(options?.body));
	expect(body.input_type).toBe("document");
	expect(body.truncation).toBe(false);
	expect(body.inputs[0].content.map((c: { text?: string }) => c.text).filter(Boolean)).toEqual([
		"Video frame at 1.500 seconds:",
		"Video frame at 2.500 seconds:",
	]);
});

test("direct Voyage query uses the same pinned model and enforces PQ on every retry", async () => {
	const fetchMock = mock((_url: string | URL | Request, _init?: RequestInit) =>
		Promise.reject(new Error("handshake rejected")),
	);
	globalThis.fetch = fetchMock;
	const result = await client().embedQuery("red square");
	expect(result.ok).toBe(false);
	expect(fetchMock).toHaveBeenCalledTimes(2);
	for (const [, options] of fetchMock.mock.calls) {
		expect(options).toMatchObject({
			redirect: "error",
			keepalive: false,
			tls: { minVersion: 0x0304, ecdhCurve: "X25519MLKEM768", rejectUnauthorized: true },
		});
		expect(JSON.parse(String(options?.body))).toMatchObject({
			model: "voyage-multimodal-3.5",
			["input_type"]: "query",
		});
	}
});

for (const [name, data] of [
	["wrong dimensions", [{ index: 0, embedding: [1, 2] }]],
	[
		"duplicate indexes",
		[
			{ index: 0, embedding: vector(1) },
			{ index: 0, embedding: vector(2) },
		],
	],
	["missing embeddings", []],
	["non-finite values", [{ index: 0, embedding: vector(Number.NaN) }]],
] as const) {
	test(`direct Voyage rejects ${name}`, async () => {
		globalThis.fetch = mock(async () => Response.json({ data }));
		expect((await client().embedQuery("synthetic")).ok).toBe(false);
	});
}

test("direct Voyage does not retry invalid credentials or send an empty scene", async () => {
	const fetchMock = mock(async () => new Response(null, { status: 401 }));
	globalThis.fetch = fetchMock;
	expect((await client().embedFrameSequences([[]])).ok).toBe(false);
	expect(fetchMock).not.toHaveBeenCalled();
	const result = await client().embedQuery("synthetic");
	expect(result.ok).toBe(false);
	if (!result.ok) expect(result.error.code).toBe("VOYAGE_AUTH_ERROR");
	expect(fetchMock).toHaveBeenCalledTimes(1);
	expect(
		() => new VoyageMultimodalClient({ apiKey: "synthetic", baseUrl: "http://localhost" }),
	).toThrow("HTTPS");
});

test("direct Voyage respects a long retry-after without blocking the application", async () => {
	const fetchMock = mock(
		async () => new Response("limited", { status: 429, headers: { "Retry-After": "600" } }),
	);
	globalThis.fetch = fetchMock;
	const result = await client().embedQuery("synthetic");
	expect(result.ok).toBe(false);
	if (!result.ok && result.error.code === "VOYAGE_RATE_LIMIT")
		expect(result.error.retryAfterMs).toBe(600_000);
	expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("direct Voyage rejects invalid configuration, empty queries and malformed responses", async () => {
	expect(() => new VoyageMultimodalClient({ apiKey: "synthetic", maxRetries: 0 })).toThrow(
		"maxRetries",
	);
	expect(() => new VoyageMultimodalClient({ apiKey: "synthetic", retryDelayMs: -1 })).toThrow(
		"retryDelayMs",
	);
	const fetchMock = mock(async () => new Response("not JSON"));
	globalThis.fetch = fetchMock;
	expect((await client().embedQuery(" ")).ok).toBe(false);
	expect(fetchMock).not.toHaveBeenCalled();
	expect((await client().embedQuery("synthetic")).ok).toBe(false);
	expect(fetchMock).toHaveBeenCalledTimes(1);
});
