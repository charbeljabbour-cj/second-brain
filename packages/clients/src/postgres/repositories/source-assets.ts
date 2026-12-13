/**
 * Source Asset Repository
 *
 * Persists reusable media extracted from source documents and video scenes.
 */

import { ok, tryCatchAsync } from "@my-second-brain/shared";
import { eq, sql } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import {
	type NewSourceAsset,
	type NewVideoScene,
	type SourceAsset,
	type VideoScene,
	sourceAssets,
	videoScenes,
} from "../schema.ts";
import type { RepositoryResult } from "./types.ts";

export interface ISourceAssetRepository {
	upsertAssets(data: readonly NewSourceAsset[]): RepositoryResult<readonly SourceAsset[]>;
	findAssetsByDocumentId(documentId: string): RepositoryResult<readonly SourceAsset[]>;
	deleteAssetsByDocumentId(documentId: string): RepositoryResult<number>;
	upsertVideoScenes(data: readonly NewVideoScene[]): RepositoryResult<readonly VideoScene[]>;
	findVideoScenesByDocumentId(documentId: string): RepositoryResult<readonly VideoScene[]>;
	deleteVideoScenesByDocumentId(documentId: string): RepositoryResult<number>;
}

export function createSourceAssetRepository(db: Database): ISourceAssetRepository {
	return {
		async upsertAssets(data: readonly NewSourceAsset[]): RepositoryResult<readonly SourceAsset[]> {
			if (data.length === 0) return ok([]);

			return tryCatchAsync(
				async () =>
					db
						.insert(sourceAssets)
						.values([...data])
						.onConflictDoUpdate({
							target: [sourceAssets.documentId, sourceAssets.storageKey],
							set: {
								assetType: sql`excluded.asset_type`,
								contentType: sql`excluded.content_type`,
								sizeBytes: sql`excluded.size_bytes`,
								checksum: sql`excluded.checksum`,
								width: sql`excluded.width`,
								height: sql`excluded.height`,
								pageNumber: sql`excluded.page_number`,
								bbox: sql`excluded.bbox`,
								caption: sql`excluded.caption`,
								nearbyText: sql`excluded.nearby_text`,
								textContent: sql`excluded.text_content`,
								provider: sql`excluded.provider`,
								providerAssetUrl: sql`excluded.provider_asset_url`,
								metadata: sql`excluded.metadata`,
								updatedAt: new Date(),
							},
						})
						.returning(),
				(e) => mapDatabaseError(e, "upsertAssets"),
			);
		},

		async findAssetsByDocumentId(documentId: string): RepositoryResult<readonly SourceAsset[]> {
			return tryCatchAsync(
				() => db.select().from(sourceAssets).where(eq(sourceAssets.documentId, documentId)),
				(e) => mapDatabaseError(e, "findAssetsByDocumentId"),
			);
		},

		async deleteAssetsByDocumentId(documentId: string): RepositoryResult<number> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.delete(sourceAssets)
						.where(eq(sourceAssets.documentId, documentId))
						.returning({ id: sourceAssets.id });
					return rows.length;
				},
				(e) => mapDatabaseError(e, "deleteAssetsByDocumentId"),
			);
		},

		async upsertVideoScenes(
			data: readonly NewVideoScene[],
		): RepositoryResult<readonly VideoScene[]> {
			if (data.length === 0) return ok([]);

			return tryCatchAsync(
				async () =>
					db
						.insert(videoScenes)
						.values([...data])
						.onConflictDoUpdate({
							target: [videoScenes.documentId, videoScenes.sceneIndex],
							set: {
								sourceUrl: sql`excluded.source_url`,
								sourcePlatform: sql`excluded.source_platform`,
								startSec: sql`excluded.start_sec`,
								endSec: sql`excluded.end_sec`,
								embeddingType: sql`excluded.embedding_type`,
								embeddingModel: sql`excluded.embedding_model`,
								thumbnailAssetId: sql`excluded.thumbnail_asset_id`,
								metadata: sql`excluded.metadata`,
								updatedAt: new Date(),
							},
						})
						.returning(),
				(e) => mapDatabaseError(e, "upsertVideoScenes"),
			);
		},

		async findVideoScenesByDocumentId(documentId: string): RepositoryResult<readonly VideoScene[]> {
			return tryCatchAsync(
				() => db.select().from(videoScenes).where(eq(videoScenes.documentId, documentId)),
				(e) => mapDatabaseError(e, "findVideoScenesByDocumentId"),
			);
		},

		async deleteVideoScenesByDocumentId(documentId: string): RepositoryResult<number> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.delete(videoScenes)
						.where(eq(videoScenes.documentId, documentId))
						.returning({ id: videoScenes.id });
					return rows.length;
				},
				(e) => mapDatabaseError(e, "deleteVideoScenesByDocumentId"),
			);
		},
	};
}
