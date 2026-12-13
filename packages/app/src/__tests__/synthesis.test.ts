import { describe, expect, mock, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared";
import type {
	Claim,
	ClaimTrustState,
	ClaimWithEvidence,
	DecisionRecord,
	Document,
	IAiUsageRepository,
	IDecisionRecordRepository,
	IDocumentRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
	NewClaimWithEvidence,
	NewDecisionRecord,
	NewSynthesisInsightWithEvidence,
	SourceProfile,
	SynthesisInsight,
	SynthesisInsightWithEvidence,
} from "../ports/repositories.ts";
import {
	evaluateTopicFreshness,
	extractClaimsForDocument,
	extractSynthesisInsightsForDocument,
	generateTopicPage,
	mergeClaims,
	refreshHighValueTopicPages,
	reviewClaimTrustState,
} from "../use-cases/synthesis.ts";

const now = new Date("2026-06-22T00:00:00Z");
const existingClaimId = "650e8400-e29b-41d4-a716-446655440099";
const targetClaimId = "650e8400-e29b-41d4-a716-446655440098";

const document: Document = {
	id: "doc-1",
	url: "https://example.com/source",
	title: "Grounded Knowledge Source",
	author: "Author",
	source: "example",
	category: "article",
	location: "new",
	modality: "text",
	modalityMetadata: null,
	tags: {},
	siteName: "Example",
	wordCount: 300,
	status: "queued",
	summary: null,
	content:
		"Source Profiles control whether content can support synthesis. Evidence must quote exact source text. The source raises an unresolved question about how partial profiles should recover missing source text. The source frames a trade-off between faster synthesis and stricter provenance review.",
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

const sourceProfile: SourceProfile = {
	id: "550e8400-e29b-41d4-a716-446655440000",
	documentId: document.id,
	origin: "reader",
	completeness: "complete",
	trust: "standard",
	claimPolicy: "full_synthesis",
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

function createDeps(options?: {
	readonly document?: Document;
	readonly profile?: SourceProfile;
	readonly llmClaims?: readonly unknown[];
	readonly persistedClaims?: readonly Claim[];
	readonly persistedInsights?: readonly SynthesisInsight[];
	readonly llmInsightOutput?: unknown;
	readonly llmInsights?: {
		readonly examples?: readonly unknown[];
		readonly openQuestions?: readonly unknown[];
		readonly tensions?: readonly unknown[];
	};
	readonly topicAnchorDecision?: {
		readonly shouldFreeze: boolean;
		readonly canonicalLabel: string;
		readonly anchorRole: string;
		readonly confidence: number;
		readonly rationale: string;
		readonly appliedRules: readonly string[];
		readonly suggestedAliases?: readonly string[];
	};
	readonly enableDecisionService?: boolean;
	readonly topicAnchorResolutionDecision?: unknown;
	readonly topicRefreshMaterialityDecision?: unknown;
	readonly latestTopicPage?: unknown | null;
}) {
	const currentDocument = options?.document ?? document;
	const profile = options?.profile ?? { ...sourceProfile, documentId: currentDocument.id };
	const findById = mock(async () => ok(currentDocument));
	const findByDocumentId = mock(async () => ok(profile));
	const existingClaim = {
		id: existingClaimId,
		sourceProfileId: profile.id,
		documentId: currentDocument.id,
		statement: "Source Profiles control synthesis eligibility.",
		trustState: "supported" as const,
		confidence: 0.92,
		sourceCoverage: {
			sourceProfileId: profile.id,
			completeness: profile.completeness,
			claimPolicy: profile.claimPolicy,
			trust: profile.trust,
			availableMaterial: profile.availableMaterial,
			missingMaterial: profile.missingMaterial,
			evidenceCount: 1,
			weakened: profile.claimPolicy === "limited_synthesis",
		},
		modelId: "test-model",
		promptVersion: "claim-extraction-v1",
		metadata: {},
		createdAt: now,
		updatedAt: now,
	};
	const targetClaim = {
		...existingClaim,
		id: targetClaimId,
		statement: "Source Profiles decide synthesis eligibility.",
	};
	const existingEvidence = {
		id: "750e8400-e29b-41d4-a716-446655440000",
		sourceProfileId: profile.id,
		documentId: currentDocument.id,
		modality: "text" as const,
		excerpt: "Source Profiles control whether content can support synthesis.",
		location: {
			kind: "text_offset" as const,
			charStart: 0,
			charEnd: 62,
		},
		extractionMethod: "ai_extracted" as const,
		confidence: 0.95,
		modelId: "test-model",
		promptVersion: "claim-extraction-v1",
		metadata: {},
		createdAt: now,
	};
	const existingInsight = {
		id: "950e8400-e29b-41d4-a716-446655440000",
		insightType: "example" as const,
		sourceProfileId: profile.id,
		documentId: document.id,
		text: "Source Profiles are the control point for synthesis eligibility.",
		topicLabels: ["source profiles"],
		confidence: 0.9,
		sourceCoverage: {
			sourceProfileId: profile.id,
			completeness: profile.completeness,
			claimPolicy: profile.claimPolicy,
			trust: profile.trust,
			availableMaterial: profile.availableMaterial,
			missingMaterial: profile.missingMaterial,
			evidenceCount: 1,
			weakened: profile.claimPolicy === "limited_synthesis",
		},
		modelId: "test-model",
		promptVersion: "synthesis-insight-extraction-v1",
		tensionKind: null,
		frameA: null,
		frameB: null,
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
		freshnessStatus: "fresh" as const,
		staleSince: null,
		staleReason: null,
		lastRefreshAt: null,
		lastRefreshReason: null,
		nextRefreshAfter: null,
		createdAt: now,
		updatedAt: now,
	};
	const createExtraction = mock(async (items: readonly NewClaimWithEvidence[]) =>
		ok(
			items.map((item, index): ClaimWithEvidence => {
				const claimId = `650e8400-e29b-41d4-a716-44665544000${index}`;
				return {
					claim: {
						id: claimId,
						sourceProfileId: item.claim.sourceProfileId,
						documentId: item.claim.documentId,
						statement: item.claim.statement,
						trustState: item.claim.trustState ?? "draft",
						confidence: item.claim.confidence,
						sourceCoverage: item.claim.sourceCoverage,
						modelId: item.claim.modelId,
						promptVersion: item.claim.promptVersion,
						metadata: item.claim.metadata ?? {},
						createdAt: now,
						updatedAt: now,
					},
					evidence: item.evidence.map((evidence, evidenceIndex) => ({
						id: `750e8400-e29b-41d4-a716-4466554400${index}${evidenceIndex}`,
						sourceProfileId: evidence.sourceProfileId,
						documentId: evidence.documentId,
						modality: evidence.modality,
						excerpt: evidence.excerpt,
						location: evidence.location,
						extractionMethod: evidence.extractionMethod,
						confidence: evidence.confidence,
						modelId: evidence.modelId,
						promptVersion: evidence.promptVersion,
						metadata: evidence.metadata ?? {},
						createdAt: now,
					})),
				};
			}),
		),
	);
	const createInsightExtraction = mock(async (items: readonly NewSynthesisInsightWithEvidence[]) =>
		ok(
			items.map(
				(item, index): SynthesisInsightWithEvidence => ({
					insight: {
						id: `950e8400-e29b-41d4-a716-44665544000${index}`,
						insightType: item.insight.insightType,
						sourceProfileId: item.insight.sourceProfileId,
						documentId: item.insight.documentId,
						text: item.insight.text,
						topicLabels: item.insight.topicLabels ?? [],
						confidence: item.insight.confidence,
						sourceCoverage: item.insight.sourceCoverage,
						modelId: item.insight.modelId,
						promptVersion: item.insight.promptVersion,
						tensionKind: item.insight.tensionKind ?? null,
						frameA: item.insight.frameA ?? null,
						frameB: item.insight.frameB ?? null,
						openQuestionStatus: item.insight.openQuestionStatus ?? null,
						metadata: item.insight.metadata ?? {},
						createdAt: now,
						updatedAt: now,
					},
					evidence: item.evidence.map((evidence, evidenceIndex) => ({
						id: `a50e8400-e29b-41d4-a716-4466554400${index}${evidenceIndex}`,
						sourceProfileId: evidence.sourceProfileId,
						documentId: evidence.documentId,
						modality: evidence.modality,
						excerpt: evidence.excerpt,
						location: evidence.location,
						extractionMethod: evidence.extractionMethod,
						confidence: evidence.confidence,
						modelId: evidence.modelId,
						promptVersion: evidence.promptVersion,
						metadata: evidence.metadata ?? {},
						createdAt: now,
					})),
					claimIds: item.claimIds,
				}),
			),
		),
	);
	const findClaims = mock(async () =>
		ok({
			items: options?.persistedClaims ?? [existingClaim],
			total: (options?.persistedClaims ?? [existingClaim]).length,
			limit: 100,
			offset: 0,
			hasMore: false,
		}),
	);
	const findInsights = mock(async () =>
		ok({
			items: options?.persistedInsights ?? [existingInsight],
			total: (options?.persistedInsights ?? [existingInsight]).length,
			limit: 200,
			offset: 0,
			hasMore: false,
		}),
	);
	const findEvidenceByClaimId = mock(async () => ok([existingEvidence]));
	const findEvidenceByInsightId = mock(async () => ok([existingEvidence]));
	const findClaimIdsByInsightId = mock(async () => ok([existingClaim.id]));
	const upsertTopic = mock(async () => ok(topic));
	const findTopicById = mock(async () => ok(topic));
	const findTopicBySlug = mock(async () => ok(topic));
	const findTopicResolutionLabels = mock(async () => ok([topic.title]));
	const updateTopicCanonicalStatus = mock(async (_topicId: string, canonicalStatus: string) =>
		ok({ ...topic, canonicalStatus, updatedAt: now }),
	);
	const upsertTopicAlias = mock(async (input: { readonly topicId: string }) =>
		ok({
			id: "alias-1",
			source: "system" as const,
			confidence: 1,
			metadata: {},
			createdAt: now,
			updatedAt: now,
			...input,
		}),
	);
	const createTopicPage = mock(async (input: { readonly page: { readonly id?: string } }) =>
		ok({
			topic,
			page: {
				id: "250e8400-e29b-41d4-a716-446655440000",
				...input.page,
				topicId: topic.id,
				version: 1,
				createdAt: now,
			},
			claims: [{ claim: existingClaim, evidence: [existingEvidence] }],
			insights: [
				{ insight: existingInsight, evidence: [existingEvidence], claimIds: [existingClaim.id] },
			],
		}),
	);
	const findTopicPages = mock(async () =>
		ok({
			items: [],
			total: 0,
			limit: 50,
			offset: 0,
			hasMore: false,
		}),
	);
	const findTopicPageById = mock(async () => ok(null));
	const findLatestTopicPageByTopicId = mock(async () => ok(options?.latestTopicPage ?? null));
	const findHighValueTopics = mock(async () =>
		ok({
			items: [topic],
			total: 1,
			limit: 50,
			offset: 0,
			hasMore: false,
		}),
	);
	const updateTopicScoring = mock(
		async (
			_topicId: string,
			input: {
				readonly highValueScore: number;
				readonly highValueSignals: typeof topic.highValueSignals;
				readonly isHighValue: boolean;
				readonly staleReason?: string | null;
			},
		) =>
			ok({
				...topic,
				highValueScore: input.highValueScore,
				highValueSignals: input.highValueSignals,
				isHighValue: input.isHighValue,
				...(input.staleReason !== undefined ? { staleReason: input.staleReason } : {}),
				updatedAt: now,
			}),
	);
	const updateTopicRefreshState = mock(
		async (input: {
			readonly freshnessStatus: "fresh" | "stale" | "refreshing" | "failed";
			readonly staleReason?: string | null;
			readonly staleSince?: Date | null;
			readonly lastRefreshAt?: Date | null;
			readonly lastRefreshReason?: string | null;
			readonly nextRefreshAfter?: Date | null;
		}) =>
			ok({
				...topic,
				freshnessStatus: input.freshnessStatus,
				...(input.staleReason !== undefined ? { staleReason: input.staleReason } : {}),
				...(input.staleSince !== undefined ? { staleSince: input.staleSince } : {}),
				...(input.lastRefreshAt !== undefined ? { lastRefreshAt: input.lastRefreshAt } : {}),
				...(input.lastRefreshReason !== undefined
					? { lastRefreshReason: input.lastRefreshReason }
					: {}),
				...(input.nextRefreshAfter !== undefined
					? { nextRefreshAfter: input.nextRefreshAfter }
					: {}),
				updatedAt: now,
			}),
	);
	const findClaimById = mock(async (claimId: string) => {
		if (claimId === existingClaim.id) return ok(existingClaim);
		if (claimId === targetClaim.id) return ok(targetClaim);
		return ok(null);
	});
	const updateClaimTrustState = mock(async (input: { readonly trustState: ClaimTrustState }) =>
		ok({
			claim: {
				...existingClaim,
				trustState: input.trustState,
				updatedAt: now,
			},
			event: {
				id: "b50e8400-e29b-41d4-a716-446655440000",
				claimId: existingClaim.id,
				eventType: "trust_state_changed" as const,
				actorId: "owner",
				previousTrustState: existingClaim.trustState,
				newTrustState: input.trustState,
				mergedFromClaimId: null,
				mergedIntoClaimId: null,
				reason: "Marked reviewed.",
				metadata: {},
				createdAt: now,
			},
		}),
	);
	const mergeClaimsRepo = mock(async () =>
		ok({
			sourceClaim: {
				...existingClaim,
				trustState: "deprecated" as const,
				updatedAt: now,
			},
			targetClaim,
			event: {
				id: "b50e8400-e29b-41d4-a716-446655440001",
				claimId: existingClaim.id,
				eventType: "claims_merged" as const,
				actorId: "owner",
				previousTrustState: existingClaim.trustState,
				newTrustState: "deprecated" as const,
				mergedFromClaimId: existingClaim.id,
				mergedIntoClaimId: targetClaim.id,
				reason: "Duplicate Claim merged.",
				metadata: { addedEvidenceLinks: 1 },
				createdAt: now,
			},
			addedEvidenceLinks: 1,
			addedInsightLinks: 1,
		}),
	);
	const findClaimReviewEvents = mock(async () =>
		ok([
			{
				id: "b50e8400-e29b-41d4-a716-446655440000",
				claimId: existingClaim.id,
				eventType: "trust_state_changed" as const,
				actorId: "owner",
				previousTrustState: "supported" as const,
				newTrustState: "reviewed" as const,
				mergedFromClaimId: null,
				mergedIntoClaimId: null,
				reason: "Marked reviewed.",
				metadata: {},
				createdAt: now,
			},
		]),
	);
	const topicAnchorOutput = options?.topicAnchorDecision ?? {
		shouldFreeze: false,
		canonicalLabel: "Source Profiles",
		anchorRole: "needs_more_context",
		confidence: 0.78,
		rationale: "Source Profiles needs more recurring support before becoming a frozen anchor.",
		appliedRules: ["needs-more-context"],
		suggestedAliases: [],
	};
	const topicPageOutput = {
		summary:
			"Source Profiles are policy records that determine how safely collected material can support synthesis.",
		keyPoints: [
			{
				text: "Source Profiles control synthesis eligibility.",
				claimIds: [existingClaim.id],
				evidenceIds: [existingEvidence.id],
			},
			{
				text: "This ungrounded point should be discarded.",
				claimIds: ["650e8400-e29b-41d4-a716-446655440066"],
				evidenceIds: ["750e8400-e29b-41d4-a716-446655440066"],
			},
		],
		relatedTopics: ["Gap Queue"],
	};
	const insightOutput = options?.llmInsightOutput ?? {
		examples: options?.llmInsights?.examples ?? [
			{
				text: "Source Profiles are the control point for synthesis eligibility.",
				confidence: 0.9,
				topicLabels: ["source profiles"],
				claimStatements: [existingClaim.statement],
				evidence: [
					{
						excerpt: "Source Profiles control whether content can support synthesis.",
						confidence: 0.95,
					},
				],
			},
		],
		openQuestions: options?.llmInsights?.openQuestions ?? [
			{
				question: "How should partial profiles recover missing source text?",
				rationale: "The source identifies unresolved recovery work.",
				confidence: 0.82,
				topicLabels: ["source gaps"],
				evidence: [
					{
						excerpt:
							"The source raises an unresolved question about how partial profiles should recover missing source text.",
						confidence: 0.86,
					},
				],
			},
		],
		tensions: options?.llmInsights?.tensions ?? [
			{
				summary: "Faster synthesis competes with stricter provenance review.",
				tensionKind: "tradeoff",
				frameA: "Faster synthesis",
				frameB: "Stricter provenance review",
				confidence: 0.88,
				claimStatements: [existingClaim.statement],
				evidence: [
					{
						excerpt:
							"The source frames a trade-off between faster synthesis and stricter provenance review.",
						confidence: 0.9,
					},
				],
			},
		],
	};
	const claimOutput = {
		claims: options?.llmClaims ?? [
			{
				statement: existingClaim.statement,
				confidence: 0.92,
				topicLabels: ["synthesis"],
				evidence: [
					{
						excerpt: "Source Profiles control whether content can support synthesis.",
						confidence: 0.95,
					},
				],
			},
		],
	};
	const modelOutputByMaxTokens = new Map<number, unknown>([
		[900, topicAnchorOutput],
		[2200, topicPageOutput],
		[2400, insightOutput],
	]);
	const generateJSON = mock(async (messages: unknown, request: { readonly maxTokens?: number }) => {
		const decisionOutput = selectDecisionServiceOutput(messages, options);
		return ok({
			data: decisionOutput ?? modelOutputByMaxTokens.get(request.maxTokens ?? 0) ?? claimOutput,
			model: "test-model",
			usage: {
				promptTokens: 100,
				completionTokens: 40,
				totalTokens: 140,
				cost: 0.001,
			},
		});
	});
	const createAiUsage = mock(async (input: { readonly operation: string }) =>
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
			documentId: currentDocument.id,
			runId: null,
			latencyMs: null,
			cached: false,
			createdAt: now,
		}),
	);

	return {
		deps: {
			documentRepo: { findById } as unknown as IDocumentRepository,
			sourceProfileRepo: { findByDocumentId } as unknown as ISourceProfileRepository,
			synthesisRepo: {
				upsertTopic,
				findTopicById,
				findTopicBySlug,
				findTopicResolutionLabels,
				findTopicPages,
				findLatestTopicPageByTopicId,
				findTopicPageById,
				findHighValueTopics,
				updateTopicCanonicalStatus,
				upsertTopicAlias,
				updateTopicScoring,
				updateTopicRefreshState,
				createTopicPage,
				createExtraction,
				createInsightExtraction,
				findClaims,
				findInsights,
				findClaimById,
				updateClaimTrustState,
				mergeClaims: mergeClaimsRepo,
				findClaimReviewEvents,
				findEvidenceByClaimId,
				findEvidenceByInsightId,
				findClaimIdsByInsightId,
			} as unknown as ISynthesisRepository,
			aiUsageRepo: {
				create: createAiUsage,
			} as unknown as IAiUsageRepository,
			llmClient: {
				generateJSON,
			},
			...(options?.enableDecisionService === true && {
				decisionRecordRepo: createDecisionRecordRepo(),
			}),
		},
		findById,
		findByDocumentId,
		createExtraction,
		createInsightExtraction,
		findClaims,
		findInsights,
		findEvidenceByClaimId,
		findEvidenceByInsightId,
		findClaimIdsByInsightId,
		upsertTopic,
		findTopicBySlug,
		findTopicResolutionLabels,
		updateTopicCanonicalStatus,
		upsertTopicAlias,
		topic,
		existingClaim,
		existingEvidence,
		existingInsight,
		createTopicPage,
		findLatestTopicPageByTopicId,
		findHighValueTopics,
		updateTopicScoring,
		updateTopicRefreshState,
		findClaimById,
		updateClaimTrustState,
		mergeClaimsRepo,
		findClaimReviewEvents,
		generateJSON,
		createAiUsage,
	};
}

function selectDecisionServiceOutput(
	messages: unknown,
	options: Parameters<typeof createDeps>[0],
): unknown | null {
	const items = Array.isArray(messages)
		? (messages as readonly { readonly content?: unknown }[])
		: [];
	const system = String(items[0]?.content ?? "");
	if (!system.includes("Decision Service")) return null;
	const user = String(items[1]?.content ?? "");
	if (user.includes("frozen superset anchor")) {
		return (
			options?.topicAnchorResolutionDecision ?? {
				shouldFreeze: false,
				canonicalLabel: "Source Profiles",
				anchorRole: "transient_topic",
				confidence: 0.82,
				rationale: "The topic is not yet a durable superset anchor.",
			}
		);
	}
	if (user.includes("refresh this Topic Page")) {
		return (
			options?.topicRefreshMaterialityDecision ?? {
				shouldRefresh: true,
				materialityScore: 0.8,
				refreshReason: "New evidence materially changes the Topic Page.",
				confidence: 0.84,
				rationale: "The new claims alter the topic summary.",
			}
		);
	}
	return null;
}

function createDecisionRecordRepo(): IDecisionRecordRepository {
	return {
		create: mock(async (input: NewDecisionRecord) => ok(makeDecisionRecord(input))),
	} as unknown as IDecisionRecordRepository;
}

function makeDecisionRecord(input: NewDecisionRecord): DecisionRecord {
	return {
		id: "decision-1",
		output: input.output ?? null,
		confidence: input.confidence ?? null,
		rationale: input.rationale ?? null,
		errorMessage: input.errorMessage ?? null,
		documentId: input.documentId ?? null,
		runId: input.runId ?? null,
		correlationId: input.correlationId ?? null,
		inputTokens: input.inputTokens ?? null,
		outputTokens: input.outputTokens ?? null,
		totalTokens: input.totalTokens ?? null,
		latencyMs: input.latencyMs ?? null,
		createdAt: now,
		...input,
	};
}

function createLatestTopicPageFixture(
	fixtures: Pick<
		ReturnType<typeof createDeps>,
		"topic" | "existingClaim" | "existingEvidence" | "existingInsight"
	>,
	generationInputHash = "old-input-hash",
) {
	const { topic, existingClaim, existingEvidence, existingInsight } = fixtures;
	const sourceQualityStatus = {
		totalClaims: 1,
		supportedClaims: 1,
		reviewedClaims: 0,
		weakClaims: 0,
		conflictedClaims: 0,
		deprecatedClaims: 0,
		evidenceCount: 1,
		incompleteSourceCount: 0,
		limitedSourceCount: 0,
		sourceProfileIds: [existingEvidence.sourceProfileId],
		warnings: [],
	};
	return {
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
				sourceQuality: sourceQualityStatus,
			},
			renderedMarkdown: "# Source Profiles\n",
			sourceQualityStatus,
			modelId: "test-model",
			promptVersion: "topic-page-generation-v1",
			generationTrigger: "on_demand" as const,
			refreshReason: "Generated on demand.",
			previousPageId: null,
			generationInputHash,
			generatedAt: new Date("2026-06-20T00:00:00Z"),
			createdAt: new Date("2026-06-20T00:00:00Z"),
		},
		claims: [{ claim: existingClaim, evidence: [existingEvidence] }],
		insights: [
			{ insight: existingInsight, evidence: [existingEvidence], claimIds: [existingClaim.id] },
		],
	};
}

describe("Synthesis use cases", () => {
	test("extracts grounded Claims and records Evidence provenance", async () => {
		const { deps, createExtraction, createAiUsage } = createDeps({ persistedClaims: [] });

		const result = await extractClaimsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("created");
		expect(result.value.claimsCreated).toBe(1);
		expect(result.value.evidenceCreated).toBe(1);
		expect(result.value.claims[0]?.claim.trustState).toBe("supported");
		expect(result.value.claims[0]?.evidence[0]?.location).toEqual({
			kind: "text_offset",
			charStart: 0,
			charEnd: 62,
		});
		expect(createAiUsage).toHaveBeenCalledWith(
			expect.objectContaining({
				operation: "claim_extraction_and_evidence_linking",
				totalTokens: 140,
				documentId: document.id,
			}),
		);
		expect(createExtraction).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({
					claim: expect.objectContaining({
						sourceProfileId: sourceProfile.id,
						sourceCoverage: expect.objectContaining({
							claimPolicy: "full_synthesis",
							evidenceCount: 1,
							weakened: false,
						}),
					}),
				}),
			]),
		);
	});

	test("falls back to the task default model when claim extraction is content-filtered", async () => {
		const setup = createDeps({ persistedClaims: [] });
		const selectedModel = "openai/gpt-5.6-luna";
		const successfulGenerate = setup.generateJSON;
		const generateJSON = mock(
			async (
				messages: unknown,
				request: { readonly model: string; readonly maxTokens?: number },
			) => {
				if (request.model === selectedModel) {
					return err({
						code: "LLM_PARSE_ERROR" as const,
						message: "Response blocked by provider policy.",
						finishReason: "content_filter" as const,
					});
				}
				return successfulGenerate(messages, request);
			},
		);
		const result = await extractClaimsForDocument(
			{ documentId: document.id },
			{
				...setup.deps,
				llmClient: { generateJSON },
				aiModelSettingsRepo: {
					findByTaskKey: mock(async () =>
						ok({
							taskKey: "claim_extraction",
							modelId: selectedModel,
							updatedAt: now,
						}),
					),
				} as never,
			},
		);

		expect(result.ok).toBe(true);
		expect(generateJSON.mock.calls.map((call) => call[1]?.model)).toEqual([
			selectedModel,
			"google/gemini-3-flash-preview",
		]);
	});

	test("does not append a Claim that already exists for the source", async () => {
		const { deps, createExtraction } = createDeps();

		const result = await extractClaimsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("empty");
		expect(result.value.claimsCreated).toBe(0);
		expect(result.value.skippedClaims).toBe(1);
		expect(createExtraction).not.toHaveBeenCalled();
	});

	test("skips the Claim LLM when the extraction input is already current", async () => {
		const firstRun = createDeps({ persistedClaims: [] });
		await extractClaimsForDocument({ documentId: document.id }, firstRun.deps);
		const firstDraft = firstRun.createExtraction.mock.calls[0]?.[0]?.[0];
		expect(firstDraft).toBeDefined();

		const rerun = createDeps({
			persistedClaims: [
				{
					...firstRun.existingClaim,
					metadata: firstDraft?.claim.metadata ?? {},
				},
			],
		});
		const result = await extractClaimsForDocument({ documentId: document.id }, rerun.deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("empty");
		expect(result.value.aiUsageId).toBeNull();
		expect(result.value.reason).toContain("already current");
		expect(rerun.generateJSON).not.toHaveBeenCalled();
	});

	test("weakens Claims when Source Profile coverage is limited", async () => {
		const { deps } = createDeps({
			persistedClaims: [],
			profile: {
				...sourceProfile,
				completeness: "partial",
				trust: "limited",
				claimPolicy: "limited_synthesis",
				missingMaterial: ["full_source_text"],
			},
		});

		const result = await extractClaimsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.weakened).toBe(true);
		expect(result.value.claims[0]?.claim.trustState).toBe("weak");
		expect(result.value.claims[0]?.claim.sourceCoverage.weakened).toBe(true);
	});

	test("skips Claims whose Evidence cannot be traced to source text", async () => {
		const { deps, createExtraction } = createDeps({
			llmClaims: [
				{
					statement: "Unsupported generated claim.",
					confidence: 0.9,
					evidence: [
						{
							excerpt: "This sentence does not exist in the source.",
							confidence: 0.9,
						},
					],
				},
			],
		});

		const result = await extractClaimsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("empty");
		expect(result.value.skippedClaims).toBe(1);
		expect(result.value.skippedEvidence).toBe(1);
		expect(createExtraction).not.toHaveBeenCalled();
	});

	test("allows non-verbatim evidence references for transcript-only video sources", async () => {
		const transcriptDocument: Document = {
			...document,
			id: "video-doc-1",
			category: "video",
			modality: "video",
			content:
				"Agents are changing the software delivery loop. Deployment bottlenecks still matter when building gets faster.",
		};
		const transcriptProfile: SourceProfile = {
			...sourceProfile,
			id: "550e8400-e29b-41d4-a716-4466554400aa",
			documentId: transcriptDocument.id,
			completeness: "transcript_only",
			trust: "limited",
			claimPolicy: "limited_synthesis",
			availableMaterial: ["metadata", "transcript"],
			missingMaterial: ["full_source_text"],
		};
		const { deps } = createDeps({
			document: transcriptDocument,
			profile: transcriptProfile,
			persistedClaims: [],
			llmClaims: [
				{
					statement: "Agentic workflows are changing software delivery.",
					confidence: 0.9,
					topicLabels: ["agentic workflows"],
					evidence: [
						{
							excerpt: "Agentic workflows are changing how software gets delivered.",
							confidence: 0.88,
						},
					],
				},
			],
		});

		const result = await extractClaimsForDocument({ documentId: transcriptDocument.id }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("created");
		expect(result.value.claimsCreated).toBe(1);
		expect(result.value.skippedEvidence).toBe(0);
		expect(result.value.claims[0]?.evidence[0]?.location).toEqual(
			expect.objectContaining({
				kind: "reference",
				locator: "transcript-generated-excerpt",
				url: transcriptDocument.url,
			}),
		);
		expect(result.value.claims[0]?.evidence[0]?.metadata).toEqual(
			expect.objectContaining({
				evidenceLocationPolicy: "transcript_reference_fallback",
				evidenceTraceability: "non_verbatim_transcript_excerpt",
			}),
		);
	});

	test("refuses extraction when Source Profile forbids Claims", async () => {
		const { deps, generateJSON, createAiUsage } = createDeps({
			profile: {
				...sourceProfile,
				completeness: "metadata_only",
				trust: "unknown",
				claimPolicy: "metadata_only",
				processingPolicy: {
					...sourceProfile.processingPolicy,
					canUseForSynthesis: false,
				},
			},
		});

		const result = await extractClaimsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("refused");
		expect(result.value.claimsCreated).toBe(0);
		expect(generateJSON).not.toHaveBeenCalled();
		expect(createAiUsage).not.toHaveBeenCalled();
	});

	test("extracts Examples, Open Questions, and Tensions with provenance", async () => {
		const { deps, createInsightExtraction, createAiUsage } = createDeps({
			persistedInsights: [],
		});

		const result = await extractSynthesisInsightsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("created");
		expect(result.value.examplesCreated).toBe(1);
		expect(result.value.openQuestionsCreated).toBe(1);
		expect(result.value.tensionsCreated).toBe(1);
		expect(result.value.evidenceCreated).toBe(3);
		expect(result.value.insights[0]?.claimIds).toEqual(["650e8400-e29b-41d4-a716-446655440099"]);
		expect(createAiUsage).toHaveBeenCalledWith(
			expect.objectContaining({
				operation: "example_question_tension_extraction",
				documentId: document.id,
			}),
		);
		expect(createInsightExtraction).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({
					insight: expect.objectContaining({
						insightType: "tension",
						tensionKind: "tradeoff",
						modelId: "test-model",
						promptVersion: "synthesis-insight-extraction-v1",
						sourceCoverage: expect.objectContaining({
							evidenceCount: 1,
							weakened: false,
						}),
					}),
					claimIds: ["650e8400-e29b-41d4-a716-446655440099"],
				}),
			]),
		);
	});

	test("falls back to the task default model when insight extraction is content-filtered", async () => {
		const setup = createDeps({ persistedInsights: [] });
		const selectedModel = "openai/gpt-5.6-luna";
		const successfulGenerate = setup.generateJSON;
		const generateJSON = mock(
			async (
				messages: unknown,
				request: { readonly model: string; readonly maxTokens?: number },
			) => {
				if (request.model === selectedModel) {
					return err({
						code: "LLM_PARSE_ERROR" as const,
						message: "Response blocked by provider policy.",
						finishReason: "content_filter" as const,
					});
				}
				return successfulGenerate(messages, request);
			},
		);
		const result = await extractSynthesisInsightsForDocument(
			{ documentId: document.id },
			{
				...setup.deps,
				llmClient: { generateJSON },
				aiModelSettingsRepo: {
					findByTaskKey: mock(async () =>
						ok({
							taskKey: "synthesis_insight_extraction",
							modelId: selectedModel,
							updatedAt: now,
						}),
					),
				} as never,
			},
		);

		expect(result.ok).toBe(true);
		expect(generateJSON.mock.calls.map((call) => call[1]?.model)).toEqual([
			selectedModel,
			"google/gemini-3-flash-preview",
		]);
	});

	test("does not append an Insight that already exists for the source", async () => {
		const { deps, createInsightExtraction } = createDeps();

		const result = await extractSynthesisInsightsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("created");
		expect(result.value.examplesCreated).toBe(0);
		expect(result.value.openQuestionsCreated).toBe(1);
		expect(result.value.tensionsCreated).toBe(1);
		expect(result.value.skippedInsights).toBe(1);
		expect(createInsightExtraction).toHaveBeenCalledWith(
			expect.not.arrayContaining([
				expect.objectContaining({
					insight: expect.objectContaining({ insightType: "example" }),
				}),
			]),
		);
	});

	test("skips the Insight LLM when the extraction input is already current", async () => {
		const firstRun = createDeps({ persistedInsights: [] });
		await extractSynthesisInsightsForDocument({ documentId: document.id }, firstRun.deps);
		const firstDraft = firstRun.createInsightExtraction.mock.calls[0]?.[0]?.[0];
		expect(firstDraft).toBeDefined();

		const rerun = createDeps({
			persistedInsights: [
				{
					...firstRun.existingInsight,
					metadata: firstDraft?.insight.metadata ?? {},
				},
			],
		});
		const result = await extractSynthesisInsightsForDocument(
			{ documentId: document.id },
			rerun.deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("empty");
		expect(result.value.aiUsageId).toBeNull();
		expect(result.value.reason).toContain("already current");
		expect(rerun.generateJSON).not.toHaveBeenCalled();
	});

	test("deduplicates legacy Claims before linking new Insights", async () => {
		const fixtures = createDeps();
		const duplicateClaim = {
			...fixtures.existingClaim,
			id: "650e8400-e29b-41d4-a716-446655440088",
		};
		const { deps, createInsightExtraction } = createDeps({
			persistedClaims: [fixtures.existingClaim, duplicateClaim],
			persistedInsights: [],
		});

		const result = await extractSynthesisInsightsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		expect(createInsightExtraction).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({
					claimIds: [fixtures.existingClaim.id],
				}),
			]),
		);
	});

	test("deduplicates claim links that differ only by UUID casing", async () => {
		const { deps, createInsightExtraction } = createDeps({
			persistedInsights: [],
			llmInsights: {
				examples: [
					{
						text: "Source Profiles are the control point for synthesis eligibility.",
						confidence: 0.9,
						topicLabels: ["source profiles"],
						claimIds: [existingClaimId.toUpperCase()],
						claimStatements: ["Source Profiles control synthesis eligibility."],
						evidence: [
							{
								excerpt: "Source Profiles control whether content can support synthesis.",
								confidence: 0.95,
							},
						],
					},
				],
				openQuestions: [],
				tensions: [],
			},
		});

		const result = await extractSynthesisInsightsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		expect(createInsightExtraction).toHaveBeenCalledWith([
			expect.objectContaining({ claimIds: [existingClaimId] }),
		]);
	});

	test("drops hallucinated claim IDs before persisting insight links", async () => {
		const hallucinatedClaimId = "228fd0f3-a7fc-4e04-9d3c-ab8b8dfd18c2";
		const { deps, createInsightExtraction } = createDeps({
			persistedInsights: [],
			llmInsights: {
				examples: [
					{
						text: "Source Profiles are the control point for synthesis eligibility.",
						confidence: 0.9,
						topicLabels: ["source profiles"],
						claimIds: [hallucinatedClaimId],
						claimStatements: ["Source Profiles control synthesis eligibility."],
						evidence: [
							{
								excerpt: "Source Profiles control whether content can support synthesis.",
								confidence: 0.95,
							},
						],
					},
				],
				openQuestions: [],
				tensions: [],
			},
		});

		const result = await extractSynthesisInsightsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		expect(createInsightExtraction).toHaveBeenCalledWith([
			expect.objectContaining({ claimIds: [existingClaimId] }),
		]);
	});

	test("treats missing Insight arrays from the LLM as empty arrays", async () => {
		const { deps, createInsightExtraction } = createDeps({
			llmInsightOutput: {
				openQuestions: [],
				tensions: [],
			},
		});

		const result = await extractSynthesisInsightsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("empty");
		expect(result.value.examplesCreated).toBe(0);
		expect(result.value.openQuestionsCreated).toBe(0);
		expect(result.value.tensionsCreated).toBe(0);
		expect(createInsightExtraction).not.toHaveBeenCalled();
	});

	test("skips Tension candidates caused by data-quality concerns", async () => {
		const { deps, createInsightExtraction } = createDeps({
			llmInsights: {
				examples: [],
				openQuestions: [],
				tensions: [
					{
						summary: "Transcript glitch appears to contradict itself.",
						tensionKind: "contradiction",
						frameA: "Unreadable transcript fragment",
						frameB: "Different unreadable transcript fragment",
						dataQualityConcern: true,
						confidence: 0.91,
						evidence: [
							{
								excerpt:
									"The source frames a trade-off between faster synthesis and stricter provenance review.",
								confidence: 0.9,
							},
						],
					},
				],
			},
		});

		const result = await extractSynthesisInsightsForDocument({ documentId: document.id }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("empty");
		expect(result.value.skippedTensions).toBe(1);
		expect(result.value.tensionsCreated).toBe(0);
		expect(createInsightExtraction).not.toHaveBeenCalled();
	});

	test("reviews Claim trust state with audit metadata", async () => {
		const { deps, updateClaimTrustState } = createDeps();

		const result = await reviewClaimTrustState(
			{
				claimId: existingClaimId,
				trustState: "reviewed",
				actorId: "owner",
				reason: "Owner verified the evidence.",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.claim.trustState).toBe("reviewed");
		expect(updateClaimTrustState).toHaveBeenCalledWith(
			expect.objectContaining({
				claimId: existingClaimId,
				trustState: "reviewed",
				actorId: "owner",
				reason: "Owner verified the evidence.",
				metadata: { source: "claim_review" },
			}),
		);
	});

	test("rejects invalid Claim trust-state transitions before persistence", async () => {
		const { deps, updateClaimTrustState } = createDeps();

		const result = await reviewClaimTrustState(
			{
				claimId: existingClaimId,
				trustState: "supported",
				actorId: "owner",
			},
			deps,
		);

		expect(result.ok).toBe(false);
		expect(updateClaimTrustState).not.toHaveBeenCalled();
	});

	test("merges duplicate Claims through the repository review workflow", async () => {
		const { deps, mergeClaimsRepo } = createDeps();

		const result = await mergeClaims(
			{
				sourceClaimId: existingClaimId,
				targetClaimId,
				actorId: "owner",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.sourceClaim.trustState).toBe("deprecated");
		expect(result.value.addedEvidenceLinks).toBe(1);
		expect(result.value.addedInsightLinks).toBe(1);
		expect(mergeClaimsRepo).toHaveBeenCalledWith(
			expect.objectContaining({
				sourceClaimId: existingClaimId,
				targetClaimId,
				actorId: "owner",
				reason: "Duplicate Claim merged into canonical Claim.",
				metadata: expect.objectContaining({
					sourceClaimStatement: "Source Profiles control synthesis eligibility.",
					targetClaimStatement: "Source Profiles decide synthesis eligibility.",
				}),
			}),
		);
	});

	test("generates a Topic Page from source-backed Claims and insights", async () => {
		const { deps, findTopicBySlug, createTopicPage, createAiUsage } = createDeps();

		const result = await generateTopicPage({ topicTitle: "Source Profiles" }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("created");
		expect(result.value.claimsUsed).toBe(1);
		expect(result.value.insightsUsed).toBe(1);
		expect(result.value.evidenceUsed).toBe(1);
		expect(result.value.skippedKeyPoints).toBe(1);
		expect(findTopicBySlug).toHaveBeenCalledWith("source-profiles");
		expect(createAiUsage).toHaveBeenCalledWith(
			expect.objectContaining({
				operation: "topic_page_generation",
				documentId: null,
			}),
		);
		expect(createAiUsage).toHaveBeenCalledWith(
			expect.objectContaining({
				operation: "topic_anchor_decision",
				documentId: null,
			}),
		);
		expect(createTopicPage).toHaveBeenCalledWith(
			expect.objectContaining({
				page: expect.objectContaining({
					title: "Source Profiles",
					promptVersion: "topic-page-generation-v1",
					generationTrigger: "on_demand",
					refreshReason: "Generated on demand.",
					previousPageId: null,
					structuredContent: expect.objectContaining({
						keyPoints: [
							expect.objectContaining({
								claimIds: [existingClaimId],
								evidenceIds: ["750e8400-e29b-41d4-a716-446655440000"],
							}),
						],
						exampleIds: ["950e8400-e29b-41d4-a716-446655440000"],
					}),
					sourceQualityStatus: expect.objectContaining({
						totalClaims: 1,
						evidenceCount: 1,
					}),
				}),
				claimLinks: [{ claimId: existingClaimId, position: 0 }],
				insightLinks: [{ insightId: "950e8400-e29b-41d4-a716-446655440000", position: 0 }],
			}),
		);
	});

	test("freezes a Topic Page anchor when the LLM anchor decision approves it", async () => {
		const { deps, topic, updateTopicCanonicalStatus, upsertTopicAlias } = createDeps({
			topicAnchorDecision: {
				shouldFreeze: true,
				canonicalLabel: "Source Profiles",
				anchorRole: "superset_anchor",
				confidence: 0.91,
				rationale:
					"Source Profiles is a stable synthesis concept that can organize narrower source-policy variants.",
				appliedRules: ["broad-scope", "evidence-backed"],
				suggestedAliases: ["Source Policy Profiles"],
			},
		});

		const result = await generateTopicPage({ topicTitle: "Source Profiles" }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.topic?.canonicalStatus).toBe("frozen");
		expect(updateTopicCanonicalStatus).toHaveBeenCalledWith(topic.id, "frozen");
		expect(upsertTopicAlias).toHaveBeenCalledWith(
			expect.objectContaining({
				topicId: topic.id,
				label: "Source Policy Profiles",
				normalizedLabel: "source policy profiles",
				source: "system",
				metadata: expect.objectContaining({
					method: "auto_topic_anchor_v1",
					anchorRole: "superset_anchor",
					confidence: 0.91,
					canonicalLabel: "Source Profiles",
				}),
			}),
		);
	});

	test("marks a Topic Page stale when the current evidence hash changes", async () => {
		const fixtures = createDeps();
		const latestTopicPage = createLatestTopicPageFixture(fixtures, "previous-input-hash");
		const { deps, topic, updateTopicScoring, updateTopicRefreshState } = createDeps({
			latestTopicPage,
		});

		const result = await evaluateTopicFreshness(topic.id, deps, { now });

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.freshnessStatus).toBe("stale");
		expect(result.value.refreshReason).toBe(
			"New or changed Evidence materially changed the Topic Page source set.",
		);
		expect(result.value.isHighValue).toBe(true);
		expect(updateTopicScoring).toHaveBeenCalledWith(
			topic.id,
			expect.objectContaining({
				isHighValue: true,
				staleReason: "New or changed Evidence materially changed the Topic Page source set.",
			}),
		);
		expect(updateTopicRefreshState).toHaveBeenCalledWith(
			expect.objectContaining({
				topicId: topic.id,
				freshnessStatus: "stale",
				staleReason: "New or changed Evidence materially changed the Topic Page source set.",
			}),
		);
	});

	test("refreshes stale High-Value Topic Pages with prior version linkage and AI usage", async () => {
		const fixtures = createDeps();
		const latestTopicPage = createLatestTopicPageFixture(fixtures, "previous-input-hash");
		const {
			deps,
			topic,
			createTopicPage,
			createAiUsage,
			findHighValueTopics,
			updateTopicRefreshState,
		} = createDeps({ latestTopicPage });

		const result = await refreshHighValueTopicPages(
			{ maxTopics: 1, maxEstimatedTokens: 8_000, now },
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.scanned).toBe(1);
		expect(result.value.stale).toBe(1);
		expect(result.value.refreshed).toBe(1);
		expect(result.value.estimatedTokens).toBeGreaterThan(0);
		expect(findHighValueTopics).toHaveBeenCalledWith({ limit: 1, offset: 0 }, { dueBefore: now });
		expect(updateTopicRefreshState).toHaveBeenCalledWith(
			expect.objectContaining({
				topicId: topic.id,
				freshnessStatus: "refreshing",
			}),
		);
		expect(createAiUsage).toHaveBeenCalledWith(
			expect.objectContaining({
				operation: "topic_page_refresh",
				documentId: null,
			}),
		);
		expect(createTopicPage).toHaveBeenCalledWith(
			expect.objectContaining({
				page: expect.objectContaining({
					generationTrigger: "workflow_refresh",
					refreshReason: "New or changed Evidence materially changed the Topic Page source set.",
					previousPageId: latestTopicPage.page.id,
				}),
			}),
		);
	});

	test("skips stale Topic Page refresh when the materiality decision says the change is minor", async () => {
		const fixtures = createDeps();
		const latestTopicPage = createLatestTopicPageFixture(fixtures, "previous-input-hash");
		const { deps, topic, createTopicPage, updateTopicRefreshState } = createDeps({
			latestTopicPage,
			enableDecisionService: true,
			topicRefreshMaterialityDecision: {
				shouldRefresh: false,
				materialityScore: 0.12,
				refreshReason: "The new evidence repeats the existing summary.",
				confidence: 0.87,
				rationale: "No material change to claims, insights, or creator usefulness.",
			},
		});

		const result = await refreshHighValueTopicPages(
			{ maxTopics: 1, maxEstimatedTokens: 8_000, now },
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.refreshed).toBe(0);
		expect(result.value.skippedFresh).toBe(1);
		expect(createTopicPage).not.toHaveBeenCalled();
		expect(updateTopicRefreshState).toHaveBeenCalledWith(
			expect.objectContaining({
				topicId: topic.id,
				freshnessStatus: "fresh",
				staleReason: null,
			}),
		);
	});

	test("skips stale High-Value Topic refreshes that exceed the token budget", async () => {
		const fixtures = createDeps();
		const latestTopicPage = createLatestTopicPageFixture(fixtures, "previous-input-hash");
		const { deps, createTopicPage } = createDeps({ latestTopicPage });

		const result = await refreshHighValueTopicPages(
			{ maxTopics: 1, maxEstimatedTokens: 1_000, now },
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.stale).toBe(1);
		expect(result.value.refreshed).toBe(0);
		expect(result.value.skippedBudget).toBe(1);
		expect(createTopicPage).not.toHaveBeenCalled();
	});

	test("keeps source-quality warnings visible for weak Topic Page sources", async () => {
		const { deps, createTopicPage } = createDeps({
			profile: {
				...sourceProfile,
				completeness: "partial",
				trust: "limited",
				claimPolicy: "limited_synthesis",
				missingMaterial: ["full_source_text"],
			},
		});

		const result = await generateTopicPage({ topicTitle: "Source Profiles" }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("created");
		expect(createTopicPage).toHaveBeenCalledWith(
			expect.objectContaining({
				page: expect.objectContaining({
					sourceQualityStatus: expect.objectContaining({
						incompleteSourceCount: 1,
						limitedSourceCount: 1,
						warnings: expect.arrayContaining([
							"1 Claim(s) come from incomplete Source Profiles.",
							"1 Claim(s) are limited by source-quality policy.",
						]),
					}),
				}),
			}),
		);
	});
});
