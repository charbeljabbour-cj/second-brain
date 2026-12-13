/**
 * Source Profile Entity
 *
 * Source Profiles describe source completeness, origin, trust, and processing
 * policy. They are first-class synthesis policy, not passive document metadata.
 */

import type {
	DocCategory,
	Modality,
	SourceProfileClaimPolicy,
	SourceProfileCompleteness,
	SourceProfileOrigin,
	SourceProfileTrust,
} from "../enums/index.ts";
import {
	SourceProfileClaimPolicy as ClaimPolicy,
	SourceProfileCompleteness as Completeness,
	SourceProfileOrigin as Origin,
	SourceProfileTrust as Trust,
} from "../enums/index.ts";
import { getBookSourceAttachment } from "./book-source.ts";

export type SourceProfileId = string & { readonly __brand: "SourceProfileId" };

export function sourceProfileId(id: string): SourceProfileId {
	return id as SourceProfileId;
}

export interface SourceProcessingPolicy {
	readonly canUseForSynthesis: boolean;
	readonly canUseForCreator: boolean;
	readonly canUseForPublishing: boolean;
	readonly autoRunnableGapTypes: readonly string[];
	readonly manualGapReasons: readonly string[];
}

export interface SourceProfile {
	readonly id: SourceProfileId | undefined;
	readonly documentId: string;
	readonly origin: SourceProfileOrigin;
	readonly completeness: SourceProfileCompleteness;
	readonly trust: SourceProfileTrust;
	readonly claimPolicy: SourceProfileClaimPolicy;
	readonly availableMaterial: readonly string[];
	readonly missingMaterial: readonly string[];
	readonly highIntentSignal: boolean;
	readonly privateSensitive: boolean;
	readonly processingPolicy: SourceProcessingPolicy;
}

export interface SourceProfileClassificationInput {
	readonly documentId: string;
	readonly title: string;
	readonly category: DocCategory;
	readonly modality: Modality;
	readonly source?: string | null;
	readonly url?: string | null;
	readonly tags?: Record<string, string> | readonly string[] | null;
	readonly content?: string | null;
	readonly htmlContent?: string | null;
	readonly summary?: string | null;
	readonly modalityMetadata?: Record<string, unknown> | null;
	readonly originHint?: SourceProfileOrigin;
}

export function classifySourceProfile(input: SourceProfileClassificationInput): SourceProfile {
	const origin = input.originHint ?? inferOrigin(input);
	const highIntentSignal = isHighIntent(input, origin);
	const privateSensitive = isPrivateSensitive(input);
	const completeness = inferCompleteness(input, origin);
	const trust = inferTrust(completeness, highIntentSignal);
	const claimPolicy = inferClaimPolicy(completeness);
	const availableMaterial = inferAvailableMaterial(input, highIntentSignal);
	const missingMaterial = inferMissingMaterial(completeness, origin, input);
	const processingPolicy = buildProcessingPolicy({
		claimPolicy,
		completeness,
		origin,
		modality: input.modality,
		privateSensitive,
		hasContent: hasText(input.content) || hasText(input.htmlContent),
	});

	return {
		id: undefined,
		documentId: input.documentId,
		origin,
		completeness,
		trust,
		claimPolicy,
		availableMaterial,
		missingMaterial,
		highIntentSignal,
		privateSensitive,
		processingPolicy,
	};
}

function inferOrigin(input: SourceProfileClassificationInput): SourceProfileOrigin {
	const haystack = searchableText(input);

	if (
		haystack.includes("chatgpt") ||
		haystack.includes("chat gpt") ||
		haystack.includes("openai")
	) {
		return Origin.ChatGptToReadwise;
	}

	if (input.modality === "audio" || haystack.includes("podcast") || haystack.includes("snipd")) {
		return Origin.Podcast;
	}

	if (input.documentId.startsWith("readwise_book_")) {
		return Origin.BookHighlights;
	}

	if (input.category === "highlight") {
		return input.source?.toLowerCase() === "readwise" ? Origin.Readwise : Origin.Readwise;
	}

	if (input.modality === "video" || input.category === "video") {
		return Origin.Video;
	}

	if (haystack.includes("/uploads/") || input.source?.toLowerCase() === "upload") {
		return Origin.Upload;
	}

	if (input.url !== null && input.url !== undefined && input.url.length > 0) {
		if (input.source === "web" || input.source === "api") {
			return Origin.Url;
		}
		return Origin.Reader;
	}

	return Origin.Unknown;
}

function inferCompleteness(
	input: SourceProfileClassificationInput,
	origin: SourceProfileOrigin,
): SourceProfileCompleteness {
	const contentAvailable = hasText(input.content) || hasText(input.htmlContent);
	const summaryAvailable = hasText(input.summary);

	if (!contentAvailable && !summaryAvailable) {
		return hasText(input.url) ? Completeness.MetadataOnly : Completeness.MissingSource;
	}

	if (
		origin === Origin.BookHighlights &&
		getBookSourceAttachment(input.modalityMetadata)?.status === "completed"
	) {
		return Completeness.Complete;
	}

	if (
		origin === Origin.BookHighlights ||
		origin === Origin.Readwise ||
		origin === Origin.ChatGptToReadwise
	) {
		return Completeness.Partial;
	}

	if (input.modality === "audio" || input.modality === "video" || origin === Origin.Podcast) {
		return Completeness.TranscriptOnly;
	}

	if (contentAvailable) {
		return Completeness.Complete;
	}

	if (summaryAvailable) {
		return Completeness.Partial;
	}

	return Completeness.Unknown;
}

function inferTrust(
	completeness: SourceProfileCompleteness,
	highIntentSignal: boolean,
): SourceProfileTrust {
	if (highIntentSignal) return Trust.HighIntent;
	if (completeness === Completeness.Complete) return Trust.Standard;
	if (completeness === Completeness.Partial || completeness === Completeness.TranscriptOnly) {
		return Trust.Limited;
	}
	return Trust.Unknown;
}

function inferClaimPolicy(completeness: SourceProfileCompleteness): SourceProfileClaimPolicy {
	switch (completeness) {
		case Completeness.Complete:
			return ClaimPolicy.FullSynthesis;
		case Completeness.Partial:
		case Completeness.TranscriptOnly:
			return ClaimPolicy.LimitedSynthesis;
		case Completeness.MetadataOnly:
			return ClaimPolicy.MetadataOnly;
		case Completeness.MissingSource:
			return ClaimPolicy.NoClaims;
		case Completeness.Unknown:
			return ClaimPolicy.Unknown;
	}
}

function inferAvailableMaterial(
	input: SourceProfileClassificationInput,
	highIntentSignal: boolean,
): readonly string[] {
	const material = new Set<string>();
	material.add("metadata");

	if (hasText(input.content)) material.add("text_content");
	if (hasText(input.htmlContent)) material.add("html_content");
	if (hasText(input.summary)) material.add("summary");
	if (input.modalityMetadata !== null && input.modalityMetadata !== undefined) {
		material.add("modality_metadata");
	}
	if (input.modality === "audio" || input.modality === "video") {
		material.add("transcript");
	}
	if (highIntentSignal) material.add("curated_highlights");
	if (getBookSourceAttachment(input.modalityMetadata)?.status === "completed") {
		material.add("full_source_text");
	}

	return [...material].sort();
}

function inferMissingMaterial(
	completeness: SourceProfileCompleteness,
	origin: SourceProfileOrigin,
	input: SourceProfileClassificationInput,
): readonly string[] {
	const missing = new Set<string>();

	if (completeness === Completeness.Complete) return [];
	if (completeness === Completeness.Partial) missing.add("full_source_text");
	if (completeness === Completeness.TranscriptOnly) missing.add("non_transcript_source_context");
	if (completeness === Completeness.MetadataOnly) missing.add("source_content");
	if (completeness === Completeness.MissingSource) {
		missing.add("source_content");
		if (!hasText(input.url)) missing.add("source_url");
	}
	if (origin === Origin.BookHighlights) missing.add("copyrighted_full_book_text");
	if (origin === Origin.Podcast) missing.add("full_podcast_context");

	return [...missing].sort();
}

function buildProcessingPolicy(input: {
	readonly claimPolicy: SourceProfileClaimPolicy;
	readonly completeness: SourceProfileCompleteness;
	readonly origin: SourceProfileOrigin;
	readonly modality: Modality;
	readonly privateSensitive: boolean;
	readonly hasContent: boolean;
}): SourceProcessingPolicy {
	const canUseForSynthesis =
		input.claimPolicy === ClaimPolicy.FullSynthesis ||
		input.claimPolicy === ClaimPolicy.LimitedSynthesis;
	const allowedForCreator = canUseForSynthesis && !input.privateSensitive;
	const autoRunnableGapTypes = new Set<string>();
	const manualGapReasons = new Set<string>();

	if (input.origin === Origin.Reader && !input.hasContent) {
		autoRunnableGapTypes.add("fetch_reader_html");
	}
	if (input.origin === Origin.Video) autoRunnableGapTypes.add("fetch_public_transcript");
	if (input.origin === Origin.Upload) autoRunnableGapTypes.add("reprocess_uploaded_file");
	if (input.modality === "document") autoRunnableGapTypes.add("parse_owned_document");
	if (input.modality === "audio" || input.modality === "video") {
		autoRunnableGapTypes.add("transcribe_uploaded_media");
	}
	if (input.hasContent) {
		autoRunnableGapTypes.add("rerun_enrichment");
		autoRunnableGapTypes.add("rerun_embeddings");
		autoRunnableGapTypes.add("rerun_graph_extraction");
		autoRunnableGapTypes.add("rerun_topic_synthesis");
	}

	if (input.origin === Origin.BookHighlights) manualGapReasons.add("copyrighted_full_book_text");
	if (input.privateSensitive) manualGapReasons.add("private_or_sensitive_source");

	return {
		canUseForSynthesis,
		canUseForCreator: allowedForCreator,
		canUseForPublishing: allowedForCreator,
		autoRunnableGapTypes: [...autoRunnableGapTypes].sort(),
		manualGapReasons: [...manualGapReasons].sort(),
	};
}

function isHighIntent(
	input: SourceProfileClassificationInput,
	origin: SourceProfileOrigin,
): boolean {
	return (
		input.category === "highlight" ||
		origin === Origin.Readwise ||
		origin === Origin.BookHighlights ||
		origin === Origin.ChatGptToReadwise
	);
}

function isPrivateSensitive(input: SourceProfileClassificationInput): boolean {
	const tags = normalizeTags(input.tags);
	const haystack = searchableText(input);
	return (
		tags.some((tag) => ["private", "sensitive", "confidential", "internal"].includes(tag)) ||
		haystack.includes("private") ||
		haystack.includes("sensitive") ||
		haystack.includes("confidential")
	);
}

function searchableText(input: SourceProfileClassificationInput): string {
	return [input.documentId, input.title, input.source, input.url, ...normalizeTags(input.tags)]
		.filter((value): value is string => typeof value === "string")
		.join(" ")
		.toLowerCase();
}

function normalizeTags(tags: SourceProfileClassificationInput["tags"]): string[] {
	if (tags === null || tags === undefined) return [];
	if (Array.isArray(tags)) return tags.map((tag) => tag.toLowerCase());
	return Object.entries(tags)
		.flat()
		.map((tag) => tag.toLowerCase());
}

function hasText(value: string | null | undefined): boolean {
	return typeof value === "string" && value.trim().length > 0;
}
