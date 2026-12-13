/**
 * Vector KB Router
 *
 * Inspection endpoints for the Qdrant-backed vector knowledge base.
 */

import type { VectorFilter, VectorSearchResult } from "@my-second-brain/app/ports/vector-store";
import { PointType, estimateTokenCount } from "@my-second-brain/domain";
import { z } from "zod";
import { SOURCE_ASSET_PUBLIC_PREFIX } from "../routes/uploads.ts";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { protectedProcedure, router } from "../trpc/trpc.ts";

const vectorPointTypeValues = [
	PointType.RawChunk,
	PointType.Highlight,
	PointType.Summary,
	PointType.Concept,
	PointType.Figure,
	PointType.Table,
	PointType.SceneEmbedding,
	PointType.EmbeddedImage,
] as const;

const vectorPointTypeSchema = z.enum(vectorPointTypeValues);

const listInput = z
	.object({
		limit: z.number().int().min(1).max(200).default(50),
		offset: z.string().min(1).optional(),
		pointType: vectorPointTypeSchema.optional(),
		documentId: z.string().min(1).optional(),
	})
	.prefault({});

type VectorKbListInput = z.infer<typeof listInput>;

interface DenseEmbeddingVector {
	readonly name: string;
	readonly kind: "dense";
	readonly dimensions: number;
	readonly preview: readonly number[];
	readonly values: readonly number[];
}

interface SparseEmbeddingVector {
	readonly name: string;
	readonly kind: "sparse";
	readonly dimensions: number;
	readonly preview: readonly number[];
	readonly values: readonly number[];
	readonly indicesPreview: readonly number[];
	readonly indices: readonly number[];
}

type EmbeddingVector = DenseEmbeddingVector | SparseEmbeddingVector;

export const vectorKbRouter = router({
	/**
	 * Cursor-page through vector points from Qdrant.
	 */
	list: protectedProcedure.input(listInput).query(async ({ ctx, input }) => {
		const filter = toVectorFilter(input);
		const [scrollResult, countResult] = await Promise.all([
			ctx.deps.vectorStore.scroll({
				limit: input.limit,
				withPayload: true,
				withVector: true,
				...(filter !== undefined && { filter }),
				...(input.offset !== undefined && { offset: input.offset }),
			}),
			ctx.deps.vectorStore.count(filter),
		]);

		const scroll = unwrapOrThrow(scrollResult);
		const total = unwrapOrThrow(countResult);

		return {
			items: scroll.points.map(toVectorKbItem),
			total,
			nextOffset: scroll.nextOffset,
			hasMore: scroll.nextOffset !== null,
		};
	}),

	/**
	 * Count all known vector point types.
	 */
	summary: protectedProcedure.query(async ({ ctx }) => {
		const [totalResult, ...countResults] = await Promise.all([
			ctx.deps.vectorStore.count(),
			...vectorPointTypeValues.map((pointType) => ctx.deps.vectorStore.count({ pointType })),
		]);

		const total = unwrapOrThrow(totalResult);
		const counts = countResults.map((result) => unwrapOrThrow(result));
		const byPointType = Object.fromEntries(
			vectorPointTypeValues.map((pointType, index) => [pointType, counts[index] ?? 0]),
		) as Record<(typeof vectorPointTypeValues)[number], number>;
		const knownTotal = Object.values(byPointType).reduce((sum, count) => sum + count, 0);

		return {
			total,
			byPointType,
			other: Math.max(0, total - knownTotal),
			pointTypes: [...vectorPointTypeValues],
		};
	}),
});

export type VectorKbRouter = typeof vectorKbRouter;

function toVectorFilter(input: VectorKbListInput): VectorFilter | undefined {
	const filter: { pointType?: PointType; documentId?: string } = {};
	if (input.pointType !== undefined) filter.pointType = input.pointType;
	if (input.documentId !== undefined) filter.documentId = input.documentId;
	return Object.keys(filter).length > 0 ? filter : undefined;
}

function toVectorKbItem(point: VectorSearchResult) {
	const metadata = point.payload.metadata ?? {};
	const text = readStringPayload(point.payload, "text") ?? "";
	const displayText = getDisplayText(point, text);
	const measurableText = getMeasurableText(text, displayText);
	const storedTokenCount = point.payload.tokenCount;
	const asset = getVectorAsset(point.payload);
	const embeddingVectors = getEmbeddingVectors(point);

	return {
		id: point.id,
		score: point.score,
		pointType: point.payload.pointType,
		embeddingKind: embeddingVectors.some((vector) => vector.name === "image_dense")
			? ("image" as const)
			: ("text" as const),
		documentId: point.payload.documentId,
		chunkId: point.payload.chunkId ?? null,
		highlightId: point.payload.highlightId ?? null,
		text,
		displayText,
		textCharacterCount: measurableText.length,
		textTokenCount: storedTokenCount ?? estimateTokenCount(measurableText),
		textTokenCountSource:
			storedTokenCount === undefined ? ("estimated" as const) : ("stored" as const),
		charStart: point.payload.charStart ?? null,
		charEnd: point.payload.charEnd ?? null,
		section: point.payload.section ?? null,
		assetId: asset.assetId,
		storageKey: asset.storageKey,
		assetUrl: asset.assetUrl,
		tags: point.payload.tags ?? [],
		concepts: point.payload.concepts ?? [],
		category: point.payload.category ?? null,
		location: point.payload.location ?? null,
		createdAt: point.payload.createdAt,
		updatedAt: point.payload.updatedAt ?? null,
		metadata,
		embeddingVectors,
	};
}

function getVectorAsset(payload: VectorSearchResult["payload"]): {
	readonly assetId: string | null;
	readonly storageKey: string | null;
	readonly assetUrl: string | null;
} {
	const assetId =
		readStringPayload(payload, "assetId") ?? readStringPayload(payload, "keyframeAssetId");
	const storageKey =
		readStringPayload(payload, "storageKey") ?? readStringPayload(payload, "keyframeStorageKey");
	return {
		assetId,
		storageKey,
		assetUrl:
			storageKey === null ? null : `${SOURCE_ASSET_PUBLIC_PREFIX}${encodeStorageKey(storageKey)}`,
	};
}

function readStringPayload(payload: object, key: string): string | null {
	const value = (payload as Record<string, unknown>)[key];
	return typeof value === "string" && value.length > 0 ? value : null;
}

function encodeStorageKey(storageKey: string): string {
	return storageKey.split("/").map(encodeURIComponent).join("/");
}

function getMeasurableText(text: string, displayText: string): string {
	if (text.length > 0) return text;
	return displayText;
}

function getEmbeddingVectors(point: VectorSearchResult): readonly EmbeddingVector[] {
	const vector = point.vector;
	if (vector === undefined) return [];

	if (Array.isArray(vector)) {
		return [toDenseEmbeddingVector("default", vector)];
	}

	return Object.entries(vector).flatMap<EmbeddingVector>(([name, values]) => {
		if (Array.isArray(values)) return [toDenseEmbeddingVector(name, values)];
		return [
			{
				name,
				kind: "sparse" as const,
				dimensions: values.values.length,
				preview: values.values.slice(0, 8),
				values: values.values,
				indicesPreview: values.indices.slice(0, 8),
				indices: values.indices,
			},
		];
	});
}

function toDenseEmbeddingVector(name: string, values: readonly number[]): DenseEmbeddingVector {
	return {
		name,
		kind: "dense" as const,
		dimensions: values.length,
		preview: values.slice(0, 8),
		values,
	};
}

function getDisplayText(point: VectorSearchResult, text: string): string {
	const trimmedText = text.trim();
	if (trimmedText.length > 0) return trimmedText;

	const assetContent = readStringPayload(point.payload, "assetContent");
	if (assetContent !== null && assetContent.trim().length > 0) {
		return assetContent;
	}

	const metadata = point.payload.metadata ?? {};
	const figureContent = metadata["figureContent"];
	if (typeof figureContent === "string" && figureContent.trim().length > 0) {
		return figureContent;
	}

	const summary = metadata["summary"];
	if (typeof summary === "string" && summary.trim().length > 0) {
		return summary;
	}

	return "";
}
