/**
 * Creator Router
 *
 * tRPC procedures for Content Idea mining and the Creator inbox.
 */

import {
	type AddPerformanceFeedbackInput,
	addPerformanceFeedback,
	annotateContentIdea,
	approveContentDraftForPublishing,
	assertExternalPostingAllowed,
	assignContentSeriesItem,
	cancelPublishSnapshot,
	cancelPublishingJob,
	checkContentDraftReuse,
	checkContentIdeaReuse,
	compareContentDraftVersions,
	createContentSeries,
	createGapQueueItemFromResearchRadarItem,
	createResearchRadarSchedule,
	createResearchRadarTask,
	createTopicFromResearchRadarItem,
	deleteContentDraft,
	dismissResearchRadarItem,
	editContentDraft,
	exportContentDraft,
	generateContentDraft,
	generateContentIdeasForTopicPage,
	generateContentIdeasFromHighValueTopics,
	getContentSeries,
	getPerformanceFeedbackSummary,
	getPublishSnapshot,
	getResearchRadarItem,
	importPerformanceFeedbackCsv,
	importPublishingMetrics,
	importResearchRadarCsv,
	ingestResearchRadarItem,
	listContentCalendar,
	listContentDraftRefinement,
	listContentDraftVersions,
	listContentDrafts,
	listContentIdeas,
	listContentSeries,
	listPerformanceFeedback,
	listPublishSnapshots,
	listPublishingJobs,
	listPublishingPlatformAccounts,
	listResearchRadarItems,
	listResearchRadarRuns,
	listResearchRadarSchedules,
	listResearchRadarTasks,
	mapResearchRadarItem,
	markContentIdeaContinuation,
	mergeContentIdeas,
	overrideResearchRadarPlanningEligibility,
	planContentCalendarItem,
	previewPublishSnapshotForPlatform,
	queueResearchRadarRun,
	refineContentDraft,
	refreshPublishingPlatformAccount,
	regenerateContentDraft,
	regenerateContentIdea,
	rejectContentIdea,
	reschedulePublishingJob,
	saveContentIdea,
	saveResearchRadarItem,
	schedulePublishSnapshot,
	setResearchRadarScheduleEnabled,
	updateContentCalendarItem,
	updateContentSeries,
	validatePublishSnapshotForPlatform,
} from "@my-second-brain/app";
import { z } from "zod";
import { inngest } from "../inngest.ts";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { protectedProcedure, router } from "../trpc/trpc.ts";

const contentIdeaStatusValues = ["generated", "saved", "rejected", "merged", "archived"] as const;
const contentIdeaFormatValues = [
	"linkedin_post",
	"x_post",
	"x_thread",
	"long_form_article_outline",
	"conference_talk_outline",
	"internal_training_outline",
	"presentation_narrative",
	"slide_by_slide_outline",
] as const;
const contentAudienceValues = [
	"technical_builder",
	"technical_leader",
	"executive_operator",
	"founder_owner",
	"general_technical",
] as const;
const contentToneValues = [
	"practical",
	"analytical",
	"contrarian",
	"teaching",
	"case_study",
	"strategic",
] as const;
const contentSourceStrengthValues = ["weak", "moderate", "strong"] as const;
const contentAngleTypeValues = [
	"teach",
	"argue",
	"compare",
	"story",
	"framework",
	"checklist",
	"trend_response",
] as const;
const contentDraftStatusValues = [
	"draft",
	"needs_review",
	"ready_for_review",
	"approved",
	"archived",
] as const;
const contentDraftPlatformValues = ["linkedin", "x", "internal"] as const;
const contentSeriesStatusValues = ["planned", "active", "paused", "completed", "archived"] as const;
const contentSeriesItemTypeValues = ["content_idea", "content_draft"] as const;
const contentCalendarStatusValues = [
	"idea",
	"selected",
	"drafting",
	"ready_for_review",
	"approved",
	"scheduled",
	"published",
	"archived",
] as const;
const contentCalendarApprovalStateValues = [
	"not_reviewed",
	"needs_review",
	"internally_approved",
	"publishing_approval_required",
	"publishing_approved",
	"blocked",
] as const;
const publishSnapshotStatusValues = ["approved", "cancelled"] as const;
const publishingJobStatusValues = [
	"scheduled",
	"posting",
	"retrying",
	"posted",
	"failed",
	"cancelled",
] as const;
const publishingPlatformConnectionStatusValues = [
	"connected",
	"missing_credentials",
	"disabled",
	"auth_failed",
] as const;
const performanceFeedbackSourceValues = ["manual", "csv_import", "platform_import"] as const;
const performanceFeedbackTargetTypeValues = [
	"publish_snapshot",
	"content_idea",
	"content_draft",
	"angle",
	"topic",
	"claim",
	"content_series",
] as const;
const researchRadarSourceValues = ["manual", "csv_import", "feed_import", "ai_research"] as const;
const researchRadarStatusValues = ["new", "saved", "dismissed"] as const;
const researchRadarDomainValues = [
	"ai",
	"software_development",
	"it",
	"cybersecurity",
	"digital_transformation",
	"other_technology",
] as const;
const researchRadarMappingStatusValues = ["unmapped", "weak", "mapped", "strong"] as const;
const researchRadarTaskTypeValues = ["learning", "research"] as const;
const researchRadarTaskStatusValues = ["open", "completed", "dismissed"] as const;

const inboxInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(50),
		offset: z.number().int().min(0).default(0),
		status: z.enum(contentIdeaStatusValues).optional(),
		targetFormat: z.enum(contentIdeaFormatValues).optional(),
		audience: z.enum(contentAudienceValues).optional(),
		sourceStrength: z.enum(contentSourceStrengthValues).optional(),
		topicId: z.string().uuid().optional(),
		minNovelty: z.number().min(0).max(1).optional(),
	})
	.prefault({});

const topicPageGenerationInput = z.object({
	topicPageId: z.string().uuid(),
	maxIdeas: z.number().int().min(1).max(12).default(6),
	targetFormats: z.array(z.enum(contentIdeaFormatValues)).min(1).max(8).optional(),
	audience: z.enum(contentAudienceValues).optional(),
	tone: z.enum(contentToneValues).optional(),
	promptVersion: z.string().trim().min(1).max(80).optional(),
});

const highValueGenerationInput = z
	.object({
		maxTopics: z.number().int().min(1).max(20).default(5),
		maxIdeasPerTopic: z.number().int().min(1).max(8).default(3),
		targetFormats: z.array(z.enum(contentIdeaFormatValues)).min(1).max(8).optional(),
		audience: z.enum(contentAudienceValues).optional(),
		tone: z.enum(contentToneValues).optional(),
		promptVersion: z.string().trim().min(1).max(80).optional(),
	})
	.prefault({});

const lifecycleInput = z.object({
	ideaId: z.string().uuid(),
	note: z.string().trim().max(2000).optional(),
	actorId: z.string().trim().max(120).optional(),
});

const annotationInput = lifecycleInput.extend({
	note: z.string().trim().min(1).max(2000),
});

const mergeInput = z.object({
	sourceIdeaId: z.string().uuid(),
	targetIdeaId: z.string().uuid(),
	note: z.string().trim().max(2000).optional(),
	actorId: z.string().trim().max(120).optional(),
});

const regenerationInput = z.object({
	ideaId: z.string().uuid(),
	maxIdeas: z.number().int().min(1).max(12).default(3),
	note: z.string().trim().max(2000).optional(),
	actorId: z.string().trim().max(120).optional(),
	promptVersion: z.string().trim().min(1).max(80).optional(),
});

const draftInboxInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(50),
		offset: z.number().int().min(0).default(0),
		contentIdeaId: z.string().uuid().optional(),
		targetFormat: z.enum(contentIdeaFormatValues).optional(),
		targetPlatform: z.enum(contentDraftPlatformValues).optional(),
		status: z.enum(contentDraftStatusValues).optional(),
	})
	.prefault({});

const seriesListInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(50),
		offset: z.number().int().min(0).default(0),
		status: z.enum(contentSeriesStatusValues).optional(),
		audience: z.enum(contentAudienceValues).optional(),
	})
	.prefault({});

const seriesIdInput = z.object({
	seriesId: z.string().uuid(),
});

const seriesCreateInput = z.object({
	title: z.string().trim().min(1).max(240),
	thesis: z.string().trim().min(1).max(2000),
	arc: z.string().trim().min(1).max(4000),
	audience: z.enum(contentAudienceValues),
	platformMix: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
	status: z.enum(contentSeriesStatusValues).optional(),
	metadata: z.record(z.string(), z.unknown()).optional(),
});

const seriesUpdateInput = seriesIdInput.extend({
	title: z.string().trim().min(1).max(240).optional(),
	thesis: z.string().trim().min(1).max(2000).optional(),
	arc: z.string().trim().min(1).max(4000).optional(),
	audience: z.enum(contentAudienceValues).optional(),
	platformMix: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
	status: z.enum(contentSeriesStatusValues).optional(),
	metadata: z.record(z.string(), z.unknown()).optional(),
});

const seriesItemInput = seriesIdInput.extend({
	itemType: z.enum(contentSeriesItemTypeValues),
	itemId: z.string().uuid(),
	position: z.number().int().min(1),
	plannedAngle: z.enum(contentAngleTypeValues).optional(),
	note: z.string().trim().max(2000).optional(),
	actorId: z.string().trim().max(120).optional(),
});

const calendarListInput = z
	.object({
		limit: z.number().int().min(1).max(200).default(100),
		offset: z.number().int().min(0).default(0),
		plannedFrom: z.coerce.date().optional(),
		plannedTo: z.coerce.date().optional(),
		targetPlatform: z.enum(contentDraftPlatformValues).optional(),
		contentSeriesId: z.string().uuid().optional(),
		topicId: z.string().uuid().optional(),
		status: z.enum(contentCalendarStatusValues).optional(),
		approvalState: z.enum(contentCalendarApprovalStateValues).optional(),
	})
	.prefault({});

const calendarPlanInput = z.object({
	itemType: z.enum(contentSeriesItemTypeValues),
	itemId: z.string().uuid(),
	plannedDate: z.coerce.date(),
	targetPlatform: z.enum(contentDraftPlatformValues).optional(),
	contentSeriesId: z.string().uuid().nullable().optional(),
	angleType: z.enum(contentAngleTypeValues).optional(),
	status: z.enum(contentCalendarStatusValues).optional(),
	approvalState: z.enum(contentCalendarApprovalStateValues).optional(),
	note: z.string().trim().max(2000).nullable().optional(),
	actorId: z.string().trim().max(120).optional(),
});

const calendarUpdateInput = z.object({
	calendarItemId: z.string().uuid(),
	plannedDate: z.coerce.date().optional(),
	targetPlatform: z.enum(contentDraftPlatformValues).optional(),
	contentSeriesId: z.string().uuid().nullable().optional(),
	angleType: z.enum(contentAngleTypeValues).optional(),
	status: z.enum(contentCalendarStatusValues).optional(),
	approvalState: z.enum(contentCalendarApprovalStateValues).optional(),
	note: z.string().trim().max(2000).nullable().optional(),
	actorId: z.string().trim().max(120).optional(),
});

const publishSnapshotFilterInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(50),
		offset: z.number().int().min(0).default(0),
		contentDraftId: z.string().uuid().optional(),
		targetPlatform: z.enum(contentDraftPlatformValues).optional(),
		status: z.enum(publishSnapshotStatusValues).optional(),
	})
	.prefault({});

const publishSnapshotIdInput = z.object({
	snapshotId: z.string().uuid(),
});

const publishApprovalInput = z.object({
	draftId: z.string().uuid(),
	targetPlatform: z.enum(contentDraftPlatformValues).optional(),
	approverId: z.string().trim().max(120).optional(),
	approvalNote: z.string().trim().max(2000).optional(),
	mediaRefs: z.array(z.string().trim().min(1).max(2000)).max(20).optional(),
});

const cancelPublishSnapshotInput = publishSnapshotIdInput.extend({
	actorId: z.string().trim().max(120).optional(),
	reason: z.string().trim().min(1).max(2000),
});

const externalPostingGateInput = publishSnapshotIdInput.extend({
	targetPlatform: z.enum(contentDraftPlatformValues).optional(),
});

const publishingPlatformAccountInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(20),
		offset: z.number().int().min(0).default(0),
		platform: z.enum(contentDraftPlatformValues).optional(),
		connectionStatus: z.enum(publishingPlatformConnectionStatusValues).optional(),
	})
	.prefault({});

const publishingPlatformRefreshInput = z.object({
	platform: z.enum(["linkedin", "x"] as const),
});

const publishSnapshotPlatformInput = publishSnapshotIdInput.extend({
	targetPlatform: z.enum(["linkedin", "x"] as const).optional(),
	accountKey: z.string().trim().min(1).max(120).optional(),
});

const publishingJobFilterInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(20),
		offset: z.number().int().min(0).default(0),
		publishSnapshotId: z.string().uuid().optional(),
		contentDraftId: z.string().uuid().optional(),
		targetPlatform: z.enum(contentDraftPlatformValues).optional(),
		status: z.enum(publishingJobStatusValues).optional(),
		dueBefore: z.coerce.date().optional(),
	})
	.prefault({});

const schedulePublishSnapshotInput = publishSnapshotIdInput.extend({
	scheduledFor: z.coerce.date(),
	actorId: z.string().trim().max(120).optional(),
	accountKey: z.string().trim().min(1).max(120).optional(),
});

const publishingJobIdInput = z.object({
	jobId: z.string().uuid(),
});

const reschedulePublishingJobInput = publishingJobIdInput.extend({
	scheduledFor: z.coerce.date(),
	actorId: z.string().trim().max(120).optional(),
	note: z.string().trim().max(2000).nullable().optional(),
});

const cancelPublishingJobInput = publishingJobIdInput.extend({
	actorId: z.string().trim().max(120).optional(),
	reason: z.string().trim().min(1).max(2000),
});

const performanceFeedbackFilterInput = z
	.object({
		limit: z.number().int().min(1).max(200).default(50),
		offset: z.number().int().min(0).default(0),
		targetType: z.enum(performanceFeedbackTargetTypeValues).optional(),
		targetId: z.string().trim().max(255).optional(),
		publishSnapshotId: z.string().uuid().optional(),
		contentIdeaId: z.string().uuid().optional(),
		contentDraftId: z.string().uuid().optional(),
		contentSeriesId: z.string().uuid().optional(),
		topicId: z.string().uuid().optional(),
		claimId: z.string().uuid().optional(),
		evidenceId: z.string().uuid().optional(),
		angleType: z.enum(contentAngleTypeValues).optional(),
		platform: z.enum(contentDraftPlatformValues).optional(),
		format: z.enum(contentIdeaFormatValues).optional(),
		source: z.enum(performanceFeedbackSourceValues).optional(),
		occurredFrom: z.coerce.date().optional(),
		occurredTo: z.coerce.date().optional(),
	})
	.prefault({});

const performanceFeedbackInput = z.object({
	targetType: z.enum(performanceFeedbackTargetTypeValues),
	targetId: z.string().trim().min(1).max(255),
	source: z.enum(performanceFeedbackSourceValues).optional(),
	occurredAt: z.coerce.date().optional(),
	platform: z.enum(contentDraftPlatformValues).optional(),
	format: z.enum(contentIdeaFormatValues).optional(),
	angleType: z.enum(contentAngleTypeValues).optional(),
	contentSeriesId: z.string().uuid().nullable().optional(),
	topicIds: z.array(z.string().uuid()).max(50).optional(),
	claimIds: z.array(z.string().uuid()).max(50).optional(),
	evidenceIds: z.array(z.string().uuid()).max(50).optional(),
	impressions: z.number().int().min(0).nullable().optional(),
	engagements: z.number().int().min(0).nullable().optional(),
	saves: z.number().int().min(0).nullable().optional(),
	comments: z.number().int().min(0).nullable().optional(),
	replies: z.number().int().min(0).nullable().optional(),
	clicks: z.number().int().min(0).nullable().optional(),
	platformUrl: z.string().trim().url().max(2000).nullable().optional(),
	qualitativeNote: z.string().trim().max(4000).nullable().optional(),
	outcomeScore: z.number().min(0).max(1).nullable().optional(),
	metadata: z.record(z.string(), z.unknown()).optional(),
	actorId: z.string().trim().max(120).optional(),
});

const performanceFeedbackCsvInput = z.object({
	csvText: z.string().trim().min(1).max(250_000),
	actorId: z.string().trim().max(120).optional(),
});

const publishingMetricsImportInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(25),
		now: z.coerce.date().optional(),
		force: z.boolean().optional(),
		publishingJobId: z.string().uuid().optional(),
		publishSnapshotId: z.string().uuid().optional(),
	})
	.prefault({});

const researchRadarFilterInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(50),
		offset: z.number().int().min(0).default(0),
		status: z.enum(researchRadarStatusValues).optional(),
		domain: z.enum(researchRadarDomainValues).optional(),
		source: z.enum(researchRadarSourceValues).optional(),
		mappingStatus: z.enum(researchRadarMappingStatusValues).optional(),
		contentPlanningEligible: z.boolean().optional(),
		topicId: z.string().uuid().optional(),
		claimId: z.string().uuid().optional(),
		evidenceId: z.string().uuid().optional(),
		openQuestionId: z.string().uuid().optional(),
		observedFrom: z.coerce.date().optional(),
		observedTo: z.coerce.date().optional(),
	})
	.prefault({});

const researchRadarInput = z.object({
	title: z.string().trim().min(3).max(240),
	summary: z.string().trim().min(10).max(4000),
	domain: z.enum(researchRadarDomainValues),
	source: z.enum(researchRadarSourceValues).optional(),
	url: z.string().trim().url().max(2000).nullable().optional(),
	observedAt: z.coerce.date().optional(),
	metadata: z.record(z.string(), z.unknown()).optional(),
	actorId: z.string().trim().max(120).optional(),
});

const researchRadarItemInput = z.object({
	itemId: z.string().uuid(),
});

const researchRadarStatusInput = researchRadarItemInput.extend({
	ownerNote: z.string().trim().max(2000).nullable().optional(),
	actorId: z.string().trim().max(120).optional(),
});

const researchRadarManualMappingInput = researchRadarItemInput.extend({
	topicIds: z.array(z.string().uuid()).max(50).optional(),
	claimIds: z.array(z.string().uuid()).max(50).optional(),
	openQuestionIds: z.array(z.string().uuid()).max(50).optional(),
	ownerNote: z.string().trim().max(2000).nullable().optional(),
	actorId: z.string().trim().max(120).optional(),
});

const researchRadarCsvInput = z.object({
	csvText: z.string().trim().min(1).max(250_000),
	actorId: z.string().trim().max(120).optional(),
});

const researchRadarTaskFilterInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(50),
		offset: z.number().int().min(0).default(0),
		researchRadarItemId: z.string().uuid().optional(),
		taskType: z.enum(researchRadarTaskTypeValues).optional(),
		status: z.enum(researchRadarTaskStatusValues).optional(),
		topicId: z.string().uuid().optional(),
		gapQueueItemId: z.string().uuid().optional(),
	})
	.prefault({});

const researchRadarTaskInput = researchRadarItemInput.extend({
	taskType: z.enum(researchRadarTaskTypeValues),
	title: z.string().trim().min(3).max(240).optional(),
	instructions: z.string().trim().min(10).max(4000).optional(),
	topicId: z.string().uuid().nullable().optional(),
	ownerNote: z.string().trim().max(2000).nullable().optional(),
	actorId: z.string().trim().max(120).optional(),
});

const researchRadarTopicConversionInput = researchRadarItemInput.extend({
	title: z.string().trim().min(3).max(240).optional(),
	description: z.string().trim().max(4000).nullable().optional(),
	ownerNote: z.string().trim().max(2000).nullable().optional(),
	actorId: z.string().trim().max(120).optional(),
});

const researchRadarGapQueueConversionInput = researchRadarItemInput.extend({
	gapType: z.string().trim().min(3).max(160).optional(),
	missingMaterial: z.string().trim().min(3).max(160).optional(),
	reason: z.string().trim().min(10).max(1000).optional(),
	ownerNote: z.string().trim().max(2000).nullable().optional(),
	actorId: z.string().trim().max(120).optional(),
});

const researchRadarPlanningOverrideInput = researchRadarItemInput.extend({
	reason: z.string().trim().min(20).max(2000),
	actorId: z.string().trim().max(120).optional(),
});

const researchRadarPlatformValues = ["x", "linkedin", "web"] as const;
const researchRadarScopeInput = z.object({
	domains: z.array(z.enum(researchRadarDomainValues)).min(1).max(6),
	platforms: z.array(z.enum(researchRadarPlatformValues)).min(1).max(3),
	lookbackHours: z.number().int().min(1).max(168),
	keywords: z.array(z.string().trim().min(1).max(120)).max(25).default([]),
	excludedTerms: z.array(z.string().trim().min(1).max(120)).max(25).default([]),
	watchedAccounts: z.array(z.string().trim().min(1).max(120)).max(25).default([]),
	language: z.string().trim().min(2).max(8).default("en"),
	region: z.string().trim().max(80).nullable().default(null),
	maxCandidates: z.number().int().min(1).max(30).default(10),
	minConfidence: z.number().min(0).max(1).default(0.65),
});

const researchRadarRunInput = z.object({ scope: researchRadarScopeInput });
const researchRadarRunsInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(20),
		offset: z.number().int().min(0).default(0),
	})
	.prefault({});
const researchRadarScheduleInput = z.object({
	name: z.string().trim().min(3).max(120),
	scope: researchRadarScopeInput,
	cadence: z.enum(["daily", "weekly", "interval"]),
	intervalDays: z.number().int().min(2).max(30).nullable().optional(),
	weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
	localTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
	timezone: z.string().trim().min(1).max(80).default("Asia/Dubai"),
});
const researchRadarScheduleEnabledInput = z.object({
	scheduleId: z.string().uuid(),
	enabled: z.boolean(),
});

type Mutable<T> = {
	-readonly [K in keyof T]: T[K];
};

function buildAddPerformanceFeedbackInput(
	input: z.infer<typeof performanceFeedbackInput>,
): AddPerformanceFeedbackInput {
	const output: Mutable<AddPerformanceFeedbackInput> = {
		targetType: input.targetType,
		targetId: input.targetId,
	};
	for (const key of performanceFeedbackOptionalInputKeys) {
		assignDefined(output, key, input[key]);
	}
	return output;
}

function assignDefined<T extends object, K extends keyof T>(
	target: T,
	key: K,
	value: T[K] | undefined,
) {
	if (value !== undefined) {
		target[key] = value;
	}
}

const performanceFeedbackOptionalInputKeys = [
	"source",
	"occurredAt",
	"platform",
	"format",
	"angleType",
	"contentSeriesId",
	"topicIds",
	"claimIds",
	"evidenceIds",
	"impressions",
	"engagements",
	"saves",
	"comments",
	"replies",
	"clicks",
	"platformUrl",
	"qualitativeNote",
	"outcomeScore",
	"metadata",
	"actorId",
] as const satisfies readonly (keyof AddPerformanceFeedbackInput)[];

const draftGenerationInput = z.object({
	ideaId: z.string().uuid(),
	targetFormat: z.enum(contentIdeaFormatValues),
	audience: z.enum(contentAudienceValues).optional(),
	tone: z.enum(contentToneValues).optional(),
	angleType: z.enum(contentAngleTypeValues).optional(),
	targetLength: z.string().trim().min(1).max(80).optional(),
	actorId: z.string().trim().max(120).optional(),
	promptVersion: z.string().trim().min(1).max(80).optional(),
	intentionalContinuationOfMemoryId: z.string().trim().min(1).max(120).optional(),
});

const draftIdInput = z.object({
	draftId: z.string().uuid(),
});

const draftEditInput = draftIdInput.extend({
	title: z.string().trim().min(3).max(240).optional(),
	body: z.string().trim().min(1).max(12000).optional(),
	status: z.enum(contentDraftStatusValues).optional(),
	changeSummary: z.string().trim().max(500).optional(),
	actorId: z.string().trim().max(120).optional(),
});

const draftRegenerationInput = draftIdInput.extend({
	targetFormat: z.enum(contentIdeaFormatValues).optional(),
	audience: z.enum(contentAudienceValues).optional(),
	tone: z.enum(contentToneValues).optional(),
	angleType: z.enum(contentAngleTypeValues).optional(),
	targetLength: z.string().trim().min(1).max(80).optional(),
	actorId: z.string().trim().max(120).optional(),
	promptVersion: z.string().trim().min(1).max(80).optional(),
});

const draftDeleteInput = draftIdInput.extend({
	actorId: z.string().trim().max(120).optional(),
});

const draftRefineInput = draftIdInput.extend({
	instruction: z.string().trim().min(1).max(4000),
	/** Editor text as the owner sees it, which may be ahead of the saved draft. */
	currentTitle: z.string().trim().max(240).optional(),
	currentBody: z.string().trim().max(12_000).optional(),
	actorId: z.string().trim().max(120).optional(),
});

const draftCompareInput = draftIdInput.extend({
	baseVersion: z.number().int().min(1).optional(),
	compareVersion: z.number().int().min(1).optional(),
});

const draftExportInput = draftIdInput.extend({
	version: z.number().int().min(1).optional(),
	format: z.enum(["markdown", "html"] as const),
});

const ideaReuseCheckInput = z.object({
	ideaId: z.string().uuid(),
	intentionalContinuationOfMemoryId: z.string().trim().min(1).max(120).optional(),
});

const draftReuseCheckInput = z.object({
	draftId: z.string().uuid(),
	intentionalContinuationOfMemoryId: z.string().trim().min(1).max(120).optional(),
});

const ideaContinuationInput = z.object({
	ideaId: z.string().uuid(),
	memoryId: z.string().trim().min(1).max(120),
	note: z.string().trim().max(2000).optional(),
	actorId: z.string().trim().max(120).optional(),
});

export const creatorRouter = router({
	ideas: protectedProcedure.input(inboxInput).query(async ({ ctx, input }) => {
		const result = await listContentIdeas(
			{
				limit: input.limit,
				offset: input.offset,
				filters: {
					...(input.status !== undefined && { status: input.status }),
					...(input.targetFormat !== undefined && { targetFormat: input.targetFormat }),
					...(input.audience !== undefined && { audience: input.audience }),
					...(input.sourceStrength !== undefined && { sourceStrength: input.sourceStrength }),
					...(input.topicId !== undefined && { topicId: input.topicId }),
					...(input.minNovelty !== undefined && { minNovelty: input.minNovelty }),
				},
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	drafts: protectedProcedure.input(draftInboxInput).query(async ({ ctx, input }) => {
		const result = await listContentDrafts(
			{
				limit: input.limit,
				offset: input.offset,
				filters: {
					...(input.contentIdeaId !== undefined && { contentIdeaId: input.contentIdeaId }),
					...(input.targetFormat !== undefined && { targetFormat: input.targetFormat }),
					...(input.targetPlatform !== undefined && { targetPlatform: input.targetPlatform }),
					...(input.status !== undefined && { status: input.status }),
				},
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	series: protectedProcedure.input(seriesListInput).query(async ({ ctx, input }) => {
		const result = await listContentSeries(
			{
				limit: input.limit,
				offset: input.offset,
				...(input.status !== undefined && { status: input.status }),
				...(input.audience !== undefined && { audience: input.audience }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	seriesById: protectedProcedure.input(seriesIdInput).query(async ({ ctx, input }) => {
		const result = await getContentSeries(
			{ seriesId: input.seriesId },
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	createSeries: protectedProcedure.input(seriesCreateInput).mutation(async ({ ctx, input }) => {
		const result = await createContentSeries(
			{
				title: input.title,
				thesis: input.thesis,
				arc: input.arc,
				audience: input.audience,
				platformMix: input.platformMix,
				...(input.status !== undefined && { status: input.status }),
				...(input.metadata !== undefined && { metadata: input.metadata }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	updateSeries: protectedProcedure.input(seriesUpdateInput).mutation(async ({ ctx, input }) => {
		const result = await updateContentSeries(
			{
				seriesId: input.seriesId,
				...(input.title !== undefined && { title: input.title }),
				...(input.thesis !== undefined && { thesis: input.thesis }),
				...(input.arc !== undefined && { arc: input.arc }),
				...(input.audience !== undefined && { audience: input.audience }),
				...(input.platformMix !== undefined && { platformMix: input.platformMix }),
				...(input.status !== undefined && { status: input.status }),
				...(input.metadata !== undefined && { metadata: input.metadata }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	assignSeriesItem: protectedProcedure.input(seriesItemInput).mutation(async ({ ctx, input }) => {
		const result = await assignContentSeriesItem(
			{
				seriesId: input.seriesId,
				itemType: input.itemType,
				itemId: input.itemId,
				position: input.position,
				...(input.plannedAngle !== undefined && { plannedAngle: input.plannedAngle }),
				...(input.note !== undefined && { note: input.note }),
				...(input.actorId !== undefined && { actorId: input.actorId }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	calendar: protectedProcedure.input(calendarListInput).query(async ({ ctx, input }) => {
		const result = await listContentCalendar(
			{
				limit: input.limit,
				offset: input.offset,
				...(input.plannedFrom !== undefined && { plannedFrom: input.plannedFrom }),
				...(input.plannedTo !== undefined && { plannedTo: input.plannedTo }),
				...(input.targetPlatform !== undefined && { targetPlatform: input.targetPlatform }),
				...(input.contentSeriesId !== undefined && { contentSeriesId: input.contentSeriesId }),
				...(input.topicId !== undefined && { topicId: input.topicId }),
				...(input.status !== undefined && { status: input.status }),
				...(input.approvalState !== undefined && { approvalState: input.approvalState }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	planCalendarItem: protectedProcedure.input(calendarPlanInput).mutation(async ({ ctx, input }) => {
		const result = await planContentCalendarItem(
			{
				itemType: input.itemType,
				itemId: input.itemId,
				plannedDate: input.plannedDate,
				...(input.targetPlatform !== undefined && { targetPlatform: input.targetPlatform }),
				...(input.contentSeriesId !== undefined && { contentSeriesId: input.contentSeriesId }),
				...(input.angleType !== undefined && { angleType: input.angleType }),
				...(input.status !== undefined && { status: input.status }),
				...(input.approvalState !== undefined && { approvalState: input.approvalState }),
				...(input.note !== undefined && { note: input.note }),
				...(input.actorId !== undefined && { actorId: input.actorId }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	updateCalendarItem: protectedProcedure
		.input(calendarUpdateInput)
		.mutation(async ({ ctx, input }) => {
			const result = await updateContentCalendarItem(
				{
					calendarItemId: input.calendarItemId,
					...(input.plannedDate !== undefined && { plannedDate: input.plannedDate }),
					...(input.targetPlatform !== undefined && { targetPlatform: input.targetPlatform }),
					...(input.contentSeriesId !== undefined && { contentSeriesId: input.contentSeriesId }),
					...(input.angleType !== undefined && { angleType: input.angleType }),
					...(input.status !== undefined && { status: input.status }),
					...(input.approvalState !== undefined && { approvalState: input.approvalState }),
					...(input.note !== undefined && { note: input.note }),
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	publishSnapshots: protectedProcedure
		.input(publishSnapshotFilterInput)
		.query(async ({ ctx, input }) => {
			const result = await listPublishSnapshots(
				{
					limit: input.limit,
					offset: input.offset,
					filters: {
						...(input.contentDraftId !== undefined && { contentDraftId: input.contentDraftId }),
						...(input.targetPlatform !== undefined && { targetPlatform: input.targetPlatform }),
						...(input.status !== undefined && { status: input.status }),
					},
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	publishSnapshot: protectedProcedure
		.input(publishSnapshotIdInput)
		.query(async ({ ctx, input }) => {
			const result = await getPublishSnapshot(
				{ snapshotId: input.snapshotId },
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	approveDraftForPublishing: protectedProcedure
		.input(publishApprovalInput)
		.mutation(async ({ ctx, input }) => {
			const result = await approveContentDraftForPublishing(
				{
					draftId: input.draftId,
					...(input.targetPlatform !== undefined && { targetPlatform: input.targetPlatform }),
					...(input.approverId !== undefined && { approverId: input.approverId }),
					...(input.approvalNote !== undefined && { approvalNote: input.approvalNote }),
					...(input.mediaRefs !== undefined && { mediaRefs: input.mediaRefs }),
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	cancelPublishSnapshot: protectedProcedure
		.input(cancelPublishSnapshotInput)
		.mutation(async ({ ctx, input }) => {
			const result = await cancelPublishSnapshot(
				{
					snapshotId: input.snapshotId,
					reason: input.reason,
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	externalPostingGate: protectedProcedure
		.input(externalPostingGateInput)
		.mutation(async ({ ctx, input }) => {
			const result = await assertExternalPostingAllowed(
				{
					snapshotId: input.snapshotId,
					...(input.targetPlatform !== undefined && { targetPlatform: input.targetPlatform }),
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	publishingPlatformAccounts: protectedProcedure
		.input(publishingPlatformAccountInput)
		.query(async ({ ctx, input }) => {
			const result = await listPublishingPlatformAccounts(
				{
					limit: input.limit,
					offset: input.offset,
					filters: {
						...(input.platform !== undefined && { platform: input.platform }),
						...(input.connectionStatus !== undefined && {
							connectionStatus: input.connectionStatus,
						}),
					},
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	refreshPublishingPlatformAccount: protectedProcedure
		.input(publishingPlatformRefreshInput)
		.mutation(async ({ ctx, input }) => {
			const result = await refreshPublishingPlatformAccount(
				{ platform: input.platform },
				{
					creatorRepo: ctx.deps.creatorRepo,
					publishingPlatformAdapters: ctx.deps.publishingPlatformAdapters,
				},
			);
			return unwrapOrThrow(result);
		}),

	validatePublishSnapshotForPlatform: protectedProcedure
		.input(publishSnapshotPlatformInput)
		.mutation(async ({ ctx, input }) => {
			const result = await validatePublishSnapshotForPlatform(
				{
					snapshotId: input.snapshotId,
					...(input.targetPlatform !== undefined && { targetPlatform: input.targetPlatform }),
					...(input.accountKey !== undefined && { accountKey: input.accountKey }),
				},
				{
					creatorRepo: ctx.deps.creatorRepo,
					publishingPlatformAdapters: ctx.deps.publishingPlatformAdapters,
				},
			);
			return unwrapOrThrow(result);
		}),

	previewPublishSnapshotForPlatform: protectedProcedure
		.input(publishSnapshotPlatformInput)
		.mutation(async ({ ctx, input }) => {
			const result = await previewPublishSnapshotForPlatform(
				{
					snapshotId: input.snapshotId,
					...(input.targetPlatform !== undefined && { targetPlatform: input.targetPlatform }),
					...(input.accountKey !== undefined && { accountKey: input.accountKey }),
				},
				{
					creatorRepo: ctx.deps.creatorRepo,
					publishingPlatformAdapters: ctx.deps.publishingPlatformAdapters,
				},
			);
			return unwrapOrThrow(result);
		}),

	publishingJobs: protectedProcedure
		.input(publishingJobFilterInput)
		.query(async ({ ctx, input }) => {
			const result = await listPublishingJobs(
				{
					limit: input.limit,
					offset: input.offset,
					filters: {
						...(input.publishSnapshotId !== undefined && {
							publishSnapshotId: input.publishSnapshotId,
						}),
						...(input.contentDraftId !== undefined && { contentDraftId: input.contentDraftId }),
						...(input.targetPlatform !== undefined && { targetPlatform: input.targetPlatform }),
						...(input.status !== undefined && { status: input.status }),
						...(input.dueBefore !== undefined && { dueBefore: input.dueBefore }),
					},
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	schedulePublishSnapshot: protectedProcedure
		.input(schedulePublishSnapshotInput)
		.mutation(async ({ ctx, input }) => {
			const result = await schedulePublishSnapshot(
				{
					snapshotId: input.snapshotId,
					scheduledFor: input.scheduledFor,
					...(input.actorId !== undefined && { actorId: input.actorId }),
					...(input.accountKey !== undefined && { accountKey: input.accountKey }),
				},
				{
					creatorRepo: ctx.deps.creatorRepo,
					publishingPlatformAdapters: ctx.deps.publishingPlatformAdapters,
				},
			);
			return unwrapOrThrow(result);
		}),

	reschedulePublishingJob: protectedProcedure
		.input(reschedulePublishingJobInput)
		.mutation(async ({ ctx, input }) => {
			const result = await reschedulePublishingJob(
				{
					jobId: input.jobId,
					scheduledFor: input.scheduledFor,
					...(input.actorId !== undefined && { actorId: input.actorId }),
					...(input.note !== undefined && { note: input.note }),
				},
				{
					creatorRepo: ctx.deps.creatorRepo,
					publishingPlatformAdapters: ctx.deps.publishingPlatformAdapters,
				},
			);
			return unwrapOrThrow(result);
		}),

	cancelPublishingJob: protectedProcedure
		.input(cancelPublishingJobInput)
		.mutation(async ({ ctx, input }) => {
			const result = await cancelPublishingJob(
				{
					jobId: input.jobId,
					reason: input.reason,
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	performanceFeedback: protectedProcedure
		.input(performanceFeedbackFilterInput)
		.query(async ({ ctx, input }) => {
			const filters = {
				...(input.targetType !== undefined && { targetType: input.targetType }),
				...(input.targetId !== undefined && { targetId: input.targetId }),
				...(input.publishSnapshotId !== undefined && {
					publishSnapshotId: input.publishSnapshotId,
				}),
				...(input.contentIdeaId !== undefined && { contentIdeaId: input.contentIdeaId }),
				...(input.contentDraftId !== undefined && { contentDraftId: input.contentDraftId }),
				...(input.contentSeriesId !== undefined && { contentSeriesId: input.contentSeriesId }),
				...(input.topicId !== undefined && { topicId: input.topicId }),
				...(input.claimId !== undefined && { claimId: input.claimId }),
				...(input.evidenceId !== undefined && { evidenceId: input.evidenceId }),
				...(input.angleType !== undefined && { angleType: input.angleType }),
				...(input.platform !== undefined && { platform: input.platform }),
				...(input.format !== undefined && { format: input.format }),
				...(input.source !== undefined && { source: input.source }),
				...(input.occurredFrom !== undefined && { occurredFrom: input.occurredFrom }),
				...(input.occurredTo !== undefined && { occurredTo: input.occurredTo }),
			};
			const result = await listPerformanceFeedback(
				{
					limit: input.limit,
					offset: input.offset,
					filters,
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	performanceFeedbackSummary: protectedProcedure
		.input(performanceFeedbackFilterInput)
		.query(async ({ ctx, input }) => {
			const result = await getPerformanceFeedbackSummary(
				{
					filters: {
						...(input.targetType !== undefined && { targetType: input.targetType }),
						...(input.targetId !== undefined && { targetId: input.targetId }),
						...(input.publishSnapshotId !== undefined && {
							publishSnapshotId: input.publishSnapshotId,
						}),
						...(input.contentIdeaId !== undefined && { contentIdeaId: input.contentIdeaId }),
						...(input.contentDraftId !== undefined && { contentDraftId: input.contentDraftId }),
						...(input.contentSeriesId !== undefined && { contentSeriesId: input.contentSeriesId }),
						...(input.topicId !== undefined && { topicId: input.topicId }),
						...(input.claimId !== undefined && { claimId: input.claimId }),
						...(input.evidenceId !== undefined && { evidenceId: input.evidenceId }),
						...(input.angleType !== undefined && { angleType: input.angleType }),
						...(input.platform !== undefined && { platform: input.platform }),
						...(input.format !== undefined && { format: input.format }),
						...(input.source !== undefined && { source: input.source }),
						...(input.occurredFrom !== undefined && { occurredFrom: input.occurredFrom }),
						...(input.occurredTo !== undefined && { occurredTo: input.occurredTo }),
					},
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	addPerformanceFeedback: protectedProcedure
		.input(performanceFeedbackInput)
		.mutation(async ({ ctx, input }) => {
			const result = await addPerformanceFeedback(buildAddPerformanceFeedbackInput(input), {
				creatorRepo: ctx.deps.creatorRepo,
			});
			return unwrapOrThrow(result);
		}),

	importPerformanceFeedbackCsv: protectedProcedure
		.input(performanceFeedbackCsvInput)
		.mutation(async ({ ctx, input }) => {
			const result = await importPerformanceFeedbackCsv(
				{
					csvText: input.csvText,
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{
					creatorRepo: ctx.deps.creatorRepo,
				},
			);
			return unwrapOrThrow(result);
		}),

	importPublishingMetrics: protectedProcedure
		.input(publishingMetricsImportInput)
		.mutation(async ({ ctx, input }) => {
			const result = await importPublishingMetrics(
				{
					limit: input.limit,
					...(input.now !== undefined && { now: input.now }),
					...(input.force !== undefined && { force: input.force }),
					...(input.publishingJobId !== undefined && { publishingJobId: input.publishingJobId }),
					...(input.publishSnapshotId !== undefined && {
						publishSnapshotId: input.publishSnapshotId,
					}),
				},
				{
					creatorRepo: ctx.deps.creatorRepo,
					publishingPlatformAdapters: ctx.deps.publishingPlatformAdapters,
				},
			);
			return unwrapOrThrow(result);
		}),

	researchRadar: protectedProcedure
		.input(researchRadarFilterInput)
		.query(async ({ ctx, input }) => {
			const result = await listResearchRadarItems(
				{
					limit: input.limit,
					offset: input.offset,
					filters: {
						...(input.status !== undefined && { status: input.status }),
						...(input.domain !== undefined && { domain: input.domain }),
						...(input.source !== undefined && { source: input.source }),
						...(input.mappingStatus !== undefined && { mappingStatus: input.mappingStatus }),
						...(input.contentPlanningEligible !== undefined && {
							contentPlanningEligible: input.contentPlanningEligible,
						}),
						...(input.topicId !== undefined && { topicId: input.topicId }),
						...(input.claimId !== undefined && { claimId: input.claimId }),
						...(input.evidenceId !== undefined && { evidenceId: input.evidenceId }),
						...(input.openQuestionId !== undefined && { openQuestionId: input.openQuestionId }),
						...(input.observedFrom !== undefined && { observedFrom: input.observedFrom }),
						...(input.observedTo !== undefined && { observedTo: input.observedTo }),
					},
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			const page = unwrapOrThrow(result);
			const observations = unwrapOrThrow(
				await ctx.deps.researchRadarAutomationRepo.findResearchRadarObservationsByItemIds(
					page.items.map((item) => item.id),
				),
			);
			const items = page.items.map((item) => ({
				...item,
				observations: observations[item.id] ?? [],
			}));
			return { ...page, items };
		}),

	researchRadarRuns: protectedProcedure
		.input(researchRadarRunsInput)
		.query(async ({ ctx, input }) => {
			const result = await listResearchRadarRuns(input, {
				automationRepo: ctx.deps.researchRadarAutomationRepo,
			});
			return unwrapOrThrow(result);
		}),

	researchRadarSchedules: protectedProcedure.query(async ({ ctx }) => {
		const result = await listResearchRadarSchedules({
			automationRepo: ctx.deps.researchRadarAutomationRepo,
		});
		return unwrapOrThrow(result).map(({ schedule, profile }) => ({
			...schedule,
			scope: profile.scope,
		}));
	}),

	startResearchRadarRun: protectedProcedure
		.input(researchRadarRunInput)
		.mutation(async ({ ctx, input }) => {
			const result = await queueResearchRadarRun(
				{ scope: input.scope, trigger: "manual" },
				{ automationRepo: ctx.deps.researchRadarAutomationRepo },
			);
			const run = unwrapOrThrow(result);
			await inngest.send({
				name: "pkm/research_radar.run_requested",
				data: {
					runId: run.id,
					metadata: {
						correlationId: crypto.randomUUID(),
						source: "api",
						timestamp: new Date().toISOString(),
					},
				},
			});
			return run;
		}),

	createResearchRadarSchedule: protectedProcedure
		.input(researchRadarScheduleInput)
		.mutation(async ({ ctx, input }) => {
			const result = await createResearchRadarSchedule(
				{
					name: input.name,
					scope: input.scope,
					cadence: input.cadence,
					...(input.intervalDays !== undefined && { intervalDays: input.intervalDays }),
					...(input.weekdays !== undefined && { weekdays: input.weekdays }),
					localTime: input.localTime,
					timezone: input.timezone,
				},
				{
					automationRepo: ctx.deps.researchRadarAutomationRepo,
				},
			);
			return unwrapOrThrow(result);
		}),

	setResearchRadarScheduleEnabled: protectedProcedure
		.input(researchRadarScheduleEnabledInput)
		.mutation(async ({ ctx, input }) => {
			const result = await setResearchRadarScheduleEnabled(input, {
				automationRepo: ctx.deps.researchRadarAutomationRepo,
			});
			return unwrapOrThrow(result);
		}),

	researchRadarItem: protectedProcedure
		.input(researchRadarItemInput)
		.query(async ({ ctx, input }) => {
			const result = await getResearchRadarItem(
				{ itemId: input.itemId },
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			const item = unwrapOrThrow(result);
			const observations = unwrapOrThrow(
				await ctx.deps.researchRadarAutomationRepo.findResearchRadarObservationsByItemId(item.id),
			);
			return { ...item, observations };
		}),

	ingestResearchRadarItem: protectedProcedure
		.input(researchRadarInput)
		.mutation(async ({ ctx, input }) => {
			const result = await ingestResearchRadarItem(
				{
					title: input.title,
					summary: input.summary,
					domain: input.domain,
					...(input.source !== undefined && { source: input.source }),
					...(input.url !== undefined && { url: input.url }),
					...(input.observedAt !== undefined && { observedAt: input.observedAt }),
					...(input.metadata !== undefined && { metadata: input.metadata }),
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo, synthesisRepo: ctx.deps.synthesisRepo },
			);
			return unwrapOrThrow(result);
		}),

	importResearchRadarCsv: protectedProcedure
		.input(researchRadarCsvInput)
		.mutation(async ({ ctx, input }) => {
			const result = await importResearchRadarCsv(
				{
					csvText: input.csvText,
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo, synthesisRepo: ctx.deps.synthesisRepo },
			);
			return unwrapOrThrow(result);
		}),

	saveResearchRadarItem: protectedProcedure
		.input(researchRadarStatusInput)
		.mutation(async ({ ctx, input }) => {
			const result = await saveResearchRadarItem(
				{
					itemId: input.itemId,
					...(input.ownerNote !== undefined && { ownerNote: input.ownerNote }),
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	dismissResearchRadarItem: protectedProcedure
		.input(researchRadarStatusInput)
		.mutation(async ({ ctx, input }) => {
			const result = await dismissResearchRadarItem(
				{
					itemId: input.itemId,
					...(input.ownerNote !== undefined && { ownerNote: input.ownerNote }),
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	mapResearchRadarItem: protectedProcedure
		.input(researchRadarManualMappingInput)
		.mutation(async ({ ctx, input }) => {
			const result = await mapResearchRadarItem(
				{
					itemId: input.itemId,
					...(input.topicIds !== undefined && { topicIds: input.topicIds }),
					...(input.claimIds !== undefined && { claimIds: input.claimIds }),
					...(input.openQuestionIds !== undefined && { openQuestionIds: input.openQuestionIds }),
					...(input.ownerNote !== undefined && { ownerNote: input.ownerNote }),
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo, synthesisRepo: ctx.deps.synthesisRepo },
			);
			return unwrapOrThrow(result);
		}),

	researchRadarTasks: protectedProcedure
		.input(researchRadarTaskFilterInput)
		.query(async ({ ctx, input }) => {
			const result = await listResearchRadarTasks(
				{
					limit: input.limit,
					offset: input.offset,
					filters: {
						...(input.researchRadarItemId !== undefined && {
							researchRadarItemId: input.researchRadarItemId,
						}),
						...(input.taskType !== undefined && { taskType: input.taskType }),
						...(input.status !== undefined && { status: input.status }),
						...(input.topicId !== undefined && { topicId: input.topicId }),
						...(input.gapQueueItemId !== undefined && { gapQueueItemId: input.gapQueueItemId }),
					},
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	createResearchRadarTask: protectedProcedure
		.input(researchRadarTaskInput)
		.mutation(async ({ ctx, input }) => {
			const result = await createResearchRadarTask(
				{
					itemId: input.itemId,
					taskType: input.taskType,
					...(input.title !== undefined && { title: input.title }),
					...(input.instructions !== undefined && { instructions: input.instructions }),
					...(input.topicId !== undefined && { topicId: input.topicId }),
					...(input.ownerNote !== undefined && { ownerNote: input.ownerNote }),
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo, synthesisRepo: ctx.deps.synthesisRepo },
			);
			return unwrapOrThrow(result);
		}),

	createResearchRadarTopic: protectedProcedure
		.input(researchRadarTopicConversionInput)
		.mutation(async ({ ctx, input }) => {
			const result = await createTopicFromResearchRadarItem(
				{
					itemId: input.itemId,
					...(input.title !== undefined && { title: input.title }),
					...(input.description !== undefined && { description: input.description }),
					...(input.ownerNote !== undefined && { ownerNote: input.ownerNote }),
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo, synthesisRepo: ctx.deps.synthesisRepo },
			);
			return unwrapOrThrow(result);
		}),

	createResearchRadarGapQueueItem: protectedProcedure
		.input(researchRadarGapQueueConversionInput)
		.mutation(async ({ ctx, input }) => {
			const result = await createGapQueueItemFromResearchRadarItem(
				{
					itemId: input.itemId,
					...(input.gapType !== undefined && { gapType: input.gapType }),
					...(input.missingMaterial !== undefined && { missingMaterial: input.missingMaterial }),
					...(input.reason !== undefined && { reason: input.reason }),
					...(input.ownerNote !== undefined && { ownerNote: input.ownerNote }),
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{
					creatorRepo: ctx.deps.creatorRepo,
					documentRepo: ctx.deps.documentRepo,
					sourceProfileRepo: ctx.deps.sourceProfileRepo,
					gapQueueRepo: ctx.deps.gapQueueRepo,
				},
			);
			return unwrapOrThrow(result);
		}),

	overrideResearchRadarPlanning: protectedProcedure
		.input(researchRadarPlanningOverrideInput)
		.mutation(async ({ ctx, input }) => {
			const result = await overrideResearchRadarPlanningEligibility(
				{
					itemId: input.itemId,
					reason: input.reason,
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	generateForTopicPage: protectedProcedure
		.input(topicPageGenerationInput)
		.mutation(async ({ ctx, input }) => {
			const result = await generateContentIdeasForTopicPage(
				{
					topicPageId: input.topicPageId,
					maxIdeas: input.maxIdeas,
					...(input.targetFormats !== undefined && { targetFormats: input.targetFormats }),
					...(input.audience !== undefined && { audience: input.audience }),
					...(input.tone !== undefined && { tone: input.tone }),
					...(input.promptVersion !== undefined && { promptVersion: input.promptVersion }),
				},
				{
					creatorRepo: ctx.deps.creatorRepo,
					sourceProfileRepo: ctx.deps.sourceProfileRepo,
					synthesisRepo: ctx.deps.synthesisRepo,
					aiUsageRepo: ctx.deps.aiUsageRepo,
					llmClient: ctx.deps.llmClient,
					aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
				},
			);
			return unwrapOrThrow(result);
		}),

	generateFromHighValueTopics: protectedProcedure
		.input(highValueGenerationInput)
		.mutation(async ({ ctx, input }) => {
			const result = await generateContentIdeasFromHighValueTopics(
				{
					maxTopics: input.maxTopics,
					maxIdeasPerTopic: input.maxIdeasPerTopic,
					...(input.targetFormats !== undefined && { targetFormats: input.targetFormats }),
					...(input.audience !== undefined && { audience: input.audience }),
					...(input.tone !== undefined && { tone: input.tone }),
					...(input.promptVersion !== undefined && { promptVersion: input.promptVersion }),
				},
				{
					creatorRepo: ctx.deps.creatorRepo,
					sourceProfileRepo: ctx.deps.sourceProfileRepo,
					synthesisRepo: ctx.deps.synthesisRepo,
					aiUsageRepo: ctx.deps.aiUsageRepo,
					llmClient: ctx.deps.llmClient,
					aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
				},
			);
			return unwrapOrThrow(result);
		}),

	generateDraft: protectedProcedure.input(draftGenerationInput).mutation(async ({ ctx, input }) => {
		const result = await generateContentDraft(
			{
				ideaId: input.ideaId,
				targetFormat: input.targetFormat,
				...(input.audience !== undefined && { audience: input.audience }),
				...(input.tone !== undefined && { tone: input.tone }),
				...(input.angleType !== undefined && { angleType: input.angleType }),
				...(input.targetLength !== undefined && { targetLength: input.targetLength }),
				...(input.actorId !== undefined && { actorId: input.actorId }),
				...(input.promptVersion !== undefined && { promptVersion: input.promptVersion }),
				...(input.intentionalContinuationOfMemoryId !== undefined && {
					intentionalContinuationOfMemoryId: input.intentionalContinuationOfMemoryId,
				}),
			},
			{
				creatorRepo: ctx.deps.creatorRepo,
				sourceProfileRepo: ctx.deps.sourceProfileRepo,
				synthesisRepo: ctx.deps.synthesisRepo,
				aiUsageRepo: ctx.deps.aiUsageRepo,
				llmClient: ctx.deps.llmClient,
				...(ctx.deps.decisionRecordRepo !== undefined && {
					decisionRecordRepo: ctx.deps.decisionRecordRepo,
				}),
				aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
			},
		);
		return unwrapOrThrow(result);
	}),

	checkIdeaReuse: protectedProcedure.input(ideaReuseCheckInput).query(async ({ ctx, input }) => {
		const result = await checkContentIdeaReuse(
			{
				ideaId: input.ideaId,
				...(input.intentionalContinuationOfMemoryId !== undefined && {
					intentionalContinuationOfMemoryId: input.intentionalContinuationOfMemoryId,
				}),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	checkDraftReuse: protectedProcedure.input(draftReuseCheckInput).query(async ({ ctx, input }) => {
		const result = await checkContentDraftReuse(
			{
				draftId: input.draftId,
				...(input.intentionalContinuationOfMemoryId !== undefined && {
					intentionalContinuationOfMemoryId: input.intentionalContinuationOfMemoryId,
				}),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	markIdeaContinuation: protectedProcedure
		.input(ideaContinuationInput)
		.mutation(async ({ ctx, input }) => {
			const result = await markContentIdeaContinuation(
				{
					ideaId: input.ideaId,
					memoryId: input.memoryId,
					...(input.note !== undefined && { note: input.note }),
					...(input.actorId !== undefined && { actorId: input.actorId }),
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	regenerateDraft: protectedProcedure
		.input(draftRegenerationInput)
		.mutation(async ({ ctx, input }) => {
			const result = await regenerateContentDraft(
				{
					draftId: input.draftId,
					...(input.targetFormat !== undefined && { targetFormat: input.targetFormat }),
					...(input.audience !== undefined && { audience: input.audience }),
					...(input.tone !== undefined && { tone: input.tone }),
					...(input.angleType !== undefined && { angleType: input.angleType }),
					...(input.targetLength !== undefined && { targetLength: input.targetLength }),
					...(input.actorId !== undefined && { actorId: input.actorId }),
					...(input.promptVersion !== undefined && { promptVersion: input.promptVersion }),
				},
				{
					creatorRepo: ctx.deps.creatorRepo,
					sourceProfileRepo: ctx.deps.sourceProfileRepo,
					synthesisRepo: ctx.deps.synthesisRepo,
					aiUsageRepo: ctx.deps.aiUsageRepo,
					llmClient: ctx.deps.llmClient,
					...(ctx.deps.decisionRecordRepo !== undefined && {
						decisionRecordRepo: ctx.deps.decisionRecordRepo,
					}),
					aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
				},
			);
			return unwrapOrThrow(result);
		}),

	editDraft: protectedProcedure.input(draftEditInput).mutation(async ({ ctx, input }) => {
		const result = await editContentDraft(
			{
				draftId: input.draftId,
				...(input.title !== undefined && { title: input.title }),
				...(input.body !== undefined && { body: input.body }),
				...(input.status !== undefined && { status: input.status }),
				...(input.changeSummary !== undefined && { changeSummary: input.changeSummary }),
				...(input.actorId !== undefined && { actorId: input.actorId }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	deleteDraft: protectedProcedure.input(draftDeleteInput).mutation(async ({ ctx, input }) => {
		const result = await deleteContentDraft(
			{
				draftId: input.draftId,
				...(input.actorId !== undefined && { actorId: input.actorId }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	draftRefinement: protectedProcedure.input(draftIdInput).query(async ({ ctx, input }) => {
		const result = await listContentDraftRefinement(
			{ draftId: input.draftId },
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	refineDraft: protectedProcedure.input(draftRefineInput).mutation(async ({ ctx, input }) => {
		const result = await refineContentDraft(
			{
				draftId: input.draftId,
				instruction: input.instruction,
				...(input.currentTitle !== undefined && { currentTitle: input.currentTitle }),
				...(input.currentBody !== undefined && { currentBody: input.currentBody }),
				...(input.actorId !== undefined && { actorId: input.actorId }),
			},
			{
				creatorRepo: ctx.deps.creatorRepo,
				sourceProfileRepo: ctx.deps.sourceProfileRepo,
				synthesisRepo: ctx.deps.synthesisRepo,
				aiUsageRepo: ctx.deps.aiUsageRepo,
				llmClient: ctx.deps.llmClient,
				...(ctx.deps.decisionRecordRepo !== undefined && {
					decisionRecordRepo: ctx.deps.decisionRecordRepo,
				}),
				aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
			},
		);
		return unwrapOrThrow(result);
	}),

	draftVersions: protectedProcedure.input(draftIdInput).query(async ({ ctx, input }) => {
		const result = await listContentDraftVersions(
			{ draftId: input.draftId },
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	compareDraftVersions: protectedProcedure
		.input(draftCompareInput)
		.query(async ({ ctx, input }) => {
			const result = await compareContentDraftVersions(
				{
					draftId: input.draftId,
					...(input.baseVersion !== undefined && { baseVersion: input.baseVersion }),
					...(input.compareVersion !== undefined && { compareVersion: input.compareVersion }),
				},
				{ creatorRepo: ctx.deps.creatorRepo },
			);
			return unwrapOrThrow(result);
		}),

	exportDraft: protectedProcedure.input(draftExportInput).query(async ({ ctx, input }) => {
		const result = await exportContentDraft(
			{
				draftId: input.draftId,
				format: input.format,
				...(input.version !== undefined && { version: input.version }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	saveIdea: protectedProcedure.input(lifecycleInput).mutation(async ({ ctx, input }) => {
		const result = await saveContentIdea(
			{
				ideaId: input.ideaId,
				...(input.note !== undefined && { note: input.note }),
				...(input.actorId !== undefined && { actorId: input.actorId }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	rejectIdea: protectedProcedure.input(lifecycleInput).mutation(async ({ ctx, input }) => {
		const result = await rejectContentIdea(
			{
				ideaId: input.ideaId,
				...(input.note !== undefined && { note: input.note }),
				...(input.actorId !== undefined && { actorId: input.actorId }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	annotateIdea: protectedProcedure.input(annotationInput).mutation(async ({ ctx, input }) => {
		const result = await annotateContentIdea(
			{
				ideaId: input.ideaId,
				note: input.note,
				...(input.actorId !== undefined && { actorId: input.actorId }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	mergeIdeas: protectedProcedure.input(mergeInput).mutation(async ({ ctx, input }) => {
		const result = await mergeContentIdeas(
			{
				sourceIdeaId: input.sourceIdeaId,
				targetIdeaId: input.targetIdeaId,
				...(input.note !== undefined && { note: input.note }),
				...(input.actorId !== undefined && { actorId: input.actorId }),
			},
			{ creatorRepo: ctx.deps.creatorRepo },
		);
		return unwrapOrThrow(result);
	}),

	regenerateIdea: protectedProcedure.input(regenerationInput).mutation(async ({ ctx, input }) => {
		const result = await regenerateContentIdea(
			{
				ideaId: input.ideaId,
				maxIdeas: input.maxIdeas,
				...(input.note !== undefined && { note: input.note }),
				...(input.actorId !== undefined && { actorId: input.actorId }),
				...(input.promptVersion !== undefined && { promptVersion: input.promptVersion }),
			},
			{
				creatorRepo: ctx.deps.creatorRepo,
				sourceProfileRepo: ctx.deps.sourceProfileRepo,
				synthesisRepo: ctx.deps.synthesisRepo,
				aiUsageRepo: ctx.deps.aiUsageRepo,
				llmClient: ctx.deps.llmClient,
			},
		);
		return unwrapOrThrow(result);
	}),
});

export type CreatorRouter = typeof creatorRouter;
