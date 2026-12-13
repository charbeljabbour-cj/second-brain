/**
 * Process Embedded Images Function
 *
 * Inngest function that processes images embedded within text documents (articles,
 * emails, etc.) from Readwise Reader. For each embedded image, runs the full
 * vision + embedding pipeline:
 *
 * 1. Gemini Vision → structured description of the image
 * 2. Voyage AI → embed the text description as text_dense (cross-modal search)
 * 3. Cohere Embed v4 → embed the image as image_dense (visual similarity)
 * 4. Store named vectors in Qdrant, linked back to the parent document
 *
 * Triggered by pkm/embedded_images.process_requested events, which are emitted
 * by sync-reader whenever a text document with embedded images is synced.
 */

import { resolveAiModelForTask } from "@my-second-brain/app";
import type { IAiModelSettingsRepository } from "@my-second-brain/app/ports/repositories";
import type { NamedVectorPoint } from "@my-second-brain/app/ports/vector-store";
import type { CohereEmbeddingClient } from "@my-second-brain/clients/cohere/embedding-client";
import type { GeminiVisionClient } from "@my-second-brain/clients/gemini/gemini-vision-client";
import type { VoyageMultimodalEmbeddingClient } from "@my-second-brain/clients/openrouter";
import type { VoyageEmbeddingClient } from "@my-second-brain/clients/voyage/voyage-embedding-client";
import { generateSparseVector } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import { getWorkerDeps } from "../../context.ts";
import { createEventMetadata } from "../../events.ts";
import { toUUID } from "../../utils/ids.ts";
import { inngest } from "../client.ts";
import type { ImageEmbeddingBackfillRequest } from "./backfill-image-embedding.ts";

// =============================================================================
// Types
// =============================================================================

export interface EmbeddedImageInput {
	readonly url: string;
	readonly altText: string | null;
	readonly nearbyText: string | null;
}

export interface EmbeddedImageProcessDeps {
	readonly geminiVision: GeminiVisionClient;
	readonly voyageEmbedding: VoyageEmbeddingClient;
	readonly cohereEmbedding: CohereEmbeddingClient;
	readonly voyageMultimodalEmbedding?: VoyageMultimodalEmbeddingClient;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
	readonly vectorStore: {
		upsertNamedVectors(
			points: readonly NamedVectorPoint[],
		): Promise<Result<void, { code: string; message: string }>>;
	};
	readonly enqueueImageEmbeddingBackfill?: (
		request: ImageEmbeddingBackfillRequest,
	) => Promise<void>;
}

export interface EmbeddedImagesProcessResult {
	readonly documentId: string;
	readonly processedCount: number;
	readonly failedCount: number;
	readonly durationMs: number;
}

// =============================================================================
// Inngest Function
// =============================================================================

/**
 * Process embedded images from a text document.
 *
 * Triggered by pkm/embedded_images.process_requested.
 * Processes images in parallel (up to BATCH_SIZE at a time).
 */
export const processEmbeddedImagesHandler = inngest.createFunction(
	{
		id: "process-embedded-images",
		name: "Process Embedded Images",
		retries: 2,
		triggers: { event: "pkm/embedded_images.process_requested" },
	},
	async ({ event, step }) => {
		const { documentId, images, metadata } = event.data;

		// Process all embedded images: vision analysis + embeddings + Qdrant upsert
		const processed = await step.run("process-image-batch", async () => {
			const deps = getWorkerDeps();

			const result = await executeEmbeddedImagesProcessWithDeps(
				{
					documentId,
					images,
					correlationId: metadata.correlationId,
				},
				{
					geminiVision: deps.geminiVisionClient,
					voyageEmbedding: deps.voyageEmbeddingClient,
					cohereEmbedding: deps.cohereEmbeddingClient,
					voyageMultimodalEmbedding: deps.voyageMultimodalEmbeddingClient,
					...(deps.aiModelSettingsRepo !== undefined && {
						aiModelSettingsRepo: deps.aiModelSettingsRepo,
					}),
					vectorStore: {
						upsertNamedVectors: (points) => deps.qdrantClient.upsertNamedVectors(points),
					},
					enqueueImageEmbeddingBackfill: async (request) => {
						await inngest.send({
							name: "pkm/image_embedding.backfill_requested",
							data: request,
						});
					},
				},
			);

			if (isErr(result)) {
				throw new Error(`Embedded image processing failed: ${result.error.message}`);
			}

			return result.value;
		});

		// Emit completion event
		await step.run("emit-completion", async () => {
			await inngest.send({
				name: "pkm/embedded_images.process_completed",
				data: {
					documentId,
					processedCount: processed.processedCount,
					failedCount: processed.failedCount,
					metadata: createEventMetadata("worker", metadata.correlationId),
				},
			});
		});

		return {
			documentId,
			processedCount: processed.processedCount,
			failedCount: processed.failedCount,
			status: "completed",
		};
	},
);

// =============================================================================
// Testable Implementation with Dependency Injection
// =============================================================================

const BATCH_SIZE = 5;

/**
 * Process a single embedded image through the full vision + embedding pipeline.
 * Returns a vector point ready to store in Qdrant.
 */
async function processOneImage(
	documentId: string,
	index: number,
	image: EmbeddedImageInput,
	deps: EmbeddedImageProcessDeps,
	visionModel: string,
): Promise<Result<NamedVectorPoint, { code: string; message: string }>> {
	// Step 0: Download the image to get base64 data for Gemini + Cohere
	const downloadResponse = await fetch(image.url);
	if (!downloadResponse.ok) {
		return err({
			code: "DOWNLOAD_ERROR",
			message: `Failed to download embedded image ${index} in doc ${documentId}: HTTP ${downloadResponse.status}`,
		});
	}

	const contentType = downloadResponse.headers.get("content-type");
	const mimeType = contentType?.split(";")[0] ?? "image/jpeg";

	if (!mimeType.startsWith("image/")) {
		return err({
			code: "DOWNLOAD_ERROR",
			message: `Embedded image ${index} in doc ${documentId} did not return an image (Content-Type: ${mimeType})`,
		});
	}

	const arrayBuffer = await downloadResponse.arrayBuffer();
	const imageBase64 = Buffer.from(arrayBuffer).toString("base64");

	// Step 1: Gemini Vision analysis
	const visionResult = await deps.geminiVision.analyzeImage(imageBase64, mimeType, {
		model: visionModel,
	});

	if (isErr(visionResult)) {
		return err({
			code: "VISION_ERROR",
			message: `Gemini Vision failed for image ${index} in doc ${documentId}: ${visionResult.error.message}`,
		});
	}

	const descriptionObj = visionResult.value.description;

	// Build rich text for embedding: Gemini description + alt text + nearby context + extracted objects
	const textParts: string[] = [descriptionObj.description];
	if (image.altText !== null && image.altText.length > 0) {
		textParts.push(image.altText);
	}
	if (image.nearbyText !== null && image.nearbyText.length > 0) {
		textParts.push(image.nearbyText);
	}
	if (descriptionObj.extractedText !== undefined && descriptionObj.extractedText.length > 0) {
		textParts.push(`Extracted text: ${descriptionObj.extractedText}`);
	}
	if (descriptionObj.objects.length > 0) {
		textParts.push(`Objects: ${descriptionObj.objects.join(", ")}`);
	}
	const textForEmbedding = textParts.join(". ");

	// Step 2: Voyage text embedding with document input type (cross-modal text → vector)
	const textEmbedResult = await deps.voyageEmbedding.embedWithInputType(
		textForEmbedding,
		"document",
	);

	if (isErr(textEmbedResult)) {
		return err({
			code: "TEXT_EMBEDDING_ERROR",
			message: `Voyage embedding failed for image ${index} in doc ${documentId}: ${textEmbedResult.error.message}`,
		});
	}

	const textVector = textEmbedResult.value.vector;
	const sparseVector = generateSparseVector(textForEmbedding);

	// Step 3: Cohere Embed v4 image embedding (visual similarity)
	const voyageImageEmbedResult = await (
		deps.voyageMultimodalEmbedding ?? deps.cohereEmbedding
	).embedImage(imageBase64, mimeType);
	const imageEmbedResult = await deps.cohereEmbedding.embedImage(imageBase64, mimeType);

	if (!imageEmbedResult.ok && !voyageImageEmbedResult.ok) {
		// Image embedding failure is non-fatal — store with text vector only
		return ok({
			id: await toUUID(`${documentId}_embedded_img_${index}`),
			vectors: { text_dense: textVector },
			payload: buildPayload(
				documentId,
				index,
				image,
				descriptionObj.description,
				textForEmbedding,
				false,
			),
			...(sparseVector.indices.length > 0 && { sparseVector }),
		});
	}

	return ok({
		id: await toUUID(`${documentId}_embedded_img_${index}`),
		vectors: {
			text_dense: textVector,
			...(voyageImageEmbedResult.ok && {
				image_dense_voyage_mm35: voyageImageEmbedResult.value.vector,
			}),
			...(imageEmbedResult.ok && { image_dense: imageEmbedResult.value.vector }),
		},
		payload: buildPayload(
			documentId,
			index,
			image,
			descriptionObj.description,
			textForEmbedding,
			voyageImageEmbedResult.ok,
			imageEmbedResult.ok
				? { model: imageEmbedResult.value.model, dimensions: imageEmbedResult.value.dimensions }
				: undefined,
		),
		...(sparseVector.indices.length > 0 && { sparseVector }),
	});
}

/**
 * Build the Qdrant payload for an embedded image point.
 */
function buildPayload(
	documentId: string,
	index: number,
	image: EmbeddedImageInput,
	description: string,
	text: string,
	hasVoyageImageEmbedding: boolean,
	imageEmbedding?: { readonly model: string; readonly dimensions: number },
): Record<string, unknown> {
	return {
		documentId,
		text,
		imageUrl: image.url,
		altText: image.altText,
		nearbyText: image.nearbyText,
		description,
		pointType: "embedded_image" as const,
		modality: "image" as const,
		imageIndex: index,
		hasVoyageImageEmbedding,
		hasImageEmbedding: imageEmbedding !== undefined,
		...(imageEmbedding !== undefined && {
			imageEmbeddingModel: imageEmbedding.model,
			imageEmbeddingDimensions: imageEmbedding.dimensions,
			imageEmbeddingInputType: "image",
		}),
		createdAt: new Date().toISOString(),
	};
}

/**
 * Execute embedded image processing with injected dependencies.
 * Processes images in batches; failed images are skipped (non-fatal).
 */
export async function executeEmbeddedImagesProcessWithDeps(
	data: {
		documentId: string;
		images: readonly EmbeddedImageInput[];
		correlationId: string;
	},
	deps: EmbeddedImageProcessDeps,
): Promise<Result<EmbeddedImagesProcessResult, { code: string; message: string }>> {
	const startTime = Date.now();
	const { documentId, images } = data;

	if (images.length === 0) {
		return ok({ documentId, processedCount: 0, failedCount: 0, durationMs: 0 });
	}

	const points: NamedVectorPoint[] = [];
	const visionModel = await resolveAiModelForTask("image_vision_analysis", {
		...(deps.aiModelSettingsRepo !== undefined && {
			aiModelSettingsRepo: deps.aiModelSettingsRepo,
		}),
	});

	let failedCount = 0;

	// Process in batches to respect API rate limits
	for (let i = 0; i < images.length; i += BATCH_SIZE) {
		const batch = images.slice(i, i + BATCH_SIZE);

		const results = await Promise.allSettled(
			batch.map((image, batchIdx) =>
				processOneImage(documentId, i + batchIdx, image, deps, visionModel),
			),
		);

		for (const result of results) {
			if (result.status === "fulfilled" && result.value.ok) {
				points.push(result.value.value);
			} else {
				failedCount++;
			}
		}
	}

	// Store all successfully processed image vectors in one batch
	if (points.length > 0) {
		const storeResult = await deps.vectorStore.upsertNamedVectors(points);
		if (isErr(storeResult)) {
			return err({
				code: "VECTOR_STORE_ERROR",
				message: `Failed to store embedded image vectors for ${documentId}: ${storeResult.error.message}`,
			});
		}
	}

	if (deps.enqueueImageEmbeddingBackfill !== undefined) {
		const enqueueImageEmbeddingBackfill = deps.enqueueImageEmbeddingBackfill;
		const missingImageVectors = points.filter(
			(point) =>
				(point.payload["hasImageEmbedding"] === false ||
					point.payload["hasVoyageImageEmbedding"] === false) &&
				typeof point.payload["imageUrl"] === "string",
		);
		await Promise.all(
			missingImageVectors.flatMap((point) => {
				const targets: ("cohere" | "voyage")[] = [];
				if (point.payload["hasVoyageImageEmbedding"] === false) targets.push("voyage");
				if (point.payload["hasImageEmbedding"] === false) targets.push("cohere");
				return targets.map((target) =>
					enqueueImageEmbeddingBackfill({
						target,
						documentId,
						pointId: point.id,
						source: { kind: "url", url: point.payload["imageUrl"] as string },
						contentType: "image/jpeg",
						pointPayload: point.payload,
						correlationId: data.correlationId,
					}),
				);
			}),
		);
	}

	return ok({
		documentId,
		processedCount: points.length,
		failedCount,
		durationMs: Date.now() - startTime,
	});
}
