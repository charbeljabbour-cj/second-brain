/**
 * Reducto API Zod Schemas
 *
 * Validation schemas for Reducto document parsing API requests and responses.
 */

import { z } from "zod";

const chunkModeKey = "chunk_mode" as const;
const chunkSizeKey = "chunk_size" as const;
const embeddingOptimizedKey = "embedding_optimized" as const;
const summarizeFiguresKey = "summarize_figures" as const;
const tableOutputFormatKey = "table_output_format" as const;
const addPageMarkersKey = "add_page_markers" as const;
const mergeTablesKey = "merge_tables" as const;
const extractionModeKey = "extraction_mode" as const;
const pageRangeKey = "page_range" as const;
const returnImagesKey = "return_images" as const;
const imageUrlKey = "image_url" as const;
const numPagesKey = "num_pages" as const;
const jobIdKey = "job_id" as const;
const pdfUrlKey = "pdf_url" as const;
const fileIdKey = "file_id" as const;

function normalizeNonFiniteNumbers(value: unknown): unknown {
	if (typeof value === "number" && !Number.isFinite(value)) return undefined;
	if (Array.isArray(value)) return value.map(normalizeNonFiniteNumbers);
	if (typeof value !== "object" || value === null) return value;

	return Object.fromEntries(
		Object.entries(value).map(([key, nestedValue]) => [
			key,
			normalizeNonFiniteNumbers(nestedValue),
		]),
	);
}

const OptionalNullableStringSchema = z.preprocess(
	(value) => (value === null ? undefined : value),
	z.string().optional(),
);

const OptionalNumberLikeSchema = z.preprocess((value) => {
	if (value === null || value === undefined || value === "") return undefined;
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (trimmed.length === 0 || trimmed.toLowerCase() === "nan") return undefined;
		const parsed = Number(trimmed);
		return Number.isFinite(parsed) ? parsed : undefined;
	}
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : undefined;
}, z.number().optional());

// =============================================================================
// Request Schemas
// =============================================================================

/**
 * Chunking mode for document parsing
 */
export const ChunkModeSchema = z.enum([
	"variable",
	"section",
	"page",
	"disabled",
	"block",
	"page_sections",
]);

export type ChunkMode = z.infer<typeof ChunkModeSchema>;

/**
 * Table output format
 */
export const TableOutputFormatSchema = z.enum(["html", "json", "md", "jsonbbox", "dynamic", "csv"]);

export type TableOutputFormat = z.infer<typeof TableOutputFormatSchema>;

/**
 * Retrieval options
 */
export const RetrievalOptionsSchema = z.object({
	chunking: z
		.object({
			[chunkModeKey]: ChunkModeSchema,
		})
		.optional(),
	[chunkSizeKey]: z.number().optional(),
	[embeddingOptimizedKey]: z.boolean().optional(),
});

export type RetrievalOptions = z.infer<typeof RetrievalOptionsSchema>;

/**
 * Enhancement options
 */
export const EnhanceOptionsSchema = z.object({
	[summarizeFiguresKey]: z.boolean().optional(),
});

export type EnhanceOptions = z.infer<typeof EnhanceOptionsSchema>;

/**
 * Formatting options
 */
export const FormattingOptionsSchema = z.object({
	[tableOutputFormatKey]: TableOutputFormatSchema.optional(),
	[addPageMarkersKey]: z.boolean().optional(),
	[mergeTablesKey]: z.boolean().optional(),
});

export type FormattingOptions = z.infer<typeof FormattingOptionsSchema>;

/**
 * Settings options
 */
export const SettingsOptionsSchema = z.object({
	[extractionModeKey]: z.enum(["ocr", "hybrid"]).optional(),
	[pageRangeKey]: z.string().optional(),
	[returnImagesKey]: z.array(z.enum(["figure", "table"])).optional(),
});

export type SettingsOptions = z.infer<typeof SettingsOptionsSchema>;

/**
 * Parse request body
 */
export const ReductoParseRequestSchema = z.object({
	input: z.string(),
	enhance: EnhanceOptionsSchema.optional(),
	retrieval: RetrievalOptionsSchema.optional(),
	formatting: FormattingOptionsSchema.optional(),
	settings: SettingsOptionsSchema.optional(),
});

export type ReductoParseRequest = z.infer<typeof ReductoParseRequestSchema>;

// =============================================================================
// Response Schemas
// =============================================================================

export const ReductoUploadResponseSchema = z.object({
	[fileIdKey]: z.string(),
});

export type ReductoUploadResponse = z.infer<typeof ReductoUploadResponseSchema>;

/**
 * Block types in parsed output
 */
export const BlockTypeSchema = z.enum([
	"Header",
	"Footer",
	"Title",
	"SectionHeader",
	"PageNumber",
	"ListItem",
	"Figure",
	"Table",
	"KeyValue",
	"Text",
	"Comment",
	"Signature",
]);

export type BlockType = z.infer<typeof BlockTypeSchema>;

const BlockTypeAliases: Record<string, BlockType> = {
	"Section Header": "SectionHeader",
	"Page Number": "PageNumber",
	"List Item": "ListItem",
	"Key Value": "KeyValue",
};

const NormalizedBlockTypeSchema = z.preprocess((value) => {
	if (typeof value !== "string") return value;
	const trimmed = value.trim();
	return BlockTypeAliases[trimmed] ?? trimmed;
}, BlockTypeSchema);

/**
 * Bounding box for a block
 */
export const BoundingBoxSchema = z.object({
	left: z.coerce.number(),
	top: z.coerce.number(),
	width: z.coerce.number(),
	height: z.coerce.number(),
	page: z.coerce.number(),
});

export type BoundingBox = z.infer<typeof BoundingBoxSchema>;

/**
 * A parsed block from the document
 */
export const ParseBlockSchema = z.object({
	type: NormalizedBlockTypeSchema,
	content: z.string(),
	bbox: BoundingBoxSchema.optional(),
	[imageUrlKey]: OptionalNullableStringSchema,
	confidence: OptionalNumberLikeSchema,
});

export type ParseBlock = z.infer<typeof ParseBlockSchema>;

/**
 * A chunk from the parsed document
 */
export const ParseChunkSchema = z.object({
	content: z.string(),
	embed: z.string().optional(),
	enriched: OptionalNullableStringSchema,
	blocks: z.array(ParseBlockSchema),
});

export type ParseChunk = z.infer<typeof ParseChunkSchema>;

/**
 * Usage information from the parse response
 */
export const UsageSchema = z.object({
	[numPagesKey]: z.coerce.number(),
	credits: z.coerce.number().optional(),
});

export type Usage = z.infer<typeof UsageSchema>;

/**
 * Full result from synchronous parsing
 */
export const FullResultSchema = z.preprocess(
	normalizeNonFiniteNumbers,
	z.object({
		type: z.literal("full").optional(),
		chunks: z.array(ParseChunkSchema),
	}),
);

export type FullResult = z.infer<typeof FullResultSchema>;

/**
 * URL result for large documents (content available via presigned URL)
 */
export const UrlResultSchema = z.object({
	url: z.string(),
	type: z.literal("url"),
});

export type UrlResult = z.infer<typeof UrlResultSchema>;

/**
 * Parse response body (synchronous)
 */
export const ReductoParseResponseSchema = z.preprocess(
	normalizeNonFiniteNumbers,
	z.object({
		[jobIdKey]: z.string(),
		duration: z.coerce.number(),
		[pdfUrlKey]: OptionalNullableStringSchema,
		usage: UsageSchema.optional(),
		result: z.union([FullResultSchema, UrlResultSchema]),
	}),
);

export type ReductoParseResponse = z.infer<typeof ReductoParseResponseSchema>;

/**
 * Async parse response
 */
export const ReductoAsyncParseResponseSchema = z.object({
	[jobIdKey]: z.string(),
});

export type ReductoAsyncParseResponse = z.infer<typeof ReductoAsyncParseResponseSchema>;

/**
 * Job status response (for polling async jobs)
 */
export const ReductoJobStatusSchema = z.object({
	status: z.enum(["pending", "processing", "completed", "failed"]),
	result: z.union([FullResultSchema, UrlResultSchema]).optional(),
	duration: z.number().optional(),
	usage: UsageSchema.optional(),
	error: z.string().optional(),
});

export type ReductoJobStatus = z.infer<typeof ReductoJobStatusSchema>;

// =============================================================================
// Error Schemas
// =============================================================================

/**
 * Reducto error response
 */
export const ReductoErrorSchema = z.object({
	detail: z.string().optional(),
	message: z.string().optional(),
});

export type ReductoErrorResponse = z.infer<typeof ReductoErrorSchema>;
