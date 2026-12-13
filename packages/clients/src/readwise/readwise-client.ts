/**
 * Readwise Highlights API Client
 *
 * Implements IReadwiseClient interface for managing highlights in Readwise.
 * Includes rate limiting, Zod validation, and exponential backoff.
 */

import type { ReadwiseApiError as ReadwiseApiErrorType } from "@my-second-brain/app/errors";
import type {
	BatchCreateResult,
	CreateHighlightInput,
	IReadwiseClient,
	ReadwiseHighlight,
	ReadwiseListOptions,
	ReadwiseListResult,
} from "@my-second-brain/app/ports/readwise";
import { type Result, err, ok } from "@my-second-brain/shared";
import {
	type ReadwiseError,
	readwiseApiError,
	readwiseAuthError,
	readwiseRateLimitError,
} from "./errors.ts";
import {
	BatchCreateResponseSchema,
	type ReadwiseExportBookResponse,
	type ReadwiseExportHighlightResponse,
	ReadwiseExportResponseSchema,
	type ReadwiseHighlightResponse,
	ReadwiseHighlightSchema,
	ReadwiseListResponseSchema,
} from "./schemas.ts";

// =============================================================================
// Configuration
// =============================================================================

const READWISE_API_BASE = "https://readwise.io/api/v2";
const DEFAULT_PAGE_SIZE = 100;
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const authorizationHeader = "Authorization";
const sourceUrlKey = "source_url" as const;
const sourceTypeKey = "source_type" as const;
const locationTypeKey = "location_type" as const;
const highlightUrlKey = "highlight_url" as const;
const highlightedAtKey = "highlighted_at" as const;

interface ReadwiseClientConfig {
	readonly token: string;
	readonly baseUrl?: string;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
}

// =============================================================================
// Client Implementation
// =============================================================================

export class ReadwiseClient implements IReadwiseClient {
	private readonly token: string;
	private readonly baseUrl: string;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;

	constructor(config: ReadwiseClientConfig) {
		this.token = config.token;
		this.baseUrl = config.baseUrl ?? READWISE_API_BASE;
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
	}

	// ---------------------------------------------------------------------------
	// IReadwiseClient Implementation
	// ---------------------------------------------------------------------------

	async createHighlight(
		input: CreateHighlightInput,
	): Promise<Result<ReadwiseHighlight, ReadwiseApiErrorType>> {
		const url = `${this.baseUrl}/highlights/`;

		const body = transformCreateInput(input);

		const response = await this.fetchWithRetry(url, {
			method: "POST",
			body: JSON.stringify({ highlights: [body] }),
			headers: {
				"Content-Type": "application/json",
			},
		});

		if (!response.ok) {
			return err(mapToReadwiseApiError(response.error));
		}

		// Readwise returns a flat array even for single creates
		const parseResult = BatchCreateResponseSchema.safeParse(response.value);
		if (!parseResult.success) {
			return err({
				code: "READWISE_API_ERROR",
				message: `Failed to parse create response: ${parseResult.error.message}`,
				cause: parseResult.error,
			});
		}

		// The API returns a Book object, not the Highlight itself.
		// Extract the highlight ID from modified_highlights and fetch the full object.
		const book = parseResult.data[0];
		if (book === undefined) {
			return err({
				code: "READWISE_API_ERROR",
				message: "No book entry returned from create operation",
			});
		}

		const hlId = book.modified_highlights[0];
		if (hlId === undefined) {
			return err({
				code: "READWISE_API_ERROR",
				message: "No highlight ID in modified_highlights from create response",
			});
		}

		const fetchResult = await this.getHighlight(hlId.toString());
		if (!fetchResult.ok) {
			return err(fetchResult.error);
		}
		if (fetchResult.value === null) {
			return err({
				code: "READWISE_API_ERROR",
				message: `Created highlight ${hlId} not found on subsequent fetch`,
			});
		}

		return ok(fetchResult.value);
	}

	async createHighlightsBatch(
		inputs: readonly CreateHighlightInput[],
	): Promise<Result<BatchCreateResult, ReadwiseApiErrorType>> {
		const url = `${this.baseUrl}/highlights/`;

		const body = {
			highlights: inputs.map(transformCreateInput),
		};

		const response = await this.fetchWithRetry(url, {
			method: "POST",
			body: JSON.stringify(body),
			headers: {
				"Content-Type": "application/json",
			},
		});

		if (!response.ok) {
			return err(mapToReadwiseApiError(response.error));
		}

		const parseResult = BatchCreateResponseSchema.safeParse(response.value);
		if (!parseResult.success) {
			return err({
				code: "READWISE_API_ERROR",
				message: `Failed to parse batch create response: ${parseResult.error.message}`,
				cause: parseResult.error,
			});
		}

		// The API returns an array of Book objects. Each Book has a
		// `modified_highlights` array containing the IDs of the created/updated
		// highlights for that book. Flatten across all books to get the full
		// ordered list of Readwise highlight IDs.
		const highlightIds = parseResult.data
			.flatMap((book) => book.modified_highlights)
			.map((id) => id.toString());

		return ok({
			highlightIds,
			errors: [],
		});
	}

	async fetchAllHighlights(
		options?: Omit<ReadwiseListOptions, "page">,
	): Promise<Result<readonly ReadwiseHighlight[], ReadwiseApiErrorType>> {
		const highlights: ReadwiseHighlight[] = [];
		let pageCursor: string | null = null;

		while (true) {
			const params = new URLSearchParams();
			if (options?.updatedAfter !== undefined) {
				params.set("updatedAfter", options.updatedAfter.toISOString());
			}
			if (options?.bookIds !== undefined && options.bookIds.length > 0) {
				params.set("ids", options.bookIds.join(","));
			} else if (options?.bookId !== undefined) {
				params.set("ids", options.bookId);
			}
			if (pageCursor !== null) params.set("pageCursor", pageCursor);

			const response = await this.fetchWithRetry(`${this.baseUrl}/export/?${params.toString()}`);
			if (!response.ok) return err(mapToReadwiseApiError(response.error));

			const parsed = ReadwiseExportResponseSchema.safeParse(response.value);
			if (!parsed.success) {
				return err({
					code: "READWISE_API_ERROR",
					message: `Failed to parse export response: ${parsed.error.message}`,
					cause: parsed.error,
				});
			}

			for (const book of parsed.data.results) {
				if (book.is_deleted) continue;
				for (const highlight of book.highlights) {
					if (!highlight.is_deleted) highlights.push(transformExportHighlight(book, highlight));
				}
			}

			pageCursor = parsed.data.nextPageCursor;
			if (pageCursor === null) break;
		}

		return ok(highlights);
	}

	async listHighlights(
		options?: ReadwiseListOptions,
	): Promise<Result<ReadwiseListResult, ReadwiseApiErrorType>> {
		const params = new URLSearchParams();

		if (options?.bookId !== undefined) {
			params.set("book_id", options.bookId);
		}

		if (options?.updatedAfter !== undefined) {
			params.set("updated__gt", options.updatedAfter.toISOString());
		}

		const pageSize = options?.pageSize ?? DEFAULT_PAGE_SIZE;
		params.set("page_size", pageSize.toString());

		if (options?.page !== undefined) {
			params.set("page", options.page.toString());
		}

		const url = `${this.baseUrl}/highlights/?${params.toString()}`;
		const response = await this.fetchWithRetry(url);

		if (!response.ok) {
			return err(mapToReadwiseApiError(response.error));
		}

		const parseResult = ReadwiseListResponseSchema.safeParse(response.value);
		if (!parseResult.success) {
			return err({
				code: "READWISE_API_ERROR",
				message: `Failed to parse list response: ${parseResult.error.message}`,
				cause: parseResult.error,
			});
		}

		const data = parseResult.data;

		return ok({
			highlights: data.results.map(transformHighlight),
			count: data.count,
			next: data.next,
			previous: data.previous,
		});
	}

	async getHighlight(id: string): Promise<Result<ReadwiseHighlight | null, ReadwiseApiErrorType>> {
		const url = `${this.baseUrl}/highlights/${encodeURIComponent(id)}/`;
		const response = await this.fetchWithRetry(url);

		if (!response.ok) {
			// Check for 404 - highlight not found
			if (
				response.error.code === "READWISE_API_ERROR" &&
				(response.error as ReadwiseError & { statusCode?: number }).statusCode === 404
			) {
				return ok(null);
			}
			return err(mapToReadwiseApiError(response.error));
		}

		const parseResult = ReadwiseHighlightSchema.safeParse(response.value);
		if (!parseResult.success) {
			return err({
				code: "READWISE_API_ERROR",
				message: `Failed to parse highlight: ${parseResult.error.message}`,
				cause: parseResult.error,
			});
		}

		return ok(transformHighlight(parseResult.data));
	}

	async updateHighlight(
		id: string,
		input: Partial<CreateHighlightInput>,
	): Promise<Result<ReadwiseHighlight, ReadwiseApiErrorType>> {
		const url = `${this.baseUrl}/highlights/${encodeURIComponent(id)}/`;

		const body = transformUpdateInput(input);

		const response = await this.fetchWithRetry(url, {
			method: "PATCH",
			body: JSON.stringify(body),
			headers: {
				"Content-Type": "application/json",
			},
		});

		if (!response.ok) {
			return err(mapToReadwiseApiError(response.error));
		}

		const parseResult = ReadwiseHighlightSchema.safeParse(response.value);
		if (!parseResult.success) {
			return err({
				code: "READWISE_API_ERROR",
				message: `Failed to parse updated highlight: ${parseResult.error.message}`,
				cause: parseResult.error,
			});
		}

		return ok(transformHighlight(parseResult.data));
	}

	async deleteHighlight(id: string): Promise<Result<boolean, ReadwiseApiErrorType>> {
		const url = `${this.baseUrl}/highlights/${encodeURIComponent(id)}/`;
		const response = await this.fetchWithRetry(url, { method: "DELETE" });

		if (!response.ok) {
			return err(mapToReadwiseApiError(response.error));
		}

		return ok(true);
	}

	async addTags(
		highlightId: string,
		tags: readonly string[],
	): Promise<Result<ReadwiseHighlight, ReadwiseApiErrorType>> {
		const url = `${this.baseUrl}/highlights/${encodeURIComponent(highlightId)}/tags/`;
		const normalizedTags = [...new Set(tags.map((value) => value.trim()).filter(Boolean))];
		for (const tag of normalizedTags) {
			const response = await this.fetchWithRetry(url, {
				method: "POST",
				body: JSON.stringify({ name: tag }),
				headers: { "Content-Type": "application/json" },
			});
			if (!response.ok) {
				const tagError = mapToReadwiseApiError(response.error);
				if (!isDuplicateTagError(tagError.message)) return err(tagError);

				const existing = await this.getHighlight(highlightId);
				if (!existing.ok) return existing;
				if (existing.value === null || !existing.value.tags.includes(tag)) return err(tagError);
			}
		}

		const result = await this.getHighlight(highlightId);
		if (!result.ok) return result;
		if (result.value === null) {
			return err({
				code: "READWISE_API_ERROR",
				message: "Highlight not found after adding tags",
			});
		}
		const missingTag = normalizedTags.find((tag) => !result.value?.tags.includes(tag));
		if (missingTag !== undefined) {
			return err({
				code: "READWISE_API_ERROR",
				message: `Highlight tag was not attached: ${missingTag}`,
			});
		}
		return ok(result.value);
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private async fetchWithRetry(
		url: string,
		init?: RequestInit,
	): Promise<Result<unknown, ReadwiseError>> {
		let lastError: ReadwiseError | undefined;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				const response = await fetch(url, {
					...init,
					headers: {
						...init?.headers,
						[authorizationHeader]: `Token ${this.token}`,
					},
				});

				// Handle rate limiting
				if (response.status === 429) {
					const retryAfter = response.headers.get("Retry-After");
					const retryAfterMs = retryAfter
						? Number.parseInt(retryAfter, 10) * 1000
						: this.baseDelayMs * 2 ** attempt;

					if (attempt < this.maxRetries - 1) {
						await this.delay(retryAfterMs);
						continue;
					}

					return err(readwiseRateLimitError(retryAfterMs));
				}

				// Handle authentication errors
				if (response.status === 401 || response.status === 403) {
					return err(readwiseAuthError());
				}

				// Handle DELETE success (204 No Content)
				if (response.status === 204) {
					return ok(true);
				}

				// Handle other HTTP errors
				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err(readwiseApiError(`Readwise API error: ${errorText}`, response.status));
				}

				// Parse JSON response
				const data = await response.json();
				return ok(data);
			} catch (error) {
				lastError = readwiseApiError(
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

		return err(lastError ?? readwiseApiError("Max retries exceeded"));
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

function isDuplicateTagError(message: string): boolean {
	return /tag with this name already exists/i.test(message);
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Transform API response to domain-friendly format
 */
function transformHighlight(highlight: ReadwiseHighlightResponse): ReadwiseHighlight {
	return {
		id: highlight.id,
		text: highlight.text,
		title: null,
		author: null,
		sourceUrl: null,
		sourceType: null,
		category: null,
		note: highlight.note,
		location: highlight.location,
		locationType: highlight.location_type,
		highlightUrl: highlight.url ?? highlight.readwise_url,
		highlightedAt: highlight.highlighted_at,
		createdAt: highlight.created_at,
		updatedAt: highlight.updated,
		tags: highlight.tags.map((t) => t.name),
		bookId: highlight.book_id,
	};
}

function transformExportHighlight(
	book: ReadwiseExportBookResponse,
	highlight: ReadwiseExportHighlightResponse,
): ReadwiseHighlight {
	return {
		id: highlight.id,
		text: highlight.text,
		title: book.title,
		author: book.author,
		sourceUrl: firstNonEmpty(book.source_url, book.unique_url, book.readwise_url),
		sourceType: book.source,
		category: book.category,
		note: highlight.note,
		location: highlight.location,
		locationType: highlight.location_type,
		highlightUrl: firstNonEmpty(highlight.url, highlight.readwise_url),
		highlightedAt: highlight.highlighted_at,
		createdAt: highlight.created_at,
		updatedAt: highlight.updated_at,
		tags: highlight.tags.map((tag) => tag.name),
		bookId: highlight.book_id,
	};
}

function firstNonEmpty(...values: readonly (string | null)[]): string | null {
	return values.find((value) => value !== null && value.trim().length > 0) ?? null;
}

/**
 * Transform create input to API format
 */
function transformCreateInput(input: CreateHighlightInput): Record<string, unknown> {
	return {
		text: input.text,
		...(input.title !== undefined && { title: input.title }),
		...(input.author !== undefined && { author: input.author }),
		...(input.sourceUrl !== undefined && { [sourceUrlKey]: input.sourceUrl }),
		...(input.sourceType !== undefined && { [sourceTypeKey]: input.sourceType }),
		...(input.category !== undefined && { category: input.category }),
		...(input.note !== undefined && { note: input.note }),
		...(input.location !== undefined && { location: input.location }),
		...(input.locationType !== undefined && { [locationTypeKey]: input.locationType }),
		...(input.highlightedAt !== undefined && {
			[highlightedAtKey]: input.highlightedAt.toISOString(),
		}),
		...(input.highlightUrl !== undefined && { [highlightUrlKey]: input.highlightUrl }),
	};
}

/**
 * Transform update input to API format (partial)
 */
function transformUpdateInput(input: Partial<CreateHighlightInput>): Record<string, unknown> {
	const result: Record<string, unknown> = {};

	if (input.text !== undefined) result["text"] = input.text;
	if (input.title !== undefined) result["title"] = input.title;
	if (input.author !== undefined) result["author"] = input.author;
	if (input.sourceUrl !== undefined) result[sourceUrlKey] = input.sourceUrl;
	if (input.sourceType !== undefined) result[sourceTypeKey] = input.sourceType;
	if (input.category !== undefined) result["category"] = input.category;
	if (input.note !== undefined) result["note"] = input.note;
	if (input.location !== undefined) result["location"] = input.location;
	if (input.locationType !== undefined) result[locationTypeKey] = input.locationType;
	if (input.highlightedAt !== undefined)
		result[highlightedAtKey] = input.highlightedAt.toISOString();
	if (input.highlightUrl !== undefined) result[highlightUrlKey] = input.highlightUrl;

	return result;
}

/**
 * Map internal error to ReadwiseApiError
 */
function mapToReadwiseApiError(error: ReadwiseError): ReadwiseApiErrorType {
	return {
		code: "READWISE_API_ERROR",
		message: error.message,
		...(error.code === "READWISE_API_ERROR" && {
			statusCode: (error as { statusCode?: number }).statusCode,
		}),
		cause: error.cause,
	};
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a Readwise client instance
 */
export function createReadwiseClient(token: string): IReadwiseClient {
	return new ReadwiseClient({ token });
}
