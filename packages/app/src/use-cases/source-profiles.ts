/**
 * Source Profile use-case helpers.
 *
 * Converts document records into the first-class Source Profile processing
 * policy used by synthesis and downstream Creator/Publishing features.
 */

import { SAFE_REPROCESSING_GAP_TYPES, classifySourceProfile } from "@my-second-brain/domain";
import { isErr } from "@my-second-brain/shared";
import type { ILLMClient } from "../ports/llm.ts";
import type {
	Document,
	IAiModelSettingsRepository,
	IDecisionRecordRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	NewSourceProfile,
	RepositoryResult,
	SourceProfile,
	SourceProfileClaimPolicy,
	SourceProfileOrigin,
} from "../ports/repositories.ts";
import { runDecision } from "./decision-service.ts";
import { syncGapQueueForSourceProfile } from "./gap-queue.ts";

const MIN_SUBSTANTIVE_SOURCE_CHARACTERS = 200;

export interface SourceProfileBuildOptions {
	readonly originHint?: SourceProfileOrigin;
	readonly llmClient?: ILLMClient;
	readonly decisionRecordRepo?: IDecisionRecordRepository;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
	readonly runId?: string;
	readonly correlationId?: string;
}

export function buildSourceProfileForDocument(
	document: Document,
	options: SourceProfileBuildOptions = {},
): NewSourceProfile {
	const profile = classifySourceProfile({
		documentId: document.id,
		title: document.title,
		category: document.category,
		modality: document.modality,
		source: document.source,
		url: document.url,
		tags: document.tags,
		content: document.content,
		htmlContent: document.htmlContent,
		summary: document.summary,
		modalityMetadata: document.modalityMetadata,
		...(options.originHint !== undefined && { originHint: options.originHint }),
	});

	return {
		documentId: profile.documentId,
		origin: profile.origin,
		completeness: profile.completeness,
		trust: profile.trust,
		claimPolicy: profile.claimPolicy,
		availableMaterial: profile.availableMaterial,
		missingMaterial: profile.missingMaterial,
		highIntentSignal: profile.highIntentSignal,
		privateSensitive: profile.privateSensitive,
		processingPolicy: profile.processingPolicy,
	};
}

export async function upsertSourceProfileForDocument(
	document: Document,
	sourceProfileRepo: ISourceProfileRepository,
	options: SourceProfileBuildOptions = {},
): RepositoryResult<SourceProfile> {
	const profile = await buildSourceProfileForDocumentWithDecision(document, options);
	return sourceProfileRepo.upsertForDocument(profile);
}

export async function upsertSourceProfileIfAvailable(
	document: Document,
	sourceProfileRepo: ISourceProfileRepository | undefined,
	options: SourceProfileBuildOptions = {},
	gapQueueRepo?: IGapQueueRepository,
): Promise<
	{ readonly ok: true } | { readonly ok: false; readonly message: string; readonly cause: unknown }
> {
	if (sourceProfileRepo === undefined) return { ok: true };

	const result = await upsertSourceProfileForDocument(document, sourceProfileRepo, options);
	if (isErr(result)) {
		return {
			ok: false,
			message: result.error.message,
			cause: result.error,
		};
	}

	if (gapQueueRepo !== undefined) {
		const gapQueueResult = await syncGapQueueForSourceProfile(result.value, { gapQueueRepo });
		if (isErr(gapQueueResult)) {
			return {
				ok: false,
				message: gapQueueResult.error.message,
				cause: gapQueueResult.error,
			};
		}
	}

	return { ok: true };
}

async function buildSourceProfileForDocumentWithDecision(
	document: Document,
	options: SourceProfileBuildOptions,
): Promise<NewSourceProfile> {
	const fallback = buildSourceProfileForDocument(document, options);
	if (!hasDecisionDeps(options)) return fallback;

	const decision = await runDecision(
		{
			decisionType: "source_profile_classification",
			documentId: document.id,
			...(options.runId !== undefined && { runId: options.runId }),
			...(options.correlationId !== undefined && { correlationId: options.correlationId }),
			input: {
				title: document.title,
				url: document.url,
				category: document.category,
				modality: document.modality,
				originHint: options.originHint ?? null,
				contentAvailable: hasText(document.content),
				htmlAvailable: hasText(document.htmlContent),
				contentCharacters: sourceCharacterCount(document.content),
				htmlTextCharacters: htmlTextCharacterCount(document.htmlContent),
				wordCount: document.wordCount,
				transcriptAvailable:
					(document.modality === "audio" || document.modality === "video") &&
					hasText(document.content),
				summaryAvailable: hasText(document.summary),
				tags: normalizeTags(document.tags),
				missingMaterial: fallback.missingMaterial,
			},
		},
		{
			llmClient: options.llmClient,
			decisionRecordRepo: options.decisionRecordRepo,
			...(options.aiModelSettingsRepo !== undefined && {
				aiModelSettingsRepo: options.aiModelSettingsRepo,
			}),
		},
	);
	if (isErr(decision)) return fallback;
	if (decision.value.output.confidence < 0.55) return fallback;
	if (!isSourceProfileDecisionConsistent(document, fallback, decision.value.output)) {
		return fallback;
	}

	return applySourceProfileClassificationDecision(fallback, decision.value.output);
}

function isSourceProfileDecisionConsistent(
	document: Document,
	fallback: NewSourceProfile,
	decision: {
		readonly completeness: NewSourceProfile["completeness"];
		readonly claimPolicy: SourceProfileClaimPolicy;
		readonly shouldProceedToSynthesis: boolean;
	},
): boolean {
	const hasSubstantiveSource =
		sourceCharacterCount(document.content) >= MIN_SUBSTANTIVE_SOURCE_CHARACTERS ||
		htmlTextCharacterCount(document.htmlContent) >= MIN_SUBSTANTIVE_SOURCE_CHARACTERS;

	if (hasSubstantiveSource) {
		return (
			decision.shouldProceedToSynthesis &&
			isSynthesisClaimPolicy(decision.claimPolicy) &&
			decision.completeness !== "metadata_only" &&
			decision.completeness !== "missing_source"
		);
	}

	if (fallback.completeness === "metadata_only" || fallback.completeness === "missing_source") {
		return decision.completeness !== "complete" && decision.claimPolicy !== "full_synthesis";
	}

	return true;
}

function hasDecisionDeps(
	options: SourceProfileBuildOptions,
): options is SourceProfileBuildOptions & {
	readonly llmClient: ILLMClient;
	readonly decisionRecordRepo: IDecisionRecordRepository;
} {
	return options.llmClient !== undefined && options.decisionRecordRepo !== undefined;
}

function applySourceProfileClassificationDecision(
	fallback: NewSourceProfile,
	decision: {
		readonly origin: NewSourceProfile["origin"];
		readonly completeness: NewSourceProfile["completeness"];
		readonly trust: NewSourceProfile["trust"];
		readonly claimPolicy: SourceProfileClaimPolicy;
		readonly shouldProceedToSynthesis: boolean;
		readonly missingMaterial: readonly string[];
		readonly recoveryGapTypes: readonly string[];
	},
): NewSourceProfile {
	const canUseForSynthesis =
		decision.shouldProceedToSynthesis && isSynthesisClaimPolicy(decision.claimPolicy);
	const allowedForCreator = canUseForSynthesis && !fallback.privateSensitive;
	return {
		...fallback,
		origin: fallback.origin === "unknown" ? decision.origin : fallback.origin,
		completeness: decision.completeness,
		trust: decision.trust,
		claimPolicy: decision.claimPolicy,
		missingMaterial:
			decision.missingMaterial.length > 0
				? uniqueSorted(decision.missingMaterial)
				: fallback.missingMaterial,
		processingPolicy: {
			...fallback.processingPolicy,
			canUseForSynthesis,
			canUseForCreator: allowedForCreator,
			canUseForPublishing: allowedForCreator,
			autoRunnableGapTypes: uniqueSorted([
				...fallback.processingPolicy.autoRunnableGapTypes,
				...decision.recoveryGapTypes.filter(isSafeRecoveryGapType),
			]),
			manualGapReasons: fallback.processingPolicy.manualGapReasons.filter(
				(reason) => reason !== "owner_must_decide_if_partial_source_is_enough",
			),
		},
	};
}

function isSynthesisClaimPolicy(policy: SourceProfileClaimPolicy): boolean {
	return policy === "full_synthesis" || policy === "limited_synthesis";
}

function isSafeRecoveryGapType(gapType: string): boolean {
	return SAFE_REPROCESSING_GAP_TYPES.includes(
		gapType as (typeof SAFE_REPROCESSING_GAP_TYPES)[number],
	);
}

function normalizeTags(tags: Document["tags"]): readonly string[] {
	if (tags === null || tags === undefined) return [];
	if (Array.isArray(tags)) return tags.map((tag) => tag.toLowerCase());
	return Object.entries(tags)
		.flat()
		.map((tag) => tag.toLowerCase());
}

function hasText(value: string | null | undefined): boolean {
	return typeof value === "string" && value.trim().length > 0;
}

function sourceCharacterCount(value: string | null | undefined): number {
	return typeof value === "string" ? value.trim().length : 0;
}

function htmlTextCharacterCount(value: string | null | undefined): number {
	if (typeof value !== "string") return 0;
	return value
		.replace(/<script[\s\S]*?<\/script>/gi, " ")
		.replace(/<style[\s\S]*?<\/style>/gi, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim().length;
}

function uniqueSorted(values: readonly string[]): readonly string[] {
	return [...new Set(values.filter((value) => value.trim().length > 0))].sort();
}
