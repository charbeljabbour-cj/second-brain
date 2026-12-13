/**
 * Media Ingest Router
 *
 * tRPC procedures for multimodal content ingestion.
 * Accepts media file URLs and creates document records so the appropriate
 * Inngest pipeline (audio, image, video, or document) can pick them up.
 */

import {
	type SourceProfileOrigin,
	syncGapQueueForSourceProfile,
	upsertSourceProfileForDocument,
} from "@my-second-brain/app";
import type { IVectorStore, VectorSearchResult } from "@my-second-brain/app/ports/vector-store";
import {
	type BookSourceFormat,
	PointType,
	getBookSourceAttachment,
	updateBookSourceAttachment,
	withBookSourceAttachment,
} from "@my-second-brain/domain";
import { z } from "zod";
import { inngest } from "../inngest.ts";
import type { Dependencies } from "../trpc/context.ts";
import { loggedProcedure, router } from "../trpc/trpc.ts";

// =============================================================================
// Input Schemas
// =============================================================================

const modalitySchema = z.enum(["audio", "image", "video", "document"]);

const ingestMediaInputSchema = z.object({
	/** URL of the media file (Telegram file URL or external URL) */
	fileUrl: z.string().url("A valid file URL is required"),
	/** Detected modality of the content */
	modality: modalitySchema,
	/** Original file name (if available) */
	fileName: z.string().optional(),
	/** MIME type of the file */
	mimeType: z.string().optional(),
	/** Title for the document (defaults to file name) */
	title: z.string().optional(),
	/** Caption or description from the user */
	caption: z.string().optional(),
	/** Source of the ingestion (web, api, workflow, etc.) */
	source: z.string().default("web"),
	/** Language hint for audio/video transcription */
	language: z.string().optional(),
	/** Document format hint for document processing */
	documentFormat: z.enum(["pdf", "docx", "pptx"]).optional(),
	/** Source platform for video (youtube, vimeo, direct) */
	videoPlatform: z.string().optional(),
});

const videoSceneQueueInputSchema = z.object({
	limit: z.number().int().min(1).max(200).default(100),
	offset: z.number().int().min(0).default(0),
});

const enqueueLocalVideoSceneInputSchema = z.object({
	documentId: z.string().min(1, "Document ID is required"),
	fileUrl: z.string().url("A valid uploaded video URL is required").optional(),
	fileName: z.string().optional(),
	mimeType: z.string().optional(),
});

const bookSourceQueueInputSchema = z.object({
	limit: z.number().int().min(1).max(200).default(100),
	offset: z.number().int().min(0).default(0),
	status: z
		.enum(["all", "highlights_only", "queued", "processing", "completed", "failed"])
		.default("all"),
});

const attachBookSourceInputSchema = z.object({
	documentId: z.string().min(1, "Document ID is required"),
	fileUrl: z.string().url("A valid uploaded book URL is required"),
	fileName: z.string().trim().min(1, "File name is required").max(500),
	mimeType: z.string().trim().min(1).max(200),
	sizeBytes: z
		.number()
		.int()
		.positive()
		.max(250 * 1024 * 1024),
});

const retryBookSourceInputSchema = z.object({
	documentId: z.string().min(1, "Document ID is required"),
});

// =============================================================================
// Router
// =============================================================================

export const mediaIngestRouter = router({
	/**
	 * List Readwise book-highlight sources and their optional owned full-source
	 * attachment. Highlights are useful immediately; this queue exposes only the
	 * owner action that cannot be automated for copyrighted books.
	 */
	bookSourceQueue: loggedProcedure
		.input(bookSourceQueueInputSchema)
		.query(async ({ ctx, input }) => {
			const docsResult = await ctx.deps.documentRepo.findAll(
				{ limit: 2_000, offset: 0 },
				{ category: ["highlight", "epub"] },
			);
			if (!docsResult.ok) {
				throw new Error(`Failed to list Readwise books: ${docsResult.error.message}`);
			}

			const bookDocuments = docsResult.value.items.filter(isReadwiseBookDocument);
			const profileResult = await ctx.deps.sourceProfileRepo.findByDocumentIds(
				bookDocuments.map((document) => document.id),
			);
			if (!profileResult.ok) {
				throw new Error(`Failed to load book Source Profiles: ${profileResult.error.message}`);
			}
			const profilesByDocumentId = new Map(
				profileResult.value.map((profile) => [profile.documentId, profile]),
			);

			const allItems = bookDocuments.map((document) => {
				const attachment = getBookSourceAttachment(document.modalityMetadata);
				const importedHighlights = document.modalityMetadata?.["readwiseHighlights"];
				const status = attachment?.status ?? "highlights_only";
				return {
					documentId: document.id,
					title: document.title,
					author: document.author,
					url: document.url,
					imageUrl: document.imageUrl,
					highlightCount: Array.isArray(importedHighlights) ? importedHighlights.length : 0,
					status,
					attachment,
					completeness: profilesByDocumentId.get(document.id)?.completeness ?? "unknown",
					lastError: attachment?.error ?? document.lastError,
					updatedAt: document.updatedAt,
				};
			});
			const filtered =
				input.status === "all" ? allItems : allItems.filter((item) => item.status === input.status);
			const items = filtered.slice(input.offset, input.offset + input.limit);

			return {
				items,
				total: filtered.length,
				scanned: bookDocuments.length,
				limit: input.limit,
				offset: input.offset,
				hasMore: input.offset + items.length < filtered.length,
				counts: countBookQueueStatuses(allItems),
			};
		}),

	/**
	 * Attach an owned EPUB/PDF/DOCX/PPTX to the existing canonical Readwise book
	 * document and queue enrichment in place.
	 */
	attachBookSource: loggedProcedure
		.input(attachBookSourceInputSchema)
		.mutation(async ({ ctx, input }) => {
			const documentResult = await ctx.deps.documentRepo.findById(input.documentId);
			if (!documentResult.ok) {
				throw new Error(`Failed to load book document: ${documentResult.error.message}`);
			}
			const document = documentResult.value;
			if (document === null) throw new Error(`Book document not found: ${input.documentId}`);
			if (!isReadwiseBookDocument(document)) {
				throw new Error("Full sources can only be attached to Readwise book-highlight documents.");
			}
			if (!isUploadedBookUrl(input.fileUrl)) {
				throw new Error("Book source must be uploaded through the application first.");
			}

			const format = detectBookSourceFormat(input.fileName, input.mimeType);
			if (format === null) {
				throw new Error("Unsupported book format. Upload EPUB, PDF, DOCX, or PPTX.");
			}

			const now = new Date();
			const metadata = withBookSourceAttachment(document.modalityMetadata, {
				fileUrl: input.fileUrl,
				fileName: input.fileName,
				mimeType: input.mimeType,
				sizeBytes: input.sizeBytes,
				format,
				status: "queued",
				uploadedAt: now.toISOString(),
				updatedAt: now.toISOString(),
				processedAt: null,
				error: null,
				chapterCount: null,
				wordCount: null,
			});
			const updateResult = await ctx.deps.documentRepo.update(document.id, {
				modalityMetadata: metadata,
				...(format === "epub" ? { category: "epub", modality: "text" } : { modality: "document" }),
			});
			if (!updateResult.ok || updateResult.value === null) {
				throw new Error(
					`Failed to attach book source: ${updateResult.ok ? "document disappeared" : updateResult.error.message}`,
				);
			}

			const correlationId = generateCorrelationId();
			await sendBookSourceProcessingEvent({
				documentId: document.id,
				fileUrl: input.fileUrl,
				format,
				correlationId,
			});
			await ctx.deps.eventRepo.create({
				type: "document_ingested",
				payload: {
					event: "book_full_source_attached",
					documentId: document.id,
					fileUrl: input.fileUrl,
					fileName: input.fileName,
					mimeType: input.mimeType,
					sizeBytes: input.sizeBytes,
					format,
					correlationId,
				},
			});

			return {
				queued: true,
				documentId: document.id,
				title: document.title,
				format,
				correlationId,
			};
		}),

	/** Retry processing the already stored owned source without another upload. */
	retryBookSource: loggedProcedure
		.input(retryBookSourceInputSchema)
		.mutation(async ({ ctx, input }) => {
			const documentResult = await ctx.deps.documentRepo.findById(input.documentId);
			if (!documentResult.ok) {
				throw new Error(`Failed to load book document: ${documentResult.error.message}`);
			}
			const document = documentResult.value;
			if (document === null) throw new Error(`Book document not found: ${input.documentId}`);
			if (!isReadwiseBookDocument(document)) {
				throw new Error("Only Readwise book sources can be retried.");
			}

			const attachment = getBookSourceAttachment(document.modalityMetadata);
			if (attachment === null) throw new Error("This book has no attached full source to retry.");
			if (attachment.status === "queued" || attachment.status === "processing") {
				throw new Error("This book source is already queued or processing.");
			}

			const queuedMetadata = updateBookSourceAttachment(document.modalityMetadata, {
				status: "queued",
				processedAt: null,
				error: null,
			});
			if (queuedMetadata === null) throw new Error("The stored book source metadata is invalid.");
			const updateResult = await ctx.deps.documentRepo.update(document.id, {
				modalityMetadata: queuedMetadata,
			});
			if (!updateResult.ok || updateResult.value === null) {
				throw new Error(
					`Failed to queue book source retry: ${updateResult.ok ? "document disappeared" : updateResult.error.message}`,
				);
			}

			const correlationId = generateCorrelationId();
			await sendBookSourceProcessingEvent({
				documentId: document.id,
				fileUrl: attachment.fileUrl,
				format: attachment.format,
				correlationId,
			});
			await ctx.deps.eventRepo.create({
				type: "document_ingested",
				payload: {
					event: "book_full_source_retry_requested",
					documentId: document.id,
					fileUrl: attachment.fileUrl,
					format: attachment.format,
					correlationId,
				},
			});

			return {
				queued: true,
				documentId: document.id,
				title: document.title,
				format: attachment.format,
				correlationId,
			};
		}),

	/**
	 * List videos that have completed transcript-side ingestion but still need
	 * visual scene embeddings.
	 */
	videoSceneQueue: loggedProcedure
		.input(videoSceneQueueInputSchema)
		.query(async ({ ctx, input }) => {
			const docsResult = await ctx.deps.documentRepo.findAll(
				{ limit: input.limit, offset: input.offset },
				{ modality: "video" },
			);
			if (!docsResult.ok) {
				throw new Error(`Failed to list video documents: ${docsResult.error.message}`);
			}

			const items = [];
			for (const document of docsResult.value.items) {
				const item = await buildVideoSceneQueueItem(document, ctx.deps);
				if (item !== null) items.push(item);
			}

			return {
				items,
				scanned: docsResult.value.items.length,
				limit: docsResult.value.limit,
				offset: docsResult.value.offset,
				hasMore: docsResult.value.hasMore,
			};
		}),

	/**
	 * Queue a scene-only video embedding run using a browser-uploaded local MP4.
	 * This leaves the canonical document URL intact in scene metadata.
	 */
	enqueueLocalVideoSceneEmbedding: loggedProcedure
		.input(enqueueLocalVideoSceneInputSchema)
		.mutation(async ({ ctx, input }) => {
			const documentResult = await ctx.deps.documentRepo.findById(input.documentId);
			if (!documentResult.ok) {
				throw new Error(`Failed to load document: ${documentResult.error.message}`);
			}
			const document = documentResult.value;
			if (document === null) {
				throw new Error(`Document not found: ${input.documentId}`);
			}
			if (document.modality !== "video") {
				throw new Error(`Document ${input.documentId} is not a video document`);
			}
			const scenesResult = await ctx.deps.sourceAssetRepo.findVideoScenesByDocumentId(document.id);
			if (!scenesResult.ok) {
				throw new Error(`Failed to inspect video scenes: ${scenesResult.error.message}`);
			}
			const mode = await resolveVideoSceneRunMode(
				document.id,
				scenesResult.value,
				ctx.deps.vectorStore,
			);
			if (mode.requiresLocalUpload && input.fileUrl === undefined) {
				throw new Error("Uploaded local video URL is required for scene or keyframe processing.");
			}

			const correlationId = generateCorrelationId();
			await (
				inngest.send as (event: {
					name: string;
					data: Record<string, unknown>;
				}) => Promise<unknown>
			)({
				name: "pkm/video.process_requested",
				data: {
					documentId: document.id,
					videoUrl: input.fileUrl ?? document.url,
					sourcePlatform:
						input.fileUrl === undefined ? detectVideoPlatform(document.url) : "direct",
					originalSourceUrl: document.url,
					sceneOnly: true,
					keyframesOnly: mode.keyframesOnly,
					keyframeImagesOnly: mode.keyframeImagesOnly,
					force: true,
					metadata: {
						correlationId,
						source: "api",
						timestamp: new Date().toISOString(),
					},
				},
			});

			await ctx.deps.eventRepo.create({
				type: "document_ingested",
				payload: {
					event: mode.keyframeImagesOnly
						? "video_keyframe_image_embedding_backfill_requested"
						: mode.keyframesOnly
							? "video_keyframe_backfill_requested"
							: "video_scene_embedding_requested",
					documentId: document.id,
					uploadedVideoUrl: input.fileUrl ?? null,
					originalSourceUrl: document.url,
					fileName: input.fileName ?? null,
					mimeType: input.mimeType ?? null,
					correlationId,
				},
			});

			return {
				queued: true,
				documentId: document.id,
				title: document.title,
				correlationId,
				keyframesOnly: mode.keyframesOnly,
				keyframeImagesOnly: mode.keyframeImagesOnly,
			};
		}),

	/**
	 * Ingest a media file for multimodal processing.
	 *
	 * Creates a document record and an ingestion event so the appropriate
	 * Inngest pipeline can pick it up for processing.
	 *
	 * Returns the document ID and status.
	 */
	ingestMedia: loggedProcedure.input(ingestMediaInputSchema).mutation(async ({ ctx, input }) => {
		const documentId = generateDocumentId();
		const title = input.title ?? input.fileName ?? `${input.modality} upload`;

		// Create the document record in Postgres
		const createResult = await ctx.deps.documentRepo.create({
			id: documentId,
			url: input.fileUrl,
			title,
			author: null,
			source: input.source,
			category: mapModalityToCategory(input.modality),
			location: "new",
			modality: input.modality,
			siteName: input.source,
			wordCount: null,
			summary: input.caption ?? null,
			content: input.caption ?? null,
			htmlContent: null,
			readingProgress: 0,
			savedAt: new Date(),
		});

		if (!createResult.ok) {
			throw new Error(`Failed to create document: ${createResult.error.message}`);
		}

		const profileResult = await upsertSourceProfileForDocument(
			createResult.value,
			ctx.deps.sourceProfileRepo,
			{
				originHint: getMediaOrigin(input.modality, input.source),
				correlationId: documentId,
				llmClient: ctx.deps.llmClient,
				...(ctx.deps.decisionRecordRepo !== undefined && {
					decisionRecordRepo: ctx.deps.decisionRecordRepo,
				}),
				aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
			},
		);

		if (!profileResult.ok) {
			throw new Error(`Failed to create Source Profile: ${profileResult.error.message}`);
		}

		const gapQueueResult = await syncGapQueueForSourceProfile(profileResult.value, {
			gapQueueRepo: ctx.deps.gapQueueRepo,
		});
		if (!gapQueueResult.ok) {
			throw new Error(`Failed to sync Gap Queue: ${gapQueueResult.error.message}`);
		}

		// Create an event to track the ingestion
		await ctx.deps.eventRepo.create({
			type: "document_ingested",
			payload: {
				documentId,
				modality: input.modality,
				fileUrl: input.fileUrl,
				mimeType: input.mimeType ?? null,
				fileName: input.fileName ?? null,
				source: input.source,
				language: input.language ?? null,
				documentFormat: input.documentFormat ?? null,
				videoPlatform: input.videoPlatform ?? null,
			},
		});

		return {
			documentId,
			modality: input.modality,
			title,
			status: "queued" as const,
		};
	}),
});

// =============================================================================
// Helpers
// =============================================================================

type MediaIngestDeps = Pick<Dependencies, "sourceAssetRepo" | "vectorStore">;

type VideoQueueDocument = {
	readonly id: string;
	readonly title: string;
	readonly url: string;
	readonly modalityMetadata?: Record<string, unknown> | null;
	readonly content: string | null;
	readonly htmlContent: string | null;
	readonly lastError: string | null;
	readonly updatedAt: Date;
	readonly createdAt: Date;
};

type VideoSceneSummary = {
	readonly id: string;
	readonly thumbnailAssetId: string | null;
};

async function buildVideoSceneQueueItem(
	document: VideoQueueDocument,
	deps: MediaIngestDeps,
): Promise<{
	readonly documentId: string;
	readonly title: string;
	readonly url: string;
	readonly sourcePlatform: string;
	readonly status: string;
	readonly lastError: string | null;
	readonly sceneCount: number;
	readonly missingKeyframeCount: number;
	readonly missingKeyframeImageEmbeddingCount: number;
	readonly hasTranscript: boolean;
	readonly updatedAt: Date;
	readonly createdAt: Date;
} | null> {
	const scenesResult = await deps.sourceAssetRepo.findVideoScenesByDocumentId(document.id);
	if (!scenesResult.ok) {
		throw new Error(
			`Failed to inspect video scenes for ${document.id}: ${scenesResult.error.message}`,
		);
	}

	const summary = await summarizeVideoSceneQueueState(
		document.id,
		scenesResult.value,
		deps.vectorStore,
	);
	if (summary === null) return null;

	const metadata = document.modalityMetadata ?? {};
	return {
		documentId: document.id,
		title: document.title,
		url: document.url,
		sourcePlatform: readStringMeta(metadata, "sourcePlatform") ?? detectVideoPlatform(document.url),
		status:
			summary.sceneCount === 0
				? (readStringMeta(metadata, "sceneEmbeddingStatus") ?? summary.status)
				: summary.status,
		lastError: readStringMeta(metadata, "sceneEmbeddingError") ?? document.lastError,
		sceneCount: summary.sceneCount,
		missingKeyframeCount: summary.missingKeyframeCount,
		missingKeyframeImageEmbeddingCount: summary.missingKeyframeImageEmbeddingCount,
		hasTranscript: hasReadableTranscript(document.content, document.htmlContent),
		updatedAt: document.updatedAt,
		createdAt: document.createdAt,
	};
}

async function summarizeVideoSceneQueueState(
	documentId: string,
	scenes: readonly VideoSceneSummary[],
	vectorStore: IVectorStore,
): Promise<{
	readonly status: string;
	readonly sceneCount: number;
	readonly missingKeyframeCount: number;
	readonly missingKeyframeImageEmbeddingCount: number;
} | null> {
	const sceneCount = scenes.length;
	const missingKeyframeCount = scenes.filter((scene) => scene.thumbnailAssetId == null).length;
	const missingKeyframeImageEmbeddingCount =
		sceneCount > 0 && missingKeyframeCount === 0
			? await countMissingKeyframeImageEmbeddings(documentId, scenes, vectorStore)
			: 0;

	if (sceneCount > 0 && missingKeyframeCount === 0 && missingKeyframeImageEmbeddingCount === 0) {
		return null;
	}

	return {
		status:
			missingKeyframeImageEmbeddingCount > 0
				? "missing_keyframe_image_embeddings"
				: sceneCount > 0
					? "missing_keyframes"
					: "missing_scene_embedding",
		sceneCount,
		missingKeyframeCount,
		missingKeyframeImageEmbeddingCount,
	};
}

async function resolveVideoSceneRunMode(
	documentId: string,
	scenes: readonly VideoSceneSummary[],
	vectorStore: IVectorStore,
): Promise<{
	readonly keyframesOnly: boolean;
	readonly keyframeImagesOnly: boolean;
	readonly requiresLocalUpload: boolean;
}> {
	const keyframesOnly = scenes.length > 0 && scenes.some((scene) => scene.thumbnailAssetId == null);
	const keyframeImagesOnly =
		scenes.length > 0 &&
		!keyframesOnly &&
		(await countMissingKeyframeImageEmbeddings(documentId, scenes, vectorStore)) > 0;
	return {
		keyframesOnly,
		keyframeImagesOnly,
		requiresLocalUpload: !keyframeImagesOnly,
	};
}

function generateDocumentId(): string {
	return `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function generateCorrelationId(): string {
	return crypto.randomUUID();
}

type BookQueueDocument = {
	readonly id: string;
	readonly category: string;
	readonly modalityMetadata: Record<string, unknown> | null;
};

function isReadwiseBookDocument(document: BookQueueDocument): boolean {
	if (!document.id.startsWith("readwise_book_")) return false;
	const category = document.modalityMetadata?.["readwiseCategory"];
	return typeof category === "string" && category.toLowerCase() === "books";
}

function detectBookSourceFormat(fileName: string, mimeType: string): BookSourceFormat | null {
	const extension = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
	if (extension === "epub" || mimeType === "application/epub+zip") return "epub";
	if (extension === "pdf" || mimeType === "application/pdf") return "pdf";
	if (
		extension === "docx" ||
		mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	) {
		return "docx";
	}
	if (
		extension === "pptx" ||
		mimeType === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
	) {
		return "pptx";
	}
	return null;
}

function isUploadedBookUrl(value: string): boolean {
	try {
		const url = new URL(value);
		if (
			(url.protocol !== "https:" && url.protocol !== "http:") ||
			!/^\/uploads\/[a-z0-9]+-[0-9a-f-]{36}\.[a-z0-9]+$/i.test(url.pathname)
		) {
			return false;
		}

		const configuredBaseUrl = process.env["MSB_PUBLIC_BASE_URL"];
		if (configuredBaseUrl === undefined || configuredBaseUrl.trim().length === 0) return true;
		return url.origin === new URL(configuredBaseUrl).origin;
	} catch {
		return false;
	}
}

async function sendBookSourceProcessingEvent(input: {
	readonly documentId: string;
	readonly fileUrl: string;
	readonly format: BookSourceFormat;
	readonly correlationId: string;
}): Promise<void> {
	const metadata = {
		correlationId: input.correlationId,
		source: "api",
		timestamp: new Date().toISOString(),
	};
	await (
		inngest.send as (event: {
			readonly name: string;
			readonly data: Record<string, unknown>;
		}) => Promise<unknown>
	)(
		input.format === "epub"
			? {
					name: "pkm/book.epub_process_requested",
					data: {
						documentId: input.documentId,
						documentUrl: input.fileUrl,
						origin: "book_queue",
						force: true,
						metadata,
					},
				}
			: {
					name: "pkm/document.process_requested",
					data: {
						documentId: input.documentId,
						documentUrl: input.fileUrl,
						format: input.format,
						force: true,
						canonicalTextIndex: true,
						metadata,
					},
				},
	);
}

function countBookQueueStatuses(
	items: readonly { readonly status: string }[],
): Record<"highlights_only" | "queued" | "processing" | "completed" | "failed", number> {
	const counts = {
		highlights_only: 0,
		queued: 0,
		processing: 0,
		completed: 0,
		failed: 0,
	};
	for (const item of items) {
		if (item.status in counts) counts[item.status as keyof typeof counts]++;
	}
	return counts;
}

/**
 * Map modality to the closest existing DocumentCategory.
 * The category enum is: article | email | rss | highlight | note | pdf | epub | tweet | video
 */
function mapModalityToCategory(
	modality: string,
): "article" | "email" | "rss" | "highlight" | "note" | "pdf" | "epub" | "tweet" | "video" {
	switch (modality) {
		case "audio":
			return "article"; // No "audio" category; article is closest general purpose
		case "image":
			return "article"; // No "image" category
		case "video":
			return "video";
		case "document":
			return "pdf";
		default:
			return "article";
	}
}

function getMediaOrigin(modality: string, source: string): SourceProfileOrigin {
	if (modality === "video") return "video";
	if (modality === "audio") return "podcast";
	if (source === "web" || source === "api") return "url";
	return "upload";
}

function readStringMeta(meta: Record<string, unknown>, key: string): string | undefined {
	const value = meta[key];
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

function hasReadableTranscript(content: string | null, htmlContent: string | null): boolean {
	return Boolean(content?.trim() || htmlContent?.trim());
}

async function countMissingKeyframeImageEmbeddings(
	documentId: string,
	scenes: readonly {
		readonly id: string;
		readonly thumbnailAssetId: string | null;
	}[],
	vectorStore: IVectorStore,
): Promise<number> {
	const scenesWithKeyframes = scenes.filter((scene) => scene.thumbnailAssetId !== null);
	if (scenesWithKeyframes.length === 0) return 0;

	const sceneIdsWithImageDense = await findSceneIdsWithImageDenseVector(documentId, vectorStore);
	return scenesWithKeyframes.filter((scene) => !sceneIdsWithImageDense.has(scene.id)).length;
}

async function findSceneIdsWithImageDenseVector(
	documentId: string,
	vectorStore: IVectorStore,
): Promise<ReadonlySet<string>> {
	const sceneIds = new Set<string>();
	let offset: string | undefined;

	do {
		const scrollResult = await vectorStore.scroll({
			limit: 200,
			filter: { documentId, pointType: PointType.SceneEmbedding },
			withPayload: true,
			withVector: true,
			...(offset !== undefined && { offset }),
		});
		if (!scrollResult.ok) {
			throw new Error(
				`Failed to inspect scene image vectors for ${documentId}: ${scrollResult.error.message}`,
			);
		}

		for (const point of scrollResult.value.points) {
			if (!hasNamedDenseVector(point, "image_dense")) continue;
			sceneIds.add(point.id);
		}
		offset = scrollResult.value.nextOffset ?? undefined;
	} while (offset !== undefined);

	return sceneIds;
}

function hasNamedDenseVector(point: VectorSearchResult, vectorName: string): boolean {
	const vector = point.vector;
	if (vector === undefined || Array.isArray(vector)) return false;
	const namedVectors = vector as Record<string, unknown>;
	const value = namedVectors[vectorName];
	return Array.isArray(value) && value.length > 0;
}

function detectVideoPlatform(url: string): "youtube" | "vimeo" | "direct" {
	const lowered = url.toLowerCase();
	if (lowered.includes("youtube.com/") || lowered.includes("youtu.be/")) return "youtube";
	if (lowered.includes("vimeo.com/")) return "vimeo";
	return "direct";
}

export type MediaIngestRouter = typeof mediaIngestRouter;
