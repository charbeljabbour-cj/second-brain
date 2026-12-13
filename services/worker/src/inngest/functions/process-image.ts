/**
 * Process Image Function
 *
 * Inngest function that processes image documents through the vision pipeline:
 * 1. Download image from URL
 * 2. Gemini Vision → structured description (content, OCR text, objects, layout)
 * 3. Voyage AI embed the text description → Qdrant text_dense (cross-modal text search)
 * 4. Cohere Embed v4 image embedding → Qdrant image_dense (visual similarity search)
 * 5. Store document with modality='image' and ImageMeta in Postgres
 */

import { createRequire } from "node:module";
import { resolveAiModelForTask } from "@my-second-brain/app";
import type { IAiModelSettingsRepository } from "@my-second-brain/app/ports/repositories";
import type { CohereEmbeddingClient } from "@my-second-brain/clients/cohere/embedding-client";
import type { GeminiVisionClient } from "@my-second-brain/clients/gemini/gemini-vision-client";
import type { VoyageMultimodalEmbeddingClient } from "@my-second-brain/clients/openrouter";
import type { VoyageEmbeddingClient } from "@my-second-brain/clients/voyage/voyage-embedding-client";
import { type SparseVector, generateSparseVector } from "@my-second-brain/domain";
import { getWorkerDeps } from "../../context.ts";
import { createEventMetadata } from "../../events.ts";
import type { WorkerInngest } from "../client.ts";
import type { ImageEmbeddingBackfillRequest } from "./backfill-image-embedding.ts";

const require = createRequire(import.meta.url);

function getInngest(): WorkerInngest {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

// =============================================================================
// Types
// =============================================================================

/**
 * Dependencies for the image processing function
 */
export interface ImageProcessDeps {
	readonly geminiVision: GeminiVisionClient;
	readonly voyageEmbedding: VoyageEmbeddingClient;
	readonly cohereEmbedding: CohereEmbeddingClient;
	readonly voyageMultimodalEmbedding?: VoyageMultimodalEmbeddingClient;
	readonly documentRepo: IImageDocumentRepo;
	readonly vectorStore: IImageVectorStore;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
	readonly enqueueImageEmbeddingBackfill?: (
		request: ImageEmbeddingBackfillRequest,
	) => Promise<void>;
}

/**
 * Repository interface for storing image documents
 */
export interface IImageDocumentRepo {
	updateModalityMetadata(
		documentId: string,
		metadata: {
			readonly modality: "image";
			readonly width: number;
			readonly height: number;
			readonly format: string;
			readonly description: string;
			readonly altText?: string;
		},
	): Promise<void>;
	updateContent(documentId: string, content: string, summary: string): Promise<void>;
}

/**
 * Vector store interface for image embeddings
 */
export interface IImageVectorStore {
	upsertNamedVector(
		pointId: string,
		vectorName: string,
		vector: readonly number[],
		payload: Record<string, unknown>,
		sparseVector?: SparseVector,
	): Promise<void>;
	upsertNamedVectors?(
		pointId: string,
		vectors: Readonly<Record<string, readonly number[]>>,
		payload: Record<string, unknown>,
		sparseVector?: SparseVector,
	): Promise<void>;
}

/**
 * Result of image processing
 */
export interface ImageProcessResult {
	readonly documentId: string;
	readonly description: string;
	readonly objectCount: number;
	readonly hasExtractedText: boolean;
	readonly hasTextEmbedding: boolean;
	readonly hasImageEmbedding: boolean;
	readonly metrics: {
		readonly visionTokens: number;
		readonly durationMs: number;
	};
}

// =============================================================================
// Inngest Handler
// =============================================================================

/**
 * Process image handler
 *
 * Triggered by pkm/image.process_requested events.
 * Runs the full image processing pipeline.
 */
function createProcessImageHandler() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "process-image",
				name: "Process Image",
				retries: 2,
				triggers: { event: "pkm/image.process_requested" },
			},
			async ({ event, step }) => {
				const { documentId, imageUrl, mimeType, metadata, readerFinalTag } = event.data;

				// Step 1: Download image from URL
				await step.run("download-image", async () => {
					const response = await fetch(imageUrl);

					if (!response.ok) {
						throw new Error(
							`Failed to download image (${response.status}): ${response.statusText}`,
						);
					}

					const contentType = response.headers.get("content-type");
					const resolvedMimeType = mimeType ?? contentType?.split(";")[0] ?? "image/jpeg";

					if (!resolvedMimeType.startsWith("image/")) {
						throw new Error(`URL did not return an image. Content-Type: ${resolvedMimeType}`);
					}

					const arrayBuffer = await response.arrayBuffer();
					const base64 = Buffer.from(arrayBuffer).toString("base64");

					return {
						base64,
						mimeType: resolvedMimeType,
						sizeBytes: arrayBuffer.byteLength,
					};
				});

				// Step 2: Run the full image pipeline (vision analysis + embeddings + metadata store)
				const imageResult = await step.run("run-image-pipeline", async () => {
					const deps = getWorkerDeps();

					return executeImageProcessWithDeps(
						{
							documentId,
							imageUrl,
							...(mimeType != null && { mimeType }),
							force: false,
							correlationId: metadata.correlationId,
						},
						{
							geminiVision: deps.geminiVisionClient,
							voyageEmbedding: deps.voyageEmbeddingClient,
							cohereEmbedding: deps.cohereEmbeddingClient,
							voyageMultimodalEmbedding: deps.voyageMultimodalEmbeddingClient,
							vectorStore: {
								async upsertNamedVector(pointId, vectorName, vector, payload, sparseVector) {
									const r = await deps.qdrantClient.upsertNamedVectors([
										{
											id: pointId,
											vectors: { [vectorName]: vector },
											payload,
											...(sparseVector !== undefined && { sparseVector }),
										},
									]);
									if (!r.ok) throw new Error(r.error.message);
								},
								async upsertNamedVectors(pointId, vectors, payload, sparseVector) {
									const r = await deps.qdrantClient.upsertNamedVectors([
										{
											id: pointId,
											vectors,
											payload,
											...(sparseVector !== undefined && { sparseVector }),
										},
									]);
									if (!r.ok) throw new Error(r.error.message);
								},
							},
							documentRepo: {
								async updateModalityMetadata(docId, meta) {
									const r = await deps.documentRepo.updateModalityMetadata(
										docId,
										"image",
										meta as Record<string, unknown>,
									);
									if (!r.ok) throw new Error(r.error.message);
								},
								async updateContent(docId, content, summary) {
									const r = await deps.documentRepo.update(docId, { content, summary });
									if (!r.ok) throw new Error(r.error.message);
								},
							},
							...(deps.aiModelSettingsRepo !== undefined && {
								aiModelSettingsRepo: deps.aiModelSettingsRepo,
							}),
							enqueueImageEmbeddingBackfill: async (request) => {
								await inngest.send({
									name: "pkm/image_embedding.backfill_requested",
									data: request,
								});
							},
						},
					);
				});

				// Step 3: Emit completion event
				await step.run("emit-completion", async () => {
					await inngest.send({
						name: "pkm/image.process_completed",
						data: {
							documentId,
							description: imageResult.description,
							objectCount: imageResult.objectCount,
							hasExtractedText: imageResult.hasExtractedText,
							hasTextEmbedding: imageResult.hasTextEmbedding,
							hasImageEmbedding: imageResult.hasImageEmbedding,
							...(readerFinalTag !== undefined && { readerFinalTag }),
							metadata: createEventMetadata("worker", metadata.correlationId),
						},
					});
				});

				return {
					documentId,
					status: "completed",
					description: imageResult.description,
					objectCount: imageResult.objectCount,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const processImageHandler = createProcessImageHandler();

// =============================================================================
// Testable Function with Dependency Injection
// =============================================================================

/**
 * Execute image processing with injected dependencies.
 *
 * This function allows testing with mock dependencies and is the
 * implementation that production Inngest steps delegate to.
 */
export async function executeImageProcessWithDeps(
	data: {
		readonly documentId: string;
		readonly imageUrl: string;
		readonly mimeType?: string;
		readonly force?: boolean;
		readonly correlationId: string;
	},
	deps: ImageProcessDeps,
): Promise<ImageProcessResult> {
	const startTime = Date.now();
	const { documentId, imageUrl, mimeType } = data;

	// Step 1: Download the image
	const downloadResponse = await fetch(imageUrl);
	if (!downloadResponse.ok) {
		throw new Error(
			`Failed to download image (${downloadResponse.status}): ${downloadResponse.statusText}`,
		);
	}

	const contentType = downloadResponse.headers.get("content-type");
	const resolvedMimeType = mimeType ?? contentType?.split(";")[0] ?? "image/jpeg";

	if (!resolvedMimeType.startsWith("image/")) {
		throw new Error(`URL did not return an image. Content-Type: ${resolvedMimeType}`);
	}

	const arrayBuffer = await downloadResponse.arrayBuffer();
	const imageBase64 = Buffer.from(arrayBuffer).toString("base64");
	const format = resolvedMimeType.split("/")[1] ?? "jpeg";

	// Step 2: Gemini Vision analysis
	const visionModel = await resolveAiModelForTask("image_vision_analysis", {
		...(deps.aiModelSettingsRepo !== undefined && {
			aiModelSettingsRepo: deps.aiModelSettingsRepo,
		}),
	});
	const visionResult = await deps.geminiVision.analyzeImage(imageBase64, resolvedMimeType, {
		model: visionModel,
	});
	if (!visionResult.ok) {
		throw new Error(`Vision analysis failed: ${visionResult.error.message}`);
	}

	const vision = visionResult.value;
	const { description } = vision;

	// Build the text content for embedding (description + extracted text + objects)
	const textParts: string[] = [description.description];
	if (description.extractedText !== undefined && description.extractedText.length > 0) {
		textParts.push(`Extracted text: ${description.extractedText}`);
	}
	if (description.objects.length > 0) {
		textParts.push(`Objects: ${description.objects.join(", ")}`);
	}
	if (description.layout !== undefined) {
		textParts.push(`Layout: ${description.layout}`);
	}
	const combinedText = textParts.join("\n\n");
	const pendingVectors: Record<string, readonly number[]> = {};
	let pendingSparseVector: SparseVector | undefined;
	let pendingPayload: Record<string, unknown> = {
		documentId,
		modality: "image",
		pointType: "document",
		text: combinedText,
		createdAt: new Date().toISOString(),
	};

	// Step 3: Voyage AI text embedding → text_dense vector
	let hasTextEmbedding = false;
	const textEmbedResult = await deps.voyageEmbedding.embedWithInputType(combinedText, "document");
	if (textEmbedResult.ok) {
		const sparseVector = generateSparseVector(combinedText);
		if (deps.vectorStore.upsertNamedVectors === undefined) {
			await deps.vectorStore.upsertNamedVector(
				documentId,
				"text_dense",
				textEmbedResult.value.vector,
				pendingPayload,
				sparseVector.indices.length > 0 ? sparseVector : undefined,
			);
		} else {
			pendingVectors["text_dense"] = textEmbedResult.value.vector;
			pendingSparseVector = sparseVector.indices.length > 0 ? sparseVector : undefined;
		}
		hasTextEmbedding = true;
	}

	// Step 4: dual-write independent image vector spaces; Voyage is primary.
	const voyageImageEmbedResult = await (
		deps.voyageMultimodalEmbedding ?? deps.cohereEmbedding
	).embedImage(imageBase64, resolvedMimeType);
	if (voyageImageEmbedResult.ok) {
		const payload = {
			...pendingPayload,
			imageType: description.imageType,
			hasVoyageImageEmbedding: true,
			voyageImageEmbeddingModel: voyageImageEmbedResult.value.model,
			voyageImageEmbeddingDimensions: voyageImageEmbedResult.value.dimensions,
			voyageImageEmbeddingInputType: "image",
		};
		pendingPayload = payload;
		if (deps.vectorStore.upsertNamedVectors === undefined)
			await deps.vectorStore.upsertNamedVector(
				documentId,
				"image_dense_voyage_mm35",
				voyageImageEmbedResult.value.vector,
				payload,
			);
		else pendingVectors["image_dense_voyage_mm35"] = voyageImageEmbedResult.value.vector;
	}
	const cohereImageEmbedResult = await deps.cohereEmbedding.embedImage(
		imageBase64,
		resolvedMimeType,
	);
	if (cohereImageEmbedResult.ok) {
		const payload = {
			...pendingPayload,
			imageType: description.imageType,
			hasImageEmbedding: true,
			imageEmbeddingModel: cohereImageEmbedResult.value.model,
			imageEmbeddingDimensions: cohereImageEmbedResult.value.dimensions,
			imageEmbeddingInputType: "image",
		};
		pendingPayload = payload;
		if (deps.vectorStore.upsertNamedVectors === undefined)
			await deps.vectorStore.upsertNamedVector(
				documentId,
				"image_dense",
				cohereImageEmbedResult.value.vector,
				payload,
			);
		else pendingVectors["image_dense"] = cohereImageEmbedResult.value.vector;
	}
	if (deps.vectorStore.upsertNamedVectors !== undefined && Object.keys(pendingVectors).length > 0) {
		await deps.vectorStore.upsertNamedVectors(
			documentId,
			pendingVectors,
			pendingPayload,
			pendingSparseVector,
		);
	}
	const hasImageEmbedding = voyageImageEmbedResult.ok;

	// Step 5: Update document in Postgres with modality metadata
	await deps.documentRepo.updateModalityMetadata(documentId, {
		modality: "image",
		width: 0, // Not available from download, could be obtained from image headers
		height: 0,
		format,
		description: description.description,
		...(description.extractedText !== undefined && { altText: description.extractedText }),
	});

	// Store the combined text as document content and description as summary
	await deps.documentRepo.updateContent(documentId, combinedText, description.description);

	const pointPayload = {
		documentId,
		modality: "image",
		pointType: "embedded_image",
		text: combinedText,
		imageType: description.imageType,
		imageUrl,
		createdAt: new Date().toISOString(),
	};
	if (!voyageImageEmbedResult.ok && deps.enqueueImageEmbeddingBackfill !== undefined) {
		await deps.enqueueImageEmbeddingBackfill({
			target: "voyage",
			documentId,
			pointId: documentId,
			source: { kind: "url", url: imageUrl },
			contentType: resolvedMimeType,
			pointPayload,
			correlationId: data.correlationId,
		});
	}
	if (!cohereImageEmbedResult.ok && deps.enqueueImageEmbeddingBackfill !== undefined) {
		await deps.enqueueImageEmbeddingBackfill({
			target: "cohere",
			documentId,
			pointId: documentId,
			source: { kind: "url", url: imageUrl },
			contentType: resolvedMimeType,
			pointPayload,
			correlationId: data.correlationId,
		});
	}

	const durationMs = Date.now() - startTime;

	return {
		documentId,
		description: description.description,
		objectCount: description.objects.length,
		hasExtractedText:
			description.extractedText !== undefined && description.extractedText.length > 0,
		hasTextEmbedding,
		hasImageEmbedding,
		metrics: {
			visionTokens: vision.totalTokens,
			durationMs,
		},
	};
}
