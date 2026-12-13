import { describe, expect, mock, test } from "bun:test";
import type {
	NewPublishingJob,
	NewPublishingJobEventInput,
	PublishSnapshot,
	PublishingAuditEvent,
	PublishingJob,
	PublishingJobEvent,
	PublishingJobUpdate,
	ResearchRadarProfile,
	ResearchRadarRun,
	ResearchRadarSchedule,
} from "@my-second-brain/app";
import {
	ContentDraftPlatform,
	LINKEDIN_PUBLISHING_CAPABILITIES,
	PublishingAdapterErrorKind,
	PublishingPlatformConnectionStatus,
	buildPublishSnapshotPlatformPreview,
	validatePublishSnapshotForPlatform,
} from "@my-second-brain/domain";
import { err, ok } from "@my-second-brain/shared";
import { inngest } from "../inngest.ts";
import { appRouter } from "../routers/app.ts";
import type { Dependencies, TRPCContext } from "../trpc/context.ts";
import { createCallerFactory } from "../trpc/trpc.ts";

const now = new Date("2026-06-23T00:00:00Z");
const sourceProfileId = "550e8400-e29b-41d4-a716-446655440000";
const topicId = "150e8400-e29b-41d4-a716-446655440000";
const topicPageId = "250e8400-e29b-41d4-a716-446655440000";
const claimId = "650e8400-e29b-41d4-a716-446655440000";
const evidenceId = "750e8400-e29b-41d4-a716-446655440000";
const ideaId = "850e8400-e29b-41d4-a716-446655440000";
const targetIdeaId = "850e8400-e29b-41d4-a716-446655440001";
const openQuestionId = "950e8400-e29b-41d4-a716-446655440000";
const gapQueueId = "b50e8400-e29b-41d4-a716-446655440000";

type NewDraftInput = Parameters<Dependencies["creatorRepo"]["createDraft"]>[0];
type NewMemoryInput = Parameters<Dependencies["creatorRepo"]["upsertContentMemoryItem"]>[0];
type NewSeriesInput = Parameters<Dependencies["creatorRepo"]["createContentSeries"]>[0];
type NewSeriesItemInput = Parameters<Dependencies["creatorRepo"]["upsertContentSeriesItem"]>[1];
type NewCalendarInput = Parameters<Dependencies["creatorRepo"]["upsertContentCalendarItem"]>[0];
type NewPublishSnapshotInput = Parameters<Dependencies["creatorRepo"]["createPublishSnapshot"]>[0];
type NewPublishingAuditEventInput = Parameters<
	Dependencies["creatorRepo"]["createPublishSnapshot"]
>[1][number];
type PublishSnapshotCancellationInput = Parameters<
	Dependencies["creatorRepo"]["cancelPublishSnapshot"]
>[1];
type NewPublishingPlatformAccountInput = Parameters<
	Dependencies["creatorRepo"]["upsertPublishingPlatformAccount"]
>[0];
type NewFeedbackInput = Parameters<Dependencies["creatorRepo"]["createPerformanceFeedback"]>[0];
type NewRadarInput = Parameters<Dependencies["creatorRepo"]["createResearchRadarItem"]>[0];
type NewRadarTaskInput = Parameters<Dependencies["creatorRepo"]["createResearchRadarTask"]>[0];
type NewTopicInput = Parameters<Dependencies["synthesisRepo"]["upsertTopic"]>[0];
type NewDocumentInput = Parameters<Dependencies["documentRepo"]["create"]>[0];
type NewSourceProfileInput = Parameters<Dependencies["sourceProfileRepo"]["upsertForDocument"]>[0];
type NewGapQueueInput = Parameters<
	Dependencies["gapQueueRepo"]["upsertManyForSourceProfile"]
>[1][number];
type NewGapQueueEventInput = Parameters<Dependencies["gapQueueRepo"]["createEvent"]>[0];

describe("Creator router", () => {
	test("applies pagination defaults when Content Idea input is omitted or empty", async () => {
		for (const input of [undefined, {}]) {
			const { caller, creatorRepo } = createCaller();
			await caller.creator.ideas(input);
			expect(creatorRepo.findIdeas).toHaveBeenCalledWith({ limit: 50, offset: 0 }, {});
		}
	});

	test("rejects invalid pagination rather than replacing it with defaults", async () => {
		const { caller, creatorRepo } = createCaller();
		await expect(caller.creator.ideas({ limit: 0 })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		expect(creatorRepo.findIdeas).not.toHaveBeenCalled();
	});

	test("lists Content Ideas with inbox filters", async () => {
		const { caller, creatorRepo } = createCaller();
		const result = await caller.creator.ideas({
			limit: 20,
			offset: 0,
			targetFormat: "linkedin_post",
			sourceStrength: "strong",
		});

		expect(result.items).toHaveLength(1);
		const firstIdea = result.items[0];
		expect(firstIdea).toBeDefined();
		if (firstIdea === undefined) return;
		expect(firstIdea.idea.rankScore).toBe(0.82);
		expect(creatorRepo.findIdeas).toHaveBeenCalledWith(
			{ limit: 20, offset: 0 },
			{ targetFormat: "linkedin_post", sourceStrength: "strong" },
		);
	});

	test("generates grounded Content Ideas for a Topic Page", async () => {
		const { caller, aiUsageRepo } = createCaller();
		const result = await caller.creator.generateForTopicPage({
			topicPageId,
			maxIdeas: 1,
		});

		expect(result.status).toBe("created");
		expect(result.ideasCreated).toBe(1);
		const firstIdea = result.ideas[0];
		expect(firstIdea).toBeDefined();
		if (firstIdea === undefined) return;
		expect(firstIdea.groundings.map((grounding) => grounding.groundingType)).toContain("evidence");
		expect(aiUsageRepo.create).toHaveBeenCalledTimes(1);
	});

	test("saves Content Ideas and materializes Content Memory", async () => {
		const { caller, creatorRepo } = createCaller();
		const result = await caller.creator.saveIdea({ ideaId, note: "Use this." });

		expect(result.idea.idea.status).toBe("saved");
		expect(result.event.eventType).toBe("saved");
		expect(result.memoryItem?.sourceType).toBe("content_idea");
		expect(creatorRepo.upsertContentMemoryItem).toHaveBeenCalledTimes(1);
	});

	test("annotates and merges Content Ideas through lifecycle mutations", async () => {
		const { caller, creatorRepo } = createCaller();
		const annotated = await caller.creator.annotateIdea({ ideaId, note: "Needs a sharper hook." });
		expect(annotated.idea.idea.annotation).toBe("Needs a sharper hook.");

		const merged = await caller.creator.mergeIdeas({
			sourceIdeaId: ideaId,
			targetIdeaId,
			note: "Same idea.",
		});
		expect(merged.idea.idea.status).toBe("merged");
		expect(merged.idea.idea.mergedIntoIdeaId).toBe(targetIdeaId);
		expect(creatorRepo.createIdeaEvent).toHaveBeenCalledTimes(2);
	});

	test("regenerates from the original Topic Page grounding", async () => {
		const { caller, creatorRepo } = createCaller();
		const result = await caller.creator.regenerateIdea({ ideaId, maxIdeas: 1 });

		expect(result.regeneration.ideasCreated).toBe(1);
		expect(result.event.eventType).toBe("regenerated");
		expect(creatorRepo.createIdeaEvent).toHaveBeenCalled();
	});

	test("generates grounded social Content Drafts", async () => {
		const { caller, creatorRepo } = createCaller();
		await caller.creator.saveIdea({ ideaId });

		const result = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "x_thread",
		});

		expect(result.draft.draft.targetFormat).toBe("x_thread");
		expect(result.draft.draft.targetPlatform).toBe("x");
		expect(result.draft.draft.body).toContain("\n\n");
		expect(result.draft.groundings.map((grounding) => grounding.groundingType)).toContain(
			"content_idea",
		);
		expect(result.memoryItem.sourceType).toBe("content_draft");
		expect(creatorRepo.createDraft).toHaveBeenCalledTimes(1);
	});

	test("generates internal structured Content Drafts", async () => {
		const { caller } = createCaller();
		await caller.creator.saveIdea({ ideaId });

		const result = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "slide_by_slide_outline",
		});

		expect(result.draft.draft.targetFormat).toBe("slide_by_slide_outline");
		expect(result.draft.draft.targetPlatform).toBe("internal");
		expect(result.draft.draft.body).toContain("## Source-backed section");
		expect(result.draft.draft.warnings).toContain(
			'Section "Speculative application" lacks enough source grounding.',
		);
	});

	test("checks Content Memory reuse and marks intentional continuations", async () => {
		const { caller } = createCaller();
		const saved = await caller.creator.saveIdea({ ideaId });
		const priorMemoryId = saved.memoryItem?.id;
		expect(priorMemoryId).toBeDefined();

		const ideaCheck = await caller.creator.checkIdeaReuse({ ideaId });
		expect(ideaCheck.status).toBe("clear");

		const firstDraft = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "linkedin_post",
		});
		const secondDraft = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "linkedin_post",
		});
		expect(secondDraft.draft.draft.warnings.some((warning) => warning.includes("too close"))).toBe(
			true,
		);

		const draftCheck = await caller.creator.checkDraftReuse({
			draftId: secondDraft.draft.draft.id,
		});
		expect(draftCheck.status).toBe("warn");
		expect(draftCheck.matches[0]?.sharedEvidenceIds).toContain(evidenceId);

		const priorDraftMemory = firstDraft.memoryItem;
		const continuationCheck = await caller.creator.checkDraftReuse({
			draftId: secondDraft.draft.draft.id,
			intentionalContinuationOfMemoryId: priorDraftMemory.id,
		});
		expect(continuationCheck.status).toBe("intentional_continuation");

		const marked = await caller.creator.markIdeaContinuation({
			ideaId,
			memoryId: priorMemoryId ?? "",
			note: "Series continuation.",
		});
		expect(marked.event.eventType).toBe("annotated");
	});

	test("creates, edits, orders, and reads Content Series through the router", async () => {
		const { caller, creatorRepo } = createCaller();
		await caller.creator.saveIdea({ ideaId });
		const created = await caller.creator.createSeries({
			title: "Provenance arc",
			thesis: "Provenance should shape generated knowledge workflows.",
			arc: "Start with a saved idea, publish a draft, and continue the arc.",
			audience: "technical_builder",
			platformMix: ["linkedin_post", "x_thread"],
		});
		expect(created.series.series.title).toBe("Provenance arc");

		const edited = await caller.creator.updateSeries({
			seriesId: created.series.series.id,
			title: "Reviewable provenance arc",
			thesis: "Provenance makes generated knowledge reviewable.",
			arc: "Teach the principle, show the draft, and continue with examples.",
			audience: "technical_builder",
			platformMix: ["linkedin_post", "internal_training_outline"],
			status: "active",
		});
		expect(edited.series.series.title).toBe("Reviewable provenance arc");

		const withIdea = await caller.creator.assignSeriesItem({
			seriesId: created.series.series.id,
			itemType: "content_idea",
			itemId: ideaId,
			position: 1,
			plannedAngle: "teach",
		});
		expect(withIdea.series.items.map((item) => item.itemType)).toEqual(["content_idea"]);
		expect(withIdea.summary.upcomingClaimIds).toEqual([claimId]);

		const draft = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "linkedin_post",
		});
		const withDraft = await caller.creator.assignSeriesItem({
			seriesId: created.series.series.id,
			itemType: "content_draft",
			itemId: draft.draft.draft.id,
			position: 2,
			plannedAngle: "teach",
		});
		expect(withDraft.series.items.map((item) => `${item.position}:${item.itemType}`)).toEqual([
			"1:content_idea",
			"2:content_draft",
		]);
		expect(withDraft.summary.coveredClaimIds).toEqual([claimId]);

		const detail = await caller.creator.seriesById({ seriesId: created.series.series.id });
		expect(detail.series.items).toHaveLength(2);
		const list = await caller.creator.series({ limit: 10, offset: 0 });
		expect(list.total).toBe(1);
		expect(creatorRepo.createContentSeries).toHaveBeenCalledTimes(1);
		expect(creatorRepo.upsertContentSeriesItem).toHaveBeenCalledTimes(2);
	});

	test("plans, updates, and lists Content Calendar items through the router", async () => {
		const { caller, creatorRepo } = createCaller();
		await caller.creator.saveIdea({ ideaId });
		const plannedIdea = await caller.creator.planCalendarItem({
			itemType: "content_idea",
			itemId: ideaId,
			plannedDate: new Date("2026-07-01T09:00:00Z"),
			targetPlatform: "linkedin",
			status: "selected",
			approvalState: "not_reviewed",
		});
		expect(plannedIdea.item.targetPlatform).toBe("linkedin");
		expect(plannedIdea.sourceClaimIds).toEqual([claimId]);

		const draft = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "linkedin_post",
		});
		const plannedDraft = await caller.creator.planCalendarItem({
			itemType: "content_draft",
			itemId: draft.draft.draft.id,
			plannedDate: new Date("2026-07-03T09:00:00Z"),
			targetPlatform: "linkedin",
			status: "ready_for_review",
			approvalState: "needs_review",
		});
		const updated = await caller.creator.updateCalendarItem({
			calendarItemId: plannedDraft.item.id,
			status: "scheduled",
			approvalState: "publishing_approval_required",
		});
		expect(updated.item.status).toBe("scheduled");

		const calendar = await caller.creator.calendar({
			plannedFrom: new Date("2026-07-01T00:00:00Z"),
			plannedTo: new Date("2026-07-31T23:59:59Z"),
		});
		expect(calendar.items.items).toHaveLength(2);
		expect(calendar.reuse.repeatedClaimIds).toEqual([claimId]);
		expect(calendar.reuse.repeatedEvidenceIds).toEqual([evidenceId]);
		expect(creatorRepo.upsertContentCalendarItem).toHaveBeenCalledTimes(2);
		expect(creatorRepo.updateContentCalendarItem).toHaveBeenCalledTimes(1);
	});

	test("approves publish snapshots and gates external posting through the router", async () => {
		const { caller, creatorRepo } = createCaller();
		await caller.creator.saveIdea({ ideaId });
		const draft = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "linkedin_post",
		});
		const approvedDraft = await caller.creator.editDraft({
			draftId: draft.draft.draft.id,
			status: "approved",
			changeSummary: "Internal approval.",
			actorId: "owner-1",
		});
		const planned = await caller.creator.planCalendarItem({
			itemType: "content_draft",
			itemId: approvedDraft.draft.draft.id,
			plannedDate: new Date("2026-07-03T09:00:00Z"),
			targetPlatform: "linkedin",
			status: "ready_for_review",
			approvalState: "publishing_approval_required",
		});

		const approval = await caller.creator.approveDraftForPublishing({
			draftId: approvedDraft.draft.draft.id,
			targetPlatform: "linkedin",
			approverId: "owner-1",
			approvalNote: "Ready for external posting.",
			mediaRefs: ["asset-1"],
		});
		expect(approval.snapshot.sourceDraftVersion).toBe(2);
		expect(approval.snapshot.finalText).toBe(approvedDraft.version.body);
		expect(approval.snapshot.mediaRefs).toEqual(["asset-1"]);
		expect(approval.auditEvents.map((event) => event.eventType)).toEqual([
			"snapshot_created",
			"approval_granted",
		]);
		expect(approval.calendarItem?.id).toBe(planned.item.id);
		expect(approval.calendarItem?.approvalState).toBe("publishing_approved");

		const snapshots = await caller.creator.publishSnapshots({
			contentDraftId: approvedDraft.draft.draft.id,
			status: "approved",
		});
		expect(snapshots.total).toBe(1);
		expect(snapshots.items[0]?.id).toBe(approval.snapshot.id);
		const detail = await caller.creator.publishSnapshot({ snapshotId: approval.snapshot.id });
		expect(detail.auditEvents).toHaveLength(2);
		const gate = await caller.creator.externalPostingGate({
			snapshotId: approval.snapshot.id,
			targetPlatform: "linkedin",
		});
		expect(gate.id).toBe(approval.snapshot.id);

		const refreshedAccount = await caller.creator.refreshPublishingPlatformAccount({
			platform: "linkedin",
		});
		expect(refreshedAccount.connectionStatus).toBe("connected");
		expect(refreshedAccount.credentialSource).toBe("deployment_secret");
		expect(JSON.stringify(refreshedAccount.metadata)).not.toContain("token");

		const accounts = await caller.creator.publishingPlatformAccounts({ platform: "linkedin" });
		expect(accounts.items).toHaveLength(1);
		expect(accounts.items[0]?.accountKey).toBe("owner-linkedin");

		const validation = await caller.creator.validatePublishSnapshotForPlatform({
			snapshotId: approval.snapshot.id,
			targetPlatform: "linkedin",
		});
		expect(validation.account?.connectionStatus).toBe("connected");
		expect(validation.validation.textLength).toBe(approval.snapshot.finalText.length);
		expect(validation.validation.issues[0]?.code).toBe("unsupported_media_type");
		expect(validation.validation.issues[0]?.action).toContain("media refs");

		const preview = await caller.creator.previewPublishSnapshotForPlatform({
			snapshotId: approval.snapshot.id,
			targetPlatform: "linkedin",
		});
		expect(preview.preview.displayName).toBe("LinkedIn");
		expect(preview.preview.text).toBe(approval.snapshot.finalText);
		expect(JSON.stringify(preview.preview.payload)).not.toContain("LINKEDIN_ACCESS_TOKEN");

		const cancelled = await caller.creator.cancelPublishSnapshot({
			snapshotId: approval.snapshot.id,
			actorId: "owner-2",
			reason: "Source changed.",
		});
		expect(cancelled.snapshot.status).toBe("cancelled");
		expect(cancelled.calendarItem?.approvalState).toBe("publishing_approval_required");
		expect(cancelled.auditEvents[0]?.previousStatus).toBe("approved");
		expect(creatorRepo.createPublishSnapshot).toHaveBeenCalledTimes(1);
		expect(creatorRepo.cancelPublishSnapshot).toHaveBeenCalledTimes(1);
		await expect(
			caller.creator.externalPostingGate({
				snapshotId: approval.snapshot.id,
				targetPlatform: "linkedin",
			}),
		).rejects.toThrow("approved publish snapshot");
	});

	test("schedules, reschedules, and cancels publishing jobs through the router", async () => {
		const { caller } = createCaller();
		await caller.creator.saveIdea({ ideaId });
		const draft = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "linkedin_post",
		});
		const approvedDraft = await caller.creator.editDraft({
			draftId: draft.draft.draft.id,
			status: "approved",
			changeSummary: "Internal approval.",
			actorId: "owner-1",
		});
		const approval = await caller.creator.approveDraftForPublishing({
			draftId: approvedDraft.draft.draft.id,
			targetPlatform: "linkedin",
			approverId: "owner-1",
			approvalNote: "Ready for scheduled posting.",
		});

		const scheduled = await caller.creator.schedulePublishSnapshot({
			snapshotId: approval.snapshot.id,
			scheduledFor: new Date("2035-07-03T09:00:00Z"),
			actorId: "owner-1",
		});
		expect(scheduled.job.status).toBe("scheduled");
		expect(scheduled.events[0]?.eventType).toBe("scheduled");

		const jobs = await caller.creator.publishingJobs({
			publishSnapshotId: approval.snapshot.id,
		});
		expect(jobs.total).toBe(1);
		expect(jobs.items[0]?.id).toBe(scheduled.job.id);

		const rescheduled = await caller.creator.reschedulePublishingJob({
			jobId: scheduled.job.id,
			scheduledFor: new Date("2035-07-04T09:00:00Z"),
			actorId: "owner-1",
			note: "Move to the next morning.",
		});
		expect(rescheduled.job.scheduledFor.toISOString()).toBe("2035-07-04T09:00:00.000Z");
		expect(rescheduled.events[0]?.eventType).toBe("rescheduled");

		const cancelled = await caller.creator.cancelPublishingJob({
			jobId: scheduled.job.id,
			actorId: "owner-1",
			reason: "Manual hold.",
		});
		expect(cancelled.job.status).toBe("cancelled");
		expect(cancelled.job.cancelledBy).toBe("owner-1");
		expect(cancelled.events[0]?.eventType).toBe("cancelled");
	});

	test("imports publishing metrics through the router", async () => {
		const { caller, creatorRepo } = createCaller();
		await caller.creator.saveIdea({ ideaId });
		const draft = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "linkedin_post",
		});
		const approvedDraft = await caller.creator.editDraft({
			draftId: draft.draft.draft.id,
			status: "approved",
			changeSummary: "Internal approval.",
			actorId: "owner-1",
		});
		const approval = await caller.creator.approveDraftForPublishing({
			draftId: approvedDraft.draft.draft.id,
			targetPlatform: "linkedin",
			approverId: "owner-1",
			approvalNote: "Ready for metrics import.",
		});
		const scheduled = await caller.creator.schedulePublishSnapshot({
			snapshotId: approval.snapshot.id,
			scheduledFor: new Date("2035-07-03T09:00:00Z"),
			actorId: "owner-1",
		});
		await creatorRepo.updatePublishingJob(scheduled.job.id, {
			status: "posted",
			postedAt: now,
			platformPostId: `post-${approval.snapshot.id}`,
			platformUrl: `https://linkedin.example/posts/${approval.snapshot.id}`,
		});

		const imported = await caller.creator.importPublishingMetrics({
			publishingJobId: scheduled.job.id,
			now,
		});

		expect(imported.imported).toBe(1);
		expect(imported.results[0]?.feedback?.targetType).toBe("publish_snapshot");
		expect(imported.results[0]?.feedback?.publishSnapshotId).toBe(approval.snapshot.id);
		expect(imported.results[0]?.feedback?.impressions).toBe(1200);

		const list = await caller.creator.performanceFeedback({
			publishSnapshotId: approval.snapshot.id,
		});
		expect(list.items).toHaveLength(1);
		expect(list.items[0]?.contentDraftId).toBe(approval.snapshot.contentDraftId);

		const summary = await caller.creator.performanceFeedbackSummary({
			publishSnapshotId: approval.snapshot.id,
		});
		expect(summary.byPlatform[0]?.key).toBe("linkedin");
		expect(summary.byPlatform[0]?.totalClicks).toBe(41);
	});

	test("surfaces publishing adapter failure kinds through platform validation", async () => {
		const { caller } = createCaller({ publishingConnectionError: true });
		await caller.creator.saveIdea({ ideaId });
		const draft = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "linkedin_post",
		});
		const approvedDraft = await caller.creator.editDraft({
			draftId: draft.draft.draft.id,
			status: "approved",
			changeSummary: "Internal approval.",
			actorId: "owner-1",
		});
		const approval = await caller.creator.approveDraftForPublishing({
			draftId: approvedDraft.draft.draft.id,
			targetPlatform: "linkedin",
			approverId: "owner-1",
			mediaRefs: ["image:asset-1"],
		});

		await expect(
			caller.creator.validatePublishSnapshotForPlatform({
				snapshotId: approval.snapshot.id,
				targetPlatform: "linkedin",
			}),
		).rejects.toThrow("auth_failed");
	});

	test("captures and summarizes Performance Feedback through the router", async () => {
		const { caller, creatorRepo } = createCaller();
		await caller.creator.saveIdea({ ideaId });
		const draft = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "linkedin_post",
		});

		const feedback = await caller.creator.addPerformanceFeedback({
			targetType: "content_draft",
			targetId: draft.draft.draft.id,
			impressions: 1000,
			saves: 40,
			comments: 20,
			replies: 10,
			clicks: 35,
			platformUrl: "https://www.linkedin.com/feed/update/urn:li:activity:1",
			qualitativeNote: "Strong practical response.",
		});
		expect(feedback.contentDraftId).toBe(draft.draft.draft.id);
		expect(feedback.topicIds).toContain(topicId);
		expect(feedback.outcomeScore).toBeGreaterThan(0.6);

		const csv = [
			"targetType,targetId,topicIds,angleType,platform,format,impressions,saves,comments,qualitativeNote,outcomeScore",
			`topic,${topicId},${topicId},teach,linkedin,linkedin_post,500,5,1,"Weak save rate.",0.25`,
		].join("\n");
		const imported = await caller.creator.importPerformanceFeedbackCsv({ csvText: csv });
		expect(imported.importedCount).toBe(1);
		expect(imported.imported[0]?.source).toBe("csv_import");

		const list = await caller.creator.performanceFeedback({ topicId });
		expect(list.total).toBe(2);
		const summary = await caller.creator.performanceFeedbackSummary({ topicId });
		expect(summary.totalFeedback).toBe(2);
		expect(summary.byTopic[0]?.key).toBe(topicId);
		expect(summary.recommendations.some((item) => item.kind === "topic")).toBe(true);
		expect(creatorRepo.createPerformanceFeedback).toHaveBeenCalledTimes(2);
	});

	test("manages Research Radar intake and owner actions through the router", async () => {
		const { caller, creatorRepo } = createCaller();
		const created = await caller.creator.ingestResearchRadarItem({
			title: "AI provenance evaluation is accelerating",
			summary:
				"AI teams are using provenance to protect reviewability and make agent outputs auditable.",
			domain: "ai",
			url: "https://example.com/ai-provenance",
		});
		expect(created.mappingStatus).toBe("strong");
		expect(created.contentPlanningEligible).toBe(true);
		expect(created.topicIds).toContain(topicId);
		expect(created.claimIds).toContain(claimId);

		const list = await caller.creator.researchRadar({ topicId });
		expect(list.total).toBe(1);
		expect(list.items[0]?.observations).toEqual([]);
		const inspected = await caller.creator.researchRadarItem({ itemId: created.id });
		expect(inspected.id).toBe(created.id);

		const saved = await caller.creator.saveResearchRadarItem({ itemId: created.id });
		expect(saved.status).toBe("saved");
		const mapped = await caller.creator.mapResearchRadarItem({
			itemId: created.id,
			topicIds: [topicId],
			claimIds: [claimId],
			openQuestionIds: [openQuestionId],
		});
		expect(mapped.openQuestionIds).toContain(openQuestionId);
		expect(mapped.contentPlanningEligible).toBe(true);
		const dismissed = await caller.creator.dismissResearchRadarItem({ itemId: created.id });
		expect(dismissed.status).toBe("dismissed");

		const imported = await caller.creator.importResearchRadarCsv({
			csvText:
				"title,summary,domain\nAI provenance trend,AI provenance protects reviewability in agent workflows.,ai",
		});
		expect(imported.imported).toHaveLength(1);
		expect(imported.failures).toHaveLength(0);
		expect(creatorRepo.createResearchRadarItem).toHaveBeenCalledTimes(2);
	});

	test("queues one-off Radar research and manages recurring schedules", async () => {
		const { caller, researchRadarAutomationRepo } = createCaller();
		const originalSend = inngest.send;
		const send = mock(async () => ({ ids: ["event-1"] }));
		inngest.send = send as typeof inngest.send;
		try {
			const scope = {
				domains: ["ai" as const, "software_development" as const],
				platforms: ["x" as const, "linkedin" as const],
				lookbackHours: 72,
				keywords: ["agentic coding"],
				excludedTerms: [],
				watchedAccounts: ["@OpenAI"],
				language: "en",
				region: "GCC",
				maxCandidates: 10,
				minConfidence: 0.65,
			};
			const run = await caller.creator.startResearchRadarRun({ scope });
			expect(run.status).toBe("queued");
			expect(run.trigger).toBe("manual");
			expect(send).toHaveBeenCalledTimes(1);
			expect(researchRadarAutomationRepo.createResearchRadarRun).toHaveBeenCalledTimes(1);

			const created = await caller.creator.createResearchRadarSchedule({
				name: "Morning radar",
				scope,
				cadence: "daily",
				localTime: "08:00",
				timezone: "Asia/Dubai",
			});
			expect(created.schedule.enabled).toBe(true);
			const schedules = await caller.creator.researchRadarSchedules();
			expect(schedules).toHaveLength(1);
			expect(schedules[0]?.name).toBe("Morning radar");
			expect(schedules[0]?.scope.domains).toContain("ai");

			const paused = await caller.creator.setResearchRadarScheduleEnabled({
				scheduleId: created.schedule.id,
				enabled: false,
			});
			expect(paused.enabled).toBe(false);
		} finally {
			inngest.send = originalSend;
		}
	});

	test("converts unmapped Research Radar trends through API procedures", async () => {
		const { caller, creatorRepo } = createCaller();
		const trend = await caller.creator.ingestResearchRadarItem({
			title: "Fiber optics procurement update",
			summary: "Carriers discuss vendor timelines for dense wavelength equipment.",
			domain: "other_technology",
		});
		expect(trend.mappingStatus).toBe("unmapped");
		expect(trend.contentPlanningEligible).toBe(false);

		const task = await caller.creator.createResearchRadarTask({
			itemId: trend.id,
			taskType: "learning",
			instructions: "Learn enough to create owned notes before drafting.",
		});
		expect(task.task.taskType).toBe("learning");
		expect(task.item.contentPlanningEligible).toBe(false);

		const topic = await caller.creator.createResearchRadarTopic({
			itemId: trend.id,
			title: "Quantum Networking Procurement",
		});
		expect(topic.topic.title).toBe("Quantum Networking Procurement");
		expect(topic.item.topicIds).toContain(topic.topic.id);
		expect(topic.item.contentPlanningEligible).toBe(false);

		const gap = await caller.creator.createResearchRadarGapQueueItem({
			itemId: trend.id,
			reason: "Collect source context before using this procurement trend.",
		});
		expect(gap.gapQueueItem.id).toBe(gapQueueId);
		expect(gap.item.contentPlanningEligible).toBe(false);

		const tasks = await caller.creator.researchRadarTasks({ researchRadarItemId: trend.id });
		expect(tasks.items).toHaveLength(1);
		expect(creatorRepo.createResearchRadarTask).toHaveBeenCalledTimes(1);
	});

	test("deletes a Content Draft through the API", async () => {
		const { caller } = createCaller();
		await caller.creator.saveIdea({ ideaId });
		const draft = await caller.creator.generateDraft({ ideaId, targetFormat: "linkedin_post" });

		const deleted = await caller.creator.deleteDraft({ draftId: draft.draft.draft.id });
		expect(deleted.draftId).toBe(draft.draft.draft.id);

		const remaining = await caller.creator.drafts({ limit: 50, offset: 0 });
		expect(remaining.items.map((item) => item.draft.id)).not.toContain(draft.draft.draft.id);
	});

	test("refines a Content Draft and returns the conversation", async () => {
		const { caller } = createCaller();
		await caller.creator.saveIdea({ ideaId });
		const draft = await caller.creator.generateDraft({ ideaId, targetFormat: "linkedin_post" });

		const refined = await caller.creator.refineDraft({
			draftId: draft.draft.draft.id,
			instruction: "Tighten the opening.",
		});
		expect(refined.messages).toHaveLength(2);
		expect(refined.proposal).not.toBeNull();

		const conversation = await caller.creator.draftRefinement({
			draftId: draft.draft.draft.id,
		});
		expect(conversation).toHaveLength(2);
		expect(conversation[0]?.role).toBe("user");
	});

	test("rejects an empty refinement instruction at the API boundary", async () => {
		const { caller } = createCaller();
		await caller.creator.saveIdea({ ideaId });
		const draft = await caller.creator.generateDraft({ ideaId, targetFormat: "linkedin_post" });

		await expect(
			caller.creator.refineDraft({ draftId: draft.draft.draft.id, instruction: "   " }),
		).rejects.toThrow();
	});

	test("edits, compares, exports, and regenerates Content Drafts", async () => {
		const { caller } = createCaller();
		await caller.creator.saveIdea({ ideaId });
		const draft = await caller.creator.generateDraft({
			ideaId,
			targetFormat: "linkedin_post",
		});

		const edited = await caller.creator.editDraft({
			draftId: draft.draft.draft.id,
			title: "Edited API draft",
			body: `${draft.draft.draft.body}\n\nOwner edit from the API.`,
			changeSummary: "API edit.",
			actorId: "owner-1",
		});
		expect(edited.version.version).toBe(2);
		expect(edited.draft.draft.title).toBe("Edited API draft");

		const versions = await caller.creator.draftVersions({ draftId: draft.draft.draft.id });
		expect(versions.map((version) => version.version)).toEqual([2, 1]);

		const comparison = await caller.creator.compareDraftVersions({
			draftId: draft.draft.draft.id,
			baseVersion: 1,
			compareVersion: 2,
		});
		expect(comparison.bodyDiff).toContainEqual({
			kind: "added",
			text: "Owner edit from the API.",
		});

		const markdown = await caller.creator.exportDraft({
			draftId: draft.draft.draft.id,
			version: 2,
			format: "markdown",
		});
		expect(markdown.fileName).toBe("edited-api-draft.md");
		expect(markdown.body).toContain("## Grounding");

		const regenerated = await caller.creator.regenerateDraft({
			draftId: draft.draft.draft.id,
			actorId: "owner-1",
		});
		expect(regenerated.draft.draft.id).not.toBe(draft.draft.draft.id);
		expect(regenerated.draft.draft.metadata["regeneratedFromDraftId"]).toBe(draft.draft.draft.id);
	});
});

function createCaller(options: { readonly publishingConnectionError?: boolean } = {}) {
	let idea = makeIdea(ideaId);
	const targetIdea = makeIdea(targetIdeaId);
	const drafts: ReturnType<typeof makeDraft>[] = [];
	const draftVersions: ReturnType<typeof makeDraftVersion>[] = [];
	const memoryItems: ReturnType<typeof makeMemoryItem>[] = [];
	const seriesPlans: ReturnType<typeof makeSeries>[] = [];
	const calendarItems: ReturnType<typeof makeCalendarItem>[] = [];
	const publishSnapshots: PublishSnapshot[] = [];
	const publishingAuditEvents: PublishingAuditEvent[] = [];
	const publishingJobs: PublishingJob[] = [];
	const publishingJobEvents: PublishingJobEvent[] = [];
	const publishingPlatformAccounts: ReturnType<typeof makePublishingPlatformAccount>[] = [];
	const feedbackItems: ReturnType<typeof makeFeedback>[] = [];
	const refinementMessages: {
		id: string;
		contentDraftId: string;
		role: "user" | "assistant";
		content: string;
		proposedTitle: string | null;
		proposedBody: string | null;
		modelId: string | null;
		metadata: Record<string, unknown>;
		createdAt: Date;
	}[] = [];
	const radarItems: ReturnType<typeof makeResearchRadarItem>[] = [];
	const radarTasks: ReturnType<typeof makeResearchRadarTask>[] = [];
	const radarRuns: ResearchRadarRun[] = [];
	const radarProfiles: ResearchRadarProfile[] = [];
	const radarSchedules: ResearchRadarSchedule[] = [];
	const createdTopics: ReturnType<typeof makeTopicFromInput>[] = [];
	const documents: ReturnType<typeof makeDocument>[] = [];
	const sourceProfiles: ReturnType<typeof makeSourceProfile>[] = [];
	const gapQueueItems: ReturnType<typeof makeGapQueueItem>[] = [];
	const publishingAdapter = createTestPublishingAdapter({
		connectionError: options.publishingConnectionError ?? false,
	});
	const researchRadarAutomationRepo: Dependencies["researchRadarAutomationRepo"] = {
		createResearchRadarProfile: mock(async (data) => {
			const profile: ResearchRadarProfile = {
				id: "350e8400-e29b-41d4-a716-446655440000",
				...data,
				createdAt: now,
				updatedAt: now,
			};
			radarProfiles.push(profile);
			return ok(profile);
		}),
		findResearchRadarProfileById: mock(async (id) =>
			ok(radarProfiles.find((profile) => profile.id === id) ?? null),
		),
		createResearchRadarSchedule: mock(async (data) => {
			const schedule: ResearchRadarSchedule = {
				id: "450e8400-e29b-41d4-a716-446655440000",
				...data,
				intervalDays: data.intervalDays ?? null,
				weekdays: data.weekdays ?? [],
				enabled: data.enabled ?? true,
				lastRunAt: null,
				createdAt: now,
				updatedAt: now,
			};
			radarSchedules.push(schedule);
			return ok(schedule);
		}),
		findResearchRadarSchedules: mock(async () => ok(radarSchedules)),
		findDueResearchRadarSchedules: mock(async (at, limit) =>
			ok(radarSchedules.filter((item) => item.enabled && item.nextRunAt <= at).slice(0, limit)),
		),
		updateResearchRadarSchedule: mock(async (id, update) => {
			const index = radarSchedules.findIndex((schedule) => schedule.id === id);
			if (index < 0) return ok(null);
			const current = radarSchedules[index];
			if (current === undefined) return ok(null);
			const updated: ResearchRadarSchedule = { ...current, ...update, updatedAt: now };
			radarSchedules[index] = updated;
			return ok(updated);
		}),
		createResearchRadarRun: mock(async (data) => {
			const run: ResearchRadarRun = {
				id: "550e8400-e29b-41d4-a716-446655440009",
				profileId: data.profileId ?? null,
				scheduleId: data.scheduleId ?? null,
				trigger: data.trigger,
				status: "queued",
				scope: data.scope,
				modelId: null,
				startedAt: null,
				finishedAt: null,
				candidateCount: 0,
				createdItemCount: 0,
				duplicateCount: 0,
				observationCount: 0,
				errorMessage: null,
				metadata: data.metadata ?? {},
				createdAt: now,
				updatedAt: now,
			};
			radarRuns.push(run);
			return ok(run);
		}),
		findResearchRadarRunById: mock(async (id) =>
			ok(radarRuns.find((run) => run.id === id) ?? null),
		),
		claimResearchRadarRun: mock(async () => ok(null)),
		findRecoverableResearchRadarRuns: mock(async () => ok([])),
		findResearchRadarRuns: mock(async (limit, offset) =>
			ok({ items: radarRuns.slice(offset, offset + limit), total: radarRuns.length }),
		),
		updateResearchRadarRun: mock(async () => ok(null)),
		findResearchRadarItemIdByDeduplicationKey: mock(async () => ok(null)),
		upsertResearchRadarObservation: mock(async () => {
			throw new Error("not used");
		}),
		findResearchRadarObservationsByItemId: mock(async () => ok([])),
		findResearchRadarObservationsByItemIds: mock(async () => ok({})),
		linkResearchRadarRunObservation: mock(async () => ok(true)),
		linkResearchRadarItemObservation: mock(async () => ok(true)),
	};
	const creatorRepo = {
		createIdeas: mock(async () => ok([makeIdea("850e8400-e29b-41d4-a716-446655440002")])),
		findIdeas: mock(async () =>
			ok({
				items: [idea],
				total: 1,
				limit: 20,
				offset: 0,
				hasMore: false,
			}),
		),
		findIdeaById: mock(async (id: string) => {
			if (id === ideaId) return ok(idea);
			if (id === targetIdeaId) return ok(targetIdea);
			return ok(null);
		}),
		findGroundingsByIdeaIds: mock(async () => ok(idea.groundings)),
		updateIdeaLifecycle: mock(async (id, data) => {
			if (id !== ideaId) return ok(null);
			idea = {
				...idea,
				idea: {
					...idea.idea,
					...data,
					updatedAt: now,
				},
			};
			return ok(idea);
		}),
		createIdeaEvent: mock(async (data) =>
			ok({
				id: "event-1",
				contentIdeaId: data.contentIdeaId,
				eventType: data.eventType,
				previousStatus: data.previousStatus ?? null,
				newStatus: data.newStatus ?? null,
				targetIdeaId: data.targetIdeaId ?? null,
				actorId: data.actorId ?? null,
				note: data.note ?? null,
				metadata: data.metadata ?? {},
				createdAt: now,
			}),
		),
		findIdeaEventsByIdeaIds: mock(async () => ok([])),
		createDraft: mock(async (item: NewDraftInput) => {
			const draft = makeDraft(`950e8400-e29b-41d4-a716-44665544000${drafts.length + 1}`, item);
			drafts.push(draft);
			draftVersions.push(makeDraftVersion(draft, 1, null, null));
			return ok(draft);
		}),
		findDrafts: mock(async () =>
			ok({
				items: drafts,
				total: drafts.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
		findDraftById: mock(async (id) => ok(drafts.find((item) => item.draft.id === id) ?? null)),
		findDraftGroundingsByDraftIds: mock(async (draftIds) =>
			ok(drafts.flatMap((item) => (draftIds.includes(item.draft.id) ? item.groundings : []))),
		),
		findDraftVersionsByDraftId: mock(async (draftId) =>
			ok(
				draftVersions
					.filter((version) => version.contentDraftId === draftId)
					.sort((a, b) => b.version - a.version),
			),
		),
		updateDraftRevision: mock(async (id, data) => {
			const index = drafts.findIndex((item) => item.draft.id === id);
			if (index === -1) return ok(null);
			const current = drafts[index];
			if (current === undefined) return ok(null);
			const updated: ReturnType<typeof makeDraft> = {
				...current,
				draft: {
					...current.draft,
					...(data.title !== undefined && { title: data.title }),
					...(data.body !== undefined && { body: data.body }),
					...(data.status !== undefined && { status: data.status }),
					metadata: {
						...current.draft.metadata,
						...(data.metadata ?? {}),
					},
					updatedAt: now,
				},
			};
			drafts[index] = updated;
			const latestVersion = draftVersions
				.filter((version) => version.contentDraftId === id)
				.reduce((max, version) => Math.max(max, version.version), 0);
			const version = makeDraftVersion(
				updated,
				latestVersion + 1,
				data.actorId ?? null,
				data.changeSummary ?? null,
			);
			draftVersions.push(version);
			return ok({ draft: updated, version });
		}),
		updateDraftPlanning: mock(async (id, data) => {
			const index = drafts.findIndex((item) => item.draft.id === id);
			if (index === -1) return ok(null);
			const current = drafts[index];
			if (current === undefined) return ok(null);
			const updated: ReturnType<typeof makeDraft> = {
				...current,
				draft: {
					...current.draft,
					metadata: {
						...current.draft.metadata,
						...data.metadata,
					},
					updatedAt: now,
				},
			};
			drafts[index] = updated;
			return ok(updated);
		}),
		deleteDraft: mock(async (id: string) => {
			const index = drafts.findIndex((item) => item.draft.id === id);
			if (index === -1) return ok(false);
			drafts.splice(index, 1);
			for (let i = refinementMessages.length - 1; i >= 0; i -= 1) {
				if (refinementMessages[i]?.contentDraftId === id) refinementMessages.splice(i, 1);
			}
			return ok(true);
		}),
		findDraftRefinementMessages: mock(async (draftId: string) =>
			ok(refinementMessages.filter((message) => message.contentDraftId === draftId)),
		),
		appendDraftRefinementMessages: mock(
			async (
				messages: readonly {
					contentDraftId: string;
					role: "user" | "assistant";
					content: string;
					proposedTitle?: string | null;
					proposedBody?: string | null;
					modelId?: string | null;
					metadata?: Record<string, unknown>;
				}[],
			) => {
				const created = messages.map((message, index) => ({
					id: `refinement-${refinementMessages.length + index + 1}`,
					contentDraftId: message.contentDraftId,
					role: message.role,
					content: message.content,
					proposedTitle: message.proposedTitle ?? null,
					proposedBody: message.proposedBody ?? null,
					modelId: message.modelId ?? null,
					metadata: message.metadata ?? {},
					createdAt: now,
				}));
				refinementMessages.push(...created);
				return ok(created);
			},
		),
		createContentSeries: mock(async (data: NewSeriesInput) => {
			const item = makeSeries(`350e8400-e29b-41d4-a716-44665544000${seriesPlans.length + 1}`, data);
			seriesPlans.push(item);
			return ok(item);
		}),
		updateContentSeries: mock(async (id, data) => {
			const index = seriesPlans.findIndex((item) => item.series.id === id);
			if (index === -1) return ok(null);
			const current = seriesPlans[index];
			if (current === undefined) return ok(null);
			const updated: ReturnType<typeof makeSeries> = {
				...current,
				series: {
					...current.series,
					...data,
					updatedAt: now,
				},
			};
			seriesPlans[index] = updated;
			return ok(updated);
		}),
		findContentSeries: mock(async () =>
			ok({
				items: seriesPlans,
				total: seriesPlans.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
		findContentSeriesById: mock(async (id) =>
			ok(seriesPlans.find((item) => item.series.id === id) ?? null),
		),
		upsertContentSeriesItem: mock(async (seriesId: string, item: NewSeriesItemInput) => {
			const index = seriesPlans.findIndex((plan) => plan.series.id === seriesId);
			if (index === -1) return ok(null);
			const current = seriesPlans[index];
			if (current === undefined) return ok(null);
			const withoutSource = current.items.filter(
				(existing) => existing.itemType !== item.itemType || existing.itemId !== item.itemId,
			);
			const position = Math.min(Math.max(item.position, 1), withoutSource.length + 1);
			const nextItems = [...withoutSource];
			nextItems.splice(position - 1, 0, {
				id: `series-item-${item.itemType}-${item.itemId}`,
				contentSeriesId: seriesId,
				itemType: item.itemType,
				itemId: item.itemId,
				position,
				plannedAngle: item.plannedAngle ?? null,
				note: item.note ?? null,
				metadata: item.metadata ?? {},
				createdAt: now,
				updatedAt: now,
			});
			const updated: ReturnType<typeof makeSeries> = {
				series: { ...current.series, updatedAt: now },
				items: nextItems.map((seriesItem, itemIndex) => ({
					...seriesItem,
					position: itemIndex + 1,
					updatedAt: now,
				})),
			};
			seriesPlans[index] = updated;
			return ok(updated);
		}),
		upsertContentCalendarItem: mock(async (data: NewCalendarInput) => {
			const existingIndex = calendarItems.findIndex(
				(item) => item.itemType === data.itemType && item.itemId === data.itemId,
			);
			const item = makeCalendarItem(
				existingIndex === -1 ? calendarItems.length + 1 : existingIndex + 1,
				data,
			);
			if (existingIndex === -1) calendarItems.push(item);
			else calendarItems[existingIndex] = item;
			return ok(item);
		}),
		updateContentCalendarItem: mock(async (id, data) => {
			const index = calendarItems.findIndex((item) => item.id === id);
			if (index === -1) return ok(null);
			const current = calendarItems[index];
			if (current === undefined) return ok(null);
			const updated: ReturnType<typeof makeCalendarItem> = {
				...current,
				...data,
				metadata: {
					...current.metadata,
					...(data.metadata ?? {}),
				},
				updatedAt: now,
			};
			calendarItems[index] = updated;
			return ok(updated);
		}),
		findContentCalendarItems: mock(async () =>
			ok({
				items: calendarItems,
				total: calendarItems.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
		findContentCalendarItemById: mock(async (id) =>
			ok(calendarItems.find((item) => item.id === id) ?? null),
		),
		createPublishSnapshot: mock(
			async (
				data: NewPublishSnapshotInput,
				auditEventInputs: readonly NewPublishingAuditEventInput[],
			) => {
				const snapshot = makePublishSnapshot(publishSnapshots.length + 1, data);
				publishSnapshots.push(snapshot);
				const auditEvents = auditEventInputs.map((input, index) =>
					makePublishingAuditEvent(publishingAuditEvents.length + index + 1, snapshot, input),
				);
				publishingAuditEvents.push(...auditEvents);
				return ok({ snapshot, auditEvents });
			},
		),
		cancelPublishSnapshot: mock(
			async (
				id: string,
				data: PublishSnapshotCancellationInput,
				auditEventInput: NewPublishingAuditEventInput,
			) => {
				const index = publishSnapshots.findIndex((snapshot) => snapshot.id === id);
				if (index === -1) return ok(null);
				const current = publishSnapshots[index];
				if (current === undefined) return ok(null);
				const updated: ReturnType<typeof makePublishSnapshot> = {
					...current,
					status: "cancelled" as const,
					cancelledBy: data.cancelledBy,
					cancelledAt: data.cancelledAt,
					cancellationReason: data.cancellationReason,
					metadata: {
						...current.metadata,
						...(data.metadata ?? {}),
					},
					updatedAt: now,
				};
				publishSnapshots[index] = updated;
				const auditEvent = makePublishingAuditEvent(publishingAuditEvents.length + 1, updated, {
					...auditEventInput,
					previousStatus: current.status,
					newStatus: "cancelled",
				});
				publishingAuditEvents.push(auditEvent);
				return ok({ snapshot: updated, auditEvents: [auditEvent] });
			},
		),
		findPublishSnapshots: mock(async (pagination, filters) => {
			const filtered = publishSnapshots.filter((snapshot) =>
				matchesPublishSnapshotFilters(snapshot, filters),
			);
			const limit = pagination?.limit ?? 50;
			const offset = pagination?.offset ?? 0;
			return ok({
				items: filtered.slice(offset, offset + limit),
				total: filtered.length,
				limit,
				offset,
				hasMore: offset + limit < filtered.length,
			});
		}),
		findPublishSnapshotById: mock(async (id) =>
			ok(publishSnapshots.find((snapshot) => snapshot.id === id) ?? null),
		),
		findPublishingAuditEventsBySnapshotId: mock(async (snapshotId) =>
			ok(publishingAuditEvents.filter((event) => event.publishSnapshotId === snapshotId)),
		),
		createPublishingJob: mock(
			async (data: NewPublishingJob, eventInputs: readonly NewPublishingJobEventInput[]) => {
				const job = makePublishingJob(publishingJobs.length + 1, data);
				publishingJobs.push(job);
				const events = makePublishingJobEvents(job, eventInputs, publishingJobEvents.length + 1);
				publishingJobEvents.push(...events);
				return ok({ job, events });
			},
		),
		updatePublishingJob: mock(
			async (
				id: string,
				data: PublishingJobUpdate,
				eventInputs: readonly NewPublishingJobEventInput[] = [],
			) => {
				const index = publishingJobs.findIndex((job) => job.id === id);
				if (index === -1) return ok(null);
				const current = publishingJobs[index];
				if (current === undefined) return ok(null);
				const updated: PublishingJob = {
					...current,
					...data,
					metadata: {
						...current.metadata,
						...(data.metadata ?? {}),
					},
					updatedAt: now,
				};
				publishingJobs[index] = updated;
				const events = makePublishingJobEvents(
					updated,
					eventInputs,
					publishingJobEvents.length + 1,
				);
				publishingJobEvents.push(...events);
				return ok({ job: updated, events });
			},
		),
		claimPublishingJob: mock(
			async (
				id: string,
				data: PublishingJobUpdate,
				eventInputs: readonly NewPublishingJobEventInput[],
				conditions,
			) => {
				const index = publishingJobs.findIndex((job) => job.id === id);
				if (index === -1) return ok(null);
				const current = publishingJobs[index];
				if (current === undefined) return ok(null);
				if (
					!conditions.statuses.includes(current.status) ||
					current.nextAttemptAt > conditions.dueBefore
				) {
					return ok(null);
				}
				const updated: PublishingJob = {
					...current,
					...data,
					metadata: {
						...current.metadata,
						...(data.metadata ?? {}),
					},
					updatedAt: now,
				};
				publishingJobs[index] = updated;
				const events = makePublishingJobEvents(
					updated,
					eventInputs,
					publishingJobEvents.length + 1,
				);
				publishingJobEvents.push(...events);
				return ok({ job: updated, events });
			},
		),
		findPublishingJobs: mock(async (pagination, filters) => {
			const filtered = publishingJobs.filter((job) => matchesPublishingJobFilters(job, filters));
			const limit = pagination?.limit ?? 50;
			const offset = pagination?.offset ?? 0;
			return ok({
				items: filtered.slice(offset, offset + limit),
				total: filtered.length,
				limit,
				offset,
				hasMore: offset + limit < filtered.length,
			});
		}),
		findPublishingJobById: mock(async (id) =>
			ok(publishingJobs.find((job) => job.id === id) ?? null),
		),
		findPublishingJobBySnapshotId: mock(async (snapshotId) =>
			ok(
				publishingJobs
					.filter((job) => job.publishSnapshotId === snapshotId)
					.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null,
			),
		),
		findPublishingJobEventsByJobId: mock(async (jobId) =>
			ok(publishingJobEvents.filter((event) => event.publishingJobId === jobId)),
		),
		upsertPublishingPlatformAccount: mock(async (data: NewPublishingPlatformAccountInput) => {
			const index = publishingPlatformAccounts.findIndex(
				(account) => account.platform === data.platform && account.accountKey === data.accountKey,
			);
			const account = makePublishingPlatformAccount(
				index === -1 ? publishingPlatformAccounts.length + 1 : index + 1,
				data,
			);
			if (index === -1) publishingPlatformAccounts.push(account);
			else publishingPlatformAccounts[index] = account;
			return ok(account);
		}),
		findPublishingPlatformAccounts: mock(async (pagination, filters) => {
			const filtered = publishingPlatformAccounts.filter((account) =>
				matchesPublishingPlatformAccountFilters(account, filters),
			);
			const limit = pagination?.limit ?? 20;
			const offset = pagination?.offset ?? 0;
			return ok({
				items: filtered.slice(offset, offset + limit),
				total: filtered.length,
				limit,
				offset,
				hasMore: offset + limit < filtered.length,
			});
		}),
		findPublishingPlatformAccount: mock(async (platform, accountKey) =>
			ok(
				publishingPlatformAccounts.find(
					(account) => account.platform === platform && account.accountKey === accountKey,
				) ?? null,
			),
		),
		upsertContentMemoryItem: mock(async (data) => {
			const existingIndex = memoryItems.findIndex(
				(item) => item.sourceType === data.sourceType && item.sourceId === data.sourceId,
			);
			const item = makeMemoryItem(
				existingIndex === -1 ? memoryItems.length + 1 : existingIndex + 1,
				data,
			);
			if (existingIndex === -1) memoryItems.push(item);
			else memoryItems[existingIndex] = item;
			return ok(item);
		}),
		findContentMemoryItems: mock(async () =>
			ok({
				items: memoryItems,
				total: memoryItems.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
		createPerformanceFeedback: mock(async (data: NewFeedbackInput) => {
			const item = makeFeedback(feedbackItems.length + 1, data);
			feedbackItems.push(item);
			return ok(item);
		}),
		findPerformanceFeedback: mock(async () =>
			ok({
				items: feedbackItems,
				total: feedbackItems.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
		createResearchRadarItem: mock(async (data: NewRadarInput) => {
			const item = makeResearchRadarItem(radarItems.length + 1, data);
			radarItems.push(item);
			return ok(item);
		}),
		findResearchRadarItemById: mock(async (id: string) =>
			ok(radarItems.find((item) => item.id === id) ?? null),
		),
		findResearchRadarItems: mock(async () =>
			ok({
				items: radarItems,
				total: radarItems.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
		updateResearchRadarItem: mock(async (id, data) => {
			const index = radarItems.findIndex((item) => item.id === id);
			if (index === -1) return ok(null);
			const current = radarItems[index];
			if (current === undefined) return ok(null);
			const updated: ReturnType<typeof makeResearchRadarItem> = {
				...current,
				...data,
				updatedAt: now,
			};
			radarItems[index] = updated;
			return ok(updated);
		}),
		createResearchRadarTask: mock(async (data: NewRadarTaskInput) => {
			const task = makeResearchRadarTask(radarTasks.length + 1, data);
			radarTasks.push(task);
			return ok(task);
		}),
		findResearchRadarTasks: mock(async () =>
			ok({
				items: radarTasks,
				total: radarTasks.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
	};
	const sourceProfileRepo = {
		findById: mock(async () =>
			ok({
				id: sourceProfileId,
				documentId: "doc-1",
				origin: "reader",
				completeness: "complete",
				trust: "standard",
				claimPolicy: "full_synthesis",
				availableMaterial: ["text_content"],
				missingMaterial: [],
				highIntentSignal: false,
				privateSensitive: false,
				processingPolicy: {
					canUseForSynthesis: true,
					canUseForCreator: true,
					canUseForPublishing: true,
					autoRunnableGapTypes: [],
					manualGapReasons: [],
				},
				createdAt: now,
				updatedAt: now,
			}),
		),
		upsertForDocument: mock(async (data: NewSourceProfileInput) => {
			const existingIndex = sourceProfiles.findIndex(
				(profile) => profile.documentId === data.documentId,
			);
			const profile = makeSourceProfile(data);
			if (existingIndex === -1) sourceProfiles.push(profile);
			else sourceProfiles[existingIndex] = profile;
			return ok(profile);
		}),
	};
	const synthesisRepo = {
		upsertTopic: mock(async (input: NewTopicInput) => {
			const topic = makeTopicFromInput(input, createdTopics.length + 1);
			createdTopics.push(topic);
			return ok(topic);
		}),
		findTopicPageById: mock(async () => ok(makeTopicPage())),
		findTopicPages: mock(async () =>
			ok({
				items: [{ topic: makeTopicPage().topic, page: makeTopicPage().page }],
				total: 1,
				limit: 100,
				offset: 0,
				hasMore: false,
			}),
		),
		findTopicById: mock(async (id: string) =>
			ok(
				id === topicId
					? makeTopicPage().topic
					: (createdTopics.find((item) => item.id === id) ?? null),
			),
		),
		findHighValueTopics: mock(async () =>
			ok({
				items: [makeTopicPage().topic],
				total: 1,
				limit: 1,
				offset: 0,
				hasMore: false,
			}),
		),
		findLatestTopicPageByTopicId: mock(async () => ok(makeTopicPage())),
		findClaims: mock(async () =>
			ok({
				items: makeTopicPage().claims.map((item) => item.claim),
				total: 1,
				limit: 150,
				offset: 0,
				hasMore: false,
			}),
		),
		findClaimById: mock(async (id: string) =>
			ok(makeTopicPage().claims.find((item) => item.claim.id === id)?.claim ?? null),
		),
		findInsights: mock(async () =>
			ok({
				items: [makeOpenQuestion()],
				total: 1,
				limit: 100,
				offset: 0,
				hasMore: false,
			}),
		),
		findEvidenceByClaimId: mock(async (id: string) =>
			ok(id === claimId ? (makeTopicPage().claims[0]?.evidence ?? []) : []),
		),
	};
	const documentRepo = {
		findById: mock(async (id: string) => ok(documents.find((item) => item.id === id) ?? null)),
		create: mock(async (input: NewDocumentInput) => {
			const document = makeDocument(input);
			documents.push(document);
			return ok(document);
		}),
		update: mock(async (id: string, input: Partial<NewDocumentInput>) => {
			const index = documents.findIndex((item) => item.id === id);
			if (index === -1) return ok(null);
			const current = documents[index];
			if (current === undefined) return ok(null);
			const updated = { ...current, ...input, updatedAt: now };
			documents[index] = updated;
			return ok(updated);
		}),
	};
	const gapQueueRepo = {
		upsertManyForSourceProfile: mock(
			async (_sourceProfileId: string, items: readonly NewGapQueueInput[]) => {
				const results = items.map((input) => {
					const existing = gapQueueItems.find(
						(item) =>
							item.sourceProfileId === input.sourceProfileId &&
							item.gapType === input.gapType &&
							item.reason === input.reason,
					);
					if (existing !== undefined) return { item: existing, created: false };
					const item = makeGapQueueItem(input);
					gapQueueItems.push(item);
					return { item, created: true };
				});
				return ok(results);
			},
		),
		createEvent: mock(async (input: NewGapQueueEventInput) =>
			ok({
				id: "gap-event-1",
				gapQueueItemId: input.gapQueueItemId,
				eventType: input.eventType,
				fromStatus: input.fromStatus ?? null,
				toStatus: input.toStatus ?? null,
				reason: input.reason,
				metadata: input.metadata ?? {},
				createdAt: now,
			}),
		),
	};
	const aiUsageRepo = {
		create: mock(async () =>
			ok({
				id: "usage-1",
				provider: "openrouter",
				modelId: "gpt-4.1-mini",
				inputTokens: 100,
				outputTokens: 20,
				totalTokens: 120,
				inputCostUsd: 0,
				outputCostUsd: 0,
				totalCostUsd: 0,
				operation: "idea_generation",
				documentId: null,
				runId: null,
				latencyMs: 10,
				cached: false,
				createdAt: now,
			}),
		),
	};
	const llmClient = {
		generateJSON: mock(async (messages: readonly { readonly content: string }[]) => {
			const payload = parsePromptPayload(messages);
			return ok({
				data:
					payload?.["task"] ===
					"Refine an existing Content Draft according to the owner's instruction."
						? {
								reply: "Tightened the opening.",
								title: "Refined API draft",
								body: "Refined body that keeps the same grounding.",
							}
						: payload?.["task"] ===
								"Generate a grounded Content Draft structure from a saved Content Idea."
							? { draft: makeDraftCandidate(String(payload["targetFormat"])) }
							: makeIdeaResponse(),
				model: "openai/gpt-4.1-mini",
				usage: {
					promptTokens: 100,
					completionTokens: 20,
					totalTokens: 120,
				},
			});
		}),
	};
	const deps = {
		creatorRepo,
		documentRepo,
		sourceProfileRepo,
		gapQueueRepo,
		synthesisRepo,
		aiUsageRepo,
		llmClient,
		publishingPlatformAdapters: {
			linkedin: publishingAdapter,
		},
		researchRadarAutomationRepo,
	} as unknown as Dependencies;
	const ctx: TRPCContext = {
		deps,
		request: {
			requestId: "test",
			timestamp: now,
			ip: null,
			userAgent: null,
		},
		auth: {
			authenticated: true,
			source: "hmac",
		},
	};
	const createCaller = createCallerFactory(appRouter);
	return {
		caller: createCaller(ctx),
		creatorRepo,
		aiUsageRepo,
		publishingAdapter,
		researchRadarAutomationRepo,
	};
}

function makeIdea(id: string) {
	return {
		idea: {
			id,
			title: "Explain provenance as a creator constraint",
			thesis: "Provenance should shape content creation because it protects reviewability.",
			rationale: "The Topic Page has a supported Claim and Evidence.",
			status: "generated" as const,
			targetFormat: "linkedin_post" as const,
			audience: "technical_builder" as const,
			tone: "teaching" as const,
			angleType: "teach" as const,
			targetLength: "medium",
			sourceStrength: 0.82,
			sourceStrengthBucket: "strong" as const,
			novelty: 0.9,
			strategicRelevance: 0.8,
			seriesFit: 0.5,
			usefulness: 0.85,
			rankScore: 0.82,
			groundingSummary: "Grounded in a supported Claim and Evidence.",
			reviewRequired: false,
			reviewReason: null,
			annotation: null,
			mergedIntoIdeaId: null,
			lastActionAt: null,
			savedAt: null,
			rejectedAt: null,
			modelId: "gpt-4.1-mini",
			promptVersion: "content-idea-mining-v1",
			generationSource: "topic_page",
			generationBatchId: "batch-1",
			metadata: {},
			createdAt: now,
			updatedAt: now,
		},
		groundings: [
			{
				contentIdeaId: id,
				groundingType: "topic" as const,
				groundingId: topicId,
				role: "origin",
				strength: 1,
				createdAt: now,
			},
			{
				contentIdeaId: id,
				groundingType: "topic_page" as const,
				groundingId: topicPageId,
				role: "source_page",
				strength: 1,
				createdAt: now,
			},
			{
				contentIdeaId: id,
				groundingType: "claim" as const,
				groundingId: claimId,
				role: "claim",
				strength: 0.9,
				createdAt: now,
			},
			{
				contentIdeaId: id,
				groundingType: "evidence" as const,
				groundingId: evidenceId,
				role: "evidence",
				strength: 0.9,
				createdAt: now,
			},
		],
		events: [],
	};
}

function makeDraft(id: string, item: NewDraftInput) {
	return {
		draft: {
			id,
			contentIdeaId: item.draft.contentIdeaId,
			title: item.draft.title,
			body: item.draft.body,
			status: item.draft.status ?? "draft",
			targetFormat: item.draft.targetFormat,
			targetPlatform: item.draft.targetPlatform,
			audience: item.draft.audience,
			tone: item.draft.tone,
			angleType: item.draft.angleType,
			angleSummary: item.draft.angleSummary,
			targetLength: item.draft.targetLength ?? "medium",
			sourceBackedClaims: item.draft.sourceBackedClaims ?? [],
			speculativeCommentary: item.draft.speculativeCommentary ?? [],
			groundingSummary: item.draft.groundingSummary,
			reviewRequired: item.draft.reviewRequired,
			reviewReason: item.draft.reviewReason ?? null,
			warnings: item.draft.warnings ?? [],
			modelId: item.draft.modelId,
			promptVersion: item.draft.promptVersion,
			generationBatchId: item.draft.generationBatchId,
			metadata: item.draft.metadata ?? {},
			createdAt: now,
			updatedAt: now,
		},
		groundings: item.groundings.map((grounding) => ({
			contentDraftId: id,
			groundingType: grounding.groundingType,
			groundingId: grounding.groundingId,
			role: grounding.role ?? "supports",
			strength: grounding.strength ?? 1,
			createdAt: now,
		})),
	};
}

function makeMemoryItem(index: number, item: NewMemoryInput) {
	return {
		id: `memory-${index}`,
		sourceType: item.sourceType,
		sourceId: item.sourceId,
		title: item.title,
		summary: item.summary,
		targetFormat: item.targetFormat ?? null,
		audience: item.audience ?? null,
		angleType: item.angleType ?? null,
		topicIds: item.topicIds ?? [],
		claimIds: item.claimIds ?? [],
		evidenceIds: item.evidenceIds ?? [],
		status: item.status ?? "active",
		metadata: item.metadata ?? {},
		lastUsedAt: item.lastUsedAt ?? null,
		createdAt: now,
		updatedAt: now,
	};
}

function makeFeedback(index: number, item: NewFeedbackInput) {
	return {
		id: `feedback-${index}`,
		source: item.source ?? "manual",
		targetType: item.targetType,
		targetId: item.targetId,
		publishSnapshotId: item.publishSnapshotId ?? null,
		contentIdeaId: item.contentIdeaId ?? null,
		contentDraftId: item.contentDraftId ?? null,
		contentSeriesId: item.contentSeriesId ?? null,
		topicIds: item.topicIds ?? [],
		claimIds: item.claimIds ?? [],
		evidenceIds: item.evidenceIds ?? [],
		angleType: item.angleType ?? null,
		platform: item.platform ?? null,
		format: item.format ?? null,
		impressions: item.impressions ?? null,
		engagements: item.engagements ?? null,
		saves: item.saves ?? null,
		comments: item.comments ?? null,
		replies: item.replies ?? null,
		clicks: item.clicks ?? null,
		platformUrl: item.platformUrl ?? null,
		qualitativeNote: item.qualitativeNote ?? null,
		outcomeScore: item.outcomeScore ?? 0.5,
		metadata: item.metadata ?? {},
		occurredAt: item.occurredAt ?? now,
		importedAt: item.importedAt ?? (item.source === "manual" ? null : now),
		createdAt: now,
		updatedAt: now,
	};
}

function makeResearchRadarItem(index: number, item: NewRadarInput) {
	return {
		id: `a50e8400-e29b-41d4-a716-44665544000${index}`,
		source: item.source ?? "manual",
		status: item.status ?? "new",
		domain: item.domain,
		title: item.title,
		summary: item.summary,
		url: item.url ?? null,
		observedAt: item.observedAt ?? now,
		topicIds: item.topicIds ?? [],
		claimIds: item.claimIds ?? [],
		evidenceIds: item.evidenceIds ?? [],
		openQuestionIds: item.openQuestionIds ?? [],
		mappingStatus: item.mappingStatus ?? "unmapped",
		mappingConfidence: item.mappingConfidence ?? 0,
		contentPlanningEligible: item.contentPlanningEligible ?? false,
		groundingSummary: item.groundingSummary ?? "",
		ownerNote: item.ownerNote ?? null,
		metadata: item.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function makeResearchRadarTask(index: number, item: NewRadarTaskInput) {
	return {
		id: `c50e8400-e29b-41d4-a716-44665544000${index}`,
		researchRadarItemId: item.researchRadarItemId,
		taskType: item.taskType,
		status: item.status ?? "open",
		title: item.title,
		instructions: item.instructions,
		topicId: item.topicId ?? null,
		gapQueueItemId: item.gapQueueItemId ?? null,
		metadata: item.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function makeTopicFromInput(item: NewTopicInput, index: number) {
	return {
		id: `d50e8400-e29b-41d4-a716-44665544000${index}`,
		title: item.title,
		slug: item.slug,
		description: item.description ?? null,
		strategicPinned: item.strategicPinned ?? false,
		userInterestScore: item.userInterestScore ?? 0,
		creatorRelevanceScore: item.creatorRelevanceScore ?? 0,
		highValueScore: item.highValueScore ?? 0,
		highValueSignals: item.highValueSignals ?? {
			sourceDensity: 0,
			userInterest: 0,
			freshness: 0,
			creatorRelevance: 0,
			strategicPin: false,
		},
		isHighValue: item.isHighValue ?? false,
		freshnessStatus: item.freshnessStatus ?? "fresh",
		staleSince: item.staleSince ?? null,
		staleReason: item.staleReason ?? null,
		lastRefreshAt: item.lastRefreshAt ?? null,
		lastRefreshReason: item.lastRefreshReason ?? null,
		nextRefreshAfter: item.nextRefreshAfter ?? null,
		createdAt: now,
		updatedAt: now,
	};
}

function makeDocument(item: NewDocumentInput) {
	return {
		id: item.id,
		url: item.url,
		title: item.title,
		author: item.author ?? null,
		source: item.source ?? null,
		category: item.category,
		location: item.location,
		modality: item.modality ?? "text",
		modalityMetadata: item.modalityMetadata ?? null,
		tags: item.tags ?? {},
		siteName: item.siteName ?? null,
		wordCount: item.wordCount ?? null,
		status: "queued" as const,
		summary: item.summary ?? null,
		content: item.content ?? null,
		htmlContent: item.htmlContent ?? null,
		imageUrl: item.imageUrl ?? null,
		readingProgress: item.readingProgress ?? 0,
		lastError: null,
		savedAt: item.savedAt,
		publishedAt: item.publishedAt ?? null,
		firstOpenedAt: item.firstOpenedAt ?? null,
		lastOpenedAt: item.lastOpenedAt ?? null,
		processedAt: null,
		createdAt: now,
		updatedAt: now,
	};
}

function makeSourceProfile(item: NewSourceProfileInput) {
	return {
		id: sourceProfileId,
		documentId: item.documentId,
		origin: item.origin,
		completeness: item.completeness,
		trust: item.trust,
		claimPolicy: item.claimPolicy,
		availableMaterial: item.availableMaterial,
		missingMaterial: item.missingMaterial,
		highIntentSignal: item.highIntentSignal,
		privateSensitive: item.privateSensitive,
		processingPolicy: item.processingPolicy,
		createdAt: now,
		updatedAt: now,
	};
}

function makeGapQueueItem(item: NewGapQueueInput) {
	return {
		id: gapQueueId,
		sourceProfileId: item.sourceProfileId,
		documentId: item.documentId,
		gapType: item.gapType,
		reason: item.reason,
		automationSafety: item.automationSafety,
		status: "open" as const,
		priority: item.priority,
		priorityFactors: item.priorityFactors,
		automationMetadata: item.automationMetadata,
		lastRunStatus: "not_run" as const,
		lastRunAt: null,
		lastRunReason: null,
		runAttempts: 0,
		deferredUntil: null,
		resolvedAt: null,
		dismissedAt: null,
		createdAt: now,
		updatedAt: now,
	};
}

function makeSeries(id: string, item: NewSeriesInput) {
	return {
		series: {
			id,
			title: item.title,
			thesis: item.thesis,
			arc: item.arc,
			audience: item.audience,
			platformMix: item.platformMix ?? [],
			status: item.status ?? "active",
			metadata: item.metadata ?? {},
			createdAt: now,
			updatedAt: now,
		},
		items: [] as Array<{
			readonly id: string;
			readonly contentSeriesId: string;
			readonly itemType: "content_idea" | "content_draft";
			readonly itemId: string;
			readonly position: number;
			readonly plannedAngle:
				| "teach"
				| "argue"
				| "compare"
				| "story"
				| "framework"
				| "checklist"
				| "trend_response"
				| null;
			readonly note: string | null;
			readonly metadata: Record<string, unknown>;
			readonly createdAt: Date;
			readonly updatedAt: Date;
		}>,
	};
}

function makeOpenQuestion() {
	return {
		id: openQuestionId,
		insightType: "open_question" as const,
		sourceProfileId,
		documentId: "doc-1",
		text: "How should teams audit AI agent tool use with provenance?",
		topicLabels: ["Source Provenance"],
		confidence: 0.85,
		sourceCoverage: {
			sourceProfileId,
			completeness: "complete" as const,
			claimPolicy: "full_synthesis" as const,
			trust: "standard" as const,
			availableMaterial: ["text_content"],
			missingMaterial: [],
			evidenceCount: 1,
			weakened: false,
		},
		modelId: "test-model",
		promptVersion: "insight-extraction-v1",
		tensionKind: null,
		frameA: null,
		frameB: null,
		openQuestionStatus: "open" as const,
		metadata: {},
		createdAt: now,
		updatedAt: now,
	};
}

function makeCalendarItem(index: number, item: NewCalendarInput) {
	return {
		id: `450e8400-e29b-41d4-a716-44665544000${index}`,
		itemType: item.itemType,
		itemId: item.itemId,
		status: item.status ?? "selected",
		targetPlatform: item.targetPlatform,
		plannedDate: item.plannedDate,
		contentSeriesId: item.contentSeriesId ?? null,
		angleType: item.angleType,
		approvalState: item.approvalState ?? "not_reviewed",
		note: item.note ?? null,
		metadata: item.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function makePublishSnapshot(index: number, item: NewPublishSnapshotInput): PublishSnapshot {
	return {
		id: `c50e8400-e29b-41d4-a716-44665544000${index}`,
		contentDraftId: item.contentDraftId,
		contentDraftVersionId: item.contentDraftVersionId,
		contentIdeaId: item.contentIdeaId,
		sourceDraftVersion: item.sourceDraftVersion,
		finalTitle: item.finalTitle,
		finalText: item.finalText,
		mediaRefs: item.mediaRefs ?? [],
		targetPlatform: item.targetPlatform,
		status: item.status ?? ("approved" as const),
		approvedBy: item.approvedBy,
		approvedAt: item.approvedAt ?? now,
		cancelledBy: null,
		cancelledAt: null,
		cancellationReason: null,
		approvalNote: item.approvalNote ?? null,
		sourceDraftUpdatedAt: item.sourceDraftUpdatedAt,
		metadata: item.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function makePublishingAuditEvent(
	index: number,
	snapshot: PublishSnapshot,
	input: NewPublishingAuditEventInput,
): PublishingAuditEvent {
	return {
		id: `d50e8400-e29b-41d4-a716-44665544000${index}`,
		publishSnapshotId: snapshot.id,
		contentDraftId: snapshot.contentDraftId,
		contentDraftVersionId: snapshot.contentDraftVersionId,
		eventType: input.eventType,
		actorId: input.actorId ?? null,
		previousStatus: input.previousStatus ?? null,
		newStatus: input.newStatus ?? snapshot.status,
		note: input.note ?? null,
		metadata: input.metadata ?? {},
		createdAt: now,
	};
}

function makePublishingJob(index: number, item: NewPublishingJob): PublishingJob {
	return {
		id: item.id ?? `f50e8400-e29b-41d4-a716-44665544000${index}`,
		publishSnapshotId: item.publishSnapshotId,
		contentDraftId: item.contentDraftId,
		targetPlatform: item.targetPlatform,
		status: item.status ?? "scheduled",
		scheduledFor: item.scheduledFor,
		nextAttemptAt: item.nextAttemptAt ?? item.scheduledFor,
		claimedAt: null,
		postedAt: null,
		cancelledAt: null,
		cancelledBy: null,
		cancellationReason: null,
		attemptCount: 0,
		maxAttempts: item.maxAttempts ?? 3,
		idempotencyKey: item.idempotencyKey ?? `test-key-${index}`,
		platformPostId: null,
		platformUrl: null,
		lastErrorKind: null,
		lastErrorMessage: null,
		metadata: item.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function makePublishingJobEvents(
	job: PublishingJob,
	inputs: readonly NewPublishingJobEventInput[],
	startIndex: number,
): PublishingJobEvent[] {
	return inputs.map((input, offset) => ({
		id: `f60e8400-e29b-41d4-a716-4466554400${startIndex + offset}`,
		publishingJobId: job.id,
		publishSnapshotId: job.publishSnapshotId,
		eventType: input.eventType,
		actorId: input.actorId ?? null,
		previousStatus: input.previousStatus ?? null,
		newStatus: input.newStatus ?? job.status,
		note: input.note ?? null,
		errorKind: input.errorKind ?? null,
		errorMessage: input.errorMessage ?? null,
		metadata: input.metadata ?? {},
		createdAt: now,
	}));
}

function makePublishingPlatformAccount(index: number, item: NewPublishingPlatformAccountInput) {
	return {
		id: `e50e8400-e29b-41d4-a716-44665544000${index}`,
		platform: item.platform,
		accountKey: item.accountKey,
		displayName: item.displayName,
		externalAccountId: item.externalAccountId ?? null,
		connectionStatus: item.connectionStatus,
		canPost: item.canPost,
		credentialSource: item.credentialSource ?? "deployment_secret",
		missingCredentialKeys: item.missingCredentialKeys ?? [],
		capabilities: item.capabilities ?? {},
		lastCheckedAt: item.lastCheckedAt ?? now,
		lastErrorKind: item.lastErrorKind ?? null,
		lastErrorMessage: item.lastErrorMessage ?? null,
		metadata: item.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function createTestPublishingAdapter(
	options: { readonly connectionError?: boolean } = {},
): NonNullable<Dependencies["publishingPlatformAdapters"]["linkedin"]> {
	return {
		platform: ContentDraftPlatform.LinkedIn,
		getCapabilities: () => LINKEDIN_PUBLISHING_CAPABILITIES,
		getConnectionStatus: mock(async () => {
			if (options.connectionError === true) {
				return err({
					kind: PublishingAdapterErrorKind.authFailed,
					message: "LinkedIn authentication failed.",
					retryable: false,
					statusCode: 401,
				});
			}
			return ok({
				platform: ContentDraftPlatform.LinkedIn,
				accountKey: "owner-linkedin",
				displayName: "LinkedIn owner account",
				externalAccountId: "urn:li:person:test-owner",
				connectionStatus: PublishingPlatformConnectionStatus.connected,
				canPost: true,
				credentialSource: "deployment_secret" as const,
				missingCredentialKeys: [],
				capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
				lastCheckedAt: now,
				lastErrorKind: null,
				lastErrorMessage: null,
				metadata: {
					adapterName: "test_linkedin",
					provisionedFrom: "test_env",
				},
			});
		}),
		validateSnapshot: mock(async (snapshot, account) =>
			ok(
				validatePublishSnapshotForPlatform({
					snapshotStatus: snapshot.status,
					cancelledAt: snapshot.cancelledAt,
					snapshotPlatform: snapshot.targetPlatform,
					requestedPlatform: ContentDraftPlatform.LinkedIn,
					finalText: snapshot.finalText,
					mediaRefs: snapshot.mediaRefs,
					account:
						account === null
							? null
							: {
									platform: account.platform,
									connectionStatus: account.connectionStatus,
									canPost: account.canPost,
									missingCredentialKeys: account.missingCredentialKeys,
								},
					capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
				}),
			),
		),
		previewSnapshot: mock(async (snapshot) =>
			ok(
				buildPublishSnapshotPlatformPreview({
					snapshotId: snapshot.id,
					finalTitle: snapshot.finalTitle,
					finalText: snapshot.finalText,
					mediaRefs: snapshot.mediaRefs,
					capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
				}),
			),
		),
		publishSnapshot: mock(async (snapshot) =>
			ok({
				externalPostId: `post-${snapshot.id}`,
				platformUrl: `https://linkedin.example/posts/${snapshot.id}`,
				postedAt: now,
				responseMetadata: { source: "test" },
			}),
		),
		fetchPostMetrics: mock(async (_snapshot, _account, post) =>
			ok({
				impressions: 1200,
				engagements: 180,
				saves: 22,
				comments: 14,
				replies: 3,
				clicks: 41,
				platformUrl: post.platformUrl,
				measuredAt: now,
				rawMetrics: { source: "test_metrics" },
			}),
		),
	};
}

function matchesPublishSnapshotFilters(
	snapshot: PublishSnapshot,
	filters: Parameters<Dependencies["creatorRepo"]["findPublishSnapshots"]>[1],
): boolean {
	return (
		filterMatchesValue(snapshot.contentDraftId, filters?.contentDraftId) &&
		filterMatchesValue(snapshot.targetPlatform, filters?.targetPlatform) &&
		filterMatchesValue(snapshot.status, filters?.status)
	);
}

function matchesPublishingJobFilters(
	job: PublishingJob,
	filters: Parameters<Dependencies["creatorRepo"]["findPublishingJobs"]>[1],
): boolean {
	return (
		filterMatchesValue(job.publishSnapshotId, filters?.publishSnapshotId) &&
		filterMatchesValue(job.contentDraftId, filters?.contentDraftId) &&
		filterMatchesValue(job.targetPlatform, filters?.targetPlatform) &&
		filterMatchesValue(job.status, filters?.status) &&
		(filters?.dueBefore === undefined || job.nextAttemptAt <= filters.dueBefore)
	);
}

function matchesPublishingPlatformAccountFilters(
	account: ReturnType<typeof makePublishingPlatformAccount>,
	filters: Parameters<Dependencies["creatorRepo"]["findPublishingPlatformAccounts"]>[1],
): boolean {
	return (
		filterMatchesValue(account.platform, filters?.platform) &&
		filterMatchesValue(account.connectionStatus, filters?.connectionStatus)
	);
}

function filterMatchesValue<T extends string>(
	value: T,
	filter: T | readonly T[] | undefined,
): boolean {
	if (filter === undefined) return true;
	return Array.isArray(filter) ? filter.includes(value) : filter === value;
}

function makeDraftVersion(
	draft: ReturnType<typeof makeDraft>,
	version: number,
	actorId: string | null,
	changeSummary: string | null,
) {
	const regeneratedFromDraftId = draft.draft.metadata["regeneratedFromDraftId"];
	return {
		id: `${draft.draft.id}-v${version}`,
		contentDraftId: draft.draft.id,
		version,
		title: draft.draft.title,
		body: draft.draft.body,
		status: draft.draft.status,
		source:
			version === 1 && typeof regeneratedFromDraftId === "string"
				? ("regenerated" as const)
				: version === 1
					? ("generated" as const)
					: ("edited" as const),
		actorId,
		changeSummary,
		metadata: {
			generationBatchId: draft.draft.generationBatchId,
			...(typeof regeneratedFromDraftId === "string" && { regeneratedFromDraftId }),
		},
		createdAt: now,
	};
}

function parsePromptPayload(
	messages: readonly { readonly content: string }[],
): Record<string, unknown> | null {
	const content = messages.at(-1)?.content;
	if (content === undefined) return null;
	const parsed = JSON.parse(content) as unknown;
	return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
}

function makeIdeaResponse() {
	return {
		ideas: [
			{
				title: "Explain provenance as a creator constraint",
				thesis: "Provenance should shape content creation because it protects reviewability.",
				rationale: "The Topic Page has a supported Claim and Evidence.",
				targetFormat: "linkedin_post",
				audience: "technical_builder",
				tone: "teaching",
				angleType: "teach",
				targetLength: "medium",
				claimIds: [claimId],
				evidenceIds: [evidenceId],
				insightIds: [],
				usefulness: 0.85,
			},
		],
	};
}

function makeDraftCandidate(format: string) {
	const structuredBody = `# ${format}

## Source-backed section
Provenance protects reviewability.

## Speculative application
Teams should treat citations as infrastructure.`;
	return {
		title: "Provenance as a creator constraint",
		body:
			format === "x_thread"
				? "1/ Provenance protects reviewability.\n\n2/ Treat citations as infrastructure."
				: format === "linkedin_post" || format === "x_post"
					? "Provenance protects reviewability by making generated knowledge inspectable."
					: structuredBody,
		angleSummary: "Teach builders why provenance is a practical creator constraint.",
		sourceBackedClaims: [
			"Provenance should shape content creation because it protects reviewability.",
		],
		speculativeCommentary: ["Teams should treat citations as infrastructure."],
		sections: [
			{
				label: "Claim",
				text: "Provenance protects reviewability.",
				sourceBacked: true,
			},
			...(format === "linkedin_post" || format.startsWith("x_")
				? []
				: [
						{
							label: "Speculative application",
							text: "Teams should treat citations as infrastructure.",
							sourceBacked: false,
						},
					]),
		],
		warnings: [],
	};
}

function makeTopicPage() {
	return {
		topic: {
			id: topicId,
			title: "Source Provenance",
			slug: "source-provenance",
			description: null,
			strategicPinned: true,
			userInterestScore: 0.8,
			creatorRelevanceScore: 0.9,
			highValueScore: 0.85,
			highValueSignals: {
				sourceDensity: 0.7,
				userInterest: 0.8,
				freshness: 0.7,
				creatorRelevance: 0.9,
				strategicPin: true,
			},
			isHighValue: true,
			freshnessStatus: "fresh" as const,
			staleSince: null,
			staleReason: null,
			lastRefreshAt: now,
			lastRefreshReason: "Generated on demand.",
			nextRefreshAfter: null,
			createdAt: now,
			updatedAt: now,
		},
		page: {
			id: topicPageId,
			topicId,
			version: 1,
			title: "Source Provenance",
			summary: "Provenance protects reviewability.",
			structuredContent: {
				summary: "Provenance protects reviewability.",
				keyPoints: [
					{
						text: "Provenance protects reviewability.",
						claimIds: [claimId],
						evidenceIds: [evidenceId],
					},
				],
				exampleIds: [],
				openQuestionIds: [],
				tensionIds: [],
				relatedTopics: [],
				sourceQuality: {
					totalClaims: 1,
					supportedClaims: 1,
					reviewedClaims: 0,
					weakClaims: 0,
					conflictedClaims: 0,
					deprecatedClaims: 0,
					evidenceCount: 1,
					incompleteSourceCount: 0,
					limitedSourceCount: 0,
					sourceProfileIds: [sourceProfileId],
					warnings: [],
				},
			},
			renderedMarkdown: "# Source Provenance",
			sourceQualityStatus: {
				totalClaims: 1,
				supportedClaims: 1,
				reviewedClaims: 0,
				weakClaims: 0,
				conflictedClaims: 0,
				deprecatedClaims: 0,
				evidenceCount: 1,
				incompleteSourceCount: 0,
				limitedSourceCount: 0,
				sourceProfileIds: [sourceProfileId],
				warnings: [],
			},
			modelId: "test-model",
			promptVersion: "topic-page-generation-v1",
			generationTrigger: "on_demand" as const,
			refreshReason: "Generated on demand.",
			previousPageId: null,
			generationInputHash: "hash",
			generatedAt: now,
			createdAt: now,
		},
		claims: [
			{
				claim: {
					id: claimId,
					sourceProfileId,
					documentId: "doc-1",
					statement: "Provenance protects reviewability.",
					trustState: "supported" as const,
					confidence: 0.92,
					sourceCoverage: {
						sourceProfileId,
						completeness: "complete" as const,
						claimPolicy: "full_synthesis" as const,
						trust: "standard" as const,
						availableMaterial: ["text_content"],
						missingMaterial: [],
						evidenceCount: 1,
						weakened: false,
					},
					modelId: "test-model",
					promptVersion: "claim-extraction-v1",
					metadata: {},
					createdAt: now,
					updatedAt: now,
				},
				evidence: [
					{
						id: evidenceId,
						sourceProfileId,
						documentId: "doc-1",
						modality: "text" as const,
						excerpt: "Provenance protects reviewability.",
						location: { kind: "reference" as const, locator: "p1" },
						extractionMethod: "ai_extracted" as const,
						confidence: 0.95,
						modelId: "test-model",
						promptVersion: "claim-extraction-v1",
						metadata: {},
						createdAt: now,
					},
				],
			},
		],
		insights: [],
	};
}
