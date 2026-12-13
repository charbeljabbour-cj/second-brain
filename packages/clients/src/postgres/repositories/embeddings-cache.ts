/**
 * Embeddings Cache Repository
 *
 * Repository for caching embedding vectors to avoid re-generation.
 * Uses content hashing for deduplication.
 */

import { ok, tryCatchAsync } from "@my-second-brain/shared";
import { desc, eq, lt, sql } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import {
	type EmbeddingsCacheEntry,
	type NewEmbeddingsCacheEntry,
	embeddingsCache,
} from "../schema.ts";
import type { RepositoryResult } from "./types.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Result of a cache lookup
 */
export interface CacheLookupResult {
	readonly hit: boolean;
	readonly entry: EmbeddingsCacheEntry | null;
}

/**
 * Batch cache lookup result
 */
export interface BatchCacheLookupResult {
	/** Cache entries found (keyed by content hash) */
	readonly hits: Map<string, EmbeddingsCacheEntry>;
	/** Content hashes not found in cache */
	readonly misses: readonly string[];
}

/**
 * Cache statistics
 */
export interface CacheStats {
	readonly totalEntries: number;
	readonly totalByModel: Map<string, number>;
	readonly oldestEntry: Date | null;
	readonly newestEntry: Date | null;
}

// =============================================================================
// Repository Interface
// =============================================================================

export interface IEmbeddingsCacheRepository {
	/**
	 * Look up a cached embedding by content hash
	 */
	lookupByHash(contentHash: string): RepositoryResult<CacheLookupResult>;

	/**
	 * Look up multiple cached embeddings by content hashes
	 */
	lookupByHashes(contentHashes: readonly string[]): RepositoryResult<BatchCacheLookupResult>;

	/**
	 * Store a new embedding in the cache
	 */
	store(entry: NewEmbeddingsCacheEntry): RepositoryResult<EmbeddingsCacheEntry>;

	/**
	 * Store multiple embeddings in the cache
	 */
	storeBatch(
		entries: readonly NewEmbeddingsCacheEntry[],
	): RepositoryResult<readonly EmbeddingsCacheEntry[]>;

	/**
	 * Update the last used timestamp for a cache entry
	 */
	touch(contentHash: string): RepositoryResult<void>;

	/**
	 * Touch multiple cache entries
	 */
	touchBatch(contentHashes: readonly string[]): RepositoryResult<void>;

	/**
	 * Delete a cache entry by content hash
	 */
	delete(contentHash: string): RepositoryResult<void>;

	/**
	 * Delete cache entries older than a given date
	 */
	deleteOlderThan(date: Date): RepositoryResult<number>;

	/**
	 * Delete all cache entries for a document
	 */
	deleteByDocumentId(documentId: string): RepositoryResult<number>;

	/**
	 * Get cache statistics
	 */
	getStats(): RepositoryResult<CacheStats>;
}

/**
 * PostgreSQL rejects an INSERT ... ON CONFLICT DO UPDATE statement when two
 * proposed rows share the same conflict key. Repeated document sections can
 * legitimately produce the same content hash, so retain the first cache
 * reference for each hash before issuing the batch upsert.
 */
export function deduplicateCacheEntriesByContentHash(
	entries: readonly NewEmbeddingsCacheEntry[],
): readonly NewEmbeddingsCacheEntry[] {
	const entriesByHash = new Map<string, NewEmbeddingsCacheEntry>();

	for (const entry of entries) {
		if (!entriesByHash.has(entry.contentHash)) {
			entriesByHash.set(entry.contentHash, entry);
		}
	}

	return [...entriesByHash.values()];
}

// =============================================================================
// Factory Function
// =============================================================================

export function createEmbeddingsCacheRepository(db: Database): IEmbeddingsCacheRepository {
	return {
		async lookupByHash(contentHash: string): RepositoryResult<CacheLookupResult> {
			return tryCatchAsync(
				async () => {
					const results = await db
						.select()
						.from(embeddingsCache)
						.where(eq(embeddingsCache.contentHash, contentHash))
						.limit(1);

					const entry = results[0];
					return {
						hit: entry !== undefined,
						entry: entry ?? null,
					};
				},
				(e) => mapDatabaseError(e, "lookupByHash"),
			);
		},

		async lookupByHashes(
			contentHashes: readonly string[],
		): RepositoryResult<BatchCacheLookupResult> {
			if (contentHashes.length === 0) {
				return ok({
					hits: new Map(),
					misses: [],
				});
			}

			return tryCatchAsync(
				async () => {
					const results = await db
						.select()
						.from(embeddingsCache)
						.where(
							sql`${embeddingsCache.contentHash} IN (${sql.join(
								contentHashes.map((h) => sql`${h}`),
								sql`, `,
							)})`,
						);

					const hits = new Map<string, EmbeddingsCacheEntry>();
					for (const entry of results) {
						hits.set(entry.contentHash, entry);
					}

					const misses = contentHashes.filter((hash) => !hits.has(hash));

					return { hits, misses };
				},
				(e) => mapDatabaseError(e, "lookupByHashes"),
			);
		},

		async store(entry: NewEmbeddingsCacheEntry): RepositoryResult<EmbeddingsCacheEntry> {
			return tryCatchAsync(
				async () => {
					const results = await db
						.insert(embeddingsCache)
						.values(entry)
						.onConflictDoUpdate({
							target: embeddingsCache.contentHash,
							set: {
								lastUsedAt: new Date(),
							},
						})
						.returning();

					const stored = results[0];
					if (stored === undefined) {
						throw new Error(`Failed to store cache entry: ${entry.contentHash}`);
					}

					return stored;
				},
				(e) => mapDatabaseError(e, "store"),
			);
		},

		async storeBatch(
			entries: readonly NewEmbeddingsCacheEntry[],
		): RepositoryResult<readonly EmbeddingsCacheEntry[]> {
			if (entries.length === 0) {
				return ok([]);
			}
			const uniqueEntries = deduplicateCacheEntriesByContentHash(entries);

			return tryCatchAsync(
				async () => {
					const results = await db
						.insert(embeddingsCache)
						.values([...uniqueEntries])
						.onConflictDoUpdate({
							target: embeddingsCache.contentHash,
							set: {
								lastUsedAt: new Date(),
							},
						})
						.returning();

					return results;
				},
				(e) => mapDatabaseError(e, "storeBatch"),
			);
		},

		async touch(contentHash: string): RepositoryResult<void> {
			return tryCatchAsync(
				async () => {
					await db
						.update(embeddingsCache)
						.set({ lastUsedAt: new Date() })
						.where(eq(embeddingsCache.contentHash, contentHash));
				},
				(e) => mapDatabaseError(e, "touch"),
			);
		},

		async touchBatch(contentHashes: readonly string[]): RepositoryResult<void> {
			if (contentHashes.length === 0) {
				return ok(undefined);
			}

			return tryCatchAsync(
				async () => {
					await db
						.update(embeddingsCache)
						.set({ lastUsedAt: new Date() })
						.where(
							sql`${embeddingsCache.contentHash} IN (${sql.join(
								contentHashes.map((h) => sql`${h}`),
								sql`, `,
							)})`,
						);
				},
				(e) => mapDatabaseError(e, "touchBatch"),
			);
		},

		async delete(contentHash: string): RepositoryResult<void> {
			return tryCatchAsync(
				async () => {
					await db.delete(embeddingsCache).where(eq(embeddingsCache.contentHash, contentHash));
				},
				(e) => mapDatabaseError(e, "delete"),
			);
		},

		async deleteOlderThan(date: Date): RepositoryResult<number> {
			return tryCatchAsync(
				async () => {
					const result = await db
						.delete(embeddingsCache)
						.where(lt(embeddingsCache.lastUsedAt, date))
						.returning({ id: embeddingsCache.id });

					return result.length;
				},
				(e) => mapDatabaseError(e, "deleteOlderThan"),
			);
		},

		async deleteByDocumentId(documentId: string): RepositoryResult<number> {
			return tryCatchAsync(
				async () => {
					const result = await db
						.delete(embeddingsCache)
						.where(eq(embeddingsCache.documentId, documentId))
						.returning({ id: embeddingsCache.id });

					return result.length;
				},
				(e) => mapDatabaseError(e, "deleteByDocumentId"),
			);
		},

		async getStats(): RepositoryResult<CacheStats> {
			return tryCatchAsync(
				async () => {
					// Get total count
					const countResult = await db
						.select({ count: sql<number>`count(*)::int` })
						.from(embeddingsCache);

					// Get count by model
					const modelCounts = await db
						.select({
							model: embeddingsCache.model,
							count: sql<number>`count(*)::int`,
						})
						.from(embeddingsCache)
						.groupBy(embeddingsCache.model);

					// Get oldest and newest entries
					const oldest = await db
						.select({ createdAt: embeddingsCache.createdAt })
						.from(embeddingsCache)
						.orderBy(embeddingsCache.createdAt)
						.limit(1);

					const newest = await db
						.select({ createdAt: embeddingsCache.createdAt })
						.from(embeddingsCache)
						.orderBy(desc(embeddingsCache.createdAt))
						.limit(1);

					const totalByModel = new Map<string, number>();
					for (const { model, count } of modelCounts) {
						totalByModel.set(model, count);
					}

					return {
						totalEntries: countResult[0]?.count ?? 0,
						totalByModel,
						oldestEntry: oldest[0]?.createdAt ?? null,
						newestEntry: newest[0]?.createdAt ?? null,
					};
				},
				(e) => mapDatabaseError(e, "getStats"),
			);
		},
	};
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Generate a SHA-256 hash of text content for cache key
 */
export async function hashContent(text: string): Promise<string> {
	const encoder = new TextEncoder();
	const data = encoder.encode(text);
	const hashBuffer = await crypto.subtle.digest("SHA-256", data);
	const hashArray = Array.from(new Uint8Array(hashBuffer));
	return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Generate a text preview for debugging
 */
export function createTextPreview(text: string, maxLength = 200): string {
	if (text.length <= maxLength) {
		return text;
	}
	return `${text.slice(0, maxLength - 3)}...`;
}
