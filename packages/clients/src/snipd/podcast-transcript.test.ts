import { describe, expect, mock, test } from "bun:test";
import { discoverPodcastTranscript } from "./podcast-transcript.ts";

const VTT = `WEBVTT

00:00:00.000 --> 00:00:04.000
<v Host>Welcome to this episode about reliable systems.

00:00:04.000 --> 00:00:09.500
<v Guest>Today we will explain durable workflows, careful retries, provider-first transcript discovery, timestamp preservation, speaker metadata, deterministic chunking, semantic embedding, and why an automated knowledge pipeline should only pay for speech recognition when the publisher has not already supplied the complete source transcript.
`;

describe("discoverPodcastTranscript", () => {
	test("uses a Podcasting 2.0 VTT transcript before publisher-page discovery", async () => {
		const fetchImpl = mock((input: RequestInfo | URL) => {
			const url = input.toString();
			if (url === "https://cdn.example.com/transcript.vtt") {
				return Promise.resolve(
					new Response(VTT, {
						headers: { "content-type": "text/vtt" },
					}),
				);
			}
			throw new Error(`Unexpected request: ${url}`);
		}) as unknown as typeof fetch;

		const result = await discoverPodcastTranscript({
			references: [
				{
					url: "https://cdn.example.com/transcript.vtt",
					type: "text/vtt",
					language: "en",
				},
			],
			episodePageUrl: "https://publisher.example.com/episode",
			language: "en-US",
			fetch: fetchImpl,
		});

		expect(result).not.toBeNull();
		expect(result?.provider).toBe("rss");
		expect(result?.segments).toHaveLength(2);
		expect(result?.segments[0]).toMatchObject({ start: 0, end: 4, speaker: "Host" });
		expect(result?.durationSec).toBe(9.5);
		expect(result?.speakerCount).toBe(2);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});

	test("discovers Substack captions from public episode metadata", async () => {
		const preloads = {
			post: {
				podcastUpload: {
					transcription: {
						["cdn_url"]: "https://cdn.example.com/transcription.json",
						["signed_captions"]: [
							{
								language: "en",
								url: "https://cdn.example.com/substack.vtt",
								original: true,
							},
						],
					},
				},
			},
		};
		const html = `<script>window._preloads = JSON.parse(${JSON.stringify(
			JSON.stringify(preloads),
		)});</script>`;
		const fetchImpl = mock((input: RequestInfo | URL) => {
			const url = input.toString();
			if (url === "https://publisher.example.com/episode") {
				return Promise.resolve(
					new Response(html, {
						headers: { "content-type": "text/html" },
					}),
				);
			}
			if (url === "https://cdn.example.com/substack.vtt") {
				return Promise.resolve(
					new Response(VTT, {
						headers: { "content-type": "text/vtt" },
					}),
				);
			}
			throw new Error(`Unexpected request: ${url}`);
		}) as unknown as typeof fetch;

		const result = await discoverPodcastTranscript({
			references: [],
			episodePageUrl: "https://publisher.example.com/episode",
			language: "en",
			fetch: fetchImpl,
		});

		expect(result).not.toBeNull();
		expect(result?.provider).toBe("publisher");
		expect(result?.sourceUrl).toBe("https://publisher.example.com/episode");
		expect(result?.transcript).toContain("durable workflows");
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});

	test("does not request private transcript or publisher URLs", async () => {
		const fetchImpl = mock(() => Promise.resolve(new Response(VTT))) as unknown as typeof fetch;

		const result = await discoverPodcastTranscript({
			references: [{ url: "http://127.0.0.1/transcript.vtt", type: "text/vtt" }],
			episodePageUrl: "http://10.0.0.1/episode",
			fetch: fetchImpl,
		});

		expect(result).toBeNull();
		expect(fetchImpl).not.toHaveBeenCalled();
	});
});
