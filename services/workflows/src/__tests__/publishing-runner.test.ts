import { describe, expect, mock, test } from "bun:test";
import type {
	ContentCalendarItem,
	ContentDraftWithGrounding,
	ContentMemoryItem,
	ContentPerformanceFeedback,
	NewContentCalendarItem,
	NewContentMemoryItem,
	NewContentPerformanceFeedback,
	NewPublishingPlatformAccount,
	PublishSnapshot,
	PublishingJob,
	PublishingJobEvent,
	PublishingJobUpdate,
	PublishingPlatformAccount,
} from "@my-second-brain/app/ports/repositories";
import {
	ContentDraftPlatform,
	LINKEDIN_PUBLISHING_CAPABILITIES,
	PublishSnapshotStatus,
	PublishingJobStatus,
	PublishingPlatformConnectionStatus,
	buildPublishSnapshotPlatformPreview,
} from "@my-second-brain/domain";
import { ok } from "@my-second-brain/shared";
import type { WorkflowDeps } from "../deps.ts";
import { importPublishingMetricsWithDeps } from "../inngest/functions/publishing-metrics-runner.ts";
import { executeDuePublishingJobsWithDeps } from "../inngest/functions/publishing-runner.ts";

const now = new Date("2026-06-23T00:00:00Z");
const contentDraftId = "950e8400-e29b-41d4-a716-446655440001";
const contentDraftVersionId = "950e8400-e29b-41d4-a716-446655440002";
const contentIdeaId = "850e8400-e29b-41d4-a716-446655440001";
const publishSnapshotId = "c50e8400-e29b-41d4-a716-446655440001";
const publishingJobId = "f50e8400-e29b-41d4-a716-446655440001";

describe("publishing auto-post runner", () => {
	test("executes due publishing jobs through the app-layer use case", async () => {
		const snapshot = makePublishSnapshot();
		let job = makePublishingJob();
		const adapter = makePublishingAdapter(snapshot);
		const deps = makeWorkflowDeps(
			{
				findPublishingJobs: mock(async () =>
					ok({
						items:
							job.status === PublishingJobStatus.Scheduled && job.nextAttemptAt <= now ? [job] : [],
						total: job.status === PublishingJobStatus.Scheduled ? 1 : 0,
						limit: 10,
						offset: 0,
						hasMore: false,
					}),
				),
				updatePublishingJob: mock(async (id: string, data: PublishingJobUpdate) => {
					if (id !== job.id) return ok(null);
					job = {
						...job,
						...data,
						metadata: {
							...job.metadata,
							...(data.metadata ?? {}),
						},
						updatedAt: now,
					};
					return ok({ job, events: [] as readonly PublishingJobEvent[] });
				}),
				claimPublishingJob: mock(async (id, data, _events, conditions) => {
					if (
						id !== job.id ||
						!conditions.statuses.includes(job.status) ||
						job.nextAttemptAt > conditions.dueBefore
					) {
						return ok(null);
					}
					job = {
						...job,
						...data,
						metadata: {
							...job.metadata,
							...(data.metadata ?? {}),
						},
						updatedAt: now,
					};
					return ok({ job, events: [] as readonly PublishingJobEvent[] });
				}),
				findPublishSnapshotById: mock(async (id: string) =>
					ok(id === snapshot.id ? snapshot : null),
				),
				findDraftById: mock(async (id: string) => ok(id === contentDraftId ? makeDraft() : null)),
				upsertPublishingPlatformAccount: mock(async (input: NewPublishingPlatformAccount) =>
					ok(makePublishingPlatformAccount(input)),
				),
				upsertContentCalendarItem: mock(async (input: NewContentCalendarItem) =>
					ok(makeCalendarItem(input)),
				),
			},
			adapter,
		);

		const result = await executeDuePublishingJobsWithDeps(
			{ now: now.toISOString(), limit: 10 },
			deps,
		);

		expect(result.scanned).toBe(1);
		expect(result.posted).toBe(1);
		expect(result.results[0]?.job.status).toBe("posted");
		expect(result.results[0]?.job.platformPostId).toBe("external-post-1");
		expect(adapter.publishSnapshot).toHaveBeenCalledWith(
			snapshot,
			expect.objectContaining({ accountKey: "owner-linkedin" }),
			"publish:snapshot-1:job-1",
		);
	});

	test("imports posted job metrics through the app-layer use case", async () => {
		const snapshot = makePublishSnapshot();
		let job: PublishingJob = {
			...makePublishingJob(),
			status: PublishingJobStatus.Posted,
			postedAt: now,
			platformPostId: "urn:li:ugcPost:123",
			platformUrl: "https://linkedin.example/posts/123",
		};
		const feedbackItems: ContentPerformanceFeedback[] = [];
		const memoryItems: ContentMemoryItem[] = [];
		const adapter = makePublishingAdapter(snapshot);
		const deps = makeWorkflowDeps(
			{
				findPublishingJobs: mock(async () =>
					ok({
						items: [job],
						total: 1,
						limit: 10,
						offset: 0,
						hasMore: false,
					}),
				),
				updatePublishingJob: mock(async (id: string, data: PublishingJobUpdate) => {
					if (id !== job.id) return ok(null);
					job = {
						...job,
						...data,
						metadata: {
							...job.metadata,
							...(data.metadata ?? {}),
						},
						updatedAt: now,
					};
					return ok({ job, events: [] as readonly PublishingJobEvent[] });
				}),
				findPublishSnapshotById: mock(async (id: string) =>
					ok(id === snapshot.id ? snapshot : null),
				),
				findDraftById: mock(async (id: string) => ok(id === contentDraftId ? makeDraft() : null)),
				upsertPublishingPlatformAccount: mock(async (input: NewPublishingPlatformAccount) =>
					ok(makePublishingPlatformAccount(input)),
				),
				findContentSeries: mock(async () =>
					ok({ items: [], total: 0, limit: 200, offset: 0, hasMore: false }),
				),
				createPerformanceFeedback: mock(async (input: NewContentPerformanceFeedback) => {
					const item = makePerformanceFeedback(input, feedbackItems.length + 1);
					feedbackItems.push(item);
					return ok(item);
				}),
				upsertContentMemoryItem: mock(async (input: NewContentMemoryItem) => {
					const item = makeMemoryItem(input, memoryItems.length + 1);
					memoryItems.push(item);
					return ok(item);
				}),
			},
			adapter,
		);

		const result = await importPublishingMetricsWithDeps(
			{ now: now.toISOString(), limit: 10 },
			deps,
		);

		expect(result.scanned).toBe(1);
		expect(result.imported).toBe(1);
		expect(result.results[0]?.feedback?.targetType).toBe("publish_snapshot");
		expect(result.results[0]?.feedback?.publishSnapshotId).toBe(snapshot.id);
		expect(result.results[0]?.feedback?.impressions).toBe(1200);
		expect(job.metadata["metricsImport"]).toEqual(
			expect.objectContaining({
				status: "imported",
				feedbackId: "feedback-1",
			}),
		);
		expect(memoryItems[0]?.metadata["performanceFeedback"]).toEqual(
			expect.objectContaining({
				lastFeedbackId: "feedback-1",
				source: "platform_import",
			}),
		);
		expect(adapter.fetchPostMetrics).toHaveBeenCalledWith(
			snapshot,
			expect.objectContaining({ accountKey: "owner-linkedin" }),
			{
				externalPostId: "urn:li:ugcPost:123",
				platformUrl: "https://linkedin.example/posts/123",
			},
		);
	});
});

function makeWorkflowDeps(
	creatorRepoMethods: Partial<WorkflowDeps["creatorRepo"]>,
	adapter: NonNullable<WorkflowDeps["publishingPlatformAdapters"]["linkedin"]>,
): WorkflowDeps {
	return {
		documentRepo: {} as WorkflowDeps["documentRepo"],
		sourceProfileRepo: {} as WorkflowDeps["sourceProfileRepo"],
		gapQueueRepo: {} as WorkflowDeps["gapQueueRepo"],
		proposalRepo: {} as WorkflowDeps["proposalRepo"],
		approvalRepo: {} as WorkflowDeps["approvalRepo"],
		eventRepo: {} as WorkflowDeps["eventRepo"],
		decisionRecordRepo: {} as WorkflowDeps["decisionRecordRepo"],
		runRepo: {} as WorkflowDeps["runRepo"],
		embeddingCacheRepo: {} as WorkflowDeps["embeddingCacheRepo"],
		synthesisRepo: {} as WorkflowDeps["synthesisRepo"],
		aiUsageRepo: {} as WorkflowDeps["aiUsageRepo"],
		aiModelSettingsRepo: {} as WorkflowDeps["aiModelSettingsRepo"],
		creatorRepo: creatorRepoMethods as WorkflowDeps["creatorRepo"],
		researchRadarAutomationRepo: {} as WorkflowDeps["researchRadarAutomationRepo"],
		readerClient: {} as WorkflowDeps["readerClient"],
		llmClient: {} as WorkflowDeps["llmClient"],
		radarResearchClient: {} as WorkflowDeps["radarResearchClient"],
		readwiseClient: {} as WorkflowDeps["readwiseClient"],
		vectorStore: {} as WorkflowDeps["vectorStore"],
		graphStore: {} as WorkflowDeps["graphStore"],
		embeddingClient: {} as WorkflowDeps["embeddingClient"],
		rerankClient: {} as WorkflowDeps["rerankClient"],
		publishingPlatformAdapters: {
			linkedin: adapter,
		},
	};
}

function makePublishingJob(): PublishingJob {
	return {
		id: publishingJobId,
		publishSnapshotId,
		contentDraftId,
		targetPlatform: ContentDraftPlatform.LinkedIn,
		status: PublishingJobStatus.Scheduled,
		scheduledFor: now,
		nextAttemptAt: now,
		claimedAt: null,
		postedAt: null,
		cancelledAt: null,
		cancelledBy: null,
		cancellationReason: null,
		attemptCount: 0,
		maxAttempts: 3,
		idempotencyKey: "publish:snapshot-1:job-1",
		platformPostId: null,
		platformUrl: null,
		lastErrorKind: null,
		lastErrorMessage: null,
		metadata: {},
		createdAt: now,
		updatedAt: now,
	};
}

function makePublishSnapshot(): PublishSnapshot {
	return {
		id: publishSnapshotId,
		contentDraftId,
		contentDraftVersionId,
		contentIdeaId,
		sourceDraftVersion: 2,
		finalTitle: "Scheduled post",
		finalText: "A source-backed scheduled LinkedIn post.",
		mediaRefs: [],
		targetPlatform: ContentDraftPlatform.LinkedIn,
		status: PublishSnapshotStatus.Approved,
		approvedBy: "owner-1",
		approvedAt: now,
		cancelledBy: null,
		cancelledAt: null,
		cancellationReason: null,
		approvalNote: "Approved.",
		sourceDraftUpdatedAt: now,
		metadata: {},
		createdAt: now,
		updatedAt: now,
	};
}

function makeDraft(): ContentDraftWithGrounding {
	return {
		draft: {
			id: contentDraftId,
			contentIdeaId,
			title: "Scheduled post",
			body: "A source-backed scheduled LinkedIn post.",
			status: "approved",
			targetFormat: "linkedin_post",
			targetPlatform: ContentDraftPlatform.LinkedIn,
			audience: "technical_builder",
			tone: "teaching",
			angleType: "teach",
			angleSummary: "Explain scheduled publishing with source backing.",
			targetLength: "medium",
			groundingSummary: "Grounded in a source-backed claim.",
			reviewRequired: false,
			reviewReason: null,
			sourceBackedClaims: ["A source-backed claim."],
			speculativeCommentary: [],
			warnings: [],
			modelId: "test-model",
			promptVersion: "test-prompt",
			generationBatchId: "batch-1",
			metadata: {},
			createdAt: now,
			updatedAt: now,
		},
		groundings: [],
	};
}

function makePublishingAdapter(snapshot: PublishSnapshot) {
	return {
		platform: ContentDraftPlatform.LinkedIn,
		getCapabilities: () => LINKEDIN_PUBLISHING_CAPABILITIES,
		getConnectionStatus: mock(async () =>
			ok({
				platform: ContentDraftPlatform.LinkedIn,
				accountKey: "owner-linkedin",
				displayName: "Owner LinkedIn",
				externalAccountId: "urn:li:person:test-owner",
				connectionStatus: PublishingPlatformConnectionStatus.connected,
				canPost: true,
				credentialSource: "deployment_secret" as const,
				missingCredentialKeys: [],
				capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
				lastCheckedAt: now,
				lastErrorKind: null,
				lastErrorMessage: null,
				metadata: {},
			}),
		),
		validateSnapshot: mock(async () =>
			ok({
				valid: true,
				textLength: snapshot.finalText.length,
				remainingCharacters:
					LINKEDIN_PUBLISHING_CAPABILITIES.maxTextLength - snapshot.finalText.length,
				media: [],
				issues: [],
				capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
			}),
		),
		previewSnapshot: mock(async () =>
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
		publishSnapshot: mock(async () =>
			ok({
				externalPostId: "external-post-1",
				platformUrl: "https://linkedin.example/posts/external-post-1",
				postedAt: now,
				responseMetadata: { source: "workflow-test" },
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
				rawMetrics: { source: "workflow-test" },
			}),
		),
	};
}

function makePublishingPlatformAccount(
	input: NewPublishingPlatformAccount,
): PublishingPlatformAccount {
	return {
		id: "e50e8400-e29b-41d4-a716-446655440001",
		platform: input.platform,
		accountKey: input.accountKey,
		displayName: input.displayName,
		externalAccountId: input.externalAccountId ?? null,
		connectionStatus: input.connectionStatus,
		canPost: input.canPost,
		credentialSource: input.credentialSource ?? "deployment_secret",
		missingCredentialKeys: input.missingCredentialKeys ?? [],
		capabilities: input.capabilities ?? {},
		lastCheckedAt: input.lastCheckedAt ?? now,
		lastErrorKind: input.lastErrorKind ?? null,
		lastErrorMessage: input.lastErrorMessage ?? null,
		metadata: input.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function makeCalendarItem(input: NewContentCalendarItem): ContentCalendarItem {
	return {
		id: "450e8400-e29b-41d4-a716-446655440001",
		itemType: input.itemType,
		itemId: input.itemId,
		status: input.status ?? "scheduled",
		targetPlatform: input.targetPlatform,
		plannedDate: input.plannedDate,
		contentSeriesId: input.contentSeriesId ?? null,
		angleType: input.angleType,
		approvalState: input.approvalState ?? "publishing_approved",
		note: input.note ?? null,
		metadata: input.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function makePerformanceFeedback(
	input: NewContentPerformanceFeedback,
	index: number,
): ContentPerformanceFeedback {
	return {
		id: `feedback-${index}`,
		source: input.source ?? "manual",
		targetType: input.targetType,
		targetId: input.targetId,
		publishSnapshotId: input.publishSnapshotId ?? null,
		contentIdeaId: input.contentIdeaId ?? null,
		contentDraftId: input.contentDraftId ?? null,
		contentSeriesId: input.contentSeriesId ?? null,
		topicIds: input.topicIds ?? [],
		claimIds: input.claimIds ?? [],
		evidenceIds: input.evidenceIds ?? [],
		angleType: input.angleType ?? null,
		platform: input.platform ?? null,
		format: input.format ?? null,
		impressions: input.impressions ?? null,
		engagements: input.engagements ?? null,
		saves: input.saves ?? null,
		comments: input.comments ?? null,
		replies: input.replies ?? null,
		clicks: input.clicks ?? null,
		platformUrl: input.platformUrl ?? null,
		qualitativeNote: input.qualitativeNote ?? null,
		outcomeScore: input.outcomeScore ?? 0.5,
		metadata: input.metadata ?? {},
		occurredAt: input.occurredAt ?? now,
		importedAt: input.importedAt ?? (input.source === "manual" ? null : now),
		createdAt: now,
		updatedAt: now,
	};
}

function makeMemoryItem(input: NewContentMemoryItem, index: number): ContentMemoryItem {
	return {
		id: `memory-${index}`,
		sourceType: input.sourceType,
		sourceId: input.sourceId,
		title: input.title,
		summary: input.summary,
		targetFormat: input.targetFormat ?? null,
		audience: input.audience ?? null,
		angleType: input.angleType ?? null,
		topicIds: input.topicIds ?? [],
		claimIds: input.claimIds ?? [],
		evidenceIds: input.evidenceIds ?? [],
		status: input.status ?? "active",
		metadata: input.metadata ?? {},
		lastUsedAt: input.lastUsedAt ?? null,
		createdAt: now,
		updatedAt: now,
	};
}
