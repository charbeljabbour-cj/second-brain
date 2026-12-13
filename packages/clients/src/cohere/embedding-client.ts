/**
 * Cohere Embed v4 Client
 *
 * Multimodal embedding client supporting both text and image inputs.
 * Uses Cohere Embed v4 API (v2 endpoint) for generating embeddings
 * suitable for visual similarity search in Qdrant.
 * Includes rate limiting, Zod validation, and exponential backoff.
 */

import { type Result, err, ok } from "@my-second-brain/shared/result";
import {
	cohereEmbeddingError,
	cohereEmbeddingRateLimitError,
	cohereMonthlyLimitError,
} from "./errors.ts";
import type { CohereEmbeddingError } from "./errors.ts";
import { type CohereEmbedInputType, CohereEmbedResponseSchema } from "./schemas.ts";

// =============================================================================
// Configuration
// =============================================================================

const COHERE_API_BASE = "https://api.cohere.com/v2";
const DEFAULT_MODEL = "embed-v4.0";
const DEFAULT_DIMENSIONS = 1536;
const VALID_DIMENSIONS = [256, 512, 1024, 1536] as const;
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const inputTypeKey = "input_type" as const;
const embeddingTypesKey = "embedding_types" as const;
const outputDimensionKey = "output_dimension" as const;
const authorizationHeader = "Authorization";
const contentTypeHeader = "Content-Type";

interface CohereEmbeddingClientConfig {
	readonly apiKey: string;
	readonly baseUrl?: string;
	readonly defaultModel?: string;
	readonly defaultDimensions?: number;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
	readonly requestBudget?: CohereRequestBudget;
}

export interface CohereRequestBudgetReservation {
	readonly allowed: boolean;
	readonly used: number;
	readonly limit: number;
	readonly resetAt: Date;
}

export interface CohereRequestBudget {
	reserve(): Promise<CohereRequestBudgetReservation>;
}

// =============================================================================
// Result Types
// =============================================================================

/**
 * Single embedding result from Cohere
 */
export interface CohereEmbeddingResult {
	readonly vector: readonly number[];
	readonly model: string;
	readonly dimensions: number;
}

/**
 * Batch embedding result from Cohere
 */
export interface CohereBatchEmbeddingResult {
	readonly embeddings: readonly CohereEmbeddingResult[];
	readonly model: string;
}

// =============================================================================
// Client Implementation
// =============================================================================

export class CohereEmbeddingClient {
	private readonly apiKey: string;
	private readonly baseUrl: string;
	private readonly defaultModel: string;
	private readonly dimensions: number;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;
	private readonly requestBudget: CohereRequestBudget | undefined;

	constructor(config: CohereEmbeddingClientConfig) {
		this.apiKey = config.apiKey;
		this.baseUrl = config.baseUrl ?? COHERE_API_BASE;
		this.defaultModel = config.defaultModel ?? DEFAULT_MODEL;
		this.dimensions = config.defaultDimensions ?? DEFAULT_DIMENSIONS;
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
		this.requestBudget = config.requestBudget;

		if (
			this.defaultModel === DEFAULT_MODEL &&
			!VALID_DIMENSIONS.includes(this.dimensions as (typeof VALID_DIMENSIONS)[number])
		) {
			throw new Error(
				`Invalid dimensions ${this.dimensions} for embed-v4.0. Valid values: ${VALID_DIMENSIONS.join(", ")}`,
			);
		}
	}

	// ---------------------------------------------------------------------------
	// Public API
	// ---------------------------------------------------------------------------

	/**
	 * Generate an embedding for a single image.
	 *
	 * @param imageBase64 - Base64-encoded image data
	 * @param mimeType - MIME type of the image (e.g., "image/jpeg")
	 * @returns Embedding vector or error
	 */
	async embedImage(
		imageBase64: string,
		mimeType: string,
	): Promise<Result<CohereEmbeddingResult, CohereEmbeddingError>> {
		const dataUri = `data:${mimeType};base64,${imageBase64}`;

		const body = {
			model: this.defaultModel,
			[inputTypeKey]: "image" as CohereEmbedInputType,
			[embeddingTypesKey]: ["float"],
			...(this.defaultModel === DEFAULT_MODEL && { [outputDimensionKey]: this.dimensions }),
			images: [dataUri],
		};

		const result = await this.fetchWithRetry(body);

		if (!result.ok) {
			return result;
		}

		const embedding = result.value.embeddings[0];
		if (embedding === undefined) {
			return err(
				cohereEmbeddingError("No embedding returned from Cohere Embed v4 API", this.defaultModel),
			);
		}

		return ok({
			vector: embedding,
			model: this.defaultModel,
			dimensions: embedding.length,
		});
	}

	/**
	 * Generate embeddings for multiple images.
	 *
	 * @param images - Array of { base64, mimeType } image data
	 * @returns Batch embedding results or error
	 */
	async embedImageBatch(
		images: readonly { readonly base64: string; readonly mimeType: string }[],
	): Promise<Result<CohereBatchEmbeddingResult, CohereEmbeddingError>> {
		if (images.length === 0) {
			return ok({
				embeddings: [],
				model: this.defaultModel,
			});
		}

		const dataUris = images.map((img) => `data:${img.mimeType};base64,${img.base64}`);

		const body = {
			model: this.defaultModel,
			[inputTypeKey]: "image" as CohereEmbedInputType,
			[embeddingTypesKey]: ["float"],
			...(this.defaultModel === DEFAULT_MODEL && { [outputDimensionKey]: this.dimensions }),
			images: dataUris,
		};

		const result = await this.fetchWithRetry(body);

		if (!result.ok) {
			return result;
		}

		const embeddings: CohereEmbeddingResult[] = result.value.embeddings.map((vector) => ({
			vector,
			model: this.defaultModel,
			dimensions: vector.length,
		}));

		return ok({
			embeddings,
			model: this.defaultModel,
		});
	}

	/**
	 * Generate an embedding for text content.
	 * Useful for cross-modal search (text query against image embeddings).
	 *
	 * @param text - Text to embed
	 * @param inputType - "search_document" for indexing, "search_query" for queries
	 * @returns Embedding vector or error
	 */
	async embedText(
		text: string,
		inputType: "search_document" | "search_query" = "search_document",
	): Promise<Result<CohereEmbeddingResult, CohereEmbeddingError>> {
		const body = {
			model: this.defaultModel,
			[inputTypeKey]: inputType as CohereEmbedInputType,
			[embeddingTypesKey]: ["float"],
			...(this.defaultModel === DEFAULT_MODEL && { [outputDimensionKey]: this.dimensions }),
			texts: [text],
		};

		const result = await this.fetchWithRetry(body);

		if (!result.ok) {
			return result;
		}

		const embedding = result.value.embeddings[0];
		if (embedding === undefined) {
			return err(
				cohereEmbeddingError("No embedding returned from Cohere Embed v4 API", this.defaultModel),
			);
		}

		return ok({
			vector: embedding,
			model: this.defaultModel,
			dimensions: embedding.length,
		});
	}

	/** Embed a retrieval query in the same Cohere space as image_dense vectors. */
	embedQuery(text: string): Promise<Result<CohereEmbeddingResult, CohereEmbeddingError>> {
		return this.embedText(text, "search_query");
	}

	/**
	 * Get the default model name
	 */
	getModel(): string {
		return this.defaultModel;
	}

	/**
	 * Get the default dimensions
	 */
	getDefaultDimensions(): number {
		return this.dimensions;
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private async fetchWithRetry(
		body: Record<string, unknown>,
	): Promise<Result<{ embeddings: readonly (readonly number[])[] }, CohereEmbeddingError>> {
		const url = `${this.baseUrl}/embed`;
		let lastError: CohereEmbeddingError | undefined;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				if (this.requestBudget !== undefined) {
					const reservation = await this.requestBudget.reserve();
					if (!reservation.allowed) {
						return err(
							cohereMonthlyLimitError({
								model: this.defaultModel,
								retryAt: reservation.resetAt.toISOString(),
								used: reservation.used,
								limit: reservation.limit,
							}),
						);
					}
				}
				const response = await fetch(url, {
					method: "POST",
					headers: {
						[authorizationHeader]: `Bearer ${this.apiKey}`,
						[contentTypeHeader]: "application/json",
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

					return err(cohereEmbeddingRateLimitError(retryAfterMs, this.defaultModel));
				}

				// Handle authentication errors
				if (response.status === 401 || response.status === 403) {
					return err(
						cohereEmbeddingError(
							"Cohere API authentication failed. Check your COHERE_API_KEY.",
							this.defaultModel,
						),
					);
				}

				// Handle other HTTP errors
				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err(
						cohereEmbeddingError(
							`Cohere Embed API error (${response.status}): ${errorText}`,
							this.defaultModel,
						),
					);
				}

				// Parse JSON response
				const data = await response.json();

				// Validate response structure
				const parseResult = CohereEmbedResponseSchema.safeParse(data);
				if (!parseResult.success) {
					return err(
						cohereEmbeddingError(
							`Invalid Cohere Embed response structure: ${parseResult.error.message}`,
							this.defaultModel,
							parseResult.error,
						),
					);
				}

				const embeddings = parseResult.data.embeddings.float;
				if (embeddings === undefined || embeddings.length === 0) {
					return err(
						cohereEmbeddingError(
							"No float embeddings returned from Cohere Embed v4 API",
							this.defaultModel,
						),
					);
				}

				return ok({ embeddings });
			} catch (error) {
				lastError = cohereEmbeddingError(
					`Network error: ${error instanceof Error ? error.message : "Unknown error"}`,
					this.defaultModel,
					error,
				);

				// Retry on network errors with exponential backoff
				if (attempt < this.maxRetries - 1) {
					await this.delay(this.baseDelayMs * 2 ** attempt);
				}
			}
		}

		return err(lastError ?? cohereEmbeddingError("Max retries exceeded", this.defaultModel));
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a Cohere Embedding client instance.
 *
 * @param apiKey - Cohere API key
 * @param options - Optional configuration
 * @returns CohereEmbeddingClient instance
 */
export function createCohereEmbeddingClient(
	apiKey: string,
	options?: {
		defaultModel?: string;
		defaultDimensions?: number;
		requestBudget?: CohereRequestBudget;
	},
): CohereEmbeddingClient {
	return new CohereEmbeddingClient({
		apiKey,
		...(options?.defaultModel !== undefined && { defaultModel: options.defaultModel }),
		...(options?.defaultDimensions !== undefined && {
			defaultDimensions: options.defaultDimensions,
		}),
		...(options?.requestBudget !== undefined && { requestBudget: options.requestBudget }),
	});
}
