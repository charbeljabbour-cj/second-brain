import type { Result } from "@my-second-brain/shared";

export interface AiModelCatalogModel {
	readonly id: string;
	readonly name: string;
	readonly description: string | null;
	readonly contextLength: number | null;
	readonly createdAt: Date | null;
	readonly architecture: Record<string, unknown>;
	readonly pricing: Record<string, string>;
	readonly supportedParameters: readonly string[];
}

export interface AiModelCatalogError {
	readonly code: "AI_MODEL_CATALOG_ERROR";
	readonly message: string;
	readonly statusCode?: number;
	readonly cause?: unknown;
}

export interface IAiModelCatalogClient {
	listModels(): Promise<Result<readonly AiModelCatalogModel[], AiModelCatalogError>>;
}
