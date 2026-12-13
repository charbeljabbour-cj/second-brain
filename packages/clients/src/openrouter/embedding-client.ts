/**
 * OpenRouter Embedding Client
 *
 * Implements IEmbeddingClient interface for text embeddings via OpenRouter.
 * Includes rate limiting, Zod validation, and exponential backoff.
 */

import type { EmbeddingError as AppEmbeddingError } from "@my-second-brain/app/errors";
import type {
	BatchEmbeddingResult,
	EmbeddingModel,
	EmbeddingOptions,
	EmbeddingResult,
	IEmbeddingClient,
} from "@my-second-brain/app/ports/embedding";
import { type Result, err, ok } from "@my-second-brain/shared";
import { embeddingError } from "./errors.ts";
import { type EmbeddingResponse, EmbeddingResponseSchema } from "./schemas.ts";

// =============================================================================
// Configuration
// =============================================================================

const OPENROUTER_API_BASE = "https://openrouter.ai/api/v1";
const DEFAULT_MODEL: EmbeddingModel = "text-embedding-3-small";
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const authorizationHeader = "Authorization";
const contentTypeHeader = "Content-Type";
const refererHeader = "HTTP-Referer";
const titleHeader = "X-Title";

// Model mapping and dimensions
const MODEL_MAP: Record<EmbeddingModel, { id: string; dimensions: number }> = {
	"text-embedding-3-large": { id: "openai/text-embedding-3-large", dimensions: 3072 },
	"text-embedding-3-small": { id: "openai/text-embedding-3-small", dimensions: 1536 },
	"text-embedding-ada-002": { id: "openai/text-embedding-ada-002", dimensions: 1536 },
	"voyage-3.5": { id: "voyageai/voyage-3.5", dimensions: 1024 },
	"voyage-4-large": { id: "voyageai/voyage-4-large", dimensions: 1024 },
};

interface EmbeddingClientConfig {
	readonly apiKey: string;
	readonly baseUrl?: string;
	readonly defaultModel?: EmbeddingModel;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
	readonly siteUrl?: string;
	readonly siteName?: string;
}

// =============================================================================
// Client Implementation
// =============================================================================

export class EmbeddingClient implements IEmbeddingClient {
	private readonly apiKey: string;
	private readonly baseUrl: string;
	private readonly model: EmbeddingModel;
	private readonly modelId: string;
	private readonly dimensions: number;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;
	private readonly siteUrl?: string;
	private readonly siteName?: string;

	constructor(config: EmbeddingClientConfig) {
		this.apiKey = config.apiKey;
		this.baseUrl = config.baseUrl ?? OPENROUTER_API_BASE;
		this.model = config.defaultModel ?? DEFAULT_MODEL;
		const modelConfig = MODEL_MAP[this.model];
		this.modelId = modelConfig.id;
		this.dimensions = modelConfig.dimensions;
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
		if (config.siteUrl !== undefined) {
			this.siteUrl = config.siteUrl;
		}
		if (config.siteName !== undefined) {
			this.siteName = config.siteName;
		}
	}

	// ---------------------------------------------------------------------------
	// IEmbeddingClient Implementation
	// ---------------------------------------------------------------------------

	async embed(
		text: string,
		options?: EmbeddingOptions,
	): Promise<Result<EmbeddingResult, AppEmbeddingError>> {
		const model = options?.model ?? this.model;
		const modelConfig = MODEL_MAP[model];
		const dimensions = options?.dimensions ?? modelConfig.dimensions;

		const body = {
			model: modelConfig.id,
			input: text,
			...(dimensions !== modelConfig.dimensions && { dimensions }),
		};

		const result = await this.createEmbedding(body);

		if (!result.ok) {
			return result;
		}

		const data = result.value;
		const embedding = data.data[0];

		if (embedding === undefined) {
			return err({
				code: "EMBEDDING_ERROR",
				message: "No embedding returned from API",
				model: modelConfig.id,
			});
		}

		return ok({
			vector: embedding.embedding,
			model: data.model,
			dimensions: embedding.embedding.length,
		});
	}

	async embedBatch(
		texts: readonly string[],
		options?: EmbeddingOptions,
	): Promise<Result<BatchEmbeddingResult, AppEmbeddingError>> {
		if (texts.length === 0) {
			return ok({
				embeddings: [],
				model: this.modelId,
				totalTokens: 0,
			});
		}

		const model = options?.model ?? this.model;
		const modelConfig = MODEL_MAP[model];
		const dimensions = options?.dimensions ?? modelConfig.dimensions;

		const body = {
			model: modelConfig.id,
			input: [...texts],
			...(dimensions !== modelConfig.dimensions && { dimensions }),
		};

		const result = await this.createEmbedding(body);

		if (!result.ok) {
			return result;
		}

		const data = result.value;

		// Sort by index to ensure correct order
		const sortedData = [...data.data].sort((a, b) => a.index - b.index);

		const embeddings = sortedData.map((item) => ({
			vector: item.embedding,
			model: data.model,
			dimensions: item.embedding.length,
		}));

		return ok({
			embeddings,
			model: data.model,
			totalTokens: data.usage.total_tokens,
		});
	}

	getDefaultDimensions(): number {
		return this.dimensions;
	}

	getModel(): EmbeddingModel {
		return this.model;
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private async createEmbedding(
		body: Record<string, unknown>,
	): Promise<Result<EmbeddingResponse, AppEmbeddingError>> {
		const url = `${this.baseUrl}/embeddings`;
		let lastError: AppEmbeddingError | undefined;
		const model = typeof body["model"] === "string" ? body["model"] : this.modelId;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				const headers: Record<string, string> = {
					[authorizationHeader]: `Bearer ${this.apiKey}`,
					[contentTypeHeader]: "application/json",
				};

				if (this.siteUrl !== undefined) {
					headers[refererHeader] = this.siteUrl;
				}
				if (this.siteName !== undefined) {
					headers[titleHeader] = this.siteName;
				}

				const response = await fetch(url, {
					method: "POST",
					headers,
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
						code: "EMBEDDING_ERROR",
						message: `Rate limit exceeded, retry after ${retryAfterMs}ms`,
						model,
					});
				}

				// Handle other HTTP errors
				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err({
						code: "EMBEDDING_ERROR",
						message: `Embedding API error (${response.status}): ${errorText}`,
						model,
					});
				}

				// Parse JSON response
				const data = await response.json();

				// Validate response structure
				const parseResult = EmbeddingResponseSchema.safeParse(data);
				if (!parseResult.success) {
					return err({
						code: "EMBEDDING_ERROR",
						message: `Invalid response structure: ${parseResult.error.message}`,
						model,
						cause: parseResult.error,
					});
				}

				return ok(parseResult.data);
			} catch (error) {
				lastError = embeddingError(
					`Network error: ${error instanceof Error ? error.message : "Unknown error"}`,
					model,
					error,
				);

				// Retry on network errors with exponential backoff
				if (attempt < this.maxRetries - 1) {
					await this.delay(this.baseDelayMs * 2 ** attempt);
				}
			}
		}

		return err(lastError ?? embeddingError("Max retries exceeded", model));
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create an Embedding client instance
 */
export function createEmbeddingClient(
	apiKey: string,
	options?: {
		defaultModel?: EmbeddingModel;
		siteUrl?: string;
		siteName?: string;
	},
): IEmbeddingClient {
	return new EmbeddingClient({
		apiKey,
		...(options?.defaultModel !== undefined && { defaultModel: options.defaultModel }),
		...(options?.siteUrl !== undefined && { siteUrl: options.siteUrl }),
		...(options?.siteName !== undefined && { siteName: options.siteName }),
	});
}
