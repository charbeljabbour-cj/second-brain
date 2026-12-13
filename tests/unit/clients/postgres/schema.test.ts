/**
 * Unit tests for PostgreSQL schema definitions.
 *
 * Tests schema structure, enum values, and type exports.
 */

import { describe, expect, test } from "bun:test";
import {
	events,
	aiUsage,
	approvals,
	claimReviewEventTypeEnum,
	claimReviewEvents,
	contentAngleTypeEnum,
	contentAudienceEnum,
	contentCalendarApprovalStateEnum,
	contentCalendarItems,
	contentCalendarStatusEnum,
	contentDraftGroundingTypeEnum,
	contentDraftGroundings,
	contentDraftPlatformEnum,
	contentDraftStatusEnum,
	contentDraftVersionSourceEnum,
	contentDraftVersions,
	contentDrafts,
	contentIdeaEventTypeEnum,
	contentIdeaEvents,
	contentIdeaFormatEnum,
	contentIdeaGroundingTypeEnum,
	contentIdeaGroundings,
	contentIdeaStatusEnum,
	contentIdeas,
	contentMemoryItems,
	contentMemorySourceTypeEnum,
	contentPerformanceFeedback,
	contentSeries,
	contentSeriesItemTypeEnum,
	contentSeriesItems,
	contentSeriesStatusEnum,
	contentSourceStrengthEnum,
	contentToneEnum,
	documentCategoryEnum,
	documentLocationEnum,
	documentProcessingStatusEnum,
	// Enums
	documentStatusEnum,
	// Tables
	documents,
	eventTypeEnum,
	modalityEnum,
	performanceFeedbackSourceEnum,
	performanceFeedbackTargetTypeEnum,
	proposalStatusEnum,
	proposals,
	publishSnapshotStatusEnum,
	publishSnapshots,
	publishingAuditEventTypeEnum,
	publishingAuditEvents,
	publishingJobEventTypeEnum,
	publishingJobEvents,
	publishingJobStatusEnum,
	publishingJobs,
	publishingPlatformAccounts,
	publishingPlatformConnectionStatusEnum,
	researchRadarDomainEnum,
	researchRadarItems,
	researchRadarMappingStatusEnum,
	researchRadarSourceEnum,
	researchRadarStatusEnum,
	researchRadarTaskStatusEnum,
	researchRadarTaskTypeEnum,
	researchRadarTasks,
	runStatusEnum,
	runs,
	sourceProfileClaimPolicyEnum,
	sourceProfileCompletenessEnum,
	sourceProfileOriginEnum,
	sourceProfileTrustEnum,
	sourceProfiles,
	topicAliasSourceEnum,
	topicAliases,
	topicCanonicalStatusEnum,
	topicMentionResolutionTypeEnum,
	topicMentions,
	topicPageClaimLinks,
	topicPageFreshnessStatusEnum,
	topicPageGenerationTriggerEnum,
	topicPageInsightLinks,
	topicPages,
	topicRelationTypeEnum,
	topicRelations,
	topics,
} from "../../../../packages/clients/src/postgres/schema.ts";

describe("PostgreSQL Schema", () => {
	describe("Document Status Enum", () => {
		test("should have all expected status values", () => {
			expect(documentStatusEnum.enumValues).toEqual([
				"queued",
				"proposing",
				"awaiting_approval",
				"committed",
				"skipped",
				"error",
			]);
		});

		test("should have correct enum name", () => {
			expect(documentStatusEnum.enumName).toBe("document_status");
		});
	});

	describe("Document Processing Status Enum", () => {
		test("should keep processing separate from curation", () => {
			expect(documentProcessingStatusEnum.enumValues).toEqual([
				"queued",
				"processing",
				"completed",
				"failed",
			]);
			expect(documentProcessingStatusEnum.enumName).toBe("document_processing_status");
		});
	});

	describe("Document Category Enum", () => {
		test("should have all expected category values", () => {
			expect(documentCategoryEnum.enumValues).toEqual([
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
		});
	});

	describe("Document Location Enum", () => {
		test("should have all expected location values", () => {
			expect(documentLocationEnum.enumValues).toEqual([
				"new",
				"later",
				"shortlist",
				"archive",
				"feed",
			]);
		});
	});

	describe("Modality Enum", () => {
		test("should have all expected modality values", () => {
			expect(modalityEnum.enumValues).toEqual(["text", "audio", "image", "video", "document"]);
		});

		test("should have correct enum name", () => {
			expect(modalityEnum.enumName).toBe("modality");
		});
	});

	describe("Source Profile Enums", () => {
		test("should have approved completeness values", () => {
			expect(sourceProfileCompletenessEnum.enumValues).toEqual([
				"complete",
				"partial",
				"transcript_only",
				"metadata_only",
				"missing_source",
				"unknown",
			]);
		});

		test("should have approved origin values", () => {
			expect(sourceProfileOriginEnum.enumValues).toEqual([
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
		});

		test("should have trust and claim policy values", () => {
			expect(sourceProfileTrustEnum.enumValues).toEqual([
				"high_intent",
				"standard",
				"limited",
				"unknown",
			]);
			expect(sourceProfileClaimPolicyEnum.enumValues).toEqual([
				"full_synthesis",
				"limited_synthesis",
				"metadata_only",
				"no_claims",
				"unknown",
			]);
		});
	});

	describe("Claim Review Events", () => {
		test("should expose audit event types", () => {
			expect(claimReviewEventTypeEnum.enumValues).toEqual(["trust_state_changed", "claims_merged"]);
		});

		test("should have audit fields for trust changes and merges", () => {
			expect(claimReviewEvents.claimId).toBeDefined();
			expect(claimReviewEvents.eventType).toBeDefined();
			expect(claimReviewEvents.actorId).toBeDefined();
			expect(claimReviewEvents.previousTrustState).toBeDefined();
			expect(claimReviewEvents.newTrustState).toBeDefined();
			expect(claimReviewEvents.mergedFromClaimId).toBeDefined();
			expect(claimReviewEvents.mergedIntoClaimId).toBeDefined();
			expect(claimReviewEvents.reason).toBeDefined();
		});
	});

	describe("Topic Pages", () => {
		test("should have first-class Topic records", () => {
			expect(topics.id).toBeDefined();
			expect(topics.title).toBeDefined();
			expect(topics.slug).toBeDefined();
			expect(topics.canonicalStatus).toBeDefined();
			expect(topics.highValueScore).toBeDefined();
			expect(topics.highValueSignals).toBeDefined();
			expect(topics.isHighValue).toBeDefined();
			expect(topics.freshnessStatus).toBeDefined();
			expect(topics.lastRefreshAt).toBeDefined();
			expect(topics.lastRefreshReason).toBeDefined();
			expect(topics.nextRefreshAfter).toBeDefined();
		});

		test("should expose Topic Registry canonicalization enums", () => {
			expect(topicCanonicalStatusEnum.enumValues).toEqual([
				"candidate",
				"canonical",
				"frozen",
				"merged",
			]);
			expect(topicRelationTypeEnum.enumValues).toEqual([
				"alias_of",
				"narrower_than",
				"broader_than",
				"related_to",
				"close_match",
				"contradicts",
			]);
			expect(topicAliasSourceEnum.enumValues).toEqual(["owner", "ai", "observed", "system"]);
			expect(topicMentionResolutionTypeEnum.enumValues).toEqual([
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
		});

		test("should store Topic Registry aliases, relations, and mentions", () => {
			expect(topicAliases.topicId).toBeDefined();
			expect(topicAliases.normalizedLabel).toBeDefined();
			expect(topicAliases.source).toBeDefined();
			expect(topicRelations.sourceTopicId).toBeDefined();
			expect(topicRelations.targetTopicId).toBeDefined();
			expect(topicRelations.relationType).toBeDefined();
			expect(topicMentions.documentId).toBeDefined();
			expect(topicMentions.rawLabel).toBeDefined();
			expect(topicMentions.resolvedTopicId).toBeDefined();
			expect(topicMentions.observedTopicId).toBeDefined();
			expect(topicMentions.resolutionType).toBeDefined();
		});

		test("should expose Topic Page freshness and generation trigger enums", () => {
			expect(topicPageFreshnessStatusEnum.enumValues).toEqual([
				"fresh",
				"stale",
				"refreshing",
				"failed",
			]);
			expect(topicPageGenerationTriggerEnum.enumValues).toEqual([
				"on_demand",
				"manual_refresh",
				"workflow_refresh",
			]);
		});

		test("should store versioned structured and rendered snapshots", () => {
			expect(topicPages.topicId).toBeDefined();
			expect(topicPages.version).toBeDefined();
			expect(topicPages.summary).toBeDefined();
			expect(topicPages.structuredContent).toBeDefined();
			expect(topicPages.renderedMarkdown).toBeDefined();
			expect(topicPages.sourceQualityStatus).toBeDefined();
			expect(topicPages.modelId).toBeDefined();
			expect(topicPages.promptVersion).toBeDefined();
			expect(topicPages.generationTrigger).toBeDefined();
			expect(topicPages.refreshReason).toBeDefined();
			expect(topicPages.previousPageId).toBeDefined();
			expect(topicPages.generationInputHash).toBeDefined();
			expect(topicPages.generatedAt).toBeDefined();
		});

		test("should preserve frozen Claim and insight source sets", () => {
			expect(topicPageClaimLinks.topicPageId).toBeDefined();
			expect(topicPageClaimLinks.claimId).toBeDefined();
			expect(topicPageInsightLinks.topicPageId).toBeDefined();
			expect(topicPageInsightLinks.insightId).toBeDefined();
		});
	});

	describe("Creator Engine", () => {
		test("should expose Content Idea policy enums", () => {
			expect(contentIdeaStatusEnum.enumValues).toEqual([
				"generated",
				"saved",
				"rejected",
				"merged",
				"archived",
			]);
			expect(contentIdeaFormatEnum.enumValues).toEqual([
				"linkedin_post",
				"x_post",
				"x_thread",
				"long_form_article_outline",
				"conference_talk_outline",
				"internal_training_outline",
				"presentation_narrative",
				"slide_by_slide_outline",
			]);
			expect(contentAudienceEnum.enumValues).toContain("technical_builder");
			expect(contentToneEnum.enumValues).toContain("case_study");
			expect(contentAngleTypeEnum.enumValues).toContain("trend_response");
			expect(contentSourceStrengthEnum.enumValues).toEqual(["weak", "moderate", "strong"]);
			expect(contentIdeaGroundingTypeEnum.enumValues).toEqual([
				"topic",
				"topic_page",
				"claim",
				"evidence",
				"example",
				"open_question",
				"tension",
			]);
			expect(contentIdeaEventTypeEnum.enumValues).toEqual([
				"saved",
				"rejected",
				"merged",
				"regenerated",
				"annotated",
			]);
			expect(contentDraftStatusEnum.enumValues).toEqual([
				"draft",
				"needs_review",
				"ready_for_review",
				"approved",
				"archived",
			]);
			expect(contentDraftVersionSourceEnum.enumValues).toEqual([
				"generated",
				"edited",
				"regenerated",
			]);
			expect(contentDraftPlatformEnum.enumValues).toEqual(["linkedin", "x", "internal"]);
			expect(contentDraftGroundingTypeEnum.enumValues).toEqual([
				"topic",
				"topic_page",
				"content_idea",
				"claim",
				"evidence",
				"example",
				"open_question",
				"tension",
			]);
			expect(contentSeriesStatusEnum.enumValues).toEqual([
				"planned",
				"active",
				"paused",
				"completed",
				"archived",
			]);
			expect(contentSeriesItemTypeEnum.enumValues).toEqual(["content_idea", "content_draft"]);
			expect(contentCalendarStatusEnum.enumValues).toEqual([
				"idea",
				"selected",
				"drafting",
				"ready_for_review",
				"approved",
				"scheduled",
				"published",
				"archived",
			]);
			expect(contentCalendarApprovalStateEnum.enumValues).toEqual([
				"not_reviewed",
				"needs_review",
				"internally_approved",
				"publishing_approval_required",
				"publishing_approved",
				"blocked",
			]);
			expect(publishSnapshotStatusEnum.enumValues).toEqual(["approved", "cancelled"]);
			expect(publishingAuditEventTypeEnum.enumValues).toEqual([
				"snapshot_created",
				"approval_granted",
				"approval_cancelled",
			]);
			expect(publishingJobStatusEnum.enumValues).toEqual([
				"scheduled",
				"posting",
				"retrying",
				"posted",
				"failed",
				"cancelled",
			]);
			expect(publishingJobEventTypeEnum.enumValues).toEqual([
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
			expect(publishingPlatformConnectionStatusEnum.enumValues).toEqual([
				"connected",
				"missing_credentials",
				"disabled",
				"auth_failed",
			]);
			expect(contentMemorySourceTypeEnum.enumValues).toEqual([
				"content_idea",
				"content_draft",
				"published_artifact",
			]);
			expect(performanceFeedbackSourceEnum.enumValues).toEqual([
				"manual",
				"csv_import",
				"platform_import",
			]);
			expect(performanceFeedbackTargetTypeEnum.enumValues).toEqual([
				"publish_snapshot",
				"content_idea",
				"content_draft",
				"angle",
				"topic",
				"claim",
				"content_series",
			]);
			expect(researchRadarSourceEnum.enumValues).toEqual([
				"manual",
				"csv_import",
				"feed_import",
				"ai_research",
			]);
			expect(researchRadarStatusEnum.enumValues).toEqual(["new", "saved", "dismissed"]);
			expect(researchRadarDomainEnum.enumValues).toEqual([
				"ai",
				"software_development",
				"it",
				"cybersecurity",
				"digital_transformation",
				"other_technology",
			]);
			expect(researchRadarMappingStatusEnum.enumValues).toEqual([
				"unmapped",
				"weak",
				"mapped",
				"strong",
			]);
			expect(researchRadarTaskTypeEnum.enumValues).toEqual(["learning", "research"]);
			expect(researchRadarTaskStatusEnum.enumValues).toEqual(["open", "completed", "dismissed"]);
		});

		test("should store ranked Content Ideas and grounding links", () => {
			expect(contentIdeas.title).toBeDefined();
			expect(contentIdeas.status).toBeDefined();
			expect(contentIdeas.targetFormat).toBeDefined();
			expect(contentIdeas.audience).toBeDefined();
			expect(contentIdeas.tone).toBeDefined();
			expect(contentIdeas.angleType).toBeDefined();
			expect(contentIdeas.sourceStrengthBucket).toBeDefined();
			expect(contentIdeas.novelty).toBeDefined();
			expect(contentIdeas.rankScore).toBeDefined();
			expect(contentIdeas.reviewRequired).toBeDefined();
			expect(contentIdeas.annotation).toBeDefined();
			expect(contentIdeas.mergedIntoIdeaId).toBeDefined();
			expect(contentIdeas.savedAt).toBeDefined();
			expect(contentIdeaGroundings.contentIdeaId).toBeDefined();
			expect(contentIdeaGroundings.groundingType).toBeDefined();
			expect(contentIdeaGroundings.groundingId).toBeDefined();
			expect(contentIdeaEvents.contentIdeaId).toBeDefined();
			expect(contentIdeaEvents.eventType).toBeDefined();
			expect(contentIdeaEvents.previousStatus).toBeDefined();
			expect(contentIdeaEvents.newStatus).toBeDefined();
			expect(contentIdeaEvents.targetIdeaId).toBeDefined();
			expect(contentSeries.title).toBeDefined();
			expect(contentSeries.thesis).toBeDefined();
			expect(contentSeries.arc).toBeDefined();
			expect(contentSeries.platformMix).toBeDefined();
			expect(contentSeriesItems.contentSeriesId).toBeDefined();
			expect(contentSeriesItems.itemType).toBeDefined();
			expect(contentSeriesItems.position).toBeDefined();
			expect(contentCalendarItems.itemType).toBeDefined();
			expect(contentCalendarItems.itemId).toBeDefined();
			expect(contentCalendarItems.status).toBeDefined();
			expect(contentCalendarItems.targetPlatform).toBeDefined();
			expect(contentCalendarItems.plannedDate).toBeDefined();
			expect(contentCalendarItems.contentSeriesId).toBeDefined();
			expect(contentCalendarItems.approvalState).toBeDefined();
			expect(publishingPlatformAccounts.platform).toBeDefined();
			expect(publishingPlatformAccounts.accountKey).toBeDefined();
			expect(publishingPlatformAccounts.displayName).toBeDefined();
			expect(publishingPlatformAccounts.connectionStatus).toBeDefined();
			expect(publishingPlatformAccounts.canPost).toBeDefined();
			expect(publishingPlatformAccounts.credentialSource).toBeDefined();
			expect(publishingPlatformAccounts.missingCredentialKeys).toBeDefined();
			expect(publishingPlatformAccounts.capabilities).toBeDefined();
			expect(publishingPlatformAccounts.lastCheckedAt).toBeDefined();
			expect(publishingPlatformAccounts.lastErrorKind).toBeDefined();
			expect(publishSnapshots.contentDraftId).toBeDefined();
			expect(publishSnapshots.contentDraftVersionId).toBeDefined();
			expect(publishSnapshots.contentIdeaId).toBeDefined();
			expect(publishSnapshots.sourceDraftVersion).toBeDefined();
			expect(publishSnapshots.finalText).toBeDefined();
			expect(publishSnapshots.mediaRefs).toBeDefined();
			expect(publishSnapshots.targetPlatform).toBeDefined();
			expect(publishSnapshots.status).toBeDefined();
			expect(publishSnapshots.approvedBy).toBeDefined();
			expect(publishSnapshots.cancelledAt).toBeDefined();
			expect(publishingAuditEvents.publishSnapshotId).toBeDefined();
			expect(publishingAuditEvents.eventType).toBeDefined();
			expect(publishingAuditEvents.previousStatus).toBeDefined();
			expect(publishingAuditEvents.newStatus).toBeDefined();
			expect(publishingJobs.publishSnapshotId).toBeDefined();
			expect(publishingJobs.status).toBeDefined();
			expect(publishingJobs.scheduledFor).toBeDefined();
			expect(publishingJobs.nextAttemptAt).toBeDefined();
			expect(publishingJobs.idempotencyKey).toBeDefined();
			expect(publishingJobs.platformPostId).toBeDefined();
			expect(publishingJobs.platformUrl).toBeDefined();
			expect(publishingJobs.lastErrorKind).toBeDefined();
			expect(publishingJobEvents.publishingJobId).toBeDefined();
			expect(publishingJobEvents.eventType).toBeDefined();
			expect(publishingJobEvents.errorKind).toBeDefined();
			expect(publishingJobEvents.errorMessage).toBeDefined();
			expect(contentPerformanceFeedback.publishSnapshotId).toBeDefined();
			expect(contentMemoryItems.sourceType).toBeDefined();
			expect(contentMemoryItems.sourceId).toBeDefined();
			expect(contentMemoryItems.topicIds).toBeDefined();
			expect(contentMemoryItems.claimIds).toBeDefined();
			expect(contentMemoryItems.evidenceIds).toBeDefined();
			expect(contentPerformanceFeedback.targetType).toBeDefined();
			expect(contentPerformanceFeedback.targetId).toBeDefined();
			expect(contentPerformanceFeedback.contentIdeaId).toBeDefined();
			expect(contentPerformanceFeedback.contentDraftId).toBeDefined();
			expect(contentPerformanceFeedback.contentSeriesId).toBeDefined();
			expect(contentPerformanceFeedback.topicIds).toBeDefined();
			expect(contentPerformanceFeedback.claimIds).toBeDefined();
			expect(contentPerformanceFeedback.evidenceIds).toBeDefined();
			expect(contentPerformanceFeedback.angleType).toBeDefined();
			expect(contentPerformanceFeedback.platform).toBeDefined();
			expect(contentPerformanceFeedback.format).toBeDefined();
			expect(contentPerformanceFeedback.outcomeScore).toBeDefined();
			expect(contentPerformanceFeedback.qualitativeNote).toBeDefined();
			expect(researchRadarItems.source).toBeDefined();
			expect(researchRadarItems.status).toBeDefined();
			expect(researchRadarItems.domain).toBeDefined();
			expect(researchRadarItems.title).toBeDefined();
			expect(researchRadarItems.summary).toBeDefined();
			expect(researchRadarItems.topicIds).toBeDefined();
			expect(researchRadarItems.claimIds).toBeDefined();
			expect(researchRadarItems.evidenceIds).toBeDefined();
			expect(researchRadarItems.openQuestionIds).toBeDefined();
			expect(researchRadarItems.mappingStatus).toBeDefined();
			expect(researchRadarItems.mappingConfidence).toBeDefined();
			expect(researchRadarItems.contentPlanningEligible).toBeDefined();
			expect(researchRadarItems.groundingSummary).toBeDefined();
			expect(researchRadarTasks.researchRadarItemId).toBeDefined();
			expect(researchRadarTasks.taskType).toBeDefined();
			expect(researchRadarTasks.status).toBeDefined();
			expect(researchRadarTasks.topicId).toBeDefined();
			expect(researchRadarTasks.gapQueueItemId).toBeDefined();
		});

		test("should store Content Drafts and grounding links", () => {
			expect(contentDrafts.contentIdeaId).toBeDefined();
			expect(contentDrafts.title).toBeDefined();
			expect(contentDrafts.body).toBeDefined();
			expect(contentDrafts.status).toBeDefined();
			expect(contentDrafts.targetFormat).toBeDefined();
			expect(contentDrafts.targetPlatform).toBeDefined();
			expect(contentDrafts.audience).toBeDefined();
			expect(contentDrafts.tone).toBeDefined();
			expect(contentDrafts.angleType).toBeDefined();
			expect(contentDrafts.angleSummary).toBeDefined();
			expect(contentDrafts.sourceBackedClaims).toBeDefined();
			expect(contentDrafts.speculativeCommentary).toBeDefined();
			expect(contentDrafts.reviewRequired).toBeDefined();
			expect(contentDrafts.warnings).toBeDefined();
			expect(contentDraftGroundings.contentDraftId).toBeDefined();
			expect(contentDraftGroundings.groundingType).toBeDefined();
			expect(contentDraftGroundings.groundingId).toBeDefined();
			expect(contentDraftVersions.contentDraftId).toBeDefined();
			expect(contentDraftVersions.version).toBeDefined();
			expect(contentDraftVersions.source).toBeDefined();
			expect(contentDraftVersions.body).toBeDefined();
		});
	});

	describe("Proposal Status Enum", () => {
		test("should have all expected status values", () => {
			expect(proposalStatusEnum.enumValues).toEqual(["pending", "approved", "rejected", "edited"]);
		});
	});

	describe("Run Status Enum", () => {
		test("should have all expected status values", () => {
			expect(runStatusEnum.enumValues).toEqual([
				"pending",
				"running",
				"completed",
				"failed",
				"cancelled",
			]);
		});
	});

	describe("Event Type Enum", () => {
		test("should have all expected event types", () => {
			expect(eventTypeEnum.enumValues).toEqual([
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
		});
	});

	describe("Documents Table", () => {
		test("should have id as primary key", () => {
			expect(documents.id.name).toBe("id");
			expect(documents.id.primary).toBe(true);
		});

		test("should have required fields", () => {
			expect(documents.title).toBeDefined();
			expect(documents.category).toBeDefined();
			expect(documents.location).toBeDefined();
			expect(documents.status).toBeDefined();
			expect(documents.modality).toBeDefined();
		});

		test("should have modality metadata field", () => {
			expect(documents.modalityMetadata).toBeDefined();
		});

		test("should have timestamp fields", () => {
			expect(documents.createdAt).toBeDefined();
			expect(documents.updatedAt).toBeDefined();
		});
	});

	describe("Source Profiles Table", () => {
		test("should have document reference and policy fields", () => {
			expect(sourceProfiles.documentId).toBeDefined();
			expect(sourceProfiles.origin).toBeDefined();
			expect(sourceProfiles.completeness).toBeDefined();
			expect(sourceProfiles.claimPolicy).toBeDefined();
			expect(sourceProfiles.processingPolicy).toBeDefined();
		});

		test("migration should backfill existing documents", async () => {
			const migration = await Bun.file("infra/migrations/0004_swift_quasar.sql").text();

			expect(migration).toContain('INSERT INTO "source_profiles"');
			expect(migration).toContain("readwise_book_%");
			expect(migration).toContain("copyrighted_full_book_text");
			expect(migration).toContain("fetch_reader_html");
		});
	});

	describe("Proposals Table", () => {
		test("should have uuid primary key", () => {
			expect(proposals.id.name).toBe("id");
		});

		test("should have document reference", () => {
			expect(proposals.documentId).toBeDefined();
		});

		test("should have model tracking fields", () => {
			expect(proposals.modelId).toBeDefined();
			expect(proposals.promptVersion).toBeDefined();
		});
	});

	describe("Approvals Table", () => {
		test("should have uuid primary key", () => {
			expect(approvals.id.name).toBe("id");
		});

		test("should have foreign key references", () => {
			expect(approvals.proposalId).toBeDefined();
			expect(approvals.documentId).toBeDefined();
		});

		test("should have text validation fields", () => {
			expect(approvals.originalText).toBeDefined();
			expect(approvals.editedText).toBeDefined();
			expect(approvals.charStart).toBeDefined();
			expect(approvals.charEnd).toBeDefined();
			expect(approvals.textHash).toBeDefined();
		});
	});

	describe("Runs Table", () => {
		test("should have workflow identification", () => {
			expect(runs.workflowName).toBeDefined();
			expect(runs.workflowVersion).toBeDefined();
		});

		test("should have execution metrics", () => {
			expect(runs.durationMs).toBeDefined();
			expect(runs.stepsCompleted).toBeDefined();
			expect(runs.totalSteps).toBeDefined();
		});

		test("should have error tracking fields", () => {
			expect(runs.errorMessage).toBeDefined();
			expect(runs.errorStack).toBeDefined();
		});
	});

	describe("Events Table", () => {
		test("should have event type and version", () => {
			expect(events.type).toBeDefined();
			expect(events.version).toBeDefined();
		});

		test("should have correlation tracking", () => {
			expect(events.correlationId).toBeDefined();
		});

		test("should have payload field", () => {
			expect(events.payload).toBeDefined();
		});
	});

	describe("AI Usage Table", () => {
		test("should have provider and model fields", () => {
			expect(aiUsage.provider).toBeDefined();
			expect(aiUsage.modelId).toBeDefined();
		});

		test("should have token tracking", () => {
			expect(aiUsage.inputTokens).toBeDefined();
			expect(aiUsage.outputTokens).toBeDefined();
			expect(aiUsage.totalTokens).toBeDefined();
		});

		test("should have cost tracking", () => {
			expect(aiUsage.inputCostUsd).toBeDefined();
			expect(aiUsage.outputCostUsd).toBeDefined();
			expect(aiUsage.totalCostUsd).toBeDefined();
		});

		test("should have performance metrics", () => {
			expect(aiUsage.latencyMs).toBeDefined();
			expect(aiUsage.cached).toBeDefined();
		});
	});
});
