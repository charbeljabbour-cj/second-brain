/**
 * Unit tests for rejection feedback analytics.
 */

import { describe, expect, test } from "bun:test";
import { AppError, err, ok } from "@my-second-brain/shared";
import type {
	IRejectionRepository,
	NewRejection,
	Rejection,
	RejectionAnalyticsSummary,
} from "../../ports/repositories.ts";
import {
	formatAnalyticsReport,
	formatSuggestionsReport,
	generatePromptSuggestions,
	getCategoryBreakdown,
	getRejectionAnalytics,
	getRejectionTrend,
} from "../analytics.ts";

// Mock database error class for testing - matches DatabaseQueryError type
class MockDatabaseError extends AppError {
	readonly code = "DATABASE_QUERY_ERROR" as const;
	readonly statusCode = 500;
}

// =============================================================================
// Mock Repository
// =============================================================================

function createMockRepository(overrides?: Partial<IRejectionRepository>): IRejectionRepository {
	const defaultAnalytics: RejectionAnalyticsSummary = {
		totalRejections: 100,
		byCategory: [
			{ category: "too_generic", count: 30, percentage: 30 },
			{ category: "not_interesting", count: 25, percentage: 25 },
			{ category: "already_known", count: 15, percentage: 15 },
			{ category: "wrong_section", count: 10, percentage: 10 },
			{ category: "out_of_context", count: 10, percentage: 10 },
			{ category: "other", count: 10, percentage: 10 },
		],
		byDocumentCategory: {
			article: 50,
			book: 30,
			podcast: 20,
		},
		byModel: {
			"gpt-4.1-mini": 70,
			"gpt-4.1": 30,
		},
		timeRange: {
			start: new Date("2024-01-01"),
			end: new Date("2024-12-31"),
		},
	};
	const createRejection = (data: NewRejection): Rejection => ({
		id: "test-id",
		approvalId: data.approvalId,
		proposalId: data.proposalId,
		documentId: data.documentId,
		candidateIndex: data.candidateIndex,
		rejectedText: data.rejectedText,
		isSummary: data.isSummary ?? false,
		category: data.category,
		freeformReason: data.freeformReason ?? null,
		documentTitle: data.documentTitle ?? null,
		modelUsed: data.modelUsed ?? null,
		promptVersion: data.promptVersion ?? null,
		documentCategory: data.documentCategory ?? null,
		createdAt: new Date(),
	});

	return {
		findById: async () => ok(null),
		findByApprovalId: async () => ok(null),
		findByDocumentId: async () => ok([]),
		findAll: async () => ok({ items: [], total: 0, limit: 50, offset: 0, hasMore: false }),
		create: async (data) => ok(createRejection(data)),
		delete: async () => ok(true),
		getAnalytics: async () => ok(defaultAnalytics),
		getCategoryBreakdown: async () => ok(defaultAnalytics.byCategory),
		getTopRejectedPatterns: async () =>
			ok([
				{
					pattern: "This is a generic statement...",
					count: 5,
					examples: ["Example 1", "Example 2"],
				},
			]),
		getRejectionTrend: async () =>
			ok([
				{ date: "2024-01-01", count: 5 },
				{ date: "2024-01-02", count: 8 },
				{ date: "2024-01-03", count: 3 },
			]),
		...overrides,
	};
}

// =============================================================================
// Tests
// =============================================================================

describe("getRejectionAnalytics", () => {
	test("should return analytics summary", async () => {
		const repo = createMockRepository();
		const result = await getRejectionAnalytics({ rejectionRepo: repo });

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.totalRejections).toBe(100);
			expect(result.value.byCategory.length).toBeGreaterThan(0);
			expect(result.value.byDocumentCategory["article"]).toBe(50);
		}
	});

	test("should handle repository error", async () => {
		const repo = createMockRepository({
			getAnalytics: async () => err(new MockDatabaseError("Connection failed")),
		});
		const result = await getRejectionAnalytics({ rejectionRepo: repo });

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("ANALYTICS_ERROR");
		}
	});
});

describe("getCategoryBreakdown", () => {
	test("should return category statistics", async () => {
		const repo = createMockRepository();
		const result = await getCategoryBreakdown({ rejectionRepo: repo });

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.length).toBeGreaterThan(0);
			const first = result.value[0];
			expect(first).toBeDefined();
			if (first) {
				expect(first.category).toBe("too_generic");
				expect(first.count).toBe(30);
				expect(first.percentage).toBe(30);
			}
		}
	});
});

describe("getRejectionTrend", () => {
	test("should return trend data", async () => {
		const repo = createMockRepository();
		const result = await getRejectionTrend({ rejectionRepo: repo }, 30);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.length).toBe(3);
			const first = result.value[0];
			expect(first).toBeDefined();
			if (first) {
				expect(first.date).toBe("2024-01-01");
				expect(first.count).toBe(5);
			}
		}
	});
});

describe("generatePromptSuggestions", () => {
	test("should generate suggestions for significant categories", async () => {
		const repo = createMockRepository();
		const result = await generatePromptSuggestions({ rejectionRepo: repo });

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.length).toBeGreaterThan(0);
			// too_generic has 30% which is >= 10%
			const genericSuggestion = result.value.find((s) => s.issue.includes("generic"));
			expect(genericSuggestion).toBeDefined();
			expect(genericSuggestion?.frequency).toBe(30);
		}
	});

	test("should return error for insufficient data", async () => {
		const repo = createMockRepository({
			getAnalytics: async () =>
				ok({
					totalRejections: 5, // Less than 10
					byCategory: [],
					byDocumentCategory: {},
					byModel: {},
					timeRange: { start: new Date(), end: new Date() },
				}),
		});
		const result = await generatePromptSuggestions({ rejectionRepo: repo });

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("INSUFFICIENT_DATA");
		}
	});

	test("should sort suggestions by impact score", async () => {
		const repo = createMockRepository({
			getAnalytics: async () =>
				ok({
					totalRejections: 100,
					byCategory: [
						{ category: "too_generic", count: 40, percentage: 40 },
						{ category: "not_interesting", count: 20, percentage: 20 },
						{ category: "already_known", count: 15, percentage: 15 },
					],
					byDocumentCategory: {},
					byModel: {},
					timeRange: { start: new Date(), end: new Date() },
				}),
		});
		const result = await generatePromptSuggestions({ rejectionRepo: repo });

		expect(result.ok).toBe(true);
		if (result.ok) {
			// Should be sorted by impact score (percentage / 100)
			for (let i = 1; i < result.value.length; i++) {
				const prev = result.value[i - 1];
				const curr = result.value[i];
				if (prev && curr) {
					expect(prev.impactScore).toBeGreaterThanOrEqual(curr.impactScore);
				}
			}
		}
	});
});

describe("formatAnalyticsReport", () => {
	test("should format analytics as readable text", () => {
		const analytics: RejectionAnalyticsSummary = {
			totalRejections: 50,
			byCategory: [
				{ category: "too_generic", count: 20, percentage: 40 },
				{ category: "not_interesting", count: 15, percentage: 30 },
			],
			byDocumentCategory: {
				article: 30,
				book: 20,
			},
			byModel: {
				"gpt-4.1-mini": 50,
			},
			timeRange: {
				start: new Date("2024-01-01"),
				end: new Date("2024-01-31"),
			},
		};

		const report = formatAnalyticsReport(analytics);

		expect(report).toContain("Rejection Feedback Report");
		expect(report).toContain("Total Rejections: 50");
		expect(report).toContain("Too Generic");
		expect(report).toContain("40.0%");
		expect(report).toContain("article");
		expect(report).toContain("gpt-4.1-mini");
	});
});

describe("formatSuggestionsReport", () => {
	test("should format suggestions as readable text", () => {
		const suggestions = [
			{
				issue: "Highlights are too vague or generic",
				frequency: 30,
				impactScore: 0.3,
				suggestion: "Add instruction to be more specific",
				examples: [],
			},
		];

		const report = formatSuggestionsReport(suggestions);

		expect(report).toContain("Prompt Improvement Suggestions");
		expect(report).toContain("Highlights are too vague or generic");
		expect(report).toContain("Frequency: 30");
		expect(report).toContain("Add instruction");
	});

	test("should handle empty suggestions", () => {
		const report = formatSuggestionsReport([]);

		expect(report).toContain("No significant patterns detected");
	});
});
