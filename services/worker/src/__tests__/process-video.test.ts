/**
 * Video Processing Pipeline Tests
 *
 * Unit tests for the video processing Inngest function.
 * Tests executeVideoProcessWithDeps with mocked dependencies,
 * plus utility functions (detectVideoPlatform, extractYouTubeVideoId, chunkTranscriptForVideo).
 */

import { describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TranscriptionSegment } from "@my-second-brain/app/ports/transcription";
import { PointType } from "@my-second-brain/domain";
import { err, ok } from "@my-second-brain/shared";
import {
	type VideoProcessDeps,
	buildTimestampUrl,
	chunkTranscriptForVideo,
	detectVideoPlatform,
	executeVideoProcessWithDeps,
	executeVideoTranscriptReprocessWithDeps,
	extractYouTubeVideoId,
	resolveVideoMediaUrls,
} from "../inngest/functions/process-video.ts";
import { toUUID } from "../utils/ids.ts";

// =============================================================================
// Test Fixtures
// =============================================================================

const TEST_VIDEO_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const TEST_DOC_ID = "doc_video_123";
const TEST_CORRELATION_ID = "corr_video_abc";

function makeVideoEmbeddingResult(overrides?: {
	segments?: Array<{
		vector: readonly number[];
		startSec: number;
		endSec: number;
		embeddingType: "visual" | "audio" | "transcription";
	}>;
	durationSec?: number;
}) {
	return {
		taskId: "task_video_test",
		model: "marengo3.0",
		durationSec: overrides?.durationSec ?? 60.0,
		segments: overrides?.segments ?? [
			{
				vector: Array.from({ length: 512 }, (_, i) => i * 0.001),
				startSec: 0.0,
				endSec: 6.0,
				embeddingType: "visual" as const,
			},
			{
				vector: Array.from({ length: 512 }, (_, i) => i * 0.002),
				startSec: 6.0,
				endSec: 12.0,
				embeddingType: "visual" as const,
			},
			{
				vector: Array.from({ length: 512 }, (_, i) => i * 0.003),
				startSec: 12.0,
				endSec: 18.0,
				embeddingType: "visual" as const,
			},
		],
	};
}

function makeTranscriptionResult(overrides?: {
	transcript?: string;
	segments?: readonly TranscriptionSegment[];
	durationSec?: number;
	speakerCount?: number;
}) {
	const defaultSegments: TranscriptionSegment[] = [
		{
			start: 0.0,
			end: 5.0,
			text: "Hello and welcome to this video tutorial.",
			speaker: "Speaker 0",
		},
		{
			start: 5.0,
			end: 10.0,
			text: "Today we will learn about system design.",
			speaker: "Speaker 0",
		},
		{
			start: 10.0,
			end: 15.0,
			text: "Let's start with the basics of distributed systems.",
			speaker: "Speaker 0",
		},
	];

	return {
		transcript:
			overrides?.transcript ??
			"Hello and welcome to this video tutorial. Today we will learn about system design. Let's start with the basics of distributed systems.",
		confidence: 0.95,
		durationSec: overrides?.durationSec ?? 60.0,
		speakerCount: overrides?.speakerCount ?? 1,
		language: "en",
		segments: overrides?.segments ?? defaultSegments,
		model: "nova-3",
		requestId: "req_test_123",
	};
}

function createMockDeps(overrides: Partial<VideoProcessDeps> = {}): {
	deps: VideoProcessDeps;
	mocks: {
		embedVideoUrl: ReturnType<typeof mock>;
		embedVideoFile: ReturnType<typeof mock>;
		getEmbeddingResult: ReturnType<typeof mock>;
		transcribeUrl: ReturnType<typeof mock>;
		transcribeBuffer: ReturnType<typeof mock>;
		embedBatch: ReturnType<typeof mock>;
		upsertNamedVectors: ReturnType<typeof mock>;
		updateNamedVectors: ReturnType<typeof mock>;
		getMany: ReturnType<typeof mock>;
		deleteMany: ReturnType<typeof mock>;
		embedImageBatch: ReturnType<typeof mock>;
		findById: ReturnType<typeof mock>;
		updateModalityMetadata: ReturnType<typeof mock>;
		assetStoragePut: ReturnType<typeof mock>;
		assetStorageGet: ReturnType<typeof mock>;
		keyframeExtract: ReturnType<typeof mock>;
		upsertAssets: ReturnType<typeof mock>;
		findAssetsByDocumentId: ReturnType<typeof mock>;
		findVideoScenesByDocumentId: ReturnType<typeof mock>;
		upsertVideoScenes: ReturnType<typeof mock>;
	};
} {
	const embedVideoUrl = mock(() => Promise.resolve(ok(makeVideoEmbeddingResult())));
	const embedVideoFile = mock(() => Promise.resolve(ok(makeVideoEmbeddingResult())));
	const getEmbeddingResult = mock(() => Promise.resolve(ok(makeVideoEmbeddingResult())));
	const transcribeUrl = mock(() => Promise.resolve(ok(makeTranscriptionResult())));
	const transcribeBuffer = mock(() => Promise.resolve(ok(makeTranscriptionResult())));
	const embedBatch = mock(() =>
		Promise.resolve(
			ok({
				embeddings: [{ vector: [0.1, 0.2, 0.3] }],
				model: "voyage-4-large",
				totalTokens: 50,
			}),
		),
	);
	const upsertNamedVectors = mock(() => Promise.resolve(ok(undefined)));
	const updateNamedVectors = mock(() => Promise.resolve(ok(undefined)));
	const getMany = mock((ids: readonly string[]) =>
		Promise.resolve(
			ok(
				ids.map((id) => ({
					id,
					payload: { pointType: PointType.SceneEmbedding },
				})),
			),
		),
	);
	const deleteMany = mock(() => Promise.resolve(ok(undefined)));
	const embedImageBatch = mock(
		(images: readonly { readonly base64: string; readonly mimeType: string }[]) =>
			Promise.resolve(
				ok({
					embeddings: images.map((_, index) => ({
						vector: Array.from({ length: 1536 }, (__, i) => index + i * 0.0001),
						model: "embed-v4.0",
						dimensions: 1536,
					})),
					model: "embed-v4.0",
				}),
			),
	);
	const findById = mock(() => Promise.resolve(ok({ content: null })));
	const updateModalityMetadata = mock(() => Promise.resolve(ok(undefined)));
	const assetStoragePut = mock((input: { readonly index: number }) =>
		Promise.resolve(
			ok({
				storageKey: `documents/doc_video_123/video_keyframe-${input.index}-abcd.jpg`,
				contentType: "image/jpeg",
				sizeBytes: 4,
				checksum: `abcd-${input.index}`,
			}),
		),
	);
	const assetStorageGet = mock(() =>
		Promise.resolve(
			ok({
				bytes: new Uint8Array([1, 2, 3, 4]),
			}),
		),
	);
	const keyframeExtract = mock(() =>
		Promise.resolve(
			ok({
				bytes: new Uint8Array([1, 2, 3, 4]),
				contentType: "image/jpeg" as const,
			}),
		),
	);
	const upsertAssets = mock((assets: readonly { readonly storageKey: string }[]) =>
		Promise.resolve(
			ok(
				assets.map((asset, index) => ({
					id: `asset-${index}-${asset.storageKey}`,
					storageKey: asset.storageKey,
				})),
			),
		),
	);
	const findVideoScenesByDocumentId = mock(() =>
		Promise.resolve(
			ok([
				{
					id: "scene-0",
					documentId: TEST_DOC_ID,
					sceneIndex: 0,
					sourceUrl: TEST_VIDEO_URL,
					sourcePlatform: "youtube",
					startSec: 0,
					endSec: 6,
					embeddingType: "visual",
					embeddingModel: "marengo3.0",
					thumbnailAssetId: null,
					metadata: { provider: "twelvelabs" },
					createdAt: new Date(),
					updatedAt: new Date(),
				},
			]),
		),
	);
	const findAssetsByDocumentId = mock((_documentId: string) =>
		Promise.resolve(
			ok([
				{
					id: "asset-existing-keyframe",
					documentId: TEST_DOC_ID,
					assetType: "video_keyframe" as const,
					storageKey: "documents/doc_video_123/video_keyframe-0-abcd.jpg",
					contentType: "image/jpeg",
					sizeBytes: 4,
					checksum: "abcd-0",
					width: null,
					height: null,
					pageNumber: null,
					bbox: null,
					caption: "Video scene 0 keyframe",
					nearbyText: null,
					textContent: null,
					provider: "ffmpeg",
					providerAssetUrl: TEST_VIDEO_URL,
					metadata: {},
					createdAt: new Date(),
					updatedAt: new Date(),
				},
			]),
		),
	);
	const upsertVideoScenes = mock(() => Promise.resolve(ok([])));

	return {
		deps: {
			videoClient: {
				embedVideoUrl,
				embedVideoFile,
				getEmbeddingResult,
				getModel: () => "marengo3.0",
				getEmbeddingDimensions: () => 512,
			},
			transcriptionClient: {
				transcribeUrl,
				transcribeBuffer,
				getModel: () => "nova-3",
			},
			embeddingClient: {
				embedBatch,
				getDefaultDimensions: () => 1024,
				getModel: () => "voyage-4-large",
			},
			keyframeImageEmbeddingClient: {
				embedImageBatch,
				getModel: () => "embed-v4.0",
			},
			vectorStore: {
				upsertNamedVectors,
				updateNamedVectors,
				getMany,
				deleteMany,
			},
			documentRepo: {
				findById,
				updateModalityMetadata,
			},
			sourceAssetRepo: {
				upsertAssets,
				findAssetsByDocumentId,
				findVideoScenesByDocumentId,
				upsertVideoScenes,
			},
			videoMediaResolver: {
				resolve: mock((videoUrl: string) =>
					Promise.resolve(ok({ videoUrl, audioUrl: videoUrl, resolved: false })),
				),
			},
			...overrides,
		},
		mocks: {
			embedVideoUrl,
			embedVideoFile,
			getEmbeddingResult,
			transcribeUrl,
			transcribeBuffer,
			embedBatch,
			upsertNamedVectors,
			updateNamedVectors,
			getMany,
			deleteMany,
			embedImageBatch,
			findById,
			updateModalityMetadata,
			assetStoragePut,
			assetStorageGet,
			keyframeExtract,
			upsertAssets,
			findAssetsByDocumentId,
			findVideoScenesByDocumentId,
			upsertVideoScenes,
		},
	};
}

// =============================================================================
// detectVideoPlatform tests
// =============================================================================

describe("detectVideoPlatform", () => {
	test("should detect YouTube watch URLs", () => {
		expect(detectVideoPlatform("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("youtube");
	});

	test("should detect YouTube short URLs", () => {
		expect(detectVideoPlatform("https://youtu.be/dQw4w9WgXcQ")).toBe("youtube");
	});

	test("should detect YouTube embed URLs", () => {
		expect(detectVideoPlatform("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("youtube");
	});

	test("should detect YouTube Shorts URLs", () => {
		expect(detectVideoPlatform("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("youtube");
	});

	test("should detect Vimeo URLs", () => {
		expect(detectVideoPlatform("https://vimeo.com/123456789")).toBe("vimeo");
	});

	test("should detect direct video URLs", () => {
		expect(detectVideoPlatform("https://example.com/video.mp4")).toBe("direct");
	});

	test("should be case-insensitive", () => {
		expect(detectVideoPlatform("https://WWW.YOUTUBE.COM/watch?v=abc")).toBe("youtube");
	});
});

// =============================================================================
// extractYouTubeVideoId tests
// =============================================================================

describe("extractYouTubeVideoId", () => {
	test("should extract ID from standard watch URL", () => {
		expect(extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
			"dQw4w9WgXcQ",
		);
	});

	test("should extract ID from short URL", () => {
		expect(extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
	});

	test("should extract ID from embed URL", () => {
		expect(extractYouTubeVideoId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
	});

	test("should extract ID from shorts URL", () => {
		expect(extractYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
	});

	test("should extract ID with extra query params", () => {
		expect(extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30")).toBe(
			"dQw4w9WgXcQ",
		);
	});

	test("should return undefined for non-YouTube URL", () => {
		expect(extractYouTubeVideoId("https://example.com/video.mp4")).toBeUndefined();
	});

	test("should return undefined for invalid YouTube URL", () => {
		expect(extractYouTubeVideoId("https://youtube.com/")).toBeUndefined();
	});
});

describe("buildTimestampUrl", () => {
	test("should add YouTube timestamp query param", () => {
		expect(buildTimestampUrl(TEST_VIDEO_URL, 42.7, "youtube")).toBe(
			"https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
		);
	});

	test("should add media fragment timestamps for non-YouTube sources", () => {
		expect(buildTimestampUrl("https://example.com/video.mp4", 12.9, "direct")).toBe(
			"https://example.com/video.mp4#t=12",
		);
	});
});

describe("resolveVideoMediaUrls", () => {
	test("should pass through non-YouTube URLs", async () => {
		const result = await resolveVideoMediaUrls("https://example.com/video.mp4", "direct");

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.videoUrl).toBe("https://example.com/video.mp4");
			expect(result.value.audioUrl).toBe("https://example.com/video.mp4");
			expect(result.value.resolved).toBe(false);
		}
	});

	test("should return local media paths for YouTube inputs", async () => {
		const result = await resolveVideoMediaUrls(TEST_VIDEO_URL, "youtube", () => ({
			exitCode: 0,
			stdout: "/tmp/msb-video/video.mp4\n",
			stderr: "",
			videoFilePath: "/tmp/msb-video/video.mp4",
			audioFilePath: "/tmp/msb-video/video.mp4",
			cleanupPaths: ["/tmp/msb-video"],
		}));

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.videoUrl).toBe(TEST_VIDEO_URL);
			expect(result.value.audioUrl).toBe(TEST_VIDEO_URL);
			expect(result.value.videoFilePath).toBe("/tmp/msb-video/video.mp4");
			expect(result.value.audioFilePath).toBe("/tmp/msb-video/video.mp4");
			expect(result.value.cleanupPaths).toEqual(["/tmp/msb-video"]);
			expect(result.value.resolved).toBe(true);
		}
	});
});

// =============================================================================
// chunkTranscriptForVideo tests
// =============================================================================

describe("chunkTranscriptForVideo", () => {
	test("should return empty array for no segments", async () => {
		const result = await chunkTranscriptForVideo([], TEST_DOC_ID);
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value).toEqual([]);
	});

	test("should create single chunk for short transcript", async () => {
		const segments: TranscriptionSegment[] = [
			{ start: 0, end: 5, text: "Hello world", speaker: "Speaker 0" },
		];

		const result = await chunkTranscriptForVideo(segments, TEST_DOC_ID);

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.error.message);
		expect(result.value).toHaveLength(1);
		expect(result.value[0]?.id).toBe(await toUUID(`${TEST_DOC_ID}_video_audio_0`));
		expect(result.value[0]?.text).toContain("Hello world");
		expect(result.value[0]?.startSec).toBe(0);
		expect(result.value[0]?.endSec).toBe(5);
	});

	test("should include speaker labels in chunk text", async () => {
		const segments: TranscriptionSegment[] = [
			{ start: 0, end: 5, text: "Hello", speaker: "Speaker 0" },
		];

		const result = await chunkTranscriptForVideo(segments, TEST_DOC_ID);

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.error.message);
		expect(result.value[0]?.text).toBe("[Speaker 0]: Hello");
		expect(result.value[0]?.tokenCount).toBeGreaterThan(0);
	});

	test("should split long transcripts into multiple chunks", async () => {
		const longText = "A".repeat(800);
		const segments: TranscriptionSegment[] = [
			{ start: 0, end: 5, text: longText },
			{ start: 5, end: 10, text: longText },
		];

		const result = await chunkTranscriptForVideo(segments, TEST_DOC_ID);

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.error.message);
		expect(result.value.length).toBeGreaterThan(1);
	});

	test("should use deterministic UUID IDs for video audio chunks", async () => {
		const segments: TranscriptionSegment[] = [{ start: 0, end: 5, text: "Test segment" }];

		const result = await chunkTranscriptForVideo(segments, "doc_123");

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.error.message);
		// ID must be a valid UUID (deterministic from input string)
		expect(result.value[0]?.id).toBe(await toUUID("doc_123_video_audio_0"));
		expect(result.value[0]?.id).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
		);
	});

	test("should skip empty segments", async () => {
		const segments: TranscriptionSegment[] = [
			{ start: 0, end: 5, text: "" },
			{ start: 5, end: 10, text: "  " },
			{ start: 10, end: 15, text: "Actual content" },
		];

		const result = await chunkTranscriptForVideo(segments, TEST_DOC_ID);

		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.error.message);
		expect(result.value).toHaveLength(1);
		expect(result.value[0]?.text).toContain("Actual content");
	});

	test("should track speaker changes across chunks", async () => {
		const segments: TranscriptionSegment[] = [
			{ start: 0, end: 5, text: "Hello", speaker: "Speaker 0" },
			{ start: 5, end: 10, text: "World", speaker: "Speaker 1" },
		];

		const result = await chunkTranscriptForVideo(segments, TEST_DOC_ID);

		// Single chunk with mixed speakers should have undefined speaker
		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.error.message);
		expect(result.value).toHaveLength(1);
		expect(result.value[0]?.speaker).toBeUndefined();
	});
});

// =============================================================================
// executeVideoProcessWithDeps tests
// =============================================================================

describe("executeVideoProcessWithDeps", () => {
	// -------------------------------------------------------------------------
	// Happy Path
	// -------------------------------------------------------------------------

	test("should process video through the full pipeline", async () => {
		const { deps } = createMockDeps();

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.documentId).toBe(TEST_DOC_ID);
			expect(result.value.durationSec).toBe(60.0);
			expect(result.value.sceneCount).toBe(3);
			expect(result.value.audioChunkCount).toBeGreaterThanOrEqual(1);
			expect(result.value.hasSubtitles).toBe(true);
			expect(result.value.sourcePlatform).toBe("youtube");
			expect(result.value.language).toBe("en");
			expect(result.value.videoModel).toBe("marengo3.0");
			expect(result.value.transcriptionModel).toBe("nova-3");
			expect(result.value.durationMs).toBeGreaterThanOrEqual(0);
		}
	});

	test("should call TwelveLabs with visual embedding options", async () => {
		const { deps, mocks } = createMockDeps();

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.embedVideoUrl).toHaveBeenCalledTimes(1);
		const args = mocks.embedVideoUrl.mock.calls[0];
		expect(args).toBeDefined();
		if (args === undefined) {
			throw new Error("Expected embedVideoUrl call");
		}
		expect(args[0]).toBe(TEST_VIDEO_URL);
		expect(args[1]).toEqual({ embeddingOptions: ["visual"] });
	});

	test("should send resolved YouTube media URLs to video and audio clients", async () => {
		const resolver = {
			resolve: mock(() =>
				Promise.resolve(
					ok({
						videoUrl: "https://media.example/video.mp4",
						audioUrl: "https://media.example/audio.m4a",
						resolved: true,
					}),
				),
			),
		};
		const { deps, mocks } = createMockDeps({ videoMediaResolver: resolver });

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(resolver.resolve).toHaveBeenCalledWith(TEST_VIDEO_URL, "youtube");
		expect(mocks.embedVideoUrl.mock.calls[0]?.[0]).toBe("https://media.example/video.mp4");
		expect(mocks.transcribeUrl.mock.calls[0]?.[0]).toBe("https://media.example/audio.m4a");
	});

	test("should upload resolved local YouTube files to video and transcription clients", async () => {
		const tempDir = mkdtempSync(join(tmpdir(), "msb-video-test-"));
		const videoFilePath = join(tempDir, "video.mp4");
		writeFileSync(videoFilePath, "fake video bytes");
		const resolver = {
			resolve: mock(() =>
				Promise.resolve(
					ok({
						videoUrl: TEST_VIDEO_URL,
						audioUrl: TEST_VIDEO_URL,
						videoFilePath,
						audioFilePath: videoFilePath,
						cleanupPaths: [tempDir],
						resolved: true,
					}),
				),
			),
		};
		const { deps, mocks } = createMockDeps({ videoMediaResolver: resolver });

		try {
			await executeVideoProcessWithDeps(
				{
					documentId: TEST_DOC_ID,
					videoUrl: TEST_VIDEO_URL,
					correlationId: TEST_CORRELATION_ID,
				},
				deps,
			);
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}

		expect(mocks.embedVideoFile).toHaveBeenCalledTimes(1);
		expect(mocks.embedVideoFile.mock.calls[0]?.[0]).toBe(videoFilePath);
		expect(mocks.embedVideoUrl).not.toHaveBeenCalled();
		expect(mocks.transcribeBuffer).toHaveBeenCalledTimes(1);
		expect(mocks.transcribeUrl).not.toHaveBeenCalled();
	});

	test("should store scene embeddings in Qdrant with video_scene vector name", async () => {
		const { deps, mocks } = createMockDeps();

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		// First upsert call should be scene embeddings
		expect(mocks.upsertNamedVectors).toHaveBeenCalled();
		const firstCall = mocks.upsertNamedVectors.mock.calls[0];
		expect(firstCall).toBeDefined();
		if (firstCall === undefined) {
			throw new Error("Expected scene vector upsert call");
		}
		const points = firstCall[0] as Array<{
			id: string;
			vectors: Record<string, readonly number[]>;
			payload: Record<string, unknown>;
			sparseVector?: { indices: readonly number[]; values: readonly number[] };
		}>;

		expect(points).toHaveLength(3);
		// IDs are deterministic UUIDs derived from the logical key
		expect(points[0]?.id).toBe(await toUUID(`${TEST_DOC_ID}_scene_0`));
		expect(points[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
		expect(points[0]?.vectors).toHaveProperty("video_scene");
		expect(points[0]?.vectors["video_scene"]).toHaveLength(512);
		expect(points[0]?.payload["modality"]).toBe("video");
		expect(points[0]?.payload["pointType"]).toBe("scene_embedding");
		expect(points[0]?.payload["sceneId"]).toBe(await toUUID(`${TEST_DOC_ID}_scene_0`));
		expect(points[0]?.payload["sceneIndex"]).toBe(0);
		expect(points[0]?.payload["sourceUrl"]).toBe(TEST_VIDEO_URL);
		expect(points[0]?.payload["timestampUrl"]).toBe(
			"https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=0s",
		);
		expect(points[0]?.payload["sourcePlatform"]).toBe("youtube");
		expect(points[0]?.payload["startSec"]).toBe(0.0);
		expect(points[0]?.payload["endSec"]).toBe(6.0);
		expect(points[0]?.sparseVector).toBeUndefined();
	});

	test("should persist video scene references with source timestamps", async () => {
		const { deps, mocks } = createMockDeps();

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.upsertVideoScenes).toHaveBeenCalledTimes(1);
		const args = mocks.upsertVideoScenes.mock.calls[0] as unknown as [
			Array<{
				id: string;
				documentId: string;
				sceneIndex: number;
				sourceUrl: string;
				sourcePlatform: string;
				startSec: number;
				endSec: number;
				embeddingType: string;
				embeddingModel: string;
				metadata: Record<string, unknown>;
			}>,
		];

		expect(args[0]).toHaveLength(3);
		expect(args[0][0]?.id).toBe(await toUUID(`${TEST_DOC_ID}_scene_0`));
		expect(args[0][0]?.documentId).toBe(TEST_DOC_ID);
		expect(args[0][0]?.sceneIndex).toBe(0);
		expect(args[0][0]?.sourceUrl).toBe(TEST_VIDEO_URL);
		expect(args[0][0]?.sourcePlatform).toBe("youtube");
		expect(args[0][0]?.startSec).toBe(0);
		expect(args[0][0]?.endSec).toBe(6);
		expect(args[0][0]?.embeddingType).toBe("visual");
		expect(args[0][0]?.embeddingModel).toBe("marengo3.0");
		expect(args[0][0]?.metadata["timestampUrl"]).toBe(
			"https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=0s",
		);
		expect(args[0][0]?.metadata["provider"]).toBe("twelvelabs");
	});

	test("should store keyframe assets and link them to video scenes", async () => {
		const { deps, mocks } = createMockDeps({
			videoMediaResolver: {
				resolve: mock((videoUrl: string) =>
					Promise.resolve(
						ok({
							videoUrl,
							audioUrl: videoUrl,
							videoFilePath: "/tmp/local-video.mp4",
							resolved: true,
						}),
					),
				),
			},
		});
		const depsWithKeyframes: VideoProcessDeps = {
			...deps,
			assetStorage: { put: mocks.assetStoragePut, get: mocks.assetStorageGet },
			keyframeExtractor: { extract: mocks.keyframeExtract },
		};

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			depsWithKeyframes,
		);

		expect(mocks.keyframeExtract).toHaveBeenCalledTimes(3);
		expect(mocks.keyframeExtract.mock.calls[0]?.[0]).toEqual({
			source: "/tmp/local-video.mp4",
			timestampSec: 3,
			sceneIndex: 0,
		});
		expect(mocks.assetStoragePut).toHaveBeenCalledTimes(3);
		expect(mocks.assetStoragePut.mock.calls[0]?.[0]).toMatchObject({
			documentId: TEST_DOC_ID,
			assetKind: "video_keyframe",
			index: 0,
			contentType: "image/jpeg",
		});
		expect(mocks.upsertAssets).toHaveBeenCalledTimes(3);
		expect(mocks.embedImageBatch).toHaveBeenCalledTimes(1);
		const imageEmbedArgs = mocks.embedImageBatch.mock.calls[0] as unknown as [
			readonly { readonly base64: string; readonly mimeType: string }[],
		];
		expect(imageEmbedArgs[0]).toHaveLength(3);
		expect(imageEmbedArgs[0][0]?.mimeType).toBe("image/jpeg");
		expect(imageEmbedArgs[0][0]?.base64).toBe("AQIDBA==");
		expect(mocks.upsertVideoScenes).toHaveBeenCalledTimes(1);

		const args = mocks.upsertVideoScenes.mock.calls[0] as unknown as [
			Array<{
				thumbnailAssetId?: string;
				metadata: Record<string, unknown>;
			}>,
		];
		expect(args[0][0]?.thumbnailAssetId).toBe(
			"asset-0-documents/doc_video_123/video_keyframe-0-abcd.jpg",
		);
		expect(args[0][0]?.metadata["keyframeStatus"]).toBe("stored");
		expect(args[0][0]?.metadata["keyframeStorageKey"]).toBe(
			"documents/doc_video_123/video_keyframe-0-abcd.jpg",
		);
		expect(args[0][0]?.metadata["keyframeImageEmbeddingStatus"]).toBe("completed");
		expect(args[0][0]?.metadata["keyframeImageEmbeddingModel"]).toBe("embed-v4.0");

		const sceneVectorCall = mocks.upsertNamedVectors.mock.calls[0] as unknown as [
			Array<{
				vectors: Record<string, readonly number[]>;
				payload: Record<string, unknown>;
			}>,
		];
		expect(sceneVectorCall[0][0]?.vectors["video_scene"]).toHaveLength(512);
		expect(sceneVectorCall[0][0]?.vectors["image_dense"]).toHaveLength(1536);
		expect(sceneVectorCall[0][0]?.payload["keyframeImageEmbeddingModel"]).toBe("embed-v4.0");
	});

	test("should keep scene storage best-effort when keyframe extraction fails", async () => {
		const { deps, mocks } = createMockDeps({
			videoMediaResolver: {
				resolve: mock((videoUrl: string) =>
					Promise.resolve(
						ok({
							videoUrl,
							audioUrl: videoUrl,
							videoFilePath: "/tmp/local-video.mp4",
							resolved: true,
						}),
					),
				),
			},
		});
		(mocks.keyframeExtract as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(err({ code: "VIDEO_KEYFRAME_ERROR", message: "ffmpeg failed" })),
		);
		const depsWithKeyframes: VideoProcessDeps = {
			...deps,
			assetStorage: { put: mocks.assetStoragePut, get: mocks.assetStorageGet },
			keyframeExtractor: { extract: mocks.keyframeExtract },
		};

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			depsWithKeyframes,
		);

		expect(result.ok).toBe(true);
		expect(mocks.assetStoragePut).not.toHaveBeenCalled();
		expect(mocks.upsertAssets).not.toHaveBeenCalled();
		expect(mocks.upsertVideoScenes).toHaveBeenCalledTimes(1);
		const args = mocks.upsertVideoScenes.mock.calls[0] as unknown as [
			Array<{
				thumbnailAssetId?: string;
				metadata: Record<string, unknown>;
			}>,
		];
		expect(args[0][0]?.thumbnailAssetId).toBeUndefined();
		expect(args[0][0]?.metadata["keyframeStatus"]).toBe("failed");
		expect(args[0][0]?.metadata["keyframeError"]).toBe("ffmpeg failed");
	});

	test("should backfill missing keyframes without rerunning TwelveLabs", async () => {
		const { deps, mocks } = createMockDeps({
			videoMediaResolver: {
				resolve: mock((videoUrl: string) =>
					Promise.resolve(
						ok({
							videoUrl,
							audioUrl: videoUrl,
							videoFilePath: "/tmp/local-video.mp4",
							resolved: true,
						}),
					),
				),
			},
		});
		const depsWithKeyframes: VideoProcessDeps = {
			...deps,
			assetStorage: { put: mocks.assetStoragePut, get: mocks.assetStorageGet },
			keyframeExtractor: { extract: mocks.keyframeExtract },
		};

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: "https://brain.example.com/uploads/local-video.mp4",
				sourcePlatform: "direct",
				originalSourceUrl: TEST_VIDEO_URL,
				sceneOnly: true,
				keyframesOnly: true,
				correlationId: TEST_CORRELATION_ID,
			},
			depsWithKeyframes,
		);

		expect(result.ok).toBe(true);
		expect(mocks.embedVideoUrl).not.toHaveBeenCalled();
		expect(mocks.embedVideoFile).not.toHaveBeenCalled();
		expect(mocks.transcribeUrl).not.toHaveBeenCalled();
		expect(mocks.embedBatch).not.toHaveBeenCalled();
		expect(mocks.findVideoScenesByDocumentId).toHaveBeenCalledWith(TEST_DOC_ID);
		expect(mocks.keyframeExtract).toHaveBeenCalledTimes(1);
		expect(mocks.keyframeExtract.mock.calls[0]?.[0]).toEqual({
			source: "/tmp/local-video.mp4",
			timestampSec: 3,
			sceneIndex: 0,
		});
		expect(mocks.embedImageBatch).toHaveBeenCalledTimes(1);
		expect(mocks.updateNamedVectors).toHaveBeenCalledTimes(1);
		const vectorUpdateArgs = mocks.updateNamedVectors.mock.calls[0] as unknown as [
			Array<{ id: string; vectors: Record<string, readonly number[]> }>,
		];
		expect(vectorUpdateArgs[0][0]?.id).toBe("scene-0");
		expect(vectorUpdateArgs[0][0]?.vectors["image_dense"]).toHaveLength(1536);
		expect(mocks.upsertVideoScenes).toHaveBeenCalledTimes(1);
		const args = mocks.upsertVideoScenes.mock.calls[0] as unknown as [
			Array<{
				thumbnailAssetId?: string;
				metadata: Record<string, unknown>;
			}>,
		];
		expect(args[0][0]?.thumbnailAssetId).toBe(
			"asset-0-documents/doc_video_123/video_keyframe-0-abcd.jpg",
		);
		expect(args[0][0]?.metadata["keyframeStatus"]).toBe("stored");
		expect(args[0][0]?.metadata["keyframeImageEmbeddingStatus"]).toBe("completed");
		expect(mocks.updateModalityMetadata).toHaveBeenCalledTimes(1);
	});

	test.each([false, true])(
		"restores scene vectors from durable sources (Voyage: %s)",
		async (useVoyage) => {
			const { deps, mocks } = createMockDeps();
			mocks.getMany.mockImplementation(() =>
				Promise.resolve(
					ok(
						useVoyage ? [{ id: "scene-0", payload: { pointType: PointType.SceneEmbedding } }] : [],
					),
				),
			);
			const embedSceneFrames = mock(async () =>
				ok([{ vector: Array.from({ length: 1024 }, () => 0.1) }]),
			);
			const findAssetsByDocumentId = mock((_documentId: string) =>
				Promise.resolve(
					ok([
						{
							id: "asset-existing-keyframe",
							documentId: TEST_DOC_ID,
							assetType: "video_keyframe" as const,
							storageKey: "documents/doc_video_123/video_keyframe-0-abcd.jpg",
							contentType: "image/jpeg",
							sizeBytes: 4,
							checksum: "abcd-0",
							width: null,
							height: null,
							pageNumber: null,
							bbox: null,
							caption: "Video scene 0 keyframe",
							nearbyText: null,
							textContent: null,
							provider: "ffmpeg",
							providerAssetUrl: TEST_VIDEO_URL,
							metadata: {},
							createdAt: new Date(),
							updatedAt: new Date(),
						},
					]),
				),
			);
			const findVideoScenesByDocumentId = mock(() =>
				Promise.resolve(
					ok([
						{
							id: "scene-0",
							documentId: TEST_DOC_ID,
							sceneIndex: 0,
							sourceUrl: TEST_VIDEO_URL,
							sourcePlatform: "youtube",
							startSec: 0,
							endSec: 6,
							embeddingType: "visual",
							embeddingModel: "marengo3.0",
							thumbnailAssetId: "asset-existing-keyframe",
							metadata: {
								provider: "twelvelabs",
								providerTaskId: "task_video_test",
								keyframeTimestampSec: 3,
								timestampUrl: `${TEST_VIDEO_URL}&t=0s`,
							},
							createdAt: new Date(),
							updatedAt: new Date(),
						},
					]),
				),
			);
			const depsWithAssetRead: VideoProcessDeps = {
				...deps,
				videoClient: useVoyage
					? {
							...deps.videoClient,
							getVectorName: () => "video_scene_voyage_mm35",
							getProviderName: () => "voyage",
							getModel: () => "voyage-multimodal-3.5",
							getEmbeddingDimensions: () => 1024,
							embedSceneFrames,
						}
					: deps.videoClient,
				assetStorage: { put: mocks.assetStoragePut, get: mocks.assetStorageGet },
				sourceAssetRepo: {
					upsertAssets: mocks.upsertAssets,
					findAssetsByDocumentId,
					findVideoScenesByDocumentId,
					upsertVideoScenes: mocks.upsertVideoScenes,
				},
			};

			const result = await executeVideoProcessWithDeps(
				{
					documentId: TEST_DOC_ID,
					videoUrl: TEST_VIDEO_URL,
					sceneOnly: true,
					keyframeImagesOnly: true,
					correlationId: TEST_CORRELATION_ID,
				},
				depsWithAssetRead,
			);

			expect(result.ok).toBe(true);
			expect(mocks.embedVideoUrl).not.toHaveBeenCalled();
			expect(mocks.embedVideoFile).not.toHaveBeenCalled();
			if (useVoyage) {
				expect(mocks.getEmbeddingResult).not.toHaveBeenCalled();
				expect(embedSceneFrames).toHaveBeenCalledTimes(1);
			} else expect(mocks.getEmbeddingResult).toHaveBeenCalledWith("task_video_test");
			expect(mocks.keyframeExtract).not.toHaveBeenCalled();
			expect(mocks.transcribeUrl).not.toHaveBeenCalled();
			expect(mocks.assetStorageGet).toHaveBeenCalledWith(
				"documents/doc_video_123/video_keyframe-0-abcd.jpg",
			);
			expect(mocks.embedImageBatch).toHaveBeenCalledTimes(1);
			const imageBatchArgs = mocks.embedImageBatch.mock.calls[0] as unknown as [
				Array<{ base64: string; mimeType: string }>,
			];
			expect(imageBatchArgs[0][0]).toEqual({ base64: "AQIDBA==", mimeType: "image/jpeg" });
			if (useVoyage) {
				expect(mocks.upsertNamedVectors).not.toHaveBeenCalled();
				const points = mocks.updateNamedVectors.mock.calls.flatMap(([rows]) => rows);
				expect(points[0]?.id).toBe("scene-0");
				expect(points[0]?.vectors["video_scene_voyage_mm35"]).toHaveLength(1024);
				expect(points[0]?.vectors["video_scene"]).toBeUndefined();
			} else {
				expect(mocks.updateNamedVectors).not.toHaveBeenCalled();
				expect(mocks.upsertNamedVectors).toHaveBeenCalledTimes(1);
				const vectorUpdateArgs = mocks.upsertNamedVectors.mock.calls[0] as unknown as [
					Array<{
						id: string;
						vectors: Record<string, readonly number[]>;
						payload: Record<string, unknown>;
					}>,
				];
				expect(vectorUpdateArgs[0][0]?.id).toBe("scene-0");
				expect(vectorUpdateArgs[0][0]?.vectors["video_scene"]).toHaveLength(512);
				expect(vectorUpdateArgs[0][0]?.vectors["image_dense"]).toHaveLength(1536);
				expect(vectorUpdateArgs[0][0]?.payload["pointType"]).toBe("scene_embedding");
				expect(vectorUpdateArgs[0][0]?.payload["keyframeAssetId"]).toBe("asset-existing-keyframe");
			}
			expect(mocks.upsertVideoScenes).toHaveBeenCalledTimes(1);
			const upsertSceneArgs = mocks.upsertVideoScenes.mock.calls[0] as unknown as [
				Array<{ thumbnailAssetId?: string; metadata: Record<string, unknown> }>,
			];
			expect(upsertSceneArgs[0][0]?.thumbnailAssetId).toBe("asset-existing-keyframe");
			expect(upsertSceneArgs[0][0]?.metadata["keyframeImageEmbeddingStatus"]).toBe("completed");
			expect(upsertSceneArgs[0][0]?.metadata["videoSceneVectorStatus"]).toBe("recovered");
			expect(mocks.updateModalityMetadata).toHaveBeenCalledTimes(1);
		},
	);

	test("should transcribe audio track with Deepgram", async () => {
		const { deps, mocks } = createMockDeps();

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.transcribeUrl).toHaveBeenCalledTimes(1);
		const args = mocks.transcribeUrl.mock.calls[0];
		expect(args).toBeDefined();
		if (args === undefined) {
			throw new Error("Expected transcribeUrl call");
		}
		expect(args[0]).toBe(TEST_VIDEO_URL);
		expect(args[1]).toEqual({ diarize: true });
	});

	test("should reuse existing Reader transcript for YouTube videos and skip Deepgram", async () => {
		const resolver = {
			resolve: mock(() =>
				Promise.resolve(
					ok({
						videoUrl: "https://media.example/video.mp4",
						audioUrl: "https://media.example/audio.m4a",
						resolved: true,
					}),
				),
			),
		};
		const { deps, mocks } = createMockDeps({ videoMediaResolver: resolver });
		const readerTranscript =
			"Reader transcript paragraph one. Reader transcript paragraph two with enough text to embed.";
		(mocks.findById as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(ok({ content: readerTranscript })),
		);

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.findById).toHaveBeenCalledWith(TEST_DOC_ID);
		expect(resolver.resolve).toHaveBeenCalledWith(TEST_VIDEO_URL, "youtube");
		expect(mocks.embedVideoUrl.mock.calls[0]?.[0]).toBe("https://media.example/video.mp4");
		expect(mocks.transcribeUrl).not.toHaveBeenCalled();
		expect(mocks.transcribeBuffer).not.toHaveBeenCalled();
		expect(mocks.embedBatch).toHaveBeenCalledTimes(1);
		const embedArgs = mocks.embedBatch.mock.calls[0] as unknown as [readonly string[]];
		expect(embedArgs[0][0]).toContain("Reader transcript paragraph one");
		const updateArgs = mocks.updateModalityMetadata.mock.calls[0] as unknown as [
			string,
			string,
			Record<string, unknown>,
			string,
		];
		expect(updateArgs[3]).toBe(readerTranscript);
	});

	test("should finish transcript pipeline when YouTube media resolution is unavailable", async () => {
		const resolver = {
			resolve: mock(() =>
				Promise.resolve(
					err({
						code: "VIDEO_SOURCE_RESOLUTION_ERROR",
						message: "server IP blocked by video host",
					}),
				),
			),
		};
		const { deps, mocks } = createMockDeps({ videoMediaResolver: resolver });
		const readerTranscript =
			"Reader transcript survives even when visual media download is unavailable.";
		(mocks.findById as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(ok({ content: readerTranscript })),
		);

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.sceneEmbeddingStatus).toBe("deferred_media_unavailable");
			expect(result.value.sceneEmbeddingError).toContain("server IP blocked");
			expect(result.value.audioChunkCount).toBe(1);
			expect(result.value.transcriptProcessed).toBe(true);
		}
		expect(mocks.embedVideoUrl).not.toHaveBeenCalled();
		expect(mocks.transcribeUrl).not.toHaveBeenCalled();
		expect(mocks.embedBatch).toHaveBeenCalledTimes(1);
	});

	test("should use Reader htmlContent instead of stored content for YouTube transcripts", async () => {
		const { deps, mocks } = createMockDeps();
		const storedTranscript =
			"Stored transcript from a previous internal transcription should not be the Reader source.";
		const readerTranscriptHtml =
			"<p>[music]&gt;&gt; Reader transcript from htmlContent.Here is the next sentence.</p>";
		(mocks.findById as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(ok({ content: storedTranscript, htmlContent: readerTranscriptHtml })),
		);

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.transcribeUrl).not.toHaveBeenCalled();
		const embedArgs = mocks.embedBatch.mock.calls[0] as unknown as [readonly string[]];
		expect(embedArgs[0][0]).toContain(">> Reader transcript from htmlContent. Here");
		expect(embedArgs[0][0]).not.toContain("previous internal transcription");
	});

	test("should selectively reprocess only Reader transcript chunks", async () => {
		const { deps, mocks } = createMockDeps();
		const readerTranscriptHtml =
			"<p>Reader transcript paragraph one.</p><p>Reader transcript paragraph two with enough text to embed.</p>";
		(mocks.findById as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(ok({ content: null, htmlContent: readerTranscriptHtml })),
		);

		const result = await executeVideoTranscriptReprocessWithDeps(
			{
				documentId: TEST_DOC_ID,
				sourcePlatform: "youtube",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.audioChunkCount).toBe(1);
			expect(result.value.transcriptSource).toBe("reader");
			expect(result.value.totalEmbeddingTokens).toBe(50);
		}
		expect(mocks.embedVideoUrl).not.toHaveBeenCalled();
		expect(mocks.embedVideoFile).not.toHaveBeenCalled();
		expect(mocks.transcribeUrl).not.toHaveBeenCalled();
		expect(mocks.transcribeBuffer).not.toHaveBeenCalled();
		expect(mocks.deleteMany).toHaveBeenCalledTimes(1);
		const deleteArgs = mocks.deleteMany.mock.calls[0] as unknown as [readonly string[]];
		expect(deleteArgs[0]).toHaveLength(2048);
		expect(deleteArgs[0][0]).toBe(await toUUID(`${TEST_DOC_ID}_video_audio_0`));
		expect(mocks.upsertNamedVectors).toHaveBeenCalledTimes(1);
		const upsertArgs = mocks.upsertNamedVectors.mock.calls[0] as unknown as [
			Array<{
				vectors: Record<string, readonly number[]>;
				payload: Record<string, unknown>;
			}>,
		];
		expect(upsertArgs[0][0]?.vectors).toHaveProperty("audio_text");
		expect(upsertArgs[0][0]?.payload["text"]).toContain("Reader transcript paragraph one");
	});

	test("should not fall back to Deepgram during transcript-only reprocess", async () => {
		const { deps, mocks } = createMockDeps();

		const result = await executeVideoTranscriptReprocessWithDeps(
			{
				documentId: TEST_DOC_ID,
				sourcePlatform: "youtube",
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("READER_TRANSCRIPT_MISSING");
		}
		expect(mocks.embedVideoUrl).not.toHaveBeenCalled();
		expect(mocks.transcribeUrl).not.toHaveBeenCalled();
		expect(mocks.deleteMany).not.toHaveBeenCalled();
		expect(mocks.upsertNamedVectors).not.toHaveBeenCalled();
	});

	test("should not reuse existing content for non-YouTube videos", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.findById as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(ok({ content: "Existing content should not be trusted for direct video." })),
		);

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: "https://example.com/video.mp4",
				sourcePlatform: "direct",
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.findById).not.toHaveBeenCalled();
		expect(mocks.transcribeUrl).toHaveBeenCalledTimes(1);
	});

	test("should pass language hint to transcription", async () => {
		const { deps, mocks } = createMockDeps();

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				language: "fr",
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		const args = mocks.transcribeUrl.mock.calls[0];
		expect(args).toBeDefined();
		if (args === undefined) {
			throw new Error("Expected transcribeUrl call");
		}
		expect(args[1]).toEqual({ diarize: true, language: "fr" });
	});

	test("should embed transcript chunks with Voyage AI", async () => {
		const { deps, mocks } = createMockDeps();

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.embedBatch).toHaveBeenCalled();
	});

	test("should normalize transcript chunks before embedding and retain raw text", async () => {
		const { deps, mocks } = createMockDeps({
			tokenCounter: {
				model: "voyage-4-large",
				accuracy: "estimated",
				count: mock((text: string) => (text === "Cleaned transcript chunk." ? 3 : 99)),
			},
			transcriptNormalizer: {
				normalize: mock(async () => ({
					chunks: [
						{
							chunkId: await toUUID(`${TEST_DOC_ID}_video_audio_0`),
							cleanedText: "Cleaned transcript chunk.",
							removedNoise: ["html"],
							meaningChanged: false,
							confidence: 0.95,
							model: "google/gemini-3-flash-preview",
							tokensUsed: 25,
						},
					],
					failedChunkIds: [],
					totalTokensUsed: 25,
				})),
			},
		});
		(mocks.findById as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(ok({ content: "Dirty<br>transcriptchunk." })),
		);

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		const embedArgs = mocks.embedBatch.mock.calls[0] as unknown as [readonly string[]];
		expect(embedArgs[0][0]).toBe("Cleaned transcript chunk.");

		const audioCall = mocks.upsertNamedVectors.mock.calls[1] as unknown as [
			Array<{ payload: Record<string, unknown> }>,
		];
		expect(audioCall[0][0]?.payload["text"]).toBe("Cleaned transcript chunk.");
		expect(audioCall[0][0]?.payload["rawText"]).toContain("Dirty");
		expect(audioCall[0][0]?.payload["tokenCount"]).toBe(3);
		expect(audioCall[0][0]?.payload["transcriptNormalization"]).toMatchObject({
			status: "applied",
			model: "google/gemini-3-flash-preview",
			confidence: 0.95,
		});

		const updateArgs = mocks.updateModalityMetadata.mock.calls[0] as unknown as [
			string,
			string,
			Record<string, unknown>,
			string,
		];
		expect(updateArgs[2]["transcriptNormalization"]).toMatchObject({
			status: "completed",
			normalizedChunkCount: 1,
			totalTokensUsed: 25,
		});
		expect(updateArgs[3]).toBe("Dirty<br>transcriptchunk.");
	});

	test("should store audio_text embeddings in Qdrant", async () => {
		const { deps, mocks } = createMockDeps();

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		// Second upsert call should be audio text embeddings
		expect(mocks.upsertNamedVectors.mock.calls.length).toBeGreaterThanOrEqual(2);
		const audioCall = mocks.upsertNamedVectors.mock.calls[1];
		expect(audioCall).toBeDefined();
		if (audioCall === undefined) {
			throw new Error("Expected audio vector upsert call");
		}
		const audioPoints = audioCall[0] as Array<{
			id: string;
			vectors: Record<string, readonly number[]>;
			payload: Record<string, unknown>;
			sparseVector?: { indices: readonly number[]; values: readonly number[] };
		}>;

		expect(audioPoints.length).toBeGreaterThanOrEqual(1);
		// IDs are deterministic UUIDs — verify UUID format
		expect(audioPoints[0]?.id).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
		);
		expect(audioPoints[0]?.vectors).toHaveProperty("audio_text");
		expect(audioPoints[0]?.sparseVector?.indices.length).toBeGreaterThan(0);
		expect(audioPoints[0]?.sparseVector?.values.length).toBe(
			audioPoints[0]?.sparseVector?.indices.length,
		);
		expect(audioPoints[0]?.payload["modality"]).toBe("video");
		expect(audioPoints[0]?.payload["pointType"]).toBe("raw_chunk");
		expect(audioPoints[0]?.payload["tokenCount"]).toBeGreaterThan(0);
	});

	test("should store document with VideoMeta in Postgres", async () => {
		const { deps, mocks } = createMockDeps();

		await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.updateModalityMetadata).toHaveBeenCalledTimes(1);
		const args = mocks.updateModalityMetadata.mock.calls[0];
		expect(args).toBeDefined();
		if (args === undefined) {
			throw new Error("Expected modality metadata update call");
		}
		expect(args[0]).toBe(TEST_DOC_ID);
		expect(args[1]).toBe("video");

		const meta = args[2] as {
			modality: string;
			durationSec: number;
			sceneCount: number;
			hasSubtitles: boolean;
			sourcePlatform: string;
		};
		expect(meta.modality).toBe("video");
		expect(meta.durationSec).toBe(60.0);
		expect(meta.sceneCount).toBe(3);
		expect(meta.hasSubtitles).toBe(true);
		expect(meta.sourcePlatform).toBe("youtube");

		// Should store transcript text as 4th arg
		const transcript = args[3] as string;
		expect(transcript).toContain("Hello and welcome");
	});

	test("should detect source platform from URL", async () => {
		const { deps } = createMockDeps();

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: "https://vimeo.com/123456789",
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.sourcePlatform).toBe("vimeo");
		}
	});

	test("should use explicit sourcePlatform when provided", async () => {
		const { deps } = createMockDeps();

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: "https://example.com/custom-player",
				sourcePlatform: "youtube",
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.sourcePlatform).toBe("youtube");
		}
	});

	// -------------------------------------------------------------------------
	// Error Handling
	// -------------------------------------------------------------------------

	test("should defer scene embeddings and continue transcript processing when TwelveLabs fails", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.embedVideoUrl as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				err({
					code: "TWELVELABS_VIDEO_ERROR",
					message: "Video processing failed",
				}),
			),
		);

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.sceneCount).toBe(0);
			expect(result.value.sceneEmbeddingStatus).toBe("deferred_provider_error");
			expect(result.value.sceneEmbeddingError).toContain("Video scene embedding failed");
			expect(result.value.audioChunkCount).toBeGreaterThanOrEqual(1);
		}
		expect(mocks.embedBatch).toHaveBeenCalledTimes(1);
	});

	test("should succeed even when transcription fails (partial results)", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.transcribeUrl as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				err({
					code: "TRANSCRIPTION_ERROR",
					message: "Audio extraction failed",
				}),
			),
		);

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.sceneCount).toBe(3);
			expect(result.value.audioChunkCount).toBe(0);
			expect(result.value.hasSubtitles).toBe(false);
		}
	});

	test("should return error when embedding fails", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.embedBatch as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				err({
					code: "EMBEDDING_ERROR",
					message: "Voyage AI unavailable",
				}),
			),
		);

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("EMBEDDING_ERROR");
		}
	});

	test("should defer scene embeddings when scene vector storage fails", async () => {
		const { deps, mocks } = createMockDeps();

		let callCount = 0;
		(mocks.upsertNamedVectors as ReturnType<typeof mock>).mockImplementation(() => {
			callCount++;
			if (callCount === 1) {
				return Promise.resolve(
					err({
						code: "VECTOR_STORE_ERROR",
						message: "Qdrant unavailable",
					}),
				);
			}
			return Promise.resolve(ok(undefined));
		});

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.sceneCount).toBe(0);
			expect(result.value.sceneEmbeddingStatus).toBe("deferred_storage_error");
			expect(result.value.sceneEmbeddingError).toContain("scene embeddings");
			expect(result.value.audioChunkCount).toBeGreaterThanOrEqual(1);
		}
		expect(mocks.upsertNamedVectors).toHaveBeenCalledTimes(2);
		expect(mocks.upsertVideoScenes).not.toHaveBeenCalled();
	});

	test("should run scene-only processing without transcript reprocessing", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.findById as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				ok({
					content: "Existing Reader transcript.",
					modalityMetadata: {
						durationSec: 10,
						hasSubtitles: true,
						transcriptNormalization: {
							status: "completed",
							normalizedChunkCount: 1,
							failedChunkCount: 0,
							rejectedChunkCount: 0,
							model: "google/gemini-3-flash-preview",
							totalTokensUsed: 20,
						},
					},
				}),
			),
		);

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: "https://brain.example.com/uploads/local-video.mp4",
				sourcePlatform: "direct",
				originalSourceUrl: TEST_VIDEO_URL,
				sceneOnly: true,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.transcriptProcessed).toBe(false);
			expect(result.value.sceneEmbeddingStatus).toBe("completed");
			expect(result.value.sceneCount).toBe(3);
			expect(result.value.audioChunkCount).toBe(0);
			expect(result.value.transcriptionModel).toBe("not_run");
		}
		expect(mocks.transcribeUrl).not.toHaveBeenCalled();
		expect(mocks.transcribeBuffer).not.toHaveBeenCalled();
		expect(mocks.embedBatch).not.toHaveBeenCalled();
		expect(mocks.updateModalityMetadata).toHaveBeenCalledTimes(1);
		const updateArgs = mocks.updateModalityMetadata.mock.calls[0] as unknown as [
			string,
			string,
			Record<string, unknown>,
			string | undefined,
		];
		expect(updateArgs[2]["sourceUrl"]).toBe(TEST_VIDEO_URL);
		expect(updateArgs[2]["sceneCount"]).toBe(3);
		expect(updateArgs[2]["transcriptNormalization"]).toEqual({
			status: "completed",
			normalizedChunkCount: 1,
			failedChunkCount: 0,
			rejectedChunkCount: 0,
			model: "google/gemini-3-flash-preview",
			totalTokensUsed: 20,
		});
		expect(updateArgs[3]).toBeUndefined();
	});

	test("should return error when scene-only TwelveLabs processing fails", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.embedVideoUrl as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				err({
					code: "TWELVELABS_VIDEO_ERROR",
					message: "Video processing failed",
				}),
			),
		);

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: "https://brain.example.com/uploads/local-video.mp4",
				sourcePlatform: "direct",
				originalSourceUrl: TEST_VIDEO_URL,
				sceneOnly: true,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("VIDEO_UNDERSTANDING_ERROR");
		}
		expect(mocks.embedBatch).not.toHaveBeenCalled();
	});

	test("should return error when document repo update fails", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.updateModalityMetadata as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				err({
					code: "INGEST_DB_ERROR",
					message: "Database write failed",
				}),
			),
		);

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("INGEST_DB_ERROR");
		}
	});

	// -------------------------------------------------------------------------
	// Edge Cases
	// -------------------------------------------------------------------------

	test("should handle video with no visual segments", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.embedVideoUrl as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(ok(makeVideoEmbeddingResult({ segments: [], durationSec: 30 }))),
		);

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.sceneCount).toBe(0);
			// Transcription should still work
			expect(result.value.audioChunkCount).toBeGreaterThanOrEqual(1);
		}
	});

	test("should handle video with no audio (empty transcript)", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.transcribeUrl as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				ok(
					makeTranscriptionResult({
						transcript: "",
						segments: [],
						speakerCount: 0,
					}),
				),
			),
		);

		const result = await executeVideoProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				videoUrl: TEST_VIDEO_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.hasSubtitles).toBe(false);
			expect(result.value.audioChunkCount).toBe(0);
			expect(result.value.sceneCount).toBe(3);
		}
	});
});

describe("Voyage scene migration", () => {
	test("writes the new vector space and preserves existing point vectors on reruns", async () => {
		const setup = createMockDeps();
		const first = await toUUID(`${TEST_DOC_ID}_scene_0`);
		setup.mocks.getMany.mockImplementation(async () =>
			ok([{ id: first, payload: { pointType: PointType.SceneEmbedding } }]),
		);
		const deps: VideoProcessDeps = {
			...setup.deps,
			videoClient: {
				...setup.deps.videoClient,
				getVectorName: () => "video_scene_voyage_mm35",
				getProviderName: () => "voyage",
			},
		};
		const result = await executeVideoProcessWithDeps(
			{ documentId: TEST_DOC_ID, videoUrl: TEST_VIDEO_URL, correlationId: TEST_CORRELATION_ID },
			deps,
		);
		expect(result.ok).toBe(true);
		const updated = setup.mocks.updateNamedVectors.mock.calls.flatMap(([points]) => points);
		expect(
			updated.some(
				(point) => point.id === first && point.vectors["video_scene_voyage_mm35"] !== undefined,
			),
		).toBe(true);
		const upserted = setup.mocks.upsertNamedVectors.mock.calls.flatMap(([points]) => points);
		expect(upserted.some((point) => point.id === first)).toBe(false);
	});
});
