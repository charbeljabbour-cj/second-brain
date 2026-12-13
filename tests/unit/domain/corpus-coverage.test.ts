import { describe, expect, test } from "bun:test";
import {
	type SourceProfile,
	SourceProfileCompleteness,
	SourceProfileOrigin,
	SourceProfileTrust,
	summarizeCorpusCoverage,
	summarizeCorpusCoverageCounts,
} from "@my-second-brain/domain";

const baseProfile = {
	id: undefined,
	documentId: "source-1",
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
} satisfies SourceProfile;

function profile(overrides: Partial<SourceProfile>): SourceProfile {
	return { ...baseProfile, ...overrides };
}

describe("Corpus Coverage summary", () => {
	test("separates complete, partial-useful, and thin source coverage", () => {
		const summary = summarizeCorpusCoverage([
			profile({
				documentId: "complete",
				completeness: "complete",
				origin: "reader",
				trust: "standard",
			}),
			profile({
				documentId: "partial",
				completeness: "partial",
				origin: "book_highlights",
				trust: "high_intent",
				highIntentSignal: true,
				processingPolicy: {
					...baseProfile.processingPolicy,
					canUseForCreator: false,
					canUseForPublishing: false,
				},
			}),
			profile({
				documentId: "transcript",
				completeness: "transcript_only",
				origin: "podcast",
				trust: "limited",
			}),
			profile({
				documentId: "metadata",
				completeness: "metadata_only",
				origin: "url",
				trust: "unknown",
				claimPolicy: "metadata_only",
				processingPolicy: {
					...baseProfile.processingPolicy,
					canUseForSynthesis: false,
					canUseForCreator: false,
					canUseForPublishing: false,
				},
			}),
			profile({
				documentId: "missing",
				completeness: "missing_source",
				origin: "unknown",
				trust: "unknown",
				claimPolicy: "no_claims",
				processingPolicy: {
					...baseProfile.processingPolicy,
					canUseForSynthesis: false,
					canUseForCreator: false,
					canUseForPublishing: false,
				},
			}),
		]);

		expect(summary.totalSources).toBe(5);
		expect(summary.completeSources).toBe(1);
		expect(summary.partialUsefulSources).toBe(2);
		expect(summary.thinSources).toBe(2);
		expect(summary.missingOrUnknownSources).toBe(1);
		expect(summary.synthesisAllowedSources).toBe(3);
		expect(summary.byCompleteness.complete.percentage).toBe(20);
		expect(summary.byOrigin.book_highlights.count).toBe(1);
		expect(summary.byTrust.high_intent.count).toBe(1);
		expect(summary.health).toBe("mixed");
	});

	test("builds the same summary shape from aggregated repository counts", () => {
		const summary = summarizeCorpusCoverageCounts({
			totalSources: 4,
			byCompleteness: {
				[SourceProfileCompleteness.Complete]: 3,
				[SourceProfileCompleteness.MissingSource]: 1,
			},
			byOrigin: {
				[SourceProfileOrigin.Reader]: 2,
				[SourceProfileOrigin.Upload]: 1,
				[SourceProfileOrigin.Unknown]: 1,
			},
			byTrust: {
				[SourceProfileTrust.Standard]: 3,
				[SourceProfileTrust.Unknown]: 1,
			},
			synthesisAllowedSources: 3,
		});

		expect(summary.health).toBe("strong");
		expect(summary.byCompleteness.partial.count).toBe(0);
		expect(summary.byOrigin.reader.percentage).toBe(50);
		expect(summary.byTrust.standard.count).toBe(3);
	});

	test("handles an empty corpus without dividing by zero", () => {
		const summary = summarizeCorpusCoverage([]);

		expect(summary.totalSources).toBe(0);
		expect(summary.health).toBe("empty");
		expect(summary.byCompleteness.complete.percentage).toBe(0);
	});
});
