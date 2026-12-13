/**
 * PostgreSQL Repository Exports
 *
 * All repository interfaces and factory functions for database operations.
 */

// Types
export type {
	PaginationParams,
	PaginatedResult,
	SortDirection,
	RepositoryResult,
	Repository,
} from "./types.ts";

// Re-export DatabaseError for consumers
export type { DatabaseError } from "../errors.ts";

// Document Repository
export {
	createDocumentRepository,
	type IDocumentRepository,
	type DocumentFilters,
	type DocumentSortOptions,
	type DocumentStatus,
	type DocumentCategory,
	type DocumentLocation,
	type DocumentModality,
} from "./documents.ts";

// Source Profile Repository
export {
	createSourceProfileRepository,
	type ISourceProfileRepository,
	type SourceProfileFilters,
	type SourceProfileTrust,
	type SourceProfileClaimPolicy,
} from "./source-profiles.ts";

// Source Asset Repository
export { createSourceAssetRepository, type ISourceAssetRepository } from "./source-assets.ts";

// Synthesis Repository
export {
	createSynthesisRepository,
	type ClaimMergeInput,
	type ClaimMergeResult,
	type ClaimTrustStateUpdateInput,
	type ClaimTrustStateUpdateResult,
	type ClaimWithEvidence,
	type HighValueTopicFilters,
	type ISynthesisRepository,
	type NewClaimWithEvidence,
	type NewSynthesisInsightWithEvidence,
	type SynthesisFilters,
	type SynthesisInsightFilters,
	type SynthesisInsightWithEvidence,
	type TopicPageListItem,
	type TopicRefreshStateUpdate,
	type TopicScoringUpdate,
	type TopicPageWithContent,
} from "./synthesis.ts";

// Creator Repository
export {
	createCreatorRepository,
	type ContentIdeaFilters,
	type ContentIdeaLifecycleUpdate,
	type ContentDraftFilters,
	type ContentDraftPlanningUpdate,
	type ContentDraftRevisionUpdate,
	type ContentCalendarFilters,
	type ContentCalendarItemUpdate,
	type ContentMemoryFilters,
	type ContentPerformanceFeedbackFilters,
	type PublishingPlatformAccountFilters,
	type PublishSnapshotCancellationUpdate,
	type PublishSnapshotFilters,
	type PublishSnapshotWithAudit,
	type NewPublishingAuditEventInput,
	type PublishingJobFilters,
	type PublishingJobClaimConditions,
	type PublishingJobUpdate,
	type PublishingJobWithEvents,
	type NewPublishingJobEventInput,
	type ContentSeriesFilters,
	type ContentSeriesItemInput,
	type ContentSeriesUpdate,
	type ContentSeriesWithItems,
	type ContentIdeaWithGrounding,
	type ContentDraftWithGrounding,
	type ICreatorRepository,
	type NewContentIdeaWithGrounding,
	type NewContentDraftWithGrounding,
	type ResearchRadarFilters,
	type ResearchRadarTaskFilters,
	type ResearchRadarItemUpdate,
} from "./creator.ts";

export { createResearchRadarAutomationRepository } from "./research-radar-automation.ts";

// Gap Queue Repository
export {
	createGapQueueRepository,
	type IGapQueueRepository,
	type GapQueueFilters,
	type GapQueueAutomationRunUpdate,
	type GapQueueStatusUpdate,
	type GapQueueUpsertResult,
} from "./gap-queue.ts";

// Proposal Repository
export { createProposalRepository, type IProposalRepository } from "./proposals.ts";

// Approval Repository
export {
	createApprovalRepository,
	type IApprovalRepository,
	type ApprovalFilters,
	type ApprovalStatus,
} from "./approvals.ts";

// Rejection Repository
export {
	createRejectionRepository,
	type IRejectionRepository,
	type RejectionFilters,
	type CategoryStats,
	type RejectionAnalyticsSummary,
} from "./rejections.ts";

// Run Repository
export {
	createRunRepository,
	type IRunRepository,
	type RunFilters,
	type RunMetrics,
	type RunStatus,
} from "./runs.ts";

// Event Repository
export {
	createEventRepository,
	type IEventRepository,
	type EventFilters,
	type EventType,
} from "./events.ts";

// Decision Records Repository
export {
	createDecisionRecordRepository,
	type IDecisionRecordRepository,
	type DecisionRecordFilters,
} from "./decision-records.ts";

// AI Model Settings Repository
export {
	createAiModelSettingsRepository,
	type IAiModelSettingsRepository,
} from "./ai-model-settings.ts";

// AI Usage Repository
export {
	createAiUsageRepository,
	type IAiUsageRepository,
	type AiUsageFilters,
	type AiUsageStats,
	type OperationStats,
	type ModelStats,
} from "./ai-usage.ts";

export { createCohereMonthlyRequestBudget } from "./cohere-monthly-budget.ts";

// Embeddings Cache Repository
export {
	createEmbeddingsCacheRepository,
	hashContent,
	createTextPreview,
	type IEmbeddingsCacheRepository,
	type CacheLookupResult,
	type BatchCacheLookupResult,
	type CacheStats,
} from "./embeddings-cache.ts";

// Indexing Jobs Repository
export {
	createIndexingJobRepository,
	type IIndexingJobRepository,
	type IndexingJobStatus,
	type IndexingScope,
	type IndexingJobFilter,
	type JobProgressUpdate,
} from "./indexing-jobs.ts";
