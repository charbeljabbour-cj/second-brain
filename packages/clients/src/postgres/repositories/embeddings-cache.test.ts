import { describe, expect, test } from "bun:test";
import type { NewEmbeddingsCacheEntry } from "../schema.ts";
import { deduplicateCacheEntriesByContentHash } from "./embeddings-cache.ts";

function cacheEntry(
	contentHash: string,
	chunkId: string,
	chunkIndex: number,
): NewEmbeddingsCacheEntry {
	return {
		contentHash,
		documentId: "document-1",
		chunkId,
		chunkIndex,
		model: "voyage-4-large",
		dimensions: 1024,
		vectorId: chunkId,
		textPreview: `Chunk ${chunkIndex}`,
	};
}

describe("deduplicateCacheEntriesByContentHash", () => {
	test("retains one deterministic row for each content hash", () => {
		const firstDuplicate = cacheEntry("a".repeat(64), "chunk-1", 0);
		const secondDuplicate = cacheEntry("a".repeat(64), "chunk-2", 1);
		const unique = cacheEntry("b".repeat(64), "chunk-3", 2);

		const result = deduplicateCacheEntriesByContentHash([firstDuplicate, secondDuplicate, unique]);

		expect(result).toEqual([firstDuplicate, unique]);
	});

	test("does not mutate or reorder an already unique batch", () => {
		const entries = [
			cacheEntry("a".repeat(64), "chunk-1", 0),
			cacheEntry("b".repeat(64), "chunk-2", 1),
		];

		const result = deduplicateCacheEntriesByContentHash(entries);

		expect(result).toEqual(entries);
		expect(entries).toHaveLength(2);
	});
});
