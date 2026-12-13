import type {
	PodcastTranscript,
	PodcastTranscriptChapter,
	PodcastTranscriptSegment,
} from "@my-second-brain/app";
import { z } from "zod";

const DEFAULT_GRAPHQL_URL = "https://api.snipd.com/v1/graphql";
const DEFAULT_TOKEN_URL = "https://securetoken.googleapis.com/v1/token";
const MAX_SEGMENT_WORDS = 80;
const MIN_SENTENCE_BREAK_WORDS = 25;

const FirebaseTokenSchema = z.object({
	["id_token"]: z.string().optional(),
	["access_token"]: z.string().optional(),
});

const TranscriptWordSchema = z.object({
	index: z.number().optional(),
	word: z.string(),
	["start_time"]: z.number().nonnegative(),
	["end_time"]: z.number().nonnegative(),
	["speaker_tag"]: z.union([z.string(), z.number()]).nullish(),
	["chapter_id"]: z.string().nullish(),
});

const SpeakerMappingSchema = z.object({
	["speaker_tag"]: z.union([z.string(), z.number()]),
	["speaker_name"]: z.string(),
});

const ChapterSchema = z.object({
	["chapter_id"]: z.string(),
	title: z.string(),
	["start_time_seconds"]: z.number().nonnegative(),
	["end_time_seconds"]: z.number().nonnegative(),
});

const GraphqlResponseSchema = z.object({
	data: z
		.object({
			["episode_audio_information_mapping"]: z.array(
				z.object({
					["audio_information"]: z
						.object({
							transcript: z.unknown(),
							episode: z
								.object({
									["speaker_name_mappings"]: z.array(SpeakerMappingSchema).nullish(),
									chapters: z.array(ChapterSchema).nullish(),
								})
								.nullish(),
						})
						.nullish(),
				}),
			),
		})
		.optional(),
	errors: z.array(z.object({ message: z.string() }).passthrough()).optional(),
});

const GET_TRANSCRIPT_QUERY = `query GetTranscriptForEpisode($episode_id: uuid!) {
  episode_audio_information_mapping(
    where: { episode_id: { _eq: $episode_id } }
    limit: 1
  ) {
    episode_id
    audio_information {
      transcript
      episode {
        id
        speaker_name_mappings {
          speaker_tag
          speaker_name
        }
        chapters {
          chapter_id
          title
          start_time_seconds
          end_time_seconds
        }
      }
    }
  }
}`;

export interface AuthenticatedSnipdTranscriptConfig {
	readonly firebaseRefreshToken: string;
	readonly firebaseApiKey: string;
	readonly graphqlUrl?: string;
	readonly tokenUrl?: string;
	readonly fetch?: typeof fetch;
}

export class AuthenticatedSnipdTranscriptClient {
	private readonly firebaseRefreshToken: string;
	private readonly firebaseApiKey: string;
	private readonly graphqlUrl: string;
	private readonly tokenUrl: string;
	private readonly fetchImpl: typeof fetch;

	constructor(config: AuthenticatedSnipdTranscriptConfig) {
		this.firebaseRefreshToken = config.firebaseRefreshToken;
		this.firebaseApiKey = config.firebaseApiKey;
		this.graphqlUrl = config.graphqlUrl ?? DEFAULT_GRAPHQL_URL;
		this.tokenUrl = config.tokenUrl ?? DEFAULT_TOKEN_URL;
		this.fetchImpl = config.fetch ?? fetch;
	}

	async fetchEpisodeTranscript(episodeId: string): Promise<PodcastTranscript | null> {
		try {
			const idToken = await this.refreshIdToken();
			if (idToken === null) return null;
			const response = await this.fetchImpl(this.graphqlUrl, {
				method: "POST",
				headers: {
					["Authorization"]: `Bearer ${idToken}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					operationName: "GetTranscriptForEpisode",
					variables: { ["episode_id"]: episodeId },
					query: GET_TRANSCRIPT_QUERY,
				}),
			});
			if (!response.ok) return null;
			const parsed = GraphqlResponseSchema.safeParse(await response.json());
			if (!parsed.success || parsed.data.errors?.length) return null;
			const audioInformation =
				parsed.data.data?.episode_audio_information_mapping[0]?.audio_information;
			if (audioInformation == null) return null;

			const words = parseTranscriptWords(audioInformation.transcript);
			if (words.length === 0) return null;
			const speakerNames = new Map(
				(audioInformation.episode?.speaker_name_mappings ?? []).map((mapping) => [
					String(mapping.speaker_tag),
					mapping.speaker_name,
				]),
			);
			const chapters = buildChapters(audioInformation.episode?.chapters ?? []);
			const segments = buildTranscriptSegments(words, speakerNames, chapters);
			if (segments.length === 0) return null;
			const speakers = new Set(
				segments
					.map((segment) => segment.speaker)
					.filter((speaker): speaker is string => speaker !== undefined),
			);
			return {
				transcript: renderTranscriptWithChapters(segments, chapters),
				segments,
				...(chapters.length > 0 && { chapters }),
				durationSec: segments.at(-1)?.end ?? 0,
				speakerCount: Math.max(speakers.size, 1),
				language: "unknown",
				provider: "snipd",
				sourceUrl: `https://share.snipd.com/episode/${episodeId}`,
			};
		} catch {
			return null;
		}
	}

	private async refreshIdToken(): Promise<string | null> {
		const url = new URL(this.tokenUrl);
		url.searchParams.set("key", this.firebaseApiKey);
		const response = await this.fetchImpl(url, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({
				["grant_type"]: "refresh_token",
				["refresh_token"]: this.firebaseRefreshToken,
			}),
		});
		if (!response.ok) return null;
		const parsed = FirebaseTokenSchema.safeParse(await response.json());
		if (!parsed.success) return null;
		return parsed.data.id_token ?? parsed.data.access_token ?? null;
	}
}

function parseTranscriptWords(value: unknown): readonly z.infer<typeof TranscriptWordSchema>[] {
	let candidate = value;
	if (typeof candidate === "string") {
		try {
			candidate = JSON.parse(candidate) as unknown;
		} catch {
			return [];
		}
	}
	const parsed = z.array(TranscriptWordSchema).safeParse(candidate);
	return parsed.success
		? [...parsed.data].sort(
				(left, right) =>
					(left.index ?? Number.MAX_SAFE_INTEGER) - (right.index ?? Number.MAX_SAFE_INTEGER),
			)
		: [];
}

function buildTranscriptSegments(
	words: readonly z.infer<typeof TranscriptWordSchema>[],
	speakerNames: ReadonlyMap<string, string>,
	chapters: readonly PodcastTranscriptChapter[],
): readonly PodcastTranscriptSegment[] {
	const chapterAwareWords = words.map((word) => ({
		...word,
		resolvedChapterId: word.chapter_id ?? findChapterAtTimestamp(chapters, word.start_time)?.id,
	}));
	const segments: PodcastTranscriptSegment[] = [];
	let current: (z.infer<typeof TranscriptWordSchema> & {
		readonly resolvedChapterId: string | undefined;
	})[] = [];

	const flush = () => {
		const first = current[0];
		const last = current.at(-1);
		if (first === undefined || last === undefined) return;
		const speakerTag = first.speaker_tag == null ? undefined : String(first.speaker_tag);
		const speaker =
			speakerTag === undefined
				? undefined
				: (speakerNames.get(speakerTag) ?? `Speaker ${speakerTag}`);
		const chapterId = first.resolvedChapterId;
		segments.push({
			start: first.start_time,
			end: last.end_time,
			text: joinTranscriptWords(current.map((word) => word.word)),
			...(speaker !== undefined && { speaker }),
			...(chapterId !== undefined && { chapterId }),
		});
		current = [];
	};

	for (const word of chapterAwareWords) {
		const previous = current.at(-1);
		const speakerChanged =
			previous !== undefined && String(previous.speaker_tag) !== String(word.speaker_tag);
		const chapterChanged =
			previous !== undefined && previous.resolvedChapterId !== word.resolvedChapterId;
		const longGap = previous !== undefined && word.start_time - previous.end_time >= 3;
		if (speakerChanged || chapterChanged || longGap || current.length >= MAX_SEGMENT_WORDS) flush();
		current.push(word);
		if (current.length >= MIN_SENTENCE_BREAK_WORDS && /[.!?]["')\]]?$/.test(word.word)) flush();
	}
	flush();
	return segments;
}

function buildChapters(
	chapters: readonly z.infer<typeof ChapterSchema>[],
): readonly PodcastTranscriptChapter[] {
	return chapters
		.map((chapter) => ({
			id: chapter.chapter_id,
			title: chapter.title,
			start: chapter.start_time_seconds,
			end: chapter.end_time_seconds,
		}))
		.sort((left, right) => left.start - right.start);
}

function findChapterAtTimestamp(
	chapters: readonly PodcastTranscriptChapter[],
	timestamp: number,
): PodcastTranscriptChapter | undefined {
	let low = 0;
	let high = chapters.length - 1;
	let candidate: PodcastTranscriptChapter | undefined;

	while (low <= high) {
		const middle = Math.floor((low + high) / 2);
		const chapter = chapters[middle];
		if (chapter === undefined) break;
		if (chapter.start <= timestamp) {
			candidate = chapter;
			low = middle + 1;
		} else {
			high = middle - 1;
		}
	}

	return candidate !== undefined && timestamp < candidate.end ? candidate : undefined;
}

function renderTranscriptWithChapters(
	segments: readonly PodcastTranscriptSegment[],
	chapters: readonly PodcastTranscriptChapter[],
): string {
	const chapterTitles = new Map(
		chapters
			.map((chapter) => [chapter.id, chapter.title.replace(/\s+/g, " ").trim()] as const)
			.filter((entry) => entry[1].length > 0),
	);
	const blocks: string[] = [];
	let activeChapterId: string | undefined;

	for (const segment of segments) {
		if (segment.chapterId !== activeChapterId) {
			activeChapterId = segment.chapterId;
			const chapterTitle =
				activeChapterId === undefined ? undefined : chapterTitles.get(activeChapterId);
			if (chapterTitle !== undefined) {
				blocks.push(`## Full episode transcript: ${chapterTitle}`);
			}
		}
		blocks.push(
			segment.speaker === undefined ? segment.text : `${segment.speaker}: ${segment.text}`,
		);
	}

	return blocks.join("\n\n");
}

function joinTranscriptWords(words: readonly string[]): string {
	let text = "";
	for (const rawWord of words) {
		const word = rawWord.trim();
		if (word.length === 0) continue;
		if (text.length === 0 || /^[,.;:!?%)\]}]/.test(word) || /^['’]/.test(word)) {
			text += word;
		} else {
			text += ` ${word}`;
		}
	}
	return text.trim();
}
