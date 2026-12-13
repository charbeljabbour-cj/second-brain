/**
 * Unit tests for chunk enrichment domain types and validation.
 */

import { describe, expect, test } from "bun:test";
import {
	ChunkEnrichmentBatchSchema,
	ChunkEnrichmentSchema,
	parseChunkEnrichment,
	safeParseChunkEnrichment,
} from "@my-second-brain/domain/services/chunk-enrichment";

// =============================================================================
// ChunkEnrichmentSchema Tests
// =============================================================================

describe("ChunkEnrichmentSchema", () => {
	test("validates a well-formed enrichment object", () => {
		const valid = {
			summary: "This chunk discusses the basics of machine learning.",
			keywords: ["machine learning", "AI", "algorithms"],
			hypotheticalQuestions: ["What is machine learning?", "How do ML algorithms work?"],
		};

		const result = ChunkEnrichmentSchema.safeParse(valid);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.summary).toBe(valid.summary);
			expect(result.data.keywords).toEqual(valid.keywords);
			expect(result.data.hypotheticalQuestions).toEqual(valid.hypotheticalQuestions);
		}
	});

	test("rejects empty summary", () => {
		const invalid = {
			summary: "",
			keywords: ["test"],
			hypotheticalQuestions: ["What is this?"],
		};

		const result = ChunkEnrichmentSchema.safeParse(invalid);
		expect(result.success).toBe(false);
	});

	test("rejects summary exceeding 500 characters", () => {
		const invalid = {
			summary: "a".repeat(501),
			keywords: ["test"],
			hypotheticalQuestions: ["What is this?"],
		};

		const result = ChunkEnrichmentSchema.safeParse(invalid);
		expect(result.success).toBe(false);
	});

	test("rejects empty keywords array", () => {
		const invalid = {
			summary: "A valid summary.",
			keywords: [],
			hypotheticalQuestions: ["What is this?"],
		};

		const result = ChunkEnrichmentSchema.safeParse(invalid);
		expect(result.success).toBe(false);
	});

	test("rejects keywords array with more than 10 items", () => {
		const invalid = {
			summary: "A valid summary.",
			keywords: Array.from({ length: 11 }, (_, i) => `keyword${i}`),
			hypotheticalQuestions: ["What is this?"],
		};

		const result = ChunkEnrichmentSchema.safeParse(invalid);
		expect(result.success).toBe(false);
	});

	test("rejects empty keyword strings", () => {
		const invalid = {
			summary: "A valid summary.",
			keywords: ["good", ""],
			hypotheticalQuestions: ["What is this?"],
		};

		const result = ChunkEnrichmentSchema.safeParse(invalid);
		expect(result.success).toBe(false);
	});

	test("rejects empty hypotheticalQuestions array", () => {
		const invalid = {
			summary: "A valid summary.",
			keywords: ["test"],
			hypotheticalQuestions: [],
		};

		const result = ChunkEnrichmentSchema.safeParse(invalid);
		expect(result.success).toBe(false);
	});

	test("rejects hypotheticalQuestions with more than 5 items", () => {
		const invalid = {
			summary: "A valid summary.",
			keywords: ["test"],
			hypotheticalQuestions: Array.from({ length: 6 }, (_, i) => `Question ${i}?`),
		};

		const result = ChunkEnrichmentSchema.safeParse(invalid);
		expect(result.success).toBe(false);
	});

	test("rejects missing required fields", () => {
		expect(ChunkEnrichmentSchema.safeParse({}).success).toBe(false);
		expect(ChunkEnrichmentSchema.safeParse({ summary: "test" }).success).toBe(false);
		expect(ChunkEnrichmentSchema.safeParse({ summary: "test", keywords: ["a"] }).success).toBe(
			false,
		);
	});

	test("rejects non-string summary", () => {
		const invalid = {
			summary: 123,
			keywords: ["test"],
			hypotheticalQuestions: ["What?"],
		};

		const result = ChunkEnrichmentSchema.safeParse(invalid);
		expect(result.success).toBe(false);
	});

	test("accepts boundary values", () => {
		const boundary = {
			summary: "x", // min length 1
			keywords: ["k"], // min array length 1
			hypotheticalQuestions: ["q"], // min array length 1
		};

		const result = ChunkEnrichmentSchema.safeParse(boundary);
		expect(result.success).toBe(true);
	});

	test("accepts maximum valid values", () => {
		const maxValues = {
			summary: "a".repeat(500), // max length 500
			keywords: Array.from({ length: 10 }, (_, i) => `kw${i}`), // max 10
			hypotheticalQuestions: Array.from({ length: 5 }, (_, i) => `Q${i}?`), // max 5
		};

		const result = ChunkEnrichmentSchema.safeParse(maxValues);
		expect(result.success).toBe(true);
	});
});

// =============================================================================
// ChunkEnrichmentBatchSchema Tests
// =============================================================================

describe("ChunkEnrichmentBatchSchema", () => {
	test("validates a batch with multiple entries", () => {
		const batch = [
			{
				chunkId: "chunk_001",
				enrichment: {
					summary: "First chunk summary.",
					keywords: ["alpha", "beta"],
					hypotheticalQuestions: ["What is alpha?", "What is beta?"],
				},
			},
			{
				chunkId: "chunk_002",
				enrichment: {
					summary: "Second chunk summary.",
					keywords: ["gamma"],
					hypotheticalQuestions: ["What is gamma?"],
				},
			},
		];

		const result = ChunkEnrichmentBatchSchema.safeParse(batch);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data).toHaveLength(2);
		}
	});

	test("validates an empty batch", () => {
		const result = ChunkEnrichmentBatchSchema.safeParse([]);
		expect(result.success).toBe(true);
	});

	test("rejects batch entry with empty chunkId", () => {
		const batch = [
			{
				chunkId: "",
				enrichment: {
					summary: "Test.",
					keywords: ["test"],
					hypotheticalQuestions: ["What?"],
				},
			},
		];

		const result = ChunkEnrichmentBatchSchema.safeParse(batch);
		expect(result.success).toBe(false);
	});
});

// =============================================================================
// parseChunkEnrichment Tests
// =============================================================================

describe("parseChunkEnrichment", () => {
	test("returns parsed data for valid input", () => {
		const valid = {
			summary: "Test summary.",
			keywords: ["test"],
			hypotheticalQuestions: ["Is this a test?"],
		};

		const result = parseChunkEnrichment(valid);
		expect(result.summary).toBe("Test summary.");
	});

	test("throws on invalid input", () => {
		expect(() => parseChunkEnrichment({})).toThrow();
		expect(() => parseChunkEnrichment(null)).toThrow();
		expect(() => parseChunkEnrichment("string")).toThrow();
	});
});

// =============================================================================
// safeParseChunkEnrichment Tests
// =============================================================================

describe("safeParseChunkEnrichment", () => {
	test("returns success for valid input", () => {
		const valid = {
			summary: "Test summary.",
			keywords: ["test"],
			hypotheticalQuestions: ["Is this a test?"],
		};

		const result = safeParseChunkEnrichment(valid);
		expect(result.success).toBe(true);
	});

	test("returns error for invalid input without throwing", () => {
		const result = safeParseChunkEnrichment({});
		expect(result.success).toBe(false);
	});

	test("returns error for null input without throwing", () => {
		const result = safeParseChunkEnrichment(null);
		expect(result.success).toBe(false);
	});
});
