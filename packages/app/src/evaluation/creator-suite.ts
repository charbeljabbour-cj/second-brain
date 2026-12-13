/**
 * Creator Engine evaluation helpers.
 *
 * These checks validate the invariants that matter for Content Idea mining:
 * ideas must be grounded in source knowledge and ranked in descending order.
 */

import type {
	ContentDraftWithGrounding,
	ContentIdeaGroundingType,
	ContentIdeaWithGrounding,
} from "../ports/repositories.ts";

export interface CreatorIdeaEvaluationResult {
	readonly totalIdeas: number;
	readonly groundedIdeas: number;
	readonly rankedIdeas: number;
	readonly averageRankScore: number;
	readonly failures: readonly string[];
	readonly passed: boolean;
}

export interface CreatorDraftEvaluationResult {
	readonly totalDrafts: number;
	readonly groundedDrafts: number;
	readonly platformSpecificDrafts: number;
	readonly reviewVisibleDrafts: number;
	readonly failures: readonly string[];
	readonly passed: boolean;
}

export interface ResearchRadarTrendMappingEvaluationInput {
	readonly id: string;
	readonly mappingStatus: "unmapped" | "weak" | "mapped" | "strong";
	readonly mappingConfidence: number;
	readonly contentPlanningEligible: boolean;
	readonly topicIds: readonly string[];
	readonly claimIds: readonly string[];
	readonly evidenceIds: readonly string[];
	readonly openQuestionIds: readonly string[];
}

export interface ResearchRadarTrendMappingEvaluationResult {
	readonly totalTrends: number;
	readonly mappedTrends: number;
	readonly weakTrends: number;
	readonly unmappedTrends: number;
	readonly contentPlanningEligibleTrends: number;
	readonly failures: readonly string[];
	readonly passed: boolean;
}

const SOURCE_GROUNDING_TYPES: ReadonlySet<ContentIdeaGroundingType> = new Set([
	"topic",
	"topic_page",
]);
const KNOWLEDGE_GROUNDING_TYPES: ReadonlySet<ContentIdeaGroundingType> = new Set([
	"claim",
	"evidence",
	"example",
	"open_question",
	"tension",
]);

export function evaluateContentIdeaGeneration(
	ideas: readonly ContentIdeaWithGrounding[],
): CreatorIdeaEvaluationResult {
	const failures: string[] = [];
	const groundedIdeas = ideas.filter(hasRequiredGrounding).length;
	const rankedIdeas = ideas.filter((item) => isValidScore(item.idea.rankScore)).length;

	if (ideas.length === 0) {
		failures.push("no Content Ideas were generated");
	}
	if (groundedIdeas !== ideas.length) {
		failures.push("one or more Content Ideas are missing topic/page and knowledge grounding");
	}
	if (rankedIdeas !== ideas.length) {
		failures.push("one or more Content Ideas are missing valid rank scores");
	}
	if (!isDescendingRank(ideas)) {
		failures.push("Content Ideas are not sorted by descending rank score");
	}

	return {
		totalIdeas: ideas.length,
		groundedIdeas,
		rankedIdeas,
		averageRankScore:
			ideas.length === 0
				? 0
				: roundScore(ideas.reduce((sum, item) => sum + item.idea.rankScore, 0) / ideas.length),
		failures,
		passed: failures.length === 0,
	};
}

export function evaluateContentDraftGeneration(
	drafts: readonly ContentDraftWithGrounding[],
): CreatorDraftEvaluationResult {
	const failures: string[] = [];
	const groundedDrafts = drafts.filter(hasRequiredDraftGrounding).length;
	const platformSpecificDrafts = drafts.filter(hasPlatformSpecificShape).length;
	const reviewVisibleDrafts = drafts.filter(hasVisibleReviewState).length;

	if (drafts.length === 0) failures.push("no Content Drafts were generated");
	if (groundedDrafts !== drafts.length) {
		failures.push("one or more Content Drafts are missing idea, Claim, or Evidence grounding");
	}
	if (platformSpecificDrafts !== drafts.length) {
		failures.push("one or more Content Drafts do not match their platform format");
	}
	if (reviewVisibleDrafts !== drafts.length) {
		failures.push("one or more Content Drafts are missing review state or warnings");
	}

	return {
		totalDrafts: drafts.length,
		groundedDrafts,
		platformSpecificDrafts,
		reviewVisibleDrafts,
		failures,
		passed: failures.length === 0,
	};
}

export function evaluateResearchRadarTrendMapping(
	trends: readonly ResearchRadarTrendMappingEvaluationInput[],
): ResearchRadarTrendMappingEvaluationResult {
	const failures = trends.flatMap(evaluateResearchRadarTrend);
	return {
		totalTrends: trends.length,
		mappedTrends: trends.filter(
			(trend) => trend.mappingStatus === "mapped" || trend.mappingStatus === "strong",
		).length,
		weakTrends: trends.filter((trend) => trend.mappingStatus === "weak").length,
		unmappedTrends: trends.filter((trend) => trend.mappingStatus === "unmapped").length,
		contentPlanningEligibleTrends: trends.filter((trend) => trend.contentPlanningEligible).length,
		failures,
		passed: failures.length === 0,
	};
}

function evaluateResearchRadarTrend(
	trend: ResearchRadarTrendMappingEvaluationInput,
): readonly string[] {
	const failures: string[] = [];
	if (!isValidScore(trend.mappingConfidence)) {
		failures.push(`${trend.id} has invalid mapping confidence`);
	}
	if (trend.mappingStatus === "unmapped" && trend.contentPlanningEligible) {
		failures.push(`${trend.id} is unmapped but content-planning eligible`);
	}
	if (trend.mappingStatus === "weak" && trend.contentPlanningEligible) {
		failures.push(`${trend.id} is weakly mapped but content-planning eligible`);
	}
	if (isMappedRadarTrend(trend) && !hasOwnedKnowledgeGrounding(trend)) {
		failures.push(`${trend.id} is mapped without Topic plus owned-knowledge grounding`);
	}
	if (trend.contentPlanningEligible && !hasOwnedKnowledgeGrounding(trend)) {
		failures.push(`${trend.id} is content-planning eligible without owned-knowledge grounding`);
	}
	return failures;
}

function isMappedRadarTrend(trend: ResearchRadarTrendMappingEvaluationInput): boolean {
	return trend.mappingStatus === "mapped" || trend.mappingStatus === "strong";
}

function hasOwnedKnowledgeGrounding(trend: ResearchRadarTrendMappingEvaluationInput): boolean {
	return (
		trend.topicIds.length > 0 &&
		(trend.claimIds.length > 0 || trend.evidenceIds.length > 0 || trend.openQuestionIds.length > 0)
	);
}

function hasRequiredGrounding(item: ContentIdeaWithGrounding): boolean {
	const types = new Set(item.groundings.map((grounding) => grounding.groundingType));
	const hasSource = [...SOURCE_GROUNDING_TYPES].every((type) => types.has(type));
	const hasKnowledge = [...KNOWLEDGE_GROUNDING_TYPES].some((type) => types.has(type));
	return hasSource && hasKnowledge;
}

function hasRequiredDraftGrounding(item: ContentDraftWithGrounding): boolean {
	const types = new Set(item.groundings.map((grounding) => grounding.groundingType));
	return (
		types.has("content_idea") &&
		(types.has("claim") || item.draft.sourceBackedClaims.length > 0) &&
		types.has("evidence")
	);
}

function hasPlatformSpecificShape(item: ContentDraftWithGrounding): boolean {
	if (item.draft.targetFormat === "x_post") return item.draft.body.length <= 280;
	if (item.draft.targetFormat === "x_thread") return item.draft.body.includes("\n\n");
	if (item.draft.targetFormat === "linkedin_post") return item.draft.body.length > 280;
	return item.draft.body.includes("\n## ") && item.draft.sourceBackedClaims.length > 0;
}

function hasVisibleReviewState(item: ContentDraftWithGrounding): boolean {
	if (!item.draft.reviewRequired) return item.draft.warnings.length === 0;
	return item.draft.warnings.length > 0 || item.draft.reviewReason !== null;
}

function isDescendingRank(ideas: readonly ContentIdeaWithGrounding[]): boolean {
	for (let index = 1; index < ideas.length; index += 1) {
		const previous = ideas[index - 1];
		const current = ideas[index];
		if (previous === undefined || current === undefined) return false;
		if (previous.idea.rankScore < current.idea.rankScore) return false;
	}
	return true;
}

function isValidScore(value: number): boolean {
	return Number.isFinite(value) && value >= 0 && value <= 1;
}

function roundScore(value: number): number {
	return Math.round(value * 1000) / 1000;
}
