import { describe, expect, test } from "bun:test";
import {
	SourceProfileClaimPolicy,
	SourceProfileCompleteness,
	SourceProfileOrigin,
	SourceProfileTrust,
	buildSynthesisSourceCoverage,
	buildTopicPageSourceQualityStatus,
	evaluateClaimExtractionPolicy,
	evaluateClaimTrustStateTransition,
	evaluateTopicPageFreshness,
	findEvidenceTextLocation,
	getAllowedClaimTrustTransitions,
	inferClaimTrustState,
	isMeaningfulTensionCandidate,
	scoreHighValueTopic,
	validateTopicPageKeyPointCitations,
} from "@my-second-brain/domain";
import type { SourceProfile } from "@my-second-brain/domain";

const completeProfile: SourceProfile = {
	id: "source-profile-1",
	documentId: "doc-1",
	origin: SourceProfileOrigin.Reader,
	completeness: SourceProfileCompleteness.Complete,
	trust: SourceProfileTrust.Standard,
	claimPolicy: SourceProfileClaimPolicy.FullSynthesis,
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
};

describe("Synthesis domain policy", () => {
	test("allows complete Source Profiles for supported Claims", () => {
		const decision = evaluateClaimExtractionPolicy(completeProfile);

		expect(decision.canExtract).toBe(true);
		expect(decision.weakenClaims).toBe(false);
		expect(inferClaimTrustState(completeProfile, 0.91, decision.weakenClaims)).toBe("supported");
	});

	test("weakens Claims for limited synthesis sources", () => {
		const profile: SourceProfile = {
			...completeProfile,
			completeness: SourceProfileCompleteness.Partial,
			trust: SourceProfileTrust.Limited,
			claimPolicy: SourceProfileClaimPolicy.LimitedSynthesis,
			missingMaterial: ["full_source_text"],
		};

		const decision = evaluateClaimExtractionPolicy(profile);

		expect(decision.canExtract).toBe(true);
		expect(decision.weakenClaims).toBe(true);
		expect(inferClaimTrustState(profile, 0.95, decision.weakenClaims)).toBe("weak");
	});

	test("refuses metadata-only and private sources", () => {
		const metadataOnly = {
			...completeProfile,
			completeness: SourceProfileCompleteness.MetadataOnly,
			claimPolicy: SourceProfileClaimPolicy.MetadataOnly,
			processingPolicy: {
				...completeProfile.processingPolicy,
				canUseForSynthesis: false,
			},
		};
		const privateProfile = {
			...completeProfile,
			privateSensitive: true,
		};

		expect(evaluateClaimExtractionPolicy(metadataOnly).canExtract).toBe(false);
		expect(evaluateClaimExtractionPolicy(privateProfile).canExtract).toBe(false);
	});

	test("builds source coverage snapshots and exact evidence offsets", () => {
		const location = findEvidenceTextLocation(
			"Knowledge graphs preserve provenance for claims.",
			"preserve provenance",
		);
		const coverage = buildSynthesisSourceCoverage(completeProfile, 2, false);

		expect(location).toEqual({
			kind: "text_offset",
			charStart: 17,
			charEnd: 36,
		});
		expect(coverage.sourceProfileId).toBe("source-profile-1");
		expect(coverage.evidenceCount).toBe(2);
		expect(coverage.weakened).toBe(false);
	});

	test("accepts meaningful Tensions and rejects extraction-error candidates", () => {
		expect(
			isMeaningfulTensionCandidate({
				kind: "tradeoff",
				confidence: 0.8,
				frameA: "Move quickly",
				frameB: "Preserve provenance",
				evidenceCount: 1,
				dataQualityConcern: false,
			}),
		).toBe(true);

		expect(
			isMeaningfulTensionCandidate({
				kind: "contradiction",
				confidence: 0.92,
				frameA: "Transcript fragment A",
				frameB: "Transcript fragment B",
				evidenceCount: 2,
				dataQualityConcern: true,
			}),
		).toBe(false);
		expect(
			isMeaningfulTensionCandidate({
				kind: "disagreement",
				confidence: 0.4,
				frameA: "Weak frame",
				frameB: "Other frame",
				evidenceCount: 1,
				dataQualityConcern: false,
			}),
		).toBe(false);
	});

	test("allows owner review transitions while keeping deprecated Claims immutable", () => {
		expect(getAllowedClaimTrustTransitions("supported")).toContain("reviewed");
		expect(evaluateClaimTrustStateTransition("supported", "reviewed")).toEqual({
			allowed: true,
			reason: "Claim trust-state transition is allowed.",
		});
		expect(evaluateClaimTrustStateTransition("reviewed", "reviewed")).toEqual({
			allowed: false,
			reason: "Claim is already in the requested trust state.",
		});
		expect(evaluateClaimTrustStateTransition("deprecated", "supported")).toEqual({
			allowed: false,
			reason: "Deprecated Claims are immutable and cannot be moved back into active use.",
		});
	});

	test("summarizes Topic Page source quality from Claims and Evidence", () => {
		const weakCoverage = buildSynthesisSourceCoverage(
			{
				...completeProfile,
				completeness: SourceProfileCompleteness.Partial,
				claimPolicy: SourceProfileClaimPolicy.LimitedSynthesis,
				trust: SourceProfileTrust.Limited,
				missingMaterial: ["full_source_text"],
			},
			1,
			true,
		);

		const quality = buildTopicPageSourceQualityStatus(
			[
				{
					trustState: "weak",
					sourceCoverage: weakCoverage,
					evidenceIds: ["evidence-1"],
				},
			],
			[
				{
					id: "insight-1",
					insightType: "example",
					evidenceIds: ["evidence-1", "evidence-2"],
				},
			],
		);

		expect(quality.totalClaims).toBe(1);
		expect(quality.weakClaims).toBe(1);
		expect(quality.evidenceCount).toBe(2);
		expect(quality.incompleteSourceCount).toBe(1);
		expect(quality.limitedSourceCount).toBe(1);
		expect(quality.warnings).toContain("1 Claim(s) are limited by source-quality policy.");
	});

	test("filters Topic Page key points to existing Claim and Evidence citations", () => {
		const keyPoints = validateTopicPageKeyPointCitations(
			[
				{
					text: "Grounded point.",
					claimIds: ["claim-1", "missing-claim"],
					evidenceIds: ["evidence-1", "wrong-evidence"],
				},
				{
					text: "Ungrounded point.",
					claimIds: ["missing-claim"],
					evidenceIds: ["wrong-evidence"],
				},
			],
			[
				{
					claimId: "claim-1",
					evidenceIds: ["evidence-1"],
				},
			],
		);

		expect(keyPoints).toEqual([
			{
				text: "Grounded point.",
				claimIds: ["claim-1"],
				evidenceIds: ["evidence-1"],
			},
		]);
	});

	test("scores High-Value Topics from source density, interest, freshness, and pins", () => {
		const score = scoreHighValueTopic({
			sourceCount: 4,
			evidenceCount: 8,
			userInterestScore: 0.7,
			creatorRelevanceScore: 0.8,
			latestEvidenceAt: new Date("2026-06-21T00:00:00Z"),
			now: new Date("2026-06-22T00:00:00Z"),
		});

		expect(score.isHighValue).toBe(true);
		expect(score.score).toBeGreaterThanOrEqual(0.6);
		expect(score.signals.sourceDensity).toBeGreaterThan(0.5);
		expect(score.signals.freshness).toBeGreaterThan(0.9);

		const pinned = scoreHighValueTopic({
			sourceCount: 0,
			evidenceCount: 0,
			strategicPinned: true,
		});
		expect(pinned.isHighValue).toBe(true);
		expect(pinned.signals.strategicPin).toBe(true);
	});

	test("detects stale Topic Pages from missing pages, changed source hashes, and age", () => {
		expect(
			evaluateTopicPageFreshness({
				latestPageInputHash: null,
				currentInputHash: "current",
			}),
		).toEqual({
			status: "stale",
			reason: "Topic has no generated Topic Page.",
		});

		expect(
			evaluateTopicPageFreshness({
				latestPageInputHash: "previous",
				currentInputHash: "current",
			}).reason,
		).toContain("materially changed");

		expect(
			evaluateTopicPageFreshness({
				latestPageInputHash: "same",
				currentInputHash: "same",
				latestGeneratedAt: new Date("2026-05-01T00:00:00Z"),
				now: new Date("2026-06-22T00:00:00Z"),
				maxAgeDays: 30,
			}),
		).toEqual({
			status: "stale",
			reason: "Topic Page is older than 30 days.",
		});

		expect(
			evaluateTopicPageFreshness({
				latestPageInputHash: "same",
				currentInputHash: "same",
				latestGeneratedAt: new Date("2026-06-21T00:00:00Z"),
				now: new Date("2026-06-22T00:00:00Z"),
			}),
		).toEqual({
			status: "fresh",
			reason: "Topic Page source set is current.",
		});
	});
});
