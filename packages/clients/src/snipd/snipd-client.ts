import type {
	ISnipdClient,
	PodcastTranscript,
	SnipdApiError,
	SnipdEpisodeExport,
} from "@my-second-brain/app";
import { type Result, err, ok } from "@my-second-brain/shared";
import { BlobReader, TextWriter, ZipReader } from "@zip.js/zip.js";
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import { AuthenticatedSnipdTranscriptClient } from "./authenticated-transcript.ts";
import {
	type PodcastTranscriptReference,
	discoverPodcastTranscript,
	fetchPublicResource,
	isPublicHttpUrl,
} from "./podcast-transcript.ts";

const SNIPD_API_BASE = "https://api.snipd.com/v1/public/api";
const PODCAST_DIRECTORY_BASE = "https://itunes.apple.com/search";
const SnipdExportMetadataSchema = z.record(z.string(), z.unknown());
const SnipdPodcastMetadataSchema = z
	.object({
		["episodes_data"]: z.record(
			z.string(),
			z
				.object({
					["episode_name"]: z.string(),
					["show_id"]: z.string(),
					["episode_publish_date"]: z.string().optional(),
				})
				.passthrough(),
		),
		["shows_data"]: z.record(z.string(), z.object({ name: z.string() }).passthrough()),
	})
	.passthrough();
const PodcastDirectorySchema = z.object({
	results: z.array(
		z
			.object({
				collectionName: z.string(),
				feedUrl: z.string(),
			})
			.passthrough(),
	),
});
const PodcastRssItemSchema = z
	.object({
		title: z.string(),
		pubDate: z.string().optional(),
		link: z.string().optional(),
		enclosure: z
			.object({
				["@_url"]: z.string(),
				["@_type"]: z.string().optional(),
			})
			.passthrough(),
	})
	.passthrough();
const PodcastRssSchema = z.object({
	rss: z.object({
		channel: z.object({
			item: z.array(PodcastRssItemSchema),
		}),
	}),
});

const EPISODE_TEMPLATE = `# {{episode_title}}

## Episode metadata
- Show: {{show_title}}
- Host: {{show_author}}
- Guests: {{guests}}
- Published: {{episode_publish_date}}
- Duration: {{episode_duration}}
- Episode URL: {{episode_url}}

## AI description
{{episode_ai_description}}

## Mentioned books
{{mentioned_books}}

## Saved snips
{{snips_section}}`;

const SNIP_TEMPLATE = `### {{snip_title}}
- Snip URL: {{snip_url}}
- Timestamp: {{snip_start_time}} - {{snip_end_time}}
- Tags: {{snip_tags}}

#### Note
{{snip_note}}

#### Quote
{{snip_quote}}

#### Transcript
{{snip_transcript}}

---
`;

export interface SnipdClientConfig {
	readonly apiKey: string;
	readonly baseUrl?: string;
	readonly podcastDirectoryUrl?: string;
	readonly firebaseRefreshToken?: string;
	readonly firebaseApiKey?: string;
	readonly graphqlUrl?: string;
	readonly firebaseTokenUrl?: string;
	readonly fetch?: typeof fetch;
}

export class SnipdClient implements ISnipdClient {
	private readonly apiKey: string;
	private readonly baseUrl: string;
	private readonly podcastDirectoryUrl: string;
	private readonly fetchImpl: typeof fetch;
	private readonly authenticatedTranscriptClient: AuthenticatedSnipdTranscriptClient | undefined;

	constructor(config: SnipdClientConfig) {
		this.apiKey = config.apiKey;
		this.baseUrl = config.baseUrl ?? SNIPD_API_BASE;
		this.podcastDirectoryUrl = config.podcastDirectoryUrl ?? PODCAST_DIRECTORY_BASE;
		this.fetchImpl = config.fetch ?? fetch;
		this.authenticatedTranscriptClient =
			config.firebaseRefreshToken !== undefined && config.firebaseApiKey !== undefined
				? new AuthenticatedSnipdTranscriptClient({
						firebaseRefreshToken: config.firebaseRefreshToken,
						firebaseApiKey: config.firebaseApiKey,
						...(config.graphqlUrl !== undefined && { graphqlUrl: config.graphqlUrl }),
						...(config.firebaseTokenUrl !== undefined && {
							tokenUrl: config.firebaseTokenUrl,
						}),
						fetch: this.fetchImpl,
					})
				: undefined;
	}

	async exportEpisode(episodeId: string): Promise<Result<SnipdEpisodeExport, SnipdApiError>> {
		try {
			const response = await this.fetchImpl(`${this.baseUrl}/obsidian/export-episode-snips`, {
				method: "POST",
				headers: {
					["Authorization"]: `Bearer ${this.apiKey}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					["episode_ids"]: [episodeId],
					["episode_template"]: EPISODE_TEMPLATE,
					["snip_template"]: SNIP_TEMPLATE,
				}),
			});
			if (!response.ok) {
				return err({
					code: "SNIPD_API_ERROR",
					message: `Snipd export failed with HTTP ${response.status}`,
					statusCode: response.status,
				});
			}

			const archive = await readEpisodeArchive(await response.blob(), episodeId);
			if (archive.content === null) {
				return err({
					code: "SNIPD_API_ERROR",
					message: `Snipd export did not contain episode ${episodeId}`,
				});
			}
			const [authenticatedTranscript, audioSource] = await Promise.all([
				this.authenticatedTranscriptClient?.fetchEpisodeTranscript(episodeId) ??
					Promise.resolve(null),
				this.resolveEpisodeSource(episodeId, archive.metadata),
			]);
			const transcript = authenticatedTranscript ?? audioSource?.transcript ?? null;
			const episodeExport: SnipdEpisodeExport = {
				episodeId,
				content: archive.content,
				metadata: archive.metadata,
				...(audioSource !== null && {
					audioUrl: audioSource.audioUrl,
					feedUrl: audioSource.feedUrl,
				}),
				...(transcript !== null && { transcript }),
			};
			return ok(episodeExport);
		} catch (cause) {
			return err({
				code: "SNIPD_API_ERROR",
				message: cause instanceof Error ? cause.message : "Snipd export failed",
				cause,
			});
		}
	}

	private async resolveEpisodeSource(
		episodeId: string,
		metadata: Record<string, unknown> | null,
	): Promise<{
		readonly audioUrl: string;
		readonly feedUrl: string;
		readonly transcript: PodcastTranscript | null;
	} | null> {
		const parsedMetadata = SnipdPodcastMetadataSchema.safeParse(metadata);
		if (!parsedMetadata.success) return null;
		const episode = parsedMetadata.data.episodes_data[episodeId];
		if (episode === undefined) return null;
		const show = parsedMetadata.data.shows_data[episode.show_id];
		if (show === undefined) return null;

		try {
			const directoryUrl = new URL(this.podcastDirectoryUrl);
			directoryUrl.searchParams.set("term", show.name);
			directoryUrl.searchParams.set("entity", "podcast");
			directoryUrl.searchParams.set("limit", "10");
			const directoryResponse = await this.fetchImpl(directoryUrl);
			if (!directoryResponse.ok) return null;
			const directory = PodcastDirectorySchema.safeParse(await directoryResponse.json());
			if (!directory.success) return null;
			const podcast = directory.data.results
				.map((candidate) => ({
					candidate,
					score: titleSimilarity(show.name, candidate.collectionName),
				}))
				.filter(({ candidate, score }) => score >= 0.8 && isPublicHttpUrl(candidate.feedUrl))
				.sort((left, right) => right.score - left.score)[0]?.candidate;
			if (podcast === undefined) return null;

			const feedResponse = await fetchPublicResource(podcast.feedUrl, this.fetchImpl);
			if (feedResponse === null) return null;
			if (!feedResponse.ok) return null;
			const rss = PodcastRssSchema.safeParse(
				new XMLParser({
					ignoreAttributes: false,
					isArray: (_name, path) =>
						path === "rss.channel.item" ||
						(typeof path === "string" && path.toLowerCase().endsWith(":transcript")),
				}).parse(await feedResponse.text()),
			);
			if (!rss.success) return null;

			const targetDate = parseCalendarDate(episode.episode_publish_date);
			const matchedEpisode = rss.data.rss.channel.item
				.map((item) => ({
					item,
					score:
						titleSimilarity(episode.episode_name, item.title) +
						(dateMatches(targetDate, item.pubDate) ? 0.2 : 0),
				}))
				.filter(({ item, score }) => score >= 0.8 && isPublicHttpUrl(item.enclosure["@_url"]))
				.sort((left, right) => right.score - left.score)[0]?.item;
			if (matchedEpisode === undefined) return null;

			const transcript = await discoverPodcastTranscript({
				references: extractTranscriptReferences(matchedEpisode),
				...(matchedEpisode.link !== undefined && { episodePageUrl: matchedEpisode.link }),
				fetch: this.fetchImpl,
			});
			return {
				audioUrl: matchedEpisode.enclosure["@_url"],
				feedUrl: podcast.feedUrl,
				transcript,
			};
		} catch {
			// Podcast audio discovery is enrichment. Snipd highlights remain ingestible without it.
			return null;
		}
	}
}

function titleSimilarity(left: string, right: string): number {
	const normalizedLeft = normalizeTitle(left);
	const normalizedRight = normalizeTitle(right);
	if (normalizedLeft.length === 0 || normalizedRight.length === 0) return 0;
	if (normalizedLeft === normalizedRight) return 1;
	if (normalizedLeft.includes(normalizedRight) || normalizedRight.includes(normalizedLeft))
		return 0.9;
	const leftTokens = new Set(normalizedLeft.split(" "));
	const rightTokens = new Set(normalizedRight.split(" "));
	const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length;
	const union = new Set([...leftTokens, ...rightTokens]).size;
	return union === 0 ? 0 : intersection / union;
}

function normalizeTitle(value: string): string {
	return value
		.toLowerCase()
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

function parseCalendarDate(value: string | undefined): string | null {
	if (value === undefined) return null;
	const timestamp = Date.parse(value);
	return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString().slice(0, 10);
}

function dateMatches(targetDate: string | null, candidateDate: string | undefined): boolean {
	return targetDate !== null && parseCalendarDate(candidateDate) === targetDate;
}

function extractTranscriptReferences(
	item: Record<string, unknown>,
): readonly PodcastTranscriptReference[] {
	return Object.entries(item)
		.filter(([key]) => key.toLowerCase().endsWith(":transcript"))
		.flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
		.map(toTranscriptReference)
		.filter((reference): reference is PodcastTranscriptReference => reference !== null);
}

function toTranscriptReference(value: unknown): PodcastTranscriptReference | null {
	if (typeof value !== "object" || value === null) return null;
	const record = value as Record<string, unknown>;
	const url = record["@_url"];
	if (typeof url !== "string" || !isPublicHttpUrl(url)) return null;
	const type = record["@_type"];
	const language = record["@_language"];
	return {
		url,
		...(typeof type === "string" && { type }),
		...(typeof language === "string" && { language }),
	};
}

async function readEpisodeArchive(
	blob: Blob,
	episodeId: string,
): Promise<{ readonly content: string | null; readonly metadata: Record<string, unknown> | null }> {
	const reader = new ZipReader(new BlobReader(blob));
	try {
		const entries = await reader.getEntries();
		let content: string | null = null;
		let metadata: Record<string, unknown> | null = null;
		for (const entry of entries) {
			if (entry.directory || entry.getData === undefined) continue;
			if (entry.filename === "metadata.json") {
				const raw = await entry.getData(new TextWriter());
				const parsed = SnipdExportMetadataSchema.safeParse(JSON.parse(raw));
				metadata = parsed.success ? parsed.data : null;
				continue;
			}
			if (
				entry.filename === `episodes/${episodeId}_full_content.md` ||
				(entry.filename.startsWith("episodes/") && entry.filename.endsWith("_full_content.md"))
			) {
				content = await entry.getData(new TextWriter());
			}
		}
		return { content, metadata };
	} finally {
		await reader.close();
	}
}

export function createSnipdClient(
	apiKey: string,
	options?: {
		readonly firebaseRefreshToken?: string;
		readonly firebaseApiKey?: string;
	},
): ISnipdClient {
	return new SnipdClient({
		apiKey,
		...(options?.firebaseRefreshToken !== undefined && {
			firebaseRefreshToken: options.firebaseRefreshToken,
		}),
		...(options?.firebaseApiKey !== undefined && { firebaseApiKey: options.firebaseApiKey }),
	});
}
