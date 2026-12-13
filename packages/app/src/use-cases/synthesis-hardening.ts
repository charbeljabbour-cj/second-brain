/**
 * Synthesis Hardening Use Cases
 *
 * Cross-cutting quality, replay, canonicalization, and observability flows for
 * the Knowledge Synthesis Layer. These functions compose existing repositories
 * and preserve the audit paths already owned by Gap Queue, Claim review, and
 * Topic Page versioning.
 */

import { createGapQueueItemsFromSourceProfile } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import type { ILLMClient } from "../ports/llm.ts";
import type {
	AiUsageStats,
	Claim,
	ClaimTrustState,
	DatabaseError,
	Document,
	EvidenceRecord,
	GapQueueItem,
	IAiUsageRepository,
	IDocumentRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
	RepositoryResult,
	SourceProfile,
	TopicPageFreshnessStatus,
	TopicPageListItem,
	TopicPageWithContent,
} from "../ports/repositories.ts";
import { rebuildGapQueueFromSourceProfiles } from "./gap-queue.ts";
import { evaluateTopicFreshness } from "./synthesis.ts";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;
const CLAIM_TRUST_STATES: readonly ClaimTrustState[] = [
	"draft",
	"supported",
	"reviewed",
	"weak",
	"conflicted",
	"deprecated",
];
const FAILED_GAP_RUN_STATUSES = new Set(["retryable_failed", "terminal_failed", "refused"]);
const SYNTHESIS_OPERATION_PREFIXES = [
	"claim_extraction",
	"example_question_tension_extraction",
	"topic_page_generation",
	"topic_page_refresh",
];

export interface SynthesisHardeningDeps {
	readonly documentRepo: IDocumentRepository;
	readonly sourceProfileRepo: ISourceProfileRepository;
	readonly gapQueueRepo: IGapQueueRepository;
	readonly synthesisRepo: ISynthesisRepository;
	readonly aiUsageRepo: IAiUsageRepository;
	readonly llmClient?: ILLMClient;
}

export interface SynthesisHardeningDashboardInput {
	readonly limit?: number;
}

export interface SynthesisHardeningDashboard {
	readonly summary: {
		readonly unresolvedGapCount: number;
		readonly staleTopicPageCount: number;
		readonly failedTopicPageCount: number;
		readonly synthesisFailureCount: number;
		readonly totalAiCostUsd: number;
		readonly canonicalizationCandidateCount: number;
	};
	readonly unresolvedGaps: readonly GapQueueItem[];
	readonly staleTopicPages: readonly TopicPageListItem[];
	readonly failedTopicPages: readonly TopicPageListItem[];
	readonly synthesisFailures: readonly SynthesisFailure[];
	readonly trustStateDistribution: Record<ClaimTrustState, number>;
	readonly aiCostByOperation: readonly AiCostByOperation[];
	readonly canonicalizationCandidates: readonly SynthesisCanonicalizationCandidate[];
}

export interface SynthesisFailure {
	readonly objectType: "gap_queue_item" | "topic";
	readonly objectId: string;
	readonly label: string;
	readonly reason: string;
	readonly occurredAt: Date | null;
}

export interface AiCostByOperation {
	readonly operation: string;
	readonly count: number;
	readonly totalTokens: number;
	readonly totalCostUsd: number;
	readonly averageLatencyMs: number | null;
	readonly synthesisOperation: boolean;
}

export interface SynthesisCanonicalizationInput {
	readonly limit?: number;
}

export interface SynthesisCanonicalizationCandidate {
	readonly id: string;
	readonly objectType: "claim" | "topic" | "source";
	readonly canonicalId: string;
	readonly duplicateIds: readonly string[];
	readonly confidence: number;
	readonly reason: string;
	readonly action:
		| "merge_claims"
		| "review_topic_canonicalization"
		| "review_source_canonicalization";
}

export interface SynthesisRebuildInput {
	readonly dryRun?: boolean;
	readonly sourceProfileLimit?: number;
	readonly topicPageLimit?: number;
	readonly maxAgeDays?: number;
	readonly now?: Date;
}

export interface SynthesisRebuildResult {
	readonly mode: "dry_run" | "execute";
	readonly sourceProfilesScanned: number;
	readonly expectedGapQueueItems: number;
	readonly gapQueueItemsCreated: number;
	readonly gapQueueItemsRefreshed: number;
	readonly topicPagesScanned: number;
	readonly topicsAlreadyStale: number;
	readonly topicsMarkedFresh: number;
	readonly topicsMarkedStale: number;
	readonly topicEvaluationsFailed: number;
	readonly auditability: {
		readonly destructiveDeletes: 0;
		readonly topicPageVersionsPreserved: boolean;
		readonly previousPageLinksPreserved: number;
		readonly gapQueueEventsPreserved: boolean;
	};
}

export interface TopicPageProvenanceExplanation {
	readonly topicPageId: string;
	readonly topicId: string;
	readonly title: string;
	readonly version: number;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly generationInputHash: string;
	readonly previousPageId: string | null;
	readonly generatedAt: Date;
	readonly sourceQualityStatus: TopicPageWithContent["page"]["sourceQualityStatus"];
	readonly keyPoints: readonly TopicPageProvenanceKeyPoint[];
}

export interface TopicPageProvenanceKeyPoint {
	readonly text: string;
	readonly claims: readonly TopicPageProvenanceClaim[];
	readonly evidence: readonly TopicPageProvenanceEvidence[];
	readonly missingClaimIds: readonly string[];
	readonly missingEvidenceIds: readonly string[];
}

export interface TopicPageProvenanceClaim {
	readonly id: string;
	readonly statement: string;
	readonly trustState: ClaimTrustState;
	readonly confidence: number;
	readonly sourceProfileId: string;
	readonly documentId: string;
}

export interface TopicPageProvenanceEvidence {
	readonly id: string;
	readonly excerpt: string;
	readonly confidence: number;
	readonly sourceProfileId: string;
	readonly documentId: string;
	readonly modality: string;
}

interface CanonicalSourceProfile {
	readonly profile: SourceProfile;
	readonly document: Document;
}

interface NormalizedSynthesisRebuildInput {
	readonly dryRun: boolean;
	readonly sourceProfileLimit: number;
	readonly topicPageLimit: number;
	readonly maxAgeDays?: number;
	readonly now?: Date;
}

interface SynthesisRebuildContext {
	readonly sourceProfiles: readonly SourceProfile[];
	readonly topicPages: readonly TopicPageListItem[];
	readonly expectedGapQueueItems: number;
	readonly topicsAlreadyStale: number;
	readonly previousPageLinksPreserved: number;
}

interface ExecutedSynthesisRebuildCounters {
	readonly gapQueueItemsCreated: number;
	readonly gapQueueItemsRefreshed: number;
	readonly topicsMarkedFresh: number;
	readonly topicsMarkedStale: number;
	readonly topicEvaluationsFailed: number;
}

const EMPTY_EXECUTED_REBUILD_COUNTERS: ExecutedSynthesisRebuildCounters = {
	gapQueueItemsCreated: 0,
	gapQueueItemsRefreshed: 0,
	topicsMarkedFresh: 0,
	topicsMarkedStale: 0,
	topicEvaluationsFailed: 0,
};

export async function getSynthesisHardeningDashboard(
	input: SynthesisHardeningDashboardInput,
	deps: SynthesisHardeningDeps,
): RepositoryResult<SynthesisHardeningDashboard> {
	const normalizedLimit = normalizeLimit(input.limit, "Dashboard limit");
	if (isErr(normalizedLimit)) return normalizedLimit;
	const limit = normalizedLimit.value;

	const [unresolvedGaps, topicPages, trustDistribution, aiStats, canonicalizationCandidates] =
		await Promise.all([
			deps.gapQueueRepo.findAll({ limit, offset: 0 }, { status: ["open", "deferred"] }),
			deps.synthesisRepo.findTopicPages({ limit, offset: 0 }),
			getTrustStateDistribution(deps.synthesisRepo),
			deps.aiUsageRepo.getStats(),
			listSynthesisCanonicalizationCandidates({ limit }, deps),
		]);

	if (isErr(unresolvedGaps)) return unresolvedGaps;
	if (isErr(topicPages)) return topicPages;
	if (isErr(trustDistribution)) return trustDistribution;
	if (isErr(aiStats)) return aiStats;
	if (isErr(canonicalizationCandidates)) return canonicalizationCandidates;

	const staleTopicPages = topicPages.value.items.filter(
		(item) => item.topic.freshnessStatus === "stale",
	);
	const failedTopicPages = topicPages.value.items.filter(
		(item) => item.topic.freshnessStatus === "failed",
	);
	const failedGapRuns = unresolvedGaps.value.items.filter((item) =>
		FAILED_GAP_RUN_STATUSES.has(item.lastRunStatus),
	);
	const synthesisFailures = [
		...failedGapRuns.map(
			(item): SynthesisFailure => ({
				objectType: "gap_queue_item",
				objectId: item.id,
				label: item.gapType,
				reason: item.lastRunReason ?? "Gap Queue automation failed.",
				occurredAt: item.lastRunAt,
			}),
		),
		...failedTopicPages.map(
			(item): SynthesisFailure => ({
				objectType: "topic",
				objectId: item.topic.id,
				label: item.topic.title,
				reason: item.topic.staleReason ?? "Topic Page refresh failed.",
				occurredAt: item.topic.updatedAt,
			}),
		),
	];
	const aiCostByOperation = formatAiCostByOperation(aiStats.value);

	return ok({
		summary: {
			unresolvedGapCount: unresolvedGaps.value.total,
			staleTopicPageCount: staleTopicPages.length,
			failedTopicPageCount: failedTopicPages.length,
			synthesisFailureCount: synthesisFailures.length,
			totalAiCostUsd: aiStats.value.totalCostUsd,
			canonicalizationCandidateCount: canonicalizationCandidates.value.length,
		},
		unresolvedGaps: unresolvedGaps.value.items,
		staleTopicPages,
		failedTopicPages,
		synthesisFailures,
		trustStateDistribution: trustDistribution.value,
		aiCostByOperation,
		canonicalizationCandidates: canonicalizationCandidates.value,
	});
}

export async function listSynthesisCanonicalizationCandidates(
	input: SynthesisCanonicalizationInput,
	deps: SynthesisHardeningDeps,
): RepositoryResult<readonly SynthesisCanonicalizationCandidate[]> {
	const normalizedLimit = normalizeLimit(input.limit, "Canonicalization limit");
	if (isErr(normalizedLimit)) return normalizedLimit;
	const limit = normalizedLimit.value;
	const [claims, topicPages, sourceProfiles] = await Promise.all([
		deps.synthesisRepo.findClaims({ limit, offset: 0 }),
		deps.synthesisRepo.findTopicPages({ limit, offset: 0 }),
		deps.sourceProfileRepo.findAll({ limit, offset: 0 }),
	]);

	if (isErr(claims)) return claims;
	if (isErr(topicPages)) return topicPages;
	if (isErr(sourceProfiles)) return sourceProfiles;

	const sourceProfilesWithDocuments = await hydrateSourceProfilesWithDocuments(
		sourceProfiles.value.items,
		deps.documentRepo,
	);
	if (isErr(sourceProfilesWithDocuments)) return sourceProfilesWithDocuments;

	return ok([
		...findClaimCanonicalizationCandidates(claims.value.items),
		...findTopicCanonicalizationCandidates(topicPages.value.items),
		...findSourceCanonicalizationCandidates(sourceProfilesWithDocuments.value),
	]);
}

export async function runSynthesisRebuild(
	input: SynthesisRebuildInput,
	deps: SynthesisHardeningDeps,
): RepositoryResult<SynthesisRebuildResult> {
	const normalized = normalizeSynthesisRebuildInput(input);
	if (isErr(normalized)) return normalized;
	const context = await collectSynthesisRebuildContext(normalized.value, deps);
	if (isErr(context)) return context;
	const counters = normalized.value.dryRun
		? ok(EMPTY_EXECUTED_REBUILD_COUNTERS)
		: await executeSynthesisRebuild(normalized.value, context.value.topicPages, deps);
	if (isErr(counters)) return counters;

	return ok(buildSynthesisRebuildResult(normalized.value, context.value, counters.value));
}

function normalizeSynthesisRebuildInput(
	input: SynthesisRebuildInput,
): Result<NormalizedSynthesisRebuildInput, DatabaseError> {
	const normalizedSourceProfileLimit = normalizeLimit(
		input.sourceProfileLimit,
		"Source Profile limit",
	);
	if (isErr(normalizedSourceProfileLimit)) return normalizedSourceProfileLimit;
	const normalizedTopicPageLimit = normalizeLimit(input.topicPageLimit, "Topic Page limit");
	if (isErr(normalizedTopicPageLimit)) return normalizedTopicPageLimit;
	return ok({
		dryRun: input.dryRun ?? true,
		sourceProfileLimit: normalizedSourceProfileLimit.value,
		topicPageLimit: normalizedTopicPageLimit.value,
		...(input.maxAgeDays !== undefined ? { maxAgeDays: input.maxAgeDays } : {}),
		...(input.now !== undefined ? { now: input.now } : {}),
	});
}

async function collectSynthesisRebuildContext(
	input: NormalizedSynthesisRebuildInput,
	deps: SynthesisHardeningDeps,
): RepositoryResult<SynthesisRebuildContext> {
	const sourceProfiles = await deps.sourceProfileRepo.findAll({
		limit: input.sourceProfileLimit,
		offset: 0,
	});
	if (isErr(sourceProfiles)) return sourceProfiles;

	const topicPages = await deps.synthesisRepo.findTopicPages({
		limit: input.topicPageLimit,
		offset: 0,
	});
	if (isErr(topicPages)) return topicPages;

	const expectedGapQueueItems = sourceProfiles.value.items.reduce(
		(total, profile) => total + createGapQueueItemsFromSourceProfile(profile).length,
		0,
	);
	const previousPageLinksPreserved = topicPages.value.items.filter(
		(item) => item.page.previousPageId !== null,
	).length;
	const topicsAlreadyStale = topicPages.value.items.filter((item) =>
		isRefreshProblemStatus(item.topic.freshnessStatus),
	).length;

	return ok({
		sourceProfiles: sourceProfiles.value.items,
		topicPages: topicPages.value.items,
		expectedGapQueueItems,
		topicsAlreadyStale,
		previousPageLinksPreserved,
	});
}

async function executeSynthesisRebuild(
	input: NormalizedSynthesisRebuildInput,
	topicPages: readonly TopicPageListItem[],
	deps: SynthesisHardeningDeps,
): RepositoryResult<ExecutedSynthesisRebuildCounters> {
	const gapRebuild = await rebuildGapQueueFromSourceProfiles(deps, {
		limit: input.sourceProfileLimit,
		offset: 0,
	});
	if (isErr(gapRebuild)) return gapRebuild;
	const llmClient = deps.llmClient;
	if (llmClient === undefined) {
		return err(invalidData("LLM client is required to execute Topic freshness rebuilds."));
	}

	const topicCounters = await executeTopicFreshnessEvaluations(input, topicPages, {
		...deps,
		llmClient,
	});
	return ok({
		gapQueueItemsCreated: gapRebuild.value.itemsCreated,
		gapQueueItemsRefreshed: gapRebuild.value.itemsRefreshed,
		...topicCounters,
	});
}

async function executeTopicFreshnessEvaluations(
	input: NormalizedSynthesisRebuildInput,
	topicPages: readonly TopicPageListItem[],
	deps: Required<Pick<SynthesisHardeningDeps, "llmClient">> & SynthesisHardeningDeps,
): Promise<
	Pick<
		ExecutedSynthesisRebuildCounters,
		"topicsMarkedFresh" | "topicsMarkedStale" | "topicEvaluationsFailed"
	>
> {
	let topicsMarkedFresh = 0;
	let topicsMarkedStale = 0;
	let topicEvaluationsFailed = 0;

	for (const item of topicPages) {
		const freshness = await evaluateTopicFreshness(
			item.topic.id,
			{
				synthesisRepo: deps.synthesisRepo,
				aiUsageRepo: deps.aiUsageRepo,
				llmClient: deps.llmClient,
			},
			{
				...(input.maxAgeDays !== undefined ? { maxAgeDays: input.maxAgeDays } : {}),
				...(input.now !== undefined ? { now: input.now } : {}),
			},
		);
		if (isErr(freshness)) {
			topicEvaluationsFailed += 1;
		} else if (freshness.value.freshnessStatus === "fresh") {
			topicsMarkedFresh += 1;
		} else {
			topicsMarkedStale += 1;
		}
	}

	return { topicsMarkedFresh, topicsMarkedStale, topicEvaluationsFailed };
}

function buildSynthesisRebuildResult(
	input: NormalizedSynthesisRebuildInput,
	context: SynthesisRebuildContext,
	counters: ExecutedSynthesisRebuildCounters,
): SynthesisRebuildResult {
	return {
		mode: input.dryRun ? "dry_run" : "execute",
		sourceProfilesScanned: context.sourceProfiles.length,
		expectedGapQueueItems: context.expectedGapQueueItems,
		gapQueueItemsCreated: counters.gapQueueItemsCreated,
		gapQueueItemsRefreshed: counters.gapQueueItemsRefreshed,
		topicPagesScanned: context.topicPages.length,
		topicsAlreadyStale: context.topicsAlreadyStale,
		topicsMarkedFresh: counters.topicsMarkedFresh,
		topicsMarkedStale: counters.topicsMarkedStale,
		topicEvaluationsFailed: counters.topicEvaluationsFailed,
		auditability: {
			destructiveDeletes: 0,
			topicPageVersionsPreserved: true,
			previousPageLinksPreserved: context.previousPageLinksPreserved,
			gapQueueEventsPreserved: true,
		},
	};
}

export async function explainTopicPageProvenance(
	topicPageId: string,
	deps: Pick<SynthesisHardeningDeps, "synthesisRepo">,
): RepositoryResult<TopicPageProvenanceExplanation> {
	const normalizedId = topicPageId.trim();
	if (normalizedId.length === 0) return err(invalidData("Topic Page ID is required."));

	const page = await deps.synthesisRepo.findTopicPageById(normalizedId);
	if (isErr(page)) return page;
	if (page.value === null) return err(notFound("Topic Page not found."));

	const claimsById = new Map(page.value.claims.map((item) => [item.claim.id, item.claim]));
	const evidenceById = mapTopicPageEvidence(page.value);
	const keyPoints = page.value.page.structuredContent.keyPoints.map((point) => {
		const claims = point.claimIds
			.map((claimId) => claimsById.get(claimId))
			.filter((claim): claim is Claim => claim !== undefined)
			.map(toProvenanceClaim);
		const evidence = point.evidenceIds
			.map((evidenceId) => evidenceById.get(evidenceId))
			.filter((record): record is EvidenceRecord => record !== undefined)
			.map(toProvenanceEvidence);

		return {
			text: point.text,
			claims,
			evidence,
			missingClaimIds: point.claimIds.filter((claimId) => !claimsById.has(claimId)),
			missingEvidenceIds: point.evidenceIds.filter((evidenceId) => !evidenceById.has(evidenceId)),
		};
	});

	return ok({
		topicPageId: page.value.page.id,
		topicId: page.value.topic.id,
		title: page.value.topic.title,
		version: page.value.page.version,
		modelId: page.value.page.modelId,
		promptVersion: page.value.page.promptVersion,
		generationInputHash: page.value.page.generationInputHash,
		previousPageId: page.value.page.previousPageId,
		generatedAt: page.value.page.generatedAt,
		sourceQualityStatus: page.value.page.sourceQualityStatus,
		keyPoints,
	});
}

async function getTrustStateDistribution(
	repo: ISynthesisRepository,
): RepositoryResult<Record<ClaimTrustState, number>> {
	const distribution = {
		draft: 0,
		supported: 0,
		reviewed: 0,
		weak: 0,
		conflicted: 0,
		deprecated: 0,
	};

	for (const trustState of CLAIM_TRUST_STATES) {
		const result = await repo.findClaims({ limit: 1, offset: 0 }, { trustState });
		if (isErr(result)) return result;
		distribution[trustState] = result.value.total;
	}

	return ok(distribution);
}

function formatAiCostByOperation(stats: AiUsageStats): readonly AiCostByOperation[] {
	return Object.entries(stats.byOperation)
		.map(([operation, operationStats]) => ({
			operation,
			count: operationStats.count,
			totalTokens: operationStats.totalTokens,
			totalCostUsd: operationStats.totalCostUsd,
			averageLatencyMs: operationStats.averageLatencyMs,
			synthesisOperation: isSynthesisOperation(operation),
		}))
		.sort((a, b) => b.totalCostUsd - a.totalCostUsd || b.totalTokens - a.totalTokens);
}

function isSynthesisOperation(operation: string): boolean {
	return SYNTHESIS_OPERATION_PREFIXES.some((prefix) => operation.startsWith(prefix));
}

async function hydrateSourceProfilesWithDocuments(
	profiles: readonly SourceProfile[],
	documentRepo: IDocumentRepository,
): RepositoryResult<readonly CanonicalSourceProfile[]> {
	const hydrated: CanonicalSourceProfile[] = [];
	for (const profile of profiles) {
		const document = await documentRepo.findById(profile.documentId);
		if (isErr(document)) return document;
		if (document.value !== null) hydrated.push({ profile, document: document.value });
	}
	return ok(hydrated);
}

function findClaimCanonicalizationCandidates(
	claims: readonly Claim[],
): readonly SynthesisCanonicalizationCandidate[] {
	const groups = groupByCanonicalKey(claims, (claim) => claim.statement);
	return [...groups.entries()].flatMap(([key, group]) => {
		if (group.length < 2) return [];
		const sorted = [...group].sort(compareCanonicalClaims);
		const canonical = sorted[0];
		if (canonical === undefined) return [];
		const duplicateIds = sorted.slice(1).map((claim) => claim.id);
		return [
			{
				id: `claim:${key}:${canonical.id}`,
				objectType: "claim" as const,
				canonicalId: canonical.id,
				duplicateIds,
				confidence: Math.min(1, 0.75 + duplicateIds.length * 0.05),
				reason: "Claims normalize to the same statement.",
				action: "merge_claims" as const,
			},
		];
	});
}

function findTopicCanonicalizationCandidates(
	items: readonly TopicPageListItem[],
): readonly SynthesisCanonicalizationCandidate[] {
	const uniqueTopics = new Map<string, TopicPageListItem["topic"]>();
	for (const item of items) uniqueTopics.set(item.topic.id, item.topic);
	const groups = groupByCanonicalKey([...uniqueTopics.values()], (topic) => topic.title);

	return [...groups.entries()].flatMap(([key, group]) => {
		if (group.length < 2) return [];
		const sorted = [...group].sort((a, b) => b.highValueScore - a.highValueScore);
		const canonical = sorted[0];
		if (canonical === undefined) return [];
		return [
			{
				id: `topic:${key}:${canonical.id}`,
				objectType: "topic" as const,
				canonicalId: canonical.id,
				duplicateIds: sorted.slice(1).map((topic) => topic.id),
				confidence: 0.8,
				reason: "Topics normalize to the same title.",
				action: "review_topic_canonicalization" as const,
			},
		];
	});
}

function findSourceCanonicalizationCandidates(
	items: readonly CanonicalSourceProfile[],
): readonly SynthesisCanonicalizationCandidate[] {
	const groups = groupByCanonicalKey(items, (item) => item.document.url || item.document.title);
	return [...groups.entries()].flatMap(([key, group]) => {
		if (group.length < 2) return [];
		const sorted = [...group].sort(
			(a, b) => b.document.savedAt.getTime() - a.document.savedAt.getTime(),
		);
		const canonical = sorted[0];
		if (canonical === undefined) return [];
		return [
			{
				id: `source:${key}:${canonical.profile.id}`,
				objectType: "source" as const,
				canonicalId: canonical.profile.id,
				duplicateIds: sorted.slice(1).map((item) => item.profile.id),
				confidence: 0.85,
				reason: "Source Profiles point to the same canonical URL or title.",
				action: "review_source_canonicalization" as const,
			},
		];
	});
}

function groupByCanonicalKey<T>(
	items: readonly T[],
	getValue: (item: T) => string,
): ReadonlyMap<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const item of items) {
		const key = canonicalKey(getValue(item));
		if (key.length === 0) continue;
		const group = groups.get(key) ?? [];
		group.push(item);
		groups.set(key, group);
	}
	return groups;
}

function canonicalKey(value: string): string {
	return value
		.toLowerCase()
		.replace(/^https?:\/\//, "")
		.replace(/^www\./, "")
		.replace(/\/$/, "")
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

function compareCanonicalClaims(a: Claim, b: Claim): number {
	const trustDelta = claimTrustWeight(b.trustState) - claimTrustWeight(a.trustState);
	if (trustDelta !== 0) return trustDelta;
	return b.confidence - a.confidence;
}

function claimTrustWeight(trustState: ClaimTrustState): number {
	switch (trustState) {
		case "reviewed":
			return 5;
		case "supported":
			return 4;
		case "draft":
			return 3;
		case "weak":
			return 2;
		case "conflicted":
			return 1;
		case "deprecated":
			return 0;
	}
}

function isRefreshProblemStatus(status: TopicPageFreshnessStatus): boolean {
	return status === "stale" || status === "failed";
}

function mapTopicPageEvidence(page: TopicPageWithContent): ReadonlyMap<string, EvidenceRecord> {
	const records = new Map<string, EvidenceRecord>();
	for (const item of page.claims) {
		for (const evidence of item.evidence) records.set(evidence.id, evidence);
	}
	for (const item of page.insights) {
		for (const evidence of item.evidence) records.set(evidence.id, evidence);
	}
	return records;
}

function toProvenanceClaim(claim: Claim): TopicPageProvenanceClaim {
	return {
		id: claim.id,
		statement: claim.statement,
		trustState: claim.trustState,
		confidence: claim.confidence,
		sourceProfileId: claim.sourceProfileId,
		documentId: claim.documentId,
	};
}

function toProvenanceEvidence(evidence: EvidenceRecord): TopicPageProvenanceEvidence {
	return {
		id: evidence.id,
		excerpt: evidence.excerpt,
		confidence: evidence.confidence,
		sourceProfileId: evidence.sourceProfileId,
		documentId: evidence.documentId,
		modality: evidence.modality,
	};
}

function normalizeLimit(limit: number | undefined, label: string) {
	const value = limit ?? DEFAULT_LIMIT;
	if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
		return err(invalidData(`${label} must be an integer from 1 to ${MAX_LIMIT}.`));
	}
	return ok(value);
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
