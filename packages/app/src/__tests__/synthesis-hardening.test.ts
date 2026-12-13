import { describe, expect, mock, test } from "bun:test";
import { createEvalRepository, runSynthesisEvaluationSuite } from "@my-second-brain/app/evaluation";
import { isOk, ok } from "@my-second-brain/shared";
import type {
	AiUsageStats,
	Claim,
	Document,
	EvidenceRecord,
	GapQueueItem,
	IAiUsageRepository,
	IDocumentRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
	SourceProfile,
	Topic,
	TopicPage,
	TopicPageListItem,
	TopicPageWithContent,
} from "../ports/repositories.ts";
import {
	explainTopicPageProvenance,
	getSynthesisHardeningDashboard,
	runSynthesisRebuild,
} from "../use-cases/synthesis-hardening.ts";

const now = new Date("2026-06-22T00:00:00Z");

const sourceProfile: SourceProfile = {
	id: "550e8400-e29b-41d4-a716-446655440000",
	documentId: "doc-1",
	origin: "reader",
	completeness: "partial",
	trust: "standard",
	claimPolicy: "limited_synthesis",
	availableMaterial: ["metadata"],
	missingMaterial: ["text_content"],
	highIntentSignal: true,
	privateSensitive: false,
	processingPolicy: {
		canUseForSynthesis: true,
		canUseForCreator: true,
		canUseForPublishing: false,
		autoRunnableGapTypes: ["fetch_reader_html"],
		manualGapReasons: [],
	},
	createdAt: now,
	updatedAt: now,
};

const duplicateSourceProfile: SourceProfile = {
	...sourceProfile,
	id: "550e8400-e29b-41d4-a716-446655440001",
	documentId: "doc-2",
};

const document: Document = {
	id: "doc-1",
	url: "https://example.com/source",
	title: "Source Profiles",
	author: null,
	source: null,
	category: "article",
	location: "new",
	modality: "text",
	modalityMetadata: null,
	tags: {},
	siteName: null,
	wordCount: 120,
	status: "queued",
	summary: null,
	content: "Source Profiles control synthesis eligibility.",
	htmlContent: null,
	imageUrl: null,
	readingProgress: 0,
	lastError: null,
	savedAt: now,
	publishedAt: null,
	firstOpenedAt: null,
	lastOpenedAt: null,
	processedAt: null,
	createdAt: now,
	updatedAt: now,
};

const duplicateDocument: Document = {
	...document,
	id: "doc-2",
	url: "https://example.com/source/",
};

const claim: Claim = {
	id: "650e8400-e29b-41d4-a716-446655440000",
	sourceProfileId: sourceProfile.id,
	documentId: document.id,
	statement: "Source Profiles control synthesis eligibility.",
	trustState: "supported",
	confidence: 0.9,
	sourceCoverage: {
		sourceProfileId: sourceProfile.id,
		completeness: sourceProfile.completeness,
		claimPolicy: sourceProfile.claimPolicy,
		trust: sourceProfile.trust,
		availableMaterial: sourceProfile.availableMaterial,
		missingMaterial: sourceProfile.missingMaterial,
		evidenceCount: 1,
		weakened: true,
	},
	modelId: "test-model",
	promptVersion: "claim-extraction-v1",
	metadata: {},
	createdAt: now,
	updatedAt: now,
};

const duplicateClaim: Claim = {
	...claim,
	id: "650e8400-e29b-41d4-a716-446655440001",
	confidence: 0.7,
	trustState: "draft",
};

const evidence: EvidenceRecord = {
	id: "750e8400-e29b-41d4-a716-446655440000",
	sourceProfileId: sourceProfile.id,
	documentId: document.id,
	modality: "text",
	excerpt: "Source Profiles control synthesis eligibility.",
	location: {
		kind: "text_offset",
		charStart: 0,
		charEnd: 46,
	},
	extractionMethod: "ai_extracted",
	confidence: 0.95,
	modelId: "test-model",
	promptVersion: "claim-extraction-v1",
	metadata: {},
	createdAt: now,
};

const topic: Topic = {
	id: "150e8400-e29b-41d4-a716-446655440000",
	title: "Source Profiles",
	slug: "source-profiles",
	description: null,
	strategicPinned: true,
	userInterestScore: 0.7,
	creatorRelevanceScore: 0.7,
	highValueScore: 0.8,
	highValueSignals: {
		sourceDensity: 0.3,
		userInterest: 0.7,
		freshness: 0.2,
		creatorRelevance: 0.7,
		strategicPin: true,
	},
	isHighValue: true,
	freshnessStatus: "stale",
	staleSince: now,
	staleReason: "Evidence changed.",
	lastRefreshAt: now,
	lastRefreshReason: "Generated on demand.",
	nextRefreshAfter: null,
	createdAt: now,
	updatedAt: now,
};

const failedTopic: Topic = {
	...topic,
	id: "150e8400-e29b-41d4-a716-446655440001",
	title: "Failed Topic",
	slug: "failed-topic",
	freshnessStatus: "failed",
	staleReason: "Refresh failed.",
};

const topicPage: TopicPage = {
	id: "250e8400-e29b-41d4-a716-446655440000",
	topicId: topic.id,
	version: 2,
	title: topic.title,
	summary: "Source Profiles determine synthesis eligibility.",
	structuredContent: {
		summary: "Source Profiles determine synthesis eligibility.",
		keyPoints: [
			{
				text: claim.statement,
				claimIds: [claim.id],
				evidenceIds: [evidence.id, "750e8400-e29b-41d4-a716-446655440099"],
			},
		],
		exampleIds: [],
		openQuestionIds: [],
		tensionIds: [],
		relatedTopics: [],
		sourceQuality: {
			totalClaims: 1,
			supportedClaims: 1,
			reviewedClaims: 0,
			weakClaims: 0,
			conflictedClaims: 0,
			deprecatedClaims: 0,
			evidenceCount: 1,
			incompleteSourceCount: 1,
			limitedSourceCount: 1,
			sourceProfileIds: [sourceProfile.id],
			warnings: ["Limited source coverage."],
		},
	},
	renderedMarkdown: "# Source Profiles\n",
	sourceQualityStatus: {
		totalClaims: 1,
		supportedClaims: 1,
		reviewedClaims: 0,
		weakClaims: 0,
		conflictedClaims: 0,
		deprecatedClaims: 0,
		evidenceCount: 1,
		incompleteSourceCount: 1,
		limitedSourceCount: 1,
		sourceProfileIds: [sourceProfile.id],
		warnings: ["Limited source coverage."],
	},
	modelId: "test-model",
	promptVersion: "topic-page-generation-v1",
	generationTrigger: "workflow_refresh",
	refreshReason: "Evidence changed.",
	previousPageId: "250e8400-e29b-41d4-a716-446655440099",
	generationInputHash: "hash-v2",
	generatedAt: now,
	createdAt: now,
};

const topicPageListItems: readonly TopicPageListItem[] = [
	{ topic, page: topicPage },
	{
		topic: failedTopic,
		page: { ...topicPage, id: "250e8400-e29b-41d4-a716-446655440001", topicId: failedTopic.id },
	},
];

const gapItem: GapQueueItem = {
	id: "350e8400-e29b-41d4-a716-446655440000",
	sourceProfileId: sourceProfile.id,
	documentId: document.id,
	gapType: "fetch_reader_html",
	reason: "Missing text content.",
	automationSafety: "auto_runnable",
	status: "open",
	priority: 0.8,
	priorityFactors: {
		sourceValue: 1,
		topicDensity: 0.5,
		freshness: 1,
		contentRelevance: 0.8,
		automationSafety: 1,
	},
	automationMetadata: {
		canRunAutomatically: true,
		resolvesMissingMaterial: ["text_content"],
	},
	lastRunStatus: "terminal_failed",
	lastRunAt: now,
	lastRunReason: "Reader returned empty HTML.",
	runAttempts: 3,
	deferredUntil: null,
	resolvedAt: null,
	dismissedAt: null,
	createdAt: now,
	updatedAt: now,
};

function paginated<T>(items: readonly T[]) {
	return {
		items,
		total: items.length,
		limit: 100,
		offset: 0,
		hasMore: false,
	};
}

function createDeps() {
	const findClaims = mock(
		async (_pagination?: unknown, filters?: { readonly trustState?: string }) => {
			if (filters?.trustState !== undefined) {
				const totals: Record<string, number> = {
					draft: 1,
					supported: 1,
					reviewed: 0,
					weak: 0,
					conflicted: 0,
					deprecated: 0,
				};
				return ok(paginated(Array.from({ length: totals[filters.trustState] ?? 0 }, () => claim)));
			}
			return ok(paginated([claim, duplicateClaim]));
		},
	);
	const findTopicPages = mock(async () => ok(paginated(topicPageListItems)));
	const findTopicPageById = mock(
		async (): Promise<ReturnType<typeof ok<TopicPageWithContent>>> =>
			ok({ topic, page: topicPage, claims: [{ claim, evidence: [evidence] }], insights: [] }),
	);
	const upsertManyForSourceProfile = mock(async () => ok([]));

	return {
		deps: {
			documentRepo: {
				findById: async (id: string) =>
					ok(id === duplicateDocument.id ? duplicateDocument : document),
			} as unknown as IDocumentRepository,
			sourceProfileRepo: {
				findAll: async () => ok(paginated([sourceProfile, duplicateSourceProfile])),
			} as unknown as ISourceProfileRepository,
			gapQueueRepo: {
				findAll: async () => ok(paginated([gapItem])),
				upsertManyForSourceProfile,
				createEvent: async () =>
					ok({
						id: "450e8400-e29b-41d4-a716-446655440000",
						gapQueueItemId: gapItem.id,
						eventType: "created" as const,
						fromStatus: null,
						toStatus: "open" as const,
						reason: "Created.",
						metadata: {},
						createdAt: now,
					}),
			} as unknown as IGapQueueRepository,
			synthesisRepo: {
				findClaims,
				findTopicPages,
				findTopicPageById,
			} as unknown as ISynthesisRepository,
			aiUsageRepo: {
				getStats: async () => ok(aiUsageStats),
			} as unknown as IAiUsageRepository,
		},
		findClaims,
		findTopicPages,
		findTopicPageById,
		upsertManyForSourceProfile,
	};
}

const aiUsageStats: AiUsageStats = {
	totalRequests: 2,
	totalInputTokens: 1200,
	totalOutputTokens: 300,
	totalTokens: 1500,
	totalCostUsd: 0.035,
	averageLatencyMs: 500,
	cacheHitRate: 0,
	byOperation: {
		["topic_page_generation"]: {
			count: 1,
			totalTokens: 1000,
			totalCostUsd: 0.03,
			averageLatencyMs: 700,
		},
		["search_answer"]: {
			count: 1,
			totalTokens: 500,
			totalCostUsd: 0.005,
			averageLatencyMs: 300,
		},
	},
	byModel: {},
};

describe("synthesis hardening", () => {
	test("dry-run rebuild is idempotent and does not mutate Gap Queue items", async () => {
		const { deps, upsertManyForSourceProfile } = createDeps();

		const first = await runSynthesisRebuild({ dryRun: true, now }, deps);
		const second = await runSynthesisRebuild({ dryRun: true, now }, deps);

		expect(isOk(first)).toBe(true);
		expect(isOk(second)).toBe(true);
		if (isOk(first) && isOk(second)) {
			expect(first.value).toEqual(second.value);
			expect(first.value.mode).toBe("dry_run");
			expect(first.value.expectedGapQueueItems).toBeGreaterThan(0);
			expect(first.value.auditability.destructiveDeletes).toBe(0);
			expect(first.value.auditability.previousPageLinksPreserved).toBe(2);
		}
		expect(upsertManyForSourceProfile).not.toHaveBeenCalled();
	});

	test("aggregates synthesis observability dashboard data", async () => {
		const { deps } = createDeps();

		const result = await getSynthesisHardeningDashboard({ limit: 100 }, deps);

		expect(isOk(result)).toBe(true);
		if (isOk(result)) {
			expect(result.value.summary.unresolvedGapCount).toBe(1);
			expect(result.value.summary.staleTopicPageCount).toBe(1);
			expect(result.value.summary.failedTopicPageCount).toBe(1);
			expect(result.value.summary.synthesisFailureCount).toBe(2);
			expect(result.value.trustStateDistribution.supported).toBe(1);
			expect(result.value.aiCostByOperation[0]?.operation).toBe("topic_page_generation");
			expect(result.value.canonicalizationCandidates.map((item) => item.objectType)).toContain(
				"claim",
			);
			expect(result.value.canonicalizationCandidates.map((item) => item.objectType)).toContain(
				"source",
			);
		}
	});

	test("explains Topic Page claims, evidence, and missing provenance links", async () => {
		const { deps } = createDeps();

		const result = await explainTopicPageProvenance(topicPage.id, deps);

		expect(isOk(result)).toBe(true);
		if (isOk(result)) {
			expect(result.value.version).toBe(2);
			expect(result.value.previousPageId).toBe(topicPage.previousPageId);
			expect(result.value.keyPoints[0]?.claims[0]?.statement).toBe(claim.statement);
			expect(result.value.keyPoints[0]?.evidence[0]?.excerpt).toBe(evidence.excerpt);
			expect(result.value.keyPoints[0]?.missingEvidenceIds).toEqual([
				"750e8400-e29b-41d4-a716-446655440099",
			]);
		}
	});

	test("stores synthesis evaluation suite results", async () => {
		const repository = createEvalRepository();

		const result = await runSynthesisEvaluationSuite(
			{
				now,
				snapshot: {
					sourceProfileClassifications: [
						{
							sourceProfileId: sourceProfile.id,
							expectedCompleteness: "partial",
							actualCompleteness: "partial",
							expectedClaimPolicy: "limited_synthesis",
							actualClaimPolicy: "limited_synthesis",
							expectedCanUseForSynthesis: true,
							actualCanUseForSynthesis: true,
						},
					],
					gapDetections: [
						{
							sourceProfileId: sourceProfile.id,
							expectedGapTypes: ["fetch_reader_html"],
							actualGapTypes: ["fetch_reader_html"],
						},
					],
					claimExtractions: [
						{
							claimId: claim.id,
							statement: claim.statement,
							confidence: claim.confidence,
							evidenceCount: 1,
						},
					],
					evidenceLinks: [
						{
							objectId: claim.id,
							objectType: "claim",
							requiredEvidenceIds: [evidence.id],
							linkedEvidenceIds: [evidence.id],
						},
					],
					topicPages: [
						{
							topicPageId: topicPage.id,
							keyPoints: topicPage.structuredContent.keyPoints.map((point) => ({
								text: point.text,
								claimIds: point.claimIds,
								evidenceIds: [evidence.id],
							})),
							availableClaimIds: [claim.id],
							availableEvidenceIds: [evidence.id],
						},
					],
					tensions: [
						{
							insightId: "950e8400-e29b-41d4-a716-446655440000",
							tensionKind: "tradeoff",
							frameA: "Speed",
							frameB: "Provenance",
							evidenceCount: 1,
							preservedInTopicPage: true,
						},
					],
				},
			},
			{ repository },
		);

		expect(isOk(result)).toBe(true);
		if (isOk(result)) {
			expect(result.value.summary.totalChecks).toBe(6);
			expect(result.value.summary.failed).toBe(0);
			expect(result.value.run.synthesisResults).toHaveLength(6);
			const stored = repository.getRun(result.value.run.id);
			expect(isOk(stored)).toBe(true);
			if (isOk(stored)) expect(stored.value?.synthesisResults).toHaveLength(6);
		}
	});
});
