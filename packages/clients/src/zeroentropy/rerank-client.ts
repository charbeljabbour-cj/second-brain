/**
 * ZeroEntropy Rerank Client
 *
 * Implements IRerankClient interface for reranking search results via ZeroEntropy.
 * Includes rate limiting, Zod validation, and exponential backoff.
 */

import type { RerankError as AppRerankError } from "@my-second-brain/app/errors";
import type {
	IRerankClient,
	RerankDocument,
	RerankOptions,
	RerankResponse,
	RerankResult,
} from "@my-second-brain/app/ports/reranker";
import { type Result, err, ok } from "@my-second-brain/shared";
import { rerankError } from "./errors.ts";
import { RerankResponseSchema } from "./schemas.ts";

// =============================================================================
// Configuration
// =============================================================================

const ZEROENTROPY_API_BASE = "https://api.zeroentropy.dev/v1";
const DEFAULT_MODEL = "zerank-2";
const DEFAULT_TOP_N = 10;
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;

interface ZeroEntropyRerankClientConfig {
	readonly apiKey: string;
	readonly baseUrl?: string;
	readonly defaultModel?: string;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
}

// =============================================================================
// Client Implementation
// =============================================================================

export class ZeroEntropyRerankClient implements IRerankClient {
	private readonly apiKey: string;
	private readonly baseUrl: string;
	private readonly defaultModel: string;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;

	constructor(config: ZeroEntropyRerankClientConfig) {
		this.apiKey = config.apiKey;
		this.baseUrl = config.baseUrl ?? ZEROENTROPY_API_BASE;
		this.defaultModel = config.defaultModel ?? DEFAULT_MODEL;
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
	}

	// ---------------------------------------------------------------------------
	// IRerankClient Implementation
	// ---------------------------------------------------------------------------

	async rerank(
		query: string,
		documents: readonly RerankDocument[],
		options?: RerankOptions,
	): Promise<Result<RerankResponse, AppRerankError>> {
		if (documents.length === 0) {
			return ok({
				results: [],
				model: options?.model ?? this.defaultModel,
			});
		}

		const model = options?.model ?? this.defaultModel;
		const topN = options?.topN ?? Math.min(DEFAULT_TOP_N, documents.length);

		// ZeroEntropy expects documents as plain strings
		const documentTexts = documents.map((doc) => doc.text);

		const body = {
			query,
			documents: documentTexts,
			model,
			top_n: topN,
		};

		const result = await this.fetchWithRetry(body);

		if (!result.ok) {
			return result;
		}

		const data = result.value;

		// Transform results back to our format
		const results: RerankResult[] = data.results.map((item) => {
			const originalDoc = documents[item.index];
			return {
				id: originalDoc?.id ?? `doc-${item.index}`,
				text: originalDoc?.text ?? "",
				score: item.relevance_score,
				index: item.index,
				...(originalDoc?.metadata !== undefined && { metadata: originalDoc.metadata }),
			};
		});

		return ok({
			results,
			model,
		});
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private async fetchWithRetry(body: Record<string, unknown>): Promise<
		Result<
			{
				results: Array<{
					index: number;
					relevance_score: number;
				}>;
			},
			AppRerankError
		>
	> {
		const url = `${this.baseUrl}/models/rerank`;
		let lastError: AppRerankError | undefined;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				const response = await fetch(url, {
					method: "POST",
					headers: {
						Authorization: `Bearer ${this.apiKey}`,
						"Content-Type": "application/json",
					},
					body: JSON.stringify(body),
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

					return err({
						code: "RERANK_ERROR",
						message: `Rate limit exceeded, retry after ${retryAfterMs}ms`,
					});
				}

				// Handle authentication errors
				if (response.status === 401 || response.status === 403) {
					return err({
						code: "RERANK_ERROR",
						message: "ZeroEntropy API authentication failed. Check your API key.",
					});
				}

				// Handle validation errors
				if (response.status === 422) {
					const errorText = await response.text().catch(() => "Validation error");
					return err({
						code: "RERANK_ERROR",
						message: `ZeroEntropy API validation error: ${errorText}`,
					});
				}

				// Handle other HTTP errors
				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err({
						code: "RERANK_ERROR",
						message: `ZeroEntropy API error (${response.status}): ${errorText}`,
					});
				}

				// Parse JSON response
				const data = await response.json();

				// Validate response structure
				const parseResult = RerankResponseSchema.safeParse(data);
				if (!parseResult.success) {
					return err({
						code: "RERANK_ERROR",
						message: `Invalid response structure: ${parseResult.error.message}`,
						cause: parseResult.error,
					});
				}

				return ok({ results: parseResult.data.results });
			} catch (error) {
				lastError = rerankError(
					`Network error: ${error instanceof Error ? error.message : "Unknown error"}`,
					typeof body["model"] === "string" ? body["model"] : undefined,
					error,
				);

				// Retry on network errors with exponential backoff
				if (attempt < this.maxRetries - 1) {
					await this.delay(this.baseDelayMs * 2 ** attempt);
				}
			}
		}

		return err(lastError ?? rerankError("Max retries exceeded"));
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a ZeroEntropy Rerank client instance
 */
export function createZeroEntropyRerankClient(
	apiKey: string,
	options?: {
		defaultModel?: string;
		baseUrl?: string;
	},
): IRerankClient {
	return new ZeroEntropyRerankClient({
		apiKey,
		...(options?.defaultModel !== undefined && { defaultModel: options.defaultModel }),
		...(options?.baseUrl !== undefined && { baseUrl: options.baseUrl }),
	});
}
