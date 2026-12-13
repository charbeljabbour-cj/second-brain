import { describe, expect, mock, test } from "bun:test";
import { AuthenticatedSnipdTranscriptClient } from "./authenticated-transcript.ts";

describe("AuthenticatedSnipdTranscriptClient", () => {
	test("refreshes Firebase auth and reconstructs the full speaker transcript", async () => {
		const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
		const fetchImpl = mock((input: RequestInfo | URL, init?: RequestInit) => {
			const url = input.toString();
			requests.push({ url, init });
			if (url.startsWith("https://securetoken.example.com/token")) {
				return Promise.resolve(Response.json({ ["id_token"]: "fresh-id-token" }));
			}
			return Promise.resolve(
				Response.json({
					data: {
						["episode_audio_information_mapping"]: [
							{
								["audio_information"]: {
									transcript: [
										{
											index: 0,
											word: "Welcome",
											["start_time"]: 0,
											["end_time"]: 0.5,
											["speaker_tag"]: 1,
										},
										{
											index: 1,
											word: "back.",
											["start_time"]: 0.6,
											["end_time"]: 1,
											["speaker_tag"]: 1,
										},
										{
											index: 2,
											word: "Thanks!",
											["start_time"]: 1.2,
											["end_time"]: 1.8,
											["speaker_tag"]: 2,
										},
										{
											index: 3,
											word: "Production",
											["start_time"]: 61,
											["end_time"]: 61.5,
											["speaker_tag"]: 2,
										},
										{
											index: 4,
											word: "systems.",
											["start_time"]: 61.6,
											["end_time"]: 62.2,
											["speaker_tag"]: 2,
										},
									],
									episode: {
										["speaker_name_mappings"]: [
											{ ["speaker_tag"]: 1, ["speaker_name"]: "Host" },
											{ ["speaker_tag"]: 2, ["speaker_name"]: "Guest" },
										],
										chapters: [
											{
												["chapter_id"]: "intro",
												title: "Introduction",
												["start_time_seconds"]: 0,
												["end_time_seconds"]: 60,
											},
											{
												["chapter_id"]: "production",
												title: "Production systems",
												["start_time_seconds"]: 60,
												["end_time_seconds"]: 120,
											},
										],
									},
								},
							},
						],
					},
				}),
			);
		}) as unknown as typeof fetch;
		const client = new AuthenticatedSnipdTranscriptClient({
			firebaseRefreshToken: "refresh-token",
			firebaseApiKey: "firebase-key",
			tokenUrl: "https://securetoken.example.com/token",
			graphqlUrl: "https://api.example.com/graphql",
			fetch: fetchImpl,
		});

		const result = await client.fetchEpisodeTranscript("episode-123");

		expect(result).toMatchObject({
			provider: "snipd",
			transcript:
				"## Full episode transcript: Introduction\n\nHost: Welcome back.\n\nGuest: Thanks!\n\n" +
				"## Full episode transcript: Production systems\n\nGuest: Production systems.",
			durationSec: 62.2,
			speakerCount: 2,
		});
		expect(result?.segments).toHaveLength(3);
		expect(result?.segments[0]).toMatchObject({
			speaker: "Host",
			chapterId: "intro",
			start: 0,
			end: 1,
		});
		expect(result?.chapters?.[0]).toEqual({
			id: "intro",
			title: "Introduction",
			start: 0,
			end: 60,
		});
		expect(requests[0]?.url).toContain("key=firebase-key");
		expect(String(requests[0]?.init?.body)).toContain("refresh_token=refresh-token");
		expect(requests[1]?.init?.headers).toMatchObject({
			["Authorization"]: "Bearer fresh-id-token",
		});
		const graphqlBody = JSON.parse(String(requests[1]?.init?.body)) as {
			readonly query: string;
		};
		expect(graphqlBody.query).toContain("episode {");
		expect(graphqlBody.query).not.toContain("episode_transcript_data");
	});

	test("keeps explicit word chapter IDs when chapter timestamps do not cover a word", async () => {
		const fetchImpl = mock((input: RequestInfo | URL) => {
			if (input.toString().startsWith("https://securetoken.googleapis.com/")) {
				return Promise.resolve(Response.json({ ["id_token"]: "fresh-id-token" }));
			}
			return Promise.resolve(
				Response.json({
					data: {
						["episode_audio_information_mapping"]: [
							{
								["audio_information"]: {
									transcript: [
										{
											index: 0,
											word: "Appendix.",
											["start_time"]: 180,
											["end_time"]: 181,
											["speaker_tag"]: 1,
											["chapter_id"]: "appendix",
										},
									],
									episode: {
										["speaker_name_mappings"]: [{ ["speaker_tag"]: 1, ["speaker_name"]: "Host" }],
										chapters: [
											{
												["chapter_id"]: "appendix",
												title: "Appendix",
												["start_time_seconds"]: 0,
												["end_time_seconds"]: 60,
											},
										],
									},
								},
							},
						],
					},
				}),
			);
		}) as unknown as typeof fetch;
		const client = new AuthenticatedSnipdTranscriptClient({
			firebaseRefreshToken: "refresh-token",
			firebaseApiKey: "firebase-key",
			fetch: fetchImpl,
		});

		const result = await client.fetchEpisodeTranscript("episode-123");

		expect(result?.transcript).toBe("## Full episode transcript: Appendix\n\nHost: Appendix.");
		expect(result?.segments[0]?.chapterId).toBe("appendix");
	});

	test("returns null when Firebase refresh authentication fails", async () => {
		const fetchImpl = mock(() =>
			Promise.resolve(new Response("invalid token", { status: 401 })),
		) as unknown as typeof fetch;
		const client = new AuthenticatedSnipdTranscriptClient({
			firebaseRefreshToken: "expired",
			firebaseApiKey: "firebase-key",
			fetch: fetchImpl,
		});

		expect(await client.fetchEpisodeTranscript("episode-123")).toBeNull();
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});
});
