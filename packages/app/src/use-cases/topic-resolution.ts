/**
 * Topic Resolution Use Cases
 *
 * Maintains a Topic Registry where extracted labels can remain granular while
 * frozen canonical Topics act as stable roll-up anchors.
 */

import { normalizeTopicLabel } from "@my-second-brain/domain";
import { err, isErr, ok } from "@my-second-brain/shared";
import type { ILLMClient } from "../ports/llm.ts";
import type {
	DatabaseError,
	IAiModelSettingsRepository,
	IDecisionRecordRepository,
	ISynthesisRepository,
	RepositoryResult,
	Topic,
	TopicAliasSource,
	TopicCanonicalStatus,
	TopicMentionResolutionType,
	TopicRelationType,
} from "../ports/repositories.ts";
import { runDecision } from "./decision-service.ts";

export interface TopicResolutionDeps {
	readonly synthesisRepo: Pick<
		ISynthesisRepository,
		| "findTopicById"
		| "findTopicBySlug"
		| "findTopics"
		| "findTopicAliasByNormalizedLabel"
		| "findTopicResolutionLabels"
		| "upsertTopic"
		| "upsertTopicAlias"
		| "upsertTopicRelation"
		| "recordTopicMention"
		| "updateTopicCanonicalStatus"
	>;
	readonly llmClient?: ILLMClient;
	readonly decisionRecordRepo?: IDecisionRecordRepository;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
}

export interface ResolveTopicLabelInput {
	readonly rawLabel: string;
	readonly documentId?: string;
	readonly sourceProfileId?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface TopicResolution {
	readonly rawLabel: string;
	readonly normalizedLabel: string;
	readonly resolutionType: TopicMentionResolutionType;
	readonly relationType: TopicRelationType | null;
	readonly confidence: number;
	readonly topic: Topic;
	readonly observedTopic: Topic | null;
	readonly metadata: Record<string, unknown>;
}

export interface SetTopicCanonicalStatusInput {
	readonly topicId: string;
	readonly status: TopicCanonicalStatus;
}

export interface AutoFreezeTopicAnchorInput {
	readonly topic: Topic;
	readonly decision: TopicAnchorDecision;
	readonly claimCount: number;
	readonly insightCount: number;
	readonly evidenceCount: number;
	readonly sourceCount: number;
	readonly highValueScore: number;
	readonly sourceDensity: number;
	readonly isHighValue: boolean;
}

export interface AutoFreezeTopicAnchorResult {
	readonly topic: Topic;
	readonly frozen: boolean;
	readonly reason: string;
}

export interface TopicAnchorDecision {
	readonly shouldFreeze: boolean;
	readonly canonicalLabel: string;
	readonly anchorRole:
		| "superset_anchor"
		| "topic_variant"
		| "generic_bucket"
		| "too_narrow"
		| "insufficient_evidence"
		| "needs_more_context";
	readonly confidence: number;
	readonly rationale: string;
	readonly appliedRules: readonly string[];
	readonly suggestedAliases: readonly string[];
}

export interface TopicAnchorPolicyDeps {
	readonly synthesisRepo: Pick<
		ISynthesisRepository,
		"updateTopicCanonicalStatus" | "upsertTopicAlias"
	>;
}

interface FrozenAnchorCandidate {
	readonly topic: Topic;
	readonly suggestedRelationType: TopicRelationType;
	readonly suggestedResolutionType: TopicMentionResolutionType;
	readonly prefilterScore: number;
	readonly relationEvidence: readonly string[];
}

interface FrozenCandidateMatch {
	readonly topic: Topic;
	readonly relationType: TopicRelationType;
	readonly resolutionType: TopicMentionResolutionType;
	readonly confidence: number;
	readonly method: string;
	readonly evidence: Record<string, unknown>;
	readonly resolveTo: "anchor" | "observed";
	readonly createObservedTopic: boolean;
	readonly createAlias: boolean;
}

const TOPIC_RESOLVER_METHOD = "topic_resolver_v1";
const AUTO_TOPIC_ANCHOR_METHOD = "auto_topic_anchor_v1";
const TOPIC_VARIANT_DECISION_METHOD = "decision_service_topic_variant_resolution_v1";
const MAX_TOPIC_CANDIDATES = 250;
const MAX_TOPIC_VARIANT_CANDIDATES = 8;
const FROZEN_TOPIC_PREFILTER_THRESHOLD = 0.2;

export async function resolveTopicLabel(
	input: ResolveTopicLabelInput,
	deps: TopicResolutionDeps,
): RepositoryResult<TopicResolution> {
	const normalized = normalizeObservedTopicLabel(input.rawLabel);
	if (normalized.length === 0) return err(invalidData("Topic label is required."));
	const slug = slugifyTopicTitle(normalized);

	const exact = await resolveExactTopic(input, normalized, slug, deps);
	if (isErr(exact)) return exact;
	if (exact.value !== null) return ok(exact.value);

	const alias = await resolveAliasTopic(input, normalized, deps);
	if (isErr(alias)) return alias;
	if (alias.value !== null) return ok(alias.value);

	const frozen = await resolveFrozenAnchorTopic(input, normalized, slug, deps);
	if (isErr(frozen)) return frozen;
	if (frozen.value !== null) return ok(frozen.value);

	return createNewTopicResolution(input, normalized, slug, deps);
}

async function resolveExactTopic(
	input: ResolveTopicLabelInput,
	normalized: string,
	slug: string,
	deps: TopicResolutionDeps,
): RepositoryResult<TopicResolution | null> {
	const exactTopic = await deps.synthesisRepo.findTopicBySlug(slug);
	if (isErr(exactTopic)) return exactTopic;
	if (exactTopic.value !== null) {
		const resolution = buildResolution(input.rawLabel, normalized, exactTopic.value, {
			resolutionType: "same_topic",
			relationType: null,
			confidence: 1,
			observedTopic: null,
		});
		const mention = await recordTopicMentionIfPossible(input, resolution, deps);
		if (isErr(mention)) return mention;
		return ok(resolution);
	}

	return ok(null);
}

async function resolveAliasTopic(
	input: ResolveTopicLabelInput,
	normalized: string,
	deps: TopicResolutionDeps,
): RepositoryResult<TopicResolution | null> {
	const alias = await deps.synthesisRepo.findTopicAliasByNormalizedLabel(normalized);
	if (isErr(alias)) return alias;
	if (alias.value !== null) {
		const resolution = buildResolution(input.rawLabel, normalized, alias.value.topic, {
			resolutionType: "alias_of",
			relationType: "alias_of",
			confidence: alias.value.alias.confidence,
			observedTopic: null,
		});
		const mention = await recordTopicMentionIfPossible(input, resolution, deps);
		if (isErr(mention)) return mention;
		return ok(resolution);
	}

	return ok(null);
}

async function resolveFrozenAnchorTopic(
	input: ResolveTopicLabelInput,
	normalized: string,
	slug: string,
	deps: TopicResolutionDeps,
): RepositoryResult<TopicResolution | null> {
	const frozenMatch = await findFrozenAnchorMatch(normalized, deps);
	if (isErr(frozenMatch)) return frozenMatch;
	if (frozenMatch.value !== null) {
		const resolution = await applyFrozenAnchorMatch(
			input,
			normalized,
			slug,
			frozenMatch.value,
			deps,
		);
		if (isErr(resolution)) return resolution;
		const mention = await recordTopicMentionIfPossible(input, resolution.value, deps);
		if (isErr(mention)) return mention;
		return ok(resolution.value);
	}

	return ok(null);
}

async function applyFrozenAnchorMatch(
	input: ResolveTopicLabelInput,
	normalized: string,
	slug: string,
	match: FrozenCandidateMatch,
	deps: TopicResolutionDeps,
): RepositoryResult<TopicResolution> {
	if (match.createAlias) {
		const alias = await deps.synthesisRepo.upsertTopicAlias({
			topicId: match.topic.id,
			label: input.rawLabel.trim(),
			normalizedLabel: normalized,
			source: "ai",
			confidence: match.confidence,
			metadata: match.evidence,
		});
		if (isErr(alias)) return alias;

		return ok(
			buildResolution(input.rawLabel, normalized, match.topic, {
				resolutionType: "alias_of",
				relationType: "alias_of",
				confidence: match.confidence,
				observedTopic: null,
				metadata: match.evidence,
			}),
		);
	}

	const observedTopic = await deps.synthesisRepo.upsertTopic({
		title: input.rawLabel.trim(),
		slug,
		description: null,
		canonicalStatus: "candidate",
	});
	if (isErr(observedTopic)) return observedTopic;

	const relation = await deps.synthesisRepo.upsertTopicRelation({
		sourceTopicId: observedTopic.value.id,
		targetTopicId: match.topic.id,
		relationType: match.relationType,
		confidence: match.confidence,
		method: match.method,
		evidence: match.evidence,
	});
	if (isErr(relation)) return relation;

	const resolvedTopic = match.resolveTo === "anchor" ? match.topic : observedTopic.value;
	const observedTopicForResolution = match.resolveTo === "anchor" ? observedTopic.value : null;
	return ok(
		buildResolution(input.rawLabel, normalized, resolvedTopic, {
			resolutionType: match.resolutionType,
			relationType: match.relationType,
			confidence: match.confidence,
			observedTopic: observedTopicForResolution,
			metadata: {
				...match.evidence,
				targetTopicId: match.topic.id,
				observedTopicId: observedTopic.value.id,
			},
		}),
	);
}

async function createNewTopicResolution(
	input: ResolveTopicLabelInput,
	normalized: string,
	slug: string,
	deps: TopicResolutionDeps,
): RepositoryResult<TopicResolution> {
	const created = await deps.synthesisRepo.upsertTopic({
		title: input.rawLabel.trim(),
		slug,
		description: null,
		canonicalStatus: "candidate",
	});
	if (isErr(created)) return created;

	const resolution = buildResolution(input.rawLabel, normalized, created.value, {
		resolutionType: "new_topic",
		relationType: null,
		confidence: 1,
		observedTopic: null,
	});
	const mention = await recordTopicMentionIfPossible(input, resolution, deps);
	if (isErr(mention)) return mention;
	return ok(resolution);
}

export async function resolveTopicLabels(
	inputs: readonly ResolveTopicLabelInput[],
	deps: TopicResolutionDeps,
): RepositoryResult<readonly TopicResolution[]> {
	const seen = new Set<string>();
	const resolutions: TopicResolution[] = [];

	for (const input of inputs) {
		const normalized = normalizeObservedTopicLabel(input.rawLabel);
		if (normalized.length === 0 || seen.has(normalized)) continue;
		seen.add(normalized);

		const resolution = await resolveTopicLabel(input, deps);
		if (isErr(resolution)) return resolution;
		resolutions.push(resolution.value);
	}

	return ok(resolutions);
}

export async function setTopicCanonicalStatus(
	input: SetTopicCanonicalStatusInput,
	deps: TopicResolutionDeps,
): RepositoryResult<Topic> {
	const topicId = input.topicId.trim();
	if (topicId.length === 0) return err(invalidData("Topic ID is required."));

	return updateTopicCanonicalStatusWithAlias(
		{
			topicId,
			status: input.status,
			aliasSource: "owner",
			aliasMetadata: { canonicalStatus: input.status },
		},
		deps,
	);
}

export async function autoFreezeTopicAnchor(
	input: AutoFreezeTopicAnchorInput,
	deps: TopicAnchorPolicyDeps,
): RepositoryResult<AutoFreezeTopicAnchorResult> {
	if (input.topic.canonicalStatus === "frozen") {
		return ok({ topic: input.topic, frozen: false, reason: "Topic is already a frozen anchor." });
	}
	if (input.topic.canonicalStatus === "merged") {
		return ok({ topic: input.topic, frozen: false, reason: "Merged topics cannot be frozen." });
	}
	if (!input.decision.shouldFreeze) {
		return ok({ topic: input.topic, frozen: false, reason: input.decision.rationale });
	}

	const frozen = await updateTopicCanonicalStatusWithAlias(
		{
			topicId: input.topic.id,
			status: "frozen",
			aliasSource: "system",
			extraAliasLabels: [input.decision.canonicalLabel, ...input.decision.suggestedAliases],
			aliasMetadata: {
				canonicalStatus: "frozen",
				method: AUTO_TOPIC_ANCHOR_METHOD,
				reason: input.decision.rationale,
				confidence: input.decision.confidence,
				anchorRole: input.decision.anchorRole,
				canonicalLabel: input.decision.canonicalLabel,
				appliedRules: input.decision.appliedRules,
				suggestedAliases: input.decision.suggestedAliases,
				claimCount: input.claimCount,
				insightCount: input.insightCount,
				evidenceCount: input.evidenceCount,
				sourceCount: input.sourceCount,
				highValueScore: input.highValueScore,
				sourceDensity: input.sourceDensity,
				isHighValue: input.isHighValue,
			},
		},
		deps,
	);
	if (isErr(frozen)) return frozen;

	return ok({ topic: frozen.value, frozen: true, reason: input.decision.rationale });
}

export function slugifyTopicTitle(title: string): string {
	const slug = normalizeTopicLabel(title)
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return slug.length > 0 ? slug : "topic";
}

export function normalizeObservedTopicLabel(value: string): string {
	return normalizeTopicLabel(value).replace(/\s+/g, " ").trim();
}

function buildResolution(
	rawLabel: string,
	normalizedLabel: string,
	topic: Topic,
	options: {
		readonly resolutionType: TopicMentionResolutionType;
		readonly relationType: TopicRelationType | null;
		readonly confidence: number;
		readonly observedTopic: Topic | null;
		readonly metadata?: Record<string, unknown>;
	},
): TopicResolution {
	return {
		rawLabel: rawLabel.trim(),
		normalizedLabel,
		resolutionType: options.resolutionType,
		relationType: options.relationType,
		confidence: options.confidence,
		topic,
		observedTopic: options.observedTopic,
		metadata: options.metadata ?? {},
	};
}

async function recordTopicMentionIfPossible(
	input: ResolveTopicLabelInput,
	resolution: TopicResolution,
	deps: TopicResolutionDeps,
): RepositoryResult<null> {
	if (input.documentId === undefined) return ok(null);

	const mention = await deps.synthesisRepo.recordTopicMention({
		documentId: input.documentId,
		sourceProfileId: input.sourceProfileId ?? null,
		rawLabel: resolution.rawLabel,
		normalizedLabel: resolution.normalizedLabel,
		resolvedTopicId: resolution.topic.id,
		observedTopicId: resolution.observedTopic?.id ?? null,
		resolutionType: resolution.resolutionType,
		confidence: resolution.confidence,
		method: TOPIC_RESOLVER_METHOD,
		metadata: {
			...(input.metadata ?? {}),
			...resolution.metadata,
			relationType: resolution.relationType,
		},
	});
	if (isErr(mention)) return mention;
	return ok(null);
}

async function updateTopicCanonicalStatusWithAlias(
	input: {
		readonly topicId: string;
		readonly status: TopicCanonicalStatus;
		readonly aliasSource: TopicAliasSource;
		readonly extraAliasLabels?: readonly string[];
		readonly aliasMetadata: Record<string, unknown>;
	},
	deps: TopicAnchorPolicyDeps,
): RepositoryResult<Topic> {
	const updated = await deps.synthesisRepo.updateTopicCanonicalStatus(input.topicId, input.status);
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Topic not found."));

	const aliasLabels = [updated.value.title, ...(input.extraAliasLabels ?? [])].filter(
		(label) => label.trim().length > 0,
	);
	const seen = new Set<string>();
	for (const label of aliasLabels) {
		const normalizedLabel = normalizeObservedTopicLabel(label);
		if (normalizedLabel.length === 0 || seen.has(normalizedLabel)) continue;
		seen.add(normalizedLabel);
		const alias = await deps.synthesisRepo.upsertTopicAlias({
			topicId: updated.value.id,
			label: label.trim(),
			normalizedLabel,
			source: input.aliasSource,
			confidence: 1,
			metadata: input.aliasMetadata,
		});
		if (isErr(alias)) return alias;
	}

	return ok(updated.value);
}

async function findFrozenAnchorMatch(
	normalizedLabel: string,
	deps: TopicResolutionDeps,
): RepositoryResult<FrozenCandidateMatch | null> {
	const topics = await deps.synthesisRepo.findTopics({ limit: MAX_TOPIC_CANDIDATES, offset: 0 });
	if (isErr(topics)) return topics;

	const candidates = topics.value.items
		.filter((topic) => topic.canonicalStatus === "frozen")
		.map(
			(topic) =>
				scoreFrozenTopicCandidate(normalizedLabel, topic) ?? lowSignalFrozenCandidate(topic),
		)
		.sort((a, b) => b.prefilterScore - a.prefilterScore)
		.slice(0, MAX_TOPIC_VARIANT_CANDIDATES);

	if (candidates.length === 0 || !canRunTopicVariantDecision(deps)) return ok(null);

	return decideFrozenAnchorMatch(normalizedLabel, candidates, deps);
}

function scoreFrozenTopicCandidate(
	normalizedLabel: string,
	topic: Topic,
): FrozenAnchorCandidate | null {
	const normalizedTopic = normalizeObservedTopicLabel(topic.title);
	if (normalizedTopic.length === 0 || normalizedTopic === normalizedLabel) return null;

	const labelTokens = tokenizeTopicLabel(normalizedLabel);
	const topicTokens = tokenizeTopicLabel(normalizedTopic);
	if (labelTokens.length === 0 || topicTokens.length === 0) return null;

	if (containsAllTokens(labelTokens, topicTokens)) {
		return {
			topic,
			suggestedRelationType: "narrower_than",
			suggestedResolutionType: "narrower_than",
			prefilterScore: 0.86,
			relationEvidence: [`Observed label contains all anchor tokens for "${topic.title}".`],
		};
	}

	const overlap = tokenOverlapScore(labelTokens, topicTokens);
	const similarity = diceCoefficient(normalizedLabel, normalizedTopic);
	const prefix = commonPrefixLength(normalizedLabel, normalizedTopic);

	if (similarity >= 0.82 && overlap > 0) {
		return {
			topic,
			suggestedRelationType: "close_match",
			suggestedResolutionType: "close_match",
			prefilterScore: Math.min(0.84, similarity),
			relationEvidence: [
				`Observed label is lexically close to "${topic.title}".`,
				`Dice similarity: ${similarity.toFixed(2)}.`,
			],
		};
	}

	if (overlap >= 0.5 || prefix >= 7) {
		return {
			topic,
			suggestedRelationType: "related_to",
			suggestedResolutionType: "related_to",
			prefilterScore: Math.max(0.64, Math.min(0.78, overlap + similarity / 3)),
			relationEvidence: [
				`Observed label shares topical tokens or prefix with "${topic.title}".`,
				`Token overlap: ${overlap.toFixed(2)}.`,
			],
		};
	}

	const semanticCandidateScore = Math.max(overlap, similarity);
	if (semanticCandidateScore >= FROZEN_TOPIC_PREFILTER_THRESHOLD) {
		return {
			topic,
			suggestedRelationType: "related_to",
			suggestedResolutionType: "related_to",
			prefilterScore: semanticCandidateScore,
			relationEvidence: [
				`Observed label has weak lexical similarity to "${topic.title}" and needs semantic arbitration.`,
			],
		};
	}

	return null;
}

function lowSignalFrozenCandidate(topic: Topic): FrozenAnchorCandidate {
	return {
		topic,
		suggestedRelationType: "related_to",
		suggestedResolutionType: "related_to",
		prefilterScore: 0,
		relationEvidence: [
			`No lexical anchor match for "${topic.title}"; included for semantic arbitration.`,
		],
	};
}

async function decideFrozenAnchorMatch(
	normalizedLabel: string,
	candidates: readonly FrozenAnchorCandidate[],
	deps: TopicResolutionDeps &
		Required<Pick<TopicResolutionDeps, "llmClient" | "decisionRecordRepo">>,
): RepositoryResult<FrozenCandidateMatch | null> {
	const candidateAnchors = await Promise.all(
		candidates.map(async (candidate) => {
			const aliases = await deps.synthesisRepo.findTopicResolutionLabels(candidate.topic.id);
			if (isErr(aliases)) return aliases;
			return ok({
				id: candidate.topic.id,
				title: candidate.topic.title,
				aliases: aliases.value,
				relationEvidence: candidate.relationEvidence,
				...(candidate.topic.description !== null && { summary: candidate.topic.description }),
			});
		}),
	);

	const candidateInput: {
		readonly id: string;
		readonly title: string;
		readonly summary?: string;
		readonly aliases?: readonly string[];
		readonly relationEvidence?: readonly string[];
	}[] = [];
	for (const candidate of candidateAnchors) {
		if (isErr(candidate)) return candidate;
		candidateInput.push(candidate.value);
	}

	const decision = await runDecision(
		{
			decisionType: "topic_variant_resolution",
			input: {
				observedTopicTitle: normalizedLabel,
				observedTopicSummary: `Observed topic label extracted from source material: ${normalizedLabel}`,
				contextSnippets: [],
				candidateAnchors: candidateInput,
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

	if (isErr(decision)) return ok(null);

	const selected = candidates.find(
		(candidate) => candidate.topic.id === decision.value.output.anchorTopicId,
	);
	if (selected === undefined) return ok(null);

	return ok(
		mapTopicVariantDecisionToMatch(selected, decision.value.record.id, decision.value.output),
	);
}

function mapTopicVariantDecisionToMatch(
	candidate: FrozenAnchorCandidate,
	decisionRecordId: string,
	output: {
		readonly relation:
			| "exact_alias"
			| "same_anchor"
			| "narrower_variant"
			| "broader_anchor"
			| "related"
			| "distinct"
			| "contradicts"
			| "defer";
		readonly canonicalLabel: string;
		readonly relationEvidence: string;
		readonly confidence: number;
		readonly rationale: string;
	},
): FrozenCandidateMatch | null {
	if (output.relation === "distinct" || output.relation === "defer") return null;

	const evidence = {
		method: TOPIC_VARIANT_DECISION_METHOD,
		decisionRecordId,
		anchorTopicId: candidate.topic.id,
		anchorTopicTitle: candidate.topic.title,
		canonicalLabel: output.canonicalLabel,
		decisionRelation: output.relation,
		relationEvidence: output.relationEvidence,
		rationale: output.rationale,
		prefilterScore: candidate.prefilterScore,
		prefilterRelation: candidate.suggestedRelationType,
	};

	switch (output.relation) {
		case "exact_alias":
			return {
				topic: candidate.topic,
				relationType: "alias_of",
				resolutionType: "alias_of",
				confidence: output.confidence,
				method: TOPIC_VARIANT_DECISION_METHOD,
				evidence,
				resolveTo: "anchor",
				createObservedTopic: false,
				createAlias: true,
			};
		case "same_anchor":
			return {
				topic: candidate.topic,
				relationType: "close_match",
				resolutionType: "close_match",
				confidence: output.confidence,
				method: TOPIC_VARIANT_DECISION_METHOD,
				evidence,
				resolveTo: "anchor",
				createObservedTopic: true,
				createAlias: false,
			};
		case "narrower_variant":
			return {
				topic: candidate.topic,
				relationType: "narrower_than",
				resolutionType: "narrower_than",
				confidence: output.confidence,
				method: TOPIC_VARIANT_DECISION_METHOD,
				evidence,
				resolveTo: "anchor",
				createObservedTopic: true,
				createAlias: false,
			};
		case "related":
			return {
				topic: candidate.topic,
				relationType: "related_to",
				resolutionType: "related_to",
				confidence: output.confidence,
				method: TOPIC_VARIANT_DECISION_METHOD,
				evidence,
				resolveTo: "anchor",
				createObservedTopic: true,
				createAlias: false,
			};
		case "broader_anchor":
			return {
				topic: candidate.topic,
				relationType: "broader_than",
				resolutionType: "broader_than",
				confidence: output.confidence,
				method: TOPIC_VARIANT_DECISION_METHOD,
				evidence,
				resolveTo: "observed",
				createObservedTopic: true,
				createAlias: false,
			};
		case "contradicts":
			return {
				topic: candidate.topic,
				relationType: "contradicts",
				resolutionType: "contradicts",
				confidence: output.confidence,
				method: TOPIC_VARIANT_DECISION_METHOD,
				evidence,
				resolveTo: "observed",
				createObservedTopic: true,
				createAlias: false,
			};
	}
}

function canRunTopicVariantDecision(
	deps: TopicResolutionDeps,
): deps is TopicResolutionDeps &
	Required<Pick<TopicResolutionDeps, "llmClient" | "decisionRecordRepo">> {
	return deps.llmClient !== undefined && deps.decisionRecordRepo !== undefined;
}

function tokenizeTopicLabel(value: string): readonly string[] {
	const stopwords = new Set(["a", "an", "and", "for", "in", "of", "on", "the", "to"]);
	return value
		.split(/[^a-z0-9]+/g)
		.map((token) => token.trim())
		.filter((token) => token.length > 1 && !stopwords.has(token));
}

function containsAllTokens(tokens: readonly string[], required: readonly string[]): boolean {
	const tokenSet = new Set(tokens);
	return required.every((token) => tokenSet.has(token));
}

function tokenOverlapScore(left: readonly string[], right: readonly string[]): number {
	const leftSet = new Set(left);
	const rightSet = new Set(right);
	let overlap = 0;
	for (const token of leftSet) {
		if (rightSet.has(token)) overlap += 1;
	}
	return overlap / Math.max(leftSet.size, rightSet.size);
}

function diceCoefficient(left: string, right: string): number {
	const leftBigrams = bigrams(left);
	const rightBigrams = bigrams(right);
	if (leftBigrams.size === 0 || rightBigrams.size === 0) return 0;

	let overlap = 0;
	for (const bigram of leftBigrams) {
		if (rightBigrams.has(bigram)) overlap += 1;
	}
	return (2 * overlap) / (leftBigrams.size + rightBigrams.size);
}

function bigrams(value: string): ReadonlySet<string> {
	const compact = value.replace(/\s+/g, "");
	const result = new Set<string>();
	for (let index = 0; index < compact.length - 1; index += 1) {
		result.add(compact.slice(index, index + 2));
	}
	return result;
}

function commonPrefixLength(left: string, right: string): number {
	const max = Math.min(left.length, right.length);
	for (let index = 0; index < max; index += 1) {
		if (left[index] !== right[index]) return index;
	}
	return max;
}

function invalidData(message: string): DatabaseError {
	return { code: "INVALID_DATA", message };
}

function notFound(message: string): DatabaseError {
	return { code: "NOT_FOUND", message };
}
