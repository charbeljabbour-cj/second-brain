/**
 * Unit tests for temporal filtering in Qdrant client.
 *
 * Tests the buildQdrantFilter, transformPayloadToQdrant, and transformSearchResult
 * functions with date range, category, and location filter support.
 */

import { describe, expect, test } from "bun:test";
import type {
	VectorFilter,
	VectorPointPayload,
} from "../../../../packages/app/src/ports/vector-store.ts";
import {
	buildQdrantFilter,
	transformPayloadToQdrant,
	transformSearchResult,
} from "../../../../packages/clients/src/qdrant/qdrant-client.ts";

// =============================================================================
// Test Helpers
// =============================================================================

function makePayload(overrides: Partial<VectorPointPayload> = {}): VectorPointPayload {
	return {
		pointType: "raw_chunk",
		documentId: "doc-1",
		text: "Test content",
		createdAt: new Date("2025-01-15T10:00:00Z"),
		...overrides,
	};
}

// =============================================================================
// transformPayloadToQdrant
// =============================================================================

describe("transformPayloadToQdrant", () => {
	test("should include updatedAt as unix timestamp when provided", () => {
		const updatedAt = new Date("2025-06-15T12:00:00Z");
		const result = transformPayloadToQdrant(makePayload({ updatedAt }));

		expect(result["updatedAt"]).toBe(Math.floor(updatedAt.getTime() / 1000));
	});

	test("should include category when provided", () => {
		const result = transformPayloadToQdrant(makePayload({ category: "article" }));

		expect(result["category"]).toBe("article");
	});

	test("should include location when provided", () => {
		const result = transformPayloadToQdrant(makePayload({ location: "archive" }));

		expect(result["location"]).toBe("archive");
	});

	test("should include all three fields together", () => {
		const updatedAt = new Date("2025-03-01T00:00:00Z");
		const result = transformPayloadToQdrant(
			makePayload({
				updatedAt,
				category: "pdf",
				location: "shortlist",
			}),
		);

		expect(result["updatedAt"]).toBe(Math.floor(updatedAt.getTime() / 1000));
		expect(result["category"]).toBe("pdf");
		expect(result["location"]).toBe("shortlist");
	});

	test("should omit updatedAt when not provided", () => {
		const result = transformPayloadToQdrant(makePayload());

		expect(result).not.toHaveProperty("updatedAt");
	});

	test("should omit category when not provided", () => {
		const result = transformPayloadToQdrant(makePayload());

		expect(result).not.toHaveProperty("category");
	});

	test("should omit location when not provided", () => {
		const result = transformPayloadToQdrant(makePayload());

		expect(result).not.toHaveProperty("location");
	});

	test("should preserve existing fields alongside new fields", () => {
		const result = transformPayloadToQdrant(
			makePayload({
				chunkId: "chunk-1",
				tags: ["tag1", "tag2"],
				category: "article",
				location: "new",
				updatedAt: new Date("2025-01-01T00:00:00Z"),
			}),
		);

		expect(result["pointType"]).toBe("raw_chunk");
		expect(result["documentId"]).toBe("doc-1");
		expect(result["text"]).toBe("Test content");
		expect(result["chunkId"]).toBe("chunk-1");
		expect(result["tags"]).toEqual(["tag1", "tag2"]);
		expect(result["category"]).toBe("article");
		expect(result["location"]).toBe("new");
		expect(typeof result["updatedAt"]).toBe("number");
	});

	test("should store updatedAt as integer seconds (no fractional seconds)", () => {
		const updatedAt = new Date("2025-06-15T12:30:45.123Z");
		const result = transformPayloadToQdrant(makePayload({ updatedAt }));

		const timestamp = result["updatedAt"] as number;
		expect(timestamp).toBe(Math.floor(timestamp));
	});
});

// =============================================================================
// transformSearchResult
// =============================================================================

describe("transformSearchResult", () => {
	test("should reconstruct updatedAt from unix timestamp", () => {
		const timestamp = Math.floor(new Date("2025-06-15T12:00:00Z").getTime() / 1000);
		const result = transformSearchResult({
			id: "point-1",
			score: 0.95,
			payload: {
				pointType: "raw_chunk",
				documentId: "doc-1",
				text: "Test",
				createdAt: "2025-01-15T10:00:00Z",
				updatedAt: timestamp,
			},
		});

		expect(result.payload.updatedAt).toBeInstanceOf(Date);
		expect(result.payload.updatedAt?.getTime()).toBe(timestamp * 1000);
	});

	test("should reconstruct category from payload", () => {
		const result = transformSearchResult({
			id: "point-1",
			score: 0.9,
			payload: {
				pointType: "raw_chunk",
				documentId: "doc-1",
				text: "Test",
				createdAt: "2025-01-15T10:00:00Z",
				category: "article",
			},
		});

		expect(result.payload.category).toBe("article");
	});

	test("should reconstruct location from payload", () => {
		const result = transformSearchResult({
			id: "point-1",
			score: 0.9,
			payload: {
				pointType: "raw_chunk",
				documentId: "doc-1",
				text: "Test",
				createdAt: "2025-01-15T10:00:00Z",
				location: "later",
			},
		});

		expect(result.payload.location).toBe("later");
	});

	test("should handle payload without new fields (backward compat)", () => {
		const result = transformSearchResult({
			id: "point-1",
			score: 0.85,
			payload: {
				pointType: "raw_chunk",
				documentId: "doc-1",
				text: "Old point",
				createdAt: "2024-01-01T00:00:00Z",
			},
		});

		expect(result.payload.updatedAt).toBeUndefined();
		expect(result.payload.category).toBeUndefined();
		expect(result.payload.location).toBeUndefined();
		expect(result.payload.text).toBe("Old point");
		expect(result.payload.documentId).toBe("doc-1");
	});

	test("should handle empty payload gracefully", () => {
		const result = transformSearchResult({
			id: "point-1",
			score: 0.5,
			payload: {},
		});

		expect(result.payload.updatedAt).toBeUndefined();
		expect(result.payload.category).toBeUndefined();
		expect(result.payload.location).toBeUndefined();
	});

	test("should preserve unknown payload fields as metadata", () => {
		const result = transformSearchResult({
			id: "figure-point",
			score: 1,
			payload: {
				pointType: "figure",
				documentId: "doc-1",
				createdAt: "2025-01-15T10:00:00Z",
				figureContent: "Architecture diagram",
				figureIndex: 2,
				pageNumber: 7,
				metadata: {
					source: "reducto",
				},
			},
		});

		expect(result.payload.pointType).toBe("figure");
		expect(result.payload.metadata).toEqual({
			source: "reducto",
			figureContent: "Architecture diagram",
			figureIndex: 2,
			pageNumber: 7,
		});
	});

	test("should preserve named dense vectors when present", () => {
		const result = transformSearchResult({
			id: "point-with-vector",
			score: 1,
			vector: {
				text_dense: [0.1, -0.2, 0.3],
			},
			payload: {
				pointType: "raw_chunk",
				documentId: "doc-1",
				text: "Embedded chunk",
				createdAt: "2025-01-15T10:00:00Z",
			},
		});

		expect(result.vector).toEqual({
			text_dense: [0.1, -0.2, 0.3],
		});
	});

	test("should roundtrip updatedAt through transform and back", () => {
		const originalDate = new Date("2025-08-20T15:30:00Z");
		const qdrantPayload = transformPayloadToQdrant(makePayload({ updatedAt: originalDate }));
		const result = transformSearchResult({
			id: "point-1",
			score: 0.9,
			payload: qdrantPayload,
		});

		// Unix timestamp truncates to seconds, so compare at second precision
		expect(Math.floor(result.payload.updatedAt?.getTime() / 1000)).toBe(
			Math.floor(originalDate.getTime() / 1000),
		);
	});

	test("should roundtrip category through transform and back", () => {
		const qdrantPayload = transformPayloadToQdrant(makePayload({ category: "video" }));
		const result = transformSearchResult({
			id: "point-1",
			score: 0.9,
			payload: qdrantPayload,
		});

		expect(result.payload.category).toBe("video");
	});

	test("should roundtrip location through transform and back", () => {
		const qdrantPayload = transformPayloadToQdrant(makePayload({ location: "feed" }));
		const result = transformSearchResult({
			id: "point-1",
			score: 0.9,
			payload: qdrantPayload,
		});

		expect(result.payload.location).toBe("feed");
	});
});

// =============================================================================
// buildQdrantFilter - Date Range
// =============================================================================

describe("buildQdrantFilter - dateRange", () => {
	test("should build range filter with both from and to", () => {
		const from = new Date("2025-01-01T00:00:00Z");
		const to = new Date("2025-06-30T23:59:59Z");
		const filter: VectorFilter = {
			dateRange: { from, to },
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(1);
		expect(must[0]).toEqual({
			key: "updatedAt",
			range: {
				gte: Math.floor(from.getTime() / 1000),
				lte: Math.floor(to.getTime() / 1000),
			},
		});
	});

	test("should build range filter with only from (open-ended upper bound)", () => {
		const from = new Date("2025-01-01T00:00:00Z");
		const filter: VectorFilter = {
			dateRange: { from },
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(1);
		expect(must[0]).toEqual({
			key: "updatedAt",
			range: {
				gte: Math.floor(from.getTime() / 1000),
			},
		});
	});

	test("should build range filter with only to (open-ended lower bound)", () => {
		const to = new Date("2025-12-31T23:59:59Z");
		const filter: VectorFilter = {
			dateRange: { to },
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(1);
		expect(must[0]).toEqual({
			key: "updatedAt",
			range: {
				lte: Math.floor(to.getTime() / 1000),
			},
		});
	});

	test("should not add range condition when dateRange is empty object", () => {
		const filter: VectorFilter = {
			dateRange: {},
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(0);
	});

	test("should not add range condition when dateRange is undefined", () => {
		const filter: VectorFilter = {};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(0);
	});

	test("should convert dates to unix timestamps in seconds", () => {
		const date = new Date("2025-07-04T12:00:00Z");
		const expectedTimestamp = Math.floor(date.getTime() / 1000);

		const filter: VectorFilter = {
			dateRange: { from: date },
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;
		const rangeCondition = must[0]?.["range"] as Record<string, number>;

		expect(rangeCondition["gte"]).toBe(expectedTimestamp);
		expect(rangeCondition["gte"]).toBe(Math.floor(rangeCondition["gte"]!));
	});
});

// =============================================================================
// buildQdrantFilter - Categories
// =============================================================================

describe("buildQdrantFilter - categories", () => {
	test("should build match filter for single category", () => {
		const filter: VectorFilter = {
			categories: ["article"],
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(1);
		expect(must[0]).toEqual({
			key: "category",
			match: { value: "article" },
		});
	});

	test("should build match-any filter for multiple categories", () => {
		const filter: VectorFilter = {
			categories: ["article", "pdf", "video"],
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(1);
		expect(must[0]).toEqual({
			key: "category",
			match: { any: ["article", "pdf", "video"] },
		});
	});

	test("should not add category condition when categories is empty array", () => {
		const filter: VectorFilter = {
			categories: [],
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(0);
	});

	test("should not add category condition when categories is undefined", () => {
		const filter: VectorFilter = {};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(0);
	});
});

// =============================================================================
// buildQdrantFilter - Locations
// =============================================================================

describe("buildQdrantFilter - locations", () => {
	test("should build match filter for single location", () => {
		const filter: VectorFilter = {
			locations: ["archive"],
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(1);
		expect(must[0]).toEqual({
			key: "location",
			match: { value: "archive" },
		});
	});

	test("should build match-any filter for multiple locations", () => {
		const filter: VectorFilter = {
			locations: ["new", "later", "shortlist"],
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(1);
		expect(must[0]).toEqual({
			key: "location",
			match: { any: ["new", "later", "shortlist"] },
		});
	});

	test("should not add location condition when locations is empty array", () => {
		const filter: VectorFilter = {
			locations: [],
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(0);
	});

	test("should handle all five Reader locations", () => {
		const allLocations = ["archive", "new", "later", "shortlist", "feed"];
		const filter: VectorFilter = {
			locations: allLocations,
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(1);
		expect(must[0]).toEqual({
			key: "location",
			match: { any: allLocations },
		});
	});
});

// =============================================================================
// buildQdrantFilter - Combined Filters
// =============================================================================

describe("buildQdrantFilter - combined filters", () => {
	test("should combine dateRange with pointType", () => {
		const from = new Date("2025-01-01T00:00:00Z");
		const filter: VectorFilter = {
			pointType: "raw_chunk",
			dateRange: { from },
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(2);
		expect(must).toContainEqual({
			key: "pointType",
			match: { value: "raw_chunk" },
		});
		expect(must).toContainEqual({
			key: "updatedAt",
			range: { gte: Math.floor(from.getTime() / 1000) },
		});
	});

	test("should combine dateRange with categories and locations", () => {
		const from = new Date("2025-01-01T00:00:00Z");
		const to = new Date("2025-12-31T23:59:59Z");
		const filter: VectorFilter = {
			dateRange: { from, to },
			categories: ["article"],
			locations: ["archive", "shortlist"],
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(3);
		expect(must).toContainEqual({
			key: "updatedAt",
			range: {
				gte: Math.floor(from.getTime() / 1000),
				lte: Math.floor(to.getTime() / 1000),
			},
		});
		expect(must).toContainEqual({
			key: "category",
			match: { value: "article" },
		});
		expect(must).toContainEqual({
			key: "location",
			match: { any: ["archive", "shortlist"] },
		});
	});

	test("should combine all filter types at once", () => {
		const filter: VectorFilter = {
			pointType: ["raw_chunk", "highlight"],
			documentId: "doc-1",
			tags: ["important"],
			concepts: ["machine-learning"],
			dateRange: {
				from: new Date("2025-01-01T00:00:00Z"),
				to: new Date("2025-06-30T23:59:59Z"),
			},
			categories: ["article", "pdf"],
			locations: ["archive"],
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		// pointType + documentId + tags + concepts + dateRange + categories + locations
		expect(must).toHaveLength(7);
	});

	test("should produce empty must array when all filters are undefined", () => {
		const filter: VectorFilter = {};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(0);
	});
});

// =============================================================================
// Backward Compatibility
// =============================================================================

describe("backward compatibility", () => {
	test("existing filters should continue to work without temporal fields", () => {
		const filter: VectorFilter = {
			pointType: "raw_chunk",
			documentId: ["doc-1", "doc-2"],
			tags: ["ai", "ml"],
		};

		const result = buildQdrantFilter(filter);
		const must = result["must"] as Array<Record<string, unknown>>;

		expect(must).toHaveLength(3);
		expect(must).toContainEqual({
			key: "pointType",
			match: { value: "raw_chunk" },
		});
		expect(must).toContainEqual({
			key: "documentId",
			match: { any: ["doc-1", "doc-2"] },
		});
		expect(must).toContainEqual({
			key: "tags",
			match: { any: ["ai", "ml"] },
		});
	});

	test("payload without new fields should transform cleanly", () => {
		const result = transformPayloadToQdrant(makePayload());

		expect(result).not.toHaveProperty("updatedAt");
		expect(result).not.toHaveProperty("category");
		expect(result).not.toHaveProperty("location");
		expect(result).toHaveProperty("pointType");
		expect(result).toHaveProperty("documentId");
		expect(result).toHaveProperty("text");
		expect(result).toHaveProperty("createdAt");
	});

	test("search result without new fields should have undefined values", () => {
		const result = transformSearchResult({
			id: "old-point",
			score: 0.8,
			payload: {
				pointType: "raw_chunk",
				documentId: "doc-1",
				text: "Legacy point without temporal data",
				createdAt: "2024-06-15T00:00:00Z",
			},
		});

		expect(result.payload.updatedAt).toBeUndefined();
		expect(result.payload.category).toBeUndefined();
		expect(result.payload.location).toBeUndefined();
		expect(result.payload.pointType).toBe("raw_chunk");
		expect(result.payload.documentId).toBe("doc-1");
	});
});
