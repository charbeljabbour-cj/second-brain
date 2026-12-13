import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js";
import { SnipdClient } from "./snipd-client.ts";

const episodeId = "308a6b2b-9133-44c9-8364-f95cda073830";
const archive = await createExportArchive();
const podcastArchive = await createExportArchive(
	true,
	JSON.stringify({
		["latest_snip_update_ts"]: "2026-07-19T00:00:00Z",
		["episodes_data"]: {
			[episodeId]: {
				["episode_name"]: "Tech interviews with NeetCode",
				["show_id"]: "show-1",
				["episode_publish_date"]: "2026-06-24",
			},
		},
		["shows_data"]: { ["show-1"]: { name: "The Pragmatic Engineer" } },
	}),
);
const missingEpisodeArchive = await createExportArchive(false);
const malformedMetadataArchive = await createExportArchive(true, "{not-json");
let requestBody: Record<string, unknown> | null = null;
let responseMode:
	| "success"
	| "http_error"
	| "malformed_zip"
	| "malformed_metadata"
	| "missing_episode"
	| "podcast_audio"
	| "podcast_transcript"
	| "private_feed_redirect" = "success";

const server = Bun.serve({
	port: 0,
	async fetch(request) {
		const url = new URL(request.url);
		const staticResponse = getStaticResponse(url.pathname);
		if (staticResponse !== null) return staticResponse;
		if (url.pathname === "/feed.xml") {
			if (responseMode === "private_feed_redirect") {
				return new Response(null, {
					status: 302,
					headers: { location: "http://127.0.0.1/internal" },
				});
			}
			return new Response(`<?xml version="1.0"?><rss><channel><item>
				<title>Tech interviews with NeetCode</title>
				<pubDate>Wed, 24 Jun 2026 08:00:00 GMT</pubDate>
				<enclosure url="https://cdn.example.com/episode.mp3" type="audio/mpeg" />
				${
					responseMode === "podcast_transcript"
						? '<podcast:transcript url="https://transcripts.example.com/episode.vtt" type="text/vtt" language="en" />'
						: ""
				}
			</item></channel></rss>`);
		}
		if (responseMode === "http_error") return new Response("unavailable", { status: 503 });
		if (responseMode === "malformed_zip") return new Response("not a zip");
		requestBody = (await request.json()) as Record<string, unknown>;
		const responseArchive =
			responseMode === "missing_episode"
				? missingEpisodeArchive
				: responseMode === "malformed_metadata"
					? malformedMetadataArchive
					: responseMode === "podcast_audio" || responseMode === "podcast_transcript"
						? podcastArchive
						: archive;
		return new Response(responseArchive, { headers: { "Content-Type": "application/zip" } });
	},
});

function getStaticResponse(pathname: string): Response | null {
	if (pathname === "/search") {
		return Response.json({
			results: [
				{
					collectionName: "The Pragmatic Engineer",
					feedUrl: "https://feeds.example.com/feed.xml",
				},
			],
		});
	}
	if (pathname !== "/transcript.vtt") return null;
	return new Response(`WEBVTT

00:00:00.000 --> 00:00:05.000
<v Host>Welcome to this complete publisher transcript about automated podcast ingestion.

00:00:05.000 --> 00:00:12.000
<v Guest>This transcript is deliberately long enough to prove that the full episode source can be discovered from Podcasting 2.0 metadata, preserved with timestamps and speakers, and sent through token-based chunking without paying for redundant speech recognition.
`);
}

afterAll(() => server.stop(true));
afterEach(() => {
	responseMode = "success";
});

describe("SnipdClient", () => {
	test("exports one episode with AI summary, metadata, and saved snips", async () => {
		const client = new SnipdClient({
			apiKey: "test-key",
			baseUrl: `http://127.0.0.1:${server.port}`,
		});

		const result = await client.exportEpisode(episodeId);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.content).toContain("## AI description");
		expect(result.value.content).toContain("A production podcast summary.");
		expect(result.value.content).toContain("#### Transcript");
		expect(result.value.metadata).toMatchObject({
			["latest_snip_update_ts"]: "2026-07-19T00:00:00Z",
		});
		expect(requestBody?.["episode_ids"]).toEqual([episodeId]);
		expect(requestBody?.["episode_template"]).toContain("{{episode_ai_description}}");
		expect(requestBody?.["snip_template"]).toContain("{{snip_transcript}}");
	});

	test("returns a typed error for an HTTP failure", async () => {
		responseMode = "http_error";
		const result = await createClient().exportEpisode(episodeId);

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.statusCode).toBe(503);
	});

	test("resolves the episode audio enclosure from the public podcast directory and RSS feed", async () => {
		responseMode = "podcast_audio";
		const client = new SnipdClient({
			apiKey: "test-key",
			baseUrl: `http://127.0.0.1:${server.port}`,
			podcastDirectoryUrl: "https://directory.example.com/search",
			fetch: async (input, init) => {
				const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
				if (url.hostname === "directory.example.com") {
					return fetch(`http://127.0.0.1:${server.port}/search`, init);
				}
				if (url.hostname === "feeds.example.com") {
					return fetch(`http://127.0.0.1:${server.port}/feed.xml`, init);
				}
				return fetch(input, init);
			},
		});

		const result = await client.exportEpisode(episodeId);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.audioUrl).toBe("https://cdn.example.com/episode.mp3");
		expect(result.value.feedUrl).toBe("https://feeds.example.com/feed.xml");
	});

	test("resolves a Podcasting 2.0 transcript alongside the audio enclosure", async () => {
		responseMode = "podcast_transcript";
		const client = new SnipdClient({
			apiKey: "test-key",
			baseUrl: `http://127.0.0.1:${server.port}`,
			podcastDirectoryUrl: "https://directory.example.com/search",
			fetch: async (input, init) => {
				const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
				if (url.hostname === "directory.example.com") {
					return fetch(`http://127.0.0.1:${server.port}/search`, init);
				}
				if (url.hostname === "feeds.example.com") {
					return fetch(`http://127.0.0.1:${server.port}/feed.xml`, init);
				}
				if (url.hostname === "transcripts.example.com") {
					return fetch(`http://127.0.0.1:${server.port}/transcript.vtt`, init);
				}
				return fetch(input, init);
			},
		});

		const result = await client.exportEpisode(episodeId);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.transcript).toMatchObject({
			provider: "rss",
			language: "en",
			durationSec: 12,
			speakerCount: 2,
		});
		expect(result.value.transcript?.segments).toHaveLength(2);
		expect(result.value.transcript?.transcript).toContain("redundant speech recognition");
	});

	test("prefers an authenticated Snipd transcript over public transcript discovery", async () => {
		const client = new SnipdClient({
			apiKey: "test-key",
			baseUrl: `http://127.0.0.1:${server.port}`,
			firebaseRefreshToken: "refresh-token",
			firebaseApiKey: "firebase-key",
			firebaseTokenUrl: "https://securetoken.example.com/token",
			graphqlUrl: "https://api.example.com/graphql",
			fetch: async (input, init) => {
				const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
				if (url.hostname === "securetoken.example.com") {
					return Response.json({ ["id_token"]: "fresh-id-token" });
				}
				if (url.hostname === "api.example.com") {
					return Response.json({
						data: {
							["episode_audio_information_mapping"]: [
								{
									["audio_information"]: {
										transcript: [
											{
												index: 0,
												word: "Direct",
												["start_time"]: 0,
												["end_time"]: 0.5,
												["speaker_tag"]: 1,
											},
											{
												index: 1,
												word: "transcript.",
												["start_time"]: 0.5,
												["end_time"]: 1,
												["speaker_tag"]: 1,
											},
										],
										episode: {
											["speaker_name_mappings"]: [{ ["speaker_tag"]: 1, ["speaker_name"]: "Host" }],
											chapters: [],
										},
									},
								},
							],
						},
					});
				}
				return fetch(input, init);
			},
		});

		const result = await client.exportEpisode(episodeId);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.transcript).toMatchObject({
			provider: "snipd",
			transcript: "Host: Direct transcript.",
		});
	});

	test("does not follow a podcast feed redirect to a private address", async () => {
		responseMode = "private_feed_redirect";
		const requestedUrls: string[] = [];
		const client = new SnipdClient({
			apiKey: "test-key",
			baseUrl: `http://127.0.0.1:${server.port}`,
			podcastDirectoryUrl: "https://directory.example.com/search",
			fetch: async (input, init) => {
				const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
				requestedUrls.push(url.toString());
				if (url.hostname === "directory.example.com") {
					return fetch(`http://127.0.0.1:${server.port}/search`, init);
				}
				if (url.hostname === "feeds.example.com") {
					return fetch(`http://127.0.0.1:${server.port}/feed.xml`, {
						...init,
						redirect: "manual",
					});
				}
				return fetch(input, init);
			},
		});

		const result = await client.exportEpisode(episodeId);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.audioUrl).toBeUndefined();
		expect(requestedUrls.some((url) => url.startsWith("http://127.0.0.1/internal"))).toBe(false);
	});

	test("returns a typed error for a malformed ZIP archive", async () => {
		responseMode = "malformed_zip";
		const result = await createClient().exportEpisode(episodeId);

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe("SNIPD_API_ERROR");
	});

	test("returns a typed error for malformed export metadata", async () => {
		responseMode = "malformed_metadata";
		const result = await createClient().exportEpisode(episodeId);

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe("SNIPD_API_ERROR");
	});

	test("returns a typed error when the requested episode is absent", async () => {
		responseMode = "missing_episode";
		const result = await createClient().exportEpisode(episodeId);

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.message).toContain("did not contain episode");
	});
});

function createClient(): SnipdClient {
	return new SnipdClient({
		apiKey: "test-key",
		baseUrl: `http://127.0.0.1:${server.port}`,
	});
}

async function createExportArchive(
	includeEpisode = true,
	metadataContent: string | null = null,
): Promise<Blob> {
	const writer = new ZipWriter(new BlobWriter("application/zip"));
	await writer.add(
		"metadata.json",
		new TextReader(
			metadataContent ??
				JSON.stringify({
					["latest_snip_update_ts"]: "2026-07-19T00:00:00Z",
					["episodes_data"]: {},
					["shows_data"]: {},
				}),
		),
	);
	if (includeEpisode) {
		await writer.add(
			`episodes/${episodeId}_full_content.md`,
			new TextReader(
				"# Episode\n\n## AI description\nA production podcast summary.\n\n#### Transcript\nA saved transcript span.",
			),
		);
	}
	return writer.close();
}
