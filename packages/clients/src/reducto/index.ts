/**
 * Reducto Clients
 *
 * Exports for Reducto document parsing API client.
 */

// Client
export {
	ReductoClient,
	createReductoClient,
	type DocumentParseResult,
	type ParseOptions,
} from "./reducto-client.ts";

// Errors
export {
	type ReductoError,
	type ReductoParseError,
	type ReductoRateLimitError,
	type ReductoAuthError,
	type ReductoTimeoutError,
	reductoParseError,
	reductoRateLimitError,
	reductoAuthError,
	reductoTimeoutError,
} from "./errors.ts";

// Schemas (for testing and validation)
export {
	ReductoParseResponseSchema,
	ReductoAsyncParseResponseSchema,
	ReductoJobStatusSchema,
	ReductoParseRequestSchema,
	FullResultSchema,
	ParseChunkSchema,
	ParseBlockSchema,
	BoundingBoxSchema,
	BlockTypeSchema,
	UsageSchema,
	ChunkModeSchema,
	TableOutputFormatSchema,
	ReductoErrorSchema,
	type ReductoParseResponse,
	type ReductoAsyncParseResponse,
	type ReductoJobStatus,
	type ReductoParseRequest,
	type FullResult,
	type ParseChunk,
	type ParseBlock,
	type BoundingBox,
	type BlockType,
	type Usage,
	type ChunkMode,
	type TableOutputFormat,
	type ReductoErrorResponse,
} from "./schemas.ts";

export {
	ReductoDocumentParser,
	createReductoDocumentParser,
} from "./document-parser-adapter.ts";
