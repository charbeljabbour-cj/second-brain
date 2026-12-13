/**
 * Voyage AI Embedding Client
 *
 * Implements IEmbeddingClient interface for text embeddings via Voyage AI.
 * Uses voyage-4-large model with Matryoshka dimensions support (256-2048).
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
import { voyageEmbeddingError } from "./errors.ts";
import {
	type VoyageEmbeddingResponse,
	VoyageEmbeddingResponseSchema,
	type VoyageInputType,
} from "./schemas.ts";

// =============================================================================
// Configuration
// =============================================================================

const VOYAGE_API_BASE = "https://api.voyageai.com/v1";
const OPENROUTER_API_BASE = "https://openrouter.ai/api/v1";
const DEFAULT_MODEL: EmbeddingModel = "voyage-4-large";
const OPENROUTER_MODEL = "voyageai/voyage-4-large";
const DEFAULT_DIMENSIONS = 1024;
const MAX_RETRIES = 8;
const BASE_DELAY_MS = 1000;
const inputTypeKey = "input_type" as const;
const outputDimensionKey = "output_dimension" as const;
const totalTokensKey = "total_tokens" as const;
const authorizationHeader = "Authorization";
const contentTypeHeader = "Content-Type";

/**
 * Supported Matryoshka dimensions for voyage-4-large
 */
const VALID_DIMENSIONS = [256, 512, 1024, 2048] as const;

interface VoyageEmbeddingClientConfig {
	readonly apiKey: string;
	readonly baseUrl?: string;
	readonly defaultDimensions?: number;
	readonly defaultInputType?: VoyageInputType;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
	readonly openRouterFallbackApiKey?: string;
	readonly openRouterFallbackBaseUrl?: string;
}

type VoyageRequestAttempt =
	| { readonly kind: "success"; readonly value: VoyageEmbeddingResponse }
	| { readonly kind: "terminal"; readonly error: AppEmbeddingError }
	| { readonly kind: "fallback"; readonly error: AppEmbeddingError }
	| {
			readonly kind: "retry";
			readonly error: AppEmbeddingError;
			readonly retryAfterMs: number;
	  };

// =============================================================================
// Client Implementation
// =============================================================================

export class VoyageEmbeddingClient implements IEmbeddingClient {
	private readonly apiKey: string;
	private readonly baseUrl: string;
	private readonly dimensions: number;
	private readonly defaultInputType: VoyageInputType;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;
	private readonly openRouterFallbackApiKey: string | undefined;
	private readonly openRouterFallbackBaseUrl: string;

	constructor(config: VoyageEmbeddingClientConfig) {
		this.apiKey = config.apiKey;
		this.baseUrl = config.baseUrl ?? VOYAGE_API_BASE;
		this.dimensions = config.defaultDimensions ?? DEFAULT_DIMENSIONS;
		this.defaultInputType = config.defaultInputType ?? "document";
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
		this.openRouterFallbackApiKey = config.openRouterFallbackApiKey;
		this.openRouterFallbackBaseUrl = config.openRouterFallbackBaseUrl ?? OPENROUTER_API_BASE;

		if (!VALID_DIMENSIONS.includes(this.dimensions as (typeof VALID_DIMENSIONS)[number])) {
			throw new Error(
				`Invalid dimensions ${this.dimensions} for voyage-4-large. Valid values: ${VALID_DIMENSIONS.join(", ")}`,
			);
		}
	}

	// ---------------------------------------------------------------------------
	// IEmbeddingClient Implementation
	// ---------------------------------------------------------------------------

	async embed(
		text: string,
		options?: EmbeddingOptions,
	): Promise<Result<EmbeddingResult, AppEmbeddingError>> {
		const dimensions = options?.dimensions ?? this.dimensions;

		const body = {
			model: "voyage-4-large",
			input: [text],
			[inputTypeKey]: this.defaultInputType,
			[outputDimensionKey]: dimensions,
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
				message: "No embedding returned from Voyage AI API",
				model: "voyage-4-large",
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
				model: "voyage-4-large",
				totalTokens: 0,
			});
		}

		const dimensions = options?.dimensions ?? this.dimensions;

		const body = {
			model: "voyage-4-large",
			input: [...texts],
			[inputTypeKey]: this.defaultInputType,
			[outputDimensionKey]: dimensions,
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
			totalTokens: data.usage[totalTokensKey],
		});
	}

	getDefaultDimensions(): number {
		return this.dimensions;
	}

	getModel(): EmbeddingModel {
		return DEFAULT_MODEL;
	}

	// ---------------------------------------------------------------------------
	// Public Helpers
	// ---------------------------------------------------------------------------

	/**
	 * Create an embedding with explicit input_type override.
	 * Use "query" for search queries, "document" for indexing content.
	 */
	async embedWithInputType(
		text: string,
		inputType: VoyageInputType,
		options?: EmbeddingOptions,
	): Promise<Result<EmbeddingResult, AppEmbeddingError>> {
		const dimensions = options?.dimensions ?? this.dimensions;

		const body = {
			model: "voyage-4-large",
			input: [text],
			[inputTypeKey]: inputType,
			[outputDimensionKey]: dimensions,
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
				message: "No embedding returned from Voyage AI API",
				model: "voyage-4-large",
			});
		}

		return ok({
			vector: embedding.embedding,
			model: data.model,
			dimensions: embedding.embedding.length,
		});
	}

	/** Embed a retrieval query with Voyage's query-specific input mode. */
	embedQuery(
		text: string,
		options?: EmbeddingOptions,
	): Promise<Result<EmbeddingResult, AppEmbeddingError>> {
		return this.embedWithInputType(text, "query", options);
	}

	/**
	 * Create batch embeddings with explicit input_type override.
	 * Use "query" for search queries, "document" for indexing content.
	 */
	async embedBatchWithInputType(
		texts: readonly string[],
		inputType: VoyageInputType,
		options?: EmbeddingOptions,
	): Promise<Result<BatchEmbeddingResult, AppEmbeddingError>> {
		if (texts.length === 0) {
			return ok({
				embeddings: [],
				model: "voyage-4-large",
				totalTokens: 0,
			});
		}

		const dimensions = options?.dimensions ?? this.dimensions;

		const body = {
			model: "voyage-4-large",
			input: [...texts],
			[inputTypeKey]: inputType,
			[outputDimensionKey]: dimensions,
		};

		const result = await this.createEmbedding(body);

		if (!result.ok) {
			return result;
		}

		const data = result.value;

		const sortedData = [...data.data].sort((a, b) => a.index - b.index);

		const embeddings = sortedData.map((item) => ({
			vector: item.embedding,
			model: data.model,
			dimensions: item.embedding.length,
		}));

		return ok({
			embeddings,
			model: data.model,
			totalTokens: data.usage[totalTokensKey],
		});
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private async createEmbedding(
		body: Record<string, unknown>,
	): Promise<Result<VoyageEmbeddingResponse, AppEmbeddingError>> {
		let lastError: AppEmbeddingError | undefined;
		let fallbackError: AppEmbeddingError | undefined;
		let fallbackAttempted = false;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			const directAttempt = await this.requestDirectEmbedding(body, attempt);
			if (directAttempt.kind === "success") {
				return ok(directAttempt.value);
			}
			if (directAttempt.kind === "terminal") {
				return err(directAttempt.error);
			}

			lastError = directAttempt.error;
			if (this.canAttemptFallback(fallbackAttempted)) {
				fallbackAttempted = true;
				const fallbackResult = await this.createOpenRouterFallbackEmbedding(body);
				if (fallbackResult.ok) {
					return fallbackResult;
				}
				fallbackError = fallbackResult.error;
			}

			if (directAttempt.kind === "fallback") {
				return err(this.combineFallbackErrors(directAttempt.error, fallbackError));
			}
			if (attempt < this.maxRetries - 1) {
				await this.delay(directAttempt.retryAfterMs);
			}
		}

		const primaryError =
			lastError ?? voyageEmbeddingError("Max retries exceeded", "voyage-4-large");
		return err(this.combineFallbackErrors(primaryError, fallbackError));
	}

	private canAttemptFallback(fallbackAttempted: boolean): boolean {
		return !fallbackAttempted && this.openRouterFallbackApiKey !== undefined;
	}

	private async requestDirectEmbedding(
		body: Record<string, unknown>,
		attempt: number,
	): Promise<VoyageRequestAttempt> {
		try {
			const response = await fetch(`${this.baseUrl}/embeddings`, {
				method: "POST",
				headers: {
					[authorizationHeader]: `Bearer ${this.apiKey}`,
					[contentTypeHeader]: "application/json",
				},
				body: JSON.stringify(body),
			});

			return this.classifyDirectResponse(response, attempt);
		} catch (error) {
			return {
				kind: "retry",
				error: voyageEmbeddingError(
					`Network error: ${error instanceof Error ? error.message : "Unknown error"}`,
					"voyage-4-large",
					error,
				),
				retryAfterMs: this.baseDelayMs * 2 ** attempt,
			};
		}
	}

	private async classifyDirectResponse(
		response: Response,
		attempt: number,
	): Promise<VoyageRequestAttempt> {
		if (response.status === 429) {
			const retryAfterMs = this.resolveRetryAfterMs(response, attempt);
			return {
				kind: "retry",
				error: voyageEmbeddingError(
					`Voyage AI rate limit exceeded, retry after ${retryAfterMs}ms`,
					"voyage-4-large",
				),
				retryAfterMs,
			};
		}

		if (response.status === 401 || response.status === 403) {
			return {
				kind: "terminal",
				error: voyageEmbeddingError(
					"Voyage AI API authentication failed. Check your VOYAGE_API_KEY.",
					"voyage-4-large",
				),
			};
		}

		if (!response.ok) {
			const errorText = await response.text().catch(() => "Unknown error");
			const error = voyageEmbeddingError(
				`Voyage AI API error (${response.status}): ${errorText}`,
				"voyage-4-large",
			);
			return { kind: this.isFallbackStatus(response.status) ? "fallback" : "terminal", error };
		}

		const data = await response.json();
		const parseResult = VoyageEmbeddingResponseSchema.safeParse(data);
		if (parseResult.success) {
			return { kind: "success", value: parseResult.data };
		}

		return {
			kind: "terminal",
			error: voyageEmbeddingError(
				`Invalid Voyage AI response structure: ${parseResult.error.message}`,
				"voyage-4-large",
				parseResult.error,
			),
		};
	}

	private resolveRetryAfterMs(response: Response, attempt: number): number {
		const retryAfter = response.headers.get("Retry-After");
		const serverRetryAfterMs = retryAfter ? Number.parseInt(retryAfter, 10) * 1000 : 0;
		return Math.max(
			Number.isFinite(serverRetryAfterMs) ? serverRetryAfterMs : 0,
			this.baseDelayMs * 2 ** attempt,
		);
	}

	private isFallbackStatus(status: number): boolean {
		return status === 402 || status === 408 || status >= 500;
	}

	private async createOpenRouterFallbackEmbedding(
		body: Record<string, unknown>,
	): Promise<Result<VoyageEmbeddingResponse, AppEmbeddingError>> {
		if (this.openRouterFallbackApiKey === undefined) {
			return err(voyageEmbeddingError("OpenRouter fallback is not configured", OPENROUTER_MODEL));
		}

		const outputDimension = body[outputDimensionKey];
		const fallbackBody = {
			...body,
			model: OPENROUTER_MODEL,
			...(typeof outputDimension === "number" ? { dimensions: outputDimension } : {}),
		};
		delete (fallbackBody as Record<string, unknown>)[outputDimensionKey];

		try {
			const response = await fetch(`${this.openRouterFallbackBaseUrl}/embeddings`, {
				method: "POST",
				headers: {
					[authorizationHeader]: `Bearer ${this.openRouterFallbackApiKey}`,
					[contentTypeHeader]: "application/json",
				},
				body: JSON.stringify(fallbackBody),
			});

			if (!response.ok) {
				const errorText = await response.text().catch(() => "Unknown error");
				return err({
					code: "EMBEDDING_ERROR",
					message: `OpenRouter Voyage fallback error (${response.status}): ${errorText}`,
					model: OPENROUTER_MODEL,
				});
			}

			const data = await response.json();
			const parseResult = VoyageEmbeddingResponseSchema.safeParse(data);
			if (!parseResult.success) {
				return err({
					code: "EMBEDDING_ERROR",
					message: `Invalid OpenRouter Voyage fallback response: ${parseResult.error.message}`,
					model: OPENROUTER_MODEL,
					cause: parseResult.error,
				});
			}

			return ok(parseResult.data);
		} catch (error) {
			return err(
				voyageEmbeddingError(
					`OpenRouter Voyage fallback network error: ${error instanceof Error ? error.message : "Unknown error"}`,
					OPENROUTER_MODEL,
					error,
				),
			);
		}
	}

	private combineFallbackErrors(
		primaryError: AppEmbeddingError,
		fallbackError?: AppEmbeddingError,
	): AppEmbeddingError {
		if (fallbackError === undefined) {
			return primaryError;
		}

		return voyageEmbeddingError(
			`${primaryError.message}; OpenRouter fallback also failed: ${fallbackError.message}`,
			"voyage-4-large",
			{ primary: primaryError.cause, fallback: fallbackError.cause },
		);
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a Voyage AI Embedding client instance.
 *
 * @param apiKey - Voyage AI API key
 * @param options - Optional configuration
 * @returns IEmbeddingClient implementation using Voyage AI voyage-4-large
 */
export function createVoyageEmbeddingClient(
	apiKey: string,
	options?: {
		defaultDimensions?: number;
		defaultInputType?: VoyageInputType;
		openRouterFallbackApiKey?: string;
	},
): VoyageEmbeddingClient {
	return new VoyageEmbeddingClient({
		apiKey,
		...(options?.defaultDimensions !== undefined && {
			defaultDimensions: options.defaultDimensions,
		}),
		...(options?.defaultInputType !== undefined && { defaultInputType: options.defaultInputType }),
		...(options?.openRouterFallbackApiKey !== undefined && {
			openRouterFallbackApiKey: options.openRouterFallbackApiKey,
		}),
	});
}
