/**
 * @my-second-brain/domain
 *
 * Pure domain layer for the PKM system.
 * Contains entities, enums, services, and events with no external dependencies.
 */

// =============================================================================
// Enums
// =============================================================================

export {
	DocStatus,
	DocCategory,
	DocLocation,
	Modality,
	ProposalStatus,
	PointType,
	EdgeType,
	ConceptSource,
	ConfidenceLevel,
	SourceProfileCompleteness,
	SourceProfileOrigin,
	SourceProfileTrust,
	SourceProfileClaimPolicy,
	ClaimTrustState,
	EvidenceExtractionMethod,
	SynthesisInsightType,
	TensionKind,
	OpenQuestionStatus,
	ContentDraftStatus,
	ContentDraftVersionSource,
	ContentDraftPlatform,
	ContentCalendarStatus,
	ContentCalendarApprovalState,
	PublishSnapshotStatus,
	PublishingAuditEventType,
	PublishingJobStatus,
	PublishingJobEventType,
	PublishingPlatformConnectionStatus,
	PublishingAdapterErrorKind,
	PublishingValidationSeverity,
	PublishingMediaType,
	ContentDraftGroundingType,
	ContentIdeaStatus,
	ContentIdeaFormat,
	ContentAudience,
	ContentTone,
	ContentAngleType,
	ContentSourceStrength,
	ContentIdeaGroundingType,
	ContentIdeaEventType,
	ContentMemorySourceType,
	PerformanceFeedbackSource,
	PerformanceFeedbackTargetType,
	ResearchRadarSource,
	ResearchRadarStatus,
	ResearchRadarDomain,
	ResearchRadarMappingStatus,
	ResearchRadarTaskType,
	ResearchRadarTaskStatus,
	GapQueueStatus,
	GapQueueAutomationSafety,
	GapQueueEventType,
	GapQueueRunStatus,
	getConfidenceLevel,
	AUTO_APPLY_THRESHOLD,
	HUMAN_REVIEW_THRESHOLD,
} from "./enums/index.ts";

// =============================================================================
// Entities
// =============================================================================

// Document entity
export {
	type Doc,
	type DocId,
	type DocMetadata,
	type DocTimestamps,
	type TranscriptSegment,
	type AudioMeta,
	type ImageMeta,
	type VideoMeta,
	type DocumentMeta,
	type ModalityMeta,
	type CreateDocInput,
	docId,
	createDoc,
	updateDocStatus,
	canProcess,
	hasContent,
	getPlainText,
} from "./entities/index.ts";

// Highlight entity
export {
	type Highlight,
	type HighlightId,
	type TextPosition,
	type TextHash,
	type Provenance,
	type CreateHighlightInput,
	highlightId,
	textHash,
	createHighlight,
	markPublished,
	getHighlightLength,
	isPublished,
} from "./entities/index.ts";

// Proposal entity
export {
	type Proposal,
	type ProposalId,
	type ProposalCandidate,
	type CreateProposalInput,
	type CreateCandidateInput,
	proposalId,
	createProposal,
	updateCandidateStatus,
	approveCandidate,
	editCandidate,
	rejectCandidate,
	getApprovedCandidates,
	getPendingCandidates,
	getRejectedCandidates,
	hasApprovedCandidates,
	isFullyReviewed,
	getCandidateFinalText,
	isExpired,
} from "./entities/index.ts";

// Concept entity
export {
	type Concept,
	type ConceptId,
	type NormalizedName,
	type ConceptProvenance,
	type ConceptEmbedding,
	type ConceptMatchCandidate,
	type CanonalizationResult,
	type CreateConceptInput,
	conceptId,
	normalizeName,
	createConcept,
	addAlias,
	setEmbedding,
	markCanonical,
	incrementMentionCount,
	getConceptConfidenceLevel,
	needsHumanReview,
} from "./entities/index.ts";

// Edge and Chunk entities
export {
	type Edge,
	type EdgeId,
	type Chunk,
	type ChunkId,
	type NodeRef,
	type EdgeProvenance,
	type CreateEdgeInput,
	type CreateChunkInput,
	edgeId,
	chunkId,
	docNode,
	chunkNode,
	highlightNode,
	conceptNode,
	createEdge,
	updateWeight,
	needsEdgeReview,
	isBidirectional,
	isHomogeneous,
	generateEdgeId,
	createChunk,
} from "./entities/index.ts";

// Source Profile entity
export {
	type SourceProfile,
	type SourceProfileId,
	type SourceProcessingPolicy,
	type SourceProfileClassificationInput,
	sourceProfileId,
	classifySourceProfile,
} from "./entities/index.ts";

// Optional owned full source for a Readwise highlights-only book
export {
	BOOK_SOURCE_FORMATS,
	BOOK_SOURCE_STATUSES,
	type BookSourceAttachment,
	type BookSourceFormat,
	type BookSourceStatus,
	getBookSourceAttachment,
	isBookSourceFormat,
	updateBookSourceAttachment,
	withBookSourceAttachment,
} from "./entities/index.ts";

// Knowledge Synthesis entity
export {
	CLAIM_TRUST_STATE_TRANSITIONS,
	DEFAULT_EVIDENCE_EXTRACTION_METHOD,
	DEFAULT_OPEN_QUESTION_STATUS,
	MEANINGFUL_TENSION_KINDS,
	SYNTHESIS_INSIGHT_TYPES,
	type ClaimDraft,
	type ClaimExtractionPolicyDecision,
	type ClaimId,
	type ClaimTrustStateTransitionDecision,
	type EvidenceDraft,
	type EvidenceLocation,
	type EvidenceRecordId,
	type SynthesisInsightDraft,
	type SynthesisInsightId,
	type SynthesisPolicySourceProfile,
	type SynthesisSourceCoverage,
	type TensionMeaningfulnessInput,
	type TopicId,
	type TopicHighValueScore,
	type TopicHighValueScoreInput,
	type TopicHighValueSignals,
	type TopicPageCitationInput,
	type TopicPageFreshnessDecision,
	type TopicPageFreshnessInput,
	type TopicPageId,
	type TopicPageInsightInput,
	type TopicPageKeyPoint,
	type TopicPageSourceQualityStatus,
	type TopicPageStructuredContent,
	buildSynthesisSourceCoverage,
	buildTopicPageSourceQualityStatus,
	claimId,
	clampConfidence,
	createReferenceEvidenceLocation,
	evaluateTopicPageFreshness,
	evaluateClaimExtractionPolicy,
	evaluateClaimTrustStateTransition,
	evidenceRecordId,
	findEvidenceTextLocation,
	getAllowedClaimTrustTransitions,
	inferClaimTrustState,
	isMeaningfulTensionCandidate,
	normalizeTopicLabel,
	scoreHighValueTopic,
	synthesisInsightId,
	topicId,
	topicPageId,
	validateTopicPageKeyPointCitations,
} from "./entities/index.ts";

// Creator Engine entity
export {
	type ContentDraftGroundingPolicy,
	type ContentDraftGroundingPolicyInput,
	type ContentCalendarStatusTransition,
	type ContentCalendarStatusTransitionInput,
	type ContentIdeaRanking,
	type ContentIdeaRankingInput,
	type ContentIdeaReviewPolicy,
	type ContentIdeaReviewPolicyInput,
	type ContentIdeaLifecycleTransition,
	type ContentIdeaLifecycleTransitionInput,
	type ContentMemoryReuseCandidate,
	type ContentMemoryReuseCheck,
	type ContentMemoryReuseMatch,
	type ContentMemoryReuseMatchKind,
	type ContentMemoryReuseStatus,
	type ContentMemoryReuseSubject,
	type PublishSnapshotCancellationInput,
	type PublishSnapshotGate,
	type PublishSnapshotPostingGateInput,
	type PublishingApprovalPolicy,
	type PublishingApprovalPolicyInput,
	type PerformanceFeedbackMetricsInput,
	type PerformanceFeedbackSignal,
	type PerformanceFeedbackSignalInput,
	type ResearchRadarMappingEvaluation,
	type ResearchRadarMappingInput,
	classifyContentSourceStrength,
	clampScore,
	evaluateContentCalendarStatusTransition,
	evaluateContentDraftGroundingPolicy,
	evaluateContentIdeaLifecycleTransition,
	evaluateContentIdeaReviewPolicy,
	evaluateContentMemoryReuse,
	evaluatePublishSnapshotCancellation,
	evaluatePublishSnapshotPostingGate,
	evaluatePublishingApprovalPolicy,
	evaluatePerformanceFeedbackSignal,
	evaluateResearchRadarMapping,
	normalizeContentIdeaTitle,
	scoreContentIdeaRanking,
} from "./entities/index.ts";

// Publishing System entity
export {
	DEFAULT_PUBLISHING_PLATFORM_CAPABILITIES,
	LINKEDIN_PUBLISHING_CAPABILITIES,
	X_STANDARD_PUBLISHING_CAPABILITIES,
	type PublishSnapshotPlatformPreview,
	type PublishSnapshotPlatformPreviewInput,
	type PublishSnapshotPlatformValidation,
	type PublishSnapshotPlatformValidationInput,
	type PublishingCredentialIsolationInput,
	type PublishingCredentialIsolationResult,
	type PublishingJobRetryDecision,
	type PublishingJobRetryInput,
	type PublishingJobTransitionInput,
	type PublishingMediaReference,
	type PublishingPlatformAccountPolicy,
	type PublishingPlatformAccountPolicyInput,
	type PublishingPlatformCapabilities,
	type PublishingSchedulePolicy,
	type PublishingSchedulePolicyInput,
	type PublishingValidationIssue,
	buildPublishingJobIdempotencyKey,
	buildPublishSnapshotPlatformPreview,
	canCancelPublishingJob,
	canReschedulePublishingJob,
	evaluatePublishingJobRetry,
	evaluatePublishingPlatformAccount,
	evaluatePublishingSchedulePolicy,
	isTerminalPublishingJobStatus,
	parsePublishingMediaRef,
	validatePublishSnapshotForPlatform,
	validatePublishingCredentialIsolation,
} from "./entities/index.ts";

// Corpus Coverage entity
export {
	type CorpusCoverageBucket,
	type CorpusCoverageCountsInput,
	type CorpusCoverageHealth,
	type CorpusCoverageSummary,
	CORPUS_COVERAGE_COMPLETENESS_VALUES,
	CORPUS_COVERAGE_ORIGIN_VALUES,
	CORPUS_COVERAGE_TRUST_VALUES,
	summarizeCorpusCoverage,
	summarizeCorpusCoverageCounts,
} from "./entities/index.ts";

// Gap Queue entity
export {
	GAP_QUEUE_AUTOMATION_SOURCE_ORIGINS,
	MANUAL_ONLY_GAP_TYPES,
	SAFE_REPROCESSING_GAP_TYPES,
	type GapQueueAutomationEligibility,
	type GapQueueAutomationMetadata,
	type GapQueueAutomationSetting,
	type GapQueueEventDraft,
	type GapQueueItem,
	type GapQueueItemDraft,
	type GapQueueItemId,
	type GapQueuePriorityContext,
	type GapQueuePriorityFactors,
	type GapQueueSourceProfile,
	type GapQueueTransitionInput,
	type GapQueueTransitionResult,
	createGapQueueItemsFromSourceProfile,
	evaluateGapQueueAutomationEligibility,
	gapQueueItemId,
	getDefaultGapQueueAutomationSettings,
	resolveSourceProfileGap,
	transitionGapQueueStatus,
} from "./entities/index.ts";

// =============================================================================
// Services
// =============================================================================

// Chunking service
export {
	DEFAULT_CHUNK_SIZE,
	DEFAULT_CHUNK_OVERLAP,
	MAX_CHUNK_SIZE,
	MIN_CHUNK_SIZE,
	type ChunkOptions,
	type ChunkResult,
	type TokenCounter,
	chunkDocument,
	estimateChunkCount,
	estimateTokenCount,
	getChunksInRange,
	findChunkAtPosition,
} from "./services/index.ts";

// Verbatim validation service
export {
	MIN_HIGHLIGHT_LENGTH,
	MAX_HIGHLIGHT_LENGTH,
	type VerbatimValidationResult,
	type CandidateValidationResult,
	computeTextHash,
	verifyHash,
	normalizeForComparison,
	normalizeForFuzzyMatch,
	validateVerbatim,
	validatePositionAndHash,
	validateCandidate,
	validateAllCandidates,
	areAllCandidatesValid,
	getValidCandidates,
	getInvalidCandidates,
} from "./services/index.ts";

// WRRF fusion service
export {
	DEFAULT_K,
	WEIGHT_PRESETS,
	MODALITY_TO_VECTOR,
	type NamedVectorType,
	type ModalityResultItem,
	type ModalityResults,
	type ModalityWeights,
	type FusedResult,
	type ModalityContribution,
	type QueryType,
	wrrf,
	getActiveVectors,
	getWeightPreset,
} from "./services/index.ts";

// Chunk enrichment types (HyDE, summaries, keywords)
export {
	ChunkEnrichmentSchema,
	ChunkEnrichmentBatchSchema,
	type ChunkEnrichment,
	type ChunkEnrichmentBatchEntry,
	type ChunkEnrichmentInput,
	parseChunkEnrichment,
	safeParseChunkEnrichment,
} from "./services/index.ts";

// Query plan types
export {
	MAX_SUB_QUERIES,
	MIN_SUB_QUERY_WEIGHT,
	QueryComplexity,
	SubQuerySchema,
	FilterHintsSchema,
	QueryPlanSchema,
	type SubQuery,
	type FilterHints,
	type QueryPlan,
	type ResolvedFilterHints,
	parseQueryPlan,
	safeParseQueryPlan,
	createPassthroughPlan,
	resolveFilterHints,
} from "./services/index.ts";

// Concept canonicalization service
export {
	AUTO_MERGE_THRESHOLD,
	DEFINITELY_DIFFERENT_THRESHOLD,
	MAX_ALIASES,
	type SimilarityWeights,
	DEFAULT_SIMILARITY_WEIGHTS,
	computeStringSimilarity,
	computeCosineSimilarity,
	computeAliasOverlap,
	computeConceptSimilarity,
	findMatchCandidates,
	getMergeDecision,
	mergeConcepts,
	processCanonalization,
	validateConcept,
	// Modality-aware concept extraction
	type ExtractedConcept,
	type ModalityConceptInput,
	gatherConceptSources,
	buildModalityExtractionPrompt,
	resolveSpeakerAttribution,
	// Cross-modal linking
	type CrossModalLink,
	type DocumentConceptAssociation,
	findCrossModalLinks,
} from "./services/index.ts";

// Modality routing (Reader category + URL → Modality)
export {
	detectModalityFromReaderDoc,
	detectVideoPlatformFromUrl,
	detectDocumentFormatFromUrl,
} from "./services/index.ts";

// Embedded image extraction from HTML
export {
	type EmbeddedImage,
	extractImagesFromHtml,
} from "./services/index.ts";

// BM25 sparse vector generation
export {
	type SparseVector,
	type TokenFrequencies,
	type BM25Params,
	DEFAULT_BM25_PARAMS,
	tokenize,
	isStopword,
	computeTermFrequencies,
	hashToken,
	bm25Score,
	generateSparseVector,
	sparseVectorFromFrequencies,
} from "./services/index.ts";

// =============================================================================
// Errors
// =============================================================================

export {
	type DomainError,
	type ChunkError,
	type ChunkingError,
	type EmptyContentError,
	type ChunkTooLargeError,
	type InvalidChunkOptionsError,
	type VerbatimError,
	type VerbatimNotFoundError,
	type VerbatimHashMismatchError,
	type VerbatimPositionMismatchError,
	type InvalidVerbatimTextError,
	type ConceptError,
	type ConceptNotFoundError,
	type MergeConflictError,
	type CyclicMergeError,
	type InvalidConceptError,
	chunkingError,
	emptyContentError,
	chunkTooLargeError,
	invalidChunkOptionsError,
	verbatimNotFoundError,
	verbatimHashMismatchError,
	verbatimPositionMismatchError,
	invalidVerbatimTextError,
	conceptNotFoundError,
	mergeConflictError,
	cyclicMergeError,
	invalidConceptError,
	isChunkError,
	isVerbatimError,
	isConceptError,
} from "./errors.ts";

// =============================================================================
// Events
// =============================================================================

export {
	type DomainEvent,
	type EventMetadata,
	type DocumentIngestedPayload,
	type DocumentIngestedEvent,
	type DocumentStatusChangedPayload,
	type DocumentStatusChangedEvent,
	type ProposalsGeneratedPayload,
	type ProposalsGeneratedEvent,
	type CandidateApprovedPayload,
	type CandidateApprovedEvent,
	type CandidateRejectedPayload,
	type CandidateRejectedEvent,
	type HighlightsPublishedPayload,
	type HighlightsPublishedEvent,
	type IndexUpsertedPayload,
	type IndexUpsertedEvent,
	type ChunksCreatedPayload,
	type ChunksCreatedEvent,
	type GraphCanonicalizationNeededPayload,
	type GraphCanonicalizationNeededEvent,
	type GraphCanonicalizationResolvedPayload,
	type GraphCanonicalizationResolvedEvent,
	type QuestionAskedPayload,
	type QuestionAskedEvent,
	type AnswerGeneratedPayload,
	type AnswerGeneratedEvent,
	type DocumentEvent,
	type ProposalEvent,
	type HighlightEvent,
	type IndexEvent,
	type GraphEvent,
	type QueryEvent,
	type AnyDomainEvent,
	createEventMetadata,
	documentIngested,
	proposalsGenerated,
	highlightsPublished,
	indexUpserted,
	graphCanonicalizationNeeded,
	graphCanonicalizationResolved,
} from "./events.ts";
