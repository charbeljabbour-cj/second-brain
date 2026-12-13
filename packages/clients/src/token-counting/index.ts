/**
 * Embedding Token Counters
 *
 * Provider-specific token counting adapters for chunk budgeting.
 */

import { Tokenizer } from "@huggingface/tokenizers";
import type { TokenCounter } from "@my-second-brain/domain";
import { estimateTokenCount } from "@my-second-brain/domain";
import { type Result, err, ok } from "@my-second-brain/shared";
import { Tiktoken } from "js-tiktoken/lite";
import cl100kBase from "js-tiktoken/ranks/cl100k_base";

const HUGGING_FACE_BASE_URL = "https://huggingface.co";
const COHERE_API_BASE = "https://api.cohere.com/v1";
const authorizationHeader = "Authorization";
const contentTypeHeader = "Content-Type";

const OPENAI_EMBEDDING_MODELS = new Set([
	"text-embedding-3-large",
	"text-embedding-3-small",
	"text-embedding-ada-002",
]);

const COHERE_EMBEDDING_MODELS = new Set(["embed-v4.0"]);

export type TokenCounterProvider = "openai" | "voyage" | "cohere" | "estimated";

export type TokenCounterInitErrorCode =
	| "TOKEN_COUNTER_UNSUPPORTED"
	| "TOKEN_COUNTER_LOAD_FAILED"
	| "TOKEN_COUNTER_REMOTE_FAILED";

export interface TokenCounterInitError {
	readonly code: TokenCounterInitErrorCode;
	readonly model: string;
	readonly message: string;
	readonly cause?: unknown;
}

export interface ProviderTokenCounter extends TokenCounter {
	readonly provider: TokenCounterProvider;
	readonly source: string;
}

export interface AsyncTokenCounter {
	readonly model: string;
	readonly accuracy: "exact" | "estimated";
	readonly provider: TokenCounterProvider;
	readonly source: string;
	count(text: string): Promise<Result<number, TokenCounterInitError>>;
}

export interface TokenCounterFactoryOptions {
	readonly fetch?: typeof fetch;
	readonly huggingFaceBaseUrl?: string;
}

export interface HostedTokenCounterOptions {
	readonly fetch?: typeof fetch;
	readonly baseUrl?: string;
}

export function createEstimatedTokenCounter(model: string): ProviderTokenCounter {
	return {
		model,
		accuracy: "estimated",
		provider: "estimated",
		source: "domain-estimator",
		count: estimateTokenCount,
	};
}

export function createOpenAiEmbeddingTokenCounter(
	model: string,
): Result<ProviderTokenCounter, TokenCounterInitError> {
	const normalizedModel = normalizeOpenAiModel(model);
	if (!OPENAI_EMBEDDING_MODELS.has(normalizedModel)) {
		return err(
			unsupportedCounter(model, "OpenAI tiktoken counter supports OpenAI text embedding models."),
		);
	}

	const tokenizer = new Tiktoken(cl100kBase);

	return ok({
		model: normalizedModel,
		accuracy: "exact",
		provider: "openai",
		source: "js-tiktoken/cl100k_base",
		count: (text) => tokenizer.encode(text).length,
	});
}

export async function createVoyageEmbeddingTokenCounter(
	model: string,
	options?: TokenCounterFactoryOptions,
): Promise<Result<ProviderTokenCounter, TokenCounterInitError>> {
	const normalizedModel = normalizeVoyageModel(model);
	if (!normalizedModel.startsWith("voyage-")) {
		return err(unsupportedCounter(model, "Voyage token counter supports Voyage embedding models."));
	}

	const fetcher = options?.fetch ?? fetch;
	const baseUrl = options?.huggingFaceBaseUrl ?? HUGGING_FACE_BASE_URL;
	const repositoryId = `voyageai/${normalizedModel}`;

	try {
		const [tokenizerJson, tokenizerConfig] = await Promise.all([
			fetchJsonObject(fetcher, `${baseUrl}/${repositoryId}/resolve/main/tokenizer.json`),
			fetchJsonObject(fetcher, `${baseUrl}/${repositoryId}/resolve/main/tokenizer_config.json`),
		]);

		const tokenizer = new Tokenizer(tokenizerJson, tokenizerConfig);

		return ok({
			model: normalizedModel,
			accuracy: "exact",
			provider: "voyage",
			source: `huggingface/${repositoryId}`,
			count: (text) => tokenizer.encode(text).ids.length,
		});
	} catch (cause) {
		return err({
			code: "TOKEN_COUNTER_LOAD_FAILED",
			model: normalizedModel,
			message: `Failed to load Voyage tokenizer for ${normalizedModel}.`,
			cause,
		});
	}
}

export async function createEmbeddingTokenCounter(
	model: string,
	options?: TokenCounterFactoryOptions,
): Promise<Result<ProviderTokenCounter, TokenCounterInitError>> {
	if (isOpenAiEmbeddingModel(model)) {
		return createOpenAiEmbeddingTokenCounter(model);
	}

	if (isVoyageEmbeddingModel(model)) {
		return createVoyageEmbeddingTokenCounter(model, options);
	}

	if (isCohereEmbeddingModel(model)) {
		return err(
			unsupportedCounter(
				model,
				"Cohere exposes an exact hosted tokenizer, but not a synchronous local counter for chunking.",
			),
		);
	}

	return err(unsupportedCounter(model, "No exact synchronous token counter is registered."));
}

export async function createBestEffortEmbeddingTokenCounter(
	model: string,
	options?: TokenCounterFactoryOptions,
): Promise<ProviderTokenCounter> {
	const exactCounter = await createEmbeddingTokenCounter(model, options);
	if (exactCounter.ok) return exactCounter.value;
	return createEstimatedTokenCounter(model);
}

export function createCohereHostedTokenCounter(
	apiKey: string,
	model = "embed-v4.0",
	options?: HostedTokenCounterOptions,
): AsyncTokenCounter {
	const baseUrl = options?.baseUrl ?? COHERE_API_BASE;
	const fetcher = options?.fetch ?? fetch;

	return {
		model,
		accuracy: "exact",
		provider: "cohere",
		source: "cohere/v1/tokenize",
		count: async (text) => {
			try {
				const response = await fetcher(`${baseUrl}/tokenize`, {
					method: "POST",
					headers: {
						[authorizationHeader]: `Bearer ${apiKey}`,
						[contentTypeHeader]: "application/json",
					},
					body: JSON.stringify({ text, model }),
				});

				if (!response.ok) {
					const bodyText = await response.text().catch(() => "Unknown error");
					return err({
						code: "TOKEN_COUNTER_REMOTE_FAILED",
						model,
						message: `Cohere tokenize failed (${response.status}): ${bodyText}`,
					});
				}

				const body = await response.json();
				const tokens = parseTokenizeResponse(body);
				if (tokens === undefined) {
					return err({
						code: "TOKEN_COUNTER_REMOTE_FAILED",
						model,
						message: "Cohere tokenize response did not contain a tokens array.",
						cause: body,
					});
				}

				return ok(tokens.length);
			} catch (cause) {
				return err({
					code: "TOKEN_COUNTER_REMOTE_FAILED",
					model,
					message: `Cohere tokenize request failed for ${model}.`,
					cause,
				});
			}
		},
	};
}

function normalizeOpenAiModel(model: string): string {
	return model.startsWith("openai/") ? model.slice("openai/".length) : model;
}

function normalizeVoyageModel(model: string): string {
	return model.startsWith("voyageai/") ? model.slice("voyageai/".length) : model;
}

function isOpenAiEmbeddingModel(model: string): boolean {
	return OPENAI_EMBEDDING_MODELS.has(normalizeOpenAiModel(model));
}

function isVoyageEmbeddingModel(model: string): boolean {
	return normalizeVoyageModel(model).startsWith("voyage-");
}

function isCohereEmbeddingModel(model: string): boolean {
	return COHERE_EMBEDDING_MODELS.has(model);
}

function unsupportedCounter(model: string, message: string): TokenCounterInitError {
	return {
		code: "TOKEN_COUNTER_UNSUPPORTED",
		model,
		message,
	};
}

async function fetchJsonObject(
	fetcher: typeof fetch,
	url: string,
): Promise<Record<string, unknown>> {
	const response = await fetcher(url);
	if (!response.ok) {
		throw new Error(`HTTP ${response.status} loading ${url}`);
	}
	const body = await response.json();
	if (typeof body !== "object" || body === null || Array.isArray(body)) {
		throw new Error(`Expected JSON object from ${url}`);
	}
	return body as Record<string, unknown>;
}

function parseTokenizeResponse(body: unknown): readonly number[] | undefined {
	if (typeof body !== "object" || body === null || !("tokens" in body)) return undefined;
	const tokens = body.tokens;
	if (!Array.isArray(tokens)) return undefined;
	if (!tokens.every((token) => typeof token === "number")) return undefined;
	return tokens;
}
