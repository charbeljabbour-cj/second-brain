/**
 * Deepgram Clients
 *
 * Exports for Deepgram Transcription API client.
 */

// Transcription Client
export { DeepgramTranscriptionClient, createDeepgramClient } from "./deepgram-client.ts";

// Errors
export {
	type DeepgramError,
	type TranscriptionError,
	type DeepgramRateLimitError,
	type DeepgramAuthError,
	transcriptionError,
	deepgramRateLimitError,
	deepgramAuthError,
} from "./errors.ts";

// Schemas (for testing and validation)
export {
	DeepgramTranscriptionResponseSchema,
	DeepgramResultsSchema,
	DeepgramChannelSchema,
	DeepgramAlternativeSchema,
	DeepgramWordSchema,
	DeepgramUtteranceSchema,
	DeepgramParagraphSchema,
	DeepgramParagraphsSchema,
	DeepgramSentenceSchema,
	DeepgramMetadataSchema,
	DeepgramTranscriptionOptionsSchema,
	DeepgramErrorSchema,
	type DeepgramTranscriptionResponse,
	type DeepgramResults,
	type DeepgramChannel,
	type DeepgramAlternative,
	type DeepgramWord,
	type DeepgramUtterance,
	type DeepgramParagraph,
	type DeepgramParagraphs,
	type DeepgramSentence,
	type DeepgramMetadata,
	type DeepgramTranscriptionOptions,
	type DeepgramErrorResponse,
} from "./schemas.ts";
