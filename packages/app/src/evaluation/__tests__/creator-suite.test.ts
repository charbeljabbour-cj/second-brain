import { describe, expect, test } from "bun:test";
import type {
	ContentDraftWithGrounding,
	ContentIdeaWithGrounding,
} from "../../ports/repositories.ts";
import {
	evaluateContentDraftGeneration,
	evaluateContentIdeaGeneration,
	evaluateResearchRadarTrendMapping,
} from "../creator-suite.ts";

describe("Creator evaluation suite", () => {
	test("passes grounded Content Ideas sorted by rank", () => {
		const result = evaluateContentIdeaGeneration([
			makeIdea("idea-1", 0.9, ["topic", "topic_page", "claim", "evidence"]),
			makeIdea("idea-2", 0.7, ["topic", "topic_page", "open_question"]),
		]);

		expect(result.passed).toBe(true);
		expect(result.groundedIdeas).toBe(2);
		expect(result.rankedIdeas).toBe(2);
		expect(result.averageRankScore).toBe(0.8);
	});

	test("fails ungrounded or unsorted ideas", () => {
		const result = evaluateContentIdeaGeneration([
			makeIdea("idea-1", 0.4, ["topic", "topic_page", "claim"]),
			makeIdea("idea-2", 0.8, ["topic"]),
		]);

		expect(result.passed).toBe(false);
		expect(result.failures).toContain(
			"one or more Content Ideas are missing topic/page and knowledge grounding",
		);
		expect(result.failures).toContain("Content Ideas are not sorted by descending rank score");
	});

	test("passes grounded Content Drafts with platform-specific shapes", () => {
		const result = evaluateContentDraftGeneration([
			makeDraft(
				"draft-1",
				"linkedin_post",
				"LinkedIn posts use enough room for a full idea. ".repeat(8),
				["content_idea", "claim", "evidence"],
			),
			makeDraft("draft-2", "x_post", "Short source-backed post.", [
				"content_idea",
				"claim",
				"evidence",
			]),
			makeDraft(
				"draft-3",
				"x_thread",
				"1/ Start with the backed claim.\n\n2/ Add the implication.",
				["content_idea", "claim", "evidence"],
			),
			makeDraft(
				"draft-4",
				"long_form_article_outline",
				"# Article\n\n## Source-backed section\nA source-backed claim.\n\n## Speculative section\nA clearly marked implication.",
				["content_idea", "claim", "evidence", "tension"],
			),
		]);

		expect(result.passed).toBe(true);
		expect(result.groundedDrafts).toBe(4);
		expect(result.platformSpecificDrafts).toBe(4);
	});

	test("fails ungrounded or platform-mismatched Content Drafts", () => {
		const result = evaluateContentDraftGeneration([
			makeDraft("draft-1", "x_post", "x".repeat(300), ["content_idea"]),
		]);

		expect(result.passed).toBe(false);
		expect(result.failures).toContain(
			"one or more Content Drafts are missing idea, Claim, or Evidence grounding",
		);
		expect(result.failures).toContain(
			"one or more Content Drafts do not match their platform format",
		);
	});

	test("passes mapped, weak, and unmapped Research Radar trend invariants", () => {
		const result = evaluateResearchRadarTrendMapping([
			makeRadarTrend("trend-strong", "strong", 0.82, true, {
				topicIds: ["topic-1"],
				claimIds: ["claim-1"],
				evidenceIds: ["evidence-1"],
			}),
			makeRadarTrend("trend-weak", "weak", 0.38, false, {
				topicIds: ["topic-2"],
			}),
			makeRadarTrend("trend-unmapped", "unmapped", 0.05, false, {}),
		]);

		expect(result.passed).toBe(true);
		expect(result.mappedTrends).toBe(1);
		expect(result.weakTrends).toBe(1);
		expect(result.unmappedTrends).toBe(1);
		expect(result.contentPlanningEligibleTrends).toBe(1);
	});

	test("fails Research Radar trends that allow generic drafting", () => {
		const result = evaluateResearchRadarTrendMapping([
			makeRadarTrend("trend-unmapped", "unmapped", 0.08, true, {}),
			makeRadarTrend("trend-mapped", "mapped", 0.61, true, { topicIds: ["topic-1"] }),
		]);

		expect(result.passed).toBe(false);
		expect(result.failures).toContain("trend-unmapped is unmapped but content-planning eligible");
		expect(result.failures).toContain(
			"trend-mapped is mapped without Topic plus owned-knowledge grounding",
		);
	});
});

function makeIdea(
	id: string,
	rankScore: number,
	groundingTypes: readonly string[],
): ContentIdeaWithGrounding {
	const now = new Date("2026-06-23T00:00:00Z");
	return {
		idea: {
			id,
			title: "Grounded idea",
			thesis: "A source-backed editorial thesis.",
			rationale: "It is useful because it connects evidence to a creator angle.",
			status: "generated",
			targetFormat: "linkedin_post",
			audience: "technical_builder",
			tone: "practical",
			angleType: "teach",
			targetLength: "medium",
			sourceStrength: 0.8,
			sourceStrengthBucket: "strong",
			novelty: 0.8,
			strategicRelevance: 0.8,
			seriesFit: 0.5,
			usefulness: 0.8,
			rankScore,
			groundingSummary: "Grounded in source knowledge.",
			reviewRequired: false,
			reviewReason: null,
			annotation: null,
			mergedIntoIdeaId: null,
			lastActionAt: null,
			savedAt: null,
			rejectedAt: null,
			modelId: "test-model",
			promptVersion: "content-idea-mining-v1",
			generationSource: "topic_page",
			generationBatchId: "batch-1",
			metadata: {},
			createdAt: now,
			updatedAt: now,
		},
		groundings: groundingTypes.map((groundingType) => ({
			contentIdeaId: id,
			groundingType:
				groundingType as ContentIdeaWithGrounding["groundings"][number]["groundingType"],
			groundingId: `${groundingType}-1`,
			role: "supports",
			strength: 1,
			createdAt: now,
		})),
		events: [],
	};
}

function makeDraft(
	id: string,
	targetFormat: ContentDraftWithGrounding["draft"]["targetFormat"],
	body: string,
	groundingTypes: readonly string[],
): ContentDraftWithGrounding {
	const now = new Date("2026-06-23T00:00:00Z");
	return {
		draft: {
			id,
			contentIdeaId: "idea-1",
			title: "Grounded draft",
			body,
			status: "draft",
			targetFormat,
			targetPlatform: targetFormat === "linkedin_post" ? "linkedin" : "x",
			audience: "technical_builder",
			tone: "practical",
			angleType: "teach",
			angleSummary: "A practical angle.",
			targetLength: "medium",
			sourceBackedClaims: ["A source-backed claim."],
			speculativeCommentary: [],
			groundingSummary: "Grounded in a Content Idea, Claim, and Evidence.",
			reviewRequired: false,
			reviewReason: null,
			warnings: [],
			modelId: "test-model",
			promptVersion: "content-draft-generation-v1",
			generationBatchId: "draft-batch-1",
			metadata: {},
			createdAt: now,
			updatedAt: now,
		},
		groundings: groundingTypes.map((groundingType) => ({
			contentDraftId: id,
			groundingType:
				groundingType as ContentDraftWithGrounding["groundings"][number]["groundingType"],
			groundingId: `${groundingType}-1`,
			role: "supports",
			strength: 1,
			createdAt: now,
		})),
	};
}

function makeRadarTrend(
	id: string,
	mappingStatus: "unmapped" | "weak" | "mapped" | "strong",
	mappingConfidence: number,
	contentPlanningEligible: boolean,
	grounding: {
		readonly topicIds?: readonly string[];
		readonly claimIds?: readonly string[];
		readonly evidenceIds?: readonly string[];
		readonly openQuestionIds?: readonly string[];
	},
) {
	return {
		id,
		mappingStatus,
		mappingConfidence,
		contentPlanningEligible,
		topicIds: grounding.topicIds ?? [],
		claimIds: grounding.claimIds ?? [],
		evidenceIds: grounding.evidenceIds ?? [],
		openQuestionIds: grounding.openQuestionIds ?? [],
	};
}
