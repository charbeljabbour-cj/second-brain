/**
 * Creator Engine Entities
 *
 * Pure scoring and policy helpers for Content Ideas. The application layer
 * supplies repository data and LLM candidates; this module decides how ideas
 * are normalized, ranked, bucketed, and flagged for owner review.
 */

import type {
	ContentAngleType,
	ContentCalendarApprovalState,
	ContentCalendarStatus,
	ContentDraftPlatform,
	ContentDraftStatus,
	ContentIdeaEventType,
	ContentIdeaFormat,
	ContentIdeaStatus,
	ContentMemorySourceType,
	ContentSourceStrength,
	PublishSnapshotStatus,
	ResearchRadarMappingStatus,
} from "../enums/index.ts";
import {
	ContentAngleType as AngleType,
	ContentCalendarApprovalState as CalendarApprovalState,
	ContentCalendarStatus as CalendarStatus,
	ContentDraftStatus as DraftStatus,
	ContentIdeaEventType as EventType,
	ResearchRadarMappingStatus as RadarMappingStatus,
	PublishSnapshotStatus as SnapshotStatus,
	ContentIdeaStatus as Status,
	ContentSourceStrength as Strength,
} from "../enums/index.ts";

export interface ContentIdeaRankingInput {
	readonly sourceStrength: number;
	readonly novelty: number;
	readonly strategicRelevance: number;
	readonly seriesFit?: number | null;
	readonly usefulness: number;
}

export interface ContentIdeaRanking {
	readonly sourceStrength: number;
	readonly sourceStrengthBucket: ContentSourceStrength;
	readonly novelty: number;
	readonly strategicRelevance: number;
	readonly seriesFit: number;
	readonly usefulness: number;
	readonly rankScore: number;
}

export interface ContentIdeaReviewPolicyInput {
	readonly privateSensitive: boolean;
	readonly sourceStrength: number;
	readonly conflictedGroundingCount: number;
	readonly weakGroundingCount: number;
}

export interface ContentIdeaReviewPolicy {
	readonly reviewRequired: boolean;
	readonly reason: string | null;
}

export interface ContentIdeaLifecycleTransitionInput {
	readonly currentStatus: ContentIdeaStatus;
	readonly action: ContentIdeaEventType;
	readonly targetIdeaId?: string | null;
	readonly ideaId?: string | null;
}

export interface ContentIdeaLifecycleTransition {
	readonly allowed: boolean;
	readonly nextStatus: ContentIdeaStatus;
	readonly reason: string | null;
}

export interface ContentDraftGroundingPolicyInput {
	readonly sourceStrength: number;
	readonly claimCount: number;
	readonly evidenceCount: number;
	readonly exampleCount: number;
	readonly ideaReviewRequired: boolean;
	readonly ideaReviewReason?: string | null;
}

export interface ContentDraftGroundingPolicy {
	readonly allowed: boolean;
	readonly status: ContentDraftStatus;
	readonly reviewRequired: boolean;
	readonly reason: string | null;
	readonly warnings: readonly string[];
}

export interface ContentCalendarStatusTransitionInput {
	readonly currentStatus: ContentCalendarStatus;
	readonly nextStatus: ContentCalendarStatus;
	readonly approvalState: ContentCalendarApprovalState;
	readonly plannedDate?: Date | null;
}

export interface ContentCalendarStatusTransition {
	readonly allowed: boolean;
	readonly status: ContentCalendarStatus;
	readonly reason: string | null;
	readonly requiresPublishingApproval: boolean;
}

export interface PublishingApprovalPolicyInput {
	readonly draftStatus: ContentDraftStatus;
	readonly targetPlatform: ContentDraftPlatform;
	readonly latestDraftVersion?: number | null;
	readonly finalText: string;
	readonly approverId?: string | null;
	readonly hasActiveSnapshot: boolean;
}

export interface PublishingApprovalPolicy {
	readonly allowed: boolean;
	readonly reason: string | null;
}

export interface PublishSnapshotCancellationInput {
	readonly status: PublishSnapshotStatus;
	readonly cancelledAt?: Date | null;
}

export interface PublishSnapshotPostingGateInput {
	readonly status: PublishSnapshotStatus;
	readonly targetPlatform: ContentDraftPlatform;
	readonly requestedPlatform?: ContentDraftPlatform | null;
	readonly cancelledAt?: Date | null;
}

export interface PublishSnapshotGate {
	readonly allowed: boolean;
	readonly reason: string | null;
}

export interface PerformanceFeedbackMetricsInput {
	readonly impressions?: number | null;
	readonly engagements?: number | null;
	readonly saves?: number | null;
	readonly comments?: number | null;
	readonly replies?: number | null;
	readonly clicks?: number | null;
}

export interface PerformanceFeedbackSignalInput extends PerformanceFeedbackMetricsInput {
	readonly outcomeScore?: number | null;
	readonly qualitativeNote?: string | null;
}

export interface PerformanceFeedbackSignal {
	readonly outcomeScore: number;
	readonly engagementRate: number | null;
	readonly saveRate: number | null;
	readonly conversationRate: number | null;
	readonly clickRate: number | null;
	readonly signalStrength: "unknown" | "weak" | "promising" | "strong";
	readonly recommendationWeight: -1 | 0 | 1;
	readonly warnings: readonly string[];
}

export interface ResearchRadarMappingInput {
	readonly topicMatches: number;
	readonly claimMatches: number;
	readonly evidenceMatches: number;
	readonly openQuestionMatches: number;
	readonly bestSimilarity: number;
}

export interface ResearchRadarMappingEvaluation {
	readonly mappingStatus: ResearchRadarMappingStatus;
	readonly mappingConfidence: number;
	readonly contentPlanningEligible: boolean;
	readonly groundingSummary: string;
	readonly warnings: readonly string[];
}

export interface ContentMemoryReuseSubject {
	readonly sourceType: ContentMemorySourceType;
	readonly sourceId?: string | null;
	readonly title: string;
	readonly summary: string;
	readonly targetFormat?: ContentIdeaFormat | null;
	readonly audience?: string | null;
	readonly angleType?: ContentAngleType | null;
	readonly topicIds?: readonly string[];
	readonly claimIds?: readonly string[];
	readonly evidenceIds?: readonly string[];
	readonly seriesId?: string | null;
	readonly intentionalContinuationOfMemoryId?: string | null;
	readonly intentionalContinuationOfSourceId?: string | null;
}

export interface ContentMemoryReuseCandidate {
	readonly memoryId: string;
	readonly sourceType: ContentMemorySourceType;
	readonly sourceId: string;
	readonly title: string;
	readonly summary: string;
	readonly targetFormat?: ContentIdeaFormat | null;
	readonly audience?: string | null;
	readonly angleType?: ContentAngleType | null;
	readonly topicIds?: readonly string[];
	readonly claimIds?: readonly string[];
	readonly evidenceIds?: readonly string[];
	readonly seriesId?: string | null;
	readonly status?: string | null;
}

export type ContentMemoryReuseMatchKind =
	| "duplicate"
	| "close_reuse"
	| "related"
	| "intentional_continuation";

export interface ContentMemoryReuseMatch {
	readonly memoryId: string;
	readonly sourceType: ContentMemorySourceType;
	readonly sourceId: string;
	readonly title: string;
	readonly status: string | null;
	readonly similarityScore: number;
	readonly textSimilarity: number;
	readonly topicOverlap: number;
	readonly claimOverlap: number;
	readonly evidenceOverlap: number;
	readonly sameAngle: boolean;
	readonly sameFormat: boolean;
	readonly sameAudience: boolean;
	readonly sharedTopicIds: readonly string[];
	readonly sharedClaimIds: readonly string[];
	readonly sharedEvidenceIds: readonly string[];
	readonly kind: ContentMemoryReuseMatchKind;
	readonly reasons: readonly string[];
}

export type ContentMemoryReuseStatus = "clear" | "warn" | "intentional_continuation";

export interface ContentMemoryReuseCheck {
	readonly status: ContentMemoryReuseStatus;
	readonly highestSimilarity: number;
	readonly matches: readonly ContentMemoryReuseMatch[];
	readonly warnings: readonly string[];
	readonly suggestedAngles: readonly ContentAngleType[];
}

interface ContentMemoryReuseSignals {
	readonly sharedTopicIds: readonly string[];
	readonly sharedClaimIds: readonly string[];
	readonly sharedEvidenceIds: readonly string[];
	readonly textSimilarity: number;
	readonly topicOverlap: number;
	readonly claimOverlap: number;
	readonly evidenceOverlap: number;
	readonly sameAngle: boolean;
	readonly sameFormat: boolean;
	readonly sameAudience: boolean;
	readonly sameSeries: boolean;
	readonly similarityScore: number;
}

const DEFAULT_SERIES_FIT = 0.5;
const RELATED_REUSE_THRESHOLD = 0.32;
const WARNING_REUSE_THRESHOLD = 0.48;
const DUPLICATE_REUSE_THRESHOLD = 0.68;
const contentAngleReframes: Record<ContentAngleType, readonly ContentAngleType[]> = {
	[AngleType.Teach]: [AngleType.Compare, AngleType.Story, AngleType.Framework],
	[AngleType.Argue]: [AngleType.Teach, AngleType.Compare, AngleType.Framework],
	[AngleType.Compare]: [AngleType.Story, AngleType.Checklist, AngleType.Teach],
	[AngleType.Story]: [AngleType.Framework, AngleType.Checklist, AngleType.Argue],
	[AngleType.Framework]: [AngleType.Story, AngleType.Compare, AngleType.Checklist],
	[AngleType.Checklist]: [AngleType.Framework, AngleType.Story, AngleType.Teach],
	[AngleType.TrendResponse]: [AngleType.Framework, AngleType.Compare, AngleType.Argue],
};

export function scoreContentIdeaRanking(input: ContentIdeaRankingInput): ContentIdeaRanking {
	const sourceStrength = clampScore(input.sourceStrength);
	const novelty = clampScore(input.novelty);
	const strategicRelevance = clampScore(input.strategicRelevance);
	const seriesFit = clampScore(input.seriesFit ?? DEFAULT_SERIES_FIT);
	const usefulness = clampScore(input.usefulness);
	const rankScore = roundScore(
		sourceStrength * 0.28 +
			novelty * 0.24 +
			strategicRelevance * 0.2 +
			seriesFit * 0.12 +
			usefulness * 0.16,
	);

	return {
		sourceStrength,
		sourceStrengthBucket: classifyContentSourceStrength(sourceStrength),
		novelty,
		strategicRelevance,
		seriesFit,
		usefulness,
		rankScore,
	};
}

export function classifyContentSourceStrength(score: number): ContentSourceStrength {
	const clamped = clampScore(score);
	if (clamped >= 0.75) return Strength.Strong;
	if (clamped >= 0.45) return Strength.Moderate;
	return Strength.Weak;
}

export function evaluateContentIdeaReviewPolicy(
	input: ContentIdeaReviewPolicyInput,
): ContentIdeaReviewPolicy {
	if (input.privateSensitive) {
		return {
			reviewRequired: true,
			reason: "Uses private or sensitive grounding.",
		};
	}
	if (input.conflictedGroundingCount > 0) {
		return {
			reviewRequired: true,
			reason: "Uses conflicted source-backed claims or tensions.",
		};
	}
	if (input.sourceStrength < 0.45 || input.weakGroundingCount > 0) {
		return {
			reviewRequired: true,
			reason: "Uses weak or partial grounding.",
		};
	}
	return {
		reviewRequired: false,
		reason: null,
	};
}

export function evaluateContentIdeaLifecycleTransition(
	input: ContentIdeaLifecycleTransitionInput,
): ContentIdeaLifecycleTransition {
	if (input.currentStatus === Status.Archived) {
		return disallow(input.currentStatus, "Archived Content Ideas cannot be changed.");
	}
	if (input.action === EventType.Merged) {
		if (input.currentStatus === Status.Merged) {
			return disallow(input.currentStatus, "Content Idea is already merged.");
		}
		if (!input.targetIdeaId) {
			return disallow(input.currentStatus, "Merge target is required.");
		}
		if (
			input.ideaId !== null &&
			input.ideaId !== undefined &&
			input.ideaId === input.targetIdeaId
		) {
			return disallow(input.currentStatus, "Content Idea cannot be merged into itself.");
		}
		return allow(Status.Merged);
	}
	if (input.currentStatus === Status.Merged) {
		return disallow(
			input.currentStatus,
			"Merged Content Ideas are retained only as learning signals.",
		);
	}
	if (input.action === EventType.Saved) return allow(Status.Saved);
	if (input.action === EventType.Rejected) return allow(Status.Rejected);
	if (input.action === EventType.Annotated) return allow(input.currentStatus);
	if (input.action === EventType.Regenerated) return allow(input.currentStatus);
	return disallow(input.currentStatus, "Unsupported Content Idea lifecycle action.");
}

export function evaluateContentDraftGroundingPolicy(
	input: ContentDraftGroundingPolicyInput,
): ContentDraftGroundingPolicy {
	if (input.claimCount === 0 && input.evidenceCount === 0) {
		return {
			allowed: false,
			status: DraftStatus.NeedsReview,
			reviewRequired: true,
			reason: "Content Draft generation requires at least one source-backed Claim or Evidence.",
			warnings: ["No source-backed Claim or Evidence is attached to this Content Idea."],
		};
	}
	if (input.sourceStrength < 0.25) {
		return {
			allowed: false,
			status: DraftStatus.NeedsReview,
			reviewRequired: true,
			reason: "Content Idea grounding is too weak for draft generation.",
			warnings: ["Source strength is below the draft-generation threshold."],
		};
	}

	const warnings: string[] = [];
	if (input.sourceStrength < 0.45) {
		warnings.push("Source grounding is weak; generated draft requires owner review.");
	}
	if (input.evidenceCount === 0) {
		warnings.push("No direct Evidence grounding is attached to this draft.");
	}
	if (input.exampleCount === 0) {
		warnings.push("No Example grounding is attached to this draft.");
	}
	if (input.ideaReviewRequired) {
		warnings.push(input.ideaReviewReason ?? "Source Content Idea already requires review.");
	}

	return {
		allowed: true,
		status: warnings.length > 0 ? DraftStatus.NeedsReview : DraftStatus.Draft,
		reviewRequired: warnings.length > 0,
		reason: warnings.length > 0 ? (warnings[0] ?? null) : null,
		warnings,
	};
}

export function evaluateContentCalendarStatusTransition(
	input: ContentCalendarStatusTransitionInput,
): ContentCalendarStatusTransition {
	if (input.currentStatus === CalendarStatus.archived) {
		return disallowCalendar(
			input.currentStatus,
			"Archived Content Calendar items cannot change status.",
		);
	}
	if (input.nextStatus === CalendarStatus.published) {
		return disallowCalendar(
			input.currentStatus,
			"Publishing is outside Content Calendar planning until Publishing Approval exists.",
		);
	}
	if (
		input.nextStatus === CalendarStatus.scheduled &&
		input.plannedDate !== null &&
		input.plannedDate !== undefined &&
		input.approvalState !== CalendarApprovalState.internallyApproved &&
		input.approvalState !== CalendarApprovalState.publishingApprovalRequired &&
		input.approvalState !== CalendarApprovalState.publishingApproved
	) {
		return disallowCalendar(
			input.currentStatus,
			"Scheduled planning requires internal approval or an explicit publishing-approval requirement.",
		);
	}
	if (
		input.nextStatus === CalendarStatus.approved &&
		input.approvalState !== CalendarApprovalState.internallyApproved &&
		input.approvalState !== CalendarApprovalState.publishingApprovalRequired &&
		input.approvalState !== CalendarApprovalState.publishingApproved
	) {
		return disallowCalendar(
			input.currentStatus,
			"Approved calendar status requires an internal approval state.",
		);
	}
	if (input.approvalState === CalendarApprovalState.blocked) {
		return disallowCalendar(input.currentStatus, "Blocked calendar items cannot advance.");
	}
	return {
		allowed: true,
		status: input.nextStatus,
		reason: null,
		requiresPublishingApproval:
			input.approvalState === CalendarApprovalState.publishingApprovalRequired ||
			input.approvalState === CalendarApprovalState.publishingApproved,
	};
}

export function evaluatePublishingApprovalPolicy(
	input: PublishingApprovalPolicyInput,
): PublishingApprovalPolicy {
	if (input.targetPlatform === "internal") {
		return disallowPublishing("Publishing Approval requires an external platform target.");
	}
	if (input.draftStatus !== DraftStatus.Approved) {
		return disallowPublishing(
			"Content Draft must be internally approved before Publishing Approval.",
		);
	}
	if (input.latestDraftVersion === null || input.latestDraftVersion === undefined) {
		return disallowPublishing(
			"Content Draft needs a persisted version before Publishing Approval.",
		);
	}
	if (input.hasActiveSnapshot) {
		return disallowPublishing(
			"An approved publish snapshot already exists for this draft and platform.",
		);
	}
	if (input.finalText.trim().length === 0) {
		return disallowPublishing("Publishing Approval snapshot text cannot be empty.");
	}
	if (
		input.approverId === null ||
		input.approverId === undefined ||
		input.approverId.trim() === ""
	) {
		return disallowPublishing("Publishing Approval requires an approver ID.");
	}
	return { allowed: true, reason: null };
}

export function evaluatePublishSnapshotCancellation(
	input: PublishSnapshotCancellationInput,
): PublishSnapshotGate {
	if (
		input.status !== SnapshotStatus.Approved ||
		(input.cancelledAt !== null && input.cancelledAt !== undefined)
	) {
		return {
			allowed: false,
			reason: "Only active approved publish snapshots can be cancelled.",
		};
	}
	return { allowed: true, reason: null };
}

export function evaluatePublishSnapshotPostingGate(
	input: PublishSnapshotPostingGateInput,
): PublishSnapshotGate {
	if (input.targetPlatform === "internal") {
		return {
			allowed: false,
			reason: "Internal drafts are not external publish targets.",
		};
	}
	if (input.status !== SnapshotStatus.Approved) {
		return {
			allowed: false,
			reason: "External posting requires an approved publish snapshot.",
		};
	}
	if (input.cancelledAt !== null && input.cancelledAt !== undefined) {
		return {
			allowed: false,
			reason: "Cancelled publish snapshots cannot be posted.",
		};
	}
	if (
		input.requestedPlatform !== null &&
		input.requestedPlatform !== undefined &&
		input.requestedPlatform !== input.targetPlatform
	) {
		return {
			allowed: false,
			reason: "Publish snapshot platform does not match the requested posting platform.",
		};
	}
	return { allowed: true, reason: null };
}

export function evaluatePerformanceFeedbackSignal(
	input: PerformanceFeedbackSignalInput,
): PerformanceFeedbackSignal {
	const impressions = normalizeNullableCount(input.impressions);
	const engagements = normalizeNullableCount(input.engagements);
	const saves = normalizeNullableCount(input.saves);
	const comments = normalizeNullableCount(input.comments);
	const replies = normalizeNullableCount(input.replies);
	const clicks = normalizeNullableCount(input.clicks);
	const derivedEngagements = engagements === 0 ? saves + comments + replies + clicks : engagements;
	const engagementRate = rate(derivedEngagements, impressions);
	const saveRate = rate(saves, impressions);
	const conversationRate = rate(comments + replies, impressions);
	const clickRate = rate(clicks, impressions);
	const outcomeScore = clampScore(
		input.outcomeScore ??
			derivePerformanceScore(engagementRate, saveRate, conversationRate, clickRate),
	);

	return {
		outcomeScore,
		engagementRate,
		saveRate,
		conversationRate,
		clickRate,
		signalStrength: classifyPerformanceSignal(outcomeScore, input.qualitativeNote),
		recommendationWeight: getRecommendationWeight(outcomeScore),
		warnings: buildPerformanceFeedbackWarnings(input, impressions),
	};
}

export function evaluateResearchRadarMapping(
	input: ResearchRadarMappingInput,
): ResearchRadarMappingEvaluation {
	const totalMatches =
		input.topicMatches + input.claimMatches + input.evidenceMatches + input.openQuestionMatches;
	const mappingConfidence = calculateResearchRadarConfidence(input, totalMatches);
	const mappingStatus = classifyResearchRadarMapping(mappingConfidence, totalMatches);
	return {
		mappingStatus,
		mappingConfidence,
		contentPlanningEligible:
			(mappingStatus === RadarMappingStatus.mapped ||
				mappingStatus === RadarMappingStatus.strong) &&
			input.topicMatches > 0 &&
			(input.claimMatches > 0 || input.evidenceMatches > 0 || input.openQuestionMatches > 0),
		groundingSummary: buildResearchRadarGroundingSummary(input),
		warnings: buildResearchRadarWarnings(mappingStatus),
	};
}

export function evaluateContentMemoryReuse(input: {
	readonly subject: ContentMemoryReuseSubject;
	readonly candidates: readonly ContentMemoryReuseCandidate[];
	readonly limit?: number;
}): ContentMemoryReuseCheck {
	const matches = input.candidates
		.filter((candidate) => !isSameContentMemorySource(input.subject, candidate))
		.map((candidate) => buildContentMemoryReuseMatch(input.subject, candidate))
		.filter((match) => match.similarityScore >= RELATED_REUSE_THRESHOLD)
		.sort((a, b) => b.similarityScore - a.similarityScore)
		.slice(0, input.limit ?? 5);
	const highestSimilarity = matches[0]?.similarityScore ?? 0;
	const continuation = matches.find((match) => match.kind === "intentional_continuation");
	if (continuation !== undefined) {
		return {
			status: "intentional_continuation",
			highestSimilarity,
			matches,
			warnings: [],
			suggestedAngles: [],
		};
	}
	const warningMatches = matches.filter(
		(match) => match.kind === "duplicate" || match.kind === "close_reuse",
	);
	const suggestedAngles = buildSuggestedAngles(input.subject, warningMatches);
	return {
		status: warningMatches.length > 0 ? "warn" : "clear",
		highestSimilarity,
		matches,
		warnings: warningMatches.map((match) => buildReuseWarning(match, suggestedAngles)),
		suggestedAngles,
	};
}

export function normalizeContentIdeaTitle(title: string): string {
	return title.trim().replace(/\s+/g, " ");
}

export function clampScore(value: number): number {
	if (!Number.isFinite(value)) return 0;
	if (value < 0) return 0;
	if (value > 1) return 1;
	return roundScore(value);
}

function normalizeNullableCount(value: number | null | undefined): number {
	if (value === null || value === undefined) return 0;
	if (!Number.isFinite(value) || value < 0) return 0;
	return Math.trunc(value);
}

function rate(numerator: number, denominator: number): number | null {
	if (denominator <= 0) return null;
	return clampScore(numerator / denominator);
}

function derivePerformanceScore(
	engagementRate: number | null,
	saveRate: number | null,
	conversationRate: number | null,
	clickRate: number | null,
): number {
	if (
		engagementRate === null &&
		saveRate === null &&
		conversationRate === null &&
		clickRate === null
	) {
		return 0.5;
	}
	return (
		(engagementRate ?? 0) * 4 +
		(saveRate ?? 0) * 8 +
		(conversationRate ?? 0) * 10 +
		(clickRate ?? 0) * 6
	);
}

function classifyPerformanceSignal(
	outcomeScore: number,
	qualitativeNote: string | null | undefined,
): PerformanceFeedbackSignal["signalStrength"] {
	const note = qualitativeNote?.toLowerCase() ?? "";
	if (outcomeScore >= 0.75 || note.includes("strong")) return "strong";
	if (outcomeScore >= 0.6 || note.includes("worked")) return "promising";
	if (outcomeScore <= 0.3 || note.includes("weak")) return "weak";
	return "unknown";
}

function getRecommendationWeight(
	outcomeScore: number,
): PerformanceFeedbackSignal["recommendationWeight"] {
	if (outcomeScore >= 0.65) return 1;
	if (outcomeScore <= 0.35) return -1;
	return 0;
}

function calculateResearchRadarConfidence(
	input: ResearchRadarMappingInput,
	totalMatches: number,
): number {
	const matchBonus = Math.min(totalMatches, 8) * 0.04;
	const groundingBonus =
		(input.topicMatches > 0 ? 0.12 : 0) +
		(input.claimMatches > 0 ? 0.12 : 0) +
		(input.evidenceMatches > 0 ? 0.1 : 0) +
		(input.openQuestionMatches > 0 ? 0.08 : 0);
	return clampScore(input.bestSimilarity * 0.68 + matchBonus + groundingBonus);
}

function classifyResearchRadarMapping(
	confidence: number,
	totalMatches: number,
): ResearchRadarMappingStatus {
	if (totalMatches === 0 || confidence < 0.2) return RadarMappingStatus.unmapped;
	if (confidence < 0.5) return RadarMappingStatus.weak;
	if (confidence < 0.75) return RadarMappingStatus.mapped;
	return RadarMappingStatus.strong;
}

function buildResearchRadarGroundingSummary(input: ResearchRadarMappingInput): string {
	const parts = [
		pluralizeCount(input.topicMatches, "Topic"),
		pluralizeCount(input.claimMatches, "Claim"),
		pluralizeCount(input.evidenceMatches, "Evidence"),
		pluralizeCount(input.openQuestionMatches, "Open Question"),
	].filter((part): part is string => part !== null);
	return parts.length === 0 ? "No owned-knowledge grounding found." : parts.join(", ");
}

function buildResearchRadarWarnings(mappingStatus: ResearchRadarMappingStatus): readonly string[] {
	if (mappingStatus === RadarMappingStatus.unmapped) {
		return ["Trend is not eligible for content drafting until mapped to owned knowledge."];
	}
	if (mappingStatus === RadarMappingStatus.weak) {
		return ["Trend needs stronger owned-knowledge grounding before content planning."];
	}
	return [];
}

function pluralizeCount(count: number, label: string): string | null {
	if (count <= 0) return null;
	return `${count} ${label}${count === 1 ? "" : "s"}`;
}

function buildPerformanceFeedbackWarnings(
	input: PerformanceFeedbackSignalInput,
	impressions: number,
): readonly string[] {
	const warnings: string[] = [];
	if (input.outcomeScore === undefined && impressions === 0) {
		warnings.push("No impressions or explicit outcome score were provided.");
	}
	if (input.qualitativeNote === undefined || input.qualitativeNote?.trim().length === 0) {
		warnings.push("No qualitative note was provided.");
	}
	return warnings;
}

function roundScore(value: number): number {
	return Math.round(value * 1000) / 1000;
}

function allow(nextStatus: ContentIdeaStatus): ContentIdeaLifecycleTransition {
	return {
		allowed: true,
		nextStatus,
		reason: null,
	};
}

function disallow(
	currentStatus: ContentIdeaStatus,
	reason: string,
): ContentIdeaLifecycleTransition {
	return {
		allowed: false,
		nextStatus: currentStatus,
		reason,
	};
}

function disallowCalendar(
	status: ContentCalendarStatus,
	reason: string,
): ContentCalendarStatusTransition {
	return {
		allowed: false,
		status,
		reason,
		requiresPublishingApproval: false,
	};
}

function disallowPublishing(reason: string): PublishingApprovalPolicy {
	return {
		allowed: false,
		reason,
	};
}

function buildContentMemoryReuseMatch(
	subject: ContentMemoryReuseSubject,
	candidate: ContentMemoryReuseCandidate,
): ContentMemoryReuseMatch {
	const signals = calculateReuseSignals(subject, candidate);
	return {
		memoryId: candidate.memoryId,
		sourceType: candidate.sourceType,
		sourceId: candidate.sourceId,
		title: candidate.title,
		status: candidate.status ?? null,
		similarityScore: signals.similarityScore,
		textSimilarity: signals.textSimilarity,
		topicOverlap: signals.topicOverlap,
		claimOverlap: signals.claimOverlap,
		evidenceOverlap: signals.evidenceOverlap,
		sameAngle: signals.sameAngle,
		sameFormat: signals.sameFormat,
		sameAudience: signals.sameAudience,
		sharedTopicIds: signals.sharedTopicIds,
		sharedClaimIds: signals.sharedClaimIds,
		sharedEvidenceIds: signals.sharedEvidenceIds,
		kind: classifyReuseMatch(subject, candidate, signals),
		reasons: buildReuseReasons(signals),
	};
}

function calculateReuseSignals(
	subject: ContentMemoryReuseSubject,
	candidate: ContentMemoryReuseCandidate,
): ContentMemoryReuseSignals {
	const textSimilarity = textJaccardSimilarity(
		`${subject.title} ${subject.summary}`,
		`${candidate.title} ${candidate.summary}`,
	);
	const topicOverlap = overlapRatio(subject.topicIds ?? [], candidate.topicIds ?? []);
	const claimOverlap = overlapRatio(subject.claimIds ?? [], candidate.claimIds ?? []);
	const evidenceOverlap = overlapRatio(subject.evidenceIds ?? [], candidate.evidenceIds ?? []);
	const sameAngle = isSameDefinedValue(subject.angleType, candidate.angleType);
	const sameFormat = isSameDefinedValue(subject.targetFormat, candidate.targetFormat);
	const sameAudience = isSameDefinedValue(subject.audience, candidate.audience);
	const sameSeries = isSameDefinedValue(subject.seriesId, candidate.seriesId);
	return {
		sharedTopicIds: sharedIds(subject.topicIds ?? [], candidate.topicIds ?? []),
		sharedClaimIds: sharedIds(subject.claimIds ?? [], candidate.claimIds ?? []),
		sharedEvidenceIds: sharedIds(subject.evidenceIds ?? [], candidate.evidenceIds ?? []),
		textSimilarity,
		topicOverlap,
		claimOverlap,
		evidenceOverlap,
		sameAngle,
		sameFormat,
		sameAudience,
		sameSeries,
		similarityScore: clampScore(
			textSimilarity * 0.42 +
				claimOverlap * 0.22 +
				evidenceOverlap * 0.18 +
				topicOverlap * 0.08 +
				(sameAngle ? 0.06 : 0) +
				(sameFormat ? 0.02 : 0) +
				(sameAudience ? 0.02 : 0),
		),
	};
}

function classifyReuseMatch(
	subject: ContentMemoryReuseSubject,
	candidate: ContentMemoryReuseCandidate,
	signals: ContentMemoryReuseSignals,
): ContentMemoryReuseMatchKind {
	if (
		subject.intentionalContinuationOfMemoryId === candidate.memoryId ||
		subject.intentionalContinuationOfSourceId === candidate.sourceId ||
		signals.sameSeries
	) {
		return "intentional_continuation";
	}
	if (
		signals.similarityScore >= DUPLICATE_REUSE_THRESHOLD ||
		(signals.textSimilarity >= 0.58 && signals.sameAngle)
	) {
		return "duplicate";
	}
	if (
		signals.similarityScore >= WARNING_REUSE_THRESHOLD ||
		((signals.claimOverlap >= 0.8 || signals.evidenceOverlap >= 0.8) && signals.sameAngle)
	) {
		return "close_reuse";
	}
	return "related";
}

function buildReuseReasons(input: {
	readonly textSimilarity: number;
	readonly sharedTopicIds: readonly string[];
	readonly sharedClaimIds: readonly string[];
	readonly sharedEvidenceIds: readonly string[];
	readonly sameAngle: boolean;
	readonly sameFormat: boolean;
	readonly sameAudience: boolean;
	readonly sameSeries: boolean;
}): readonly string[] {
	const reasons: string[] = [];
	if (input.textSimilarity >= 0.35) reasons.push("similar framing");
	if (input.sharedTopicIds.length > 0) reasons.push("shared topic");
	if (input.sharedClaimIds.length > 0) reasons.push("reused claims");
	if (input.sharedEvidenceIds.length > 0) reasons.push("reused evidence");
	if (input.sameSeries) reasons.push("same series");
	if (input.sameAngle) reasons.push("same angle");
	if (input.sameFormat) reasons.push("same format");
	if (input.sameAudience) reasons.push("same audience");
	return reasons;
}

function buildReuseWarning(
	match: ContentMemoryReuseMatch,
	suggestedAngles: readonly ContentAngleType[],
): string {
	const score = Math.round(match.similarityScore * 100);
	const angleSuggestion =
		suggestedAngles.length === 0 ? "" : ` Consider ${suggestedAngles.join(", ")} instead.`;
	if (match.kind === "duplicate") {
		return `This is too close to "${match.title}" (${score}% reuse similarity).${angleSuggestion}`;
	}
	return `This may repeat "${match.title}" (${score}% reuse similarity).${angleSuggestion}`;
}

function buildSuggestedAngles(
	subject: ContentMemoryReuseSubject,
	warningMatches: readonly ContentMemoryReuseMatch[],
): readonly ContentAngleType[] {
	if (
		warningMatches.length === 0 ||
		subject.angleType === null ||
		subject.angleType === undefined
	) {
		return [];
	}
	return contentAngleReframes[subject.angleType].filter(
		(angle) => !warningMatches.some((match) => match.sameAngle && angle === subject.angleType),
	);
}

function isSameContentMemorySource(
	subject: ContentMemoryReuseSubject,
	candidate: ContentMemoryReuseCandidate,
): boolean {
	return (
		subject.sourceId !== null &&
		subject.sourceId !== undefined &&
		subject.sourceType === candidate.sourceType &&
		subject.sourceId === candidate.sourceId
	);
}

function isSameDefinedValue<T>(a: T | null | undefined, b: T | null | undefined): boolean {
	return a !== null && a !== undefined && a === b;
}

function textJaccardSimilarity(a: string, b: string): number {
	const aTokens = tokenizeForReuse(a);
	const bTokens = tokenizeForReuse(b);
	if (aTokens.size === 0 || bTokens.size === 0) return 0;
	let intersection = 0;
	for (const token of aTokens) {
		if (bTokens.has(token)) intersection += 1;
	}
	const union = new Set([...aTokens, ...bTokens]).size;
	return union === 0 ? 0 : intersection / union;
}

function tokenizeForReuse(value: string): ReadonlySet<string> {
	return new Set(
		value
			.toLowerCase()
			.replace(/[^a-z0-9_ -]/g, " ")
			.split(/\s+/)
			.filter((token) => token.length > 2),
	);
}

function sharedIds(a: readonly string[], b: readonly string[]): readonly string[] {
	const bSet = new Set(b);
	return [...new Set(a.filter((id) => bSet.has(id)))];
}

function overlapRatio(a: readonly string[], b: readonly string[]): number {
	const aSet = new Set(a);
	const bSet = new Set(b);
	if (aSet.size === 0 || bSet.size === 0) return 0;
	let intersection = 0;
	for (const id of aSet) {
		if (bSet.has(id)) intersection += 1;
	}
	return clampScore(intersection / Math.min(aSet.size, bSet.size));
}
