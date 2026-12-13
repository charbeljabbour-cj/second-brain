/**
 * Transcription Client Port
 *
 * Interface for audio transcription operations.
 * Infrastructure layer implements this interface using Deepgram Nova-3.
 */

import type { Result } from "@my-second-brain/shared";
import type { TranscriptionError } from "../errors.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * A segment of transcribed audio with timing and optional speaker info
 */
export interface TranscriptionSegment {
	readonly start: number;
	readonly end: number;
	readonly text: string;
	readonly speaker?: string;
	readonly confidence?: number;
}

/**
 * Options for transcription
 */
export interface TranscriptionOptions {
	readonly model?: string;
	readonly language?: string;
	readonly diarize?: boolean;
	readonly keywords?: readonly string[];
}

/**
 * Result of transcribing an audio file
 */
export interface TranscriptionResult {
	readonly transcript: string;
	readonly confidence: number;
	readonly durationSec: number;
	readonly speakerCount: number;
	readonly language: string;
	readonly segments: readonly TranscriptionSegment[];
	readonly model: string;
	readonly requestId: string;
}

// =============================================================================
// Port Interface
// =============================================================================

/**
 * Transcription Client Port Interface
 *
 * Defines the contract for audio transcription operations.
 * Infrastructure layer provides the concrete implementation via Deepgram.
 */
export interface ITranscriptionClient {
	/**
	 * Transcribe audio from a URL
	 */
	transcribeUrl(
		audioUrl: string,
		options?: TranscriptionOptions,
	): Promise<Result<TranscriptionResult, TranscriptionError>>;

	/**
	 * Transcribe audio from a buffer
	 */
	transcribeBuffer(
		audioBuffer: ArrayBuffer,
		contentType: string,
		options?: TranscriptionOptions,
	): Promise<Result<TranscriptionResult, TranscriptionError>>;

	/**
	 * Get the current model being used
	 */
	getModel(): string;
}
