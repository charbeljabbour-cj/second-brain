/**
 * Unit tests for rejection feedback schemas.
 */

import { describe, expect, test } from "bun:test";
import {
	REJECTION_CATEGORY_GROUPS,
	REJECTION_CATEGORY_LABELS,
	RejectionCategorySchema,
	RejectionFeedbackSchema,
	RejectionFiltersSchema,
} from "../schemas.ts";

describe("RejectionCategorySchema", () => {
	test("should accept valid categories", () => {
		const validCategories = [
			"too_generic",
			"too_specific",
			"wrong_section",
			"out_of_context",
			"incomplete",
			"not_interesting",
			"already_known",
			"not_actionable",
			"off_topic",
			"factually_wrong",
			"misleading",
			"duplicate",
			"poor_phrasing",
			"formatting_issue",
			"truncated",
			"encoding_issue",
			"summary_too_long",
			"summary_too_short",
			"summary_inaccurate",
			"other",
		];

		for (const category of validCategories) {
			const result = RejectionCategorySchema.safeParse(category);
			expect(result.success).toBe(true);
		}
	});

	test("should reject invalid categories", () => {
		const invalidCategories = ["invalid", "unknown", "bad_category", ""];

		for (const category of invalidCategories) {
			const result = RejectionCategorySchema.safeParse(category);
			expect(result.success).toBe(false);
		}
	});
});

describe("REJECTION_CATEGORY_LABELS", () => {
	test("should have labels for all categories", () => {
		const categories = RejectionCategorySchema.options;

		for (const category of categories) {
			expect(REJECTION_CATEGORY_LABELS[category]).toBeDefined();
			expect(typeof REJECTION_CATEGORY_LABELS[category]).toBe("string");
			expect(REJECTION_CATEGORY_LABELS[category].length).toBeGreaterThan(0);
		}
	});

	test("should have human-readable labels", () => {
		expect(REJECTION_CATEGORY_LABELS.too_generic).toBe("Too Generic");
		expect(REJECTION_CATEGORY_LABELS.not_interesting).toBe("Not Interesting");
		expect(REJECTION_CATEGORY_LABELS.summary_too_long).toBe("Summary Too Long");
	});
});

describe("REJECTION_CATEGORY_GROUPS", () => {
	test("should contain all categories", () => {
		const allCategories = RejectionCategorySchema.options;
		const groupedCategories = Object.values(REJECTION_CATEGORY_GROUPS).flat();

		// All categories should be in exactly one group
		for (const category of allCategories) {
			const occurrences = groupedCategories.filter((c) => c === category);
			expect(occurrences.length).toBe(1);
		}
	});

	test("should have logical groupings", () => {
		expect(REJECTION_CATEGORY_GROUPS.content_quality).toContain("too_generic");
		expect(REJECTION_CATEGORY_GROUPS.content_quality).toContain("incomplete");
		expect(REJECTION_CATEGORY_GROUPS.relevance).toContain("not_interesting");
		expect(REJECTION_CATEGORY_GROUPS.quality).toContain("factually_wrong");
		expect(REJECTION_CATEGORY_GROUPS.technical).toContain("formatting_issue");
		expect(REJECTION_CATEGORY_GROUPS.summary).toContain("summary_too_long");
	});
});

describe("RejectionFeedbackSchema", () => {
	test("should accept valid feedback", () => {
		const validFeedback = {
			id: "123e4567-e89b-12d3-a456-426614174000",
			documentId: "doc-123",
			proposalId: "prop-456",
			approvalId: "appr-789",
			candidateIndex: 0,
			rejectedText: "This is the rejected text",
			isSummary: false,
			category: "too_generic",
			createdAt: new Date(),
		};

		const result = RejectionFeedbackSchema.safeParse(validFeedback);
		expect(result.success).toBe(true);
	});

	test("should accept feedback with optional fields", () => {
		const feedbackWithOptional = {
			id: "123e4567-e89b-12d3-a456-426614174000",
			documentId: "doc-123",
			proposalId: "prop-456",
			approvalId: "appr-789",
			candidateIndex: 2,
			rejectedText: "Some text",
			isSummary: true,
			category: "other",
			freeformReason: "This is a custom reason",
			documentCategory: "article",
			documentTitle: "Test Article",
			modelUsed: "gpt-4.1-mini",
			promptVersion: "v1.0.0",
			createdAt: new Date(),
		};

		const result = RejectionFeedbackSchema.safeParse(feedbackWithOptional);
		expect(result.success).toBe(true);
	});

	test("should reject invalid feedback", () => {
		const invalidFeedback = {
			id: "not-a-uuid",
			documentId: "doc-123",
			proposalId: "prop-456",
			approvalId: "appr-789",
			candidateIndex: -1, // Invalid: negative
			rejectedText: "Some text",
			category: "invalid_category", // Invalid
			createdAt: new Date(),
		};

		const result = RejectionFeedbackSchema.safeParse(invalidFeedback);
		expect(result.success).toBe(false);
	});
});

describe("RejectionFiltersSchema", () => {
	test("should accept valid filters", () => {
		const validFilters = {
			category: "too_generic",
			documentCategory: "article",
			modelUsed: "gpt-4.1-mini",
			startDate: new Date("2024-01-01"),
			endDate: new Date("2024-12-31"),
			limit: 50,
			offset: 0,
		};

		const result = RejectionFiltersSchema.safeParse(validFilters);
		expect(result.success).toBe(true);
	});

	test("should use defaults for missing fields", () => {
		const minimalFilters = {};

		const result = RejectionFiltersSchema.safeParse(minimalFilters);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.limit).toBe(50);
			expect(result.data.offset).toBe(0);
		}
	});

	test("should reject invalid limit", () => {
		const invalidFilters = {
			limit: 200, // Max is 100
		};

		const result = RejectionFiltersSchema.safeParse(invalidFilters);
		expect(result.success).toBe(false);
	});
});
