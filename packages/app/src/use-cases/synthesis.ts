/**
 * Synthesis Use Cases
 *
 * Coordinates Claim/Evidence extraction from source-backed content while
 * preserving Source Profile policy, exact evidence provenance, and AI usage.
 */

import {
	ClaimTrustState,
	DEFAULT_EVIDENCE_EXTRACTION_METHOD,
	DEFAULT_OPEN_QUESTION_STATUS,
	buildSynthesisSourceCoverage,
	buildTopicPageSourceQualityStatus,
	clampConfidence,
	createReferenceEvidenceLocation,
	evaluateClaimExtractionPolicy,
	evaluateClaimTrustStateTransition,
	evaluateTopicPageFreshness,
	findEvidenceTextLocation,
	inferClaimTrustState,
	isMeaningfulTensionCandidate,
	normalizeTopicLabel,
	scoreHighValueTopic,
	validateTopicPageKeyPointCitations,
} from "@my-second-brain/domain";
import type {
	EvidenceLocation,
	TopicPageKeyPoint,
	TopicPageStructuredContent,
} from "@my-second-brain/domain";
import { err, isErr, ok } from "@my-second-brain/shared";
import type { Result } from "@my-second-brain/shared";
import type { ILLMClient, JSONSchema, LLMMessage, LLMUsage } from "../ports/llm.ts";
import type {
	Claim,
	ClaimMergeResult,
	ClaimReviewEvent,
	ClaimTrustStateUpdateResult,
	ClaimTrustState as ClaimTrustStateValue,
	ClaimWithEvidence,
	DatabaseError,
	Document,
	IAiModelSettingsRepository,
	IAiUsageRepository,
	IDecisionRecordRepository,
	IDocumentRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
	NewClaimWithEvidence,
	NewEvidenceRecord,
	NewSynthesisInsightWithEvidence,
	OpenQuestionStatus,
	PaginatedResult,
	PaginationParams,
	RepositoryResult,
	SourceProfile,
	SynthesisFilters,
	SynthesisInsight,
	SynthesisInsightFilters,
	SynthesisInsightType,
	SynthesisInsightWithEvidence,
	TensionKind,
	Topic,
	TopicPageGenerationTrigger,
	TopicPageListItem,
	TopicPageWithContent,
} from "../ports/repositories.ts";
import { getAiModelTaskDefinition, resolveAiModelForTask } from "./ai-model-settings.ts";
import { runDecision } from "./decision-service.ts";
import {
	type AutoFreezeTopicAnchorResult,
	type TopicAnchorDecision,
	autoFreezeTopicAnchor,
	resolveTopicLabel,
} from "./topic-resolution.ts";

export interface SynthesisExtractionDeps {
	readonly documentRepo: IDocumentRepository;
	readonly sourceProfileRepo: ISourceProfileRepository;
	readonly synthesisRepo: ISynthesisRepository;
	readonly aiUsageRepo: IAiUsageRepository;
	readonly llmClient: ILLMClient;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
}

export interface SynthesisReadDeps {
	readonly synthesisRepo: ISynthesisRepository;
}

export interface TopicPageGenerationDeps {
	readonly synthesisRepo: ISynthesisRepository;
	readonly aiUsageRepo: IAiUsageRepository;
	readonly llmClient: ILLMClient;
	readonly decisionRecordRepo?: IDecisionRecordRepository;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
}

export interface ExtractClaimsForDocumentInput {
	readonly documentId: string;
	readonly maxClaims?: number;
	readonly promptVersion?: string;
}

export interface ExtractSynthesisInsightsForDocumentInput {
	readonly documentId: string;
	readonly maxInsights?: number;
	readonly promptVersion?: string;
}

export interface SynthesisListInput extends PaginationParams {
	readonly filters?: SynthesisFilters;
}

export interface SynthesisInsightListInput extends PaginationParams {
	readonly filters?: SynthesisInsightFilters;
}

export interface ReviewClaimTrustStateInput {
	readonly claimId: string;
	readonly trustState: ClaimTrustStateValue;
	readonly actorId: string;
	readonly reason?: string;
}

export interface MergeClaimsInput {
	readonly sourceClaimId: string;
	readonly targetClaimId: string;
	readonly actorId: string;
	readonly reason?: string;
}

export interface GenerateTopicPageInput {
	readonly topicId?: string;
	readonly topicTitle?: string;
	readonly promptVersion?: string;
	readonly maxClaims?: number;
	readonly maxInsights?: number;
	readonly generationTrigger?: TopicPageGenerationTrigger;
	readonly refreshReason?: string;
	readonly nextRefreshAfter?: Date | null;
}

export interface TopicPageListInput extends PaginationParams {
	readonly search?: string;
	readonly highValue?: boolean;
	readonly topicId?: string;
	readonly stale?: boolean;
}

export interface TopicPageGenerationResult {
	readonly status: "created" | "empty";
	readonly topic: Topic | null;
	readonly page: TopicPageWithContent | null;
	readonly reason: string;
	readonly claimsUsed: number;
	readonly insightsUsed: number;
	readonly evidenceUsed: number;
	readonly skippedKeyPoints: number;
	readonly aiUsageId: string | null;
}

export interface TopicFreshnessResult {
	readonly topic: Topic;
	readonly latestPage: TopicPageWithContent | null;
	readonly freshnessStatus: "fresh" | "stale";
	readonly refreshReason: string;
	readonly currentInputHash: string;
	readonly highValueScore: number;
	readonly isHighValue: boolean;
	readonly estimatedTokens: number;
	readonly currentClaimSummaries: readonly string[];
	readonly currentInsightSummaries: readonly string[];
}

export interface RefreshHighValueTopicPagesInput {
	readonly maxTopics?: number;
	readonly maxEstimatedTokens?: number;
	readonly minRefreshIntervalHours?: number;
	readonly now?: Date;
}

export interface RefreshHighValueTopicPagesResult {
	readonly scanned: number;
	readonly stale: number;
	readonly refreshed: number;
	readonly skippedFresh: number;
	readonly skippedBudget: number;
	readonly skippedEmpty: number;
	readonly failed: number;
	readonly pending: number;
	readonly hasMore: boolean;
	readonly estimatedTokens: number;
	readonly aiUsageIds: readonly string[];
	readonly refreshedTopicIds: readonly string[];
}

export interface SynthesisExtractionResult {
	readonly status: "created" | "empty" | "refused";
	readonly documentId: string;
	readonly sourceProfileId: string | null;
	readonly reason: string;
	readonly weakened: boolean;
	readonly claimsCreated: number;
	readonly evidenceCreated: number;
	readonly skippedClaims: number;
	readonly skippedEvidence: number;
	readonly claims: readonly ClaimWithEvidence[];
	readonly aiUsageId: string | null;
}

export interface SynthesisInsightExtractionResult {
	readonly status: "created" | "empty" | "refused";
	readonly documentId: string;
	readonly sourceProfileId: string | null;
	readonly reason: string;
	readonly weakened: boolean;
	readonly examplesCreated: number;
	readonly openQuestionsCreated: number;
	readonly tensionsCreated: number;
	readonly evidenceCreated: number;
	readonly skippedInsights: number;
	readonly skippedEvidence: number;
	readonly skippedTensions: number;
	readonly insights: readonly SynthesisInsightWithEvidence[];
	readonly aiUsageId: string | null;
}

interface ClaimExtractionModelOutput {
	readonly claims: readonly ClaimExtractionCandidate[];
}

interface ClaimExtractionCandidate {
	readonly statement: string;
	readonly confidence: number;
	readonly topicLabels?: readonly string[];
	readonly evidence: readonly EvidenceExtractionCandidate[];
}

interface EvidenceExtractionCandidate {
	readonly excerpt: string;
	readonly confidence: number;
	readonly locator?: string;
}

interface InsightExtractionModelOutput {
	readonly examples: readonly ExampleExtractionCandidate[];
	readonly openQuestions: readonly OpenQuestionExtractionCandidate[];
	readonly tensions: readonly TensionExtractionCandidate[];
}

interface BaseInsightExtractionCandidate {
	readonly confidence: number;
	readonly topicLabels?: readonly string[];
	readonly evidence: readonly EvidenceExtractionCandidate[];
	readonly claimIds?: readonly string[];
	readonly claimStatements?: readonly string[];
}

interface ExampleExtractionCandidate extends BaseInsightExtractionCandidate {
	readonly text: string;
}

interface OpenQuestionExtractionCandidate extends BaseInsightExtractionCandidate {
	readonly question: string;
	readonly rationale?: string;
}

interface TensionExtractionCandidate extends BaseInsightExtractionCandidate {
	readonly summary: string;
	readonly tensionKind: TensionKind;
	readonly frameA: string;
	readonly frameB: string;
	readonly dataQualityConcern?: boolean;
}

interface TopicPageModelOutput {
	readonly summary: string;
	readonly keyPoints: readonly TopicPageKeyPoint[];
	readonly relatedTopics?: readonly string[];
}

interface TopicAnchorDecisionModelOutput {
	readonly shouldFreeze: boolean;
	readonly canonicalLabel: string;
	readonly anchorRole: string;
	readonly confidence: number;
	readonly rationale: string;
	readonly appliedRules: readonly string[];
	readonly suggestedAliases?: readonly string[];
}

interface SourceMaterial {
	readonly text: string;
	readonly materialType: "content" | "html_content" | "summary";
	readonly truncated: boolean;
}

interface NormalizedExtractionInput {
	readonly documentId: string;
	readonly maxClaims: number;
	readonly promptVersion: string;
}

interface NormalizedInsightExtractionInput {
	readonly documentId: string;
	readonly maxInsights: number;
	readonly promptVersion: string;
}

interface NormalizedTopicPageInput {
	readonly topicId?: string;
	readonly topicTitle?: string;
	readonly promptVersion: string;
	readonly maxClaims: number;
	readonly maxInsights: number;
	readonly generationTrigger: TopicPageGenerationTrigger;
	readonly refreshReason: string;
	readonly nextRefreshAfter?: Date | null;
}

interface NormalizedTopicPageIdentity {
	readonly topicId?: string;
	readonly topicTitle?: string;
}

interface NormalizedTopicPageContextLimits {
	readonly maxClaims: number;
	readonly maxInsights: number;
}

interface NormalizedTopicPageRefreshMetadata {
	readonly generationTrigger: TopicPageGenerationTrigger;
	readonly refreshReason: string;
	readonly nextRefreshAfter?: Date | null;
}

interface NormalizedTopicFreshnessOptions {
	readonly topicId: string;
	readonly maxAgeDays: number;
	readonly now?: Date;
}

interface NormalizedRefreshHighValueTopicPagesInput {
	readonly maxTopics: number;
	readonly maxEstimatedTokens: number;
	readonly minRefreshIntervalHours: number;
	readonly now: Date;
}

interface TopicRefreshRunBudget {
	readonly estimatedTokens: number;
	readonly maxEstimatedTokens: number;
	readonly minRefreshIntervalHours: number;
	readonly now: Date;
}

interface TopicRefreshRunCounters {
	scanned: number;
	stale: number;
	refreshed: number;
	skippedFresh: number;
	skippedBudget: number;
	skippedEmpty: number;
	failed: number;
	pending: number;
	hasMore: boolean;
	estimatedTokens: number;
	aiUsageIds: string[];
	refreshedTopicIds: string[];
}

type TopicRefreshCandidateOutcome =
	| { readonly kind: "fresh"; readonly stale: false }
	| { readonly kind: "budget"; readonly stale: true }
	| { readonly kind: "deferred"; readonly stale: true }
	| { readonly kind: "failed"; readonly stale: boolean }
	| { readonly kind: "empty"; readonly stale: true; readonly refreshStateFailed: boolean }
	| {
			readonly kind: "refreshed";
			readonly stale: true;
			readonly estimatedTokens: number;
			readonly aiUsageId: string | null;
			readonly topicId: string;
	  };

type TopicPageRefreshMaterialityDecision =
	| { readonly action: "refresh"; readonly reason: string }
	| { readonly action: "skip"; readonly reason: string }
	| { readonly action: "defer"; readonly reason: string };

const DEFAULT_PROMPT_VERSION = "claim-extraction-v1";
const DEFAULT_INSIGHT_PROMPT_VERSION = "synthesis-insight-extraction-v1";
const DEFAULT_TOPIC_PAGE_PROMPT_VERSION = "topic-page-generation-v1";
const TOPIC_ANCHOR_DECISION_PROMPT_VERSION = "topic-anchor-decision-v1";
const MAX_SOURCE_CHARS = 16_000;
const MAX_TOPIC_PAGE_CONTEXT_CLAIMS = 200;
const MAX_TOPIC_PAGE_CONTEXT_INSIGHTS = 200;
const MAX_TOPIC_ANCHOR_CONTEXT_CLAIMS = 12;
const MAX_TOPIC_ANCHOR_CONTEXT_INSIGHTS = 8;
const MAX_TOPIC_ANCHOR_EVIDENCE_PER_CLAIM = 3;
const MAX_TOPIC_ANCHOR_EVIDENCE_EXCERPT_CHARS = 360;
const topicAnchorRoles = [
	"superset_anchor",
	"topic_variant",
	"generic_bucket",
	"too_narrow",
	"insufficient_evidence",
	"needs_more_context",
] as const;

const claimExtractionSchema: JSONSchema = {
	type: "object",
	required: ["claims"],
	properties: {
		claims: {
			type: "array",
			items: {
				type: "object",
				required: ["statement", "confidence", "evidence"],
				properties: {
					statement: { type: "string" },
					confidence: { type: "number" },
					topicLabels: {
						type: "array",
						items: { type: "string" },
					},
					evidence: {
						type: "array",
						items: {
							type: "object",
							required: ["excerpt", "confidence"],
							properties: {
								excerpt: { type: "string" },
								confidence: { type: "number" },
								locator: { type: "string" },
							},
						},
					},
				},
			},
		},
	},
};

const insightExtractionSchema: JSONSchema = {
	type: "object",
	required: ["examples", "openQuestions", "tensions"],
	properties: {
		examples: {
			type: "array",
			items: {
				type: "object",
				required: ["text", "confidence", "evidence"],
				properties: {
					text: { type: "string" },
					confidence: { type: "number" },
					topicLabels: { type: "array", items: { type: "string" } },
					claimIds: { type: "array", items: { type: "string" } },
					claimStatements: { type: "array", items: { type: "string" } },
					evidence: {
						type: "array",
						items: {
							type: "object",
							required: ["excerpt", "confidence"],
							properties: {
								excerpt: { type: "string" },
								confidence: { type: "number" },
								locator: { type: "string" },
							},
						},
					},
				},
			},
		},
		openQuestions: {
			type: "array",
			items: {
				type: "object",
				required: ["question", "confidence", "evidence"],
				properties: {
					question: { type: "string" },
					rationale: { type: "string" },
					confidence: { type: "number" },
					topicLabels: { type: "array", items: { type: "string" } },
					claimIds: { type: "array", items: { type: "string" } },
					claimStatements: { type: "array", items: { type: "string" } },
					evidence: {
						type: "array",
						items: {
							type: "object",
							required: ["excerpt", "confidence"],
							properties: {
								excerpt: { type: "string" },
								confidence: { type: "number" },
								locator: { type: "string" },
							},
						},
					},
				},
			},
		},
		tensions: {
			type: "array",
			items: {
				type: "object",
				required: ["summary", "tensionKind", "frameA", "frameB", "confidence", "evidence"],
				properties: {
					summary: { type: "string" },
					tensionKind: {
						type: "string",
						enum: ["disagreement", "tradeoff", "contradiction", "competing_frame"],
					},
					frameA: { type: "string" },
					frameB: { type: "string" },
					dataQualityConcern: { type: "boolean" },
					confidence: { type: "number" },
					topicLabels: { type: "array", items: { type: "string" } },
					claimIds: { type: "array", items: { type: "string" } },
					claimStatements: { type: "array", items: { type: "string" } },
					evidence: {
						type: "array",
						items: {
							type: "object",
							required: ["excerpt", "confidence"],
							properties: {
								excerpt: { type: "string" },
								confidence: { type: "number" },
								locator: { type: "string" },
							},
						},
					},
				},
			},
		},
	},
};

const topicPageSchema: JSONSchema = {
	type: "object",
	required: ["summary", "keyPoints"],
	properties: {
		summary: { type: "string" },
		keyPoints: {
			type: "array",
			items: {
				type: "object",
				required: ["text", "claimIds", "evidenceIds"],
				properties: {
					text: { type: "string" },
					claimIds: { type: "array", items: { type: "string" } },
					evidenceIds: { type: "array", items: { type: "string" } },
				},
			},
		},
		relatedTopics: { type: "array", items: { type: "string" } },
	},
};

const topicAnchorDecisionSchema: JSONSchema = {
	type: "object",
	required: [
		"shouldFreeze",
		"canonicalLabel",
		"anchorRole",
		"confidence",
		"rationale",
		"appliedRules",
	],
	properties: {
		shouldFreeze: {
			type: "boolean",
			description: "True only when this existing Topic should become a frozen superset anchor.",
		},
		canonicalLabel: {
			type: "string",
			description:
				"Best stable label for the superset anchor. Use the current title unless a clearer short label exists.",
		},
		anchorRole: {
			type: "string",
			enum: topicAnchorRoles,
			description: "How this candidate should be treated in the Topic Registry.",
		},
		confidence: {
			type: "number",
			description: "Decision confidence from 0 to 1.",
		},
		rationale: {
			type: "string",
			description: "Concise evidence-grounded reason for the decision.",
		},
		appliedRules: {
			type: "array",
			items: { type: "string" },
			description:
				"Short names of the rules used, such as broad-scope, evidence-backed, or not-generic-bucket.",
		},
		suggestedAliases: {
			type: "array",
			items: { type: "string" },
			description: "Optional alternative labels that should resolve to this anchor.",
		},
	},
};

export async function extractClaimsForDocument(
	input: ExtractClaimsForDocumentInput,
	deps: SynthesisExtractionDeps,
): RepositoryResult<SynthesisExtractionResult> {
	const normalized = normalizeExtractionInput(input);
	if (isErr(normalized)) return normalized;

	const { documentId, maxClaims, promptVersion } = normalized.value;
	const source = await loadExtractionSource(documentId, deps);
	if (isErr(source)) return source;

	const { document, sourceProfile } = source.value;
	const policy = evaluateClaimExtractionPolicy(sourceProfile);
	if (!policy.canExtract) {
		return ok(buildRefusedExtractionResult(documentId, sourceProfile.id, policy.reason));
	}

	const sourceMaterial = selectSourceMaterial(document);
	if (sourceMaterial === null) {
		return err(invalidData("Document has no source-backed text for Claim extraction."));
	}

	const model = await resolveAiModelForTask("claim_extraction", deps);
	const extractionInputHash = await hashSynthesisExtractionInput({
		operation: "claims",
		documentId,
		sourceMaterial,
		model,
		promptVersion,
		maxItems: maxClaims,
	});
	const existingClaims = await deps.synthesisRepo.findClaims(
		{ limit: 1_000, offset: 0 },
		{ sourceProfileId: sourceProfile.id },
	);
	if (isErr(existingClaims)) return existingClaims;
	if (hasCompletedExtraction(existingClaims.value.items, extractionInputHash)) {
		return ok(
			buildEmptyExtractionResult({
				documentId,
				sourceProfileId: sourceProfile.id,
				weakened: policy.weakenClaims,
				skippedClaims: existingClaims.value.items.length,
				skippedEvidence: 0,
				aiUsageId: null,
				reason: "Claim extraction is already current for this source and model configuration.",
			}),
		);
	}

	const messages = buildClaimExtractionMessages(document, sourceProfile, sourceMaterial, maxClaims);
	const request = {
		model,
		schema: claimExtractionSchema,
		temperature: 0,
		maxTokens: 1800,
	} as const;
	let llmResult = await deps.llmClient.generateJSON<ClaimExtractionModelOutput>(messages, request);
	const fallbackModel = getAiModelTaskDefinition("claim_extraction")?.defaultModelId;
	if (
		isErr(llmResult) &&
		llmResult.error.code === "LLM_PARSE_ERROR" &&
		llmResult.error.finishReason === "content_filter" &&
		fallbackModel !== undefined &&
		fallbackModel !== model
	) {
		llmResult = await deps.llmClient.generateJSON<ClaimExtractionModelOutput>(messages, {
			...request,
			model: fallbackModel,
		});
	}
	if (isErr(llmResult)) {
		return err(invalidData(`Claim extraction failed: ${formatPortError(llmResult.error)}.`));
	}

	const usageRecord = await recordAiUsage(deps, {
		modelId: llmResult.value.model,
		usage: llmResult.value.usage,
		documentId,
	});
	if (isErr(usageRecord)) return usageRecord;

	const drafts = buildPersistableClaims({
		output: llmResult.value.data,
		document,
		sourceProfile,
		sourceMaterial,
		modelId: llmResult.value.model,
		promptVersion,
		maxClaims,
		weakenClaims: policy.weakenClaims,
		extractionInputHash,
	});

	if (drafts.claims.length === 0) {
		return ok(
			buildEmptyExtractionResult({
				documentId,
				sourceProfileId: sourceProfile.id,
				weakened: policy.weakenClaims,
				skippedClaims: drafts.skippedClaims,
				skippedEvidence: drafts.skippedEvidence,
				aiUsageId: usageRecord.value.id,
			}),
		);
	}

	const claimsToCreate = excludePersistedClaims(drafts.claims, existingClaims.value.items);
	const duplicateClaims = drafts.claims.length - claimsToCreate.length;
	if (claimsToCreate.length === 0) {
		return ok(
			buildEmptyExtractionResult({
				documentId,
				sourceProfileId: sourceProfile.id,
				weakened: policy.weakenClaims,
				skippedClaims: drafts.skippedClaims + duplicateClaims,
				skippedEvidence: drafts.skippedEvidence,
				aiUsageId: usageRecord.value.id,
			}),
		);
	}

	const created = await deps.synthesisRepo.createExtraction(claimsToCreate);
	if (isErr(created)) return created;

	return ok(
		buildCreatedExtractionResult({
			documentId,
			sourceProfileId: sourceProfile.id,
			reason: policy.reason,
			weakened: policy.weakenClaims,
			claims: created.value,
			skippedClaims: drafts.skippedClaims + duplicateClaims,
			skippedEvidence: drafts.skippedEvidence,
			aiUsageId: usageRecord.value.id,
		}),
	);
}

export async function extractSynthesisInsightsForDocument(
	input: ExtractSynthesisInsightsForDocumentInput,
	deps: SynthesisExtractionDeps,
): RepositoryResult<SynthesisInsightExtractionResult> {
	const normalized = normalizeInsightExtractionInput(input);
	if (isErr(normalized)) return normalized;

	const { documentId, maxInsights, promptVersion } = normalized.value;
	const source = await loadExtractionSource(documentId, deps);
	if (isErr(source)) return source;

	const { document, sourceProfile } = source.value;
	const policy = evaluateClaimExtractionPolicy(sourceProfile);
	if (!policy.canExtract) {
		return ok(buildRefusedInsightExtractionResult(documentId, sourceProfile.id, policy.reason));
	}

	const sourceMaterial = selectSourceMaterial(document);
	if (sourceMaterial === null) {
		return err(invalidData("Document has no source-backed text for insight extraction."));
	}

	const claims = await deps.synthesisRepo.findClaims(
		{ limit: 100, offset: 0 },
		{ sourceProfileId: sourceProfile.id },
	);
	if (isErr(claims)) return claims;
	const activeClaims = deduplicateClaims(
		claims.value.items.filter((claim) => claim.trustState !== ClaimTrustState.Deprecated),
	);

	const model = await resolveAiModelForTask("synthesis_insight_extraction", deps);
	const extractionInputHash = await hashSynthesisExtractionInput({
		operation: "insights",
		documentId,
		sourceMaterial,
		model,
		promptVersion,
		maxItems: maxInsights,
	});
	const existingInsights = await deps.synthesisRepo.findInsights(
		{ limit: 1_000, offset: 0 },
		{ sourceProfileId: sourceProfile.id },
	);
	if (isErr(existingInsights)) return existingInsights;
	if (hasCompletedExtraction(existingInsights.value.items, extractionInputHash)) {
		return ok(
			buildEmptyInsightExtractionResult({
				documentId,
				sourceProfileId: sourceProfile.id,
				weakened: policy.weakenClaims,
				skippedInsights: existingInsights.value.items.length,
				skippedEvidence: 0,
				skippedTensions: 0,
				aiUsageId: null,
				reason: "Insight extraction is already current for this source and model configuration.",
			}),
		);
	}

	const messages = buildInsightExtractionMessages(
		document,
		sourceProfile,
		sourceMaterial,
		activeClaims,
		maxInsights,
	);
	const request = {
		model,
		schema: insightExtractionSchema,
		temperature: 0,
		maxTokens: 2400,
	} as const;
	let llmResult = await deps.llmClient.generateJSON<InsightExtractionModelOutput>(
		messages,
		request,
	);
	const fallbackModel = getAiModelTaskDefinition("synthesis_insight_extraction")?.defaultModelId;
	if (
		isErr(llmResult) &&
		llmResult.error.code === "LLM_PARSE_ERROR" &&
		llmResult.error.finishReason === "content_filter" &&
		fallbackModel !== undefined &&
		fallbackModel !== model
	) {
		llmResult = await deps.llmClient.generateJSON<InsightExtractionModelOutput>(messages, {
			...request,
			model: fallbackModel,
		});
	}
	if (isErr(llmResult)) {
		return err(invalidData(`Insight extraction failed: ${formatPortError(llmResult.error)}.`));
	}

	const usageRecord = await recordAiUsage(deps, {
		modelId: llmResult.value.model,
		usage: llmResult.value.usage,
		documentId,
		operation: "example_question_tension_extraction",
	});
	if (isErr(usageRecord)) return usageRecord;

	const drafts = buildPersistableInsights({
		output: llmResult.value.data,
		document,
		sourceProfile,
		sourceMaterial,
		claims: activeClaims,
		modelId: llmResult.value.model,
		promptVersion,
		maxInsights,
		weakenClaims: policy.weakenClaims,
		extractionInputHash,
	});

	if (drafts.insights.length === 0) {
		return ok(
			buildEmptyInsightExtractionResult({
				documentId,
				sourceProfileId: sourceProfile.id,
				weakened: policy.weakenClaims,
				skippedInsights: drafts.skippedInsights,
				skippedEvidence: drafts.skippedEvidence,
				skippedTensions: drafts.skippedTensions,
				aiUsageId: usageRecord.value.id,
			}),
		);
	}

	const insightsToCreate = excludePersistedInsights(drafts.insights, existingInsights.value.items);
	const duplicateInsights = drafts.insights.length - insightsToCreate.length;
	if (insightsToCreate.length === 0) {
		return ok(
			buildEmptyInsightExtractionResult({
				documentId,
				sourceProfileId: sourceProfile.id,
				weakened: policy.weakenClaims,
				skippedInsights: drafts.skippedInsights + duplicateInsights,
				skippedEvidence: drafts.skippedEvidence,
				skippedTensions: drafts.skippedTensions,
				aiUsageId: usageRecord.value.id,
			}),
		);
	}

	const created = await deps.synthesisRepo.createInsightExtraction(insightsToCreate);
	if (isErr(created)) return created;

	return ok(
		buildCreatedInsightExtractionResult({
			documentId,
			sourceProfileId: sourceProfile.id,
			reason: policy.reason,
			weakened: policy.weakenClaims,
			insights: created.value,
			skippedInsights: drafts.skippedInsights + duplicateInsights,
			skippedEvidence: drafts.skippedEvidence,
			skippedTensions: drafts.skippedTensions,
			aiUsageId: usageRecord.value.id,
		}),
	);
}

export async function listClaimsWithEvidence(
	input: SynthesisListInput,
	deps: SynthesisReadDeps,
): RepositoryResult<PaginatedResult<ClaimWithEvidence>> {
	const claimsResult = await deps.synthesisRepo.findClaims(
		{ limit: input.limit, offset: input.offset },
		input.filters,
	);
	if (isErr(claimsResult)) return claimsResult;

	const items: ClaimWithEvidence[] = [];
	for (const claim of claimsResult.value.items) {
		const evidence = await deps.synthesisRepo.findEvidenceByClaimId(claim.id);
		if (isErr(evidence)) return evidence;
		items.push({ claim, evidence: evidence.value });
	}

	return ok({
		items,
		total: claimsResult.value.total,
		limit: claimsResult.value.limit,
		offset: claimsResult.value.offset,
		hasMore: claimsResult.value.hasMore,
	});
}

export async function listInsightsWithEvidence(
	input: SynthesisInsightListInput,
	deps: SynthesisReadDeps,
): RepositoryResult<PaginatedResult<SynthesisInsightWithEvidence>> {
	const insightsResult = await deps.synthesisRepo.findInsights(
		{ limit: input.limit, offset: input.offset },
		input.filters,
	);
	if (isErr(insightsResult)) return insightsResult;

	const items: SynthesisInsightWithEvidence[] = [];
	for (const insight of insightsResult.value.items) {
		const evidence = await deps.synthesisRepo.findEvidenceByInsightId(insight.id);
		if (isErr(evidence)) return evidence;
		const claimIds = await deps.synthesisRepo.findClaimIdsByInsightId(insight.id);
		if (isErr(claimIds)) return claimIds;
		items.push({ insight, evidence: evidence.value, claimIds: claimIds.value });
	}

	return ok({
		items,
		total: insightsResult.value.total,
		limit: insightsResult.value.limit,
		offset: insightsResult.value.offset,
		hasMore: insightsResult.value.hasMore,
	});
}

export async function listClaimEvidence(
	claimId: string,
	deps: SynthesisReadDeps,
): RepositoryResult<readonly ClaimWithEvidence["evidence"][number][]> {
	const id = claimId.trim();
	if (id.length === 0) return err(invalidData("Claim ID is required."));
	return deps.synthesisRepo.findEvidenceByClaimId(id);
}

export async function listSourceEvidence(
	sourceProfileId: string,
	deps: SynthesisReadDeps,
): RepositoryResult<readonly ClaimWithEvidence["evidence"][number][]> {
	const id = sourceProfileId.trim();
	if (id.length === 0) return err(invalidData("Source Profile ID is required."));
	return deps.synthesisRepo.findEvidenceBySourceProfileId(id);
}

export async function listInsightEvidence(
	insightId: string,
	deps: SynthesisReadDeps,
): RepositoryResult<readonly SynthesisInsightWithEvidence["evidence"][number][]> {
	const id = insightId.trim();
	if (id.length === 0) return err(invalidData("Insight ID is required."));
	return deps.synthesisRepo.findEvidenceByInsightId(id);
}

export async function reviewClaimTrustState(
	input: ReviewClaimTrustStateInput,
	deps: SynthesisReadDeps,
): RepositoryResult<ClaimTrustStateUpdateResult> {
	const normalized = normalizeReviewClaimTrustStateInput(input);
	if (isErr(normalized)) return normalized;

	const claimResult = await deps.synthesisRepo.findClaimById(normalized.value.claimId);
	if (isErr(claimResult)) return claimResult;
	if (claimResult.value === null) return err(notFound("Claim not found."));

	const transition = evaluateClaimTrustStateTransition(
		claimResult.value.trustState,
		normalized.value.trustState,
	);
	if (!transition.allowed) return err(invalidData(transition.reason));

	return deps.synthesisRepo.updateClaimTrustState({
		claimId: normalized.value.claimId,
		trustState: normalized.value.trustState,
		actorId: normalized.value.actorId,
		reason: normalized.value.reason,
		metadata: {
			source: "claim_review",
		},
	});
}

export async function mergeClaims(
	input: MergeClaimsInput,
	deps: SynthesisReadDeps,
): RepositoryResult<ClaimMergeResult> {
	const normalized = normalizeMergeClaimsInput(input);
	if (isErr(normalized)) return normalized;

	const sourceResult = await deps.synthesisRepo.findClaimById(normalized.value.sourceClaimId);
	if (isErr(sourceResult)) return sourceResult;
	if (sourceResult.value === null) return err(notFound("Source Claim not found."));

	const targetResult = await deps.synthesisRepo.findClaimById(normalized.value.targetClaimId);
	if (isErr(targetResult)) return targetResult;
	if (targetResult.value === null) return err(notFound("Target Claim not found."));
	if (sourceResult.value.trustState === ClaimTrustState.Deprecated) {
		return err(invalidData("Deprecated Claims cannot be merged again."));
	}
	if (targetResult.value.trustState === ClaimTrustState.Deprecated) {
		return err(invalidData("Cannot merge into a deprecated Claim."));
	}

	return deps.synthesisRepo.mergeClaims({
		sourceClaimId: normalized.value.sourceClaimId,
		targetClaimId: normalized.value.targetClaimId,
		actorId: normalized.value.actorId,
		reason: normalized.value.reason,
		metadata: {
			sourceClaimStatement: sourceResult.value.statement,
			targetClaimStatement: targetResult.value.statement,
		},
	});
}

export async function listClaimReviewEvents(
	claimId: string,
	deps: SynthesisReadDeps,
): RepositoryResult<readonly ClaimReviewEvent[]> {
	const id = claimId.trim();
	if (id.length === 0) return err(invalidData("Claim ID is required."));
	return deps.synthesisRepo.findClaimReviewEvents(id);
}

export async function listTopicPages(
	input: TopicPageListInput,
	deps: SynthesisReadDeps,
): RepositoryResult<PaginatedResult<TopicPageListItem>> {
	return deps.synthesisRepo.findTopicPages(input);
}

export async function getTopicPage(
	topicPageId: string,
	deps: SynthesisReadDeps,
): RepositoryResult<TopicPageWithContent | null> {
	const id = topicPageId.trim();
	if (id.length === 0) return err(invalidData("Topic Page ID is required."));
	return deps.synthesisRepo.findTopicPageById(id);
}

export async function getLatestTopicPageForTopic(
	topicId: string,
	deps: SynthesisReadDeps,
): RepositoryResult<TopicPageWithContent | null> {
	const id = topicId.trim();
	if (id.length === 0) return err(invalidData("Topic ID is required."));
	return deps.synthesisRepo.findLatestTopicPageByTopicId(id);
}

export async function generateTopicPage(
	input: GenerateTopicPageInput,
	deps: TopicPageGenerationDeps,
): RepositoryResult<TopicPageGenerationResult> {
	const normalized = normalizeTopicPageInput(input);
	if (isErr(normalized)) return normalized;

	const topicResult = await resolveTopicForGeneration(normalized.value, deps);
	if (isErr(topicResult)) return topicResult;
	const topic = topicResult.value;

	const contextResult = await collectTopicPageContext(topic, normalized.value, deps);
	if (isErr(contextResult)) return contextResult;
	const context = contextResult.value;

	if (context.claims.length === 0) {
		return ok({
			status: "empty",
			topic,
			page: null,
			reason: "No active evidence-backed Claims matched this Topic.",
			claimsUsed: 0,
			insightsUsed: context.insights.length,
			evidenceUsed: countUniqueEvidence(context.claims, context.insights),
			skippedKeyPoints: 0,
			aiUsageId: null,
		});
	}

	const topicScore = scoreTopicFromContext(topic, context.claims, context.insights);
	const evidenceUsed = countUniqueEvidence(context.claims, context.insights);
	const anchorUpdate = await updateTopicScoringAndApplyAutomaticAnchor(
		topic,
		context.claims,
		context.insights,
		topicScore,
		deps,
	);
	if (isErr(anchorUpdate)) return anchorUpdate;
	const topicForPage = anchorUpdate.value.topic;

	const model = await resolveAiModelForTask("topic_page_generation", deps);
	const llmResult = await deps.llmClient.generateJSON<TopicPageModelOutput>(
		buildTopicPageMessages(topicForPage, context.claims, context.insights),
		{
			model,
			schema: topicPageSchema,
			temperature: 0,
			maxTokens: 2200,
		},
	);
	if (isErr(llmResult)) {
		return err(invalidData(`Topic Page generation failed: ${formatPortError(llmResult.error)}.`));
	}

	const usageRecord = await recordAiUsage(deps, {
		modelId: llmResult.value.model,
		usage: llmResult.value.usage,
		operation:
			normalized.value.generationTrigger === "on_demand"
				? "topic_page_generation"
				: "topic_page_refresh",
	});
	if (isErr(usageRecord)) return usageRecord;

	const pageContent = await buildTopicPageContent({
		topic: topicForPage,
		claims: context.claims,
		insights: context.insights,
		modelOutput: llmResult.value.data,
	});
	const generationInputHash = await hashTopicPageInput(
		topicForPage,
		context.claims,
		context.insights,
	);
	const latestPage = await deps.synthesisRepo.findLatestTopicPageByTopicId(topicForPage.id);
	if (isErr(latestPage)) return latestPage;
	const generatedAt = new Date();
	const created = await deps.synthesisRepo.createTopicPage({
		page: {
			topicId: topicForPage.id,
			title: topicForPage.title,
			summary: pageContent.structuredContent.summary,
			structuredContent: pageContent.structuredContent,
			renderedMarkdown: pageContent.renderedMarkdown,
			sourceQualityStatus: pageContent.structuredContent.sourceQuality,
			modelId: llmResult.value.model,
			promptVersion: normalized.value.promptVersion,
			generationTrigger: normalized.value.generationTrigger,
			refreshReason: normalized.value.refreshReason,
			previousPageId: latestPage.value?.page.id ?? null,
			generationInputHash,
			generatedAt,
		},
		claimLinks: context.claims.map((item, index) => ({
			claimId: item.claim.id,
			position: index,
		})),
		insightLinks: context.insights.map((item, index) => ({
			insightId: item.insight.id,
			position: index,
		})),
	});
	if (isErr(created)) return created;

	const refreshState = await deps.synthesisRepo.updateTopicRefreshState({
		topicId: topicForPage.id,
		freshnessStatus: "fresh",
		staleReason: null,
		staleSince: null,
		lastRefreshAt: generatedAt,
		lastRefreshReason: normalized.value.refreshReason,
		...(normalized.value.nextRefreshAfter !== undefined
			? { nextRefreshAfter: normalized.value.nextRefreshAfter }
			: {}),
	});
	if (isErr(refreshState)) return refreshState;

	return ok({
		status: "created",
		topic: topicForPage,
		page: created.value,
		reason: "Topic Page generated from source-backed synthesis objects.",
		claimsUsed: context.claims.length,
		insightsUsed: context.insights.length,
		evidenceUsed,
		skippedKeyPoints: pageContent.skippedKeyPoints,
		aiUsageId: usageRecord.value.id,
	});
}

export async function evaluateTopicFreshness(
	topicId: string,
	deps: TopicPageGenerationDeps,
	input?: { readonly now?: Date; readonly maxAgeDays?: number },
): RepositoryResult<TopicFreshnessResult> {
	const normalized = normalizeTopicFreshnessOptions(topicId, input);
	if (isErr(normalized)) return normalized;
	const { maxAgeDays, now, topicId: normalizedTopicId } = normalized.value;

	const topicResult = await deps.synthesisRepo.findTopicById(normalizedTopicId);
	if (isErr(topicResult)) return topicResult;
	if (topicResult.value === null) return err(notFound("Topic not found."));
	const topic = topicResult.value;

	const contextResult = await collectTopicPageContext(
		topic,
		{
			topicId: topic.id,
			promptVersion: DEFAULT_TOPIC_PAGE_PROMPT_VERSION,
			maxClaims: 12,
			maxInsights: 12,
			generationTrigger: "workflow_refresh",
			refreshReason: "Freshness evaluation.",
		},
		deps,
	);
	if (isErr(contextResult)) return contextResult;

	const latestPage = await deps.synthesisRepo.findLatestTopicPageByTopicId(topic.id);
	if (isErr(latestPage)) return latestPage;

	const currentInputHash = await hashTopicPageInput(
		topic,
		contextResult.value.claims,
		contextResult.value.insights,
	);
	const freshness = evaluateTopicPageFreshness({
		latestPageInputHash: latestPage.value?.page.generationInputHash ?? null,
		currentInputHash,
		latestGeneratedAt: latestPage.value?.page.generatedAt ?? null,
		maxAgeDays,
		...(now !== undefined ? { now } : {}),
	});
	const score = scoreTopicFromContext(
		topic,
		contextResult.value.claims,
		contextResult.value.insights,
		now,
	);

	const anchorUpdate = await updateTopicScoringAndApplyAutomaticAnchor(
		topic,
		contextResult.value.claims,
		contextResult.value.insights,
		score,
		deps,
		{ staleReason: freshness.status === "stale" ? freshness.reason : null },
	);
	if (isErr(anchorUpdate)) return anchorUpdate;

	const refreshState = await deps.synthesisRepo.updateTopicRefreshState({
		topicId: topic.id,
		freshnessStatus: freshness.status,
		staleReason: freshness.status === "stale" ? freshness.reason : null,
		staleSince: freshness.status === "stale" ? (topic.staleSince ?? now ?? new Date()) : null,
	});
	if (isErr(refreshState)) return refreshState;

	return ok({
		topic: refreshState.value ?? anchorUpdate.value.topic,
		latestPage: latestPage.value,
		freshnessStatus: freshness.status,
		refreshReason: freshness.reason,
		currentInputHash,
		highValueScore: score.score,
		isHighValue: score.isHighValue,
		estimatedTokens: estimateTopicRefreshTokens(
			contextResult.value.claims,
			contextResult.value.insights,
		),
		currentClaimSummaries: contextResult.value.claims
			.slice(0, 12)
			.map((item) => item.claim.statement),
		currentInsightSummaries: contextResult.value.insights
			.slice(0, 12)
			.map((item) => item.insight.text),
	});
}

export async function refreshHighValueTopicPages(
	input: RefreshHighValueTopicPagesInput,
	deps: TopicPageGenerationDeps,
): RepositoryResult<RefreshHighValueTopicPagesResult> {
	const normalized = normalizeRefreshHighValueTopicPagesInput(input);
	if (isErr(normalized)) return normalized;
	const { maxTopics, maxEstimatedTokens, minRefreshIntervalHours, now } = normalized.value;
	const candidates = await deps.synthesisRepo.findHighValueTopics(
		{ limit: maxTopics, offset: 0 },
		{ dueBefore: now },
	);
	if (isErr(candidates)) return candidates;

	const counters: TopicRefreshRunCounters = {
		scanned: candidates.value.items.length,
		stale: 0,
		refreshed: 0,
		skippedFresh: 0,
		skippedBudget: 0,
		skippedEmpty: 0,
		failed: 0,
		pending: Math.max(0, candidates.value.total - candidates.value.items.length),
		hasMore: candidates.value.hasMore,
		estimatedTokens: 0,
		aiUsageIds: [],
		refreshedTopicIds: [],
	};

	for (const topic of candidates.value.items) {
		const outcome = await refreshHighValueTopicCandidate(
			topic,
			{
				estimatedTokens: counters.estimatedTokens,
				maxEstimatedTokens,
				minRefreshIntervalHours,
				now,
			},
			deps,
		);
		applyTopicRefreshOutcome(counters, outcome);
	}

	return ok(counters);
}

async function refreshHighValueTopicCandidate(
	topic: Topic,
	budget: TopicRefreshRunBudget,
	deps: TopicPageGenerationDeps,
): Promise<TopicRefreshCandidateOutcome> {
	const freshness = await evaluateTopicFreshness(topic.id, deps, { now: budget.now });
	if (isErr(freshness)) return { kind: "failed", stale: false };
	const nextRefreshAfter = calculateNextRefreshAfter(budget);
	if (freshness.value.freshnessStatus === "fresh")
		return scheduleFreshTopicRefresh(topic.id, nextRefreshAfter, deps);

	const materiality = await decideTopicPageRefreshMateriality(freshness.value, deps);
	if (isErr(materiality)) return { kind: "failed", stale: true };
	if (materiality.value.action !== "refresh") {
		return applyTopicRefreshMaterialitySkip(
			topic,
			budget,
			nextRefreshAfter,
			materiality.value,
			deps,
		);
	}

	if (exceedsTopicRefreshBudget(freshness.value, budget))
		return deferTopicRefreshByBudget(topic, freshness.value, budget, nextRefreshAfter, deps);

	return generateStaleTopicRefresh(topic, freshness.value, nextRefreshAfter, deps);
}

function calculateNextRefreshAfter(budget: TopicRefreshRunBudget): Date {
	return new Date(budget.now.getTime() + budget.minRefreshIntervalHours * 60 * 60 * 1000);
}

async function scheduleFreshTopicRefresh(
	topicId: string,
	nextRefreshAfter: Date,
	deps: TopicPageGenerationDeps,
): Promise<TopicRefreshCandidateOutcome> {
	const scheduled = await deps.synthesisRepo.updateTopicRefreshState({
		topicId,
		freshnessStatus: "fresh",
		staleReason: null,
		staleSince: null,
		nextRefreshAfter,
	});
	if (isErr(scheduled)) return { kind: "failed", stale: false };
	return { kind: "fresh", stale: false };
}

async function applyTopicRefreshMaterialitySkip(
	topic: Topic,
	budget: TopicRefreshRunBudget,
	nextRefreshAfter: Date,
	materiality: Exclude<TopicPageRefreshMaterialityDecision, { readonly action: "refresh" }>,
	deps: TopicPageGenerationDeps,
): Promise<TopicRefreshCandidateOutcome> {
	const update = await deps.synthesisRepo.updateTopicRefreshState({
		topicId: topic.id,
		freshnessStatus: materiality.action === "skip" ? "fresh" : "stale",
		staleReason: materiality.action === "skip" ? null : materiality.reason,
		staleSince: materiality.action === "skip" ? null : (topic.staleSince ?? budget.now),
		nextRefreshAfter,
	});
	if (isErr(update)) return { kind: "failed", stale: true };
	return materiality.action === "skip"
		? { kind: "fresh", stale: false }
		: { kind: "deferred", stale: true };
}

function exceedsTopicRefreshBudget(
	freshness: TopicFreshnessResult,
	budget: TopicRefreshRunBudget,
): boolean {
	return budget.estimatedTokens + freshness.estimatedTokens > budget.maxEstimatedTokens;
}

async function deferTopicRefreshByBudget(
	topic: Topic,
	freshness: TopicFreshnessResult,
	budget: TopicRefreshRunBudget,
	nextRefreshAfter: Date,
	deps: TopicPageGenerationDeps,
): Promise<TopicRefreshCandidateOutcome> {
	const deferred = await deps.synthesisRepo.updateTopicRefreshState({
		topicId: topic.id,
		freshnessStatus: "stale",
		staleReason: `Deferred by Topic Page refresh token budget: ${freshness.refreshReason}`,
		staleSince: topic.staleSince ?? budget.now,
		nextRefreshAfter,
	});
	if (isErr(deferred)) return { kind: "failed", stale: true };
	return { kind: "budget", stale: true };
}

async function generateStaleTopicRefresh(
	topic: Topic,
	freshness: TopicFreshnessResult,
	nextRefreshAfter: Date,
	deps: TopicPageGenerationDeps,
): Promise<TopicRefreshCandidateOutcome> {
	const refreshing = await deps.synthesisRepo.updateTopicRefreshState({
		topicId: topic.id,
		freshnessStatus: "refreshing",
		staleReason: freshness.refreshReason,
		nextRefreshAfter,
	});
	if (isErr(refreshing)) return { kind: "failed", stale: true };

	const result = await generateTopicPage(
		{
			topicId: topic.id,
			generationTrigger: "workflow_refresh",
			refreshReason: freshness.refreshReason,
			nextRefreshAfter,
		},
		deps,
	);
	if (isErr(result)) {
		await markTopicRefreshFailed(topic.id, result.error.message, nextRefreshAfter, deps);
		return { kind: "failed", stale: true };
	}
	if (result.value.status === "empty") {
		const failedUpdate = await markTopicRefreshFailed(
			topic.id,
			result.value.reason,
			nextRefreshAfter,
			deps,
		);
		return { kind: "empty", stale: true, refreshStateFailed: failedUpdate };
	}

	return {
		kind: "refreshed",
		stale: true,
		estimatedTokens: freshness.estimatedTokens,
		aiUsageId: result.value.aiUsageId,
		topicId: topic.id,
	};
}

function applyTopicRefreshOutcome(
	counters: TopicRefreshRunCounters,
	outcome: TopicRefreshCandidateOutcome,
): void {
	if (outcome.stale) counters.stale += 1;
	switch (outcome.kind) {
		case "fresh":
			counters.skippedFresh += 1;
			return;
		case "budget":
			counters.skippedBudget += 1;
			counters.pending += 1;
			counters.hasMore = true;
			return;
		case "deferred":
			counters.pending += 1;
			counters.hasMore = true;
			return;
		case "failed":
			counters.failed += 1;
			return;
		case "empty":
			counters.skippedEmpty += 1;
			if (outcome.refreshStateFailed) counters.failed += 1;
			return;
		case "refreshed":
			counters.refreshed += 1;
			counters.estimatedTokens += outcome.estimatedTokens;
			counters.refreshedTopicIds.push(outcome.topicId);
			if (outcome.aiUsageId !== null) counters.aiUsageIds.push(outcome.aiUsageId);
			return;
	}
}

async function decideTopicPageRefreshMateriality(
	freshness: TopicFreshnessResult,
	deps: TopicPageGenerationDeps,
): RepositoryResult<TopicPageRefreshMaterialityDecision> {
	if (deps.decisionRecordRepo === undefined) {
		return ok({ action: "refresh", reason: freshness.refreshReason });
	}
	if (freshness.latestPage === null) {
		return ok({ action: "refresh", reason: freshness.refreshReason });
	}

	const decision = await runDecision(
		{
			decisionType: "topic_page_refresh_materiality",
			correlationId: freshness.topic.id,
			input: {
				topicTitle: freshness.topic.title,
				previousSummary: freshness.latestPage.page.summary,
				newClaimSummaries: freshness.currentClaimSummaries,
				newInsightSummaries: freshness.currentInsightSummaries,
				staleReason: freshness.refreshReason,
				previousUpdatedAt: freshness.latestPage.page.generatedAt.toISOString(),
			},
		},
		{
			llmClient: deps.llmClient,
			decisionRecordRepo: deps.decisionRecordRepo,
			...(deps.aiModelSettingsRepo !== undefined && {
				aiModelSettingsRepo: deps.aiModelSettingsRepo,
			}),
		},
	);
	if (isErr(decision)) {
		return ok({
			action: "defer",
			reason: `Decision Service failed closed for Topic Page refresh: ${decision.error.message}`,
		});
	}

	const output = decision.value.output;
	if (output.confidence < 0.55) {
		return ok({
			action: "defer",
			reason: `Decision Service deferred Topic Page refresh due to low confidence (${output.confidence}): ${output.rationale}`,
		});
	}
	if (output.shouldRefresh && output.materialityScore >= 0.35) {
		return ok({ action: "refresh", reason: output.refreshReason || output.rationale });
	}
	return ok({
		action: "skip",
		reason: output.refreshReason || output.rationale,
	});
}

async function markTopicRefreshFailed(
	topicId: string,
	reason: string,
	nextRefreshAfter: Date,
	deps: TopicPageGenerationDeps,
): Promise<boolean> {
	const update = await deps.synthesisRepo.updateTopicRefreshState({
		topicId,
		freshnessStatus: "failed",
		staleReason: reason,
		nextRefreshAfter,
	});
	return isErr(update);
}

async function resolveTopicForGeneration(
	input: NormalizedTopicPageInput,
	deps: Pick<TopicPageGenerationDeps, "synthesisRepo" | "llmClient" | "decisionRecordRepo">,
): RepositoryResult<Topic> {
	if (input.topicId !== undefined) {
		const topic = await deps.synthesisRepo.findTopicById(input.topicId);
		if (isErr(topic)) return topic;
		if (topic.value === null) return err(notFound("Topic not found."));
		return ok(topic.value);
	}

	const title = input.topicTitle;
	if (title === undefined) return err(invalidData("Topic title is required."));
	const resolution = await resolveTopicLabel({ rawLabel: title }, deps);
	if (isErr(resolution)) return resolution;
	return ok(resolution.value.topic);
}

async function collectTopicPageContext(
	topic: Topic,
	input: NormalizedTopicPageInput,
	deps: Pick<TopicPageGenerationDeps, "synthesisRepo">,
): RepositoryResult<{
	readonly claims: readonly ClaimWithEvidence[];
	readonly insights: readonly SynthesisInsightWithEvidence[];
}> {
	const claimsResult = await deps.synthesisRepo.findClaims({
		limit: MAX_TOPIC_PAGE_CONTEXT_CLAIMS,
		offset: 0,
	});
	if (isErr(claimsResult)) return claimsResult;

	const topicLabels = await getTopicContextLabels(topic, deps);
	if (isErr(topicLabels)) return topicLabels;

	const matchedClaims = claimsResult.value.items
		.filter((claim) => claim.trustState !== ClaimTrustState.Deprecated)
		.filter((claim) =>
			matchesTopic(
				topic,
				claim.statement,
				getMetadataTopicLabels(claim.metadata),
				topicLabels.value,
			),
		)
		.sort(compareClaimsForTopicPage)
		.slice(0, input.maxClaims);

	const claimsWithEvidence: ClaimWithEvidence[] = [];
	for (const claim of matchedClaims) {
		const evidence = await deps.synthesisRepo.findEvidenceByClaimId(claim.id);
		if (isErr(evidence)) return evidence;
		if (evidence.value.length > 0) claimsWithEvidence.push({ claim, evidence: evidence.value });
	}

	const insightsResult = await deps.synthesisRepo.findInsights({
		limit: MAX_TOPIC_PAGE_CONTEXT_INSIGHTS,
		offset: 0,
	});
	if (isErr(insightsResult)) return insightsResult;

	const matchedInsights = insightsResult.value.items
		.filter((insight) => matchesTopic(topic, insight.text, insight.topicLabels, topicLabels.value))
		.sort((a, b) => b.confidence - a.confidence)
		.slice(0, input.maxInsights);

	const insightsWithEvidence: SynthesisInsightWithEvidence[] = [];
	for (const insight of matchedInsights) {
		const evidence = await deps.synthesisRepo.findEvidenceByInsightId(insight.id);
		if (isErr(evidence)) return evidence;
		if (evidence.value.length === 0) continue;

		const claimIds = await deps.synthesisRepo.findClaimIdsByInsightId(insight.id);
		if (isErr(claimIds)) return claimIds;
		insightsWithEvidence.push({
			insight,
			evidence: evidence.value,
			claimIds: claimIds.value,
		});
	}

	return ok({
		claims: claimsWithEvidence,
		insights: insightsWithEvidence,
	});
}

async function getTopicContextLabels(
	topic: Topic,
	deps: Pick<TopicPageGenerationDeps, "synthesisRepo">,
): RepositoryResult<readonly string[]> {
	const resolutionLabels = await deps.synthesisRepo.findTopicResolutionLabels(topic.id);
	if (isErr(resolutionLabels)) return resolutionLabels;
	return ok(resolutionLabels.value.length > 0 ? resolutionLabels.value : [topic.title]);
}

async function buildTopicPageContent(input: {
	readonly topic: Topic;
	readonly claims: readonly ClaimWithEvidence[];
	readonly insights: readonly SynthesisInsightWithEvidence[];
	readonly modelOutput: TopicPageModelOutput;
}): Promise<{
	readonly structuredContent: TopicPageStructuredContent;
	readonly renderedMarkdown: string;
	readonly skippedKeyPoints: number;
}> {
	const sourceQuality = buildTopicPageSourceQualityStatus(
		input.claims.map((item) => ({
			trustState: item.claim.trustState,
			sourceCoverage: item.claim.sourceCoverage,
			evidenceIds: item.evidence.map((evidence) => evidence.id),
		})),
		input.insights.map((item) => ({
			id: item.insight.id,
			insightType: item.insight.insightType,
			evidenceIds: item.evidence.map((evidence) => evidence.id),
		})),
	);
	const validatedKeyPoints = validateTopicPageKeyPointCitations(
		input.modelOutput.keyPoints,
		input.claims.map((item) => ({
			claimId: item.claim.id,
			evidenceIds: item.evidence.map((evidence) => evidence.id),
		})),
	);
	const fallbackKeyPoints =
		validatedKeyPoints.length > 0 ? validatedKeyPoints : buildFallbackKeyPoints(input.claims);
	const relatedTopics = normalizeRelatedTopics(input.modelOutput.relatedTopics, input.topic.title);
	const summary = normalizeTopicPageSummary(input.modelOutput.summary, fallbackKeyPoints);
	const structuredContent: TopicPageStructuredContent = {
		summary,
		keyPoints: fallbackKeyPoints,
		exampleIds: input.insights
			.filter((item) => item.insight.insightType === "example")
			.map((item) => item.insight.id),
		openQuestionIds: input.insights
			.filter((item) => item.insight.insightType === "open_question")
			.map((item) => item.insight.id),
		tensionIds: input.insights
			.filter((item) => item.insight.insightType === "tension")
			.map((item) => item.insight.id),
		relatedTopics,
		sourceQuality,
	};

	return {
		structuredContent,
		renderedMarkdown: renderTopicPageMarkdown({
			topic: input.topic,
			content: structuredContent,
			claims: input.claims,
			insights: input.insights,
		}),
		skippedKeyPoints: input.modelOutput.keyPoints.length - validatedKeyPoints.length,
	};
}

function buildTopicPageMessages(
	topic: Topic,
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
): readonly LLMMessage[] {
	return [
		{
			role: "system",
			content:
				"You compose source-backed Topic Pages from structured knowledge objects. Do not introduce new factual claims. Every key point must cite existing Claim IDs and Evidence IDs from the provided context.",
		},
		{
			role: "user",
			content: JSON.stringify(
				{
					task: "Generate a concise Topic Page summary and cited key points.",
					topic: {
						id: topic.id,
						title: topic.title,
						description: topic.description,
					},
					claims: claims.map((item) => ({
						id: item.claim.id,
						statement: item.claim.statement,
						trustState: item.claim.trustState,
						confidence: item.claim.confidence,
						sourceCoverage: item.claim.sourceCoverage,
						evidence: item.evidence.map((evidence) => ({
							id: evidence.id,
							excerpt: evidence.excerpt,
							confidence: evidence.confidence,
						})),
					})),
					insights: insights.map((item) => ({
						id: item.insight.id,
						type: item.insight.insightType,
						text: item.insight.text,
						topicLabels: item.insight.topicLabels,
						claimIds: item.claimIds,
						evidenceIds: item.evidence.map((evidence) => evidence.id),
					})),
					requirements: [
						"Return only JSON matching the schema.",
						"Each keyPoints item must include at least one existing claimId and one evidenceId from that Claim.",
						"Use weak, conflicted, or limited-source Claims cautiously in wording.",
						"Preserve Tensions and Open Questions instead of flattening them into certainty.",
					],
				},
				null,
				2,
			),
		},
	];
}

function buildFallbackKeyPoints(
	claims: readonly ClaimWithEvidence[],
): readonly TopicPageKeyPoint[] {
	return claims.slice(0, 6).map((item) => ({
		text: item.claim.statement,
		claimIds: [item.claim.id],
		evidenceIds: item.evidence.map((evidence) => evidence.id),
	}));
}

function normalizeTopicPageSummary(
	summary: string,
	keyPoints: readonly TopicPageKeyPoint[],
): string {
	const trimmed = summary.trim();
	if (trimmed.length > 0) return trimmed;
	return keyPoints.length > 0
		? keyPoints.map((point) => point.text).join(" ")
		: "No source-backed summary is available yet.";
}

function normalizeRelatedTopics(
	relatedTopics: readonly string[] | undefined,
	currentTopicTitle: string,
): readonly string[] {
	const current = normalizeTopicLabel(currentTopicTitle);
	const normalized = new Map<string, string>();
	for (const label of relatedTopics ?? []) {
		const display = label.trim();
		const key = normalizeTopicLabel(display);
		if (display.length === 0 || key === current) continue;
		normalized.set(key, display);
	}
	return [...normalized.values()].sort((a, b) => a.localeCompare(b));
}

function renderTopicPageMarkdown(input: {
	readonly topic: Topic;
	readonly content: TopicPageStructuredContent;
	readonly claims: readonly ClaimWithEvidence[];
	readonly insights: readonly SynthesisInsightWithEvidence[];
}): string {
	const claimById = new Map(input.claims.map((item) => [item.claim.id, item]));
	const insightById = new Map(input.insights.map((item) => [item.insight.id, item]));
	const lines = [
		`# ${input.topic.title}`,
		"",
		input.content.summary,
		"",
		"## Key Claims",
		...input.content.keyPoints.flatMap((point) => [
			`- ${point.text}`,
			`  - Claims: ${point.claimIds.map((id) => shortId(id)).join(", ")}`,
			`  - Evidence: ${point.evidenceIds.map((id) => shortId(id)).join(", ")}`,
		]),
		"",
		"## Evidence",
		...input.content.keyPoints.flatMap((point) =>
			point.claimIds.flatMap((claimId) => {
				const item = claimById.get(claimId);
				if (item === undefined) return [];
				const matchingEvidence = item.evidence.filter((evidence) =>
					point.evidenceIds.includes(evidence.id),
				);
				return matchingEvidence.map(
					(evidence) =>
						`- ${shortId(evidence.id)} (${item.claim.trustState}, ${evidence.modality}): ${evidence.excerpt}`,
				);
			}),
		),
		"",
		"## Examples",
		...renderInsightSection(input.content.exampleIds, insightById),
		"",
		"## Open Questions",
		...renderInsightSection(input.content.openQuestionIds, insightById),
		"",
		"## Tensions",
		...renderInsightSection(input.content.tensionIds, insightById),
		"",
		"## Source Quality",
		`- Claims: ${input.content.sourceQuality.totalClaims}`,
		`- Evidence records: ${input.content.sourceQuality.evidenceCount}`,
		`- Weak Claims: ${input.content.sourceQuality.weakClaims}`,
		`- Conflicted Claims: ${input.content.sourceQuality.conflictedClaims}`,
		...input.content.sourceQuality.warnings.map((warning) => `- ${warning}`),
	];

	return `${lines.join("\n").trim()}\n`;
}

function renderInsightSection(
	ids: readonly string[],
	insightById: ReadonlyMap<string, SynthesisInsightWithEvidence>,
): readonly string[] {
	if (ids.length === 0) return ["- None recorded."];
	return ids.map((id) => {
		const item = insightById.get(id);
		if (item === undefined) return `- Missing insight ${shortId(id)}.`;
		return `- ${item.insight.text} (Evidence: ${item.evidence.map((evidence) => shortId(evidence.id)).join(", ")})`;
	});
}

async function hashTopicPageInput(
	topic: Topic,
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
): Promise<string> {
	const payload = JSON.stringify({
		topic: { id: topic.id, title: topic.title, slug: topic.slug },
		claims: claims.map((item) => ({
			id: item.claim.id,
			trustState: item.claim.trustState,
			updatedAt: item.claim.updatedAt.toISOString(),
			evidenceIds: item.evidence.map((evidence) => evidence.id).sort(),
		})),
		insights: insights.map((item) => ({
			id: item.insight.id,
			updatedAt: item.insight.updatedAt.toISOString(),
			evidenceIds: item.evidence.map((evidence) => evidence.id).sort(),
		})),
	});
	const encoded = new TextEncoder().encode(payload);
	const digest = await crypto.subtle.digest("SHA-256", encoded);
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function scoreTopicFromContext(
	topic: Topic,
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
	now?: Date,
) {
	const sourceProfileIds = new Set<string>();
	for (const item of claims) {
		sourceProfileIds.add(item.claim.sourceProfileId);
		for (const evidence of item.evidence) sourceProfileIds.add(evidence.sourceProfileId);
	}
	for (const item of insights) {
		sourceProfileIds.add(item.insight.sourceProfileId);
		for (const evidence of item.evidence) sourceProfileIds.add(evidence.sourceProfileId);
	}

	return scoreHighValueTopic({
		sourceCount: sourceProfileIds.size,
		evidenceCount: countUniqueEvidence(claims, insights),
		userInterestScore: topic.userInterestScore,
		creatorRelevanceScore: topic.creatorRelevanceScore,
		latestEvidenceAt: findLatestEvidenceAt(claims, insights),
		strategicPinned: topic.strategicPinned,
		...(now !== undefined ? { now } : {}),
	});
}

async function updateTopicScoringAndApplyAutomaticAnchor(
	topic: Topic,
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
	topicScore: ReturnType<typeof scoreHighValueTopic>,
	deps: TopicPageGenerationDeps,
	options?: { readonly staleReason?: string | null },
): RepositoryResult<AutoFreezeTopicAnchorResult> {
	const scoringUpdate = await deps.synthesisRepo.updateTopicScoring(topic.id, {
		highValueScore: topicScore.score,
		highValueSignals: topicScore.signals,
		isHighValue: topicScore.isHighValue,
		...(options?.staleReason !== undefined ? { staleReason: options.staleReason } : {}),
	});
	if (isErr(scoringUpdate)) return err(scoringUpdate.error);

	const anchorDecision = await decideTopicAnchorWithLLM(topic, claims, insights, topicScore, deps);
	if (isErr(anchorDecision)) return anchorDecision;

	return applyAutomaticTopicAnchorDecision(
		topic,
		claims,
		insights,
		topicScore,
		anchorDecision.value,
		deps,
	);
}

async function decideTopicAnchorWithLLM(
	topic: Topic,
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
	topicScore: ReturnType<typeof scoreHighValueTopic>,
	deps: TopicPageGenerationDeps,
): RepositoryResult<TopicAnchorDecision> {
	if (topic.canonicalStatus === "frozen") {
		return ok({
			shouldFreeze: false,
			canonicalLabel: topic.title,
			anchorRole: "superset_anchor",
			confidence: 1,
			rationale: "Topic is already frozen.",
			appliedRules: ["already-frozen"],
			suggestedAliases: [],
		});
	}
	if (topic.canonicalStatus === "merged") {
		return ok({
			shouldFreeze: false,
			canonicalLabel: topic.title,
			anchorRole: "topic_variant",
			confidence: 1,
			rationale: "Merged topics cannot become frozen anchors.",
			appliedRules: ["merged-topic-safety"],
			suggestedAliases: [],
		});
	}

	if (deps.decisionRecordRepo !== undefined) {
		return decideTopicAnchorWithDecisionService(topic, claims, insights, deps);
	}

	const model = await resolveAiModelForTask("topic_anchor_resolution", deps);
	const llmResult = await deps.llmClient.generateJSON<TopicAnchorDecisionModelOutput>(
		buildTopicAnchorDecisionMessages(topic, claims, insights, topicScore),
		{
			model,
			schema: topicAnchorDecisionSchema,
			temperature: 0,
			maxTokens: 900,
		},
	);
	if (isErr(llmResult)) {
		return err(invalidData(`Topic anchor decision failed: ${formatPortError(llmResult.error)}.`));
	}

	const usageRecord = await recordAiUsage(deps, {
		modelId: llmResult.value.model,
		usage: llmResult.value.usage,
		operation: "topic_anchor_decision",
	});
	if (isErr(usageRecord)) return usageRecord;

	return normalizeTopicAnchorDecisionOutput(llmResult.value.data, topic);
}

async function decideTopicAnchorWithDecisionService(
	topic: Topic,
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
	deps: TopicPageGenerationDeps,
): RepositoryResult<TopicAnchorDecision> {
	if (deps.decisionRecordRepo === undefined) {
		return ok({
			shouldFreeze: false,
			canonicalLabel: topic.title,
			anchorRole: "needs_more_context",
			confidence: 0,
			rationale: "Decision Service is not configured for topic anchor resolution.",
			appliedRules: ["decision-service-unavailable"],
			suggestedAliases: [],
		});
	}

	const decision = await runDecision(
		{
			decisionType: "topic_anchor_resolution",
			correlationId: topic.id,
			input: {
				topicTitle: topic.title,
				topicSummary: topic.description ?? topic.title,
				evidenceCount: countUniqueEvidence(claims, insights),
				sourceCount: countUniqueSourceProfiles(claims, insights),
				claimSummaries: claims.slice(0, 12).map((item) => item.claim.statement),
			},
		},
		{
			llmClient: deps.llmClient,
			decisionRecordRepo: deps.decisionRecordRepo,
			...(deps.aiModelSettingsRepo !== undefined && {
				aiModelSettingsRepo: deps.aiModelSettingsRepo,
			}),
		},
	);
	if (isErr(decision)) {
		return ok({
			shouldFreeze: false,
			canonicalLabel: topic.title,
			anchorRole: "needs_more_context",
			confidence: 0,
			rationale: `Decision Service failed closed for topic anchor resolution: ${decision.error.message}`,
			appliedRules: ["decision-service-error"],
			suggestedAliases: [],
		});
	}

	const output = decision.value.output;
	const mappedRole = mapDecisionAnchorRole(output.anchorRole);
	return ok({
		shouldFreeze:
			output.shouldFreeze && output.confidence >= 0.55 && mappedRole === "superset_anchor",
		canonicalLabel: output.canonicalLabel.trim().length > 0 ? output.canonicalLabel : topic.title,
		anchorRole: output.confidence >= 0.55 ? mappedRole : "needs_more_context",
		confidence: output.confidence,
		rationale: output.rationale,
		appliedRules: [`decision-service:${output.anchorRole}`],
		suggestedAliases:
			output.canonicalLabel.trim().length > 0 && output.canonicalLabel !== topic.title
				? [topic.title]
				: [],
	});
}

function mapDecisionAnchorRole(
	role: "superset_anchor" | "narrow_variant" | "generic_bucket" | "transient_topic",
): TopicAnchorDecision["anchorRole"] {
	switch (role) {
		case "superset_anchor":
			return "superset_anchor";
		case "narrow_variant":
			return "topic_variant";
		case "generic_bucket":
			return "generic_bucket";
		case "transient_topic":
			return "insufficient_evidence";
	}
}

function applyAutomaticTopicAnchorDecision(
	topic: Topic,
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
	topicScore: ReturnType<typeof scoreHighValueTopic>,
	decision: TopicAnchorDecision,
	deps: TopicPageGenerationDeps,
) {
	return autoFreezeTopicAnchor(
		{
			topic,
			decision,
			claimCount: claims.length,
			insightCount: insights.length,
			evidenceCount: countUniqueEvidence(claims, insights),
			sourceCount: countUniqueSourceProfiles(claims, insights),
			highValueScore: topicScore.score,
			sourceDensity: topicScore.signals.sourceDensity,
			isHighValue: topicScore.isHighValue,
		},
		deps,
	);
}

function buildTopicAnchorDecisionMessages(
	topic: Topic,
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
	topicScore: ReturnType<typeof scoreHighValueTopic>,
): readonly LLMMessage[] {
	return [
		{
			role: "system",
			content: [
				"You curate a personal knowledge Topic Registry.",
				"Your task is to decide whether the candidate Topic should become a frozen superset anchor.",
				"A frozen anchor is a stable, reusable parent Topic that future granular labels can resolve to.",
				"Freeze only when the candidate names a broad durable subject supported by the provided Claims, Evidence, and insights.",
				"Do not freeze source-section buckets, generic labels, document-only labels, narrow action phrases, temporary trends, or variants that should instead link to a broader existing Topic.",
				"If the decision is uncertain, return shouldFreeze false and anchorRole needs_more_context.",
				"If shouldFreeze is true, anchorRole must be superset_anchor and canonicalLabel must be the short stable label users should see in the Knowledge Atlas.",
				"Use only the provided context. Do not invent support or external facts.",
				"Return only JSON matching the schema.",
			].join(" "),
		},
		{
			role: "user",
			content: JSON.stringify(
				{
					task: "Decide if this Topic should be frozen as a superset anchor.",
					promptVersion: TOPIC_ANCHOR_DECISION_PROMPT_VERSION,
					candidateTopic: {
						id: topic.id,
						title: topic.title,
						slug: topic.slug,
						description: topic.description,
						canonicalStatus: topic.canonicalStatus,
					},
					scoringSignals: {
						highValueScore: topicScore.score,
						isHighValue: topicScore.isHighValue,
						reason: topicScore.reason,
						signals: topicScore.signals,
						claimCount: claims.length,
						insightCount: insights.length,
						evidenceCount: countUniqueEvidence(claims, insights),
						sourceCount: countUniqueSourceProfiles(claims, insights),
					},
					decisionRules: [
						"Freeze broad durable subjects that can organize multiple narrower variants.",
						"Keep narrow phrases, process steps, title fragments, and one-off expressions unfrozen.",
						"Keep generic buckets such as definition, overview, problem, solution, evidence, claims, notes, examples, questions, or summary unfrozen.",
						"Prefer the current Topic title as canonicalLabel unless a shorter obvious label is needed.",
						"Use suggestedAliases for obvious alternative labels only when shouldFreeze is true.",
						"Set shouldFreeze false when evidence is too thin, too source-specific, or too ambiguous.",
					],
					examples: [
						{
							candidate: "Production",
							decision: "freeze when the context is about production as a broad subject.",
						},
						{
							candidate: "Shipping to Production",
							decision: "do not freeze; treat as a narrower variant under Production.",
						},
						{
							candidate: "Definition",
							decision: "do not freeze; it is a generic synthesis bucket.",
						},
					],
					claims: claims.slice(0, MAX_TOPIC_ANCHOR_CONTEXT_CLAIMS).map((item) => ({
						id: item.claim.id,
						statement: item.claim.statement,
						trustState: item.claim.trustState,
						confidence: item.claim.confidence,
						topicLabels: getMetadataTopicLabels(item.claim.metadata),
						evidence: item.evidence
							.slice(0, MAX_TOPIC_ANCHOR_EVIDENCE_PER_CLAIM)
							.map((evidence) => ({
								id: evidence.id,
								modality: evidence.modality,
								confidence: evidence.confidence,
								excerpt: truncateForPrompt(
									evidence.excerpt,
									MAX_TOPIC_ANCHOR_EVIDENCE_EXCERPT_CHARS,
								),
							})),
					})),
					insights: insights.slice(0, MAX_TOPIC_ANCHOR_CONTEXT_INSIGHTS).map((item) => ({
						id: item.insight.id,
						type: item.insight.insightType,
						text: item.insight.text,
						topicLabels: item.insight.topicLabels,
						confidence: item.insight.confidence,
						evidenceIds: item.evidence.map((evidence) => evidence.id),
					})),
				},
				null,
				2,
			),
		},
	];
}

function normalizeTopicAnchorDecisionOutput(
	output: TopicAnchorDecisionModelOutput,
	topic: Topic,
): Result<TopicAnchorDecision, DatabaseError> {
	const anchorRole = normalizeTopicAnchorRole(output.anchorRole);
	if (anchorRole === null)
		return err(invalidData(`Invalid topic anchor role: ${output.anchorRole}.`));

	const rationale = normalizeText(output.rationale);
	if (rationale === null) return err(invalidData("Topic anchor decision rationale is required."));

	const canonicalLabel = normalizeText(output.canonicalLabel) ?? topic.title;
	if (output.shouldFreeze && canonicalLabel.trim().length === 0) {
		return err(invalidData("Frozen Topic anchor decisions require a canonical label."));
	}
	if (output.shouldFreeze && anchorRole !== "superset_anchor") {
		return err(invalidData("Frozen Topic anchor decisions must use the superset_anchor role."));
	}

	return ok({
		shouldFreeze: output.shouldFreeze,
		canonicalLabel,
		anchorRole,
		confidence: clampConfidence(output.confidence),
		rationale,
		appliedRules: normalizeStringList(output.appliedRules),
		suggestedAliases: normalizeStringList(output.suggestedAliases ?? []),
	});
}

function normalizeTopicAnchorRole(value: string): TopicAnchorDecision["anchorRole"] | null {
	return topicAnchorRoles.includes(value as TopicAnchorDecision["anchorRole"])
		? (value as TopicAnchorDecision["anchorRole"])
		: null;
}

function normalizeStringList(values: readonly string[]): readonly string[] {
	return [...new Set(values.map((value) => value.trim()).filter((value) => value.length > 0))];
}

function truncateForPrompt(value: string, maxChars: number): string {
	const normalized = value.replace(/\s+/g, " ").trim();
	if (normalized.length <= maxChars) return normalized;
	return `${normalized.slice(0, maxChars - 1)}...`;
}

function estimateTopicRefreshTokens(
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
): number {
	const claimChars = claims.reduce(
		(total, item) =>
			total +
			item.claim.statement.length +
			item.evidence.reduce((sum, evidence) => sum + evidence.excerpt.length, 0),
		0,
	);
	const insightChars = insights.reduce(
		(total, item) =>
			total +
			item.insight.text.length +
			item.evidence.reduce((sum, evidence) => sum + evidence.excerpt.length, 0),
		0,
	);
	return (
		1_200 + Math.ceil((claimChars + insightChars) / 4) + claims.length * 80 + insights.length * 60
	);
}

function findLatestEvidenceAt(
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
): Date | null {
	let latest: Date | null = null;
	for (const evidence of [
		...claims.flatMap((item) => item.evidence),
		...insights.flatMap((item) => item.evidence),
	]) {
		if (latest === null || evidence.createdAt.getTime() > latest.getTime()) {
			latest = evidence.createdAt;
		}
	}
	return latest;
}

function countUniqueEvidence(
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
): number {
	return new Set([
		...claims.flatMap((item) => item.evidence.map((evidence) => evidence.id)),
		...insights.flatMap((item) => item.evidence.map((evidence) => evidence.id)),
	]).size;
}

function countUniqueSourceProfiles(
	claims: readonly ClaimWithEvidence[],
	insights: readonly SynthesisInsightWithEvidence[],
): number {
	return new Set([
		...claims.flatMap((item) => [
			item.claim.sourceProfileId,
			...item.evidence.map((evidence) => evidence.sourceProfileId),
		]),
		...insights.flatMap((item) => [
			item.insight.sourceProfileId,
			...item.evidence.map((evidence) => evidence.sourceProfileId),
		]),
	]).size;
}

function matchesTopic(
	topic: Topic,
	text: string,
	labels: readonly string[],
	resolutionLabels: readonly string[],
): boolean {
	const topicKeys = new Set(
		[topic.title, ...resolutionLabels].map(normalizeTopicLabel).filter((label) => label.length > 0),
	);
	const textKey = normalizeTopicLabel(text);
	const metadataLabels = labels.map(normalizeTopicLabel);
	for (const topicKey of topicKeys) {
		if (metadataLabels.some((label) => label === topicKey)) return true;
		if (textKey.includes(topicKey)) return true;
	}
	return false;
}

function getMetadataTopicLabels(metadata: Record<string, unknown>): readonly string[] {
	const value = metadata["topicLabels"];
	if (!Array.isArray(value)) return [];
	return value
		.map((item) => (typeof item === "string" ? item.trim() : ""))
		.filter((item) => item.length > 0);
}

function compareClaimsForTopicPage(a: Claim, b: Claim): number {
	const trustDelta = claimTrustWeight(b.trustState) - claimTrustWeight(a.trustState);
	if (trustDelta !== 0) return trustDelta;
	return b.confidence - a.confidence;
}

function claimTrustWeight(trustState: ClaimTrustStateValue): number {
	switch (trustState) {
		case "reviewed":
			return 6;
		case "supported":
			return 5;
		case "draft":
			return 4;
		case "weak":
			return 3;
		case "conflicted":
			return 2;
		case "deprecated":
			return 0;
	}
}

function shortId(id: string): string {
	return id.slice(0, 8);
}

function normalizeSynthesisIdentity(value: string): string {
	return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function hasCompletedExtraction(
	items: readonly { readonly metadata: Record<string, unknown> }[],
	extractionInputHash: string,
): boolean {
	return items.some((item) => item.metadata["extractionInputHash"] === extractionInputHash);
}

async function hashSynthesisExtractionInput(input: {
	readonly operation: "claims" | "insights";
	readonly documentId: string;
	readonly sourceMaterial: SourceMaterial;
	readonly model: string;
	readonly promptVersion: string;
	readonly maxItems: number;
}): Promise<string> {
	const payload = JSON.stringify({
		operation: input.operation,
		documentId: input.documentId,
		sourceMaterialType: input.sourceMaterial.materialType,
		sourceText: input.sourceMaterial.text,
		sourceTruncated: input.sourceMaterial.truncated,
		model: input.model,
		promptVersion: input.promptVersion,
		maxItems: input.maxItems,
	});
	const encoded = new TextEncoder().encode(payload);
	const digest = await crypto.subtle.digest("SHA-256", encoded);
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function excludePersistedClaims(
	drafts: readonly NewClaimWithEvidence[],
	existing: readonly Claim[],
): readonly NewClaimWithEvidence[] {
	const persisted = new Set(existing.map((claim) => normalizeSynthesisIdentity(claim.statement)));
	return drafts.filter((item) => !persisted.has(normalizeSynthesisIdentity(item.claim.statement)));
}

function excludePersistedInsights(
	drafts: readonly NewSynthesisInsightWithEvidence[],
	existing: readonly SynthesisInsight[],
): readonly NewSynthesisInsightWithEvidence[] {
	const persisted = new Set(
		existing.map((insight) => `${insight.insightType}:${normalizeSynthesisIdentity(insight.text)}`),
	);
	return drafts.filter(
		(item) =>
			!persisted.has(
				`${item.insight.insightType}:${normalizeSynthesisIdentity(item.insight.text)}`,
			),
	);
}

function deduplicateClaims(items: readonly Claim[]): readonly Claim[] {
	const unique = new Map<string, Claim>();
	for (const claim of items) {
		const key = normalizeSynthesisIdentity(claim.statement);
		const current = unique.get(key);
		if (
			current === undefined ||
			claimTrustWeight(claim.trustState) > claimTrustWeight(current.trustState)
		) {
			unique.set(key, claim);
		}
	}
	return [...unique.values()];
}

function buildPersistableClaims(input: {
	readonly output: ClaimExtractionModelOutput;
	readonly document: Document;
	readonly sourceProfile: SourceProfile;
	readonly sourceMaterial: SourceMaterial;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly maxClaims: number;
	readonly weakenClaims: boolean;
	readonly extractionInputHash: string;
}): {
	readonly claims: readonly NewClaimWithEvidence[];
	readonly skippedClaims: number;
	readonly skippedEvidence: number;
} {
	const claims: NewClaimWithEvidence[] = [];
	const seenStatements = new Set<string>();
	let skippedClaims = 0;
	let skippedEvidence = 0;

	for (const candidate of getCandidateArray(input.output.claims).slice(0, input.maxClaims)) {
		const statement = candidate.statement.trim();
		if (statement.length === 0 || seenStatements.has(statement.toLowerCase())) {
			skippedClaims += 1;
			continue;
		}

		const evidence = [];
		for (const evidenceCandidate of candidate.evidence) {
			const excerpt = evidenceCandidate.excerpt.trim();
			const locationResult = resolveEvidenceLocation({
				excerpt,
				sourceMaterial: input.sourceMaterial,
				document: input.document,
				sourceProfile: input.sourceProfile,
			});
			if (locationResult === null) {
				skippedEvidence += 1;
				continue;
			}

			evidence.push({
				sourceProfileId: input.sourceProfile.id,
				documentId: input.document.id,
				modality: input.document.modality,
				excerpt,
				location: locationResult.location,
				extractionMethod: DEFAULT_EVIDENCE_EXTRACTION_METHOD,
				confidence: clampConfidence(evidenceCandidate.confidence),
				modelId: input.modelId,
				promptVersion: input.promptVersion,
				metadata: {
					sourceMaterial: input.sourceMaterial.materialType,
					sourceTruncated: input.sourceMaterial.truncated,
					...locationResult.metadata,
					...(evidenceCandidate.locator !== undefined
						? { locator: evidenceCandidate.locator }
						: {}),
				},
			});
		}

		if (evidence.length === 0) {
			skippedClaims += 1;
			continue;
		}

		seenStatements.add(statement.toLowerCase());
		const confidence = clampConfidence(candidate.confidence);
		const trustState = inferClaimTrustState(
			input.sourceProfile,
			confidence,
			input.weakenClaims,
		) as ClaimTrustStateValue;
		const sourceCoverage = buildSynthesisSourceCoverage(
			input.sourceProfile,
			evidence.length,
			trustState === ClaimTrustState.Weak,
		);

		claims.push({
			claim: {
				sourceProfileId: input.sourceProfile.id,
				documentId: input.document.id,
				statement,
				trustState,
				confidence,
				sourceCoverage,
				modelId: input.modelId,
				promptVersion: input.promptVersion,
				metadata: {
					topicLabels: normalizeTopicLabels(candidate.topicLabels),
					sourceMaterial: input.sourceMaterial.materialType,
					sourceTruncated: input.sourceMaterial.truncated,
					extractionInputHash: input.extractionInputHash,
				},
			},
			evidence,
		});
	}

	return { claims, skippedClaims, skippedEvidence };
}

function buildPersistableInsights(input: {
	readonly output: InsightExtractionModelOutput;
	readonly document: Document;
	readonly sourceProfile: SourceProfile;
	readonly sourceMaterial: SourceMaterial;
	readonly claims: readonly Claim[];
	readonly modelId: string;
	readonly promptVersion: string;
	readonly maxInsights: number;
	readonly weakenClaims: boolean;
	readonly extractionInputHash: string;
}): {
	readonly insights: readonly NewSynthesisInsightWithEvidence[];
	readonly skippedInsights: number;
	readonly skippedEvidence: number;
	readonly skippedTensions: number;
} {
	const claimIdsByStatement = buildClaimIdsByStatement(input.claims);
	const context = {
		document: input.document,
		sourceProfile: input.sourceProfile,
		sourceMaterial: input.sourceMaterial,
		modelId: input.modelId,
		promptVersion: input.promptVersion,
		weakenClaims: input.weakenClaims,
		extractionInputHash: input.extractionInputHash,
		claimIdsByStatement,
	};
	const examples = getCandidateArray(input.output.examples)
		.slice(0, input.maxInsights)
		.map((candidate) =>
			buildInsightDraft("example", candidate.text, candidate, context, {
				metadata: {},
			}),
		);
	const questions = getCandidateArray(input.output.openQuestions)
		.slice(0, input.maxInsights)
		.map((candidate) =>
			buildInsightDraft("open_question", candidate.question, candidate, context, {
				openQuestionStatus: DEFAULT_OPEN_QUESTION_STATUS,
				metadata: {
					...(candidate.rationale !== undefined ? { rationale: candidate.rationale } : {}),
				},
			}),
		);
	const tensions = getCandidateArray(input.output.tensions)
		.slice(0, input.maxInsights)
		.map((candidate) => buildTensionInsightDraft(candidate, context));

	return summarizeInsightDrafts([...examples, ...questions, ...tensions]);
}

function buildInsightDraft(
	insightType: SynthesisInsightType,
	text: string,
	candidate: BaseInsightExtractionCandidate,
	context: InsightDraftContext,
	options: {
		readonly metadata: Record<string, unknown>;
		readonly tensionKind?: TensionKind | null;
		readonly frameA?: string | null;
		readonly frameB?: string | null;
		readonly openQuestionStatus?: OpenQuestionStatus | null;
		readonly evidenceResult?: InsightEvidenceBuildResult;
	},
): InsightDraftResult {
	const normalizedText = text.trim();
	const evidenceResult =
		options.evidenceResult ?? buildInsightEvidence(candidate.evidence, context);
	if (normalizedText.length === 0 || evidenceResult.evidence.length === 0) {
		return {
			insight: null,
			skippedEvidence: evidenceResult.skippedEvidence,
			skippedTension: false,
		};
	}

	const claimIds = resolveRelatedClaimIds(candidate, context.claimIdsByStatement);
	const sourceCoverage = buildSynthesisSourceCoverage(
		context.sourceProfile,
		evidenceResult.evidence.length,
		context.weakenClaims,
	);

	return {
		insight: {
			insight: {
				insightType,
				sourceProfileId: context.sourceProfile.id,
				documentId: context.document.id,
				text: normalizedText,
				topicLabels: normalizeTopicLabels(candidate.topicLabels),
				confidence: clampConfidence(candidate.confidence),
				sourceCoverage,
				modelId: context.modelId,
				promptVersion: context.promptVersion,
				...(options.tensionKind !== undefined && { tensionKind: options.tensionKind }),
				...(options.frameA !== undefined && { frameA: options.frameA }),
				...(options.frameB !== undefined && { frameB: options.frameB }),
				...(options.openQuestionStatus !== undefined && {
					openQuestionStatus: options.openQuestionStatus,
				}),
				metadata: {
					sourceMaterial: context.sourceMaterial.materialType,
					sourceTruncated: context.sourceMaterial.truncated,
					extractionInputHash: context.extractionInputHash,
					...options.metadata,
				},
			},
			evidence: evidenceResult.evidence,
			claimIds,
		},
		skippedEvidence: evidenceResult.skippedEvidence,
		skippedTension: false,
	};
}

function buildTensionInsightDraft(
	candidate: TensionExtractionCandidate,
	context: InsightDraftContext,
): InsightDraftResult {
	const evidenceResult = buildInsightEvidence(candidate.evidence, context);
	const meaningful = isMeaningfulTensionCandidate({
		kind: candidate.tensionKind,
		confidence: candidate.confidence,
		frameA: candidate.frameA,
		frameB: candidate.frameB,
		evidenceCount: evidenceResult.evidence.length,
		dataQualityConcern: candidate.dataQualityConcern ?? false,
	});
	if (!meaningful) {
		return {
			insight: null,
			skippedEvidence: evidenceResult.skippedEvidence,
			skippedTension: true,
		};
	}

	return buildInsightDraft("tension", candidate.summary, candidate, context, {
		tensionKind: candidate.tensionKind,
		frameA: candidate.frameA.trim(),
		frameB: candidate.frameB.trim(),
		evidenceResult,
		metadata: {
			dataQualityConcern: candidate.dataQualityConcern ?? false,
		},
	});
}

interface InsightDraftContext {
	readonly document: Document;
	readonly sourceProfile: SourceProfile;
	readonly sourceMaterial: SourceMaterial;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly weakenClaims: boolean;
	readonly extractionInputHash: string;
	readonly claimIdsByStatement: ReadonlyMap<string, string>;
}

interface InsightDraftResult {
	readonly insight: NewSynthesisInsightWithEvidence | null;
	readonly skippedEvidence: number;
	readonly skippedTension: boolean;
}

interface InsightEvidenceBuildResult {
	readonly evidence: NewSynthesisInsightWithEvidence["evidence"];
	readonly skippedEvidence: number;
}

function buildInsightEvidence(
	candidates: readonly EvidenceExtractionCandidate[],
	context: InsightDraftContext,
): InsightEvidenceBuildResult {
	const evidence: NewEvidenceRecord[] = [];
	let skippedEvidence = 0;
	for (const candidate of candidates) {
		const excerpt = candidate.excerpt.trim();
		const locationResult = resolveEvidenceLocation({
			excerpt,
			sourceMaterial: context.sourceMaterial,
			document: context.document,
			sourceProfile: context.sourceProfile,
		});
		if (locationResult === null) {
			skippedEvidence += 1;
			continue;
		}

		evidence.push({
			sourceProfileId: context.sourceProfile.id,
			documentId: context.document.id,
			modality: context.document.modality,
			excerpt,
			location: locationResult.location,
			extractionMethod: DEFAULT_EVIDENCE_EXTRACTION_METHOD,
			confidence: clampConfidence(candidate.confidence),
			modelId: context.modelId,
			promptVersion: context.promptVersion,
			metadata: {
				sourceMaterial: context.sourceMaterial.materialType,
				sourceTruncated: context.sourceMaterial.truncated,
				...locationResult.metadata,
				...(candidate.locator !== undefined ? { locator: candidate.locator } : {}),
			},
		});
	}

	return { evidence, skippedEvidence };
}

function getCandidateArray<T>(value: readonly T[] | undefined): readonly T[] {
	return Array.isArray(value) ? value : [];
}

function resolveEvidenceLocation(input: {
	readonly excerpt: string;
	readonly sourceMaterial: SourceMaterial;
	readonly document: Document;
	readonly sourceProfile: SourceProfile;
}): {
	readonly location: EvidenceLocation;
	readonly metadata: Record<string, unknown>;
} | null {
	const location = findEvidenceTextLocation(input.sourceMaterial.text, input.excerpt);
	if (location !== null) return { location, metadata: {} };
	if (!allowsTranscriptReferenceEvidence(input.document, input.sourceProfile)) return null;

	return {
		location: createReferenceEvidenceLocation("transcript-generated-excerpt", input.document.url),
		metadata: {
			evidenceLocationPolicy: "transcript_reference_fallback",
			evidenceTraceability: "non_verbatim_transcript_excerpt",
		},
	};
}

function allowsTranscriptReferenceEvidence(
	document: Document,
	sourceProfile: SourceProfile,
): boolean {
	return (
		sourceProfile.completeness === "transcript_only" ||
		document.modality === "audio" ||
		document.modality === "video"
	);
}

function summarizeInsightDrafts(results: readonly InsightDraftResult[]): {
	readonly insights: readonly NewSynthesisInsightWithEvidence[];
	readonly skippedInsights: number;
	readonly skippedEvidence: number;
	readonly skippedTensions: number;
} {
	return {
		insights: results
			.map((result) => result.insight)
			.filter((insight): insight is NewSynthesisInsightWithEvidence => insight !== null),
		skippedInsights: results.filter((result) => result.insight === null).length,
		skippedEvidence: results.reduce((sum, result) => sum + result.skippedEvidence, 0),
		skippedTensions: results.filter((result) => result.skippedTension).length,
	};
}

function buildClaimIdsByStatement(claims: readonly Claim[]): ReadonlyMap<string, string> {
	return new Map(claims.map((claim) => [normalizeStatementKey(claim.statement), claim.id]));
}

function resolveRelatedClaimIds(
	candidate: Pick<BaseInsightExtractionCandidate, "claimIds" | "claimStatements">,
	claimIdsByStatement: ReadonlyMap<string, string>,
): readonly string[] {
	const ids = new Set<string>();
	const allowedClaimIds = new Set(claimIdsByStatement.values());
	for (const claimId of candidate.claimIds ?? []) {
		const normalizedClaimId = claimId.trim().toLowerCase();
		if (allowedClaimIds.has(normalizedClaimId)) ids.add(normalizedClaimId);
	}
	for (const statement of candidate.claimStatements ?? []) {
		const claimId = claimIdsByStatement.get(normalizeStatementKey(statement));
		if (claimId !== undefined) ids.add(claimId);
	}
	return [...ids].sort();
}

function normalizeStatementKey(statement: string): string {
	return statement.trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeExtractionInput(
	input: ExtractClaimsForDocumentInput,
): Result<NormalizedExtractionInput, DatabaseError> {
	const documentId = input.documentId.trim();
	if (documentId.length === 0) return err(invalidData("Document ID is required."));

	const maxClaims = input.maxClaims ?? 5;
	if (!Number.isInteger(maxClaims) || maxClaims < 1 || maxClaims > 10) {
		return err(invalidData("maxClaims must be an integer from 1 to 10."));
	}

	return ok({
		documentId,
		maxClaims,
		promptVersion: input.promptVersion?.trim() || DEFAULT_PROMPT_VERSION,
	});
}

function normalizeInsightExtractionInput(
	input: ExtractSynthesisInsightsForDocumentInput,
): Result<NormalizedInsightExtractionInput, DatabaseError> {
	const documentId = input.documentId.trim();
	if (documentId.length === 0) return err(invalidData("Document ID is required."));

	const maxInsights = input.maxInsights ?? 4;
	if (!Number.isInteger(maxInsights) || maxInsights < 1 || maxInsights > 8) {
		return err(invalidData("maxInsights must be an integer from 1 to 8."));
	}

	return ok({
		documentId,
		maxInsights,
		promptVersion: input.promptVersion?.trim() || DEFAULT_INSIGHT_PROMPT_VERSION,
	});
}

function normalizeReviewClaimTrustStateInput(
	input: ReviewClaimTrustStateInput,
): Result<Required<ReviewClaimTrustStateInput>, DatabaseError> {
	const claimId = input.claimId.trim();
	if (claimId.length === 0) return err(invalidData("Claim ID is required."));

	const actorId = input.actorId.trim();
	if (actorId.length === 0) return err(invalidData("Actor ID is required."));

	const reason = input.reason?.trim() || `Trust state changed to ${input.trustState}.`;
	return ok({
		claimId,
		trustState: input.trustState,
		actorId,
		reason,
	});
}

function normalizeMergeClaimsInput(
	input: MergeClaimsInput,
): Result<Required<MergeClaimsInput>, DatabaseError> {
	const sourceClaimId = input.sourceClaimId.trim();
	const targetClaimId = input.targetClaimId.trim();
	if (sourceClaimId.length === 0) return err(invalidData("Source Claim ID is required."));
	if (targetClaimId.length === 0) return err(invalidData("Target Claim ID is required."));
	if (sourceClaimId === targetClaimId) {
		return err(invalidData("A Claim cannot be merged into itself."));
	}

	const actorId = input.actorId.trim();
	if (actorId.length === 0) return err(invalidData("Actor ID is required."));

	return ok({
		sourceClaimId,
		targetClaimId,
		actorId,
		reason: input.reason?.trim() || "Duplicate Claim merged into canonical Claim.",
	});
}

function normalizeTopicPageInput(
	input: GenerateTopicPageInput,
): Result<NormalizedTopicPageInput, DatabaseError> {
	const identity = normalizeTopicPageIdentity(input);
	if (isErr(identity)) return identity;
	const limits = normalizeTopicPageContextLimits(input);
	if (isErr(limits)) return limits;
	const refreshMetadata = normalizeTopicPageRefreshMetadata(input);
	if (isErr(refreshMetadata)) return refreshMetadata;

	return ok({
		...identity.value,
		promptVersion: input.promptVersion?.trim() || DEFAULT_TOPIC_PAGE_PROMPT_VERSION,
		...limits.value,
		...refreshMetadata.value,
	});
}

function normalizeTopicPageIdentity(
	input: GenerateTopicPageInput,
): Result<NormalizedTopicPageIdentity, DatabaseError> {
	const topicId = input.topicId?.trim();
	const topicTitle = input.topicTitle?.trim();
	if (
		(topicId === undefined || topicId.length === 0) &&
		(topicTitle === undefined || topicTitle.length === 0)
	) {
		return err(invalidData("Topic ID or Topic title is required."));
	}

	return ok({
		...(topicId !== undefined && topicId.length > 0 ? { topicId } : {}),
		...(topicTitle !== undefined && topicTitle.length > 0 ? { topicTitle } : {}),
	});
}

function normalizeTopicPageContextLimits(
	input: GenerateTopicPageInput,
): Result<NormalizedTopicPageContextLimits, DatabaseError> {
	const maxClaims = input.maxClaims ?? 12;
	if (!Number.isInteger(maxClaims) || maxClaims < 1 || maxClaims > 24) {
		return err(invalidData("maxClaims must be an integer from 1 to 24."));
	}

	const maxInsights = input.maxInsights ?? 12;
	if (!Number.isInteger(maxInsights) || maxInsights < 0 || maxInsights > 30) {
		return err(invalidData("maxInsights must be an integer from 0 to 30."));
	}

	return ok({ maxClaims, maxInsights });
}

function normalizeTopicPageRefreshMetadata(
	input: GenerateTopicPageInput,
): Result<NormalizedTopicPageRefreshMetadata, DatabaseError> {
	const generationTrigger = input.generationTrigger ?? "on_demand";
	const refreshReason =
		input.refreshReason?.trim() ||
		(generationTrigger === "on_demand"
			? "Generated on demand."
			: "Refreshed because Topic Page became stale.");
	if (refreshReason.length > 500) {
		return err(invalidData("refreshReason must be 500 characters or fewer."));
	}
	if (
		input.nextRefreshAfter !== undefined &&
		input.nextRefreshAfter !== null &&
		Number.isNaN(input.nextRefreshAfter.getTime())
	) {
		return err(invalidData("nextRefreshAfter must be a valid Date."));
	}

	return ok({
		generationTrigger,
		refreshReason,
		...(input.nextRefreshAfter !== undefined ? { nextRefreshAfter: input.nextRefreshAfter } : {}),
	});
}

function normalizeTopicFreshnessOptions(
	topicId: string,
	input?: { readonly now?: Date; readonly maxAgeDays?: number },
): Result<NormalizedTopicFreshnessOptions, DatabaseError> {
	const id = topicId.trim();
	if (id.length === 0) return err(invalidData("Topic ID is required."));
	const maxAgeDays = input?.maxAgeDays ?? 30;
	if (!Number.isInteger(maxAgeDays) || maxAgeDays < 1 || maxAgeDays > 365) {
		return err(invalidData("maxAgeDays must be an integer from 1 to 365."));
	}
	return ok({
		topicId: id,
		maxAgeDays,
		...(input?.now !== undefined ? { now: input.now } : {}),
	});
}

function normalizeRefreshHighValueTopicPagesInput(
	input: RefreshHighValueTopicPagesInput,
): Result<NormalizedRefreshHighValueTopicPagesInput, DatabaseError> {
	const maxTopics = input.maxTopics ?? 5;
	if (!Number.isInteger(maxTopics) || maxTopics < 1 || maxTopics > 20) {
		return err(invalidData("maxTopics must be an integer from 1 to 20."));
	}

	const maxEstimatedTokens = input.maxEstimatedTokens ?? 12_000;
	if (
		!Number.isInteger(maxEstimatedTokens) ||
		maxEstimatedTokens < 1_000 ||
		maxEstimatedTokens > 100_000
	) {
		return err(invalidData("maxEstimatedTokens must be an integer from 1000 to 100000."));
	}

	const minRefreshIntervalHours = input.minRefreshIntervalHours ?? 6;
	if (
		!Number.isInteger(minRefreshIntervalHours) ||
		minRefreshIntervalHours < 1 ||
		minRefreshIntervalHours > 168
	) {
		return err(invalidData("minRefreshIntervalHours must be an integer from 1 to 168."));
	}

	const now = input.now ?? new Date();
	if (Number.isNaN(now.getTime())) return err(invalidData("now must be a valid Date."));

	return ok({ maxTopics, maxEstimatedTokens, minRefreshIntervalHours, now });
}

async function loadExtractionSource(
	documentId: string,
	deps: Pick<SynthesisExtractionDeps, "documentRepo" | "sourceProfileRepo">,
): RepositoryResult<{
	readonly document: Document;
	readonly sourceProfile: SourceProfile;
}> {
	const documentResult = await deps.documentRepo.findById(documentId);
	if (isErr(documentResult)) return documentResult;
	if (documentResult.value === null) return err(notFound("Document not found."));

	const sourceProfileResult = await deps.sourceProfileRepo.findByDocumentId(documentId);
	if (isErr(sourceProfileResult)) return sourceProfileResult;
	if (sourceProfileResult.value === null) {
		return err(notFound("Source Profile not found for document."));
	}

	return ok({
		document: documentResult.value,
		sourceProfile: sourceProfileResult.value,
	});
}

function buildRefusedExtractionResult(
	documentId: string,
	sourceProfileId: string,
	reason: string,
): SynthesisExtractionResult {
	return {
		status: "refused",
		documentId,
		sourceProfileId,
		reason,
		weakened: false,
		claimsCreated: 0,
		evidenceCreated: 0,
		skippedClaims: 0,
		skippedEvidence: 0,
		claims: [],
		aiUsageId: null,
	};
}

function buildRefusedInsightExtractionResult(
	documentId: string,
	sourceProfileId: string,
	reason: string,
): SynthesisInsightExtractionResult {
	return {
		status: "refused",
		documentId,
		sourceProfileId,
		reason,
		weakened: false,
		examplesCreated: 0,
		openQuestionsCreated: 0,
		tensionsCreated: 0,
		evidenceCreated: 0,
		skippedInsights: 0,
		skippedEvidence: 0,
		skippedTensions: 0,
		insights: [],
		aiUsageId: null,
	};
}

function buildEmptyExtractionResult(input: {
	readonly documentId: string;
	readonly sourceProfileId: string;
	readonly weakened: boolean;
	readonly skippedClaims: number;
	readonly skippedEvidence: number;
	readonly aiUsageId: string | null;
	readonly reason?: string;
}): SynthesisExtractionResult {
	return {
		status: "empty",
		documentId: input.documentId,
		sourceProfileId: input.sourceProfileId,
		reason:
			input.reason ??
			(input.skippedEvidence > 0
				? "No generated Claim had evidence excerpts traceable to the source text."
				: "The model returned no persistable Claims."),
		weakened: input.weakened,
		claimsCreated: 0,
		evidenceCreated: 0,
		skippedClaims: input.skippedClaims,
		skippedEvidence: input.skippedEvidence,
		claims: [],
		aiUsageId: input.aiUsageId,
	};
}

function buildCreatedExtractionResult(input: {
	readonly documentId: string;
	readonly sourceProfileId: string;
	readonly reason: string;
	readonly weakened: boolean;
	readonly claims: readonly ClaimWithEvidence[];
	readonly skippedClaims: number;
	readonly skippedEvidence: number;
	readonly aiUsageId: string;
}): SynthesisExtractionResult {
	return {
		status: "created",
		documentId: input.documentId,
		sourceProfileId: input.sourceProfileId,
		reason: input.reason,
		weakened: input.weakened,
		claimsCreated: input.claims.length,
		evidenceCreated: input.claims.reduce((sum, item) => sum + item.evidence.length, 0),
		skippedClaims: input.skippedClaims,
		skippedEvidence: input.skippedEvidence,
		claims: input.claims,
		aiUsageId: input.aiUsageId,
	};
}

function buildEmptyInsightExtractionResult(input: {
	readonly documentId: string;
	readonly sourceProfileId: string;
	readonly weakened: boolean;
	readonly skippedInsights: number;
	readonly skippedEvidence: number;
	readonly skippedTensions: number;
	readonly aiUsageId: string | null;
	readonly reason?: string;
}): SynthesisInsightExtractionResult {
	return {
		status: "empty",
		documentId: input.documentId,
		sourceProfileId: input.sourceProfileId,
		reason:
			input.reason ??
			(input.skippedEvidence > 0
				? "No generated Example, Open Question, or Tension had evidence excerpts traceable to the source text."
				: "The model returned no persistable Examples, Open Questions, or Tensions."),
		weakened: input.weakened,
		examplesCreated: 0,
		openQuestionsCreated: 0,
		tensionsCreated: 0,
		evidenceCreated: 0,
		skippedInsights: input.skippedInsights,
		skippedEvidence: input.skippedEvidence,
		skippedTensions: input.skippedTensions,
		insights: [],
		aiUsageId: input.aiUsageId,
	};
}

function buildCreatedInsightExtractionResult(input: {
	readonly documentId: string;
	readonly sourceProfileId: string;
	readonly reason: string;
	readonly weakened: boolean;
	readonly insights: readonly SynthesisInsightWithEvidence[];
	readonly skippedInsights: number;
	readonly skippedEvidence: number;
	readonly skippedTensions: number;
	readonly aiUsageId: string;
}): SynthesisInsightExtractionResult {
	return {
		status: "created",
		documentId: input.documentId,
		sourceProfileId: input.sourceProfileId,
		reason: input.reason,
		weakened: input.weakened,
		examplesCreated: countInsightsByType(input.insights, "example"),
		openQuestionsCreated: countInsightsByType(input.insights, "open_question"),
		tensionsCreated: countInsightsByType(input.insights, "tension"),
		evidenceCreated: input.insights.reduce((sum, item) => sum + item.evidence.length, 0),
		skippedInsights: input.skippedInsights,
		skippedEvidence: input.skippedEvidence,
		skippedTensions: input.skippedTensions,
		insights: input.insights,
		aiUsageId: input.aiUsageId,
	};
}

function countInsightsByType(
	insights: readonly SynthesisInsightWithEvidence[],
	insightType: SynthesisInsightType,
): number {
	return insights.filter((item) => item.insight.insightType === insightType).length;
}

function buildClaimExtractionMessages(
	document: Document,
	sourceProfile: SourceProfile,
	sourceMaterial: SourceMaterial,
	maxClaims: number,
): readonly LLMMessage[] {
	return [
		{
			role: "system",
			content:
				"You extract source-backed knowledge Claims. Return only Claims directly supported by exact Evidence excerpts copied from the provided source text. Do not infer beyond the source. Skip weakly grounded ideas.",
		},
		{
			role: "user",
			content: JSON.stringify(
				{
					task: "Extract concise Claims and source Evidence.",
					maxClaims,
					document: {
						id: document.id,
						title: document.title,
						author: document.author,
						modality: document.modality,
					},
					sourceProfile: {
						id: sourceProfile.id,
						origin: sourceProfile.origin,
						completeness: sourceProfile.completeness,
						trust: sourceProfile.trust,
						claimPolicy: sourceProfile.claimPolicy,
						availableMaterial: sourceProfile.availableMaterial,
						missingMaterial: sourceProfile.missingMaterial,
					},
					requirements: [
						"Each evidence.excerpt must be an exact substring of sourceText.",
						"Prefer one clear Claim over multiple overlapping Claims.",
						"Use confidence from 0 to 1.",
					],
					sourceText: sourceMaterial.text,
				},
				null,
				2,
			),
		},
	];
}

function buildInsightExtractionMessages(
	document: Document,
	sourceProfile: SourceProfile,
	sourceMaterial: SourceMaterial,
	claims: readonly Claim[],
	maxInsights: number,
): readonly LLMMessage[] {
	return [
		{
			role: "system",
			content:
				"You extract Examples, Open Questions, and meaningful Tensions from source-backed knowledge. Return only objects supported by exact Evidence excerpts copied from the provided source text. Do not convert extraction errors, garbled content, or missing context into Tensions; mark those tension candidates with dataQualityConcern instead.",
		},
		{
			role: "user",
			content: JSON.stringify(
				{
					task: "Extract source-backed Examples, Open Questions, and Tensions for synthesis inspection.",
					maxInsightsPerType: maxInsights,
					document: {
						id: document.id,
						title: document.title,
						author: document.author,
						modality: document.modality,
					},
					sourceProfile: {
						id: sourceProfile.id,
						origin: sourceProfile.origin,
						completeness: sourceProfile.completeness,
						trust: sourceProfile.trust,
						claimPolicy: sourceProfile.claimPolicy,
						availableMaterial: sourceProfile.availableMaterial,
						missingMaterial: sourceProfile.missingMaterial,
					},
					claims: claims.map((claim) => ({
						id: claim.id,
						statement: claim.statement,
						trustState: claim.trustState,
						confidence: claim.confidence,
					})),
					requirements: [
						"Each evidence.excerpt must be an exact substring of sourceText.",
						"Examples must illustrate a Claim or source-backed idea concretely.",
						"Open Questions must expose unresolved conceptual uncertainty raised by the source.",
						"Tensions must be real disagreement, trade-off, contradiction, or competing frame.",
						"Set dataQualityConcern true when a possible Tension is better explained by bad data, missing context, OCR/transcript noise, or extraction failure.",
						"Use claimIds when a related Claim ID is provided; otherwise use claimStatements that exactly match a provided Claim statement.",
						"Use confidence from 0 to 1.",
					],
					sourceText: sourceMaterial.text,
				},
				null,
				2,
			),
		},
	];
}

function selectSourceMaterial(document: Document): SourceMaterial | null {
	const material = [
		["content", document.content],
		["html_content", document.htmlContent ? htmlToPlainText(document.htmlContent) : null],
		["summary", document.summary],
	] as const;

	for (const [materialType, value] of material) {
		const normalized = normalizeText(value);
		if (normalized === null) continue;
		const truncated = normalized.length > MAX_SOURCE_CHARS;
		return {
			text: truncated ? normalized.slice(0, MAX_SOURCE_CHARS) : normalized,
			materialType,
			truncated,
		};
	}

	return null;
}

function htmlToPlainText(html: string): string {
	return html
		.replace(/<script[\s\S]*?<\/script>/gi, " ")
		.replace(/<style[\s\S]*?<\/style>/gi, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function normalizeText(value: string | null): string | null {
	if (value === null) return null;
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : null;
}

function normalizeTopicLabels(labels: readonly string[] | undefined): readonly string[] {
	if (labels === undefined) return [];
	return [...new Set(labels.map((label) => label.trim()).filter((label) => label.length > 0))];
}

async function recordAiUsage(
	deps: Pick<SynthesisExtractionDeps, "aiUsageRepo">,
	input: {
		readonly modelId: string;
		readonly usage: LLMUsage;
		readonly documentId?: string;
		readonly operation?: string;
	},
) {
	return deps.aiUsageRepo.create({
		provider: "openrouter",
		modelId: input.modelId,
		inputTokens: input.usage.promptTokens,
		outputTokens: input.usage.completionTokens,
		totalTokens: input.usage.totalTokens,
		totalCostUsd: input.usage.cost ?? null,
		operation: input.operation ?? "claim_extraction_and_evidence_linking",
		documentId: input.documentId ?? null,
		cached: false,
	});
}

function formatPortError(error: unknown): string {
	if (typeof error === "object" && error !== null && "message" in error) {
		const message = (error as { readonly message?: unknown }).message;
		if (typeof message === "string" && message.trim().length > 0) return message;
	}
	if (error instanceof Error && error.message.trim().length > 0) return error.message;
	if (typeof error === "string" && error.trim().length > 0) return error;
	return "Unknown error";
}

function notFound(message: string): DatabaseError {
	return {
		code: "NOT_FOUND",
		message,
	};
}

function invalidData(message: string): DatabaseError {
	return {
		code: "INVALID_DATA",
		message,
	};
}
