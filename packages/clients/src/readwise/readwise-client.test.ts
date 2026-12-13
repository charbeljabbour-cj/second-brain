import { afterAll, describe, expect, test } from "bun:test";
import { ReadwiseClient } from "./readwise-client.ts";

interface CapturedRequest {
	readonly url: URL;
	readonly method: string;
	readonly body: unknown;
}

const requests: CapturedRequest[] = [];

const server = Bun.serve({
	port: 0,
	async fetch(request) {
		const url = new URL(request.url);
		const body = request.method === "POST" ? await request.json() : null;
		requests.push({ url, method: request.method, body });
		if (url.pathname === "/highlights/42/tags/") {
			return Response.json({ id: requests.length, name: (body as { name: string }).name });
		}
		if (url.pathname === "/highlights/43/tags/" || url.pathname === "/highlights/44/tags/") {
			return Response.json({ name: "Tag with this name already exists" }, { status: 400 });
		}
		if (url.pathname === "/highlights/42/") return Response.json(highlightDetail(42));
		if (url.pathname === "/highlights/43/") {
			return Response.json(highlightDetail(43, ["pkm-system-highlight"]));
		}
		if (url.pathname === "/highlights/44/") return Response.json(highlightDetail(44, []));
		const secondPage = url.searchParams.get("pageCursor") === "9001";
		return Response.json(
			secondPage
				? {
						count: 1,
						nextPageCursor: null,
						results: [exportBook(62120070, [exportHighlight(9002, "Second snip")])],
					}
				: {
						count: 1,
						nextPageCursor: 9001,
						results: [
							exportBook(62120070, [
								exportHighlight(9001, "First snip"),
								{ ...exportHighlight(9999, "Deleted snip"), ["is_deleted"]: true },
							]),
						],
					},
		);
	},
});

afterAll(() => server.stop(true));

describe("ReadwiseClient export sync", () => {
	test("uses targeted export pagination and preserves nested book metadata", async () => {
		requests.length = 0;
		const client = new ReadwiseClient({
			token: "test-token",
			baseUrl: `http://127.0.0.1:${server.port}`,
			maxRetries: 1,
		});

		const result = await client.fetchAllHighlights({
			bookIds: ["62120070"],
			updatedAfter: new Date("2026-07-19T00:00:00.000Z"),
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value).toHaveLength(2);
		expect(result.value[0]).toMatchObject({
			id: "9001",
			bookId: "62120070",
			title: "Tech Interviews With NeetCode",
			author: "NeetCode",
			sourceType: "snipd",
			category: "podcasts",
			sourceUrl: "https://share.snipd.com/episode/episode-123",
			location: 204,
			locationType: "time_offset",
			highlightUrl: "https://share.snipd.com/snip/9001",
		});
		expect(result.value.map((highlight) => highlight.id)).toEqual(["9001", "9002"]);
		expect(requests).toHaveLength(2);
		expect(requests[0]?.url.pathname).toBe("/export/");
		expect(requests[0]?.url.searchParams.get("ids")).toBe("62120070");
		expect(requests[0]?.url.searchParams.get("updatedAfter")).toBe("2026-07-19T00:00:00.000Z");
		expect(requests[1]?.url.searchParams.get("pageCursor")).toBe("9001");
	});

	test("creates one Readwise tag per request using the documented payload", async () => {
		requests.length = 0;
		const client = new ReadwiseClient({
			token: "test-token",
			baseUrl: `http://127.0.0.1:${server.port}`,
			maxRetries: 1,
		});

		const result = await client.addTags("42", ["pkm-system-highlight", "podcast"]);

		expect(result.ok).toBe(true);
		expect(requests.map(({ method, url, body }) => ({ method, path: url.pathname, body }))).toEqual(
			[
				{
					method: "POST",
					path: "/highlights/42/tags/",
					body: { name: "pkm-system-highlight" },
				},
				{
					method: "POST",
					path: "/highlights/42/tags/",
					body: { name: "podcast" },
				},
				{ method: "GET", path: "/highlights/42/", body: null },
			],
		);
	});

	test("accepts an already-attached tag as an idempotent success", async () => {
		const client = new ReadwiseClient({
			token: "test-token",
			baseUrl: `http://127.0.0.1:${server.port}`,
			maxRetries: 1,
		});

		const result = await client.addTags("43", ["pkm-system-highlight"]);

		expect(result.ok).toBe(true);
	});

	test("rejects a duplicate-tag response when the tag is not attached", async () => {
		const client = new ReadwiseClient({
			token: "test-token",
			baseUrl: `http://127.0.0.1:${server.port}`,
			maxRetries: 1,
		});

		const result = await client.addTags("44", ["pkm-system-highlight"]);

		expect(result.ok).toBe(false);
	});
});

function highlightDetail(id: number, tags = ["pkm-system-highlight", "podcast"]) {
	return {
		id,
		text: "Generated highlight",
		note: null,
		location: null,
		["location_type"]: null,
		["highlighted_at"]: null,
		["created_at"]: "2026-07-20T00:00:00.000Z",
		updated: "2026-07-20T00:00:00.000Z",
		url: null,
		["readwise_url"]: `https://readwise.io/open/${id}`,
		tags: tags.map((name, index) => ({ id: index + 1, name })),
		["book_id"]: 62120070,
	};
}

function exportBook(id: number, highlights: readonly Record<string, unknown>[]) {
	return {
		["user_book_id"]: id,
		["is_deleted"]: false,
		title: "Tech Interviews With NeetCode",
		author: "NeetCode",
		source: "snipd",
		category: "podcasts",
		["source_url"]: "https://share.snipd.com/episode/episode-123",
		["unique_url"]: "https://share.snipd.com/episode/episode-123",
		["readwise_url"]: `https://readwise.io/bookreview/${id}`,
		highlights,
	};
}

function exportHighlight(id: number, text: string) {
	return {
		id,
		["is_deleted"]: false,
		text,
		location: 204,
		["location_type"]: "time_offset",
		note: "My note",
		["highlighted_at"]: "2026-07-18T00:00:00.000Z",
		["created_at"]: "2026-07-18T00:00:00.000Z",
		["updated_at"]: "2026-07-19T00:00:00.000Z",
		url: `https://share.snipd.com/snip/${id}`,
		["readwise_url"]: `https://readwise.io/open/${id}`,
		tags: [{ id: 1, name: "podcast" }],
		["book_id"]: 62120070,
	};
}
