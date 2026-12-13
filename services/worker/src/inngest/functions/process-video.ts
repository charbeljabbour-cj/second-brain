/**
 * Process Video Function
 *
 * Inngest function that processes video documents through a multi-step pipeline:
 * 1. Detect video URL type (YouTube, Vimeo, direct link)
 * 2. Sample bounded scenes locally and embed ordered frames with Voyage
 * 3. Pace embedding batches under the free quota
 * 4. Store 1024d scene embeddings in a separate Voyage named vector
 * 5. Reuse Reader transcript when present, otherwise transcribe with Deepgram
 * 6. Token-chunk transcript → Voyage AI embed → Qdrant 'audio_text' named vector
 * 7. Store document with modality='video' and VideoMeta in Postgres
 */

import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	statSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import type {
	TranscriptionResult,
	TranscriptionSegment,
} from "@my-second-brain/app/ports/transcription";
import type {
	NamedVectorPoint,
	NamedVectorUpdatePoint,
	VectorSnapshot,
} from "@my-second-brain/app/ports/vector-store";
import type {
	NewSourceAsset,
	NewVideoScene,
	SourceAsset,
	VideoEmbeddingResult,
	VideoEmbeddingSegment,
	VideoScene,
} from "@my-second-brain/clients";
import {
	DEFAULT_CHUNK_OVERLAP,
	DEFAULT_CHUNK_SIZE,
	PointType,
	type TokenCounter,
	type VideoMeta,
	chunkDocument,
	docId,
	generateSparseVector,
} from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import type { IAssetStorage } from "../../assets/local-asset-storage.ts";
import { getWorkerDeps } from "../../context.ts";
import { createEventMetadata } from "../../events.ts";
import {
	type TranscriptChunkNormalizer,
	createLlmTranscriptChunkNormalizer,
	normalizeTranscriptChunksForEmbedding,
} from "../../transcript-normalization.ts";
import { toUUID } from "../../utils/ids.ts";
import type { WorkerInngest } from "../client.ts";

export { createLlmTranscriptChunkNormalizer } from "../../transcript-normalization.ts";
export type { TranscriptChunkNormalizer } from "../../transcript-normalization.ts";

const require = createRequire(import.meta.url);

function getInngest(): WorkerInngest {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

// =============================================================================
// Types
// =============================================================================

/**
 * Dependencies for video processing with dependency injection
 */
export interface VideoProcessDeps {
	readonly videoClient: {
		getVectorName?(): string;
		getProviderName?(): string;
		embedSceneFrames?(
			sequences: readonly (readonly import("@my-second-brain/clients").VoyageFrame[])[],
		): Promise<
			Result<readonly { readonly vector: readonly number[] }[], { code: string; message: string }>
		>;
		embedVideoUrl(
			videoUrl: string,
			options?: {
				readonly embeddingOptions?: readonly ("visual" | "audio" | "transcription")[];
			},
		): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>>;
		embedVideoFile?(
			filePath: string,
			options?: {
				readonly embeddingOptions?: readonly ("visual" | "audio" | "transcription")[];
			},
		): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>>;
		getEmbeddingResult(
			taskId: string,
		): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>>;
		getModel(): string;
		getEmbeddingDimensions(): number;
	};
	readonly transcriptionClient: {
		transcribeUrl(
			audioUrl: string,
			options?: { language?: string; diarize?: boolean },
		): Promise<Result<TranscriptionResult, { code: string; message: string }>>;
		transcribeBuffer(
			audioBuffer: ArrayBuffer,
			contentType: string,
			options?: { language?: string; diarize?: boolean },
		): Promise<Result<TranscriptionResult, { code: string; message: string }>>;
		getModel(): string;
	};
	readonly embeddingClient: {
		embedBatch(
			texts: readonly string[],
			options?: { dimensions?: number },
		): Promise<
			Result<
				{
					embeddings: readonly { vector: readonly number[] }[];
					model: string;
					totalTokens: number;
				},
				{ code: string; message: string }
			>
		>;
		getDefaultDimensions(): number;
		getModel(): string;
	};
	readonly keyframeImageEmbeddingClient: {
		embedImageBatch(
			images: readonly { readonly base64: string; readonly mimeType: string }[],
		): Promise<
			Result<
				{
					readonly embeddings: readonly {
						readonly vector: readonly number[];
						readonly model: string;
						readonly dimensions: number;
					}[];
					readonly model: string;
				},
				{ code: string; message: string }
			>
		>;
		getModel(): string;
	};
	readonly parallelKeyframeImageEmbeddingClient?: VideoProcessDeps["keyframeImageEmbeddingClient"];
	readonly vectorStore: {
		setPayload?(
			ids: readonly string[],
			payload: Record<string, unknown>,
		): Promise<Result<void, { code: string; message: string }>>;
		upsertNamedVectors(
			points: readonly NamedVectorPoint[],
		): Promise<Result<void, { code: string; message: string }>>;
		updateNamedVectors(
			points: readonly NamedVectorUpdatePoint[],
		): Promise<Result<void, { code: string; message: string }>>;
		getMany(
			ids: readonly string[],
			withVectors?: boolean,
		): Promise<
			Result<
				readonly {
					readonly id: string;
					readonly payload: { readonly pointType: PointType };
					readonly vector?: VectorSnapshot;
				}[],
				{ code: string; message: string }
			>
		>;
		deleteMany(ids: readonly string[]): Promise<Result<void, { code: string; message: string }>>;
	};
	readonly documentRepo: {
		findById(
			documentId: string,
		): Promise<Result<ReaderTranscriptDocument | null, { code: string; message: string }>>;
		updateModalityMetadata(
			documentId: string,
			modality: "video",
			modalityMetadata: VideoMeta,
			transcript?: string,
		): Promise<Result<void, { code: string; message: string }>>;
	};
	readonly assetStorage?: IAssetStorage;
	readonly sourceAssetRepo?: {
		upsertAssets(
			data: readonly NewSourceAsset[],
		): Promise<
			Result<
				readonly { readonly id: string; readonly storageKey: string }[],
				{ code: string; message: string }
			>
		>;
		upsertVideoScenes(
			data: readonly NewVideoScene[],
		): Promise<Result<readonly unknown[], { code: string; message: string }>>;
		findVideoScenesByDocumentId?(
			documentId: string,
		): Promise<Result<readonly VideoScene[], { code: string; message: string }>>;
		findAssetsByDocumentId?(
			documentId: string,
		): Promise<Result<readonly SourceAsset[], { code: string; message: string }>>;
	};
	readonly transcriptNormalizer?: TranscriptChunkNormalizer;
	readonly keyframeExtractor?: VideoKeyframeExtractor;
	readonly tokenCounter?: TokenCounter;
	readonly videoMediaResolver?: {
		resolve(
			videoUrl: string,
			sourcePlatform: string,
		): Promise<Result<ResolvedVideoMediaUrls, { code: string; message: string }>>;
	};
}

interface ReaderTranscriptDocument {
	readonly content: string | null;
	readonly htmlContent?: string | null;
	readonly title?: string;
	readonly modalityMetadata?: Record<string, unknown> | null;
}

export interface VideoTranscriptReprocessDeps {
	readonly embeddingClient: VideoProcessDeps["embeddingClient"];
	readonly vectorStore: VideoProcessDeps["vectorStore"];
	readonly documentRepo: {
		findById(
			documentId: string,
		): Promise<Result<ReaderTranscriptDocument | null, { code: string; message: string }>>;
	};
	readonly transcriptNormalizer?: TranscriptChunkNormalizer;
	readonly tokenCounter?: TokenCounter;
}

export interface VideoKeyframeExtractionInput {
	readonly source: string;
	readonly timestampSec: number;
	readonly sceneIndex: number;
}

export interface VideoKeyframeExtractionResult {
	readonly bytes: Uint8Array;
	readonly contentType: "image/jpeg";
}

export interface VideoKeyframeExtractor {
	extract(
		input: VideoKeyframeExtractionInput,
	): Promise<Result<VideoKeyframeExtractionResult, { code: string; message: string }>>;
}

export type VideoSceneEmbeddingStatus =
	| "completed"
	| "deferred_media_unavailable"
	| "deferred_provider_error"
	| "deferred_storage_error"
	| "not_requested";

/**
 * Result of video processing
 */
export interface VideoProcessResult {
	readonly documentId: string;
	readonly durationSec: number;
	readonly sceneCount: number;
	readonly audioChunkCount: number;
	readonly hasSubtitles: boolean;
	readonly sourcePlatform: string;
	readonly language: string;
	readonly videoModel: string;
	readonly transcriptionModel: string;
	readonly sceneEmbeddingStatus: VideoSceneEmbeddingStatus;
	readonly sceneEmbeddingError?: string;
	readonly transcriptProcessed: boolean;
	readonly totalEmbeddingTokens: number;
	readonly durationMs: number;
}

export interface VideoTranscriptReprocessResult {
	readonly documentId: string;
	readonly audioChunkCount: number;
	readonly hasSubtitles: boolean;
	readonly sourcePlatform: string;
	readonly language: string;
	readonly transcriptSource: "reader";
	readonly totalEmbeddingTokens: number;
	readonly durationMs: number;
}

export interface ResolvedVideoMediaUrls {
	readonly videoUrl: string;
	readonly audioUrl: string;
	readonly videoFilePath?: string;
	readonly audioFilePath?: string;
	readonly cleanupPaths?: readonly string[];
	readonly resolved: boolean;
}

interface YtDlpMediaResult {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly videoFilePath?: string;
	readonly audioFilePath?: string;
	readonly cleanupPaths?: readonly string[];
}

// =============================================================================
// Constants
// =============================================================================

/** Maximum number of texts to embed in a single batch */
const EMBEDDING_BATCH_SIZE = 20;
const TRANSCRIPT_CHUNK_DELETE_WINDOW = 2048;
const DEFAULT_YTDLP_COOKIES_FILE = "/run/secrets/youtube-cookies.txt";
const legacyVideoVectorName = "video_scene";
function sceneVectorName(client: VideoProcessDeps["videoClient"]): string {
	return client.getVectorName?.() ?? legacyVideoVectorName;
}
const IMAGE_DENSE_VECTOR_NAME = "image_dense_voyage_mm35";
const COHERE_IMAGE_DENSE_VECTOR_NAME = "image_dense";
const AUDIO_TEXT_VECTOR_NAME = "audio_text";
const VIDEO_KEYFRAME_CONTENT_TYPE = "image/jpeg" as const;
const KEYFRAME_IMAGE_EMBEDDING_BATCH_SIZE = 20;

export const ffmpegVideoKeyframeExtractor: VideoKeyframeExtractor = {
	async extract(input) {
		return extractVideoKeyframeWithFfmpeg(input);
	},
};

// =============================================================================
// Video URL Detection
// =============================================================================

/**
 * Detect the source platform from a video URL
 */
export function detectVideoPlatform(url: string): "youtube" | "vimeo" | "direct" {
	const lowered = url.toLowerCase();

	if (
		lowered.includes("youtube.com/watch") ||
		lowered.includes("youtu.be/") ||
		lowered.includes("youtube.com/embed/") ||
		lowered.includes("youtube.com/shorts/")
	) {
		return "youtube";
	}

	if (lowered.includes("vimeo.com/")) {
		return "vimeo";
	}

	return "direct";
}

/**
 * Extract a YouTube video ID from a URL.
 * Returns undefined if the URL is not a recognized YouTube format.
 */
export function extractYouTubeVideoId(url: string): string | undefined {
	// Standard watch URL: https://www.youtube.com/watch?v=VIDEO_ID
	const watchMatch = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
	if (watchMatch !== null) {
		return watchMatch[1];
	}

	// Short URL: https://youtu.be/VIDEO_ID
	const shortMatch = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
	if (shortMatch !== null) {
		return shortMatch[1];
	}

	// Embed URL: https://www.youtube.com/embed/VIDEO_ID
	const embedMatch = url.match(/youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/);
	if (embedMatch !== null) {
		return embedMatch[1];
	}

	// Shorts URL: https://www.youtube.com/shorts/VIDEO_ID
	const shortsMatch = url.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/);
	if (shortsMatch !== null) {
		return shortsMatch[1];
	}

	return undefined;
}

/**
 * Build a source URL that opens at the scene start when the platform supports it.
 */
export function buildTimestampUrl(
	videoUrl: string,
	startSec: number,
	sourcePlatform: string,
): string {
	const seconds = Math.max(0, Math.floor(startSec));

	if (sourcePlatform === "youtube") {
		try {
			const parsed = new URL(videoUrl);
			parsed.searchParams.set("t", `${seconds}s`);
			return parsed.toString();
		} catch {
			const joiner = videoUrl.includes("?") ? "&" : "?";
			return `${videoUrl}${joiner}t=${seconds}s`;
		}
	}

	const baseUrl = videoUrl.split("#")[0] ?? videoUrl;
	return `${baseUrl}#t=${seconds}`;
}

/**
 * Resolve hosted video pages to direct media URLs where required by downstream APIs.
 * TwelveLabs Embed v2 accepts direct media URLs, so YouTube watch pages are resolved
 * with yt-dlp before scene embedding.
 */
export async function resolveVideoMediaUrls(
	videoUrl: string,
	sourcePlatform: string,
	runYtDlp: (url: string) => YtDlpMediaResult = runYtDlpDownloadMedia,
): Promise<Result<ResolvedVideoMediaUrls, { code: string; message: string }>> {
	if (sourcePlatform !== "youtube") {
		return ok({ videoUrl, audioUrl: videoUrl, resolved: false });
	}

	const result = runYtDlp(videoUrl);
	if (result.exitCode !== 0) {
		return err({
			code: "VIDEO_SOURCE_RESOLUTION_ERROR",
			message: `Failed to resolve YouTube media URL with yt-dlp: ${result.stderr.trim() || "unknown error"}`,
		});
	}

	const urls = result.stdout
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
	const videoFilePath =
		result.videoFilePath ?? urls.find((line) => line.startsWith("/") && existsSync(line));

	if (videoFilePath === undefined) {
		return err({
			code: "VIDEO_SOURCE_RESOLUTION_ERROR",
			message: "yt-dlp did not produce a local media file for the YouTube video.",
		});
	}

	const audioFilePath = result.audioFilePath ?? videoFilePath;
	const directUrls = urls.filter(
		(line) => line.startsWith("http://") || line.startsWith("https://"),
	);

	return ok({
		videoUrl: directUrls[0] ?? videoUrl,
		audioUrl: directUrls[1] ?? directUrls[0] ?? videoUrl,
		videoFilePath,
		audioFilePath,
		...(result.cleanupPaths !== undefined && { cleanupPaths: result.cleanupPaths }),
		resolved: true,
	});
}

function runYtDlpDownloadMedia(videoUrl: string): YtDlpMediaResult {
	const binary = process.env["YTDLP_BINARY"] ?? "yt-dlp";
	const tempDir = mkdtempSync(join(tmpdir(), "msb-video-"));
	const cmd = [
		binary,
		"--no-playlist",
		"--no-warnings",
		"--quiet",
		"--no-progress",
		"--merge-output-format",
		"mp4",
		"--format",
		"b[height<=720][ext=mp4]/bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720]/b",
		"--paths",
		tempDir,
		"--output",
		"video.%(ext)s",
		"--print",
		"after_move:filepath",
	];
	const cookiesFile = prepareYtDlpCookiesFile(tempDir);
	if (cookiesFile !== undefined && cookiesFile.length > 0) {
		cmd.push("--cookies", cookiesFile);
	}
	const cookiesFromBrowser = process.env["YTDLP_COOKIES_FROM_BROWSER"]?.trim();
	if (cookiesFromBrowser !== undefined && cookiesFromBrowser.length > 0) {
		cmd.push("--cookies-from-browser", cookiesFromBrowser);
	}
	const extractorArgs = process.env["YTDLP_EXTRACTOR_ARGS"]?.trim();
	if (extractorArgs !== undefined && extractorArgs.length > 0) {
		cmd.push("--extractor-args", extractorArgs);
	}
	cmd.push(videoUrl);

	const proc = Bun.spawnSync({
		cmd,
		stdout: "pipe",
		stderr: "pipe",
	});

	const decoder = new TextDecoder();
	const stdout = decoder.decode(proc.stdout);
	const stderr = decoder.decode(proc.stderr);
	const videoFilePath = findDownloadedMediaFile(tempDir, stdout);
	if (proc.exitCode !== 0) {
		rmSync(tempDir, { recursive: true, force: true });
	}

	return {
		exitCode: proc.exitCode,
		stdout,
		stderr,
		...(videoFilePath !== undefined && { videoFilePath, audioFilePath: videoFilePath }),
		cleanupPaths: [tempDir],
	};
}

function prepareYtDlpCookiesFile(tempDir: string): string | undefined {
	const configured = process.env["YTDLP_COOKIES_FILE"]?.trim();
	const source =
		configured !== undefined && configured.length > 0
			? configured
			: existsSync(DEFAULT_YTDLP_COOKIES_FILE)
				? DEFAULT_YTDLP_COOKIES_FILE
				: undefined;
	if (source === undefined || source.length === 0) return undefined;
	if (!existsSync(source)) return source;

	const runtimeCookiesFile = join(tempDir, "youtube-cookies.txt");
	try {
		copyFileSync(source, runtimeCookiesFile);
		chmodSync(runtimeCookiesFile, 0o600);
		return runtimeCookiesFile;
	} catch {
		return source;
	}
}

function findDownloadedMediaFile(tempDir: string, stdout: string): string | undefined {
	const printedPath = stdout
		.split(/\r?\n/)
		.map((line) => line.trim())
		.find((line) => line.startsWith("/") && existsSync(line));
	if (printedPath !== undefined) {
		return printedPath;
	}

	const files = readdirSync(tempDir)
		.map((name) => join(tempDir, name))
		.filter((path) => existsSync(path) && statSync(path).isFile())
		.sort((a, b) => statSync(b).size - statSync(a).size);
	return files[0];
}

async function prepareVideoKeyframeSource(
	mediaUrls: ResolvedVideoMediaUrls,
): Promise<
	Result<
		{ readonly source: string; readonly cleanupPath?: string },
		{ code: string; message: string }
	>
> {
	if (mediaUrls.videoFilePath !== undefined) {
		return ok({ source: mediaUrls.videoFilePath });
	}

	if (!isHttpUrl(mediaUrls.videoUrl)) {
		return ok({ source: mediaUrls.videoUrl });
	}

	return downloadRemoteVideoForKeyframes(mediaUrls.videoUrl);
}

async function downloadRemoteVideoForKeyframes(
	videoUrl: string,
): Promise<
	Result<
		{ readonly source: string; readonly cleanupPath: string },
		{ code: string; message: string }
	>
> {
	const tempDir = mkdtempSync(join(tmpdir(), "msb-video-keyframes-"));
	try {
		const response = await fetch(videoUrl);
		if (!response.ok || response.body === null) {
			rmSync(tempDir, { recursive: true, force: true });
			return err({
				code: "VIDEO_KEYFRAME_ERROR",
				message: `Failed to download video for keyframes: HTTP ${response.status}`,
			});
		}

		const filePath = join(tempDir, `source${extensionForVideoDownload(videoUrl, response)}`);
		await Bun.write(filePath, new Uint8Array(await response.arrayBuffer()));
		return ok({ source: filePath, cleanupPath: tempDir });
	} catch (cause) {
		rmSync(tempDir, { recursive: true, force: true });
		return err({
			code: "VIDEO_KEYFRAME_ERROR",
			message: cause instanceof Error ? cause.message : String(cause),
		});
	}
}

async function extractVideoKeyframeWithFfmpeg(
	input: VideoKeyframeExtractionInput,
): Promise<Result<VideoKeyframeExtractionResult, { code: string; message: string }>> {
	const tempDir = mkdtempSync(join(tmpdir(), "msb-keyframe-"));
	const outputPath = join(tempDir, `scene-${input.sceneIndex}.jpg`);
	try {
		const proc = Bun.spawnSync({
			cmd: [
				process.env["FFMPEG_BINARY"] ?? "ffmpeg",
				"-hide_banner",
				"-loglevel",
				"error",
				"-y",
				"-ss",
				formatFfmpegTimestamp(input.timestampSec),
				"-i",
				input.source,
				"-frames:v",
				"1",
				"-q:v",
				"4",
				outputPath,
			],
			stdout: "pipe",
			stderr: "pipe",
		});

		if (proc.exitCode !== 0 || !existsSync(outputPath)) {
			const stderr = new TextDecoder().decode(proc.stderr).trim();
			return err({
				code: "VIDEO_KEYFRAME_ERROR",
				message: stderr.length > 0 ? stderr : `ffmpeg exited with code ${proc.exitCode}`,
			});
		}

		return ok({
			bytes: new Uint8Array(readFileSync(outputPath)),
			contentType: VIDEO_KEYFRAME_CONTENT_TYPE,
		});
	} catch (cause) {
		return err({
			code: "VIDEO_KEYFRAME_ERROR",
			message: cause instanceof Error ? cause.message : String(cause),
		});
	} finally {
		rmSync(tempDir, { recursive: true, force: true });
	}
}

function formatFfmpegTimestamp(seconds: number): string {
	return Math.max(0, seconds).toFixed(3);
}

function isHttpUrl(value: string): boolean {
	return value.startsWith("http://") || value.startsWith("https://");
}

function extensionForVideoDownload(videoUrl: string, response: Response): string {
	try {
		const ext = extname(new URL(videoUrl).pathname).toLowerCase();
		if (ext.length > 0) return ext;
	} catch {
		// Fall through to content-type based extension.
	}

	const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
	if (contentType.includes("webm")) return ".webm";
	if (contentType.includes("quicktime") || contentType.includes("mov")) return ".mov";
	return ".mp4";
}

// =============================================================================
// Inngest Function
// =============================================================================

/**
 * Process video handler
 *
 * Triggered by pkm/video.process_requested events.
 * Runs local scene-frame embedding + Deepgram transcription pipeline.
 */
function createProcessVideoHandler() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "process-video",
				name: "Process Video Document",
				retries: 2,
				triggers: { event: "pkm/video.process_requested" },
			},
			async ({ event, step }) => {
				const {
					documentId,
					videoUrl,
					sourcePlatform,
					language,
					metadata,
					readerFinalTag,
					sceneOnly,
					keyframesOnly,
					keyframeImagesOnly,
					originalSourceUrl,
				} = event.data;

				const videoResult = await step.run("run-video-pipeline", async () => {
					const deps = getWorkerDeps();

					const result = await executeVideoProcessWithDeps(
						{
							documentId,
							videoUrl,
							...(sourcePlatform != null && { sourcePlatform }),
							...(language != null && { language }),
							force: event.data["force"] ?? false,
							sceneOnly: sceneOnly === true,
							keyframesOnly: keyframesOnly === true,
							keyframeImagesOnly: keyframeImagesOnly === true,
							...(originalSourceUrl != null && { originalSourceUrl }),
							correlationId: metadata.correlationId,
						},
						{
							videoClient: deps.videoClient,
							transcriptionClient: deps.deepgramClient,
							embeddingClient: deps.voyageEmbeddingClient,
							keyframeImageEmbeddingClient: deps.voyageMultimodalEmbeddingClient,
							parallelKeyframeImageEmbeddingClient: deps.cohereEmbeddingClient,
							vectorStore: {
								upsertNamedVectors: (points) => deps.qdrantClient.upsertNamedVectors(points),
								updateNamedVectors: (points) => deps.qdrantClient.updateNamedVectors(points),
								getMany: (ids, withVectors) => deps.qdrantClient.getMany(ids, withVectors),
								setPayload: (ids, payload) => deps.qdrantClient.setPayload(ids, payload),
								deleteMany: (ids) => deps.qdrantClient.deleteMany(ids),
							},
							documentRepo: {
								async findById(docId) {
									const r = await deps.documentRepo.findById(docId);
									if (!r.ok) return err({ code: r.error.code as string, message: r.error.message });
									return ok(r.value);
								},
								async updateModalityMetadata(docId, mod, meta, transcript) {
									const r = await deps.documentRepo.updateModalityMetadata(
										docId,
										mod,
										meta as unknown as Record<string, unknown>,
										transcript,
									);
									if (!r.ok) return err({ code: r.error.code as string, message: r.error.message });
									return ok(undefined);
								},
							},
							sourceAssetRepo: deps.sourceAssetRepo,
							assetStorage: deps.assetStorage,
							...(deps.llmClient !== undefined && {
								transcriptNormalizer: createLlmTranscriptChunkNormalizer(
									deps.llmClient,
									deps.aiModelSettingsRepo,
								),
							}),
							...(deps.tokenCounter !== undefined && { tokenCounter: deps.tokenCounter }),
						},
					);

					if (isErr(result)) {
						throw new Error(`Video processing failed: ${result.error.message}`);
					}

					return result.value;
				});

				if (videoResult.transcriptProcessed) {
					await step.run("emit-completion", async () => {
						await inngest.send({
							name: "pkm/video.process_completed",
							data: {
								documentId,
								durationSec: videoResult.durationSec,
								sceneCount: videoResult.sceneCount,
								audioChunkCount: videoResult.audioChunkCount,
								hasSubtitles: videoResult.hasSubtitles,
								sourcePlatform: videoResult.sourcePlatform,
								language: videoResult.language,
								sceneEmbeddingStatus: videoResult.sceneEmbeddingStatus,
								...(videoResult.sceneEmbeddingError !== undefined && {
									sceneEmbeddingError: videoResult.sceneEmbeddingError,
								}),
								...(readerFinalTag !== undefined && { readerFinalTag }),
								metadata: createEventMetadata("worker", metadata.correlationId),
							},
						});
					});
				}

				return {
					documentId,
					status: "completed",
					mode:
						keyframeImagesOnly === true
							? "keyframe-images-only"
							: keyframesOnly === true
								? "keyframes-only"
								: sceneOnly === true
									? "scene-only"
									: "full",
					sourcePlatform: videoResult.sourcePlatform,
					language: videoResult.language,
					sceneCount: videoResult.sceneCount,
					audioChunkCount: videoResult.audioChunkCount,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const processVideoHandler = createProcessVideoHandler();

// =============================================================================
// Testable Function with Dependency Injection
// =============================================================================

/**
 * Execute video processing with injected dependencies.
 *
 * This is the real implementation that performs the full pipeline:
 * Voyage scene frames -> Deepgram transcribe -> chunk -> text embed -> store.
 */
export async function executeVideoProcessWithDeps(
	data: {
		documentId: string;
		videoUrl: string;
		sourcePlatform?: string;
		language?: string;
		force?: boolean;
		sceneOnly?: boolean;
		keyframesOnly?: boolean;
		keyframeImagesOnly?: boolean;
		originalSourceUrl?: string;
		correlationId: string;
	},
	deps: VideoProcessDeps,
): Promise<Result<VideoProcessResult, { code: string; message: string }>> {
	const startTime = Date.now();
	const { documentId, videoUrl, language } = data;
	const sceneOnly = data.sceneOnly === true;
	const sourcePlatform = data.sourcePlatform ?? detectVideoPlatform(videoUrl);
	const canonicalSourceUrl = data.originalSourceUrl ?? videoUrl;
	const canonicalSourcePlatform =
		data.originalSourceUrl !== undefined
			? detectVideoPlatform(data.originalSourceUrl)
			: sourcePlatform;

	const existingTranscriptResult = await findExistingReaderTranscript(
		documentId,
		canonicalSourcePlatform,
		deps.documentRepo,
	);
	if (isErr(existingTranscriptResult)) {
		return err(existingTranscriptResult.error);
	}

	const existingTranscript = existingTranscriptResult.value;
	if (data.keyframeImagesOnly === true) {
		return executeVideoKeyframeImageOnlyProcess({
			startTime,
			documentId,
			videoUrl,
			...(language !== undefined && { language }),
			sourcePlatform,
			canonicalSourceUrl,
			canonicalSourcePlatform,
			...(existingTranscript !== undefined && { existingTranscript }),
			deps,
		});
	}

	if (data.keyframesOnly === true) {
		return executeVideoKeyframeOnlyProcess({
			startTime,
			documentId,
			videoUrl,
			...(language !== undefined && { language }),
			sourcePlatform,
			canonicalSourceUrl,
			canonicalSourcePlatform,
			...(existingTranscript !== undefined && { existingTranscript }),
			deps,
		});
	}

	return executeVideoSceneAndTranscriptProcess({
		startTime,
		documentId,
		videoUrl,
		...(language !== undefined && { language }),
		sourcePlatform,
		canonicalSourceUrl,
		canonicalSourcePlatform,
		sceneOnly,
		...(existingTranscript !== undefined && { existingTranscript }),
		deps,
	});
}

async function executeVideoKeyframeImageOnlyProcess(input: {
	readonly startTime: number;
	readonly documentId: string;
	readonly videoUrl: string;
	readonly language?: string;
	readonly sourcePlatform: string;
	readonly canonicalSourceUrl: string;
	readonly canonicalSourcePlatform: string;
	readonly existingTranscript?: string;
	readonly deps: VideoProcessDeps;
}): Promise<Result<VideoProcessResult, { code: string; message: string }>> {
	const scene = await runVideoKeyframeImageEmbeddingBackfillStage({
		documentId: input.documentId,
		deps: input.deps,
	});
	if (isErr(scene)) return err(scene.error);

	return finalizeSceneOnlyVideoProcess({
		startTime: input.startTime,
		documentId: input.documentId,
		hasSubtitles: input.existingTranscript !== undefined,
		canonicalSourceUrl: input.canonicalSourceUrl,
		canonicalSourcePlatform: input.canonicalSourcePlatform,
		...(input.language !== undefined && { language: input.language }),
		scene: scene.value,
		deps: input.deps,
	});
}

async function executeVideoKeyframeOnlyProcess(input: {
	readonly startTime: number;
	readonly documentId: string;
	readonly videoUrl: string;
	readonly language?: string;
	readonly sourcePlatform: string;
	readonly canonicalSourceUrl: string;
	readonly canonicalSourcePlatform: string;
	readonly existingTranscript?: string;
	readonly deps: VideoProcessDeps;
}): Promise<Result<VideoProcessResult, { code: string; message: string }>> {
	const scene = await runVideoKeyframeBackfillStage({
		documentId: input.documentId,
		videoUrl: input.videoUrl,
		sourcePlatform: input.sourcePlatform,
		canonicalSourceUrl: input.canonicalSourceUrl,
		canonicalSourcePlatform: input.canonicalSourcePlatform,
		deps: input.deps,
	});
	if (isErr(scene)) return err(scene.error);

	return finalizeSceneOnlyVideoProcess({
		startTime: input.startTime,
		documentId: input.documentId,
		hasSubtitles: input.existingTranscript !== undefined,
		canonicalSourceUrl: input.canonicalSourceUrl,
		canonicalSourcePlatform: input.canonicalSourcePlatform,
		...(input.language !== undefined && { language: input.language }),
		scene: scene.value,
		deps: input.deps,
	});
}

async function executeVideoSceneAndTranscriptProcess(input: {
	readonly startTime: number;
	readonly documentId: string;
	readonly videoUrl: string;
	readonly language?: string;
	readonly sourcePlatform: string;
	readonly canonicalSourceUrl: string;
	readonly canonicalSourcePlatform: string;
	readonly sceneOnly: boolean;
	readonly existingTranscript?: string;
	readonly deps: VideoProcessDeps;
}): Promise<Result<VideoProcessResult, { code: string; message: string }>> {
	let mediaUrls: ResolvedVideoMediaUrls | undefined;
	try {
		const sceneResult = await runVideoSceneEmbeddingStage({
			documentId: input.documentId,
			videoUrl: input.videoUrl,
			sourcePlatform: input.sourcePlatform,
			canonicalSourceUrl: input.canonicalSourceUrl,
			canonicalSourcePlatform: input.canonicalSourcePlatform,
			canContinueWithoutMedia: input.existingTranscript !== undefined,
			sceneOnly: input.sceneOnly,
			deps: input.deps,
		});
		if (isErr(sceneResult)) return err(sceneResult.error);

		const scene = sceneResult.value;
		mediaUrls = scene.mediaUrls;

		if (input.sceneOnly) {
			return finalizeSceneOnlyVideoProcess({
				startTime: input.startTime,
				documentId: input.documentId,
				hasSubtitles: input.existingTranscript !== undefined,
				canonicalSourceUrl: input.canonicalSourceUrl,
				canonicalSourcePlatform: input.canonicalSourcePlatform,
				...(input.language !== undefined && { language: input.language }),
				scene,
				deps: input.deps,
			});
		}

		const transcriptResult = await runVideoTranscriptStage({
			documentId: input.documentId,
			...(input.language !== undefined && { language: input.language }),
			...(input.existingTranscript !== undefined && {
				existingTranscript: input.existingTranscript,
			}),
			...(mediaUrls !== undefined && { mediaUrls }),
			deps: input.deps,
		});
		if (isErr(transcriptResult)) return err(transcriptResult.error);
		const transcript = transcriptResult.value;

		const updateResult = await updateFullVideoMetadata(
			input.documentId,
			{
				canonicalSourceUrl: input.canonicalSourceUrl,
				canonicalSourcePlatform: input.canonicalSourcePlatform,
				scene,
				transcript,
			},
			input.deps.documentRepo,
		);
		if (isErr(updateResult)) return err(updateResult.error);

		return ok({
			documentId: input.documentId,
			durationSec: scene.durationSec,
			sceneCount: scene.sceneCount,
			audioChunkCount: transcript.audioChunkCount,
			hasSubtitles: transcript.hasSubtitles,
			sourcePlatform: input.canonicalSourcePlatform,
			language: transcript.language,
			videoModel: input.deps.videoClient.getModel(),
			transcriptionModel: input.deps.transcriptionClient.getModel(),
			sceneEmbeddingStatus: scene.status,
			...(scene.error !== undefined && { sceneEmbeddingError: scene.error }),
			transcriptProcessed: true,
			totalEmbeddingTokens: transcript.totalEmbeddingTokens,
			durationMs: Date.now() - input.startTime,
		});
	} finally {
		if (mediaUrls !== undefined) cleanupResolvedVideoMedia(mediaUrls);
	}
}

interface VideoSceneEmbeddingStageResult {
	readonly mediaUrls?: ResolvedVideoMediaUrls;
	readonly status: VideoSceneEmbeddingStatus;
	readonly error?: string;
	readonly sceneCount: number;
	readonly durationSec: number;
}

interface VideoTranscriptStageResult {
	readonly text: string;
	readonly language: string;
	readonly hasSubtitles: boolean;
	readonly audioChunkCount: number;
	readonly totalEmbeddingTokens: number;
	readonly normalizationMetadata: NonNullable<VideoMeta["transcriptNormalization"]>;
}

async function finalizeSceneOnlyVideoProcess(input: {
	readonly startTime: number;
	readonly documentId: string;
	readonly hasSubtitles: boolean;
	readonly canonicalSourceUrl: string;
	readonly canonicalSourcePlatform: string;
	readonly language?: string;
	readonly scene: VideoSceneEmbeddingStageResult;
	readonly deps: VideoProcessDeps;
}): Promise<Result<VideoProcessResult, { code: string; message: string }>> {
	const updateResult = await updateVideoSceneOnlyMetadata({
		documentId: input.documentId,
		durationSec: input.scene.durationSec,
		sceneCount: input.scene.sceneCount,
		hasSubtitles: input.hasSubtitles,
		canonicalSourceUrl: input.canonicalSourceUrl,
		canonicalSourcePlatform: input.canonicalSourcePlatform,
		sceneEmbeddingStatus: input.scene.status,
		...(input.scene.error !== undefined && { sceneEmbeddingError: input.scene.error }),
		deps: input.deps,
	});
	if (isErr(updateResult)) return err(updateResult.error);

	return ok({
		documentId: input.documentId,
		durationSec: input.scene.durationSec,
		sceneCount: input.scene.sceneCount,
		audioChunkCount: 0,
		hasSubtitles: input.hasSubtitles,
		sourcePlatform: input.canonicalSourcePlatform,
		language: input.language ?? "en",
		videoModel: input.deps.videoClient.getModel(),
		transcriptionModel: "not_run",
		sceneEmbeddingStatus: input.scene.status,
		...(input.scene.error !== undefined && { sceneEmbeddingError: input.scene.error }),
		transcriptProcessed: false,
		totalEmbeddingTokens: 0,
		durationMs: Date.now() - input.startTime,
	});
}

async function updateFullVideoMetadata(
	documentId: string,
	input: {
		readonly canonicalSourceUrl: string;
		readonly canonicalSourcePlatform: string;
		readonly scene: VideoSceneEmbeddingStageResult;
		readonly transcript: VideoTranscriptStageResult;
	},
	documentRepo: VideoProcessDeps["documentRepo"],
): Promise<Result<void, { code: string; message: string }>> {
	const videoMeta: VideoMeta = {
		modality: "video",
		durationSec: input.scene.durationSec,
		sceneCount: input.scene.sceneCount,
		hasSubtitles: input.transcript.hasSubtitles,
		sourcePlatform: input.canonicalSourcePlatform,
		sourceUrl: input.canonicalSourceUrl,
		sceneEmbeddingStatus: input.scene.status,
		...(input.scene.error !== undefined && { sceneEmbeddingError: input.scene.error }),
		sceneEmbeddingUpdatedAt: new Date().toISOString(),
		transcriptNormalization: input.transcript.normalizationMetadata,
	};

	const updateResult = await documentRepo.updateModalityMetadata(
		documentId,
		"video",
		videoMeta,
		input.transcript.text,
	);
	if (isErr(updateResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to update document metadata for ${documentId}: ${updateResult.error.message}`,
		});
	}

	return ok(undefined);
}

async function runVideoSceneEmbeddingStage(input: {
	readonly documentId: string;
	readonly videoUrl: string;
	readonly sourcePlatform: string;
	readonly canonicalSourceUrl: string;
	readonly canonicalSourcePlatform: string;
	readonly canContinueWithoutMedia: boolean;
	readonly sceneOnly: boolean;
	readonly deps: VideoProcessDeps;
}): Promise<Result<VideoSceneEmbeddingStageResult, { code: string; message: string }>> {
	const mediaUrlResult =
		input.deps.videoMediaResolver !== undefined
			? await input.deps.videoMediaResolver.resolve(input.videoUrl, input.sourcePlatform)
			: await resolveVideoMediaUrls(input.videoUrl, input.sourcePlatform);

	if (isErr(mediaUrlResult)) {
		return handleSceneMediaResolutionError(input, mediaUrlResult.error);
	}

	const mediaUrls = mediaUrlResult.value;
	const videoResult = await embedResolvedVideo(mediaUrls, input.deps.videoClient);
	if (isErr(videoResult)) {
		const message = `Video scene embedding failed for ${input.documentId}: ${videoResult.error.message}`;
		if (input.sceneOnly) return err({ code: "VIDEO_UNDERSTANDING_ERROR", message });
		return ok(deferredSceneResult(mediaUrls, "deferred_provider_error", message));
	}

	const videoEmbedding = videoResult.value;
	const visualSegments = videoEmbedding.segments.filter(
		(segment: VideoEmbeddingSegment) => segment.embeddingType === "visual",
	);
	const storeSceneResult = await storeVideoSceneEmbeddings({
		documentId: input.documentId,
		canonicalSourceUrl: input.canonicalSourceUrl,
		canonicalSourcePlatform: input.canonicalSourcePlatform,
		mediaUrls,
		videoEmbedding,
		visualSegments,
		deps: input.deps,
	});
	if (isErr(storeSceneResult)) {
		if (input.sceneOnly) return err(storeSceneResult.error);
		return ok(
			deferredSceneResult(mediaUrls, "deferred_storage_error", storeSceneResult.error.message),
		);
	}

	return ok({
		mediaUrls,
		status: "completed",
		sceneCount: visualSegments.length,
		durationSec: videoEmbedding.durationSec,
	});
}

async function runVideoKeyframeBackfillStage(input: {
	readonly documentId: string;
	readonly videoUrl: string;
	readonly sourcePlatform: string;
	readonly canonicalSourceUrl: string;
	readonly canonicalSourcePlatform: string;
	readonly deps: VideoProcessDeps;
}): Promise<Result<VideoSceneEmbeddingStageResult, { code: string; message: string }>> {
	if (
		input.deps.sourceAssetRepo === undefined ||
		input.deps.sourceAssetRepo.findVideoScenesByDocumentId === undefined ||
		input.deps.assetStorage === undefined
	) {
		return err({
			code: "VIDEO_KEYFRAME_ERROR",
			message: "Video keyframe backfill requires source asset repository and asset storage.",
		});
	}

	const mediaUrlResult =
		input.deps.videoMediaResolver !== undefined
			? await input.deps.videoMediaResolver.resolve(input.videoUrl, input.sourcePlatform)
			: await resolveVideoMediaUrls(input.videoUrl, input.sourcePlatform);
	if (isErr(mediaUrlResult)) {
		return handleSceneMediaResolutionError(
			{
				documentId: input.documentId,
				canContinueWithoutMedia: false,
				sceneOnly: true,
			},
			mediaUrlResult.error,
		);
	}

	const mediaUrls = mediaUrlResult.value;
	try {
		const scenesResult = await input.deps.sourceAssetRepo.findVideoScenesByDocumentId(
			input.documentId,
		);
		if (isErr(scenesResult)) {
			return err({
				code: "INGEST_DB_ERROR",
				message: `Failed to load video scenes for keyframe backfill: ${scenesResult.error.message}`,
			});
		}

		const scenes = [...scenesResult.value].sort((a, b) => a.sceneIndex - b.sceneIndex);
		const durationSec = getSceneDurationSec(scenes);
		const missingScenes = scenes.filter((scene) => scene.thumbnailAssetId == null);
		if (missingScenes.length === 0) {
			return ok({
				status: "completed",
				sceneCount: scenes.length,
				durationSec,
			});
		}

		const keyframesBySceneIndex = await extractAndPersistSceneKeyframes({
			documentId: input.documentId,
			canonicalSourceUrl: input.canonicalSourceUrl,
			canonicalSourcePlatform: input.canonicalSourcePlatform,
			mediaUrls,
			durationSec,
			targets: missingScenes.map((scene) => ({
				sceneIndex: scene.sceneIndex,
				startSec: scene.startSec,
				endSec: scene.endSec,
			})),
			deps: input.deps,
		});
		const keyframeImageEmbeddings = await embedStoredSceneKeyframeImages({
			documentId: input.documentId,
			keyframesBySceneIndex,
			deps: input.deps,
		});

		const vectorUpdateResult = await updateStoredVideoSceneImageVectors({
			documentId: input.documentId,
			scenes: missingScenes,
			embeddingsBySceneIndex: keyframeImageEmbeddings.embeddingsBySceneIndex,
			cohereEmbeddingsBySceneIndex: keyframeImageEmbeddings.cohereEmbeddingsBySceneIndex,
			deps: input.deps,
		});
		if (isErr(vectorUpdateResult)) return err(vectorUpdateResult.error);

		const updatedScenes = missingScenes.map((scene) => {
			const keyframe = keyframesBySceneIndex.get(scene.sceneIndex);
			const keyframeImageEmbeddingMetadata = keyframeImageEmbeddings.metadataBySceneIndex.get(
				scene.sceneIndex,
			);
			return {
				id: scene.id,
				documentId: scene.documentId,
				sceneIndex: scene.sceneIndex,
				sourceUrl: scene.sourceUrl,
				sourcePlatform: scene.sourcePlatform,
				startSec: scene.startSec,
				endSec: scene.endSec,
				embeddingType: scene.embeddingType,
				embeddingModel: scene.embeddingModel,
				...(keyframe?.assetId !== undefined && { thumbnailAssetId: keyframe.assetId }),
				metadata: mergeSceneKeyframeMetadata(
					scene.metadata,
					keyframe,
					keyframeImageEmbeddingMetadata,
				),
			} satisfies NewVideoScene;
		});

		const saveResult = await input.deps.sourceAssetRepo.upsertVideoScenes(updatedScenes);
		if (isErr(saveResult)) {
			return err({
				code: "INGEST_DB_ERROR",
				message: `Failed to persist video keyframe backfill: ${saveResult.error.message}`,
			});
		}

		return ok({
			status: "completed",
			sceneCount: scenes.length,
			durationSec,
		});
	} finally {
		cleanupResolvedVideoMedia(mediaUrls);
	}
}

async function runVideoKeyframeImageEmbeddingBackfillStage(input: {
	readonly documentId: string;
	readonly deps: VideoProcessDeps;
}): Promise<Result<VideoSceneEmbeddingStageResult, { code: string; message: string }>> {
	if (
		input.deps.sourceAssetRepo === undefined ||
		input.deps.sourceAssetRepo.findVideoScenesByDocumentId === undefined ||
		input.deps.sourceAssetRepo.findAssetsByDocumentId === undefined ||
		input.deps.assetStorage === undefined
	) {
		return err({
			code: "VIDEO_KEYFRAME_ERROR",
			message:
				"Video keyframe image embedding backfill requires source asset repository and asset storage.",
		});
	}

	const scenesResult = await input.deps.sourceAssetRepo.findVideoScenesByDocumentId(
		input.documentId,
	);
	if (isErr(scenesResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to load video scenes for keyframe image embedding backfill: ${scenesResult.error.message}`,
		});
	}
	const scenes = [...scenesResult.value].sort((a, b) => a.sceneIndex - b.sceneIndex);
	const durationSec = getSceneDurationSec(scenes);
	const scenesWithKeyframes = scenes.filter(
		(scene): scene is VideoScene & { readonly thumbnailAssetId: string } =>
			scene.thumbnailAssetId !== null,
	);
	if (scenesWithKeyframes.length === 0) {
		return ok({ status: "completed", sceneCount: scenes.length, durationSec });
	}

	const assetsResult = await input.deps.sourceAssetRepo.findAssetsByDocumentId(input.documentId);
	if (isErr(assetsResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to load keyframe assets for image embedding backfill: ${assetsResult.error.message}`,
		});
	}
	const assetsById = new Map(assetsResult.value.map((asset) => [asset.id, asset]));
	const keyframesBySceneIndex = await readStoredSceneKeyframes({
		scenes: scenesWithKeyframes,
		assetsById,
		assetStorage: input.deps.assetStorage,
	});
	const keyframeImageEmbeddings = await embedStoredSceneKeyframeImages({
		documentId: input.documentId,
		keyframesBySceneIndex,
		deps: input.deps,
	});
	const vectorUpdateResult = await restoreOrUpdateStoredVideoSceneVectors({
		documentId: input.documentId,
		scenes: scenesWithKeyframes,
		embeddingsBySceneIndex: keyframeImageEmbeddings.embeddingsBySceneIndex,
		cohereEmbeddingsBySceneIndex: keyframeImageEmbeddings.cohereEmbeddingsBySceneIndex,
		keyframesBySceneIndex,
		deps: input.deps,
	});
	if (isErr(vectorUpdateResult)) return err(vectorUpdateResult.error);

	const updatedScenes = scenesWithKeyframes.map((scene) => {
		const keyframe = keyframesBySceneIndex.get(scene.sceneIndex);
		const keyframeImageEmbeddingMetadata = keyframeImageEmbeddings.metadataBySceneIndex.get(
			scene.sceneIndex,
		);
		const sceneRecoveryMetadata = vectorUpdateResult.value.recoveredSceneVectors
			? {
					videoSceneVectorStatus: "recovered",
					videoSceneVectorRecoveredAt: new Date().toISOString(),
				}
			: {};
		return {
			id: scene.id,
			documentId: scene.documentId,
			sceneIndex: scene.sceneIndex,
			sourceUrl: scene.sourceUrl,
			sourcePlatform: scene.sourcePlatform,
			startSec: scene.startSec,
			endSec: scene.endSec,
			embeddingType: scene.embeddingType,
			embeddingModel: scene.embeddingModel,
			thumbnailAssetId: scene.thumbnailAssetId,
			metadata: mergeSceneKeyframeMetadata(scene.metadata, keyframe, {
				...keyframeImageEmbeddingMetadata,
				...sceneRecoveryMetadata,
			}),
		} satisfies NewVideoScene;
	});

	const saveResult = await input.deps.sourceAssetRepo.upsertVideoScenes(updatedScenes);
	if (isErr(saveResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to persist video keyframe image embedding backfill: ${saveResult.error.message}`,
		});
	}

	return ok({
		status: "completed",
		sceneCount: scenes.length,
		durationSec,
	});
}

async function restoreOrUpdateStoredVideoSceneVectors(input: {
	readonly documentId: string;
	readonly scenes: readonly VideoScene[];
	readonly embeddingsBySceneIndex: ReadonlyMap<number, StoredSceneKeyframeImageEmbedding>;
	readonly cohereEmbeddingsBySceneIndex: ReadonlyMap<number, StoredSceneKeyframeImageEmbedding>;
	readonly keyframesBySceneIndex: ReadonlyMap<number, StoredSceneKeyframe>;
	readonly deps: Pick<VideoProcessDeps, "videoClient" | "vectorStore">;
}): Promise<
	Result<{ readonly recoveredSceneVectors: boolean }, { code: string; message: string }>
> {
	const existingResult = await input.deps.vectorStore.getMany(
		input.scenes.map((scene) => scene.id),
		true,
	);
	if (isErr(existingResult)) {
		return err({
			code: "VECTOR_STORE_ERROR",
			message: `Failed to inspect stored video scene vectors for ${input.documentId}: ${existingResult.error.message}`,
		});
	}

	const validScenePointIds = new Set(
		existingResult.value
			.filter(
				(point) =>
					point.payload.pointType === PointType.SceneEmbedding &&
					hasActiveSceneVector(point.vector, input.deps.videoClient),
			)
			.map((point) => point.id),
	);
	const requiresSceneRecovery = input.scenes.some((scene) => !validScenePointIds.has(scene.id));
	if (!requiresSceneRecovery) {
		const updateResult = await updateStoredVideoSceneImageVectors({
			documentId: input.documentId,
			scenes: input.scenes,
			embeddingsBySceneIndex: input.embeddingsBySceneIndex,
			cohereEmbeddingsBySceneIndex: input.cohereEmbeddingsBySceneIndex,
			deps: input.deps,
		});
		if (isErr(updateResult)) return err(updateResult.error);
		return ok({ recoveredSceneVectors: false });
	}

	const embeddingResult =
		input.deps.videoClient.embedSceneFrames !== undefined
			? await recoverVoyageSceneFrames(input)
			: await reloadLegacySceneTask(input);
	if (isErr(embeddingResult)) return embeddingResult;

	const recoveredPointsResult = buildRecoveredVideoScenePoints({
		documentId: input.documentId,
		scenes: input.scenes,
		videoEmbedding: embeddingResult.value,
		vectorName: sceneVectorName(input.deps.videoClient),
		embeddingsBySceneIndex: input.embeddingsBySceneIndex,
		cohereEmbeddingsBySceneIndex: input.cohereEmbeddingsBySceneIndex,
		keyframesBySceneIndex: input.keyframesBySceneIndex,
	});
	if (isErr(recoveredPointsResult)) return err(recoveredPointsResult.error);

	const upsertResult = await persistVideoScenePoints(
		recoveredPointsResult.value,
		input.deps.vectorStore,
		input.deps.videoClient.getVectorName !== undefined,
	);
	if (isErr(upsertResult)) {
		return err({
			code: "VECTOR_STORE_ERROR",
			message: `Failed to restore video scene vectors for ${input.documentId}: ${upsertResult.error.message}`,
		});
	}

	return ok({ recoveredSceneVectors: true });
}

async function recoverVoyageSceneFrames(input: {
	readonly scenes: readonly VideoScene[];
	readonly keyframesBySceneIndex: ReadonlyMap<number, StoredSceneKeyframe>;
	readonly deps: Pick<VideoProcessDeps, "videoClient">;
}): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>> {
	const sequences: import("@my-second-brain/clients").VoyageFrame[][] = [];
	for (const scene of input.scenes) {
		const frame = input.keyframesBySceneIndex.get(scene.sceneIndex);
		if (frame?.imageBase64 === undefined || frame.contentType !== "image/jpeg")
			return err({
				code: "VIDEO_SCENE_RECOVERY_ERROR",
				message: "Stored scene frames are unavailable; rerun scene processing",
			});
		sequences.push([{ base64: frame.imageBase64, mimeType: "image/jpeg", timestampSec: 0 }]);
	}
	const embed = input.deps.videoClient.embedSceneFrames;
	if (embed === undefined)
		return err({ code: "VIDEO_SCENE_RECOVERY_ERROR", message: "Frame recovery is not configured" });
	const result = await embed.call(input.deps.videoClient, sequences);
	if (!result.ok) return result;
	if (result.value.length !== input.scenes.length)
		return err({
			code: "VIDEO_SCENE_RECOVERY_ERROR",
			message: "Incomplete recovered frame embeddings",
		});
	return ok({
		taskId: "voyage-stored-frame-recovery",
		model: input.deps.videoClient.getModel(),
		durationSec: getSceneDurationSec(input.scenes),
		segments: input.scenes.map((scene, index) => ({
			startSec: scene.startSec,
			endSec: scene.endSec,
			embeddingType: "visual",
			vector: result.value[index]?.vector ?? [],
		})),
	});
}

async function reloadLegacySceneTask(input: {
	readonly documentId: string;
	readonly scenes: readonly VideoScene[];
	readonly deps: Pick<VideoProcessDeps, "videoClient">;
}): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>> {
	const taskId = findStoredTwelveLabsTaskId(input.scenes);
	if (taskId === undefined) {
		return err({
			code: "VIDEO_SCENE_RECOVERY_ERROR",
			message: `Cannot recover missing video scene points for ${input.documentId}: no stored TwelveLabs task ID is available.`,
		});
	}

	const embeddingResult = await input.deps.videoClient.getEmbeddingResult(taskId);
	if (isErr(embeddingResult)) {
		return err({
			code: "VIDEO_SCENE_RECOVERY_ERROR",
			message: `Failed to reload TwelveLabs task ${taskId} for ${input.documentId}: ${embeddingResult.error.message}`,
		});
	}

	return embeddingResult;
}

function findStoredTwelveLabsTaskId(scenes: readonly VideoScene[]): string | undefined {
	for (const scene of scenes) {
		const value = scene.metadata["providerTaskId"];
		if (typeof value === "string" && value.length > 0) return value;
	}
	return undefined;
}

function buildRecoveredVideoScenePoints(input: {
	readonly documentId: string;
	readonly scenes: readonly VideoScene[];
	readonly videoEmbedding: VideoEmbeddingResult;
	readonly vectorName?: string;
	readonly embeddingsBySceneIndex: ReadonlyMap<number, StoredSceneKeyframeImageEmbedding>;
	readonly cohereEmbeddingsBySceneIndex: ReadonlyMap<number, StoredSceneKeyframeImageEmbedding>;
	readonly keyframesBySceneIndex: ReadonlyMap<number, StoredSceneKeyframe>;
}): Result<readonly NamedVectorPoint[], { code: string; message: string }> {
	const now = new Date().toISOString();
	const points: NamedVectorPoint[] = [];

	for (const scene of input.scenes) {
		const segment = input.videoEmbedding.segments.find(
			(candidate) =>
				candidate.embeddingType === scene.embeddingType &&
				Math.abs(candidate.startSec - scene.startSec) < 0.01 &&
				Math.abs(candidate.endSec - scene.endSec) < 0.01,
		);
		if (segment === undefined || segment.vector.length === 0) {
			return err({
				code: "VIDEO_SCENE_RECOVERY_ERROR",
				message: `Video embedding ${input.videoEmbedding.taskId} has no matching vector for scene ${scene.sceneIndex} of ${input.documentId}.`,
			});
		}

		const imageEmbedding = input.embeddingsBySceneIndex.get(scene.sceneIndex);
		const keyframe = input.keyframesBySceneIndex.get(scene.sceneIndex);
		const timestampUrl =
			readStringMetadata(scene.metadata, "timestampUrl") ??
			buildTimestampUrl(scene.sourceUrl, scene.startSec, scene.sourcePlatform);
		const vectors: Record<string, readonly number[]> = {
			[input.vectorName ?? legacyVideoVectorName]: segment.vector,
		};
		if (imageEmbedding !== undefined) {
			vectors[IMAGE_DENSE_VECTOR_NAME] = imageEmbedding.vector;
		}
		const cohereImageEmbedding = input.cohereEmbeddingsBySceneIndex.get(scene.sceneIndex);
		if (cohereImageEmbedding !== undefined) {
			vectors[COHERE_IMAGE_DENSE_VECTOR_NAME] = cohereImageEmbedding.vector;
		}

		points.push({
			id: scene.id,
			vectors,
			payload: {
				documentId: input.documentId,
				chunkId: scene.id,
				sceneId: scene.id,
				sceneIndex: scene.sceneIndex,
				sourceUrl: scene.sourceUrl,
				timestampUrl,
				sourcePlatform: scene.sourcePlatform,
				startSec: scene.startSec,
				endSec: scene.endSec,
				embeddingType: scene.embeddingType,
				sceneEmbeddingModel: input.videoEmbedding.model,
				sceneEmbeddingVectorName: input.vectorName ?? legacyVideoVectorName,
				...(input.vectorName === "video_scene_voyage_mm35" && {
					voyageSceneEmbedding: {
						model: input.videoEmbedding.model,
						dimensions: 1024,
						vectorName: input.vectorName,
						representation: "stored_keyframe_v1",
						frameCount: 1,
						embeddedAt: now,
					},
				}),
				pointType: PointType.SceneEmbedding,
				modality: "video",
				...(scene.thumbnailAssetId !== null && {
					keyframeAssetId: scene.thumbnailAssetId,
				}),
				...(keyframe?.storageKey !== undefined && {
					keyframeStorageKey: keyframe.storageKey,
				}),
				...(imageEmbedding !== undefined && {
					keyframeImageEmbeddingModel: imageEmbedding.model,
					keyframeImageEmbeddingDimensions: imageEmbedding.dimensions,
				}),
				providerTaskId: input.videoEmbedding.taskId,
				createdAt: scene.createdAt.toISOString(),
				updatedAt: now,
			},
		});
	}

	return ok(points);
}

function readStringMetadata(metadata: Record<string, unknown>, key: string): string | undefined {
	const value = metadata[key];
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

function handleSceneMediaResolutionError(
	input: {
		readonly documentId: string;
		readonly canContinueWithoutMedia: boolean;
		readonly sceneOnly: boolean;
	},
	errorInfo: { readonly code: string; readonly message: string },
): Result<VideoSceneEmbeddingStageResult, { code: string; message: string }> {
	const message = `Video source resolution failed for ${input.documentId}: ${errorInfo.message}`;
	if (input.sceneOnly || !input.canContinueWithoutMedia) {
		return err({ code: errorInfo.code, message });
	}
	return ok({
		status: "deferred_media_unavailable",
		error: message,
		sceneCount: 0,
		durationSec: 0,
	});
}

async function embedResolvedVideo(
	mediaUrls: ResolvedVideoMediaUrls,
	videoClient: VideoProcessDeps["videoClient"],
): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>> {
	return mediaUrls.videoFilePath !== undefined && videoClient.embedVideoFile !== undefined
		? videoClient.embedVideoFile(mediaUrls.videoFilePath, { embeddingOptions: ["visual"] })
		: videoClient.embedVideoUrl(mediaUrls.videoUrl, { embeddingOptions: ["visual"] });
}

function deferredSceneResult(
	mediaUrls: ResolvedVideoMediaUrls,
	status: Exclude<
		VideoSceneEmbeddingStatus,
		"completed" | "not_requested" | "deferred_media_unavailable"
	>,
	errorMessage: string,
): VideoSceneEmbeddingStageResult {
	return {
		mediaUrls,
		status,
		error: errorMessage,
		sceneCount: 0,
		durationSec: 0,
	};
}

async function runVideoTranscriptStage(input: {
	readonly documentId: string;
	readonly language?: string;
	readonly existingTranscript?: string;
	readonly mediaUrls?: ResolvedVideoMediaUrls;
	readonly deps: VideoProcessDeps;
}): Promise<Result<VideoTranscriptStageResult, { code: string; message: string }>> {
	const selection = await selectVideoTranscript(input);
	if (isErr(selection)) return err(selection.error);

	const normalized = await normalizeTranscriptChunksForEmbedding(
		selection.value.chunks,
		input.deps,
	);
	if (normalized.chunks.length === 0) {
		return ok({
			text: selection.value.text,
			language: selection.value.language,
			hasSubtitles: selection.value.hasSubtitles,
			audioChunkCount: 0,
			totalEmbeddingTokens: 0,
			normalizationMetadata: normalized.metadata,
		});
	}

	const storeResult = await replaceStoredTranscriptChunks(
		normalized.chunks,
		input.documentId,
		input.deps,
	);
	if (isErr(storeResult)) return err(storeResult.error);

	return ok({
		text: selection.value.text,
		language: selection.value.language,
		hasSubtitles: selection.value.hasSubtitles,
		audioChunkCount: normalized.chunks.length,
		totalEmbeddingTokens: storeResult.value.totalEmbeddingTokens,
		normalizationMetadata: normalized.metadata,
	});
}

async function selectVideoTranscript(input: {
	readonly documentId: string;
	readonly language?: string;
	readonly existingTranscript?: string;
	readonly mediaUrls?: ResolvedVideoMediaUrls;
	readonly deps: Pick<VideoProcessDeps, "tokenCounter" | "transcriptionClient">;
}): Promise<
	Result<
		{
			readonly text: string;
			readonly language: string;
			readonly hasSubtitles: boolean;
			readonly chunks: readonly VideoTranscriptChunk[];
		},
		{ code: string; message: string }
	>
> {
	if (input.existingTranscript !== undefined) {
		const chunkResult = await chunkTranscriptTextForVideo(
			input.existingTranscript,
			input.documentId,
			input.deps.tokenCounter,
		);
		if (isErr(chunkResult)) return err(chunkResult.error);
		return ok({
			text: input.existingTranscript,
			language: input.language ?? "en",
			hasSubtitles: true,
			chunks: chunkResult.value,
		});
	}

	if (input.mediaUrls === undefined) {
		return err({
			code: "VIDEO_SOURCE_RESOLUTION_ERROR",
			message: `No resolved media is available for ${input.documentId}; cannot run transcription fallback.`,
		});
	}

	const mediaUrls = input.mediaUrls;
	const transcriptionResult = await transcribeResolvedMedia({
		...(input.language !== undefined && { language: input.language }),
		mediaUrls,
		deps: input.deps,
	});
	if (isErr(transcriptionResult)) {
		return ok({ text: "", language: input.language ?? "en", hasSubtitles: false, chunks: [] });
	}

	return buildTranscriptSelectionFromTranscription({
		documentId: input.documentId,
		transcription: transcriptionResult.value,
		...(input.deps.tokenCounter !== undefined && { tokenCounter: input.deps.tokenCounter }),
	});
}

async function transcribeResolvedMedia(input: {
	readonly language?: string;
	readonly mediaUrls: ResolvedVideoMediaUrls;
	readonly deps: Pick<VideoProcessDeps, "transcriptionClient">;
}): Promise<Result<TranscriptionResult, { code: string; message: string }>> {
	const transcribeOptions: { language?: string; diarize?: boolean } = { diarize: true };
	if (input.language !== undefined) transcribeOptions.language = input.language;
	return input.mediaUrls.audioFilePath !== undefined
		? transcribeLocalMediaFile(
				input.deps.transcriptionClient,
				input.mediaUrls.audioFilePath,
				transcribeOptions,
			)
		: input.deps.transcriptionClient.transcribeUrl(input.mediaUrls.audioUrl, transcribeOptions);
}

async function buildTranscriptSelectionFromTranscription(input: {
	readonly documentId: string;
	readonly transcription: TranscriptionResult;
	readonly tokenCounter?: TokenCounter;
}): Promise<
	Result<
		{
			readonly text: string;
			readonly language: string;
			readonly hasSubtitles: boolean;
			readonly chunks: readonly VideoTranscriptChunk[];
		},
		{ code: string; message: string }
	>
> {
	const { transcription } = input;
	const chunkResult =
		transcription.segments.length > 0
			? await chunkTranscriptForVideo(transcription.segments, input.documentId, input.tokenCounter)
			: await chunkTranscriptTextForVideo(
					transcription.transcript,
					input.documentId,
					input.tokenCounter,
				);
	if (isErr(chunkResult)) return err(chunkResult.error);
	return ok({
		text: transcription.transcript,
		language: transcription.language,
		hasSubtitles: transcription.transcript.trim().length > 0,
		chunks: chunkResult.value,
	});
}

interface StoredSceneKeyframe {
	readonly status: "stored" | "failed";
	readonly timestampSec: number;
	readonly assetId?: string;
	readonly storageKey?: string;
	readonly contentType?: "image/jpeg";
	readonly imageBase64?: string;
	readonly error?: string;
}

interface StoredSceneKeyframeImageEmbedding {
	readonly vector: readonly number[];
	readonly model: string;
	readonly dimensions: number;
}

interface StoredSceneKeyframeImageEmbeddingResult {
	readonly embeddingsBySceneIndex: ReadonlyMap<number, StoredSceneKeyframeImageEmbedding>;
	readonly cohereEmbeddingsBySceneIndex: ReadonlyMap<number, StoredSceneKeyframeImageEmbedding>;
	readonly metadataBySceneIndex: ReadonlyMap<number, Record<string, unknown>>;
}

interface SceneKeyframeTarget {
	readonly sceneIndex: number;
	readonly startSec: number;
	readonly endSec: number;
}

async function extractAndPersistSceneKeyframes(input: {
	readonly documentId: string;
	readonly canonicalSourceUrl: string;
	readonly canonicalSourcePlatform: string;
	readonly mediaUrls: ResolvedVideoMediaUrls;
	readonly durationSec: number;
	readonly targets: readonly SceneKeyframeTarget[];
	readonly deps: VideoProcessDeps;
}): Promise<ReadonlyMap<number, StoredSceneKeyframe>> {
	const result = new Map<number, StoredSceneKeyframe>();
	if (
		input.targets.length === 0 ||
		input.deps.assetStorage === undefined ||
		input.deps.sourceAssetRepo === undefined
	) {
		return result;
	}

	const sourceResult = await prepareVideoKeyframeSource(input.mediaUrls);
	if (isErr(sourceResult)) {
		input.targets.forEach((target) => {
			result.set(target.sceneIndex, {
				status: "failed",
				timestampSec: selectSceneKeyframeTimestamp(target, input.durationSec),
				error: sourceResult.error.message,
			});
		});
		return result;
	}

	try {
		for (const target of input.targets) {
			const stored = await extractAndPersistSceneKeyframe({
				documentId: input.documentId,
				canonicalSourceUrl: input.canonicalSourceUrl,
				canonicalSourcePlatform: input.canonicalSourcePlatform,
				source: sourceResult.value.source,
				durationSec: input.durationSec,
				target,
				deps: input.deps,
			});
			result.set(target.sceneIndex, stored);
		}
	} finally {
		if (sourceResult.value.cleanupPath !== undefined) {
			rmSync(sourceResult.value.cleanupPath, { recursive: true, force: true });
		}
	}

	return result;
}

async function readStoredSceneKeyframes(input: {
	readonly scenes: readonly (VideoScene & { readonly thumbnailAssetId: string })[];
	readonly assetsById: ReadonlyMap<string, SourceAsset>;
	readonly assetStorage: IAssetStorage;
}): Promise<ReadonlyMap<number, StoredSceneKeyframe>> {
	const result = new Map<number, StoredSceneKeyframe>();

	for (const scene of input.scenes) {
		const timestampSec =
			readNumericMetadata(scene.metadata, "keyframeTimestampSec") ?? scene.startSec;
		const asset = input.assetsById.get(scene.thumbnailAssetId);
		if (asset === undefined) {
			result.set(scene.sceneIndex, {
				status: "failed",
				timestampSec,
				assetId: scene.thumbnailAssetId,
				error: `Keyframe asset ${scene.thumbnailAssetId} was not found.`,
			});
			continue;
		}
		if (asset.contentType !== "image/jpeg") {
			result.set(scene.sceneIndex, {
				status: "failed",
				timestampSec,
				assetId: asset.id,
				storageKey: asset.storageKey,
				error: `Unsupported keyframe content type: ${asset.contentType}`,
			});
			continue;
		}

		const loaded = await input.assetStorage.get(asset.storageKey);
		if (isErr(loaded)) {
			result.set(scene.sceneIndex, {
				status: "failed",
				timestampSec,
				assetId: asset.id,
				storageKey: asset.storageKey,
				error: loaded.error.message,
			});
			continue;
		}

		result.set(scene.sceneIndex, {
			status: "stored",
			timestampSec,
			assetId: asset.id,
			storageKey: asset.storageKey,
			contentType: "image/jpeg",
			imageBase64: Buffer.from(loaded.value.bytes).toString("base64"),
		});
	}

	return result;
}

function readNumericMetadata(metadata: Record<string, unknown>, key: string): number | null {
	const value = metadata[key];
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function getSceneDurationSec(scenes: readonly VideoScene[]): number {
	return Math.max(0, ...scenes.map((scene) => scene.endSec));
}

function mergeSceneKeyframeMetadata(
	metadata: Record<string, unknown>,
	keyframe: StoredSceneKeyframe | undefined,
	imageEmbeddingMetadata?: Record<string, unknown>,
): Record<string, unknown> {
	return {
		...metadata,
		...(keyframe !== undefined && {
			keyframeStatus: keyframe.status,
			keyframeTimestampSec: keyframe.timestampSec,
		}),
		...(keyframe?.storageKey !== undefined && { keyframeStorageKey: keyframe.storageKey }),
		...(keyframe?.error !== undefined && { keyframeError: keyframe.error }),
		...(imageEmbeddingMetadata ?? {}),
	};
}

async function embedStoredSceneKeyframeImages(input: {
	readonly documentId: string;
	readonly keyframesBySceneIndex: ReadonlyMap<number, StoredSceneKeyframe>;
	readonly deps: Pick<
		VideoProcessDeps,
		"keyframeImageEmbeddingClient" | "parallelKeyframeImageEmbeddingClient"
	>;
}): Promise<StoredSceneKeyframeImageEmbeddingResult> {
	const embeddingsBySceneIndex = new Map<number, StoredSceneKeyframeImageEmbedding>();
	const cohereEmbeddingsBySceneIndex = new Map<number, StoredSceneKeyframeImageEmbedding>();
	const metadataBySceneIndex = new Map<number, Record<string, unknown>>();
	const candidates = [...input.keyframesBySceneIndex.entries()]
		.filter(
			(
				entry,
			): entry is [
				number,
				StoredSceneKeyframe & {
					readonly contentType: "image/jpeg";
					readonly imageBase64: string;
				},
			] => {
				const [, keyframe] = entry;
				return (
					keyframe.status === "stored" &&
					keyframe.contentType !== undefined &&
					keyframe.imageBase64 !== undefined
				);
			},
		)
		.sort(([a], [b]) => a - b);

	for (let i = 0; i < candidates.length; i += KEYFRAME_IMAGE_EMBEDDING_BATCH_SIZE) {
		const batch = candidates.slice(i, i + KEYFRAME_IMAGE_EMBEDDING_BATCH_SIZE);
		const embedResult = await input.deps.keyframeImageEmbeddingClient.embedImageBatch(
			batch.map(([, keyframe]) => ({
				base64: keyframe.imageBase64,
				mimeType: keyframe.contentType,
			})),
		);
		const cohereEmbedResult =
			input.deps.parallelKeyframeImageEmbeddingClient === undefined
				? undefined
				: await input.deps.parallelKeyframeImageEmbeddingClient.embedImageBatch(
						batch.map(([, keyframe]) => ({
							base64: keyframe.imageBase64,
							mimeType: keyframe.contentType,
						})),
					);

		if (isErr(embedResult)) {
			for (const [sceneIndex] of batch) {
				metadataBySceneIndex.set(sceneIndex, {
					keyframeImageEmbeddingStatus: "failed",
					keyframeImageEmbeddingError: embedResult.error.message,
				});
			}
			continue;
		}

		for (let j = 0; j < batch.length; j++) {
			const item = batch[j];
			if (item === undefined) continue;
			const [sceneIndex] = item;
			const embedding = embedResult.value.embeddings[j];
			if (embedding === undefined) {
				metadataBySceneIndex.set(sceneIndex, {
					keyframeImageEmbeddingStatus: "failed",
					keyframeImageEmbeddingError: "Image embedding provider returned no vector.",
				});
				continue;
			}

			embeddingsBySceneIndex.set(sceneIndex, {
				vector: embedding.vector,
				model: embedding.model,
				dimensions: embedding.dimensions,
			});
			metadataBySceneIndex.set(sceneIndex, {
				keyframeImageEmbeddingStatus: "completed",
				keyframeImageEmbeddingModel: embedding.model,
				keyframeImageEmbeddingDimensions: embedding.dimensions,
				...(cohereEmbedResult?.ok === true && {
					cohereKeyframeImageEmbeddingStatus: "completed",
				}),
			});
			if (cohereEmbedResult?.ok === true) {
				const cohereEmbedding = cohereEmbedResult.value.embeddings[j];
				if (cohereEmbedding !== undefined) {
					cohereEmbeddingsBySceneIndex.set(sceneIndex, cohereEmbedding);
				}
			} else if (cohereEmbedResult === undefined) {
				// Backward-compatible test/custom dependency: mirror the supplied lane.
				cohereEmbeddingsBySceneIndex.set(sceneIndex, embedding);
			}
		}
	}

	return { embeddingsBySceneIndex, cohereEmbeddingsBySceneIndex, metadataBySceneIndex };
}

async function updateStoredVideoSceneImageVectors(input: {
	readonly documentId: string;
	readonly scenes: readonly VideoScene[];
	readonly embeddingsBySceneIndex: ReadonlyMap<number, StoredSceneKeyframeImageEmbedding>;
	readonly cohereEmbeddingsBySceneIndex?: ReadonlyMap<number, StoredSceneKeyframeImageEmbedding>;
	readonly deps: Pick<VideoProcessDeps, "vectorStore">;
}): Promise<Result<void, { code: string; message: string }>> {
	const points: NamedVectorUpdatePoint[] = [];
	for (const scene of input.scenes) {
		const embedding = input.embeddingsBySceneIndex.get(scene.sceneIndex);
		if (embedding === undefined) continue;
		const cohereEmbedding = input.cohereEmbeddingsBySceneIndex?.get(scene.sceneIndex);
		points.push({
			id: scene.id,
			vectors: {
				[IMAGE_DENSE_VECTOR_NAME]: embedding.vector,
				...(cohereEmbedding !== undefined && {
					[COHERE_IMAGE_DENSE_VECTOR_NAME]: cohereEmbedding.vector,
				}),
			},
		});
	}

	if (points.length === 0) return ok(undefined);

	const updateResult = await input.deps.vectorStore.updateNamedVectors(points);
	if (isErr(updateResult)) {
		return err({
			code: "VECTOR_STORE_ERROR",
			message: `Failed to update keyframe image embeddings for ${input.documentId}: ${updateResult.error.message}`,
		});
	}

	return ok(undefined);
}

async function extractAndPersistSceneKeyframe(input: {
	readonly documentId: string;
	readonly canonicalSourceUrl: string;
	readonly canonicalSourcePlatform: string;
	readonly source: string;
	readonly durationSec: number;
	readonly target: SceneKeyframeTarget;
	readonly deps: VideoProcessDeps;
}): Promise<StoredSceneKeyframe> {
	const timestampSec = selectSceneKeyframeTimestamp(input.target, input.durationSec);
	const extractor = input.deps.keyframeExtractor ?? ffmpegVideoKeyframeExtractor;
	const extracted = await extractor.extract({
		source: input.source,
		timestampSec,
		sceneIndex: input.target.sceneIndex,
	});
	if (isErr(extracted)) {
		return { status: "failed", timestampSec, error: extracted.error.message };
	}

	const storedAsset = await input.deps.assetStorage?.put({
		documentId: input.documentId,
		assetKind: "video_keyframe",
		index: input.target.sceneIndex,
		bytes: extracted.value.bytes,
		contentType: extracted.value.contentType,
	});
	if (storedAsset === undefined) {
		return { status: "failed", timestampSec, error: "Video asset storage is not configured." };
	}
	if (isErr(storedAsset)) {
		return { status: "failed", timestampSec, error: storedAsset.error.message };
	}

	const timestampUrl = buildTimestampUrl(
		input.canonicalSourceUrl,
		timestampSec,
		input.canonicalSourcePlatform,
	);
	const assetRecord: NewSourceAsset = {
		documentId: input.documentId,
		assetType: "video_keyframe",
		storageKey: storedAsset.value.storageKey,
		contentType: storedAsset.value.contentType,
		sizeBytes: storedAsset.value.sizeBytes,
		checksum: storedAsset.value.checksum,
		caption: `Video scene ${input.target.sceneIndex} keyframe`,
		provider: "ffmpeg",
		providerAssetUrl: input.canonicalSourceUrl,
		metadata: {
			sceneIndex: input.target.sceneIndex,
			startSec: input.target.startSec,
			endSec: input.target.endSec,
			timestampSec,
			timestampUrl,
			sourcePlatform: input.canonicalSourcePlatform,
		},
	};
	const saved = await input.deps.sourceAssetRepo?.upsertAssets([assetRecord]);
	if (saved === undefined) {
		return {
			status: "failed",
			timestampSec,
			error: "Source asset repository is not configured.",
		};
	}
	if (isErr(saved)) {
		return { status: "failed", timestampSec, error: saved.error.message };
	}

	const savedAsset = saved.value[0];
	if (savedAsset === undefined) {
		return {
			status: "failed",
			timestampSec,
			error: "Source asset repository returned no saved keyframe.",
		};
	}

	return {
		status: "stored",
		timestampSec,
		assetId: savedAsset.id,
		storageKey: savedAsset.storageKey,
		contentType: extracted.value.contentType,
		imageBase64: Buffer.from(extracted.value.bytes).toString("base64"),
	};
}

function selectSceneKeyframeTimestamp(segment: SceneKeyframeTarget, durationSec: number): number {
	const segmentDuration = segment.endSec - segment.startSec;
	const fullVideoSegment =
		segment.startSec <= 0.1 && durationSec > 60 && Math.abs(segment.endSec - durationSec) <= 1;
	if (fullVideoSegment || segmentDuration <= 0) {
		return Math.max(0, segment.startSec);
	}
	return Math.max(0, segment.startSec + segmentDuration / 2);
}

async function storeVideoSceneEmbeddings(input: {
	readonly documentId: string;
	readonly canonicalSourceUrl: string;
	readonly canonicalSourcePlatform: string;
	readonly mediaUrls: ResolvedVideoMediaUrls;
	readonly videoEmbedding: VideoEmbeddingResult;
	readonly visualSegments: readonly VideoEmbeddingSegment[];
	readonly deps: VideoProcessDeps;
}): Promise<Result<void, { code: string; message: string }>> {
	const {
		documentId,
		canonicalSourceUrl,
		canonicalSourcePlatform,
		mediaUrls,
		videoEmbedding,
		visualSegments,
		deps,
	} = input;

	if (visualSegments.length === 0) return ok(undefined);

	const now = new Date().toISOString();
	const keyframesBySceneIndex = await extractAndPersistSceneKeyframes({
		documentId,
		canonicalSourceUrl,
		canonicalSourcePlatform,
		mediaUrls,
		durationSec: videoEmbedding.durationSec,
		targets: visualSegments.map((segment, sceneIndex) => ({
			sceneIndex,
			startSec: segment.startSec,
			endSec: segment.endSec,
		})),
		deps,
	});
	const keyframeImageEmbeddings = await embedStoredSceneKeyframeImages({
		documentId,
		keyframesBySceneIndex,
		deps,
	});
	const sceneEntries = await Promise.all(
		visualSegments.map(async (seg: VideoEmbeddingSegment, idx: number) => {
			const sceneId = await toUUID(`${documentId}_scene_${idx}`);
			const keyframe = keyframesBySceneIndex.get(idx);
			const keyframeImageEmbedding = keyframeImageEmbeddings.embeddingsBySceneIndex.get(idx);
			const cohereKeyframeImageEmbedding =
				keyframeImageEmbeddings.cohereEmbeddingsBySceneIndex.get(idx);
			const keyframeImageEmbeddingMetadata = keyframeImageEmbeddings.metadataBySceneIndex.get(idx);
			const timestampUrl = buildTimestampUrl(
				canonicalSourceUrl,
				seg.startSec,
				canonicalSourcePlatform,
			);
			const row: NewVideoScene = {
				id: sceneId,
				documentId,
				sceneIndex: idx,
				sourceUrl: canonicalSourceUrl,
				sourcePlatform: canonicalSourcePlatform,
				startSec: seg.startSec,
				endSec: seg.endSec,
				embeddingType: seg.embeddingType,
				embeddingModel: deps.videoClient.getModel(),
				...(keyframe?.assetId !== undefined && { thumbnailAssetId: keyframe.assetId }),
				metadata: {
					provider: deps.videoClient.getProviderName?.() ?? "twelvelabs",
					providerTaskId: videoEmbedding.taskId,
					durationSec: videoEmbedding.durationSec,
					resolvedVideoUrl: mediaUrls.videoUrl,
					timestampUrl,
					...(keyframe !== undefined && {
						keyframeStatus: keyframe.status,
						keyframeTimestampSec: keyframe.timestampSec,
					}),
					...(keyframe?.storageKey !== undefined && {
						keyframeStorageKey: keyframe.storageKey,
					}),
					...(keyframe?.error !== undefined && { keyframeError: keyframe.error }),
					...(keyframeImageEmbeddingMetadata ?? {}),
				},
			};
			const vectors: Record<string, readonly number[]> = {
				[sceneVectorName(deps.videoClient)]: seg.vector,
			};
			if (keyframeImageEmbedding !== undefined) {
				vectors[IMAGE_DENSE_VECTOR_NAME] = keyframeImageEmbedding.vector;
			}
			if (cohereKeyframeImageEmbedding !== undefined) {
				vectors[COHERE_IMAGE_DENSE_VECTOR_NAME] = cohereKeyframeImageEmbedding.vector;
			}
			const point: NamedVectorPoint = {
				id: sceneId,
				vectors,
				payload: {
					documentId,
					chunkId: sceneId,
					sceneId,
					sceneIndex: idx,
					sourceUrl: canonicalSourceUrl,
					resolvedVideoUrl: mediaUrls.videoUrl,
					timestampUrl,
					sourcePlatform: canonicalSourcePlatform,
					startSec: seg.startSec,
					endSec: seg.endSec,
					embeddingType: seg.embeddingType,
					sceneEmbeddingModel: deps.videoClient.getModel(),
					sceneEmbeddingVectorName: sceneVectorName(deps.videoClient),
					...(deps.videoClient.getProviderName?.() === "voyage" && {
						voyageSceneEmbedding: {
							model: deps.videoClient.getModel(),
							dimensions: deps.videoClient.getEmbeddingDimensions(),
							vectorName: sceneVectorName(deps.videoClient),
							representation: "timestamped_frames_v1",
							frameCount: 3,
							embeddedAt: now,
						},
					}),
					pointType: "scene_embedding" as const,
					modality: "video" as const,
					...(keyframe?.assetId !== undefined && { keyframeAssetId: keyframe.assetId }),
					...(keyframe?.storageKey !== undefined && {
						keyframeStorageKey: keyframe.storageKey,
					}),
					...(keyframeImageEmbedding !== undefined && {
						keyframeImageEmbeddingModel: keyframeImageEmbedding.model,
						keyframeImageEmbeddingDimensions: keyframeImageEmbedding.dimensions,
					}),
					createdAt: now,
				},
			};
			return { row, point };
		}),
	);

	const storeResult = await persistVideoScenePoints(
		sceneEntries.map((entry) => entry.point),
		deps.vectorStore,
		deps.videoClient.getVectorName !== undefined,
	);
	if (isErr(storeResult)) {
		return err({
			code: "VECTOR_STORE_ERROR",
			message: `Failed to store scene embeddings for ${documentId}: ${storeResult.error.message}`,
		});
	}

	if (deps.sourceAssetRepo !== undefined) {
		const saveSceneResult = await deps.sourceAssetRepo.upsertVideoScenes(
			sceneEntries.map((entry) => entry.row),
		);
		if (isErr(saveSceneResult)) {
			return err({
				code: "INGEST_DB_ERROR",
				message: `Failed to persist video scenes for ${documentId}: ${saveSceneResult.error.message}`,
			});
		}
	}

	return ok(undefined);
}

async function updateVideoSceneOnlyMetadata(input: {
	readonly documentId: string;
	readonly durationSec: number;
	readonly sceneCount: number;
	readonly hasSubtitles: boolean;
	readonly canonicalSourceUrl: string;
	readonly canonicalSourcePlatform: string;
	readonly sceneEmbeddingStatus: VideoSceneEmbeddingStatus;
	readonly sceneEmbeddingError?: string;
	readonly deps: Pick<VideoProcessDeps, "documentRepo">;
}): Promise<Result<void, { code: string; message: string }>> {
	const documentResult = await input.deps.documentRepo.findById(input.documentId);
	if (isErr(documentResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to inspect video metadata for ${input.documentId}: ${documentResult.error.message}`,
		});
	}
	if (documentResult.value === null) {
		return err({
			code: "DOCUMENT_NOT_FOUND",
			message: `Document not found: ${input.documentId}`,
		});
	}

	const existingMeta = documentResult.value.modalityMetadata ?? {};
	const existingDuration = readNumberMeta(existingMeta, "durationSec");
	const existingTranscriptNormalization = readTranscriptNormalizationMeta(existingMeta);
	const videoMeta: VideoMeta = {
		modality: "video",
		durationSec: input.durationSec > 0 ? input.durationSec : (existingDuration ?? 0),
		sceneCount: input.sceneCount,
		hasSubtitles: input.hasSubtitles || readBooleanMeta(existingMeta, "hasSubtitles") === true,
		sourcePlatform: input.canonicalSourcePlatform,
		sourceUrl: input.canonicalSourceUrl,
		sceneEmbeddingStatus: input.sceneEmbeddingStatus,
		...(input.sceneEmbeddingError !== undefined && {
			sceneEmbeddingError: input.sceneEmbeddingError,
		}),
		sceneEmbeddingUpdatedAt: new Date().toISOString(),
		...(existingTranscriptNormalization !== undefined && {
			transcriptNormalization: existingTranscriptNormalization,
		}),
	};

	const updateResult = await input.deps.documentRepo.updateModalityMetadata(
		input.documentId,
		"video",
		videoMeta,
	);
	if (isErr(updateResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to update video scene metadata for ${input.documentId}: ${updateResult.error.message}`,
		});
	}

	return ok(undefined);
}

function readNumberMeta(meta: Record<string, unknown>, key: string): number | undefined {
	const value = meta[key];
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function readBooleanMeta(meta: Record<string, unknown>, key: string): boolean | undefined {
	const value = meta[key];
	return typeof value === "boolean" ? value : undefined;
}

function readTranscriptNormalizationMeta(
	meta: Record<string, unknown>,
): VideoMeta["transcriptNormalization"] | undefined {
	const value = meta["transcriptNormalization"];
	if (typeof value !== "object" || value === null) return undefined;
	const record = value as Record<string, unknown>;
	const status = record["status"];
	const normalizedChunkCount = record["normalizedChunkCount"];
	const failedChunkCount = record["failedChunkCount"];
	const rejectedChunkCount = record["rejectedChunkCount"];
	const totalTokensUsed = record["totalTokensUsed"];
	if (
		(status !== "not_configured" &&
			status !== "completed" &&
			status !== "partial" &&
			status !== "skipped") ||
		typeof normalizedChunkCount !== "number" ||
		typeof failedChunkCount !== "number" ||
		typeof rejectedChunkCount !== "number" ||
		typeof totalTokensUsed !== "number"
	) {
		return undefined;
	}
	const model = record["model"];
	return {
		status,
		normalizedChunkCount,
		failedChunkCount,
		rejectedChunkCount,
		...(typeof model === "string" && model.length > 0 ? { model } : {}),
		totalTokensUsed,
	};
}

export async function executeVideoTranscriptReprocessWithDeps(
	data: {
		readonly documentId: string;
		readonly sourcePlatform?: string;
		readonly language?: string;
	},
	deps: VideoTranscriptReprocessDeps,
): Promise<Result<VideoTranscriptReprocessResult, { code: string; message: string }>> {
	const startTime = Date.now();
	const sourcePlatform = data.sourcePlatform ?? "youtube";
	const transcriptResult = await findExistingReaderTranscript(
		data.documentId,
		sourcePlatform,
		deps.documentRepo,
	);
	if (isErr(transcriptResult)) return err(transcriptResult.error);

	const transcript = transcriptResult.value;
	if (transcript === undefined) {
		return err({
			code: "READER_TRANSCRIPT_MISSING",
			message: `No Reader transcript is available for ${data.documentId}. Transcript-only rerun did not call Deepgram or TwelveLabs.`,
		});
	}

	const chunkResult = await chunkTranscriptTextForVideo(
		transcript,
		data.documentId,
		deps.tokenCounter,
	);
	if (isErr(chunkResult)) return err(chunkResult.error);

	const normalized = await normalizeTranscriptChunksForEmbedding(chunkResult.value, deps);
	const chunks = normalized.chunks;
	const storeResult = await replaceStoredTranscriptChunks(chunks, data.documentId, deps);
	if (isErr(storeResult)) return err(storeResult.error);

	return ok({
		documentId: data.documentId,
		audioChunkCount: chunks.length,
		hasSubtitles: chunks.length > 0,
		sourcePlatform,
		language: data.language ?? "en",
		transcriptSource: "reader",
		totalEmbeddingTokens: storeResult.value.totalEmbeddingTokens,
		durationMs: Date.now() - startTime,
	});
}

async function transcribeLocalMediaFile(
	transcriptionClient: VideoProcessDeps["transcriptionClient"],
	filePath: string,
	options: { language?: string; diarize?: boolean },
): Promise<Result<TranscriptionResult, { code: string; message: string }>> {
	const file = Bun.file(filePath);
	const exists = await file.exists();
	if (!exists) {
		return err({
			code: "VIDEO_SOURCE_RESOLUTION_ERROR",
			message: `Resolved local audio file does not exist: ${filePath}`,
		});
	}

	return transcriptionClient.transcribeBuffer(
		await file.arrayBuffer(),
		detectMediaContentType(filePath),
		options,
	);
}

function detectMediaContentType(filePath: string): string {
	const lowered = filePath.toLowerCase();
	if (lowered.endsWith(".mp4")) return "video/mp4";
	if (lowered.endsWith(".m4a")) return "audio/mp4";
	if (lowered.endsWith(".mp3")) return "audio/mpeg";
	if (lowered.endsWith(".wav")) return "audio/wav";
	if (lowered.endsWith(".webm")) return "video/webm";
	return "application/octet-stream";
}

function cleanupResolvedVideoMedia(media: ResolvedVideoMediaUrls): void {
	for (const path of media.cleanupPaths ?? []) {
		rmSync(path, { recursive: true, force: true });
	}
}

// =============================================================================
// Transcript Chunking
// =============================================================================

interface VideoTranscriptChunk {
	readonly id: string;
	readonly text: string;
	readonly rawText?: string;
	readonly charStart: number;
	readonly charEnd: number;
	readonly tokenCount?: number;
	readonly section?: string;
	readonly startSec?: number;
	readonly endSec?: number;
	readonly speaker?: string;
	readonly index: number;
	readonly transcriptNormalization?: {
		readonly status: "applied" | "rejected";
		readonly model: string;
		readonly confidence: number;
		readonly removedNoise: readonly string[];
		readonly meaningChanged: boolean;
		readonly fallbackReason?: "meaning_changed" | "low_confidence";
	};
}

interface TranscriptTimingSpan {
	readonly charStart: number;
	readonly charEnd: number;
	readonly startSec: number;
	readonly endSec: number;
	readonly speaker?: string;
}

async function findExistingReaderTranscript(
	documentId: string,
	sourcePlatform: string,
	documentRepo: VideoTranscriptReprocessDeps["documentRepo"],
): Promise<Result<string | undefined, { code: string; message: string }>> {
	if (sourcePlatform !== "youtube") return ok(undefined);

	const document = await documentRepo.findById(documentId);
	if (isErr(document)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to inspect existing Reader transcript for ${documentId}: ${document.error.message}`,
		});
	}

	if (document.value === null) {
		return err({
			code: "DOCUMENT_NOT_FOUND",
			message: `Document not found: ${documentId}`,
		});
	}

	const transcript = selectReaderTranscript(document.value);
	return ok(transcript);
}

function selectReaderTranscript(document: ReaderTranscriptDocument): string | undefined {
	return (
		normalizeReaderTranscriptHtml(document.htmlContent) ??
		normalizeExistingTranscript(document.content)
	);
}

function normalizeReaderTranscriptHtml(htmlContent: string | null | undefined): string | undefined {
	if (htmlContent === null || htmlContent === undefined) return undefined;

	const plainText = htmlContent
		.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
		.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
		.replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<[^>]+>/g, " ")
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/g, "'")
		.replace(/([.!?])(?=[A-Z])/g, "$1 ")
		.replace(/[ \t]+/g, " ")
		.replace(/\n[ \t]+/g, "\n")
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();

	return plainText.length > 0 ? plainText : undefined;
}

function normalizeExistingTranscript(content: string | null): string | undefined {
	const transcript = content?.trim();
	return transcript !== undefined && transcript.length > 0 ? transcript : undefined;
}

/**
 * Chunk transcript segments from video audio track into embedding-ready pieces.
 *
 * Uses the same token-budgeted domain chunker as article/raw text indexing,
 * then maps each chunk back to overlapping Deepgram timing spans.
 */
export async function chunkTranscriptForVideo(
	segments: readonly TranscriptionSegment[],
	documentId: string,
	tokenCounter?: TokenCounter,
): Promise<Result<readonly VideoTranscriptChunk[], { code: string; message: string }>> {
	if (segments.length === 0) {
		return ok([]);
	}

	const transcript = formatTranscriptSegments(segments);
	return chunkTranscriptTextForVideo(
		transcript.text,
		documentId,
		tokenCounter,
		transcript.timingSpans,
	);
}

async function chunkTranscriptTextForVideo(
	transcriptText: string,
	documentId: string,
	tokenCounter?: TokenCounter,
	timingSpans: readonly TranscriptTimingSpan[] = [],
): Promise<Result<readonly VideoTranscriptChunk[], { code: string; message: string }>> {
	const text = transcriptText.trim();
	if (text.length === 0) return ok([]);

	const chunkResult = chunkDocument(docId(documentId), text, {
		chunkSize: DEFAULT_CHUNK_SIZE,
		overlap: DEFAULT_CHUNK_OVERLAP,
		...(tokenCounter !== undefined && { tokenCounter }),
		preserveParagraphs: true,
		preserveSentences: true,
		includeSections: true,
	});
	if (isErr(chunkResult)) {
		return err({
			code: "CHUNKING_ERROR",
			message: `Video transcript chunking failed for ${documentId}: ${chunkResult.error.message}`,
		});
	}

	const chunks = await Promise.all(
		chunkResult.value.chunks.map(async (chunk, index) => {
			const timing = getTimingForChunk(chunk.charStart, chunk.charEnd, timingSpans);
			return {
				id: await toUUID(`${documentId}_video_audio_${index}`),
				text: chunk.text,
				charStart: chunk.charStart,
				charEnd: chunk.charEnd,
				...(chunk.tokenCount !== undefined && { tokenCount: chunk.tokenCount }),
				...(chunk.section !== undefined && { section: chunk.section }),
				...(timing.startSec !== undefined && { startSec: timing.startSec }),
				...(timing.endSec !== undefined && { endSec: timing.endSec }),
				...(timing.speaker !== undefined && { speaker: timing.speaker }),
				index,
			} satisfies VideoTranscriptChunk;
		}),
	);

	return ok(chunks);
}

function formatTranscriptSegments(segments: readonly TranscriptionSegment[]): {
	readonly text: string;
	readonly timingSpans: readonly TranscriptTimingSpan[];
} {
	let text = "";
	const timingSpans: TranscriptTimingSpan[] = [];

	for (const segment of segments) {
		const segmentText = segment.text.trim();
		if (segmentText.length === 0) continue;

		const separator = text.length > 0 ? "\n" : "";
		const speakerPrefix = segment.speaker !== undefined ? `[${segment.speaker}]: ` : "";
		const formattedSegment = `${speakerPrefix}${segmentText}`;
		const charStart = text.length + separator.length;
		text = `${text}${separator}${formattedSegment}`;
		const charEnd = charStart + formattedSegment.length;

		timingSpans.push({
			charStart,
			charEnd,
			startSec: segment.start,
			endSec: segment.end,
			...(segment.speaker !== undefined && { speaker: segment.speaker }),
		});
	}

	return { text, timingSpans };
}

function getTimingForChunk(
	charStart: number,
	charEnd: number,
	timingSpans: readonly TranscriptTimingSpan[],
): Pick<VideoTranscriptChunk, "startSec" | "endSec" | "speaker"> {
	const overlapping = timingSpans.filter(
		(span) => span.charStart < charEnd && span.charEnd > charStart,
	);
	if (overlapping.length === 0) return {};

	const first = overlapping[0];
	const last = overlapping[overlapping.length - 1];
	const firstSpeaker = first?.speaker;
	const consistentSpeaker =
		firstSpeaker !== undefined && overlapping.every((span) => span.speaker === firstSpeaker)
			? firstSpeaker
			: undefined;

	return {
		...(first !== undefined && { startSec: first.startSec }),
		...(last !== undefined && { endSec: last.endSec }),
		...(consistentSpeaker !== undefined && { speaker: consistentSpeaker }),
	};
}

async function replaceStoredTranscriptChunks(
	chunks: readonly VideoTranscriptChunk[],
	documentId: string,
	deps: Pick<VideoTranscriptReprocessDeps, "embeddingClient" | "vectorStore">,
): Promise<Result<{ readonly totalEmbeddingTokens: number }, { code: string; message: string }>> {
	const deleteResult = await deleteStoredTranscriptChunks(documentId, deps.vectorStore);
	if (isErr(deleteResult)) return err(deleteResult.error);

	return embedAndStoreTranscriptChunks(chunks, documentId, deps.embeddingClient, deps.vectorStore);
}

async function deleteStoredTranscriptChunks(
	documentId: string,
	vectorStore: Pick<VideoProcessDeps["vectorStore"], "deleteMany">,
): Promise<Result<void, { code: string; message: string }>> {
	const ids = await Promise.all(
		Array.from({ length: TRANSCRIPT_CHUNK_DELETE_WINDOW }, (_, index) =>
			toUUID(`${documentId}_video_audio_${index}`),
		),
	);
	const deleteResult = await vectorStore.deleteMany(ids);
	if (isErr(deleteResult)) {
		return err({
			code: "VECTOR_STORE_ERROR",
			message: `Failed to delete stale audio transcript chunks for ${documentId}: ${deleteResult.error.message}`,
		});
	}

	return ok(undefined);
}

async function embedAndStoreTranscriptChunks(
	chunks: readonly VideoTranscriptChunk[],
	documentId: string,
	embeddingClient: VideoProcessDeps["embeddingClient"],
	vectorStore: VideoProcessDeps["vectorStore"],
): Promise<Result<{ readonly totalEmbeddingTokens: number }, { code: string; message: string }>> {
	const chunkTexts = chunks.map((chunk) => chunk.text);
	const allAudioEmbeddings: { chunkId: string; vector: readonly number[] }[] = [];
	let totalEmbeddingTokens = 0;

	for (let i = 0; i < chunkTexts.length; i += EMBEDDING_BATCH_SIZE) {
		const batchTexts = chunkTexts.slice(i, i + EMBEDDING_BATCH_SIZE);
		const batchChunks = chunks.slice(i, i + EMBEDDING_BATCH_SIZE);

		const embedResult = await embeddingClient.embedBatch(batchTexts);
		if (isErr(embedResult)) {
			return err({
				code: "EMBEDDING_ERROR",
				message: `Audio text embedding failed for ${documentId}: ${embedResult.error.message}`,
			});
		}

		for (let j = 0; j < batchChunks.length; j++) {
			const chunk = batchChunks[j];
			const embedding = embedResult.value.embeddings[j];
			if (chunk !== undefined && embedding !== undefined) {
				allAudioEmbeddings.push({
					chunkId: chunk.id,
					vector: embedding.vector,
				});
			}
		}

		totalEmbeddingTokens += embedResult.value.totalTokens;
	}

	if (allAudioEmbeddings.length === 0) {
		return ok({ totalEmbeddingTokens });
	}

	const audioPoints: NamedVectorPoint[] = allAudioEmbeddings.map((embedding) => {
		const chunk = chunks.find((candidate) => candidate.id === embedding.chunkId);
		const text = chunk?.text ?? "";
		const sparseVector = generateSparseVector(text);
		return {
			id: embedding.chunkId,
			vectors: { [AUDIO_TEXT_VECTOR_NAME]: embedding.vector },
			payload: {
				documentId,
				chunkId: embedding.chunkId,
				text,
				...(chunk?.rawText !== undefined && { rawText: chunk.rawText }),
				charStart: chunk?.charStart ?? 0,
				charEnd: chunk?.charEnd ?? 0,
				...(chunk?.tokenCount !== undefined && { tokenCount: chunk.tokenCount }),
				...(chunk?.section !== undefined && { section: chunk.section }),
				...(chunk?.startSec !== undefined && { startSec: chunk.startSec }),
				...(chunk?.endSec !== undefined && { endSec: chunk.endSec }),
				...(chunk?.speaker !== undefined && { speaker: chunk.speaker }),
				...(chunk?.transcriptNormalization !== undefined && {
					transcriptNormalization: chunk.transcriptNormalization,
				}),
				pointType: "raw_chunk" as const,
				modality: "video" as const,
				createdAt: new Date().toISOString(),
			},
			...(sparseVector.indices.length > 0 && { sparseVector }),
		};
	});

	const storeResult = await vectorStore.upsertNamedVectors(audioPoints);
	if (isErr(storeResult)) {
		return err({
			code: "VECTOR_STORE_ERROR",
			message: `Failed to store audio embeddings for ${documentId}: ${storeResult.error.message}`,
		});
	}

	return ok({ totalEmbeddingTokens });
}

function hasActiveSceneVector(
	vector: VectorSnapshot | undefined,
	client: VideoProcessDeps["videoClient"],
): boolean {
	if (client.getVectorName === undefined) return true;
	if (vector === undefined || Array.isArray(vector)) return false;
	const named = Object.entries(vector).find(([name]) => name === sceneVectorName(client))?.[1];
	return (
		Array.isArray(named) &&
		named.length === client.getEmbeddingDimensions() &&
		named.every((value) => typeof value === "number" && Number.isFinite(value))
	);
}

async function persistVideoScenePoints(
	points: readonly NamedVectorPoint[],
	store: VideoProcessDeps["vectorStore"],
	preserveExisting: boolean,
): Promise<Result<void, { code: string; message: string }>> {
	if (!preserveExisting) return store.upsertNamedVectors(points);
	const existing = await store.getMany(points.map((p) => p.id));
	if (!existing.ok) return existing;
	const ids = new Set(existing.value.map((p) => p.id));
	const fresh = points.filter((p) => !ids.has(p.id));
	if (fresh.length > 0) {
		const result = await store.upsertNamedVectors(fresh);
		if (!result.ok) return result;
	}
	const updates = points.filter((p) => ids.has(p.id));
	if (updates.length > 0) {
		const result = await store.updateNamedVectors(
			updates.map((p) => ({ id: p.id, vectors: p.vectors })),
		);
		if (!result.ok) return result;
	}
	if (store.setPayload !== undefined)
		for (const point of updates) {
			const result = await store.setPayload([point.id], point.payload);
			if (!result.ok) return result;
		}
	return ok(undefined);
}
