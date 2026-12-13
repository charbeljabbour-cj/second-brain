import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import type { WorkflowDeps } from "../deps.ts";
import { executeTopicPageRefreshWithDeps } from "../inngest/functions/topic-page-refresh.ts";

const now = new Date("2026-06-22T00:00:00Z");
const sourceProfileId = "550e8400-e29b-41d4-a716-446655440000";

const topic = {
	id: "150e8400-e29b-41d4-a716-446655440000",
	title: "Source Profiles",
	slug: "source-profiles",
	description: null,
	canonicalStatus: "candidate" as const,
	strategicPinned: true,
	userInterestScore: 0.7,
	creatorRelevanceScore: 0.65,
	highValueScore: 0.75,
	highValueSignals: {
		sourceDensity: 0.1,
		userInterest: 0.7,
		freshness: 1,
		creatorRelevance: 0.65,
		strategicPin: true,
	},
	isHighValue: true,
	freshnessStatus: "stale" as const,
	staleSince: now,
	staleReason: "New Evidence arrived.",
	lastRefreshAt: new Date("2026-06-20T00:00:00Z"),
	lastRefreshReason: "Generated on demand.",
	nextRefreshAfter: null,
	createdAt: now,
	updatedAt: now,
};

const claim = {
	id: "650e8400-e29b-41d4-a716-446655440099",
	sourceProfileId,
	documentId: "doc-1",
	statement: "Source Profiles control synthesis eligibility.",
	trustState: "supported" as const,
	confidence: 0.92,
	sourceCoverage: {
		sourceProfileId,
		completeness: "complete" as const,
		claimPolicy: "full_synthesis" as const,
		trust: "standard" as const,
		availableMaterial: ["metadata", "text_content"],
		missingMaterial: [],
		evidenceCount: 1,
		weakened: false,
	},
	modelId: "test-model",
	promptVersion: "claim-extraction-v1",
	metadata: { topicLabels: ["source profiles"] },
	createdAt: now,
	updatedAt: now,
};

const evidence = {
	id: "750e8400-e29b-41d4-a716-446655440000",
	sourceProfileId,
	documentId: "doc-1",
	modality: "text" as const,
	excerpt: "Source Profiles control whether content can support synthesis.",
	location: { kind: "text_offset" as const, charStart: 0, charEnd: 62 },
	extractionMethod: "ai_extracted" as const,
	confidence: 0.95,
	modelId: "test-model",
	promptVersion: "claim-extraction-v1",
	metadata: {},
	createdAt: now,
};

const previousPage = {
	topic,
	page: {
		id: "250e8400-e29b-41d4-a716-446655440001",
		topicId: topic.id,
		version: 1,
		title: topic.title,
		summary: "Previous summary.",
		structuredContent: {
			summary: "Previous summary.",
			keyPoints: [],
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
				incompleteSourceCount: 0,
				limitedSourceCount: 0,
				sourceProfileIds: [sourceProfileId],
				warnings: [],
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
			incompleteSourceCount: 0,
			limitedSourceCount: 0,
			sourceProfileIds: [sourceProfileId],
			warnings: [],
		},
		modelId: "test-model",
		promptVersion: "topic-page-generation-v1",
		generationTrigger: "on_demand" as const,
		refreshReason: "Generated on demand.",
		previousPageId: null,
		generationInputHash: "previous-input-hash",
		generatedAt: new Date("2026-06-20T00:00:00Z"),
		createdAt: new Date("2026-06-20T00:00:00Z"),
	},
	claims: [{ claim, evidence: [evidence] }],
	insights: [],
};

describe("Topic Page refresh workflow", () => {
	test("refreshes stale High-Value Topics through workflow dependencies", async () => {
		const createTopicPage = mock(async (input: { readonly page: typeof previousPage.page }) =>
			ok({
				...previousPage,
				page: {
					...previousPage.page,
					...input.page,
					id: "250e8400-e29b-41d4-a716-446655440002",
					version: 2,
					createdAt: now,
				},
			}),
		);
		const aiUsageCreate = mock(async () =>
			ok({
				id: "850e8400-e29b-41d4-a716-446655440000",
				provider: "openrouter",
				modelId: "test-model",
				inputTokens: 100,
				outputTokens: 40,
				totalTokens: 140,
				inputCostUsd: null,
				outputCostUsd: null,
				totalCostUsd: 0.001,
				operation: "topic_page_refresh",
				documentId: null,
				runId: null,
				latencyMs: null,
				cached: false,
				createdAt: now,
			}),
		);
		const deps = {
			synthesisRepo: {
				findHighValueTopics: mock(async () =>
					ok({ items: [topic], total: 1, limit: 1, offset: 0, hasMore: false }),
				),
				findTopicById: mock(async () => ok(topic)),
				findLatestTopicPageByTopicId: mock(async () => ok(previousPage)),
				findClaims: mock(async () =>
					ok({ items: [claim], total: 1, limit: 200, offset: 0, hasMore: false }),
				),
				findInsights: mock(async () =>
					ok({ items: [], total: 0, limit: 200, offset: 0, hasMore: false }),
				),
				findEvidenceByClaimId: mock(async () => ok([evidence])),
				findEvidenceByInsightId: mock(async () => ok([])),
				findClaimIdsByInsightId: mock(async () => ok([])),
				findTopicResolutionLabels: mock(async () => ok([topic.title])),
				updateTopicScoring: mock(async () => ok(topic)),
				updateTopicRefreshState: mock(async () => ok(topic)),
				updateTopicCanonicalStatus: mock(async () => ok(topic)),
				upsertTopicAlias: mock(async () => ok({})),
				createTopicPage,
			},
			aiUsageRepo: { create: aiUsageCreate },
			llmClient: {
				generateJSON: mock(async (_messages: unknown, request: { readonly maxTokens?: number }) =>
					ok({
						data:
							request.maxTokens === 900
								? {
										shouldFreeze: false,
										canonicalLabel: "Source Profiles",
										anchorRole: "needs_more_context",
										confidence: 0.8,
										rationale: "Needs more recurring support before becoming a frozen anchor.",
										appliedRules: ["needs-more-context"],
										suggestedAliases: [],
									}
								: {
										summary: "Source Profiles determine synthesis safety.",
										keyPoints: [
											{
												text: claim.statement,
												claimIds: [claim.id],
												evidenceIds: [evidence.id],
											},
										],
										relatedTopics: [],
									},
						model: "test-model",
						usage: {
							promptTokens: 100,
							completionTokens: 40,
							totalTokens: 140,
							cost: 0.001,
						},
					}),
				),
			},
		} as unknown as WorkflowDeps;

		const result = await executeTopicPageRefreshWithDeps(
			{ maxTopics: 1, maxEstimatedTokens: 8_000, now },
			deps,
		);

		expect(result.refreshed).toBe(1);
		expect(result.refreshedTopicIds).toEqual([topic.id]);
		expect(createTopicPage).toHaveBeenCalledWith(
			expect.objectContaining({
				page: expect.objectContaining({
					generationTrigger: "workflow_refresh",
					previousPageId: previousPage.page.id,
				}),
			}),
		);
		expect(aiUsageCreate).toHaveBeenCalledWith(
			expect.objectContaining({ operation: "topic_page_refresh" }),
		);
	});
});
