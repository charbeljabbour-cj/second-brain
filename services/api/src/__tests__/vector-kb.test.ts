import { describe, expect, mock, test } from "bun:test";
import { PointType, estimateTokenCount } from "@my-second-brain/domain";
import { ok } from "@my-second-brain/shared";
import { appRouter } from "../routers/app.ts";
import type { Dependencies, TRPCContext } from "../trpc/context.ts";
import { createCallerFactory } from "../trpc/trpc.ts";

const textDenseVectorName = "text_dense";
const imageDenseVectorName = "image_dense";
const videoSceneVectorName = "video_scene";

function createCaller() {
	const scroll = mock(async () =>
		ok({
			points: [
				{
					id: "vector-1",
					score: 1,
					vector: {
						[textDenseVectorName]: [0.1, 0.2, 0.3],
					},
					payload: {
						pointType: PointType.Highlight,
						documentId: "doc-1",
						highlightId: "highlight-1",
						text: "A useful embedded highlight.",
						tags: ["manual-ingestion-done"],
						concepts: ["Knowledge Management"],
						createdAt: new Date("2026-06-22T00:00:00Z"),
					},
				},
				{
					id: "figure-vector-1",
					score: 1,
					vector: {
						[imageDenseVectorName]: [0.4, 0.5],
					},
					payload: {
						pointType: PointType.Figure,
						documentId: "doc-1",
						assetId: "asset-1",
						storageKey: "documents/doc-1/figure-0-abcd.png",
						text: "",
						createdAt: new Date("2026-06-22T00:00:00Z"),
						metadata: {
							figureContent: "Architecture diagram",
							pageNumber: 4,
						},
					},
				},
				{
					id: "chunk-vector-1",
					score: 1,
					vector: {
						[textDenseVectorName]: [0.6, 0.7, 0.8],
					},
					payload: {
						pointType: PointType.RawChunk,
						documentId: "doc-1",
						chunkId: "chunk-1",
						text: "Chunk text with a stored token count.",
						charStart: 10,
						charEnd: 46,
						tokenCount: 9,
						createdAt: new Date("2026-06-22T00:00:00Z"),
					},
				},
				{
					id: "scene-vector-1",
					score: 1,
					vector: {
						[videoSceneVectorName]: [0.9, 1.0],
						[imageDenseVectorName]: [0.2, 0.1],
					},
					payload: {
						pointType: PointType.SceneEmbedding,
						documentId: "doc-video-1",
						chunkId: "scene-vector-1",
						sceneId: "scene-vector-1",
						sceneIndex: 0,
						keyframeAssetId: "asset-keyframe-1",
						keyframeStorageKey: "documents/doc-video-1/video_keyframe-0-abcd.jpg",
						text: "",
						createdAt: new Date("2026-06-22T00:00:00Z"),
						metadata: {
							timestampUrl: "https://www.youtube.com/watch?v=abc&t=3s",
						},
					},
				},
			],
			nextOffset: "cursor-2",
		}),
	);
	const countsByPointType: Partial<Record<PointType, number>> = {
		[PointType.RawChunk]: 5,
		[PointType.Highlight]: 2,
		[PointType.Summary]: 1,
		[PointType.Concept]: 3,
		[PointType.Figure]: 4,
		[PointType.Table]: 1,
		[PointType.SceneEmbedding]: 2,
		[PointType.EmbeddedImage]: 1,
	};
	const count = mock(
		async (filter?: { readonly pointType?: PointType; readonly documentId?: string }) =>
			ok(
				filter?.documentId === "doc-1" && filter.pointType === PointType.Highlight
					? 1
					: filter?.pointType !== undefined
						? (countsByPointType[filter.pointType] ?? 0)
						: 19,
			),
	);
	const deps = {
		vectorStore: {
			scroll,
			count,
		},
	} as unknown as Dependencies;
	const ctx: TRPCContext = {
		deps,
		request: {
			requestId: "test-request",
			timestamp: new Date("2026-06-22T00:00:00Z"),
			ip: null,
			userAgent: null,
		},
		auth: {
			authenticated: true,
			source: "hmac",
		},
	};

	return { caller: createCallerFactory(appRouter)(ctx), scroll, count };
}

describe("vectorKb router", () => {
	test("lists vector points with optional filters", async () => {
		const { caller, scroll, count } = createCaller();

		const result = await caller.vectorKb.list({
			limit: 25,
			offset: "cursor-1",
			pointType: PointType.Highlight,
			documentId: "doc-1",
		});

		expect(scroll).toHaveBeenCalledWith({
			limit: 25,
			withPayload: true,
			withVector: true,
			filter: {
				pointType: PointType.Highlight,
				documentId: "doc-1",
			},
			offset: "cursor-1",
		});
		expect(count).toHaveBeenCalledWith({
			pointType: PointType.Highlight,
			documentId: "doc-1",
		});
		expect(result.total).toBe(1);
		expect(result.hasMore).toBe(true);
		expect(result.nextOffset).toBe("cursor-2");
		expect(result.items[0]?.text).toBe("A useful embedded highlight.");
		expect(result.items[0]?.textCharacterCount).toBe("A useful embedded highlight.".length);
		expect(result.items[0]?.textTokenCount).toBe(
			estimateTokenCount("A useful embedded highlight."),
		);
		expect(result.items[0]?.textTokenCountSource).toBe("estimated");
		expect(result.items[0]?.embeddingVectors).toEqual([
			{
				name: "text_dense",
				kind: "dense",
				dimensions: 3,
				preview: [0.1, 0.2, 0.3],
				values: [0.1, 0.2, 0.3],
			},
		]);
		expect(result.items[1]?.pointType).toBe(PointType.Figure);
		expect(result.items[1]?.embeddingKind).toBe("image");
		expect(result.items[1]?.displayText).toBe("Architecture diagram");
		expect(result.items[1]?.assetId).toBe("asset-1");
		expect(result.items[1]?.storageKey).toBe("documents/doc-1/figure-0-abcd.png");
		expect(result.items[1]?.assetUrl).toBe(
			"/uploads/source-assets/documents/doc-1/figure-0-abcd.png",
		);
		expect(result.items[1]?.embeddingVectors[0]?.name).toBe("image_dense");
		expect(result.items[2]?.textTokenCount).toBe(9);
		expect(result.items[2]?.textCharacterCount).toBe(
			"Chunk text with a stored token count.".length,
		);
		expect(result.items[2]?.textTokenCountSource).toBe("stored");
		expect(result.items[3]?.pointType).toBe(PointType.SceneEmbedding);
		expect(result.items[3]?.embeddingKind).toBe("image");
		expect(result.items[3]?.assetId).toBe("asset-keyframe-1");
		expect(result.items[3]?.storageKey).toBe("documents/doc-video-1/video_keyframe-0-abcd.jpg");
		expect(result.items[3]?.assetUrl).toBe(
			"/uploads/source-assets/documents/doc-video-1/video_keyframe-0-abcd.jpg",
		);
		expect(result.items[3]?.embeddingVectors.map((vector) => vector.name)).toEqual([
			"video_scene",
			"image_dense",
		]);
	});

	test("returns vector point counts by known point type", async () => {
		const { caller } = createCaller();

		const result = await caller.vectorKb.summary();

		expect(result.total).toBe(19);
		expect(result.byPointType.raw_chunk).toBe(5);
		expect(result.byPointType.highlight).toBe(2);
		expect(result.byPointType.summary).toBe(1);
		expect(result.byPointType.concept).toBe(3);
		expect(result.byPointType.figure).toBe(4);
		expect(result.byPointType.table).toBe(1);
		expect(result.byPointType.scene_embedding).toBe(2);
		expect(result.byPointType.embedded_image).toBe(1);
		expect(result.other).toBe(0);
	});
});
