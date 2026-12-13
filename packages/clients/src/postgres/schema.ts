/**
 * PostgreSQL Database Schema
 *
 * This module defines the complete database schema for the PKM system using Drizzle ORM.
 * Tables: documents, proposals, approvals, rejections, runs, events, decision_records, ai_usage, embeddings_cache, indexing_jobs
 */

import { sql } from "drizzle-orm";
import {
	boolean,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	real,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	varchar,
} from "drizzle-orm/pg-core";

// =============================================================================
// Enums
// =============================================================================

/**
 * Document lifecycle status
 * queued → proposing → awaiting_approval → committed | skipped | error
 */
export const documentStatusEnum = pgEnum("document_status", [
	"queued",
	"proposing",
	"awaiting_approval",
	"committed",
	"skipped",
	"error",
]);

/**
 * End-to-end processing lifecycle, independent from curation/review status.
 */
export const documentProcessingStatusEnum = pgEnum("document_processing_status", [
	"queued",
	"processing",
	"completed",
	"failed",
]);

/**
 * Document category from Readwise Reader
 */
export const documentCategoryEnum = pgEnum("document_category", [
	"article",
	"email",
	"rss",
	"highlight",
	"note",
	"pdf",
	"epub",
	"tweet",
	"video",
	"podcast",
]);

/**
 * Document location in Reader
 */
export const documentLocationEnum = pgEnum("document_location", [
	"new",
	"later",
	"shortlist",
	"archive",
	"feed",
]);

/**
 * Proposal candidate status
 */
export const proposalStatusEnum = pgEnum("proposal_status", [
	"pending",
	"approved",
	"rejected",
	"edited",
]);

/**
 * Rejection reason categories for feedback loop
 */
export const rejectionCategoryEnum = pgEnum("rejection_category", [
	// Content quality issues
	"too_generic",
	"too_specific",
	"wrong_section",
	"out_of_context",
	"incomplete",
	// Relevance issues
	"not_interesting",
	"already_known",
	"not_actionable",
	"off_topic",
	// Quality issues
	"factually_wrong",
	"misleading",
	"duplicate",
	"poor_phrasing",
	// Technical issues
	"formatting_issue",
	"truncated",
	"encoding_issue",
	// Summary-specific
	"summary_too_long",
	"summary_too_short",
	"summary_inaccurate",
	// Other
	"other",
]);

/**
 * Content modality for multimodal knowledge base support
 */
export const modalityEnum = pgEnum("modality", ["text", "audio", "image", "video", "document"]);

/**
 * Durable source assets extracted from source material.
 */
export const sourceAssetTypeEnum = pgEnum("source_asset_type", [
	"figure",
	"chart",
	"table",
	"page_image",
	"video_keyframe",
]);

/**
 * Source Profile completeness states from ADR 0010.
 */
export const sourceProfileCompletenessEnum = pgEnum("source_profile_completeness", [
	"complete",
	"partial",
	"transcript_only",
	"metadata_only",
	"missing_source",
	"unknown",
]);

/**
 * Source origin values from the Full Vision Plan.
 */
export const sourceProfileOriginEnum = pgEnum("source_profile_origin", [
	"reader",
	"readwise",
	"upload",
	"url",
	"podcast",
	"video",
	"book_highlights",
	"chatgpt_to_readwise",
	"future_connector",
	"unknown",
]);

/**
 * Trust posture for synthesized work from a Source.
 */
export const sourceProfileTrustEnum = pgEnum("source_profile_trust", [
	"high_intent",
	"standard",
	"limited",
	"unknown",
]);

/**
 * Claim-making policy controlled by a Source Profile.
 */
export const sourceProfileClaimPolicyEnum = pgEnum("source_profile_claim_policy", [
	"full_synthesis",
	"limited_synthesis",
	"metadata_only",
	"no_claims",
	"unknown",
]);

/**
 * Owner-visible trust posture for generated Claims.
 */
export const claimTrustStateEnum = pgEnum("claim_trust_state", [
	"draft",
	"supported",
	"reviewed",
	"weak",
	"conflicted",
	"deprecated",
]);

/**
 * Auditable owner actions against Claims.
 */
export const claimReviewEventTypeEnum = pgEnum("claim_review_event_type", [
	"trust_state_changed",
	"claims_merged",
]);

/**
 * How Evidence was created or attached to a Claim.
 */
export const evidenceExtractionMethodEnum = pgEnum("evidence_extraction_method", [
	"ai_extracted",
	"manual",
	"imported",
]);

/**
 * Structured synthesis objects beyond Claims and Evidence.
 */
export const synthesisInsightTypeEnum = pgEnum("synthesis_insight_type", [
	"example",
	"open_question",
	"tension",
]);

/**
 * Meaningful Tension categories.
 */
export const tensionKindEnum = pgEnum("tension_kind", [
	"disagreement",
	"tradeoff",
	"contradiction",
	"competing_frame",
]);

/**
 * Owner-visible lifecycle for Open Questions.
 */
export const openQuestionStatusEnum = pgEnum("open_question_status", [
	"open",
	"resolved",
	"dismissed",
]);

/**
 * Freshness state for the latest Topic Page source set.
 */
export const topicPageFreshnessStatusEnum = pgEnum("topic_page_freshness_status", [
	"fresh",
	"stale",
	"refreshing",
	"failed",
]);

/**
 * Why a Topic Page version was generated.
 */
export const topicPageGenerationTriggerEnum = pgEnum("topic_page_generation_trigger", [
	"on_demand",
	"manual_refresh",
	"workflow_refresh",
]);

/**
 * Owner-visible canonicalization state for Topic Registry entries.
 */
export const topicCanonicalStatusEnum = pgEnum("topic_canonical_status", [
	"candidate",
	"canonical",
	"frozen",
	"merged",
]);

/**
 * Semantic relationship between Topic Registry entries.
 */
export const topicRelationTypeEnum = pgEnum("topic_relation_type", [
	"alias_of",
	"narrower_than",
	"broader_than",
	"related_to",
	"close_match",
	"contradicts",
]);

/**
 * Source of a Topic alias.
 */
export const topicAliasSourceEnum = pgEnum("topic_alias_source", [
	"owner",
	"ai",
	"observed",
	"system",
]);

/**
 * Resolution outcome for an observed Topic label.
 */
export const topicMentionResolutionTypeEnum = pgEnum("topic_mention_resolution_type", [
	"same_topic",
	"alias_of",
	"narrower_than",
	"broader_than",
	"related_to",
	"close_match",
	"contradicts",
	"new_topic",
	"needs_review",
]);

/**
 * Creator Engine Content Idea lifecycle.
 */
export const contentIdeaStatusEnum = pgEnum("content_idea_status", [
	"generated",
	"saved",
	"rejected",
	"merged",
	"archived",
]);

/**
 * Initial Creator Engine format priority from ADR 0011.
 */
export const contentIdeaFormatEnum = pgEnum("content_idea_format", [
	"linkedin_post",
	"x_post",
	"x_thread",
	"long_form_article_outline",
	"conference_talk_outline",
	"internal_training_outline",
	"presentation_narrative",
	"slide_by_slide_outline",
]);

/**
 * Product-level audience controls from ADR 0011.
 */
export const contentAudienceEnum = pgEnum("content_audience", [
	"technical_builder",
	"technical_leader",
	"executive_operator",
	"founder_owner",
	"general_technical",
]);

/**
 * Product-level tone controls from ADR 0011.
 */
export const contentToneEnum = pgEnum("content_tone", [
	"practical",
	"analytical",
	"contrarian",
	"teaching",
	"case_study",
	"strategic",
]);

/**
 * Product-level angle controls from ADR 0011.
 */
export const contentAngleTypeEnum = pgEnum("content_angle_type", [
	"teach",
	"argue",
	"compare",
	"story",
	"framework",
	"checklist",
	"trend_response",
]);

/**
 * Source-strength buckets used by Creator inbox filters.
 */
export const contentSourceStrengthEnum = pgEnum("content_source_strength", [
	"weak",
	"moderate",
	"strong",
]);

/**
 * Grounding target types that can justify a Content Idea.
 */
export const contentIdeaGroundingTypeEnum = pgEnum("content_idea_grounding_type", [
	"topic",
	"topic_page",
	"claim",
	"evidence",
	"example",
	"open_question",
	"tension",
]);

/**
 * Auditable owner actions on Content Ideas.
 */
export const contentIdeaEventTypeEnum = pgEnum("content_idea_event_type", [
	"saved",
	"rejected",
	"merged",
	"regenerated",
	"annotated",
]);

/**
 * Content Draft lifecycle before editor/versioning work lands.
 */
export const contentDraftStatusEnum = pgEnum("content_draft_status", [
	"draft",
	"needs_review",
	"ready_for_review",
	"approved",
	"archived",
]);

/**
 * Source of a persisted Content Draft version.
 */
export const contentDraftVersionSourceEnum = pgEnum("content_draft_version_source", [
	"generated",
	"edited",
	"regenerated",
]);

/**
 * Speaker in a Content Draft refinement conversation.
 */
export const contentDraftRefinementRoleEnum = pgEnum("content_draft_refinement_role", [
	"user",
	"assistant",
]);

/**
 * Platform targets for grounded social drafts.
 */
export const contentDraftPlatformEnum = pgEnum("content_draft_platform", [
	"linkedin",
	"x",
	"internal",
]);

/**
 * Grounding target types that justify a Content Draft.
 */
export const contentDraftGroundingTypeEnum = pgEnum("content_draft_grounding_type", [
	"topic",
	"topic_page",
	"content_idea",
	"claim",
	"evidence",
	"example",
	"open_question",
	"tension",
]);

/**
 * Sources that can feed Content Memory.
 */
export const contentMemorySourceTypeEnum = pgEnum("content_memory_source_type", [
	"content_idea",
	"content_draft",
	"published_artifact",
]);

/**
 * Content Series lifecycle for editorial planning.
 */
export const contentSeriesStatusEnum = pgEnum("content_series_status", [
	"planned",
	"active",
	"paused",
	"completed",
	"archived",
]);

/**
 * Ordered objects that can participate in a Content Series.
 */
export const contentSeriesItemTypeEnum = pgEnum("content_series_item_type", [
	"content_idea",
	"content_draft",
]);

/**
 * Editorial planning states for Content Calendar items.
 */
export const contentCalendarStatusEnum = pgEnum("content_calendar_status", [
	"idea",
	"selected",
	"drafting",
	"ready_for_review",
	"approved",
	"scheduled",
	"published",
	"archived",
]);

/**
 * Internal review state tracked by the Content Calendar.
 */
export const contentCalendarApprovalStateEnum = pgEnum("content_calendar_approval_state", [
	"not_reviewed",
	"needs_review",
	"internally_approved",
	"publishing_approval_required",
	"publishing_approved",
	"blocked",
]);

/**
 * Publishing Approval snapshot lifecycle.
 */
export const publishSnapshotStatusEnum = pgEnum("publish_snapshot_status", [
	"approved",
	"cancelled",
]);

/**
 * Scheduled publishing job lifecycle.
 */
export const publishingJobStatusEnum = pgEnum("publishing_job_status", [
	"scheduled",
	"posting",
	"retrying",
	"posted",
	"failed",
	"cancelled",
]);

/**
 * Audit event types emitted by publishing jobs and workflow attempts.
 */
export const publishingJobEventTypeEnum = pgEnum("publishing_job_event_type", [
	"scheduled",
	"rescheduled",
	"cancelled",
	"claimed",
	"attempt_started",
	"attempt_failed",
	"retry_scheduled",
	"posted",
	"duplicate_skipped",
	"terminal_failed",
	"metrics_import_started",
	"metrics_imported",
	"metrics_import_failed",
	"metrics_retry_scheduled",
	"metrics_terminal_failed",
]);

/**
 * Publishing Approval audit events.
 */
export const publishingAuditEventTypeEnum = pgEnum("publishing_audit_event_type", [
	"snapshot_created",
	"approval_granted",
	"approval_cancelled",
]);

/**
 * Non-secret connection state for deployment-managed publishing accounts.
 */
export const publishingPlatformConnectionStatusEnum = pgEnum(
	"publishing_platform_connection_status",
	["connected", "missing_credentials", "disabled", "auth_failed"],
);

/**
 * How creator-side Performance Feedback entered the system.
 */
export const performanceFeedbackSourceEnum = pgEnum("performance_feedback_source", [
	"manual",
	"csv_import",
	"platform_import",
]);

/**
 * Object type directly targeted by a Performance Feedback record.
 */
export const performanceFeedbackTargetTypeEnum = pgEnum("performance_feedback_target_type", [
	"publish_snapshot",
	"content_idea",
	"content_draft",
	"angle",
	"topic",
	"claim",
	"content_series",
]);

/**
 * How Research Radar trend items entered the system.
 */
export const researchRadarSourceEnum = pgEnum("research_radar_source", [
	"manual",
	"csv_import",
	"feed_import",
	"ai_research",
]);

/**
 * Owner-visible lifecycle state for Research Radar trend items.
 */
export const researchRadarStatusEnum = pgEnum("research_radar_status", [
	"new",
	"saved",
	"dismissed",
]);

/**
 * Approved initial technology domains for Research Radar.
 */
export const researchRadarDomainEnum = pgEnum("research_radar_domain", [
	"ai",
	"software_development",
	"it",
	"cybersecurity",
	"digital_transformation",
	"other_technology",
]);

/**
 * Strength of owned-knowledge grounding for a trend.
 */
export const researchRadarMappingStatusEnum = pgEnum("research_radar_mapping_status", [
	"unmapped",
	"weak",
	"mapped",
	"strong",
]);

/**
 * Work type created when an unmapped Research Radar trend needs owner action
 * before it can influence content planning.
 */
export const researchRadarTaskTypeEnum = pgEnum("research_radar_task_type", [
	"learning",
	"research",
]);

/**
 * Owner-visible lifecycle state for Research Radar tasks.
 */
export const researchRadarTaskStatusEnum = pgEnum("research_radar_task_status", [
	"open",
	"completed",
	"dismissed",
]);

export const researchRadarRunTriggerEnum = pgEnum("research_radar_run_trigger", [
	"manual",
	"scheduled",
]);

export const researchRadarRunStatusEnum = pgEnum("research_radar_run_status", [
	"queued",
	"running",
	"completed",
	"partial",
	"failed",
	"cancelled",
]);

export const researchRadarPlatformEnum = pgEnum("research_radar_platform", [
	"x",
	"linkedin",
	"web",
]);

export const researchRadarScheduleCadenceEnum = pgEnum("research_radar_schedule_cadence", [
	"daily",
	"weekly",
	"interval",
]);

/**
 * Gap Queue lifecycle status.
 */
export const gapQueueStatusEnum = pgEnum("gap_queue_status", [
	"open",
	"deferred",
	"resolved",
	"dismissed",
]);

/**
 * Whether a Gap Queue item may be run automatically.
 */
export const gapQueueAutomationSafetyEnum = pgEnum("gap_queue_automation_safety", [
	"auto_runnable",
	"manual_required",
	"blocked",
]);

/**
 * Auditable Gap Queue event types.
 */
export const gapQueueEventTypeEnum = pgEnum("gap_queue_event_type", [
	"created",
	"status_changed",
	"resolved",
	"dismissed",
	"deferred",
	"reopened",
	"automation_started",
	"automation_succeeded",
	"automation_failed",
	"automation_refused",
]);

/**
 * Last automatic-run outcome for Gap Queue items.
 */
export const gapQueueRunStatusEnum = pgEnum("gap_queue_run_status", [
	"not_run",
	"running",
	"succeeded",
	"retryable_failed",
	"terminal_failed",
	"refused",
]);

/**
 * Run/workflow status
 */
export const runStatusEnum = pgEnum("run_status", [
	"pending",
	"running",
	"completed",
	"failed",
	"cancelled",
]);

/**
 * Event types for the event log
 */
export const eventTypeEnum = pgEnum("event_type", [
	"document_ingested",
	"proposals_generated",
	"proposals_approved",
	"highlights_published",
	"index_upserted",
	"graph_canonicalization_needed",
	"graph_canonicalization_resolved",
	"question_asked",
	"answer_generated",
]);

/**
 * Semantic workflow decision types handled by the Decision Service.
 */
export const decisionTypeEnum = pgEnum("decision_type", [
	"source_profile_classification",
	"gap_queue_routing",
	"concept_canonicalization",
	"topic_anchor_resolution",
	"topic_variant_resolution",
	"topic_page_refresh_materiality",
	"creator_grounding_risk",
]);

/**
 * Decision execution outcome.
 */
export const decisionStatusEnum = pgEnum("decision_status", ["succeeded", "failed", "deferred"]);

// =============================================================================
// Tables
// =============================================================================

/**
 * Documents table - Source documents from Readwise Reader
 */
export const documents = pgTable(
	"documents",
	{
		// Primary key - Readwise Reader document ID
		id: varchar("id", { length: 255 }).primaryKey(),

		// Document metadata
		title: text("title").notNull(),
		author: text("author"),
		url: text("source_url"),
		siteName: text("site_name"),
		wordCount: integer("word_count"),
		readingProgress: real("reading_progress").default(0),

		// Classification
		category: documentCategoryEnum("category").notNull(),
		location: documentLocationEnum("location").notNull(),
		tags: jsonb("tags").$type<string[]>().default([]),

		// Content modality
		modality: modalityEnum("modality").notNull().default("text"),
		modalityMetadata: jsonb("modality_metadata").$type<ModalityMetadata | null>(),

		// Content
		content: text("content"),
		htmlContent: text("html_content"),
		summary: text("summary"),
		imageUrl: text("image_url"),

		// Processing status
		status: documentStatusEnum("status").notNull().default("queued"),
		lastError: text("last_error"),
		processingStatus: documentProcessingStatusEnum("processing_status").notNull().default("queued"),
		processingError: text("processing_error"),
		processingAttempts: integer("processing_attempts").notNull().default(0),
		processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
		processingCompletedAt: timestamp("processing_completed_at", { withTimezone: true }),
		processingUpdatedAt: timestamp("processing_updated_at", { withTimezone: true })
			.notNull()
			.defaultNow(),

		// Timestamps from Reader
		publishedAt: timestamp("published_at", { withTimezone: true }),
		firstOpenedAt: timestamp("first_opened_at", { withTimezone: true }),
		lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }),
		savedAt: timestamp("saved_at", { withTimezone: true }),

		// Internal timestamps
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
		processedAt: timestamp("processed_at", { withTimezone: true }),
	},
	(table) => [
		index("documents_status_idx").on(table.status),
		index("documents_processing_status_idx").on(table.processingStatus),
		index("documents_processing_updated_at_idx").on(table.processingUpdatedAt),
		index("documents_category_idx").on(table.category),
		index("documents_location_idx").on(table.location),
		index("documents_modality_idx").on(table.modality),
		index("documents_created_at_idx").on(table.createdAt),
	],
);

/**
 * Source Profiles table - one synthesis policy record per source document.
 */
export const sourceProfiles = pgTable(
	"source_profiles",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),

		origin: sourceProfileOriginEnum("origin").notNull(),
		completeness: sourceProfileCompletenessEnum("completeness").notNull(),
		trust: sourceProfileTrustEnum("trust").notNull(),
		claimPolicy: sourceProfileClaimPolicyEnum("claim_policy").notNull(),

		availableMaterial: jsonb("available_material").$type<readonly string[]>().notNull().default([]),
		missingMaterial: jsonb("missing_material").$type<readonly string[]>().notNull().default([]),
		highIntentSignal: boolean("high_intent_signal").notNull().default(false),
		privateSensitive: boolean("private_sensitive").notNull().default(false),
		processingPolicy: jsonb("processing_policy").$type<SourceProcessingPolicy>().notNull(),

		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("source_profiles_document_id_idx").on(table.documentId),
		index("source_profiles_origin_idx").on(table.origin),
		index("source_profiles_completeness_idx").on(table.completeness),
		index("source_profiles_trust_idx").on(table.trust),
		index("source_profiles_private_sensitive_idx").on(table.privateSensitive),
	],
);

/**
 * Source Assets - durable copies of reusable visual assets extracted from source material.
 */
export const sourceAssets = pgTable(
	"source_assets",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),
		assetType: sourceAssetTypeEnum("asset_type").notNull(),
		storageKey: text("storage_key").notNull(),
		contentType: varchar("content_type", { length: 120 }).notNull(),
		sizeBytes: integer("size_bytes").notNull(),
		checksum: varchar("checksum", { length: 64 }).notNull(),
		width: integer("width"),
		height: integer("height"),
		pageNumber: integer("page_number"),
		bbox: jsonb("bbox").$type<Record<string, number> | null>(),
		caption: text("caption"),
		nearbyText: text("nearby_text"),
		textContent: text("text_content"),
		provider: varchar("provider", { length: 80 }).notNull(),
		providerAssetUrl: text("provider_asset_url"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("source_assets_document_storage_key_idx").on(table.documentId, table.storageKey),
		index("source_assets_document_idx").on(table.documentId),
		index("source_assets_type_idx").on(table.assetType),
		index("source_assets_checksum_idx").on(table.checksum),
	],
);

/**
 * Video Scenes - durable scene references with timestamps and source URLs.
 */
export const videoScenes = pgTable(
	"video_scenes",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),
		sceneIndex: integer("scene_index").notNull(),
		sourceUrl: text("source_url").notNull(),
		sourcePlatform: varchar("source_platform", { length: 80 }).notNull(),
		startSec: real("start_sec").notNull(),
		endSec: real("end_sec").notNull(),
		embeddingType: varchar("embedding_type", { length: 40 }).notNull(),
		embeddingModel: varchar("embedding_model", { length: 120 }).notNull(),
		thumbnailAssetId: uuid("thumbnail_asset_id").references(() => sourceAssets.id, {
			onDelete: "set null",
		}),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("video_scenes_document_scene_idx").on(table.documentId, table.sceneIndex),
		index("video_scenes_document_idx").on(table.documentId),
		index("video_scenes_source_platform_idx").on(table.sourcePlatform),
	],
);

/**
 * Topics - owner-readable knowledge subjects used for Topic Page generation.
 */
export const topics = pgTable(
	"topics",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		title: varchar("title", { length: 240 }).notNull(),
		slug: varchar("slug", { length: 240 }).notNull(),
		description: text("description"),
		canonicalStatus: topicCanonicalStatusEnum("canonical_status").notNull().default("candidate"),
		strategicPinned: boolean("strategic_pinned").notNull().default(false),
		userInterestScore: real("user_interest_score").notNull().default(0),
		creatorRelevanceScore: real("creator_relevance_score").notNull().default(0),
		highValueScore: real("high_value_score").notNull().default(0),
		highValueSignals: jsonb("high_value_signals").$type<TopicHighValueSignals>().notNull().default({
			sourceDensity: 0,
			userInterest: 0,
			freshness: 0,
			creatorRelevance: 0,
			strategicPin: false,
		}),
		isHighValue: boolean("is_high_value").notNull().default(false),
		freshnessStatus: topicPageFreshnessStatusEnum("freshness_status").notNull().default("fresh"),
		staleSince: timestamp("stale_since", { withTimezone: true }),
		staleReason: text("stale_reason"),
		lastRefreshAt: timestamp("last_refresh_at", { withTimezone: true }),
		lastRefreshReason: text("last_refresh_reason"),
		nextRefreshAfter: timestamp("next_refresh_after", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("topics_slug_idx").on(table.slug),
		index("topics_title_idx").on(table.title),
		index("topics_canonical_status_idx").on(table.canonicalStatus),
	],
);

/**
 * Topic Aliases - owner, AI, and observed labels that should resolve to a Topic.
 */
export const topicAliases = pgTable(
	"topic_aliases",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		topicId: uuid("topic_id")
			.notNull()
			.references(() => topics.id, { onDelete: "cascade" }),
		label: varchar("label", { length: 240 }).notNull(),
		normalizedLabel: varchar("normalized_label", { length: 240 }).notNull(),
		source: topicAliasSourceEnum("source").notNull().default("observed"),
		confidence: real("confidence").notNull().default(1),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("topic_aliases_topic_label_idx").on(table.topicId, table.normalizedLabel),
		index("topic_aliases_normalized_label_idx").on(table.normalizedLabel),
		index("topic_aliases_topic_idx").on(table.topicId),
	],
);

/**
 * Topic Relations - semantic links between raw/child Topics and canonical anchors.
 */
export const topicRelations = pgTable(
	"topic_relations",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		sourceTopicId: uuid("source_topic_id")
			.notNull()
			.references(() => topics.id, { onDelete: "cascade" }),
		targetTopicId: uuid("target_topic_id")
			.notNull()
			.references(() => topics.id, { onDelete: "cascade" }),
		relationType: topicRelationTypeEnum("relation_type").notNull(),
		confidence: real("confidence").notNull().default(1),
		method: varchar("method", { length: 100 }).notNull().default("manual"),
		evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("topic_relations_source_target_type_idx").on(
			table.sourceTopicId,
			table.targetTopicId,
			table.relationType,
		),
		index("topic_relations_source_idx").on(table.sourceTopicId),
		index("topic_relations_target_idx").on(table.targetTopicId),
		index("topic_relations_type_idx").on(table.relationType),
	],
);

/**
 * Topic Mentions - raw extracted labels and how the resolver mapped them.
 */
export const topicMentions = pgTable(
	"topic_mentions",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),
		sourceProfileId: uuid("source_profile_id").references(() => sourceProfiles.id, {
			onDelete: "set null",
		}),
		rawLabel: varchar("raw_label", { length: 240 }).notNull(),
		normalizedLabel: varchar("normalized_label", { length: 240 }).notNull(),
		resolvedTopicId: uuid("resolved_topic_id")
			.notNull()
			.references(() => topics.id, { onDelete: "cascade" }),
		observedTopicId: uuid("observed_topic_id").references(() => topics.id, {
			onDelete: "set null",
		}),
		resolutionType: topicMentionResolutionTypeEnum("resolution_type").notNull(),
		confidence: real("confidence").notNull().default(1),
		method: varchar("method", { length: 100 }).notNull().default("topic_resolver"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("topic_mentions_document_label_topic_idx").on(
			table.documentId,
			table.normalizedLabel,
			table.resolvedTopicId,
		),
		index("topic_mentions_document_idx").on(table.documentId),
		index("topic_mentions_resolved_topic_idx").on(table.resolvedTopicId),
		index("topic_mentions_observed_topic_idx").on(table.observedTopicId),
		index("topic_mentions_resolution_type_idx").on(table.resolutionType),
	],
);

/**
 * Gap Queue items - source completion backlog generated from Source Profiles.
 */
export const gapQueueItems = pgTable(
	"gap_queue_items",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		sourceProfileId: uuid("source_profile_id")
			.notNull()
			.references(() => sourceProfiles.id, { onDelete: "cascade" }),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),

		gapType: varchar("gap_type", { length: 160 }).notNull(),
		reason: text("reason").notNull(),
		automationSafety: gapQueueAutomationSafetyEnum("automation_safety").notNull(),
		status: gapQueueStatusEnum("status").notNull().default("open"),
		priority: integer("priority").notNull().default(0),
		priorityFactors: jsonb("priority_factors").$type<GapQueuePriorityFactors>().notNull(),
		automationMetadata: jsonb("automation_metadata").$type<GapQueueAutomationMetadata>().notNull(),
		lastRunStatus: gapQueueRunStatusEnum("last_run_status").notNull().default("not_run"),
		lastRunAt: timestamp("last_run_at", { withTimezone: true }),
		lastRunReason: text("last_run_reason"),
		runAttempts: integer("run_attempts").notNull().default(0),

		deferredUntil: timestamp("deferred_until", { withTimezone: true }),
		resolvedAt: timestamp("resolved_at", { withTimezone: true }),
		dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("gap_queue_items_source_gap_idx").on(
			table.sourceProfileId,
			table.gapType,
			table.reason,
		),
		index("gap_queue_items_source_profile_idx").on(table.sourceProfileId),
		index("gap_queue_items_document_idx").on(table.documentId),
		index("gap_queue_items_status_idx").on(table.status),
		index("gap_queue_items_automation_safety_idx").on(table.automationSafety),
		index("gap_queue_items_last_run_status_idx").on(table.lastRunStatus),
		index("gap_queue_items_priority_idx").on(table.priority),
	],
);

/**
 * Gap Queue automation settings - owner-controlled policy by source origin.
 */
export const gapQueueAutomationSettings = pgTable(
	"gap_queue_automation_settings",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		sourceOrigin: sourceProfileOriginEnum("source_origin").notNull(),
		autoRunEnabled: boolean("auto_run_enabled").notNull().default(true),
		allowedGapTypes: jsonb("allowed_gap_types").$type<readonly string[]>().notNull().default([]),
		manualOnlyGapTypes: jsonb("manual_only_gap_types")
			.$type<readonly string[]>()
			.notNull()
			.default([]),
		maxAttempts: integer("max_attempts").notNull().default(3),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("gap_queue_automation_settings_origin_idx").on(table.sourceOrigin),
		index("gap_queue_automation_settings_enabled_idx").on(table.autoRunEnabled),
	],
);

/**
 * Gap Queue audit events - immutable status and creation trail.
 */
export const gapQueueEvents = pgTable(
	"gap_queue_events",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		gapQueueItemId: uuid("gap_queue_item_id")
			.notNull()
			.references(() => gapQueueItems.id, { onDelete: "cascade" }),
		eventType: gapQueueEventTypeEnum("event_type").notNull(),
		fromStatus: gapQueueStatusEnum("from_status"),
		toStatus: gapQueueStatusEnum("to_status"),
		reason: text("reason").notNull(),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("gap_queue_events_item_idx").on(table.gapQueueItemId),
		index("gap_queue_events_type_idx").on(table.eventType),
		index("gap_queue_events_created_at_idx").on(table.createdAt),
	],
);

/**
 * Evidence records - source-backed excerpts or references supporting Claims.
 */
export const evidenceRecords = pgTable(
	"evidence_records",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		sourceProfileId: uuid("source_profile_id")
			.notNull()
			.references(() => sourceProfiles.id, { onDelete: "cascade" }),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),
		modality: modalityEnum("modality").notNull(),
		excerpt: text("excerpt").notNull(),
		location: jsonb("location").$type<EvidenceLocation>().notNull(),
		extractionMethod: evidenceExtractionMethodEnum("extraction_method").notNull(),
		confidence: real("confidence").notNull(),
		modelId: varchar("model_id", { length: 100 }).notNull(),
		promptVersion: varchar("prompt_version", { length: 80 }).notNull(),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("evidence_records_source_profile_idx").on(table.sourceProfileId),
		index("evidence_records_document_idx").on(table.documentId),
		index("evidence_records_extraction_method_idx").on(table.extractionMethod),
		index("evidence_records_created_at_idx").on(table.createdAt),
	],
);

/**
 * Claims - synthesized statements with explicit trust and coverage state.
 */
export const claims = pgTable(
	"claims",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		sourceProfileId: uuid("source_profile_id")
			.notNull()
			.references(() => sourceProfiles.id, { onDelete: "cascade" }),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),
		statement: text("statement").notNull(),
		trustState: claimTrustStateEnum("trust_state").notNull().default("draft"),
		confidence: real("confidence").notNull(),
		sourceCoverage: jsonb("source_coverage").$type<SynthesisSourceCoverage>().notNull(),
		modelId: varchar("model_id", { length: 100 }).notNull(),
		promptVersion: varchar("prompt_version", { length: 80 }).notNull(),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("claims_source_profile_idx").on(table.sourceProfileId),
		index("claims_document_idx").on(table.documentId),
		index("claims_trust_state_idx").on(table.trustState),
		index("claims_created_at_idx").on(table.createdAt),
	],
);

/**
 * Claim to Evidence links - Evidence can support multiple Claims.
 */
export const claimEvidenceLinks = pgTable(
	"claim_evidence_links",
	{
		claimId: uuid("claim_id")
			.notNull()
			.references(() => claims.id, { onDelete: "cascade" }),
		evidenceId: uuid("evidence_id")
			.notNull()
			.references(() => evidenceRecords.id, { onDelete: "cascade" }),
		supportRole: varchar("support_role", { length: 40 }).notNull().default("supports"),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		primaryKey({ columns: [table.claimId, table.evidenceId] }),
		index("claim_evidence_links_evidence_idx").on(table.evidenceId),
	],
);

/**
 * Claim review events - immutable audit trail for owner corrections.
 */
export const claimReviewEvents = pgTable(
	"claim_review_events",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		claimId: uuid("claim_id")
			.notNull()
			.references(() => claims.id, { onDelete: "cascade" }),
		eventType: claimReviewEventTypeEnum("event_type").notNull(),
		actorId: varchar("actor_id", { length: 255 }).notNull(),
		previousTrustState: claimTrustStateEnum("previous_trust_state"),
		newTrustState: claimTrustStateEnum("new_trust_state"),
		mergedFromClaimId: uuid("merged_from_claim_id").references(() => claims.id, {
			onDelete: "set null",
		}),
		mergedIntoClaimId: uuid("merged_into_claim_id").references(() => claims.id, {
			onDelete: "set null",
		}),
		reason: text("reason").notNull(),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("claim_review_events_claim_idx").on(table.claimId),
		index("claim_review_events_actor_idx").on(table.actorId),
		index("claim_review_events_type_idx").on(table.eventType),
		index("claim_review_events_created_at_idx").on(table.createdAt),
	],
);

/**
 * Synthesis insights - Examples, Open Questions, and Tensions.
 */
export const synthesisInsights = pgTable(
	"synthesis_insights",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		insightType: synthesisInsightTypeEnum("insight_type").notNull(),
		sourceProfileId: uuid("source_profile_id")
			.notNull()
			.references(() => sourceProfiles.id, { onDelete: "cascade" }),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),
		text: text("text").notNull(),
		topicLabels: jsonb("topic_labels").$type<readonly string[]>().notNull().default([]),
		confidence: real("confidence").notNull(),
		sourceCoverage: jsonb("source_coverage").$type<SynthesisSourceCoverage>().notNull(),
		modelId: varchar("model_id", { length: 100 }).notNull(),
		promptVersion: varchar("prompt_version", { length: 80 }).notNull(),
		tensionKind: tensionKindEnum("tension_kind"),
		frameA: text("frame_a"),
		frameB: text("frame_b"),
		openQuestionStatus: openQuestionStatusEnum("open_question_status"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("synthesis_insights_type_idx").on(table.insightType),
		index("synthesis_insights_source_profile_idx").on(table.sourceProfileId),
		index("synthesis_insights_document_idx").on(table.documentId),
		index("synthesis_insights_created_at_idx").on(table.createdAt),
	],
);

/**
 * Links synthesis insights to supporting Evidence records.
 */
export const synthesisInsightEvidenceLinks = pgTable(
	"synthesis_insight_evidence_links",
	{
		insightId: uuid("insight_id")
			.notNull()
			.references(() => synthesisInsights.id, { onDelete: "cascade" }),
		evidenceId: uuid("evidence_id")
			.notNull()
			.references(() => evidenceRecords.id, { onDelete: "cascade" }),
		supportRole: varchar("support_role", { length: 40 }).notNull().default("supports"),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		primaryKey({ columns: [table.insightId, table.evidenceId] }),
		index("synthesis_insight_evidence_links_evidence_idx").on(table.evidenceId),
	],
);

/**
 * Links synthesis insights to related Claims.
 */
export const synthesisInsightClaimLinks = pgTable(
	"synthesis_insight_claim_links",
	{
		insightId: uuid("insight_id")
			.notNull()
			.references(() => synthesisInsights.id, { onDelete: "cascade" }),
		claimId: uuid("claim_id")
			.notNull()
			.references(() => claims.id, { onDelete: "cascade" }),
		relationType: varchar("relation_type", { length: 40 }).notNull().default("related"),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		primaryKey({ columns: [table.insightId, table.claimId] }),
		index("synthesis_insight_claim_links_claim_idx").on(table.claimId),
	],
);

/**
 * Topic Pages - versioned structured and rendered synthesis snapshots.
 */
export const topicPages = pgTable(
	"topic_pages",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		topicId: uuid("topic_id")
			.notNull()
			.references(() => topics.id, { onDelete: "cascade" }),
		version: integer("version").notNull().default(1),
		title: varchar("title", { length: 240 }).notNull(),
		summary: text("summary").notNull(),
		structuredContent: jsonb("structured_content").$type<TopicPageStructuredContent>().notNull(),
		renderedMarkdown: text("rendered_markdown").notNull(),
		sourceQualityStatus: jsonb("source_quality_status")
			.$type<TopicPageSourceQualityStatus>()
			.notNull(),
		modelId: varchar("model_id", { length: 100 }).notNull(),
		promptVersion: varchar("prompt_version", { length: 80 }).notNull(),
		generationTrigger: topicPageGenerationTriggerEnum("generation_trigger")
			.notNull()
			.default("on_demand"),
		refreshReason: text("refresh_reason").notNull().default("Generated on demand."),
		previousPageId: uuid("previous_page_id"),
		generationInputHash: varchar("generation_input_hash", { length: 64 }).notNull(),
		generatedAt: timestamp("generated_at", { withTimezone: true }).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("topic_pages_topic_version_idx").on(table.topicId, table.version),
		index("topic_pages_topic_idx").on(table.topicId),
		index("topic_pages_generated_at_idx").on(table.generatedAt),
	],
);

/**
 * Topic Page to Claim links - frozen source set for a page version.
 */
export const topicPageClaimLinks = pgTable(
	"topic_page_claim_links",
	{
		topicPageId: uuid("topic_page_id")
			.notNull()
			.references(() => topicPages.id, { onDelete: "cascade" }),
		claimId: uuid("claim_id")
			.notNull()
			.references(() => claims.id, { onDelete: "cascade" }),
		position: integer("position").notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		primaryKey({ columns: [table.topicPageId, table.claimId] }),
		index("topic_page_claim_links_claim_idx").on(table.claimId),
	],
);

/**
 * Topic Page to insight links - frozen Example/Open Question/Tension set.
 */
export const topicPageInsightLinks = pgTable(
	"topic_page_insight_links",
	{
		topicPageId: uuid("topic_page_id")
			.notNull()
			.references(() => topicPages.id, { onDelete: "cascade" }),
		insightId: uuid("insight_id")
			.notNull()
			.references(() => synthesisInsights.id, { onDelete: "cascade" }),
		position: integer("position").notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		primaryKey({ columns: [table.topicPageId, table.insightId] }),
		index("topic_page_insight_links_insight_idx").on(table.insightId),
	],
);

/**
 * Content Ideas - grounded editorial units mined from synthesized knowledge.
 */
export const contentIdeas = pgTable(
	"content_ideas",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		title: varchar("title", { length: 240 }).notNull(),
		thesis: text("thesis").notNull(),
		rationale: text("rationale").notNull(),
		status: contentIdeaStatusEnum("status").notNull().default("generated"),
		targetFormat: contentIdeaFormatEnum("target_format").notNull(),
		audience: contentAudienceEnum("audience").notNull(),
		tone: contentToneEnum("tone").notNull(),
		angleType: contentAngleTypeEnum("angle_type").notNull(),
		targetLength: varchar("target_length", { length: 80 }).notNull().default("medium"),
		sourceStrength: real("source_strength").notNull(),
		sourceStrengthBucket: contentSourceStrengthEnum("source_strength_bucket").notNull(),
		novelty: real("novelty").notNull(),
		strategicRelevance: real("strategic_relevance").notNull(),
		seriesFit: real("series_fit").notNull(),
		usefulness: real("usefulness").notNull(),
		rankScore: real("rank_score").notNull(),
		groundingSummary: text("grounding_summary").notNull(),
		reviewRequired: boolean("review_required").notNull().default(false),
		reviewReason: text("review_reason"),
		annotation: text("annotation"),
		mergedIntoIdeaId: uuid("merged_into_idea_id"),
		lastActionAt: timestamp("last_action_at", { withTimezone: true }),
		savedAt: timestamp("saved_at", { withTimezone: true }),
		rejectedAt: timestamp("rejected_at", { withTimezone: true }),
		modelId: varchar("model_id", { length: 100 }).notNull(),
		promptVersion: varchar("prompt_version", { length: 80 }).notNull(),
		generationSource: varchar("generation_source", { length: 80 }).notNull(),
		generationBatchId: varchar("generation_batch_id", { length: 120 }).notNull(),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("content_ideas_status_idx").on(table.status),
		index("content_ideas_format_idx").on(table.targetFormat),
		index("content_ideas_audience_idx").on(table.audience),
		index("content_ideas_source_strength_idx").on(table.sourceStrengthBucket),
		index("content_ideas_rank_idx").on(table.rankScore),
		index("content_ideas_generation_batch_idx").on(table.generationBatchId),
		index("content_ideas_merged_into_idx").on(table.mergedIntoIdeaId),
	],
);

/**
 * Content Idea grounding links to synthesized knowledge objects.
 */
export const contentIdeaGroundings = pgTable(
	"content_idea_groundings",
	{
		contentIdeaId: uuid("content_idea_id")
			.notNull()
			.references(() => contentIdeas.id, { onDelete: "cascade" }),
		groundingType: contentIdeaGroundingTypeEnum("grounding_type").notNull(),
		groundingId: varchar("grounding_id", { length: 255 }).notNull(),
		role: varchar("role", { length: 60 }).notNull().default("supports"),
		strength: real("strength").notNull().default(1),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		primaryKey({ columns: [table.contentIdeaId, table.groundingType, table.groundingId] }),
		index("content_idea_groundings_type_id_idx").on(table.groundingType, table.groundingId),
	],
);

/**
 * Content Idea lifecycle event log.
 */
export const contentIdeaEvents = pgTable(
	"content_idea_events",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		contentIdeaId: uuid("content_idea_id")
			.notNull()
			.references(() => contentIdeas.id, { onDelete: "cascade" }),
		eventType: contentIdeaEventTypeEnum("event_type").notNull(),
		previousStatus: contentIdeaStatusEnum("previous_status"),
		newStatus: contentIdeaStatusEnum("new_status"),
		targetIdeaId: uuid("target_idea_id"),
		actorId: varchar("actor_id", { length: 120 }),
		note: text("note"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("content_idea_events_idea_idx").on(table.contentIdeaId),
		index("content_idea_events_type_idx").on(table.eventType),
		index("content_idea_events_target_idx").on(table.targetIdeaId),
	],
);

/**
 * Content Drafts - platform-specific outputs generated from saved Content Ideas.
 */
export const contentDrafts = pgTable(
	"content_drafts",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		contentIdeaId: uuid("content_idea_id")
			.notNull()
			.references(() => contentIdeas.id, { onDelete: "cascade" }),
		title: varchar("title", { length: 240 }).notNull(),
		body: text("body").notNull(),
		status: contentDraftStatusEnum("status").notNull().default("draft"),
		targetFormat: contentIdeaFormatEnum("target_format").notNull(),
		targetPlatform: contentDraftPlatformEnum("target_platform").notNull(),
		audience: contentAudienceEnum("audience").notNull(),
		tone: contentToneEnum("tone").notNull(),
		angleType: contentAngleTypeEnum("angle_type").notNull(),
		angleSummary: text("angle_summary").notNull(),
		targetLength: varchar("target_length", { length: 80 }).notNull().default("medium"),
		sourceBackedClaims: jsonb("source_backed_claims").$type<string[]>().notNull().default([]),
		speculativeCommentary: jsonb("speculative_commentary").$type<string[]>().notNull().default([]),
		groundingSummary: text("grounding_summary").notNull(),
		reviewRequired: boolean("review_required").notNull().default(false),
		reviewReason: text("review_reason"),
		warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
		modelId: varchar("model_id", { length: 100 }).notNull(),
		promptVersion: varchar("prompt_version", { length: 80 }).notNull(),
		generationBatchId: varchar("generation_batch_id", { length: 120 }).notNull(),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("content_drafts_idea_idx").on(table.contentIdeaId),
		index("content_drafts_status_idx").on(table.status),
		index("content_drafts_format_idx").on(table.targetFormat),
		index("content_drafts_platform_idx").on(table.targetPlatform),
		index("content_drafts_generation_batch_idx").on(table.generationBatchId),
	],
);

/**
 * Immutable Content Draft version snapshots used for editor history and compare.
 */
export const contentDraftVersions = pgTable(
	"content_draft_versions",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		contentDraftId: uuid("content_draft_id")
			.notNull()
			.references(() => contentDrafts.id, { onDelete: "cascade" }),
		version: integer("version").notNull(),
		title: varchar("title", { length: 240 }).notNull(),
		body: text("body").notNull(),
		status: contentDraftStatusEnum("status").notNull(),
		source: contentDraftVersionSourceEnum("source").notNull(),
		actorId: varchar("actor_id", { length: 120 }),
		changeSummary: text("change_summary"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("content_draft_versions_draft_version_idx").on(table.contentDraftId, table.version),
		index("content_draft_versions_draft_idx").on(table.contentDraftId),
		index("content_draft_versions_source_idx").on(table.source),
	],
);

/**
 * Refinement conversation held against a Content Draft.
 *
 * Each assistant turn may carry the revision it proposed, so the reasoning that
 * shaped a draft stays part of its provenance rather than being lost with the
 * browser tab. Proposals are recorded here whether or not the owner saved them;
 * saving is a separate, explicit act that writes a Content Draft version.
 */
export const contentDraftRefinementMessages = pgTable(
	"content_draft_refinement_messages",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		contentDraftId: uuid("content_draft_id")
			.notNull()
			.references(() => contentDrafts.id, { onDelete: "cascade" }),
		role: contentDraftRefinementRoleEnum("role").notNull(),
		/** What the owner asked for, or how the assistant described its revision. */
		content: text("content").notNull(),
		/** Revision proposed by this turn; null when the turn changed nothing. */
		proposedTitle: varchar("proposed_title", { length: 240 }),
		proposedBody: text("proposed_body"),
		modelId: varchar("model_id", { length: 100 }),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("content_draft_refinement_messages_draft_idx").on(table.contentDraftId, table.createdAt),
	],
);

/**
 * Content Draft grounding links to source Content Ideas and synthesized knowledge.
 */
export const contentDraftGroundings = pgTable(
	"content_draft_groundings",
	{
		contentDraftId: uuid("content_draft_id")
			.notNull()
			.references(() => contentDrafts.id, { onDelete: "cascade" }),
		groundingType: contentDraftGroundingTypeEnum("grounding_type").notNull(),
		groundingId: varchar("grounding_id", { length: 255 }).notNull(),
		role: varchar("role", { length: 60 }).notNull().default("supports"),
		strength: real("strength").notNull().default(1),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		primaryKey({ columns: [table.contentDraftId, table.groundingType, table.groundingId] }),
		index("content_draft_groundings_type_id_idx").on(table.groundingType, table.groundingId),
	],
);

/**
 * Content Series - coherent editorial arcs across Ideas and Drafts.
 */
export const contentSeries = pgTable(
	"content_series",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		title: varchar("title", { length: 240 }).notNull(),
		thesis: text("thesis").notNull(),
		arc: text("arc").notNull(),
		audience: contentAudienceEnum("audience").notNull(),
		platformMix: jsonb("platform_mix").$type<string[]>().notNull().default([]),
		status: contentSeriesStatusEnum("status").notNull().default("active"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("content_series_status_idx").on(table.status),
		index("content_series_audience_idx").on(table.audience),
		index("content_series_updated_at_idx").on(table.updatedAt),
	],
);

/**
 * Ordered Content Ideas and Drafts inside a Content Series.
 */
export const contentSeriesItems = pgTable(
	"content_series_items",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		contentSeriesId: uuid("content_series_id")
			.notNull()
			.references(() => contentSeries.id, { onDelete: "cascade" }),
		itemType: contentSeriesItemTypeEnum("item_type").notNull(),
		itemId: uuid("item_id").notNull(),
		position: integer("position").notNull(),
		plannedAngle: contentAngleTypeEnum("planned_angle"),
		note: text("note"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("content_series_items_source_unique_idx").on(table.itemType, table.itemId),
		uniqueIndex("content_series_items_position_idx").on(table.contentSeriesId, table.position),
		index("content_series_items_series_idx").on(table.contentSeriesId),
		index("content_series_items_item_idx").on(table.itemType, table.itemId),
	],
);

/**
 * Content Calendar - editorial planning placements for Ideas and Drafts.
 */
export const contentCalendarItems = pgTable(
	"content_calendar_items",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		itemType: contentSeriesItemTypeEnum("item_type").notNull(),
		itemId: uuid("item_id").notNull(),
		status: contentCalendarStatusEnum("status").notNull().default("selected"),
		targetPlatform: contentDraftPlatformEnum("target_platform").notNull(),
		plannedDate: timestamp("planned_date", { withTimezone: true }).notNull(),
		contentSeriesId: uuid("content_series_id").references(() => contentSeries.id, {
			onDelete: "set null",
		}),
		angleType: contentAngleTypeEnum("angle_type").notNull(),
		approvalState: contentCalendarApprovalStateEnum("approval_state")
			.notNull()
			.default("not_reviewed"),
		note: text("note"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("content_calendar_items_source_unique_idx").on(table.itemType, table.itemId),
		index("content_calendar_items_planned_date_idx").on(table.plannedDate),
		index("content_calendar_items_platform_idx").on(table.targetPlatform),
		index("content_calendar_items_status_idx").on(table.status),
		index("content_calendar_items_approval_idx").on(table.approvalState),
		index("content_calendar_items_series_idx").on(table.contentSeriesId),
		index("content_calendar_items_item_idx").on(table.itemType, table.itemId),
	],
);

/**
 * Owner-visible platform account status. Credentials are deployment-managed
 * secrets and must never be stored in this table.
 */
export const publishingPlatformAccounts = pgTable(
	"publishing_platform_accounts",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		platform: contentDraftPlatformEnum("platform").notNull(),
		accountKey: varchar("account_key", { length: 120 }).notNull(),
		displayName: varchar("display_name", { length: 180 }).notNull(),
		externalAccountId: varchar("external_account_id", { length: 180 }),
		connectionStatus: publishingPlatformConnectionStatusEnum("connection_status")
			.notNull()
			.default("missing_credentials"),
		canPost: boolean("can_post").notNull().default(false),
		credentialSource: varchar("credential_source", { length: 80 })
			.notNull()
			.default("deployment_secret"),
		missingCredentialKeys: jsonb("missing_credential_keys").$type<string[]>().notNull().default([]),
		capabilities: jsonb("capabilities").$type<Record<string, unknown>>().notNull().default({}),
		lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
		lastErrorKind: varchar("last_error_kind", { length: 80 }),
		lastErrorMessage: text("last_error_message"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("publishing_platform_accounts_platform_key_idx").on(
			table.platform,
			table.accountKey,
		),
		index("publishing_platform_accounts_platform_idx").on(table.platform),
		index("publishing_platform_accounts_status_idx").on(table.connectionStatus),
	],
);

/**
 * Immutable publish snapshots created by explicit Publishing Approval.
 */
export const publishSnapshots = pgTable(
	"publish_snapshots",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		contentDraftId: uuid("content_draft_id")
			.notNull()
			.references(() => contentDrafts.id, { onDelete: "cascade" }),
		contentDraftVersionId: uuid("content_draft_version_id")
			.notNull()
			.references(() => contentDraftVersions.id, { onDelete: "cascade" }),
		contentIdeaId: uuid("content_idea_id")
			.notNull()
			.references(() => contentIdeas.id, { onDelete: "cascade" }),
		sourceDraftVersion: integer("source_draft_version").notNull(),
		finalTitle: varchar("final_title", { length: 240 }).notNull(),
		finalText: text("final_text").notNull(),
		mediaRefs: jsonb("media_refs").$type<string[]>().notNull().default([]),
		targetPlatform: contentDraftPlatformEnum("target_platform").notNull(),
		status: publishSnapshotStatusEnum("status").notNull().default("approved"),
		approvedBy: varchar("approved_by", { length: 120 }).notNull(),
		approvedAt: timestamp("approved_at", { withTimezone: true }).notNull().defaultNow(),
		cancelledBy: varchar("cancelled_by", { length: 120 }),
		cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
		cancellationReason: text("cancellation_reason"),
		approvalNote: text("approval_note"),
		sourceDraftUpdatedAt: timestamp("source_draft_updated_at", { withTimezone: true }).notNull(),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("publish_snapshots_active_draft_platform_idx")
			.on(table.contentDraftId, table.targetPlatform)
			.where(sql`${table.status} = 'approved'`),
		index("publish_snapshots_draft_idx").on(table.contentDraftId),
		index("publish_snapshots_version_idx").on(table.contentDraftVersionId),
		index("publish_snapshots_platform_idx").on(table.targetPlatform),
		index("publish_snapshots_status_idx").on(table.status),
		index("publish_snapshots_approved_at_idx").on(table.approvedAt),
	],
);

/**
 * Audit history for Publishing Approval and snapshot cancellation.
 */
export const publishingAuditEvents = pgTable(
	"publishing_audit_events",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		publishSnapshotId: uuid("publish_snapshot_id")
			.notNull()
			.references(() => publishSnapshots.id, { onDelete: "cascade" }),
		contentDraftId: uuid("content_draft_id")
			.notNull()
			.references(() => contentDrafts.id, { onDelete: "cascade" }),
		contentDraftVersionId: uuid("content_draft_version_id")
			.notNull()
			.references(() => contentDraftVersions.id, { onDelete: "cascade" }),
		eventType: publishingAuditEventTypeEnum("event_type").notNull(),
		actorId: varchar("actor_id", { length: 120 }),
		previousStatus: publishSnapshotStatusEnum("previous_status"),
		newStatus: publishSnapshotStatusEnum("new_status"),
		note: text("note"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("publishing_audit_events_snapshot_idx").on(table.publishSnapshotId),
		index("publishing_audit_events_draft_idx").on(table.contentDraftId),
		index("publishing_audit_events_type_idx").on(table.eventType),
		index("publishing_audit_events_created_at_idx").on(table.createdAt),
	],
);

/**
 * Scheduled jobs that post approved publish snapshots to external platforms.
 */
export const publishingJobs = pgTable(
	"publishing_jobs",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		publishSnapshotId: uuid("publish_snapshot_id")
			.notNull()
			.references(() => publishSnapshots.id, { onDelete: "cascade" }),
		contentDraftId: uuid("content_draft_id")
			.notNull()
			.references(() => contentDrafts.id, { onDelete: "cascade" }),
		targetPlatform: contentDraftPlatformEnum("target_platform").notNull(),
		status: publishingJobStatusEnum("status").notNull().default("scheduled"),
		scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
		nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
		claimedAt: timestamp("claimed_at", { withTimezone: true }),
		postedAt: timestamp("posted_at", { withTimezone: true }),
		cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
		cancelledBy: varchar("cancelled_by", { length: 120 }),
		cancellationReason: text("cancellation_reason"),
		attemptCount: integer("attempt_count").notNull().default(0),
		maxAttempts: integer("max_attempts").notNull().default(3),
		idempotencyKey: varchar("idempotency_key", { length: 240 }).notNull(),
		platformPostId: varchar("platform_post_id", { length: 240 }),
		platformUrl: text("platform_url"),
		lastErrorKind: varchar("last_error_kind", { length: 80 }),
		lastErrorMessage: text("last_error_message"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("publishing_jobs_snapshot_non_cancelled_idx")
			.on(table.publishSnapshotId)
			.where(sql`${table.status} <> 'cancelled'`),
		uniqueIndex("publishing_jobs_idempotency_idx").on(table.idempotencyKey),
		index("publishing_jobs_snapshot_idx").on(table.publishSnapshotId),
		index("publishing_jobs_draft_idx").on(table.contentDraftId),
		index("publishing_jobs_status_next_attempt_idx").on(table.status, table.nextAttemptAt),
		index("publishing_jobs_platform_idx").on(table.targetPlatform),
	],
);

/**
 * Event log for publishing scheduling, attempts, retries, and terminal outcomes.
 */
export const publishingJobEvents = pgTable(
	"publishing_job_events",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		publishingJobId: uuid("publishing_job_id")
			.notNull()
			.references(() => publishingJobs.id, { onDelete: "cascade" }),
		publishSnapshotId: uuid("publish_snapshot_id")
			.notNull()
			.references(() => publishSnapshots.id, { onDelete: "cascade" }),
		eventType: publishingJobEventTypeEnum("event_type").notNull(),
		actorId: varchar("actor_id", { length: 120 }),
		previousStatus: publishingJobStatusEnum("previous_status"),
		newStatus: publishingJobStatusEnum("new_status"),
		note: text("note"),
		errorKind: varchar("error_kind", { length: 80 }),
		errorMessage: text("error_message"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("publishing_job_events_job_idx").on(table.publishingJobId),
		index("publishing_job_events_snapshot_idx").on(table.publishSnapshotId),
		index("publishing_job_events_type_idx").on(table.eventType),
		index("publishing_job_events_created_at_idx").on(table.createdAt),
	],
);

/**
 * Initial Content Memory records used by Creator planning and future reuse checks.
 */
export const contentMemoryItems = pgTable(
	"content_memory_items",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		sourceType: contentMemorySourceTypeEnum("source_type").notNull(),
		sourceId: varchar("source_id", { length: 255 }).notNull(),
		title: varchar("title", { length: 240 }).notNull(),
		summary: text("summary").notNull(),
		targetFormat: contentIdeaFormatEnum("target_format"),
		audience: contentAudienceEnum("audience"),
		angleType: contentAngleTypeEnum("angle_type"),
		topicIds: jsonb("topic_ids").$type<string[]>().notNull().default([]),
		claimIds: jsonb("claim_ids").$type<string[]>().notNull().default([]),
		evidenceIds: jsonb("evidence_ids").$type<string[]>().notNull().default([]),
		status: varchar("status", { length: 40 }).notNull().default("active"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("content_memory_source_unique_idx").on(table.sourceType, table.sourceId),
		index("content_memory_format_idx").on(table.targetFormat),
		index("content_memory_audience_idx").on(table.audience),
		index("content_memory_angle_idx").on(table.angleType),
	],
);

/**
 * Creator Performance Feedback - manual/imported learning signals before
 * automated publishing metrics land.
 */
export const contentPerformanceFeedback = pgTable(
	"content_performance_feedback",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		source: performanceFeedbackSourceEnum("source").notNull().default("manual"),
		targetType: performanceFeedbackTargetTypeEnum("target_type").notNull(),
		targetId: varchar("target_id", { length: 255 }).notNull(),
		publishSnapshotId: uuid("publish_snapshot_id").references(() => publishSnapshots.id, {
			onDelete: "set null",
		}),
		contentIdeaId: uuid("content_idea_id").references(() => contentIdeas.id, {
			onDelete: "set null",
		}),
		contentDraftId: uuid("content_draft_id").references(() => contentDrafts.id, {
			onDelete: "set null",
		}),
		contentSeriesId: uuid("content_series_id").references(() => contentSeries.id, {
			onDelete: "set null",
		}),
		topicIds: jsonb("topic_ids").$type<string[]>().notNull().default([]),
		claimIds: jsonb("claim_ids").$type<string[]>().notNull().default([]),
		evidenceIds: jsonb("evidence_ids").$type<string[]>().notNull().default([]),
		angleType: contentAngleTypeEnum("angle_type"),
		platform: contentDraftPlatformEnum("platform"),
		format: contentIdeaFormatEnum("format"),
		impressions: integer("impressions"),
		engagements: integer("engagements"),
		saves: integer("saves"),
		comments: integer("comments"),
		replies: integer("replies"),
		clicks: integer("clicks"),
		platformUrl: text("platform_url"),
		qualitativeNote: text("qualitative_note"),
		outcomeScore: real("outcome_score").notNull().default(0.5),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
		importedAt: timestamp("imported_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("content_performance_feedback_target_idx").on(table.targetType, table.targetId),
		index("content_performance_feedback_snapshot_idx").on(table.publishSnapshotId),
		index("content_performance_feedback_idea_idx").on(table.contentIdeaId),
		index("content_performance_feedback_draft_idx").on(table.contentDraftId),
		index("content_performance_feedback_series_idx").on(table.contentSeriesId),
		index("content_performance_feedback_angle_idx").on(table.angleType),
		index("content_performance_feedback_platform_idx").on(table.platform),
		index("content_performance_feedback_format_idx").on(table.format),
		index("content_performance_feedback_score_idx").on(table.outcomeScore),
		index("content_performance_feedback_occurred_idx").on(table.occurredAt),
	],
);

/**
 * Research Radar - external technology trends mapped to owned knowledge before
 * they can influence Creator planning.
 */
export const researchRadarItems = pgTable(
	"research_radar_items",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		source: researchRadarSourceEnum("source").notNull().default("manual"),
		status: researchRadarStatusEnum("status").notNull().default("new"),
		domain: researchRadarDomainEnum("domain").notNull(),
		title: varchar("title", { length: 240 }).notNull(),
		summary: text("summary").notNull(),
		url: text("url"),
		observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
		topicIds: jsonb("topic_ids").$type<string[]>().notNull().default([]),
		claimIds: jsonb("claim_ids").$type<string[]>().notNull().default([]),
		evidenceIds: jsonb("evidence_ids").$type<string[]>().notNull().default([]),
		openQuestionIds: jsonb("open_question_ids").$type<string[]>().notNull().default([]),
		mappingStatus: researchRadarMappingStatusEnum("mapping_status").notNull().default("unmapped"),
		mappingConfidence: real("mapping_confidence").notNull().default(0),
		contentPlanningEligible: boolean("content_planning_eligible").notNull().default(false),
		groundingSummary: text("grounding_summary").notNull().default(""),
		ownerNote: text("owner_note"),
		deduplicationKey: varchar("deduplication_key", { length: 512 }),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("research_radar_status_idx").on(table.status),
		index("research_radar_domain_idx").on(table.domain),
		index("research_radar_mapping_status_idx").on(table.mappingStatus),
		index("research_radar_planning_eligible_idx").on(table.contentPlanningEligible),
		index("research_radar_observed_idx").on(table.observedAt),
		uniqueIndex("research_radar_deduplication_key_idx").on(table.deduplicationKey),
	],
);

/**
 * Research Radar tasks - owner learning/research work created from trends that
 * are not sufficiently grounded for content planning.
 */
export const researchRadarTasks = pgTable(
	"research_radar_tasks",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		researchRadarItemId: uuid("research_radar_item_id")
			.notNull()
			.references(() => researchRadarItems.id, { onDelete: "cascade" }),
		taskType: researchRadarTaskTypeEnum("task_type").notNull(),
		status: researchRadarTaskStatusEnum("status").notNull().default("open"),
		title: varchar("title", { length: 240 }).notNull(),
		instructions: text("instructions").notNull(),
		topicId: uuid("topic_id").references(() => topics.id, { onDelete: "set null" }),
		gapQueueItemId: uuid("gap_queue_item_id").references(() => gapQueueItems.id, {
			onDelete: "set null",
		}),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("research_radar_tasks_radar_item_idx").on(table.researchRadarItemId),
		index("research_radar_tasks_task_type_idx").on(table.taskType),
		index("research_radar_tasks_status_idx").on(table.status),
		index("research_radar_tasks_topic_idx").on(table.topicId),
		index("research_radar_tasks_gap_queue_idx").on(table.gapQueueItemId),
	],
);

type ResearchRadarScopeRecord = {
	domains: string[];
	platforms: string[];
	lookbackHours: number;
	keywords: string[];
	excludedTerms: string[];
	watchedAccounts: string[];
	language: string;
	region: string | null;
	maxCandidates: number;
	minConfidence: number;
};

export const researchRadarProfiles = pgTable("research_radar_profiles", {
	id: uuid("id").primaryKey().defaultRandom(),
	name: varchar("name", { length: 120 }).notNull(),
	scope: jsonb("scope").$type<ResearchRadarScopeRecord>().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const researchRadarSchedules = pgTable(
	"research_radar_schedules",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		profileId: uuid("profile_id")
			.notNull()
			.references(() => researchRadarProfiles.id, { onDelete: "cascade" }),
		name: varchar("name", { length: 120 }).notNull(),
		cadence: researchRadarScheduleCadenceEnum("cadence").notNull(),
		intervalDays: integer("interval_days"),
		weekdays: jsonb("weekdays").$type<number[]>().notNull().default([]),
		localTime: varchar("local_time", { length: 5 }).notNull(),
		timezone: varchar("timezone", { length: 80 }).notNull(),
		enabled: boolean("enabled").notNull().default(true),
		nextRunAt: timestamp("next_run_at", { withTimezone: true }).notNull(),
		lastRunAt: timestamp("last_run_at", { withTimezone: true }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("research_radar_schedule_due_idx").on(table.enabled, table.nextRunAt),
		index("research_radar_schedule_profile_idx").on(table.profileId),
	],
);

export const researchRadarRuns = pgTable(
	"research_radar_runs",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		profileId: uuid("profile_id").references(() => researchRadarProfiles.id, {
			onDelete: "set null",
		}),
		scheduleId: uuid("schedule_id").references(() => researchRadarSchedules.id, {
			onDelete: "set null",
		}),
		trigger: researchRadarRunTriggerEnum("trigger").notNull(),
		status: researchRadarRunStatusEnum("status").notNull().default("queued"),
		scope: jsonb("scope").$type<ResearchRadarScopeRecord>().notNull(),
		deduplicationKey: varchar("deduplication_key", { length: 255 }).notNull(),
		modelId: varchar("model_id", { length: 255 }),
		startedAt: timestamp("started_at", { withTimezone: true }),
		finishedAt: timestamp("finished_at", { withTimezone: true }),
		candidateCount: integer("candidate_count").notNull().default(0),
		createdItemCount: integer("created_item_count").notNull().default(0),
		duplicateCount: integer("duplicate_count").notNull().default(0),
		observationCount: integer("observation_count").notNull().default(0),
		errorMessage: text("error_message"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("research_radar_run_deduplication_key_idx").on(table.deduplicationKey),
		index("research_radar_run_status_idx").on(table.status),
		index("research_radar_run_created_idx").on(table.createdAt),
		index("research_radar_run_schedule_idx").on(table.scheduleId),
	],
);

export const researchRadarObservations = pgTable(
	"research_radar_observations",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		platform: researchRadarPlatformEnum("platform").notNull(),
		externalId: varchar("external_id", { length: 512 }).notNull(),
		url: text("url").notNull(),
		title: varchar("title", { length: 500 }).notNull(),
		excerpt: text("excerpt").notNull(),
		author: varchar("author", { length: 255 }),
		publishedAt: timestamp("published_at", { withTimezone: true }),
		metrics: jsonb("metrics").$type<Record<string, number>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("research_radar_observation_external_idx").on(table.platform, table.externalId),
		index("research_radar_observation_published_idx").on(table.publishedAt),
	],
);

export const researchRadarRunObservations = pgTable(
	"research_radar_run_observations",
	{
		runId: uuid("run_id")
			.notNull()
			.references(() => researchRadarRuns.id, { onDelete: "cascade" }),
		observationId: uuid("observation_id")
			.notNull()
			.references(() => researchRadarObservations.id, { onDelete: "cascade" }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [primaryKey({ columns: [table.runId, table.observationId] })],
);

export const researchRadarItemObservations = pgTable(
	"research_radar_item_observations",
	{
		itemId: uuid("item_id")
			.notNull()
			.references(() => researchRadarItems.id, { onDelete: "cascade" }),
		observationId: uuid("observation_id")
			.notNull()
			.references(() => researchRadarObservations.id, { onDelete: "cascade" }),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [primaryKey({ columns: [table.itemId, table.observationId] })],
);

/**
 * Proposals table - AI-generated highlight proposals for a document
 */
export const proposals = pgTable(
	"proposals",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),

		// Proposal batch metadata
		modelId: varchar("model_id", { length: 100 }).notNull(),
		promptVersion: varchar("prompt_version", { length: 50 }).notNull(),

		// Candidates stored as JSON array
		candidates: jsonb("candidates").$type<ProposalCandidate[]>().notNull().default([]),

		// Generated summary
		generatedSummary: text("generated_summary"),
		suggestedTags: jsonb("suggested_tags").$type<string[]>().default([]),

		// Timestamps
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		expiresAt: timestamp("expires_at", { withTimezone: true }),
	},
	(table) => [
		index("proposals_document_id_idx").on(table.documentId),
		index("proposals_created_at_idx").on(table.createdAt),
	],
);

/**
 * Approvals table - User decisions on proposals
 */
export const approvals = pgTable(
	"approvals",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		proposalId: uuid("proposal_id")
			.notNull()
			.references(() => proposals.id, { onDelete: "cascade" }),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),

		// Candidate index in the proposal
		candidateIndex: integer("candidate_index").notNull(),

		// Status
		status: proposalStatusEnum("status").notNull().default("pending"),

		// Text versions
		originalText: text("original_text").notNull(),
		editedText: text("edited_text"),

		// Validation
		charStart: integer("char_start"),
		charEnd: integer("char_end"),
		textHash: varchar("text_hash", { length: 64 }),

		// User feedback
		annotatorNotes: text("annotator_notes"),

		// Result - Readwise highlight ID after publishing
		readwiseHighlightId: varchar("readwise_highlight_id", { length: 255 }),

		// Timestamps
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		decidedAt: timestamp("decided_at", { withTimezone: true }),
		publishedAt: timestamp("published_at", { withTimezone: true }),
	},
	(table) => [
		index("approvals_proposal_id_idx").on(table.proposalId),
		index("approvals_document_id_idx").on(table.documentId),
		index("approvals_status_idx").on(table.status),
	],
);

/**
 * Rejections table - Detailed rejection feedback for prompt improvement
 *
 * Captures structured rejection reasons to analyze patterns and improve
 * LLM prompts for highlight generation.
 */
export const rejections = pgTable(
	"rejections",
	{
		id: uuid("id").primaryKey().defaultRandom(),

		// References
		approvalId: uuid("approval_id")
			.notNull()
			.references(() => approvals.id, { onDelete: "cascade" }),
		proposalId: uuid("proposal_id")
			.notNull()
			.references(() => proposals.id, { onDelete: "cascade" }),
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),

		// Which candidate was rejected
		candidateIndex: integer("candidate_index").notNull(),

		// The rejected text
		rejectedText: text("rejected_text").notNull(),
		isSummary: boolean("is_summary").notNull().default(false),

		// Categorization
		category: rejectionCategoryEnum("category").notNull(),
		freeformReason: text("freeform_reason"),

		// Context for analysis
		documentCategory: documentCategoryEnum("document_category"),
		documentTitle: text("document_title"),
		modelUsed: varchar("model_used", { length: 100 }),
		promptVersion: varchar("prompt_version", { length: 50 }),

		// Timestamps
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("rejections_approval_id_idx").on(table.approvalId),
		index("rejections_document_id_idx").on(table.documentId),
		index("rejections_category_idx").on(table.category),
		index("rejections_created_at_idx").on(table.createdAt),
		index("rejections_model_used_idx").on(table.modelUsed),
	],
);

/**
 * Runs table - Workflow execution logs
 */
export const runs = pgTable(
	"runs",
	{
		id: uuid("id").primaryKey().defaultRandom(),

		// Run identification
		workflowName: varchar("workflow_name", { length: 100 }).notNull(),
		workflowVersion: varchar("workflow_version", { length: 50 }),
		triggeredBy: varchar("triggered_by", { length: 100 }), // user_id, cron, event

		// Related entities
		documentId: varchar("document_id", { length: 255 }).references(() => documents.id, {
			onDelete: "set null",
		}),

		// Status
		status: runStatusEnum("status").notNull().default("pending"),
		errorMessage: text("error_message"),
		errorStack: text("error_stack"),

		// Metrics
		durationMs: integer("duration_ms"),
		stepsCompleted: integer("steps_completed").default(0),
		totalSteps: integer("total_steps"),

		// Input/output snapshots
		input: jsonb("input").$type<Record<string, unknown>>(),
		output: jsonb("output").$type<Record<string, unknown>>(),

		// Timestamps
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		startedAt: timestamp("started_at", { withTimezone: true }),
		completedAt: timestamp("completed_at", { withTimezone: true }),
	},
	(table) => [
		index("runs_workflow_name_idx").on(table.workflowName),
		index("runs_status_idx").on(table.status),
		index("runs_document_id_idx").on(table.documentId),
		index("runs_created_at_idx").on(table.createdAt),
	],
);

/**
 * Events table - Domain event log for audit trail
 */
export const events = pgTable(
	"events",
	{
		id: uuid("id").primaryKey().defaultRandom(),

		// Event identification
		type: eventTypeEnum("type").notNull(),
		version: varchar("version", { length: 20 }).notNull().default("1.0"),

		// Related entities
		documentId: varchar("document_id", { length: 255 }).references(() => documents.id, {
			onDelete: "set null",
		}),
		runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),

		// Event payload
		payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),

		// Metadata
		source: varchar("source", { length: 100 }), // api, bot, workflow, etc.
		correlationId: uuid("correlation_id"),

		// Timestamp
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("events_type_idx").on(table.type),
		index("events_document_id_idx").on(table.documentId),
		index("events_run_id_idx").on(table.runId),
		index("events_created_at_idx").on(table.createdAt),
		index("events_correlation_id_idx").on(table.correlationId),
	],
);

/**
 * Decision records - audited structured LLM workflow decisions.
 */
export const decisionRecords = pgTable(
	"decision_records",
	{
		id: uuid("id").primaryKey().defaultRandom(),

		decisionType: decisionTypeEnum("decision_type").notNull(),
		status: decisionStatusEnum("status").notNull(),
		promptVersion: varchar("prompt_version", { length: 80 }).notNull(),
		modelId: varchar("model_id", { length: 100 }).notNull(),
		schemaVersion: varchar("schema_version", { length: 40 }).notNull(),

		inputSummary: jsonb("input_summary").$type<Record<string, unknown>>().notNull(),
		output: jsonb("output").$type<Record<string, unknown>>(),
		confidence: real("confidence"),
		rationale: text("rationale"),
		errorMessage: text("error_message"),

		documentId: varchar("document_id", { length: 255 }).references(() => documents.id, {
			onDelete: "set null",
		}),
		runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
		correlationId: uuid("correlation_id"),

		inputTokens: integer("input_tokens"),
		outputTokens: integer("output_tokens"),
		totalTokens: integer("total_tokens"),
		latencyMs: integer("latency_ms"),

		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("decision_records_type_idx").on(table.decisionType),
		index("decision_records_status_idx").on(table.status),
		index("decision_records_document_id_idx").on(table.documentId),
		index("decision_records_run_id_idx").on(table.runId),
		index("decision_records_correlation_id_idx").on(table.correlationId),
		index("decision_records_created_at_idx").on(table.createdAt),
	],
);

/**
 * AI Model Settings table - task-specific OpenRouter model overrides.
 */
export const aiModelSettings = pgTable(
	"ai_model_settings",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		taskKey: varchar("task_key", { length: 120 }).notNull(),
		modelId: varchar("model_id", { length: 255 }).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		uniqueIndex("ai_model_settings_task_key_idx").on(table.taskKey),
		index("ai_model_settings_model_id_idx").on(table.modelId),
	],
);

/**
 * AI Usage table - Token and cost tracking
 */
export const aiUsage = pgTable(
	"ai_usage",
	{
		id: uuid("id").primaryKey().defaultRandom(),

		// Model identification
		provider: varchar("provider", { length: 50 }).notNull(), // openrouter, cohere
		modelId: varchar("model_id", { length: 100 }).notNull(),

		// Usage metrics
		inputTokens: integer("input_tokens").notNull(),
		outputTokens: integer("output_tokens").notNull(),
		totalTokens: integer("total_tokens").notNull(),

		// Cost tracking (in USD)
		inputCostUsd: real("input_cost_usd"),
		outputCostUsd: real("output_cost_usd"),
		totalCostUsd: real("total_cost_usd"),

		// Request context
		operation: varchar("operation", { length: 100 }).notNull(), // propose, embed, rerank, ask
		documentId: varchar("document_id", { length: 255 }).references(() => documents.id, {
			onDelete: "set null",
		}),
		runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),

		// Performance
		latencyMs: integer("latency_ms"),
		cached: boolean("cached").default(false),

		// Timestamp
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("ai_usage_provider_idx").on(table.provider),
		index("ai_usage_model_id_idx").on(table.modelId),
		index("ai_usage_operation_idx").on(table.operation),
		index("ai_usage_created_at_idx").on(table.createdAt),
	],
);

/**
 * Embeddings Cache table - Deduplication for vector embeddings
 *
 * Stores hash of text content mapped to embedding vectors to avoid
 * re-generating embeddings for identical text content.
 */
export const embeddingsCache = pgTable(
	"embeddings_cache",
	{
		id: uuid("id").primaryKey().defaultRandom(),

		// Content hash (SHA-256 of text content)
		contentHash: varchar("content_hash", { length: 64 }).notNull().unique(),

		// Source reference
		documentId: varchar("document_id", { length: 255 }).references(() => documents.id, {
			onDelete: "set null",
		}),

		// Chunk information
		chunkId: varchar("chunk_id", { length: 255 }),
		chunkIndex: integer("chunk_index"),

		// Embedding metadata
		model: varchar("model", { length: 100 }).notNull(),
		dimensions: integer("dimensions").notNull(),

		// The actual vector is stored in Qdrant, but we keep a reference
		vectorId: varchar("vector_id", { length: 255 }).notNull(),

		// Text content (for debugging/verification - optional)
		textPreview: text("text_preview"), // First 200 chars for debugging

		// Token count for cost tracking
		tokenCount: integer("token_count"),

		// Timestamps
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [
		index("embeddings_cache_content_hash_idx").on(table.contentHash),
		index("embeddings_cache_document_id_idx").on(table.documentId),
		index("embeddings_cache_model_idx").on(table.model),
		index("embeddings_cache_last_used_at_idx").on(table.lastUsedAt),
	],
);

/**
 * Indexing Jobs table - Track document indexing progress
 *
 * Records indexing operations for documents, tracking progress
 * through chunking, embedding, and storage phases.
 */
export const indexingJobs = pgTable(
	"indexing_jobs",
	{
		id: uuid("id").primaryKey().defaultRandom(),

		// Document being indexed
		documentId: varchar("document_id", { length: 255 })
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),

		// Job configuration
		scope: varchar("scope", { length: 20 }).notNull().$type<"raw" | "curated">(),
		priority: integer("priority").notNull().default(0),

		// Status tracking
		status: varchar("status", { length: 20 })
			.notNull()
			.default("pending")
			.$type<"pending" | "chunking" | "embedding" | "storing" | "completed" | "failed">(),

		// Progress metrics
		totalChunks: integer("total_chunks"),
		processedChunks: integer("processed_chunks").default(0),
		cachedChunks: integer("cached_chunks").default(0), // Chunks found in cache

		// Error tracking
		errorMessage: text("error_message"),
		errorStack: text("error_stack"),
		retryCount: integer("retry_count").default(0),
		maxRetries: integer("max_retries").default(3),

		// Correlation for tracing
		correlationId: uuid("correlation_id"),

		// Timestamps
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		startedAt: timestamp("started_at", { withTimezone: true }),
		completedAt: timestamp("completed_at", { withTimezone: true }),
	},
	(table) => [
		index("indexing_jobs_document_id_idx").on(table.documentId),
		index("indexing_jobs_status_idx").on(table.status),
		index("indexing_jobs_created_at_idx").on(table.createdAt),
		index("indexing_jobs_correlation_id_idx").on(table.correlationId),
	],
);

// =============================================================================
// Type Definitions
// =============================================================================

/**
 * Proposal candidate structure
 */
export interface ProposalCandidate {
	readonly text: string;
	readonly charStart: number;
	readonly charEnd: number;
	readonly textHash: string;
	readonly confidence: number | undefined;
	readonly rationale: string | undefined;
	readonly suggestedTags: readonly string[];
	readonly concepts: readonly string[];
}

/**
 * Modality-specific metadata stored as JSONB.
 * Discriminated union on the `modality` field, matching domain types.
 */
export type ModalityMetadata =
	| {
			readonly modality: "audio";
			readonly durationSec: number;
			readonly speakerCount: number;
			readonly language: string;
			readonly transcriptSegments: readonly {
				readonly start: number;
				readonly end: number;
				readonly text: string;
				readonly speaker?: string;
			}[];
	  }
	| {
			readonly modality: "image";
			readonly width: number;
			readonly height: number;
			readonly format: string;
			readonly description?: string;
			readonly altText?: string;
	  }
	| {
			readonly modality: "video";
			readonly durationSec: number;
			readonly sceneCount: number;
			readonly hasSubtitles: boolean;
			readonly sourcePlatform?: string;
	  }
	| {
			readonly modality: "document";
			readonly pageCount: number;
			readonly hasTables: boolean;
			readonly hasCharts: boolean;
			readonly format: "pdf" | "pptx" | "docx";
	  };

/**
 * Source Profile processing policy stored as JSONB.
 */
export interface SourceProcessingPolicy {
	readonly canUseForSynthesis: boolean;
	readonly canUseForCreator: boolean;
	readonly canUseForPublishing: boolean;
	readonly autoRunnableGapTypes: readonly string[];
	readonly manualGapReasons: readonly string[];
}

/**
 * Gap Queue priority score components stored for owner-visible ranking rationale.
 */
export interface GapQueuePriorityFactors {
	readonly sourceValue: number;
	readonly topicDensity: number;
	readonly freshness: number;
	readonly contentRelevance: number;
	readonly automationSafety: number;
}

/**
 * Gap Queue automation metadata stored with the item for safe runners.
 */
export interface GapQueueAutomationMetadata {
	readonly canRunAutomatically: boolean;
	readonly autoRunnableGapType?: string;
	readonly manualReason?: string;
	readonly missingMaterial?: string;
	readonly resolvesMissingMaterial: readonly string[];
	readonly blockedReason?: string;
	readonly [key: string]: unknown;
}

/**
 * Evidence source location stored as JSONB.
 */
export interface EvidenceLocation {
	readonly kind: "text_offset" | "reference";
	readonly charStart?: number;
	readonly charEnd?: number;
	readonly locator?: string;
	readonly url?: string | null;
}

/**
 * Source coverage snapshot stored with each Claim.
 */
export interface SynthesisSourceCoverage {
	readonly sourceProfileId: string;
	readonly completeness: SourceProfileCompleteness;
	readonly claimPolicy: SourceProfileClaimPolicy;
	readonly trust: SourceProfileTrust;
	readonly availableMaterial: readonly string[];
	readonly missingMaterial: readonly string[];
	readonly evidenceCount: number;
	readonly weakened: boolean;
}

/**
 * High-value scoring signals stored with a Topic.
 */
export interface TopicHighValueSignals {
	readonly sourceDensity: number;
	readonly userInterest: number;
	readonly freshness: number;
	readonly creatorRelevance: number;
	readonly strategicPin: boolean;
}

/**
 * Source-quality snapshot stored with a Topic Page version.
 */
export interface TopicPageSourceQualityStatus {
	readonly totalClaims: number;
	readonly supportedClaims: number;
	readonly reviewedClaims: number;
	readonly weakClaims: number;
	readonly conflictedClaims: number;
	readonly deprecatedClaims: number;
	readonly evidenceCount: number;
	readonly incompleteSourceCount: number;
	readonly limitedSourceCount: number;
	readonly sourceProfileIds: readonly string[];
	readonly warnings: readonly string[];
}

/**
 * Structured Topic Page snapshot stored alongside rendered Markdown.
 */
export interface TopicPageStructuredContent {
	readonly summary: string;
	readonly keyPoints: readonly {
		readonly text: string;
		readonly claimIds: readonly string[];
		readonly evidenceIds: readonly string[];
	}[];
	readonly exampleIds: readonly string[];
	readonly openQuestionIds: readonly string[];
	readonly tensionIds: readonly string[];
	readonly relatedTopics: readonly string[];
	readonly sourceQuality: TopicPageSourceQualityStatus;
}

// =============================================================================
// Type Exports (Drizzle Inferred Types)
// =============================================================================

export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;

export type SourceProfile = typeof sourceProfiles.$inferSelect;
export type NewSourceProfile = typeof sourceProfiles.$inferInsert;
export type SourceAsset = typeof sourceAssets.$inferSelect;
export type NewSourceAsset = typeof sourceAssets.$inferInsert;
export type SourceAssetType = (typeof sourceAssetTypeEnum.enumValues)[number];
export type VideoScene = typeof videoScenes.$inferSelect;
export type NewVideoScene = typeof videoScenes.$inferInsert;
export type SourceProfileCompleteness = (typeof sourceProfileCompletenessEnum.enumValues)[number];
export type SourceProfileOrigin = (typeof sourceProfileOriginEnum.enumValues)[number];
export type SourceProfileTrust = (typeof sourceProfileTrustEnum.enumValues)[number];
export type SourceProfileClaimPolicy = (typeof sourceProfileClaimPolicyEnum.enumValues)[number];

export type Topic = typeof topics.$inferSelect;
export type NewTopic = typeof topics.$inferInsert;
export type TopicCanonicalStatus = (typeof topicCanonicalStatusEnum.enumValues)[number];
export type TopicRelationType = (typeof topicRelationTypeEnum.enumValues)[number];
export type TopicAliasSource = (typeof topicAliasSourceEnum.enumValues)[number];
export type TopicMentionResolutionType = (typeof topicMentionResolutionTypeEnum.enumValues)[number];
export type TopicAlias = typeof topicAliases.$inferSelect;
export type NewTopicAlias = typeof topicAliases.$inferInsert;
export type TopicRelation = typeof topicRelations.$inferSelect;
export type NewTopicRelation = typeof topicRelations.$inferInsert;
export type TopicMention = typeof topicMentions.$inferSelect;
export type NewTopicMention = typeof topicMentions.$inferInsert;
export type TopicPageFreshnessStatus = (typeof topicPageFreshnessStatusEnum.enumValues)[number];
export type TopicPageGenerationTrigger = (typeof topicPageGenerationTriggerEnum.enumValues)[number];
export type TopicPage = typeof topicPages.$inferSelect;
export type NewTopicPage = typeof topicPages.$inferInsert;
export type TopicPageClaimLink = typeof topicPageClaimLinks.$inferSelect;
export type NewTopicPageClaimLink = typeof topicPageClaimLinks.$inferInsert;
export type TopicPageInsightLink = typeof topicPageInsightLinks.$inferSelect;
export type NewTopicPageInsightLink = typeof topicPageInsightLinks.$inferInsert;

export type ContentIdea = typeof contentIdeas.$inferSelect;
export type NewContentIdea = typeof contentIdeas.$inferInsert;
export type ContentIdeaGrounding = typeof contentIdeaGroundings.$inferSelect;
export type NewContentIdeaGrounding = typeof contentIdeaGroundings.$inferInsert;
export type ContentIdeaEvent = typeof contentIdeaEvents.$inferSelect;
export type NewContentIdeaEvent = typeof contentIdeaEvents.$inferInsert;
export type ContentDraft = typeof contentDrafts.$inferSelect;
export type NewContentDraft = typeof contentDrafts.$inferInsert;
export type ContentDraftVersion = typeof contentDraftVersions.$inferSelect;
export type NewContentDraftVersion = typeof contentDraftVersions.$inferInsert;
export type ContentDraftRefinementMessage = typeof contentDraftRefinementMessages.$inferSelect;
export type NewContentDraftRefinementMessage = typeof contentDraftRefinementMessages.$inferInsert;
export type ContentDraftRefinementRole = (typeof contentDraftRefinementRoleEnum.enumValues)[number];
export type ContentDraftGrounding = typeof contentDraftGroundings.$inferSelect;
export type NewContentDraftGrounding = typeof contentDraftGroundings.$inferInsert;
export type ContentSeries = typeof contentSeries.$inferSelect;
export type NewContentSeries = typeof contentSeries.$inferInsert;
export type ContentSeriesItem = typeof contentSeriesItems.$inferSelect;
export type NewContentSeriesItem = typeof contentSeriesItems.$inferInsert;
export type ContentCalendarItem = typeof contentCalendarItems.$inferSelect;
export type NewContentCalendarItem = typeof contentCalendarItems.$inferInsert;
export type PublishingPlatformAccount = typeof publishingPlatformAccounts.$inferSelect;
export type NewPublishingPlatformAccount = typeof publishingPlatformAccounts.$inferInsert;
export type PublishSnapshot = typeof publishSnapshots.$inferSelect;
export type NewPublishSnapshot = typeof publishSnapshots.$inferInsert;
export type PublishingAuditEvent = typeof publishingAuditEvents.$inferSelect;
export type NewPublishingAuditEvent = typeof publishingAuditEvents.$inferInsert;
export type PublishingJob = typeof publishingJobs.$inferSelect;
export type NewPublishingJob = typeof publishingJobs.$inferInsert;
export type PublishingJobEvent = typeof publishingJobEvents.$inferSelect;
export type NewPublishingJobEvent = typeof publishingJobEvents.$inferInsert;
export type ContentMemoryItem = typeof contentMemoryItems.$inferSelect;
export type NewContentMemoryItem = typeof contentMemoryItems.$inferInsert;
export type ContentPerformanceFeedback = typeof contentPerformanceFeedback.$inferSelect;
export type NewContentPerformanceFeedback = typeof contentPerformanceFeedback.$inferInsert;
export type ContentIdeaStatus = (typeof contentIdeaStatusEnum.enumValues)[number];
export type ContentIdeaFormat = (typeof contentIdeaFormatEnum.enumValues)[number];
export type ContentAudience = (typeof contentAudienceEnum.enumValues)[number];
export type ContentTone = (typeof contentToneEnum.enumValues)[number];
export type ContentAngleType = (typeof contentAngleTypeEnum.enumValues)[number];
export type ContentSourceStrength = (typeof contentSourceStrengthEnum.enumValues)[number];
export type ContentIdeaGroundingType = (typeof contentIdeaGroundingTypeEnum.enumValues)[number];
export type ContentIdeaEventType = (typeof contentIdeaEventTypeEnum.enumValues)[number];
export type ContentDraftStatus = (typeof contentDraftStatusEnum.enumValues)[number];
export type ContentDraftVersionSource = (typeof contentDraftVersionSourceEnum.enumValues)[number];
export type ContentDraftPlatform = (typeof contentDraftPlatformEnum.enumValues)[number];
export type ContentDraftGroundingType = (typeof contentDraftGroundingTypeEnum.enumValues)[number];
export type ContentSeriesStatus = (typeof contentSeriesStatusEnum.enumValues)[number];
export type ContentSeriesItemType = (typeof contentSeriesItemTypeEnum.enumValues)[number];
export type ContentCalendarStatus = (typeof contentCalendarStatusEnum.enumValues)[number];
export type ContentCalendarApprovalState =
	(typeof contentCalendarApprovalStateEnum.enumValues)[number];
export type PublishSnapshotStatus = (typeof publishSnapshotStatusEnum.enumValues)[number];
export type PublishingJobStatus = (typeof publishingJobStatusEnum.enumValues)[number];
export type PublishingJobEventType = (typeof publishingJobEventTypeEnum.enumValues)[number];
export type PublishingAuditEventType = (typeof publishingAuditEventTypeEnum.enumValues)[number];
export type PublishingPlatformConnectionStatus =
	(typeof publishingPlatformConnectionStatusEnum.enumValues)[number];
export type ContentMemorySourceType = (typeof contentMemorySourceTypeEnum.enumValues)[number];
export type PerformanceFeedbackSource = (typeof performanceFeedbackSourceEnum.enumValues)[number];
export type PerformanceFeedbackTargetType =
	(typeof performanceFeedbackTargetTypeEnum.enumValues)[number];
export type ResearchRadarItem = typeof researchRadarItems.$inferSelect;
export type NewResearchRadarItem = typeof researchRadarItems.$inferInsert;
export type ResearchRadarSource = (typeof researchRadarSourceEnum.enumValues)[number];
export type ResearchRadarStatus = (typeof researchRadarStatusEnum.enumValues)[number];
export type ResearchRadarDomain = (typeof researchRadarDomainEnum.enumValues)[number];
export type ResearchRadarMappingStatus = (typeof researchRadarMappingStatusEnum.enumValues)[number];
export type ResearchRadarTask = typeof researchRadarTasks.$inferSelect;
export type NewResearchRadarTask = typeof researchRadarTasks.$inferInsert;
export type ResearchRadarTaskType = (typeof researchRadarTaskTypeEnum.enumValues)[number];
export type ResearchRadarTaskStatus = (typeof researchRadarTaskStatusEnum.enumValues)[number];
export type ResearchRadarProfile = typeof researchRadarProfiles.$inferSelect;
export type NewResearchRadarProfile = typeof researchRadarProfiles.$inferInsert;
export type ResearchRadarSchedule = typeof researchRadarSchedules.$inferSelect;
export type NewResearchRadarSchedule = typeof researchRadarSchedules.$inferInsert;
export type ResearchRadarRun = typeof researchRadarRuns.$inferSelect;
export type NewResearchRadarRun = typeof researchRadarRuns.$inferInsert;
export type ResearchRadarObservation = typeof researchRadarObservations.$inferSelect;
export type NewResearchRadarObservation = typeof researchRadarObservations.$inferInsert;
export type ResearchRadarRunStatus = (typeof researchRadarRunStatusEnum.enumValues)[number];
export type ResearchRadarRunTrigger = (typeof researchRadarRunTriggerEnum.enumValues)[number];
export type ResearchRadarPlatform = (typeof researchRadarPlatformEnum.enumValues)[number];
export type ResearchRadarScheduleCadence =
	(typeof researchRadarScheduleCadenceEnum.enumValues)[number];

export type Claim = typeof claims.$inferSelect;
export type NewClaim = typeof claims.$inferInsert;
export type EvidenceRecord = typeof evidenceRecords.$inferSelect;
export type NewEvidenceRecord = typeof evidenceRecords.$inferInsert;
export type ClaimEvidenceLink = typeof claimEvidenceLinks.$inferSelect;
export type NewClaimEvidenceLink = typeof claimEvidenceLinks.$inferInsert;
export type ClaimTrustState = (typeof claimTrustStateEnum.enumValues)[number];
export type ClaimReviewEvent = typeof claimReviewEvents.$inferSelect;
export type NewClaimReviewEvent = typeof claimReviewEvents.$inferInsert;
export type ClaimReviewEventType = (typeof claimReviewEventTypeEnum.enumValues)[number];
export type EvidenceExtractionMethod = (typeof evidenceExtractionMethodEnum.enumValues)[number];
export type SynthesisInsight = typeof synthesisInsights.$inferSelect;
export type NewSynthesisInsight = typeof synthesisInsights.$inferInsert;
export type SynthesisInsightEvidenceLink = typeof synthesisInsightEvidenceLinks.$inferSelect;
export type NewSynthesisInsightEvidenceLink = typeof synthesisInsightEvidenceLinks.$inferInsert;
export type SynthesisInsightClaimLink = typeof synthesisInsightClaimLinks.$inferSelect;
export type NewSynthesisInsightClaimLink = typeof synthesisInsightClaimLinks.$inferInsert;
export type SynthesisInsightType = (typeof synthesisInsightTypeEnum.enumValues)[number];
export type TensionKind = (typeof tensionKindEnum.enumValues)[number];
export type OpenQuestionStatus = (typeof openQuestionStatusEnum.enumValues)[number];

export type GapQueueItem = typeof gapQueueItems.$inferSelect;
export type NewGapQueueItem = typeof gapQueueItems.$inferInsert;
export type GapQueueEvent = typeof gapQueueEvents.$inferSelect;
export type NewGapQueueEvent = typeof gapQueueEvents.$inferInsert;
export type GapQueueAutomationSetting = typeof gapQueueAutomationSettings.$inferSelect;
export type NewGapQueueAutomationSetting = typeof gapQueueAutomationSettings.$inferInsert;
export type GapQueueStatus = (typeof gapQueueStatusEnum.enumValues)[number];
export type GapQueueAutomationSafety = (typeof gapQueueAutomationSafetyEnum.enumValues)[number];
export type GapQueueEventType = (typeof gapQueueEventTypeEnum.enumValues)[number];
export type GapQueueRunStatus = (typeof gapQueueRunStatusEnum.enumValues)[number];

export type Proposal = typeof proposals.$inferSelect;
export type NewProposal = typeof proposals.$inferInsert;

export type Approval = typeof approvals.$inferSelect;
export type NewApproval = typeof approvals.$inferInsert;

export type Rejection = typeof rejections.$inferSelect;
export type NewRejection = typeof rejections.$inferInsert;
export type RejectionCategory = (typeof rejectionCategoryEnum.enumValues)[number];

export type Run = typeof runs.$inferSelect;
export type NewRun = typeof runs.$inferInsert;

export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;

export type DecisionRecord = typeof decisionRecords.$inferSelect;
export type NewDecisionRecord = typeof decisionRecords.$inferInsert;
export type DecisionType = (typeof decisionTypeEnum.enumValues)[number];
export type DecisionStatus = (typeof decisionStatusEnum.enumValues)[number];

export type AiModelSetting = typeof aiModelSettings.$inferSelect;
export type NewAiModelSetting = typeof aiModelSettings.$inferInsert;

export type AiUsage = typeof aiUsage.$inferSelect;
export type NewAiUsage = typeof aiUsage.$inferInsert;

export type EmbeddingsCacheEntry = typeof embeddingsCache.$inferSelect;
export type NewEmbeddingsCacheEntry = typeof embeddingsCache.$inferInsert;

export type IndexingJob = typeof indexingJobs.$inferSelect;
export type NewIndexingJob = typeof indexingJobs.$inferInsert;

/** Owner-specific learning history, separate from shared source evidence. */
export const notebookEntries = pgTable(
	"notebook_entries",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		owner: text("owner").notNull(),
		kind: varchar("kind", { length: 24 })
			.$type<"note" | "project" | "turn" | "recall" | "reading" | "application">()
			.notNull(),
		reference: text("reference").notNull(),
		title: text("title").notNull(),
		body: text("body").notNull(),
		detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("notebook_owner_kind_time").on(table.owner, table.kind, table.createdAt),
		index("notebook_owner_reference_time").on(table.owner, table.reference, table.createdAt),
	],
);
