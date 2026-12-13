/**
 * OpenRouter Model Catalog Client
 *
 * Reads the OpenRouter model catalog for UI selection.
 */

import type {
	AiModelCatalogError,
	AiModelCatalogModel,
	IAiModelCatalogClient,
} from "@my-second-brain/app/ports/ai-models";
import { type Result, err, ok } from "@my-second-brain/shared";
import { z } from "zod";

const OPENROUTER_API_BASE = "https://openrouter.ai/api/v1";
const authorizationHeader = "Authorization";

const openRouterModelSchema = z
	.object({
		id: z.string().min(1),
		name: z.string().min(1),
		description: z.string().nullable().optional(),
		// biome-ignore lint/style/useNamingConvention: OpenRouter response fields are snake_case.
		context_length: z.number().nullable().optional(),
		created: z.number().nullable().optional(),
		architecture: z.record(z.string(), z.unknown()).optional(),
		pricing: z.record(z.string(), z.unknown()).nullable().optional(),
		// biome-ignore lint/style/useNamingConvention: OpenRouter response fields are snake_case.
		supported_parameters: z.array(z.string()).nullable().optional(),
	})
	.passthrough();

const openRouterModelsResponseSchema = z.object({
	data: z.array(openRouterModelSchema),
});

interface OpenRouterModelCatalogClientConfig {
	readonly apiKey?: string;
	readonly baseUrl?: string;
}

export class OpenRouterModelCatalogClient implements IAiModelCatalogClient {
	private readonly apiKey: string | undefined;
	private readonly baseUrl: string;

	constructor(config: OpenRouterModelCatalogClientConfig = {}) {
		this.apiKey = config.apiKey;
		this.baseUrl = config.baseUrl ?? OPENROUTER_API_BASE;
	}

	async listModels(): Promise<Result<readonly AiModelCatalogModel[], AiModelCatalogError>> {
		try {
			const headers: Record<string, string> = {};
			if (this.apiKey !== undefined && this.apiKey.length > 0) {
				headers[authorizationHeader] = `Bearer ${this.apiKey}`;
			}

			const response = await fetch(`${this.baseUrl}/models?output_modalities=all`, { headers });
			if (!response.ok) {
				const body = await response.text().catch(() => "");
				return err({
					code: "AI_MODEL_CATALOG_ERROR",
					message: `OpenRouter models request failed (${response.status}): ${body}`,
					statusCode: response.status,
				});
			}

			const raw = await response.json();
			const parsed = openRouterModelsResponseSchema.safeParse(raw);
			if (!parsed.success) {
				return err({
					code: "AI_MODEL_CATALOG_ERROR",
					message: `OpenRouter models response was invalid: ${parsed.error.message}`,
					cause: parsed.error,
				});
			}

			return ok(parsed.data.data.map(toCatalogModel).sort(compareCatalogModels));
		} catch (error) {
			return err({
				code: "AI_MODEL_CATALOG_ERROR",
				message: error instanceof Error ? error.message : "OpenRouter models request failed.",
				cause: error,
			});
		}
	}
}

export function createOpenRouterModelCatalogClient(
	apiKey?: string,
	options?: { readonly baseUrl?: string },
): IAiModelCatalogClient {
	return new OpenRouterModelCatalogClient({
		...(apiKey !== undefined && { apiKey }),
		...(options?.baseUrl !== undefined && { baseUrl: options.baseUrl }),
	});
}

function toCatalogModel(model: z.infer<typeof openRouterModelSchema>): AiModelCatalogModel {
	return {
		id: model.id,
		name: model.name,
		description: model.description ?? null,
		contextLength: model.context_length ?? null,
		createdAt:
			typeof model.created === "number" && Number.isFinite(model.created)
				? new Date(model.created * 1000)
				: null,
		architecture: model.architecture ?? {},
		pricing: stringEntries(model.pricing ?? {}),
		supportedParameters: model.supported_parameters ?? [],
	};
}

function stringEntries(record: Readonly<Record<string, unknown>>): Record<string, string> {
	return Object.fromEntries(
		Object.entries(record).filter(
			(entry): entry is [string, string] => typeof entry[1] === "string",
		),
	);
}

function compareCatalogModels(a: AiModelCatalogModel, b: AiModelCatalogModel): number {
	return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}
