import type { PodcastTranscript, PodcastTranscriptSegment } from "@my-second-brain/app";
import { z } from "zod";

const MAX_REDIRECTS = 5;
const MAX_TRANSCRIPT_BYTES = 15 * 1024 * 1024;
const MIN_TRANSCRIPT_CHARS = 200;

const TranscriptSegmentSchema = z.object({
	start: z.number().nonnegative(),
	end: z.number().nonnegative(),
	text: z.string(),
	speaker: z.string().optional(),
});

const TranscriptJsonSchema = z.union([
	z.array(TranscriptSegmentSchema.passthrough()),
	z.object({
		segments: z.array(TranscriptSegmentSchema.passthrough()),
		language: z.string().optional(),
		transcript: z.string().optional(),
	}),
]);

const SubstackPreloadsSchema = z.object({
	post: z.object({
		podcastUpload: z
			.object({
				transcription: z
					.object({
						["cdn_url"]: z.string().optional(),
						["signed_captions"]: z
							.array(
								z.object({
									language: z.string(),
									url: z.string(),
									original: z.boolean().optional(),
								}),
							)
							.optional(),
					})
					.nullable()
					.optional(),
			})
			.nullable()
			.optional(),
	}),
});

export interface PodcastTranscriptReference {
	readonly url: string;
	readonly type?: string;
	readonly language?: string;
}

export interface PodcastTranscriptDiscoveryInput {
	readonly references: readonly PodcastTranscriptReference[];
	readonly episodePageUrl?: string;
	readonly language?: string;
	readonly fetch: typeof fetch;
}

export async function discoverPodcastTranscript(
	input: PodcastTranscriptDiscoveryInput,
): Promise<PodcastTranscript | null> {
	const preferredReferences = [...input.references].sort(
		(left, right) =>
			transcriptReferenceScore(right, input.language) -
			transcriptReferenceScore(left, input.language),
	);

	for (const reference of preferredReferences) {
		const transcript = await fetchAndParseTranscript(
			reference.url,
			reference.type,
			reference.language ?? input.language ?? "unknown",
			"rss",
			reference.url,
			input.fetch,
		);
		if (transcript !== null) return transcript;
	}

	if (input.episodePageUrl === undefined) return null;
	return discoverPublisherPageTranscript(
		input.episodePageUrl,
		input.language ?? "unknown",
		input.fetch,
	);
}

export async function fetchPublicResource(
	initialUrl: string,
	fetchImpl: typeof fetch,
): Promise<Response | null> {
	let currentUrl = initialUrl;
	for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
		if (!isPublicHttpUrl(currentUrl)) return null;
		const response = await fetchImpl(currentUrl, { redirect: "manual" });
		if (response.status < 300 || response.status >= 400) return response;
		const location = response.headers.get("location");
		if (location === null || redirectCount === MAX_REDIRECTS) return null;
		currentUrl = new URL(location, currentUrl).toString();
	}
	return null;
}

export function isPublicHttpUrl(value: string): boolean {
	try {
		const url = new URL(value);
		if (url.protocol !== "https:" && url.protocol !== "http:") return false;
		const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
		if (hostname === "localhost" || hostname.endsWith(".local")) return false;
		if (hostname === "::1" || hostname === "0.0.0.0" || hostname.startsWith("127.")) return false;
		if (hostname.startsWith("10.") || hostname.startsWith("192.168.")) return false;
		if (hostname.startsWith("169.254.") || /^(fc|fd|fe80):/i.test(hostname)) return false;
		const ipv4 = hostname.split(".").map(Number);
		if (ipv4.length === 4 && ipv4[0] === 172 && (ipv4[1] ?? 0) >= 16 && (ipv4[1] ?? 0) <= 31) {
			return false;
		}
		return true;
	} catch {
		return false;
	}
}

async function discoverPublisherPageTranscript(
	episodePageUrl: string,
	language: string,
	fetchImpl: typeof fetch,
): Promise<PodcastTranscript | null> {
	const pageResponse = await fetchPublicResource(episodePageUrl, fetchImpl).catch(() => null);
	if (pageResponse === null || !pageResponse.ok || !responseSizeAllowed(pageResponse)) return null;
	const html = await pageResponse.text();
	if (html.length > MAX_TRANSCRIPT_BYTES) return null;

	const preloads = extractSubstackPreloads(html);
	if (preloads === null) return null;
	const transcription = preloads.post.podcastUpload?.transcription;
	if (transcription == null) return null;

	const captions = [...(transcription.signed_captions ?? [])].sort(
		(left, right) => captionScore(right, language) - captionScore(left, language),
	);
	for (const caption of captions) {
		const transcript = await fetchAndParseTranscript(
			caption.url,
			"text/vtt",
			caption.language,
			"publisher",
			episodePageUrl,
			fetchImpl,
		);
		if (transcript !== null) return transcript;
	}

	if (transcription.cdn_url === undefined) return null;
	return fetchAndParseTranscript(
		transcription.cdn_url,
		"application/json",
		language,
		"publisher",
		episodePageUrl,
		fetchImpl,
	);
}

async function fetchAndParseTranscript(
	url: string,
	declaredType: string | undefined,
	language: string,
	provider: PodcastTranscript["provider"],
	sourceUrl: string,
	fetchImpl: typeof fetch,
): Promise<PodcastTranscript | null> {
	const response = await fetchPublicResource(url, fetchImpl).catch(() => null);
	if (response === null || !response.ok || !responseSizeAllowed(response)) return null;
	const body = await response.text();
	if (body.length > MAX_TRANSCRIPT_BYTES) return null;
	const contentType = (declaredType ?? response.headers.get("content-type") ?? "")
		.split(";")[0]
		?.trim()
		.toLowerCase();
	const parsed = parseTranscriptBody(body, contentType, url, language);
	if (parsed === null) return null;
	const { segments, transcript, detectedLanguage } = parsed;

	if (transcript.trim().length < MIN_TRANSCRIPT_CHARS) return null;
	const speakers = new Set(
		segments
			.map((segment) => segment.speaker)
			.filter((speaker): speaker is string => speaker !== undefined && speaker.length > 0),
	);
	return {
		transcript: transcript.trim(),
		segments,
		durationSec: segments.at(-1)?.end ?? 0,
		speakerCount: Math.max(speakers.size, segments.length > 0 ? 1 : 0),
		language: detectedLanguage,
		provider,
		sourceUrl,
	};
}

function parseTranscriptBody(
	body: string,
	contentType: string | undefined,
	url: string,
	language: string,
): {
	readonly segments: readonly PodcastTranscriptSegment[];
	readonly transcript: string;
	readonly detectedLanguage: string;
} | null {
	if (isTimedText(contentType, url)) {
		const segments = parseTimedText(body);
		return {
			segments,
			transcript: segments.map((segment) => segment.text).join(" "),
			detectedLanguage: language,
		};
	}
	if (isJsonTranscript(contentType, url)) {
		const parsed = parseJsonTranscript(body);
		if (parsed === null) return null;
		return {
			segments: parsed.segments,
			transcript: parsed.transcript,
			detectedLanguage: parsed.language ?? language,
		};
	}
	return {
		segments: [],
		transcript: contentType === "text/html" ? extractReadableHtml(body) : body.trim(),
		detectedLanguage: language,
	};
}

function isTimedText(contentType: string | undefined, url: string): boolean {
	const normalizedUrl = url.toLowerCase();
	return (
		contentType === "text/vtt" ||
		contentType === "application/x-subrip" ||
		normalizedUrl.endsWith(".vtt") ||
		normalizedUrl.endsWith(".srt")
	);
}

function isJsonTranscript(contentType: string | undefined, url: string): boolean {
	return (
		contentType === "application/json" ||
		contentType?.endsWith("+json") === true ||
		url.toLowerCase().includes(".json")
	);
}

function parseJsonTranscript(
	body: string,
): { transcript: string; segments: readonly PodcastTranscriptSegment[]; language?: string } | null {
	try {
		const parsed = TranscriptJsonSchema.safeParse(JSON.parse(body));
		if (!parsed.success) return null;
		const parsedSegments = Array.isArray(parsed.data) ? parsed.data : parsed.data.segments;
		const segments: readonly PodcastTranscriptSegment[] = parsedSegments.map((segment) => ({
			start: segment.start,
			end: segment.end,
			text: segment.text,
			...(segment.speaker !== undefined && { speaker: segment.speaker }),
		}));
		const transcript =
			!Array.isArray(parsed.data) && parsed.data.transcript !== undefined
				? parsed.data.transcript
				: segments.map((segment) => segment.text).join(" ");
		const language = Array.isArray(parsed.data) ? undefined : parsed.data.language;
		return {
			transcript,
			segments,
			...(language !== undefined && { language }),
		};
	} catch {
		return null;
	}
}

function parseTimedText(body: string): readonly PodcastTranscriptSegment[] {
	const segments: PodcastTranscriptSegment[] = [];
	for (const block of body
		.replace(/^\uFEFF/, "")
		.replace(/\r/g, "")
		.split(/\n{2,}/)) {
		const lines = block
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
		const timingIndex = lines.findIndex((line) => line.includes("-->"));
		if (timingIndex < 0) continue;
		const timing = lines[timingIndex];
		if (timing === undefined) continue;
		const [rawStart, rawEndWithSettings] = timing.split("-->").map((value) => value.trim());
		const rawEnd = rawEndWithSettings?.split(/\s+/)[0];
		if (rawStart === undefined || rawEnd === undefined) continue;
		const start = parseTimedTextTimestamp(rawStart);
		const end = parseTimedTextTimestamp(rawEnd);
		if (start === null || end === null || end < start) continue;

		const rawText = lines.slice(timingIndex + 1).join(" ");
		const voiceMatch = rawText.match(/<v(?:\.[^ >]+)*\s+([^>]+)>/i);
		const text = decodeBasicHtmlEntities(rawText.replace(/<[^>]+>/g, "")).trim();
		if (text.length === 0) continue;
		segments.push({
			start,
			end,
			text,
			...(voiceMatch?.[1] !== undefined && { speaker: voiceMatch[1].trim() }),
		});
	}
	return segments;
}

function parseTimedTextTimestamp(value: string): number | null {
	const match = value.match(/^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})$/);
	if (match === null) return null;
	const hours = Number(match[1] ?? 0);
	const minutes = Number(match[2]);
	const seconds = Number(match[3]);
	const milliseconds = Number(match[4]);
	if ([hours, minutes, seconds, milliseconds].some((part) => !Number.isFinite(part))) return null;
	return hours * 3600 + minutes * 60 + seconds + milliseconds / 1000;
}

function extractSubstackPreloads(html: string): z.infer<typeof SubstackPreloadsSchema> | null {
	const markerIndex = html.indexOf("window._preloads");
	if (markerIndex < 0) return null;
	const parseIndex = html.indexOf("JSON.parse(", markerIndex);
	if (parseIndex < 0) return null;
	const stringStart = html.indexOf('"', parseIndex);
	if (stringStart < 0) return null;

	let escaped = false;
	let stringEnd = -1;
	for (let index = stringStart + 1; index < html.length; index++) {
		const char = html[index];
		if (escaped) {
			escaped = false;
			continue;
		}
		if (char === "\\") {
			escaped = true;
			continue;
		}
		if (char === '"') {
			stringEnd = index;
			break;
		}
	}
	if (stringEnd < 0) return null;

	try {
		const encodedJson = JSON.parse(html.slice(stringStart, stringEnd + 1)) as unknown;
		if (typeof encodedJson !== "string") return null;
		const parsed = SubstackPreloadsSchema.safeParse(JSON.parse(encodedJson));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

function extractReadableHtml(html: string): string {
	return decodeBasicHtmlEntities(
		html
			.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
			.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
			.replace(/<[^>]+>/g, " ")
			.replace(/\s+/g, " "),
	).trim();
}

function decodeBasicHtmlEntities(value: string): string {
	return value
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&#39;|&apos;/gi, "'");
}

function responseSizeAllowed(response: Response): boolean {
	const contentLength = response.headers.get("content-length");
	if (contentLength === null) return true;
	const parsed = Number.parseInt(contentLength, 10);
	return Number.isFinite(parsed) && parsed <= MAX_TRANSCRIPT_BYTES;
}

function transcriptReferenceScore(
	reference: PodcastTranscriptReference,
	preferredLanguage: string | undefined,
): number {
	const type = reference.type?.toLowerCase() ?? "";
	const formatScores: readonly (readonly [needle: string, score: number])[] = [
		["vtt", 5],
		["json", 4],
		["subrip", 3],
		["srt", 3],
		["plain", 2],
		["html", 1],
	];
	const formatScore = formatScores.find(([needle]) => type.includes(needle))?.[1] ?? 0;
	return formatScore + (languageMatches(reference.language, preferredLanguage) ? 10 : 0);
}

function captionScore(
	caption: { readonly language: string; readonly original?: boolean | undefined },
	preferredLanguage: string,
): number {
	return (
		(languageMatches(caption.language, preferredLanguage) ? 10 : 0) + (caption.original ? 1 : 0)
	);
}

function languageMatches(candidate: string | undefined, preferred: string | undefined): boolean {
	if (candidate === undefined || preferred === undefined || preferred === "unknown") return false;
	return candidate.toLowerCase().split("-")[0] === preferred.toLowerCase().split("-")[0];
}
