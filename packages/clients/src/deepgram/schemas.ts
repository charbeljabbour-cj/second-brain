/**
 * Deepgram API Zod Schemas
 *
 * Validation schemas for Deepgram pre-recorded transcription API responses.
 */

import { z } from "zod";

const punctuatedWordKey = "punctuated_word" as const;
const speakerConfidenceKey = "speaker_confidence" as const;
const numWordsKey = "num_words" as const;
const transactionKeyKey = "transaction_key" as const;
const requestIdKey = "request_id" as const;
const modelInfoKey = "model_info" as const;
const smartFormatKey = "smart_format" as const;
const detectLanguageKey = "detect_language" as const;
const errCodeKey = "err_code" as const;
const errMessageKey = "err_msg" as const;

// =============================================================================
// Word-Level Data
// =============================================================================

/**
 * Individual word with timing and confidence
 */
export const DeepgramWordSchema = z.object({
	word: z.string(),
	start: z.number(),
	end: z.number(),
	confidence: z.number(),
	[punctuatedWordKey]: z.string().optional(),
	speaker: z.number().optional(),
	[speakerConfidenceKey]: z.number().optional(),
});

export type DeepgramWord = z.infer<typeof DeepgramWordSchema>;

// =============================================================================
// Utterance Data (speaker-segmented)
// =============================================================================

/**
 * Utterance with speaker label and timing
 */
export const DeepgramUtteranceSchema = z.object({
	start: z.number(),
	end: z.number(),
	confidence: z.number(),
	channel: z.number(),
	transcript: z.string(),
	words: z.array(DeepgramWordSchema),
	speaker: z.number().optional(),
	id: z.string().optional(),
});

export type DeepgramUtterance = z.infer<typeof DeepgramUtteranceSchema>;

// =============================================================================
// Paragraph Data
// =============================================================================

/**
 * Sentence within a paragraph
 */
export const DeepgramSentenceSchema = z.object({
	text: z.string(),
	start: z.number(),
	end: z.number(),
});

export type DeepgramSentence = z.infer<typeof DeepgramSentenceSchema>;

/**
 * Paragraph containing sentences
 */
export const DeepgramParagraphSchema = z.object({
	sentences: z.array(DeepgramSentenceSchema),
	speaker: z.number().optional(),
	[numWordsKey]: z.number().optional(),
	start: z.number().optional(),
	end: z.number().optional(),
});

export type DeepgramParagraph = z.infer<typeof DeepgramParagraphSchema>;

/**
 * Paragraphs wrapper
 */
export const DeepgramParagraphsSchema = z.object({
	transcript: z.string().optional(),
	paragraphs: z.array(DeepgramParagraphSchema),
});

export type DeepgramParagraphs = z.infer<typeof DeepgramParagraphsSchema>;

// =============================================================================
// Channel Alternative
// =============================================================================

/**
 * A single transcription alternative for a channel
 */
export const DeepgramAlternativeSchema = z.object({
	transcript: z.string(),
	confidence: z.number(),
	words: z.array(DeepgramWordSchema),
	paragraphs: DeepgramParagraphsSchema.optional(),
});

export type DeepgramAlternative = z.infer<typeof DeepgramAlternativeSchema>;

// =============================================================================
// Channel
// =============================================================================

/**
 * A single audio channel's transcription results
 */
export const DeepgramChannelSchema = z.object({
	alternatives: z.array(DeepgramAlternativeSchema),
});

export type DeepgramChannel = z.infer<typeof DeepgramChannelSchema>;

// =============================================================================
// Metadata
// =============================================================================

/**
 * Request metadata from Deepgram response
 */
export const DeepgramMetadataSchema = z.object({
	[transactionKeyKey]: z.string().optional(),
	[requestIdKey]: z.string(),
	sha256: z.string().optional(),
	created: z.string().optional(),
	duration: z.number(),
	channels: z.number(),
	models: z.array(z.string()).optional(),
	[modelInfoKey]: z.record(z.string(), z.unknown()).optional(),
});

export type DeepgramMetadata = z.infer<typeof DeepgramMetadataSchema>;

// =============================================================================
// Full Response
// =============================================================================

/**
 * Deepgram pre-recorded transcription results
 */
export const DeepgramResultsSchema = z.object({
	channels: z.array(DeepgramChannelSchema),
	utterances: z.array(DeepgramUtteranceSchema).optional(),
});

export type DeepgramResults = z.infer<typeof DeepgramResultsSchema>;

/**
 * Full Deepgram pre-recorded transcription response
 */
export const DeepgramTranscriptionResponseSchema = z.object({
	metadata: DeepgramMetadataSchema,
	results: DeepgramResultsSchema,
});

export type DeepgramTranscriptionResponse = z.infer<typeof DeepgramTranscriptionResponseSchema>;

// =============================================================================
// Request Types
// =============================================================================

/**
 * Query parameters for Deepgram pre-recorded API
 */
export const DeepgramTranscriptionOptionsSchema = z.object({
	model: z.string().default("nova-3"),
	language: z.string().optional(),
	[smartFormatKey]: z.boolean().default(true),
	punctuate: z.boolean().default(true),
	diarize: z.boolean().default(true),
	utterances: z.boolean().default(true),
	[detectLanguageKey]: z.boolean().optional(),
	keywords: z.array(z.string()).optional(),
});

export type DeepgramTranscriptionOptions = z.infer<typeof DeepgramTranscriptionOptionsSchema>;

// =============================================================================
// Error Schemas
// =============================================================================

/**
 * Deepgram error response
 */
export const DeepgramErrorSchema = z.object({
	[errCodeKey]: z.string().optional(),
	[errMessageKey]: z.string().optional(),
	message: z.string().optional(),
});

export type DeepgramErrorResponse = z.infer<typeof DeepgramErrorSchema>;
