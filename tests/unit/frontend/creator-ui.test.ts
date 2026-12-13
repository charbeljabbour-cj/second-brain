import { describe, expect, test } from "bun:test";
import {
	contentIdeaAudienceFilters,
	contentIdeaFormatFilters,
	contentIdeaStatusFilters,
	formatContentCalendarDate,
	formatPerformanceScore,
	formatScore,
	getContentCalendarApprovalClass,
	getContentCalendarApprovalLabel,
	getContentCalendarStatusClass,
	getContentCalendarStatusLabel,
	getContentDraftPlatformLabel,
	getContentDraftStatusClass,
	getContentDraftStatusLabel,
	getContentIdeaAngleLabel,
	getContentIdeaEventLabel,
	getContentIdeaFormatLabel,
	getContentIdeaStatusClass,
	getContentIdeaStatusLabel,
	getContentSeriesStatusClass,
	getContentSeriesStatusLabel,
	getGroundingTypeLabel,
	getPerformanceFeedbackSignalClass,
	getPerformanceFeedbackSourceLabel,
	getPerformanceFeedbackTargetLabel,
	getPublishingJobStatusClass,
	getPublishingJobStatusLabel,
	getPublishingPlatformConnectionClass,
	getPublishingPlatformConnectionLabel,
	getResearchRadarConversionActionLabel,
	getResearchRadarConversionLabel,
	getResearchRadarDomainLabel,
	getResearchRadarMappingClass,
	getResearchRadarMappingLabel,
	getResearchRadarSourceLabel,
	getResearchRadarStatusClass,
	getResearchRadarStatusLabel,
	getSourceStrengthClass,
	isContentCalendarApprovalState,
	isContentCalendarStatus,
	isContentSeriesStatus,
	isResearchRadarDomain,
	minNoveltyForFilter,
	orderContentSeriesItems,
	parseContentSeriesPlatformMixInput,
	readContentCalendarAssignment,
	readContentMemoryReuseCheck,
	readContentSeriesAssignment,
	readPerformanceFeedbackSignal,
	readPublishingApproval,
} from "../../../services/frontend/src/routes/creator-ui.ts";

describe("Creator UI helpers", () => {
	test("exposes stable inbox filters", () => {
		expect(contentIdeaStatusFilters.map((filter) => filter.value)).toEqual([
			"all",
			"generated",
			"saved",
			"rejected",
			"merged",
			"archived",
		]);
		expect(contentIdeaFormatFilters.some((filter) => filter.value === "x_thread")).toBe(true);
		expect(contentIdeaAudienceFilters.some((filter) => filter.value === "technical_leader")).toBe(
			true,
		);
	});

	test("formats Creator labels and classes", () => {
		expect(getContentIdeaStatusLabel("generated")).toBe("Generated");
		expect(getContentIdeaEventLabel("regenerated")).toBe("Regenerated");
		expect(getContentIdeaFormatLabel("slide_by_slide_outline")).toBe("Slides");
		expect(getContentIdeaAngleLabel("trend_response")).toBe("Trend Response");
		expect(getContentDraftStatusLabel("needs_review")).toBe("Needs Review");
		expect(getContentDraftPlatformLabel("linkedin")).toBe("LinkedIn");
		expect(getContentDraftPlatformLabel("internal")).toBe("Internal");
		expect(getContentSeriesStatusLabel("planned")).toBe("Planned");
		expect(getContentCalendarStatusLabel("scheduled")).toBe("Scheduled");
		expect(getContentCalendarApprovalLabel("publishing_approval_required")).toBe(
			"Publishing Approval Required",
		);
		expect(getContentCalendarApprovalLabel("publishing_approved")).toBe("Publishing Approved");
		expect(getPerformanceFeedbackSourceLabel("csv_import")).toBe("CSV");
		expect(getPerformanceFeedbackSourceLabel("platform_import")).toBe("Platform");
		expect(getPerformanceFeedbackTargetLabel("publish_snapshot")).toBe("Snapshot");
		expect(getPerformanceFeedbackTargetLabel("content_draft")).toBe("Draft");
		expect(getPublishingPlatformConnectionLabel("connected")).toBe("Connected");
		expect(getPublishingPlatformConnectionLabel("missing_credentials")).toBe("Missing Credentials");
		expect(getPublishingJobStatusLabel("retrying")).toBe("Retrying");
		expect(getPublishingJobStatusLabel("posted")).toBe("Posted");
		expect(getResearchRadarSourceLabel("feed_import")).toBe("Feed");
		expect(getResearchRadarStatusLabel("saved")).toBe("Saved");
		expect(getResearchRadarDomainLabel("software_development")).toBe("Software Dev");
		expect(getResearchRadarMappingLabel("unmapped")).toBe("Unmapped");
		expect(getResearchRadarConversionLabel("topic")).toBe("Topic");
		expect(getResearchRadarConversionActionLabel("learning_task")).toBe("Task");
		expect(getResearchRadarConversionActionLabel("gap_queue")).toBe("Gap Queue");
		expect(getGroundingTypeLabel("open_question")).toBe("Open Question");
		expect(getContentIdeaStatusClass("saved")).toContain("emerald");
		expect(getContentDraftStatusClass("approved")).toContain("emerald");
		expect(getContentSeriesStatusClass("paused")).toContain("amber");
		expect(getContentCalendarStatusClass("ready_for_review")).toContain("amber");
		expect(getContentCalendarApprovalClass("publishing_approved")).toContain("emerald");
		expect(getContentCalendarApprovalClass("blocked")).toContain("red");
		expect(getPerformanceFeedbackSignalClass("strong")).toContain("emerald");
		expect(getPublishingPlatformConnectionClass("connected")).toContain("emerald");
		expect(getPublishingPlatformConnectionClass("auth_failed")).toContain("red");
		expect(getPublishingJobStatusClass("scheduled")).toContain("sky");
		expect(getPublishingJobStatusClass("failed")).toContain("red");
		expect(getResearchRadarStatusClass("new")).toContain("sky");
		expect(getResearchRadarMappingClass("weak")).toContain("amber");
		expect(getResearchRadarMappingClass("unmapped")).toContain("red");
		expect(getSourceStrengthClass("weak")).toContain("red");
	});

	test("formats scores and novelty thresholds defensively", () => {
		expect(formatScore(0.926)).toBe("93");
		expect(formatPerformanceScore(0.926)).toBe("93%");
		expect(formatScore(1.5)).toBe("100");
		expect(formatScore(Number.NaN)).toBe("0");
		expect(minNoveltyForFilter("fresh")).toBe(0.65);
		expect(minNoveltyForFilter("all")).toBeUndefined();
	});

	test("normalizes Content Series create/edit helper inputs", () => {
		expect(parseContentSeriesPlatformMixInput("linkedin_post, x_thread, linkedin_post")).toEqual([
			"linkedin_post",
			"x_thread",
		]);
		expect(isContentSeriesStatus("active")).toBe(true);
		expect(isContentSeriesStatus("unknown")).toBe(false);
		expect(isContentCalendarStatus("scheduled")).toBe(true);
		expect(isContentCalendarStatus("posting")).toBe(false);
		expect(isContentCalendarApprovalState("internally_approved")).toBe(true);
		expect(isContentCalendarApprovalState("publishing_approved")).toBe(true);
		expect(isResearchRadarDomain("cybersecurity")).toBe(true);
		expect(isResearchRadarDomain("finance")).toBe(false);
		expect(formatContentCalendarDate("bad-date")).toBe("Unscheduled");
	});

	test("orders Content Series items for planned sequence review", () => {
		const ordered = orderContentSeriesItems([
			{ id: "item-c", position: 3 },
			{ id: "item-a", position: 1 },
			{ id: "item-b", position: 2 },
		]);

		expect(ordered.map((item) => item.id)).toEqual(["item-a", "item-b", "item-c"]);
	});

	test("reads Content Memory reuse warning metadata defensively", () => {
		const parsed = readContentMemoryReuseCheck({
			contentMemoryReuse: {
				status: "warn",
				highestSimilarity: 0.82,
				warnings: ["This is too close to a prior draft."],
				suggestedAngles: ["compare", "story"],
				matches: [
					{
						memoryId: "memory-1",
						sourceType: "content_draft",
						sourceId: "draft-1",
						title: "Prior draft",
						status: "approved",
						similarityScore: 0.82,
						kind: "duplicate",
						reasons: ["similar framing", "reused evidence"],
						sharedClaimIds: ["claim-1"],
						sharedEvidenceIds: ["evidence-1"],
					},
				],
			},
		});

		expect(parsed?.status).toBe("warn");
		expect(parsed?.matches[0]?.memoryId).toBe("memory-1");
		expect(parsed?.suggestedAngles).toEqual(["compare", "story"]);
		expect(readContentMemoryReuseCheck({ contentMemoryReuse: { status: "invalid" } })).toBeNull();
		expect(readContentMemoryReuseCheck(null)).toBeNull();
	});

	test("reads Content Series assignment metadata defensively", () => {
		const parsed = readContentSeriesAssignment({
			contentSeries: {
				seriesId: "series-1",
				title: "Provenance arc",
				itemType: "content_draft",
				position: 2,
				plannedAngle: "teach",
			},
		});

		expect(parsed).toEqual({
			seriesId: "series-1",
			title: "Provenance arc",
			itemType: "content_draft",
			position: 2,
			plannedAngle: "teach",
		});
		expect(readContentSeriesAssignment({ contentSeries: { title: "Missing id" } })).toBeNull();
		expect(readContentSeriesAssignment(null)).toBeNull();
	});

	test("reads Content Calendar assignment metadata defensively", () => {
		const parsed = readContentCalendarAssignment({
			contentCalendar: {
				calendarItemId: "calendar-1",
				plannedDate: "2026-07-01T09:00:00.000Z",
				targetPlatform: "linkedin",
				status: "scheduled",
				approvalState: "publishing_approval_required",
				planningOnly: true,
			},
		});

		expect(parsed).toMatchObject({
			calendarItemId: "calendar-1",
			targetPlatform: "linkedin",
			status: "scheduled",
			approvalState: "publishing_approval_required",
			planningOnly: true,
		});
		expect(readContentCalendarAssignment({ contentCalendar: { status: "scheduled" } })).toBeNull();
		expect(readContentCalendarAssignment(null)).toBeNull();
	});

	test("reads Publishing Approval metadata defensively", () => {
		const parsed = readPublishingApproval({
			publishingApproval: {
				latestSnapshotId: "snapshot-1",
				targetPlatform: "linkedin",
				status: "approved",
				sourceDraftVersion: 3,
				approvedAt: "2026-07-03T09:00:00.000Z",
				approvedBy: "owner-1",
				staleAfterDraftEdit: true,
			},
		});

		expect(parsed).toMatchObject({
			latestSnapshotId: "snapshot-1",
			targetPlatform: "linkedin",
			status: "approved",
			sourceDraftVersion: 3,
			staleAfterDraftEdit: true,
		});
		expect(
			readPublishingApproval({
				publishingApproval: {
					latestSnapshotId: "snapshot-1",
					targetPlatform: "linkedin",
					status: "cancelled",
					sourceDraftVersion: 3,
					approvedAt: "2026-07-03T09:00:00.000Z",
					approvedBy: "owner-1",
					cancelledAt: "2026-07-04T09:00:00.000Z",
					cancellationReason: "Source changed.",
				},
			})?.cancellationReason,
		).toBe("Source changed.");
		expect(readPublishingApproval({ publishingApproval: { status: "approved" } })).toBeNull();
		expect(readPublishingApproval(null)).toBeNull();
	});

	test("reads Performance Feedback signal metadata defensively", () => {
		expect(
			readPerformanceFeedbackSignal({
				signalStrength: "strong",
				recommendationWeight: 1,
				warnings: ["Keep this angle."],
			}),
		).toEqual({
			signalStrength: "strong",
			recommendationWeight: 1,
			warnings: ["Keep this angle."],
		});
		expect(readPerformanceFeedbackSignal({ signalStrength: "invalid" })).toBeNull();
		expect(readPerformanceFeedbackSignal(null)).toBeNull();
	});
});
