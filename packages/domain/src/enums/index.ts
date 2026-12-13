/**
 * Domain Enums
 *
 * Pure TypeScript enums and union types for the PKM domain.
 * These are independent of database representations.
 */

// =============================================================================
// Document Status
// =============================================================================

/**
 * Document lifecycle status
 * queued → proposing → awaiting_approval → committed | skipped | error
 */
export const DocStatus = {
	/** Document ingested, waiting for processing */
	Queued: "queued",
	/** Proposals are being generated */
	Proposing: "proposing",
	/** Proposals ready, awaiting user review */
	AwaitingApproval: "awaiting_approval",
	/** Highlights published, document archived */
	Committed: "committed",
	/** User skipped the document */
	Skipped: "skipped",
	/** Processing failed with error */
	Error: "error",
} as const;

export type DocStatus = (typeof DocStatus)[keyof typeof DocStatus];

// =============================================================================
// Document Category
// =============================================================================

/**
 * Document category from Readwise Reader
 */
export const DocCategory = {
	Article: "article",
	Email: "email",
	Rss: "rss",
	Highlight: "highlight",
	Note: "note",
	Pdf: "pdf",
	Epub: "epub",
	Tweet: "tweet",
	Video: "video",
	Podcast: "podcast",
} as const;

export type DocCategory = (typeof DocCategory)[keyof typeof DocCategory];

// =============================================================================
// Document Location
// =============================================================================

/**
 * Document location in Reader
 */
export const DocLocation = {
	New: "new",
	Later: "later",
	Shortlist: "shortlist",
	Archive: "archive",
	Feed: "feed",
} as const;

export type DocLocation = (typeof DocLocation)[keyof typeof DocLocation];

// =============================================================================
// Proposal Status
// =============================================================================

/**
 * Proposal candidate status
 */
export const ProposalStatus = {
	/** Pending user review */
	Pending: "pending",
	/** Approved by user */
	Approved: "approved",
	/** Rejected by user */
	Rejected: "rejected",
	/** Edited by user (implies approved) */
	Edited: "edited",
} as const;

export type ProposalStatus = (typeof ProposalStatus)[keyof typeof ProposalStatus];

// =============================================================================
// Point Type (Qdrant)
// =============================================================================

/**
 * Type of point stored in Qdrant vector database
 */
export const PointType = {
	/** Raw document chunk (uncurated) */
	RawChunk: "raw_chunk",
	/** Curated highlight (approved by user) */
	Highlight: "highlight",
	/** Document summary */
	Summary: "summary",
	/** Concept/entity embedding */
	Concept: "concept",
	/** Figure/image embedding extracted from document media */
	Figure: "figure",
	/** Table image embedding extracted from document media */
	Table: "table",
	/** Video scene embedding, optionally carrying a keyframe image vector */
	SceneEmbedding: "scene_embedding",
	/** Embedded image extracted from a text/Reader document */
	EmbeddedImage: "embedded_image",
} as const;

export type PointType = (typeof PointType)[keyof typeof PointType];

// =============================================================================
// Edge Type (Neo4j)
// =============================================================================

/**
 * Relationship types in the knowledge graph
 */
export const EdgeType = {
	/** Document has chunk relationship */
	HasChunk: "HAS_CHUNK",
	/** Document has highlight relationship */
	HasHighlight: "HAS_HIGHLIGHT",
	/** Chunk/Highlight mentions a concept */
	Mentions: "MENTIONS",
	/** Chunk/Highlight is about a concept */
	About: "ABOUT",
	/** Concept is related to another concept */
	RelatedTo: "RELATED_TO",
	/** Topic label is an alias for a canonical Topic */
	AliasOf: "ALIAS_OF",
	/** Topic is narrower than a broader canonical Topic */
	NarrowerThan: "NARROWER_THAN",
	/** Topic is broader than another Topic */
	BroaderThan: "BROADER_THAN",
	/** Topic is a close semantic match to another Topic */
	CloseMatch: "CLOSE_MATCH",
	/** Causal relationship between concepts */
	Causes: "CAUSES",
	/** Contradicts relationship between concepts */
	Contradicts: "CONTRADICTS",
	/** Supports relationship between concepts */
	Supports: "SUPPORTS",
	/** Concept belongs to a community */
	BelongsTo: "BELONGS_TO",
	/** Cross-modal link between documents sharing a concept across modalities */
	CrossModalLink: "CROSS_MODAL_LINK",
} as const;

export type EdgeType = (typeof EdgeType)[keyof typeof EdgeType];

// =============================================================================
// Concept Source
// =============================================================================

/**
 * How a concept was created
 */
export const ConceptSource = {
	/** Extracted by AI from text */
	AiExtracted: "ai_extracted",
	/** Manually created by user */
	UserCreated: "user_created",
	/** Merged from multiple concepts */
	Merged: "merged",
	/** Imported from external source */
	Imported: "imported",
} as const;

export type ConceptSource = (typeof ConceptSource)[keyof typeof ConceptSource];

// =============================================================================
// Confidence Level
// =============================================================================

/**
 * Confidence level for AI-generated content
 */
export const ConfidenceLevel = {
	/** High confidence (>= 0.9) - auto-apply */
	High: "high",
	/** Medium confidence (0.75-0.9) - auto-apply with lower priority */
	Medium: "medium",
	/** Low confidence (0.5-0.75) - requires human review */
	Low: "low",
	/** Very low confidence (< 0.5) - likely incorrect */
	VeryLow: "very_low",
} as const;

export type ConfidenceLevel = (typeof ConfidenceLevel)[keyof typeof ConfidenceLevel];

/**
 * Get confidence level from a numeric score
 */
export function getConfidenceLevel(score: number): ConfidenceLevel {
	if (score >= 0.9) return ConfidenceLevel.High;
	if (score >= 0.75) return ConfidenceLevel.Medium;
	if (score >= 0.5) return ConfidenceLevel.Low;
	return ConfidenceLevel.VeryLow;
}

/**
 * Threshold for auto-applying AI decisions (canonicalization, etc.)
 */
export const AUTO_APPLY_THRESHOLD = 0.75;

/**
 * Threshold below which decisions are flagged for human review
 */
export const HUMAN_REVIEW_THRESHOLD = 0.75;

// =============================================================================
// Modality
// =============================================================================

/**
 * Content modality for multimodal knowledge base support.
 * Determines how a document is processed, embedded, and retrieved.
 */
export const Modality = {
	/** Text-based content (articles, notes, emails, tweets) */
	Text: "text",
	/** Audio content (podcasts, voice notes, meeting recordings) */
	Audio: "audio",
	/** Image content (screenshots, diagrams, infographics, photos) */
	Image: "image",
	/** Video content (YouTube videos, lectures, tutorials) */
	Video: "video",
	/** Visual documents with layout (PDFs with tables/charts, slides, handwritten notes) */
	Document: "document",
} as const;

export type Modality = (typeof Modality)[keyof typeof Modality];

// =============================================================================
// Source Profiles
// =============================================================================

/**
 * How complete a Source is for synthesis and claim-making.
 */
export const SourceProfileCompleteness = {
	Complete: "complete",
	Partial: "partial",
	TranscriptOnly: "transcript_only",
	MetadataOnly: "metadata_only",
	MissingSource: "missing_source",
	Unknown: "unknown",
} as const;

export type SourceProfileCompleteness =
	(typeof SourceProfileCompleteness)[keyof typeof SourceProfileCompleteness];

/**
 * Upstream origin for a Source.
 */
export const SourceProfileOrigin = {
	Reader: "reader",
	Readwise: "readwise",
	Upload: "upload",
	Url: "url",
	Podcast: "podcast",
	Video: "video",
	BookHighlights: "book_highlights",
	ChatGptToReadwise: "chatgpt_to_readwise",
	FutureConnector: "future_connector",
	Unknown: "unknown",
} as const;

export type SourceProfileOrigin = (typeof SourceProfileOrigin)[keyof typeof SourceProfileOrigin];

/**
 * Trust posture for synthesized work from a Source.
 */
export const SourceProfileTrust = {
	HighIntent: "high_intent",
	Standard: "standard",
	Limited: "limited",
	Unknown: "unknown",
} as const;

export type SourceProfileTrust = (typeof SourceProfileTrust)[keyof typeof SourceProfileTrust];

/**
 * Claim-making policy derived from source completeness and sensitivity.
 */
export const SourceProfileClaimPolicy = {
	FullSynthesis: "full_synthesis",
	LimitedSynthesis: "limited_synthesis",
	MetadataOnly: "metadata_only",
	NoClaims: "no_claims",
	Unknown: "unknown",
} as const;

export type SourceProfileClaimPolicy =
	(typeof SourceProfileClaimPolicy)[keyof typeof SourceProfileClaimPolicy];

// =============================================================================
// Knowledge Synthesis
// =============================================================================

/**
 * Owner-visible trust posture for generated Claims.
 */
export const ClaimTrustState = {
	Draft: "draft",
	Supported: "supported",
	Reviewed: "reviewed",
	Weak: "weak",
	Conflicted: "conflicted",
	Deprecated: "deprecated",
} as const;

export type ClaimTrustState = (typeof ClaimTrustState)[keyof typeof ClaimTrustState];

/**
 * How Evidence was created or attached to a Claim.
 */
export const EvidenceExtractionMethod = {
	AiExtracted: "ai_extracted",
	Manual: "manual",
	Imported: "imported",
} as const;

export type EvidenceExtractionMethod =
	(typeof EvidenceExtractionMethod)[keyof typeof EvidenceExtractionMethod];

/**
 * Structured synthesis objects beyond Claims and Evidence.
 */
export const SynthesisInsightType = {
	Example: "example",
	OpenQuestion: "open_question",
	Tension: "tension",
} as const;

export type SynthesisInsightType = (typeof SynthesisInsightType)[keyof typeof SynthesisInsightType];

/**
 * Meaningful Tension categories. Data-quality extraction errors are not
 * represented as Tensions.
 */
export const TensionKind = {
	Disagreement: "disagreement",
	Tradeoff: "tradeoff",
	Contradiction: "contradiction",
	CompetingFrame: "competing_frame",
} as const;

export type TensionKind = (typeof TensionKind)[keyof typeof TensionKind];

/**
 * Owner-visible lifecycle for Open Questions.
 */
export const OpenQuestionStatus = {
	Open: "open",
	Resolved: "resolved",
	Dismissed: "dismissed",
} as const;

export type OpenQuestionStatus = (typeof OpenQuestionStatus)[keyof typeof OpenQuestionStatus];

// =============================================================================
// Creator Engine
// =============================================================================

/**
 * Owner-visible Content Idea lifecycle. Later workflow issues add actions, but
 * the inbox needs stable status values from the first Creator Engine slice.
 */
export const ContentIdeaStatus = {
	Generated: "generated",
	Saved: "saved",
	Rejected: "rejected",
	Merged: "merged",
	Archived: "archived",
} as const;

export type ContentIdeaStatus = (typeof ContentIdeaStatus)[keyof typeof ContentIdeaStatus];

/**
 * Initial Creator Engine format priority from ADR 0011.
 */
export const ContentIdeaFormat = {
	LinkedInPost: "linkedin_post",
	XPost: "x_post",
	XThread: "x_thread",
	LongFormArticleOutline: "long_form_article_outline",
	ConferenceTalkOutline: "conference_talk_outline",
	InternalTrainingOutline: "internal_training_outline",
	PresentationNarrative: "presentation_narrative",
	SlideBySlideOutline: "slide_by_slide_outline",
} as const;

export type ContentIdeaFormat = (typeof ContentIdeaFormat)[keyof typeof ContentIdeaFormat];

/**
 * Product-level audience controls from ADR 0011.
 */
export const ContentAudience = {
	TechnicalBuilder: "technical_builder",
	TechnicalLeader: "technical_leader",
	ExecutiveOperator: "executive_operator",
	FounderOwner: "founder_owner",
	GeneralTechnical: "general_technical",
} as const;

export type ContentAudience = (typeof ContentAudience)[keyof typeof ContentAudience];

/**
 * Product-level tone controls from ADR 0011.
 */
export const ContentTone = {
	Practical: "practical",
	Analytical: "analytical",
	Contrarian: "contrarian",
	Teaching: "teaching",
	CaseStudy: "case_study",
	Strategic: "strategic",
} as const;

export type ContentTone = (typeof ContentTone)[keyof typeof ContentTone];

/**
 * Product-level angle controls from ADR 0011.
 */
export const ContentAngleType = {
	Teach: "teach",
	Argue: "argue",
	Compare: "compare",
	Story: "story",
	Framework: "framework",
	Checklist: "checklist",
	TrendResponse: "trend_response",
} as const;

export type ContentAngleType = (typeof ContentAngleType)[keyof typeof ContentAngleType];

/**
 * Source-strength buckets used by Creator inbox filters.
 */
export const ContentSourceStrength = {
	Weak: "weak",
	Moderate: "moderate",
	Strong: "strong",
} as const;

export type ContentSourceStrength =
	(typeof ContentSourceStrength)[keyof typeof ContentSourceStrength];

/**
 * Grounding targets that can justify a Content Idea.
 */
export const ContentIdeaGroundingType = {
	Topic: "topic",
	TopicPage: "topic_page",
	Claim: "claim",
	Evidence: "evidence",
	Example: "example",
	OpenQuestion: "open_question",
	Tension: "tension",
} as const;

export type ContentIdeaGroundingType =
	(typeof ContentIdeaGroundingType)[keyof typeof ContentIdeaGroundingType];

/**
 * Owner actions that are persisted as lifecycle learning signals.
 */
export const ContentIdeaEventType = {
	Saved: "saved",
	Rejected: "rejected",
	Merged: "merged",
	Regenerated: "regenerated",
	Annotated: "annotated",
} as const;

export type ContentIdeaEventType = (typeof ContentIdeaEventType)[keyof typeof ContentIdeaEventType];

/**
 * Owner-visible Content Draft lifecycle.
 */
export const ContentDraftStatus = {
	Draft: "draft",
	NeedsReview: "needs_review",
	ReadyForReview: "ready_for_review",
	Approved: "approved",
	Archived: "archived",
} as const;

export type ContentDraftStatus = (typeof ContentDraftStatus)[keyof typeof ContentDraftStatus];

/**
 * Origin of a persisted Content Draft version.
 */
// biome-ignore lint/style/useNamingConvention: Domain enum object keys are PascalCase by repo convention.
export const ContentDraftVersionSource = {
	Generated: "generated",
	Edited: "edited",
	Regenerated: "regenerated",
} as const;

export type ContentDraftVersionSource =
	(typeof ContentDraftVersionSource)[keyof typeof ContentDraftVersionSource];

/**
 * Initial social publishing targets supported by grounded draft generation.
 */
export const ContentDraftPlatform = {
	LinkedIn: "linkedin",
	X: "x",
	Internal: "internal",
} as const;

export type ContentDraftPlatform = (typeof ContentDraftPlatform)[keyof typeof ContentDraftPlatform];

/**
 * Editorial planning states for Content Calendar items. These are Creator
 * planning states only; Publishing Approval is modeled separately later.
 */
export const ContentCalendarStatus = {
	idea: "idea",
	selected: "selected",
	drafting: "drafting",
	readyForReview: "ready_for_review",
	approved: "approved",
	scheduled: "scheduled",
	published: "published",
	archived: "archived",
} as const;

export type ContentCalendarStatus =
	(typeof ContentCalendarStatus)[keyof typeof ContentCalendarStatus];

/**
 * Internal review state visible on the Content Calendar before the Publishing
 * System adds immutable publish approvals.
 */
export const ContentCalendarApprovalState = {
	notReviewed: "not_reviewed",
	needsReview: "needs_review",
	internallyApproved: "internally_approved",
	publishingApprovalRequired: "publishing_approval_required",
	publishingApproved: "publishing_approved",
	blocked: "blocked",
} as const;

export type ContentCalendarApprovalState =
	(typeof ContentCalendarApprovalState)[keyof typeof ContentCalendarApprovalState];

/**
 * Immutable Publishing Approval snapshot lifecycle. Posting workflows may only
 * use snapshots that remain approved.
 */
export const PublishSnapshotStatus = {
	Approved: "approved",
	Cancelled: "cancelled",
} as const;

export type PublishSnapshotStatus =
	(typeof PublishSnapshotStatus)[keyof typeof PublishSnapshotStatus];

/**
 * Audit event types emitted by the Publishing Approval boundary.
 */
export const PublishingAuditEventType = {
	SnapshotCreated: "snapshot_created",
	ApprovalGranted: "approval_granted",
	ApprovalCancelled: "approval_cancelled",
} as const;

export type PublishingAuditEventType =
	(typeof PublishingAuditEventType)[keyof typeof PublishingAuditEventType];

export const PublishingPlatformConnectionStatus = {
	connected: "connected",
	missingCredentials: "missing_credentials",
	disabled: "disabled",
	authFailed: "auth_failed",
} as const;

export type PublishingPlatformConnectionStatus =
	(typeof PublishingPlatformConnectionStatus)[keyof typeof PublishingPlatformConnectionStatus];

export const PublishingAdapterErrorKind = {
	authFailed: "auth_failed",
	rateLimited: "rate_limited",
	validationFailed: "validation_failed",
	retryableFailure: "retryable_failure",
	missingCredentials: "missing_credentials",
	unsupportedPlatform: "unsupported_platform",
} as const;

export type PublishingAdapterErrorKind =
	(typeof PublishingAdapterErrorKind)[keyof typeof PublishingAdapterErrorKind];

export const PublishingJobStatus = {
	Scheduled: "scheduled",
	Posting: "posting",
	Retrying: "retrying",
	Posted: "posted",
	Failed: "failed",
	Cancelled: "cancelled",
} as const;

export type PublishingJobStatus = (typeof PublishingJobStatus)[keyof typeof PublishingJobStatus];

export const PublishingJobEventType = {
	Scheduled: "scheduled",
	Rescheduled: "rescheduled",
	Cancelled: "cancelled",
	Claimed: "claimed",
	AttemptStarted: "attempt_started",
	AttemptFailed: "attempt_failed",
	RetryScheduled: "retry_scheduled",
	Posted: "posted",
	DuplicateSkipped: "duplicate_skipped",
	TerminalFailed: "terminal_failed",
	MetricsImportStarted: "metrics_import_started",
	MetricsImported: "metrics_imported",
	MetricsImportFailed: "metrics_import_failed",
	MetricsRetryScheduled: "metrics_retry_scheduled",
	MetricsTerminalFailed: "metrics_terminal_failed",
} as const;

export type PublishingJobEventType =
	(typeof PublishingJobEventType)[keyof typeof PublishingJobEventType];

export const PublishingValidationSeverity = {
	error: "error",
	warning: "warning",
} as const;

export type PublishingValidationSeverity =
	(typeof PublishingValidationSeverity)[keyof typeof PublishingValidationSeverity];

export const PublishingMediaType = {
	image: "image",
	video: "video",
	article: "article",
	document: "document",
	unknown: "unknown",
} as const;

export type PublishingMediaType = (typeof PublishingMediaType)[keyof typeof PublishingMediaType];

/**
 * Grounding targets that justify a Content Draft.
 */
export const ContentDraftGroundingType = {
	Topic: "topic",
	TopicPage: "topic_page",
	ContentIdea: "content_idea",
	Claim: "claim",
	Evidence: "evidence",
	Example: "example",
	OpenQuestion: "open_question",
	Tension: "tension",
} as const;

export type ContentDraftGroundingType =
	(typeof ContentDraftGroundingType)[keyof typeof ContentDraftGroundingType];

/**
 * Sources that can participate in Content Memory.
 */
export const ContentMemorySourceType = {
	ContentIdea: "content_idea",
	ContentDraft: "content_draft",
	PublishedArtifact: "published_artifact",
} as const;

export type ContentMemorySourceType =
	(typeof ContentMemorySourceType)[keyof typeof ContentMemorySourceType];

/**
 * Where Creator Engine Performance Feedback entered the system.
 */
export const PerformanceFeedbackSource = {
	manual: "manual",
	csvImport: "csv_import",
	platformImport: "platform_import",
} as const;

export type PerformanceFeedbackSource =
	(typeof PerformanceFeedbackSource)[keyof typeof PerformanceFeedbackSource];

/**
 * Creator or synthesis object that observed performance should teach.
 */
export const PerformanceFeedbackTargetType = {
	publishSnapshot: "publish_snapshot",
	contentIdea: "content_idea",
	contentDraft: "content_draft",
	angle: "angle",
	topic: "topic",
	claim: "claim",
	contentSeries: "content_series",
} as const;

export type PerformanceFeedbackTargetType =
	(typeof PerformanceFeedbackTargetType)[keyof typeof PerformanceFeedbackTargetType];

/**
 * Where a Research Radar trend entered the system.
 */
export const ResearchRadarSource = {
	manual: "manual",
	csvImport: "csv_import",
	feedImport: "feed_import",
	aiResearch: "ai_research",
} as const;

export type ResearchRadarSource = (typeof ResearchRadarSource)[keyof typeof ResearchRadarSource];

/**
 * Owner-visible lifecycle state for external trend items.
 */
export const ResearchRadarStatus = {
	new: "new",
	saved: "saved",
	dismissed: "dismissed",
} as const;

export type ResearchRadarStatus = (typeof ResearchRadarStatus)[keyof typeof ResearchRadarStatus];

/**
 * Approved initial technology domains for Research Radar.
 */
export const ResearchRadarDomain = {
	ai: "ai",
	softwareDevelopment: "software_development",
	it: "it",
	cybersecurity: "cybersecurity",
	digitalTransformation: "digital_transformation",
	otherTechnology: "other_technology",
} as const;

export type ResearchRadarDomain = (typeof ResearchRadarDomain)[keyof typeof ResearchRadarDomain];

/**
 * Whether an external trend is grounded in owned knowledge.
 */
export const ResearchRadarMappingStatus = {
	unmapped: "unmapped",
	weak: "weak",
	mapped: "mapped",
	strong: "strong",
} as const;

export type ResearchRadarMappingStatus =
	(typeof ResearchRadarMappingStatus)[keyof typeof ResearchRadarMappingStatus];

/**
 * Owner work type created from a Research Radar trend that is not ready for
 * content planning.
 */
export const ResearchRadarTaskType = {
	learning: "learning",
	research: "research",
} as const;

export type ResearchRadarTaskType =
	(typeof ResearchRadarTaskType)[keyof typeof ResearchRadarTaskType];

/**
 * Owner-visible lifecycle state for Research Radar learning and research work.
 */
export const ResearchRadarTaskStatus = {
	open: "open",
	completed: "completed",
	dismissed: "dismissed",
} as const;

export type ResearchRadarTaskStatus =
	(typeof ResearchRadarTaskStatus)[keyof typeof ResearchRadarTaskStatus];

// =============================================================================
// Gap Queue
// =============================================================================

/**
 * Owner-visible state for a Source Profile gap.
 */
export const GapQueueStatus = {
	Open: "open",
	Deferred: "deferred",
	Resolved: "resolved",
	Dismissed: "dismissed",
} as const;

export type GapQueueStatus = (typeof GapQueueStatus)[keyof typeof GapQueueStatus];

/**
 * Whether a gap may be handled by automation without owner intervention.
 */
export const GapQueueAutomationSafety = {
	AutoRunnable: "auto_runnable",
	ManualRequired: "manual_required",
	Blocked: "blocked",
} as const;

export type GapQueueAutomationSafety =
	(typeof GapQueueAutomationSafety)[keyof typeof GapQueueAutomationSafety];

/**
 * Audit events emitted as Gap Queue items move through their lifecycle.
 */
export const GapQueueEventType = {
	Created: "created",
	StatusChanged: "status_changed",
	Resolved: "resolved",
	Dismissed: "dismissed",
	Deferred: "deferred",
	Reopened: "reopened",
	AutomationStarted: "automation_started",
	AutomationSucceeded: "automation_succeeded",
	AutomationFailed: "automation_failed",
	AutomationRefused: "automation_refused",
} as const;

export type GapQueueEventType = (typeof GapQueueEventType)[keyof typeof GapQueueEventType];

/**
 * Last automatic-run outcome for a Gap Queue item.
 */
export const GapQueueRunStatus = {
	NotRun: "not_run",
	Running: "running",
	Succeeded: "succeeded",
	RetryableFailed: "retryable_failed",
	TerminalFailed: "terminal_failed",
	Refused: "refused",
} as const;

export type GapQueueRunStatus = (typeof GapQueueRunStatus)[keyof typeof GapQueueRunStatus];
