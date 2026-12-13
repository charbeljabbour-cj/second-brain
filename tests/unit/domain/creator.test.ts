import { describe, expect, test } from "bun:test";
import {
	classifyContentSourceStrength,
	evaluateContentCalendarStatusTransition,
	evaluateContentDraftGroundingPolicy,
	evaluateContentIdeaLifecycleTransition,
	evaluateContentIdeaReviewPolicy,
	evaluateContentMemoryReuse,
	evaluatePerformanceFeedbackSignal,
	evaluatePublishSnapshotCancellation,
	evaluatePublishSnapshotPostingGate,
	evaluatePublishingApprovalPolicy,
	evaluateResearchRadarMapping,
	normalizeContentIdeaTitle,
	scoreContentIdeaRanking,
} from "../../../packages/domain/src/entities/creator.ts";

describe("Creator domain", () => {
	test("scores Content Ideas with weighted ranking inputs", () => {
		const ranking = scoreContentIdeaRanking({
			sourceStrength: 0.9,
			novelty: 0.8,
			strategicRelevance: 0.7,
			seriesFit: 0.5,
			usefulness: 0.75,
		});

		expect(ranking.rankScore).toBe(0.764);
		expect(ranking.sourceStrengthBucket).toBe("strong");
	});

	test("classifies source strength buckets", () => {
		expect(classifyContentSourceStrength(0.9)).toBe("strong");
		expect(classifyContentSourceStrength(0.5)).toBe("moderate");
		expect(classifyContentSourceStrength(0.2)).toBe("weak");
	});

	test("requires owner review for private, conflicted, or weak grounding", () => {
		expect(
			evaluateContentIdeaReviewPolicy({
				privateSensitive: true,
				sourceStrength: 0.9,
				conflictedGroundingCount: 0,
				weakGroundingCount: 0,
			}).reviewRequired,
		).toBe(true);
		expect(
			evaluateContentIdeaReviewPolicy({
				privateSensitive: false,
				sourceStrength: 0.9,
				conflictedGroundingCount: 1,
				weakGroundingCount: 0,
			}).reviewRequired,
		).toBe(true);
		expect(
			evaluateContentIdeaReviewPolicy({
				privateSensitive: false,
				sourceStrength: 0.8,
				conflictedGroundingCount: 0,
				weakGroundingCount: 0,
			}).reviewRequired,
		).toBe(false);
	});

	test("normalizes title whitespace", () => {
		expect(normalizeContentIdeaTitle("  Build   with evidence  ")).toBe("Build with evidence");
	});

	test("validates Content Idea lifecycle transitions", () => {
		expect(
			evaluateContentIdeaLifecycleTransition({
				currentStatus: "generated",
				action: "saved",
			}),
		).toMatchObject({ allowed: true, nextStatus: "saved" });
		expect(
			evaluateContentIdeaLifecycleTransition({
				currentStatus: "generated",
				action: "merged",
				ideaId: "idea-1",
				targetIdeaId: "idea-1",
			}).allowed,
		).toBe(false);
		expect(
			evaluateContentIdeaLifecycleTransition({
				currentStatus: "merged",
				action: "saved",
			}).allowed,
		).toBe(false);
		expect(
			evaluateContentIdeaLifecycleTransition({
				currentStatus: "archived",
				action: "annotated",
			}).allowed,
		).toBe(false);
	});

	test("evaluates Content Draft grounding policy", () => {
		const strong = evaluateContentDraftGroundingPolicy({
			sourceStrength: 0.82,
			claimCount: 1,
			evidenceCount: 1,
			exampleCount: 1,
			ideaReviewRequired: false,
		});
		expect(strong).toMatchObject({ allowed: true, status: "draft", reviewRequired: false });

		const missingEvidence = evaluateContentDraftGroundingPolicy({
			sourceStrength: 0.5,
			claimCount: 1,
			evidenceCount: 0,
			exampleCount: 0,
			ideaReviewRequired: false,
		});
		expect(missingEvidence.status).toBe("needs_review");
		expect(missingEvidence.warnings).toContain(
			"No direct Evidence grounding is attached to this draft.",
		);

		const tooWeak = evaluateContentDraftGroundingPolicy({
			sourceStrength: 0.1,
			claimCount: 1,
			evidenceCount: 1,
			exampleCount: 0,
			ideaReviewRequired: true,
			ideaReviewReason: "Weak source.",
		});
		expect(tooWeak.allowed).toBe(false);
		expect(tooWeak.reason).toContain("too weak");
	});

	test("keeps Content Calendar planning separate from external publishing", () => {
		expect(
			evaluateContentCalendarStatusTransition({
				currentStatus: "selected",
				nextStatus: "scheduled",
				approvalState: "needs_review",
				plannedDate: new Date("2026-07-01T09:00:00Z"),
			}).allowed,
		).toBe(false);

		const scheduled = evaluateContentCalendarStatusTransition({
			currentStatus: "ready_for_review",
			nextStatus: "scheduled",
			approvalState: "publishing_approval_required",
			plannedDate: new Date("2026-07-01T09:00:00Z"),
		});
		expect(scheduled.allowed).toBe(true);
		expect(scheduled.requiresPublishingApproval).toBe(true);

		const publishingApproved = evaluateContentCalendarStatusTransition({
			currentStatus: "approved",
			nextStatus: "scheduled",
			approvalState: "publishing_approved",
			plannedDate: new Date("2026-07-01T09:00:00Z"),
		});
		expect(publishingApproved.allowed).toBe(true);
		expect(publishingApproved.requiresPublishingApproval).toBe(true);

		expect(
			evaluateContentCalendarStatusTransition({
				currentStatus: "scheduled",
				nextStatus: "published",
				approvalState: "publishing_approval_required",
				plannedDate: new Date("2026-07-01T09:00:00Z"),
			}).allowed,
		).toBe(false);
	});

	test("enforces Publishing Approval and external posting gates", () => {
		expect(
			evaluatePublishingApprovalPolicy({
				draftStatus: "approved",
				targetPlatform: "linkedin",
				latestDraftVersion: 2,
				finalText: "Final post",
				approverId: "owner",
				hasActiveSnapshot: false,
			}).allowed,
		).toBe(true);
		expect(
			evaluatePublishingApprovalPolicy({
				draftStatus: "ready_for_review",
				targetPlatform: "linkedin",
				latestDraftVersion: 1,
				finalText: "Final post",
				approverId: "owner",
				hasActiveSnapshot: false,
			}).allowed,
		).toBe(false);
		expect(
			evaluatePublishingApprovalPolicy({
				draftStatus: "approved",
				targetPlatform: "internal",
				latestDraftVersion: 1,
				finalText: "Internal memo",
				approverId: "owner",
				hasActiveSnapshot: false,
			}).allowed,
		).toBe(false);
		expect(
			evaluatePublishSnapshotPostingGate({
				status: "approved",
				targetPlatform: "linkedin",
				requestedPlatform: "linkedin",
			}).allowed,
		).toBe(true);
		expect(
			evaluatePublishSnapshotPostingGate({
				status: "cancelled",
				targetPlatform: "linkedin",
				requestedPlatform: "linkedin",
				cancelledAt: new Date("2026-07-01T10:00:00Z"),
			}).allowed,
		).toBe(false);
		expect(evaluatePublishSnapshotCancellation({ status: "approved" }).allowed).toBe(true);
		expect(
			evaluatePublishSnapshotCancellation({
				status: "cancelled",
				cancelledAt: new Date("2026-07-01T10:00:00Z"),
			}).allowed,
		).toBe(false);
	});

	test("scores Performance Feedback from metrics and qualitative notes", () => {
		const strong = evaluatePerformanceFeedbackSignal({
			impressions: 1000,
			saves: 40,
			comments: 20,
			replies: 10,
			clicks: 35,
			qualitativeNote: "Strong comments from target buyers.",
		});

		expect(strong.outcomeScore).toBeGreaterThan(0.6);
		expect(strong.signalStrength).toBe("strong");
		expect(strong.recommendationWeight).toBe(1);
		expect(strong.engagementRate).toBe(0.105);

		const sparse = evaluatePerformanceFeedbackSignal({});
		expect(sparse.outcomeScore).toBe(0.5);
		expect(sparse.warnings).toContain("No qualitative note was provided.");
	});

	test("classifies Research Radar mappings and content planning eligibility", () => {
		const strong = evaluateResearchRadarMapping({
			topicMatches: 2,
			claimMatches: 1,
			evidenceMatches: 1,
			openQuestionMatches: 0,
			bestSimilarity: 0.78,
		});
		expect(strong.mappingStatus).toBe("strong");
		expect(strong.contentPlanningEligible).toBe(true);

		const weak = evaluateResearchRadarMapping({
			topicMatches: 1,
			claimMatches: 0,
			evidenceMatches: 0,
			openQuestionMatches: 0,
			bestSimilarity: 0.26,
		});
		expect(weak.mappingStatus).toBe("weak");
		expect(weak.contentPlanningEligible).toBe(false);
		expect(weak.warnings[0]).toContain("stronger");

		const unmapped = evaluateResearchRadarMapping({
			topicMatches: 0,
			claimMatches: 0,
			evidenceMatches: 0,
			openQuestionMatches: 0,
			bestSimilarity: 0,
		});
		expect(unmapped.mappingStatus).toBe("unmapped");
		expect(unmapped.contentPlanningEligible).toBe(false);
		expect(unmapped.groundingSummary).toBe("No owned-knowledge grounding found.");
	});

	test("warns when Content Memory shows accidental repetition", () => {
		const check = evaluateContentMemoryReuse({
			subject: {
				sourceType: "content_idea",
				title: "Teach provenance as a product feature",
				summary: "Source provenance can be framed as a workflow advantage.",
				targetFormat: "linkedin_post",
				audience: "technical_builder",
				angleType: "teach",
				topicIds: ["topic-1"],
				claimIds: ["claim-1"],
				evidenceIds: ["evidence-1"],
			},
			candidates: [
				{
					memoryId: "memory-1",
					sourceType: "content_idea",
					sourceId: "idea-1",
					title: "Teach provenance as a product feature",
					summary: "Source provenance can be framed as a workflow advantage.",
					targetFormat: "linkedin_post",
					audience: "technical_builder",
					angleType: "teach",
					topicIds: ["topic-1"],
					claimIds: ["claim-1"],
					evidenceIds: ["evidence-1"],
					status: "saved",
				},
			],
		});

		expect(check.status).toBe("warn");
		expect(check.matches[0]?.kind).toBe("duplicate");
		expect(check.warnings[0]).toContain("too close");
		expect(check.suggestedAngles).toContain("compare");
	});

	test("treats marked continuations as intentional instead of accidental duplicates", () => {
		const check = evaluateContentMemoryReuse({
			subject: {
				sourceType: "content_idea",
				title: "Teach provenance as a product feature",
				summary: "Source provenance can be framed as a workflow advantage.",
				targetFormat: "linkedin_post",
				audience: "technical_builder",
				angleType: "teach",
				claimIds: ["claim-1"],
				evidenceIds: ["evidence-1"],
				intentionalContinuationOfMemoryId: "memory-1",
			},
			candidates: [
				{
					memoryId: "memory-1",
					sourceType: "content_draft",
					sourceId: "draft-1",
					title: "Teach provenance as a product feature",
					summary: "Source provenance can be framed as a workflow advantage.",
					targetFormat: "linkedin_post",
					audience: "technical_builder",
					angleType: "teach",
					claimIds: ["claim-1"],
					evidenceIds: ["evidence-1"],
					status: "approved",
				},
			],
		});

		expect(check.status).toBe("intentional_continuation");
		expect(check.warnings).toEqual([]);
		expect(check.matches[0]?.kind).toBe("intentional_continuation");
	});

	test("treats same-series reuse as intentional continuation", () => {
		const check = evaluateContentMemoryReuse({
			subject: {
				sourceType: "content_draft",
				title: "Teach provenance as a product feature part two",
				summary: "Source provenance can be framed as a workflow advantage.",
				targetFormat: "linkedin_post",
				audience: "technical_builder",
				angleType: "teach",
				claimIds: ["claim-1"],
				evidenceIds: ["evidence-1"],
				seriesId: "series-1",
			},
			candidates: [
				{
					memoryId: "memory-1",
					sourceType: "content_draft",
					sourceId: "draft-1",
					title: "Teach provenance as a product feature",
					summary: "Source provenance can be framed as a workflow advantage.",
					targetFormat: "linkedin_post",
					audience: "technical_builder",
					angleType: "teach",
					claimIds: ["claim-1"],
					evidenceIds: ["evidence-1"],
					seriesId: "series-1",
					status: "approved",
				},
			],
		});

		expect(check.status).toBe("intentional_continuation");
		expect(check.warnings).toEqual([]);
		expect(check.matches[0]?.reasons).toContain("same series");
	});

	test("allows reframing when grounding overlaps but angle changes", () => {
		const check = evaluateContentMemoryReuse({
			subject: {
				sourceType: "content_idea",
				title: "Turn provenance trade-offs into a checklist",
				summary: "A checklist can help teams decide when stricter review is warranted.",
				targetFormat: "x_thread",
				audience: "technical_leader",
				angleType: "checklist",
				claimIds: ["claim-1"],
				evidenceIds: ["evidence-1"],
			},
			candidates: [
				{
					memoryId: "memory-1",
					sourceType: "content_idea",
					sourceId: "idea-1",
					title: "Teach provenance as a product feature",
					summary: "Source provenance can be framed as a workflow advantage.",
					targetFormat: "linkedin_post",
					audience: "technical_builder",
					angleType: "teach",
					claimIds: ["claim-1"],
					evidenceIds: ["evidence-1"],
					status: "saved",
				},
			],
		});

		expect(check.status).toBe("clear");
		expect(check.matches[0]?.kind).toBe("related");
		expect(check.matches[0]?.sharedClaimIds).toEqual(["claim-1"]);
	});
});
