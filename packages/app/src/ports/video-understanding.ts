/**
 * Video Understanding Port
 *
 * Interface for video scene embedding and analysis operations.
 * Infrastructure layer samples chronological scene frames and embeds them with Voyage.
 */

import type { Result } from "@my-second-brain/shared";

// =============================================================================
// Types
// =============================================================================

/**
 * A scene embedding segment from a processed video
 */
export interface VideoSceneSegment {
	readonly vector: readonly number[];
	readonly startSec: number;
	readonly endSec: number;
	readonly embeddingType: "visual" | "audio" | "transcription";
}

/**
 * Result of processing a video for scene embeddings
 */
export interface VideoUnderstandingResult {
	readonly taskId: string;
	readonly model: string;
	readonly durationSec: number;
	readonly segments: readonly VideoSceneSegment[];
}

/**
 * Error from video understanding operations
 */
export interface VideoUnderstandingError {
	readonly code: string;
	readonly message: string;
}

// =============================================================================
// Port Interface
// =============================================================================

/**
 * Video Understanding Port Interface
 *
 * Defines the contract for video scene analysis and embedding operations.
 * Infrastructure layer provides the concrete sampled-frame implementation via Voyage.
 */
export interface IVideoUnderstandingClient {
	/**
	 * Embed a video from a publicly accessible URL.
	 * Returns scene-level embeddings (visual, audio, and/or transcription).
	 */
	embedVideoUrl(
		videoUrl: string,
		options?: {
			readonly embeddingOptions?: readonly ("visual" | "audio" | "transcription")[];
		},
	): Promise<Result<VideoUnderstandingResult, VideoUnderstandingError>>;

	/**
	 * Embed a video from a local file path.
	 */
	embedVideoFile(
		filePath: string,
		options?: {
			readonly embeddingOptions?: readonly ("visual" | "audio" | "transcription")[];
		},
	): Promise<Result<VideoUnderstandingResult, VideoUnderstandingError>>;

	/**
	 * Get the current model being used
	 */
	getModel(): string;

	/**
	 * Get the embedding dimensions for the current model
	 */
	getEmbeddingDimensions(): number;
}
