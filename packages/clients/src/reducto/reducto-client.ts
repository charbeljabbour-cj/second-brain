/**
 * Reducto Document Parsing Client
 *
 * Parses documents (PDF, DOCX, PPTX, images) into structured content using
 * the Reducto API. Extracts text paragraphs, tables, figures, headers, and
 * page numbers with optional chunking and figure summarization.
 * Includes rate limiting, Zod validation, and exponential backoff.
 */

import { type Result, err, ok } from "@my-second-brain/shared/result";
import {
	reductoAuthError,
	reductoParseError,
	reductoRateLimitError,
	reductoTimeoutError,
} from "./errors.ts";
import type { ReductoError } from "./errors.ts";
import {
	type ChunkMode,
	type FullResult,
	FullResultSchema,
	type ParseChunk,
	ReductoAsyncParseResponseSchema,
	ReductoJobStatusSchema,
	type ReductoParseRequest,
	type ReductoParseResponse,
	ReductoParseResponseSchema,
	type ReductoUploadResponse,
	ReductoUploadResponseSchema,
	type TableOutputFormat,
} from "./schemas.ts";

// =============================================================================
// Configuration
// =============================================================================

const REDUCTO_API_BASE = "https://platform.reducto.ai";
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const summarizeFiguresKey = "summarize_figures" as const;
const chunkModeKey = "chunk_mode" as const;
const chunkSizeKey = "chunk_size" as const;
const embeddingOptimizedKey = "embedding_optimized" as const;
const tableOutputFormatKey = "table_output_format" as const;
const addPageMarkersKey = "add_page_markers" as const;
const mergeTablesKey = "merge_tables" as const;
const returnImagesKey = "return_images" as const;
const pageRangeKey = "page_range" as const;
const authorizationHeader = "Authorization";
const contentTypeHeader = "Content-Type";

/**
 * Maximum time to wait for an async parse job to complete (5 minutes)
 */
const ASYNC_POLL_TIMEOUT_MS = 300_000;

/**
 * Interval between status polls for async jobs
 */
const ASYNC_POLL_INTERVAL_MS = 3000;

// =============================================================================
// Types
// =============================================================================

interface ReductoClientConfig {
	readonly apiKey: string;
	readonly baseUrl?: string;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
	readonly asyncPollTimeoutMs?: number;
	readonly asyncPollIntervalMs?: number;
}

/**
 * Options for document parsing
 */
export interface ParseOptions {
	readonly chunkMode?: ChunkMode;
	readonly chunkSize?: number;
	readonly embeddingOptimized?: boolean;
	readonly summarizeFigures?: boolean;
	readonly tableOutputFormat?: TableOutputFormat;
	readonly addPageMarkers?: boolean;
	readonly mergeTables?: boolean;
	readonly returnImages?: readonly ("figure" | "table")[];
	readonly pageRange?: string;
}

/**
 * Result of parsing a document
 */
export interface DocumentParseResult {
	readonly jobId: string;
	readonly durationSec: number;
	readonly pageCount: number;
	readonly chunks: readonly ParseChunk[];
}

export interface ReductoUploadInput {
	readonly data: BlobPart;
	readonly fileName: string;
	readonly contentType?: string;
}

export interface ReductoUploadResult {
	readonly fileId: string;
}

// =============================================================================
// Client Implementation
// =============================================================================

export class ReductoClient {
	private readonly apiKey: string;
	private readonly baseUrl: string;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;
	private readonly asyncPollTimeoutMs: number;
	private readonly asyncPollIntervalMs: number;

	constructor(config: ReductoClientConfig) {
		this.apiKey = config.apiKey;
		this.baseUrl = config.baseUrl ?? REDUCTO_API_BASE;
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
		this.asyncPollTimeoutMs = config.asyncPollTimeoutMs ?? ASYNC_POLL_TIMEOUT_MS;
		this.asyncPollIntervalMs = config.asyncPollIntervalMs ?? ASYNC_POLL_INTERVAL_MS;
	}

	// ---------------------------------------------------------------------------
	// Public API
	// ---------------------------------------------------------------------------

	/**
	 * Parse a document from a URL (synchronous).
	 *
	 * Sends the document URL to Reducto for synchronous parsing.
	 * For large documents, use parseAsync instead.
	 *
	 * @param documentUrl - Public URL of the document to parse
	 * @param options - Parsing options (chunking, table format, etc.)
	 * @returns Parsed document result or error
	 */
	async parse(
		documentUrl: string,
		options?: ParseOptions,
	): Promise<Result<DocumentParseResult, ReductoError>> {
		const body = this.buildRequestBody(documentUrl, options);

		const result = await this.fetchWithRetry<ReductoParseResponse>(
			"/parse",
			body,
			ReductoParseResponseSchema,
		);

		if (!result.ok) {
			return result;
		}

		const response = result.value;
		return this.extractResult(response);
	}

	/**
	 * Parse a document asynchronously, polling for completion.
	 *
	 * Use this for large documents that may take longer than the sync timeout.
	 * Submits the job, then polls for completion with configurable timeout.
	 *
	 * @param documentUrl - Public URL of the document to parse
	 * @param options - Parsing options (chunking, table format, etc.)
	 * @returns Parsed document result or error
	 */
	async parseAsync(
		documentUrl: string,
		options?: ParseOptions,
	): Promise<Result<DocumentParseResult, ReductoError>> {
		const body = this.buildRequestBody(documentUrl, options);

		// Submit async job
		const submitResult = await this.fetchWithRetry(
			"/parse_async",
			body,
			ReductoAsyncParseResponseSchema,
		);

		if (!submitResult.ok) {
			return submitResult;
		}

		const { job_id: jobId } = submitResult.value;

		// Poll for completion
		return this.pollForCompletion(jobId);
	}

	async upload(input: ReductoUploadInput): Promise<Result<ReductoUploadResult, ReductoError>> {
		const form = new FormData();
		form.append(
			"file",
			new Blob([input.data], {
				type: input.contentType ?? "application/octet-stream",
			}),
			input.fileName,
		);

		const result = await this.fetchUploadWithRetry(form);
		if (!result.ok) return result;

		return ok({ fileId: result.value.file_id });
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private buildRequestBody(documentUrl: string, options?: ParseOptions): ReductoParseRequest {
		const body: ReductoParseRequest = {
			input: documentUrl,
			...(options !== undefined && {
				enhance: {
					...(options.summarizeFigures !== undefined && {
						[summarizeFiguresKey]: options.summarizeFigures,
					}),
				},
				retrieval: {
					...(options.chunkMode !== undefined && {
						chunking: { [chunkModeKey]: options.chunkMode },
					}),
					...(options.chunkSize !== undefined && {
						[chunkSizeKey]: options.chunkSize,
					}),
					...(options.embeddingOptimized !== undefined && {
						[embeddingOptimizedKey]: options.embeddingOptimized,
					}),
				},
				formatting: {
					...(options.tableOutputFormat !== undefined && {
						[tableOutputFormatKey]: options.tableOutputFormat,
					}),
					...(options.addPageMarkers !== undefined && {
						[addPageMarkersKey]: options.addPageMarkers,
					}),
					...(options.mergeTables !== undefined && {
						[mergeTablesKey]: options.mergeTables,
					}),
				},
				settings: {
					...(options.returnImages !== undefined && {
						[returnImagesKey]: [...options.returnImages],
					}),
					...(options.pageRange !== undefined && {
						[pageRangeKey]: options.pageRange,
					}),
				},
			}),
		};

		return body;
	}

	private async extractResult(
		response: ReductoParseResponse,
	): Promise<Result<DocumentParseResult, ReductoError>> {
		// Handle URL result (large documents)
		if ("type" in response.result && response.result.type === "url") {
			const fetchResult = await this.fetchUrlResult(response.result.url);
			if (!fetchResult.ok) {
				return fetchResult;
			}

			return ok({
				jobId: response.job_id,
				durationSec: response.duration,
				pageCount: response.usage?.num_pages ?? 0,
				chunks: fetchResult.value.chunks,
			});
		}

		// Direct full result
		const fullResult = response.result as FullResult;

		return ok({
			jobId: response.job_id,
			durationSec: response.duration,
			pageCount: response.usage?.num_pages ?? 0,
			chunks: fullResult.chunks,
		});
	}

	private async fetchUrlResult(url: string): Promise<Result<FullResult, ReductoError>> {
		try {
			const response = await fetch(url);

			if (!response.ok) {
				return err(
					reductoParseError(
						`Failed to fetch URL result (${response.status}): ${response.statusText}`,
					),
				);
			}

			const data = await response.json();
			const parseResult = FullResultSchema.safeParse(data);

			if (!parseResult.success) {
				return err(
					reductoParseError(
						`Invalid URL result structure: ${parseResult.error.message}`,
						undefined,
						parseResult.error,
					),
				);
			}

			return ok(parseResult.data);
		} catch (error) {
			return err(
				reductoParseError(
					`Network error fetching URL result: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		}
	}

	private async pollForCompletion(
		jobId: string,
	): Promise<Result<DocumentParseResult, ReductoError>> {
		const startTime = Date.now();

		while (Date.now() - startTime < this.asyncPollTimeoutMs) {
			await this.delay(this.asyncPollIntervalMs);

			const statusResult = await this.fetchWithRetry(
				`/job/${jobId}`,
				undefined,
				ReductoJobStatusSchema,
				"GET",
			);

			if (!statusResult.ok) {
				return statusResult;
			}

			const status = statusResult.value;

			switch (status.status) {
				case "completed": {
					if (status.result === undefined) {
						return err(reductoParseError("Async parse completed but no result returned", jobId));
					}

					// Handle URL result
					if ("type" in status.result && status.result.type === "url") {
						const fetchResult = await this.fetchUrlResult(status.result.url);
						if (!fetchResult.ok) {
							return fetchResult;
						}

						return ok({
							jobId,
							durationSec: status.duration ?? 0,
							pageCount: status.usage?.num_pages ?? 0,
							chunks: fetchResult.value.chunks,
						});
					}

					// Direct full result
					const fullResult = status.result as FullResult;
					return ok({
						jobId,
						durationSec: status.duration ?? 0,
						pageCount: status.usage?.num_pages ?? 0,
						chunks: fullResult.chunks,
					});
				}

				case "failed":
					return err(
						reductoParseError(`Async parse failed: ${status.error ?? "Unknown error"}`, jobId),
					);

				case "pending":
				case "processing":
					// Continue polling
					break;
			}
		}

		const elapsedMs = Date.now() - startTime;
		return err(reductoTimeoutError(jobId, elapsedMs));
	}

	private async fetchWithRetry<T>(
		path: string,
		body: Record<string, unknown> | undefined,
		schema: {
			safeParse: (
				data: unknown,
			) => { success: true; data: T } | { success: false; error: { message: string } };
		},
		method: "POST" | "GET" = "POST",
	): Promise<Result<T, ReductoError>> {
		const url = `${this.baseUrl}${path}`;
		let lastError: ReductoError | undefined;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				const headers: Record<string, string> = {
					[authorizationHeader]: `Bearer ${this.apiKey}`,
				};

				const fetchOptions: RequestInit = {
					method,
					headers,
				};

				if (method === "POST" && body !== undefined) {
					headers[contentTypeHeader] = "application/json";
					fetchOptions.body = JSON.stringify(body);
				}

				const response = await fetch(url, fetchOptions);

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

					return err(reductoRateLimitError(retryAfterMs));
				}

				// Handle authentication errors
				if (response.status === 401 || response.status === 403) {
					return err(reductoAuthError());
				}

				// Handle other HTTP errors
				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err(reductoParseError(`Reducto API error (${response.status}): ${errorText}`));
				}

				// Parse JSON response
				const data = await response.json();

				// Validate response structure
				const parseResult = schema.safeParse(data);
				if (!parseResult.success) {
					return err(
						reductoParseError(
							`Invalid Reducto response structure: ${parseResult.error.message}`,
							undefined,
							parseResult.error,
						),
					);
				}

				return ok(parseResult.data);
			} catch (error) {
				lastError = reductoParseError(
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

		return err(lastError ?? reductoParseError("Max retries exceeded"));
	}

	private async fetchUploadWithRetry(
		form: FormData,
	): Promise<Result<ReductoUploadResponse, ReductoError>> {
		const url = `${this.baseUrl}/upload`;
		let lastError: ReductoError | undefined;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				const response = await fetch(url, {
					method: "POST",
					headers: {
						[authorizationHeader]: `Bearer ${this.apiKey}`,
					},
					body: form,
				});

				if (response.status === 429) {
					const retryAfter = response.headers.get("Retry-After");
					const retryAfterMs = retryAfter
						? Number.parseInt(retryAfter, 10) * 1000
						: this.baseDelayMs * 2 ** attempt;

					if (attempt < this.maxRetries - 1) {
						await this.delay(retryAfterMs);
						continue;
					}

					return err(reductoRateLimitError(retryAfterMs));
				}

				if (response.status === 401 || response.status === 403) {
					return err(reductoAuthError());
				}

				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err(reductoParseError(`Reducto upload error (${response.status}): ${errorText}`));
				}

				const data = await response.json();
				const parseResult = ReductoUploadResponseSchema.safeParse(data);
				if (!parseResult.success) {
					return err(
						reductoParseError(
							`Invalid Reducto upload response structure: ${parseResult.error.message}`,
							undefined,
							parseResult.error,
						),
					);
				}

				return ok(parseResult.data);
			} catch (error) {
				lastError = reductoParseError(
					`Network error uploading to Reducto: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				);

				if (attempt < this.maxRetries - 1) {
					await this.delay(this.baseDelayMs * 2 ** attempt);
				}
			}
		}

		return err(lastError ?? reductoParseError("Max upload retries exceeded"));
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a Reducto client instance.
 *
 * @param apiKey - Reducto API key
 * @param options - Optional configuration
 * @returns ReductoClient instance
 */
export function createReductoClient(
	apiKey: string,
	options?: {
		baseUrl?: string;
		asyncPollTimeoutMs?: number;
	},
): ReductoClient {
	return new ReductoClient({
		apiKey,
		...(options?.baseUrl !== undefined && { baseUrl: options.baseUrl }),
		...(options?.asyncPollTimeoutMs !== undefined && {
			asyncPollTimeoutMs: options.asyncPollTimeoutMs,
		}),
	});
}
