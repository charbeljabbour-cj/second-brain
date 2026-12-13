/** OpenRouter client for Voyage Multimodal 3.5 image/text embeddings. */

import type { EmbeddingResult, IQueryEmbeddingClient } from "@my-second-brain/app/ports/embedding";
import { type Result, err, ok } from "@my-second-brain/shared";
import { z } from "zod";
import { type EmbeddingError, embeddingError, embeddingTransientError } from "./errors.ts";

const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_MODEL = "voyageai/voyage-multimodal-3.5";
const DEFAULT_DIMENSIONS = 1024;

const responseSchema = z.object({
	data: z.array(z.object({ index: z.number(), embedding: z.array(z.number()) })),
	model: z.string(),
});

export interface VoyageMultimodalEmbeddingClientConfig {
	readonly apiKey: string;
	readonly baseUrl?: string;
	readonly model?: string;
	readonly dimensions?: 256 | 512 | 1024 | 2048;
	readonly maxRetries?: number;
}

export interface VoyageMultimodalBatchResult {
	readonly embeddings: readonly EmbeddingResult[];
	readonly model: string;
}

export class VoyageMultimodalEmbeddingClient implements IQueryEmbeddingClient {
	private readonly apiKey: string;
	private readonly baseUrl: string;
	private readonly model: string;
	private readonly dimensions: number;
	private readonly maxRetries: number;

	constructor(config: VoyageMultimodalEmbeddingClientConfig) {
		this.apiKey = config.apiKey;
		this.baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
		this.model = config.model ?? DEFAULT_MODEL;
		this.dimensions = config.dimensions ?? DEFAULT_DIMENSIONS;
		this.maxRetries = config.maxRetries ?? 3;
	}

	embedImage(base64: string, mimeType: string): Promise<Result<EmbeddingResult, EmbeddingError>> {
		return this.embedInputs(
			[
				{
					content: [{ type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } }],
				},
			],
			"document",
		).then((result) => {
			if (!result.ok) return result;
			const embedding = result.value.embeddings[0];
			return embedding === undefined
				? err(embeddingError("OpenRouter returned no Voyage image embedding", this.model))
				: ok(embedding);
		});
	}

	embedImageBatch(
		images: readonly { readonly base64: string; readonly mimeType: string }[],
	): Promise<Result<VoyageMultimodalBatchResult, EmbeddingError>> {
		if (images.length === 0) return Promise.resolve(ok({ embeddings: [], model: this.model }));
		return this.embedInputs(
			images.map((image) => ({
				content: [
					{
						type: "image_url",
						image_url: { url: `data:${image.mimeType};base64,${image.base64}` },
					},
				],
			})),
			"document",
		);
	}

	embedQuery(text: string): Promise<Result<EmbeddingResult, EmbeddingError>> {
		return this.embedInputs([{ content: [{ type: "text", text }] }], "query").then((result) => {
			if (!result.ok) return result;
			const embedding = result.value.embeddings[0];
			return embedding === undefined
				? err(embeddingError("OpenRouter returned no Voyage query embedding", this.model))
				: ok(embedding);
		});
	}

	/** Embed a text description as an indexed document in the multimodal vector space. */
	embedDocument(text: string): Promise<Result<EmbeddingResult, EmbeddingError>> {
		return this.embedInputs([{ content: [{ type: "text", text }] }], "document").then((result) => {
			if (!result.ok) return result;
			const embedding = result.value.embeddings[0];
			return embedding === undefined
				? err(embeddingError("OpenRouter returned no Voyage document embedding", this.model))
				: ok(embedding);
		});
	}

	getDefaultDimensions(): number {
		return this.dimensions;
	}

	getModel(): string {
		return this.model;
	}

	private async embedInputs(
		input: readonly Record<string, unknown>[],
		inputType: "document" | "query",
	): Promise<Result<VoyageMultimodalBatchResult, EmbeddingError>> {
		let lastError: EmbeddingError | undefined;
		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				const response = await fetch(`${this.baseUrl}/embeddings`, {
					method: "POST",
					headers: {
						Authorization: `Bearer ${this.apiKey}`,
						"Content-Type": "application/json",
						"HTTP-Referer": "https://brain.example.com",
						"X-Title": "Second Brain",
					},
					body: JSON.stringify({
						model: this.model,
						input,
						input_type: inputType,
						dimensions: this.dimensions,
						encoding_format: "float",
					}),
				});

				if (response.status === 429 || response.status >= 500) {
					const retryAfterSeconds = Number.parseInt(response.headers.get("Retry-After") ?? "", 10);
					const retryAfterMs = Number.isFinite(retryAfterSeconds)
						? retryAfterSeconds * 1000
						: 1000 * 2 ** attempt;
					lastError = embeddingTransientError(
						`OpenRouter Voyage embedding request failed (${response.status})`,
						retryAfterMs,
						this.model,
					);
					if (attempt < this.maxRetries - 1) {
						await new Promise((resolve) => setTimeout(resolve, retryAfterMs));
						continue;
					}
					return err(lastError);
				}

				if (!response.ok) {
					const detail = await response.text().catch(() => "Unknown error");
					return err(
						embeddingError(
							`OpenRouter Voyage embedding API error (${response.status}): ${detail}`,
							this.model,
						),
					);
				}

				const parsed = responseSchema.safeParse(await response.json());
				if (!parsed.success) {
					return err(
						embeddingError(
							`Invalid OpenRouter embedding response: ${parsed.error.message}`,
							this.model,
						),
					);
				}
				const embeddings = [...parsed.data.data]
					.sort((a, b) => a.index - b.index)
					.map((item) => ({
						vector: item.embedding,
						model: parsed.data.model,
						dimensions: item.embedding.length,
					}));
				if (embeddings.some((embedding) => embedding.dimensions !== this.dimensions)) {
					return err(
						embeddingError(
							`OpenRouter Voyage returned a vector with unexpected dimensions; expected ${this.dimensions}`,
							this.model,
						),
					);
				}
				return ok({ embeddings, model: parsed.data.model });
			} catch (cause) {
				lastError = embeddingError(
					`OpenRouter Voyage network error: ${cause instanceof Error ? cause.message : "Unknown error"}`,
					this.model,
					cause,
				);
				if (attempt < this.maxRetries - 1) {
					await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
				}
			}
		}
		return err(
			lastError ?? embeddingError("OpenRouter Voyage embedding retries exhausted", this.model),
		);
	}
}

export function createVoyageMultimodalEmbeddingClient(
	apiKey: string,
	options?: Omit<VoyageMultimodalEmbeddingClientConfig, "apiKey">,
): VoyageMultimodalEmbeddingClient {
	return new VoyageMultimodalEmbeddingClient({ apiKey, ...options });
}
