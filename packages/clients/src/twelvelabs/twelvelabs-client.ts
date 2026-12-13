/**
 * TwelveLabs Video Embedding Client
 *
 * Implements video embedding via TwelveLabs Embed API v2 using Marengo 3.0.
 * Workflow: create task (upload video URL) -> poll for completion -> retrieve embeddings.
 * Produces 512-dimensional vectors per video segment across visual/audio/transcription modalities.
 *
 * Includes rate limiting, Zod validation, and exponential backoff.
 */

import { basename } from "node:path";
import { type Result, err, ok } from "@my-second-brain/shared";
import {
	twelveLabsTaskFailedError,
	twelveLabsTimeoutError,
	twelveLabsVideoError,
} from "./errors.ts";
import {
	type TwelveLabsAssetResponse,
	TwelveLabsAssetResponseSchema,
	TwelveLabsCreateTaskResponseSchema,
	type TwelveLabsEmbeddingOption,
	type TwelveLabsEmbeddingScope,
	type TwelveLabsEmbeddingSegment,
	TwelveLabsSyncEmbeddingResponseSchema,
	type TwelveLabsTaskResponse,
	TwelveLabsTaskResponseSchema,
} from "./schemas.ts";

// =============================================================================
// Configuration
// =============================================================================

const TWELVELABS_API_BASE = "https://api.twelvelabs.io";
const DEFAULT_MODEL = "marengo3.0";
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const modelNameKey = "model_name" as const;
const inputTypeKey = "input_type" as const;
const embeddingOptionKey = "embedding_option" as const;
const embeddingScopeKey = "embedding_scope" as const;
const mediaSourceKey = "media_source" as const;
const assetIdKey = "asset_id" as const;
const acceptHeader = "Accept";
const contentTypeHeader = "Content-Type";
const uploadMethodField = "method";
const uploadFileField = "file";
const directUploadMethod = "direct";

/** TwelveLabs direct local uploads are limited to 200 MB. */
const MAX_DIRECT_UPLOAD_BYTES = 200 * 1024 * 1024;

/** Maximum time to wait for a task to complete (15 minutes) */
const DEFAULT_TASK_TIMEOUT_MS = 15 * 60 * 1000;

/** Interval between status polls (10 seconds) */
const DEFAULT_POLL_INTERVAL_MS = 10_000;

/** Marengo 3.0 produces 512-dimensional embeddings */
export const MARENGO_3_EMBEDDING_DIMENSIONS = 512;

// =============================================================================
// Types
// =============================================================================

interface TwelveLabsClientConfig {
	readonly apiKey: string;
	readonly baseUrl?: string;
	readonly model?: string;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
	readonly taskTimeoutMs?: number;
	readonly pollIntervalMs?: number;
}

/**
 * Result of embedding a video, containing scene segments with vectors
 */
export interface VideoEmbeddingResult {
	readonly taskId: string;
	readonly model: string;
	readonly durationSec: number;
	readonly segments: readonly VideoEmbeddingSegment[];
}

/**
 * A single video embedding segment
 */
export interface VideoEmbeddingSegment {
	readonly vector: readonly number[];
	readonly startSec: number;
	readonly endSec: number;
	readonly embeddingType: TwelveLabsEmbeddingOption;
}

/**
 * Options for creating a video embedding task
 */
export interface VideoEmbeddingOptions {
	readonly embeddingOptions?: readonly TwelveLabsEmbeddingOption[];
	readonly embeddingScopes?: readonly TwelveLabsEmbeddingScope[];
}

/** A text query embedded in the Marengo multimodal vector space. */
export interface TwelveLabsTextEmbeddingResult {
	readonly vector: readonly number[];
	readonly model: string;
	readonly dimensions: number;
}

type VideoTaskSource =
	| { readonly type: "url"; readonly url: string }
	| { readonly type: "asset"; readonly assetId: string };

// =============================================================================
// Client Implementation
// =============================================================================

export class TwelveLabsClient {
	private readonly apiKey: string;
	private readonly baseUrl: string;
	private readonly model: string;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;
	private readonly taskTimeoutMs: number;
	private readonly pollIntervalMs: number;

	constructor(config: TwelveLabsClientConfig) {
		this.apiKey = config.apiKey;
		this.baseUrl = config.baseUrl ?? TWELVELABS_API_BASE;
		this.model = config.model ?? DEFAULT_MODEL;
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
		this.taskTimeoutMs = config.taskTimeoutMs ?? DEFAULT_TASK_TIMEOUT_MS;
		this.pollIntervalMs = config.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
	}

	// ---------------------------------------------------------------------------
	// Public API
	// ---------------------------------------------------------------------------

	/**
	 * Embed a video from a publicly accessible URL.
	 *
	 * Creates an async task, polls until completion, and returns scene-level embeddings.
	 * By default, retrieves "visual" embeddings at "clip" scope.
	 */
	async embedVideoUrl(
		videoUrl: string,
		options?: VideoEmbeddingOptions,
	): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>> {
		// Stage 1: Create the embedding task
		const createResult = await this.createTask({ type: "url", url: videoUrl }, options);
		if (!createResult.ok) {
			return createResult;
		}

		return this.waitForEmbeddingResult(createResult.value);
	}

	/**
	 * Embed a video from a local file.
	 *
	 * Uploads the file as a reusable TwelveLabs asset, waits until that asset is
	 * ready, then creates an async embedding task that references the asset ID.
	 */
	async embedVideoFile(
		filePath: string,
		options?: VideoEmbeddingOptions,
	): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>> {
		const assetResult = await this.uploadVideoAsset(filePath);
		if (!assetResult.ok) {
			return assetResult;
		}

		const readyAssetResult = await this.pollAssetUntilReady(assetResult.value._id);
		if (!readyAssetResult.ok) {
			return readyAssetResult;
		}

		const createResult = await this.createTask(
			{ type: "asset", assetId: readyAssetResult.value._id },
			options,
		);
		if (!createResult.ok) {
			return createResult;
		}

		return this.waitForEmbeddingResult(createResult.value);
	}

	/**
	 * Retrieve the result of an existing embedding task without creating a new
	 * task or consuming video-indexing credits.
	 */
	async getEmbeddingResult(
		taskId: string,
	): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>> {
		return this.waitForEmbeddingResult(taskId);
	}

	/**
	 * Embed a text retrieval query in the same Marengo 3.0 space as video_scene.
	 */
	async embedQuery(
		text: string,
	): Promise<Result<TwelveLabsTextEmbeddingResult, { code: string; message: string }>> {
		const normalizedText = text.trim();
		if (normalizedText.length === 0) {
			return err(twelveLabsVideoError("Cannot embed an empty TwelveLabs text query"));
		}

		const result = await this.fetchWithRetry(`${this.baseUrl}/v1.3/embed-v2`, {
			method: "POST",
			headers: this.buildHeaders(),
			body: JSON.stringify({
				[modelNameKey]: this.model,
				[inputTypeKey]: "text",
				text: { input_text: normalizedText },
			}),
		});
		if (!result.ok) return result;

		const parsed = TwelveLabsSyncEmbeddingResponseSchema.safeParse(result.value);
		if (!parsed.success) {
			return err(
				twelveLabsVideoError(`Invalid TwelveLabs text embedding response: ${parsed.error.message}`),
			);
		}

		const vector = parsed.data.data[0]?.embedding;
		if (vector === undefined || vector.length !== MARENGO_3_EMBEDDING_DIMENSIONS) {
			return err(
				twelveLabsVideoError(
					`TwelveLabs ${this.model} returned ${vector?.length ?? 0} dimensions; expected ${MARENGO_3_EMBEDDING_DIMENSIONS}`,
				),
			);
		}

		return ok({
			vector,
			model: this.model,
			dimensions: vector.length,
		});
	}

	private async waitForEmbeddingResult(
		taskId: string,
	): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>> {
		// Stage 2: Poll until task completes
		const pollResult = await this.pollTaskUntilReady(taskId);
		if (!pollResult.ok) {
			return pollResult;
		}

		return ok(pollResult.value);
	}

	/**
	 * Get the current model being used
	 */
	getModel(): string {
		return this.model;
	}

	/**
	 * Get the embedding dimensions for the current model
	 */
	getEmbeddingDimensions(): number {
		return MARENGO_3_EMBEDDING_DIMENSIONS;
	}

	/** Query-embedding port compatibility. */
	getDefaultDimensions(): number {
		return this.getEmbeddingDimensions();
	}

	// ---------------------------------------------------------------------------
	// Asset Uploads
	// ---------------------------------------------------------------------------

	/**
	 * Upload a local video file as a TwelveLabs asset.
	 */
	private async uploadVideoAsset(
		filePath: string,
	): Promise<Result<TwelveLabsAssetResponse, { code: string; message: string }>> {
		const file = Bun.file(filePath);
		const exists = await file.exists();
		if (!exists) {
			return err(
				twelveLabsVideoError(`Cannot upload missing video file to TwelveLabs: ${filePath}`),
			);
		}

		if (file.size <= 0) {
			return err(twelveLabsVideoError(`Cannot upload empty video file to TwelveLabs: ${filePath}`));
		}

		if (file.size > MAX_DIRECT_UPLOAD_BYTES) {
			return err(
				twelveLabsVideoError(
					`Video file is ${file.size} bytes, which exceeds the TwelveLabs 200 MB direct-upload limit. Use multipart upload or a lower-resolution yt-dlp format.`,
				),
			);
		}

		const form = new FormData();
		form.set(uploadMethodField, directUploadMethod);
		form.set(uploadFileField, file, basename(filePath));

		const result = await this.fetchWithRetry(`${this.baseUrl}/v1.3/assets`, {
			method: "POST",
			headers: this.buildAuthHeaders(),
			body: form,
		});

		if (!result.ok) {
			return result;
		}

		const parseResult = TwelveLabsAssetResponseSchema.safeParse(result.value);
		if (!parseResult.success) {
			return err(
				twelveLabsVideoError(
					`Invalid TwelveLabs asset upload response: ${parseResult.error.message}`,
				),
			);
		}

		return ok(parseResult.data);
	}

	private async pollAssetUntilReady(
		assetId: string,
	): Promise<Result<TwelveLabsAssetResponse, { code: string; message: string }>> {
		const startTime = Date.now();

		while (Date.now() - startTime < this.taskTimeoutMs) {
			const assetResult = await this.getAsset(assetId);
			if (!assetResult.ok) {
				return assetResult;
			}

			const asset = assetResult.value;
			if (asset.status === "failed") {
				return err(twelveLabsVideoError(`TwelveLabs asset upload failed: ${assetId}`));
			}

			if (asset.status === "ready") {
				return ok(asset);
			}

			await this.delay(this.pollIntervalMs);
		}

		return err(twelveLabsTimeoutError(`asset:${assetId}`, Date.now() - startTime));
	}

	private async getAsset(
		assetId: string,
	): Promise<Result<TwelveLabsAssetResponse, { code: string; message: string }>> {
		const result = await this.fetchWithRetry(`${this.baseUrl}/v1.3/assets/${assetId}`, {
			method: "GET",
			headers: this.buildAuthHeaders(),
		});

		if (!result.ok) {
			return result;
		}

		const parseResult = TwelveLabsAssetResponseSchema.safeParse(result.value);
		if (!parseResult.success) {
			return err(
				twelveLabsVideoError(`Invalid TwelveLabs asset response: ${parseResult.error.message}`),
			);
		}

		return ok(parseResult.data);
	}

	// ---------------------------------------------------------------------------
	// Task Management
	// ---------------------------------------------------------------------------

	/**
	 * Create a video embedding task. Returns the task ID.
	 */
	private async createTask(
		source: VideoTaskSource,
		options?: VideoEmbeddingOptions,
	): Promise<Result<string, { code: string; message: string }>> {
		const mediaSource =
			source.type === "url" ? { url: source.url } : { [assetIdKey]: source.assetId };
		const body = {
			[modelNameKey]: this.model,
			[inputTypeKey]: "video" as const,
			video: {
				[mediaSourceKey]: mediaSource,
				...(options?.embeddingOptions !== undefined && {
					[embeddingOptionKey]: [...options.embeddingOptions],
				}),
				...(options?.embeddingScopes !== undefined && {
					[embeddingScopeKey]: [...options.embeddingScopes],
				}),
			},
		};

		const result = await this.fetchWithRetry(`${this.baseUrl}/v1.3/embed-v2/tasks`, {
			method: "POST",
			headers: this.buildHeaders(),
			body: JSON.stringify(body),
		});

		if (!result.ok) {
			return result;
		}

		const parseResult = TwelveLabsCreateTaskResponseSchema.safeParse(result.value);
		if (!parseResult.success) {
			return err(
				twelveLabsVideoError(
					`Invalid TwelveLabs create task response: ${parseResult.error.message}`,
				),
			);
		}

		return ok(parseResult.data._id);
	}

	/**
	 * Poll a task until it reaches "ready" or "failed" status.
	 * Returns the embedding result on success.
	 */
	private async pollTaskUntilReady(
		taskId: string,
	): Promise<Result<VideoEmbeddingResult, { code: string; message: string }>> {
		const startTime = Date.now();

		while (Date.now() - startTime < this.taskTimeoutMs) {
			const statusResult = await this.getTaskStatus(taskId);
			if (!statusResult.ok) {
				return statusResult;
			}

			const task = statusResult.value;

			if (task.status === "failed") {
				return err(twelveLabsTaskFailedError(taskId));
			}

			if (task.status === "ready") {
				return ok(this.transformTaskResponse(task, taskId));
			}

			// Still processing - wait before polling again
			await this.delay(this.pollIntervalMs);
		}

		return err(twelveLabsTimeoutError(taskId, Date.now() - startTime));
	}

	/**
	 * Retrieve the current status and embeddings of a task.
	 */
	private async getTaskStatus(
		taskId: string,
	): Promise<Result<TwelveLabsTaskResponse, { code: string; message: string }>> {
		const url = `${this.baseUrl}/v1.3/embed-v2/tasks/${taskId}`;

		const result = await this.fetchWithRetry(url, {
			method: "GET",
			headers: this.buildHeaders(),
		});

		if (!result.ok) {
			return result;
		}

		const parseResult = TwelveLabsTaskResponseSchema.safeParse(result.value);
		if (!parseResult.success) {
			return err(
				twelveLabsVideoError(
					`Invalid TwelveLabs task response: ${parseResult.error.message}`,
					taskId,
				),
			);
		}

		return ok(parseResult.data);
	}

	// ---------------------------------------------------------------------------
	// Response Transformation
	// ---------------------------------------------------------------------------

	private transformTaskResponse(
		task: TwelveLabsTaskResponse,
		taskId: string,
	): VideoEmbeddingResult {
		const videoEmbedding = task.video_embedding;
		const durationSec =
			task.metadata?.duration ??
			videoEmbedding?.metadata.duration ??
			(task.data ?? []).reduce((max, segment) => {
				const endSec = segment.end_sec ?? segment.end_offset_sec ?? 0;
				return Math.max(max, endSec);
			}, 0);

		const segments: VideoEmbeddingSegment[] = [];

		for (const segment of task.data ?? []) {
			segments.push(this.transformSegment(segment));
		}

		if (videoEmbedding !== undefined) {
			for (const segment of videoEmbedding.segments) {
				segments.push(this.transformSegment(segment));
			}
		}

		return {
			taskId,
			model: task.model_name ?? this.model,
			durationSec,
			segments,
		};
	}

	private transformSegment(segment: TwelveLabsEmbeddingSegment): VideoEmbeddingSegment {
		return {
			vector: segment.embedding ?? segment.float ?? [],
			startSec: segment.start_sec ?? segment.start_offset_sec ?? 0,
			endSec: segment.end_sec ?? segment.end_offset_sec ?? 0,
			embeddingType: segment.embedding_option,
		};
	}

	// ---------------------------------------------------------------------------
	// HTTP Helpers
	// ---------------------------------------------------------------------------

	private buildHeaders(): Record<string, string> {
		return {
			...this.buildAuthHeaders(),
			[contentTypeHeader]: "application/json",
			[acceptHeader]: "application/json",
		};
	}

	private buildAuthHeaders(): Record<string, string> {
		return {
			"x-api-key": this.apiKey,
			[acceptHeader]: "application/json",
		};
	}

	private async fetchWithRetry(
		url: string,
		init: RequestInit,
	): Promise<Result<unknown, { code: string; message: string }>> {
		let lastError: { code: string; message: string } | undefined;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				const response = await fetch(url, init);

				// Handle rate limiting
				if (response.status === 429) {
					const retryAfter = response.headers.get("Retry-After");
					const retryAfterMs =
						retryAfter !== null
							? Number.parseInt(retryAfter, 10) * 1000
							: this.baseDelayMs * 2 ** attempt;

					if (attempt < this.maxRetries - 1) {
						await this.delay(retryAfterMs);
						continue;
					}

					return err({
						code: "TWELVELABS_RATE_LIMIT",
						message: `TwelveLabs rate limit exceeded, retry after ${retryAfterMs}ms`,
					});
				}

				// Handle authentication errors
				if (response.status === 401 || response.status === 403) {
					return err({
						code: "TWELVELABS_AUTH_ERROR",
						message: "TwelveLabs API authentication failed. Check your TWELVELABS_API_KEY.",
					});
				}

				// Handle other HTTP errors
				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err({
						code: "TWELVELABS_VIDEO_ERROR",
						message: `TwelveLabs API error (${response.status}): ${errorText}`,
					});
				}

				return ok(await response.json());
			} catch (error) {
				lastError = twelveLabsVideoError(
					`Network error: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				);

				// Retry on network errors with exponential backoff
				if (attempt < this.maxRetries - 1) {
					await this.delay(this.baseDelayMs * 2 ** attempt);
				}
			}
		}

		return err(lastError ?? twelveLabsVideoError("Max retries exceeded"));
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a TwelveLabs client instance.
 *
 * @param apiKey - TwelveLabs API key
 * @param options - Optional configuration
 * @returns TwelveLabsClient configured for Marengo 3.0 video embeddings
 */
export function createTwelveLabsClient(
	apiKey: string,
	options?: {
		model?: string;
		taskTimeoutMs?: number;
		pollIntervalMs?: number;
	},
): TwelveLabsClient {
	return new TwelveLabsClient({
		apiKey,
		...(options?.model !== undefined && { model: options.model }),
		...(options?.taskTimeoutMs !== undefined && { taskTimeoutMs: options.taskTimeoutMs }),
		...(options?.pollIntervalMs !== undefined && { pollIntervalMs: options.pollIntervalMs }),
	});
}
