/**
 * Repository Ports
 *
 * Re-exports repository interfaces from the clients package.
 * These define the contract for database operations.
 */

import type {
	CorpusCoverageSummary,
	EvidenceLocation,
	GapQueuePriorityFactors,
	SynthesisSourceCoverage,
	TopicHighValueSignals,
	TopicPageSourceQualityStatus,
	TopicPageStructuredContent,
} from "@my-second-brain/domain";
import type { Result } from "@my-second-brain/shared";

// =============================================================================
// Database Error Type (from clients package)
// =============================================================================

/**
 * Database error type (mirrors clients package)
 */
export interface DatabaseError {
	readonly code:
		| "CONNECTION_ERROR"
		| "QUERY_ERROR"
		| "UNIQUE_VIOLATION"
		| "NOT_FOUND"
		| "INVALID_DATA"
		| "TIMEOUT"
		| "UNKNOWN_ERROR"
		| "DATABASE_CONNECTION_ERROR"
		| "DATABASE_QUERY_ERROR"
		| "DUPLICATE_KEY_ERROR"
		| "FOREIGN_KEY_ERROR";
	readonly message: string;
	readonly cause?: unknown;
	readonly operation?: string;
}

/**
 * Repository result type
 */
export type RepositoryResult<T> = Promise<Result<T, DatabaseError>>;

// =============================================================================
// Pagination Types
// =============================================================================

export interface PaginationParams {
	readonly limit: number;
	readonly offset: number;
}

export interface PaginatedResult<T> {
	readonly items: readonly T[];
	readonly total: number;
	readonly limit: number;
	readonly offset: number;
	readonly hasMore: boolean;
}

// =============================================================================
// Document Repository Interface
// =============================================================================

export type DocumentStatus =
	| "queued"
	| "proposing"
	| "awaiting_approval"
	| "committed"
	| "skipped"
	| "error";
export type DocumentProcessingStatus = "queued" | "processing" | "completed" | "failed";
export type DocumentCategory =
	| "article"
	| "email"
	| "rss"
	| "highlight"
	| "note"
	| "pdf"
	| "epub"
	| "tweet"
	| "video"
	| "podcast";
export type DocumentLocation = "new" | "later" | "shortlist" | "archive" | "feed";
export type DocumentModality = "text" | "audio" | "image" | "video" | "document";

export interface Document {
	readonly id: string;
	readonly url: string;
	readonly title: string;
	readonly author: string | null;
	readonly source: string | null;
	readonly category: DocumentCategory;
	readonly location: DocumentLocation;
	readonly modality: DocumentModality;
	readonly modalityMetadata: Record<string, unknown> | null;
	readonly tags: Record<string, string>;
	readonly siteName: string | null;
	readonly wordCount: number | null;
	readonly status: DocumentStatus;
	readonly summary: string | null;
	readonly content: string | null;
	readonly htmlContent: string | null;
	readonly imageUrl: string | null;
	readonly readingProgress: number;
	readonly lastError: string | null;
	readonly processingStatus: DocumentProcessingStatus;
	readonly processingError: string | null;
	readonly processingAttempts: number;
	readonly processingStartedAt: Date | null;
	readonly processingCompletedAt: Date | null;
	readonly processingUpdatedAt: Date;
	readonly savedAt: Date;
	readonly publishedAt: Date | null;
	readonly firstOpenedAt: Date | null;
	readonly lastOpenedAt: Date | null;
	readonly processedAt: Date | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewDocument {
	readonly id: string;
	readonly url: string;
	readonly title: string;
	readonly author?: string | null;
	readonly source?: string | null;
	readonly category: DocumentCategory;
	readonly location: DocumentLocation;
	readonly modality?: DocumentModality;
	readonly modalityMetadata?: Record<string, unknown> | null;
	readonly tags?: Record<string, string>;
	readonly siteName?: string | null;
	readonly wordCount?: number | null;
	readonly summary?: string | null;
	readonly content?: string | null;
	readonly htmlContent?: string | null;
	readonly imageUrl?: string | null;
	readonly readingProgress?: number;
	readonly savedAt: Date;
	readonly publishedAt?: Date | null;
	readonly firstOpenedAt?: Date | null;
	readonly lastOpenedAt?: Date | null;
}

export interface DocumentFilters {
	readonly status?: DocumentStatus | readonly DocumentStatus[];
	readonly processingStatus?: DocumentProcessingStatus | readonly DocumentProcessingStatus[];
	readonly processingUpdatedBefore?: Date;
	readonly processingAttemptsLessThan?: number;
	readonly automaticRepair?: boolean;
	readonly search?: string;
	readonly category?: DocumentCategory | readonly DocumentCategory[];
	readonly location?: DocumentLocation | readonly DocumentLocation[];
	readonly modality?: DocumentModality | readonly DocumentModality[];
	readonly sourceCompleteness?: SourceProfileCompleteness | readonly SourceProfileCompleteness[];
	readonly sourceOrigin?: SourceProfileOrigin | readonly SourceProfileOrigin[];
}

export interface IDocumentRepository {
	findById(id: string): RepositoryResult<Document | null>;
	findAll(
		pagination?: PaginationParams,
		filters?: DocumentFilters,
	): RepositoryResult<PaginatedResult<Document>>;
	findByStatus(
		status: DocumentStatus,
		pagination?: PaginationParams,
	): RepositoryResult<PaginatedResult<Document>>;
	findQueued(limit?: number): RepositoryResult<readonly Document[]>;
	create(data: NewDocument): RepositoryResult<Document>;
	createMany(data: readonly NewDocument[]): RepositoryResult<readonly Document[]>;
	update(id: string, data: Partial<NewDocument>): RepositoryResult<Document | null>;
	updateStatus(
		id: string,
		status: DocumentStatus,
		error?: string,
	): RepositoryResult<Document | null>;
	updateProcessingStatus(
		id: string,
		status: DocumentProcessingStatus,
		error?: string,
	): RepositoryResult<Document | null>;
	updateModalityMetadata(
		id: string,
		modality: DocumentModality,
		modalityMetadata: Record<string, unknown>,
		content?: string,
	): RepositoryResult<Document | null>;
	delete(id: string): RepositoryResult<boolean>;
	countByStatus(): RepositoryResult<Record<DocumentStatus, number>>;
	countByProcessingStatus(): RepositoryResult<Record<DocumentProcessingStatus, number>>;
}

// =============================================================================
// Source Profile Repository Interface
// =============================================================================

export type SourceProfileCompleteness =
	| "complete"
	| "partial"
	| "transcript_only"
	| "metadata_only"
	| "missing_source"
	| "unknown";

export type SourceProfileOrigin =
	| "reader"
	| "readwise"
	| "upload"
	| "url"
	| "podcast"
	| "video"
	| "book_highlights"
	| "chatgpt_to_readwise"
	| "future_connector"
	| "unknown";

export type SourceProfileTrust = "high_intent" | "standard" | "limited" | "unknown";

export type SourceProfileClaimPolicy =
	| "full_synthesis"
	| "limited_synthesis"
	| "metadata_only"
	| "no_claims"
	| "unknown";

export interface SourceProcessingPolicy {
	readonly canUseForSynthesis: boolean;
	readonly canUseForCreator: boolean;
	readonly canUseForPublishing: boolean;
	readonly autoRunnableGapTypes: readonly string[];
	readonly manualGapReasons: readonly string[];
}

export interface SourceProfile {
	readonly id: string;
	readonly documentId: string;
	readonly origin: SourceProfileOrigin;
	readonly completeness: SourceProfileCompleteness;
	readonly trust: SourceProfileTrust;
	readonly claimPolicy: SourceProfileClaimPolicy;
	readonly availableMaterial: readonly string[];
	readonly missingMaterial: readonly string[];
	readonly highIntentSignal: boolean;
	readonly privateSensitive: boolean;
	readonly processingPolicy: SourceProcessingPolicy;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewSourceProfile {
	readonly documentId: string;
	readonly origin: SourceProfileOrigin;
	readonly completeness: SourceProfileCompleteness;
	readonly trust: SourceProfileTrust;
	readonly claimPolicy: SourceProfileClaimPolicy;
	readonly availableMaterial: readonly string[];
	readonly missingMaterial: readonly string[];
	readonly highIntentSignal: boolean;
	readonly privateSensitive: boolean;
	readonly processingPolicy: SourceProcessingPolicy;
}

export interface SourceProfileFilters {
	readonly documentId?: string | readonly string[];
	readonly origin?: SourceProfileOrigin | readonly SourceProfileOrigin[];
	readonly completeness?: SourceProfileCompleteness | readonly SourceProfileCompleteness[];
	readonly privateSensitive?: boolean;
}

export interface ISourceProfileRepository {
	findById(id: string): RepositoryResult<SourceProfile | null>;
	findByDocumentId(documentId: string): RepositoryResult<SourceProfile | null>;
	findByDocumentIds(documentIds: readonly string[]): RepositoryResult<readonly SourceProfile[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: SourceProfileFilters,
	): RepositoryResult<PaginatedResult<SourceProfile>>;
	create(data: NewSourceProfile): RepositoryResult<SourceProfile>;
	upsertForDocument(data: NewSourceProfile): RepositoryResult<SourceProfile>;
	update(
		documentId: string,
		data: Partial<Omit<NewSourceProfile, "documentId">>,
	): RepositoryResult<SourceProfile | null>;
	deleteByDocumentId(documentId: string): RepositoryResult<boolean>;
	countByCompleteness(): RepositoryResult<Record<SourceProfileCompleteness, number>>;
	getCoverageSummary(): RepositoryResult<CorpusCoverageSummary>;
}

// =============================================================================
// Synthesis Repository Interface
// =============================================================================

export type ClaimTrustState =
	| "draft"
	| "supported"
	| "reviewed"
	| "weak"
	| "conflicted"
	| "deprecated";

export type EvidenceExtractionMethod = "ai_extracted" | "manual" | "imported";
export type ClaimReviewEventType = "trust_state_changed" | "claims_merged";
export type SynthesisInsightType = "example" | "open_question" | "tension";
export type TensionKind = "disagreement" | "tradeoff" | "contradiction" | "competing_frame";
export type OpenQuestionStatus = "open" | "resolved" | "dismissed";
export type TopicPageFreshnessStatus = "fresh" | "stale" | "refreshing" | "failed";
export type TopicPageGenerationTrigger = "on_demand" | "manual_refresh" | "workflow_refresh";
export type TopicCanonicalStatus = "candidate" | "canonical" | "frozen" | "merged";
export type TopicRelationType =
	| "alias_of"
	| "narrower_than"
	| "broader_than"
	| "related_to"
	| "close_match"
	| "contradicts";
export type TopicAliasSource = "owner" | "ai" | "observed" | "system";
export type TopicMentionResolutionType =
	| "same_topic"
	| "alias_of"
	| "narrower_than"
	| "broader_than"
	| "related_to"
	| "close_match"
	| "contradicts"
	| "new_topic"
	| "needs_review";

export interface Claim {
	readonly id: string;
	readonly sourceProfileId: string;
	readonly documentId: string;
	readonly statement: string;
	readonly trustState: ClaimTrustState;
	readonly confidence: number;
	readonly sourceCoverage: SynthesisSourceCoverage;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewClaim {
	readonly sourceProfileId: string;
	readonly documentId: string;
	readonly statement: string;
	readonly trustState?: ClaimTrustState;
	readonly confidence: number;
	readonly sourceCoverage: SynthesisSourceCoverage;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly metadata?: Record<string, unknown>;
}

export interface EvidenceRecord {
	readonly id: string;
	readonly sourceProfileId: string;
	readonly documentId: string;
	readonly modality: DocumentModality;
	readonly excerpt: string;
	readonly location: EvidenceLocation;
	readonly extractionMethod: EvidenceExtractionMethod;
	readonly confidence: number;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
}

export interface NewEvidenceRecord {
	readonly sourceProfileId: string;
	readonly documentId: string;
	readonly modality: DocumentModality;
	readonly excerpt: string;
	readonly location: EvidenceLocation;
	readonly extractionMethod: EvidenceExtractionMethod;
	readonly confidence: number;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly metadata?: Record<string, unknown>;
}

export interface ClaimEvidenceLink {
	readonly claimId: string;
	readonly evidenceId: string;
	readonly supportRole: string;
	readonly createdAt: Date;
}

export interface NewClaimEvidenceLink {
	readonly claimId: string;
	readonly evidenceId: string;
	readonly supportRole?: string;
}

export interface ClaimReviewEvent {
	readonly id: string;
	readonly claimId: string;
	readonly eventType: ClaimReviewEventType;
	readonly actorId: string;
	readonly previousTrustState: ClaimTrustState | null;
	readonly newTrustState: ClaimTrustState | null;
	readonly mergedFromClaimId: string | null;
	readonly mergedIntoClaimId: string | null;
	readonly reason: string;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
}

export interface NewClaimReviewEvent {
	readonly claimId: string;
	readonly eventType: ClaimReviewEventType;
	readonly actorId: string;
	readonly previousTrustState?: ClaimTrustState | null;
	readonly newTrustState?: ClaimTrustState | null;
	readonly mergedFromClaimId?: string | null;
	readonly mergedIntoClaimId?: string | null;
	readonly reason: string;
	readonly metadata?: Record<string, unknown>;
}

export interface SynthesisInsight {
	readonly id: string;
	readonly insightType: SynthesisInsightType;
	readonly sourceProfileId: string;
	readonly documentId: string;
	readonly text: string;
	readonly topicLabels: readonly string[];
	readonly confidence: number;
	readonly sourceCoverage: SynthesisSourceCoverage;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly tensionKind: TensionKind | null;
	readonly frameA: string | null;
	readonly frameB: string | null;
	readonly openQuestionStatus: OpenQuestionStatus | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewSynthesisInsight {
	readonly insightType: SynthesisInsightType;
	readonly sourceProfileId: string;
	readonly documentId: string;
	readonly text: string;
	readonly topicLabels?: readonly string[];
	readonly confidence: number;
	readonly sourceCoverage: SynthesisSourceCoverage;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly tensionKind?: TensionKind | null;
	readonly frameA?: string | null;
	readonly frameB?: string | null;
	readonly openQuestionStatus?: OpenQuestionStatus | null;
	readonly metadata?: Record<string, unknown>;
}

export interface SynthesisInsightEvidenceLink {
	readonly insightId: string;
	readonly evidenceId: string;
	readonly supportRole: string;
	readonly createdAt: Date;
}

export interface NewSynthesisInsightEvidenceLink {
	readonly insightId: string;
	readonly evidenceId: string;
	readonly supportRole?: string;
}

export interface SynthesisInsightClaimLink {
	readonly insightId: string;
	readonly claimId: string;
	readonly relationType: string;
	readonly createdAt: Date;
}

export interface NewSynthesisInsightClaimLink {
	readonly insightId: string;
	readonly claimId: string;
	readonly relationType?: string;
}

export interface ClaimWithEvidence {
	readonly claim: Claim;
	readonly evidence: readonly EvidenceRecord[];
}

export interface NewClaimWithEvidence {
	readonly claim: NewClaim;
	readonly evidence: readonly NewEvidenceRecord[];
}

export interface SynthesisInsightWithEvidence {
	readonly insight: SynthesisInsight;
	readonly evidence: readonly EvidenceRecord[];
	readonly claimIds: readonly string[];
}

export interface NewSynthesisInsightWithEvidence {
	readonly insight: NewSynthesisInsight;
	readonly evidence: readonly NewEvidenceRecord[];
	readonly claimIds: readonly string[];
}

export interface SynthesisFilters {
	readonly sourceProfileId?: string;
	readonly documentId?: string;
	readonly trustState?: ClaimTrustState;
}

export interface SynthesisInsightFilters {
	readonly sourceProfileId?: string;
	readonly documentId?: string;
	readonly insightType?: SynthesisInsightType;
}

export interface Topic {
	readonly id: string;
	readonly title: string;
	readonly slug: string;
	readonly description: string | null;
	readonly canonicalStatus: TopicCanonicalStatus;
	readonly strategicPinned: boolean;
	readonly userInterestScore: number;
	readonly creatorRelevanceScore: number;
	readonly highValueScore: number;
	readonly highValueSignals: TopicHighValueSignals;
	readonly isHighValue: boolean;
	readonly freshnessStatus: TopicPageFreshnessStatus;
	readonly staleSince: Date | null;
	readonly staleReason: string | null;
	readonly lastRefreshAt: Date | null;
	readonly lastRefreshReason: string | null;
	readonly nextRefreshAfter: Date | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewTopic {
	readonly title: string;
	readonly slug: string;
	readonly description?: string | null;
	readonly canonicalStatus?: TopicCanonicalStatus;
	readonly strategicPinned?: boolean;
	readonly userInterestScore?: number;
	readonly creatorRelevanceScore?: number;
	readonly highValueScore?: number;
	readonly highValueSignals?: TopicHighValueSignals;
	readonly isHighValue?: boolean;
	readonly freshnessStatus?: TopicPageFreshnessStatus;
	readonly staleSince?: Date | null;
	readonly staleReason?: string | null;
	readonly lastRefreshAt?: Date | null;
	readonly lastRefreshReason?: string | null;
	readonly nextRefreshAfter?: Date | null;
}

export interface TopicAlias {
	readonly id: string;
	readonly topicId: string;
	readonly label: string;
	readonly normalizedLabel: string;
	readonly source: TopicAliasSource;
	readonly confidence: number;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewTopicAlias {
	readonly topicId: string;
	readonly label: string;
	readonly normalizedLabel: string;
	readonly source?: TopicAliasSource;
	readonly confidence?: number;
	readonly metadata?: Record<string, unknown>;
}

export interface TopicRelation {
	readonly id: string;
	readonly sourceTopicId: string;
	readonly targetTopicId: string;
	readonly relationType: TopicRelationType;
	readonly confidence: number;
	readonly method: string;
	readonly evidence: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewTopicRelation {
	readonly sourceTopicId: string;
	readonly targetTopicId: string;
	readonly relationType: TopicRelationType;
	readonly confidence?: number;
	readonly method?: string;
	readonly evidence?: Record<string, unknown>;
}

export interface TopicMention {
	readonly id: string;
	readonly documentId: string;
	readonly sourceProfileId: string | null;
	readonly rawLabel: string;
	readonly normalizedLabel: string;
	readonly resolvedTopicId: string;
	readonly observedTopicId: string | null;
	readonly resolutionType: TopicMentionResolutionType;
	readonly confidence: number;
	readonly method: string;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
}

export interface NewTopicMention {
	readonly documentId: string;
	readonly sourceProfileId?: string | null;
	readonly rawLabel: string;
	readonly normalizedLabel: string;
	readonly resolvedTopicId: string;
	readonly observedTopicId?: string | null;
	readonly resolutionType: TopicMentionResolutionType;
	readonly confidence?: number;
	readonly method?: string;
	readonly metadata?: Record<string, unknown>;
}

export interface TopicAliasWithTopic {
	readonly alias: TopicAlias;
	readonly topic: Topic;
}

export interface TopicRelationWithTopics {
	readonly relation: TopicRelation;
	readonly sourceTopic: Topic;
	readonly targetTopic: Topic;
}

export interface TopicPage {
	readonly id: string;
	readonly topicId: string;
	readonly version: number;
	readonly title: string;
	readonly summary: string;
	readonly structuredContent: TopicPageStructuredContent;
	readonly renderedMarkdown: string;
	readonly sourceQualityStatus: TopicPageSourceQualityStatus;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly generationTrigger: TopicPageGenerationTrigger;
	readonly refreshReason: string;
	readonly previousPageId: string | null;
	readonly generationInputHash: string;
	readonly generatedAt: Date;
	readonly createdAt: Date;
}

export interface NewTopicPage {
	readonly topicId: string;
	readonly title: string;
	readonly summary: string;
	readonly structuredContent: TopicPageStructuredContent;
	readonly renderedMarkdown: string;
	readonly sourceQualityStatus: TopicPageSourceQualityStatus;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly generationTrigger?: TopicPageGenerationTrigger;
	readonly refreshReason?: string;
	readonly previousPageId?: string | null;
	readonly generationInputHash: string;
	readonly generatedAt: Date;
}

export interface TopicPageClaimLink {
	readonly topicPageId: string;
	readonly claimId: string;
	readonly position: number;
	readonly createdAt: Date;
}

export interface NewTopicPageClaimLink {
	readonly topicPageId: string;
	readonly claimId: string;
	readonly position?: number;
}

export interface TopicPageInsightLink {
	readonly topicPageId: string;
	readonly insightId: string;
	readonly position: number;
	readonly createdAt: Date;
}

export interface NewTopicPageInsightLink {
	readonly topicPageId: string;
	readonly insightId: string;
	readonly position?: number;
}

export interface TopicPageWithContent {
	readonly topic: Topic;
	readonly page: TopicPage;
	readonly claims: readonly ClaimWithEvidence[];
	readonly insights: readonly SynthesisInsightWithEvidence[];
}

export interface TopicPageListItem {
	readonly topic: Topic;
	readonly page: TopicPage;
}

export interface TopicScoringUpdate {
	readonly highValueScore: number;
	readonly highValueSignals: TopicHighValueSignals;
	readonly isHighValue: boolean;
	readonly staleReason?: string | null;
}

export interface TopicRefreshStateUpdate {
	readonly topicId: string;
	readonly freshnessStatus: TopicPageFreshnessStatus;
	readonly staleReason?: string | null;
	readonly staleSince?: Date | null;
	readonly lastRefreshAt?: Date | null;
	readonly lastRefreshReason?: string | null;
	readonly nextRefreshAfter?: Date | null;
}

export interface HighValueTopicFilters {
	readonly staleOnly?: boolean;
	readonly dueBefore?: Date;
}

export interface ClaimTrustStateUpdateInput {
	readonly claimId: string;
	readonly trustState: ClaimTrustState;
	readonly actorId: string;
	readonly reason: string;
	readonly metadata?: Record<string, unknown>;
}

export interface ClaimTrustStateUpdateResult {
	readonly claim: Claim;
	readonly event: ClaimReviewEvent;
}

export interface ClaimMergeInput {
	readonly sourceClaimId: string;
	readonly targetClaimId: string;
	readonly actorId: string;
	readonly reason: string;
	readonly metadata?: Record<string, unknown>;
}

export interface ClaimMergeResult {
	readonly sourceClaim: Claim;
	readonly targetClaim: Claim;
	readonly event: ClaimReviewEvent;
	readonly addedEvidenceLinks: number;
	readonly addedInsightLinks: number;
}

export interface ISynthesisRepository {
	upsertTopic(input: NewTopic): RepositoryResult<Topic>;
	findTopicById(topicId: string): RepositoryResult<Topic | null>;
	findTopicBySlug(slug: string): RepositoryResult<Topic | null>;
	findTopics(pagination?: PaginationParams): RepositoryResult<PaginatedResult<Topic>>;
	updateTopicCanonicalStatus(
		topicId: string,
		status: TopicCanonicalStatus,
	): RepositoryResult<Topic | null>;
	upsertTopicAlias(input: NewTopicAlias): RepositoryResult<TopicAlias>;
	findTopicAliasByNormalizedLabel(
		normalizedLabel: string,
	): RepositoryResult<TopicAliasWithTopic | null>;
	upsertTopicRelation(input: NewTopicRelation): RepositoryResult<TopicRelation>;
	findTopicRelationsByTarget(topicId: string): RepositoryResult<readonly TopicRelationWithTopics[]>;
	recordTopicMention(input: NewTopicMention): RepositoryResult<TopicMention>;
	findTopicResolutionLabels(topicId: string): RepositoryResult<readonly string[]>;
	findTopicPages(
		pagination?: PaginationParams & {
			readonly search?: string;
			readonly highValue?: boolean;
			readonly topicId?: string;
			readonly stale?: boolean;
		},
	): RepositoryResult<PaginatedResult<TopicPageListItem>>;
	findLatestTopicPageByTopicId(topicId: string): RepositoryResult<TopicPageWithContent | null>;
	findTopicPageById(topicPageId: string): RepositoryResult<TopicPageWithContent | null>;
	findHighValueTopics(
		pagination?: PaginationParams,
		filters?: HighValueTopicFilters,
	): RepositoryResult<PaginatedResult<Topic>>;
	updateTopicScoring(topicId: string, input: TopicScoringUpdate): RepositoryResult<Topic | null>;
	updateTopicRefreshState(input: TopicRefreshStateUpdate): RepositoryResult<Topic | null>;
	createTopicPage(input: {
		readonly page: NewTopicPage;
		readonly claimLinks: readonly Omit<NewTopicPageClaimLink, "topicPageId">[];
		readonly insightLinks: readonly Omit<NewTopicPageInsightLink, "topicPageId">[];
	}): RepositoryResult<TopicPageWithContent>;
	createExtraction(
		items: readonly NewClaimWithEvidence[],
	): RepositoryResult<readonly ClaimWithEvidence[]>;
	createInsightExtraction(
		items: readonly NewSynthesisInsightWithEvidence[],
	): RepositoryResult<readonly SynthesisInsightWithEvidence[]>;
	findClaims(
		pagination?: PaginationParams,
		filters?: SynthesisFilters,
	): RepositoryResult<PaginatedResult<Claim>>;
	findClaimById(claimId: string): RepositoryResult<Claim | null>;
	findInsights(
		pagination?: PaginationParams,
		filters?: SynthesisInsightFilters,
	): RepositoryResult<PaginatedResult<SynthesisInsight>>;
	updateClaimTrustState(
		input: ClaimTrustStateUpdateInput,
	): RepositoryResult<ClaimTrustStateUpdateResult>;
	mergeClaims(input: ClaimMergeInput): RepositoryResult<ClaimMergeResult>;
	findClaimReviewEvents(claimId: string): RepositoryResult<readonly ClaimReviewEvent[]>;
	findEvidenceByClaimId(claimId: string): RepositoryResult<readonly EvidenceRecord[]>;
	findEvidenceBySourceProfileId(
		sourceProfileId: string,
	): RepositoryResult<readonly EvidenceRecord[]>;
	findLinksByClaimId(claimId: string): RepositoryResult<readonly ClaimEvidenceLink[]>;
	findEvidenceByInsightId(insightId: string): RepositoryResult<readonly EvidenceRecord[]>;
	findClaimIdsByInsightId(insightId: string): RepositoryResult<readonly string[]>;
	findInsightClaimLinks(insightId: string): RepositoryResult<readonly SynthesisInsightClaimLink[]>;
}

// =============================================================================
// Creator Repository Interface
// =============================================================================

export type ContentIdeaStatus = "generated" | "saved" | "rejected" | "merged" | "archived";
export type ContentIdeaEventType = "saved" | "rejected" | "merged" | "regenerated" | "annotated";

export type ContentIdeaFormat =
	| "linkedin_post"
	| "x_post"
	| "x_thread"
	| "long_form_article_outline"
	| "conference_talk_outline"
	| "internal_training_outline"
	| "presentation_narrative"
	| "slide_by_slide_outline";

export type ContentAudience =
	| "technical_builder"
	| "technical_leader"
	| "executive_operator"
	| "founder_owner"
	| "general_technical";

export type ContentTone =
	| "practical"
	| "analytical"
	| "contrarian"
	| "teaching"
	| "case_study"
	| "strategic";

export type ContentAngleType =
	| "teach"
	| "argue"
	| "compare"
	| "story"
	| "framework"
	| "checklist"
	| "trend_response";

export type ContentSourceStrength = "weak" | "moderate" | "strong";

export type ContentIdeaGroundingType =
	| "topic"
	| "topic_page"
	| "claim"
	| "evidence"
	| "example"
	| "open_question"
	| "tension";

export type ContentMemorySourceType = "content_idea" | "content_draft" | "published_artifact";

export type PerformanceFeedbackSource = "manual" | "csv_import" | "platform_import";

export type PerformanceFeedbackTargetType =
	| "publish_snapshot"
	| "content_idea"
	| "content_draft"
	| "angle"
	| "topic"
	| "claim"
	| "content_series";

export type ResearchRadarSource = "manual" | "csv_import" | "feed_import" | "ai_research";

export type ResearchRadarStatus = "new" | "saved" | "dismissed";

export type ResearchRadarDomain =
	| "ai"
	| "software_development"
	| "it"
	| "cybersecurity"
	| "digital_transformation"
	| "other_technology";

export type ResearchRadarMappingStatus = "unmapped" | "weak" | "mapped" | "strong";
export type ResearchRadarTaskType = "learning" | "research";
export type ResearchRadarTaskStatus = "open" | "completed" | "dismissed";

export type ContentDraftStatus =
	| "draft"
	| "needs_review"
	| "ready_for_review"
	| "approved"
	| "archived";

export type ContentDraftVersionSource = "generated" | "edited" | "regenerated";

export type ContentDraftPlatform = "linkedin" | "x" | "internal";

export type ContentDraftGroundingType =
	| "topic"
	| "topic_page"
	| "content_idea"
	| "claim"
	| "evidence"
	| "example"
	| "open_question"
	| "tension";

export type ContentSeriesStatus = "planned" | "active" | "paused" | "completed" | "archived";

export type ContentSeriesItemType = "content_idea" | "content_draft";

export type ContentCalendarStatus =
	| "idea"
	| "selected"
	| "drafting"
	| "ready_for_review"
	| "approved"
	| "scheduled"
	| "published"
	| "archived";

export type ContentCalendarApprovalState =
	| "not_reviewed"
	| "needs_review"
	| "internally_approved"
	| "publishing_approval_required"
	| "publishing_approved"
	| "blocked";

export type PublishSnapshotStatus = "approved" | "cancelled";

export type PublishingJobStatus =
	| "scheduled"
	| "posting"
	| "retrying"
	| "posted"
	| "failed"
	| "cancelled";

export type PublishingJobEventType =
	| "scheduled"
	| "rescheduled"
	| "cancelled"
	| "claimed"
	| "attempt_started"
	| "attempt_failed"
	| "retry_scheduled"
	| "posted"
	| "duplicate_skipped"
	| "terminal_failed"
	| "metrics_import_started"
	| "metrics_imported"
	| "metrics_import_failed"
	| "metrics_retry_scheduled"
	| "metrics_terminal_failed";

export type PublishingAuditEventType =
	| "snapshot_created"
	| "approval_granted"
	| "approval_cancelled";

export type PublishingPlatformConnectionStatus =
	| "connected"
	| "missing_credentials"
	| "disabled"
	| "auth_failed";

export interface ContentIdea {
	readonly id: string;
	readonly title: string;
	readonly thesis: string;
	readonly rationale: string;
	readonly status: ContentIdeaStatus;
	readonly targetFormat: ContentIdeaFormat;
	readonly audience: ContentAudience;
	readonly tone: ContentTone;
	readonly angleType: ContentAngleType;
	readonly targetLength: string;
	readonly sourceStrength: number;
	readonly sourceStrengthBucket: ContentSourceStrength;
	readonly novelty: number;
	readonly strategicRelevance: number;
	readonly seriesFit: number;
	readonly usefulness: number;
	readonly rankScore: number;
	readonly groundingSummary: string;
	readonly reviewRequired: boolean;
	readonly reviewReason: string | null;
	readonly annotation: string | null;
	readonly mergedIntoIdeaId: string | null;
	readonly lastActionAt: Date | null;
	readonly savedAt: Date | null;
	readonly rejectedAt: Date | null;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly generationSource: string;
	readonly generationBatchId: string;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewContentIdea {
	readonly title: string;
	readonly thesis: string;
	readonly rationale: string;
	readonly status?: ContentIdeaStatus;
	readonly targetFormat: ContentIdeaFormat;
	readonly audience: ContentAudience;
	readonly tone: ContentTone;
	readonly angleType: ContentAngleType;
	readonly targetLength?: string;
	readonly sourceStrength: number;
	readonly sourceStrengthBucket: ContentSourceStrength;
	readonly novelty: number;
	readonly strategicRelevance: number;
	readonly seriesFit: number;
	readonly usefulness: number;
	readonly rankScore: number;
	readonly groundingSummary: string;
	readonly reviewRequired: boolean;
	readonly reviewReason?: string | null;
	readonly annotation?: string | null;
	readonly mergedIntoIdeaId?: string | null;
	readonly lastActionAt?: Date | null;
	readonly savedAt?: Date | null;
	readonly rejectedAt?: Date | null;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly generationSource: string;
	readonly generationBatchId: string;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentIdeaGrounding {
	readonly contentIdeaId: string;
	readonly groundingType: ContentIdeaGroundingType;
	readonly groundingId: string;
	readonly role: string;
	readonly strength: number;
	readonly createdAt: Date;
}

export interface NewContentIdeaGrounding {
	readonly groundingType: ContentIdeaGroundingType;
	readonly groundingId: string;
	readonly role?: string;
	readonly strength?: number;
}

export interface ContentIdeaEvent {
	readonly id: string;
	readonly contentIdeaId: string;
	readonly eventType: ContentIdeaEventType;
	readonly previousStatus: ContentIdeaStatus | null;
	readonly newStatus: ContentIdeaStatus | null;
	readonly targetIdeaId: string | null;
	readonly actorId: string | null;
	readonly note: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
}

export interface NewContentIdeaEvent {
	readonly contentIdeaId: string;
	readonly eventType: ContentIdeaEventType;
	readonly previousStatus?: ContentIdeaStatus | null;
	readonly newStatus?: ContentIdeaStatus | null;
	readonly targetIdeaId?: string | null;
	readonly actorId?: string | null;
	readonly note?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentDraft {
	readonly id: string;
	readonly contentIdeaId: string;
	readonly title: string;
	readonly body: string;
	readonly status: ContentDraftStatus;
	readonly targetFormat: ContentIdeaFormat;
	readonly targetPlatform: ContentDraftPlatform;
	readonly audience: ContentAudience;
	readonly tone: ContentTone;
	readonly angleType: ContentAngleType;
	readonly angleSummary: string;
	readonly targetLength: string;
	readonly sourceBackedClaims: readonly string[];
	readonly speculativeCommentary: readonly string[];
	readonly groundingSummary: string;
	readonly reviewRequired: boolean;
	readonly reviewReason: string | null;
	readonly warnings: readonly string[];
	readonly modelId: string;
	readonly promptVersion: string;
	readonly generationBatchId: string;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface ContentDraftVersion {
	readonly id: string;
	readonly contentDraftId: string;
	readonly version: number;
	readonly title: string;
	readonly body: string;
	readonly status: ContentDraftStatus;
	readonly source: ContentDraftVersionSource;
	readonly actorId: string | null;
	readonly changeSummary: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
}

export type ContentDraftRefinementRole = "user" | "assistant";

/**
 * One turn of a refinement conversation held against a Content Draft. Assistant
 * turns carry the revision they proposed so the draft's history explains not
 * only what changed but what was asked for.
 */
export interface ContentDraftRefinementMessage {
	readonly id: string;
	readonly contentDraftId: string;
	readonly role: ContentDraftRefinementRole;
	readonly content: string;
	readonly proposedTitle: string | null;
	readonly proposedBody: string | null;
	readonly modelId: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
}

export interface NewContentDraftRefinementMessage {
	readonly contentDraftId: string;
	readonly role: ContentDraftRefinementRole;
	readonly content: string;
	readonly proposedTitle?: string | null;
	readonly proposedBody?: string | null;
	readonly modelId?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface NewContentDraft {
	readonly contentIdeaId: string;
	readonly title: string;
	readonly body: string;
	readonly status?: ContentDraftStatus;
	readonly targetFormat: ContentIdeaFormat;
	readonly targetPlatform: ContentDraftPlatform;
	readonly audience: ContentAudience;
	readonly tone: ContentTone;
	readonly angleType: ContentAngleType;
	readonly angleSummary: string;
	readonly targetLength?: string;
	readonly sourceBackedClaims?: readonly string[];
	readonly speculativeCommentary?: readonly string[];
	readonly groundingSummary: string;
	readonly reviewRequired: boolean;
	readonly reviewReason?: string | null;
	readonly warnings?: readonly string[];
	readonly modelId: string;
	readonly promptVersion: string;
	readonly generationBatchId: string;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentDraftRevisionUpdate {
	readonly title?: string;
	readonly body?: string;
	readonly status?: ContentDraftStatus;
	readonly actorId?: string | null;
	readonly changeSummary?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentDraftPlanningUpdate {
	readonly metadata: Record<string, unknown>;
}

export interface ContentDraftGrounding {
	readonly contentDraftId: string;
	readonly groundingType: ContentDraftGroundingType;
	readonly groundingId: string;
	readonly role: string;
	readonly strength: number;
	readonly createdAt: Date;
}

export interface NewContentDraftGrounding {
	readonly groundingType: ContentDraftGroundingType;
	readonly groundingId: string;
	readonly role?: string;
	readonly strength?: number;
}

export interface ContentSeries {
	readonly id: string;
	readonly title: string;
	readonly thesis: string;
	readonly arc: string;
	readonly audience: ContentAudience;
	readonly platformMix: readonly string[];
	readonly status: ContentSeriesStatus;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewContentSeries {
	readonly title: string;
	readonly thesis: string;
	readonly arc: string;
	readonly audience: ContentAudience;
	readonly platformMix?: readonly string[];
	readonly status?: ContentSeriesStatus;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentSeriesUpdate {
	readonly title?: string;
	readonly thesis?: string;
	readonly arc?: string;
	readonly audience?: ContentAudience;
	readonly platformMix?: readonly string[];
	readonly status?: ContentSeriesStatus;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentSeriesItem {
	readonly id: string;
	readonly contentSeriesId: string;
	readonly itemType: ContentSeriesItemType;
	readonly itemId: string;
	readonly position: number;
	readonly plannedAngle: ContentAngleType | null;
	readonly note: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewContentSeriesItem {
	readonly itemType: ContentSeriesItemType;
	readonly itemId: string;
	readonly position: number;
	readonly plannedAngle?: ContentAngleType | null;
	readonly note?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentSeriesWithItems {
	readonly series: ContentSeries;
	readonly items: readonly ContentSeriesItem[];
}

export interface ContentCalendarItem {
	readonly id: string;
	readonly itemType: ContentSeriesItemType;
	readonly itemId: string;
	readonly status: ContentCalendarStatus;
	readonly targetPlatform: ContentDraftPlatform;
	readonly plannedDate: Date;
	readonly contentSeriesId: string | null;
	readonly angleType: ContentAngleType;
	readonly approvalState: ContentCalendarApprovalState;
	readonly note: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewContentCalendarItem {
	readonly itemType: ContentSeriesItemType;
	readonly itemId: string;
	readonly status?: ContentCalendarStatus;
	readonly targetPlatform: ContentDraftPlatform;
	readonly plannedDate: Date;
	readonly contentSeriesId?: string | null;
	readonly angleType: ContentAngleType;
	readonly approvalState?: ContentCalendarApprovalState;
	readonly note?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentCalendarItemUpdate {
	readonly status?: ContentCalendarStatus;
	readonly targetPlatform?: ContentDraftPlatform;
	readonly plannedDate?: Date;
	readonly contentSeriesId?: string | null;
	readonly angleType?: ContentAngleType;
	readonly approvalState?: ContentCalendarApprovalState;
	readonly note?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishingPlatformAccount {
	readonly id: string;
	readonly platform: ContentDraftPlatform;
	readonly accountKey: string;
	readonly displayName: string;
	readonly externalAccountId: string | null;
	readonly connectionStatus: PublishingPlatformConnectionStatus;
	readonly canPost: boolean;
	readonly credentialSource: "deployment_secret";
	readonly missingCredentialKeys: readonly string[];
	readonly capabilities: Record<string, unknown>;
	readonly lastCheckedAt: Date | null;
	readonly lastErrorKind: string | null;
	readonly lastErrorMessage: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewPublishingPlatformAccount {
	readonly platform: ContentDraftPlatform;
	readonly accountKey: string;
	readonly displayName: string;
	readonly externalAccountId?: string | null;
	readonly connectionStatus: PublishingPlatformConnectionStatus;
	readonly canPost: boolean;
	readonly credentialSource?: "deployment_secret";
	readonly missingCredentialKeys?: readonly string[];
	readonly capabilities?: Record<string, unknown>;
	readonly lastCheckedAt?: Date | null;
	readonly lastErrorKind?: string | null;
	readonly lastErrorMessage?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishingPlatformAccountFilters {
	readonly platform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly connectionStatus?:
		| PublishingPlatformConnectionStatus
		| readonly PublishingPlatformConnectionStatus[];
}

export interface PublishSnapshot {
	readonly id: string;
	readonly contentDraftId: string;
	readonly contentDraftVersionId: string;
	readonly contentIdeaId: string;
	readonly sourceDraftVersion: number;
	readonly finalTitle: string;
	readonly finalText: string;
	readonly mediaRefs: readonly string[];
	readonly targetPlatform: ContentDraftPlatform;
	readonly status: PublishSnapshotStatus;
	readonly approvedBy: string;
	readonly approvedAt: Date;
	readonly cancelledBy: string | null;
	readonly cancelledAt: Date | null;
	readonly cancellationReason: string | null;
	readonly approvalNote: string | null;
	readonly sourceDraftUpdatedAt: Date;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewPublishSnapshot {
	readonly contentDraftId: string;
	readonly contentDraftVersionId: string;
	readonly contentIdeaId: string;
	readonly sourceDraftVersion: number;
	readonly finalTitle: string;
	readonly finalText: string;
	readonly mediaRefs?: readonly string[];
	readonly targetPlatform: ContentDraftPlatform;
	readonly status?: PublishSnapshotStatus;
	readonly approvedBy: string;
	readonly approvedAt?: Date;
	readonly approvalNote?: string | null;
	readonly sourceDraftUpdatedAt: Date;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishSnapshotCancellationUpdate {
	readonly cancelledBy: string;
	readonly cancelledAt: Date;
	readonly cancellationReason: string;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishingAuditEvent {
	readonly id: string;
	readonly publishSnapshotId: string;
	readonly contentDraftId: string;
	readonly contentDraftVersionId: string;
	readonly eventType: PublishingAuditEventType;
	readonly actorId: string | null;
	readonly previousStatus: PublishSnapshotStatus | null;
	readonly newStatus: PublishSnapshotStatus | null;
	readonly note: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
}

export interface NewPublishingAuditEventInput {
	readonly eventType: PublishingAuditEventType;
	readonly actorId?: string | null;
	readonly previousStatus?: PublishSnapshotStatus | null;
	readonly newStatus?: PublishSnapshotStatus | null;
	readonly note?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishSnapshotWithAudit {
	readonly snapshot: PublishSnapshot;
	readonly auditEvents: readonly PublishingAuditEvent[];
}

export interface PublishSnapshotFilters {
	readonly contentDraftId?: string;
	readonly targetPlatform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly status?: PublishSnapshotStatus | readonly PublishSnapshotStatus[];
}

export interface PublishingJob {
	readonly id: string;
	readonly publishSnapshotId: string;
	readonly contentDraftId: string;
	readonly targetPlatform: ContentDraftPlatform;
	readonly status: PublishingJobStatus;
	readonly scheduledFor: Date;
	readonly nextAttemptAt: Date;
	readonly claimedAt: Date | null;
	readonly postedAt: Date | null;
	readonly cancelledAt: Date | null;
	readonly cancelledBy: string | null;
	readonly cancellationReason: string | null;
	readonly attemptCount: number;
	readonly maxAttempts: number;
	readonly idempotencyKey: string;
	readonly platformPostId: string | null;
	readonly platformUrl: string | null;
	readonly lastErrorKind: string | null;
	readonly lastErrorMessage: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewPublishingJob {
	readonly id?: string;
	readonly publishSnapshotId: string;
	readonly contentDraftId: string;
	readonly targetPlatform: ContentDraftPlatform;
	readonly scheduledFor: Date;
	readonly nextAttemptAt?: Date;
	readonly status?: PublishingJobStatus;
	readonly maxAttempts?: number;
	readonly idempotencyKey?: string;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishingJobUpdate {
	readonly status?: PublishingJobStatus;
	readonly scheduledFor?: Date;
	readonly nextAttemptAt?: Date;
	readonly claimedAt?: Date | null;
	readonly postedAt?: Date | null;
	readonly cancelledAt?: Date | null;
	readonly cancelledBy?: string | null;
	readonly cancellationReason?: string | null;
	readonly attemptCount?: number;
	readonly maxAttempts?: number;
	readonly idempotencyKey?: string;
	readonly platformPostId?: string | null;
	readonly platformUrl?: string | null;
	readonly lastErrorKind?: string | null;
	readonly lastErrorMessage?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishingJobEvent {
	readonly id: string;
	readonly publishingJobId: string;
	readonly publishSnapshotId: string;
	readonly eventType: PublishingJobEventType;
	readonly actorId: string | null;
	readonly previousStatus: PublishingJobStatus | null;
	readonly newStatus: PublishingJobStatus | null;
	readonly note: string | null;
	readonly errorKind: string | null;
	readonly errorMessage: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
}

export interface NewPublishingJobEventInput {
	readonly eventType: PublishingJobEventType;
	readonly actorId?: string | null;
	readonly previousStatus?: PublishingJobStatus | null;
	readonly newStatus?: PublishingJobStatus | null;
	readonly note?: string | null;
	readonly errorKind?: string | null;
	readonly errorMessage?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishingJobWithEvents {
	readonly job: PublishingJob;
	readonly events: readonly PublishingJobEvent[];
}

export interface PublishingJobFilters {
	readonly publishSnapshotId?: string;
	readonly contentDraftId?: string;
	readonly targetPlatform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly status?: PublishingJobStatus | readonly PublishingJobStatus[];
	readonly dueBefore?: Date;
}

export interface PublishingJobClaimConditions {
	readonly statuses: readonly PublishingJobStatus[];
	readonly dueBefore: Date;
}

export interface ContentMemoryItem {
	readonly id: string;
	readonly sourceType: ContentMemorySourceType;
	readonly sourceId: string;
	readonly title: string;
	readonly summary: string;
	readonly targetFormat: ContentIdeaFormat | null;
	readonly audience: ContentAudience | null;
	readonly angleType: ContentAngleType | null;
	readonly topicIds: readonly string[];
	readonly claimIds: readonly string[];
	readonly evidenceIds: readonly string[];
	readonly status: string;
	readonly metadata: Record<string, unknown>;
	readonly lastUsedAt: Date | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewContentMemoryItem {
	readonly sourceType: ContentMemorySourceType;
	readonly sourceId: string;
	readonly title: string;
	readonly summary: string;
	readonly targetFormat?: ContentIdeaFormat | null;
	readonly audience?: ContentAudience | null;
	readonly angleType?: ContentAngleType | null;
	readonly topicIds?: readonly string[];
	readonly claimIds?: readonly string[];
	readonly evidenceIds?: readonly string[];
	readonly status?: string;
	readonly metadata?: Record<string, unknown>;
	readonly lastUsedAt?: Date | null;
}

export interface ContentPerformanceFeedback {
	readonly id: string;
	readonly source: PerformanceFeedbackSource;
	readonly targetType: PerformanceFeedbackTargetType;
	readonly targetId: string;
	readonly publishSnapshotId: string | null;
	readonly contentIdeaId: string | null;
	readonly contentDraftId: string | null;
	readonly contentSeriesId: string | null;
	readonly topicIds: readonly string[];
	readonly claimIds: readonly string[];
	readonly evidenceIds: readonly string[];
	readonly angleType: ContentAngleType | null;
	readonly platform: ContentDraftPlatform | null;
	readonly format: ContentIdeaFormat | null;
	readonly impressions: number | null;
	readonly engagements: number | null;
	readonly saves: number | null;
	readonly comments: number | null;
	readonly replies: number | null;
	readonly clicks: number | null;
	readonly platformUrl: string | null;
	readonly qualitativeNote: string | null;
	readonly outcomeScore: number;
	readonly metadata: Record<string, unknown>;
	readonly occurredAt: Date;
	readonly importedAt: Date | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewContentPerformanceFeedback {
	readonly source?: PerformanceFeedbackSource;
	readonly targetType: PerformanceFeedbackTargetType;
	readonly targetId: string;
	readonly publishSnapshotId?: string | null;
	readonly contentIdeaId?: string | null;
	readonly contentDraftId?: string | null;
	readonly contentSeriesId?: string | null;
	readonly topicIds?: readonly string[];
	readonly claimIds?: readonly string[];
	readonly evidenceIds?: readonly string[];
	readonly angleType?: ContentAngleType | null;
	readonly platform?: ContentDraftPlatform | null;
	readonly format?: ContentIdeaFormat | null;
	readonly impressions?: number | null;
	readonly engagements?: number | null;
	readonly saves?: number | null;
	readonly comments?: number | null;
	readonly replies?: number | null;
	readonly clicks?: number | null;
	readonly platformUrl?: string | null;
	readonly qualitativeNote?: string | null;
	readonly outcomeScore?: number;
	readonly metadata?: Record<string, unknown>;
	readonly occurredAt?: Date;
	readonly importedAt?: Date | null;
}

export interface ResearchRadarItem {
	readonly id: string;
	readonly source: ResearchRadarSource;
	readonly status: ResearchRadarStatus;
	readonly domain: ResearchRadarDomain;
	readonly title: string;
	readonly summary: string;
	readonly url: string | null;
	readonly observedAt: Date;
	readonly topicIds: readonly string[];
	readonly claimIds: readonly string[];
	readonly evidenceIds: readonly string[];
	readonly openQuestionIds: readonly string[];
	readonly mappingStatus: ResearchRadarMappingStatus;
	readonly mappingConfidence: number;
	readonly contentPlanningEligible: boolean;
	readonly groundingSummary: string;
	readonly ownerNote: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewResearchRadarItem {
	readonly source?: ResearchRadarSource;
	readonly status?: ResearchRadarStatus;
	readonly domain: ResearchRadarDomain;
	readonly title: string;
	readonly summary: string;
	readonly url?: string | null;
	readonly observedAt?: Date;
	readonly topicIds?: readonly string[];
	readonly claimIds?: readonly string[];
	readonly evidenceIds?: readonly string[];
	readonly openQuestionIds?: readonly string[];
	readonly mappingStatus?: ResearchRadarMappingStatus;
	readonly mappingConfidence?: number;
	readonly contentPlanningEligible?: boolean;
	readonly groundingSummary?: string;
	readonly ownerNote?: string | null;
	readonly metadata?: Record<string, unknown>;
	readonly deduplicationKey?: string | null;
}

export interface ResearchRadarTask {
	readonly id: string;
	readonly researchRadarItemId: string;
	readonly taskType: ResearchRadarTaskType;
	readonly status: ResearchRadarTaskStatus;
	readonly title: string;
	readonly instructions: string;
	readonly topicId: string | null;
	readonly gapQueueItemId: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewResearchRadarTask {
	readonly researchRadarItemId: string;
	readonly taskType: ResearchRadarTaskType;
	readonly status?: ResearchRadarTaskStatus;
	readonly title: string;
	readonly instructions: string;
	readonly topicId?: string | null;
	readonly gapQueueItemId?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ResearchRadarItemUpdate {
	readonly source?: ResearchRadarSource;
	readonly status?: ResearchRadarStatus;
	readonly domain?: ResearchRadarDomain;
	readonly title?: string;
	readonly summary?: string;
	readonly url?: string | null;
	readonly observedAt?: Date;
	readonly topicIds?: readonly string[];
	readonly claimIds?: readonly string[];
	readonly evidenceIds?: readonly string[];
	readonly openQuestionIds?: readonly string[];
	readonly mappingStatus?: ResearchRadarMappingStatus;
	readonly mappingConfidence?: number;
	readonly contentPlanningEligible?: boolean;
	readonly groundingSummary?: string;
	readonly ownerNote?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentIdeaWithGrounding {
	readonly idea: ContentIdea;
	readonly groundings: readonly ContentIdeaGrounding[];
	readonly events: readonly ContentIdeaEvent[];
}

export interface NewContentIdeaWithGrounding {
	readonly idea: NewContentIdea;
	readonly groundings: readonly NewContentIdeaGrounding[];
}

export interface ContentDraftWithGrounding {
	readonly draft: ContentDraft;
	readonly groundings: readonly ContentDraftGrounding[];
}

export interface NewContentDraftWithGrounding {
	readonly draft: NewContentDraft;
	readonly groundings: readonly NewContentDraftGrounding[];
}

export interface ContentIdeaLifecycleUpdate {
	readonly status?: ContentIdeaStatus;
	readonly annotation?: string | null;
	readonly mergedIntoIdeaId?: string | null;
	readonly lastActionAt?: Date | null;
	readonly savedAt?: Date | null;
	readonly rejectedAt?: Date | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentIdeaFilters {
	readonly status?: ContentIdeaStatus | readonly ContentIdeaStatus[];
	readonly targetFormat?: ContentIdeaFormat | readonly ContentIdeaFormat[];
	readonly audience?: ContentAudience | readonly ContentAudience[];
	readonly sourceStrength?: ContentSourceStrength | readonly ContentSourceStrength[];
	readonly topicId?: string;
	readonly minNovelty?: number;
}

export interface ContentMemoryFilters {
	readonly sourceType?: ContentMemorySourceType | readonly ContentMemorySourceType[];
	readonly status?: string | readonly string[];
}

export interface ContentSeriesFilters {
	readonly status?: ContentSeriesStatus | readonly ContentSeriesStatus[];
	readonly audience?: ContentAudience | readonly ContentAudience[];
}

export interface ContentCalendarFilters {
	readonly itemType?: ContentSeriesItemType | readonly ContentSeriesItemType[];
	readonly targetPlatform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly contentSeriesId?: string;
	readonly topicId?: string;
	readonly status?: ContentCalendarStatus | readonly ContentCalendarStatus[];
	readonly approvalState?: ContentCalendarApprovalState | readonly ContentCalendarApprovalState[];
	readonly plannedFrom?: Date;
	readonly plannedTo?: Date;
}

export interface ContentPerformanceFeedbackFilters {
	readonly targetType?: PerformanceFeedbackTargetType | readonly PerformanceFeedbackTargetType[];
	readonly targetId?: string;
	readonly publishSnapshotId?: string;
	readonly contentIdeaId?: string;
	readonly contentDraftId?: string;
	readonly contentSeriesId?: string;
	readonly topicId?: string;
	readonly claimId?: string;
	readonly evidenceId?: string;
	readonly angleType?: ContentAngleType | readonly ContentAngleType[];
	readonly platform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly format?: ContentIdeaFormat | readonly ContentIdeaFormat[];
	readonly source?: PerformanceFeedbackSource | readonly PerformanceFeedbackSource[];
	readonly occurredFrom?: Date;
	readonly occurredTo?: Date;
}

export interface ResearchRadarFilters {
	readonly status?: ResearchRadarStatus | readonly ResearchRadarStatus[];
	readonly domain?: ResearchRadarDomain | readonly ResearchRadarDomain[];
	readonly source?: ResearchRadarSource | readonly ResearchRadarSource[];
	readonly mappingStatus?: ResearchRadarMappingStatus | readonly ResearchRadarMappingStatus[];
	readonly contentPlanningEligible?: boolean;
	readonly topicId?: string;
	readonly claimId?: string;
	readonly evidenceId?: string;
	readonly openQuestionId?: string;
	readonly observedFrom?: Date;
	readonly observedTo?: Date;
}

export interface ResearchRadarTaskFilters {
	readonly researchRadarItemId?: string;
	readonly taskType?: ResearchRadarTaskType | readonly ResearchRadarTaskType[];
	readonly status?: ResearchRadarTaskStatus | readonly ResearchRadarTaskStatus[];
	readonly topicId?: string;
	readonly gapQueueItemId?: string;
}

export interface ContentDraftFilters {
	readonly contentIdeaId?: string;
	readonly targetFormat?: ContentIdeaFormat | readonly ContentIdeaFormat[];
	readonly targetPlatform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly status?: ContentDraftStatus | readonly ContentDraftStatus[];
}

export interface ICreatorRepository {
	createIdeas(
		items: readonly NewContentIdeaWithGrounding[],
	): RepositoryResult<readonly ContentIdeaWithGrounding[]>;
	findIdeas(
		pagination?: PaginationParams,
		filters?: ContentIdeaFilters,
	): RepositoryResult<PaginatedResult<ContentIdeaWithGrounding>>;
	findIdeaById(id: string): RepositoryResult<ContentIdeaWithGrounding | null>;
	findGroundingsByIdeaIds(
		ideaIds: readonly string[],
	): RepositoryResult<readonly ContentIdeaGrounding[]>;
	updateIdeaLifecycle(
		id: string,
		data: ContentIdeaLifecycleUpdate,
	): RepositoryResult<ContentIdeaWithGrounding | null>;
	createIdeaEvent(data: NewContentIdeaEvent): RepositoryResult<ContentIdeaEvent>;
	findIdeaEventsByIdeaIds(
		ideaIds: readonly string[],
	): RepositoryResult<readonly ContentIdeaEvent[]>;
	createDraft(item: NewContentDraftWithGrounding): RepositoryResult<ContentDraftWithGrounding>;
	findDrafts(
		pagination?: PaginationParams,
		filters?: ContentDraftFilters,
	): RepositoryResult<PaginatedResult<ContentDraftWithGrounding>>;
	findDraftById(id: string): RepositoryResult<ContentDraftWithGrounding | null>;
	findDraftGroundingsByDraftIds(
		draftIds: readonly string[],
	): RepositoryResult<readonly ContentDraftGrounding[]>;
	findDraftVersionsByDraftId(draftId: string): RepositoryResult<readonly ContentDraftVersion[]>;
	updateDraftRevision(
		id: string,
		data: ContentDraftRevisionUpdate,
	): RepositoryResult<{
		readonly draft: ContentDraftWithGrounding;
		readonly version: ContentDraftVersion;
	} | null>;
	updateDraftPlanning(
		id: string,
		data: ContentDraftPlanningUpdate,
	): RepositoryResult<ContentDraftWithGrounding | null>;
	/**
	 * Remove a draft and everything that only exists because of it: versions,
	 * groundings, publish snapshots and jobs cascade in the database, while the
	 * Content Memory entry and any series or calendar placements are cleared
	 * here because they reference the draft without a foreign key. Recorded
	 * performance feedback survives with its draft link set to null.
	 *
	 * Returns false when no draft had that id.
	 */
	deleteDraft(id: string): RepositoryResult<boolean>;
	findDraftRefinementMessages(
		draftId: string,
	): RepositoryResult<readonly ContentDraftRefinementMessage[]>;
	appendDraftRefinementMessages(
		messages: readonly NewContentDraftRefinementMessage[],
	): RepositoryResult<readonly ContentDraftRefinementMessage[]>;
	createContentSeries(data: NewContentSeries): RepositoryResult<ContentSeriesWithItems>;
	updateContentSeries(
		id: string,
		data: ContentSeriesUpdate,
	): RepositoryResult<ContentSeriesWithItems | null>;
	findContentSeries(
		pagination?: PaginationParams,
		filters?: ContentSeriesFilters,
	): RepositoryResult<PaginatedResult<ContentSeriesWithItems>>;
	findContentSeriesById(id: string): RepositoryResult<ContentSeriesWithItems | null>;
	upsertContentSeriesItem(
		seriesId: string,
		item: NewContentSeriesItem,
	): RepositoryResult<ContentSeriesWithItems | null>;
	upsertContentCalendarItem(data: NewContentCalendarItem): RepositoryResult<ContentCalendarItem>;
	updateContentCalendarItem(
		id: string,
		data: ContentCalendarItemUpdate,
	): RepositoryResult<ContentCalendarItem | null>;
	findContentCalendarItems(
		pagination?: PaginationParams,
		filters?: ContentCalendarFilters,
	): RepositoryResult<PaginatedResult<ContentCalendarItem>>;
	findContentCalendarItemById(id: string): RepositoryResult<ContentCalendarItem | null>;
	upsertPublishingPlatformAccount(
		data: NewPublishingPlatformAccount,
	): RepositoryResult<PublishingPlatformAccount>;
	findPublishingPlatformAccounts(
		pagination?: PaginationParams,
		filters?: PublishingPlatformAccountFilters,
	): RepositoryResult<PaginatedResult<PublishingPlatformAccount>>;
	findPublishingPlatformAccount(
		platform: ContentDraftPlatform,
		accountKey: string,
	): RepositoryResult<PublishingPlatformAccount | null>;
	createPublishSnapshot(
		data: NewPublishSnapshot,
		auditEvents: readonly NewPublishingAuditEventInput[],
	): RepositoryResult<PublishSnapshotWithAudit>;
	cancelPublishSnapshot(
		id: string,
		data: PublishSnapshotCancellationUpdate,
		auditEvent: NewPublishingAuditEventInput,
	): RepositoryResult<PublishSnapshotWithAudit | null>;
	findPublishSnapshots(
		pagination?: PaginationParams,
		filters?: PublishSnapshotFilters,
	): RepositoryResult<PaginatedResult<PublishSnapshot>>;
	findPublishSnapshotById(id: string): RepositoryResult<PublishSnapshot | null>;
	findPublishingAuditEventsBySnapshotId(
		snapshotId: string,
	): RepositoryResult<readonly PublishingAuditEvent[]>;
	createPublishingJob(
		data: NewPublishingJob,
		events: readonly NewPublishingJobEventInput[],
	): RepositoryResult<PublishingJobWithEvents>;
	updatePublishingJob(
		id: string,
		data: PublishingJobUpdate,
		events?: readonly NewPublishingJobEventInput[],
		expectedStatus?: PublishingJobStatus,
	): RepositoryResult<PublishingJobWithEvents | null>;
	claimPublishingJob(
		id: string,
		data: PublishingJobUpdate,
		events: readonly NewPublishingJobEventInput[],
		conditions: PublishingJobClaimConditions,
	): RepositoryResult<PublishingJobWithEvents | null>;
	findPublishingJobs(
		pagination?: PaginationParams,
		filters?: PublishingJobFilters,
	): RepositoryResult<PaginatedResult<PublishingJob>>;
	findPublishingJobById(id: string): RepositoryResult<PublishingJob | null>;
	findPublishingJobBySnapshotId(snapshotId: string): RepositoryResult<PublishingJob | null>;
	findPublishingJobEventsByJobId(jobId: string): RepositoryResult<readonly PublishingJobEvent[]>;
	upsertContentMemoryItem(data: NewContentMemoryItem): RepositoryResult<ContentMemoryItem>;
	findContentMemoryItems(
		pagination?: PaginationParams,
		filters?: ContentMemoryFilters,
	): RepositoryResult<PaginatedResult<ContentMemoryItem>>;
	createPerformanceFeedback(
		data: NewContentPerformanceFeedback,
	): RepositoryResult<ContentPerformanceFeedback>;
	findPerformanceFeedback(
		pagination?: PaginationParams,
		filters?: ContentPerformanceFeedbackFilters,
	): RepositoryResult<PaginatedResult<ContentPerformanceFeedback>>;
	createResearchRadarItem(data: NewResearchRadarItem): RepositoryResult<ResearchRadarItem>;
	findResearchRadarItemById(id: string): RepositoryResult<ResearchRadarItem | null>;
	findResearchRadarItems(
		pagination?: PaginationParams,
		filters?: ResearchRadarFilters,
	): RepositoryResult<PaginatedResult<ResearchRadarItem>>;
	updateResearchRadarItem(
		id: string,
		data: ResearchRadarItemUpdate,
	): RepositoryResult<ResearchRadarItem | null>;
	createResearchRadarTask(data: NewResearchRadarTask): RepositoryResult<ResearchRadarTask>;
	findResearchRadarTasks(
		pagination?: PaginationParams,
		filters?: ResearchRadarTaskFilters,
	): RepositoryResult<PaginatedResult<ResearchRadarTask>>;
}

// =============================================================================
// Gap Queue Repository Interface
// =============================================================================

export type GapQueueStatus = "open" | "deferred" | "resolved" | "dismissed";

export type GapQueueAutomationSafety = "auto_runnable" | "manual_required" | "blocked";

export type GapQueueEventType =
	| "created"
	| "status_changed"
	| "resolved"
	| "dismissed"
	| "deferred"
	| "reopened"
	| "automation_started"
	| "automation_succeeded"
	| "automation_failed"
	| "automation_refused";

export type GapQueueRunStatus =
	| "not_run"
	| "running"
	| "succeeded"
	| "retryable_failed"
	| "terminal_failed"
	| "refused";

export interface GapQueueAutomationMetadata {
	readonly canRunAutomatically: boolean;
	readonly autoRunnableGapType?: string;
	readonly manualReason?: string;
	readonly missingMaterial?: string;
	readonly resolvesMissingMaterial: readonly string[];
	readonly blockedReason?: string;
	readonly [key: string]: unknown;
}

export interface GapQueueItem {
	readonly id: string;
	readonly sourceProfileId: string;
	readonly documentId: string;
	readonly gapType: string;
	readonly reason: string;
	readonly automationSafety: GapQueueAutomationSafety;
	readonly status: GapQueueStatus;
	readonly priority: number;
	readonly priorityFactors: GapQueuePriorityFactors;
	readonly automationMetadata: GapQueueAutomationMetadata;
	readonly lastRunStatus: GapQueueRunStatus;
	readonly lastRunAt: Date | null;
	readonly lastRunReason: string | null;
	readonly runAttempts: number;
	readonly deferredUntil: Date | null;
	readonly resolvedAt: Date | null;
	readonly dismissedAt: Date | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewGapQueueItem {
	readonly sourceProfileId: string;
	readonly documentId: string;
	readonly gapType: string;
	readonly reason: string;
	readonly automationSafety: GapQueueAutomationSafety;
	readonly priority: number;
	readonly priorityFactors: GapQueuePriorityFactors;
	readonly automationMetadata: GapQueueAutomationMetadata;
}

export interface GapQueueEvent {
	readonly id: string;
	readonly gapQueueItemId: string;
	readonly eventType: GapQueueEventType;
	readonly fromStatus: GapQueueStatus | null;
	readonly toStatus: GapQueueStatus | null;
	readonly reason: string;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
}

export interface NewGapQueueEvent {
	readonly gapQueueItemId: string;
	readonly eventType: GapQueueEventType;
	readonly fromStatus?: GapQueueStatus | null;
	readonly toStatus?: GapQueueStatus | null;
	readonly reason: string;
	readonly metadata?: Record<string, unknown>;
}

export interface GapQueueAutomationSetting {
	readonly id: string;
	readonly sourceOrigin: SourceProfileOrigin;
	readonly autoRunEnabled: boolean;
	readonly allowedGapTypes: readonly string[];
	readonly manualOnlyGapTypes: readonly string[];
	readonly maxAttempts: number;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewGapQueueAutomationSetting {
	readonly sourceOrigin: SourceProfileOrigin;
	readonly autoRunEnabled?: boolean;
	readonly allowedGapTypes?: readonly string[];
	readonly manualOnlyGapTypes?: readonly string[];
	readonly maxAttempts?: number;
}

export interface GapQueueFilters {
	readonly status?: GapQueueStatus | readonly GapQueueStatus[];
	readonly automationSafety?: GapQueueAutomationSafety | readonly GapQueueAutomationSafety[];
	readonly sourceProfileId?: string;
	readonly documentId?: string;
}

export interface GapQueueStatusUpdate {
	readonly status: GapQueueStatus;
	readonly deferredUntil?: Date | null;
	readonly resolvedAt?: Date | null;
	readonly dismissedAt?: Date | null;
}

export interface GapQueueAutomationRunUpdate {
	readonly lastRunStatus: GapQueueRunStatus;
	readonly lastRunAt?: Date;
	readonly lastRunReason: string;
	readonly incrementAttempts?: boolean;
}

export interface GapQueueUpsertResult {
	readonly item: GapQueueItem;
	readonly created: boolean;
}

export interface IGapQueueRepository {
	findById(id: string): RepositoryResult<GapQueueItem | null>;
	findAll(
		pagination?: PaginationParams,
		filters?: GapQueueFilters,
	): RepositoryResult<PaginatedResult<GapQueueItem>>;
	findBySourceProfileId(sourceProfileId: string): RepositoryResult<readonly GapQueueItem[]>;
	upsertManyForSourceProfile(
		sourceProfileId: string,
		items: readonly NewGapQueueItem[],
	): RepositoryResult<readonly GapQueueUpsertResult[]>;
	updateStatus(id: string, data: GapQueueStatusUpdate): RepositoryResult<GapQueueItem | null>;
	recordAutomationRun(
		id: string,
		data: GapQueueAutomationRunUpdate,
	): RepositoryResult<GapQueueItem | null>;
	findAutomationSettings(): RepositoryResult<readonly GapQueueAutomationSetting[]>;
	upsertAutomationSetting(
		data: NewGapQueueAutomationSetting,
	): RepositoryResult<GapQueueAutomationSetting>;
	ensureAutomationSettings(
		settings: readonly NewGapQueueAutomationSetting[],
	): RepositoryResult<readonly GapQueueAutomationSetting[]>;
	createEvent(data: NewGapQueueEvent): RepositoryResult<GapQueueEvent>;
	findEvents(itemId: string): RepositoryResult<readonly GapQueueEvent[]>;
}

// =============================================================================
// Decision Record Repository Interface
// =============================================================================

export type DecisionType =
	| "source_profile_classification"
	| "gap_queue_routing"
	| "concept_canonicalization"
	| "topic_anchor_resolution"
	| "topic_variant_resolution"
	| "topic_page_refresh_materiality"
	| "creator_grounding_risk";

export type DecisionStatus = "succeeded" | "failed" | "deferred";

export interface DecisionRecord {
	readonly id: string;
	readonly decisionType: DecisionType;
	readonly status: DecisionStatus;
	readonly promptVersion: string;
	readonly modelId: string;
	readonly schemaVersion: string;
	readonly inputSummary: Record<string, unknown>;
	readonly output: Record<string, unknown> | null;
	readonly confidence: number | null;
	readonly rationale: string | null;
	readonly errorMessage: string | null;
	readonly documentId: string | null;
	readonly runId: string | null;
	readonly correlationId: string | null;
	readonly inputTokens: number | null;
	readonly outputTokens: number | null;
	readonly totalTokens: number | null;
	readonly latencyMs: number | null;
	readonly createdAt: Date;
}

export interface NewDecisionRecord {
	readonly decisionType: DecisionType;
	readonly status: DecisionStatus;
	readonly promptVersion: string;
	readonly modelId: string;
	readonly schemaVersion: string;
	readonly inputSummary: Record<string, unknown>;
	readonly output?: Record<string, unknown> | null;
	readonly confidence?: number | null;
	readonly rationale?: string | null;
	readonly errorMessage?: string | null;
	readonly documentId?: string | null;
	readonly runId?: string | null;
	readonly correlationId?: string | null;
	readonly inputTokens?: number | null;
	readonly outputTokens?: number | null;
	readonly totalTokens?: number | null;
	readonly latencyMs?: number | null;
}

export interface DecisionRecordFilters {
	readonly decisionType?: DecisionType | readonly DecisionType[];
	readonly status?: DecisionStatus | readonly DecisionStatus[];
	readonly documentId?: string;
	readonly runId?: string;
	readonly correlationId?: string;
}

export interface IDecisionRecordRepository {
	findById(id: string): RepositoryResult<DecisionRecord | null>;
	findAll(
		pagination?: PaginationParams,
		filters?: DecisionRecordFilters,
	): RepositoryResult<PaginatedResult<DecisionRecord>>;
	create(data: NewDecisionRecord): RepositoryResult<DecisionRecord>;
}

// =============================================================================
// AI Model Settings Repository Interface
// =============================================================================

export interface AiModelSetting {
	readonly id: string;
	readonly taskKey: string;
	readonly modelId: string;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewAiModelSetting {
	readonly taskKey: string;
	readonly modelId: string;
}

export interface IAiModelSettingsRepository {
	findAll(): RepositoryResult<readonly AiModelSetting[]>;
	findByTaskKey(taskKey: string): RepositoryResult<AiModelSetting | null>;
	upsert(data: NewAiModelSetting): RepositoryResult<AiModelSetting>;
	delete(taskKey: string): RepositoryResult<boolean>;
}

// =============================================================================
// Proposal Repository Interface
// =============================================================================

export interface ProposalCandidate {
	readonly index: number;
	readonly text: string;
	readonly charStart: number;
	readonly charEnd: number;
	readonly textHash: string;
	readonly rationale: string | null;
	readonly confidence: number;
	readonly suggestedTags: readonly string[];
	readonly suggestedConcepts: readonly string[];
	readonly isSummary: boolean;
	readonly status: "pending" | "approved" | "rejected" | "edited";
}

export interface Proposal {
	readonly id: string;
	readonly documentId: string;
	readonly candidates: readonly ProposalCandidate[];
	readonly modelId: string;
	readonly promptVersion: string;
	readonly expiresAt: Date;
	readonly createdAt: Date;
}

export interface NewProposal {
	readonly id: string;
	readonly documentId: string;
	readonly candidates: readonly ProposalCandidate[];
	readonly modelId: string;
	readonly promptVersion: string;
	readonly expiresAt: Date;
}

export interface IProposalRepository {
	findById(id: string): RepositoryResult<Proposal | null>;
	findByDocumentId(documentId: string): RepositoryResult<Proposal | null>;
	findAll(pagination?: PaginationParams): RepositoryResult<PaginatedResult<Proposal>>;
	create(data: NewProposal): RepositoryResult<Proposal>;
	update(id: string, data: Partial<NewProposal>): RepositoryResult<Proposal | null>;
	updateCandidates(
		id: string,
		candidates: readonly ProposalCandidate[],
	): RepositoryResult<Proposal | null>;
	delete(id: string): RepositoryResult<boolean>;
	deleteExpired(): RepositoryResult<number>;
}

// =============================================================================
// Approval Repository Interface
// =============================================================================

export type ApprovalStatus = "pending" | "approved" | "rejected" | "edited";

export interface Approval {
	readonly id: string;
	readonly documentId: string;
	readonly proposalId: string;
	readonly candidateIndex: number;
	readonly originalText: string;
	readonly editedText: string | null;
	readonly status: ApprovalStatus;
	readonly annotatorNotes: string | null;
	readonly readwiseHighlightId: string | null;
	readonly decidedAt: Date | null;
	readonly publishedAt: Date | null;
	readonly createdAt: Date;
}

export interface NewApproval {
	readonly id: string;
	readonly documentId: string;
	readonly proposalId: string;
	readonly candidateIndex: number;
	readonly originalText: string;
}

export interface ApprovalFilters {
	readonly documentId?: string;
	readonly proposalId?: string;
	readonly status?: ApprovalStatus | readonly ApprovalStatus[];
	readonly pendingOnly?: boolean;
}

export interface IApprovalRepository {
	findById(id: string): RepositoryResult<Approval | null>;
	findByProposalId(proposalId: string): RepositoryResult<readonly Approval[]>;
	findByDocumentId(documentId: string): RepositoryResult<readonly Approval[]>;
	findPendingByDocumentId(documentId: string): RepositoryResult<readonly Approval[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: ApprovalFilters,
	): RepositoryResult<PaginatedResult<Approval>>;
	create(data: NewApproval): RepositoryResult<Approval>;
	createMany(data: readonly NewApproval[]): RepositoryResult<readonly Approval[]>;
	update(id: string, data: Partial<NewApproval>): RepositoryResult<Approval | null>;
	approve(id: string, editedText?: string, notes?: string): RepositoryResult<Approval | null>;
	reject(id: string, notes?: string): RepositoryResult<Approval | null>;
	markPublished(id: string, readwiseHighlightId: string): RepositoryResult<Approval | null>;
	delete(id: string): RepositoryResult<boolean>;
	countByStatus(documentId?: string): RepositoryResult<Record<ApprovalStatus, number>>;
}

// =============================================================================
// Rejection Repository Interface
// =============================================================================

export type RejectionCategory =
	| "too_generic"
	| "too_specific"
	| "wrong_section"
	| "out_of_context"
	| "incomplete"
	| "not_interesting"
	| "already_known"
	| "not_actionable"
	| "off_topic"
	| "factually_wrong"
	| "misleading"
	| "duplicate"
	| "poor_phrasing"
	| "formatting_issue"
	| "truncated"
	| "encoding_issue"
	| "summary_too_long"
	| "summary_too_short"
	| "summary_inaccurate"
	| "other";

export interface Rejection {
	readonly id: string;
	readonly approvalId: string;
	readonly proposalId: string;
	readonly documentId: string;
	readonly candidateIndex: number;
	readonly rejectedText: string;
	readonly isSummary: boolean;
	readonly category: RejectionCategory;
	readonly freeformReason: string | null;
	readonly documentTitle: string | null;
	readonly modelUsed: string | null;
	readonly promptVersion: string | null;
	readonly documentCategory: string | null;
	readonly createdAt: Date;
}

export interface NewRejection {
	readonly approvalId: string;
	readonly proposalId: string;
	readonly documentId: string;
	readonly candidateIndex: number;
	readonly rejectedText: string;
	readonly isSummary?: boolean;
	readonly category: RejectionCategory;
	readonly freeformReason?: string | null;
	readonly documentTitle?: string | null;
	readonly modelUsed?: string | null;
	readonly promptVersion?: string | null;
	readonly documentCategory?: string | null;
}

export interface RejectionFilters {
	readonly category?: RejectionCategory;
	readonly documentCategory?: string;
	readonly modelUsed?: string;
	readonly startDate?: Date;
	readonly endDate?: Date;
	readonly documentId?: string;
}

export interface CategoryStats {
	readonly category: RejectionCategory;
	readonly count: number;
	readonly percentage: number;
}

export interface RejectionAnalyticsSummary {
	readonly totalRejections: number;
	readonly byCategory: readonly CategoryStats[];
	readonly byDocumentCategory: Record<string, number>;
	readonly byModel: Record<string, number>;
	readonly timeRange: {
		readonly start: Date;
		readonly end: Date;
	};
}

export interface IRejectionRepository {
	findById(id: string): RepositoryResult<Rejection | null>;
	findByApprovalId(approvalId: string): RepositoryResult<Rejection | null>;
	findByDocumentId(documentId: string): RepositoryResult<readonly Rejection[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: RejectionFilters,
	): RepositoryResult<PaginatedResult<Rejection>>;
	create(data: NewRejection): RepositoryResult<Rejection>;
	delete(id: string): RepositoryResult<boolean>;
	getAnalytics(filters?: RejectionFilters): RepositoryResult<RejectionAnalyticsSummary>;
	getCategoryBreakdown(filters?: RejectionFilters): RepositoryResult<readonly CategoryStats[]>;
	getTopRejectedPatterns(
		limit?: number,
	): RepositoryResult<readonly { pattern: string; count: number; examples: readonly string[] }[]>;
	getRejectionTrend(days?: number): RepositoryResult<readonly { date: string; count: number }[]>;
}

// =============================================================================
// Event Repository Interface
// =============================================================================

export type EventType =
	| "document_ingested"
	| "proposals_generated"
	| "candidate_approved"
	| "candidate_rejected"
	| "highlights_published"
	| "index_upserted"
	| "graph_canonicalization_needed"
	| "graph_canonicalization_resolved"
	| "question_asked"
	| "answer_generated";

export interface Event {
	readonly id: string;
	readonly type: EventType;
	readonly payload: Record<string, unknown>;
	readonly correlationId: string | null;
	readonly causationId: string | null;
	readonly processedAt: Date | null;
	readonly createdAt: Date;
}

export interface NewEvent {
	readonly type: EventType;
	readonly payload: Record<string, unknown>;
	readonly correlationId?: string | null;
	readonly causationId?: string | null;
}

export interface EventFilters {
	readonly type?: EventType | readonly EventType[];
	readonly correlationId?: string;
	readonly startDate?: Date;
	readonly endDate?: Date;
}

export interface IEventRepository {
	findById(id: string): RepositoryResult<Event | null>;
	findByCorrelationId(correlationId: string): RepositoryResult<readonly Event[]>;
	findUnprocessed(limit?: number): RepositoryResult<readonly Event[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: EventFilters,
	): RepositoryResult<PaginatedResult<Event>>;
	create(data: NewEvent): RepositoryResult<Event>;
	createMany(data: readonly NewEvent[]): RepositoryResult<readonly Event[]>;
	markProcessed(id: string): RepositoryResult<Event | null>;
	delete(id: string): RepositoryResult<boolean>;
	countByType(startDate?: Date, endDate?: Date): RepositoryResult<Record<string, number>>;
}

// =============================================================================
// Run Repository Interface
// =============================================================================

export type RunStatus = "pending" | "running" | "completed" | "failed" | "cancelled";

export interface Run {
	readonly id: string;
	readonly workflowName: string;
	readonly workflowVersion: string | null;
	readonly triggeredBy: string | null;
	readonly documentId: string | null;
	readonly status: RunStatus;
	readonly errorMessage: string | null;
	readonly errorStack: string | null;
	readonly durationMs: number | null;
	readonly stepsCompleted: number | null;
	readonly totalSteps: number | null;
	readonly input: Record<string, unknown> | null;
	readonly output: Record<string, unknown> | null;
	readonly createdAt: Date;
	readonly startedAt: Date | null;
	readonly completedAt: Date | null;
}

export interface NewRun {
	readonly workflowName: string;
	readonly workflowVersion?: string | null;
	readonly triggeredBy?: string | null;
	readonly documentId?: string | null;
	readonly input?: Record<string, unknown> | null;
	readonly totalSteps?: number | null;
}

export interface RunFilters {
	readonly workflowName?: string;
	readonly status?: RunStatus | readonly RunStatus[];
	readonly documentId?: string;
	readonly startDate?: Date;
	readonly endDate?: Date;
}

export interface RunMetrics {
	readonly total: number;
	readonly byStatus: Record<RunStatus, number>;
	readonly averageDurationMs: number | null;
	readonly successRate: number;
}

export interface IRunRepository {
	findById(id: string): RepositoryResult<Run | null>;
	findByDocumentId(documentId: string): RepositoryResult<readonly Run[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: RunFilters,
	): RepositoryResult<PaginatedResult<Run>>;
	create(data: NewRun): RepositoryResult<Run>;
	update(id: string, data: Partial<NewRun>): RepositoryResult<Run | null>;
	start(id: string): RepositoryResult<Run | null>;
	complete(id: string, output?: Record<string, unknown>): RepositoryResult<Run | null>;
	fail(id: string, errorMessage: string, errorStack?: string): RepositoryResult<Run | null>;
	cancel(id: string): RepositoryResult<Run | null>;
	updateProgress(
		id: string,
		stepsCompleted: number,
		totalSteps?: number,
	): RepositoryResult<Run | null>;
	delete(id: string): RepositoryResult<boolean>;
	getMetrics(workflowName?: string, startDate?: Date, endDate?: Date): RepositoryResult<RunMetrics>;
}

// =============================================================================
// AI Usage Repository Interface
// =============================================================================

export interface AiUsage {
	readonly id: string;
	readonly provider: string;
	readonly modelId: string;
	readonly inputTokens: number;
	readonly outputTokens: number;
	readonly totalTokens: number;
	readonly inputCostUsd: number | null;
	readonly outputCostUsd: number | null;
	readonly totalCostUsd: number | null;
	readonly operation: string;
	readonly documentId: string | null;
	readonly runId: string | null;
	readonly latencyMs: number | null;
	readonly cached: boolean;
	readonly createdAt: Date;
}

export interface NewAiUsage {
	readonly provider: string;
	readonly modelId: string;
	readonly inputTokens: number;
	readonly outputTokens: number;
	readonly totalTokens: number;
	readonly inputCostUsd?: number | null;
	readonly outputCostUsd?: number | null;
	readonly totalCostUsd?: number | null;
	readonly operation: string;
	readonly documentId?: string | null;
	readonly runId?: string | null;
	readonly latencyMs?: number | null;
	readonly cached?: boolean;
}

export interface AiUsageFilters {
	readonly provider?: string;
	readonly modelId?: string;
	readonly operation?: string;
	readonly documentId?: string;
	readonly runId?: string;
	readonly startDate?: Date;
	readonly endDate?: Date;
}

export interface AiUsageStats {
	readonly totalRequests: number;
	readonly totalInputTokens: number;
	readonly totalOutputTokens: number;
	readonly totalTokens: number;
	readonly totalCostUsd: number;
	readonly averageLatencyMs: number | null;
	readonly cacheHitRate: number;
	readonly byOperation: Record<string, OperationStats>;
	readonly byModel: Record<string, ModelStats>;
}

export interface OperationStats {
	readonly count: number;
	readonly totalTokens: number;
	readonly totalCostUsd: number;
	readonly averageLatencyMs: number | null;
}

export interface ModelStats {
	readonly count: number;
	readonly totalInputTokens: number;
	readonly totalOutputTokens: number;
	readonly totalCostUsd: number;
}

export interface IAiUsageRepository {
	findById(id: string): RepositoryResult<AiUsage | null>;
	findByDocumentId(documentId: string): RepositoryResult<readonly AiUsage[]>;
	findByRunId(runId: string): RepositoryResult<readonly AiUsage[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: AiUsageFilters,
	): RepositoryResult<PaginatedResult<AiUsage>>;
	create(data: NewAiUsage): RepositoryResult<AiUsage>;
	createMany(data: readonly NewAiUsage[]): RepositoryResult<readonly AiUsage[]>;
	delete(id: string): RepositoryResult<boolean>;
	deleteOlderThan(date: Date): RepositoryResult<number>;
	getStats(startDate?: Date, endDate?: Date): RepositoryResult<AiUsageStats>;
	getTotalCost(startDate?: Date, endDate?: Date): RepositoryResult<number>;
}
