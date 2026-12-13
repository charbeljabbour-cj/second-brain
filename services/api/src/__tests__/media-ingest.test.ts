import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import { inngest } from "../inngest.ts";
import { appRouter } from "../routers/app.ts";
import type { Dependencies, TRPCContext } from "../trpc/context.ts";
import { createCallerFactory } from "../trpc/trpc.ts";

const videoSceneVectorName = "video_scene";
const imageDenseVectorName = "image_dense";

function createCaller(options?: {
	readonly bookSource?: Record<string, unknown>;
}) {
	const videoDoc = {
		id: "doc-video-1",
		url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
		title: "Video without scenes",
		modality: "video",
		modalityMetadata: {
			sourcePlatform: "youtube",
			sceneEmbeddingStatus: "deferred_media_unavailable",
			sceneEmbeddingError: "server IP blocked",
		},
		content: "Reader transcript text.",
		htmlContent: null,
		lastError: null,
		updatedAt: new Date("2026-07-05T10:00:00Z"),
		createdAt: new Date("2026-07-05T09:00:00Z"),
	};
	const completedVideoDoc = {
		...videoDoc,
		id: "doc-video-2",
		title: "Video with scenes but missing keyframes",
	};
	const fullyCompleteVideoDoc = {
		...videoDoc,
		id: "doc-video-3",
		title: "Video with scenes and keyframes",
	};
	const missingImageEmbeddingVideoDoc = {
		...videoDoc,
		id: "doc-video-4",
		title: "Video with keyframes but missing image vectors",
	};
	const bookDoc = {
		...videoDoc,
		id: "readwise_book_42",
		url: "https://readwise.io/bookreview/42",
		title: "Production Systems",
		author: "Book Author",
		source: "readwise",
		category: "highlight",
		modality: "text",
		modalityMetadata: {
			readwiseBookId: "42",
			readwiseCategory: "books",
			sourceCoverage: "highlights_only",
			readwiseHighlights: [{ id: "rw-1", text: "Production needs explicit ownership." }],
			...(options?.bookSource === undefined ? {} : { bookSource: options.bookSource }),
		},
		imageUrl: null,
	};
	const failedBookDoc = {
		...bookDoc,
		id: "readwise_book_failed",
		title: "Failed Book Source",
		modalityMetadata: {
			...bookDoc.modalityMetadata,
			bookSource: {
				fileUrl:
					"https://brain.example.com/uploads/mbook-00000000-0000-4000-8000-000000000099.pdf",
				fileName: "failed-book.pdf",
				mimeType: "application/pdf",
				sizeBytes: 99_000,
				format: "pdf",
				status: "failed",
				uploadedAt: "2026-07-05T09:00:00.000Z",
				updatedAt: "2026-07-05T10:00:00.000Z",
				processedAt: null,
				error: "Reducto timed out",
				chapterCount: null,
				wordCount: null,
			},
		},
	};
	const findAll = mock(
		async (
			_pagination: { readonly limit: number; readonly offset: number },
			filters?: { readonly modality?: string; readonly category?: readonly string[] },
		) =>
			ok({
				items:
					filters?.modality === "video"
						? [videoDoc, completedVideoDoc, fullyCompleteVideoDoc, missingImageEmbeddingVideoDoc]
						: [bookDoc],
				total: filters?.modality === "video" ? 4 : 1,
				limit: filters?.modality === "video" ? 100 : 2_000,
				offset: 0,
				hasMore: false,
			}),
	);
	const findVideoScenesByDocumentId = mock(async (documentId: string) => {
		if (documentId === "doc-video-2") return ok([{ id: "scene-1", thumbnailAssetId: null }]);
		if (documentId === "doc-video-3") return ok([{ id: "scene-2", thumbnailAssetId: "asset-1" }]);
		if (documentId === "doc-video-4") return ok([{ id: "scene-3", thumbnailAssetId: "asset-2" }]);
		return ok([]);
	});
	const scroll = mock(async (input: { readonly filter?: { readonly documentId?: string } }) => {
		if (input.filter?.documentId === "doc-video-3") {
			return ok({
				points: [
					{
						id: "scene-2",
						payload: {},
						vector: { [videoSceneVectorName]: [0.1], [imageDenseVectorName]: [0.2] },
					},
				],
				nextOffset: null,
			});
		}
		if (input.filter?.documentId === "doc-video-4") {
			return ok({
				points: [
					{
						id: "scene-3",
						payload: {},
						vector: { [videoSceneVectorName]: [0.1] },
					},
				],
				nextOffset: null,
			});
		}
		return ok({ points: [], nextOffset: null });
	});
	const findById = mock(async (documentId: string) =>
		ok(
			documentId === bookDoc.id
				? bookDoc
				: documentId === failedBookDoc.id
					? failedBookDoc
					: documentId === "doc-video-2"
						? {
								...completedVideoDoc,
								modality: "video",
							}
						: documentId === "doc-video-4"
							? {
									...missingImageEmbeddingVideoDoc,
									modality: "video",
								}
							: null,
		),
	);
	const update = mock(async (_documentId: string, data: Record<string, unknown>) =>
		ok({ ...bookDoc, ...data }),
	);
	const findByDocumentIds = mock(async () =>
		ok([
			{
				documentId: bookDoc.id,
				completeness: "partial",
			},
		]),
	);
	const createEvent = mock(async () => ok(undefined));
	const deps = {
		documentRepo: { findAll, findById, update },
		sourceProfileRepo: { findByDocumentIds },
		sourceAssetRepo: { findVideoScenesByDocumentId },
		vectorStore: { scroll },
		eventRepo: { create: createEvent },
	} as unknown as Dependencies;
	const ctx: TRPCContext = {
		deps,
		request: {
			requestId: "test-request",
			timestamp: new Date("2026-07-05T10:00:00Z"),
			ip: null,
			userAgent: null,
		},
		auth: {
			authenticated: true,
			source: "hmac",
		},
	};

	return {
		caller: createCallerFactory(appRouter)(ctx),
		findAll,
		findById,
		update,
		findByDocumentIds,
		findVideoScenesByDocumentId,
		scroll,
		createEvent,
	};
}

describe("mediaIngest router", () => {
	test("lists Readwise book highlights that are waiting for an owned full source", async () => {
		const { caller, findAll, findByDocumentIds } = createCaller();

		const result = await caller.mediaIngest.bookSourceQueue({
			limit: 100,
			offset: 0,
			status: "all",
		});

		expect(findAll).toHaveBeenCalledWith(
			{ limit: 2_000, offset: 0 },
			{ category: ["highlight", "epub"] },
		);
		expect(findByDocumentIds).toHaveBeenCalledWith(["readwise_book_42"]);
		expect(result.total).toBe(1);
		expect(result.counts.highlights_only).toBe(1);
		expect(result.items[0]).toMatchObject({
			documentId: "readwise_book_42",
			title: "Production Systems",
			highlightCount: 1,
			status: "highlights_only",
			completeness: "partial",
			attachment: null,
		});
	});

	test("attaches an EPUB to the canonical Readwise book and queues local EPUB processing", async () => {
		const { caller, update, createEvent } = createCaller();
		const originalSend = inngest.send;
		const send = mock(async () => undefined);
		inngest.send = send;

		try {
			const result = await caller.mediaIngest.attachBookSource({
				documentId: "readwise_book_42",
				fileUrl:
					"https://brain.example.com/uploads/mbook-00000000-0000-4000-8000-000000000042.epub",
				fileName: "production-systems.epub",
				mimeType: "application/epub+zip",
				sizeBytes: 42_000,
			});

			expect(result.queued).toBe(true);
			expect(result.format).toBe("epub");
			expect(update).toHaveBeenCalledWith(
				"readwise_book_42",
				expect.objectContaining({
					category: "epub",
					modality: "text",
					modalityMetadata: expect.objectContaining({
						sourceCoverage: "highlights_only",
						bookSource: expect.objectContaining({
							fileName: "production-systems.epub",
							status: "queued",
						}),
					}),
				}),
			);
			expect(send).toHaveBeenCalledWith(
				expect.objectContaining({
					name: "pkm/book.epub_process_requested",
					data: expect.objectContaining({
						documentId: "readwise_book_42",
						origin: "book_queue",
						force: true,
					}),
				}),
			);
			expect(createEvent).toHaveBeenCalledWith(
				expect.objectContaining({
					type: "document_ingested",
					payload: expect.objectContaining({
						event: "book_full_source_attached",
						format: "epub",
					}),
				}),
			);
		} finally {
			inngest.send = originalSend;
		}
	});

	test("routes attached PDFs through Reducto with canonical text indexing enabled", async () => {
		const { caller } = createCaller();
		const originalSend = inngest.send;
		const send = mock(async () => undefined);
		inngest.send = send;

		try {
			await caller.mediaIngest.attachBookSource({
				documentId: "readwise_book_42",
				fileUrl:
					"https://brain.example.com/uploads/mbook-00000000-0000-4000-8000-000000000042.pdf",
				fileName: "production-systems.pdf",
				mimeType: "application/pdf",
				sizeBytes: 84_000,
			});

			expect(send).toHaveBeenCalledWith(
				expect.objectContaining({
					name: "pkm/document.process_requested",
					data: expect.objectContaining({
						documentId: "readwise_book_42",
						format: "pdf",
						canonicalTextIndex: true,
						force: true,
					}),
				}),
			);
		} finally {
			inngest.send = originalSend;
		}
	});

	test("retries a failed stored book source without another upload", async () => {
		const { caller, update, createEvent } = createCaller();
		const originalSend = inngest.send;
		const send = mock(async () => undefined);
		inngest.send = send;

		try {
			const result = await caller.mediaIngest.retryBookSource({
				documentId: "readwise_book_failed",
			});

			expect(result).toMatchObject({
				queued: true,
				documentId: "readwise_book_failed",
				format: "pdf",
			});
			expect(update).toHaveBeenCalledWith(
				"readwise_book_failed",
				expect.objectContaining({
					modalityMetadata: expect.objectContaining({
						bookSource: expect.objectContaining({
							fileName: "failed-book.pdf",
							status: "queued",
							error: null,
						}),
					}),
				}),
			);
			expect(send).toHaveBeenCalledWith(
				expect.objectContaining({
					name: "pkm/document.process_requested",
					data: expect.objectContaining({
						documentId: "readwise_book_failed",
						format: "pdf",
						canonicalTextIndex: true,
						force: true,
					}),
				}),
			);
			expect(createEvent).toHaveBeenCalledWith(
				expect.objectContaining({
					payload: expect.objectContaining({
						event: "book_full_source_retry_requested",
						format: "pdf",
					}),
				}),
			);
		} finally {
			inngest.send = originalSend;
		}
	});

	test("retries a failed owned book source without another upload", async () => {
		const fileUrl =
			"https://brain.example.com/uploads/mbook-00000000-0000-4000-8000-000000000042.epub";
		const { caller, update, createEvent } = createCaller({
			bookSource: {
				fileUrl,
				fileName: "production-systems.epub",
				mimeType: "application/epub+zip",
				sizeBytes: 42_000,
				format: "epub",
				status: "failed",
				uploadedAt: "2026-07-05T09:00:00.000Z",
				updatedAt: "2026-07-05T09:05:00.000Z",
				processedAt: null,
				error: "Temporary parser failure",
				chapterCount: null,
				wordCount: null,
			},
		});
		const originalSend = inngest.send;
		const send = mock(async () => undefined);
		inngest.send = send;

		try {
			const result = await caller.mediaIngest.retryBookSource({
				documentId: "readwise_book_42",
			});

			expect(result).toMatchObject({
				queued: true,
				documentId: "readwise_book_42",
				format: "epub",
			});
			expect(update).toHaveBeenCalledWith(
				"readwise_book_42",
				expect.objectContaining({
					modalityMetadata: expect.objectContaining({
						bookSource: expect.objectContaining({
							status: "queued",
							processedAt: null,
							error: null,
						}),
					}),
				}),
			);
			expect(send).toHaveBeenCalledWith(
				expect.objectContaining({
					name: "pkm/book.epub_process_requested",
					data: expect.objectContaining({
						documentId: "readwise_book_42",
						documentUrl: fileUrl,
						origin: "book_queue",
						force: true,
					}),
				}),
			);
			expect(createEvent).toHaveBeenCalledWith(
				expect.objectContaining({
					type: "document_ingested",
					payload: expect.objectContaining({
						event: "book_full_source_retry_requested",
						documentId: "readwise_book_42",
						format: "epub",
					}),
				}),
			);
		} finally {
			inngest.send = originalSend;
		}
	});

	test("rejects a book source URL that was not produced by the application upload route", async () => {
		const { caller } = createCaller();

		expect(
			caller.mediaIngest.attachBookSource({
				documentId: "readwise_book_42",
				fileUrl: "https://files.example.com/book.epub",
				fileName: "production-systems.epub",
				mimeType: "application/epub+zip",
				sizeBytes: 42_000,
			}),
		).rejects.toThrow("Book source must be uploaded through the application first.");
	});

	test("lists videos missing scene embeddings", async () => {
		const { caller, findAll, findVideoScenesByDocumentId } = createCaller();

		const result = await caller.mediaIngest.videoSceneQueue({ limit: 100, offset: 0 });

		expect(findAll).toHaveBeenCalledWith({ limit: 100, offset: 0 }, { modality: "video" });
		expect(findVideoScenesByDocumentId).toHaveBeenCalledTimes(4);
		expect(result.items).toHaveLength(3);
		expect(result.items[0]?.documentId).toBe("doc-video-1");
		expect(result.items[0]?.sourcePlatform).toBe("youtube");
		expect(result.items[0]?.status).toBe("deferred_media_unavailable");
		expect(result.items[0]?.lastError).toBe("server IP blocked");
		expect(result.items[0]?.hasTranscript).toBe(true);
		expect(result.items[0]?.missingKeyframeCount).toBe(0);
		expect(result.items[1]?.documentId).toBe("doc-video-2");
		expect(result.items[1]?.status).toBe("missing_keyframes");
		expect(result.items[1]?.sceneCount).toBe(1);
		expect(result.items[1]?.missingKeyframeCount).toBe(1);
		expect(result.items[2]?.documentId).toBe("doc-video-4");
		expect(result.items[2]?.status).toBe("missing_keyframe_image_embeddings");
		expect(result.items[2]?.missingKeyframeImageEmbeddingCount).toBe(1);
	});

	test("queues keyframe-only processing for videos that already have scenes", async () => {
		const { caller, createEvent } = createCaller();
		const originalSend = inngest.send;
		const send = mock(async () => undefined);
		inngest.send = send;

		try {
			const result = await caller.mediaIngest.enqueueLocalVideoSceneEmbedding({
				documentId: "doc-video-2",
				fileUrl: "https://brain.example.com/uploads/local-video.mp4",
				fileName: "local-video.mp4",
				mimeType: "video/mp4",
			});

			expect(result.queued).toBe(true);
			expect(result.keyframesOnly).toBe(true);
			expect(send).toHaveBeenCalledTimes(1);
			const sendCalls = send.mock.calls as unknown as Array<
				[{ name: string; data: Record<string, unknown> }]
			>;
			const payload = sendCalls[0]?.[0];
			expect(payload?.name).toBe("pkm/video.process_requested");
			expect(payload?.data["sceneOnly"]).toBe(true);
			expect(payload?.data["keyframesOnly"]).toBe(true);
			expect(payload?.data["originalSourceUrl"]).toBe(
				"https://www.youtube.com/watch?v=dQw4w9WgXcQ",
			);
			const eventCalls = createEvent.mock.calls as unknown as Array<
				[{ type: string; payload: Record<string, unknown> }]
			>;
			expect(eventCalls[0]?.[0]).toMatchObject({
				type: "document_ingested",
				payload: {
					event: "video_keyframe_backfill_requested",
					documentId: "doc-video-2",
				},
			});
		} finally {
			inngest.send = originalSend;
		}
	});

	test("queues keyframe image embedding processing without a local upload", async () => {
		const { caller, createEvent } = createCaller();
		const originalSend = inngest.send;
		const send = mock(async () => undefined);
		inngest.send = send;

		try {
			const result = await caller.mediaIngest.enqueueLocalVideoSceneEmbedding({
				documentId: "doc-video-4",
			});

			expect(result.queued).toBe(true);
			expect(result.keyframesOnly).toBe(false);
			expect(result.keyframeImagesOnly).toBe(true);
			expect(send).toHaveBeenCalledTimes(1);
			const sendCalls = send.mock.calls as unknown as Array<
				[{ name: string; data: Record<string, unknown> }]
			>;
			const payload = sendCalls[0]?.[0];
			expect(payload?.name).toBe("pkm/video.process_requested");
			expect(payload?.data["sceneOnly"]).toBe(true);
			expect(payload?.data["keyframesOnly"]).toBe(false);
			expect(payload?.data["keyframeImagesOnly"]).toBe(true);
			expect(payload?.data["videoUrl"]).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
			const eventCalls = createEvent.mock.calls as unknown as Array<
				[{ type: string; payload: Record<string, unknown> }]
			>;
			expect(eventCalls[0]?.[0]).toMatchObject({
				type: "document_ingested",
				payload: {
					event: "video_keyframe_image_embedding_backfill_requested",
					documentId: "doc-video-4",
					uploadedVideoUrl: null,
				},
			});
		} finally {
			inngest.send = originalSend;
		}
	});
});
