/**
 * Creator Engine Use Cases
 *
 * Mines source-grounded Content Ideas from Topic Pages and exposes the first
 * owner-facing idea inbox.
 */

import {
	ContentAngleType,
	ContentAudience,
	ContentCalendarApprovalState,
	ContentCalendarStatus,
	ContentDraftGroundingType,
	ContentDraftPlatform,
	ContentDraftStatus,
	ContentIdeaEventType,
	ContentIdeaFormat,
	ContentIdeaGroundingType,
	ContentIdeaStatus,
	type ContentMemoryReuseCandidate,
	type ContentMemoryReuseCheck,
	type ContentMemoryReuseSubject,
	ContentMemorySourceType,
	ContentTone,
	DEFAULT_PUBLISHING_PLATFORM_CAPABILITIES,
	PerformanceFeedbackSource,
	PerformanceFeedbackTargetType,
	type PublishSnapshotPlatformPreview,
	type PublishSnapshotPlatformValidation,
	PublishingAdapterErrorKind,
	PublishingJobEventType,
	PublishingJobStatus,
	type PublishingPlatformCapabilities,
	PublishingPlatformConnectionStatus,
	buildPublishingJobIdempotencyKey,
	canCancelPublishingJob,
	canReschedulePublishingJob,
	clampScore,
	evaluateContentCalendarStatusTransition,
	evaluateContentDraftGroundingPolicy,
	evaluateContentIdeaLifecycleTransition,
	evaluateContentIdeaReviewPolicy,
	evaluateContentMemoryReuse,
	evaluatePerformanceFeedbackSignal,
	evaluatePublishSnapshotCancellation,
	evaluatePublishSnapshotPostingGate,
	evaluatePublishingApprovalPolicy,
	evaluatePublishingJobRetry,
	evaluatePublishingSchedulePolicy,
	normalizeContentIdeaTitle,
	scoreContentIdeaRanking,
	validatePublishingCredentialIsolation,
} from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import { z } from "zod";
import type { ILLMClient, JSONSchema } from "../ports/llm.ts";
import type {
	IPublishingPlatformAdapter,
	PublishingPlatformAccountProbe,
	PublishingPlatformAdapterError,
	PublishingPlatformAdapterRegistry,
} from "../ports/publishing.ts";
import type {
	ContentAudience as ContentAudienceValue,
	ContentCalendarApprovalState as ContentCalendarApprovalStateValue,
	ContentCalendarFilters,
	ContentCalendarItem,
	ContentCalendarItemUpdate,
	ContentCalendarStatus as ContentCalendarStatusValue,
	ContentDraft,
	ContentDraftFilters,
	ContentDraftGroundingType as ContentDraftGroundingTypeValue,
	ContentDraftPlatform as ContentDraftPlatformValue,
	ContentDraftRefinementMessage,
	ContentDraftRevisionUpdate,
	ContentDraftStatus as ContentDraftStatusValue,
	ContentDraftVersion,
	ContentDraftWithGrounding,
	ContentIdeaEvent,
	ContentIdeaEventType as ContentIdeaEventTypeValue,
	ContentIdeaFilters,
	ContentIdeaFormat as ContentIdeaFormatValue,
	ContentIdeaGroundingType as ContentIdeaGroundingTypeValue,
	ContentIdeaStatus as ContentIdeaStatusValue,
	ContentIdeaWithGrounding,
	ContentMemoryItem,
	ContentPerformanceFeedback,
	ContentPerformanceFeedbackFilters,
	ContentSeriesFilters,
	ContentSeriesItem,
	ContentSeriesItemType,
	ContentSeriesStatus,
	ContentSeriesUpdate,
	ContentSeriesWithItems,
	ContentTone as ContentToneValue,
	DatabaseError,
	IAiModelSettingsRepository,
	IAiUsageRepository,
	ICreatorRepository,
	IDecisionRecordRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
	NewContentCalendarItem,
	NewContentDraftWithGrounding,
	NewContentIdeaWithGrounding,
	NewContentMemoryItem,
	NewContentPerformanceFeedback,
	NewContentSeries,
	NewPublishingJob,
	PaginatedResult,
	PerformanceFeedbackSource as PerformanceFeedbackSourceValue,
	PerformanceFeedbackTargetType as PerformanceFeedbackTargetTypeValue,
	PublishSnapshot,
	PublishSnapshotFilters,
	PublishingAuditEvent,
	PublishingJob,
	PublishingJobEvent,
	PublishingJobFilters,
	PublishingPlatformAccount,
	PublishingPlatformAccountFilters,
	SourceProfile,
	SynthesisInsightType,
	TopicPageWithContent,
} from "../ports/repositories.ts";
import { createAiUsageTracker } from "../utils/ai-usage-tracker.ts";
import { resolveAiModelForTask } from "./ai-model-settings.ts";
import { runDecision } from "./decision-service.ts";

const DEFAULT_PROMPT_VERSION = "content-idea-mining-v1";
const DEFAULT_DRAFT_PROMPT_VERSION = "content-draft-generation-v1";
const DEFAULT_MAX_IDEAS = 6;
const DEFAULT_HIGH_VALUE_TOPIC_LIMIT = 5;

const contentIdeaFormatValues = [
	ContentIdeaFormat.LinkedInPost,
	ContentIdeaFormat.XPost,
	ContentIdeaFormat.XThread,
	ContentIdeaFormat.LongFormArticleOutline,
	ContentIdeaFormat.ConferenceTalkOutline,
	ContentIdeaFormat.InternalTrainingOutline,
	ContentIdeaFormat.PresentationNarrative,
	ContentIdeaFormat.SlideBySlideOutline,
] as const;

const contentAudienceValues = [
	ContentAudience.TechnicalBuilder,
	ContentAudience.TechnicalLeader,
	ContentAudience.ExecutiveOperator,
	ContentAudience.FounderOwner,
	ContentAudience.GeneralTechnical,
] as const;

const contentToneValues = [
	ContentTone.Practical,
	ContentTone.Analytical,
	ContentTone.Contrarian,
	ContentTone.Teaching,
	ContentTone.CaseStudy,
	ContentTone.Strategic,
] as const;

const contentAngleTypeValues = [
	ContentAngleType.Teach,
	ContentAngleType.Argue,
	ContentAngleType.Compare,
	ContentAngleType.Story,
	ContentAngleType.Framework,
	ContentAngleType.Checklist,
	ContentAngleType.TrendResponse,
] as const;

const socialDraftFormatValues = [
	ContentIdeaFormat.LinkedInPost,
	ContentIdeaFormat.XPost,
	ContentIdeaFormat.XThread,
] as const;

const structuredDraftFormatValues = [
	ContentIdeaFormat.LongFormArticleOutline,
	ContentIdeaFormat.InternalTrainingOutline,
	ContentIdeaFormat.ConferenceTalkOutline,
	ContentIdeaFormat.PresentationNarrative,
	ContentIdeaFormat.SlideBySlideOutline,
] as const;

const contentDraftFormatValues = [
	...socialDraftFormatValues,
	...structuredDraftFormatValues,
] as const;

const contentDraftPlatformValues = [
	ContentDraftPlatform.LinkedIn,
	ContentDraftPlatform.X,
	ContentDraftPlatform.Internal,
] as const;

const contentDraftStatusValues = [
	ContentDraftStatus.Draft,
	ContentDraftStatus.NeedsReview,
	ContentDraftStatus.ReadyForReview,
	ContentDraftStatus.Approved,
	ContentDraftStatus.Archived,
] as const;

const contentSeriesStatusValues = [
	"planned",
	"active",
	"paused",
	"completed",
	"archived",
] as const satisfies readonly ContentSeriesStatus[];

const contentSeriesItemTypeValues = [
	"content_idea",
	"content_draft",
] as const satisfies readonly ContentSeriesItemType[];

const contentCalendarStatusValues = [
	ContentCalendarStatus.idea,
	ContentCalendarStatus.selected,
	ContentCalendarStatus.drafting,
	ContentCalendarStatus.readyForReview,
	ContentCalendarStatus.approved,
	ContentCalendarStatus.scheduled,
	ContentCalendarStatus.published,
	ContentCalendarStatus.archived,
] as const;

const contentCalendarApprovalStateValues = [
	ContentCalendarApprovalState.notReviewed,
	ContentCalendarApprovalState.needsReview,
	ContentCalendarApprovalState.internallyApproved,
	ContentCalendarApprovalState.publishingApprovalRequired,
	ContentCalendarApprovalState.publishingApproved,
	ContentCalendarApprovalState.blocked,
] as const;

const publishSnapshotStatusValues = ["approved", "cancelled"] as const;

const publishingJobStatusValues = [
	PublishingJobStatus.Scheduled,
	PublishingJobStatus.Posting,
	PublishingJobStatus.Retrying,
	PublishingJobStatus.Posted,
	PublishingJobStatus.Failed,
	PublishingJobStatus.Cancelled,
] as const;

const publishingPlatformConnectionStatusValues = [
	PublishingPlatformConnectionStatus.connected,
	PublishingPlatformConnectionStatus.missingCredentials,
	PublishingPlatformConnectionStatus.disabled,
	PublishingPlatformConnectionStatus.authFailed,
] as const;

const performanceFeedbackSourceValues = [
	PerformanceFeedbackSource.manual,
	PerformanceFeedbackSource.csvImport,
	PerformanceFeedbackSource.platformImport,
] as const;

const performanceFeedbackTargetTypeValues = [
	PerformanceFeedbackTargetType.publishSnapshot,
	PerformanceFeedbackTargetType.contentIdea,
	PerformanceFeedbackTargetType.contentDraft,
	PerformanceFeedbackTargetType.angle,
	PerformanceFeedbackTargetType.topic,
	PerformanceFeedbackTargetType.claim,
	PerformanceFeedbackTargetType.contentSeries,
] as const;

const contentDraftExportFormatValues = ["markdown", "html"] as const;

const contentIdeaCandidateSchema = z.object({
	title: z.string().trim().min(3).max(240),
	thesis: z.string().trim().min(10).max(800),
	rationale: z.string().trim().min(10).max(1000),
	targetFormat: z.enum(contentIdeaFormatValues),
	audience: z.enum(contentAudienceValues),
	tone: z.enum(contentToneValues),
	angleType: z.enum(contentAngleTypeValues),
	targetLength: z.string().trim().min(1).max(80).default("medium"),
	claimIds: z.array(z.string()).default([]),
	evidenceIds: z.array(z.string()).default([]),
	insightIds: z.array(z.string()).default([]),
	usefulness: z.number().min(0).max(1).default(0.7),
	groundingSummary: z.string().trim().min(1).max(1000).optional(),
});

const contentIdeaResponseSchema = z.object({
	ideas: z.array(contentIdeaCandidateSchema).min(0).max(12),
});

const contentDraftSectionSchema = z.object({
	label: z.string().trim().min(1).max(80),
	text: z.string().trim().min(1).max(1000),
	sourceBacked: z.boolean().default(true),
});

const contentDraftCandidateSchema = z.object({
	title: z.string().trim().min(3).max(240),
	body: z.string().trim().min(20).max(8000),
	angleSummary: z.string().trim().min(10).max(800),
	sourceBackedClaims: z.array(z.string().trim().min(1).max(500)).min(1).max(12),
	speculativeCommentary: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
	sections: z.array(contentDraftSectionSchema).max(24).default([]),
	warnings: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
});

const contentDraftResponseSchema = z.object({
	draft: contentDraftCandidateSchema,
});

type ContentIdeaCandidate = z.infer<typeof contentIdeaCandidateSchema>;
type ContentDraftCandidate = z.infer<typeof contentDraftCandidateSchema>;
type CreatorResult<T> = Result<T, DatabaseError>;
type TopicPageClaimItem = TopicPageWithContent["claims"][number];
type TopicPageEvidenceItem = TopicPageClaimItem["evidence"][number];
type TopicPageInsightItem = TopicPageWithContent["insights"][number];

export interface CreatorGenerationDeps {
	readonly creatorRepo: ICreatorRepository;
	readonly sourceProfileRepo: ISourceProfileRepository;
	readonly synthesisRepo: ISynthesisRepository;
	readonly aiUsageRepo: IAiUsageRepository;
	readonly llmClient: ILLMClient;
	readonly decisionRecordRepo?: IDecisionRecordRepository;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
}

export interface CreatorReadDeps {
	readonly creatorRepo: ICreatorRepository;
}

export interface PublishingPlatformDeps extends CreatorReadDeps {
	readonly publishingPlatformAdapters: PublishingPlatformAdapterRegistry;
}

export interface ContentIdeaGenerationInput {
	readonly topicPageId: string;
	readonly maxIdeas?: number;
	readonly targetFormats?: readonly ContentIdeaFormatValue[];
	readonly audience?: ContentAudienceValue;
	readonly tone?: ContentToneValue;
	readonly promptVersion?: string;
}

export interface HighValueContentIdeaGenerationInput {
	readonly maxTopics?: number;
	readonly maxIdeasPerTopic?: number;
	readonly targetFormats?: readonly ContentIdeaFormatValue[];
	readonly audience?: ContentAudienceValue;
	readonly tone?: ContentToneValue;
	readonly promptVersion?: string;
}

export interface ContentIdeaInboxInput {
	readonly limit?: number;
	readonly offset?: number;
	readonly filters?: ContentIdeaFilters;
}

export interface ContentDraftInboxInput {
	readonly limit?: number;
	readonly offset?: number;
	readonly filters?: ContentDraftFilters;
}

export interface ContentSeriesListInput {
	readonly limit?: number;
	readonly offset?: number;
	readonly status?: ContentSeriesStatus;
	readonly audience?: ContentAudienceValue;
}

export interface CreateContentSeriesInput {
	readonly title: string;
	readonly thesis: string;
	readonly arc: string;
	readonly audience: ContentAudienceValue;
	readonly platformMix?: readonly string[];
	readonly status?: ContentSeriesStatus;
	readonly metadata?: Record<string, unknown>;
}

export interface UpdateContentSeriesInput {
	readonly seriesId: string;
	readonly title?: string;
	readonly thesis?: string;
	readonly arc?: string;
	readonly audience?: ContentAudienceValue;
	readonly platformMix?: readonly string[];
	readonly status?: ContentSeriesStatus;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentSeriesDetailInput {
	readonly seriesId: string;
}

export interface AssignContentSeriesItemInput {
	readonly seriesId: string;
	readonly itemType: ContentSeriesItemType;
	readonly itemId: string;
	readonly position: number;
	readonly plannedAngle?: ContentAngleType;
	readonly note?: string;
	readonly actorId?: string;
}

export interface ContentCalendarListInput {
	readonly limit?: number;
	readonly offset?: number;
	readonly plannedFrom?: Date | string;
	readonly plannedTo?: Date | string;
	readonly targetPlatform?: ContentDraftPlatformValue;
	readonly contentSeriesId?: string;
	readonly topicId?: string;
	readonly status?: ContentCalendarStatusValue;
	readonly approvalState?: ContentCalendarApprovalStateValue;
}

export interface PlanContentCalendarItemInput {
	readonly itemType: ContentSeriesItemType;
	readonly itemId: string;
	readonly plannedDate: Date | string;
	readonly targetPlatform?: ContentDraftPlatformValue;
	readonly contentSeriesId?: string | null;
	readonly angleType?: ContentAngleType;
	readonly status?: ContentCalendarStatusValue;
	readonly approvalState?: ContentCalendarApprovalStateValue;
	readonly note?: string | null;
	readonly actorId?: string;
}

export interface UpdateContentCalendarItemInput {
	readonly calendarItemId: string;
	readonly plannedDate?: Date | string;
	readonly targetPlatform?: ContentDraftPlatformValue;
	readonly contentSeriesId?: string | null;
	readonly angleType?: ContentAngleType;
	readonly status?: ContentCalendarStatusValue;
	readonly approvalState?: ContentCalendarApprovalStateValue;
	readonly note?: string | null;
	readonly actorId?: string;
}

export interface PublishSnapshotListInput {
	readonly limit?: number;
	readonly offset?: number;
	readonly filters?: PublishSnapshotFilters;
}

export interface PublishSnapshotGetInput {
	readonly snapshotId: string;
}

export interface ApproveContentDraftForPublishingInput {
	readonly draftId: string;
	readonly targetPlatform?: ContentDraftPlatformValue;
	readonly approverId?: string;
	readonly approvalNote?: string;
	readonly mediaRefs?: readonly string[];
}

export interface CancelPublishSnapshotInput {
	readonly snapshotId: string;
	readonly actorId?: string;
	readonly reason: string;
}

export interface AssertExternalPostingAllowedInput {
	readonly snapshotId: string;
	readonly targetPlatform?: ContentDraftPlatformValue;
}

export interface PublishingPlatformAccountListInput {
	readonly limit?: number;
	readonly offset?: number;
	readonly filters?: PublishingPlatformAccountFilters;
}

export interface RefreshPublishingPlatformAccountInput {
	readonly platform: ContentDraftPlatformValue;
}

export interface ValidatePublishSnapshotForPlatformInput {
	readonly snapshotId: string;
	readonly targetPlatform?: ContentDraftPlatformValue;
	readonly accountKey?: string;
}

export interface PreviewPublishSnapshotForPlatformInput {
	readonly snapshotId: string;
	readonly targetPlatform?: ContentDraftPlatformValue;
	readonly accountKey?: string;
}

export interface PerformanceFeedbackListInput {
	readonly limit?: number;
	readonly offset?: number;
	readonly filters?: ContentPerformanceFeedbackFilters;
}

export interface AddPerformanceFeedbackInput {
	readonly targetType: PerformanceFeedbackTargetTypeValue;
	readonly targetId: string;
	readonly source?: PerformanceFeedbackSourceValue;
	readonly occurredAt?: Date | string;
	readonly platform?: ContentDraftPlatformValue;
	readonly format?: ContentIdeaFormatValue;
	readonly angleType?: ContentAngleType;
	readonly contentSeriesId?: string | null;
	readonly topicIds?: readonly string[];
	readonly claimIds?: readonly string[];
	readonly evidenceIds?: readonly string[];
	readonly impressions?: number | null;
	readonly engagements?: number | null;
	readonly saves?: number | null;
	readonly comments?: number | null;
	readonly replies?: number | null;
	readonly clicks?: number | null;
	readonly platformUrl?: string | null;
	readonly qualitativeNote?: string | null;
	readonly outcomeScore?: number | null;
	readonly metadata?: Record<string, unknown>;
	readonly actorId?: string;
}

export interface ImportPerformanceFeedbackCsvInput {
	readonly csvText: string;
	readonly actorId?: string;
}

export interface PerformanceFeedbackSummaryInput {
	readonly filters?: ContentPerformanceFeedbackFilters;
}

export interface ContentDraftGenerationInput {
	readonly ideaId: string;
	readonly targetFormat?: (typeof contentDraftFormatValues)[number];
	readonly audience?: ContentAudienceValue;
	readonly tone?: ContentToneValue;
	readonly angleType?: ContentAngleType;
	readonly targetLength?: string;
	readonly promptVersion?: string;
	readonly actorId?: string;
	readonly regeneratedFromDraftId?: string;
	readonly intentionalContinuationOfMemoryId?: string;
}

export interface ContentDraftRegenerationInput {
	readonly draftId: string;
	readonly targetFormat?: (typeof contentDraftFormatValues)[number];
	readonly audience?: ContentAudienceValue;
	readonly tone?: ContentToneValue;
	readonly angleType?: ContentAngleType;
	readonly targetLength?: string;
	readonly promptVersion?: string;
	readonly actorId?: string;
}

export interface ContentDraftEditInput {
	readonly draftId: string;
	readonly title?: string;
	readonly body?: string;
	readonly status?: ContentDraftStatusValue;
	readonly changeSummary?: string;
	readonly actorId?: string;
}

export interface ContentDraftVersionsInput {
	readonly draftId: string;
}

export interface ContentDraftCompareInput {
	readonly draftId: string;
	readonly baseVersion?: number;
	readonly compareVersion?: number;
}

export interface ContentDraftExportInput {
	readonly draftId: string;
	readonly version?: number;
	readonly format: (typeof contentDraftExportFormatValues)[number];
}

export interface ContentIdeaReuseCheckInput {
	readonly ideaId: string;
	readonly intentionalContinuationOfMemoryId?: string;
}

export interface ContentDraftReuseCheckInput {
	readonly draftId: string;
	readonly intentionalContinuationOfMemoryId?: string;
}

export interface MarkContentIdeaContinuationInput {
	readonly ideaId: string;
	readonly memoryId: string;
	readonly note?: string;
	readonly actorId?: string;
}

export type ContentMemoryReuseCheckResult = ContentMemoryReuseCheck;

export interface ContentIdeaGenerationResult {
	readonly status: "created" | "skipped";
	readonly ideas: readonly ContentIdeaWithGrounding[];
	readonly ideasCreated: number;
	readonly topicPagesUsed: number;
	readonly reason: string;
	readonly generationBatchId: string;
}

export interface ContentDraftGenerationResult {
	readonly draft: ContentDraftWithGrounding;
	readonly memoryItem: ContentMemoryItem;
	readonly reason: string;
	readonly warnings: readonly string[];
	readonly generationBatchId: string;
}

export interface ContentDraftEditResult {
	readonly draft: ContentDraftWithGrounding;
	readonly version: ContentDraftVersion;
	readonly memoryItem: ContentMemoryItem;
	readonly reason: string;
}

export interface ContentDraftCompareResult {
	readonly draftId: string;
	readonly base: ContentDraftVersion;
	readonly compare: ContentDraftVersion;
	readonly titleChanged: boolean;
	readonly statusChanged: boolean;
	readonly bodyDiff: readonly ContentDraftDiffLine[];
}

export interface ContentDraftDiffLine {
	readonly kind: "unchanged" | "added" | "removed";
	readonly text: string;
}

export interface ContentDraftExportResult {
	readonly draftId: string;
	readonly version: number | null;
	readonly format: (typeof contentDraftExportFormatValues)[number];
	readonly fileName: string;
	readonly mimeType: string;
	readonly body: string;
}

export interface ContentSeriesPlanSummary {
	readonly coveredClaimIds: readonly string[];
	readonly upcomingClaimIds: readonly string[];
	readonly relatedTopicIds: readonly string[];
	readonly gaps: readonly string[];
}

export interface ContentSeriesPlan {
	readonly series: ContentSeriesWithItems;
	readonly summary: ContentSeriesPlanSummary;
}

export interface ContentCalendarItemPlan {
	readonly item: ContentCalendarItem;
	readonly sourceTitle: string;
	readonly sourceStatus: string;
	readonly sourceTargetFormat: ContentIdeaFormatValue;
	readonly sourceClaimIds: readonly string[];
	readonly sourceEvidenceIds: readonly string[];
	readonly sourceTopicIds: readonly string[];
	readonly seriesTitle: string | null;
}

export interface ContentCalendarReuseSummary {
	readonly claimUsage: readonly ContentCalendarReuseUsage[];
	readonly evidenceUsage: readonly ContentCalendarReuseUsage[];
	readonly repeatedClaimIds: readonly string[];
	readonly repeatedEvidenceIds: readonly string[];
	readonly gaps: readonly string[];
}

export interface ContentCalendarReuseUsage {
	readonly id: string;
	readonly count: number;
	readonly calendarItemIds: readonly string[];
}

export interface ContentCalendarSuggestedSlot {
	readonly itemType: ContentSeriesItemType;
	readonly itemId: string;
	readonly suggestedDate: Date;
	readonly targetPlatform: ContentDraftPlatformValue;
	readonly contentSeriesId: string | null;
	readonly reason: string;
	readonly confidence: number;
}

export interface ContentCalendarPlanningView {
	readonly items: PaginatedResult<ContentCalendarItemPlan>;
	readonly reuse: ContentCalendarReuseSummary;
	readonly suggestedSlots: readonly ContentCalendarSuggestedSlot[];
}

export interface PublishSnapshotDetail {
	readonly snapshot: PublishSnapshot;
	readonly auditEvents: readonly PublishingAuditEvent[];
}

export interface PublishSnapshotApprovalResult extends PublishSnapshotDetail {
	readonly draft: ContentDraftWithGrounding;
	readonly calendarItem: ContentCalendarItem | null;
	readonly reason: string;
}

export interface PublishSnapshotCancellationResult extends PublishSnapshotDetail {
	readonly draft: ContentDraftWithGrounding | null;
	readonly calendarItem: ContentCalendarItem | null;
	readonly reason: string;
}

export interface PublishingPlatformValidationResult {
	readonly snapshot: PublishSnapshot;
	readonly account: PublishingPlatformAccount | null;
	readonly validation: PublishSnapshotPlatformValidation;
}

export interface PublishingPlatformPreviewResult extends PublishingPlatformValidationResult {
	readonly preview: PublishSnapshotPlatformPreview;
}

export interface PublishingJobListInput {
	readonly limit?: number;
	readonly offset?: number;
	readonly filters?: PublishingJobFilters;
}

export interface PublishingJobDetail {
	readonly job: PublishingJob;
	readonly events: readonly PublishingJobEvent[];
}

export interface SchedulePublishSnapshotInput {
	readonly snapshotId: string;
	readonly scheduledFor: Date | string;
	readonly actorId?: string;
	readonly accountKey?: string;
	readonly now?: Date | string;
}

export interface ReschedulePublishingJobInput {
	readonly jobId: string;
	readonly scheduledFor: Date | string;
	readonly actorId?: string;
	readonly note?: string | null;
	readonly now?: Date | string;
}

export interface CancelPublishingJobInput {
	readonly jobId: string;
	readonly actorId?: string;
	readonly reason: string;
	readonly now?: Date | string;
}

export interface ExecuteDuePublishingJobsInput {
	readonly now?: Date | string;
	readonly limit?: number;
}

export interface ImportPublishingMetricsInput {
	readonly now?: Date | string;
	readonly limit?: number;
	readonly force?: boolean;
	readonly publishingJobId?: string;
	readonly publishSnapshotId?: string;
}

export interface PublishingJobExecutionResult {
	readonly job: PublishingJob;
	readonly outcome: "posted" | "retry_scheduled" | "failed" | "skipped" | "duplicate_skipped";
	readonly reason: string;
}

export interface ExecuteDuePublishingJobsResult {
	readonly scanned: number;
	readonly posted: number;
	readonly retryScheduled: number;
	readonly failed: number;
	readonly skipped: number;
	readonly results: readonly PublishingJobExecutionResult[];
}

export interface PublishingMetricsImportResultItem {
	readonly job: PublishingJob;
	readonly feedback: ContentPerformanceFeedback | null;
	readonly outcome: "imported" | "retry_scheduled" | "failed" | "skipped";
	readonly reason: string;
}

export interface ImportPublishingMetricsResult {
	readonly scanned: number;
	readonly imported: number;
	readonly retryScheduled: number;
	readonly failed: number;
	readonly skipped: number;
	readonly results: readonly PublishingMetricsImportResultItem[];
}

export interface PerformanceFeedbackImportFailure {
	readonly row: number;
	readonly reason: string;
}

export interface PerformanceFeedbackImportResult {
	readonly imported: readonly ContentPerformanceFeedback[];
	readonly failures: readonly PerformanceFeedbackImportFailure[];
	readonly importedCount: number;
	readonly failedCount: number;
}

export interface PerformanceFeedbackGroupSummary {
	readonly key: string;
	readonly label: string;
	readonly count: number;
	readonly averageOutcomeScore: number;
	readonly totalImpressions: number;
	readonly totalEngagements: number;
	readonly totalSaves: number;
	readonly totalComments: number;
	readonly totalReplies: number;
	readonly totalClicks: number;
}

export interface PerformanceFeedbackRecommendation {
	readonly kind: "style" | "topic" | "format" | "series";
	readonly label: string;
	readonly rationale: string;
	readonly confidence: number;
	readonly targetId: string | null;
}

export interface PerformanceFeedbackSummary {
	readonly totalFeedback: number;
	readonly averageOutcomeScore: number;
	readonly byTopic: readonly PerformanceFeedbackGroupSummary[];
	readonly byAngle: readonly PerformanceFeedbackGroupSummary[];
	readonly byPlatform: readonly PerformanceFeedbackGroupSummary[];
	readonly byFormat: readonly PerformanceFeedbackGroupSummary[];
	readonly bySeries: readonly PerformanceFeedbackGroupSummary[];
	readonly recommendations: readonly PerformanceFeedbackRecommendation[];
}

interface GroundedTopicPageContext {
	readonly page: TopicPageWithContent;
	readonly sourceProfilesById: ReadonlyMap<string, SourceProfile>;
	readonly claims: TopicPageWithContent["claims"];
	readonly insights: TopicPageWithContent["insights"];
	readonly evidenceIds: ReadonlySet<string>;
	readonly privateSensitive: boolean;
}

interface ExistingIdeaSnapshot {
	readonly title: string;
	readonly thesis: string;
	readonly status: ContentIdeaStatusValue;
}

interface IdeaGenerationModelResult {
	readonly candidates: readonly ContentIdeaCandidate[];
	readonly modelId: string;
}

interface IdeaLearningAdjustment {
	readonly savedSimilarity: number;
	readonly rejectedSimilarity: number;
	readonly mergedSimilarity: number;
	readonly usefulnessAdjustment: number;
	readonly noveltyPenalty: number;
	readonly seriesFit: number;
}

interface DraftGroundingContext {
	readonly idea: ContentIdeaWithGrounding;
	readonly topicPage: TopicPageWithContent;
	readonly claims: readonly TopicPageClaimItem[];
	readonly evidence: readonly TopicPageEvidenceItem[];
	readonly examples: readonly TopicPageInsightItem[];
	readonly openQuestions: readonly TopicPageInsightItem[];
	readonly tensions: readonly TopicPageInsightItem[];
}

interface DraftGenerationModelResult {
	readonly candidate: ContentDraftCandidate;
	readonly modelId: string;
}

export interface ContentIdeaLifecycleInput {
	readonly ideaId: string;
	readonly note?: string;
	readonly actorId?: string;
}

export interface MergeContentIdeasInput {
	readonly sourceIdeaId: string;
	readonly targetIdeaId: string;
	readonly note?: string;
	readonly actorId?: string;
}

export interface RegenerateContentIdeaInput {
	readonly ideaId: string;
	readonly maxIdeas?: number;
	readonly note?: string;
	readonly actorId?: string;
	readonly promptVersion?: string;
}

export interface ContentIdeaLifecycleResult {
	readonly idea: ContentIdeaWithGrounding;
	readonly event: ContentIdeaEvent;
	readonly memoryItem?: ContentMemoryItem;
	readonly reason: string;
}

export interface ContentIdeaRegenerationResult extends ContentIdeaLifecycleResult {
	readonly regeneration: ContentIdeaGenerationResult;
}

interface InternalContentIdeaLifecycleInput extends ContentIdeaLifecycleInput {
	readonly targetIdeaId?: string;
}

interface LifecycleActionOptions {
	readonly targetIdeaId?: string;
	readonly annotation?: string;
	readonly metadata?: Record<string, unknown>;
	readonly memory?: boolean;
}

interface NormalizedLifecycleInput {
	readonly ideaId: string;
	readonly note: string | null;
	readonly actorId: string | null;
	readonly targetIdeaId: string | null;
}

interface NormalizedMarkContinuationInput {
	readonly ideaId: string;
	readonly memoryId: string;
	readonly note: string | null;
	readonly actorId: string | null;
}

interface NormalizedDraftGenerationOptions {
	readonly targetFormat?: (typeof contentDraftFormatValues)[number];
	readonly targetLength?: string;
	readonly promptVersion: string;
	readonly actorId?: string;
	readonly regeneratedFromDraftId?: string;
	readonly intentionalContinuationOfMemoryId?: string;
}

interface NormalizedUpdateContentSeriesInput {
	readonly seriesId: string;
	readonly update: ContentSeriesUpdate;
}

interface NormalizedAssignContentSeriesItemInput {
	readonly seriesId: string;
	readonly itemType: ContentSeriesItemType;
	readonly itemId: string;
	readonly position: number;
	readonly plannedAngle: ContentAngleType | null;
	readonly note: string | null;
	readonly actorId: string | null;
}

interface NormalizedContentCalendarFilters {
	readonly filters: ContentCalendarFilters;
}

interface NormalizedPlanContentCalendarItemInput {
	readonly itemType: ContentSeriesItemType;
	readonly itemId: string;
	readonly plannedDate: Date;
	readonly targetPlatform?: ContentDraftPlatformValue;
	readonly contentSeriesId: string | null;
	readonly angleType?: ContentAngleType;
	readonly status: ContentCalendarStatusValue;
	readonly approvalState: ContentCalendarApprovalStateValue;
	readonly note: string | null;
	readonly actorId: string | null;
}

interface NormalizedUpdateContentCalendarItemInput {
	readonly calendarItemId: string;
	readonly update: ContentCalendarItemUpdate;
	readonly actorId: string | null;
}

interface NormalizedUpdateContentCalendarPlanningFields {
	readonly plannedDate?: Date;
	readonly targetPlatform?: ContentDraftPlatformValue;
	readonly contentSeriesId?: string | null;
	readonly angleType?: ContentAngleType;
}

interface NormalizedUpdateContentCalendarStateFields {
	readonly status?: ContentCalendarStatusValue;
	readonly approvalState?: ContentCalendarApprovalStateValue;
}

interface NormalizedUpdateContentCalendarMetadataFields {
	readonly note?: string | null;
	readonly actorId: string | null;
}

interface NormalizedPerformanceFeedbackInput {
	readonly targetType: PerformanceFeedbackTargetTypeValue;
	readonly targetId: string;
	readonly source: PerformanceFeedbackSourceValue;
	readonly occurredAt: Date;
	readonly platform?: ContentDraftPlatformValue;
	readonly format?: ContentIdeaFormatValue;
	readonly angleType?: ContentAngleType;
	readonly contentSeriesId?: string | null;
	readonly topicIds: readonly string[];
	readonly claimIds: readonly string[];
	readonly evidenceIds: readonly string[];
	readonly impressions: number | null;
	readonly engagements: number | null;
	readonly saves: number | null;
	readonly comments: number | null;
	readonly replies: number | null;
	readonly clicks: number | null;
	readonly platformUrl: string | null;
	readonly qualitativeNote: string | null;
	readonly outcomeScore: number | null;
	readonly metadata: Record<string, unknown>;
	readonly actorId: string | null;
}

interface NormalizedPublishingMetricsImportInput {
	readonly now: Date;
	readonly limit: number;
	readonly force: boolean;
	readonly publishingJobId?: string;
	readonly publishSnapshotId?: string;
}

interface ResolvedPerformanceFeedbackTarget {
	readonly targetType: PerformanceFeedbackTargetTypeValue;
	readonly targetId: string;
	readonly publishSnapshotId: string | null;
	readonly contentIdeaId: string | null;
	readonly contentDraftId: string | null;
	readonly contentSeriesId: string | null;
	readonly topicIds: readonly string[];
	readonly claimIds: readonly string[];
	readonly evidenceIds: readonly string[];
	readonly angleType: ContentAngleType | null;
	readonly platform: ContentDraftPlatformValue | null;
	readonly format: ContentIdeaFormatValue | null;
	readonly sourceIdea?: ContentIdeaWithGrounding;
	readonly sourceDraft?: ContentDraftWithGrounding;
}

interface ResolvedPublishSnapshotPlatformContext {
	readonly snapshot: PublishSnapshot;
	readonly adapter: IPublishingPlatformAdapter;
	readonly probe: PublishingPlatformAccountProbe;
	readonly account: PublishingPlatformAccount;
	readonly validation: PublishSnapshotPlatformValidation;
}

interface PublishingMetricsImportMetadata {
	readonly status: string | null;
	readonly attemptCount: number;
	readonly nextAttemptAt: Date | null;
	readonly feedbackId: string | null;
}

type MutableAddPerformanceFeedbackInput = {
	-readonly [Key in keyof AddPerformanceFeedbackInput]: AddPerformanceFeedbackInput[Key];
};

type SeriesSourceItem =
	| {
			readonly type: "content_idea";
			readonly item: ContentIdeaWithGrounding;
	  }
	| {
			readonly type: "content_draft";
			readonly item: ContentDraftWithGrounding;
	  };

interface ContentSeriesItemSummary {
	readonly coveredClaimIds: readonly string[];
	readonly plannedClaimIds: readonly string[];
	readonly relatedTopicIds: readonly string[];
	readonly gaps: readonly string[];
}

export async function generateContentIdeasForTopicPage(
	input: ContentIdeaGenerationInput,
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<ContentIdeaGenerationResult>> {
	const validation = validateTopicPageGenerationInput(input);
	if (isErr(validation)) return validation;

	const pageResult = await deps.synthesisRepo.findTopicPageById(validation.value.topicPageId);
	if (isErr(pageResult)) return pageResult;
	if (pageResult.value === null) return err(notFound("Topic Page not found."));

	return generateContentIdeasFromPages(
		[pageResult.value],
		{
			maxIdeas: validation.value.maxIdeas,
			promptVersion: validation.value.promptVersion,
			generationSource: "topic_page",
			...(validation.value.targetFormats !== undefined && {
				targetFormats: validation.value.targetFormats,
			}),
			...(validation.value.audience !== undefined && { audience: validation.value.audience }),
			...(validation.value.tone !== undefined && { tone: validation.value.tone }),
		},
		deps,
	);
}

export async function generateContentIdeasFromHighValueTopics(
	input: HighValueContentIdeaGenerationInput,
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<ContentIdeaGenerationResult>> {
	const validation = validateHighValueGenerationInput(input);
	if (isErr(validation)) return validation;

	const topicsResult = await deps.synthesisRepo.findHighValueTopics({
		limit: validation.value.maxTopics,
		offset: 0,
	});
	if (isErr(topicsResult)) return topicsResult;

	const pages: TopicPageWithContent[] = [];
	for (const topic of topicsResult.value.items) {
		const pageResult = await deps.synthesisRepo.findLatestTopicPageByTopicId(topic.id);
		if (isErr(pageResult)) return pageResult;
		if (pageResult.value !== null) pages.push(pageResult.value);
	}

	if (pages.length === 0) {
		return ok({
			status: "skipped",
			ideas: [],
			ideasCreated: 0,
			topicPagesUsed: 0,
			reason: "No High-Value Topic Pages were available for idea mining.",
			generationBatchId: createGenerationBatchId(),
		});
	}

	return generateContentIdeasFromPages(
		pages,
		{
			maxIdeas: validation.value.maxTopics * validation.value.maxIdeasPerTopic,
			promptVersion: validation.value.promptVersion,
			generationSource: "high_value_topics",
			...(validation.value.targetFormats !== undefined && {
				targetFormats: validation.value.targetFormats,
			}),
			...(validation.value.audience !== undefined && { audience: validation.value.audience }),
			...(validation.value.tone !== undefined && { tone: validation.value.tone }),
		},
		deps,
	);
}

export async function listContentIdeas(
	input: ContentIdeaInboxInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PaginatedResult<ContentIdeaWithGrounding>>> {
	const limit = normalizeLimit(input.limit ?? 50, "limit", 100);
	if (isErr(limit)) return limit;
	const offset = normalizeOffset(input.offset ?? 0);
	if (isErr(offset)) return offset;
	return deps.creatorRepo.findIdeas({ limit: limit.value, offset: offset.value }, input.filters);
}

export async function listContentDrafts(
	input: ContentDraftInboxInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PaginatedResult<ContentDraftWithGrounding>>> {
	const limit = normalizeLimit(input.limit ?? 50, "limit", 100);
	if (isErr(limit)) return limit;
	const offset = normalizeOffset(input.offset ?? 0);
	if (isErr(offset)) return offset;
	return deps.creatorRepo.findDrafts({ limit: limit.value, offset: offset.value }, input.filters);
}

export async function listContentSeries(
	input: ContentSeriesListInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PaginatedResult<ContentSeriesPlan>>> {
	const limit = normalizeLimit(input.limit ?? 50, "limit", 100);
	if (isErr(limit)) return limit;
	const offset = normalizeOffset(input.offset ?? 0);
	if (isErr(offset)) return offset;
	const filters = validateContentSeriesListFilters(input);
	if (isErr(filters)) return filters;
	const result = await deps.creatorRepo.findContentSeries(
		{ limit: limit.value, offset: offset.value },
		filters.value,
	);
	if (isErr(result)) return result;
	const plans: ContentSeriesPlan[] = [];
	for (const series of result.value.items) {
		const plan = await buildContentSeriesPlan(series, deps.creatorRepo);
		if (isErr(plan)) return plan;
		plans.push(plan.value);
	}
	return ok({
		...result.value,
		items: plans,
	});
}

export async function getContentSeries(
	input: ContentSeriesDetailInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentSeriesPlan>> {
	const seriesId = normalizeId(input.seriesId, "seriesId");
	if (isErr(seriesId)) return seriesId;
	const result = await deps.creatorRepo.findContentSeriesById(seriesId.value);
	if (isErr(result)) return result;
	if (result.value === null) return err(notFound("Content Series not found."));
	return buildContentSeriesPlan(result.value, deps.creatorRepo);
}

export async function createContentSeries(
	input: CreateContentSeriesInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentSeriesPlan>> {
	const normalized = validateCreateContentSeriesInput(input);
	if (isErr(normalized)) return normalized;
	const created = await deps.creatorRepo.createContentSeries(normalized.value);
	if (isErr(created)) return created;
	return buildContentSeriesPlan(created.value, deps.creatorRepo);
}

export async function updateContentSeries(
	input: UpdateContentSeriesInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentSeriesPlan>> {
	const normalized = validateUpdateContentSeriesInput(input);
	if (isErr(normalized)) return normalized;
	const updated = await deps.creatorRepo.updateContentSeries(
		normalized.value.seriesId,
		normalized.value.update,
	);
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Content Series not found."));
	return buildContentSeriesPlan(updated.value, deps.creatorRepo);
}

export async function assignContentSeriesItem(
	input: AssignContentSeriesItemInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentSeriesPlan>> {
	const normalized = validateAssignContentSeriesItemInput(input);
	if (isErr(normalized)) return normalized;
	const series = await deps.creatorRepo.findContentSeriesById(normalized.value.seriesId);
	if (isErr(series)) return series;
	if (series.value === null) return err(notFound("Content Series not found."));
	const source = await validateSeriesSourceItem(normalized.value, deps.creatorRepo);
	if (isErr(source)) return source;
	const assigned = await deps.creatorRepo.upsertContentSeriesItem(normalized.value.seriesId, {
		itemType: normalized.value.itemType,
		itemId: normalized.value.itemId,
		position: normalized.value.position,
		plannedAngle: normalized.value.plannedAngle,
		note: normalized.value.note,
		metadata: {
			assignedAt: new Date().toISOString(),
			...(normalized.value.actorId !== null && { actorId: normalized.value.actorId }),
		},
	});
	if (isErr(assigned)) return assigned;
	if (assigned.value === null) return err(notFound("Content Series not found."));
	const assignedItem = findAssignedSeriesItem(assigned.value.items, normalized.value);
	if (assignedItem === null) {
		return err(invalidData("Content Series assignment did not persist."));
	}
	const metadata = buildSeriesAssignmentMetadata(
		series.value.series,
		assignedItem,
		normalized.value,
	);
	const sourceUpdate = await updateSeriesSourceItemMetadata(source.value, metadata, deps);
	if (isErr(sourceUpdate)) return sourceUpdate;
	return buildContentSeriesPlan(assigned.value, deps.creatorRepo);
}

export async function listContentCalendar(
	input: ContentCalendarListInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentCalendarPlanningView>> {
	const limit = normalizeLimit(input.limit ?? 100, "limit", 200);
	if (isErr(limit)) return limit;
	const offset = normalizeOffset(input.offset ?? 0);
	if (isErr(offset)) return offset;
	const filters = validateContentCalendarListFilters(input);
	if (isErr(filters)) return filters;
	const result = await deps.creatorRepo.findContentCalendarItems(
		{ limit: limit.value, offset: offset.value },
		filters.value.filters,
	);
	if (isErr(result)) return result;
	return buildContentCalendarPlanningView(result.value, deps.creatorRepo, filters.value.filters);
}

export async function planContentCalendarItem(
	input: PlanContentCalendarItemInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentCalendarItemPlan>> {
	const normalized = validatePlanContentCalendarItemInput(input);
	if (isErr(normalized)) return normalized;
	const source = await validateSeriesSourceItem(normalized.value, deps.creatorRepo);
	if (isErr(source)) return source;
	const status = resolveCalendarStatus(normalized.value.status, source.value);
	const approvalState = resolveCalendarApprovalState(normalized.value.approvalState, source.value);
	const transition = evaluateContentCalendarStatusTransition({
		currentStatus: ContentCalendarStatus.idea,
		nextStatus: status,
		approvalState,
		plannedDate: normalized.value.plannedDate,
	});
	if (!transition.allowed) return err(invalidData(transition.reason ?? "Invalid calendar status."));
	const calendarItem = await deps.creatorRepo.upsertContentCalendarItem(
		buildNewCalendarItem(normalized.value, source.value),
	);
	if (isErr(calendarItem)) return calendarItem;
	const metadata = buildCalendarAssignmentMetadata(
		calendarItem.value,
		source.value,
		normalized.value,
	);
	const sourceUpdate = await updateCalendarSourceItemMetadata(source.value, metadata, deps);
	if (isErr(sourceUpdate)) return sourceUpdate;
	const plan = await buildContentCalendarItemPlan(calendarItem.value, deps.creatorRepo);
	if (isErr(plan)) return plan;
	return ok(plan.value);
}

export async function updateContentCalendarItem(
	input: UpdateContentCalendarItemInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentCalendarItemPlan>> {
	const normalized = validateUpdateContentCalendarItemInput(input);
	if (isErr(normalized)) return normalized;
	const existing = await deps.creatorRepo.findContentCalendarItemById(
		normalized.value.calendarItemId,
	);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Content Calendar item not found."));
	const transitionStatus = normalized.value.update.status ?? existing.value.status;
	const transitionApproval = normalized.value.update.approvalState ?? existing.value.approvalState;
	const transitionDate = normalized.value.update.plannedDate ?? existing.value.plannedDate;
	const transition = evaluateContentCalendarStatusTransition({
		currentStatus: existing.value.status,
		nextStatus: transitionStatus,
		approvalState: transitionApproval,
		plannedDate: transitionDate,
	});
	if (!transition.allowed) return err(invalidData(transition.reason ?? "Invalid calendar status."));
	const update = {
		...normalized.value.update,
		metadata: {
			...existing.value.metadata,
			...(normalized.value.update.metadata ?? {}),
			...(transition.requiresPublishingApproval && { requiresPublishingApproval: true }),
		},
	};
	const updated = await deps.creatorRepo.updateContentCalendarItem(existing.value.id, update);
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Content Calendar item not found."));
	const source = await validateSeriesSourceItem(updated.value, deps.creatorRepo);
	if (isErr(source)) return source;
	const metadata = buildCalendarAssignmentMetadata(updated.value, source.value, {
		itemType: updated.value.itemType,
		itemId: updated.value.itemId,
		plannedDate: updated.value.plannedDate,
		targetPlatform: updated.value.targetPlatform,
		contentSeriesId: updated.value.contentSeriesId,
		angleType: updated.value.angleType,
		status: updated.value.status,
		approvalState: updated.value.approvalState,
		note: updated.value.note,
		actorId: normalized.value.actorId,
	});
	const sourceUpdate = await updateCalendarSourceItemMetadata(source.value, metadata, deps);
	if (isErr(sourceUpdate)) return sourceUpdate;
	const plan = await buildContentCalendarItemPlan(updated.value, deps.creatorRepo);
	if (isErr(plan)) return plan;
	return ok(plan.value);
}

export async function listPublishSnapshots(
	input: PublishSnapshotListInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PaginatedResult<PublishSnapshot>>> {
	const limit = normalizeLimit(input.limit ?? 50, "limit", 100);
	if (isErr(limit)) return limit;
	const offset = normalizeOffset(input.offset ?? 0);
	if (isErr(offset)) return offset;
	const filters = validatePublishSnapshotFilters(input.filters ?? {});
	if (isErr(filters)) return filters;
	return deps.creatorRepo.findPublishSnapshots(
		{ limit: limit.value, offset: offset.value },
		filters.value,
	);
}

export async function getPublishSnapshot(
	input: PublishSnapshotGetInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PublishSnapshotDetail>> {
	const snapshotId = normalizeId(input.snapshotId, "snapshotId");
	if (isErr(snapshotId)) return snapshotId;
	const snapshot = await deps.creatorRepo.findPublishSnapshotById(snapshotId.value);
	if (isErr(snapshot)) return snapshot;
	if (snapshot.value === null) return err(notFound("Publish snapshot not found."));
	const auditEvents = await deps.creatorRepo.findPublishingAuditEventsBySnapshotId(
		snapshot.value.id,
	);
	if (isErr(auditEvents)) return auditEvents;
	return ok({ snapshot: snapshot.value, auditEvents: auditEvents.value });
}

export async function approveContentDraftForPublishing(
	input: ApproveContentDraftForPublishingInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PublishSnapshotApprovalResult>> {
	const normalized = validateApproveContentDraftForPublishingInput(input);
	if (isErr(normalized)) return normalized;
	const draft = await deps.creatorRepo.findDraftById(normalized.value.draftId);
	if (isErr(draft)) return draft;
	if (draft.value === null) return err(notFound("Content Draft not found."));
	const latestVersion = await findLatestDraftVersion(draft.value.draft.id, deps.creatorRepo);
	if (isErr(latestVersion)) return latestVersion;
	const targetPlatform = normalized.value.targetPlatform ?? draft.value.draft.targetPlatform;
	const activeSnapshot = await findActivePublishSnapshot(
		draft.value.draft.id,
		targetPlatform,
		deps.creatorRepo,
	);
	if (isErr(activeSnapshot)) return activeSnapshot;
	const policy = evaluatePublishingApprovalPolicy({
		draftStatus: draft.value.draft.status,
		targetPlatform,
		latestDraftVersion: latestVersion.value.version,
		finalText: latestVersion.value.body,
		approverId: normalized.value.approverId,
		hasActiveSnapshot: activeSnapshot.value !== null,
	});
	if (!policy.allowed) return err(invalidData(policy.reason ?? "Publishing Approval is blocked."));
	const approvedAt = new Date();
	const created = await deps.creatorRepo.createPublishSnapshot(
		{
			contentDraftId: draft.value.draft.id,
			contentDraftVersionId: latestVersion.value.id,
			contentIdeaId: draft.value.draft.contentIdeaId,
			sourceDraftVersion: latestVersion.value.version,
			finalTitle: latestVersion.value.title,
			finalText: latestVersion.value.body,
			mediaRefs: normalized.value.mediaRefs,
			targetPlatform,
			status: "approved",
			approvedBy: normalized.value.approverId,
			approvedAt,
			approvalNote: normalized.value.approvalNote,
			sourceDraftUpdatedAt: draft.value.draft.updatedAt,
			metadata: {
				source: "creator_publishing_approval",
				draftStatus: draft.value.draft.status,
				draftTargetFormat: draft.value.draft.targetFormat,
			},
		},
		[
			{
				eventType: "snapshot_created",
				actorId: normalized.value.approverId,
				newStatus: "approved",
				note: "Created immutable publish snapshot.",
				metadata: { sourceDraftVersion: latestVersion.value.version, targetPlatform },
			},
			{
				eventType: "approval_granted",
				actorId: normalized.value.approverId,
				newStatus: "approved",
				note: normalized.value.approvalNote ?? "Publishing Approval granted.",
				metadata: { sourceDraftVersion: latestVersion.value.version, targetPlatform },
			},
		],
	);
	if (isErr(created)) return created;
	const draftUpdate = await updateDraftPublishingApprovalMetadata(
		draft.value,
		created.value.snapshot,
		deps.creatorRepo,
	);
	if (isErr(draftUpdate)) return draftUpdate;
	const calendarItem = await updateCalendarPublishingApprovalMetadata(
		draftUpdate.value,
		created.value.snapshot,
		ContentCalendarApprovalState.publishingApproved,
		deps.creatorRepo,
	);
	if (isErr(calendarItem)) return calendarItem;
	return ok({
		snapshot: created.value.snapshot,
		auditEvents: created.value.auditEvents,
		draft: draftUpdate.value,
		calendarItem: calendarItem.value,
		reason: `Approved publish snapshot for ${targetPlatform}.`,
	});
}

export async function cancelPublishSnapshot(
	input: CancelPublishSnapshotInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PublishSnapshotCancellationResult>> {
	const normalized = validateCancelPublishSnapshotInput(input);
	if (isErr(normalized)) return normalized;
	const existing = await deps.creatorRepo.findPublishSnapshotById(normalized.value.snapshotId);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Publish snapshot not found."));
	const policy = evaluatePublishSnapshotCancellation({
		status: existing.value.status,
		cancelledAt: existing.value.cancelledAt,
	});
	if (!policy.allowed)
		return err(invalidData(policy.reason ?? "Publish snapshot cannot be cancelled."));
	const cancelledAt = new Date();
	const cancelled = await deps.creatorRepo.cancelPublishSnapshot(
		existing.value.id,
		{
			cancelledBy: normalized.value.actorId,
			cancelledAt,
			cancellationReason: normalized.value.reason,
			metadata: {
				cancelledFrom: "creator_publishing_approval",
			},
		},
		{
			eventType: "approval_cancelled",
			actorId: normalized.value.actorId,
			note: normalized.value.reason,
			metadata: { targetPlatform: existing.value.targetPlatform },
		},
	);
	if (isErr(cancelled)) return cancelled;
	if (cancelled.value === null) return err(notFound("Publish snapshot not found."));
	const draft = await deps.creatorRepo.findDraftById(cancelled.value.snapshot.contentDraftId);
	if (isErr(draft)) return draft;
	const updatedDraft =
		draft.value === null
			? ok(null)
			: await updateDraftPublishingCancellationMetadata(
					draft.value,
					cancelled.value.snapshot,
					deps.creatorRepo,
				);
	if (isErr(updatedDraft)) return updatedDraft;
	const calendarItem =
		updatedDraft.value === null
			? ok(null)
			: await updateCalendarPublishingApprovalMetadata(
					updatedDraft.value,
					cancelled.value.snapshot,
					ContentCalendarApprovalState.publishingApprovalRequired,
					deps.creatorRepo,
				);
	if (isErr(calendarItem)) return calendarItem;
	return ok({
		snapshot: cancelled.value.snapshot,
		auditEvents: cancelled.value.auditEvents,
		draft: updatedDraft.value,
		calendarItem: calendarItem.value,
		reason: "Publishing Approval cancelled.",
	});
}

export async function assertExternalPostingAllowed(
	input: AssertExternalPostingAllowedInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PublishSnapshot>> {
	const normalized = validateAssertExternalPostingAllowedInput(input);
	if (isErr(normalized)) return normalized;
	const snapshot = await deps.creatorRepo.findPublishSnapshotById(normalized.value.snapshotId);
	if (isErr(snapshot)) return snapshot;
	if (snapshot.value === null) return err(notFound("Publish snapshot not found."));
	const gate = evaluatePublishSnapshotPostingGate({
		status: snapshot.value.status,
		targetPlatform: snapshot.value.targetPlatform,
		...(normalized.value.targetPlatform !== undefined && {
			requestedPlatform: normalized.value.targetPlatform,
		}),
		cancelledAt: snapshot.value.cancelledAt,
	});
	if (!gate.allowed) return err(invalidData(gate.reason ?? "External posting is blocked."));
	return ok(snapshot.value);
}

export async function listPublishingPlatformAccounts(
	input: PublishingPlatformAccountListInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PaginatedResult<PublishingPlatformAccount>>> {
	const limit = normalizeLimit(input.limit ?? 20, "limit", 100);
	if (isErr(limit)) return limit;
	const offset = normalizeOffset(input.offset ?? 0);
	if (isErr(offset)) return offset;
	const filters = validatePublishingPlatformAccountFilters(input.filters ?? {});
	if (isErr(filters)) return filters;
	return deps.creatorRepo.findPublishingPlatformAccounts(
		{ limit: limit.value, offset: offset.value },
		filters.value,
	);
}

export async function refreshPublishingPlatformAccount(
	input: RefreshPublishingPlatformAccountInput,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<PublishingPlatformAccount>> {
	const platform = validateExternalPublishingPlatform(input.platform);
	if (isErr(platform)) return platform;
	const adapter = findPublishingPlatformAdapter(platform.value, deps.publishingPlatformAdapters);
	if (isErr(adapter)) return adapter;
	const probe = await adapter.value.getConnectionStatus();
	if (isErr(probe)) return err(mapPublishingAdapterError(probe.error));
	return persistPublishingPlatformAccountProbe(probe.value, deps.creatorRepo);
}

export async function validatePublishSnapshotForPlatform(
	input: ValidatePublishSnapshotForPlatformInput,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<PublishingPlatformValidationResult>> {
	const context = await resolvePublishSnapshotPlatformContext(input, deps);
	if (isErr(context)) return context;
	return ok({
		snapshot: context.value.snapshot,
		account: context.value.account,
		validation: context.value.validation,
	});
}

export async function previewPublishSnapshotForPlatform(
	input: PreviewPublishSnapshotForPlatformInput,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<PublishingPlatformPreviewResult>> {
	const context = await resolvePublishSnapshotPlatformContext(input, deps);
	if (isErr(context)) return context;
	const preview = await context.value.adapter.previewSnapshot(
		context.value.snapshot,
		context.value.probe,
	);
	if (isErr(preview)) return err(mapPublishingAdapterError(preview.error));
	return ok({
		snapshot: context.value.snapshot,
		account: context.value.account,
		validation: context.value.validation,
		preview: preview.value,
	});
}

export async function listPublishingJobs(
	input: PublishingJobListInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PaginatedResult<PublishingJob>>> {
	const limit = normalizeLimit(input.limit ?? 20, "limit", 100);
	if (isErr(limit)) return limit;
	const offset = normalizeOffset(input.offset ?? 0);
	if (isErr(offset)) return offset;
	const filters = validatePublishingJobFilters(input.filters ?? {});
	if (isErr(filters)) return filters;
	return deps.creatorRepo.findPublishingJobs(
		{ limit: limit.value, offset: offset.value },
		filters.value,
	);
}

export async function schedulePublishSnapshot(
	input: SchedulePublishSnapshotInput,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<PublishingJobDetail>> {
	const normalized = validateSchedulePublishSnapshotInput(input);
	if (isErr(normalized)) return normalized;
	const context = await resolvePublishSnapshotPlatformContext(
		{
			snapshotId: normalized.value.snapshotId,
			...(normalized.value.accountKey !== null && { accountKey: normalized.value.accountKey }),
		},
		deps,
	);
	if (isErr(context)) return context;
	const schedulePolicy = evaluatePublishingSchedulePolicy({
		snapshotStatus: context.value.snapshot.status,
		cancelledAt: context.value.snapshot.cancelledAt,
		targetPlatform: context.value.snapshot.targetPlatform,
		scheduledFor: normalized.value.scheduledFor,
		now: normalized.value.now,
		capabilities: context.value.validation.capabilities,
	});
	if (!schedulePolicy.allowed) {
		return err(invalidData(schedulePolicy.reason ?? "Publish snapshot cannot be scheduled."));
	}
	if (!context.value.validation.valid) {
		return err(invalidData(formatPublishingValidationFailure(context.value.validation)));
	}
	const existing = await deps.creatorRepo.findPublishingJobBySnapshotId(context.value.snapshot.id);
	if (isErr(existing)) return existing;
	if (existing.value !== null && existing.value.status !== PublishingJobStatus.Cancelled) {
		return err(invalidData("Publish snapshot already has a publishing job. Reschedule that job."));
	}
	const jobId = crypto.randomUUID();
	const job = await deps.creatorRepo.createPublishingJob(
		buildNewPublishingJob(context.value.snapshot, normalized.value.scheduledFor, jobId),
		[
			{
				eventType: PublishingJobEventType.Scheduled,
				actorId: normalized.value.actorId,
				newStatus: PublishingJobStatus.Scheduled,
				note: "Publishing job scheduled by owner.",
			},
		],
	);
	if (isErr(job)) return job;
	const calendar = await syncPublishingJobCalendarItem(job.value.job, context.value.snapshot, deps);
	if (isErr(calendar)) return calendar;
	return ok(job.value);
}

export async function reschedulePublishingJob(
	input: ReschedulePublishingJobInput,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<PublishingJobDetail>> {
	const normalized = validateReschedulePublishingJobInput(input);
	if (isErr(normalized)) return normalized;
	const current = await deps.creatorRepo.findPublishingJobById(normalized.value.jobId);
	if (isErr(current)) return current;
	if (current.value === null) return err(notFound("Publishing job not found."));
	if (!canReschedulePublishingJob({ status: current.value.status })) {
		return err(invalidData("Publishing job cannot be rescheduled after posting starts."));
	}
	const snapshot = await deps.creatorRepo.findPublishSnapshotById(current.value.publishSnapshotId);
	if (isErr(snapshot)) return snapshot;
	if (snapshot.value === null) return err(notFound("Publish snapshot not found."));
	const capabilities = getDefaultPublishingCapabilities(snapshot.value.targetPlatform);
	if (capabilities === null) return err(invalidData("No publishing capabilities found."));
	const schedulePolicy = evaluatePublishingSchedulePolicy({
		snapshotStatus: snapshot.value.status,
		cancelledAt: snapshot.value.cancelledAt,
		targetPlatform: snapshot.value.targetPlatform,
		scheduledFor: normalized.value.scheduledFor,
		now: normalized.value.now,
		capabilities,
	});
	if (!schedulePolicy.allowed) {
		return err(invalidData(schedulePolicy.reason ?? "Publishing job cannot be rescheduled."));
	}
	const updated = await deps.creatorRepo.updatePublishingJob(
		current.value.id,
		{
			status: PublishingJobStatus.Scheduled,
			scheduledFor: normalized.value.scheduledFor,
			nextAttemptAt: normalized.value.scheduledFor,
			claimedAt: null,
			lastErrorKind: null,
			lastErrorMessage: null,
			metadata: { rescheduledAt: normalized.value.now.toISOString() },
		},
		[
			{
				eventType: PublishingJobEventType.Rescheduled,
				actorId: normalized.value.actorId,
				previousStatus: current.value.status,
				newStatus: PublishingJobStatus.Scheduled,
				note: normalized.value.note,
			},
		],
		current.value.status,
	);
	if (isErr(updated)) return updated;
	if (updated.value === null)
		return err(invalidData("Job changed during scheduling. Refresh before trying again."));
	const calendar = await syncPublishingJobCalendarItem(updated.value.job, snapshot.value, deps);
	if (isErr(calendar)) return calendar;
	return ok(updated.value);
}

export async function cancelPublishingJob(
	input: CancelPublishingJobInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PublishingJobDetail>> {
	const normalized = validateCancelPublishingJobInput(input);
	if (isErr(normalized)) return normalized;
	const current = await deps.creatorRepo.findPublishingJobById(normalized.value.jobId);
	if (isErr(current)) return current;
	if (current.value === null) return err(notFound("Publishing job not found."));
	if (!canCancelPublishingJob({ status: current.value.status })) {
		return err(invalidData("Publishing job cannot be cancelled after posting starts."));
	}
	const updated = await deps.creatorRepo.updatePublishingJob(
		current.value.id,
		{
			status: PublishingJobStatus.Cancelled,
			cancelledAt: normalized.value.now,
			cancelledBy: normalized.value.actorId,
			cancellationReason: normalized.value.reason,
			metadata: { cancelledAt: normalized.value.now.toISOString() },
		},
		[
			{
				eventType: PublishingJobEventType.Cancelled,
				actorId: normalized.value.actorId,
				previousStatus: current.value.status,
				newStatus: PublishingJobStatus.Cancelled,
				note: normalized.value.reason,
			},
		],
		current.value.status,
	);
	if (isErr(updated)) return updated;
	if (updated.value === null)
		return err(invalidData("Job changed during cancellation. Refresh before trying again."));
	const snapshot = await deps.creatorRepo.findPublishSnapshotById(
		updated.value.job.publishSnapshotId,
	);
	if (isErr(snapshot)) return snapshot;
	if (snapshot.value !== null) {
		const calendar = await syncPublishingJobCalendarItem(updated.value.job, snapshot.value, deps);
		if (isErr(calendar)) return calendar;
	}
	return ok(updated.value);
}

export async function executeDuePublishingJobs(
	input: ExecuteDuePublishingJobsInput,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<ExecuteDuePublishingJobsResult>> {
	const normalized = validateExecuteDuePublishingJobsInput(input);
	if (isErr(normalized)) return normalized;
	const due = await deps.creatorRepo.findPublishingJobs(
		{ limit: normalized.value.limit, offset: 0 },
		{
			status: [PublishingJobStatus.Scheduled, PublishingJobStatus.Retrying],
			dueBefore: normalized.value.now,
		},
	);
	if (isErr(due)) return due;
	const results: PublishingJobExecutionResult[] = [];
	for (const job of due.value.items) {
		const result = await executePublishingJob(job, normalized.value.now, deps);
		if (isErr(result)) return result;
		results.push(result.value);
	}
	return ok(summarizePublishingJobExecutions(due.value.items.length, results));
}

export async function importPublishingMetrics(
	input: ImportPublishingMetricsInput,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<ImportPublishingMetricsResult>> {
	const normalized = validateImportPublishingMetricsInput(input);
	if (isErr(normalized)) return normalized;
	const jobs = await findPublishingMetricImportCandidates(normalized.value, deps.creatorRepo);
	if (isErr(jobs)) return jobs;
	const results: PublishingMetricsImportResultItem[] = [];
	for (const job of jobs.value) {
		const result = await importPublishingMetricsForJob(job, normalized.value, deps);
		if (isErr(result)) return result;
		results.push(result.value);
	}
	return ok(summarizePublishingMetricImports(jobs.value.length, results));
}

export async function listPerformanceFeedback(
	input: PerformanceFeedbackListInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PaginatedResult<ContentPerformanceFeedback>>> {
	const limit = normalizeLimit(input.limit ?? 50, "limit", 200);
	if (isErr(limit)) return limit;
	const offset = normalizeOffset(input.offset ?? 0);
	if (isErr(offset)) return offset;
	const filters = validatePerformanceFeedbackFilters(input.filters ?? {});
	if (isErr(filters)) return filters;
	return deps.creatorRepo.findPerformanceFeedback(
		{ limit: limit.value, offset: offset.value },
		filters.value,
	);
}

export async function addPerformanceFeedback(
	input: AddPerformanceFeedbackInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentPerformanceFeedback>> {
	const normalized = validateAddPerformanceFeedbackInput(input);
	if (isErr(normalized)) return normalized;
	const target = await resolvePerformanceFeedbackTarget(normalized.value, deps.creatorRepo);
	if (isErr(target)) return target;
	const signal = evaluatePerformanceFeedbackSignal(normalized.value);
	const created = await deps.creatorRepo.createPerformanceFeedback(
		buildPerformanceFeedbackInsert(normalized.value, target.value, signal),
	);
	if (isErr(created)) return created;
	const memory = await refreshContentMemoryFromPerformanceFeedback(
		target.value,
		created.value,
		deps,
	);
	if (isErr(memory)) return memory;
	return ok(created.value);
}

export async function importPerformanceFeedbackCsv(
	input: ImportPerformanceFeedbackCsvInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PerformanceFeedbackImportResult>> {
	const rows = parsePerformanceFeedbackCsv(input.csvText);
	if (isErr(rows)) return rows;
	const imported: ContentPerformanceFeedback[] = [];
	const failures: PerformanceFeedbackImportFailure[] = [];
	for (const row of rows.value) {
		const result = await addPerformanceFeedback(
			{
				...row.input,
				source: PerformanceFeedbackSource.csvImport,
				metadata: {
					...(row.input.metadata ?? {}),
					csvRow: row.row,
				},
				...(input.actorId !== undefined && { actorId: input.actorId }),
			},
			deps,
		);
		if (isErr(result)) {
			failures.push({ row: row.row, reason: result.error.message });
		} else {
			imported.push(result.value);
		}
	}
	return ok({
		imported,
		failures,
		importedCount: imported.length,
		failedCount: failures.length,
	});
}

export async function getPerformanceFeedbackSummary(
	input: PerformanceFeedbackSummaryInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<PerformanceFeedbackSummary>> {
	const filters = validatePerformanceFeedbackFilters(input.filters ?? {});
	if (isErr(filters)) return filters;
	const result = await deps.creatorRepo.findPerformanceFeedback(
		{ limit: 500, offset: 0 },
		filters.value,
	);
	if (isErr(result)) return result;
	return ok(buildPerformanceFeedbackSummary(result.value.items));
}

export async function generateContentDraft(
	input: ContentDraftGenerationInput,
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<ContentDraftGenerationResult>> {
	const validation = validateContentDraftGenerationInput(input);
	if (isErr(validation)) return validation;

	const ideaResult = await findSavedContentIdea(validation.value.ideaId, deps.creatorRepo);
	if (isErr(ideaResult)) return ideaResult;
	const idea = ideaResult.value;

	const targetFormatResult = resolveContentDraftFormat(
		validation.value.targetFormat,
		idea.idea.targetFormat,
	);
	if (isErr(targetFormatResult)) return targetFormatResult;
	const grounding = await buildDraftGroundingContext(idea, deps.synthesisRepo);
	if (isErr(grounding)) return grounding;
	const policy = validateDraftGroundingPolicy(idea, grounding.value);
	if (isErr(policy)) return policy;

	const promptVersion = validation.value.promptVersion;
	const generationBatchId = createDraftGenerationBatchId();
	const draftOptions = {
		targetFormat: targetFormatResult.value,
		targetPlatform: platformForFormat(targetFormatResult.value),
		audience: validation.value.audience ?? idea.idea.audience,
		tone: validation.value.tone ?? idea.idea.tone,
		angleType: validation.value.angleType ?? idea.idea.angleType,
		targetLength: validation.value.targetLength ?? idea.idea.targetLength,
	};
	const llmResult = await callDraftGenerationModel(
		grounding.value,
		draftOptions,
		promptVersion,
		policy.value.warnings,
		deps,
	);
	if (isErr(llmResult)) return llmResult;

	const persistableDraft = buildPersistableDraft({
		context: grounding.value,
		candidate: llmResult.value.candidate,
		options: draftOptions,
		policy: policy.value,
		modelId: llmResult.value.modelId,
		promptVersion,
		generationBatchId,
		...(validation.value.actorId !== undefined && { actorId: validation.value.actorId }),
		...(validation.value.regeneratedFromDraftId !== undefined && {
			regeneratedFromDraftId: validation.value.regeneratedFromDraftId,
		}),
	});
	const groundedDraft = await applyCreatorGroundingRiskDecision(
		persistableDraft,
		{
			idea,
			candidate: llmResult.value.candidate,
			options: draftOptions,
			policyWarnings: policy.value.warnings,
		},
		deps,
	);
	if (isErr(groundedDraft)) return groundedDraft;
	const checkedDraft = await applyDraftReuseCheck(
		groundedDraft.value,
		validation.value.intentionalContinuationOfMemoryId,
		deps.creatorRepo,
	);
	if (isErr(checkedDraft)) return checkedDraft;
	const created = await deps.creatorRepo.createDraft(checkedDraft.value);
	if (isErr(created)) return created;
	const memory = await deps.creatorRepo.upsertContentMemoryItem(
		buildDraftMemoryItem(created.value),
	);
	if (isErr(memory)) return memory;

	return ok({
		draft: created.value,
		memoryItem: memory.value,
		reason: `Generated ${getDraftFormatLabel(targetFormatResult.value)} draft structure from saved Content Idea.`,
		warnings: created.value.draft.warnings,
		generationBatchId,
	});
}

export async function generateSocialContentDraft(
	input: ContentDraftGenerationInput,
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<ContentDraftGenerationResult>> {
	return generateContentDraft(input, deps);
}

export async function regenerateContentDraft(
	input: ContentDraftRegenerationInput,
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<ContentDraftGenerationResult>> {
	const validation = validateContentDraftRegenerationInput(input);
	if (isErr(validation)) return validation;
	const existing = await deps.creatorRepo.findDraftById(validation.value.draftId);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Content Draft not found."));
	const draft = existing.value.draft;
	const regenerated = await generateContentDraft(
		{
			ideaId: draft.contentIdeaId,
			targetFormat: validation.value.targetFormat ?? draft.targetFormat,
			audience: validation.value.audience ?? draft.audience,
			tone: validation.value.tone ?? draft.tone,
			angleType: validation.value.angleType ?? draft.angleType,
			targetLength: validation.value.targetLength ?? draft.targetLength,
			promptVersion: validation.value.promptVersion,
			...(validation.value.actorId !== undefined && { actorId: validation.value.actorId }),
			regeneratedFromDraftId: draft.id,
		},
		deps,
	);
	if (isErr(regenerated)) return regenerated;
	return ok({
		...regenerated.value,
		reason: `Regenerated ${getDraftFormatLabel(regenerated.value.draft.draft.targetFormat)} draft structure while preserving prior versions.`,
	});
}

export async function editContentDraft(
	input: ContentDraftEditInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentDraftEditResult>> {
	const validation = validateContentDraftEditInput(input);
	if (isErr(validation)) return validation;
	const existing = await deps.creatorRepo.findDraftById(validation.value.draftId);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Content Draft not found."));
	if (existing.value.draft.status === ContentDraftStatus.Archived) {
		return err(invalidData("Archived Content Drafts cannot be edited."));
	}
	const update = buildDraftRevisionUpdate(existing.value, validation.value);
	if (isErr(update)) return update;
	const updated = await deps.creatorRepo.updateDraftRevision(
		validation.value.draftId,
		update.value,
	);
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Content Draft not found."));
	const memory = await deps.creatorRepo.upsertContentMemoryItem(
		buildDraftMemoryItem(updated.value.draft),
	);
	if (isErr(memory)) return memory;
	return ok({
		draft: updated.value.draft,
		version: updated.value.version,
		memoryItem: memory.value,
		reason: `Saved Content Draft version ${updated.value.version.version}.`,
	});
}

export interface ContentDraftDeleteInput {
	readonly draftId: string;
	readonly actorId?: string;
}

export interface ContentDraftDeleteResult {
	readonly draftId: string;
	readonly reason: string;
}

/**
 * Permanently remove a Content Draft.
 *
 * A draft that is locked for publishing is refused: cancel the approval first,
 * so an immutable snapshot is never orphaned from the text it approved.
 */
export async function deleteContentDraft(
	input: ContentDraftDeleteInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentDraftDeleteResult>> {
	const draftId = normalizeId(input.draftId, "draftId");
	if (isErr(draftId)) return draftId;

	const existing = await deps.creatorRepo.findDraftById(draftId.value);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Content Draft not found."));

	const snapshots = await deps.creatorRepo.findPublishSnapshots(
		{ limit: 1, offset: 0 },
		{ contentDraftId: draftId.value, status: "approved" },
	);
	if (isErr(snapshots)) return snapshots;
	if (snapshots.value.items.length > 0) {
		return err(
			invalidData(
				"This draft is approved for publishing. Cancel the publishing approval before deleting it.",
			),
		);
	}

	const deleted = await deps.creatorRepo.deleteDraft(draftId.value);
	if (isErr(deleted)) return deleted;
	if (!deleted.value) return err(notFound("Content Draft not found."));

	return ok({
		draftId: draftId.value,
		reason: `Deleted "${existing.value.draft.title}" and cleared it from Content Memory.`,
	});
}

export interface ContentDraftRefinementListInput {
	readonly draftId: string;
}

export interface ContentDraftRefinementInput {
	readonly draftId: string;
	readonly instruction: string;
	/** Editor text the owner is looking at, which may be ahead of what is saved. */
	readonly currentTitle?: string;
	readonly currentBody?: string;
	readonly actorId?: string;
}

export interface ContentDraftRefinementProposal {
	readonly title: string;
	readonly body: string;
}

export interface ContentDraftRefinementResult {
	readonly messages: readonly ContentDraftRefinementMessage[];
	readonly proposal: ContentDraftRefinementProposal | null;
	readonly reason: string;
}

export async function listContentDraftRefinement(
	input: ContentDraftRefinementListInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<readonly ContentDraftRefinementMessage[]>> {
	const draftId = normalizeId(input.draftId, "draftId");
	if (isErr(draftId)) return draftId;
	const existing = await deps.creatorRepo.findDraftById(draftId.value);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Content Draft not found."));
	return deps.creatorRepo.findDraftRefinementMessages(draftId.value);
}

/**
 * Take one turn of a refinement conversation against a draft.
 *
 * The model is given the same grounding the draft was generated from, so a
 * revision cannot quietly introduce claims the brain does not support. It may
 * answer without proposing anything - asking why a section is flagged is a
 * legitimate turn - and the caller decides whether to save what comes back.
 */
export async function refineContentDraft(
	input: ContentDraftRefinementInput,
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<ContentDraftRefinementResult>> {
	const draftId = normalizeId(input.draftId, "draftId");
	if (isErr(draftId)) return draftId;

	const instruction = input.instruction.trim();
	if (instruction.length === 0) return err(invalidData("Ask for a change first."));
	if (instruction.length > 4000) {
		return err(invalidData("Refinement instructions must be 4000 characters or fewer."));
	}

	const existing = await deps.creatorRepo.findDraftById(draftId.value);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Content Draft not found."));
	const draft = existing.value.draft;
	if (draft.status === ContentDraftStatus.Archived) {
		return err(invalidData("Archived Content Drafts cannot be refined."));
	}

	const ideaResult = await deps.creatorRepo.findIdeaById(draft.contentIdeaId);
	if (isErr(ideaResult)) return ideaResult;
	if (ideaResult.value === null) return err(notFound("Source Content Idea not found."));

	const grounding = await buildDraftGroundingContext(ideaResult.value, deps.synthesisRepo);
	if (isErr(grounding)) return grounding;

	const historyResult = await deps.creatorRepo.findDraftRefinementMessages(draftId.value);
	if (isErr(historyResult)) return historyResult;

	// The owner may have unsaved edits on screen; refine what they can see.
	const currentTitle = (input.currentTitle ?? draft.title).trim();
	const currentBody = (input.currentBody ?? draft.body).trim();

	const llmResult = await callDraftRefinementModel(
		{
			draft,
			context: grounding.value,
			history: historyResult.value,
			instruction,
			currentTitle,
			currentBody,
		},
		deps,
	);
	if (isErr(llmResult)) return llmResult;

	const outcome = buildRefinementProposal(llmResult.value, currentTitle, currentBody);
	const proposal = outcome.kind === "proposal" ? outcome.proposal : null;
	const reply =
		outcome.kind === "too_long"
			? `${llmResult.value.reply}\n\nThe revision came back longer than a draft can hold, so it was not applied. Ask for a shorter rewrite.`
			: llmResult.value.reply;

	const appended = await deps.creatorRepo.appendDraftRefinementMessages([
		{
			contentDraftId: draftId.value,
			role: "user",
			content: instruction,
			...(input.actorId !== undefined && { metadata: { actorId: input.actorId } }),
		},
		{
			contentDraftId: draftId.value,
			role: "assistant",
			content: reply,
			proposedTitle: proposal?.title ?? null,
			proposedBody: proposal?.body ?? null,
			modelId: llmResult.value.modelId,
			metadata: { outcome: outcome.kind },
		},
	]);
	if (isErr(appended)) return appended;

	const reason = {
		proposal: "Proposed a revision. Review it in the editor, then save.",
		unchanged: "Answered without changing the draft.",
		too_long: "The revision was too long to apply. Ask for a shorter rewrite.",
	}[outcome.kind];

	return ok({ messages: appended.value, proposal, reason });
}

type RefinementOutcome =
	| { readonly kind: "proposal"; readonly proposal: ContentDraftRefinementProposal }
	/** The turn was an answer, or the revision matched what was already there. */
	| { readonly kind: "unchanged" }
	/** A revision came back, but it will not fit in a draft. */
	| { readonly kind: "too_long" };

/**
 * Turn a model response into a proposal.
 *
 * A revision longer than a draft can hold is reported rather than silently
 * truncated, because a clipped post is worse than no suggestion at all.
 */
function buildRefinementProposal(
	result: DraftRefinementModelResult,
	currentTitle: string,
	currentBody: string,
): RefinementOutcome {
	const title = result.title?.trim();
	const body = result.body?.trim();
	const hasTitle = title !== undefined && title.length > 0;
	const hasBody = body !== undefined && body.length > 0;
	if (!hasTitle && !hasBody) return { kind: "unchanged" };

	const nextTitle = hasTitle ? title : currentTitle;
	const nextBody = hasBody ? body : currentBody;
	if (nextTitle === currentTitle && nextBody === currentBody) return { kind: "unchanged" };
	if (nextTitle.length > 240 || nextBody.length > 12_000) return { kind: "too_long" };

	return { kind: "proposal", proposal: { title: nextTitle, body: nextBody } };
}

interface DraftRefinementModelResult {
	readonly reply: string;
	readonly title: string | null;
	readonly body: string | null;
	readonly modelId: string;
}

interface DraftRefinementRequest {
	readonly draft: ContentDraft;
	readonly context: DraftGroundingContext;
	readonly history: readonly ContentDraftRefinementMessage[];
	readonly instruction: string;
	readonly currentTitle: string;
	readonly currentBody: string;
}

async function callDraftRefinementModel(
	request: DraftRefinementRequest,
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<DraftRefinementModelResult>> {
	const messages = buildDraftRefinementMessages(request);
	const startedAt = Date.now();
	const model = await resolveAiModelForTask("content_draft_refinement", deps);
	const result = await deps.llmClient.generateJSON<unknown>(messages, {
		model,
		temperature: 0.4,
		maxTokens: 4200,
		schema: draftRefinementJsonSchema,
	});
	const latencyMs = Date.now() - startedAt;
	if (isErr(result)) {
		return err(invalidData(`Content Draft refinement failed: ${formatPortError(result.error)}.`));
	}

	await createAiUsageTracker(deps.aiUsageRepo).record(
		{
			modelId: result.value.model,
			inputTokens: result.value.usage.promptTokens,
			outputTokens: result.value.usage.completionTokens,
			totalTokens: result.value.usage.totalTokens,
			latencyMs,
		},
		{ operation: "draft_refinement" },
	);

	const parsed = contentDraftRefinementResponseSchema.safeParse(result.value.data);
	if (!parsed.success) {
		return err(
			invalidData(`Content Draft refinement returned invalid JSON: ${parsed.error.message}.`),
		);
	}
	return ok({
		reply: parsed.data.reply,
		title: parsed.data.title ?? null,
		body: parsed.data.body ?? null,
		modelId: result.value.model,
	});
}

/** How much of the conversation is replayed to the model on each turn. */
const draftRefinementHistoryTurns = 12;

function buildDraftRefinementMessages(request: DraftRefinementRequest) {
	const contract = getPlatformContract(request.draft.targetFormat);
	const recentHistory = request.history.slice(-draftRefinementHistoryTurns);

	return [
		{
			role: "system" as const,
			content:
				"You are an editor working on one piece of the owner's content. You may only assert things supported by the provided source material; never introduce facts, numbers, or claims that are not in it. Keep the owner's voice. When asked to change the piece, return the complete revised body rather than a fragment or a diff. When the owner asks a question rather than requesting a change, answer it and omit title and body. Return compact JSON only.",
		},
		...recentHistory.map((message) => ({
			role: message.role === "user" ? ("user" as const) : ("assistant" as const),
			content:
				message.role === "user"
					? message.content
					: JSON.stringify({ reply: message.content, title: null, body: null }),
		})),
		{
			role: "user" as const,
			content: JSON.stringify({
				task: "Refine an existing Content Draft according to the owner's instruction.",
				instruction: request.instruction,
				draft: {
					targetFormat: request.draft.targetFormat,
					targetPlatform: request.draft.targetPlatform,
					audience: request.draft.audience,
					tone: request.draft.tone,
					angleType: request.draft.angleType,
					title: request.currentTitle,
					body: request.currentBody,
					warnings: request.draft.warnings,
					sourceBackedClaims: request.draft.sourceBackedClaims,
					speculativeCommentary: request.draft.speculativeCommentary,
				},
				platformContract: contract,
				requirements: [
					"Keep the body within the platform contract's length limit.",
					"Only state source-backed facts that appear in the provided source material.",
					"Preserve the requested audience, tone, and angle unless the owner asks to change them.",
					"Return the full revised body, not an excerpt.",
					"Omit title and body when the owner asked a question instead of requesting a change.",
				],
				source: serializeDraftContext(request.context),
			}),
		},
	];
}

/**
 * Deliberately looser than what a draft can store, so an over-long revision
 * arrives here and is reported as too long rather than failing as malformed
 * JSON. The size limit is enforced when the proposal is built.
 */
const contentDraftRefinementResponseSchema = z.object({
	reply: z.string().trim().min(1).max(4000),
	title: z.string().trim().max(2000).nullish(),
	body: z.string().trim().max(60_000).nullish(),
});

const draftRefinementJsonSchema: JSONSchema = {
	type: "object",
	required: ["reply"],
	properties: {
		reply: {
			type: "string",
			description: "Short explanation of what changed, or the answer to the owner's question.",
		},
		title: {
			type: "string",
			description: "Revised title. Omit when the title is unchanged.",
		},
		body: {
			type: "string",
			description: "Complete revised body. Omit when the draft is unchanged.",
		},
	},
};

export async function listContentDraftVersions(
	input: ContentDraftVersionsInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<readonly ContentDraftVersion[]>> {
	const draftId = normalizeId(input.draftId, "draftId");
	if (isErr(draftId)) return draftId;
	const existing = await deps.creatorRepo.findDraftById(draftId.value);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Content Draft not found."));
	return deps.creatorRepo.findDraftVersionsByDraftId(draftId.value);
}

export async function compareContentDraftVersions(
	input: ContentDraftCompareInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentDraftCompareResult>> {
	const validation = validateContentDraftCompareInput(input);
	if (isErr(validation)) return validation;
	const versions = await deps.creatorRepo.findDraftVersionsByDraftId(validation.value.draftId);
	if (isErr(versions)) return versions;
	const ordered = [...versions.value].sort((a, b) => a.version - b.version);
	if (ordered.length < 2 && validation.value.baseVersion === undefined) {
		return err(invalidData("At least two Content Draft versions are required for comparison."));
	}
	const base = resolveVersionSnapshot(ordered, validation.value.baseVersion, "baseVersion");
	if (isErr(base)) return base;
	const compare = resolveVersionSnapshot(
		ordered,
		validation.value.compareVersion ?? ordered.at(-1)?.version,
		"compareVersion",
	);
	if (isErr(compare)) return compare;
	if (base.value.version === compare.value.version) {
		return err(invalidData("Choose two different Content Draft versions to compare."));
	}
	return ok({
		draftId: validation.value.draftId,
		base: base.value,
		compare: compare.value,
		titleChanged: base.value.title !== compare.value.title,
		statusChanged: base.value.status !== compare.value.status,
		bodyDiff: buildLineDiff(base.value.body, compare.value.body),
	});
}

export async function exportContentDraft(
	input: ContentDraftExportInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentDraftExportResult>> {
	const validation = validateContentDraftExportInput(input);
	if (isErr(validation)) return validation;
	const draft = await deps.creatorRepo.findDraftById(validation.value.draftId);
	if (isErr(draft)) return draft;
	if (draft.value === null) return err(notFound("Content Draft not found."));
	const snapshot = await resolveExportSnapshot(validation.value, draft.value, deps);
	if (isErr(snapshot)) return snapshot;
	const markdown = buildDraftMarkdownExport(snapshot.value, draft.value);
	if (validation.value.format === "markdown") {
		return ok({
			draftId: draft.value.draft.id,
			version: snapshot.value.version,
			format: "markdown",
			fileName: `${slugify(snapshot.value.title)}.md`,
			mimeType: "text/markdown; charset=utf-8",
			body: markdown,
		});
	}
	return ok({
		draftId: draft.value.draft.id,
		version: snapshot.value.version,
		format: "html",
		fileName: `${slugify(snapshot.value.title)}.html`,
		mimeType: "text/html; charset=utf-8",
		body: buildDraftHtmlExport(snapshot.value, draft.value, markdown),
	});
}

export async function checkContentIdeaReuse(
	input: ContentIdeaReuseCheckInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentMemoryReuseCheckResult>> {
	const ideaId = normalizeId(input.ideaId, "ideaId");
	if (isErr(ideaId)) return ideaId;
	const intentionalContinuationOfMemoryId = normalizeOptionalId(
		input.intentionalContinuationOfMemoryId,
		"intentionalContinuationOfMemoryId",
	);
	if (isErr(intentionalContinuationOfMemoryId)) return intentionalContinuationOfMemoryId;
	const idea = await deps.creatorRepo.findIdeaById(ideaId.value);
	if (isErr(idea)) return idea;
	if (idea.value === null) return err(notFound("Content Idea not found."));
	const candidates = await loadContentMemoryReuseCandidates(deps.creatorRepo);
	if (isErr(candidates)) return candidates;
	return ok(
		evaluateContentMemoryReuse({
			subject: buildIdeaReuseSubject({
				sourceId: idea.value.idea.id,
				title: idea.value.idea.title,
				thesis: idea.value.idea.thesis,
				targetFormat: idea.value.idea.targetFormat,
				audience: idea.value.idea.audience,
				angleType: idea.value.idea.angleType,
				groundings: idea.value.groundings,
				metadata: {
					...idea.value.idea.metadata,
					...(intentionalContinuationOfMemoryId.value !== null && {
						contentMemory: {
							...readRecordMetadata(idea.value.idea.metadata["contentMemory"]),
							intentionalContinuationOfMemoryId: intentionalContinuationOfMemoryId.value,
						},
					}),
				},
			}),
			candidates: candidates.value,
		}),
	);
}

export async function checkContentDraftReuse(
	input: ContentDraftReuseCheckInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentMemoryReuseCheckResult>> {
	const draftId = normalizeId(input.draftId, "draftId");
	if (isErr(draftId)) return draftId;
	const intentionalContinuationOfMemoryId = normalizeOptionalId(
		input.intentionalContinuationOfMemoryId,
		"intentionalContinuationOfMemoryId",
	);
	if (isErr(intentionalContinuationOfMemoryId)) return intentionalContinuationOfMemoryId;
	const draft = await deps.creatorRepo.findDraftById(draftId.value);
	if (isErr(draft)) return draft;
	if (draft.value === null) return err(notFound("Content Draft not found."));
	const candidates = await loadContentMemoryReuseCandidates(deps.creatorRepo);
	if (isErr(candidates)) return candidates;
	return ok(
		evaluateContentMemoryReuse({
			subject: buildDraftReuseSubject({
				sourceId: draft.value.draft.id,
				title: draft.value.draft.title,
				body: draft.value.draft.body,
				targetFormat: draft.value.draft.targetFormat,
				audience: draft.value.draft.audience,
				angleType: draft.value.draft.angleType,
				groundings: draft.value.groundings,
				metadata: {
					...draft.value.draft.metadata,
					...(intentionalContinuationOfMemoryId.value !== null && {
						contentMemory: {
							...readRecordMetadata(draft.value.draft.metadata["contentMemory"]),
							intentionalContinuationOfMemoryId: intentionalContinuationOfMemoryId.value,
						},
					}),
				},
			}),
			candidates: excludeSourceIdeaMemory(candidates.value, draft.value.draft.contentIdeaId),
		}),
	);
}

export async function markContentIdeaContinuation(
	input: MarkContentIdeaContinuationInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentIdeaLifecycleResult>> {
	const normalized = normalizeMarkContentIdeaContinuationInput(input);
	if (isErr(normalized)) return normalized;
	const idea = await deps.creatorRepo.findIdeaById(normalized.value.ideaId);
	if (isErr(idea)) return idea;
	if (idea.value === null) return err(notFound("Content Idea not found."));
	const memory = await findContentMemoryById(normalized.value.memoryId, deps.creatorRepo);
	if (isErr(memory)) return memory;
	const continuationMetadata = buildContinuationMetadata(memory.value, normalized.value);
	const updated = await updateIdeaContinuation(
		idea.value,
		continuationMetadata,
		normalized.value,
		deps,
	);
	if (isErr(updated)) return updated;
	const event = await deps.creatorRepo.createIdeaEvent({
		contentIdeaId: updated.value.idea.id,
		eventType: ContentIdeaEventType.Annotated,
		previousStatus: idea.value.idea.status,
		newStatus: updated.value.idea.status,
		actorId: normalized.value.actorId,
		note: normalized.value.note,
		metadata: { contentMemoryContinuation: continuationMetadata },
	});
	if (isErr(event)) return event;
	const reuseCheck = await checkContentIdeaReuse(
		{ ideaId: updated.value.idea.id },
		{ creatorRepo: deps.creatorRepo },
	);
	if (isErr(reuseCheck)) return reuseCheck;
	const savedMemory = await upsertSavedIdeaMemory(updated.value, deps.creatorRepo);
	if (isErr(savedMemory)) return savedMemory;
	return ok({
		idea: updated.value,
		event: event.value,
		...(savedMemory.value !== undefined && { memoryItem: savedMemory.value }),
		reason:
			reuseCheck.value.status === "intentional_continuation"
				? "Content Idea marked as an intentional continuation."
				: "Content Idea continuation marker saved.",
	});
}

function normalizeMarkContentIdeaContinuationInput(
	input: MarkContentIdeaContinuationInput,
): CreatorResult<NormalizedMarkContinuationInput> {
	const ideaId = normalizeId(input.ideaId, "ideaId");
	if (isErr(ideaId)) return ideaId;
	const memoryId = normalizeId(input.memoryId, "memoryId");
	if (isErr(memoryId)) return memoryId;
	const note = normalizeOptionalNote(input.note);
	if (isErr(note)) return note;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	return ok({
		ideaId: ideaId.value,
		memoryId: memoryId.value,
		note: note.value,
		actorId: actorId.value,
	});
}

function buildContinuationMetadata(
	memory: ContentMemoryItem,
	input: NormalizedMarkContinuationInput,
): Record<string, unknown> {
	return {
		intentionalContinuationOfMemoryId: memory.id,
		intentionalContinuationOfSourceId: memory.sourceId,
		sourceType: memory.sourceType,
		title: memory.title,
		markedAt: new Date().toISOString(),
		...(input.actorId !== null && { actorId: input.actorId }),
		...(input.note !== null && { note: input.note }),
	};
}

async function updateIdeaContinuation(
	idea: ContentIdeaWithGrounding,
	continuationMetadata: Record<string, unknown>,
	input: NormalizedMarkContinuationInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentIdeaWithGrounding>> {
	const updated = await deps.creatorRepo.updateIdeaLifecycle(idea.idea.id, {
		metadata: {
			...idea.idea.metadata,
			contentMemory: {
				...readRecordMetadata(idea.idea.metadata["contentMemory"]),
				...continuationMetadata,
			},
		},
		...(input.note !== null && { annotation: input.note }),
		lastActionAt: new Date(),
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Content Idea not found."));
	return ok(updated.value);
}

async function upsertSavedIdeaMemory(
	idea: ContentIdeaWithGrounding,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentMemoryItem | undefined>> {
	if (idea.idea.status !== ContentIdeaStatus.Saved) return ok(undefined);
	return creatorRepo.upsertContentMemoryItem(buildContentMemoryItem(idea));
}

export async function saveContentIdea(
	input: ContentIdeaLifecycleInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentIdeaLifecycleResult>> {
	const result = await recordContentIdeaLifecycleAction(input, ContentIdeaEventType.Saved, deps, {
		memory: true,
	});
	if (isErr(result)) return result;
	return ok({
		...result.value,
		reason: "Content Idea saved to Content Memory.",
	});
}

export async function rejectContentIdea(
	input: ContentIdeaLifecycleInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentIdeaLifecycleResult>> {
	const result = await recordContentIdeaLifecycleAction(input, ContentIdeaEventType.Rejected, deps);
	if (isErr(result)) return result;
	return ok({
		...result.value,
		reason: "Content Idea rejected and retained as a learning signal.",
	});
}

export async function annotateContentIdea(
	input: ContentIdeaLifecycleInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentIdeaLifecycleResult>> {
	const note = normalizeRequiredNote(input.note, "Annotation");
	if (isErr(note)) return note;
	const result = await recordContentIdeaLifecycleAction(
		{ ...input, note: note.value },
		ContentIdeaEventType.Annotated,
		deps,
		{ annotation: note.value },
	);
	if (isErr(result)) return result;
	return ok({
		...result.value,
		reason: "Content Idea annotation saved.",
	});
}

export async function mergeContentIdeas(
	input: MergeContentIdeasInput,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentIdeaLifecycleResult>> {
	const sourceIdeaId = normalizeId(input.sourceIdeaId, "sourceIdeaId");
	if (isErr(sourceIdeaId)) return sourceIdeaId;
	const targetIdeaId = normalizeId(input.targetIdeaId, "targetIdeaId");
	if (isErr(targetIdeaId)) return targetIdeaId;
	if (sourceIdeaId.value === targetIdeaId.value) {
		return err(invalidData("Content Idea cannot be merged into itself."));
	}
	const target = await deps.creatorRepo.findIdeaById(targetIdeaId.value);
	if (isErr(target)) return target;
	if (target.value === null) return err(notFound("Merge target Content Idea not found."));

	const result = await recordContentIdeaLifecycleAction(
		{
			ideaId: sourceIdeaId.value,
			targetIdeaId: targetIdeaId.value,
			...(input.note !== undefined && { note: input.note }),
			...(input.actorId !== undefined && { actorId: input.actorId }),
		},
		ContentIdeaEventType.Merged,
		deps,
		{ targetIdeaId: targetIdeaId.value },
	);
	if (isErr(result)) return result;
	return ok({
		...result.value,
		reason: "Content Idea merged and retained as a learning signal.",
	});
}

export async function regenerateContentIdea(
	input: RegenerateContentIdeaInput,
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<ContentIdeaRegenerationResult>> {
	const ideaId = normalizeId(input.ideaId, "ideaId");
	if (isErr(ideaId)) return ideaId;
	const maxIdeas = normalizeLimit(input.maxIdeas ?? 3, "maxIdeas", 12);
	if (isErr(maxIdeas)) return maxIdeas;
	const promptVersion = normalizePromptVersion(input.promptVersion);
	if (isErr(promptVersion)) return promptVersion;

	const existing = await deps.creatorRepo.findIdeaById(ideaId.value);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Content Idea not found."));
	const transition = evaluateContentIdeaLifecycleTransition({
		currentStatus: existing.value.idea.status,
		action: ContentIdeaEventType.Regenerated,
		ideaId: existing.value.idea.id,
	});
	if (!transition.allowed) return err(invalidData(transition.reason ?? "Action is not allowed."));

	const topicPageId = findGroundingId(existing.value, ContentIdeaGroundingType.TopicPage);
	if (topicPageId === null) {
		return err(invalidData("Content Idea cannot be regenerated without Topic Page grounding."));
	}

	const regeneration = await generateContentIdeasForTopicPage(
		{
			topicPageId,
			maxIdeas: maxIdeas.value,
			targetFormats: [existing.value.idea.targetFormat],
			audience: existing.value.idea.audience,
			tone: existing.value.idea.tone,
			promptVersion: promptVersion.value,
		},
		deps,
	);
	if (isErr(regeneration)) return regeneration;

	const eventResult = await recordContentIdeaLifecycleAction(
		{
			ideaId: ideaId.value,
			...(input.note !== undefined && { note: input.note }),
			...(input.actorId !== undefined && { actorId: input.actorId }),
		},
		ContentIdeaEventType.Regenerated,
		deps,
		{
			metadata: {
				generationBatchId: regeneration.value.generationBatchId,
				regeneratedIdeaIds: regeneration.value.ideas.map((item) => item.idea.id),
			},
		},
	);
	if (isErr(eventResult)) return eventResult;
	return ok({
		...eventResult.value,
		regeneration: regeneration.value,
		reason: `Regenerated ${regeneration.value.ideasCreated} Content Ideas from the same Topic Page.`,
	});
}

async function recordContentIdeaLifecycleAction(
	input: InternalContentIdeaLifecycleInput,
	action: ContentIdeaEventTypeValue,
	deps: CreatorReadDeps,
	options: LifecycleActionOptions = {},
): Promise<CreatorResult<ContentIdeaLifecycleResult>> {
	const normalized = normalizeLifecycleActionInput(input, options);
	if (isErr(normalized)) return normalized;
	const existing = await deps.creatorRepo.findIdeaById(normalized.value.ideaId);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Content Idea not found."));

	const transition = validateLifecycleTransition(
		existing.value,
		action,
		normalized.value.targetIdeaId,
	);
	if (isErr(transition)) return transition;
	const updated = await applyLifecycleUpdate(
		existing.value,
		action,
		transition.value.nextStatus,
		normalized.value.targetIdeaId,
		options,
		deps,
	);
	if (isErr(updated)) return updated;
	const event = await createLifecycleEvent(
		existing.value,
		action,
		transition.value.nextStatus,
		normalized.value,
		options,
		deps,
	);
	if (isErr(event)) return event;
	const memoryItem = await materializeContentMemory(updated.value, options, deps);
	if (isErr(memoryItem)) return memoryItem;

	const refreshed = await deps.creatorRepo.findIdeaById(existing.value.idea.id);
	if (isErr(refreshed)) return refreshed;
	return ok({
		idea: refreshed.value ?? updated.value,
		event: event.value,
		...(memoryItem.value !== undefined && { memoryItem: memoryItem.value }),
		reason: "Content Idea lifecycle action recorded.",
	});
}

function normalizeLifecycleActionInput(
	input: InternalContentIdeaLifecycleInput,
	options: LifecycleActionOptions,
): CreatorResult<NormalizedLifecycleInput> {
	const ideaId = normalizeId(input.ideaId, "ideaId");
	if (isErr(ideaId)) return ideaId;
	const note = normalizeOptionalNote(input.note);
	if (isErr(note)) return note;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	return ok({
		ideaId: ideaId.value,
		note: note.value,
		actorId: actorId.value,
		targetIdeaId: options.targetIdeaId ?? input.targetIdeaId ?? null,
	});
}

function validateLifecycleTransition(
	idea: ContentIdeaWithGrounding,
	action: ContentIdeaEventTypeValue,
	targetIdeaId: string | null,
) {
	const transition = evaluateContentIdeaLifecycleTransition({
		currentStatus: idea.idea.status,
		action,
		targetIdeaId,
		ideaId: idea.idea.id,
	});
	if (!transition.allowed) return err(invalidData(transition.reason ?? "Action is not allowed."));
	return ok(transition);
}

async function applyLifecycleUpdate(
	idea: ContentIdeaWithGrounding,
	action: ContentIdeaEventTypeValue,
	nextStatus: ContentIdeaStatusValue,
	targetIdeaId: string | null,
	options: LifecycleActionOptions,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentIdeaWithGrounding>> {
	const now = new Date();
	const updated = await deps.creatorRepo.updateIdeaLifecycle(idea.idea.id, {
		status: nextStatus,
		lastActionAt: now,
		metadata: mergeIdeaLifecycleMetadata(idea, action, options.metadata),
		...(action === ContentIdeaEventType.Saved && { savedAt: now, rejectedAt: null }),
		...(action === ContentIdeaEventType.Rejected && { rejectedAt: now }),
		...(action === ContentIdeaEventType.Merged && { mergedIntoIdeaId: targetIdeaId }),
		...(options.annotation !== undefined && { annotation: options.annotation }),
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Content Idea not found."));
	return ok(updated.value);
}

function createLifecycleEvent(
	idea: ContentIdeaWithGrounding,
	action: ContentIdeaEventTypeValue,
	nextStatus: ContentIdeaStatusValue,
	normalized: NormalizedLifecycleInput,
	options: LifecycleActionOptions,
	deps: CreatorReadDeps,
) {
	return deps.creatorRepo.createIdeaEvent({
		contentIdeaId: idea.idea.id,
		eventType: action,
		previousStatus: idea.idea.status,
		newStatus: nextStatus,
		targetIdeaId: normalized.targetIdeaId,
		actorId: normalized.actorId,
		note: normalized.note,
		metadata: options.metadata ?? {},
	});
}

async function materializeContentMemory(
	idea: ContentIdeaWithGrounding,
	options: LifecycleActionOptions,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentMemoryItem | undefined>> {
	if (options.memory !== true) return ok(undefined);
	const memory = await deps.creatorRepo.upsertContentMemoryItem(buildContentMemoryItem(idea));
	if (isErr(memory)) return memory;
	return ok(memory.value);
}

async function buildContentSeriesPlan(
	series: ContentSeriesWithItems,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentSeriesPlan>> {
	const coveredClaimIds: string[] = [];
	const plannedClaimIds: string[] = [];
	const relatedTopicIds: string[] = [];
	const gaps: string[] = [];
	for (const item of [...series.items].sort((a, b) => a.position - b.position)) {
		const summary = await buildContentSeriesItemSummary(item, creatorRepo);
		if (isErr(summary)) return summary;
		coveredClaimIds.push(...summary.value.coveredClaimIds);
		plannedClaimIds.push(...summary.value.plannedClaimIds);
		relatedTopicIds.push(...summary.value.relatedTopicIds);
		gaps.push(...summary.value.gaps);
	}
	const covered = uniqueStrings(coveredClaimIds);
	const upcoming = uniqueStrings(plannedClaimIds).filter((claimId) => !covered.includes(claimId));
	if (series.items.length === 0) gaps.push("Series has no planned sequence.");
	if (series.series.platformMix.length === 0) gaps.push("No platform mix configured.");
	if (covered.length === 0) gaps.push("No Content Draft has covered Claims yet.");
	if (upcoming.length === 0) gaps.push("No upcoming Claims remain in planned Ideas.");
	return ok({
		series,
		summary: {
			coveredClaimIds: covered,
			upcomingClaimIds: upcoming,
			relatedTopicIds: uniqueStrings(relatedTopicIds),
			gaps: uniqueStrings(gaps),
		},
	});
}

async function buildContentSeriesItemSummary(
	item: ContentSeriesItem,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentSeriesItemSummary>> {
	if (item.itemType === "content_idea") {
		const idea = await creatorRepo.findIdeaById(item.itemId);
		if (isErr(idea)) return idea;
		if (idea.value === null) {
			return ok({
				coveredClaimIds: [],
				plannedClaimIds: [],
				relatedTopicIds: [],
				gaps: [`Position ${item.position} references a missing Content Idea.`],
			});
		}
		return ok({
			coveredClaimIds: [],
			plannedClaimIds: findGroundingIds(idea.value, ContentIdeaGroundingType.Claim),
			relatedTopicIds: findGroundingIds(idea.value, ContentIdeaGroundingType.Topic),
			gaps: [],
		});
	}
	const draft = await creatorRepo.findDraftById(item.itemId);
	if (isErr(draft)) return draft;
	if (draft.value === null) {
		return ok({
			coveredClaimIds: [],
			plannedClaimIds: [],
			relatedTopicIds: [],
			gaps: [`Position ${item.position} references a missing Content Draft.`],
		});
	}
	return ok({
		coveredClaimIds: draftGroundingIds(draft.value, ContentDraftGroundingType.Claim),
		plannedClaimIds: [],
		relatedTopicIds: draftGroundingIds(draft.value, ContentDraftGroundingType.Topic),
		gaps: [],
	});
}

async function validateSeriesSourceItem(
	input: { readonly itemType: ContentSeriesItemType; readonly itemId: string },
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<SeriesSourceItem>> {
	if (input.itemType === "content_idea") {
		const idea = await creatorRepo.findIdeaById(input.itemId);
		if (isErr(idea)) return idea;
		if (idea.value === null) return err(notFound("Content Idea not found."));
		return ok({ type: "content_idea", item: idea.value });
	}
	const draft = await creatorRepo.findDraftById(input.itemId);
	if (isErr(draft)) return draft;
	if (draft.value === null) return err(notFound("Content Draft not found."));
	return ok({ type: "content_draft", item: draft.value });
}

function findAssignedSeriesItem(
	items: readonly ContentSeriesItem[],
	input: NormalizedAssignContentSeriesItemInput,
): ContentSeriesItem | null {
	return (
		items.find((item) => item.itemType === input.itemType && item.itemId === input.itemId) ?? null
	);
}

function buildSeriesAssignmentMetadata(
	series: ContentSeriesWithItems["series"],
	item: ContentSeriesItem,
	input: NormalizedAssignContentSeriesItemInput,
): Record<string, unknown> {
	return {
		seriesId: series.id,
		title: series.title,
		thesis: series.thesis,
		audience: series.audience,
		platformMix: series.platformMix,
		itemType: item.itemType,
		itemId: item.itemId,
		position: item.position,
		plannedAngle: item.plannedAngle,
		assignedAt: new Date().toISOString(),
		...(input.note !== null && { note: input.note }),
		...(input.actorId !== null && { actorId: input.actorId }),
	};
}

async function updateSeriesSourceItemMetadata(
	source: SeriesSourceItem,
	contentSeries: Record<string, unknown>,
	deps: CreatorReadDeps,
): Promise<CreatorResult<void>> {
	if (source.type === "content_idea") {
		return updateSeriesIdeaMetadata(source.item, contentSeries, deps);
	}
	return updateSeriesDraftMetadata(source.item, contentSeries, deps);
}

async function updateSeriesIdeaMetadata(
	idea: ContentIdeaWithGrounding,
	contentSeries: Record<string, unknown>,
	deps: CreatorReadDeps,
): Promise<CreatorResult<void>> {
	const updated = await deps.creatorRepo.updateIdeaLifecycle(idea.idea.id, {
		metadata: {
			...idea.idea.metadata,
			contentSeries,
		},
		lastActionAt: new Date(),
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Content Idea not found."));
	const event = await deps.creatorRepo.createIdeaEvent({
		contentIdeaId: updated.value.idea.id,
		eventType: ContentIdeaEventType.Annotated,
		previousStatus: idea.idea.status,
		newStatus: updated.value.idea.status,
		actorId: readStringMetadata(contentSeries["actorId"]),
		note: readStringMetadata(contentSeries["note"]) ?? "Assigned to Content Series.",
		metadata: { contentSeries },
	});
	if (isErr(event)) return event;
	if (updated.value.idea.status !== ContentIdeaStatus.Saved) return ok(undefined);
	const memory = await deps.creatorRepo.upsertContentMemoryItem(
		buildContentMemoryItem(updated.value),
	);
	if (isErr(memory)) return memory;
	return ok(undefined);
}

async function updateSeriesDraftMetadata(
	draft: ContentDraftWithGrounding,
	contentSeries: Record<string, unknown>,
	deps: CreatorReadDeps,
): Promise<CreatorResult<void>> {
	const updated = await deps.creatorRepo.updateDraftPlanning(draft.draft.id, {
		metadata: {
			...draft.draft.metadata,
			contentSeries,
		},
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Content Draft not found."));
	const memory = await deps.creatorRepo.upsertContentMemoryItem(
		buildDraftMemoryItem(updated.value),
	);
	if (isErr(memory)) return memory;
	return ok(undefined);
}

async function buildContentCalendarPlanningView(
	items: PaginatedResult<ContentCalendarItem>,
	creatorRepo: ICreatorRepository,
	filters?: ContentCalendarFilters,
): Promise<CreatorResult<ContentCalendarPlanningView>> {
	const plans: ContentCalendarItemPlan[] = [];
	for (const item of items.items) {
		const plan = await buildContentCalendarItemPlan(item, creatorRepo);
		if (isErr(plan)) return plan;
		plans.push(plan.value);
	}
	const suggestedSlots = await buildCalendarSuggestedSlots(plans, creatorRepo, filters);
	if (isErr(suggestedSlots)) return suggestedSlots;
	return ok({
		items: {
			...items,
			items: plans,
		},
		reuse: buildCalendarReuseSummary(plans),
		suggestedSlots: suggestedSlots.value,
	});
}

async function buildContentCalendarItemPlan(
	item: ContentCalendarItem,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentCalendarItemPlan>> {
	const source = await validateSeriesSourceItem(item, creatorRepo);
	if (isErr(source)) return source;
	const seriesTitle = await findCalendarSeriesTitle(item.contentSeriesId, creatorRepo);
	if (isErr(seriesTitle)) return seriesTitle;
	return ok({
		item,
		sourceTitle: sourceTitle(source.value),
		sourceStatus: sourceStatus(source.value),
		sourceTargetFormat: sourceTargetFormat(source.value),
		sourceClaimIds: sourceClaimIds(source.value),
		sourceEvidenceIds: sourceEvidenceIds(source.value),
		sourceTopicIds: sourceTopicIds(source.value),
		seriesTitle: seriesTitle.value,
	});
}

function buildNewCalendarItem(
	input: NormalizedPlanContentCalendarItemInput,
	source: SeriesSourceItem,
): NewContentCalendarItem {
	const targetPlatform = input.targetPlatform ?? sourceTargetPlatform(source);
	const contentSeriesId = input.contentSeriesId ?? sourceSeriesId(source);
	const approvalState = resolveCalendarApprovalState(input.approvalState, source);
	const status = resolveCalendarStatus(input.status, source);
	return {
		itemType: input.itemType,
		itemId: input.itemId,
		plannedDate: input.plannedDate,
		targetPlatform,
		contentSeriesId,
		angleType: input.angleType ?? sourceAngleType(source),
		status,
		approvalState,
		note: input.note,
		metadata: {
			planningOnly: true,
			createdFrom: "creator_calendar",
			...(input.actorId !== null && { actorId: input.actorId }),
		},
	};
}

function buildCalendarAssignmentMetadata(
	item: ContentCalendarItem,
	source: SeriesSourceItem,
	input: {
		readonly itemType?: ContentSeriesItemType;
		readonly itemId?: string;
		readonly plannedDate?: Date;
		readonly targetPlatform?: ContentDraftPlatformValue;
		readonly contentSeriesId?: string | null;
		readonly angleType?: ContentAngleType;
		readonly status?: ContentCalendarStatusValue;
		readonly approvalState?: ContentCalendarApprovalStateValue;
		readonly actorId?: string | null;
		readonly note?: string | null;
	},
): Record<string, unknown> {
	return {
		calendarItemId: item.id,
		itemType: item.itemType,
		itemId: item.itemId,
		title: sourceTitle(source),
		plannedDate: item.plannedDate.toISOString(),
		targetPlatform: item.targetPlatform,
		contentSeriesId: item.contentSeriesId,
		angleType: item.angleType,
		status: item.status,
		approvalState: item.approvalState,
		planningOnly: true,
		updatedAt: new Date().toISOString(),
		...(input.note !== null && input.note !== undefined && { note: input.note }),
		...(input.actorId !== null && input.actorId !== undefined && { actorId: input.actorId }),
	};
}

async function updateCalendarSourceItemMetadata(
	source: SeriesSourceItem,
	contentCalendar: Record<string, unknown>,
	deps: CreatorReadDeps,
): Promise<CreatorResult<void>> {
	if (source.type === "content_idea") {
		const updated = await deps.creatorRepo.updateIdeaLifecycle(source.item.idea.id, {
			metadata: {
				...source.item.idea.metadata,
				contentCalendar,
			},
			lastActionAt: new Date(),
		});
		if (isErr(updated)) return updated;
		if (updated.value === null) return err(notFound("Content Idea not found."));
		const event = await deps.creatorRepo.createIdeaEvent({
			contentIdeaId: updated.value.idea.id,
			eventType: ContentIdeaEventType.Annotated,
			previousStatus: source.item.idea.status,
			newStatus: updated.value.idea.status,
			actorId: readStringMetadata(contentCalendar["actorId"]),
			note: readStringMetadata(contentCalendar["note"]) ?? "Placed on Content Calendar.",
			metadata: { contentCalendar },
		});
		if (isErr(event)) return event;
		if (updated.value.idea.status !== ContentIdeaStatus.Saved) return ok(undefined);
		const memory = await deps.creatorRepo.upsertContentMemoryItem(
			buildContentMemoryItem(updated.value),
		);
		if (isErr(memory)) return memory;
		return ok(undefined);
	}
	const updated = await deps.creatorRepo.updateDraftPlanning(source.item.draft.id, {
		metadata: {
			...source.item.draft.metadata,
			contentCalendar,
		},
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Content Draft not found."));
	const memory = await deps.creatorRepo.upsertContentMemoryItem(
		buildDraftMemoryItem(updated.value),
	);
	if (isErr(memory)) return memory;
	return ok(undefined);
}

async function findLatestDraftVersion(
	draftId: string,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentDraftVersion>> {
	const versions = await creatorRepo.findDraftVersionsByDraftId(draftId);
	if (isErr(versions)) return versions;
	const latest = versions.value[0];
	if (latest === undefined) {
		return err(invalidData("Content Draft has no persisted version to approve."));
	}
	return ok(latest);
}

async function findActivePublishSnapshot(
	draftId: string,
	targetPlatform: ContentDraftPlatformValue,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<PublishSnapshot | null>> {
	const existing = await creatorRepo.findPublishSnapshots(
		{ limit: 1, offset: 0 },
		{ contentDraftId: draftId, targetPlatform, status: "approved" },
	);
	if (isErr(existing)) return existing;
	return ok(existing.value.items[0] ?? null);
}

async function updateDraftPublishingApprovalMetadata(
	draft: ContentDraftWithGrounding,
	snapshot: PublishSnapshot,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentDraftWithGrounding>> {
	const updated = await creatorRepo.updateDraftPlanning(draft.draft.id, {
		metadata: {
			...draft.draft.metadata,
			publishingApproval: buildPublishingApprovalMetadata(snapshot),
		},
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Content Draft not found."));
	const memory = await creatorRepo.upsertContentMemoryItem(buildDraftMemoryItem(updated.value));
	if (isErr(memory)) return memory;
	return ok(updated.value);
}

async function updateDraftPublishingCancellationMetadata(
	draft: ContentDraftWithGrounding,
	snapshot: PublishSnapshot,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentDraftWithGrounding>> {
	const currentApproval = readRecordMetadata(draft.draft.metadata["publishingApproval"]);
	const latestSnapshotId = readStringMetadata(currentApproval["latestSnapshotId"]);
	const metadata =
		latestSnapshotId === snapshot.id
			? buildPublishingApprovalMetadata(snapshot)
			: {
					...currentApproval,
					cancelledSnapshotId: snapshot.id,
					cancelledAt: snapshot.cancelledAt?.toISOString() ?? null,
				};
	const updated = await creatorRepo.updateDraftPlanning(draft.draft.id, {
		metadata: {
			...draft.draft.metadata,
			publishingApproval: metadata,
		},
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Content Draft not found."));
	const memory = await creatorRepo.upsertContentMemoryItem(buildDraftMemoryItem(updated.value));
	if (isErr(memory)) return memory;
	return ok(updated.value);
}

async function updateCalendarPublishingApprovalMetadata(
	draft: ContentDraftWithGrounding,
	snapshot: PublishSnapshot,
	approvalState: ContentCalendarApprovalStateValue,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentCalendarItem | null>> {
	const calendar = readRecordMetadata(draft.draft.metadata["contentCalendar"]);
	const calendarItemId = readStringMetadata(calendar["calendarItemId"]);
	if (calendarItemId === null) return ok(null);
	const item = await creatorRepo.findContentCalendarItemById(calendarItemId);
	if (isErr(item)) return item;
	if (item.value === null) return ok(null);
	const updated = await creatorRepo.updateContentCalendarItem(item.value.id, {
		approvalState,
		metadata: {
			...item.value.metadata,
			publishSnapshot: buildPublishingApprovalMetadata(snapshot),
		},
	});
	if (isErr(updated)) return updated;
	return ok(updated.value);
}

function buildPublishingApprovalMetadata(snapshot: PublishSnapshot): Record<string, unknown> {
	return {
		latestSnapshotId: snapshot.id,
		targetPlatform: snapshot.targetPlatform,
		status: snapshot.status,
		sourceDraftVersion: snapshot.sourceDraftVersion,
		contentDraftVersionId: snapshot.contentDraftVersionId,
		approvedAt: snapshot.approvedAt.toISOString(),
		approvedBy: snapshot.approvedBy,
		...(snapshot.approvalNote !== null && { approvalNote: snapshot.approvalNote }),
		...(snapshot.cancelledAt !== null && {
			cancelledAt: snapshot.cancelledAt.toISOString(),
			cancelledBy: snapshot.cancelledBy,
			cancellationReason: snapshot.cancellationReason,
		}),
	};
}

async function resolvePublishSnapshotPlatformContext(
	input: ValidatePublishSnapshotForPlatformInput | PreviewPublishSnapshotForPlatformInput,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<ResolvedPublishSnapshotPlatformContext>> {
	const normalized = validatePublishSnapshotPlatformInput(input);
	if (isErr(normalized)) return normalized;
	const snapshot = await assertExternalPostingAllowed(
		{
			snapshotId: normalized.value.snapshotId,
			...(normalized.value.targetPlatform !== undefined && {
				targetPlatform: normalized.value.targetPlatform,
			}),
		},
		deps,
	);
	if (isErr(snapshot)) return snapshot;
	const platform = validateExternalPublishingPlatform(snapshot.value.targetPlatform);
	if (isErr(platform)) return platform;
	const adapter = findPublishingPlatformAdapter(platform.value, deps.publishingPlatformAdapters);
	if (isErr(adapter)) return adapter;
	const probe = await adapter.value.getConnectionStatus();
	if (isErr(probe)) return err(mapPublishingAdapterError(probe.error));
	const probePolicy = validatePublishingPlatformProbe(
		probe.value,
		platform.value,
		normalized.value.accountKey,
	);
	if (isErr(probePolicy)) return probePolicy;
	const account = await persistPublishingPlatformAccountProbe(probe.value, deps.creatorRepo);
	if (isErr(account)) return account;
	const validation = await adapter.value.validateSnapshot(snapshot.value, probe.value);
	if (isErr(validation)) return err(mapPublishingAdapterError(validation.error));
	return ok({
		snapshot: snapshot.value,
		adapter: adapter.value,
		probe: probe.value,
		account: account.value,
		validation: validation.value,
	});
}

function validatePublishSnapshotPlatformInput(
	input: ValidatePublishSnapshotForPlatformInput | PreviewPublishSnapshotForPlatformInput,
): CreatorResult<{
	readonly snapshotId: string;
	readonly targetPlatform?: ContentDraftPlatformValue;
	readonly accountKey?: string;
}> {
	const snapshotId = normalizeId(input.snapshotId, "snapshotId");
	if (isErr(snapshotId)) return snapshotId;
	const targetPlatform =
		input.targetPlatform === undefined
			? undefined
			: validateContentDraftPlatform(input.targetPlatform, "targetPlatform");
	if (targetPlatform !== undefined && isErr(targetPlatform)) return targetPlatform;
	const accountKey =
		input.accountKey === undefined
			? ok(null)
			: normalizeRequiredShortText(input.accountKey, "accountKey", 120);
	if (isErr(accountKey)) return accountKey;
	return ok({
		snapshotId: snapshotId.value,
		...(targetPlatform !== undefined && { targetPlatform: targetPlatform.value }),
		...(accountKey.value !== null && { accountKey: accountKey.value }),
	});
}

function validateSchedulePublishSnapshotInput(input: SchedulePublishSnapshotInput): CreatorResult<{
	readonly snapshotId: string;
	readonly scheduledFor: Date;
	readonly actorId: string | null;
	readonly accountKey: string | null;
	readonly now: Date;
}> {
	const snapshotId = normalizeId(input.snapshotId, "snapshotId");
	if (isErr(snapshotId)) return snapshotId;
	const scheduledFor = normalizeRequiredDate(input.scheduledFor, "scheduledFor");
	if (isErr(scheduledFor)) return scheduledFor;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	const accountKey =
		input.accountKey === undefined
			? ok(null)
			: normalizeRequiredShortText(input.accountKey, "accountKey", 120);
	if (isErr(accountKey)) return accountKey;
	const now = normalizeOptionalDate(input.now, "now");
	if (isErr(now)) return now;
	return ok({
		snapshotId: snapshotId.value,
		scheduledFor: scheduledFor.value,
		actorId: actorId.value,
		accountKey: accountKey.value,
		now: now.value ?? new Date(),
	});
}

function validateReschedulePublishingJobInput(input: ReschedulePublishingJobInput): CreatorResult<{
	readonly jobId: string;
	readonly scheduledFor: Date;
	readonly actorId: string | null;
	readonly note: string | null;
	readonly now: Date;
}> {
	const jobId = normalizeId(input.jobId, "jobId");
	if (isErr(jobId)) return jobId;
	const scheduledFor = normalizeRequiredDate(input.scheduledFor, "scheduledFor");
	if (isErr(scheduledFor)) return scheduledFor;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	const note = normalizeOptionalNote(input.note ?? undefined);
	if (isErr(note)) return note;
	const now = normalizeOptionalDate(input.now, "now");
	if (isErr(now)) return now;
	return ok({
		jobId: jobId.value,
		scheduledFor: scheduledFor.value,
		actorId: actorId.value,
		note: note.value,
		now: now.value ?? new Date(),
	});
}

function validateCancelPublishingJobInput(input: CancelPublishingJobInput): CreatorResult<{
	readonly jobId: string;
	readonly actorId: string | null;
	readonly reason: string;
	readonly now: Date;
}> {
	const jobId = normalizeId(input.jobId, "jobId");
	if (isErr(jobId)) return jobId;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	const reason = normalizeRequiredNote(input.reason, "Cancellation");
	if (isErr(reason)) return reason;
	const now = normalizeOptionalDate(input.now, "now");
	if (isErr(now)) return now;
	return ok({
		jobId: jobId.value,
		actorId: actorId.value,
		reason: reason.value,
		now: now.value ?? new Date(),
	});
}

function validateExecuteDuePublishingJobsInput(
	input: ExecuteDuePublishingJobsInput,
): CreatorResult<{
	readonly now: Date;
	readonly limit: number;
}> {
	const now = normalizeOptionalDate(input.now, "now");
	if (isErr(now)) return now;
	const limit = normalizeLimit(input.limit ?? 10, "limit", 100);
	if (isErr(limit)) return limit;
	return ok({ now: now.value ?? new Date(), limit: limit.value });
}

function validateImportPublishingMetricsInput(
	input: ImportPublishingMetricsInput,
): CreatorResult<NormalizedPublishingMetricsImportInput> {
	const now = normalizeOptionalDate(input.now, "now");
	if (isErr(now)) return now;
	const limit = normalizeLimit(input.limit ?? 25, "limit", 100);
	if (isErr(limit)) return limit;
	const publishingJobId = normalizeOptionalId(input.publishingJobId, "publishingJobId");
	if (isErr(publishingJobId)) return publishingJobId;
	const publishSnapshotId = normalizeOptionalId(input.publishSnapshotId, "publishSnapshotId");
	if (isErr(publishSnapshotId)) return publishSnapshotId;
	return ok({
		now: now.value ?? new Date(),
		limit: limit.value,
		force: input.force ?? false,
		...(publishingJobId.value !== null && { publishingJobId: publishingJobId.value }),
		...(publishSnapshotId.value !== null && { publishSnapshotId: publishSnapshotId.value }),
	});
}

function validateExternalPublishingPlatform(
	platform: ContentDraftPlatformValue,
): CreatorResult<ContentDraftPlatformValue> {
	const validated = validateContentDraftPlatform(platform, "platform");
	if (isErr(validated)) return validated;
	if (validated.value === ContentDraftPlatform.Internal) {
		return err(invalidData("Internal Content Drafts do not use connected publishing adapters."));
	}
	if (getDefaultPublishingCapabilities(validated.value) === null) {
		return err(invalidData(`No platform capability policy is defined for ${validated.value}.`));
	}
	return ok(validated.value);
}

function findPublishingPlatformAdapter(
	platform: ContentDraftPlatformValue,
	adapters: PublishingPlatformAdapterRegistry,
): CreatorResult<IPublishingPlatformAdapter> {
	const adapter = adapters[platform];
	if (adapter === undefined) {
		return err(invalidData(`No publishing adapter is configured for ${platform}.`));
	}
	const capabilities = adapter.getCapabilities();
	if (adapter.platform !== platform || capabilities.platform !== platform) {
		return err(invalidData(`Publishing adapter for ${platform} returned mismatched capabilities.`));
	}
	return ok(adapter);
}

function validatePublishingPlatformProbe(
	probe: PublishingPlatformAccountProbe,
	platform: ContentDraftPlatformValue,
	accountKey: string | undefined,
): CreatorResult<void> {
	if (probe.platform !== platform) {
		return err(
			invalidData(`Publishing account status came back for ${probe.platform}, not ${platform}.`),
		);
	}
	if (accountKey !== undefined && probe.accountKey !== accountKey) {
		return err(invalidData(`Publishing account ${accountKey} is not configured for ${platform}.`));
	}
	const isolation = validatePublishingCredentialIsolation({
		metadata: probe.metadata,
		missingCredentialKeys: probe.missingCredentialKeys,
	});
	if (!isolation.allowed) {
		return err(
			invalidData(
				isolation.reason ?? "Publishing credential metadata failed deployment-secret isolation.",
			),
		);
	}
	return ok(undefined);
}

async function persistPublishingPlatformAccountProbe(
	probe: PublishingPlatformAccountProbe,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<PublishingPlatformAccount>> {
	const validation = validatePublishingPlatformProbe(probe, probe.platform, probe.accountKey);
	if (isErr(validation)) return validation;
	return creatorRepo.upsertPublishingPlatformAccount({
		platform: probe.platform,
		accountKey: probe.accountKey,
		displayName: probe.displayName,
		externalAccountId: probe.externalAccountId,
		connectionStatus: probe.connectionStatus,
		canPost: probe.canPost,
		credentialSource: probe.credentialSource,
		missingCredentialKeys: probe.missingCredentialKeys,
		capabilities: serializePublishingPlatformCapabilities(probe.capabilities),
		lastCheckedAt: probe.lastCheckedAt,
		lastErrorKind: probe.lastErrorKind,
		lastErrorMessage: probe.lastErrorMessage,
		metadata: probe.metadata,
	});
}

function serializePublishingPlatformCapabilities(
	capabilities: PublishingPlatformCapabilities,
): Record<string, unknown> {
	return {
		platform: capabilities.platform,
		displayName: capabilities.displayName,
		maxTextLength: capabilities.maxTextLength,
		allowedMediaTypes: [...capabilities.allowedMediaTypes],
		maxImages: capabilities.maxImages,
		maxVideos: capabilities.maxVideos,
		maxArticles: capabilities.maxArticles,
		maxDocuments: capabilities.maxDocuments,
		supportsPreview: capabilities.supportsPreview,
		supportsScheduling: capabilities.supportsScheduling,
		requiresConnectedAccount: capabilities.requiresConnectedAccount,
		sourceUrls: [...capabilities.sourceUrls],
		notes: [...capabilities.notes],
	};
}

function getDefaultPublishingCapabilities(
	platform: ContentDraftPlatformValue,
): PublishingPlatformCapabilities | null {
	if (platform === ContentDraftPlatform.LinkedIn) {
		return DEFAULT_PUBLISHING_PLATFORM_CAPABILITIES[ContentDraftPlatform.LinkedIn];
	}
	if (platform === ContentDraftPlatform.X) {
		return DEFAULT_PUBLISHING_PLATFORM_CAPABILITIES[ContentDraftPlatform.X];
	}
	return null;
}

function mapPublishingAdapterError(error: PublishingPlatformAdapterError): DatabaseError {
	const status = error.statusCode === undefined ? "" : ` status ${error.statusCode}`;
	const retryable = error.retryable ? "retryable" : "non-retryable";
	return invalidData(`Publishing adapter ${error.kind}${status} (${retryable}): ${error.message}`);
}

function buildNewPublishingJob(
	snapshot: PublishSnapshot,
	scheduledFor: Date,
	jobId: string,
): NewPublishingJob {
	return {
		id: jobId,
		publishSnapshotId: snapshot.id,
		contentDraftId: snapshot.contentDraftId,
		targetPlatform: snapshot.targetPlatform,
		status: PublishingJobStatus.Scheduled,
		scheduledFor,
		nextAttemptAt: scheduledFor,
		maxAttempts: 3,
		idempotencyKey: buildPublishingJobIdempotencyKey({ snapshotId: snapshot.id, jobId }),
		metadata: {
			sourceDraftVersion: snapshot.sourceDraftVersion,
			contentDraftVersionId: snapshot.contentDraftVersionId,
		},
	};
}

async function executePublishingJob(
	job: PublishingJob,
	now: Date,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<PublishingJobExecutionResult>> {
	if (job.status === PublishingJobStatus.Posted) {
		return ok({ job, outcome: "duplicate_skipped", reason: "Publishing job already posted." });
	}
	if (job.status === PublishingJobStatus.Cancelled || job.status === PublishingJobStatus.Failed) {
		return ok({ job, outcome: "skipped", reason: `Publishing job is ${job.status}.` });
	}
	if (job.nextAttemptAt.getTime() > now.getTime()) {
		return ok({ job, outcome: "skipped", reason: "Publishing job is not due yet." });
	}
	const claimed = await deps.creatorRepo.claimPublishingJob(
		job.id,
		{
			status: PublishingJobStatus.Posting,
			claimedAt: now,
			attemptCount: job.attemptCount + 1,
			metadata: { lastClaimedAt: now.toISOString() },
		},
		[
			{
				eventType: PublishingJobEventType.Claimed,
				previousStatus: job.status,
				newStatus: PublishingJobStatus.Posting,
				metadata: { attempt: job.attemptCount + 1 },
			},
			{
				eventType: PublishingJobEventType.AttemptStarted,
				newStatus: PublishingJobStatus.Posting,
				metadata: { attempt: job.attemptCount + 1 },
			},
		],
		{
			statuses: [PublishingJobStatus.Scheduled, PublishingJobStatus.Retrying],
			dueBefore: now,
		},
	);
	if (isErr(claimed)) return claimed;
	if (claimed.value === null) {
		return ok({
			job,
			outcome: "duplicate_skipped",
			reason: "Publishing job was already claimed or is no longer due.",
		});
	}
	return postClaimedPublishingJob(claimed.value.job, now, deps);
}

async function postClaimedPublishingJob(
	job: PublishingJob,
	now: Date,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<PublishingJobExecutionResult>> {
	const context = await resolvePublishSnapshotPlatformContext(
		{ snapshotId: job.publishSnapshotId, targetPlatform: job.targetPlatform },
		deps,
	);
	if (isErr(context)) {
		return failPublishingJob(job, now, deps, {
			kind: PublishingAdapterErrorKind.validationFailed,
			message: context.error.message,
			retryable: false,
		});
	}
	if (!context.value.validation.valid) {
		return failPublishingJob(job, now, deps, {
			kind: PublishingAdapterErrorKind.validationFailed,
			message: formatPublishingValidationFailure(context.value.validation),
			retryable: false,
		});
	}
	const published = await context.value.adapter.publishSnapshot(
		context.value.snapshot,
		context.value.probe,
		job.idempotencyKey,
	);
	if (isErr(published)) return failPublishingJob(job, now, deps, published.error);
	const updated = await deps.creatorRepo.updatePublishingJob(
		job.id,
		{
			status: PublishingJobStatus.Posted,
			postedAt: published.value.postedAt,
			platformPostId: published.value.externalPostId,
			platformUrl: published.value.platformUrl,
			lastErrorKind: null,
			lastErrorMessage: null,
			metadata: { responseMetadata: published.value.responseMetadata },
		},
		[
			{
				eventType: PublishingJobEventType.Posted,
				previousStatus: job.status,
				newStatus: PublishingJobStatus.Posted,
				metadata: {
					externalPostId: published.value.externalPostId,
					platformUrl: published.value.platformUrl,
				},
			},
		],
	);
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Publishing job not found."));
	const calendar = await syncPublishingJobCalendarItem(
		updated.value.job,
		context.value.snapshot,
		deps,
	);
	if (isErr(calendar)) return calendar;
	return ok({
		job: updated.value.job,
		outcome: "posted",
		reason: "Publishing job posted successfully.",
	});
}

async function failPublishingJob(
	job: PublishingJob,
	now: Date,
	deps: CreatorReadDeps,
	error: Pick<PublishingPlatformAdapterError, "kind" | "message" | "retryable">,
): Promise<CreatorResult<PublishingJobExecutionResult>> {
	const retry = evaluatePublishingJobRetry({
		attemptCount: job.attemptCount,
		maxAttempts: job.maxAttempts,
		errorKind: error.kind,
		retryable: error.retryable,
		now,
	});
	const status = retry.shouldRetry ? PublishingJobStatus.Retrying : PublishingJobStatus.Failed;
	const updated = await deps.creatorRepo.updatePublishingJob(
		job.id,
		{
			status,
			nextAttemptAt: retry.nextAttemptAt ?? job.nextAttemptAt,
			lastErrorKind: error.kind,
			lastErrorMessage: error.message,
			metadata: { lastFailureAt: now.toISOString(), retryReason: retry.reason },
		},
		[
			{
				eventType: PublishingJobEventType.AttemptFailed,
				previousStatus: job.status,
				newStatus: status,
				errorKind: error.kind,
				errorMessage: error.message,
				metadata: { attempt: job.attemptCount },
			},
			{
				eventType: retry.shouldRetry
					? PublishingJobEventType.RetryScheduled
					: PublishingJobEventType.TerminalFailed,
				newStatus: status,
				errorKind: error.kind,
				errorMessage: error.message,
				metadata: {
					reason: retry.reason,
					...(retry.nextAttemptAt !== null && { nextAttemptAt: retry.nextAttemptAt.toISOString() }),
				},
			},
		],
	);
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Publishing job not found."));
	const snapshot = await deps.creatorRepo.findPublishSnapshotById(
		updated.value.job.publishSnapshotId,
	);
	if (isErr(snapshot)) return snapshot;
	if (snapshot.value !== null) {
		const calendar = await syncPublishingJobCalendarItem(updated.value.job, snapshot.value, deps);
		if (isErr(calendar)) return calendar;
	}
	return ok({
		job: updated.value.job,
		outcome: retry.shouldRetry ? "retry_scheduled" : "failed",
		reason: retry.reason,
	});
}

async function syncPublishingJobCalendarItem(
	job: PublishingJob,
	snapshot: PublishSnapshot,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentCalendarItem>> {
	const draft = await deps.creatorRepo.findDraftById(snapshot.contentDraftId);
	if (isErr(draft)) return draft;
	if (draft.value === null) return err(notFound("Content Draft not found."));
	return deps.creatorRepo.upsertContentCalendarItem({
		itemType: "content_draft",
		itemId: snapshot.contentDraftId,
		status: calendarStatusForPublishingJob(job),
		targetPlatform: snapshot.targetPlatform,
		plannedDate: job.scheduledFor,
		angleType: draft.value.draft.angleType,
		approvalState: ContentCalendarApprovalState.publishingApproved,
		note: job.lastErrorMessage,
		metadata: {
			publishing: {
				publishSnapshotId: snapshot.id,
				publishingJobId: job.id,
				status: job.status,
				nextAttemptAt: job.nextAttemptAt.toISOString(),
				attemptCount: job.attemptCount,
				platformPostId: job.platformPostId,
				platformUrl: job.platformUrl,
				lastErrorKind: job.lastErrorKind,
				lastErrorMessage: job.lastErrorMessage,
			},
		},
	});
}

function calendarStatusForPublishingJob(job: PublishingJob): ContentCalendarStatusValue {
	if (job.status === PublishingJobStatus.Posted) return ContentCalendarStatus.published;
	if (job.status === PublishingJobStatus.Cancelled) return ContentCalendarStatus.approved;
	if (job.status === PublishingJobStatus.Failed) return ContentCalendarStatus.approved;
	return ContentCalendarStatus.scheduled;
}

function summarizePublishingJobExecutions(
	scanned: number,
	results: readonly PublishingJobExecutionResult[],
): ExecuteDuePublishingJobsResult {
	return {
		scanned,
		posted: results.filter((result) => result.outcome === "posted").length,
		retryScheduled: results.filter((result) => result.outcome === "retry_scheduled").length,
		failed: results.filter((result) => result.outcome === "failed").length,
		skipped: results.filter(
			(result) => result.outcome === "skipped" || result.outcome === "duplicate_skipped",
		).length,
		results,
	};
}

async function findPublishingMetricImportCandidates(
	input: NormalizedPublishingMetricsImportInput,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<readonly PublishingJob[]>> {
	if (input.publishingJobId !== undefined) {
		const job = await creatorRepo.findPublishingJobById(input.publishingJobId);
		if (isErr(job)) return job;
		if (job.value === null) return err(notFound("Publishing job not found."));
		if (
			input.publishSnapshotId !== undefined &&
			job.value.publishSnapshotId !== input.publishSnapshotId
		) {
			return err(invalidData("Publishing job does not belong to the requested publish snapshot."));
		}
		return ok([job.value]);
	}
	const jobs = await creatorRepo.findPublishingJobs(
		{ limit: input.limit, offset: 0 },
		{
			status: PublishingJobStatus.Posted,
			...(input.publishSnapshotId !== undefined && {
				publishSnapshotId: input.publishSnapshotId,
			}),
		},
	);
	if (isErr(jobs)) return jobs;
	return ok(jobs.value.items);
}

async function importPublishingMetricsForJob(
	job: PublishingJob,
	input: NormalizedPublishingMetricsImportInput,
	deps: PublishingPlatformDeps,
): Promise<CreatorResult<PublishingMetricsImportResultItem>> {
	if (job.status !== PublishingJobStatus.Posted) {
		return ok({
			job,
			feedback: null,
			outcome: "skipped",
			reason: `Publishing job is ${job.status}; only posted jobs have platform metrics.`,
		});
	}
	if (job.platformPostId === null) {
		return ok({
			job,
			feedback: null,
			outcome: "skipped",
			reason: "Publishing job has no external platform post id.",
		});
	}
	const platformPostId = job.platformPostId;
	const metadata = readPublishingMetricsImportMetadata(job.metadata);
	if (!input.force && metadata.status === "imported") {
		return ok({
			job,
			feedback: null,
			outcome: "skipped",
			reason: "Publishing metrics were already imported for this job.",
		});
	}
	if (
		!input.force &&
		metadata.nextAttemptAt !== null &&
		metadata.nextAttemptAt.getTime() > input.now.getTime()
	) {
		return ok({
			job,
			feedback: null,
			outcome: "skipped",
			reason: "Publishing metrics retry is not due yet.",
		});
	}
	const attemptCount = metadata.attemptCount + 1;
	const started = await deps.creatorRepo.updatePublishingJob(
		job.id,
		{
			metadata: {
				metricsImport: buildPublishingMetricsImportMetadata(job.metadata, {
					status: "running",
					attemptCount,
					lastAttemptAt: input.now.toISOString(),
					nextAttemptAt: null,
					lastErrorKind: null,
					lastErrorMessage: null,
				}),
			},
		},
		[
			{
				eventType: PublishingJobEventType.MetricsImportStarted,
				newStatus: PublishingJobStatus.Posted,
				metadata: { attempt: attemptCount },
			},
		],
	);
	if (isErr(started)) return started;
	if (started.value === null) return err(notFound("Publishing job not found."));
	const currentJob = started.value.job;
	const context = await resolvePublishSnapshotPlatformContext(
		{ snapshotId: currentJob.publishSnapshotId, targetPlatform: currentJob.targetPlatform },
		deps,
	);
	if (isErr(context)) {
		return failPublishingMetricsImport(currentJob, input.now, attemptCount, deps, {
			kind: PublishingAdapterErrorKind.validationFailed,
			message: context.error.message,
			retryable: false,
		});
	}
	const metrics = await context.value.adapter.fetchPostMetrics(
		context.value.snapshot,
		context.value.probe,
		{
			externalPostId: platformPostId,
			platformUrl: currentJob.platformUrl,
		},
	);
	if (isErr(metrics)) {
		return failPublishingMetricsImport(currentJob, input.now, attemptCount, deps, metrics.error);
	}
	const feedback = await addPerformanceFeedback(
		{
			targetType: PerformanceFeedbackTargetType.publishSnapshot,
			targetId: context.value.snapshot.id,
			source: PerformanceFeedbackSource.platformImport,
			occurredAt: metrics.value.measuredAt,
			platform: context.value.snapshot.targetPlatform,
			impressions: metrics.value.impressions,
			engagements: metrics.value.engagements,
			saves: metrics.value.saves,
			comments: metrics.value.comments,
			replies: metrics.value.replies,
			clicks: metrics.value.clicks,
			platformUrl: metrics.value.platformUrl ?? currentJob.platformUrl,
			metadata: {
				publishingJobId: currentJob.id,
				publishSnapshotId: context.value.snapshot.id,
				platformPostId,
				targetPlatform: currentJob.targetPlatform,
				metricsImportAttempt: attemptCount,
				rawMetrics: metrics.value.rawMetrics,
			},
		},
		deps,
	);
	if (isErr(feedback)) return feedback;
	const updated = await deps.creatorRepo.updatePublishingJob(
		currentJob.id,
		{
			lastErrorKind: null,
			lastErrorMessage: null,
			metadata: {
				metricsImport: buildPublishingMetricsImportMetadata(currentJob.metadata, {
					status: "imported",
					attemptCount,
					importedAt: input.now.toISOString(),
					feedbackId: feedback.value.id,
					measuredAt: metrics.value.measuredAt.toISOString(),
					nextAttemptAt: null,
					lastErrorKind: null,
					lastErrorMessage: null,
					rawMetrics: metrics.value.rawMetrics,
				}),
			},
		},
		[
			{
				eventType: PublishingJobEventType.MetricsImported,
				newStatus: PublishingJobStatus.Posted,
				metadata: {
					attempt: attemptCount,
					feedbackId: feedback.value.id,
					measuredAt: metrics.value.measuredAt.toISOString(),
				},
			},
		],
	);
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Publishing job not found."));
	return ok({
		job: updated.value.job,
		feedback: feedback.value,
		outcome: "imported",
		reason: "Publishing metrics imported into Performance Feedback.",
	});
}

async function failPublishingMetricsImport(
	job: PublishingJob,
	now: Date,
	attemptCount: number,
	deps: CreatorReadDeps,
	error: Pick<PublishingPlatformAdapterError, "kind" | "message" | "retryable">,
): Promise<CreatorResult<PublishingMetricsImportResultItem>> {
	const retry = evaluatePublishingJobRetry({
		attemptCount,
		maxAttempts: job.maxAttempts,
		errorKind: error.kind,
		retryable: error.retryable,
		now,
	});
	const metricsStatus = retry.shouldRetry ? "retrying" : "failed";
	const updated = await deps.creatorRepo.updatePublishingJob(
		job.id,
		{
			lastErrorKind: error.kind,
			lastErrorMessage: error.message,
			metadata: {
				metricsImport: buildPublishingMetricsImportMetadata(job.metadata, {
					status: metricsStatus,
					attemptCount,
					lastAttemptAt: now.toISOString(),
					lastErrorKind: error.kind,
					lastErrorMessage: error.message,
					nextAttemptAt: retry.nextAttemptAt?.toISOString() ?? null,
				}),
			},
		},
		[
			{
				eventType: PublishingJobEventType.MetricsImportFailed,
				newStatus: PublishingJobStatus.Posted,
				errorKind: error.kind,
				errorMessage: error.message,
				metadata: { attempt: attemptCount },
			},
			{
				eventType: retry.shouldRetry
					? PublishingJobEventType.MetricsRetryScheduled
					: PublishingJobEventType.MetricsTerminalFailed,
				newStatus: PublishingJobStatus.Posted,
				errorKind: error.kind,
				errorMessage: error.message,
				metadata: {
					attempt: attemptCount,
					reason: retry.reason,
					...(retry.nextAttemptAt !== null && { nextAttemptAt: retry.nextAttemptAt.toISOString() }),
				},
			},
		],
	);
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Publishing job not found."));
	return ok({
		job: updated.value.job,
		feedback: null,
		outcome: retry.shouldRetry ? "retry_scheduled" : "failed",
		reason: retry.reason,
	});
}

function summarizePublishingMetricImports(
	scanned: number,
	results: readonly PublishingMetricsImportResultItem[],
): ImportPublishingMetricsResult {
	return {
		scanned,
		imported: results.filter((result) => result.outcome === "imported").length,
		retryScheduled: results.filter((result) => result.outcome === "retry_scheduled").length,
		failed: results.filter((result) => result.outcome === "failed").length,
		skipped: results.filter((result) => result.outcome === "skipped").length,
		results,
	};
}

function readPublishingMetricsImportMetadata(
	metadata: Record<string, unknown>,
): PublishingMetricsImportMetadata {
	const metricsImport = readRecordMetadata(metadata["metricsImport"]);
	const nextAttemptAt = readDateMetadata(metricsImport["nextAttemptAt"]);
	return {
		status: readStringMetadata(metricsImport["status"]),
		attemptCount: readIntegerMetadata(metricsImport["attemptCount"]),
		nextAttemptAt,
		feedbackId: readStringMetadata(metricsImport["feedbackId"]),
	};
}

function buildPublishingMetricsImportMetadata(
	metadata: Record<string, unknown>,
	update: Record<string, unknown>,
): Record<string, unknown> {
	return {
		...readRecordMetadata(metadata["metricsImport"]),
		...update,
	};
}

function formatPublishingValidationFailure(validation: PublishSnapshotPlatformValidation): string {
	const issue = validation.issues.find((item) => item.severity === "error");
	return issue === undefined ? "Publishing validation failed." : `${issue.message} ${issue.action}`;
}

function buildCalendarReuseSummary(
	plans: readonly ContentCalendarItemPlan[],
): ContentCalendarReuseSummary {
	const claimUsage = aggregateCalendarUsage(plans, (plan) => plan.sourceClaimIds);
	const evidenceUsage = aggregateCalendarUsage(plans, (plan) => plan.sourceEvidenceIds);
	return {
		claimUsage,
		evidenceUsage,
		repeatedClaimIds: claimUsage.filter((item) => item.count > 1).map((item) => item.id),
		repeatedEvidenceIds: evidenceUsage.filter((item) => item.count > 1).map((item) => item.id),
		gaps: buildCalendarReuseGaps(plans),
	};
}

function aggregateCalendarUsage(
	plans: readonly ContentCalendarItemPlan[],
	readIds: (plan: ContentCalendarItemPlan) => readonly string[],
): readonly ContentCalendarReuseUsage[] {
	const byId = new Map<string, string[]>();
	for (const plan of plans) {
		for (const id of readIds(plan)) {
			byId.set(id, [...(byId.get(id) ?? []), plan.item.id]);
		}
	}
	return [...byId.entries()]
		.map(([id, calendarItemIds]) => ({
			id,
			count: calendarItemIds.length,
			calendarItemIds,
		}))
		.sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
}

function buildCalendarReuseGaps(plans: readonly ContentCalendarItemPlan[]): readonly string[] {
	const gaps: string[] = [];
	if (plans.length === 0) gaps.push("No Content Calendar items in this period.");
	if (plans.some((plan) => plan.sourceClaimIds.length === 0)) {
		gaps.push("One or more calendar items have no Claim grounding.");
	}
	if (plans.some((plan) => plan.sourceEvidenceIds.length === 0)) {
		gaps.push("One or more calendar items have no Evidence grounding.");
	}
	return uniqueStrings(gaps);
}

async function buildCalendarSuggestedSlots(
	plans: readonly ContentCalendarItemPlan[],
	creatorRepo: ICreatorRepository,
	filters?: ContentCalendarFilters,
): Promise<CreatorResult<readonly ContentCalendarSuggestedSlot[]>> {
	const seriesSuggestions = await buildSeriesContinuitySuggestions(plans, creatorRepo);
	if (isErr(seriesSuggestions)) return seriesSuggestions;
	const topicSuggestions = await buildTopicFreshnessSuggestions(plans, creatorRepo, filters);
	if (isErr(topicSuggestions)) return topicSuggestions;
	return ok([...seriesSuggestions.value, ...topicSuggestions.value].slice(0, 8));
}

async function buildSeriesContinuitySuggestions(
	plans: readonly ContentCalendarItemPlan[],
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<readonly ContentCalendarSuggestedSlot[]>> {
	const suggestions: ContentCalendarSuggestedSlot[] = [];
	const plannedSources = new Set(plans.map((plan) => `${plan.item.itemType}:${plan.item.itemId}`));
	for (const seriesId of uniqueStrings(plans.map((plan) => plan.item.contentSeriesId ?? ""))) {
		const series = await creatorRepo.findContentSeriesById(seriesId);
		if (isErr(series)) return series;
		if (series.value === null) continue;
		const plannedInSeries = plans.filter((plan) => plan.item.contentSeriesId === seriesId);
		const latestDate = latestCalendarDate(plannedInSeries);
		const nextSeriesItem = [...series.value.items]
			.sort((a, b) => a.position - b.position)
			.find((item) => !plannedSources.has(`${item.itemType}:${item.itemId}`));
		if (nextSeriesItem === undefined || latestDate === null) continue;
		suggestions.push({
			itemType: nextSeriesItem.itemType,
			itemId: nextSeriesItem.itemId,
			suggestedDate: addDays(latestDate, 3),
			targetPlatform: platformFromSeriesMix(
				series.value.series.platformMix,
				nextSeriesItem.position,
			),
			contentSeriesId: seriesId,
			reason: `Continue "${series.value.series.title}" after the latest planned item.`,
			confidence: 0.82,
		});
	}
	return ok(suggestions);
}

async function buildTopicFreshnessSuggestions(
	plans: readonly ContentCalendarItemPlan[],
	creatorRepo: ICreatorRepository,
	filters?: ContentCalendarFilters,
): Promise<CreatorResult<readonly ContentCalendarSuggestedSlot[]>> {
	if (filters?.topicId === undefined) return ok([]);
	const ideas = await creatorRepo.findIdeas(
		{ limit: 20, offset: 0 },
		{ status: ContentIdeaStatus.Saved, topicId: filters.topicId },
	);
	if (isErr(ideas)) return ideas;
	const plannedSources = new Set(plans.map((plan) => `${plan.item.itemType}:${plan.item.itemId}`));
	const baseDate = latestCalendarDate(plans) ?? filters.plannedFrom ?? new Date();
	return ok(
		ideas.value.items
			.filter((idea) => !plannedSources.has(`content_idea:${idea.idea.id}`))
			.slice(0, 3)
			.map((idea, index) => ({
				itemType: "content_idea" as const,
				itemId: idea.idea.id,
				suggestedDate: addDays(baseDate, 2 + index * 2),
				targetPlatform: platformForFormat(idea.idea.targetFormat),
				contentSeriesId: sourceSeriesId({ type: "content_idea", item: idea }),
				reason: "Selected Topic has saved, source-grounded Ideas not placed in this period.",
				confidence: 0.68,
			})),
	);
}

async function findCalendarSeriesTitle(
	seriesId: string | null,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<string | null>> {
	if (seriesId === null) return ok(null);
	const series = await creatorRepo.findContentSeriesById(seriesId);
	if (isErr(series)) return series;
	return ok(series.value?.series.title ?? null);
}

function latestCalendarDate(plans: readonly ContentCalendarItemPlan[]): Date | null {
	if (plans.length === 0) return null;
	return plans.reduce<Date | null>((latest, plan) => {
		if (latest === null || plan.item.plannedDate > latest) return plan.item.plannedDate;
		return latest;
	}, null);
}

function addDays(date: Date, days: number): Date {
	return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function sourceTitle(source: SeriesSourceItem): string {
	return source.type === "content_idea" ? source.item.idea.title : source.item.draft.title;
}

function sourceStatus(source: SeriesSourceItem): string {
	return source.type === "content_idea" ? source.item.idea.status : source.item.draft.status;
}

function sourceTargetFormat(source: SeriesSourceItem): ContentIdeaFormatValue {
	return source.type === "content_idea"
		? source.item.idea.targetFormat
		: source.item.draft.targetFormat;
}

function sourceTargetPlatform(source: SeriesSourceItem): ContentDraftPlatformValue {
	return source.type === "content_draft"
		? source.item.draft.targetPlatform
		: platformForFormat(source.item.idea.targetFormat);
}

function sourceAngleType(source: SeriesSourceItem): ContentAngleType {
	return source.type === "content_idea" ? source.item.idea.angleType : source.item.draft.angleType;
}

function sourceClaimIds(source: SeriesSourceItem): readonly string[] {
	return source.type === "content_idea"
		? findGroundingIds(source.item, ContentIdeaGroundingType.Claim)
		: draftGroundingIds(source.item, ContentDraftGroundingType.Claim);
}

function sourceEvidenceIds(source: SeriesSourceItem): readonly string[] {
	return source.type === "content_idea"
		? findGroundingIds(source.item, ContentIdeaGroundingType.Evidence)
		: draftGroundingIds(source.item, ContentDraftGroundingType.Evidence);
}

function sourceTopicIds(source: SeriesSourceItem): readonly string[] {
	return source.type === "content_idea"
		? findGroundingIds(source.item, ContentIdeaGroundingType.Topic)
		: draftGroundingIds(source.item, ContentDraftGroundingType.Topic);
}

function sourceSeriesId(source: SeriesSourceItem): string | null {
	const metadata =
		source.type === "content_idea" ? source.item.idea.metadata : source.item.draft.metadata;
	return readStringMetadata(readRecordMetadata(metadata["contentSeries"])["seriesId"]);
}

function resolveCalendarStatus(
	requested: ContentCalendarStatusValue,
	source: SeriesSourceItem,
): ContentCalendarStatusValue {
	if (requested !== ContentCalendarStatus.selected) return requested;
	if (source.type === "content_idea") return ContentCalendarStatus.selected;
	if (source.item.draft.status === ContentDraftStatus.Approved)
		return ContentCalendarStatus.approved;
	if (source.item.draft.status === ContentDraftStatus.ReadyForReview) {
		return ContentCalendarStatus.readyForReview;
	}
	if (source.item.draft.status === ContentDraftStatus.Archived)
		return ContentCalendarStatus.archived;
	return ContentCalendarStatus.drafting;
}

function resolveCalendarApprovalState(
	requested: ContentCalendarApprovalStateValue,
	source: SeriesSourceItem,
): ContentCalendarApprovalStateValue {
	if (requested !== ContentCalendarApprovalState.notReviewed) return requested;
	if (source.type === "content_idea") {
		return source.item.idea.reviewRequired
			? ContentCalendarApprovalState.needsReview
			: ContentCalendarApprovalState.notReviewed;
	}
	if (source.item.draft.status === ContentDraftStatus.Approved) {
		return ContentCalendarApprovalState.internallyApproved;
	}
	return source.item.draft.reviewRequired
		? ContentCalendarApprovalState.needsReview
		: ContentCalendarApprovalState.notReviewed;
}

function platformFromSeriesMix(
	platformMix: readonly string[],
	position: number,
): ContentDraftPlatformValue {
	const selected = platformMix[(position - 1) % Math.max(platformMix.length, 1)];
	return platformForLooseFormat(selected);
}

function platformForLooseFormat(value: string | undefined): ContentDraftPlatformValue {
	if (value === ContentIdeaFormat.LinkedInPost || value === ContentDraftPlatform.LinkedIn) {
		return ContentDraftPlatform.LinkedIn;
	}
	if (
		value === ContentIdeaFormat.XPost ||
		value === ContentIdeaFormat.XThread ||
		value === ContentDraftPlatform.X
	) {
		return ContentDraftPlatform.X;
	}
	return ContentDraftPlatform.Internal;
}

function buildContentMemoryItem(idea: ContentIdeaWithGrounding): NewContentMemoryItem {
	const contentSeries = readRecordMetadata(idea.idea.metadata["contentSeries"]);
	const contentCalendar = readRecordMetadata(idea.idea.metadata["contentCalendar"]);
	return {
		sourceType: ContentMemorySourceType.ContentIdea,
		sourceId: idea.idea.id,
		title: idea.idea.title,
		summary: idea.idea.thesis,
		targetFormat: idea.idea.targetFormat,
		audience: idea.idea.audience,
		angleType: idea.idea.angleType,
		topicIds: findGroundingIds(idea, ContentIdeaGroundingType.Topic),
		claimIds: findGroundingIds(idea, ContentIdeaGroundingType.Claim),
		evidenceIds: findGroundingIds(idea, ContentIdeaGroundingType.Evidence),
		status: idea.idea.status,
		metadata: {
			angle: {
				type: idea.idea.angleType,
				rationale: idea.idea.rationale,
			},
			rationale: idea.idea.rationale,
			groundingSummary: idea.idea.groundingSummary,
			planningStatus: idea.idea.status,
			publicationStatus: "not_published",
			sourceStrength: idea.idea.sourceStrength,
			sourceStrengthBucket: idea.idea.sourceStrengthBucket,
			rankScore: idea.idea.rankScore,
			reviewRequired: idea.idea.reviewRequired,
			...(Object.keys(contentSeries).length > 0 && { contentSeries }),
			...(Object.keys(contentCalendar).length > 0 && { contentCalendar }),
			...readRecordMetadata(idea.idea.metadata["contentMemory"]),
		},
	};
}

async function loadContentMemoryReuseCandidates(
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<readonly ContentMemoryReuseCandidate[]>> {
	const result = await creatorRepo.findContentMemoryItems({ limit: 200, offset: 0 });
	if (isErr(result)) return result;
	return ok(result.value.items.map(toContentMemoryReuseCandidate));
}

async function findContentMemoryById(
	memoryId: string,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentMemoryItem>> {
	const result = await creatorRepo.findContentMemoryItems({ limit: 200, offset: 0 });
	if (isErr(result)) return result;
	const memory = result.value.items.find((item) => item.id === memoryId);
	if (memory === undefined) return err(notFound("Content Memory item not found."));
	return ok(memory);
}

function toContentMemoryReuseCandidate(item: ContentMemoryItem): ContentMemoryReuseCandidate {
	const contentSeries = readRecordMetadata(item.metadata["contentSeries"]);
	return {
		memoryId: item.id,
		sourceType: item.sourceType,
		sourceId: item.sourceId,
		title: item.title,
		summary: item.summary,
		targetFormat: item.targetFormat,
		audience: item.audience,
		angleType: item.angleType,
		topicIds: item.topicIds,
		claimIds: item.claimIds,
		evidenceIds: item.evidenceIds,
		seriesId: readStringMetadata(contentSeries["seriesId"]),
		status: item.status,
	};
}

function buildIdeaReuseSubject(input: {
	readonly sourceId: string | null;
	readonly title: string;
	readonly thesis: string;
	readonly targetFormat: ContentIdeaFormatValue;
	readonly audience: ContentAudienceValue;
	readonly angleType: ContentAngleType;
	readonly groundings:
		| readonly NewContentIdeaWithGrounding["groundings"][number][]
		| readonly ContentIdeaWithGrounding["groundings"][number][];
	readonly metadata: Record<string, unknown>;
}): ContentMemoryReuseSubject {
	return {
		sourceType: ContentMemorySourceType.ContentIdea,
		sourceId: input.sourceId,
		title: input.title,
		summary: input.thesis,
		targetFormat: input.targetFormat,
		audience: input.audience,
		angleType: input.angleType,
		topicIds: reuseGroundingIds(input.groundings, ContentIdeaGroundingType.Topic),
		claimIds: reuseGroundingIds(input.groundings, ContentIdeaGroundingType.Claim),
		evidenceIds: reuseGroundingIds(input.groundings, ContentIdeaGroundingType.Evidence),
		...readContinuationSubjectFields(input.metadata),
	};
}

function validateDraftGroundingPolicy(
	idea: ContentIdeaWithGrounding,
	context: DraftGroundingContext,
): CreatorResult<{
	readonly status: ContentDraftStatusValue;
	readonly reviewRequired: boolean;
	readonly reason: string | null;
	readonly warnings: readonly string[];
}> {
	const policy = evaluateContentDraftGroundingPolicy({
		sourceStrength: idea.idea.sourceStrength,
		claimCount: context.claims.length,
		evidenceCount: context.evidence.length,
		exampleCount: context.examples.length,
		ideaReviewRequired: idea.idea.reviewRequired,
		ideaReviewReason: idea.idea.reviewReason,
	});
	if (!policy.allowed) return err(invalidData(policy.reason ?? "Draft grounding is too weak."));
	return ok({
		status: policy.status,
		reviewRequired: policy.reviewRequired,
		reason: policy.reason,
		warnings: policy.warnings,
	});
}

async function findSavedContentIdea(
	ideaId: string,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentIdeaWithGrounding>> {
	const ideaResult = await creatorRepo.findIdeaById(ideaId);
	if (isErr(ideaResult)) return ideaResult;
	if (ideaResult.value === null) return err(notFound("Content Idea not found."));
	if (ideaResult.value.idea.status !== ContentIdeaStatus.Saved) {
		return err(invalidData("Content Draft generation requires a saved Content Idea."));
	}
	return ok(ideaResult.value);
}

async function buildDraftGroundingContext(
	idea: ContentIdeaWithGrounding,
	synthesisRepo: ISynthesisRepository,
): Promise<CreatorResult<DraftGroundingContext>> {
	const topicPageId = findGroundingId(idea, ContentIdeaGroundingType.TopicPage);
	if (topicPageId === null) {
		return err(invalidData("Content Idea cannot generate drafts without Topic Page grounding."));
	}
	const pageResult = await synthesisRepo.findTopicPageById(topicPageId);
	if (isErr(pageResult)) return pageResult;
	if (pageResult.value === null) return err(notFound("Source Topic Page not found."));

	const claimIds = new Set(findGroundingIds(idea, ContentIdeaGroundingType.Claim));
	const evidenceIds = new Set(findGroundingIds(idea, ContentIdeaGroundingType.Evidence));
	const exampleIds = new Set(findGroundingIds(idea, ContentIdeaGroundingType.Example));
	const openQuestionIds = new Set(findGroundingIds(idea, ContentIdeaGroundingType.OpenQuestion));
	const tensionIds = new Set(findGroundingIds(idea, ContentIdeaGroundingType.Tension));
	const claims = selectDraftClaims(pageResult.value, claimIds, evidenceIds);
	const evidence = selectDraftEvidence(pageResult.value, claims, evidenceIds);
	const examples = pageResult.value.insights.filter(
		(item) => item.insight.insightType === "example" && exampleIds.has(item.insight.id),
	);
	const openQuestions = pageResult.value.insights.filter(
		(item) => item.insight.insightType === "open_question" && openQuestionIds.has(item.insight.id),
	);
	const tensions = pageResult.value.insights.filter(
		(item) => item.insight.insightType === "tension" && tensionIds.has(item.insight.id),
	);

	return ok({
		idea,
		topicPage: pageResult.value,
		claims,
		evidence,
		examples,
		openQuestions,
		tensions,
	});
}

function selectDraftClaims(
	page: TopicPageWithContent,
	claimIds: ReadonlySet<string>,
	evidenceIds: ReadonlySet<string>,
): readonly TopicPageClaimItem[] {
	return page.claims.filter((item) => {
		if (claimIds.has(item.claim.id)) return true;
		if (evidenceIds.size === 0) return false;
		return item.evidence.some((evidence) => evidenceIds.has(evidence.id));
	});
}

function selectDraftEvidence(
	page: TopicPageWithContent,
	claims: readonly TopicPageClaimItem[],
	evidenceIds: ReadonlySet<string>,
): readonly TopicPageEvidenceItem[] {
	const candidates = [
		...claims.flatMap((item) => item.evidence),
		...page.insights.flatMap((item) => item.evidence),
	];
	const selected =
		evidenceIds.size === 0
			? candidates.filter((evidence) =>
					claims.some((item) =>
						item.evidence.some((claimEvidence) => claimEvidence.id === evidence.id),
					),
				)
			: candidates.filter((evidence) => evidenceIds.has(evidence.id));
	return uniqueById(selected);
}

async function callDraftGenerationModel(
	context: DraftGroundingContext,
	options: DraftGenerationOptions,
	promptVersion: string,
	groundingWarnings: readonly string[],
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<DraftGenerationModelResult>> {
	const messages = buildDraftGenerationMessages(context, options, promptVersion, groundingWarnings);
	const startedAt = Date.now();
	const model = await resolveAiModelForTask("content_draft_generation", deps);
	const result = await deps.llmClient.generateJSON<unknown>(messages, {
		model,
		temperature: 0.38,
		maxTokens:
			options.targetFormat === ContentIdeaFormat.XPost
				? 1800
				: options.targetFormat === ContentIdeaFormat.LinkedInPost
					? 2400
					: 4200,
		schema: draftGenerationJsonSchema,
	});
	const latencyMs = Date.now() - startedAt;
	if (isErr(result)) {
		return err(invalidData(`Content Draft generation failed: ${formatPortError(result.error)}.`));
	}

	await createAiUsageTracker(deps.aiUsageRepo).record(
		{
			modelId: result.value.model,
			inputTokens: result.value.usage.promptTokens,
			outputTokens: result.value.usage.completionTokens,
			totalTokens: result.value.usage.totalTokens,
			latencyMs,
		},
		{ operation: "draft_generation" },
	);

	const parsed = contentDraftResponseSchema.safeParse(result.value.data);
	if (!parsed.success) {
		return err(
			invalidData(`Content Draft generation returned invalid JSON: ${parsed.error.message}.`),
		);
	}
	return ok({ candidate: parsed.data.draft, modelId: result.value.model });
}

interface DraftGenerationOptions {
	readonly targetFormat: (typeof contentDraftFormatValues)[number];
	readonly targetPlatform: ContentDraftPlatformValue;
	readonly audience: ContentAudienceValue;
	readonly tone: ContentToneValue;
	readonly angleType: ContentAngleType;
	readonly targetLength: string;
}

function buildDraftGenerationMessages(
	context: DraftGroundingContext,
	options: DraftGenerationOptions,
	promptVersion: string,
	groundingWarnings: readonly string[],
) {
	return [
		{
			role: "system" as const,
			content:
				"You create grounded Content Drafts and structured outlines from synthesized knowledge. Use only provided source material for source-backed claims. Separate source-backed claims from speculative commentary. Preserve the requested angle, audience, tone, and target format. Return compact JSON only.",
		},
		{
			role: "user" as const,
			content: JSON.stringify({
				task: "Generate a grounded Content Draft structure from a saved Content Idea.",
				promptVersion,
				targetFormat: options.targetFormat,
				targetPlatform: options.targetPlatform,
				audience: options.audience,
				tone: options.tone,
				angleType: options.angleType,
				targetLength: options.targetLength,
				platformContract: getPlatformContract(options.targetFormat),
				groundingWarnings,
				requirements: [
					"Use source-backed claims only when supported by the provided Claim or Evidence IDs.",
					"Put interpretation, advice, or extrapolation in speculativeCommentary.",
					"Return a body that already fits the target format contract.",
					"Do not quote private or sensitive source material.",
					"Include warnings when grounding is weak, partial, missing Examples, or a section is speculative.",
				],
				source: serializeDraftContext(context),
			}),
		},
	];
}

function serializeDraftContext(context: DraftGroundingContext): Record<string, unknown> {
	return {
		contentIdea: {
			id: context.idea.idea.id,
			title: context.idea.idea.title,
			thesis: context.idea.idea.thesis,
			rationale: context.idea.idea.rationale,
			groundingSummary: context.idea.idea.groundingSummary,
			reviewRequired: context.idea.idea.reviewRequired,
			reviewReason: context.idea.idea.reviewReason,
		},
		topicPage: {
			id: context.topicPage.page.id,
			title: context.topicPage.page.title,
			summary: context.topicPage.page.summary,
		},
		claims: context.claims.map((item) => ({
			id: item.claim.id,
			statement: item.claim.statement,
			trustState: item.claim.trustState,
			confidence: item.claim.confidence,
			evidenceIds: item.evidence.map((evidence) => evidence.id),
		})),
		evidence: context.evidence.map((evidence) => ({
			id: evidence.id,
			excerpt: evidence.excerpt,
			location: evidence.location,
			confidence: evidence.confidence,
		})),
		examples: context.examples.map((item) => ({
			id: item.insight.id,
			text: item.insight.text,
			confidence: item.insight.confidence,
			evidenceIds: item.evidence.map((evidence) => evidence.id),
		})),
		openQuestions: context.openQuestions.map((item) => ({
			id: item.insight.id,
			text: item.insight.text,
			status: item.insight.openQuestionStatus,
			confidence: item.insight.confidence,
			evidenceIds: item.evidence.map((evidence) => evidence.id),
		})),
		tensions: context.tensions.map((item) => ({
			id: item.insight.id,
			text: item.insight.text,
			kind: item.insight.tensionKind,
			frameA: item.insight.frameA,
			frameB: item.insight.frameB,
			confidence: item.insight.confidence,
			evidenceIds: item.evidence.map((evidence) => evidence.id),
		})),
	};
}

function getPlatformContract(
	format: (typeof contentDraftFormatValues)[number],
): Record<string, unknown> {
	if (format === ContentIdeaFormat.LinkedInPost) {
		return {
			shape: "single LinkedIn post",
			constraints: ["Hook first", "Short paragraphs", "Readable without external context"],
		};
	}
	if (format === ContentIdeaFormat.XPost) {
		return {
			shape: "single X/Twitter post",
			constraints: ["One post", "280 characters or less", "No thread numbering"],
		};
	}
	if (format === ContentIdeaFormat.XThread) {
		return {
			shape: "X/Twitter thread",
			constraints: [
				"4 to 8 posts",
				"Each post should fit within 280 characters",
				"Separate posts with blank lines",
			],
		};
	}
	if (format === ContentIdeaFormat.LongFormArticleOutline) {
		return {
			shape: "long-form article outline or draft",
			constraints: [
				"Clear thesis",
				"Sectioned outline",
				"Source-backed sections before speculative sections",
			],
		};
	}
	if (format === ContentIdeaFormat.InternalTrainingOutline) {
		return {
			shape: "internal training outline",
			constraints: [
				"Learning objectives",
				"Modules",
				"Exercises or discussion prompts",
				"Takeaways",
			],
		};
	}
	if (format === ContentIdeaFormat.ConferenceTalkOutline) {
		return {
			shape: "conference talk outline",
			constraints: ["Audience promise", "Narrative arc", "Main sections", "Actionable takeaways"],
		};
	}
	if (format === ContentIdeaFormat.PresentationNarrative) {
		return {
			shape: "presentation narrative",
			constraints: [
				"Story arc",
				"Speaker flow",
				"Evidence-backed beats",
				"No deck file instructions",
			],
		};
	}
	return {
		shape: "slide-by-slide presentation outline",
		constraints: ["Numbered slides", "Slide purpose", "Bullets", "Speaker note or grounding note"],
	};
}

function buildPersistableDraft(input: {
	readonly context: DraftGroundingContext;
	readonly candidate: ContentDraftCandidate;
	readonly options: DraftGenerationOptions;
	readonly policy: {
		readonly status: ContentDraftStatusValue;
		readonly reviewRequired: boolean;
		readonly reason: string | null;
		readonly warnings: readonly string[];
	};
	readonly modelId: string;
	readonly promptVersion: string;
	readonly generationBatchId: string;
	readonly actorId?: string;
	readonly regeneratedFromDraftId?: string;
}): NewContentDraftWithGrounding {
	const warnings = uniqueStrings([
		...input.policy.warnings,
		...input.candidate.warnings,
		...buildSectionGroundingWarnings(input.candidate.sections),
	]);
	const reviewRequired = input.policy.reviewRequired || warnings.length > 0;
	const status =
		reviewRequired && input.policy.status === ContentDraftStatus.Draft
			? ContentDraftStatus.NeedsReview
			: input.policy.status;
	const contentSeries = readRecordMetadata(input.context.idea.idea.metadata["contentSeries"]);
	return {
		draft: {
			contentIdeaId: input.context.idea.idea.id,
			title: normalizeContentIdeaTitle(input.candidate.title),
			body: input.candidate.body.trim(),
			status,
			targetFormat: input.options.targetFormat,
			targetPlatform: input.options.targetPlatform,
			audience: input.options.audience,
			tone: input.options.tone,
			angleType: input.options.angleType,
			angleSummary: input.candidate.angleSummary.trim(),
			targetLength: input.options.targetLength,
			sourceBackedClaims: input.candidate.sourceBackedClaims,
			speculativeCommentary: input.candidate.speculativeCommentary,
			groundingSummary: buildDraftGroundingSummary(input.context),
			reviewRequired,
			reviewReason: reviewRequired ? (input.policy.reason ?? warnings[0] ?? null) : null,
			warnings,
			modelId: input.modelId,
			promptVersion: input.promptVersion,
			generationBatchId: input.generationBatchId,
			metadata: {
				sourceContentIdeaTitle: input.context.idea.idea.title,
				sourceContentIdeaGenerationBatchId: input.context.idea.idea.generationBatchId,
				draftSections: input.candidate.sections,
				sourceGroundingCounts: {
					claims: input.context.claims.length,
					evidence: input.context.evidence.length,
					examples: input.context.examples.length,
					openQuestions: input.context.openQuestions.length,
					tensions: input.context.tensions.length,
				},
				...(input.actorId !== undefined && { actorId: input.actorId }),
				...(input.regeneratedFromDraftId !== undefined && {
					regeneratedFromDraftId: input.regeneratedFromDraftId,
				}),
				...(Object.keys(contentSeries).length > 0 && { contentSeries }),
			},
		},
		groundings: buildDraftGroundings(input.context),
	};
}

function buildSectionGroundingWarnings(
	sections: readonly ContentDraftCandidate["sections"][number][],
): readonly string[] {
	return sections
		.filter((section) => !section.sourceBacked)
		.map((section) => `Section "${section.label}" lacks enough source grounding.`);
}

function buildDraftGroundings(
	context: DraftGroundingContext,
): readonly NewContentDraftWithGrounding["groundings"][number][] {
	const groundings = new Map<string, NewContentDraftWithGrounding["groundings"][number]>();
	addDraftGrounding(
		groundings,
		ContentDraftGroundingType.Topic,
		context.topicPage.topic.id,
		"topic",
		1,
	);
	addDraftGrounding(
		groundings,
		ContentDraftGroundingType.TopicPage,
		context.topicPage.page.id,
		"topic_page",
		1,
	);
	addDraftGrounding(
		groundings,
		ContentDraftGroundingType.ContentIdea,
		context.idea.idea.id,
		"source_idea",
		1,
	);
	for (const item of context.claims) {
		addDraftGrounding(groundings, ContentDraftGroundingType.Claim, item.claim.id, "claim", 0.9);
	}
	for (const evidence of context.evidence) {
		addDraftGrounding(groundings, ContentDraftGroundingType.Evidence, evidence.id, "evidence", 0.9);
	}
	for (const item of context.examples) {
		addDraftGrounding(
			groundings,
			ContentDraftGroundingType.Example,
			item.insight.id,
			"example",
			0.8,
		);
	}
	for (const item of context.openQuestions) {
		addDraftGrounding(
			groundings,
			ContentDraftGroundingType.OpenQuestion,
			item.insight.id,
			"open_question",
			0.75,
		);
	}
	for (const item of context.tensions) {
		addDraftGrounding(
			groundings,
			ContentDraftGroundingType.Tension,
			item.insight.id,
			"tension",
			0.75,
		);
	}
	return [...groundings.values()];
}

function addDraftGrounding(
	groundings: Map<string, NewContentDraftWithGrounding["groundings"][number]>,
	groundingType: ContentDraftGroundingTypeValue,
	groundingId: string,
	role: string,
	strength: number,
) {
	groundings.set(`${groundingType}:${groundingId}`, {
		groundingType,
		groundingId,
		role,
		strength,
	});
}

async function applyCreatorGroundingRiskDecision(
	draft: NewContentDraftWithGrounding,
	input: {
		readonly idea: ContentIdeaWithGrounding;
		readonly candidate: ContentDraftCandidate;
		readonly options: DraftGenerationOptions;
		readonly policyWarnings: readonly string[];
	},
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<NewContentDraftWithGrounding>> {
	if (deps.decisionRecordRepo === undefined) return ok(draft);

	const decision = await runDecision(
		{
			decisionType: "creator_grounding_risk",
			correlationId: crypto.randomUUID(),
			input: {
				generationBatchId: draft.draft.generationBatchId,
				targetPlatform: input.options.targetPlatform,
				draftPurpose: `${getDraftFormatLabel(input.options.targetFormat)} for ${input.options.audience}`,
				sourceStrengthBucket: input.idea.idea.sourceStrengthBucket,
				sourceBackedClaims: input.candidate.sourceBackedClaims,
				speculativeClaims: input.candidate.speculativeCommentary,
				groundingWarnings: uniqueStrings([
					...input.policyWarnings,
					...input.candidate.warnings,
					...buildSectionGroundingWarnings(input.candidate.sections),
				]),
			},
		},
		{
			llmClient: deps.llmClient,
			decisionRecordRepo: deps.decisionRecordRepo,
			...(deps.aiModelSettingsRepo !== undefined && {
				aiModelSettingsRepo: deps.aiModelSettingsRepo,
			}),
		},
	);
	if (isErr(decision)) {
		return ok(
			markDraftForGroundingReview(draft, {
				riskLevel: "high",
				reason: `Grounding risk decision failed closed: ${decision.error.message}`,
				warnings: ["Grounding risk decision was unavailable; owner review is required."],
				decisionRecordId: null,
			}),
		);
	}

	const output = decision.value.output;
	if (output.confidence < 0.55) {
		return ok(
			markDraftForGroundingReview(draft, {
				riskLevel: output.riskLevel,
				reason: `Grounding risk decision was low confidence (${output.confidence}): ${output.rationale}`,
				warnings: [...output.groundingIssues, ...output.warnings],
				decisionRecordId: decision.value.record.id,
			}),
		);
	}

	if (output.approvalRequired || output.riskLevel !== "low") {
		return ok(
			markDraftForGroundingReview(draft, {
				riskLevel: output.riskLevel,
				reason: output.rationale,
				warnings: [...output.groundingIssues, ...output.warnings],
				decisionRecordId: decision.value.record.id,
			}),
		);
	}

	return ok({
		...draft,
		draft: {
			...draft.draft,
			metadata: {
				...(draft.draft.metadata ?? {}),
				creatorGroundingRisk: {
					decisionRecordId: decision.value.record.id,
					riskLevel: output.riskLevel,
					confidence: output.confidence,
					rationale: output.rationale,
				},
			},
		},
	});
}

function markDraftForGroundingReview(
	draft: NewContentDraftWithGrounding,
	input: {
		readonly riskLevel: "low" | "medium" | "high";
		readonly reason: string;
		readonly warnings: readonly string[];
		readonly decisionRecordId: string | null;
	},
): NewContentDraftWithGrounding {
	const warnings = uniqueStrings([
		...(draft.draft.warnings ?? []),
		...input.warnings,
		input.reason,
	]);
	return {
		...draft,
		draft: {
			...draft.draft,
			status: ContentDraftStatus.NeedsReview,
			reviewRequired: true,
			reviewReason: draft.draft.reviewReason ?? input.reason,
			warnings,
			metadata: {
				...(draft.draft.metadata ?? {}),
				creatorGroundingRisk: {
					decisionRecordId: input.decisionRecordId,
					riskLevel: input.riskLevel,
					reason: input.reason,
				},
			},
		},
	};
}

function buildDraftMemoryItem(draft: ContentDraftWithGrounding): NewContentMemoryItem {
	const contentSeries = readRecordMetadata(draft.draft.metadata["contentSeries"]);
	const contentCalendar = readRecordMetadata(draft.draft.metadata["contentCalendar"]);
	const publishingApproval = readRecordMetadata(draft.draft.metadata["publishingApproval"]);
	return {
		sourceType: ContentMemorySourceType.ContentDraft,
		sourceId: draft.draft.id,
		title: draft.draft.title,
		summary: truncateForMemory(draft.draft.body),
		targetFormat: draft.draft.targetFormat,
		audience: draft.draft.audience,
		angleType: draft.draft.angleType,
		topicIds: draftGroundingIds(draft, ContentDraftGroundingType.Topic),
		claimIds: draftGroundingIds(draft, ContentDraftGroundingType.Claim),
		evidenceIds: draftGroundingIds(draft, ContentDraftGroundingType.Evidence),
		status: draft.draft.status,
		metadata: {
			angle: {
				type: draft.draft.angleType,
				summary: draft.draft.angleSummary,
			},
			contentIdeaId: draft.draft.contentIdeaId,
			targetPlatform: draft.draft.targetPlatform,
			planningStatus: draft.draft.status,
			publicationStatus: readStringMetadata(publishingApproval["status"]) ?? "not_published",
			openQuestionIds: draftGroundingIds(draft, ContentDraftGroundingType.OpenQuestion),
			tensionIds: draftGroundingIds(draft, ContentDraftGroundingType.Tension),
			sourceBackedClaims: draft.draft.sourceBackedClaims,
			speculativeCommentary: draft.draft.speculativeCommentary,
			warnings: draft.draft.warnings,
			reviewRequired: draft.draft.reviewRequired,
			...(Object.keys(contentSeries).length > 0 && { contentSeries }),
			...(Object.keys(contentCalendar).length > 0 && { contentCalendar }),
			...(Object.keys(publishingApproval).length > 0 && { publishingApproval }),
			...readRecordMetadata(draft.draft.metadata["contentMemory"]),
		},
	};
}

async function applyDraftReuseCheck(
	draft: NewContentDraftWithGrounding,
	intentionalContinuationOfMemoryId: string | undefined,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<NewContentDraftWithGrounding>> {
	const candidates = await loadContentMemoryReuseCandidates(creatorRepo);
	if (isErr(candidates)) return candidates;
	const reuseCheck = evaluateContentMemoryReuse({
		subject: buildDraftReuseSubject({
			sourceId: null,
			title: draft.draft.title,
			body: draft.draft.body,
			targetFormat: draft.draft.targetFormat,
			audience: draft.draft.audience,
			angleType: draft.draft.angleType,
			groundings: draft.groundings,
			metadata: {
				...(draft.draft.metadata ?? {}),
				...(intentionalContinuationOfMemoryId !== undefined && {
					contentMemory: {
						...readRecordMetadata(draft.draft.metadata?.["contentMemory"]),
						intentionalContinuationOfMemoryId,
					},
				}),
			},
		}),
		candidates: excludeSourceIdeaMemory(candidates.value, draft.draft.contentIdeaId),
	});
	const warnings = uniqueStrings([...(draft.draft.warnings ?? []), ...reuseCheck.warnings]);
	const metadata = {
		...(draft.draft.metadata ?? {}),
		contentMemoryReuse: serializeContentMemoryReuseCheck(reuseCheck),
		...(intentionalContinuationOfMemoryId !== undefined && {
			contentMemory: {
				...readRecordMetadata(draft.draft.metadata?.["contentMemory"]),
				intentionalContinuationOfMemoryId,
			},
		}),
	};
	return ok({
		...draft,
		draft: {
			...draft.draft,
			warnings,
			reviewRequired: draft.draft.reviewRequired || reuseCheck.status === "warn",
			reviewReason:
				reuseCheck.status === "warn"
					? (draft.draft.reviewReason ?? reuseCheck.warnings[0] ?? null)
					: (draft.draft.reviewReason ?? null),
			metadata,
		},
	});
}

function excludeSourceIdeaMemory(
	candidates: readonly ContentMemoryReuseCandidate[],
	contentIdeaId: string,
): readonly ContentMemoryReuseCandidate[] {
	return candidates.filter(
		(candidate) =>
			candidate.sourceType !== ContentMemorySourceType.ContentIdea ||
			candidate.sourceId !== contentIdeaId,
	);
}

function buildDraftReuseSubject(input: {
	readonly sourceId: string | null;
	readonly title: string;
	readonly body: string;
	readonly targetFormat: ContentIdeaFormatValue;
	readonly audience: ContentAudienceValue;
	readonly angleType: ContentAngleType;
	readonly groundings:
		| readonly NewContentDraftWithGrounding["groundings"][number][]
		| readonly ContentDraftWithGrounding["groundings"][number][];
	readonly metadata: Record<string, unknown>;
}): ContentMemoryReuseSubject {
	return {
		sourceType: ContentMemorySourceType.ContentDraft,
		sourceId: input.sourceId,
		title: input.title,
		summary: truncateForMemory(input.body),
		targetFormat: input.targetFormat,
		audience: input.audience,
		angleType: input.angleType,
		topicIds: reuseGroundingIds(input.groundings, ContentDraftGroundingType.Topic),
		claimIds: reuseGroundingIds(input.groundings, ContentDraftGroundingType.Claim),
		evidenceIds: reuseGroundingIds(input.groundings, ContentDraftGroundingType.Evidence),
		...readContinuationSubjectFields(input.metadata),
	};
}

function reuseGroundingIds(
	groundings: readonly { readonly groundingType: string; readonly groundingId: string }[],
	type: string,
): readonly string[] {
	return groundings
		.filter((grounding) => grounding.groundingType === type)
		.map((grounding) => grounding.groundingId);
}

function readContinuationSubjectFields(
	metadata: Record<string, unknown>,
): Pick<
	ContentMemoryReuseSubject,
	"intentionalContinuationOfMemoryId" | "intentionalContinuationOfSourceId" | "seriesId"
> {
	const contentMemory = readRecordMetadata(metadata["contentMemory"]);
	const contentSeries = readRecordMetadata(metadata["contentSeries"]);
	const memoryId = contentMemory["intentionalContinuationOfMemoryId"];
	const sourceId = contentMemory["intentionalContinuationOfSourceId"];
	const seriesId = contentSeries["seriesId"];
	return {
		...(typeof memoryId === "string" &&
			memoryId.trim().length > 0 && {
				intentionalContinuationOfMemoryId: memoryId,
			}),
		...(typeof sourceId === "string" &&
			sourceId.trim().length > 0 && {
				intentionalContinuationOfSourceId: sourceId,
			}),
		...(typeof seriesId === "string" &&
			seriesId.trim().length > 0 && {
				seriesId,
			}),
	};
}

function readRecordMetadata(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function readStringMetadata(value: unknown): string | null {
	return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function readIntegerMetadata(value: unknown): number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function readDateMetadata(value: unknown): Date | null {
	if (value instanceof Date && Number.isFinite(value.getTime())) return value;
	if (typeof value !== "string" || value.trim().length === 0) return null;
	const date = new Date(value);
	return Number.isFinite(date.getTime()) ? date : null;
}

function serializeContentMemoryReuseCheck(check: ContentMemoryReuseCheck): Record<string, unknown> {
	return {
		status: check.status,
		highestSimilarity: check.highestSimilarity,
		warnings: check.warnings,
		suggestedAngles: check.suggestedAngles,
		matches: check.matches.map((match) => ({
			memoryId: match.memoryId,
			sourceType: match.sourceType,
			sourceId: match.sourceId,
			title: match.title,
			status: match.status,
			similarityScore: match.similarityScore,
			kind: match.kind,
			reasons: match.reasons,
			sharedClaimIds: match.sharedClaimIds,
			sharedEvidenceIds: match.sharedEvidenceIds,
		})),
	};
}

function draftGroundingIds(
	draft: ContentDraftWithGrounding,
	type: ContentDraftGroundingTypeValue,
): readonly string[] {
	return draft.groundings
		.filter((grounding) => grounding.groundingType === type)
		.map((grounding) => grounding.groundingId);
}

function buildDraftGroundingSummary(context: DraftGroundingContext): string {
	return `Grounded in ${context.claims.length} Claims, ${context.evidence.length} Evidence records, ${context.examples.length} Examples, ${context.openQuestions.length} Open Questions, and ${context.tensions.length} Tensions from ${context.topicPage.page.title}.`;
}

interface DraftExportSnapshot {
	readonly version: number | null;
	readonly title: string;
	readonly body: string;
	readonly status: ContentDraftStatusValue;
}

function resolveVersionSnapshot(
	versions: readonly ContentDraftVersion[],
	requested: number | undefined,
	label: string,
): CreatorResult<ContentDraftVersion> {
	const targetVersion = requested ?? versions[0]?.version;
	if (targetVersion === undefined) {
		return err(invalidData("Content Draft has no persisted versions."));
	}
	const version = versions.find((item) => item.version === targetVersion);
	if (version === undefined) return err(notFound(`${label} ${targetVersion} was not found.`));
	return ok(version);
}

async function resolveExportSnapshot(
	input: { readonly draftId: string; readonly version?: number },
	draft: ContentDraftWithGrounding,
	deps: CreatorReadDeps,
): Promise<CreatorResult<DraftExportSnapshot>> {
	if (input.version === undefined) {
		return ok({
			version: null,
			title: draft.draft.title,
			body: draft.draft.body,
			status: draft.draft.status,
		});
	}
	const versions = await deps.creatorRepo.findDraftVersionsByDraftId(input.draftId);
	if (isErr(versions)) return versions;
	const version = resolveVersionSnapshot(versions.value, input.version, "version");
	if (isErr(version)) return version;
	return ok({
		version: version.value.version,
		title: version.value.title,
		body: version.value.body,
		status: version.value.status,
	});
}

function buildLineDiff(baseBody: string, compareBody: string): readonly ContentDraftDiffLine[] {
	const base = splitContentLines(baseBody);
	const compare = splitContentLines(compareBody);
	const table = buildLcsTable(base, compare);
	return walkLineDiff(base, compare, table);
}

function splitContentLines(value: string): readonly string[] {
	return value.replace(/\r\n/g, "\n").split("\n");
}

function buildLcsTable(base: readonly string[], compare: readonly string[]): readonly number[][] {
	const table = Array.from({ length: base.length + 1 }, () =>
		Array.from({ length: compare.length + 1 }, () => 0),
	);
	for (let i = base.length - 1; i >= 0; i -= 1) {
		for (let j = compare.length - 1; j >= 0; j -= 1) {
			const row = table[i];
			if (row === undefined) continue;
			const baseLine = base[i] ?? "";
			const compareLine = compare[j] ?? "";
			row[j] =
				baseLine === compareLine
					? (table[i + 1]?.[j + 1] ?? 0) + 1
					: Math.max(table[i + 1]?.[j] ?? 0, table[i]?.[j + 1] ?? 0);
		}
	}
	return table;
}

function walkLineDiff(
	base: readonly string[],
	compare: readonly string[],
	table: readonly number[][],
): readonly ContentDraftDiffLine[] {
	const diff: ContentDraftDiffLine[] = [];
	let i = 0;
	let j = 0;
	while (i < base.length && j < compare.length) {
		const next = nextLineDiffStep(base, compare, table, i, j);
		diff.push(next.line);
		i = next.i;
		j = next.j;
	}
	appendRemainingDiffLines(diff, base, i, "removed");
	appendRemainingDiffLines(diff, compare, j, "added");
	return diff;
}

function nextLineDiffStep(
	base: readonly string[],
	compare: readonly string[],
	table: readonly number[][],
	i: number,
	j: number,
): { readonly line: ContentDraftDiffLine; readonly i: number; readonly j: number } {
	const baseLine = base[i] ?? "";
	const compareLine = compare[j] ?? "";
	if (baseLine === compareLine) {
		return { line: { kind: "unchanged", text: baseLine }, i: i + 1, j: j + 1 };
	}
	if ((table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0)) {
		return { line: { kind: "removed", text: baseLine }, i: i + 1, j };
	}
	return { line: { kind: "added", text: compareLine }, i, j: j + 1 };
}

function appendRemainingDiffLines(
	diff: ContentDraftDiffLine[],
	lines: readonly string[],
	start: number,
	kind: "added" | "removed",
) {
	for (let index = start; index < lines.length; index += 1) {
		diff.push({ kind, text: lines[index] ?? "" });
	}
}

function buildDraftMarkdownExport(
	snapshot: DraftExportSnapshot,
	draft: ContentDraftWithGrounding,
): string {
	return [
		`# ${snapshot.title}`,
		"",
		snapshot.body.trim(),
		"",
		"---",
		"",
		"## Draft Metadata",
		`- Status: ${snapshot.status}`,
		`- Format: ${draft.draft.targetFormat}`,
		`- Platform: ${draft.draft.targetPlatform}`,
		`- Audience: ${draft.draft.audience}`,
		`- Tone: ${draft.draft.tone}`,
		`- Angle: ${draft.draft.angleType}`,
		...(snapshot.version === null ? [] : [`- Version: ${snapshot.version}`]),
		"",
		"## Grounding",
		...formatDraftGroundingLines(draft),
		"",
	].join("\n");
}

function formatDraftGroundingLines(draft: ContentDraftWithGrounding): readonly string[] {
	if (draft.groundings.length === 0) return ["- No grounding links recorded."];
	return draft.groundings.map(
		(grounding) =>
			`- ${getDraftGroundingLabel(grounding.groundingType)}: ${grounding.groundingId} (${grounding.role}, ${grounding.strength})`,
	);
}

function getDraftGroundingLabel(type: ContentDraftGroundingTypeValue): string {
	if (type === ContentDraftGroundingType.Topic) return "Topic";
	if (type === ContentDraftGroundingType.TopicPage) return "Topic Page";
	if (type === ContentDraftGroundingType.ContentIdea) return "Content Idea";
	if (type === ContentDraftGroundingType.Claim) return "Claim";
	if (type === ContentDraftGroundingType.Evidence) return "Evidence";
	if (type === ContentDraftGroundingType.Example) return "Example";
	if (type === ContentDraftGroundingType.OpenQuestion) return "Open Question";
	return "Tension";
}

function buildDraftHtmlExport(
	snapshot: DraftExportSnapshot,
	draft: ContentDraftWithGrounding,
	markdown: string,
): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(snapshot.title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.6;max-width:760px;margin:48px auto;padding:0 24px;color:#111827;background:#fff}
pre{white-space:pre-wrap;font:inherit}
.meta{border-top:1px solid #d1d5db;margin-top:32px;padding-top:16px;color:#4b5563}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(snapshot.title)}</h1>
<pre>${escapeHtml(snapshot.body.trim())}</pre>
<section class="meta">
<h2>Draft Metadata</h2>
<ul>
<li>Status: ${escapeHtml(snapshot.status)}</li>
<li>Format: ${escapeHtml(draft.draft.targetFormat)}</li>
<li>Platform: ${escapeHtml(draft.draft.targetPlatform)}</li>
<li>Audience: ${escapeHtml(draft.draft.audience)}</li>
<li>Tone: ${escapeHtml(draft.draft.tone)}</li>
<li>Angle: ${escapeHtml(draft.draft.angleType)}</li>
</ul>
<h2>Grounding</h2>
<ul>
${formatDraftGroundingLines(draft)
	.map((line) => `<li>${escapeHtml(line.replace(/^- /, ""))}</li>`)
	.join("\n")}
</ul>
</section>
</main>
<!-- Markdown source retained for exact round-trip:
${escapeHtml(markdown)}
-->
</body>
</html>`;
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function slugify(value: string): string {
	const slug = value
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 80);
	return slug.length > 0 ? slug : "content-draft";
}

function truncateForMemory(value: string): string {
	return value.length <= 800 ? value : `${value.slice(0, 797)}...`;
}

function mergeIdeaLifecycleMetadata(
	idea: ContentIdeaWithGrounding,
	action: ContentIdeaEventTypeValue,
	metadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
	return {
		...idea.idea.metadata,
		lastLifecycleAction: action,
		lastLifecycleActionAt: new Date().toISOString(),
		...(metadata !== undefined && { lifecycleActionMetadata: metadata }),
	};
}

function findGroundingId(
	idea: ContentIdeaWithGrounding,
	groundingType: ContentIdeaGroundingTypeValue,
): string | null {
	return (
		idea.groundings.find((grounding) => grounding.groundingType === groundingType)?.groundingId ??
		null
	);
}

function findGroundingIds(
	idea: ContentIdeaWithGrounding,
	groundingType: ContentIdeaGroundingTypeValue,
): readonly string[] {
	return idea.groundings
		.filter((grounding) => grounding.groundingType === groundingType)
		.map((grounding) => grounding.groundingId);
}

async function generateContentIdeasFromPages(
	pages: readonly TopicPageWithContent[],
	options: {
		readonly maxIdeas: number;
		readonly targetFormats?: readonly ContentIdeaFormatValue[];
		readonly audience?: ContentAudienceValue;
		readonly tone?: ContentToneValue;
		readonly promptVersion?: string;
		readonly generationSource: string;
	},
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<ContentIdeaGenerationResult>> {
	const contexts: GroundedTopicPageContext[] = [];
	for (const page of pages) {
		const contextResult = await buildGroundedTopicPageContext(page, deps.sourceProfileRepo);
		if (isErr(contextResult)) return contextResult;
		if (contextResult.value.claims.length > 0 || contextResult.value.insights.length > 0) {
			contexts.push(contextResult.value);
		}
	}

	if (contexts.length === 0) {
		return ok({
			status: "skipped",
			ideas: [],
			ideasCreated: 0,
			topicPagesUsed: pages.length,
			reason: "No Topic Page had Creator-allowed Claims or Insights.",
			generationBatchId: createGenerationBatchId(),
		});
	}

	const learningSignals = await loadIdeaLearningSignals(deps.creatorRepo);
	if (isErr(learningSignals)) return learningSignals;
	const reuseCandidates = await loadContentMemoryReuseCandidates(deps.creatorRepo);
	if (isErr(reuseCandidates)) return reuseCandidates;

	const promptVersion = options.promptVersion ?? DEFAULT_PROMPT_VERSION;
	const llmResult = await callIdeaGenerationModel(
		contexts,
		options,
		promptVersion,
		learningSignals.value,
		deps,
	);
	if (isErr(llmResult)) return llmResult;

	const generationBatchId = createGenerationBatchId();
	const ideas = buildPersistableIdeas({
		candidates: llmResult.value.candidates,
		contexts,
		learningSignals: learningSignals.value,
		reuseCandidates: reuseCandidates.value,
		promptVersion,
		generationSource: options.generationSource,
		generationBatchId,
		modelId: llmResult.value.modelId,
		maxIdeas: options.maxIdeas,
	});

	if (ideas.length === 0) {
		return ok({
			status: "skipped",
			ideas: [],
			ideasCreated: 0,
			topicPagesUsed: contexts.length,
			reason: "The model returned no ideas with valid source grounding.",
			generationBatchId,
		});
	}

	const created = await deps.creatorRepo.createIdeas(ideas);
	if (isErr(created)) return created;
	return ok({
		status: "created",
		ideas: created.value,
		ideasCreated: created.value.length,
		topicPagesUsed: contexts.length,
		reason: `Created ${created.value.length} grounded Content Ideas.`,
		generationBatchId,
	});
}

async function callIdeaGenerationModel(
	contexts: readonly GroundedTopicPageContext[],
	options: {
		readonly maxIdeas: number;
		readonly targetFormats?: readonly ContentIdeaFormatValue[];
		readonly audience?: ContentAudienceValue;
		readonly tone?: ContentToneValue;
	},
	promptVersion: string,
	learningSignals: readonly ExistingIdeaSnapshot[],
	deps: CreatorGenerationDeps,
): Promise<CreatorResult<IdeaGenerationModelResult>> {
	const messages = buildIdeaGenerationMessages(contexts, options, promptVersion, learningSignals);
	const startedAt = Date.now();
	const model = await resolveAiModelForTask("content_idea_generation", deps);
	const result = await deps.llmClient.generateJSON<unknown>(messages, {
		model,
		temperature: 0.35,
		maxTokens: 2400,
		schema: ideaGenerationJsonSchema,
	});
	const latencyMs = Date.now() - startedAt;
	if (isErr(result)) {
		return err(invalidData(`Content Idea generation failed: ${formatPortError(result.error)}.`));
	}

	await createAiUsageTracker(deps.aiUsageRepo).record(
		{
			modelId: result.value.model,
			inputTokens: result.value.usage.promptTokens,
			outputTokens: result.value.usage.completionTokens,
			totalTokens: result.value.usage.totalTokens,
			latencyMs,
		},
		{ operation: "idea_generation" },
	);

	const parsed = contentIdeaResponseSchema.safeParse(result.value.data);
	if (!parsed.success) {
		return err(
			invalidData(`Content Idea generation returned invalid JSON: ${parsed.error.message}.`),
		);
	}
	return ok({ candidates: parsed.data.ideas, modelId: result.value.model });
}

function buildPersistableIdeas(input: {
	readonly candidates: readonly ContentIdeaCandidate[];
	readonly contexts: readonly GroundedTopicPageContext[];
	readonly learningSignals: readonly ExistingIdeaSnapshot[];
	readonly reuseCandidates: readonly ContentMemoryReuseCandidate[];
	readonly promptVersion: string;
	readonly generationSource: string;
	readonly generationBatchId: string;
	readonly modelId: string;
	readonly maxIdeas: number;
}): readonly NewContentIdeaWithGrounding[] {
	const output: NewContentIdeaWithGrounding[] = [];
	const seenTitles = new Set<string>();
	for (const candidate of input.candidates) {
		if (output.length >= input.maxIdeas) break;
		const title = normalizeContentIdeaTitle(candidate.title);
		const titleKey = title.toLowerCase();
		if (seenTitles.has(titleKey)) continue;
		const context = findBestContextForCandidate(candidate, input.contexts);
		if (context === null) continue;
		const groundings = buildCandidateGroundings(candidate, context);
		if (groundings.length === 0) continue;
		const novelty = calculateNovelty(candidate, input.learningSignals);
		const learning = calculateLearningAdjustment(candidate, input.learningSignals);
		const sourceStrength = calculateSourceStrength(candidate, context);
		const strategicRelevance = clampScore(
			context.page.topic.highValueScore * 0.5 +
				context.page.topic.creatorRelevanceScore * 0.3 +
				context.page.topic.userInterestScore * 0.2,
		);
		const ranking = scoreContentIdeaRanking({
			sourceStrength,
			novelty: clampScore(novelty - learning.noveltyPenalty),
			strategicRelevance,
			seriesFit: learning.seriesFit,
			usefulness: clampScore(candidate.usefulness + learning.usefulnessAdjustment),
		});
		const reviewPolicy = evaluateContentIdeaReviewPolicy({
			privateSensitive: context.privateSensitive,
			sourceStrength: ranking.sourceStrength,
			conflictedGroundingCount: countCandidateClaims(candidate, context, "conflicted"),
			weakGroundingCount: countCandidateClaims(candidate, context, "weak"),
		});
		const reuseCheck = evaluateContentMemoryReuse({
			subject: buildIdeaReuseSubject({
				sourceId: null,
				title,
				thesis: candidate.thesis,
				targetFormat: candidate.targetFormat,
				audience: candidate.audience,
				angleType: candidate.angleType,
				groundings,
				metadata: {},
			}),
			candidates: input.reuseCandidates,
		});
		const reuseWarnings = reuseCheck.warnings;
		const reviewRequired = reviewPolicy.reviewRequired || reuseWarnings.length > 0;
		const reviewReason = reviewPolicy.reason ?? reuseWarnings[0] ?? null;

		output.push({
			idea: {
				title,
				thesis: candidate.thesis.trim(),
				rationale: candidate.rationale.trim(),
				status: "generated",
				targetFormat: candidate.targetFormat,
				audience: candidate.audience,
				tone: candidate.tone,
				angleType: candidate.angleType,
				targetLength: candidate.targetLength,
				sourceStrength: ranking.sourceStrength,
				sourceStrengthBucket: ranking.sourceStrengthBucket,
				novelty: ranking.novelty,
				strategicRelevance: ranking.strategicRelevance,
				seriesFit: ranking.seriesFit,
				usefulness: ranking.usefulness,
				rankScore: ranking.rankScore,
				groundingSummary:
					candidate.groundingSummary ??
					`Grounded in ${context.page.topic.title} Topic Page sources.`,
				reviewRequired,
				reviewReason,
				modelId: input.modelId,
				promptVersion: input.promptVersion,
				generationSource: input.generationSource,
				generationBatchId: input.generationBatchId,
				metadata: {
					topicTitle: context.page.topic.title,
					topicPageId: context.page.page.id,
					learningSignals: {
						savedSimilarity: learning.savedSimilarity,
						rejectedSimilarity: learning.rejectedSimilarity,
						mergedSimilarity: learning.mergedSimilarity,
					},
					contentMemoryReuse: serializeContentMemoryReuseCheck(reuseCheck),
				},
			},
			groundings,
		});
		seenTitles.add(titleKey);
	}
	return output.sort((a, b) => b.idea.rankScore - a.idea.rankScore);
}

function buildCandidateGroundings(
	candidate: ContentIdeaCandidate,
	context: GroundedTopicPageContext,
): readonly NewContentIdeaWithGrounding["groundings"][number][] {
	const groundings = new Map<string, NewContentIdeaWithGrounding["groundings"][number]>();
	addGrounding(groundings, ContentIdeaGroundingType.Topic, context.page.topic.id, "origin", 1);
	addGrounding(
		groundings,
		ContentIdeaGroundingType.TopicPage,
		context.page.page.id,
		"source_page",
		1,
	);

	const validClaimIds = new Set(context.claims.map((item) => item.claim.id));
	const validEvidenceIds = context.evidenceIds;
	const validInsightIds = new Set(context.insights.map((item) => item.insight.id));
	const claimIds = intersectIds(candidate.claimIds, validClaimIds);
	const evidenceIds = intersectIds(candidate.evidenceIds, validEvidenceIds);
	const insightIds = intersectIds(candidate.insightIds, validInsightIds);
	const fallbackClaim = context.claims[0]?.claim.id;
	const fallbackEvidence = context.claims[0]?.evidence[0]?.id;

	for (const claimId of claimIds.length > 0 ? claimIds : fallbackClaim ? [fallbackClaim] : []) {
		addGrounding(groundings, ContentIdeaGroundingType.Claim, claimId, "claim", 0.9);
	}
	for (const evidenceId of evidenceIds.length > 0
		? evidenceIds
		: fallbackEvidence
			? [fallbackEvidence]
			: []) {
		addGrounding(groundings, ContentIdeaGroundingType.Evidence, evidenceId, "evidence", 0.9);
	}
	for (const insightId of insightIds) {
		const insight = context.insights.find((item) => item.insight.id === insightId)?.insight;
		if (insight === undefined) continue;
		addGrounding(
			groundings,
			insightTypeToGroundingType(insight.insightType),
			insightId,
			"insight",
			0.85,
		);
	}

	return [...groundings.values()];
}

function addGrounding(
	groundings: Map<string, NewContentIdeaWithGrounding["groundings"][number]>,
	groundingType: ContentIdeaGroundingTypeValue,
	groundingId: string,
	role: string,
	strength: number,
) {
	groundings.set(`${groundingType}:${groundingId}`, {
		groundingType,
		groundingId,
		role,
		strength,
	});
}

function insightTypeToGroundingType(type: SynthesisInsightType): ContentIdeaGroundingTypeValue {
	if (type === "open_question") return "open_question";
	if (type === "tension") return "tension";
	return "example";
}

async function buildGroundedTopicPageContext(
	page: TopicPageWithContent,
	sourceProfileRepo: ISourceProfileRepository,
): Promise<CreatorResult<GroundedTopicPageContext>> {
	const sourceProfileIds = [
		...new Set([
			...page.claims.map((item) => item.claim.sourceProfileId),
			...page.insights.map((item) => item.insight.sourceProfileId),
		]),
	];
	const profiles = new Map<string, SourceProfile>();
	for (const sourceProfileId of sourceProfileIds) {
		const result = await sourceProfileRepo.findById(sourceProfileId);
		if (isErr(result)) return result;
		if (result.value !== null) profiles.set(sourceProfileId, result.value);
	}

	const canUseSourceProfile = (sourceProfileId: string): boolean => {
		const profile = profiles.get(sourceProfileId);
		return (
			profile?.processingPolicy.canUseForCreator === true && profile.privateSensitive === false
		);
	};
	const claims = page.claims.filter((item) => canUseSourceProfile(item.claim.sourceProfileId));
	const insights = page.insights.filter((item) =>
		canUseSourceProfile(item.insight.sourceProfileId),
	);
	const evidenceIds = new Set<string>();
	for (const item of claims) {
		for (const evidence of item.evidence) evidenceIds.add(evidence.id);
	}
	for (const item of insights) {
		for (const evidence of item.evidence) evidenceIds.add(evidence.id);
	}

	return ok({
		page,
		sourceProfilesById: profiles,
		claims,
		insights,
		evidenceIds,
		privateSensitive: [...profiles.values()].some((profile) => profile.privateSensitive),
	});
}

async function loadIdeaLearningSignals(
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<readonly ExistingIdeaSnapshot[]>> {
	const result = await creatorRepo.findIdeas({ limit: 200, offset: 0 });
	if (isErr(result)) return result;
	return ok(
		result.value.items.map((item) => ({
			title: item.idea.title,
			thesis: item.idea.thesis,
			status: item.idea.status,
		})),
	);
}

function buildIdeaGenerationMessages(
	contexts: readonly GroundedTopicPageContext[],
	options: {
		readonly maxIdeas: number;
		readonly targetFormats?: readonly ContentIdeaFormatValue[];
		readonly audience?: ContentAudienceValue;
		readonly tone?: ContentToneValue;
	},
	promptVersion: string,
	learningSignals: readonly ExistingIdeaSnapshot[],
) {
	const formats = options.targetFormats?.length ? options.targetFormats : contentIdeaFormatValues;
	const context = contexts.map(serializeTopicPageContext);
	const lifecycleLearning = serializeIdeaLearningSignals(learningSignals);
	return [
		{
			role: "system" as const,
			content:
				"You mine original, source-grounded Content Ideas from synthesized knowledge. Use only the provided IDs. Prefer ideas from Open Questions, Tensions, Examples, and underused Claims. Learn from saved ideas, avoid repeating rejected or merged ideas, and do not reveal private source material. Return compact JSON only.",
		},
		{
			role: "user" as const,
			content: JSON.stringify({
				task: "Generate grounded Content Ideas for the owner inbox.",
				promptVersion,
				maxIdeas: options.maxIdeas,
				allowedFormats: formats,
				audience: options.audience ?? contentAudienceValues,
				tone: options.tone ?? contentToneValues,
				allowedAngles: contentAngleTypeValues,
				requirements: [
					"Each idea must cite existing claimIds, evidenceIds, or insightIds from the context.",
					"Rank usefulness from 0 to 1.",
					"Prefer non-repetitive angles that can become useful content.",
					"Use saved ideas as positive style and topic signals.",
					"Do not regenerate rejected or merged ideas unless the new angle is meaningfully different.",
				],
				lifecycleLearning,
				context,
			}),
		},
	];
}

function serializeIdeaLearningSignals(
	signals: readonly ExistingIdeaSnapshot[],
): Record<string, unknown> {
	const byStatus = (status: ContentIdeaStatusValue) =>
		signals
			.filter((signal) => signal.status === status)
			.slice(0, 8)
			.map((signal) => ({
				title: signal.title,
				thesis: signal.thesis,
			}));
	return {
		saved: byStatus(ContentIdeaStatus.Saved),
		rejected: byStatus(ContentIdeaStatus.Rejected),
		merged: byStatus(ContentIdeaStatus.Merged),
	};
}

function serializeTopicPageContext(context: GroundedTopicPageContext): Record<string, unknown> {
	return {
		topic: {
			id: context.page.topic.id,
			title: context.page.topic.title,
			highValueScore: context.page.topic.highValueScore,
			creatorRelevanceScore: context.page.topic.creatorRelevanceScore,
		},
		topicPage: {
			id: context.page.page.id,
			summary: context.page.page.summary,
			keyPoints: context.page.page.structuredContent.keyPoints,
		},
		claims: context.claims.map((item) => ({
			id: item.claim.id,
			statement: item.claim.statement,
			trustState: item.claim.trustState,
			confidence: item.claim.confidence,
			evidenceIds: item.evidence.map((evidence) => evidence.id),
		})),
		insights: context.insights.map((item) => ({
			id: item.insight.id,
			type: item.insight.insightType,
			text: item.insight.text,
			tensionKind: item.insight.tensionKind,
			openQuestionStatus: item.insight.openQuestionStatus,
			evidenceIds: item.evidence.map((evidence) => evidence.id),
			claimIds: item.claimIds,
		})),
	};
}

function calculateSourceStrength(
	candidate: ContentIdeaCandidate,
	context: GroundedTopicPageContext,
): number {
	const selectedClaims = selectCandidateClaims(candidate, context);
	const selectedInsights = selectCandidateInsights(candidate, context);
	const claimScore =
		selectedClaims.length === 0
			? 0
			: average(selectedClaims.map((item) => scoreClaimGroundingStrength(item.claim)));
	const insightScore =
		selectedInsights.length === 0
			? 0
			: average(selectedInsights.map((item) => item.insight.confidence));
	const evidenceScore = clampScore(context.evidenceIds.size / 6);
	return clampScore(claimScore * 0.55 + insightScore * 0.2 + evidenceScore * 0.25);
}

function scoreClaimGroundingStrength(
	claim: GroundedTopicPageContext["claims"][number]["claim"],
): number {
	return clampScore(claim.confidence + getClaimTrustBonus(claim.trustState));
}

function getClaimTrustBonus(trustState: string): number {
	if (trustState === "reviewed") return 0.15;
	if (trustState === "supported") return 0.1;
	if (trustState === "weak") return -0.15;
	if (trustState === "conflicted") return -0.1;
	return 0;
}

function calculateNovelty(
	candidate: ContentIdeaCandidate,
	existingIdeas: readonly ExistingIdeaSnapshot[],
): number {
	if (existingIdeas.length === 0) return 1;
	const candidateText = `${candidate.title} ${candidate.thesis}`;
	const maxSimilarity = Math.max(
		...existingIdeas.map((idea) =>
			jaccardSimilarity(candidateText, `${idea.title} ${idea.thesis}`),
		),
	);
	return clampScore(1 - maxSimilarity);
}

function calculateLearningAdjustment(
	candidate: ContentIdeaCandidate,
	signals: readonly ExistingIdeaSnapshot[],
): IdeaLearningAdjustment {
	const candidateText = `${candidate.title} ${candidate.thesis}`;
	const savedSimilarity = maxSimilarityForStatus(candidateText, signals, ContentIdeaStatus.Saved);
	const rejectedSimilarity = maxSimilarityForStatus(
		candidateText,
		signals,
		ContentIdeaStatus.Rejected,
	);
	const mergedSimilarity = maxSimilarityForStatus(candidateText, signals, ContentIdeaStatus.Merged);
	const positiveSignal = savedSimilarity >= 0.35 ? 0.08 : 0;
	const rejectedPenalty = rejectedSimilarity >= 0.35 ? 0.22 : 0;
	const mergedPenalty = mergedSimilarity >= 0.35 ? 0.12 : 0;

	return {
		savedSimilarity,
		rejectedSimilarity,
		mergedSimilarity,
		usefulnessAdjustment: positiveSignal - rejectedPenalty - mergedPenalty,
		noveltyPenalty: rejectedPenalty * 0.5 + mergedPenalty * 0.4,
		seriesFit: clampScore(0.5 + (savedSimilarity >= 0.35 ? 0.12 : 0)),
	};
}

function maxSimilarityForStatus(
	candidateText: string,
	signals: readonly ExistingIdeaSnapshot[],
	status: ContentIdeaStatusValue,
): number {
	const matching = signals.filter((signal) => signal.status === status);
	if (matching.length === 0) return 0;
	return clampScore(
		Math.max(
			...matching.map((signal) =>
				jaccardSimilarity(candidateText, `${signal.title} ${signal.thesis}`),
			),
		),
	);
}

function selectCandidateClaims(candidate: ContentIdeaCandidate, context: GroundedTopicPageContext) {
	const selected = new Set(candidate.claimIds);
	const explicit = context.claims.filter((item) => selected.has(item.claim.id));
	return explicit.length > 0 ? explicit : context.claims.slice(0, 1);
}

function selectCandidateInsights(
	candidate: ContentIdeaCandidate,
	context: GroundedTopicPageContext,
) {
	const selected = new Set(candidate.insightIds);
	return context.insights.filter((item) => selected.has(item.insight.id));
}

function countCandidateClaims(
	candidate: ContentIdeaCandidate,
	context: GroundedTopicPageContext,
	trustState: "weak" | "conflicted",
): number {
	return selectCandidateClaims(candidate, context).filter(
		(item) => item.claim.trustState === trustState,
	).length;
}

function findBestContextForCandidate(
	candidate: ContentIdeaCandidate,
	contexts: readonly GroundedTopicPageContext[],
): GroundedTopicPageContext | null {
	const candidateIds = new Set([
		...candidate.claimIds,
		...candidate.evidenceIds,
		...candidate.insightIds,
	]);
	return (
		contexts.find((context) =>
			[
				...context.claims.map((item) => item.claim.id),
				...context.insights.map((item) => item.insight.id),
				...context.evidenceIds,
			].some((id) => candidateIds.has(id)),
		) ??
		contexts[0] ??
		null
	);
}

function intersectIds(ids: readonly string[], allowed: ReadonlySet<string>): readonly string[] {
	return ids.filter((id) => allowed.has(id));
}

function average(values: readonly number[]): number {
	if (values.length === 0) return 0;
	return clampScore(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function uniqueById<T extends { readonly id: string }>(items: readonly T[]): readonly T[] {
	const seen = new Set<string>();
	const output: T[] = [];
	for (const item of items) {
		if (seen.has(item.id)) continue;
		seen.add(item.id);
		output.push(item);
	}
	return output;
}

function uniqueStrings(values: readonly string[]): readonly string[] {
	return [...new Set(values.map((value) => value.trim()).filter((value) => value.length > 0))];
}

function jaccardSimilarity(a: string, b: string): number {
	const aTokens = tokenize(a);
	const bTokens = tokenize(b);
	if (aTokens.size === 0 || bTokens.size === 0) return 0;
	let intersection = 0;
	for (const token of aTokens) {
		if (bTokens.has(token)) intersection += 1;
	}
	const union = new Set([...aTokens, ...bTokens]).size;
	return union === 0 ? 0 : intersection / union;
}

function tokenize(value: string): ReadonlySet<string> {
	return new Set(
		value
			.toLowerCase()
			.replace(/[^a-z0-9_ -]/g, " ")
			.split(/\s+/)
			.filter((token) => token.length > 2),
	);
}

function validateTopicPageGenerationInput(input: ContentIdeaGenerationInput): CreatorResult<{
	readonly topicPageId: string;
	readonly maxIdeas: number;
	readonly targetFormats?: readonly ContentIdeaFormatValue[];
	readonly audience?: ContentAudienceValue;
	readonly tone?: ContentToneValue;
	readonly promptVersion: string;
}> {
	const topicPageId = input.topicPageId.trim();
	if (topicPageId.length === 0) return err(invalidData("Topic Page ID is required."));
	const maxIdeas = normalizeLimit(input.maxIdeas ?? DEFAULT_MAX_IDEAS, "maxIdeas", 12);
	if (isErr(maxIdeas)) return maxIdeas;
	const promptVersion = normalizePromptVersion(input.promptVersion);
	if (isErr(promptVersion)) return promptVersion;
	const formats = validateFormats(input.targetFormats);
	if (isErr(formats)) return formats;
	return ok({
		topicPageId,
		maxIdeas: maxIdeas.value,
		promptVersion: promptVersion.value,
		...(formats.value !== undefined && { targetFormats: formats.value }),
		...(input.audience !== undefined && { audience: input.audience }),
		...(input.tone !== undefined && { tone: input.tone }),
	});
}

function validateHighValueGenerationInput(
	input: HighValueContentIdeaGenerationInput,
): CreatorResult<{
	readonly maxTopics: number;
	readonly maxIdeasPerTopic: number;
	readonly targetFormats?: readonly ContentIdeaFormatValue[];
	readonly audience?: ContentAudienceValue;
	readonly tone?: ContentToneValue;
	readonly promptVersion: string;
}> {
	const maxTopics = normalizeLimit(
		input.maxTopics ?? DEFAULT_HIGH_VALUE_TOPIC_LIMIT,
		"maxTopics",
		20,
	);
	if (isErr(maxTopics)) return maxTopics;
	const maxIdeasPerTopic = normalizeLimit(input.maxIdeasPerTopic ?? 3, "maxIdeasPerTopic", 8);
	if (isErr(maxIdeasPerTopic)) return maxIdeasPerTopic;
	const promptVersion = normalizePromptVersion(input.promptVersion);
	if (isErr(promptVersion)) return promptVersion;
	const formats = validateFormats(input.targetFormats);
	if (isErr(formats)) return formats;
	return ok({
		maxTopics: maxTopics.value,
		maxIdeasPerTopic: maxIdeasPerTopic.value,
		promptVersion: promptVersion.value,
		...(formats.value !== undefined && { targetFormats: formats.value }),
		...(input.audience !== undefined && { audience: input.audience }),
		...(input.tone !== undefined && { tone: input.tone }),
	});
}

function validateContentSeriesListFilters(
	input: ContentSeriesListInput,
): CreatorResult<ContentSeriesFilters> {
	const status = input.status === undefined ? undefined : validateContentSeriesStatus(input.status);
	if (status !== undefined && isErr(status)) return status;
	const audience =
		input.audience === undefined ? undefined : validateContentAudience(input.audience, "audience");
	if (audience !== undefined && isErr(audience)) return audience;
	return ok({
		...(status !== undefined && { status: status.value }),
		...(audience !== undefined && { audience: audience.value }),
	});
}

function validateCreateContentSeriesInput(
	input: CreateContentSeriesInput,
): CreatorResult<NewContentSeries> {
	const title = normalizeRequiredShortText(input.title, "title", 240);
	if (isErr(title)) return title;
	const thesis = normalizeRequiredShortText(input.thesis, "thesis", 2000);
	if (isErr(thesis)) return thesis;
	const arc = normalizeRequiredShortText(input.arc, "arc", 4000);
	if (isErr(arc)) return arc;
	const audience = validateContentAudience(input.audience, "audience");
	if (isErr(audience)) return audience;
	const platformMix = normalizePlatformMix(input.platformMix);
	if (isErr(platformMix)) return platformMix;
	const status = input.status === undefined ? undefined : validateContentSeriesStatus(input.status);
	if (status !== undefined && isErr(status)) return status;
	return ok({
		title: title.value,
		thesis: thesis.value,
		arc: arc.value,
		audience: audience.value,
		platformMix: platformMix.value,
		status: status?.value ?? "active",
		metadata: input.metadata ?? {},
	});
}

function validateUpdateContentSeriesInput(
	input: UpdateContentSeriesInput,
): CreatorResult<NormalizedUpdateContentSeriesInput> {
	const seriesId = normalizeId(input.seriesId, "seriesId");
	if (isErr(seriesId)) return seriesId;
	const update = validateContentSeriesUpdateFields(input);
	if (isErr(update)) return update;
	if (Object.keys(update.value).length === 0) {
		return err(invalidData("Content Series update must include at least one changed field."));
	}
	return ok({ seriesId: seriesId.value, update: update.value });
}

function validateContentSeriesUpdateFields(
	input: UpdateContentSeriesInput,
): CreatorResult<ContentSeriesUpdate> {
	const textFields = validateContentSeriesUpdateText(input);
	if (isErr(textFields)) return textFields;
	const planningFields = validateContentSeriesUpdatePlanning(input);
	if (isErr(planningFields)) return planningFields;
	return ok({
		...textFields.value,
		...planningFields.value,
		...(input.metadata !== undefined && { metadata: input.metadata }),
	});
}

function validateContentSeriesUpdateText(
	input: UpdateContentSeriesInput,
): CreatorResult<ContentSeriesUpdate> {
	const title = normalizeOptionalShortText(input.title, "title", 240);
	if (isErr(title)) return title;
	const thesis = normalizeOptionalShortText(input.thesis, "thesis", 2000);
	if (isErr(thesis)) return thesis;
	const arc = normalizeOptionalShortText(input.arc, "arc", 4000);
	if (isErr(arc)) return arc;
	return ok({
		...(title.value !== null && { title: title.value }),
		...(thesis.value !== null && { thesis: thesis.value }),
		...(arc.value !== null && { arc: arc.value }),
	});
}

function validateContentSeriesUpdatePlanning(
	input: UpdateContentSeriesInput,
): CreatorResult<ContentSeriesUpdate> {
	const audience =
		input.audience === undefined ? undefined : validateContentAudience(input.audience, "audience");
	if (audience !== undefined && isErr(audience)) return audience;
	const platformMix =
		input.platformMix === undefined ? undefined : normalizePlatformMix(input.platformMix);
	if (platformMix !== undefined && isErr(platformMix)) return platformMix;
	const status = input.status === undefined ? undefined : validateContentSeriesStatus(input.status);
	if (status !== undefined && isErr(status)) return status;
	return ok({
		...(audience !== undefined && { audience: audience.value }),
		...(platformMix !== undefined && { platformMix: platformMix.value }),
		...(status !== undefined && { status: status.value }),
	});
}

function validateAssignContentSeriesItemInput(
	input: AssignContentSeriesItemInput,
): CreatorResult<NormalizedAssignContentSeriesItemInput> {
	const seriesId = normalizeId(input.seriesId, "seriesId");
	if (isErr(seriesId)) return seriesId;
	const itemId = normalizeId(input.itemId, "itemId");
	if (isErr(itemId)) return itemId;
	if (!contentSeriesItemTypeValues.includes(input.itemType)) {
		return err(invalidData(`Unsupported Content Series item type: ${input.itemType}.`));
	}
	if (!Number.isInteger(input.position) || input.position < 1) {
		return err(invalidData("position must be a positive integer."));
	}
	const plannedAngle = validateOptionalAngleType(input.plannedAngle);
	if (isErr(plannedAngle)) return plannedAngle;
	const note = normalizeOptionalShortText(input.note, "note", 2000);
	if (isErr(note)) return note;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	return ok({
		seriesId: seriesId.value,
		itemType: input.itemType,
		itemId: itemId.value,
		position: input.position,
		plannedAngle: plannedAngle.value ?? null,
		note: note.value,
		actorId: actorId.value,
	});
}

function validateContentCalendarListFilters(
	input: ContentCalendarListInput,
): CreatorResult<NormalizedContentCalendarFilters> {
	const dates = validateContentCalendarDateFilters(input);
	if (isErr(dates)) return dates;
	const targets = validateContentCalendarTargetFilters(input);
	if (isErr(targets)) return targets;
	const states = validateContentCalendarStateFilters(input);
	if (isErr(states)) return states;
	return ok({
		filters: {
			...dates.value,
			...targets.value,
			...states.value,
		},
	});
}

function validateContentCalendarDateFilters(
	input: ContentCalendarListInput,
): CreatorResult<Pick<ContentCalendarFilters, "plannedFrom" | "plannedTo">> {
	const plannedFrom = normalizeOptionalDate(input.plannedFrom, "plannedFrom");
	if (isErr(plannedFrom)) return plannedFrom;
	const plannedTo = normalizeOptionalDate(input.plannedTo, "plannedTo");
	if (isErr(plannedTo)) return plannedTo;
	if (
		plannedFrom.value !== undefined &&
		plannedTo.value !== undefined &&
		plannedFrom.value > plannedTo.value
	) {
		return err(invalidData("plannedFrom must be before plannedTo."));
	}
	return ok({
		...(plannedFrom.value !== undefined && { plannedFrom: plannedFrom.value }),
		...(plannedTo.value !== undefined && { plannedTo: plannedTo.value }),
	});
}

function validateContentCalendarTargetFilters(
	input: ContentCalendarListInput,
): CreatorResult<Pick<ContentCalendarFilters, "targetPlatform" | "contentSeriesId" | "topicId">> {
	const targetPlatform =
		input.targetPlatform === undefined
			? undefined
			: validateContentDraftPlatform(input.targetPlatform, "targetPlatform");
	if (targetPlatform !== undefined && isErr(targetPlatform)) return targetPlatform;
	const contentSeriesId =
		input.contentSeriesId === undefined
			? undefined
			: normalizeOptionalId(input.contentSeriesId, "contentSeriesId");
	if (contentSeriesId !== undefined && isErr(contentSeriesId)) return contentSeriesId;
	const topicId =
		input.topicId === undefined ? undefined : normalizeOptionalId(input.topicId, "topicId");
	if (topicId !== undefined && isErr(topicId)) return topicId;
	return ok({
		...(targetPlatform !== undefined && { targetPlatform: targetPlatform.value }),
		...(contentSeriesId?.value !== undefined &&
			contentSeriesId.value !== null && { contentSeriesId: contentSeriesId.value }),
		...(topicId?.value !== undefined && topicId.value !== null && { topicId: topicId.value }),
	});
}

function validateContentCalendarStateFilters(
	input: ContentCalendarListInput,
): CreatorResult<Pick<ContentCalendarFilters, "status" | "approvalState">> {
	const status =
		input.status === undefined ? undefined : validateContentCalendarStatus(input.status);
	if (status !== undefined && isErr(status)) return status;
	const approvalState =
		input.approvalState === undefined
			? undefined
			: validateContentCalendarApprovalState(input.approvalState);
	if (approvalState !== undefined && isErr(approvalState)) return approvalState;
	return ok({
		...(status !== undefined && { status: status.value }),
		...(approvalState !== undefined && { approvalState: approvalState.value }),
	});
}

function validatePlanContentCalendarItemInput(
	input: PlanContentCalendarItemInput,
): CreatorResult<NormalizedPlanContentCalendarItemInput> {
	const source = validateCalendarSourceReference(input);
	if (isErr(source)) return source;
	const planning = validateCalendarPlanningFields(input);
	if (isErr(planning)) return planning;
	const state = validateCalendarStateDefaults(input);
	if (isErr(state)) return state;
	const note = normalizeOptionalShortText(input.note ?? undefined, "note", 2000);
	if (isErr(note)) return note;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	return ok({
		...source.value,
		...planning.value,
		...state.value,
		note: note.value,
		actorId: actorId.value,
	});
}

function validateCalendarSourceReference(
	input: Pick<PlanContentCalendarItemInput, "itemType" | "itemId">,
): CreatorResult<Pick<NormalizedPlanContentCalendarItemInput, "itemType" | "itemId">> {
	if (!contentSeriesItemTypeValues.includes(input.itemType)) {
		return err(invalidData(`Unsupported Content Calendar item type: ${input.itemType}.`));
	}
	const itemId = normalizeId(input.itemId, "itemId");
	if (isErr(itemId)) return itemId;
	return ok({
		itemType: input.itemType,
		itemId: itemId.value,
	});
}

function validateCalendarPlanningFields(
	input: PlanContentCalendarItemInput,
): CreatorResult<
	Pick<
		NormalizedPlanContentCalendarItemInput,
		"plannedDate" | "targetPlatform" | "contentSeriesId" | "angleType"
	>
> {
	const plannedDate = normalizeRequiredDate(input.plannedDate, "plannedDate");
	if (isErr(plannedDate)) return plannedDate;
	const targetPlatform =
		input.targetPlatform === undefined
			? undefined
			: validateContentDraftPlatform(input.targetPlatform, "targetPlatform");
	if (targetPlatform !== undefined && isErr(targetPlatform)) return targetPlatform;
	const contentSeriesId =
		input.contentSeriesId === undefined || input.contentSeriesId === null
			? ok(null)
			: normalizeOptionalId(input.contentSeriesId, "contentSeriesId");
	if (isErr(contentSeriesId)) return contentSeriesId;
	const angleType = validateOptionalAngleType(input.angleType);
	if (isErr(angleType)) return angleType;
	return ok({
		plannedDate: plannedDate.value,
		...(targetPlatform !== undefined && { targetPlatform: targetPlatform.value }),
		contentSeriesId: contentSeriesId.value,
		...(angleType.value !== undefined && { angleType: angleType.value }),
	});
}

function validateCalendarStateDefaults(
	input: PlanContentCalendarItemInput,
): CreatorResult<Pick<NormalizedPlanContentCalendarItemInput, "status" | "approvalState">> {
	const status =
		input.status === undefined
			? ok(ContentCalendarStatus.selected)
			: validateContentCalendarStatus(input.status);
	if (isErr(status)) return status;
	const approvalState =
		input.approvalState === undefined
			? ok(ContentCalendarApprovalState.notReviewed)
			: validateContentCalendarApprovalState(input.approvalState);
	if (isErr(approvalState)) return approvalState;
	return ok({
		status: status.value,
		approvalState: approvalState.value,
	});
}

function validateUpdateContentCalendarItemInput(
	input: UpdateContentCalendarItemInput,
): CreatorResult<NormalizedUpdateContentCalendarItemInput> {
	const calendarItemId = normalizeId(input.calendarItemId, "calendarItemId");
	if (isErr(calendarItemId)) return calendarItemId;
	const planningFields = validateUpdateContentCalendarPlanningFields(input);
	if (isErr(planningFields)) return planningFields;
	const stateFields = validateUpdateContentCalendarStateFields(input);
	if (isErr(stateFields)) return stateFields;
	const metadataFields = validateUpdateContentCalendarMetadataFields(input);
	if (isErr(metadataFields)) return metadataFields;
	const update = buildUpdateContentCalendarItemPayload(
		planningFields.value,
		stateFields.value,
		metadataFields.value,
	);
	if (Object.keys(update).length <= 1) {
		return err(invalidData("Content Calendar update must include at least one changed field."));
	}
	return ok({
		calendarItemId: calendarItemId.value,
		update,
		actorId: metadataFields.value.actorId,
	});
}

function validateUpdateContentCalendarPlanningFields(
	input: UpdateContentCalendarItemInput,
): CreatorResult<NormalizedUpdateContentCalendarPlanningFields> {
	const plannedDate =
		input.plannedDate === undefined
			? undefined
			: normalizeRequiredDate(input.plannedDate, "plannedDate");
	if (plannedDate !== undefined && isErr(plannedDate)) return plannedDate;
	const targetPlatform =
		input.targetPlatform === undefined
			? undefined
			: validateContentDraftPlatform(input.targetPlatform, "targetPlatform");
	if (targetPlatform !== undefined && isErr(targetPlatform)) return targetPlatform;
	const contentSeriesId = validateUpdateContentCalendarSeriesId(input.contentSeriesId);
	if (isErr(contentSeriesId)) return contentSeriesId;
	const angleType = validateOptionalAngleType(input.angleType);
	if (isErr(angleType)) return angleType;
	return ok({
		...(plannedDate !== undefined && { plannedDate: plannedDate.value }),
		...(targetPlatform !== undefined && { targetPlatform: targetPlatform.value }),
		...(contentSeriesId.value !== undefined && { contentSeriesId: contentSeriesId.value }),
		...(angleType.value !== undefined && { angleType: angleType.value }),
	});
}

function validateUpdateContentCalendarSeriesId(
	value: string | null | undefined,
): CreatorResult<string | null | undefined> {
	if (value === undefined) return ok(undefined);
	if (value === null) return ok(null);
	return normalizeOptionalId(value, "contentSeriesId");
}

function validateUpdateContentCalendarStateFields(
	input: UpdateContentCalendarItemInput,
): CreatorResult<NormalizedUpdateContentCalendarStateFields> {
	const status =
		input.status === undefined ? undefined : validateContentCalendarStatus(input.status);
	if (status !== undefined && isErr(status)) return status;
	const approvalState =
		input.approvalState === undefined
			? undefined
			: validateContentCalendarApprovalState(input.approvalState);
	if (approvalState !== undefined && isErr(approvalState)) return approvalState;
	return ok({
		...(status !== undefined && { status: status.value }),
		...(approvalState !== undefined && { approvalState: approvalState.value }),
	});
}

function validateUpdateContentCalendarMetadataFields(
	input: UpdateContentCalendarItemInput,
): CreatorResult<NormalizedUpdateContentCalendarMetadataFields> {
	const note = normalizeOptionalShortText(input.note ?? undefined, "note", 2000);
	if (isErr(note)) return note;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	return ok({
		...(input.note !== undefined && { note: note.value }),
		actorId: actorId.value,
	});
}

function buildUpdateContentCalendarItemPayload(
	planningFields: NormalizedUpdateContentCalendarPlanningFields,
	stateFields: NormalizedUpdateContentCalendarStateFields,
	metadataFields: NormalizedUpdateContentCalendarMetadataFields,
): ContentCalendarItemUpdate {
	return {
		...planningFields,
		...stateFields,
		...(metadataFields.note !== undefined && { note: metadataFields.note }),
		metadata: {
			updatedAt: new Date().toISOString(),
			...(metadataFields.actorId !== null && { actorId: metadataFields.actorId }),
		},
	};
}

function validatePublishSnapshotFilters(
	filters: PublishSnapshotFilters,
): CreatorResult<PublishSnapshotFilters> {
	const contentDraftId =
		filters.contentDraftId === undefined
			? ok(undefined)
			: normalizeId(filters.contentDraftId, "contentDraftId");
	if (isErr(contentDraftId)) return contentDraftId;
	const targetPlatform = validateOptionalContentDraftPlatformFilter(filters.targetPlatform);
	if (isErr(targetPlatform)) return targetPlatform;
	const status = validateOptionalPublishSnapshotStatusFilter(filters.status);
	if (isErr(status)) return status;
	return ok({
		...(contentDraftId.value !== undefined && { contentDraftId: contentDraftId.value }),
		...(targetPlatform.value !== undefined && { targetPlatform: targetPlatform.value }),
		...(status.value !== undefined && { status: status.value }),
	});
}

function validatePublishingPlatformAccountFilters(
	filters: PublishingPlatformAccountFilters,
): CreatorResult<PublishingPlatformAccountFilters> {
	const platform = validateOptionalContentDraftPlatformFilter(filters.platform);
	if (isErr(platform)) return platform;
	const connectionStatus = validateOptionalPublishingPlatformConnectionStatusFilter(
		filters.connectionStatus,
	);
	if (isErr(connectionStatus)) return connectionStatus;
	return ok({
		...(platform.value !== undefined && { platform: platform.value }),
		...(connectionStatus.value !== undefined && {
			connectionStatus: connectionStatus.value,
		}),
	});
}

function validatePublishingJobFilters(
	filters: PublishingJobFilters,
): CreatorResult<PublishingJobFilters> {
	const publishSnapshotId =
		filters.publishSnapshotId === undefined
			? ok(undefined)
			: normalizeId(filters.publishSnapshotId, "publishSnapshotId");
	if (isErr(publishSnapshotId)) return publishSnapshotId;
	const contentDraftId =
		filters.contentDraftId === undefined
			? ok(undefined)
			: normalizeId(filters.contentDraftId, "contentDraftId");
	if (isErr(contentDraftId)) return contentDraftId;
	const targetPlatform = validateOptionalContentDraftPlatformFilter(filters.targetPlatform);
	if (isErr(targetPlatform)) return targetPlatform;
	const status = validateOptionalPublishingJobStatusFilter(filters.status);
	if (isErr(status)) return status;
	const dueBefore =
		filters.dueBefore === undefined
			? ok(undefined)
			: normalizeRequiredDate(filters.dueBefore, "dueBefore");
	if (isErr(dueBefore)) return dueBefore;
	return ok({
		...(publishSnapshotId.value !== undefined && { publishSnapshotId: publishSnapshotId.value }),
		...(contentDraftId.value !== undefined && { contentDraftId: contentDraftId.value }),
		...(targetPlatform.value !== undefined && { targetPlatform: targetPlatform.value }),
		...(status.value !== undefined && { status: status.value }),
		...(dueBefore.value !== undefined && { dueBefore: dueBefore.value }),
	});
}

function validateApproveContentDraftForPublishingInput(
	input: ApproveContentDraftForPublishingInput,
): CreatorResult<{
	readonly draftId: string;
	readonly targetPlatform?: ContentDraftPlatformValue;
	readonly approverId: string;
	readonly approvalNote: string | null;
	readonly mediaRefs: readonly string[];
}> {
	const draftId = normalizeId(input.draftId, "draftId");
	if (isErr(draftId)) return draftId;
	const targetPlatform =
		input.targetPlatform === undefined
			? undefined
			: validateContentDraftPlatform(input.targetPlatform, "targetPlatform");
	if (targetPlatform !== undefined && isErr(targetPlatform)) return targetPlatform;
	const approverId = normalizeOptionalActorId(input.approverId);
	if (isErr(approverId)) return approverId;
	const approvalNote = normalizeOptionalShortText(input.approvalNote, "approvalNote", 2000);
	if (isErr(approvalNote)) return approvalNote;
	const mediaRefs = normalizeMediaRefs(input.mediaRefs);
	if (isErr(mediaRefs)) return mediaRefs;
	return ok({
		draftId: draftId.value,
		...(targetPlatform !== undefined && { targetPlatform: targetPlatform.value }),
		approverId: approverId.value ?? "owner",
		approvalNote: approvalNote.value,
		mediaRefs: mediaRefs.value,
	});
}

function validateCancelPublishSnapshotInput(input: CancelPublishSnapshotInput): CreatorResult<{
	readonly snapshotId: string;
	readonly actorId: string;
	readonly reason: string;
}> {
	const snapshotId = normalizeId(input.snapshotId, "snapshotId");
	if (isErr(snapshotId)) return snapshotId;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	const reason = normalizeRequiredNote(input.reason, "cancellation");
	if (isErr(reason)) return reason;
	return ok({
		snapshotId: snapshotId.value,
		actorId: actorId.value ?? "owner",
		reason: reason.value,
	});
}

function validateAssertExternalPostingAllowedInput(
	input: AssertExternalPostingAllowedInput,
): CreatorResult<{
	readonly snapshotId: string;
	readonly targetPlatform?: ContentDraftPlatformValue;
}> {
	const snapshotId = normalizeId(input.snapshotId, "snapshotId");
	if (isErr(snapshotId)) return snapshotId;
	const targetPlatform =
		input.targetPlatform === undefined
			? undefined
			: validateContentDraftPlatform(input.targetPlatform, "targetPlatform");
	if (targetPlatform !== undefined && isErr(targetPlatform)) return targetPlatform;
	return ok({
		snapshotId: snapshotId.value,
		...(targetPlatform !== undefined && { targetPlatform: targetPlatform.value }),
	});
}

function validatePerformanceFeedbackFilters(
	filters: ContentPerformanceFeedbackFilters,
): CreatorResult<ContentPerformanceFeedbackFilters> {
	const target = validatePerformanceFeedbackTargetFilters(filters);
	if (isErr(target)) return target;
	const dimensions = validatePerformanceFeedbackDimensionFilters(filters);
	if (isErr(dimensions)) return dimensions;
	const dates = validatePerformanceFeedbackDateFilters(filters);
	if (isErr(dates)) return dates;
	return ok({
		...target.value,
		...dimensions.value,
		...dates.value,
	});
}

function validatePerformanceFeedbackTargetFilters(
	filters: ContentPerformanceFeedbackFilters,
): CreatorResult<
	Pick<
		ContentPerformanceFeedbackFilters,
		"targetType" | "targetId" | "contentIdeaId" | "contentDraftId" | "contentSeriesId"
	>
> {
	const targetType = validateOptionalPerformanceFeedbackTargetType(filters.targetType);
	if (isErr(targetType)) return targetType;
	const targetId = normalizeOptionalShortText(filters.targetId, "targetId", 255);
	if (isErr(targetId)) return targetId;
	const contentIdeaId = normalizeOptionalId(filters.contentIdeaId, "contentIdeaId");
	if (isErr(contentIdeaId)) return contentIdeaId;
	const contentDraftId = normalizeOptionalId(filters.contentDraftId, "contentDraftId");
	if (isErr(contentDraftId)) return contentDraftId;
	const contentSeriesId = normalizeOptionalId(filters.contentSeriesId, "contentSeriesId");
	if (isErr(contentSeriesId)) return contentSeriesId;
	return ok({
		...(targetType.value !== undefined && { targetType: targetType.value }),
		...(targetId.value !== null && { targetId: targetId.value }),
		...(contentIdeaId.value !== null && { contentIdeaId: contentIdeaId.value }),
		...(contentDraftId.value !== null && { contentDraftId: contentDraftId.value }),
		...(contentSeriesId.value !== null && { contentSeriesId: contentSeriesId.value }),
	});
}

function validatePerformanceFeedbackDimensionFilters(
	filters: ContentPerformanceFeedbackFilters,
): CreatorResult<
	Pick<
		ContentPerformanceFeedbackFilters,
		"topicId" | "claimId" | "evidenceId" | "angleType" | "platform" | "format" | "source"
	>
> {
	const topicId = normalizeOptionalId(filters.topicId, "topicId");
	if (isErr(topicId)) return topicId;
	const claimId = normalizeOptionalId(filters.claimId, "claimId");
	if (isErr(claimId)) return claimId;
	const evidenceId = normalizeOptionalId(filters.evidenceId, "evidenceId");
	if (isErr(evidenceId)) return evidenceId;
	const angleType = validateOptionalAngleTypeFilter(filters.angleType);
	if (isErr(angleType)) return angleType;
	const platform = validateOptionalPlatformFilter(filters.platform);
	if (isErr(platform)) return platform;
	const format = validateOptionalFormatFilter(filters.format);
	if (isErr(format)) return format;
	const source = validateOptionalPerformanceFeedbackSource(filters.source);
	if (isErr(source)) return source;
	return ok({
		...(topicId.value !== null && { topicId: topicId.value }),
		...(claimId.value !== null && { claimId: claimId.value }),
		...(evidenceId.value !== null && { evidenceId: evidenceId.value }),
		...(angleType.value !== undefined && { angleType: angleType.value }),
		...(platform.value !== undefined && { platform: platform.value }),
		...(format.value !== undefined && { format: format.value }),
		...(source.value !== undefined && { source: source.value }),
	});
}

function validatePerformanceFeedbackDateFilters(
	filters: ContentPerformanceFeedbackFilters,
): CreatorResult<Pick<ContentPerformanceFeedbackFilters, "occurredFrom" | "occurredTo">> {
	const occurredFrom = normalizeOptionalDate(filters.occurredFrom, "occurredFrom");
	if (isErr(occurredFrom)) return occurredFrom;
	const occurredTo = normalizeOptionalDate(filters.occurredTo, "occurredTo");
	if (isErr(occurredTo)) return occurredTo;
	if (
		occurredFrom.value !== undefined &&
		occurredTo.value !== undefined &&
		occurredFrom.value > occurredTo.value
	) {
		return err(invalidData("occurredFrom must be before occurredTo."));
	}
	return ok({
		...(occurredFrom.value !== undefined && { occurredFrom: occurredFrom.value }),
		...(occurredTo.value !== undefined && { occurredTo: occurredTo.value }),
	});
}

function validateAddPerformanceFeedbackInput(
	input: AddPerformanceFeedbackInput,
): CreatorResult<NormalizedPerformanceFeedbackInput> {
	const target = validatePerformanceFeedbackTargetReference(input);
	if (isErr(target)) return target;
	const dimensions = validatePerformanceFeedbackDimensions(input);
	if (isErr(dimensions)) return dimensions;
	const metrics = validatePerformanceFeedbackMetrics(input);
	if (isErr(metrics)) return metrics;
	const note = normalizeOptionalShortText(
		input.qualitativeNote ?? undefined,
		"qualitativeNote",
		4000,
	);
	if (isErr(note)) return note;
	const platformUrl = normalizeOptionalUrl(input.platformUrl ?? undefined, "platformUrl");
	if (isErr(platformUrl)) return platformUrl;
	const occurredAt =
		input.occurredAt === undefined
			? ok(new Date())
			: normalizeRequiredDate(input.occurredAt, "occurredAt");
	if (isErr(occurredAt)) return occurredAt;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	const source =
		input.source === undefined
			? ok(PerformanceFeedbackSource.manual)
			: validatePerformanceFeedbackSource(input.source);
	if (isErr(source)) return source;
	return ok({
		...target.value,
		...dimensions.value,
		...metrics.value,
		source: source.value,
		occurredAt: occurredAt.value,
		platformUrl: platformUrl.value,
		qualitativeNote: note.value,
		metadata: input.metadata ?? {},
		actorId: actorId.value,
	});
}

function validatePerformanceFeedbackTargetReference(
	input: Pick<AddPerformanceFeedbackInput, "targetType" | "targetId">,
): CreatorResult<Pick<NormalizedPerformanceFeedbackInput, "targetType" | "targetId">> {
	const targetType = validatePerformanceFeedbackTargetType(input.targetType);
	if (isErr(targetType)) return targetType;
	const targetId = normalizeId(input.targetId, "targetId");
	if (isErr(targetId)) return targetId;
	return ok({ targetType: targetType.value, targetId: targetId.value });
}

function validatePerformanceFeedbackDimensions(
	input: AddPerformanceFeedbackInput,
): CreatorResult<
	Pick<
		NormalizedPerformanceFeedbackInput,
		| "platform"
		| "format"
		| "angleType"
		| "contentSeriesId"
		| "topicIds"
		| "claimIds"
		| "evidenceIds"
	>
> {
	const platform =
		input.platform === undefined
			? undefined
			: validateContentDraftPlatform(input.platform, "platform");
	if (platform !== undefined && isErr(platform)) return platform;
	const format = validateContentDraftFormat(input.format);
	if (isErr(format)) return format;
	const angleType = validateOptionalAngleType(input.angleType);
	if (isErr(angleType)) return angleType;
	const contentSeriesId =
		input.contentSeriesId === undefined || input.contentSeriesId === null
			? ok(null)
			: normalizeOptionalId(input.contentSeriesId, "contentSeriesId");
	if (isErr(contentSeriesId)) return contentSeriesId;
	return ok({
		...(platform !== undefined && { platform: platform.value }),
		...(format.value !== undefined && { format: format.value }),
		...(angleType.value !== undefined && { angleType: angleType.value }),
		contentSeriesId: contentSeriesId.value,
		topicIds: uniqueStrings(input.topicIds ?? []),
		claimIds: uniqueStrings(input.claimIds ?? []),
		evidenceIds: uniqueStrings(input.evidenceIds ?? []),
	});
}

function validatePerformanceFeedbackMetrics(
	input: AddPerformanceFeedbackInput,
): CreatorResult<
	Pick<
		NormalizedPerformanceFeedbackInput,
		"impressions" | "engagements" | "saves" | "comments" | "replies" | "clicks" | "outcomeScore"
	>
> {
	const impressions = normalizeOptionalMetric(input.impressions, "impressions");
	if (isErr(impressions)) return impressions;
	const engagements = normalizeOptionalMetric(input.engagements, "engagements");
	if (isErr(engagements)) return engagements;
	const saves = normalizeOptionalMetric(input.saves, "saves");
	if (isErr(saves)) return saves;
	const comments = normalizeOptionalMetric(input.comments, "comments");
	if (isErr(comments)) return comments;
	const replies = normalizeOptionalMetric(input.replies, "replies");
	if (isErr(replies)) return replies;
	const clicks = normalizeOptionalMetric(input.clicks, "clicks");
	if (isErr(clicks)) return clicks;
	const outcomeScore = normalizeOptionalScore(input.outcomeScore, "outcomeScore");
	if (isErr(outcomeScore)) return outcomeScore;
	return ok({
		impressions: impressions.value,
		engagements: engagements.value,
		saves: saves.value,
		comments: comments.value,
		replies: replies.value,
		clicks: clicks.value,
		outcomeScore: outcomeScore.value,
	});
}

function validatePerformanceFeedbackTargetType(
	value: PerformanceFeedbackTargetTypeValue,
): CreatorResult<PerformanceFeedbackTargetTypeValue> {
	if (!performanceFeedbackTargetTypeValues.includes(value)) {
		return err(invalidData(`Unsupported Performance Feedback target type: ${value}.`));
	}
	return ok(value);
}

function validatePerformanceFeedbackSource(
	value: PerformanceFeedbackSourceValue,
): CreatorResult<PerformanceFeedbackSourceValue> {
	if (!performanceFeedbackSourceValues.includes(value)) {
		return err(invalidData(`Unsupported Performance Feedback source: ${value}.`));
	}
	return ok(value);
}

function validateOptionalPerformanceFeedbackTargetType(
	value: ContentPerformanceFeedbackFilters["targetType"],
): CreatorResult<ContentPerformanceFeedbackFilters["targetType"] | undefined> {
	if (value === undefined) return ok(undefined);
	const values = Array.isArray(value) ? value : [value];
	const invalid = values.find((item) => !performanceFeedbackTargetTypeValues.includes(item));
	if (invalid !== undefined) {
		return err(invalidData(`Unsupported Performance Feedback target type: ${invalid}.`));
	}
	return ok(value);
}

function validateOptionalPerformanceFeedbackSource(
	value: ContentPerformanceFeedbackFilters["source"],
): CreatorResult<ContentPerformanceFeedbackFilters["source"] | undefined> {
	if (value === undefined) return ok(undefined);
	const values = Array.isArray(value) ? value : [value];
	const invalid = values.find((item) => !performanceFeedbackSourceValues.includes(item));
	if (invalid !== undefined) {
		return err(invalidData(`Unsupported Performance Feedback source: ${invalid}.`));
	}
	return ok(value);
}

function validateOptionalAngleTypeFilter(
	value: ContentPerformanceFeedbackFilters["angleType"],
): CreatorResult<ContentPerformanceFeedbackFilters["angleType"] | undefined> {
	if (value === undefined) return ok(undefined);
	const values = Array.isArray(value) ? value : [value];
	const invalid = values.find((item) => !contentAngleTypeValues.includes(item));
	if (invalid !== undefined) return err(invalidData(`Unsupported angle type: ${invalid}.`));
	return ok(value);
}

function validateOptionalPlatformFilter(
	value: ContentPerformanceFeedbackFilters["platform"],
): CreatorResult<ContentPerformanceFeedbackFilters["platform"] | undefined> {
	if (value === undefined) return ok(undefined);
	const values = Array.isArray(value) ? value : [value];
	const invalid = values.find((item) => !contentDraftPlatformValues.includes(item));
	if (invalid !== undefined) return err(invalidData(`Unsupported platform: ${invalid}.`));
	return ok(value);
}

function validateOptionalFormatFilter(
	value: ContentPerformanceFeedbackFilters["format"],
): CreatorResult<ContentPerformanceFeedbackFilters["format"] | undefined> {
	if (value === undefined) return ok(undefined);
	const values = Array.isArray(value) ? value : [value];
	const invalid = values.find((item) => !contentIdeaFormatValues.includes(item));
	if (invalid !== undefined) return err(invalidData(`Unsupported format: ${invalid}.`));
	return ok(value);
}

function normalizeOptionalMetric(
	value: number | null | undefined,
	label: string,
): CreatorResult<number | null> {
	if (value === null || value === undefined) return ok(null);
	if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
		return err(invalidData(`${label} must be a non-negative integer.`));
	}
	return ok(value);
}

function normalizeOptionalScore(
	value: number | null | undefined,
	label: string,
): CreatorResult<number | null> {
	if (value === null || value === undefined) return ok(null);
	if (!Number.isFinite(value) || value < 0 || value > 1) {
		return err(invalidData(`${label} must be between 0 and 1.`));
	}
	return ok(clampScore(value));
}

function normalizeOptionalUrl(
	value: string | null | undefined,
	label: string,
): CreatorResult<string | null> {
	if (value === null || value === undefined) return ok(null);
	const trimmed = value.trim();
	if (trimmed.length === 0) return ok(null);
	if (trimmed.length > 2000) return err(invalidData(`${label} must be 2000 characters or less.`));
	try {
		return ok(new URL(trimmed).toString());
	} catch {
		return err(invalidData(`${label} must be a valid URL.`));
	}
}

async function resolvePerformanceFeedbackTarget(
	input: NormalizedPerformanceFeedbackInput,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ResolvedPerformanceFeedbackTarget>> {
	if (input.targetType === PerformanceFeedbackTargetType.publishSnapshot) {
		return resolvePublishSnapshotPerformanceFeedbackTarget(input, creatorRepo);
	}
	if (input.targetType === PerformanceFeedbackTargetType.contentDraft) {
		return resolveDraftPerformanceFeedbackTarget(input, creatorRepo);
	}
	if (input.targetType === PerformanceFeedbackTargetType.contentIdea) {
		return resolveIdeaPerformanceFeedbackTarget(input, creatorRepo);
	}
	if (input.targetType === PerformanceFeedbackTargetType.contentSeries) {
		return resolveSeriesPerformanceFeedbackTarget(input, creatorRepo);
	}
	if (input.targetType === PerformanceFeedbackTargetType.angle) {
		return resolveAnglePerformanceFeedbackTarget(input);
	}
	if (input.targetType === PerformanceFeedbackTargetType.topic) {
		return ok(buildDirectPerformanceFeedbackTarget(input, { topicIds: [input.targetId] }));
	}
	return ok(buildDirectPerformanceFeedbackTarget(input, { claimIds: [input.targetId] }));
}

async function resolvePublishSnapshotPerformanceFeedbackTarget(
	input: NormalizedPerformanceFeedbackInput,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ResolvedPerformanceFeedbackTarget>> {
	const snapshot = await creatorRepo.findPublishSnapshotById(input.targetId);
	if (isErr(snapshot)) return snapshot;
	if (snapshot.value === null) return err(notFound("Publish snapshot not found."));
	const draft = await creatorRepo.findDraftById(snapshot.value.contentDraftId);
	if (isErr(draft)) return draft;
	if (draft.value === null) return err(notFound("Content Draft not found."));
	const seriesId =
		input.contentSeriesId ??
		(await findSeriesIdForSource(creatorRepo, "content_draft", draft.value.draft.id));
	return ok({
		targetType: input.targetType,
		targetId: snapshot.value.id,
		publishSnapshotId: snapshot.value.id,
		contentIdeaId: snapshot.value.contentIdeaId,
		contentDraftId: snapshot.value.contentDraftId,
		contentSeriesId: seriesId,
		topicIds: mergeIds(
			input.topicIds,
			draftGroundingIds(draft.value, ContentDraftGroundingType.Topic),
		),
		claimIds: mergeIds(
			input.claimIds,
			draftGroundingIds(draft.value, ContentDraftGroundingType.Claim),
		),
		evidenceIds: mergeIds(
			input.evidenceIds,
			draftGroundingIds(draft.value, ContentDraftGroundingType.Evidence),
		),
		angleType: input.angleType ?? draft.value.draft.angleType,
		platform: input.platform ?? snapshot.value.targetPlatform,
		format: input.format ?? draft.value.draft.targetFormat,
		sourceDraft: draft.value,
	});
}

async function resolveDraftPerformanceFeedbackTarget(
	input: NormalizedPerformanceFeedbackInput,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ResolvedPerformanceFeedbackTarget>> {
	const draft = await creatorRepo.findDraftById(input.targetId);
	if (isErr(draft)) return draft;
	if (draft.value === null) return err(notFound("Content Draft not found."));
	const seriesId =
		input.contentSeriesId ??
		(await findSeriesIdForSource(creatorRepo, "content_draft", draft.value.draft.id));
	return ok({
		targetType: input.targetType,
		targetId: draft.value.draft.id,
		publishSnapshotId: null,
		contentIdeaId: draft.value.draft.contentIdeaId,
		contentDraftId: draft.value.draft.id,
		contentSeriesId: seriesId,
		topicIds: mergeIds(
			input.topicIds,
			draftGroundingIds(draft.value, ContentDraftGroundingType.Topic),
		),
		claimIds: mergeIds(
			input.claimIds,
			draftGroundingIds(draft.value, ContentDraftGroundingType.Claim),
		),
		evidenceIds: mergeIds(
			input.evidenceIds,
			draftGroundingIds(draft.value, ContentDraftGroundingType.Evidence),
		),
		angleType: input.angleType ?? draft.value.draft.angleType,
		platform: input.platform ?? draft.value.draft.targetPlatform,
		format: input.format ?? draft.value.draft.targetFormat,
		sourceDraft: draft.value,
	});
}

async function resolveIdeaPerformanceFeedbackTarget(
	input: NormalizedPerformanceFeedbackInput,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ResolvedPerformanceFeedbackTarget>> {
	const idea = await creatorRepo.findIdeaById(input.targetId);
	if (isErr(idea)) return idea;
	if (idea.value === null) return err(notFound("Content Idea not found."));
	const seriesId =
		input.contentSeriesId ??
		(await findSeriesIdForSource(creatorRepo, "content_idea", idea.value.idea.id));
	return ok({
		targetType: input.targetType,
		targetId: idea.value.idea.id,
		publishSnapshotId: null,
		contentIdeaId: idea.value.idea.id,
		contentDraftId: null,
		contentSeriesId: seriesId,
		topicIds: mergeIds(
			input.topicIds,
			findGroundingIds(idea.value, ContentIdeaGroundingType.Topic),
		),
		claimIds: mergeIds(
			input.claimIds,
			findGroundingIds(idea.value, ContentIdeaGroundingType.Claim),
		),
		evidenceIds: mergeIds(
			input.evidenceIds,
			findGroundingIds(idea.value, ContentIdeaGroundingType.Evidence),
		),
		angleType: input.angleType ?? idea.value.idea.angleType,
		platform: input.platform ?? platformForFormat(idea.value.idea.targetFormat),
		format: input.format ?? idea.value.idea.targetFormat,
		sourceIdea: idea.value,
	});
}

async function resolveSeriesPerformanceFeedbackTarget(
	input: NormalizedPerformanceFeedbackInput,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ResolvedPerformanceFeedbackTarget>> {
	const series = await creatorRepo.findContentSeriesById(input.targetId);
	if (isErr(series)) return series;
	if (series.value === null) return err(notFound("Content Series not found."));
	return ok({
		...buildDirectPerformanceFeedbackTarget(input, {}),
		contentSeriesId: series.value.series.id,
	});
}

function resolveAnglePerformanceFeedbackTarget(
	input: NormalizedPerformanceFeedbackInput,
): CreatorResult<ResolvedPerformanceFeedbackTarget> {
	if (!contentAngleTypeValues.includes(input.targetId as ContentAngleType)) {
		return err(invalidData(`Unsupported angle type: ${input.targetId}.`));
	}
	return ok({
		...buildDirectPerformanceFeedbackTarget(input, {}),
		angleType: input.angleType ?? (input.targetId as ContentAngleType),
	});
}

function buildDirectPerformanceFeedbackTarget(
	input: NormalizedPerformanceFeedbackInput,
	ids: {
		readonly topicIds?: readonly string[];
		readonly claimIds?: readonly string[];
		readonly evidenceIds?: readonly string[];
	},
): ResolvedPerformanceFeedbackTarget {
	return {
		targetType: input.targetType,
		targetId: input.targetId,
		publishSnapshotId: null,
		contentIdeaId: null,
		contentDraftId: null,
		contentSeriesId: input.contentSeriesId ?? null,
		topicIds: mergeIds(input.topicIds, ids.topicIds ?? []),
		claimIds: mergeIds(input.claimIds, ids.claimIds ?? []),
		evidenceIds: mergeIds(input.evidenceIds, ids.evidenceIds ?? []),
		angleType: input.angleType ?? null,
		platform: input.platform ?? null,
		format: input.format ?? null,
	};
}

function buildPerformanceFeedbackInsert(
	input: NormalizedPerformanceFeedbackInput,
	target: ResolvedPerformanceFeedbackTarget,
	signal: ReturnType<typeof evaluatePerformanceFeedbackSignal>,
): NewContentPerformanceFeedback {
	return {
		source: input.source,
		targetType: target.targetType,
		targetId: target.targetId,
		publishSnapshotId: target.publishSnapshotId,
		contentIdeaId: target.contentIdeaId,
		contentDraftId: target.contentDraftId,
		contentSeriesId: target.contentSeriesId,
		topicIds: target.topicIds,
		claimIds: target.claimIds,
		evidenceIds: target.evidenceIds,
		angleType: target.angleType,
		platform: target.platform,
		format: target.format,
		impressions: input.impressions,
		engagements: input.engagements,
		saves: input.saves,
		comments: input.comments,
		replies: input.replies,
		clicks: input.clicks,
		platformUrl: input.platformUrl,
		qualitativeNote: input.qualitativeNote,
		outcomeScore: signal.outcomeScore,
		occurredAt: input.occurredAt,
		metadata: {
			...input.metadata,
			signalStrength: signal.signalStrength,
			recommendationWeight: signal.recommendationWeight,
			rates: {
				engagementRate: signal.engagementRate,
				saveRate: signal.saveRate,
				conversationRate: signal.conversationRate,
				clickRate: signal.clickRate,
			},
			warnings: signal.warnings,
			...(input.actorId !== null && { actorId: input.actorId }),
		},
	};
}

async function refreshContentMemoryFromPerformanceFeedback(
	target: ResolvedPerformanceFeedbackTarget,
	feedback: ContentPerformanceFeedback,
	deps: CreatorReadDeps,
): Promise<CreatorResult<ContentMemoryItem | null>> {
	if (target.sourceDraft !== undefined) {
		return refreshDraftMemoryFromFeedback(target.sourceDraft, feedback, deps.creatorRepo);
	}
	if (target.sourceIdea !== undefined) {
		return refreshIdeaMemoryFromFeedback(target.sourceIdea, feedback, deps.creatorRepo);
	}
	return ok(null);
}

async function refreshIdeaMemoryFromFeedback(
	idea: ContentIdeaWithGrounding,
	feedback: ContentPerformanceFeedback,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentMemoryItem>> {
	const item = buildContentMemoryItem(idea);
	return creatorRepo.upsertContentMemoryItem({
		...item,
		metadata: {
			...item.metadata,
			performanceFeedback: buildContentMemoryFeedbackSnapshot(feedback),
		},
		lastUsedAt: feedback.occurredAt,
	});
}

async function refreshDraftMemoryFromFeedback(
	draft: ContentDraftWithGrounding,
	feedback: ContentPerformanceFeedback,
	creatorRepo: ICreatorRepository,
): Promise<CreatorResult<ContentMemoryItem>> {
	const item = buildDraftMemoryItem(draft);
	return creatorRepo.upsertContentMemoryItem({
		...item,
		metadata: {
			...item.metadata,
			performanceFeedback: buildContentMemoryFeedbackSnapshot(feedback),
		},
		lastUsedAt: feedback.occurredAt,
	});
}

function buildContentMemoryFeedbackSnapshot(
	feedback: ContentPerformanceFeedback,
): Record<string, unknown> {
	return {
		lastFeedbackId: feedback.id,
		lastFeedbackAt: feedback.occurredAt.toISOString(),
		lastOutcomeScore: feedback.outcomeScore,
		source: feedback.source,
		platform: feedback.platform,
		format: feedback.format,
	};
}

async function findSeriesIdForSource(
	creatorRepo: ICreatorRepository,
	itemType: ContentSeriesItemType,
	itemId: string,
): Promise<string | null> {
	const result = await creatorRepo.findContentSeries({ limit: 200, offset: 0 });
	if (isErr(result)) return null;
	for (const series of result.value.items) {
		if (series.items.some((item) => item.itemType === itemType && item.itemId === itemId)) {
			return series.series.id;
		}
	}
	return null;
}

function mergeIds(a: readonly string[], b: readonly string[]): readonly string[] {
	return uniqueStrings([...a, ...b]);
}

function buildPerformanceFeedbackSummary(
	items: readonly ContentPerformanceFeedback[],
): PerformanceFeedbackSummary {
	const averageOutcomeScore = averageScore(items.map((item) => item.outcomeScore));
	const byTopic = groupPerformanceFeedback(
		items,
		(item) => item.topicIds,
		(key) => key,
	);
	const byAngle = groupPerformanceFeedback(
		items,
		(item) => (item.angleType === null ? [] : [item.angleType]),
		(key) => key,
	);
	const byPlatform = groupPerformanceFeedback(
		items,
		(item) => (item.platform === null ? [] : [item.platform]),
		(key) => key,
	);
	const byFormat = groupPerformanceFeedback(
		items,
		(item) => (item.format === null ? [] : [item.format]),
		(key) => getDraftFormatLabel(key as (typeof contentDraftFormatValues)[number]),
	);
	const bySeries = groupPerformanceFeedback(
		items,
		(item) => (item.contentSeriesId === null ? [] : [item.contentSeriesId]),
		(key) => key,
	);
	return {
		totalFeedback: items.length,
		averageOutcomeScore,
		byTopic,
		byAngle,
		byPlatform,
		byFormat,
		bySeries,
		recommendations: buildPerformanceFeedbackRecommendations({
			byTopic,
			byAngle,
			byPlatform,
			byFormat,
			bySeries,
		}),
	};
}

function groupPerformanceFeedback(
	items: readonly ContentPerformanceFeedback[],
	keysForItem: (item: ContentPerformanceFeedback) => readonly string[],
	labelForKey: (key: string) => string,
): readonly PerformanceFeedbackGroupSummary[] {
	const groups = new Map<string, ContentPerformanceFeedback[]>();
	for (const item of items) {
		for (const key of keysForItem(item)) {
			groups.set(key, [...(groups.get(key) ?? []), item]);
		}
	}
	return [...groups.entries()]
		.map(([key, group]) => buildPerformanceFeedbackGroupSummary(key, labelForKey(key), group))
		.sort((a, b) => b.averageOutcomeScore - a.averageOutcomeScore || b.count - a.count);
}

function buildPerformanceFeedbackGroupSummary(
	key: string,
	label: string,
	items: readonly ContentPerformanceFeedback[],
): PerformanceFeedbackGroupSummary {
	return {
		key,
		label,
		count: items.length,
		averageOutcomeScore: averageScore(items.map((item) => item.outcomeScore)),
		totalImpressions: sumMetric(items, "impressions"),
		totalEngagements: sumEngagements(items),
		totalSaves: sumMetric(items, "saves"),
		totalComments: sumMetric(items, "comments"),
		totalReplies: sumMetric(items, "replies"),
		totalClicks: sumMetric(items, "clicks"),
	};
}

function buildPerformanceFeedbackRecommendations(groups: {
	readonly byTopic: readonly PerformanceFeedbackGroupSummary[];
	readonly byAngle: readonly PerformanceFeedbackGroupSummary[];
	readonly byPlatform: readonly PerformanceFeedbackGroupSummary[];
	readonly byFormat: readonly PerformanceFeedbackGroupSummary[];
	readonly bySeries: readonly PerformanceFeedbackGroupSummary[];
}): readonly PerformanceFeedbackRecommendation[] {
	return [
		buildTopGroupRecommendation("topic", groups.byTopic, "Expand high-performing topic"),
		buildTopGroupRecommendation("style", groups.byAngle, "Reuse high-performing angle"),
		buildTopGroupRecommendation("format", groups.byFormat, "Run another format experiment"),
		buildTopGroupRecommendation("series", groups.bySeries, "Continue this series arc"),
		buildLowGroupRecommendation(groups.byPlatform),
	].filter((item): item is PerformanceFeedbackRecommendation => item !== null);
}

function buildTopGroupRecommendation(
	kind: PerformanceFeedbackRecommendation["kind"],
	groups: readonly PerformanceFeedbackGroupSummary[],
	label: string,
): PerformanceFeedbackRecommendation | null {
	const top = groups.find((group) => group.averageOutcomeScore >= 0.6);
	if (top === undefined) return null;
	return {
		kind,
		label: `${label}: ${top.label}`,
		rationale: `${top.count} feedback record(s) average ${top.averageOutcomeScore.toFixed(2)} outcome score.`,
		confidence: clampScore(top.averageOutcomeScore),
		targetId: top.key,
	};
}

function buildLowGroupRecommendation(
	groups: readonly PerformanceFeedbackGroupSummary[],
): PerformanceFeedbackRecommendation | null {
	const low = [...groups].reverse().find((group) => group.averageOutcomeScore <= 0.35);
	if (low === undefined) return null;
	return {
		kind: "style",
		label: `Rework platform strategy: ${low.label}`,
		rationale: `${low.label} is averaging ${low.averageOutcomeScore.toFixed(2)} across ${low.count} feedback record(s).`,
		confidence: clampScore(1 - low.averageOutcomeScore),
		targetId: low.key,
	};
}

function averageScore(values: readonly number[]): number {
	if (values.length === 0) return 0;
	return clampScore(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function sumMetric(
	items: readonly ContentPerformanceFeedback[],
	key: "impressions" | "saves" | "comments" | "replies" | "clicks",
): number {
	return items.reduce((sum, item) => sum + (item[key] ?? 0), 0);
}

function sumEngagements(items: readonly ContentPerformanceFeedback[]): number {
	return items.reduce(
		(sum, item) =>
			sum +
			(item.engagements ??
				(item.saves ?? 0) + (item.comments ?? 0) + (item.replies ?? 0) + (item.clicks ?? 0)),
		0,
	);
}

function parsePerformanceFeedbackCsv(csvText: string): CreatorResult<
	readonly {
		readonly row: number;
		readonly input: AddPerformanceFeedbackInput;
	}[]
> {
	const lines = csvText
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
	if (lines.length < 2) {
		return err(invalidData("Performance Feedback CSV must include a header and at least one row."));
	}
	const headerLine = lines[0] ?? "";
	const headers = parseCsvLine(headerLine).map(normalizeCsvHeader);
	const rows = lines.slice(1).map((line, index) => ({
		row: index + 2,
		input: csvRecordToPerformanceFeedbackInput(headers, parseCsvLine(line)),
	}));
	return ok(rows);
}

function csvRecordToPerformanceFeedbackInput(
	headers: readonly string[],
	values: readonly string[],
): AddPerformanceFeedbackInput {
	const record = new Map(headers.map((header, index) => [header, values[index]?.trim() ?? ""]));
	const input: MutableAddPerformanceFeedbackInput = {
		targetType: readCsvField(record, "targettype") as PerformanceFeedbackTargetTypeValue,
		targetId: readCsvField(record, "targetid"),
		topicIds: parseCsvIdList(readOptionalCsvField(record, "topicids")),
		claimIds: parseCsvIdList(readOptionalCsvField(record, "claimids")),
		evidenceIds: parseCsvIdList(readOptionalCsvField(record, "evidenceids")),
	};
	assignOptionalCsvFields(input, record);
	return input;
}

function assignOptionalCsvFields(
	input: MutableAddPerformanceFeedbackInput,
	record: ReadonlyMap<string, string>,
): void {
	const occurredAt = readOptionalCsvField(record, "occurredat");
	if (occurredAt !== undefined) input.occurredAt = occurredAt;
	const platform = readOptionalCsvField(record, "platform");
	if (platform !== undefined) input.platform = platform as ContentDraftPlatformValue;
	const format = readOptionalCsvField(record, "format");
	if (format !== undefined) input.format = format as ContentIdeaFormatValue;
	const angleType = readOptionalCsvField(record, "angletype");
	if (angleType !== undefined) input.angleType = angleType as ContentAngleType;
	const contentSeriesId = readOptionalCsvField(record, "contentseriesid");
	if (contentSeriesId !== undefined) input.contentSeriesId = contentSeriesId;
	assignOptionalCsvMetrics(input, record);
	const platformUrl = readOptionalCsvField(record, "platformurl");
	if (platformUrl !== undefined) input.platformUrl = platformUrl;
	const qualitativeNote = readOptionalCsvField(record, "qualitativenote");
	if (qualitativeNote !== undefined) input.qualitativeNote = qualitativeNote;
}

function assignOptionalCsvMetrics(
	input: MutableAddPerformanceFeedbackInput,
	record: ReadonlyMap<string, string>,
): void {
	const impressions = readOptionalCsvNumber(record, "impressions");
	if (impressions !== undefined) input.impressions = impressions;
	const engagements = readOptionalCsvNumber(record, "engagements");
	if (engagements !== undefined) input.engagements = engagements;
	const saves = readOptionalCsvNumber(record, "saves");
	if (saves !== undefined) input.saves = saves;
	const comments = readOptionalCsvNumber(record, "comments");
	if (comments !== undefined) input.comments = comments;
	const replies = readOptionalCsvNumber(record, "replies");
	if (replies !== undefined) input.replies = replies;
	const clicks = readOptionalCsvNumber(record, "clicks");
	if (clicks !== undefined) input.clicks = clicks;
	const outcomeScore = readOptionalCsvNumber(record, "outcomescore");
	if (outcomeScore !== undefined) input.outcomeScore = outcomeScore;
}

function parseCsvLine(line: string): readonly string[] {
	const values: string[] = [];
	let current = "";
	let quoted = false;
	for (let index = 0; index < line.length; index += 1) {
		const char = line[index];
		const next = line[index + 1];
		if (char === '"' && quoted && next === '"') {
			current += '"';
			index += 1;
			continue;
		}
		if (char === '"') {
			quoted = !quoted;
			continue;
		}
		if (char === "," && !quoted) {
			values.push(current);
			current = "";
			continue;
		}
		current += char;
	}
	values.push(current);
	return values;
}

function normalizeCsvHeader(value: string): string {
	return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function readCsvField(record: ReadonlyMap<string, string>, key: string): string {
	return record.get(key)?.trim() ?? "";
}

function readOptionalCsvField(
	record: ReadonlyMap<string, string>,
	key: string,
): string | undefined {
	const value = readCsvField(record, key);
	return value.length === 0 ? undefined : value;
}

function readOptionalCsvNumber(
	record: ReadonlyMap<string, string>,
	key: string,
): number | undefined {
	const value = readOptionalCsvField(record, key);
	return value === undefined ? undefined : Number(value);
}

function parseCsvIdList(value: string | undefined): readonly string[] {
	if (value === undefined) return [];
	return uniqueStrings(value.split(/[;|]/));
}

function validateContentDraftGenerationInput(input: ContentDraftGenerationInput): CreatorResult<{
	readonly ideaId: string;
	readonly targetFormat?: (typeof contentDraftFormatValues)[number];
	readonly audience?: ContentAudienceValue;
	readonly tone?: ContentToneValue;
	readonly angleType?: ContentAngleType;
	readonly targetLength?: string;
	readonly promptVersion: string;
	readonly actorId?: string;
	readonly regeneratedFromDraftId?: string;
	readonly intentionalContinuationOfMemoryId?: string;
}> {
	const ideaId = normalizeId(input.ideaId, "ideaId");
	if (isErr(ideaId)) return ideaId;
	const options = validateDraftGenerationOptions(input);
	if (isErr(options)) return options;
	const angleType = validateOptionalAngleType(input.angleType);
	if (isErr(angleType)) return angleType;
	return ok({
		ideaId: ideaId.value,
		promptVersion: options.value.promptVersion,
		...(options.value.targetFormat !== undefined && { targetFormat: options.value.targetFormat }),
		...(input.audience !== undefined && { audience: input.audience }),
		...(input.tone !== undefined && { tone: input.tone }),
		...(angleType.value !== undefined && { angleType: angleType.value }),
		...(options.value.targetLength !== undefined && { targetLength: options.value.targetLength }),
		...(options.value.actorId !== undefined && { actorId: options.value.actorId }),
		...(options.value.regeneratedFromDraftId !== undefined && {
			regeneratedFromDraftId: options.value.regeneratedFromDraftId,
		}),
		...(options.value.intentionalContinuationOfMemoryId !== undefined && {
			intentionalContinuationOfMemoryId: options.value.intentionalContinuationOfMemoryId,
		}),
	});
}

function validateDraftGenerationOptions(
	input: ContentDraftGenerationInput,
): CreatorResult<NormalizedDraftGenerationOptions> {
	const promptVersion = normalizeDraftPromptVersion(input.promptVersion);
	if (isErr(promptVersion)) return promptVersion;
	const targetFormat = validateContentDraftFormat(input.targetFormat);
	if (isErr(targetFormat)) return targetFormat;
	const targetLength = normalizeOptionalTargetLength(input.targetLength);
	if (isErr(targetLength)) return targetLength;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	const regeneratedFromDraftId = normalizeOptionalId(
		input.regeneratedFromDraftId,
		"regeneratedFromDraftId",
	);
	if (isErr(regeneratedFromDraftId)) return regeneratedFromDraftId;
	const intentionalContinuationOfMemoryId = normalizeOptionalId(
		input.intentionalContinuationOfMemoryId,
		"intentionalContinuationOfMemoryId",
	);
	if (isErr(intentionalContinuationOfMemoryId)) return intentionalContinuationOfMemoryId;
	return ok({
		promptVersion: promptVersion.value,
		...(targetFormat.value !== undefined && { targetFormat: targetFormat.value }),
		...(targetLength.value !== undefined && { targetLength: targetLength.value }),
		...(actorId.value !== null && { actorId: actorId.value }),
		...(regeneratedFromDraftId.value !== null && {
			regeneratedFromDraftId: regeneratedFromDraftId.value,
		}),
		...(intentionalContinuationOfMemoryId.value !== null && {
			intentionalContinuationOfMemoryId: intentionalContinuationOfMemoryId.value,
		}),
	});
}

function validateOptionalAngleType(
	angleType: ContentAngleType | undefined,
): CreatorResult<ContentAngleType | undefined> {
	if (angleType === undefined) return ok(undefined);
	if (!contentAngleTypeValues.includes(angleType)) {
		return err(invalidData(`Unsupported angle type: ${angleType}.`));
	}
	return ok(angleType);
}

function validateContentDraftRegenerationInput(
	input: ContentDraftRegenerationInput,
): CreatorResult<{
	readonly draftId: string;
	readonly targetFormat?: (typeof contentDraftFormatValues)[number];
	readonly audience?: ContentAudienceValue;
	readonly tone?: ContentToneValue;
	readonly angleType?: ContentAngleType;
	readonly targetLength?: string;
	readonly promptVersion: string;
	readonly actorId?: string;
}> {
	const draftId = normalizeId(input.draftId, "draftId");
	if (isErr(draftId)) return draftId;
	const promptVersion = normalizeDraftPromptVersion(input.promptVersion);
	if (isErr(promptVersion)) return promptVersion;
	const targetFormat = validateContentDraftFormat(input.targetFormat);
	if (isErr(targetFormat)) return targetFormat;
	const targetLength = normalizeOptionalTargetLength(input.targetLength);
	if (isErr(targetLength)) return targetLength;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	if (input.angleType !== undefined && !contentAngleTypeValues.includes(input.angleType)) {
		return err(invalidData(`Unsupported angle type: ${input.angleType}.`));
	}
	return ok({
		draftId: draftId.value,
		promptVersion: promptVersion.value,
		...(targetFormat.value !== undefined && { targetFormat: targetFormat.value }),
		...(input.audience !== undefined && { audience: input.audience }),
		...(input.tone !== undefined && { tone: input.tone }),
		...(input.angleType !== undefined && { angleType: input.angleType }),
		...(targetLength.value !== undefined && { targetLength: targetLength.value }),
		...(actorId.value !== null && { actorId: actorId.value }),
	});
}

function validateContentDraftEditInput(input: ContentDraftEditInput): CreatorResult<{
	readonly draftId: string;
	readonly title?: string;
	readonly body?: string;
	readonly status?: ContentDraftStatusValue;
	readonly changeSummary?: string | null;
	readonly actorId?: string;
}> {
	const draftId = normalizeId(input.draftId, "draftId");
	if (isErr(draftId)) return draftId;
	const title = normalizeOptionalTitle(input.title);
	if (isErr(title)) return title;
	const body = normalizeOptionalBody(input.body);
	if (isErr(body)) return body;
	const status = validateContentDraftStatus(input.status);
	if (isErr(status)) return status;
	const changeSummary = normalizeOptionalShortText(input.changeSummary, "changeSummary", 500);
	if (isErr(changeSummary)) return changeSummary;
	const actorId = normalizeOptionalActorId(input.actorId);
	if (isErr(actorId)) return actorId;
	return ok({
		draftId: draftId.value,
		...(title.value !== undefined && { title: title.value }),
		...(body.value !== undefined && { body: body.value }),
		...(status.value !== undefined && { status: status.value }),
		...(changeSummary.value !== null && { changeSummary: changeSummary.value }),
		...(actorId.value !== null && { actorId: actorId.value }),
	});
}

function validateContentDraftCompareInput(input: ContentDraftCompareInput): CreatorResult<{
	readonly draftId: string;
	readonly baseVersion?: number;
	readonly compareVersion?: number;
}> {
	const draftId = normalizeId(input.draftId, "draftId");
	if (isErr(draftId)) return draftId;
	const baseVersion = normalizeOptionalVersion(input.baseVersion, "baseVersion");
	if (isErr(baseVersion)) return baseVersion;
	const compareVersion = normalizeOptionalVersion(input.compareVersion, "compareVersion");
	if (isErr(compareVersion)) return compareVersion;
	return ok({
		draftId: draftId.value,
		...(baseVersion.value !== undefined && { baseVersion: baseVersion.value }),
		...(compareVersion.value !== undefined && { compareVersion: compareVersion.value }),
	});
}

function validateContentDraftExportInput(input: ContentDraftExportInput): CreatorResult<{
	readonly draftId: string;
	readonly version?: number;
	readonly format: (typeof contentDraftExportFormatValues)[number];
}> {
	const draftId = normalizeId(input.draftId, "draftId");
	if (isErr(draftId)) return draftId;
	const version = normalizeOptionalVersion(input.version, "version");
	if (isErr(version)) return version;
	if (!contentDraftExportFormatValues.includes(input.format)) {
		return err(invalidData(`Unsupported export format: ${input.format}.`));
	}
	return ok({
		draftId: draftId.value,
		format: input.format,
		...(version.value !== undefined && { version: version.value }),
	});
}

function buildDraftRevisionUpdate(
	current: ContentDraftWithGrounding,
	input: {
		readonly title?: string;
		readonly body?: string;
		readonly status?: ContentDraftStatusValue;
		readonly changeSummary?: string | null;
		readonly actorId?: string;
	},
): CreatorResult<ContentDraftRevisionUpdate> {
	const changedFields: string[] = [];
	const update: ContentDraftRevisionUpdate = {
		...(input.title !== undefined && input.title !== current.draft.title && { title: input.title }),
		...(input.body !== undefined && input.body !== current.draft.body && { body: input.body }),
		...(input.status !== undefined &&
			input.status !== current.draft.status && { status: input.status }),
		actorId: input.actorId ?? null,
		changeSummary: input.changeSummary ?? null,
	};
	if (update.title !== undefined) changedFields.push("title");
	if (update.body !== undefined) changedFields.push("body");
	if (update.status !== undefined) changedFields.push("status");
	if (changedFields.length === 0) {
		return err(invalidData("Draft edit must change title, body, or status."));
	}
	const publishingApproval = readRecordMetadata(current.draft.metadata["publishingApproval"]);
	const stalePublishingApproval =
		Object.keys(publishingApproval).length === 0
			? undefined
			: {
					...publishingApproval,
					staleAfterDraftEdit: true,
					staleReason: "Content Draft changed after Publishing Approval snapshot creation.",
					staleChangedFields: changedFields,
				};
	return ok({
		...update,
		metadata: {
			changedFields,
			previousStatus: current.draft.status,
			...(stalePublishingApproval !== undefined && {
				publishingApproval: stalePublishingApproval,
			}),
		},
	});
}

function normalizeLimit(value: number, label: string, max: number): CreatorResult<number> {
	if (!Number.isInteger(value) || value < 1 || value > max) {
		return err(invalidData(`${label} must be an integer from 1 to ${max}.`));
	}
	return ok(value);
}

function normalizeOffset(value: number): CreatorResult<number> {
	if (!Number.isInteger(value) || value < 0) {
		return err(invalidData("offset must be a non-negative integer."));
	}
	return ok(value);
}

function normalizePromptVersion(value: string | undefined): CreatorResult<string> {
	const promptVersion = (value ?? DEFAULT_PROMPT_VERSION).trim();
	if (promptVersion.length === 0 || promptVersion.length > 80) {
		return err(invalidData("promptVersion must be 1 to 80 characters."));
	}
	return ok(promptVersion);
}

function normalizeDraftPromptVersion(value: string | undefined): CreatorResult<string> {
	const promptVersion = (value ?? DEFAULT_DRAFT_PROMPT_VERSION).trim();
	if (promptVersion.length === 0 || promptVersion.length > 80) {
		return err(invalidData("promptVersion must be 1 to 80 characters."));
	}
	return ok(promptVersion);
}

function validateFormats(
	formats: readonly ContentIdeaFormatValue[] | undefined,
): CreatorResult<readonly ContentIdeaFormatValue[] | undefined> {
	if (formats === undefined) return ok(undefined);
	if (formats.length === 0) return err(invalidData("targetFormats cannot be empty."));
	const invalid = formats.find((format) => !contentIdeaFormatValues.includes(format));
	if (invalid !== undefined) return err(invalidData(`Unsupported target format: ${invalid}.`));
	return ok(formats);
}

function validateContentDraftFormat(
	format: (typeof contentDraftFormatValues)[number] | undefined,
): CreatorResult<(typeof contentDraftFormatValues)[number] | undefined> {
	if (format === undefined) return ok(undefined);
	if (!contentDraftFormatValues.includes(format)) {
		return err(invalidData(`Unsupported draft format: ${format}.`));
	}
	return ok(format);
}

function validateContentDraftStatus(
	status: ContentDraftStatusValue | undefined,
): CreatorResult<ContentDraftStatusValue | undefined> {
	if (status === undefined) return ok(undefined);
	if (!contentDraftStatusValues.includes(status)) {
		return err(invalidData(`Unsupported draft status: ${status}.`));
	}
	return ok(status);
}

function validateContentDraftPlatform(
	platform: ContentDraftPlatformValue,
	label: string,
): CreatorResult<ContentDraftPlatformValue> {
	if (
		platform !== ContentDraftPlatform.LinkedIn &&
		platform !== ContentDraftPlatform.X &&
		platform !== ContentDraftPlatform.Internal
	) {
		return err(invalidData(`Unsupported ${label}: ${platform}.`));
	}
	return ok(platform);
}

function validateOptionalContentDraftPlatformFilter(
	platform: ContentDraftPlatformValue | readonly ContentDraftPlatformValue[] | undefined,
): CreatorResult<ContentDraftPlatformValue | readonly ContentDraftPlatformValue[] | undefined> {
	if (platform === undefined) return ok(undefined);
	const platforms = Array.isArray(platform) ? platform : [platform];
	for (const item of platforms) {
		const valid = validateContentDraftPlatform(item, "targetPlatform");
		if (isErr(valid)) return valid;
	}
	return ok(platform);
}

function validateOptionalPublishSnapshotStatusFilter(
	status: PublishSnapshotFilters["status"],
): CreatorResult<PublishSnapshotFilters["status"]> {
	if (status === undefined) return ok(undefined);
	const statuses = Array.isArray(status) ? status : [status];
	const invalid = statuses.find((item) => !publishSnapshotStatusValues.includes(item));
	if (invalid !== undefined)
		return err(invalidData(`Unsupported publish snapshot status: ${invalid}.`));
	return ok(status);
}

function validateOptionalPublishingJobStatusFilter(
	status: PublishingJobFilters["status"],
): CreatorResult<PublishingJobFilters["status"]> {
	if (status === undefined) return ok(undefined);
	const statuses = Array.isArray(status) ? status : [status];
	const invalid = statuses.find((item) => !publishingJobStatusValues.includes(item));
	if (invalid !== undefined) {
		return err(invalidData(`Unsupported publishing job status: ${invalid}.`));
	}
	return ok(status);
}

function validateOptionalPublishingPlatformConnectionStatusFilter(
	status: PublishingPlatformAccountFilters["connectionStatus"],
): CreatorResult<PublishingPlatformAccountFilters["connectionStatus"]> {
	if (status === undefined) return ok(undefined);
	const statuses = Array.isArray(status) ? status : [status];
	const invalid = statuses.find((item) => !publishingPlatformConnectionStatusValues.includes(item));
	if (invalid !== undefined) {
		return err(invalidData(`Unsupported publishing platform connection status: ${invalid}.`));
	}
	return ok(status);
}

function validateContentSeriesStatus(
	status: ContentSeriesStatus,
): CreatorResult<ContentSeriesStatus> {
	if (!contentSeriesStatusValues.includes(status)) {
		return err(invalidData(`Unsupported Content Series status: ${status}.`));
	}
	return ok(status);
}

function validateContentCalendarStatus(
	status: ContentCalendarStatusValue,
): CreatorResult<ContentCalendarStatusValue> {
	if (!contentCalendarStatusValues.includes(status)) {
		return err(invalidData(`Unsupported Content Calendar status: ${status}.`));
	}
	return ok(status);
}

function validateContentCalendarApprovalState(
	approvalState: ContentCalendarApprovalStateValue,
): CreatorResult<ContentCalendarApprovalStateValue> {
	if (!contentCalendarApprovalStateValues.includes(approvalState)) {
		return err(invalidData(`Unsupported Content Calendar approval state: ${approvalState}.`));
	}
	return ok(approvalState);
}

function validateContentAudience(
	audience: ContentAudienceValue,
	label: string,
): CreatorResult<ContentAudienceValue> {
	if (!contentAudienceValues.includes(audience)) {
		return err(invalidData(`Unsupported ${label}: ${audience}.`));
	}
	return ok(audience);
}

function resolveContentDraftFormat(
	requested: (typeof contentDraftFormatValues)[number] | undefined,
	ideaFormat: ContentIdeaFormatValue,
): CreatorResult<(typeof contentDraftFormatValues)[number]> {
	if (requested !== undefined) return ok(requested);
	if (contentDraftFormatValues.includes(ideaFormat as (typeof contentDraftFormatValues)[number])) {
		return ok(ideaFormat as (typeof contentDraftFormatValues)[number]);
	}
	return err(invalidData("targetFormat is required when the Content Idea format is unsupported."));
}

function platformForFormat(
	format: (typeof contentDraftFormatValues)[number],
): ContentDraftPlatformValue {
	if (!socialDraftFormatValues.includes(format as (typeof socialDraftFormatValues)[number])) {
		return ContentDraftPlatform.Internal;
	}
	return format === ContentIdeaFormat.LinkedInPost
		? ContentDraftPlatform.LinkedIn
		: ContentDraftPlatform.X;
}

function getDraftFormatLabel(format: (typeof contentDraftFormatValues)[number]): string {
	if (format === ContentIdeaFormat.LinkedInPost) return "LinkedIn post";
	if (format === ContentIdeaFormat.XPost) return "X/Twitter post";
	if (format === ContentIdeaFormat.XThread) return "X/Twitter thread";
	if (format === ContentIdeaFormat.LongFormArticleOutline) return "long-form article";
	if (format === ContentIdeaFormat.InternalTrainingOutline) return "internal training";
	if (format === ContentIdeaFormat.ConferenceTalkOutline) return "conference talk";
	if (format === ContentIdeaFormat.PresentationNarrative) return "presentation narrative";
	return "slide-by-slide outline";
}

function normalizeId(value: string, label: string): CreatorResult<string> {
	const id = value.trim();
	if (id.length === 0) return err(invalidData(`${label} is required.`));
	return ok(id);
}

function normalizeOptionalId(
	value: string | undefined,
	label: string,
): CreatorResult<string | null> {
	if (value === undefined) return ok(null);
	return normalizeId(value, label);
}

function normalizeRequiredDate(value: Date | string, label: string): CreatorResult<Date> {
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return err(invalidData(`${label} must be a valid date.`));
	return ok(date);
}

function normalizeOptionalDate(
	value: Date | string | undefined,
	label: string,
): CreatorResult<Date | undefined> {
	if (value === undefined) return ok(undefined);
	return normalizeRequiredDate(value, label);
}

function normalizeRequiredNote(value: string | undefined, label: string): CreatorResult<string> {
	const note = value?.trim() ?? "";
	if (note.length === 0) return err(invalidData(`${label} note is required.`));
	if (note.length > 2000) return err(invalidData(`${label} note must be 2000 characters or less.`));
	return ok(note);
}

function normalizeOptionalNote(value: string | undefined): CreatorResult<string | null> {
	if (value === undefined) return ok(null);
	const note = value.trim();
	if (note.length === 0) return ok(null);
	if (note.length > 2000) return err(invalidData("note must be 2000 characters or less."));
	return ok(note);
}

function normalizeOptionalTargetLength(
	value: string | undefined,
): CreatorResult<string | undefined> {
	if (value === undefined) return ok(undefined);
	const targetLength = value.trim();
	if (targetLength.length === 0) return err(invalidData("targetLength is required when provided."));
	if (targetLength.length > 80)
		return err(invalidData("targetLength must be 80 characters or less."));
	return ok(targetLength);
}

function normalizeRequiredShortText(
	value: string,
	label: string,
	maxLength: number,
): CreatorResult<string> {
	const text = value.trim();
	if (text.length === 0) return err(invalidData(`${label} is required.`));
	if (text.length > maxLength)
		return err(invalidData(`${label} must be ${maxLength} characters or less.`));
	return ok(text);
}

function normalizePlatformMix(
	value: readonly string[] | undefined,
): CreatorResult<readonly string[]> {
	if (value === undefined) return ok([]);
	if (value.length > 12) return err(invalidData("platformMix can include at most 12 platforms."));
	const platforms = uniqueStrings(
		value.map((item) => item.trim()).filter((item) => item.length > 0),
	);
	if (platforms.some((item) => item.length > 80)) {
		return err(invalidData("platformMix entries must be 80 characters or less."));
	}
	return ok(platforms);
}

function normalizeOptionalTitle(value: string | undefined): CreatorResult<string | undefined> {
	if (value === undefined) return ok(undefined);
	const title = normalizeContentIdeaTitle(value);
	if (title.length < 3) return err(invalidData("title must be at least 3 characters."));
	if (title.length > 240) return err(invalidData("title must be 240 characters or less."));
	return ok(title);
}

function normalizeOptionalBody(value: string | undefined): CreatorResult<string | undefined> {
	if (value === undefined) return ok(undefined);
	const body = value.trim();
	if (body.length === 0) return err(invalidData("body is required when provided."));
	if (body.length > 12000) return err(invalidData("body must be 12000 characters or less."));
	return ok(body);
}

function normalizeOptionalShortText(
	value: string | undefined,
	label: string,
	maxLength: number,
): CreatorResult<string | null> {
	if (value === undefined) return ok(null);
	const text = value.trim();
	if (text.length === 0) return ok(null);
	if (text.length > maxLength)
		return err(invalidData(`${label} must be ${maxLength} characters or less.`));
	return ok(text);
}

function normalizeMediaRefs(
	value: readonly string[] | undefined,
): CreatorResult<readonly string[]> {
	if (value === undefined) return ok([]);
	if (value.length > 20) return err(invalidData("mediaRefs can include at most 20 items."));
	const refs = uniqueStrings(value.map((item) => item.trim()).filter((item) => item.length > 0));
	const tooLong = refs.find((item) => item.length > 2000);
	if (tooLong !== undefined)
		return err(invalidData("mediaRefs entries must be 2000 characters or less."));
	return ok(refs);
}

function normalizeOptionalVersion(
	value: number | undefined,
	label: string,
): CreatorResult<number | undefined> {
	if (value === undefined) return ok(undefined);
	if (!Number.isInteger(value) || value < 1) {
		return err(invalidData(`${label} must be a positive integer.`));
	}
	return ok(value);
}

function normalizeOptionalActorId(value: string | undefined): CreatorResult<string | null> {
	if (value === undefined) return ok(null);
	const actorId = value.trim();
	if (actorId.length === 0) return ok(null);
	if (actorId.length > 120) return err(invalidData("actorId must be 120 characters or less."));
	return ok(actorId);
}

function createGenerationBatchId(): string {
	return `idea_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function createDraftGenerationBatchId(): string {
	return `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function notFound(message: string): DatabaseError {
	return { code: "NOT_FOUND", message };
}

function invalidData(message: string): DatabaseError {
	return { code: "INVALID_DATA", message };
}

function formatPortError(error: unknown): string {
	if (typeof error === "object" && error !== null && "message" in error) {
		const message = (error as { readonly message?: unknown }).message;
		if (typeof message === "string" && message.trim().length > 0) return message;
	}
	return "unknown error";
}

const stringArraySchema: JSONSchema = { type: "array", items: { type: "string" } };

const ideaGenerationJsonSchema: JSONSchema = {
	type: "object",
	required: ["ideas"],
	properties: {
		ideas: {
			type: "array",
			items: {
				type: "object",
				required: [
					"title",
					"thesis",
					"rationale",
					"targetFormat",
					"audience",
					"tone",
					"angleType",
					"claimIds",
					"evidenceIds",
					"insightIds",
					"usefulness",
				],
				properties: {
					title: { type: "string" },
					thesis: { type: "string" },
					rationale: { type: "string" },
					targetFormat: { type: "string", enum: contentIdeaFormatValues },
					audience: { type: "string", enum: contentAudienceValues },
					tone: { type: "string", enum: contentToneValues },
					angleType: { type: "string", enum: contentAngleTypeValues },
					targetLength: { type: "string" },
					claimIds: stringArraySchema,
					evidenceIds: stringArraySchema,
					insightIds: stringArraySchema,
					usefulness: { type: "number" },
					groundingSummary: { type: "string" },
				},
			},
		},
	},
};

const draftSectionJsonSchema: JSONSchema = {
	type: "object",
	required: ["label", "text", "sourceBacked"],
	properties: {
		label: { type: "string" },
		text: { type: "string" },
		sourceBacked: { type: "boolean" },
	},
};

const draftGenerationJsonSchema: JSONSchema = {
	type: "object",
	required: ["draft"],
	properties: {
		draft: {
			type: "object",
			required: ["title", "body", "angleSummary", "sourceBackedClaims", "speculativeCommentary"],
			properties: {
				title: { type: "string" },
				body: { type: "string" },
				angleSummary: { type: "string" },
				sourceBackedClaims: stringArraySchema,
				speculativeCommentary: stringArraySchema,
				sections: {
					type: "array",
					items: draftSectionJsonSchema,
				},
				warnings: stringArraySchema,
			},
		},
	},
};
