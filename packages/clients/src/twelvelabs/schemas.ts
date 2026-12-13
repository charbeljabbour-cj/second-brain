/**
 * TwelveLabs API Zod Schemas
 *
 * Validation schemas for TwelveLabs Embed API v2 requests and responses.
 * Supports Marengo 3.0 video embedding model (512-dimensional vectors).
 */

import { z } from "zod";

const modelNameKey = "model_name" as const;
const inputTypeKey = "input_type" as const;
const assetIdKey = "asset_id" as const;
const mediaSourceKey = "media_source" as const;
const base64StringKey = "base_64_string" as const;
const embeddingOptionKey = "embedding_option" as const;
const embeddingScopeKey = "embedding_scope" as const;
const startOffsetSecKey = "start_offset_sec" as const;
const endOffsetSecKey = "end_offset_sec" as const;
const startSecKey = "start_sec" as const;
const endSecKey = "end_sec" as const;
const inputUrlKey = "input_url" as const;
const inputFilenameKey = "input_filename" as const;
const fileTypeKey = "file_type" as const;
const videoClipLengthKey = "video_clip_length" as const;
const videoEmbeddingScopeKey = "video_embedding_scope" as const;
const taskIdKey = "_id" as const;
const createdAtKey = "created_at" as const;
const updatedAtKey = "updated_at" as const;
const videoEmbeddingKey = "video_embedding" as const;

// =============================================================================
// Assets
// =============================================================================

export const TwelveLabsAssetStatusSchema = z.enum(["failed", "processing", "ready"]);

export type TwelveLabsAssetStatus = z.infer<typeof TwelveLabsAssetStatusSchema>;

export const TwelveLabsAssetResponseSchema = z.object({
	[taskIdKey]: z.string(),
	method: z.enum(["direct", "url", "multipart"]).optional(),
	status: TwelveLabsAssetStatusSchema,
	filename: z.string().optional(),
	[fileTypeKey]: z.string().optional(),
	size: z.number().optional(),
	duration: z.number().optional(),
	[createdAtKey]: z.string().optional(),
	user_metadata: z.record(z.string(), z.unknown()).optional(),
});

export type TwelveLabsAssetResponse = z.infer<typeof TwelveLabsAssetResponseSchema>;

// =============================================================================
// Embedding Options
// =============================================================================

/**
 * Embedding modality types for Marengo 3.0.
 * - "visual": visual content of the video
 * - "audio": non-speech audio (music, sounds)
 * - "transcription": spoken words in the video
 */
export const TwelveLabsEmbeddingOptionSchema = z.enum(["visual", "audio", "transcription"]);

export type TwelveLabsEmbeddingOption = z.infer<typeof TwelveLabsEmbeddingOptionSchema>;

/**
 * Embedding scope.
 * - "clip": per-segment embeddings
 * - "video": single embedding for the whole video
 * - "asset": legacy single embedding naming
 */
export const TwelveLabsEmbeddingScopeSchema = z.enum(["clip", "video", "asset"]);

export type TwelveLabsEmbeddingScope = z.infer<typeof TwelveLabsEmbeddingScopeSchema>;

// =============================================================================
// Task Status
// =============================================================================

/**
 * Task processing status
 */
export const TwelveLabsTaskStatusSchema = z.enum(["processing", "ready", "failed"]);

export type TwelveLabsTaskStatus = z.infer<typeof TwelveLabsTaskStatusSchema>;

// =============================================================================
// Create Task Request
// =============================================================================

/**
 * Request body for creating a video embedding task (POST /v1.3/embed-v2/tasks)
 */
export const TwelveLabsCreateTaskRequestSchema = z.object({
	[modelNameKey]: z.string(),
	[inputTypeKey]: z.literal("video"),
	video: z.object({
		[mediaSourceKey]: z
			.object({
				url: z.string().url().optional(),
				[assetIdKey]: z.string().optional(),
				[base64StringKey]: z.string().optional(),
			})
			.optional(),
		[embeddingOptionKey]: z.array(TwelveLabsEmbeddingOptionSchema).optional(),
		[embeddingScopeKey]: z.array(TwelveLabsEmbeddingScopeSchema).optional(),
	}),
});

export type TwelveLabsCreateTaskRequest = z.infer<typeof TwelveLabsCreateTaskRequestSchema>;

// =============================================================================
// Synchronous Text Embedding
// =============================================================================

/** Response from POST /v1.3/embed-v2 for a text query. */
export const TwelveLabsSyncEmbeddingResponseSchema = z.object({
	data: z
		.array(
			z.object({
				embedding: z.array(z.number()).min(1),
				[embeddingOptionKey]: z.string().nullable().optional(),
				[embeddingScopeKey]: z.string().nullable().optional(),
			}),
		)
		.min(1),
});

export type TwelveLabsSyncEmbeddingResponse = z.infer<typeof TwelveLabsSyncEmbeddingResponseSchema>;

// =============================================================================
// Embedding Segment
// =============================================================================

/**
 * A single embedding segment from the response
 */
export const TwelveLabsEmbeddingSegmentSchema = z.object({
	float: z.array(z.number()).optional(),
	embedding: z.array(z.number()).optional(),
	[startOffsetSecKey]: z.number().optional(),
	[endOffsetSecKey]: z.number().optional(),
	[startSecKey]: z.number().optional(),
	[endSecKey]: z.number().optional(),
	[embeddingOptionKey]: TwelveLabsEmbeddingOptionSchema,
	[embeddingScopeKey]: z.string(),
});

export type TwelveLabsEmbeddingSegment = z.infer<typeof TwelveLabsEmbeddingSegmentSchema>;

// =============================================================================
// Video Embedding Metadata
// =============================================================================

/**
 * Metadata about the video embedding
 */
export const TwelveLabsVideoEmbeddingMetadataSchema = z.object({
	[inputUrlKey]: z.string().optional(),
	[inputFilenameKey]: z.string().optional(),
	[videoClipLengthKey]: z.number().optional(),
	[videoEmbeddingScopeKey]: z.array(z.string()).optional(),
	duration: z.number().optional(),
});

export type TwelveLabsVideoEmbeddingMetadata = z.infer<
	typeof TwelveLabsVideoEmbeddingMetadataSchema
>;

// =============================================================================
// Video Embedding Response
// =============================================================================

/**
 * Video embedding data within task response
 */
export const TwelveLabsVideoEmbeddingSchema = z.object({
	metadata: TwelveLabsVideoEmbeddingMetadataSchema,
	segments: z.array(TwelveLabsEmbeddingSegmentSchema),
});

export type TwelveLabsVideoEmbedding = z.infer<typeof TwelveLabsVideoEmbeddingSchema>;

// =============================================================================
// Task Response
// =============================================================================

/**
 * Full task response (GET /embed/v2/tasks/{task_id})
 */
export const TwelveLabsTaskResponseSchema = z.object({
	[taskIdKey]: z.string(),
	[modelNameKey]: z.string().optional(),
	status: TwelveLabsTaskStatusSchema,
	[createdAtKey]: z.string().optional(),
	[updatedAtKey]: z.string().optional(),
	metadata: TwelveLabsVideoEmbeddingMetadataSchema.optional(),
	data: z.array(TwelveLabsEmbeddingSegmentSchema).nullable().optional(),
	[videoEmbeddingKey]: TwelveLabsVideoEmbeddingSchema.optional(),
});

export type TwelveLabsTaskResponse = z.infer<typeof TwelveLabsTaskResponseSchema>;

// =============================================================================
// Create Task Response
// =============================================================================

/**
 * Response from creating a task (POST /embed/v2/tasks)
 */
export const TwelveLabsCreateTaskResponseSchema = z.object({
	[taskIdKey]: z.string(),
	[modelNameKey]: z.string().optional(),
	status: TwelveLabsTaskStatusSchema.optional(),
});

export type TwelveLabsCreateTaskResponse = z.infer<typeof TwelveLabsCreateTaskResponseSchema>;

// =============================================================================
// Error Response
// =============================================================================

/**
 * TwelveLabs API error response
 */
export const TwelveLabsErrorResponseSchema = z.object({
	message: z.string().optional(),
	code: z.string().optional(),
	status: z.number().optional(),
});

export type TwelveLabsErrorResponse = z.infer<typeof TwelveLabsErrorResponseSchema>;
