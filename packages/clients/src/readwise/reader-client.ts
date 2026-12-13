/**
 * Readwise Reader API Client
 *
 * Implements IReaderClient interface for fetching documents from Readwise Reader.
 * Includes rate limiting, Zod validation, and exponential backoff.
 */

import type {
	IReaderClient,
	ReaderDocument,
	ReaderError,
	ReaderListOptions,
	ReaderListResult,
	ReaderUpdateOptions,
} from "@my-second-brain/app/ports/reader";
import type { DocCategory, DocLocation } from "@my-second-brain/domain";
import { type Result, err, ok } from "@my-second-brain/shared";
import { readerApiError, readerAuthError, readerRateLimitError } from "./errors.ts";
import { type ReaderDocumentResponse, ReaderListResponseSchema } from "./schemas.ts";

// =============================================================================
// Configuration
// =============================================================================

const READER_API_BASE = "https://readwise.io/api/v3";
const DEFAULT_PAGE_SIZE = 100;
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const LIST_MIN_INTERVAL_MS = 3_100;
const MUTATION_MIN_INTERVAL_MS = 1_250;
const authorizationHeader = "Authorization";

interface ReaderClientConfig {
	readonly token: string;
	readonly baseUrl?: string;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
	readonly listMinIntervalMs?: number;
	readonly mutationMinIntervalMs?: number;
}

type Clock = () => number;
type Sleeper = (ms: number) => Promise<void>;

/** Serializes request starts so concurrent workflows respect Reader endpoint limits. */
export class ReaderRequestGate {
	private tail: Promise<void> = Promise.resolve();
	private nextAvailableAt = 0;

	constructor(
		private readonly minIntervalMs: number,
		private readonly now: Clock = Date.now,
		private readonly sleep: Sleeper = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	) {}

	wait(): Promise<void> {
		const predecessor = this.tail;
		let release = (): void => undefined;
		this.tail = new Promise<void>((resolve) => {
			release = resolve;
		});
		return predecessor.then(async () => {
			try {
				const delayMs = Math.max(0, this.nextAvailableAt - this.now());
				if (delayMs > 0) await this.sleep(delayMs);
				this.nextAvailableAt = this.now() + this.minIntervalMs;
			} finally {
				release();
			}
		});
	}
}

// =============================================================================
// Client Implementation
// =============================================================================

export class ReaderClient implements IReaderClient {
	private readonly token: string;
	private readonly baseUrl: string;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;
	private readonly listGate: ReaderRequestGate;
	private readonly mutationGate: ReaderRequestGate;

	constructor(config: ReaderClientConfig) {
		this.token = config.token;
		this.baseUrl = config.baseUrl ?? READER_API_BASE;
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
		this.listGate = new ReaderRequestGate(config.listMinIntervalMs ?? LIST_MIN_INTERVAL_MS);
		this.mutationGate = new ReaderRequestGate(
			config.mutationMinIntervalMs ?? MUTATION_MIN_INTERVAL_MS,
		);
	}

	// ---------------------------------------------------------------------------
	// IReaderClient Implementation
	// ---------------------------------------------------------------------------

	async listDocuments(options?: ReaderListOptions): Promise<Result<ReaderListResult, ReaderError>> {
		const params = buildReaderListParams(options);
		const url = `${this.baseUrl}/list/?${params.toString()}`;
		const response = await this.fetchWithRetry(url);

		if (!response.ok) {
			return response;
		}

		const parseResult = ReaderListResponseSchema.safeParse(response.value);
		if (!parseResult.success) {
			return err(
				readerApiError(
					`Failed to parse Reader API response: ${parseResult.error.message}`,
					undefined,
					parseResult.error,
				) as ReaderError,
			);
		}

		const data = parseResult.data;
		const documents = data.results.map(transformReaderDocument);

		return ok({
			documents,
			nextCursor: data.nextPageCursor,
			count: data.count,
		});
	}

	async fetchAllDocuments(
		options?: Omit<ReaderListOptions, "cursor">,
	): Promise<Result<readonly ReaderDocument[], ReaderError>> {
		const allDocuments: ReaderDocument[] = [];
		let cursor: string | undefined;

		do {
			const result = await this.listDocuments({
				...options,
				...(cursor !== undefined && { cursor }),
			});

			if (!result.ok) {
				return result;
			}

			allDocuments.push(...result.value.documents);
			cursor = result.value.nextCursor ?? undefined;
		} while (cursor !== undefined);

		return ok(allDocuments);
	}

	async getDocument(id: string): Promise<Result<ReaderDocument | null, ReaderError>> {
		const url = `${this.baseUrl}/list/?id=${encodeURIComponent(
			id,
		)}&withHtmlContent=true&withRawSourceUrl=true`;
		const response = await this.fetchWithRetry(url);

		if (!response.ok) {
			return response;
		}

		const parseResult = ReaderListResponseSchema.safeParse(response.value);
		if (!parseResult.success) {
			return err(
				readerApiError(
					`Failed to parse Reader document: ${parseResult.error.message}`,
					undefined,
					parseResult.error,
				) as ReaderError,
			);
		}

		const doc = parseResult.data.results[0];
		if (doc === undefined) {
			return ok(null);
		}

		return ok(transformReaderDocument(doc));
	}

	async updateDocument(
		id: string,
		options: ReaderUpdateOptions,
	): Promise<Result<ReaderDocument, ReaderError>> {
		const url = `${this.baseUrl}/update/${encodeURIComponent(id)}`;

		const body: Record<string, unknown> = {};
		if (options.location !== undefined) {
			body["location"] = options.location;
		}
		if (options.tags !== undefined) {
			body["tags"] = [...options.tags];
		}

		const response = await this.fetchWithRetry(url, {
			method: "PATCH",
			body: JSON.stringify(body),
			headers: {
				"Content-Type": "application/json",
			},
		});

		if (!response.ok) {
			return response;
		}

		// The PATCH endpoint returns a minimal response (just id/url).
		// Re-fetch the full document to get the updated state.
		const fetchResult = await this.getDocument(id);
		if (!fetchResult.ok) {
			return fetchResult;
		}
		if (fetchResult.value === null) {
			return err(readerApiError(`Document not found after update: ${id}`, 404) as ReaderError);
		}
		return ok(fetchResult.value);
	}

	async archiveDocument(id: string): Promise<Result<ReaderDocument, ReaderError>> {
		return this.updateDocument(id, { location: "archive" });
	}

	async deleteDocument(id: string): Promise<Result<boolean, ReaderError>> {
		const url = `${this.baseUrl}/delete/${encodeURIComponent(id)}`;
		const response = await this.fetchWithRetry(url, { method: "DELETE" });

		if (!response.ok) {
			return response;
		}

		return ok(true);
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private async fetchWithRetry(
		url: string,
		init?: RequestInit,
	): Promise<Result<unknown, ReaderError>> {
		let lastError: ReaderError | undefined;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				await this.requestGateFor(init).wait();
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

					return err(readerRateLimitError(retryAfterMs) as ReaderError);
				}

				// Handle authentication errors
				if (response.status === 401 || response.status === 403) {
					return err(readerAuthError() as ReaderError);
				}

				// Handle other HTTP errors
				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err(
						readerApiError(`Reader API error: ${errorText}`, response.status) as ReaderError,
					);
				}

				// Parse JSON response
				const data = await response.json();
				return ok(data);
			} catch (error) {
				lastError = readerApiError(
					`Network error: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				) as ReaderError;

				// Retry on network errors with exponential backoff
				if (attempt < this.maxRetries - 1) {
					await this.delay(this.baseDelayMs * 2 ** attempt);
				}
			}
		}

		return err(lastError ?? (readerApiError("Max retries exceeded") as ReaderError));
	}

	private requestGateFor(init?: RequestInit): ReaderRequestGate {
		const method = init?.method?.toUpperCase() ?? "GET";
		return method === "GET" ? this.listGate : this.mutationGate;
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

// =============================================================================
// Helper Functions
// =============================================================================

function buildReaderListParams(options?: ReaderListOptions): URLSearchParams {
	const params = new URLSearchParams();

	appendStringOrListParam(params, "location", options?.location);
	appendStringOrListParam(params, "category", options?.category);

	if (options?.tag !== undefined) {
		params.set("tag", options.tag);
	}

	if (options?.updatedAfter !== undefined) {
		params.set("updatedAfter", options.updatedAfter.toISOString());
	}

	if (options?.cursor !== undefined) {
		params.set("pageCursor", options.cursor);
	}

	if (options?.withHtmlContent === true) {
		params.set("withHtmlContent", "true");
	}

	if (options?.withRawSourceUrl === true) {
		params.set("withRawSourceUrl", "true");
	}

	params.set("pageSize", (options?.pageSize ?? DEFAULT_PAGE_SIZE).toString());
	return params;
}

function appendStringOrListParam(
	params: URLSearchParams,
	key: string,
	value: string | readonly string[] | undefined,
): void {
	if (value === undefined) return;
	const values = typeof value === "string" ? [value] : value;
	for (const item of values) {
		params.append(key, item);
	}
}

/**
 * Transform API response to domain-friendly format
 */
function transformReaderDocument(doc: ReaderDocumentResponse): ReaderDocument {
	return {
		id: doc.id,
		url: doc.url,
		sourceUrl: doc.source_url ?? null,
		rawSourceUrl: normalizeOptionalString(doc.raw_source_url),
		title: doc.title,
		author: doc.author,
		source: doc.source,
		category: doc.category as DocCategory,
		location: doc.location as DocLocation,
		tags: Object.fromEntries(Object.entries(doc.tags).map(([k, v]) => [k, v.name])),
		siteName: doc.site_name,
		wordCount: doc.word_count,
		createdAt: doc.created_at,
		updatedAt: doc.updated_at,
		publishedDate: doc.published_date,
		summary: doc.summary,
		imageUrl: doc.image_url,
		content: doc.content,
		htmlContent: doc.html_content ?? null,
		readingProgress: doc.reading_progress,
		firstOpenedAt: doc.first_opened_at,
		lastOpenedAt: doc.last_opened_at,
		savedAt: doc.saved_at,
		lastMovedAt: doc.last_moved_at,
		notes: doc.notes,
		parentId: doc.parent_id,
	};
}

function normalizeOptionalString(value: string | null | undefined): string | null {
	if (value === undefined || value === null) return null;
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : null;
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a Reader client instance
 */
export function createReaderClient(token: string): IReaderClient {
	return new ReaderClient({ token });
}
