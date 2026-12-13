/**
 * Readwise API Zod Schemas
 *
 * Validation schemas for Readwise Reader and Highlights API responses.
 */

import { z } from "zod";

const siteNameKey = "site_name" as const;
const wordCountKey = "word_count" as const;
const createdAtKey = "created_at" as const;
const updatedAtKey = "updated_at" as const;
const publishedDateKey = "published_date" as const;
const imageUrlKey = "image_url" as const;
const sourceUrlKey = "source_url" as const;
const rawSourceUrlKey = "raw_source_url" as const;
const htmlContentKey = "html_content" as const;
const readingProgressKey = "reading_progress" as const;
const firstOpenedAtKey = "first_opened_at" as const;
const lastOpenedAtKey = "last_opened_at" as const;
const savedAtKey = "saved_at" as const;
const lastMovedAtKey = "last_moved_at" as const;
const parentIdKey = "parent_id" as const;
const sourceTypeKey = "source_type" as const;
const locationTypeKey = "location_type" as const;
const highlightUrlKey = "highlight_url" as const;
const highlightedAtKey = "highlighted_at" as const;
const bookIdKey = "book_id" as const;
const modifiedHighlightsKey = "modified_highlights" as const;
const nextPageCursorKey = "nextPageCursor" as const;
const userBookIdKey = "user_book_id" as const;
const readwiseUrlKey = "readwise_url" as const;
const uniqueUrlKey = "unique_url" as const;

// =============================================================================
// Reader API Schemas
// =============================================================================

/**
 * Document from Reader API
 * https://readwise.io/reader_api
 */
export const ReaderDocumentSchema = z.object({
	id: z.string(),
	url: z.string().url(),
	title: z.string(),
	author: z.string().nullable(),
	source: z.string().nullable(),
	category: z.enum([
		"article",
		"email",
		"rss",
		"highlight",
		"note",
		"pdf",
		"epub",
		"tweet",
		"video",
	]),
	location: z.enum(["new", "later", "shortlist", "archive", "feed"]),
	tags: z
		.record(
			z.string(),
			z.object({
				name: z.string(),
				type: z.string().optional(),
				created: z.union([z.string(), z.number()]).optional(),
			}),
		)
		.default({}),
	[siteNameKey]: z.string().nullable(),
	[wordCountKey]: z.number().nullable(),
	[createdAtKey]: z.string().transform((s) => new Date(s)),
	[updatedAtKey]: z.string().transform((s) => new Date(s)),
	[publishedDateKey]: z
		.string()
		.nullable()
		.transform((s) => (s ? new Date(s) : null)),
	summary: z.string().nullable(),
	[imageUrlKey]: z.string().nullable(),
	[sourceUrlKey]: z.string().nullable().optional(),
	[rawSourceUrlKey]: z.string().nullable().optional(),
	content: z.string().nullable(),
	[htmlContentKey]: z.string().nullable().optional(),
	[readingProgressKey]: z.number().min(0).max(1).default(0),
	[firstOpenedAtKey]: z
		.string()
		.nullable()
		.transform((s) => (s ? new Date(s) : null)),
	[lastOpenedAtKey]: z
		.string()
		.nullable()
		.transform((s) => (s ? new Date(s) : null)),
	[savedAtKey]: z.string().transform((s) => new Date(s)),
	[lastMovedAtKey]: z.string().transform((s) => new Date(s)),
	notes: z.string().nullable(),
	[parentIdKey]: z.string().nullable(),
});

export type ReaderDocumentResponse = z.infer<typeof ReaderDocumentSchema>;

/**
 * List response from Reader API
 */
export const ReaderListResponseSchema = z.object({
	results: z.array(ReaderDocumentSchema),
	nextPageCursor: z.string().nullable(),
	count: z.number().default(0),
});

export type ReaderListResponse = z.infer<typeof ReaderListResponseSchema>;

// =============================================================================
// Readwise Highlights API Schemas
// =============================================================================

/**
 * Highlight from Readwise API
 * https://readwise.io/api_deets
 */
export const ReadwiseHighlightSchema = z.object({
	id: z.number().transform((n) => n.toString()),
	text: z.string(),
	url: z.string().nullable(),
	note: z.string().nullable(),
	location: z.number().nullable(),
	[locationTypeKey]: z.string().nullable(),
	[highlightedAtKey]: z
		.string()
		.nullable()
		.transform((s) => (s ? new Date(s) : null)),
	[createdAtKey]: z.string().transform((s) => new Date(s)),
	updated: z.string().transform((s) => new Date(s)),
	[readwiseUrlKey]: z.string().nullable().default(null),
	tags: z
		.array(
			z.object({
				id: z.number(),
				name: z.string(),
			}),
		)
		.default([]),
	[bookIdKey]: z
		.number()
		.nullable()
		.transform((n) => (n !== null ? n.toString() : null)),
});

export type ReadwiseHighlightResponse = z.infer<typeof ReadwiseHighlightSchema>;

/**
 * List response from Readwise Highlights API
 */
export const ReadwiseListResponseSchema = z.object({
	results: z.array(ReadwiseHighlightSchema),
	count: z.number(),
	next: z.string().nullable(),
	previous: z.string().nullable(),
});

export type ReadwiseListResponse = z.infer<typeof ReadwiseListResponseSchema>;

/**
 * Highlight nested inside the recommended Readwise Export response.
 */
export const ReadwiseExportHighlightSchema = z.object({
	id: z.number().transform((n) => n.toString()),
	["is_deleted"]: z.boolean().default(false),
	text: z.string(),
	location: z.number().nullable(),
	[locationTypeKey]: z.string().nullable(),
	note: z.string().nullable(),
	[highlightedAtKey]: z
		.string()
		.nullable()
		.transform((s) => (s ? new Date(s) : null)),
	[createdAtKey]: z.string().transform((s) => new Date(s)),
	[updatedAtKey]: z.string().transform((s) => new Date(s)),
	url: z.string().nullable(),
	[readwiseUrlKey]: z.string().nullable().default(null),
	tags: z
		.array(
			z.object({
				id: z.number().optional(),
				name: z.string(),
			}),
		)
		.default([]),
	[bookIdKey]: z.number().transform((n) => n.toString()),
});

export const ReadwiseExportBookSchema = z.object({
	[userBookIdKey]: z.number().transform((n) => n.toString()),
	["is_deleted"]: z.boolean().default(false),
	title: z.string(),
	author: z.string().nullable(),
	source: z.string().nullable(),
	category: z.string().nullable(),
	[sourceUrlKey]: z.string().nullable().default(null),
	[uniqueUrlKey]: z.string().nullable().default(null),
	[readwiseUrlKey]: z.string().nullable().default(null),
	highlights: z.array(ReadwiseExportHighlightSchema).default([]),
});

export const ReadwiseExportResponseSchema = z.object({
	count: z.number(),
	[nextPageCursorKey]: z
		.union([z.string(), z.number().transform((value) => value.toString())])
		.nullable(),
	results: z.array(ReadwiseExportBookSchema),
});

export type ReadwiseExportBookResponse = z.infer<typeof ReadwiseExportBookSchema>;
export type ReadwiseExportHighlightResponse = z.infer<typeof ReadwiseExportHighlightSchema>;
export type ReadwiseExportResponse = z.infer<typeof ReadwiseExportResponseSchema>;

/**
 * Create highlight request body
 */
export const CreateHighlightRequestSchema = z.object({
	text: z.string(),
	title: z.string().optional(),
	author: z.string().optional(),
	[sourceUrlKey]: z.string().url().optional(),
	[sourceTypeKey]: z.string().optional(),
	category: z.string().optional(),
	note: z.string().optional(),
	location: z.number().optional(),
	[locationTypeKey]: z.string().optional(),
	[highlightedAtKey]: z.string().optional(),
	[highlightUrlKey]: z.string().optional(),
});

export type CreateHighlightRequest = z.input<typeof CreateHighlightRequestSchema>;

/**
 * Batch create highlights request body
 */
export const BatchCreateHighlightsRequestSchema = z.object({
	highlights: z.array(CreateHighlightRequestSchema),
});

/**
 * Batch create response
 *
 * The Readwise v2 POST /highlights/ endpoint returns a flat array of **Book**
 * objects (one per distinct source/title), NOT individual Highlight objects.
 * Each book entry has a `modified_highlights` array with the actual numeric
 * Readwise highlight IDs for the highlights that were created/updated.
 *
 * Example: [{ id: 58477193, modified_highlights: [990394956, 990394957], ... }]
 */
export const BatchCreateResponseSchema = z.array(
	z
		.object({
			id: z.number(),
			[modifiedHighlightsKey]: z.array(z.number()).default([]),
		})
		.passthrough(),
);

export type BatchCreateResponse = z.infer<typeof BatchCreateResponseSchema>;
