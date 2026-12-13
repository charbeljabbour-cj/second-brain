/**
 * Vision Client API Schemas
 *
 * Validation schemas for OpenRouter/OpenAI-compatible vision API requests and responses.
 * The Gemini vision model is accessed via OpenRouter using the OpenAI chat completions format.
 */

import { z } from "zod";

const imageUrlKey = "image_url" as const;
const finishReasonKey = "finish_reason" as const;
const promptTokensKey = "prompt_tokens" as const;
const completionTokensKey = "completion_tokens" as const;
const totalTokensKey = "total_tokens" as const;

// =============================================================================
// Request Schemas (OpenAI-compatible content parts)
// =============================================================================

/**
 * Image URL content part for vision requests.
 * The url field carries a data URI: "data:image/jpeg;base64,..."
 */
export const ImageUrlPartSchema = z.object({
	type: z.literal("image_url"),
	[imageUrlKey]: z.object({
		url: z.string(),
	}),
});

export type ImageUrlPart = z.infer<typeof ImageUrlPartSchema>;

/**
 * Text content part
 */
export const TextPartSchema = z.object({
	type: z.literal("text"),
	text: z.string(),
});

export type TextPart = z.infer<typeof TextPartSchema>;

/**
 * Union of content parts (image or text)
 */
export const ContentPartSchema = z.union([ImageUrlPartSchema, TextPartSchema]);

export type ContentPart = z.infer<typeof ContentPartSchema>;

// =============================================================================
// Response Schemas (OpenAI-compatible chat completions)
// =============================================================================

/**
 * A single choice in an OpenAI chat completion response
 */
export const OpenRouterChoiceSchema = z.object({
	message: z.object({
		role: z.string(),
		content: z.string().nullable(),
	}),
	[finishReasonKey]: z.string().nullable().optional(),
	index: z.number().optional(),
});

export type OpenRouterChoice = z.infer<typeof OpenRouterChoiceSchema>;

/**
 * Token usage from the API
 */
export const OpenRouterUsageSchema = z.object({
	[promptTokensKey]: z.number(),
	[completionTokensKey]: z.number(),
	[totalTokensKey]: z.number(),
});

export type OpenRouterUsage = z.infer<typeof OpenRouterUsageSchema>;

/**
 * Full OpenAI-compatible chat completion response
 */
export const OpenRouterResponseSchema = z.object({
	id: z.string().optional(),
	choices: z.array(OpenRouterChoiceSchema),
	usage: OpenRouterUsageSchema.optional(),
	model: z.string().optional(),
});

export type OpenRouterResponse = z.infer<typeof OpenRouterResponseSchema>;

// =============================================================================
// Vision Description Schema (application-level contract — unchanged)
// =============================================================================

/**
 * Structured image description returned by the vision analysis
 */
export const ImageDescriptionSchema = z.object({
	description: z.string(),
	extractedText: z.string().optional(),
	objects: z.array(z.string()),
	layout: z.string().optional(),
	dominantColors: z.array(z.string()).optional(),
	imageType: z.enum([
		"photo",
		"screenshot",
		"diagram",
		"chart",
		"infographic",
		"illustration",
		"handwritten",
		"other",
	]),
});

export type ImageDescription = z.infer<typeof ImageDescriptionSchema>;

export const TableRepairCellSchema = z
	.object({
		text: z.string(),
		rowStart: z.number().int().nonnegative(),
		rowEnd: z.number().int().positive(),
		columnStart: z.number().int().nonnegative(),
		columnEnd: z.number().int().positive(),
		columnHeader: z.boolean(),
		rowHeader: z.boolean(),
	})
	.strict();

export const TableRepairTableSchema = z
	.object({
		title: z.string(),
		bbox: z
			.object({
				left: z.number().min(0).max(1),
				top: z.number().min(0).max(1),
				width: z.number().positive().max(1),
				height: z.number().positive().max(1),
			})
			.strict(),
		rowCount: z.number().int().positive().max(200),
		columnCount: z.number().int().positive().max(100),
		cells: z.array(TableRepairCellSchema).max(20_000),
		confidence: z.number().min(0).max(1),
	})
	.strict();

export const TableRepairResponseSchema = z
	.object({
		tables: z.array(TableRepairTableSchema).max(25),
		abstentionReason: z.string(),
	})
	.strict();

export type TableRepairCell = z.infer<typeof TableRepairCellSchema>;
export type TableRepairTable = z.infer<typeof TableRepairTableSchema>;
export type TableRepairResponse = z.infer<typeof TableRepairResponseSchema>;

// =============================================================================
// Error Schemas
// =============================================================================

/**
 * OpenRouter error response body
 */
export const OpenRouterErrorResponseSchema = z.object({
	error: z.object({
		message: z.string(),
		code: z.union([z.number(), z.string()]).optional(),
		type: z.string().optional(),
	}),
});

export type OpenRouterErrorResponse = z.infer<typeof OpenRouterErrorResponseSchema>;
