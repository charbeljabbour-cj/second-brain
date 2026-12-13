/**
 * Durable Cohere image-embedding backfill.
 *
 * Ingestion keeps the asset and its Voyage text-description vector when Cohere
 * is unavailable. This isolated function retries only the missing image vector,
 * avoiding repeated vision analysis, parsing, transcription, and text embedding.
 */

import type {
	NamedVectorPoint,
	NamedVectorUpdatePoint,
} from "@my-second-brain/app/ports/vector-store";
import type { CohereEmbeddingClient } from "@my-second-brain/clients/cohere/embedding-client";
import type { VoyageMultimodalEmbeddingClient } from "@my-second-brain/clients/openrouter";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import { NonRetriableError, RetryAfterError } from "inngest";
import {
	type ImageNormalizationError,
	type NormalizedImage,
	normalizeImageForEmbedding,
} from "../../assets/image-normalizer.ts";
import type { IAssetStorage } from "../../assets/local-asset-storage.ts";
import { getWorkerDeps } from "../../context.ts";
import { createEventMetadata } from "../../events.ts";
import { inngest } from "../client.ts";

export type ImageEmbeddingBackfillSource =
	| { readonly kind: "url"; readonly url: string }
	| { readonly kind: "storage"; readonly storageKey: string };

export interface ImageEmbeddingBackfillRequest {
	readonly target?: "cohere" | "voyage";
	readonly documentId: string;
	readonly pointId: string;
	readonly source: ImageEmbeddingBackfillSource;
	readonly contentType: string;
	readonly pointPayload: Record<string, unknown>;
	readonly correlationId: string;
}

export interface ImageEmbeddingBackfillDeps {
	readonly cohereEmbedding: Pick<CohereEmbeddingClient, "embedImage" | "embedText">;
	readonly voyageEmbedding: Pick<VoyageMultimodalEmbeddingClient, "embedDocument" | "embedImage">;
	readonly imageNormalizer: (input: {
		readonly base64: string;
		readonly pointId: string;
	}) => Promise<Result<NormalizedImage, ImageNormalizationError>>;
	readonly assetStorage?: IAssetStorage;
	readonly vectorStore: {
		get(pointId: string): Promise<Result<unknown | null, { code: string; message: string }>>;
		updateNamedVectors(
			points: readonly NamedVectorUpdatePoint[],
		): Promise<Result<void, { code: string; message: string }>>;
		upsertNamedVectors(
			points: readonly NamedVectorPoint[],
		): Promise<Result<void, { code: string; message: string }>>;
		setPayload(
			ids: readonly string[],
			payload: Record<string, unknown>,
		): Promise<Result<void, { code: string; message: string }>>;
	};
}

export interface ImageEmbeddingBackfillResult {
	readonly documentId: string;
	readonly pointId: string;
	readonly model: string;
	readonly dimensions: number;
	readonly createdPoint: boolean;
	readonly target: "cohere" | "voyage";
	readonly vectorName: "image_dense" | "image_dense_voyage_mm35";
}

export async function executeImageEmbeddingBackfillWithDeps(
	input: ImageEmbeddingBackfillRequest,
	deps: ImageEmbeddingBackfillDeps,
): Promise<
	Result<
		ImageEmbeddingBackfillResult,
		{ code: string; message: string; retryAt?: string; retryAfterMs?: number }
	>
> {
	const image = await loadImage(input, deps.assetStorage);
	if (isErr(image)) return image;

	const target = input.target ?? "cohere";
	const vectorName = target === "voyage" ? "image_dense_voyage_mm35" : "image_dense";
	const normalizedImage = await deps.imageNormalizer({
		base64: image.value.base64,
		pointId: input.pointId,
	});
	const description = readPointDescription(input.pointPayload);
	let embeddingInputType: "image" | "text_description" = "image";
	const embedding = await (async () => {
		if (normalizedImage.ok) {
			return target === "voyage"
				? deps.voyageEmbedding.embedImage(
						normalizedImage.value.base64,
						normalizedImage.value.mimeType,
					)
				: deps.cohereEmbedding.embedImage(
						normalizedImage.value.base64,
						normalizedImage.value.mimeType,
					);
		}
		if (description.length > 0) {
			embeddingInputType = "text_description";
			return target === "voyage"
				? deps.voyageEmbedding.embedDocument(description)
				: deps.cohereEmbedding.embedText(description, "search_document");
		}
		return err(normalizedImage.error);
	})();
	if (!embedding.ok) {
		return err({
			code: embedding.error.code,
			message: `${target} image embedding backfill failed for ${input.pointId}: ${embedding.error.message}`,
			...(embedding.error.code === "COHERE_MONTHLY_LIMIT" && "retryAt" in embedding.error
				? { retryAt: embedding.error.retryAt }
				: {}),
			...("retryAfterMs" in embedding.error && typeof embedding.error.retryAfterMs === "number"
				? { retryAfterMs: embedding.error.retryAfterMs }
				: {}),
		});
	}
	const payloadPrefix = target === "voyage" ? "voyageImageEmbedding" : "imageEmbedding";
	const embeddingPayload = {
		[target === "voyage" ? "hasVoyageImageEmbedding" : "hasImageEmbedding"]: true,
		[`${payloadPrefix}Model`]: embedding.value.model,
		[`${payloadPrefix}Dimensions`]: embedding.value.dimensions,
		[`${payloadPrefix}InputType`]: embeddingInputType,
		[`${payloadPrefix}BackfilledAt`]: new Date().toISOString(),
	};

	const existing = await deps.vectorStore.get(input.pointId);
	if (isErr(existing)) return err(existing.error);
	const createdPoint = existing.value === null;
	const vectorWrite = createdPoint
		? await deps.vectorStore.upsertNamedVectors([
				{
					id: input.pointId,
					vectors: { [vectorName]: embedding.value.vector },
					payload: {
						...input.pointPayload,
						...embeddingPayload,
					},
				},
			])
		: await deps.vectorStore.updateNamedVectors([
				{ id: input.pointId, vectors: { [vectorName]: embedding.value.vector } },
			]);
	if (isErr(vectorWrite)) return err(vectorWrite.error);

	if (!createdPoint) {
		const payloadUpdate = await deps.vectorStore.setPayload([input.pointId], embeddingPayload);
		if (isErr(payloadUpdate)) return err(payloadUpdate.error);
	}

	return ok({
		documentId: input.documentId,
		pointId: input.pointId,
		model: embedding.value.model,
		dimensions: embedding.value.dimensions,
		createdPoint,
		target,
		vectorName,
	});
}

function readPointDescription(payload: Record<string, unknown>): string {
	const text = payload["text"];
	return typeof text === "string" ? text.trim() : "";
}

async function loadImage(
	input: Pick<ImageEmbeddingBackfillRequest, "source" | "contentType" | "pointId">,
	assetStorage: IAssetStorage | undefined,
): Promise<
	Result<{ readonly base64: string; readonly mimeType: string }, { code: string; message: string }>
> {
	if (input.source.kind === "storage") {
		if (!input.contentType.startsWith("image/")) {
			return err({
				code: "ASSET_STORAGE_ERROR",
				message: `Stored backfill asset has non-image content type for ${input.pointId}: ${input.contentType}`,
			});
		}
		if (assetStorage === undefined) {
			return err({
				code: "ASSET_STORAGE_ERROR",
				message: `Asset storage is unavailable for image embedding backfill ${input.pointId}`,
			});
		}
		const stored = await assetStorage.get(input.source.storageKey);
		if (isErr(stored)) return err(stored.error);
		const bytes = new Uint8Array(stored.value.bytes);
		return ok({
			base64: Buffer.from(bytes).toString("base64"),
			mimeType: detectImageMimeType(bytes) ?? input.contentType,
		});
	}

	const response = await fetch(input.source.url);
	if (!response.ok) {
		return err({
			code: "IMAGE_DOWNLOAD_ERROR",
			message: `Image embedding backfill download failed for ${input.pointId}: HTTP ${response.status}`,
		});
	}
	const mimeType = response.headers.get("content-type")?.split(";")[0] ?? input.contentType;
	if (!mimeType.startsWith("image/")) {
		return err({
			code: "IMAGE_DOWNLOAD_ERROR",
			message: `Image embedding backfill received non-image content for ${input.pointId}: ${mimeType}`,
		});
	}
	return ok({
		base64: Buffer.from(await response.arrayBuffer()).toString("base64"),
		mimeType,
	});
}

function detectImageMimeType(bytes: Uint8Array): string | undefined {
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
	if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
		return "image/png";
	}
	if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
	if (
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return "image/webp";
	}
	return undefined;
}

export const imageEmbeddingBackfillHandler = inngest.createFunction(
	{
		id: "backfill-image-embedding",
		name: "Backfill Image Embedding",
		concurrency: { limit: 2 },
		retries: 5,
		triggers: { event: "pkm/image_embedding.backfill_requested" },
	},
	async ({ event, step }) => {
		const input = event.data as ImageEmbeddingBackfillRequest;
		const runBackfill = async () => {
			const deps = getWorkerDeps();
			return executeImageEmbeddingBackfillWithDeps(input, {
				cohereEmbedding: deps.cohereEmbeddingClient,
				voyageEmbedding: deps.voyageMultimodalEmbeddingClient,
				imageNormalizer: normalizeImageForEmbedding,
				assetStorage: deps.assetStorage,
				vectorStore: {
					get: (pointId) => deps.qdrantClient.get(pointId),
					updateNamedVectors: (points) => deps.qdrantClient.updateNamedVectors(points),
					upsertNamedVectors: (points) => deps.qdrantClient.upsertNamedVectors(points),
					setPayload: (ids, payload) => deps.qdrantClient.setPayload(ids, payload),
				},
			});
		};
		let result = await step.run("embed-and-repair-image-vector", runBackfill);
		if (isErr(result) && result.error.code === "COHERE_MONTHLY_LIMIT" && result.error.retryAt) {
			await step.sleepUntil("wait-for-next-cohere-month", new Date(result.error.retryAt));
			result = await step.run("embed-after-cohere-budget-reset", runBackfill);
		}
		if (isErr(result)) {
			if (
				(result.error.code === "COHERE_RATE_LIMIT" ||
					result.error.code === "EMBEDDING_TRANSIENT_ERROR") &&
				result.error.retryAfterMs !== undefined
			) {
				throw new RetryAfterError(result.error.message, result.error.retryAfterMs);
			}
			if (result.error.code === "IMAGE_DECODE_ERROR") {
				throw new NonRetriableError(result.error.message);
			}
			throw new Error(result.error.message);
		}

		await step.run("emit-image-embedding-backfill-completed", async () => {
			await inngest.send({
				name: "pkm/image_embedding.backfill_completed",
				data: {
					...result.value,
					metadata: createEventMetadata("worker", input.correlationId),
				},
			});
		});

		return { status: "completed", ...result.value };
	},
);
