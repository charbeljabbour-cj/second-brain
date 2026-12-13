import { describe, expect, mock, test } from "bun:test";
import {
	ContentDraftPlatform,
	LINKEDIN_PUBLISHING_CAPABILITIES,
	PublishingAdapterErrorKind,
	PublishingPlatformConnectionStatus,
	buildPublishSnapshotPlatformPreview,
	validatePublishSnapshotForPlatform as validateSnapshotAgainstPlatformPolicy,
} from "@my-second-brain/domain";
import { err, ok } from "@my-second-brain/shared";
import type { ILLMClient } from "../ports/llm.ts";
import type { IPublishingPlatformAdapter } from "../ports/publishing.ts";
import type {
	ContentCalendarItem,
	ContentDraftRefinementMessage,
	ContentDraftVersion,
	ContentDraftWithGrounding,
	ContentIdeaWithGrounding,
	ContentMemoryItem,
	ContentPerformanceFeedback,
	ContentSeriesItem,
	ContentSeriesWithItems,
	DecisionRecord,
	IAiUsageRepository,
	ICreatorRepository,
	IDecisionRecordRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
	NewContentCalendarItem,
	NewContentDraftRefinementMessage,
	NewContentDraftWithGrounding,
	NewContentIdeaWithGrounding,
	NewContentPerformanceFeedback,
	NewContentSeries,
	NewContentSeriesItem,
	NewDecisionRecord,
	NewPublishSnapshot,
	NewPublishingAuditEventInput,
	NewPublishingJob,
	NewPublishingJobEventInput,
	NewPublishingPlatformAccount,
	PublishSnapshot,
	PublishSnapshotCancellationUpdate,
	PublishingAuditEvent,
	PublishingJob,
	PublishingJobEvent,
	PublishingJobUpdate,
	SourceProfile,
	TopicPageWithContent,
} from "../ports/repositories.ts";
import {
	addPerformanceFeedback,
	approveContentDraftForPublishing,
	assertExternalPostingAllowed,
	assignContentSeriesItem,
	cancelPublishSnapshot,
	cancelPublishingJob,
	checkContentDraftReuse,
	checkContentIdeaReuse,
	compareContentDraftVersions,
	createContentSeries,
	deleteContentDraft,
	editContentDraft,
	executeDuePublishingJobs,
	exportContentDraft,
	generateContentDraft,
	generateContentIdeasForTopicPage,
	generateContentIdeasFromHighValueTopics,
	generateSocialContentDraft,
	getContentSeries,
	getPerformanceFeedbackSummary,
	getPublishSnapshot,
	importPerformanceFeedbackCsv,
	importPublishingMetrics,
	listContentCalendar,
	listContentDraftRefinement,
	listContentDraftVersions,
	listContentSeries,
	listPerformanceFeedback,
	listPublishSnapshots,
	listPublishingJobs,
	listPublishingPlatformAccounts,
	markContentIdeaContinuation,
	mergeContentIdeas,
	planContentCalendarItem,
	previewPublishSnapshotForPlatform,
	refineContentDraft,
	refreshPublishingPlatformAccount,
	regenerateContentDraft,
	rejectContentIdea,
	reschedulePublishingJob,
	saveContentIdea,
	schedulePublishSnapshot,
	updateContentCalendarItem,
	updateContentSeries,
	validatePublishSnapshotForPlatform,
} from "../use-cases/creator.ts";

const now = new Date("2026-06-23T00:00:00Z");
const sourceProfileId = "550e8400-e29b-41d4-a716-446655440000";
const topicId = "150e8400-e29b-41d4-a716-446655440000";
const topicPageId = "250e8400-e29b-41d4-a716-446655440000";
const claimId = "650e8400-e29b-41d4-a716-446655440000";
const evidenceId = "750e8400-e29b-41d4-a716-446655440000";
const insightId = "950e8400-e29b-41d4-a716-446655440000";

const sourceProfile: SourceProfile = {
	id: sourceProfileId,
	documentId: "doc-1",
	origin: "reader",
	completeness: "complete",
	trust: "standard",
	claimPolicy: "full_synthesis",
	availableMaterial: ["metadata", "text_content"],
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
};

const topicPage = makeTopicPage();

describe("Creator use cases", () => {
	test("generates grounded Content Ideas from an on-demand Topic Page", async () => {
		const deps = createDeps();
		const result = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 2 },
			deps.generationDeps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("created");
		expect(result.value.ideasCreated).toBe(2);
		expect(result.value.ideas[0].idea.rankScore).toBeGreaterThanOrEqual(
			result.value.ideas[1].idea.rankScore,
		);
		expect(result.value.ideas[0].groundings.map((grounding) => grounding.groundingType)).toContain(
			"topic_page",
		);
		expect(deps.aiUsageCreate).toHaveBeenCalledTimes(1);
		expect(deps.aiUsageCreate.mock.calls[0]?.[0].operation).toBe("idea_generation");
	});

	test("generates Content Ideas from High-Value Topic latest pages", async () => {
		const deps = createDeps();
		const result = await generateContentIdeasFromHighValueTopics(
			{ maxTopics: 1, maxIdeasPerTopic: 2 },
			deps.generationDeps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.topicPagesUsed).toBe(1);
		expect(result.value.ideasCreated).toBe(2);
		expect(deps.findHighValueTopics).toHaveBeenCalledTimes(1);
		expect(deps.findLatestTopicPageByTopicId).toHaveBeenCalledWith(topicId);
	});

	test("skips generation when Topic Page grounding is not Creator-allowed", async () => {
		const privateProfile: SourceProfile = {
			...sourceProfile,
			privateSensitive: true,
			processingPolicy: {
				...sourceProfile.processingPolicy,
				canUseForCreator: false,
			},
		};
		const deps = createDeps({ sourceProfile: privateProfile });
		const result = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 2 },
			deps.generationDeps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("skipped");
		expect(result.value.ideasCreated).toBe(0);
		expect(deps.generateJSON).not.toHaveBeenCalled();
	});

	test("saves Content Ideas into Content Memory with an audit event", async () => {
		const deps = createDeps();
		const generated = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 1 },
			deps.generationDeps,
		);
		expect(generated.ok).toBe(true);
		if (!generated.ok) return;

		const saved = await saveContentIdea(
			{ ideaId: generated.value.ideas[0].idea.id, note: "Use this soon." },
			{ creatorRepo: deps.creatorRepo },
		);

		expect(saved.ok).toBe(true);
		if (!saved.ok) return;
		expect(saved.value.idea.idea.status).toBe("saved");
		expect(saved.value.event.eventType).toBe("saved");
		expect(saved.value.memoryItem?.sourceType).toBe("content_idea");
		expect(deps.memoryItems).toHaveLength(1);
	});

	test("checks generated ideas against Content Memory and marks intentional continuation", async () => {
		const deps = createDeps();
		const generated = unwrapOk(
			await generateContentIdeasForTopicPage({ topicPageId, maxIdeas: 1 }, deps.generationDeps),
		);
		const saved = unwrapOk(
			await saveContentIdea(
				{ ideaId: generated.ideas[0]?.idea.id ?? "" },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const priorMemory = saved.memoryItem;
		expect(priorMemory?.claimIds).toContain(claimId);
		expect(priorMemory?.evidenceIds).toContain(evidenceId);
		expect(priorMemory?.status).toBe("saved");

		const repeated = unwrapOk(
			await generateContentIdeasForTopicPage({ topicPageId, maxIdeas: 1 }, deps.generationDeps),
		);
		const repeatedIdea = repeated.ideas[0];
		const storedReuseCheck = readTestRecord(repeatedIdea?.idea.metadata["contentMemoryReuse"]);
		expect(storedReuseCheck["status"]).toBe("warn");
		expect(readTestArray(storedReuseCheck["warnings"])[0]).toContain("too close");
		expect(repeatedIdea?.idea.reviewRequired).toBe(true);

		const check = unwrapOk(
			await checkContentIdeaReuse(
				{ ideaId: repeatedIdea?.idea.id ?? "" },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(check.status).toBe("warn");
		expect(check.matches[0]?.sharedClaimIds).toEqual([claimId]);

		const marked = unwrapOk(
			await markContentIdeaContinuation(
				{
					ideaId: repeatedIdea?.idea.id ?? "",
					memoryId: priorMemory?.id ?? "",
					note: "Part two, not a duplicate.",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(marked.event.eventType).toBe("annotated");
		const continuationCheck = unwrapOk(
			await checkContentIdeaReuse(
				{ ideaId: repeatedIdea?.idea.id ?? "" },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(continuationCheck.status).toBe("intentional_continuation");
		expect(continuationCheck.warnings).toEqual([]);
	});

	test("retains rejected ideas as learning signals for future ranking", async () => {
		const deps = createDeps();
		const generated = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 1 },
			deps.generationDeps,
		);
		expect(generated.ok).toBe(true);
		if (!generated.ok) return;

		const rejected = await rejectContentIdea(
			{ ideaId: generated.value.ideas[0].idea.id, note: "Too repetitive." },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(rejected.ok).toBe(true);
		if (!rejected.ok) return;
		expect(rejected.value.idea.idea.status).toBe("rejected");

		const next = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 1 },
			deps.generationDeps,
		);
		expect(next.ok).toBe(true);
		if (!next.ok) return;
		const learningSignals = next.value.ideas[0].idea.metadata["learningSignals"] as {
			readonly rejectedSimilarity?: number;
		};
		expect(learningSignals.rejectedSimilarity ?? 0).toBeGreaterThan(0);
	});

	test("merges duplicate ideas without deleting the source idea", async () => {
		const deps = createDeps();
		const generated = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 2 },
			deps.generationDeps,
		);
		expect(generated.ok).toBe(true);
		if (!generated.ok) return;

		const merged = await mergeContentIdeas(
			{
				sourceIdeaId: generated.value.ideas[1].idea.id,
				targetIdeaId: generated.value.ideas[0].idea.id,
				note: "Same angle.",
			},
			{ creatorRepo: deps.creatorRepo },
		);

		expect(merged.ok).toBe(true);
		if (!merged.ok) return;
		expect(merged.value.idea.idea.status).toBe("merged");
		expect(merged.value.idea.idea.mergedIntoIdeaId).toBe(generated.value.ideas[0].idea.id);
		expect(merged.value.event.eventType).toBe("merged");
	});

	test("generates a grounded LinkedIn Content Draft from a saved idea", async () => {
		const deps = createDeps();
		const generated = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 1 },
			deps.generationDeps,
		);
		expect(generated.ok).toBe(true);
		if (!generated.ok) return;
		const saved = await saveContentIdea(
			{ ideaId: generated.value.ideas[0].idea.id },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(saved.ok).toBe(true);
		if (!saved.ok) return;

		const draft = await generateSocialContentDraft(
			{ ideaId: saved.value.idea.idea.id, targetFormat: "linkedin_post" },
			deps.generationDeps,
		);

		expect(draft.ok).toBe(true);
		if (!draft.ok) return;
		expect(draft.value.draft.draft.targetPlatform).toBe("linkedin");
		expect(draft.value.draft.draft.targetFormat).toBe("linkedin_post");
		expect(draft.value.draft.draft.sourceBackedClaims).toContain(
			"Provenance supports reviewable generated knowledge.",
		);
		expect(draft.value.draft.groundings.map((grounding) => grounding.groundingType)).toEqual(
			expect.arrayContaining(["content_idea", "claim", "evidence"]),
		);
		expect(draft.value.memoryItem.sourceType).toBe("content_draft");
		expect(deps.memoryItems.some((item) => item.sourceType === "content_draft")).toBe(true);
		expect(deps.aiUsageCreate.mock.calls.map((call) => call[0].operation)).toContain(
			"draft_generation",
		);
	});

	test("generates different social draft formats for X post and thread", async () => {
		const deps = createDeps();
		const generated = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 1 },
			deps.generationDeps,
		);
		expect(generated.ok).toBe(true);
		if (!generated.ok) return;
		const saved = await saveContentIdea(
			{ ideaId: generated.value.ideas[0].idea.id },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(saved.ok).toBe(true);
		if (!saved.ok) return;

		const xPost = await generateSocialContentDraft(
			{ ideaId: saved.value.idea.idea.id, targetFormat: "x_post" },
			deps.generationDeps,
		);
		const xThread = await generateSocialContentDraft(
			{ ideaId: saved.value.idea.idea.id, targetFormat: "x_thread" },
			deps.generationDeps,
		);

		expect(xPost.ok).toBe(true);
		expect(xThread.ok).toBe(true);
		if (!(xPost.ok && xThread.ok)) return;
		expect(xPost.value.draft.draft.targetFormat).toBe("x_post");
		expect(xPost.value.draft.draft.body.length).toBeLessThanOrEqual(280);
		expect(xThread.value.draft.draft.targetFormat).toBe("x_thread");
		expect(xThread.value.draft.draft.body).toContain("\n\n");
	});

	test("checks draft generation against prior drafts and reused evidence", async () => {
		const deps = createDeps();
		const firstDraft = await createSavedDraftForTest(deps);
		const secondDraft = unwrapOk(
			await generateContentDraft(
				{
					ideaId: firstDraft.draft.draft.contentIdeaId,
					targetFormat: "linkedin_post",
				},
				deps.generationDeps,
			),
		);
		expect(secondDraft.warnings.some((warning) => warning.includes("too close"))).toBe(true);
		expect(secondDraft.draft.draft.reviewRequired).toBe(true);
		const check = unwrapOk(
			await checkContentDraftReuse(
				{ draftId: secondDraft.draft.draft.id },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(check.status).toBe("warn");
		expect(check.matches[0]?.sharedEvidenceIds).toEqual([evidenceId]);

		const priorDraftMemory = deps.memoryItems.find(
			(item) => item.sourceType === "content_draft" && item.sourceId === firstDraft.draft.draft.id,
		);
		const continuationCheck = unwrapOk(
			await checkContentDraftReuse(
				{
					draftId: secondDraft.draft.draft.id,
					intentionalContinuationOfMemoryId: priorDraftMemory?.id ?? "",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(continuationCheck.status).toBe("intentional_continuation");
	});

	test("creates, edits, orders, and summarizes Content Series planning", async () => {
		const deps = createDeps();
		const generated = unwrapOk(
			await generateContentIdeasForTopicPage({ topicPageId, maxIdeas: 1 }, deps.generationDeps),
		);
		const saved = unwrapOk(
			await saveContentIdea(
				{ ideaId: generated.ideas[0]?.idea.id ?? "" },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const created = unwrapOk(
			await createContentSeries(
				{
					title: "Provenance launch arc",
					thesis: "Provenance should be treated as product infrastructure.",
					arc: "Start with the concept, publish a grounded draft, then extend the examples.",
					audience: "technical_builder",
					platformMix: ["linkedin_post", "x_thread"],
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(created.series.series.title).toBe("Provenance launch arc");
		expect(created.summary.gaps).toContain("Series has no planned sequence.");

		const edited = unwrapOk(
			await updateContentSeries(
				{
					seriesId: created.series.series.id,
					title: "Provenance systems arc",
					thesis: "Provenance systems make generated knowledge reviewable.",
					arc: "Teach the principle, show the implementation, then extend the checklist.",
					audience: "technical_builder",
					platformMix: ["linkedin_post", "internal_training_outline"],
					status: "active",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(edited.series.series.title).toBe("Provenance systems arc");
		expect(edited.series.series.platformMix).toEqual([
			"linkedin_post",
			"internal_training_outline",
		]);

		const withIdea = unwrapOk(
			await assignContentSeriesItem(
				{
					seriesId: edited.series.series.id,
					itemType: "content_idea",
					itemId: saved.idea.idea.id,
					position: 1,
					plannedAngle: "teach",
					note: "Opening idea.",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(withIdea.series.items.map((item) => item.position)).toEqual([1]);
		expect(withIdea.summary.upcomingClaimIds).toEqual([claimId]);

		const firstDraft = unwrapOk(
			await generateContentDraft(
				{ ideaId: saved.idea.idea.id, targetFormat: "linkedin_post" },
				deps.generationDeps,
			),
		);
		const withDraft = unwrapOk(
			await assignContentSeriesItem(
				{
					seriesId: edited.series.series.id,
					itemType: "content_draft",
					itemId: firstDraft.draft.draft.id,
					position: 2,
					plannedAngle: "teach",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(withDraft.series.items.map((item) => `${item.position}:${item.itemType}`)).toEqual([
			"1:content_idea",
			"2:content_draft",
		]);
		expect(withDraft.summary.coveredClaimIds).toEqual([claimId]);
		expect(withDraft.summary.relatedTopicIds).toEqual([topicId]);

		const secondDraft = unwrapOk(
			await generateContentDraft(
				{ ideaId: saved.idea.idea.id, targetFormat: "linkedin_post" },
				deps.generationDeps,
			),
		);
		const reuseCheck = readTestRecord(secondDraft.draft.draft.metadata["contentMemoryReuse"]);
		expect(reuseCheck["status"]).toBe("intentional_continuation");
		expect(secondDraft.warnings.some((warning) => warning.includes("too close"))).toBe(false);

		const detail = unwrapOk(
			await getContentSeries(
				{ seriesId: edited.series.series.id },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(detail.series.items).toHaveLength(2);
		const list = unwrapOk(
			await listContentSeries({ limit: 10, offset: 0 }, { creatorRepo: deps.creatorRepo }),
		);
		expect(list.total).toBe(1);
		expect(list.items[0]?.summary.coveredClaimIds).toEqual([claimId]);

		const ideaMemory = deps.memoryItems.find(
			(item) => item.sourceType === "content_idea" && item.sourceId === saved.idea.idea.id,
		);
		const draftMemory = deps.memoryItems.find(
			(item) => item.sourceType === "content_draft" && item.sourceId === firstDraft.draft.draft.id,
		);
		expect(readTestRecord(ideaMemory?.metadata["contentSeries"])["seriesId"]).toBe(
			edited.series.series.id,
		);
		expect(readTestRecord(draftMemory?.metadata["contentSeries"])["seriesId"]).toBe(
			edited.series.series.id,
		);
	});

	test("plans Content Calendar items with reuse visibility and continuity suggestions", async () => {
		const deps = createDeps();
		const generated = unwrapOk(
			await generateContentIdeasForTopicPage({ topicPageId, maxIdeas: 2 }, deps.generationDeps),
		);
		const savedOne = unwrapOk(
			await saveContentIdea(
				{ ideaId: generated.ideas[0]?.idea.id ?? "" },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const savedTwo = unwrapOk(
			await saveContentIdea(
				{ ideaId: generated.ideas[1]?.idea.id ?? "" },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const series = unwrapOk(
			await createContentSeries(
				{
					title: "Calendar provenance arc",
					thesis: "Calendar planning should preserve claim reuse.",
					arc: "Plan the first idea, then continue with the checklist.",
					audience: "technical_builder",
					platformMix: ["linkedin_post", "x_thread"],
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		unwrapOk(
			await assignContentSeriesItem(
				{
					seriesId: series.series.series.id,
					itemType: "content_idea",
					itemId: savedOne.idea.idea.id,
					position: 1,
					plannedAngle: "teach",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		unwrapOk(
			await assignContentSeriesItem(
				{
					seriesId: series.series.series.id,
					itemType: "content_idea",
					itemId: savedTwo.idea.idea.id,
					position: 2,
					plannedAngle: "checklist",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const plannedIdea = unwrapOk(
			await planContentCalendarItem(
				{
					itemType: "content_idea",
					itemId: savedOne.idea.idea.id,
					plannedDate: "2026-07-01T09:00:00Z",
					contentSeriesId: series.series.series.id,
					targetPlatform: "linkedin",
					status: "selected",
					approvalState: "not_reviewed",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(plannedIdea.sourceClaimIds).toEqual([claimId]);
		expect(plannedIdea.seriesTitle).toBe("Calendar provenance arc");

		const draft = unwrapOk(
			await generateContentDraft(
				{ ideaId: savedOne.idea.idea.id, targetFormat: "linkedin_post" },
				deps.generationDeps,
			),
		);
		const plannedDraft = unwrapOk(
			await planContentCalendarItem(
				{
					itemType: "content_draft",
					itemId: draft.draft.draft.id,
					plannedDate: "2026-07-03T09:00:00Z",
					targetPlatform: "linkedin",
					status: "ready_for_review",
					approvalState: "needs_review",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(plannedDraft.sourceEvidenceIds).toEqual([evidenceId]);

		const updated = unwrapOk(
			await updateContentCalendarItem(
				{
					calendarItemId: plannedDraft.item.id,
					status: "scheduled",
					approvalState: "publishing_approval_required",
					note: "Wait for Publishing Approval before posting.",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(updated.item.status).toBe("scheduled");
		expect(updated.item.approvalState).toBe("publishing_approval_required");

		const calendar = unwrapOk(
			await listContentCalendar(
				{
					plannedFrom: "2026-07-01T00:00:00Z",
					plannedTo: "2026-07-31T23:59:59Z",
					topicId,
					limit: 20,
					offset: 0,
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(calendar.items.total).toBe(2);
		expect(calendar.reuse.repeatedClaimIds).toEqual([claimId]);
		expect(calendar.reuse.repeatedEvidenceIds).toEqual([evidenceId]);
		expect(calendar.suggestedSlots.some((slot) => slot.itemId === savedTwo.idea.idea.id)).toBe(
			true,
		);

		const ideaMemory = deps.memoryItems.find(
			(item) => item.sourceType === "content_idea" && item.sourceId === savedOne.idea.idea.id,
		);
		expect(readTestRecord(ideaMemory?.metadata["contentCalendar"])["calendarItemId"]).toBe(
			plannedIdea.item.id,
		);
	});

	test("creates immutable Publishing Approval snapshots and marks edited approvals stale", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);
		const approvedDraft = unwrapOk(
			await editContentDraft(
				{
					draftId: draft.draft.draft.id,
					status: "approved",
					changeSummary: "Internal approval.",
					actorId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const planned = unwrapOk(
			await planContentCalendarItem(
				{
					itemType: "content_draft",
					itemId: approvedDraft.draft.draft.id,
					plannedDate: "2026-07-03T09:00:00Z",
					targetPlatform: "linkedin",
					status: "ready_for_review",
					approvalState: "publishing_approval_required",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);

		const approval = unwrapOk(
			await approveContentDraftForPublishing(
				{
					draftId: approvedDraft.draft.draft.id,
					targetPlatform: "linkedin",
					approverId: "owner-1",
					approvalNote: "Ready for external posting.",
					mediaRefs: ["asset-1"],
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);

		expect(approval.snapshot.contentDraftVersionId).toBe(approvedDraft.version.id);
		expect(approval.snapshot.sourceDraftVersion).toBe(2);
		expect(approval.snapshot.finalText).toBe(approvedDraft.version.body);
		expect(approval.snapshot.mediaRefs).toEqual(["asset-1"]);
		expect(approval.auditEvents.map((event) => event.eventType)).toEqual([
			"snapshot_created",
			"approval_granted",
		]);
		expect(approval.calendarItem?.id).toBe(planned.item.id);
		expect(approval.calendarItem?.approvalState).toBe("publishing_approved");
		const approvalMetadata = readTestRecord(approval.draft.draft.metadata["publishingApproval"]);
		expect(approvalMetadata["latestSnapshotId"]).toBe(approval.snapshot.id);
		expect(approvalMetadata["status"]).toBe("approved");

		const duplicate = await approveContentDraftForPublishing(
			{
				draftId: approvedDraft.draft.draft.id,
				targetPlatform: "linkedin",
				approverId: "owner-1",
			},
			{ creatorRepo: deps.creatorRepo },
		);
		expect(duplicate.ok).toBe(false);
		if (duplicate.ok) return;
		expect(duplicate.error.message).toContain("already exists");

		const edited = unwrapOk(
			await editContentDraft(
				{
					draftId: approvedDraft.draft.draft.id,
					body: `${approvedDraft.version.body}\n\nNew post-approval section.`,
					changeSummary: "Changed after approval.",
					actorId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const staleApproval = readTestRecord(edited.draft.draft.metadata["publishingApproval"]);
		expect(staleApproval["latestSnapshotId"]).toBe(approval.snapshot.id);
		expect(staleApproval["staleAfterDraftEdit"]).toBe(true);

		const detail = unwrapOk(
			await getPublishSnapshot(
				{ snapshotId: approval.snapshot.id },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(detail.snapshot.finalText).toBe(approvedDraft.version.body);
		expect(detail.snapshot.finalText).not.toContain("New post-approval section.");
		expect(detail.auditEvents).toHaveLength(2);
		const listed = unwrapOk(
			await listPublishSnapshots(
				{ filters: { contentDraftId: approvedDraft.draft.draft.id } },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(listed.total).toBe(1);
		expect(listed.items[0]?.id).toBe(approval.snapshot.id);
	});

	test("validates and previews approved snapshots through publishing platform adapters", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);
		const approvedDraft = unwrapOk(
			await editContentDraft(
				{
					draftId: draft.draft.draft.id,
					status: "approved",
					changeSummary: "Internal approval.",
					actorId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const approval = unwrapOk(
			await approveContentDraftForPublishing(
				{
					draftId: approvedDraft.draft.draft.id,
					targetPlatform: "linkedin",
					approverId: "owner-1",
					mediaRefs: ["image:asset-1"],
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);

		const refreshed = unwrapOk(
			await refreshPublishingPlatformAccount({ platform: "linkedin" }, deps.publishingPlatformDeps),
		);
		expect(refreshed.connectionStatus).toBe("connected");
		expect(JSON.stringify(refreshed.metadata)).not.toContain("token");

		const accounts = unwrapOk(
			await listPublishingPlatformAccounts(
				{ filters: { platform: "linkedin" } },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(accounts.items[0]?.accountKey).toBe("owner-linkedin");

		const validation = unwrapOk(
			await validatePublishSnapshotForPlatform(
				{ snapshotId: approval.snapshot.id, targetPlatform: "linkedin" },
				deps.publishingPlatformDeps,
			),
		);
		expect(validation.validation.valid).toBe(true);
		expect(validation.account?.connectionStatus).toBe("connected");
		expect(validation.validation.remainingCharacters).toBeGreaterThan(0);

		const preview = unwrapOk(
			await previewPublishSnapshotForPlatform(
				{ snapshotId: approval.snapshot.id, targetPlatform: "linkedin" },
				deps.publishingPlatformDeps,
			),
		);
		expect(preview.preview.displayName).toBe("LinkedIn");
		expect(preview.preview.text).toBe(approval.snapshot.finalText);
		expect(JSON.stringify(preview.preview.payload)).not.toContain("LINKEDIN_ACCESS_TOKEN");
	});

	test("schedules, reschedules, and cancels approved publish snapshots", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);
		const approvedDraft = unwrapOk(
			await editContentDraft(
				{
					draftId: draft.draft.draft.id,
					status: "approved",
					changeSummary: "Internal approval.",
					actorId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const approval = unwrapOk(
			await approveContentDraftForPublishing(
				{
					draftId: approvedDraft.draft.draft.id,
					targetPlatform: "linkedin",
					approverId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);

		const scheduled = unwrapOk(
			await schedulePublishSnapshot(
				{
					snapshotId: approval.snapshot.id,
					scheduledFor: "2026-06-24T09:00:00Z",
					actorId: "owner-1",
					now,
				},
				deps.publishingPlatformDeps,
			),
		);
		expect(scheduled.job.status).toBe("scheduled");
		expect(scheduled.events.map((event) => event.eventType)).toContain("scheduled");

		const listed = unwrapOk(
			await listPublishingJobs(
				{ filters: { publishSnapshotId: approval.snapshot.id } },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(listed.items[0]?.id).toBe(scheduled.job.id);

		const rescheduled = unwrapOk(
			await reschedulePublishingJob(
				{
					jobId: scheduled.job.id,
					scheduledFor: "2026-06-25T10:30:00Z",
					actorId: "owner-1",
					note: "Move to next slot.",
					now,
				},
				deps.publishingPlatformDeps,
			),
		);
		expect(rescheduled.job.scheduledFor.toISOString()).toBe("2026-06-25T10:30:00.000Z");
		expect(rescheduled.events[0]?.eventType).toBe("rescheduled");
		expect(deps.creatorRepo.updatePublishingJob).toHaveBeenLastCalledWith(
			scheduled.job.id,
			expect.anything(),
			expect.anything(),
			"scheduled",
		);

		const cancelled = unwrapOk(
			await cancelPublishingJob(
				{
					jobId: scheduled.job.id,
					actorId: "owner-1",
					reason: "Owner changed timing.",
					now,
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(cancelled.job.status).toBe("cancelled");
		expect(cancelled.events[0]?.eventType).toBe("cancelled");
		expect(deps.creatorRepo.updatePublishingJob).toHaveBeenLastCalledWith(
			scheduled.job.id,
			expect.anything(),
			expect.anything(),
			"scheduled",
		);
	});

	test("auto-posts due publishing jobs once and stores platform result", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);
		const approvedDraft = unwrapOk(
			await editContentDraft(
				{
					draftId: draft.draft.draft.id,
					status: "approved",
					changeSummary: "Internal approval.",
					actorId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const approval = unwrapOk(
			await approveContentDraftForPublishing(
				{
					draftId: approvedDraft.draft.draft.id,
					targetPlatform: "linkedin",
					approverId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		unwrapOk(
			await schedulePublishSnapshot(
				{
					snapshotId: approval.snapshot.id,
					scheduledFor: "2026-06-23T00:01:00Z",
					actorId: "owner-1",
					now,
				},
				deps.publishingPlatformDeps,
			),
		);

		const posted = unwrapOk(
			await executeDuePublishingJobs({ now: "2026-06-23T00:02:00Z" }, deps.publishingPlatformDeps),
		);
		expect(posted.scanned).toBe(1);
		expect(posted.posted).toBe(1);
		expect(posted.results[0]?.job.status).toBe("posted");
		expect(posted.results[0]?.job.platformPostId).toBe(`post-${approval.snapshot.id}`);

		const duplicateScan = unwrapOk(
			await executeDuePublishingJobs({ now: "2026-06-23T00:03:00Z" }, deps.publishingPlatformDeps),
		);
		expect(duplicateScan.scanned).toBe(0);
	});

	test("imports platform metrics into snapshot Performance Feedback and Content Memory", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);
		const approvedDraft = unwrapOk(
			await editContentDraft(
				{
					draftId: draft.draft.draft.id,
					status: "approved",
					changeSummary: "Internal approval.",
					actorId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const approval = unwrapOk(
			await approveContentDraftForPublishing(
				{
					draftId: approvedDraft.draft.draft.id,
					targetPlatform: "linkedin",
					approverId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		unwrapOk(
			await schedulePublishSnapshot(
				{
					snapshotId: approval.snapshot.id,
					scheduledFor: "2026-06-23T00:01:00Z",
					actorId: "owner-1",
					now,
				},
				deps.publishingPlatformDeps,
			),
		);
		unwrapOk(
			await executeDuePublishingJobs({ now: "2026-06-23T00:02:00Z" }, deps.publishingPlatformDeps),
		);

		const imported = unwrapOk(
			await importPublishingMetrics({ now: "2026-06-23T00:10:00Z" }, deps.publishingPlatformDeps),
		);

		expect(imported.scanned).toBe(1);
		expect(imported.imported).toBe(1);
		const feedback = imported.results[0]?.feedback;
		expect(feedback?.targetType).toBe("publish_snapshot");
		expect(feedback?.publishSnapshotId).toBe(approval.snapshot.id);
		expect(feedback?.contentDraftId).toBe(approval.snapshot.contentDraftId);
		expect(feedback?.contentIdeaId).toBe(approval.snapshot.contentIdeaId);
		expect(feedback?.platform).toBe("linkedin");
		expect(feedback?.impressions).toBe(1200);
		expect(feedback?.engagements).toBe(180);
		expect(feedback?.saves).toBe(22);
		expect(feedback?.comments).toBe(14);
		expect(feedback?.replies).toBe(3);
		expect(feedback?.clicks).toBe(41);
		expect(feedback?.topicIds).toContain(topicId);
		expect(feedback?.claimIds).toContain(claimId);
		expect(feedback?.evidenceIds).toContain(evidenceId);

		const summary = unwrapOk(
			await getPerformanceFeedbackSummary(
				{ filters: { publishSnapshotId: approval.snapshot.id } },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(summary.totalFeedback).toBe(1);
		expect(summary.byPlatform[0]?.key).toBe("linkedin");
		expect(summary.byPlatform[0]?.totalImpressions).toBe(1200);
		expect(summary.byFormat[0]?.key).toBe("linkedin_post");

		const draftMemory = deps.memoryItems.find(
			(item) =>
				item.sourceType === "content_draft" && item.sourceId === approval.snapshot.contentDraftId,
		);
		expect(draftMemory).toBeDefined();
		const feedbackMemory = readTestRecord(draftMemory?.metadata["performanceFeedback"]);
		expect(feedbackMemory["lastFeedbackId"]).toBe(feedback?.id);
		expect(feedbackMemory["source"]).toBe("platform_import");

		const events = unwrapOk(
			await deps.creatorRepo.findPublishingJobEventsByJobId(imported.results[0]?.job.id ?? ""),
		);
		expect(events.map((event) => event.eventType)).toContain("metrics_import_started");
		expect(events.map((event) => event.eventType)).toContain("metrics_imported");
	});

	test("keeps metric import failures observable and retryable without changing posted jobs", async () => {
		const deps = createDeps({
			publishingAdapter: createTestPublishingAdapter({
				metricsError: {
					kind: PublishingAdapterErrorKind.retryableFailure,
					message: "LinkedIn analytics temporarily unavailable.",
					retryable: true,
				},
			}),
		});
		const draft = await createSavedDraftForTest(deps);
		const approvedDraft = unwrapOk(
			await editContentDraft(
				{
					draftId: draft.draft.draft.id,
					status: "approved",
					changeSummary: "Internal approval.",
					actorId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const approval = unwrapOk(
			await approveContentDraftForPublishing(
				{
					draftId: approvedDraft.draft.draft.id,
					targetPlatform: "linkedin",
					approverId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		unwrapOk(
			await schedulePublishSnapshot(
				{
					snapshotId: approval.snapshot.id,
					scheduledFor: "2026-06-23T00:01:00Z",
					actorId: "owner-1",
					now,
				},
				deps.publishingPlatformDeps,
			),
		);
		unwrapOk(
			await executeDuePublishingJobs({ now: "2026-06-23T00:02:00Z" }, deps.publishingPlatformDeps),
		);

		const imported = unwrapOk(
			await importPublishingMetrics({ now: "2026-06-23T00:10:00Z" }, deps.publishingPlatformDeps),
		);

		expect(imported.retryScheduled).toBe(1);
		expect(imported.results[0]?.outcome).toBe("retry_scheduled");
		expect(imported.results[0]?.job.status).toBe("posted");
		expect(imported.results[0]?.feedback).toBeNull();
		expect(deps.performanceFeedback).toHaveLength(0);
		const metricsImport = readTestRecord(imported.results[0]?.job.metadata["metricsImport"]);
		expect(metricsImport["status"]).toBe("retrying");
		expect(metricsImport["attemptCount"]).toBe(1);
		expect(metricsImport["lastErrorMessage"]).toBe("LinkedIn analytics temporarily unavailable.");
		expect(typeof metricsImport["nextAttemptAt"]).toBe("string");

		const events = unwrapOk(
			await deps.creatorRepo.findPublishingJobEventsByJobId(imported.results[0]?.job.id ?? ""),
		);
		expect(events.map((event) => event.eventType)).toContain("metrics_import_failed");
		expect(events.map((event) => event.eventType)).toContain("metrics_retry_scheduled");
	});

	test("skips posting when an overlapping scan already claimed the due job", async () => {
		const deps = createDeps({ claimPublishingJobReturnsNull: true });
		const draft = await createSavedDraftForTest(deps);
		const approvedDraft = unwrapOk(
			await editContentDraft(
				{
					draftId: draft.draft.draft.id,
					status: "approved",
					changeSummary: "Internal approval.",
					actorId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const approval = unwrapOk(
			await approveContentDraftForPublishing(
				{
					draftId: approvedDraft.draft.draft.id,
					targetPlatform: "linkedin",
					approverId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		unwrapOk(
			await schedulePublishSnapshot(
				{
					snapshotId: approval.snapshot.id,
					scheduledFor: "2026-06-23T00:01:00Z",
					actorId: "owner-1",
					now,
				},
				deps.publishingPlatformDeps,
			),
		);

		const result = unwrapOk(
			await executeDuePublishingJobs({ now: "2026-06-23T00:02:00Z" }, deps.publishingPlatformDeps),
		);
		expect(result.scanned).toBe(1);
		expect(result.skipped).toBe(1);
		expect(result.results[0]?.outcome).toBe("duplicate_skipped");
		expect(deps.publishingAdapter.publishSnapshot).not.toHaveBeenCalled();
	});

	test("schedules retry for transient publishing adapter failures", async () => {
		const deps = createDeps({
			publishingAdapter: createTestPublishingAdapter({
				publishError: {
					kind: PublishingAdapterErrorKind.retryableFailure,
					message: "Temporary platform outage.",
					retryable: true,
				},
			}),
		});
		const draft = await createSavedDraftForTest(deps);
		const approvedDraft = unwrapOk(
			await editContentDraft(
				{
					draftId: draft.draft.draft.id,
					status: "approved",
					changeSummary: "Internal approval.",
					actorId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		const approval = unwrapOk(
			await approveContentDraftForPublishing(
				{
					draftId: approvedDraft.draft.draft.id,
					targetPlatform: "linkedin",
					approverId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		unwrapOk(
			await schedulePublishSnapshot(
				{
					snapshotId: approval.snapshot.id,
					scheduledFor: "2026-06-23T00:01:00Z",
					actorId: "owner-1",
					now,
				},
				deps.publishingPlatformDeps,
			),
		);

		const result = unwrapOk(
			await executeDuePublishingJobs({ now: "2026-06-23T00:02:00Z" }, deps.publishingPlatformDeps),
		);
		expect(result.retryScheduled).toBe(1);
		expect(result.results[0]?.job.status).toBe("retrying");
		expect(result.results[0]?.job.lastErrorMessage).toBe("Temporary platform outage.");
	});

	test("blocks external posting without an active approved publish snapshot", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);
		const approvedDraft = unwrapOk(
			await editContentDraft(
				{
					draftId: draft.draft.draft.id,
					status: "approved",
					changeSummary: "Internal approval.",
					actorId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		unwrapOk(
			await planContentCalendarItem(
				{
					itemType: "content_draft",
					itemId: approvedDraft.draft.draft.id,
					plannedDate: "2026-07-03T09:00:00Z",
					targetPlatform: "linkedin",
					status: "ready_for_review",
					approvalState: "publishing_approval_required",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);

		const missing = await assertExternalPostingAllowed(
			{ snapshotId: "missing-snapshot", targetPlatform: "linkedin" },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(missing.ok).toBe(false);
		if (missing.ok) return;
		expect(missing.error.message).toContain("not found");

		const approval = unwrapOk(
			await approveContentDraftForPublishing(
				{
					draftId: approvedDraft.draft.draft.id,
					targetPlatform: "linkedin",
					approverId: "owner-1",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(
			unwrapOk(
				await assertExternalPostingAllowed(
					{ snapshotId: approval.snapshot.id, targetPlatform: "linkedin" },
					{ creatorRepo: deps.creatorRepo },
				),
			).id,
		).toBe(approval.snapshot.id);

		const wrongPlatform = await assertExternalPostingAllowed(
			{ snapshotId: approval.snapshot.id, targetPlatform: "x" },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(wrongPlatform.ok).toBe(false);
		if (wrongPlatform.ok) return;
		expect(wrongPlatform.error.message).toContain("platform");

		const cancellation = unwrapOk(
			await cancelPublishSnapshot(
				{
					snapshotId: approval.snapshot.id,
					actorId: "owner-2",
					reason: "Source changed after approval.",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(cancellation.snapshot.status).toBe("cancelled");
		expect(cancellation.auditEvents[0]?.eventType).toBe("approval_cancelled");
		expect(cancellation.auditEvents[0]?.previousStatus).toBe("approved");
		expect(cancellation.auditEvents[0]?.newStatus).toBe("cancelled");
		expect(cancellation.calendarItem?.approvalState).toBe("publishing_approval_required");

		const afterCancellation = await assertExternalPostingAllowed(
			{ snapshotId: approval.snapshot.id, targetPlatform: "linkedin" },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(afterCancellation.ok).toBe(false);
		if (afterCancellation.ok) return;
		expect(afterCancellation.error.message).toContain("approved publish snapshot");
	});

	test("captures Performance Feedback summaries and recommendation inputs", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);
		const feedback = unwrapOk(
			await addPerformanceFeedback(
				{
					targetType: "content_draft",
					targetId: draft.draft.draft.id,
					impressions: 1000,
					saves: 40,
					comments: 20,
					replies: 10,
					clicks: 35,
					platformUrl: "https://www.linkedin.com/feed/update/urn:li:activity:1",
					qualitativeNote: "Strong practical comments from technical builders.",
					actorId: "owner",
				},
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(feedback.targetType).toBe("content_draft");
		expect(feedback.contentIdeaId).toBe(draft.draft.draft.contentIdeaId);
		expect(feedback.topicIds).toEqual([topicId]);
		expect(feedback.claimIds).toEqual([claimId]);
		expect(feedback.evidenceIds).toEqual([evidenceId]);
		expect(feedback.outcomeScore).toBeGreaterThan(0.6);

		const csv = [
			"targetType,targetId,topicIds,angleType,platform,format,impressions,saves,comments,qualitativeNote,outcomeScore",
			`topic,${topicId},${topicId},teach,linkedin,linkedin_post,500,5,1,"Weak save rate.",0.25`,
		].join("\n");
		const imported = unwrapOk(
			await importPerformanceFeedbackCsv({ csvText: csv }, { creatorRepo: deps.creatorRepo }),
		);
		expect(imported.importedCount).toBe(1);
		expect(imported.failedCount).toBe(0);
		expect(imported.imported[0]?.source).toBe("csv_import");

		const list = unwrapOk(
			await listPerformanceFeedback(
				{ limit: 20, offset: 0, filters: { topicId } },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(list.total).toBe(2);

		const summary = unwrapOk(
			await getPerformanceFeedbackSummary(
				{ filters: { topicId } },
				{ creatorRepo: deps.creatorRepo },
			),
		);
		expect(summary.totalFeedback).toBe(2);
		expect(summary.byTopic[0]?.key).toBe(topicId);
		expect(summary.byAngle.some((item) => item.key === "teach")).toBe(true);
		expect(summary.byPlatform.some((item) => item.key === "linkedin")).toBe(true);
		expect(summary.recommendations.some((item) => item.kind === "topic")).toBe(true);

		const draftMemory = deps.memoryItems.find(
			(item) => item.sourceType === "content_draft" && item.sourceId === draft.draft.draft.id,
		);
		expect(readTestRecord(draftMemory?.metadata["performanceFeedback"])["lastFeedbackId"]).toBe(
			feedback.id,
		);
	});

	test("generates article, training, talk, and presentation draft structures", async () => {
		const deps = createDeps();
		const generated = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 1 },
			deps.generationDeps,
		);
		expect(generated.ok).toBe(true);
		if (!generated.ok) return;
		const saved = await saveContentIdea(
			{ ideaId: generated.value.ideas[0].idea.id },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(saved.ok).toBe(true);
		if (!saved.ok) return;

		const formats = [
			"long_form_article_outline",
			"internal_training_outline",
			"conference_talk_outline",
			"presentation_narrative",
			"slide_by_slide_outline",
		] as const;
		const results = [];
		for (const targetFormat of formats) {
			const result = await generateContentDraft(
				{ ideaId: saved.value.idea.idea.id, targetFormat },
				deps.generationDeps,
			);
			expect(result.ok).toBe(true);
			if (result.ok) results.push(result.value);
		}

		expect(results).toHaveLength(5);
		expect(results.every((result) => result.draft.draft.targetPlatform === "internal")).toBe(true);
		expect(results.map((result) => result.draft.draft.targetFormat)).toEqual([...formats]);
		expect(results[0]?.draft.groundings.map((grounding) => grounding.groundingType)).toEqual(
			expect.arrayContaining([
				"content_idea",
				"claim",
				"evidence",
				"topic",
				"topic_page",
				"tension",
			]),
		);
		expect(results[0]?.draft.draft.warnings).toContain(
			'Section "Speculative application" lacks enough source grounding.',
		);
	});

	test("marks generated drafts for review when the grounding-risk decision is medium risk", async () => {
		const deps = createDeps({
			creatorGroundingRiskDecision: {
				riskLevel: "medium",
				approvalRequired: true,
				groundingIssues: ["One source-backed claim overstates the evidence."],
				warnings: ["Keep speculative commentary separate before publishing."],
				confidence: 0.9,
				rationale: "The draft is useful but needs review before external publishing.",
			},
		});
		const generated = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 1 },
			deps.generationDeps,
		);
		expect(generated.ok).toBe(true);
		if (!generated.ok) return;
		const saved = await saveContentIdea(
			{ ideaId: generated.value.ideas[0].idea.id },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(saved.ok).toBe(true);
		if (!saved.ok) return;

		const draft = await generateContentDraft(
			{ ideaId: saved.value.idea.idea.id, targetFormat: "linkedin_post" },
			deps.generationDeps,
		);

		expect(draft.ok).toBe(true);
		if (!draft.ok) return;
		expect(draft.value.draft.draft.status).toBe("needs_review");
		expect(draft.value.draft.draft.reviewRequired).toBe(true);
		expect(draft.value.draft.draft.reviewReason).not.toBeNull();
		expect(draft.value.draft.draft.warnings).toContain(
			"One source-backed claim overstates the evidence.",
		);
		expect(readTestRecord(draft.value.draft.draft.metadata["creatorGroundingRisk"])).toEqual(
			expect.objectContaining({
				decisionRecordId: "decision-1",
				riskLevel: "medium",
			}),
		);
	});

	test("deletes a Content Draft and clears it from Content Memory", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);
		const draftId = draft.draft.draft.id;

		expect(
			deps.memoryItems.some(
				(item) => item.sourceType === "content_draft" && item.sourceId === draftId,
			),
		).toBe(true);

		const deleted = await deleteContentDraft({ draftId }, { creatorRepo: deps.creatorRepo });
		const deletedValue = unwrapOk(deleted);
		expect(deletedValue.draftId).toBe(draftId);

		// The Content Memory entry must go, or the deleted draft keeps raising
		// reuse warnings against pieces that are still alive.
		expect(
			deps.memoryItems.some(
				(item) => item.sourceType === "content_draft" && item.sourceId === draftId,
			),
		).toBe(false);

		const versions = await listContentDraftVersions({ draftId }, { creatorRepo: deps.creatorRepo });
		expect(versions.ok).toBe(false);
	});

	test("refuses to delete a Content Draft that is approved for publishing", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);
		const draftId = draft.draft.draft.id;

		await editContentDraft(
			{ draftId, status: "approved", changeSummary: "Ready." },
			{ creatorRepo: deps.creatorRepo },
		);
		const approved = await approveContentDraftForPublishing(
			{ draftId, targetPlatform: "linkedin", approverId: "owner" },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(approved.ok).toBe(true);

		const deleted = await deleteContentDraft({ draftId }, { creatorRepo: deps.creatorRepo });
		expect(deleted.ok).toBe(false);
		if (deleted.ok) return;
		expect(deleted.error.message).toContain("Cancel the publishing approval");
	});

	test("reports a missing Content Draft rather than reporting a delete", async () => {
		const deps = createDeps();
		const deleted = await deleteContentDraft(
			{ draftId: "draft-does-not-exist" },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(deleted.ok).toBe(false);
	});

	test("refines a Content Draft into a proposal without saving it", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);
		const draftId = draft.draft.draft.id;
		const originalBody = draft.draft.draft.body;

		const refined = await refineContentDraft(
			{ draftId, instruction: "Tighten the opening.", actorId: "owner-1" },
			deps.generationDeps,
		);
		const refinedValue = unwrapOk(refined);

		expect(refinedValue.proposal).not.toBeNull();
		expect(refinedValue.proposal?.body).toBe(
			"Refined draft body that still cites the same claims.",
		);
		expect(refinedValue.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
		expect(refinedValue.messages[1]?.proposedBody).toBe(refinedValue.proposal?.body);

		// The stored draft is untouched: saving is a separate, deliberate act.
		const stored = await deps.creatorRepo.findDraftById(draftId);
		expect(unwrapOk(stored)?.draft.body).toBe(originalBody);

		const conversation = await listContentDraftRefinement(
			{ draftId },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(unwrapOk(conversation)).toHaveLength(2);
		expect(deps.aiUsageCreate.mock.calls.at(-1)?.[0].operation).toBe("draft_refinement");
	});

	test("records an answer with no proposal when the draft is unchanged", async () => {
		const deps = createDeps({
			refinementResponse: { reply: "Both claims are backed by evidence E1." },
		});
		const draft = await createSavedDraftForTest(deps);

		const refined = await refineContentDraft(
			{ draftId: draft.draft.draft.id, instruction: "Which parts are unsupported?" },
			deps.generationDeps,
		);
		const refinedValue = unwrapOk(refined);

		expect(refinedValue.proposal).toBeNull();
		expect(refinedValue.messages[1]?.content).toContain("backed by evidence");
		expect(refinedValue.messages[1]?.proposedBody).toBeNull();
	});

	test("rejects a refinement that exceeds what a Content Draft can store", async () => {
		const deps = createDeps({
			refinementResponse: { reply: "Expanded it.", body: "x".repeat(12_001) },
		});
		const draft = await createSavedDraftForTest(deps);

		const refined = await refineContentDraft(
			{ draftId: draft.draft.draft.id, instruction: "Make it much longer." },
			deps.generationDeps,
		);

		// An over-long body is dropped rather than truncated, and the owner is
		// told why instead of being left with a silent no-op.
		const refinedValue = unwrapOk(refined);
		expect(refinedValue.proposal).toBeNull();
		expect(refinedValue.reason).toContain("too long");
		expect(refinedValue.messages[1]?.content).toContain("shorter rewrite");
	});

	test("refines the editor text when it is ahead of the saved draft", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);

		await refineContentDraft(
			{
				draftId: draft.draft.draft.id,
				instruction: "Shorten it.",
				currentBody: "Unsaved body the owner is looking at.",
			},
			deps.generationDeps,
		);

		const prompt = deps.generateJSON.mock.calls.at(-1)?.[0] as readonly {
			readonly content: string;
		}[];
		expect(prompt.at(-1)?.content).toContain("Unsaved body the owner is looking at.");
	});

	test("edits, compares, exports, and regenerates Content Draft versions", async () => {
		const deps = createDeps();
		const draft = await createSavedDraftForTest(deps);

		const edited = await editContentDraft(
			{
				draftId: draft.draft.draft.id,
				title: "Edited provenance draft",
				body: `${draft.draft.draft.body}\n\nOwner edit keeps the grounding visible.`,
				changeSummary: "Tightened the ending.",
				actorId: "owner-1",
			},
			{ creatorRepo: deps.creatorRepo },
		);
		const editedValue = unwrapOk(edited);
		expect(editedValue.version.version).toBe(2);
		expect(editedValue.draft.draft.title).toBe("Edited provenance draft");
		expect(editedValue.memoryItem.summary).toContain("Owner edit");

		const versions = await listContentDraftVersions(
			{ draftId: draft.draft.draft.id },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(unwrapOk(versions).map((version) => version.version)).toEqual([2, 1]);

		const comparison = await compareContentDraftVersions(
			{ draftId: draft.draft.draft.id, baseVersion: 1, compareVersion: 2 },
			{ creatorRepo: deps.creatorRepo },
		);
		const comparisonValue = unwrapOk(comparison);
		expect(comparisonValue.titleChanged).toBe(true);
		expect(comparisonValue.bodyDiff).toContainEqual({
			kind: "added",
			text: "Owner edit keeps the grounding visible.",
		});

		const markdown = await exportContentDraft(
			{ draftId: draft.draft.draft.id, version: 2, format: "markdown" },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(unwrapOk(markdown).body).toContain("## Grounding");
		expect(unwrapOk(markdown).body).toContain("Content Idea");

		const html = await exportContentDraft(
			{ draftId: draft.draft.draft.id, version: 2, format: "html" },
			{ creatorRepo: deps.creatorRepo },
		);
		const htmlValue = unwrapOk(html);
		expect(htmlValue.body).toContain("<!doctype html>");
		expect(htmlValue.body).toContain("Owner edit keeps the grounding visible.");

		const regenerated = await regenerateContentDraft(
			{ draftId: draft.draft.draft.id, actorId: "owner-1" },
			deps.generationDeps,
		);
		const regeneratedValue = unwrapOk(regenerated);
		expect(regeneratedValue.draft.draft.id).not.toBe(draft.draft.draft.id);
		expect(regeneratedValue.draft.draft.metadata["regeneratedFromDraftId"]).toBe(
			draft.draft.draft.id,
		);
		const originalVersions = await listContentDraftVersions(
			{ draftId: draft.draft.draft.id },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(unwrapOk(originalVersions).map((version) => version.version)).toEqual([2, 1]);
	});

	test("refuses Content Draft generation when source grounding is too weak", async () => {
		const deps = createDeps({ forceWeakIdea: true });
		const generated = await generateContentIdeasForTopicPage(
			{ topicPageId, maxIdeas: 1 },
			deps.generationDeps,
		);
		expect(generated.ok).toBe(true);
		if (!generated.ok) return;
		const saved = await saveContentIdea(
			{ ideaId: generated.value.ideas[0].idea.id },
			{ creatorRepo: deps.creatorRepo },
		);
		expect(saved.ok).toBe(true);
		if (!saved.ok) return;

		const draft = await generateSocialContentDraft(
			{ ideaId: saved.value.idea.idea.id, targetFormat: "linkedin_post" },
			deps.generationDeps,
		);

		expect(draft.ok).toBe(false);
		if (draft.ok) return;
		expect(draft.error.message).toContain("too weak");
		expect(deps.createDraft).not.toHaveBeenCalled();
	});
});

function createDeps(options?: {
	readonly sourceProfile?: SourceProfile;
	readonly forceWeakIdea?: boolean;
	readonly publishingAdapter?: IPublishingPlatformAdapter;
	readonly claimPublishingJobReturnsNull?: boolean;
	readonly creatorGroundingRiskDecision?: unknown;
	readonly refinementResponse?: unknown;
}) {
	const profile = options?.sourceProfile ?? sourceProfile;
	const storedIdeas: ContentIdeaWithGrounding[] = [];
	const storedDrafts: ContentDraftWithGrounding[] = [];
	const storedDraftVersions: ContentDraftVersion[] = [];
	const storedSeries: ContentSeriesWithItems[] = [];
	const storedCalendarItems: ContentCalendarItem[] = [];
	const publishSnapshots: PublishSnapshot[] = [];
	const publishingAuditEvents: PublishingAuditEvent[] = [];
	const publishingJobs: PublishingJob[] = [];
	const publishingJobEvents: PublishingJobEvent[] = [];
	const storedPublishingPlatformAccounts: ReturnType<typeof makePublishingPlatformAccount>[] = [];
	const memoryItems: ContentMemoryItem[] = [];
	const refinementMessages: ContentDraftRefinementMessage[] = [];
	const performanceFeedback: ContentPerformanceFeedback[] = [];
	const createDraft = mock(async (item: NewContentDraftWithGrounding) => {
		const id = `draft-${storedDrafts.length + 1}`;
		const created = makeStoredDraft(id, item);
		storedDrafts.push(created);
		storedDraftVersions.push(makeStoredDraftVersion(created, 1, "generated", null, null));
		return ok(created);
	});
	const createIdeas = mock(async (items: readonly NewContentIdeaWithGrounding[]) => {
		const created = items.map((item, index): ContentIdeaWithGrounding => {
			const id = `idea-${storedIdeas.length + index + 1}`;
			const idea = makeStoredIdea(id, item);
			if (options?.forceWeakIdea !== true) return idea;
			return {
				...idea,
				idea: {
					...idea.idea,
					sourceStrength: 0.1,
					sourceStrengthBucket: "weak",
					reviewRequired: true,
					reviewReason: "Uses weak or partial grounding.",
				},
			};
		});
		storedIdeas.push(...created);
		return ok(created);
	});
	const findIdeas = mock(async () =>
		ok({
			items: storedIdeas,
			total: storedIdeas.length,
			limit: 50,
			offset: 0,
			hasMore: false,
		}),
	);
	const creatorRepo = {
		createIdeas,
		findIdeas,
		findIdeaById: mock(async (id: string) =>
			ok(storedIdeas.find((item) => item.idea.id === id) ?? null),
		),
		findGroundingsByIdeaIds: mock(async () => ok([])),
		updateIdeaLifecycle: mock(async (id, data) => {
			const index = storedIdeas.findIndex((item) => item.idea.id === id);
			if (index === -1) return ok(null);
			const current = storedIdeas[index];
			const updated = {
				...current,
				idea: {
					...current.idea,
					...data,
					updatedAt: now,
				},
			};
			storedIdeas[index] = updated;
			return ok(updated);
		}),
		createIdeaEvent: mock(async (data) => {
			const event = {
				id: `event-${Date.now()}-${Math.random()}`,
				contentIdeaId: data.contentIdeaId,
				eventType: data.eventType,
				previousStatus: data.previousStatus ?? null,
				newStatus: data.newStatus ?? null,
				targetIdeaId: data.targetIdeaId ?? null,
				actorId: data.actorId ?? null,
				note: data.note ?? null,
				metadata: data.metadata ?? {},
				createdAt: now,
			};
			const index = storedIdeas.findIndex((idea) => idea.idea.id === data.contentIdeaId);
			if (index !== -1) {
				const item = storedIdeas[index];
				storedIdeas[index] = { ...item, events: [event, ...item.events] };
			}
			return ok(event);
		}),
		findIdeaEventsByIdeaIds: mock(async (ideaIds) =>
			ok(storedIdeas.flatMap((item) => (ideaIds.includes(item.idea.id) ? item.events : []))),
		),
		createDraft,
		findDrafts: mock(async () =>
			ok({
				items: storedDrafts,
				total: storedDrafts.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
		findDraftById: mock(async (id) =>
			ok(storedDrafts.find((item) => item.draft.id === id) ?? null),
		),
		findDraftGroundingsByDraftIds: mock(async (draftIds) =>
			ok(storedDrafts.flatMap((item) => (draftIds.includes(item.draft.id) ? item.groundings : []))),
		),
		findDraftVersionsByDraftId: mock(async (draftId) =>
			ok(
				storedDraftVersions
					.filter((version) => version.contentDraftId === draftId)
					.sort((a, b) => b.version - a.version),
			),
		),
		updateDraftRevision: mock(async (id, data) => {
			const index = storedDrafts.findIndex((item) => item.draft.id === id);
			if (index === -1) return ok(null);
			const current = storedDrafts[index];
			const updated: ContentDraftWithGrounding = {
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
			storedDrafts[index] = updated;
			const latestVersion = storedDraftVersions
				.filter((version) => version.contentDraftId === id)
				.reduce((max, version) => Math.max(max, version.version), 0);
			const version = makeStoredDraftVersion(
				updated,
				latestVersion + 1,
				"edited",
				data.actorId ?? null,
				data.changeSummary ?? null,
			);
			storedDraftVersions.push(version);
			return ok({ draft: updated, version });
		}),
		updateDraftPlanning: mock(async (id, data) => {
			const index = storedDrafts.findIndex((item) => item.draft.id === id);
			if (index === -1) return ok(null);
			const current = storedDrafts[index];
			const updated: ContentDraftWithGrounding = {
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
			storedDrafts[index] = updated;
			return ok(updated);
		}),
		deleteDraft: mock(async (id: string) => {
			const index = storedDrafts.findIndex((item) => item.draft.id === id);
			if (index === -1) return ok(false);
			storedDrafts.splice(index, 1);
			// Mirrors the database: versions cascade, memory and plan entries are cleared.
			for (let i = storedDraftVersions.length - 1; i >= 0; i -= 1) {
				if (storedDraftVersions[i]?.contentDraftId === id) storedDraftVersions.splice(i, 1);
			}
			for (let i = refinementMessages.length - 1; i >= 0; i -= 1) {
				if (refinementMessages[i]?.contentDraftId === id) refinementMessages.splice(i, 1);
			}
			for (let i = memoryItems.length - 1; i >= 0; i -= 1) {
				const item = memoryItems[i];
				if (item?.sourceType === "content_draft" && item.sourceId === id) {
					memoryItems.splice(i, 1);
				}
			}
			for (let i = storedCalendarItems.length - 1; i >= 0; i -= 1) {
				const item = storedCalendarItems[i];
				if (item?.itemType === "content_draft" && item.itemId === id) {
					storedCalendarItems.splice(i, 1);
				}
			}
			return ok(true);
		}),
		findDraftRefinementMessages: mock(async (draftId: string) =>
			ok(refinementMessages.filter((message) => message.contentDraftId === draftId)),
		),
		appendDraftRefinementMessages: mock(
			async (messages: readonly NewContentDraftRefinementMessage[]) => {
				const created = messages.map(
					(message, index): ContentDraftRefinementMessage => ({
						id: `refinement-${refinementMessages.length + index + 1}`,
						contentDraftId: message.contentDraftId,
						role: message.role,
						content: message.content,
						proposedTitle: message.proposedTitle ?? null,
						proposedBody: message.proposedBody ?? null,
						modelId: message.modelId ?? null,
						metadata: message.metadata ?? {},
						createdAt: now,
					}),
				);
				refinementMessages.push(...created);
				return ok(created);
			},
		),
		createContentSeries: mock(async (data: NewContentSeries) => {
			const item: ContentSeriesWithItems = {
				series: {
					id: `series-${storedSeries.length + 1}`,
					title: data.title,
					thesis: data.thesis,
					arc: data.arc,
					audience: data.audience,
					platformMix: data.platformMix ?? [],
					status: data.status ?? "active",
					metadata: data.metadata ?? {},
					createdAt: now,
					updatedAt: now,
				},
				items: [],
			};
			storedSeries.push(item);
			return ok(item);
		}),
		updateContentSeries: mock(async (id, data) => {
			const index = storedSeries.findIndex((item) => item.series.id === id);
			if (index === -1) return ok(null);
			const current = storedSeries[index];
			const updated: ContentSeriesWithItems = {
				...current,
				series: {
					...current.series,
					...data,
					updatedAt: now,
				},
			};
			storedSeries[index] = updated;
			return ok(updated);
		}),
		findContentSeries: mock(async () =>
			ok({
				items: storedSeries,
				total: storedSeries.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
		findContentSeriesById: mock(async (id) =>
			ok(storedSeries.find((item) => item.series.id === id) ?? null),
		),
		upsertContentSeriesItem: mock(async (seriesId: string, item: NewContentSeriesItem) => {
			const index = storedSeries.findIndex((series) => series.series.id === seriesId);
			if (index === -1) return ok(null);
			const current = storedSeries[index];
			const withoutSource = current.items.filter(
				(existing) => existing.itemType !== item.itemType || existing.itemId !== item.itemId,
			);
			const position = Math.min(Math.max(item.position, 1), withoutSource.length + 1);
			const nextItems = [...withoutSource];
			nextItems.splice(position - 1, 0, {
				id: `series-item-${seriesId}-${item.itemType}-${item.itemId}`,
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
			const updated: ContentSeriesWithItems = {
				series: { ...current.series, updatedAt: now },
				items: nextItems.map(
					(seriesItem, itemIndex): ContentSeriesItem => ({
						...seriesItem,
						position: itemIndex + 1,
						updatedAt: now,
					}),
				),
			};
			storedSeries[index] = updated;
			return ok(updated);
		}),
		upsertContentCalendarItem: mock(async (data: NewContentCalendarItem) => {
			const existingIndex = storedCalendarItems.findIndex(
				(item) => item.itemType === data.itemType && item.itemId === data.itemId,
			);
			const item: ContentCalendarItem = {
				id:
					existingIndex === -1
						? `calendar-${storedCalendarItems.length + 1}`
						: storedCalendarItems[existingIndex].id,
				itemType: data.itemType,
				itemId: data.itemId,
				status: data.status ?? "selected",
				targetPlatform: data.targetPlatform,
				plannedDate: data.plannedDate,
				contentSeriesId: data.contentSeriesId ?? null,
				angleType: data.angleType,
				approvalState: data.approvalState ?? "not_reviewed",
				note: data.note ?? null,
				metadata: data.metadata ?? {},
				createdAt: now,
				updatedAt: now,
			};
			if (existingIndex === -1) storedCalendarItems.push(item);
			else storedCalendarItems[existingIndex] = item;
			return ok(item);
		}),
		updateContentCalendarItem: mock(async (id, data) => {
			const index = storedCalendarItems.findIndex((item) => item.id === id);
			if (index === -1) return ok(null);
			const current = storedCalendarItems[index];
			const updated: ContentCalendarItem = {
				...current,
				...data,
				metadata: {
					...current.metadata,
					...(data.metadata ?? {}),
				},
				updatedAt: now,
			};
			storedCalendarItems[index] = updated;
			return ok(updated);
		}),
		findContentCalendarItems: mock(async (_pagination, filters) => {
			const filtered = storedCalendarItems.filter((item) =>
				matchesCalendarFilters(item, filters, storedIdeas, storedDrafts),
			);
			return ok({
				items: filtered,
				total: filtered.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			});
		}),
		findContentCalendarItemById: mock(async (id) =>
			ok(storedCalendarItems.find((item) => item.id === id) ?? null),
		),
		createPublishSnapshot: mock(
			async (
				data: NewPublishSnapshot,
				auditEventInputs: readonly NewPublishingAuditEventInput[],
			) => {
				const snapshot: PublishSnapshot = {
					id: `snapshot-${publishSnapshots.length + 1}`,
					contentDraftId: data.contentDraftId,
					contentDraftVersionId: data.contentDraftVersionId,
					contentIdeaId: data.contentIdeaId,
					sourceDraftVersion: data.sourceDraftVersion,
					finalTitle: data.finalTitle,
					finalText: data.finalText,
					mediaRefs: data.mediaRefs ?? [],
					targetPlatform: data.targetPlatform,
					status: data.status ?? "approved",
					approvedBy: data.approvedBy,
					approvedAt: data.approvedAt ?? now,
					cancelledBy: null,
					cancelledAt: null,
					cancellationReason: null,
					approvalNote: data.approvalNote ?? null,
					sourceDraftUpdatedAt: data.sourceDraftUpdatedAt,
					metadata: data.metadata ?? {},
					createdAt: now,
					updatedAt: now,
				};
				publishSnapshots.push(snapshot);
				const auditEvents = makePublishingAuditEvents(
					snapshot,
					auditEventInputs,
					publishingAuditEvents.length,
				);
				publishingAuditEvents.push(...auditEvents);
				return ok({ snapshot, auditEvents });
			},
		),
		cancelPublishSnapshot: mock(
			async (
				id: string,
				data: PublishSnapshotCancellationUpdate,
				auditEventInput: NewPublishingAuditEventInput,
			) => {
				const index = publishSnapshots.findIndex((snapshot) => snapshot.id === id);
				if (index === -1) return ok(null);
				const current = publishSnapshots[index];
				if (current === undefined) return ok(null);
				const updated: PublishSnapshot = {
					...current,
					status: "cancelled",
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
				const auditEvents = makePublishingAuditEvents(
					updated,
					[
						{
							...auditEventInput,
							previousStatus: current.status,
							newStatus: "cancelled",
						},
					],
					publishingAuditEvents.length,
				);
				publishingAuditEvents.push(...auditEvents);
				return ok({ snapshot: updated, auditEvents });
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
				const events = makePublishingJobEvents(job, eventInputs, publishingJobEvents.length);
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
				const job = applyPublishingJobUpdate(current, data);
				publishingJobs[index] = job;
				const events = makePublishingJobEvents(job, eventInputs, publishingJobEvents.length);
				publishingJobEvents.push(...events);
				return ok({ job, events });
			},
		),
		claimPublishingJob: mock(
			async (
				id: string,
				data: PublishingJobUpdate,
				eventInputs: readonly NewPublishingJobEventInput[],
				conditions,
			) => {
				if (options?.claimPublishingJobReturnsNull === true) return ok(null);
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
				const job = applyPublishingJobUpdate(current, data);
				publishingJobs[index] = job;
				const events = makePublishingJobEvents(job, eventInputs, publishingJobEvents.length);
				publishingJobEvents.push(...events);
				return ok({ job, events });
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
			ok([...publishingJobs].reverse().find((job) => job.publishSnapshotId === snapshotId) ?? null),
		),
		findPublishingJobEventsByJobId: mock(async (jobId) =>
			ok(publishingJobEvents.filter((event) => event.publishingJobId === jobId)),
		),
		upsertPublishingPlatformAccount: mock(async (data: NewPublishingPlatformAccount) => {
			const index = storedPublishingPlatformAccounts.findIndex(
				(account) => account.platform === data.platform && account.accountKey === data.accountKey,
			);
			const account = makePublishingPlatformAccount(
				index === -1 ? storedPublishingPlatformAccounts.length + 1 : index + 1,
				data,
			);
			if (index === -1) storedPublishingPlatformAccounts.push(account);
			else storedPublishingPlatformAccounts[index] = account;
			return ok(account);
		}),
		findPublishingPlatformAccounts: mock(async (pagination, filters) => {
			const filtered = storedPublishingPlatformAccounts.filter((account) =>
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
				storedPublishingPlatformAccounts.find(
					(account) => account.platform === platform && account.accountKey === accountKey,
				) ?? null,
			),
		),
		upsertContentMemoryItem: mock(async (data) => {
			const existingIndex = memoryItems.findIndex(
				(item) => item.sourceType === data.sourceType && item.sourceId === data.sourceId,
			);
			const item: ContentMemoryItem = {
				id:
					existingIndex === -1 ? `memory-${memoryItems.length + 1}` : memoryItems[existingIndex].id,
				sourceType: data.sourceType,
				sourceId: data.sourceId,
				title: data.title,
				summary: data.summary,
				targetFormat: data.targetFormat ?? null,
				audience: data.audience ?? null,
				angleType: data.angleType ?? null,
				topicIds: data.topicIds ?? [],
				claimIds: data.claimIds ?? [],
				evidenceIds: data.evidenceIds ?? [],
				status: data.status ?? "active",
				metadata: data.metadata ?? {},
				lastUsedAt: data.lastUsedAt ?? null,
				createdAt: now,
				updatedAt: now,
			};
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
		createPerformanceFeedback: mock(async (data: NewContentPerformanceFeedback) => {
			const item = buildMockPerformanceFeedback(data, performanceFeedback.length + 1, now);
			performanceFeedback.push(item);
			return ok(item);
		}),
		findPerformanceFeedback: mock(async (_pagination, filters) => {
			const items = performanceFeedback.filter((item) =>
				matchesPerformanceFeedbackFilters(item, filters),
			);
			return ok({
				items,
				total: items.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			});
		}),
	} as unknown as ICreatorRepository;
	const findById = mock(async () => ok(profile));
	const sourceProfileRepo = { findById } as unknown as ISourceProfileRepository;
	const findTopicPageById = mock(async () => ok(topicPage));
	const findHighValueTopics = mock(async () =>
		ok({
			items: [topicPage.topic],
			total: 1,
			limit: 1,
			offset: 0,
			hasMore: false,
		}),
	);
	const findLatestTopicPageByTopicId = mock(async () => ok(topicPage));
	const synthesisRepo = {
		findTopicPageById,
		findHighValueTopics,
		findLatestTopicPageByTopicId,
	} as unknown as ISynthesisRepository;
	const aiUsageCreate = mock(async () =>
		ok({
			id: "usage-1",
			provider: "openrouter",
			modelId: "gpt-4.1-mini",
			inputTokens: 100,
			outputTokens: 40,
			totalTokens: 140,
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
	);
	const aiUsageRepo = { create: aiUsageCreate } as unknown as IAiUsageRepository;
	const generateJSON = mock(async (messages: readonly { readonly content: string }[]) => {
		const decisionOutput = selectCreatorDecisionServiceOutput(messages, options);
		if (decisionOutput !== null) {
			return ok({
				data: decisionOutput,
				model: "test-decision-model",
				usage: {
					promptTokens: 20,
					completionTokens: 10,
					totalTokens: 30,
				},
			});
		}
		const payload = parsePromptPayload(messages);
		return ok({
			data:
				payload?.task === "Refine an existing Content Draft according to the owner's instruction."
					? (options?.refinementResponse ?? {
							reply: "Tightened the opening and cut the aside.",
							title: "Refined draft title",
							body: "Refined draft body that still cites the same claims.",
						})
					: payload?.task ===
							"Generate a grounded Content Draft structure from a saved Content Idea."
						? { draft: makeDraftCandidate(String(payload.targetFormat)) }
						: makeIdeaCandidateResponse(),
			model: "openai/gpt-4.1-mini",
			usage: {
				promptTokens: 100,
				completionTokens: 40,
				totalTokens: 140,
			},
		});
	});
	const llmClient = { generateJSON } as unknown as ILLMClient;
	const publishingAdapter = options?.publishingAdapter ?? createTestPublishingAdapter();

	return {
		generationDeps: {
			creatorRepo,
			sourceProfileRepo,
			synthesisRepo,
			aiUsageRepo,
			llmClient,
			...(options?.creatorGroundingRiskDecision !== undefined && {
				decisionRecordRepo: createDecisionRecordRepo(),
			}),
		},
		publishingPlatformDeps: {
			creatorRepo,
			publishingPlatformAdapters: {
				linkedin: publishingAdapter,
			},
		},
		aiUsageCreate,
		generateJSON,
		createDraft,
		findHighValueTopics,
		findLatestTopicPageByTopicId,
		creatorRepo,
		publishingAdapter,
		publishingPlatformAccounts: storedPublishingPlatformAccounts,
		memoryItems,
		refinementMessages,
		performanceFeedback,
	};
}

function selectCreatorDecisionServiceOutput(
	messages: readonly { readonly content: string }[],
	options: Parameters<typeof createDeps>[0],
): unknown | null {
	if (options?.creatorGroundingRiskDecision === undefined) return null;
	const system = messages[0]?.content ?? "";
	const user = messages[1]?.content ?? "";
	if (!(system.includes("Decision Service") && user.includes("generated creator output"))) {
		return null;
	}
	return options.creatorGroundingRiskDecision;
}

function createDecisionRecordRepo(): IDecisionRecordRepository {
	return {
		create: mock(async (input: NewDecisionRecord) => ok(makeDecisionRecord(input))),
	} as unknown as IDecisionRecordRepository;
}

function makeDecisionRecord(input: NewDecisionRecord): DecisionRecord {
	return {
		id: "decision-1",
		output: input.output ?? null,
		confidence: input.confidence ?? null,
		rationale: input.rationale ?? null,
		errorMessage: input.errorMessage ?? null,
		documentId: input.documentId ?? null,
		runId: input.runId ?? null,
		correlationId: input.correlationId ?? null,
		inputTokens: input.inputTokens ?? null,
		outputTokens: input.outputTokens ?? null,
		totalTokens: input.totalTokens ?? null,
		latencyMs: input.latencyMs ?? null,
		createdAt: now,
		...input,
	};
}

function matchesCalendarFilters(
	item: ContentCalendarItem,
	filters: Parameters<ICreatorRepository["findContentCalendarItems"]>[1],
	ideas: readonly ContentIdeaWithGrounding[],
	drafts: readonly ContentDraftWithGrounding[],
): boolean {
	return (
		matchesCalendarScalarFilters(item, filters) &&
		matchesCalendarDateFilters(item, filters) &&
		matchesCalendarTopicFilter(item, filters?.topicId, ideas, drafts)
	);
}

function matchesCalendarScalarFilters(
	item: ContentCalendarItem,
	filters: Parameters<ICreatorRepository["findContentCalendarItems"]>[1],
): boolean {
	if (filters?.targetPlatform !== undefined && item.targetPlatform !== filters.targetPlatform) {
		return false;
	}
	if (filters?.contentSeriesId !== undefined && item.contentSeriesId !== filters.contentSeriesId) {
		return false;
	}
	if (filters?.status !== undefined && item.status !== filters.status) return false;
	return !(filters?.approvalState !== undefined && item.approvalState !== filters.approvalState);
}

function matchesCalendarDateFilters(
	item: ContentCalendarItem,
	filters: Parameters<ICreatorRepository["findContentCalendarItems"]>[1],
): boolean {
	if (filters?.plannedFrom !== undefined && item.plannedDate < filters.plannedFrom) return false;
	return !(filters?.plannedTo !== undefined && item.plannedDate > filters.plannedTo);
}

function matchesCalendarTopicFilter(
	item: ContentCalendarItem,
	topicId: string | undefined,
	ideas: readonly ContentIdeaWithGrounding[],
	drafts: readonly ContentDraftWithGrounding[],
): boolean {
	if (topicId === undefined) return true;
	const source =
		item.itemType === "content_idea"
			? ideas.find((idea) => idea.idea.id === item.itemId)
			: drafts.find((draft) => draft.draft.id === item.itemId);
	return sourceGroundingIds(source).includes(topicId);
}

function sourceGroundingIds(
	source: ContentIdeaWithGrounding | ContentDraftWithGrounding | undefined,
): readonly string[] {
	return (
		source?.groundings
			.filter((grounding) => grounding.groundingType === "topic")
			.map((grounding) => grounding.groundingId) ?? []
	);
}

function matchesPublishSnapshotFilters(
	snapshot: PublishSnapshot,
	filters: Parameters<ICreatorRepository["findPublishSnapshots"]>[1],
): boolean {
	return (
		filterMatchesValue(snapshot.contentDraftId, filters?.contentDraftId) &&
		filterMatchesValue(snapshot.targetPlatform, filters?.targetPlatform) &&
		filterMatchesValue(snapshot.status, filters?.status)
	);
}

function matchesPublishingPlatformAccountFilters(
	account: ReturnType<typeof makePublishingPlatformAccount>,
	filters: Parameters<ICreatorRepository["findPublishingPlatformAccounts"]>[1],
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

function makePublishingAuditEvents(
	snapshot: PublishSnapshot,
	inputs: readonly NewPublishingAuditEventInput[],
	existingCount: number,
): PublishingAuditEvent[] {
	return inputs.map((input, index) => ({
		id: `publish-event-${existingCount + index + 1}`,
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
	}));
}

function makePublishingPlatformAccount(index: number, item: NewPublishingPlatformAccount) {
	return {
		id: `publishing-account-${index}`,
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

function makePublishingJob(index: number, item: NewPublishingJob): PublishingJob {
	return {
		id: item.id ?? `publishing-job-${index}`,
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
		idempotencyKey: item.idempotencyKey ?? `publish:${item.publishSnapshotId}:job-${index}`,
		platformPostId: null,
		platformUrl: null,
		lastErrorKind: null,
		lastErrorMessage: null,
		metadata: item.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function applyPublishingJobUpdate(
	current: PublishingJob,
	update: PublishingJobUpdate,
): PublishingJob {
	return {
		...current,
		...update,
		metadata: { ...current.metadata, ...(update.metadata ?? {}) },
		updatedAt: now,
	};
}

function makePublishingJobEvents(
	job: PublishingJob,
	items: readonly NewPublishingJobEventInput[],
	offset: number,
): readonly PublishingJobEvent[] {
	return items.map((item, index) => ({
		id: `publishing-job-event-${offset + index + 1}`,
		publishingJobId: job.id,
		publishSnapshotId: job.publishSnapshotId,
		eventType: item.eventType,
		actorId: item.actorId ?? null,
		previousStatus: item.previousStatus ?? null,
		newStatus: item.newStatus ?? null,
		note: item.note ?? null,
		errorKind: item.errorKind ?? null,
		errorMessage: item.errorMessage ?? null,
		metadata: item.metadata ?? {},
		createdAt: now,
	}));
}

function matchesPublishingJobFilters(
	job: PublishingJob,
	filters: Parameters<ICreatorRepository["findPublishingJobs"]>[1],
): boolean {
	return (
		filterMatchesValue(job.publishSnapshotId, filters?.publishSnapshotId) &&
		filterMatchesValue(job.contentDraftId, filters?.contentDraftId) &&
		filterMatchesValue(job.targetPlatform, filters?.targetPlatform) &&
		filterMatchesValue(job.status, filters?.status) &&
		(filters?.dueBefore === undefined || job.nextAttemptAt <= filters.dueBefore)
	);
}

function createTestPublishingAdapter(
	options: {
		readonly connectionError?: boolean;
		readonly publishError?: {
			readonly kind: PublishingAdapterErrorKind;
			readonly message: string;
			readonly retryable: boolean;
		};
		readonly metricsError?: {
			readonly kind: PublishingAdapterErrorKind;
			readonly message: string;
			readonly retryable: boolean;
		};
	} = {},
): IPublishingPlatformAdapter {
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
				validateSnapshotAgainstPlatformPolicy({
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
		publishSnapshot: mock(async (snapshot) => {
			if (options.publishError !== undefined) return err(options.publishError);
			return ok({
				externalPostId: `post-${snapshot.id}`,
				platformUrl: `https://linkedin.example/posts/${snapshot.id}`,
				postedAt: now,
				responseMetadata: { source: "test" },
			});
		}),
		fetchPostMetrics: mock(async (_snapshot, _account, post) =>
			options.metricsError === undefined
				? ok({
						impressions: 1200,
						engagements: 180,
						saves: 22,
						comments: 14,
						replies: 3,
						clicks: 41,
						platformUrl: post.platformUrl,
						measuredAt: now,
						rawMetrics: { source: "test_metrics" },
					})
				: err(options.metricsError),
		),
	};
}

function matchesPerformanceFeedbackFilters(
	item: ContentPerformanceFeedback,
	filters: Parameters<ICreatorRepository["findPerformanceFeedback"]>[1],
): boolean {
	return (
		matchesPerformanceFeedbackTargetFilters(item, filters) &&
		matchesPerformanceFeedbackDimensionFilters(item, filters) &&
		matchesPerformanceFeedbackDateFilters(item, filters)
	);
}

function buildMockPerformanceFeedback(
	data: NewContentPerformanceFeedback,
	index: number,
	now: Date,
): ContentPerformanceFeedback {
	const source = data.source ?? "manual";
	return {
		id: `feedback-${index}`,
		source,
		targetType: data.targetType,
		targetId: data.targetId,
		...mockPerformanceFeedbackTargets(data),
		...mockPerformanceFeedbackDimensions(data),
		...mockPerformanceFeedbackMetrics(data),
		platformUrl: data.platformUrl ?? null,
		qualitativeNote: data.qualitativeNote ?? null,
		outcomeScore: data.outcomeScore ?? 0.5,
		metadata: data.metadata ?? {},
		occurredAt: data.occurredAt ?? now,
		importedAt: data.importedAt ?? (source === "manual" ? null : now),
		createdAt: now,
		updatedAt: now,
	};
}

function mockPerformanceFeedbackTargets(data: NewContentPerformanceFeedback) {
	return {
		publishSnapshotId: data.publishSnapshotId ?? null,
		contentIdeaId: data.contentIdeaId ?? null,
		contentDraftId: data.contentDraftId ?? null,
		contentSeriesId: data.contentSeriesId ?? null,
	};
}

function mockPerformanceFeedbackDimensions(data: NewContentPerformanceFeedback) {
	return {
		topicIds: data.topicIds ?? [],
		claimIds: data.claimIds ?? [],
		evidenceIds: data.evidenceIds ?? [],
		angleType: data.angleType ?? null,
		platform: data.platform ?? null,
		format: data.format ?? null,
	};
}

function mockPerformanceFeedbackMetrics(data: NewContentPerformanceFeedback) {
	return {
		impressions: data.impressions ?? null,
		engagements: data.engagements ?? null,
		saves: data.saves ?? null,
		comments: data.comments ?? null,
		replies: data.replies ?? null,
		clicks: data.clicks ?? null,
	};
}

function matchesPerformanceFeedbackTargetFilters(
	item: ContentPerformanceFeedback,
	filters: Parameters<ICreatorRepository["findPerformanceFeedback"]>[1],
): boolean {
	if (filters?.targetType !== undefined && item.targetType !== filters.targetType) return false;
	if (filters?.targetId !== undefined && item.targetId !== filters.targetId) return false;
	if (filters?.contentIdeaId !== undefined && item.contentIdeaId !== filters.contentIdeaId) {
		return false;
	}
	if (filters?.contentDraftId !== undefined && item.contentDraftId !== filters.contentDraftId) {
		return false;
	}
	if (filters?.contentSeriesId !== undefined && item.contentSeriesId !== filters.contentSeriesId) {
		return false;
	}
	return true;
}

function matchesPerformanceFeedbackDimensionFilters(
	item: ContentPerformanceFeedback,
	filters: Parameters<ICreatorRepository["findPerformanceFeedback"]>[1],
): boolean {
	if (filters?.topicId !== undefined && !item.topicIds.includes(filters.topicId)) return false;
	if (filters?.claimId !== undefined && !item.claimIds.includes(filters.claimId)) return false;
	if (filters?.evidenceId !== undefined && !item.evidenceIds.includes(filters.evidenceId)) {
		return false;
	}
	if (filters?.angleType !== undefined && item.angleType !== filters.angleType) return false;
	if (filters?.platform !== undefined && item.platform !== filters.platform) return false;
	if (filters?.format !== undefined && item.format !== filters.format) return false;
	if (filters?.source !== undefined && item.source !== filters.source) return false;
	return true;
}

function matchesPerformanceFeedbackDateFilters(
	item: ContentPerformanceFeedback,
	filters: Parameters<ICreatorRepository["findPerformanceFeedback"]>[1],
): boolean {
	if (filters?.occurredFrom !== undefined && item.occurredAt < filters.occurredFrom) return false;
	return !(filters?.occurredTo !== undefined && item.occurredAt > filters.occurredTo);
}

async function createSavedDraftForTest(deps: ReturnType<typeof createDeps>) {
	const generated = unwrapOk(
		await generateContentIdeasForTopicPage({ topicPageId, maxIdeas: 1 }, deps.generationDeps),
	);
	const saved = unwrapOk(
		await saveContentIdea(
			{ ideaId: generated.ideas[0]?.idea.id ?? "" },
			{ creatorRepo: deps.creatorRepo },
		),
	);
	return unwrapOk(
		await generateContentDraft(
			{ ideaId: saved.idea.idea.id, targetFormat: "linkedin_post" },
			deps.generationDeps,
		),
	);
}

function unwrapOk<T>(
	result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error },
): T {
	expect(result.ok).toBe(true);
	if (!result.ok) throw result.error;
	return result.value;
}

function readTestRecord(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function readTestArray(value: unknown): readonly unknown[] {
	return Array.isArray(value) ? value : [];
}

function makeStoredIdea(id: string, item: NewContentIdeaWithGrounding): ContentIdeaWithGrounding {
	return {
		idea: {
			id,
			title: item.idea.title,
			thesis: item.idea.thesis,
			rationale: item.idea.rationale,
			status: item.idea.status ?? "generated",
			targetFormat: item.idea.targetFormat,
			audience: item.idea.audience,
			tone: item.idea.tone,
			angleType: item.idea.angleType,
			targetLength: item.idea.targetLength ?? "medium",
			sourceStrength: item.idea.sourceStrength,
			sourceStrengthBucket: item.idea.sourceStrengthBucket,
			novelty: item.idea.novelty,
			strategicRelevance: item.idea.strategicRelevance,
			seriesFit: item.idea.seriesFit,
			usefulness: item.idea.usefulness,
			rankScore: item.idea.rankScore,
			groundingSummary: item.idea.groundingSummary,
			reviewRequired: item.idea.reviewRequired,
			reviewReason: item.idea.reviewReason ?? null,
			annotation: item.idea.annotation ?? null,
			mergedIntoIdeaId: item.idea.mergedIntoIdeaId ?? null,
			lastActionAt: item.idea.lastActionAt ?? null,
			savedAt: item.idea.savedAt ?? null,
			rejectedAt: item.idea.rejectedAt ?? null,
			modelId: item.idea.modelId,
			promptVersion: item.idea.promptVersion,
			generationSource: item.idea.generationSource,
			generationBatchId: item.idea.generationBatchId,
			metadata: item.idea.metadata ?? {},
			createdAt: now,
			updatedAt: now,
		},
		groundings: item.groundings.map((grounding) => ({
			contentIdeaId: id,
			groundingType: grounding.groundingType,
			groundingId: grounding.groundingId,
			role: grounding.role ?? "supports",
			strength: grounding.strength ?? 1,
			createdAt: now,
		})),
		events: [],
	};
}

function makeStoredDraft(
	id: string,
	item: NewContentDraftWithGrounding,
): ContentDraftWithGrounding {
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

function makeStoredDraftVersion(
	draft: ContentDraftWithGrounding,
	version: number,
	source: ContentDraftVersion["source"],
	actorId: string | null,
	changeSummary: string | null,
): ContentDraftVersion {
	const regeneratedFromDraftId = draft.draft.metadata["regeneratedFromDraftId"];
	return {
		id: `${draft.draft.id}-v${version}`,
		contentDraftId: draft.draft.id,
		version,
		title: draft.draft.title,
		body: draft.draft.body,
		status: draft.draft.status,
		source: version === 1 && typeof regeneratedFromDraftId === "string" ? "regenerated" : source,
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

function makeIdeaCandidateResponse() {
	return {
		ideas: [
			{
				title: "Teach provenance as a product feature",
				thesis: "Source provenance can be framed as a workflow advantage for technical builders.",
				rationale: "The Topic Page contains supported Claims and Evidence about provenance.",
				targetFormat: "linkedin_post",
				audience: "technical_builder",
				tone: "teaching",
				angleType: "teach",
				targetLength: "medium",
				claimIds: [claimId],
				evidenceIds: [evidenceId],
				insightIds: [insightId],
				usefulness: 0.9,
				groundingSummary: "Grounded in the provenance Claim and supporting Evidence.",
			},
			{
				title: "Turn synthesis trade-offs into a checklist",
				thesis: "A checklist can help teams decide when stricter provenance review is warranted.",
				rationale: "The Topic Page includes a tension about speed and provenance.",
				targetFormat: "x_thread",
				audience: "technical_leader",
				tone: "practical",
				angleType: "checklist",
				targetLength: "short",
				claimIds: [claimId],
				evidenceIds: [evidenceId],
				insightIds: [insightId],
				usefulness: 0.75,
				groundingSummary: "Grounded in the synthesis tension.",
			},
		],
	};
}

function makeDraftCandidate(format: string) {
	const structuredBody = `# ${format}

## Source-backed section
Provenance supports reviewable generated knowledge.

## Speculative application
Teams should treat provenance as product infrastructure.`;
	const body =
		format === "x_thread"
			? "1/ Provenance makes generated knowledge reviewable.\n\n2/ Treat citations as product infrastructure, not decoration."
			: format === "x_post"
				? "Provenance makes generated knowledge reviewable. Treat citations as product infrastructure, not decoration."
				: format === "linkedin_post"
					? "Provenance is not decoration.\n\nIt is the product feature that makes generated knowledge reviewable, correctable, and worth trusting."
					: structuredBody;
	return {
		title: format === "x_thread" ? "A provenance thread" : "Provenance as product infrastructure",
		body,
		angleSummary: "Frame provenance as a practical builder advantage for reviewable systems.",
		sourceBackedClaims: ["Provenance supports reviewable generated knowledge."],
		speculativeCommentary: ["Teams should treat provenance as product infrastructure."],
		sections: [
			{
				label: "Backed claim",
				text: "Provenance supports reviewable generated knowledge.",
				sourceBacked: true,
			},
			...(format.startsWith("x_") || format === "linkedin_post"
				? []
				: [
						{
							label: "Speculative application",
							text: "Teams should treat provenance as product infrastructure.",
							sourceBacked: false,
						},
					]),
		],
		warnings: [],
	};
}

function makeTopicPage(): TopicPageWithContent {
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
			freshnessStatus: "fresh",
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
			summary: "Source provenance makes generated knowledge reviewable.",
			structuredContent: {
				summary: "Source provenance makes generated knowledge reviewable.",
				keyPoints: [
					{ text: "Provenance supports review.", claimIds: [claimId], evidenceIds: [evidenceId] },
				],
				exampleIds: [],
				openQuestionIds: [],
				tensionIds: [insightId],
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
			generationTrigger: "on_demand",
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
					statement: "Provenance supports reviewable generated knowledge.",
					trustState: "supported",
					confidence: 0.92,
					sourceCoverage: {
						sourceProfileId,
						completeness: "complete",
						claimPolicy: "full_synthesis",
						trust: "standard",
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
						modality: "text",
						excerpt: "Provenance supports reviewable generated knowledge.",
						location: { kind: "reference", locator: "p1" },
						extractionMethod: "ai_extracted",
						confidence: 0.95,
						modelId: "test-model",
						promptVersion: "claim-extraction-v1",
						metadata: {},
						createdAt: now,
					},
				],
			},
		],
		insights: [
			{
				insight: {
					id: insightId,
					insightType: "tension",
					sourceProfileId,
					documentId: "doc-1",
					text: "Fast synthesis competes with stricter provenance review.",
					topicLabels: ["source provenance"],
					confidence: 0.88,
					sourceCoverage: {
						sourceProfileId,
						completeness: "complete",
						claimPolicy: "full_synthesis",
						trust: "standard",
						availableMaterial: ["text_content"],
						missingMaterial: [],
						evidenceCount: 1,
						weakened: false,
					},
					modelId: "test-model",
					promptVersion: "synthesis-insight-extraction-v1",
					tensionKind: "tradeoff",
					frameA: "Fast synthesis",
					frameB: "Strict provenance review",
					openQuestionStatus: null,
					metadata: {},
					createdAt: now,
					updatedAt: now,
				},
				evidence: [
					{
						id: evidenceId,
						sourceProfileId,
						documentId: "doc-1",
						modality: "text",
						excerpt: "Fast synthesis competes with stricter provenance review.",
						location: { kind: "reference", locator: "p2" },
						extractionMethod: "ai_extracted",
						confidence: 0.9,
						modelId: "test-model",
						promptVersion: "synthesis-insight-extraction-v1",
						metadata: {},
						createdAt: now,
					},
				],
				claimIds: [claimId],
			},
		],
	};
}
