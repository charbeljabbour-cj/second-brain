/**
 * Corpus Coverage Entity
 *
 * Aggregates Source Profiles into a compact source-quality report. Coverage is
 * derived only from Source Profile fields so UI/API consumers do not create
 * parallel source-quality logic.
 */

import {
	SourceProfileCompleteness,
	type SourceProfileCompleteness as SourceProfileCompletenessValue,
	SourceProfileOrigin,
	type SourceProfileOrigin as SourceProfileOriginValue,
	SourceProfileTrust,
	type SourceProfileTrust as SourceProfileTrustValue,
} from "../enums/index.ts";
import type { SourceProfile } from "./source-profile.ts";

export const CORPUS_COVERAGE_COMPLETENESS_VALUES = [
	SourceProfileCompleteness.Complete,
	SourceProfileCompleteness.Partial,
	SourceProfileCompleteness.TranscriptOnly,
	SourceProfileCompleteness.MetadataOnly,
	SourceProfileCompleteness.MissingSource,
	SourceProfileCompleteness.Unknown,
] as const;

export const CORPUS_COVERAGE_ORIGIN_VALUES = [
	SourceProfileOrigin.Reader,
	SourceProfileOrigin.Readwise,
	SourceProfileOrigin.Upload,
	SourceProfileOrigin.Url,
	SourceProfileOrigin.Podcast,
	SourceProfileOrigin.Video,
	SourceProfileOrigin.BookHighlights,
	SourceProfileOrigin.ChatGptToReadwise,
	SourceProfileOrigin.FutureConnector,
	SourceProfileOrigin.Unknown,
] as const;

export const CORPUS_COVERAGE_TRUST_VALUES = [
	SourceProfileTrust.HighIntent,
	SourceProfileTrust.Standard,
	SourceProfileTrust.Limited,
	SourceProfileTrust.Unknown,
] as const;

export type CorpusCoverageHealth = "empty" | "strong" | "mixed" | "thin";

export interface CorpusCoverageBucket<TValue extends string> {
	readonly value: TValue;
	readonly count: number;
	readonly percentage: number;
}

export interface CorpusCoverageCountsInput {
	readonly totalSources: number;
	readonly byCompleteness: Partial<Record<SourceProfileCompletenessValue, number>>;
	readonly byOrigin: Partial<Record<SourceProfileOriginValue, number>>;
	readonly byTrust: Partial<Record<SourceProfileTrustValue, number>>;
	readonly synthesisAllowedSources?: number;
}

export interface CorpusCoverageSummary {
	readonly totalSources: number;
	readonly completeSources: number;
	readonly partialUsefulSources: number;
	readonly thinSources: number;
	readonly missingOrUnknownSources: number;
	readonly synthesisAllowedSources: number;
	readonly health: CorpusCoverageHealth;
	readonly byCompleteness: Record<
		SourceProfileCompletenessValue,
		CorpusCoverageBucket<SourceProfileCompletenessValue>
	>;
	readonly byOrigin: Record<
		SourceProfileOriginValue,
		CorpusCoverageBucket<SourceProfileOriginValue>
	>;
	readonly byTrust: Record<SourceProfileTrustValue, CorpusCoverageBucket<SourceProfileTrustValue>>;
}

export function summarizeCorpusCoverage(profiles: readonly SourceProfile[]): CorpusCoverageSummary {
	return summarizeCorpusCoverageCounts({
		totalSources: profiles.length,
		byCompleteness: countBy(profiles, (profile) => profile.completeness),
		byOrigin: countBy(profiles, (profile) => profile.origin),
		byTrust: countBy(profiles, (profile) => profile.trust),
		synthesisAllowedSources: profiles.filter(
			(profile) => profile.processingPolicy.canUseForSynthesis,
		).length,
	});
}

export function summarizeCorpusCoverageCounts(
	input: CorpusCoverageCountsInput,
): CorpusCoverageSummary {
	const byCompleteness = buildBucketRecord(
		CORPUS_COVERAGE_COMPLETENESS_VALUES,
		input.byCompleteness,
		input.totalSources,
	);
	const byOrigin = buildBucketRecord(
		CORPUS_COVERAGE_ORIGIN_VALUES,
		input.byOrigin,
		input.totalSources,
	);
	const byTrust = buildBucketRecord(
		CORPUS_COVERAGE_TRUST_VALUES,
		input.byTrust,
		input.totalSources,
	);
	const completeSources = byCompleteness.complete.count;
	const partialUsefulSources = byCompleteness.partial.count + byCompleteness.transcript_only.count;
	const thinSources =
		byCompleteness.metadata_only.count +
		byCompleteness.missing_source.count +
		byCompleteness.unknown.count;
	const missingOrUnknownSources =
		byCompleteness.missing_source.count + byCompleteness.unknown.count;
	const synthesisAllowedSources =
		input.synthesisAllowedSources ?? completeSources + partialUsefulSources;

	return {
		totalSources: input.totalSources,
		completeSources,
		partialUsefulSources,
		thinSources,
		missingOrUnknownSources,
		synthesisAllowedSources,
		health: inferCoverageHealth(input.totalSources, completeSources, thinSources),
		byCompleteness,
		byOrigin,
		byTrust,
	};
}

function countBy<TValue extends string>(
	profiles: readonly SourceProfile[],
	selectValue: (profile: SourceProfile) => TValue,
): Partial<Record<TValue, number>> {
	const counts: Partial<Record<TValue, number>> = {};
	for (const profile of profiles) {
		const value = selectValue(profile);
		counts[value] = (counts[value] ?? 0) + 1;
	}
	return counts;
}

function buildBucketRecord<TValue extends string>(
	values: readonly TValue[],
	counts: Partial<Record<TValue, number>>,
	total: number,
): Record<TValue, CorpusCoverageBucket<TValue>> {
	return Object.fromEntries(
		values.map((value) => {
			const count = counts[value] ?? 0;
			return [value, { value, count, percentage: percentage(count, total) }];
		}),
	) as Record<TValue, CorpusCoverageBucket<TValue>>;
}

function percentage(count: number, total: number): number {
	if (total === 0) return 0;
	return Math.round((count / total) * 1000) / 10;
}

function inferCoverageHealth(
	totalSources: number,
	completeSources: number,
	thinSources: number,
): CorpusCoverageHealth {
	if (totalSources === 0) return "empty";
	const completeRatio = completeSources / totalSources;
	const thinRatio = thinSources / totalSources;
	if (completeRatio >= 0.7) return "strong";
	if (thinRatio >= 0.5) return "thin";
	return "mixed";
}
