/**
 * Gap Queue Entity
 *
 * Gap Queue items turn Source Profile incompleteness into an auditable backlog.
 * This module is pure domain logic: no persistence, HTTP, workflow, or UI code.
 */

import type {
	GapQueueAutomationSafety,
	GapQueueEventType,
	GapQueueRunStatus,
	GapQueueStatus,
	SourceProfileClaimPolicy,
	SourceProfileCompleteness,
	SourceProfileOrigin,
	SourceProfileTrust,
} from "../enums/index.ts";
import {
	GapQueueAutomationSafety as AutomationSafety,
	SourceProfileClaimPolicy as ClaimPolicy,
	SourceProfileCompleteness as Completeness,
	GapQueueEventType as EventType,
	SourceProfileOrigin as Origin,
	GapQueueRunStatus as RunStatus,
	GapQueueStatus as Status,
	SourceProfileTrust as Trust,
} from "../enums/index.ts";
import type { SourceProcessingPolicy, SourceProfile, SourceProfileId } from "./source-profile.ts";

export type GapQueueItemId = string & { readonly __brand: "GapQueueItemId" };

export function gapQueueItemId(id: string): GapQueueItemId {
	return id as GapQueueItemId;
}

export interface GapQueuePriorityFactors {
	readonly sourceValue: number;
	readonly topicDensity: number;
	readonly freshness: number;
	readonly contentRelevance: number;
	readonly automationSafety: number;
}

export interface GapQueueAutomationMetadata {
	readonly canRunAutomatically: boolean;
	readonly autoRunnableGapType?: string;
	readonly manualReason?: string;
	readonly missingMaterial?: string;
	readonly resolvesMissingMaterial: readonly string[];
	readonly blockedReason?: string;
}

export interface GapQueueItemDraft {
	readonly sourceProfileId: SourceProfileId | string;
	readonly documentId: string;
	readonly gapType: string;
	readonly reason: string;
	readonly automationSafety: GapQueueAutomationSafety;
	readonly priority: number;
	readonly priorityFactors: GapQueuePriorityFactors;
	readonly automationMetadata: GapQueueAutomationMetadata;
}

export interface GapQueueItem {
	readonly id: GapQueueItemId | string;
	readonly sourceProfileId: SourceProfileId | string;
	readonly documentId: string;
	readonly gapType: string;
	readonly reason: string;
	readonly automationSafety: GapQueueAutomationSafety;
	readonly status: GapQueueStatus;
	readonly priority: number;
	readonly priorityFactors: GapQueuePriorityFactors;
	readonly automationMetadata: GapQueueAutomationMetadata | Record<string, unknown>;
	readonly lastRunStatus: GapQueueRunStatus;
	readonly lastRunAt: Date | null;
	readonly lastRunReason: string | null;
	readonly runAttempts: number;
	readonly deferredUntil: Date | null;
	readonly resolvedAt: Date | null;
	readonly dismissedAt: Date | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface GapQueueEventDraft {
	readonly gapQueueItemId: GapQueueItemId | string;
	readonly eventType: GapQueueEventType;
	readonly fromStatus: GapQueueStatus | null;
	readonly toStatus: GapQueueStatus | null;
	readonly reason: string;
	readonly metadata: Record<string, unknown>;
}

export type GapQueueSourceProfile = Omit<SourceProfile, "id"> & {
	readonly id: SourceProfileId | string;
	readonly createdAt?: Date;
	readonly updatedAt?: Date;
};

export interface GapQueuePriorityContext {
	readonly topicDensity?: number;
	readonly recentInterest?: number;
	readonly contentRelevance?: number;
	readonly now?: Date;
}

export interface GapQueueAutomationSetting {
	readonly sourceOrigin: SourceProfileOrigin;
	readonly autoRunEnabled: boolean;
	readonly allowedGapTypes: readonly string[];
	readonly manualOnlyGapTypes: readonly string[];
	readonly maxAttempts: number;
}

export interface GapQueueAutomationEligibility {
	readonly canRun: boolean;
	readonly sourceOrigin: SourceProfileOrigin;
	readonly gapType: string;
	readonly reason: string;
	readonly attemptsRemaining: number;
}

export interface GapQueueTransitionInput {
	readonly status: GapQueueStatus;
	readonly reason: string;
	readonly now?: Date;
	readonly deferredUntil?: Date | null;
	readonly metadata?: Record<string, unknown>;
}

export interface GapQueueTransitionResult {
	readonly item: GapQueueItem;
	readonly event: GapQueueEventDraft;
}

const DEFAULT_NOW = new Date("2026-06-22T00:00:00.000Z");

export const SAFE_REPROCESSING_GAP_TYPES = [
	"fetch_reader_html",
	"fetch_public_transcript",
	"reprocess_uploaded_file",
	"parse_owned_document",
	"transcribe_uploaded_media",
	"rerun_enrichment",
	"rerun_embeddings",
	"rerun_graph_extraction",
	"rerun_topic_synthesis",
] as const;

export const MANUAL_ONLY_GAP_TYPES = [
	"copyrighted_full_book_text",
	"private_course_or_training_material",
	"ambiguous_duplicate_source",
] as const;

export const GAP_QUEUE_AUTOMATION_SOURCE_ORIGINS = [
	Origin.Reader,
	Origin.Upload,
	Origin.Url,
	Origin.Podcast,
	Origin.Video,
] as const;

const DEFAULT_MAX_ATTEMPTS = 3;

export function createGapQueueItemsFromSourceProfile(
	profile: GapQueueSourceProfile,
	context: GapQueuePriorityContext = {},
): readonly GapQueueItemDraft[] {
	const drafts = new Map<string, GapQueueItemDraft>();
	const missingMaterial = profile.missingMaterial;

	for (const manualReason of profile.processingPolicy.manualGapReasons) {
		const resolvesMissingMaterial = findResolvedMissingMaterial(manualReason, missingMaterial);
		addDraft(drafts, {
			sourceProfileId: profile.id,
			documentId: profile.documentId,
			gapType: manualReason,
			reason: formatManualReason(manualReason),
			automationSafety: AutomationSafety.ManualRequired,
			priorityFactors: calculatePriorityFactors(profile, AutomationSafety.ManualRequired, context),
			automationMetadata: {
				canRunAutomatically: false,
				manualReason,
				resolvesMissingMaterial,
				...(resolvesMissingMaterial[0] !== undefined
					? { missingMaterial: resolvesMissingMaterial[0] }
					: {}),
			},
		});
	}

	for (const autoRunnableGapType of profile.processingPolicy.autoRunnableGapTypes) {
		const resolvesMissingMaterial = findAutoResolvedMissingMaterial(
			autoRunnableGapType,
			missingMaterial,
		);
		const automationSafety = profile.privateSensitive
			? AutomationSafety.ManualRequired
			: AutomationSafety.AutoRunnable;
		addDraft(drafts, {
			sourceProfileId: profile.id,
			documentId: profile.documentId,
			gapType: autoRunnableGapType,
			reason: formatAutoRunnableReason(autoRunnableGapType, resolvesMissingMaterial),
			automationSafety,
			priorityFactors: calculatePriorityFactors(profile, automationSafety, context),
			automationMetadata: {
				canRunAutomatically: automationSafety === AutomationSafety.AutoRunnable,
				autoRunnableGapType,
				resolvesMissingMaterial,
				...(resolvesMissingMaterial[0] !== undefined
					? { missingMaterial: resolvesMissingMaterial[0] }
					: {}),
				...(automationSafety === AutomationSafety.ManualRequired
					? { blockedReason: "private_or_sensitive_source" }
					: {}),
			},
		});
	}

	for (const missing of missingMaterial) {
		const hasExistingWork = [...drafts.values()].some((draft) =>
			draft.automationMetadata.resolvesMissingMaterial.includes(missing),
		);
		if (hasExistingWork) continue;

		addDraft(drafts, {
			sourceProfileId: profile.id,
			documentId: profile.documentId,
			gapType: missing,
			reason: `Missing source material: ${humanizeGapToken(missing)}`,
			automationSafety: AutomationSafety.ManualRequired,
			priorityFactors: calculatePriorityFactors(profile, AutomationSafety.ManualRequired, context),
			automationMetadata: {
				canRunAutomatically: false,
				manualReason: missing,
				missingMaterial: missing,
				resolvesMissingMaterial: [missing],
			},
		});
	}

	return [...drafts.values()].sort(
		(a, b) => b.priority - a.priority || a.gapType.localeCompare(b.gapType),
	);
}

export function transitionGapQueueStatus(
	item: GapQueueItem,
	input: GapQueueTransitionInput,
): GapQueueTransitionResult {
	const now = input.now ?? new Date();
	const toStatus = input.status;
	const eventType = eventTypeForStatus(item.status, toStatus);

	const transitioned: GapQueueItem = {
		...item,
		status: toStatus,
		updatedAt: now,
		deferredUntil: toStatus === Status.Deferred ? (input.deferredUntil ?? null) : null,
		resolvedAt: toStatus === Status.Resolved ? now : item.resolvedAt,
		dismissedAt: toStatus === Status.Dismissed ? now : item.dismissedAt,
	};

	return {
		item: transitioned,
		event: {
			gapQueueItemId: item.id,
			eventType,
			fromStatus: item.status,
			toStatus,
			reason: input.reason,
			metadata: input.metadata ?? {},
		},
	};
}

export function resolveSourceProfileGap(
	profile: GapQueueSourceProfile,
	item: Pick<GapQueueItemDraft, "gapType" | "reason" | "automationMetadata">,
): {
	readonly completeness: SourceProfileCompleteness;
	readonly trust: SourceProfileTrust;
	readonly claimPolicy: SourceProfileClaimPolicy;
	readonly missingMaterial: readonly string[];
	readonly processingPolicy: SourceProcessingPolicy;
} {
	const resolvedMissingMaterial = getResolvedMissingMaterial(item);
	const missingMaterial = profile.missingMaterial.filter(
		(material) =>
			!resolvedMissingMaterial.includes(material) &&
			material !== item.gapType &&
			material !== item.reason,
	);
	const autoRunnableGapTypes = profile.processingPolicy.autoRunnableGapTypes.filter(
		(gapType) => gapType !== item.gapType,
	);
	const manualGapReasons = profile.processingPolicy.manualGapReasons.filter(
		(reason) => reason !== item.gapType && reason !== item.reason,
	);
	const isNowComplete = missingMaterial.length === 0;
	const claimPolicy = isNowComplete ? ClaimPolicy.FullSynthesis : profile.claimPolicy;
	const canUseForSynthesis =
		isNowComplete ||
		claimPolicy === ClaimPolicy.FullSynthesis ||
		claimPolicy === ClaimPolicy.LimitedSynthesis;
	const allowedForCreator = canUseForSynthesis && !profile.privateSensitive;

	return {
		completeness: isNowComplete ? Completeness.Complete : profile.completeness,
		trust: isNowComplete
			? profile.highIntentSignal
				? Trust.HighIntent
				: Trust.Standard
			: profile.trust,
		claimPolicy,
		missingMaterial,
		processingPolicy: {
			canUseForSynthesis,
			canUseForCreator: allowedForCreator,
			canUseForPublishing: allowedForCreator,
			autoRunnableGapTypes,
			manualGapReasons,
		},
	};
}

export function getDefaultGapQueueAutomationSettings(): readonly GapQueueAutomationSetting[] {
	const safeGapTypes = [...SAFE_REPROCESSING_GAP_TYPES];
	const manualOnlyGapTypes = [...MANUAL_ONLY_GAP_TYPES];

	return [
		setting(Origin.Reader, {
			allowedGapTypes: [
				"fetch_reader_html",
				"rerun_enrichment",
				"rerun_embeddings",
				"rerun_graph_extraction",
				"rerun_topic_synthesis",
			],
			manualOnlyGapTypes,
		}),
		setting(Origin.Upload, {
			allowedGapTypes: [
				"reprocess_uploaded_file",
				"parse_owned_document",
				"transcribe_uploaded_media",
				"rerun_enrichment",
				"rerun_embeddings",
				"rerun_graph_extraction",
				"rerun_topic_synthesis",
			],
			manualOnlyGapTypes,
		}),
		setting(Origin.Url, {
			allowedGapTypes: [
				"fetch_public_transcript",
				"rerun_enrichment",
				"rerun_embeddings",
				"rerun_graph_extraction",
				"rerun_topic_synthesis",
			],
			manualOnlyGapTypes,
		}),
		setting(Origin.Podcast, {
			allowedGapTypes: [
				"fetch_public_transcript",
				"transcribe_uploaded_media",
				"rerun_enrichment",
				"rerun_embeddings",
				"rerun_graph_extraction",
				"rerun_topic_synthesis",
			],
			manualOnlyGapTypes,
		}),
		setting(Origin.Video, {
			allowedGapTypes: [
				"fetch_public_transcript",
				"transcribe_uploaded_media",
				"rerun_enrichment",
				"rerun_embeddings",
				"rerun_graph_extraction",
				"rerun_topic_synthesis",
			],
			manualOnlyGapTypes,
		}),
		setting(Origin.Readwise, {
			autoRunEnabled: false,
			allowedGapTypes: [],
			manualOnlyGapTypes: [...manualOnlyGapTypes, ...safeGapTypes],
		}),
		setting(Origin.BookHighlights, {
			autoRunEnabled: false,
			allowedGapTypes: [],
			manualOnlyGapTypes: [...manualOnlyGapTypes, ...safeGapTypes],
		}),
		setting(Origin.ChatGptToReadwise, {
			autoRunEnabled: false,
			allowedGapTypes: [],
			manualOnlyGapTypes: [...manualOnlyGapTypes, ...safeGapTypes],
		}),
		setting(Origin.FutureConnector, {
			autoRunEnabled: false,
			allowedGapTypes: [],
			manualOnlyGapTypes: [...manualOnlyGapTypes, ...safeGapTypes],
		}),
		setting(Origin.Unknown, {
			autoRunEnabled: false,
			allowedGapTypes: [],
			manualOnlyGapTypes: [...manualOnlyGapTypes, ...safeGapTypes],
		}),
	];
}

export function evaluateGapQueueAutomationEligibility(
	item: GapQueueItem,
	profile: GapQueueSourceProfile,
	settings: readonly GapQueueAutomationSetting[],
): GapQueueAutomationEligibility {
	const sourceOrigin = profile.origin;
	const attempts = Math.max(0, item.runAttempts);
	const settingForOrigin = settings.find((candidate) => candidate.sourceOrigin === sourceOrigin);

	if (item.status !== Status.Open) {
		return ineligible(item, sourceOrigin, 0, `Gap Queue item is ${item.status}, not open.`);
	}

	if (item.lastRunStatus === RunStatus.Running) {
		return ineligible(
			item,
			sourceOrigin,
			0,
			"Gap Queue item already has an automation run in progress.",
		);
	}

	if (item.lastRunStatus === RunStatus.TerminalFailed) {
		return ineligible(
			item,
			sourceOrigin,
			0,
			"Previous terminal automation failure requires manual review.",
		);
	}

	if (item.automationSafety !== AutomationSafety.AutoRunnable) {
		return ineligible(
			item,
			sourceOrigin,
			0,
			`Automation safety is ${item.automationSafety}, so owner action is required.`,
		);
	}

	if (!metadataAllowsAutomation(item.automationMetadata)) {
		return ineligible(item, sourceOrigin, 0, "Automation metadata marks this item manual-only.");
	}

	if (profile.privateSensitive) {
		return ineligible(
			item,
			sourceOrigin,
			0,
			"Private or sensitive sources are manual-only by default.",
		);
	}

	if (settingForOrigin === undefined) {
		return ineligible(
			item,
			sourceOrigin,
			0,
			`No automation setting exists for ${sourceOrigin} sources.`,
		);
	}

	const attemptsRemaining = Math.max(0, settingForOrigin.maxAttempts - attempts);

	if (!settingForOrigin.autoRunEnabled) {
		return ineligible(
			item,
			sourceOrigin,
			attemptsRemaining,
			`Automation is disabled for ${sourceOrigin} sources.`,
		);
	}

	if (settingForOrigin.maxAttempts < 1) {
		return ineligible(item, sourceOrigin, 0, "Automation max attempts must be at least 1.");
	}

	if (attempts >= settingForOrigin.maxAttempts) {
		return ineligible(
			item,
			sourceOrigin,
			0,
			`Automation reached the ${settingForOrigin.maxAttempts} attempt limit.`,
		);
	}

	if (settingForOrigin.manualOnlyGapTypes.includes(item.gapType)) {
		return ineligible(
			item,
			sourceOrigin,
			attemptsRemaining,
			`${item.gapType} is configured manual-only.`,
		);
	}

	if (!settingForOrigin.allowedGapTypes.includes(item.gapType)) {
		return ineligible(
			item,
			sourceOrigin,
			attemptsRemaining,
			`${item.gapType} is not allowed for ${sourceOrigin} automation.`,
		);
	}

	if (
		!SAFE_REPROCESSING_GAP_TYPES.includes(
			item.gapType as (typeof SAFE_REPROCESSING_GAP_TYPES)[number],
		)
	) {
		return ineligible(
			item,
			sourceOrigin,
			attemptsRemaining,
			`${item.gapType} is outside the safe automation policy.`,
		);
	}

	return {
		canRun: true,
		sourceOrigin,
		gapType: item.gapType,
		reason: `${item.gapType} can run automatically for ${sourceOrigin} sources.`,
		attemptsRemaining,
	};
}

function addDraft(
	drafts: Map<string, GapQueueItemDraft>,
	input: Omit<GapQueueItemDraft, "priority">,
): void {
	const draft: GapQueueItemDraft = {
		...input,
		priority: calculatePriority(input.priorityFactors),
	};
	const key = `${draft.gapType}\u0000${draft.reason}`;
	drafts.set(key, draft);
}

function setting(
	sourceOrigin: SourceProfileOrigin,
	overrides: Partial<Omit<GapQueueAutomationSetting, "sourceOrigin">> = {},
): GapQueueAutomationSetting {
	return {
		sourceOrigin,
		autoRunEnabled: overrides.autoRunEnabled ?? true,
		allowedGapTypes: overrides.allowedGapTypes ?? SAFE_REPROCESSING_GAP_TYPES,
		manualOnlyGapTypes: overrides.manualOnlyGapTypes ?? MANUAL_ONLY_GAP_TYPES,
		maxAttempts: overrides.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
	};
}

function ineligible(
	item: Pick<GapQueueItem, "gapType">,
	sourceOrigin: SourceProfileOrigin,
	attemptsRemaining: number,
	reason: string,
): GapQueueAutomationEligibility {
	return {
		canRun: false,
		sourceOrigin,
		gapType: item.gapType,
		reason,
		attemptsRemaining,
	};
}

function metadataAllowsAutomation(
	metadata: GapQueueAutomationMetadata | Record<string, unknown>,
): boolean {
	return metadata["canRunAutomatically"] === true;
}

function calculatePriorityFactors(
	profile: GapQueueSourceProfile,
	automationSafety: GapQueueAutomationSafety,
	context: GapQueuePriorityContext,
): GapQueuePriorityFactors {
	return {
		sourceValue: scoreSourceValue(profile),
		topicDensity: scoreBoundedFactor(context.topicDensity, estimateTopicDensity(profile)),
		freshness: scoreFreshness(profile.updatedAt ?? profile.createdAt, context.now ?? DEFAULT_NOW),
		contentRelevance: scoreBoundedFactor(
			context.contentRelevance,
			estimateContentRelevance(profile),
		),
		automationSafety: scoreAutomationSafety(automationSafety, context.recentInterest),
	};
}

function calculatePriority(factors: GapQueuePriorityFactors): number {
	return Math.min(
		100,
		Math.max(
			0,
			Math.round(
				factors.sourceValue +
					factors.topicDensity +
					factors.freshness +
					factors.contentRelevance +
					factors.automationSafety,
			),
		),
	);
}

function scoreSourceValue(profile: GapQueueSourceProfile): number {
	if (profile.highIntentSignal || profile.trust === Trust.HighIntent) return 32;
	if (profile.origin === Origin.Reader || profile.origin === Origin.Upload) return 24;
	if (profile.origin === Origin.Video || profile.origin === Origin.Podcast) return 20;
	if (profile.trust === Trust.Limited) return 14;
	return 8;
}

function estimateTopicDensity(profile: GapQueueSourceProfile): number {
	const materialScore = Math.min(profile.availableMaterial.length / 5, 1);
	if (profile.highIntentSignal) return Math.max(0.8, materialScore);
	if (profile.processingPolicy.canUseForSynthesis) return Math.max(0.55, materialScore);
	return Math.max(0.25, materialScore);
}

function estimateContentRelevance(profile: GapQueueSourceProfile): number {
	if (profile.highIntentSignal) return 0.9;
	if (profile.processingPolicy.canUseForSynthesis) return 0.7;
	if (profile.completeness === Completeness.MetadataOnly) return 0.45;
	return 0.25;
}

function scoreBoundedFactor(value: number | undefined, fallback: number): number {
	const bounded = Math.min(1, Math.max(0, value ?? fallback));
	return Math.round(bounded * 18);
}

function scoreFreshness(date: Date | undefined, now: Date): number {
	if (date === undefined) return 4;
	const ageMs = Math.max(0, now.getTime() - date.getTime());
	const ageDays = ageMs / 86_400_000;
	if (ageDays <= 7) return 14;
	if (ageDays <= 30) return 10;
	if (ageDays <= 90) return 6;
	return 3;
}

function scoreAutomationSafety(
	automationSafety: GapQueueAutomationSafety,
	recentInterest?: number,
): number {
	const interestBoost = Math.round(Math.min(1, Math.max(0, recentInterest ?? 0)) * 4);
	if (automationSafety === AutomationSafety.AutoRunnable) return 14 + interestBoost;
	if (automationSafety === AutomationSafety.ManualRequired) return 7 + interestBoost;
	return interestBoost;
}

function findResolvedMissingMaterial(
	gapType: string,
	missingMaterial: readonly string[],
): readonly string[] {
	if (gapType === "copyrighted_full_book_text") {
		return missingMaterial.filter(
			(material) => material === "copyrighted_full_book_text" || material === "full_source_text",
		);
	}
	if (missingMaterial.includes(gapType)) return [gapType];
	if (gapType === "private_or_sensitive_source") return [];
	return [];
}

function findAutoResolvedMissingMaterial(
	gapType: string,
	missingMaterial: readonly string[],
): readonly string[] {
	if (gapType === "fetch_reader_html") {
		return missingMaterial.filter(
			(material) => material === "source_content" || material === "full_source_text",
		);
	}
	if (gapType === "fetch_public_transcript" || gapType === "transcribe_uploaded_media") {
		return missingMaterial.filter(
			(material) =>
				material === "source_content" ||
				material === "full_podcast_context" ||
				material === "non_transcript_source_context",
		);
	}
	if (gapType === "reprocess_uploaded_file" || gapType === "parse_owned_document") {
		return missingMaterial.filter(
			(material) => material === "source_content" || material === "full_source_text",
		);
	}
	return [];
}

function getResolvedMissingMaterial(
	item: Pick<GapQueueItemDraft, "gapType" | "reason" | "automationMetadata">,
): readonly string[] {
	const metadata = item.automationMetadata as unknown as Record<string, unknown>;
	const resolvesMissingMaterial = metadata["resolvesMissingMaterial"];
	if (Array.isArray(resolvesMissingMaterial)) {
		return resolvesMissingMaterial.filter((value): value is string => typeof value === "string");
	}
	const missingMaterial = metadata["missingMaterial"];
	if (typeof missingMaterial === "string") return [missingMaterial];
	return findResolvedMissingMaterial(item.gapType, [item.gapType, item.reason]);
}

function eventTypeForStatus(
	fromStatus: GapQueueStatus,
	toStatus: GapQueueStatus,
): GapQueueEventType {
	if (toStatus === Status.Resolved) return EventType.Resolved;
	if (toStatus === Status.Dismissed) return EventType.Dismissed;
	if (toStatus === Status.Deferred) return EventType.Deferred;
	if (toStatus === Status.Open && fromStatus !== Status.Open) return EventType.Reopened;
	return EventType.StatusChanged;
}

function formatManualReason(reason: string): string {
	switch (reason) {
		case "copyrighted_full_book_text":
			return "Copyrighted full-book text requires owner action.";
		case "private_or_sensitive_source":
			return "Private or sensitive source requires owner review.";
		default:
			return `Manual review required: ${humanizeGapToken(reason)}`;
	}
}

function formatAutoRunnableReason(
	gapType: string,
	resolvesMissingMaterial: readonly string[],
): string {
	const material =
		resolvesMissingMaterial.length > 0
			? ` for ${resolvesMissingMaterial.map(humanizeGapToken).join(", ")}`
			: "";
	return `${humanizeGapToken(gapType)} can run automatically${material}.`;
}

function humanizeGapToken(value: string): string {
	return value.replace(/_/g, " ");
}
