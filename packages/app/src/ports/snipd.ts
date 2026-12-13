import type { Result } from "@my-second-brain/shared";

export interface PodcastTranscriptSegment {
	readonly start: number;
	readonly end: number;
	readonly text: string;
	readonly speaker?: string;
	readonly chapterId?: string;
}

export interface PodcastTranscriptChapter {
	readonly id: string;
	readonly title: string;
	readonly start: number;
	readonly end: number;
}

export interface PodcastTranscript {
	readonly transcript: string;
	readonly segments: readonly PodcastTranscriptSegment[];
	readonly chapters?: readonly PodcastTranscriptChapter[];
	readonly durationSec: number;
	readonly speakerCount: number;
	readonly language: string;
	readonly provider: "snipd" | "rss" | "publisher";
	/** Stable episode/feed page used to discover the transcript. */
	readonly sourceUrl: string;
}

export interface SnipdEpisodeExport {
	readonly episodeId: string;
	readonly content: string;
	readonly metadata: Record<string, unknown> | null;
	/** Public podcast enclosure resolved from the show's RSS feed, when available. */
	readonly audioUrl?: string;
	/** RSS feed used to resolve the episode enclosure. */
	readonly feedUrl?: string;
	/** Publisher-provided full transcript, when discoverable without transcription. */
	readonly transcript?: PodcastTranscript;
}

export interface SnipdApiError {
	readonly code: "SNIPD_API_ERROR";
	readonly message: string;
	readonly statusCode?: number;
	readonly cause?: unknown;
}

export interface ISnipdClient {
	exportEpisode(episodeId: string): Promise<Result<SnipdEpisodeExport, SnipdApiError>>;
}
