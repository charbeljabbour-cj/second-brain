import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import { appRouter } from "../routers/app.ts";
import type { Dependencies, TRPCContext } from "../trpc/context.ts";
import { createCallerFactory } from "../trpc/trpc.ts";

const now = new Date("2026-06-22T00:00:00Z");

const claim = {
	id: "650e8400-e29b-41d4-a716-446655440000",
	sourceProfileId: "550e8400-e29b-41d4-a716-446655440000",
	documentId: "doc-1",
	statement: "Source Profiles control synthesis eligibility.",
	trustState: "supported" as const,
	confidence: 0.92,
	sourceCoverage: {
		sourceProfileId: "550e8400-e29b-41d4-a716-446655440000",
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
	metadata: {},
	createdAt: now,
	updatedAt: now,
};

const targetClaim = {
	...claim,
	id: "650e8400-e29b-41d4-a716-446655440001",
	statement: "Source Profiles decide synthesis eligibility.",
};

const reviewEvent = {
	id: "b50e8400-e29b-41d4-a716-446655440000",
	claimId: claim.id,
	eventType: "trust_state_changed" as const,
	actorId: "owner",
	previousTrustState: "supported" as const,
	newTrustState: "reviewed" as const,
	mergedFromClaimId: null,
	mergedIntoClaimId: null,
	reason: "Owner verified the evidence.",
	metadata: {},
	createdAt: now,
};

const evidence = {
	id: "750e8400-e29b-41d4-a716-446655440000",
	sourceProfileId: claim.sourceProfileId,
	documentId: claim.documentId,
	modality: "text" as const,
	excerpt: "Source Profiles control whether content can support synthesis.",
	location: {
		kind: "text_offset" as const,
		charStart: 0,
		charEnd: 61,
	},
	extractionMethod: "ai_extracted" as const,
	confidence: 0.95,
	modelId: "test-model",
	promptVersion: "claim-extraction-v1",
	metadata: {},
	createdAt: now,
};

const insight = {
	id: "950e8400-e29b-41d4-a716-446655440000",
	insightType: "tension" as const,
	sourceProfileId: claim.sourceProfileId,
	documentId: claim.documentId,
	text: "Faster synthesis competes with stricter provenance review.",
	topicLabels: ["source profiles"],
	confidence: 0.88,
	sourceCoverage: {
		...claim.sourceCoverage,
		evidenceCount: 1,
	},
	modelId: "test-model",
	promptVersion: "synthesis-insight-extraction-v1",
	tensionKind: "tradeoff" as const,
	frameA: "Faster synthesis",
	frameB: "Stricter provenance review",
	openQuestionStatus: null,
	metadata: {},
	createdAt: now,
	updatedAt: now,
};

const topic = {
	id: "150e8400-e29b-41d4-a716-446655440000",
	title: "Source Profiles",
	slug: "source-profiles",
	description: null,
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
	freshnessStatus: "fresh" as const,
	staleSince: null,
	staleReason: null,
	lastRefreshAt: now,
	lastRefreshReason: "Generated on demand.",
	nextRefreshAfter: null,
	createdAt: now,
	updatedAt: now,
};

const topicPage = {
	id: "250e8400-e29b-41d4-a716-446655440000",
	topicId: topic.id,
	version: 1,
	title: topic.title,
	summary: "Source Profiles determine how safely sources can support synthesis.",
	structuredContent: {
		summary: "Source Profiles determine how safely sources can support synthesis.",
		keyPoints: [
			{
				text: claim.statement,
				claimIds: [claim.id],
				evidenceIds: [evidence.id],
			},
		],
		exampleIds: [insight.id],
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
			sourceProfileIds: [claim.sourceProfileId],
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
		sourceProfileIds: [claim.sourceProfileId],
		warnings: [],
	},
	modelId: "test-model",
	promptVersion: "topic-page-generation-v1",
	generationTrigger: "on_demand" as const,
	refreshReason: "Generated on demand.",
	previousPageId: null,
	generationInputHash: "abc123",
	generatedAt: now,
	createdAt: now,
};

function createCaller(options?: {
	readonly persistedClaims?: readonly (typeof claim)[];
	readonly persistedInsights?: readonly (typeof insight)[];
}) {
	const createExtraction = mock(async () => ok([{ claim, evidence: [evidence] }]));
	const createInsightExtraction = mock(async () =>
		ok([{ insight, evidence: [evidence], claimIds: [claim.id] }]),
	);
	const findClaims = mock(
		async (_pagination?: unknown, filters?: { readonly trustState?: string }) => {
			const persistedClaims = options?.persistedClaims ?? [claim];
			const items =
				filters?.trustState !== undefined && filters.trustState !== claim.trustState
					? []
					: persistedClaims;
			return ok({
				items,
				total: items.length,
				limit: 50,
				offset: 0,
				hasMore: false,
			});
		},
	);
	const findInsights = mock(async () =>
		ok({
			items: options?.persistedInsights ?? [insight],
			total: (options?.persistedInsights ?? [insight]).length,
			limit: 50,
			offset: 0,
			hasMore: false,
		}),
	);
	const findEvidenceByClaimId = mock(async () => ok([evidence]));
	const findEvidenceByInsightId = mock(async () => ok([evidence]));
	const findClaimIdsByInsightId = mock(async () => ok([claim.id]));
	const findInsightClaimLinks = mock(async () => ok([]));
	const findEvidenceBySourceProfileId = mock(async () => ok([evidence]));
	const findClaimById = mock(async (claimId: string) => {
		if (claimId === claim.id) return ok(claim);
		if (claimId === targetClaim.id) return ok(targetClaim);
		return ok(null);
	});
	const updateClaimTrustState = mock(async () =>
		ok({
			claim: { ...claim, trustState: "reviewed" as const },
			event: reviewEvent,
		}),
	);
	const mergeClaims = mock(async () =>
		ok({
			sourceClaim: { ...claim, trustState: "deprecated" as const },
			targetClaim,
			event: {
				...reviewEvent,
				id: "b50e8400-e29b-41d4-a716-446655440001",
				eventType: "claims_merged" as const,
				newTrustState: "deprecated" as const,
				mergedFromClaimId: claim.id,
				mergedIntoClaimId: targetClaim.id,
				reason: "Duplicate Claim merged.",
			},
			addedEvidenceLinks: 1,
			addedInsightLinks: 1,
		}),
	);
	const findClaimReviewEvents = mock(async () => ok([reviewEvent]));
	const upsertTopic = mock(async () => ok(topic));
	const findTopicById = mock(async () => ok(topic));
	const findTopicBySlug = mock(async () => ok(topic));
	const findTopicResolutionLabels = mock(async () => ok([topic.title]));
	const findTopicPages = mock(async () =>
		ok({
			items: [{ topic, page: topicPage }],
			total: 1,
			limit: 20,
			offset: 0,
			hasMore: false,
		}),
	);
	const findLatestTopicPageByTopicId = mock(async () =>
		ok({ topic, page: topicPage, claims: [{ claim, evidence: [evidence] }], insights: [] }),
	);
	const findTopicPageById = mock(async () =>
		ok({ topic, page: topicPage, claims: [{ claim, evidence: [evidence] }], insights: [] }),
	);
	const createTopicPage = mock(async (input: { readonly page: typeof topicPage }) =>
		ok({
			topic,
			page: {
				...topicPage,
				...input.page,
				id: topicPage.id,
				version: 2,
				createdAt: now,
			},
			claims: [{ claim, evidence: [evidence] }],
			insights: [{ insight, evidence: [evidence], claimIds: [claim.id] }],
		}),
	);
	const findHighValueTopics = mock(async () =>
		ok({
			items: [topic],
			total: 1,
			limit: 5,
			offset: 0,
			hasMore: false,
		}),
	);
	const updateTopicScoring = mock(async () => ok(topic));
	const updateTopicRefreshState = mock(async (input: { readonly freshnessStatus: string }) =>
		ok({
			...topic,
			freshnessStatus: input.freshnessStatus,
			updatedAt: now,
		}),
	);
	const aiUsageCreate = mock(async (input: { readonly operation: string }) =>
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
			operation: input.operation,
			documentId: "doc-1",
			runId: null,
			latencyMs: null,
			cached: false,
			createdAt: now,
		}),
	);
	const gapQueueItem = {
		id: "350e8400-e29b-41d4-a716-446655440000",
		sourceProfileId: claim.sourceProfileId,
		documentId: claim.documentId,
		gapType: "fetch_reader_html",
		reason: "Missing source HTML.",
		automationSafety: "auto_runnable" as const,
		status: "open" as const,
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
		lastRunStatus: "terminal_failed" as const,
		lastRunAt: now,
		lastRunReason: "Reader HTML unavailable.",
		runAttempts: 3,
		deferredUntil: null,
		resolvedAt: null,
		dismissedAt: null,
		createdAt: now,
		updatedAt: now,
	};
	const sourceProfile = {
		id: claim.sourceProfileId,
		documentId: "doc-1",
		origin: "reader" as const,
		completeness: "complete" as const,
		trust: "standard" as const,
		claimPolicy: "full_synthesis" as const,
		availableMaterial: ["metadata", "text_content"],
		missingMaterial: [],
		highIntentSignal: false,
		privateSensitive: false,
		processingPolicy: {
			canUseForSynthesis: true,
			canUseForCreator: true,
			canUseForPublishing: true,
			autoRunnableGapTypes: [],
			manualGapReasons: [],
		},
		createdAt: now,
		updatedAt: now,
	};

	const deps = {
		documentRepo: {
			findById: async () =>
				ok({
					id: "doc-1",
					url: "https://example.com",
					title: "Doc",
					author: null,
					source: null,
					category: "article" as const,
					location: "new" as const,
					modality: "text" as const,
					modalityMetadata: null,
					tags: {},
					siteName: null,
					wordCount: null,
					status: "queued" as const,
					summary: null,
					content:
						"Source Profiles control whether content can support synthesis. Evidence must quote exact source text. The source frames a trade-off between faster synthesis and stricter provenance review.",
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
				}),
		},
		sourceProfileRepo: {
			findByDocumentId: async () => ok(sourceProfile),
			findAll: async () =>
				ok({
					items: [sourceProfile],
					total: 1,
					limit: 100,
					offset: 0,
					hasMore: false,
				}),
		},
		gapQueueRepo: {
			findAll: async () =>
				ok({
					items: [gapQueueItem],
					total: 1,
					limit: 100,
					offset: 0,
					hasMore: false,
				}),
		},
		synthesisRepo: {
			upsertTopic,
			findTopicById,
			findTopicBySlug,
			findTopicResolutionLabels,
			findTopicPages,
			findLatestTopicPageByTopicId,
			findTopicPageById,
			findHighValueTopics,
			updateTopicScoring,
			updateTopicRefreshState,
			createTopicPage,
			createExtraction,
			createInsightExtraction,
			findClaims,
			findClaimById,
			findInsights,
			updateClaimTrustState,
			mergeClaims,
			findClaimReviewEvents,
			findEvidenceByClaimId,
			findEvidenceByInsightId,
			findClaimIdsByInsightId,
			findInsightClaimLinks,
			findEvidenceBySourceProfileId,
		},
		aiUsageRepo: {
			create: aiUsageCreate,
			getStats: async () =>
				ok({
					totalRequests: 1,
					totalInputTokens: 100,
					totalOutputTokens: 40,
					totalTokens: 140,
					totalCostUsd: 0.001,
					averageLatencyMs: 250,
					cacheHitRate: 0,
					byOperation: {
						["topic_page_generation"]: {
							count: 1,
							totalTokens: 140,
							totalCostUsd: 0.001,
							averageLatencyMs: 250,
						},
					},
					byModel: {},
				}),
		},
		llmClient: {
			generateJSON: async (_messages: unknown, request: { readonly maxTokens?: number }) =>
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
							: request.maxTokens === 2200
								? {
										summary: topicPage.summary,
										keyPoints: [
											{
												text: claim.statement,
												claimIds: [claim.id],
												evidenceIds: [evidence.id],
											},
										],
										relatedTopics: ["Gap Queue"],
									}
								: request.maxTokens === 2400
									? {
											examples: [],
											openQuestions: [],
											tensions: [
												{
													summary: insight.text,
													tensionKind: insight.tensionKind,
													frameA: insight.frameA,
													frameB: insight.frameB,
													confidence: insight.confidence,
													claimIds: [claim.id],
													evidence: [
														{ excerpt: evidence.excerpt, confidence: evidence.confidence },
													],
												},
											],
										}
									: {
											claims: [
												{
													statement: claim.statement,
													confidence: claim.confidence,
													evidence: [
														{ excerpt: evidence.excerpt, confidence: evidence.confidence },
													],
												},
											],
										},
					model: "test-model",
					usage: {
						promptTokens: 100,
						completionTokens: 40,
						totalTokens: 140,
						cost: 0.001,
					},
				}),
		},
	} as unknown as Dependencies;

	const ctx: TRPCContext = {
		deps,
		request: {
			requestId: "test-request",
			timestamp: now,
			ip: null,
			userAgent: null,
		},
		auth: {
			authenticated: true,
			source: "hmac",
		},
	};

	return {
		caller: createCallerFactory(appRouter)(ctx),
		createExtraction,
		createInsightExtraction,
		findClaims,
		findClaimById,
		findInsights,
		updateClaimTrustState,
		mergeClaims,
		findClaimReviewEvents,
		findEvidenceByClaimId,
		findEvidenceByInsightId,
		findClaimIdsByInsightId,
		findEvidenceBySourceProfileId,
		upsertTopic,
		findTopicResolutionLabels,
		findTopicPages,
		findTopicPageById,
		findLatestTopicPageByTopicId,
		findHighValueTopics,
		updateTopicScoring,
		updateTopicRefreshState,
		createTopicPage,
		aiUsageCreate,
	};
}

describe("synthesis router", () => {
	test("extracts Claims for a document and records AI usage", async () => {
		const { caller, createExtraction, aiUsageCreate } = createCaller({
			persistedClaims: [],
		});

		const result = await caller.synthesis.extractForDocument({
			documentId: "doc-1",
			maxClaims: 3,
		});

		expect(result.status).toBe("created");
		expect(result.claimsCreated).toBe(1);
		expect(createExtraction).toHaveBeenCalled();
		expect(aiUsageCreate).toHaveBeenCalled();
	});

	test("extracts Examples, Open Questions, and Tensions for a document", async () => {
		const { caller, createInsightExtraction, aiUsageCreate } = createCaller({
			persistedInsights: [],
		});

		const result = await caller.synthesis.extractInsightsForDocument({
			documentId: "doc-1",
			maxInsights: 3,
		});

		expect(result.status).toBe("created");
		expect(result.tensionsCreated).toBe(1);
		expect(result.evidenceCreated).toBe(1);
		expect(createInsightExtraction).toHaveBeenCalled();
		expect(aiUsageCreate).toHaveBeenCalledWith(
			expect.objectContaining({ operation: "example_question_tension_extraction" }),
		);
	});

	test("lists Claims with Evidence for inspection", async () => {
		const { caller, findClaims, findEvidenceByClaimId } = createCaller();

		const result = await caller.synthesis.claims({ limit: 50, offset: 0 });

		expect(result.items).toHaveLength(1);
		expect(result.items[0]?.claim.statement).toBe(claim.statement);
		expect(result.items[0]?.evidence[0]?.excerpt).toBe(evidence.excerpt);
		expect(findClaims).toHaveBeenCalledWith({ limit: 50, offset: 0 }, {});
		expect(findEvidenceByClaimId).toHaveBeenCalledWith(claim.id);
	});

	test("lists synthesis insights with Evidence and related Claims", async () => {
		const { caller, findInsights, findEvidenceByInsightId, findClaimIdsByInsightId } =
			createCaller();

		const result = await caller.synthesis.insights({
			limit: 50,
			offset: 0,
			insightType: "tension",
		});

		expect(result.items).toHaveLength(1);
		expect(result.items[0]?.insight.text).toBe(insight.text);
		expect(result.items[0]?.evidence[0]?.excerpt).toBe(evidence.excerpt);
		expect(result.items[0]?.claimIds).toEqual([claim.id]);
		expect(findInsights).toHaveBeenCalledWith({ limit: 50, offset: 0 }, { insightType: "tension" });
		expect(findEvidenceByInsightId).toHaveBeenCalledWith(insight.id);
		expect(findClaimIdsByInsightId).toHaveBeenCalledWith(insight.id);
	});

	test("reviews Claim trust state and returns the audit event", async () => {
		const { caller, updateClaimTrustState } = createCaller();

		const result = await caller.synthesis.reviewClaimTrustState({
			claimId: claim.id,
			trustState: "reviewed",
			reason: "Owner verified the evidence.",
		});

		expect(result.claim.trustState).toBe("reviewed");
		expect(result.event.eventType).toBe("trust_state_changed");
		expect(updateClaimTrustState).toHaveBeenCalledWith(
			expect.objectContaining({
				claimId: claim.id,
				trustState: "reviewed",
				actorId: "owner",
				reason: "Owner verified the evidence.",
			}),
		);
	});

	test("merges duplicate Claims and preserves link counts", async () => {
		const { caller, mergeClaims } = createCaller();

		const result = await caller.synthesis.mergeClaims({
			sourceClaimId: claim.id,
			targetClaimId: targetClaim.id,
		});

		expect(result.sourceClaim.trustState).toBe("deprecated");
		expect(result.targetClaim.id).toBe(targetClaim.id);
		expect(result.addedEvidenceLinks).toBe(1);
		expect(result.addedInsightLinks).toBe(1);
		expect(mergeClaims).toHaveBeenCalledWith(
			expect.objectContaining({
				sourceClaimId: claim.id,
				targetClaimId: targetClaim.id,
				actorId: "owner",
			}),
		);
	});

	test("lists Claim review audit events", async () => {
		const { caller, findClaimReviewEvents } = createCaller();

		const result = await caller.synthesis.claimReviewEvents({ claimId: claim.id });

		expect(result).toHaveLength(1);
		expect(result[0]?.eventType).toBe("trust_state_changed");
		expect(findClaimReviewEvents).toHaveBeenCalledWith(claim.id);
	});

	test("exposes source-level Evidence lookup", async () => {
		const { caller, findEvidenceBySourceProfileId } = createCaller();

		const result = await caller.synthesis.sourceEvidence({
			sourceProfileId: claim.sourceProfileId,
		});

		expect(result).toHaveLength(1);
		expect(findEvidenceBySourceProfileId).toHaveBeenCalledWith(claim.sourceProfileId);
	});

	test("lists generated Topic Pages", async () => {
		const { caller, findTopicPages } = createCaller();

		const result = await caller.synthesis.topicPages({ limit: 20, offset: 0 });

		expect(result.items).toHaveLength(1);
		expect(result.items[0]?.topic.title).toBe("Source Profiles");
		expect(findTopicPages).toHaveBeenCalledWith({ limit: 20, offset: 0 });
	});

	test("reads a Topic Page with source-backed content", async () => {
		const { caller, findTopicPageById } = createCaller();

		const result = await caller.synthesis.topicPage({ topicPageId: topicPage.id });

		expect(result?.page.summary).toBe(topicPage.summary);
		expect(result?.claims[0]?.evidence[0]?.id).toBe(evidence.id);
		expect(findTopicPageById).toHaveBeenCalledWith(topicPage.id);
	});

	test("exposes synthesis hardening dashboard aggregates", async () => {
		const { caller } = createCaller();

		const result = await caller.synthesis.hardeningDashboard({ limit: 100 });

		expect(result.summary.unresolvedGapCount).toBe(1);
		expect(result.summary.synthesisFailureCount).toBe(1);
		expect(result.trustStateDistribution.supported).toBe(1);
		expect(result.aiCostByOperation[0]?.operation).toBe("topic_page_generation");
	});

	test("explains Topic Page provenance through Claims and Evidence", async () => {
		const { caller } = createCaller();

		const result = await caller.synthesis.topicPageProvenance({ topicPageId: topicPage.id });

		expect(result.topicPageId).toBe(topicPage.id);
		expect(result.keyPoints[0]?.claims[0]?.id).toBe(claim.id);
		expect(result.keyPoints[0]?.evidence[0]?.id).toBe(evidence.id);
		expect(result.generationInputHash).toBe(topicPage.generationInputHash);
	});

	test("evaluates Topic freshness and records stale state", async () => {
		const { caller, updateTopicRefreshState } = createCaller();

		const result = await caller.synthesis.topicFreshness({ topicId: topic.id });

		expect(result.freshnessStatus).toBe("stale");
		expect(result.refreshReason).toContain("materially changed");
		expect(result.isHighValue).toBe(true);
		expect(updateTopicRefreshState).toHaveBeenCalledWith(
			expect.objectContaining({
				topicId: topic.id,
				freshnessStatus: "stale",
			}),
		);
	});

	test("generates a Topic Page on demand", async () => {
		const { caller, createTopicPage, aiUsageCreate } = createCaller();

		const result = await caller.synthesis.generateTopicPage({
			topicTitle: "Source Profiles",
			maxClaims: 12,
			maxInsights: 12,
		});

		expect(result.status).toBe("created");
		expect(result.page?.page.version).toBe(2);
		expect(createTopicPage).toHaveBeenCalledWith(
			expect.objectContaining({
				page: expect.objectContaining({
					topicId: topic.id,
					promptVersion: "topic-page-generation-v1",
					sourceQualityStatus: expect.objectContaining({ evidenceCount: 1 }),
				}),
				claimLinks: [{ claimId: claim.id, position: 0 }],
			}),
		);
		expect(aiUsageCreate).toHaveBeenCalledWith(
			expect.objectContaining({ operation: "topic_page_generation" }),
		);
	});

	test("refreshes stale High-Value Topic Pages through the API", async () => {
		const { caller, createTopicPage, aiUsageCreate, findHighValueTopics } = createCaller();

		const result = await caller.synthesis.refreshHighValueTopicPages({
			maxTopics: 1,
			maxEstimatedTokens: 8_000,
			minRefreshIntervalHours: 6,
		});

		expect(result.scanned).toBe(1);
		expect(result.refreshed).toBe(1);
		expect(findHighValueTopics).toHaveBeenCalled();
		expect(createTopicPage).toHaveBeenCalledWith(
			expect.objectContaining({
				page: expect.objectContaining({
					generationTrigger: "workflow_refresh",
					previousPageId: topicPage.id,
				}),
			}),
		);
		expect(aiUsageCreate).toHaveBeenCalledWith(
			expect.objectContaining({ operation: "topic_page_refresh" }),
		);
	});
});
