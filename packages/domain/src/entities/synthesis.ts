/**
 * Knowledge Synthesis Entities
 *
 * Claims and Evidence are source-backed synthesized knowledge. This module keeps
 * the extraction safety policy pure so application, API, and UI code share the
 * same refusal and weakening rules.
 */

import type {
	ClaimTrustState,
	EvidenceExtractionMethod,
	Modality,
	OpenQuestionStatus,
	SourceProfileClaimPolicy,
	SourceProfileCompleteness,
	SourceProfileTrust,
	SynthesisInsightType,
	TensionKind,
} from "../enums/index.ts";
import {
	SourceProfileClaimPolicy as ClaimPolicy,
	SourceProfileCompleteness as Completeness,
	EvidenceExtractionMethod as ExtractionMethod,
	SynthesisInsightType as InsightType,
	TensionKind as MeaningfulTensionKind,
	OpenQuestionStatus as QuestionStatus,
	SourceProfileTrust as SourceTrust,
	ClaimTrustState as TrustState,
} from "../enums/index.ts";
import type { SourceProcessingPolicy, SourceProfileId } from "./source-profile.ts";

export type ClaimId = string & { readonly __brand: "ClaimId" };
export type EvidenceRecordId = string & { readonly __brand: "EvidenceRecordId" };
export type SynthesisInsightId = string & { readonly __brand: "SynthesisInsightId" };
export type TopicId = string & { readonly __brand: "TopicId" };
export type TopicPageId = string & { readonly __brand: "TopicPageId" };

export function claimId(id: string): ClaimId {
	return id as ClaimId;
}

export function evidenceRecordId(id: string): EvidenceRecordId {
	return id as EvidenceRecordId;
}

export function synthesisInsightId(id: string): SynthesisInsightId {
	return id as SynthesisInsightId;
}

export function topicId(id: string): TopicId {
	return id as TopicId;
}

export function topicPageId(id: string): TopicPageId {
	return id as TopicPageId;
}

export interface EvidenceLocation {
	readonly kind: "text_offset" | "reference";
	readonly charStart?: number;
	readonly charEnd?: number;
	readonly locator?: string;
	readonly url?: string | null;
}

export interface SynthesisSourceCoverage {
	readonly sourceProfileId: SourceProfileId | string;
	readonly completeness: SourceProfileCompleteness;
	readonly claimPolicy: SourceProfileClaimPolicy;
	readonly trust: SourceProfileTrust;
	readonly availableMaterial: readonly string[];
	readonly missingMaterial: readonly string[];
	readonly evidenceCount: number;
	readonly weakened: boolean;
}

export interface EvidenceDraft {
	readonly sourceProfileId: SourceProfileId | string;
	readonly documentId: string;
	readonly modality: Modality;
	readonly excerpt: string;
	readonly location: EvidenceLocation;
	readonly extractionMethod: EvidenceExtractionMethod;
	readonly confidence: number;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly metadata: Record<string, unknown>;
}

export interface ClaimDraft {
	readonly sourceProfileId: SourceProfileId | string;
	readonly documentId: string;
	readonly statement: string;
	readonly trustState: ClaimTrustState;
	readonly confidence: number;
	readonly sourceCoverage: SynthesisSourceCoverage;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly metadata: Record<string, unknown>;
}

export interface SynthesisInsightDraft {
	readonly sourceProfileId: SourceProfileId | string;
	readonly documentId: string;
	readonly insightType: SynthesisInsightType;
	readonly text: string;
	readonly topicLabels: readonly string[];
	readonly confidence: number;
	readonly sourceCoverage: SynthesisSourceCoverage;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly metadata: Record<string, unknown>;
	readonly tensionKind?: TensionKind | null;
	readonly frameA?: string | null;
	readonly frameB?: string | null;
	readonly openQuestionStatus?: OpenQuestionStatus | null;
}

export interface ClaimExtractionPolicyDecision {
	readonly canExtract: boolean;
	readonly weakenClaims: boolean;
	readonly reason: string;
}

export interface ClaimTrustStateTransitionDecision {
	readonly allowed: boolean;
	readonly reason: string;
}

export interface TopicPageCitationInput {
	readonly claimId: string;
	readonly evidenceIds: readonly string[];
}

export interface TopicPageInsightInput {
	readonly id: string;
	readonly insightType: SynthesisInsightType;
	readonly evidenceIds: readonly string[];
}

export interface TopicPageKeyPoint {
	readonly text: string;
	readonly claimIds: readonly string[];
	readonly evidenceIds: readonly string[];
}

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

export interface TopicPageStructuredContent {
	readonly summary: string;
	readonly keyPoints: readonly TopicPageKeyPoint[];
	readonly exampleIds: readonly string[];
	readonly openQuestionIds: readonly string[];
	readonly tensionIds: readonly string[];
	readonly relatedTopics: readonly string[];
	readonly sourceQuality: TopicPageSourceQualityStatus;
}

export interface TopicHighValueSignals {
	readonly sourceDensity: number;
	readonly userInterest: number;
	readonly freshness: number;
	readonly creatorRelevance: number;
	readonly strategicPin: boolean;
}

export interface TopicHighValueScore {
	readonly score: number;
	readonly isHighValue: boolean;
	readonly signals: TopicHighValueSignals;
	readonly reason: string;
}

export interface TopicHighValueScoreInput {
	readonly sourceCount: number;
	readonly evidenceCount: number;
	readonly userInterestScore?: number;
	readonly creatorRelevanceScore?: number;
	readonly latestEvidenceAt?: Date | null;
	readonly now?: Date;
	readonly strategicPinned?: boolean;
}

export interface TopicPageFreshnessInput {
	readonly latestPageInputHash?: string | null;
	readonly currentInputHash: string;
	readonly latestGeneratedAt?: Date | null;
	readonly now?: Date;
	readonly maxAgeDays?: number;
}

export interface TopicPageFreshnessDecision {
	readonly status: "fresh" | "stale";
	readonly reason: string;
}

export interface TensionMeaningfulnessInput {
	readonly kind: TensionKind | string;
	readonly confidence: number;
	readonly frameA: string;
	readonly frameB: string;
	readonly evidenceCount: number;
	readonly dataQualityConcern: boolean;
}

export interface SynthesisPolicySourceProfile {
	readonly id?: SourceProfileId | string;
	readonly documentId: string;
	readonly completeness: SourceProfileCompleteness;
	readonly trust: SourceProfileTrust;
	readonly claimPolicy: SourceProfileClaimPolicy;
	readonly availableMaterial: readonly string[];
	readonly missingMaterial: readonly string[];
	readonly privateSensitive: boolean;
	readonly processingPolicy: SourceProcessingPolicy;
}

export const DEFAULT_EVIDENCE_EXTRACTION_METHOD = ExtractionMethod.AiExtracted;
export const DEFAULT_OPEN_QUESTION_STATUS = QuestionStatus.Open;
export const SYNTHESIS_INSIGHT_TYPES = [
	InsightType.Example,
	InsightType.OpenQuestion,
	InsightType.Tension,
] as const;
export const MEANINGFUL_TENSION_KINDS = [
	MeaningfulTensionKind.Disagreement,
	MeaningfulTensionKind.Tradeoff,
	MeaningfulTensionKind.Contradiction,
	MeaningfulTensionKind.CompetingFrame,
] as const;

export const CLAIM_TRUST_STATE_TRANSITIONS: Readonly<
	Record<ClaimTrustState, readonly ClaimTrustState[]>
> = {
	[TrustState.Draft]: [
		TrustState.Supported,
		TrustState.Reviewed,
		TrustState.Weak,
		TrustState.Conflicted,
		TrustState.Deprecated,
	],
	[TrustState.Supported]: [
		TrustState.Draft,
		TrustState.Reviewed,
		TrustState.Weak,
		TrustState.Conflicted,
		TrustState.Deprecated,
	],
	[TrustState.Reviewed]: [
		TrustState.Supported,
		TrustState.Weak,
		TrustState.Conflicted,
		TrustState.Deprecated,
	],
	[TrustState.Weak]: [
		TrustState.Draft,
		TrustState.Supported,
		TrustState.Reviewed,
		TrustState.Conflicted,
		TrustState.Deprecated,
	],
	[TrustState.Conflicted]: [
		TrustState.Draft,
		TrustState.Supported,
		TrustState.Reviewed,
		TrustState.Weak,
		TrustState.Deprecated,
	],
	[TrustState.Deprecated]: [],
};

export function evaluateClaimExtractionPolicy(
	profile: SynthesisPolicySourceProfile,
): ClaimExtractionPolicyDecision {
	if (profile.privateSensitive) {
		return {
			canExtract: false,
			weakenClaims: false,
			reason: "Source Profile is marked private or sensitive.",
		};
	}

	if (!profile.processingPolicy.canUseForSynthesis) {
		return {
			canExtract: false,
			weakenClaims: false,
			reason: "Source Profile processing policy does not allow synthesis.",
		};
	}

	switch (profile.claimPolicy) {
		case ClaimPolicy.FullSynthesis:
			return {
				canExtract: true,
				weakenClaims: profile.completeness !== Completeness.Complete,
				reason:
					profile.completeness === Completeness.Complete
						? "Source Profile allows full synthesis."
						: "Source Profile allows full synthesis but is not marked complete.",
			};
		case ClaimPolicy.LimitedSynthesis:
			return {
				canExtract: true,
				weakenClaims: true,
				reason: "Source Profile allows only limited synthesis.",
			};
		case ClaimPolicy.MetadataOnly:
			return {
				canExtract: false,
				weakenClaims: false,
				reason: "Metadata-only Source Profiles cannot support source-backed Claims.",
			};
		case ClaimPolicy.NoClaims:
			return {
				canExtract: false,
				weakenClaims: false,
				reason: "Source Profile explicitly forbids Claims.",
			};
		case ClaimPolicy.Unknown:
			return {
				canExtract: false,
				weakenClaims: false,
				reason: "Source Profile claim policy is unknown.",
			};
	}
}

export function inferClaimTrustState(
	profile: SynthesisPolicySourceProfile,
	confidence: number,
	forceWeak: boolean,
): ClaimTrustState {
	const normalizedConfidence = clampConfidence(confidence);
	if (forceWeak || profile.claimPolicy === ClaimPolicy.LimitedSynthesis) return TrustState.Weak;
	if (profile.trust === SourceTrust.Unknown || profile.completeness !== Completeness.Complete) {
		return TrustState.Weak;
	}
	if (normalizedConfidence >= 0.75) return TrustState.Supported;
	return TrustState.Draft;
}

export function getAllowedClaimTrustTransitions(
	currentState: ClaimTrustState,
): readonly ClaimTrustState[] {
	return CLAIM_TRUST_STATE_TRANSITIONS[currentState] ?? [];
}

export function evaluateClaimTrustStateTransition(
	currentState: ClaimTrustState,
	nextState: ClaimTrustState,
): ClaimTrustStateTransitionDecision {
	if (currentState === nextState) {
		return {
			allowed: false,
			reason: "Claim is already in the requested trust state.",
		};
	}

	const allowedTargets = getAllowedClaimTrustTransitions(currentState);
	if (!allowedTargets.includes(nextState)) {
		return {
			allowed: false,
			reason:
				currentState === TrustState.Deprecated
					? "Deprecated Claims are immutable and cannot be moved back into active use."
					: `Cannot transition Claim from ${currentState} to ${nextState}.`,
		};
	}

	return {
		allowed: true,
		reason: "Claim trust-state transition is allowed.",
	};
}

export function buildSynthesisSourceCoverage(
	profile: SynthesisPolicySourceProfile,
	evidenceCount: number,
	weakened: boolean,
): SynthesisSourceCoverage {
	return {
		sourceProfileId: profile.id ?? profile.documentId,
		completeness: profile.completeness,
		claimPolicy: profile.claimPolicy,
		trust: profile.trust,
		availableMaterial: profile.availableMaterial,
		missingMaterial: profile.missingMaterial,
		evidenceCount,
		weakened,
	};
}

export function normalizeTopicLabel(label: string): string {
	return label.trim().toLowerCase().replace(/\s+/g, " ");
}

export function buildTopicPageSourceQualityStatus(
	claims: readonly {
		readonly trustState: ClaimTrustState;
		readonly sourceCoverage: SynthesisSourceCoverage;
		readonly evidenceIds: readonly string[];
	}[],
	insights: readonly TopicPageInsightInput[],
): TopicPageSourceQualityStatus {
	const evidenceIds = new Set<string>();
	const sourceProfileIds = new Set<string>();
	let incompleteSourceCount = 0;
	let limitedSourceCount = 0;

	for (const claim of claims) {
		for (const evidenceId of claim.evidenceIds) evidenceIds.add(evidenceId);
		sourceProfileIds.add(String(claim.sourceCoverage.sourceProfileId));
		if (claim.sourceCoverage.completeness !== Completeness.Complete) incompleteSourceCount += 1;
		if (
			claim.sourceCoverage.claimPolicy === ClaimPolicy.LimitedSynthesis ||
			claim.sourceCoverage.weakened
		) {
			limitedSourceCount += 1;
		}
	}

	for (const insight of insights) {
		for (const evidenceId of insight.evidenceIds) evidenceIds.add(evidenceId);
	}

	const weakClaims = claims.filter((claim) => claim.trustState === TrustState.Weak).length;
	const conflictedClaims = claims.filter(
		(claim) => claim.trustState === TrustState.Conflicted,
	).length;
	const deprecatedClaims = claims.filter(
		(claim) => claim.trustState === TrustState.Deprecated,
	).length;
	const warnings = [
		...(weakClaims > 0 ? [`${weakClaims} weak Claim(s) require cautious reading.`] : []),
		...(conflictedClaims > 0 ? [`${conflictedClaims} conflicted Claim(s) are present.`] : []),
		...(incompleteSourceCount > 0
			? [`${incompleteSourceCount} Claim(s) come from incomplete Source Profiles.`]
			: []),
		...(limitedSourceCount > 0
			? [`${limitedSourceCount} Claim(s) are limited by source-quality policy.`]
			: []),
	];

	return {
		totalClaims: claims.length,
		supportedClaims: claims.filter((claim) => claim.trustState === TrustState.Supported).length,
		reviewedClaims: claims.filter((claim) => claim.trustState === TrustState.Reviewed).length,
		weakClaims,
		conflictedClaims,
		deprecatedClaims,
		evidenceCount: evidenceIds.size,
		incompleteSourceCount,
		limitedSourceCount,
		sourceProfileIds: [...sourceProfileIds].sort(),
		warnings,
	};
}

export function validateTopicPageKeyPointCitations(
	keyPoints: readonly TopicPageKeyPoint[],
	availableClaims: readonly TopicPageCitationInput[],
): readonly TopicPageKeyPoint[] {
	const evidenceIdsByClaim = new Map(
		availableClaims.map((claim) => [claim.claimId, new Set(claim.evidenceIds)]),
	);
	const knownEvidenceIds = new Set(availableClaims.flatMap((claim) => [...claim.evidenceIds]));
	const validated: TopicPageKeyPoint[] = [];

	for (const point of keyPoints) {
		const text = point.text.trim();
		if (text.length === 0) continue;

		const claimIds = [...new Set(point.claimIds)]
			.map((claimId) => claimId.trim())
			.filter((claimId) => evidenceIdsByClaim.has(claimId))
			.sort();
		if (claimIds.length === 0) continue;

		const claimEvidenceIds = new Set<string>();
		for (const claimId of claimIds) {
			const ids = evidenceIdsByClaim.get(claimId);
			if (ids === undefined) continue;
			for (const id of ids) claimEvidenceIds.add(id);
		}

		const evidenceIds = [...new Set(point.evidenceIds)]
			.map((evidenceId) => evidenceId.trim())
			.filter((evidenceId) => knownEvidenceIds.has(evidenceId) && claimEvidenceIds.has(evidenceId))
			.sort();
		if (evidenceIds.length === 0) continue;

		validated.push({ text, claimIds, evidenceIds });
	}

	return validated;
}

export function scoreHighValueTopic(input: TopicHighValueScoreInput): TopicHighValueScore {
	const now = input.now ?? new Date();
	const sourceDensity = clampConfidence((input.sourceCount + input.evidenceCount) / 20);
	const userInterest = clampConfidence(input.userInterestScore ?? 0);
	const creatorRelevance = clampConfidence(input.creatorRelevanceScore ?? 0);
	const freshness = calculateFreshnessSignal(input.latestEvidenceAt, now);
	const strategicPin = input.strategicPinned ?? false;
	const score = clampConfidence(
		sourceDensity * 0.35 +
			userInterest * 0.2 +
			freshness * 0.15 +
			creatorRelevance * 0.2 +
			(strategicPin ? 0.1 : 0),
	);
	const isHighValue = strategicPin || score >= 0.6;
	const strongestSignal = strategicPin
		? "strategic pin"
		: [
				["source density", sourceDensity],
				["user interest", userInterest],
				["freshness", freshness],
				["creator relevance", creatorRelevance],
			].sort((a, b) => Number(b[1]) - Number(a[1]))[0]?.[0];

	return {
		score,
		isHighValue,
		signals: {
			sourceDensity,
			userInterest,
			freshness,
			creatorRelevance,
			strategicPin,
		},
		reason: isHighValue
			? `Topic is high-value because of ${strongestSignal ?? "combined signals"}.`
			: "Topic is below the high-value threshold.",
	};
}

export function evaluateTopicPageFreshness(
	input: TopicPageFreshnessInput,
): TopicPageFreshnessDecision {
	if (input.latestPageInputHash == null) {
		return {
			status: "stale",
			reason: "Topic has no generated Topic Page.",
		};
	}

	if (input.latestPageInputHash !== input.currentInputHash) {
		return {
			status: "stale",
			reason: "New or changed Evidence materially changed the Topic Page source set.",
		};
	}

	const maxAgeDays = input.maxAgeDays ?? 30;
	const latestGeneratedAt = input.latestGeneratedAt ?? null;
	if (latestGeneratedAt !== null) {
		const now = input.now ?? new Date();
		const ageMs = now.getTime() - latestGeneratedAt.getTime();
		if (ageMs > maxAgeDays * 24 * 60 * 60 * 1000) {
			return {
				status: "stale",
				reason: `Topic Page is older than ${maxAgeDays} days.`,
			};
		}
	}

	return {
		status: "fresh",
		reason: "Topic Page source set is current.",
	};
}

function calculateFreshnessSignal(latestEvidenceAt: Date | null | undefined, now: Date): number {
	if (latestEvidenceAt == null) return 0;
	const ageDays = Math.max(0, (now.getTime() - latestEvidenceAt.getTime()) / (24 * 60 * 60 * 1000));
	return clampConfidence(1 - ageDays / 90);
}

export function findEvidenceTextLocation(
	sourceText: string,
	excerpt: string,
): EvidenceLocation | null {
	const normalizedExcerpt = excerpt.trim();
	if (normalizedExcerpt.length === 0) return null;

	const index = sourceText.indexOf(normalizedExcerpt);
	if (index < 0) return null;

	return {
		kind: "text_offset",
		charStart: index,
		charEnd: index + normalizedExcerpt.length,
	};
}

export function createReferenceEvidenceLocation(
	locator: string,
	url?: string | null,
): EvidenceLocation {
	return {
		kind: "reference",
		locator,
		...(url !== undefined && { url }),
	};
}

export function isMeaningfulTensionCandidate(input: TensionMeaningfulnessInput): boolean {
	if (input.dataQualityConcern) return false;
	if (!MEANINGFUL_TENSION_KINDS.includes(input.kind as TensionKind)) return false;
	if (clampConfidence(input.confidence) < 0.55) return false;
	if (input.evidenceCount < 1) return false;
	return input.frameA.trim().length > 0 && input.frameB.trim().length > 0;
}

export function clampConfidence(confidence: number): number {
	if (!Number.isFinite(confidence)) return 0;
	if (confidence < 0) return 0;
	if (confidence > 1) return 1;
	return confidence;
}
