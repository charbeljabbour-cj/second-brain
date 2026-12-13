/**
 * Deepgram Transcription Client
 *
 * Implements ITranscriptionClient interface for audio transcription via Deepgram Nova-3.
 * Supports pre-recorded audio via URL or raw bytes.
 * Includes rate limiting, Zod validation, and exponential backoff.
 */

import type { TranscriptionError as AppTranscriptionError } from "@my-second-brain/app/errors";
import type {
	ITranscriptionClient,
	TranscriptionOptions,
	TranscriptionResult,
	TranscriptionSegment,
} from "@my-second-brain/app/ports/transcription";
import { type Result, err, ok } from "@my-second-brain/shared";
import { transcriptionError } from "./errors.ts";
import {
	type DeepgramTranscriptionResponse,
	DeepgramTranscriptionResponseSchema,
	type DeepgramUtterance,
	type DeepgramWord,
} from "./schemas.ts";

// =============================================================================
// Configuration
// =============================================================================

const DEEPGRAM_API_BASE = "https://api.deepgram.com/v1";
const DEFAULT_MODEL = "nova-3";
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const authorizationHeader = "Authorization";
const contentTypeHeader = "Content-Type";
const requiredTls = {
	// Bun fetch uses the TLS wire-version number rather than node:tls strings.
	minVersion: 0x0304,
	ecdhCurve: "X25519MLKEM768",
	rejectUnauthorized: true,
};

interface DeepgramClientConfig {
	readonly apiKey: string;
	readonly baseUrl?: string;
	readonly defaultModel?: string;
	readonly defaultLanguage?: string;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
}

// =============================================================================
// Client Implementation
// =============================================================================

export class DeepgramTranscriptionClient implements ITranscriptionClient {
	private readonly apiKey: string;
	private readonly baseUrl: string;
	private readonly defaultModel: string;
	private readonly defaultLanguage: string | undefined;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;

	constructor(config: DeepgramClientConfig) {
		if (typeof Bun === "undefined" || !Bun.semver.satisfies(Bun.version, ">=1.4.5")) {
			throw new Error("Deepgram PQ enforcement requires Bun 1.4.5 or newer");
		}
		const endpoint = new URL(config.baseUrl ?? DEEPGRAM_API_BASE);
		if (endpoint.protocol !== "https:") {
			throw new Error("Deepgram requires an HTTPS API endpoint");
		}
		this.apiKey = config.apiKey;
		this.baseUrl = config.baseUrl ?? DEEPGRAM_API_BASE;
		this.defaultModel = config.defaultModel ?? DEFAULT_MODEL;
		this.defaultLanguage = config.defaultLanguage;
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
	}

	// ---------------------------------------------------------------------------
	// ITranscriptionClient Implementation
	// ---------------------------------------------------------------------------

	async transcribeUrl(
		audioUrl: string,
		options?: TranscriptionOptions,
	): Promise<Result<TranscriptionResult, AppTranscriptionError>> {
		const queryParams = this.buildQueryParams(options);
		const url = `${this.baseUrl}/listen?${queryParams}`;

		const result = await this.fetchWithRetry(url, {
			method: "POST",
			headers: {
				[authorizationHeader]: `Token ${this.apiKey}`,
				[contentTypeHeader]: "application/json",
			},
			body: JSON.stringify({ url: audioUrl }),
		});

		if (!result.ok) {
			return result;
		}

		return ok(this.transformResponse(result.value, options));
	}

	async transcribeBuffer(
		audioBuffer: ArrayBuffer,
		contentType: string,
		options?: TranscriptionOptions,
	): Promise<Result<TranscriptionResult, AppTranscriptionError>> {
		const queryParams = this.buildQueryParams(options);
		const url = `${this.baseUrl}/listen?${queryParams}`;

		const result = await this.fetchWithRetry(url, {
			method: "POST",
			headers: {
				[authorizationHeader]: `Token ${this.apiKey}`,
				[contentTypeHeader]: contentType,
			},
			body: audioBuffer,
		});

		if (!result.ok) {
			return result;
		}

		return ok(this.transformResponse(result.value, options));
	}

	getModel(): string {
		return this.defaultModel;
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private buildQueryParams(options?: TranscriptionOptions): string {
		const params = new URLSearchParams();
		params.set("model", options?.model ?? this.defaultModel);
		params.set("smart_format", "true");
		params.set("punctuate", "true");
		params.set("diarize", String(options?.diarize ?? true));
		params.set("utterances", "true");

		const language = options?.language ?? this.defaultLanguage;
		if (language !== undefined) {
			params.set("language", language);
		} else {
			params.set("detect_language", "true");
		}

		if (options?.keywords !== undefined && options.keywords.length > 0) {
			for (const keyword of options.keywords) {
				params.append("keywords", keyword);
			}
		}

		return params.toString();
	}

	private transformResponse(
		response: DeepgramTranscriptionResponse,
		options?: TranscriptionOptions,
	): TranscriptionResult {
		const channel = response.results.channels[0];
		const alternative = channel?.alternatives[0];
		const transcript = alternative?.transcript ?? "";
		const confidence = alternative?.confidence ?? 0;
		const durationSec = response.metadata.duration;

		// Extract segments from utterances (speaker-segmented) or fall back to words
		const segments = this.extractSegments(response, options);

		// Count unique speakers
		const speakerSet = new Set<number>();
		if (response.results.utterances !== undefined) {
			for (const utterance of response.results.utterances) {
				if (utterance.speaker !== undefined) {
					speakerSet.add(utterance.speaker);
				}
			}
		}

		// Detect language from model_info or default
		const detectedLanguage = this.detectLanguage(response, options);

		return {
			transcript,
			confidence,
			durationSec,
			speakerCount: speakerSet.size > 0 ? speakerSet.size : 1,
			language: detectedLanguage,
			segments,
			model: options?.model ?? this.defaultModel,
			requestId: response.metadata.request_id,
		};
	}

	private extractSegments(
		response: DeepgramTranscriptionResponse,
		_options?: TranscriptionOptions,
	): readonly TranscriptionSegment[] {
		// Prefer utterances when diarization is enabled (they are speaker-segmented)
		if (response.results.utterances !== undefined && response.results.utterances.length > 0) {
			return response.results.utterances.map((utterance: DeepgramUtterance) => {
				const base: TranscriptionSegment = {
					start: utterance.start,
					end: utterance.end,
					text: utterance.transcript,
					confidence: utterance.confidence,
				};
				if (utterance.speaker !== undefined) {
					return { ...base, speaker: `Speaker ${utterance.speaker}` };
				}
				return base;
			});
		}

		// Fall back to paragraphs if available
		const paragraphs = response.results.channels[0]?.alternatives[0]?.paragraphs;
		if (paragraphs !== undefined && paragraphs.paragraphs.length > 0) {
			return paragraphs.paragraphs.map((paragraph) => {
				const text = paragraph.sentences.map((s) => s.text).join(" ");
				const start = paragraph.start ?? paragraph.sentences[0]?.start ?? 0;
				const end = paragraph.end ?? paragraph.sentences[paragraph.sentences.length - 1]?.end ?? 0;
				const base: TranscriptionSegment = { start, end, text };
				if (paragraph.speaker !== undefined) {
					return { ...base, speaker: `Speaker ${paragraph.speaker}` };
				}
				return base;
			});
		}

		// Last resort: create segments from word groups
		const words = response.results.channels[0]?.alternatives[0]?.words;
		if (words !== undefined && words.length > 0) {
			return this.wordsToSegments(words);
		}

		return [];
	}

	private wordsToSegments(words: readonly DeepgramWord[]): readonly TranscriptionSegment[] {
		const segments: TranscriptionSegment[] = [];
		let currentWords: DeepgramWord[] = [];
		let currentSpeaker: number | null = null;
		const SEGMENT_GAP_THRESHOLD = 1.5; // seconds

		for (const word of words) {
			const lastWord = currentWords[currentWords.length - 1];
			const speakerChanged =
				word.speaker !== undefined && currentSpeaker !== null && word.speaker !== currentSpeaker;
			const gapExceeded =
				lastWord !== undefined && word.start - lastWord.end > SEGMENT_GAP_THRESHOLD;

			if (speakerChanged || gapExceeded) {
				if (currentWords.length > 0) {
					segments.push(this.buildSegmentFromWords(currentWords, currentSpeaker));
				}
				currentWords = [];
				currentSpeaker = word.speaker ?? null;
			}

			if (currentSpeaker === null && word.speaker !== undefined) {
				currentSpeaker = word.speaker;
			}

			currentWords.push(word);
		}

		// Flush remaining words
		if (currentWords.length > 0) {
			segments.push(this.buildSegmentFromWords(currentWords, currentSpeaker));
		}

		return segments;
	}

	private buildSegmentFromWords(
		words: readonly DeepgramWord[],
		speaker: number | null,
	): TranscriptionSegment {
		const firstWord = words[0];
		const lastWord = words[words.length - 1];
		const text = words.map((w) => w.punctuated_word ?? w.word).join(" ");

		const base: TranscriptionSegment = {
			start: firstWord?.start ?? 0,
			end: lastWord?.end ?? 0,
			text,
			confidence: words.reduce((sum, w) => sum + w.confidence, 0) / words.length,
		};

		if (speaker !== null) {
			return { ...base, speaker: `Speaker ${speaker}` };
		}
		return base;
	}

	private detectLanguage(
		response: DeepgramTranscriptionResponse,
		options?: TranscriptionOptions,
	): string {
		// If language was explicitly set, return it
		if (options?.language !== undefined) {
			return options.language;
		}

		// Try to extract from model_info
		const modelInfo = response.metadata.model_info;
		if (modelInfo !== null && typeof modelInfo === "object") {
			for (const value of Object.values(modelInfo)) {
				if (value !== null && typeof value === "object" && "language" in value) {
					const lang = (value as { language: unknown }).language;
					if (typeof lang === "string") {
						return lang;
					}
				}
			}
		}

		return this.defaultLanguage ?? "en";
	}

	private async fetchWithRetry(
		url: string,
		init: RequestInit,
	): Promise<Result<DeepgramTranscriptionResponse, AppTranscriptionError>> {
		let lastError: AppTranscriptionError | undefined;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				// A fresh PQ-only connection prevents reuse of a classical session.
				// Reject redirects so audio cannot be forwarded to an unverified origin.
				const response = await fetch(url, {
					...init,
					redirect: "error",
					keepalive: false,
					tls: requiredTls,
				});

				// Handle rate limiting
				if (response.status === 429) {
					const retryAfter = response.headers.get("Retry-After");
					const retryAfterMs = retryAfter
						? Number.parseInt(retryAfter, 10) * 1000
						: this.baseDelayMs * 2 ** attempt;

					if (attempt < this.maxRetries - 1) {
						await this.delay(retryAfterMs);
						continue;
					}

					return err({
						code: "TRANSCRIPTION_ERROR",
						message: `Deepgram rate limit exceeded, retry after ${retryAfterMs}ms`,
					});
				}

				// Handle authentication errors
				if (response.status === 401 || response.status === 403) {
					return err({
						code: "TRANSCRIPTION_ERROR",
						message: "Deepgram API authentication failed. Check your DEEPGRAM_API_KEY.",
					});
				}

				// Handle other HTTP errors
				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err({
						code: "TRANSCRIPTION_ERROR",
						message: `Deepgram API error (${response.status}): ${errorText}`,
					});
				}

				// Parse JSON response
				const data = await response.json();

				// Validate response structure
				const parseResult = DeepgramTranscriptionResponseSchema.safeParse(data);
				if (!parseResult.success) {
					return err({
						code: "TRANSCRIPTION_ERROR",
						message: `Invalid Deepgram response structure: ${parseResult.error.message}`,
						cause: parseResult.error,
					});
				}

				return ok(parseResult.data);
			} catch (error) {
				lastError = transcriptionError(
					`Network error: ${error instanceof Error ? error.message : "Unknown error"}`,
					this.defaultModel,
					error,
				);

				// Retry on network errors with exponential backoff
				if (attempt < this.maxRetries - 1) {
					await this.delay(this.baseDelayMs * 2 ** attempt);
				}
			}
		}

		return err(lastError ?? transcriptionError("Max retries exceeded", this.defaultModel));
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a Deepgram Transcription client instance.
 *
 * @param apiKey - Deepgram API key
 * @param options - Optional configuration
 * @returns ITranscriptionClient implementation using Deepgram Nova-3
 */
export function createDeepgramClient(
	apiKey: string,
	options?: {
		defaultModel?: string;
		defaultLanguage?: string;
	},
): DeepgramTranscriptionClient {
	return new DeepgramTranscriptionClient({
		apiKey,
		...(options?.defaultModel !== undefined && { defaultModel: options.defaultModel }),
		...(options?.defaultLanguage !== undefined && { defaultLanguage: options.defaultLanguage }),
	});
}
