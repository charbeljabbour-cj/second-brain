import { describe, expect, test } from "bun:test";
import {
	claimTrustStateFilters,
	formatConfidence,
	getClaimTrustStateClass,
	getClaimTrustStateLabel,
	getCoverageLabel,
	getSynthesisInsightTypeClass,
	getSynthesisInsightTypeLabel,
	getTensionKindLabel,
	getTopicFreshnessClass,
	getTopicFreshnessLabel,
	getTopicPageQualityLabel,
	synthesisInsightTypeFilters,
} from "../../../services/frontend/src/routes/synthesis-ui.ts";

describe("Synthesis UI helpers", () => {
	test("exposes stable trust state filters", () => {
		expect(claimTrustStateFilters.map((filter) => filter.value)).toEqual([
			"all",
			"supported",
			"weak",
			"draft",
			"conflicted",
			"reviewed",
			"deprecated",
		]);
	});

	test("formats trust labels and classes", () => {
		expect(getClaimTrustStateLabel("supported")).toBe("Supported");
		expect(getClaimTrustStateLabel("weak")).toBe("Weak");
		expect(getClaimTrustStateLabel("missing")).toBe("Unknown");
		expect(getClaimTrustStateClass("supported")).toContain("emerald");
		expect(getClaimTrustStateClass("conflicted")).toContain("red");
	});

	test("exposes stable synthesis insight filters", () => {
		expect(synthesisInsightTypeFilters.map((filter) => filter.value)).toEqual([
			"all",
			"example",
			"open_question",
			"tension",
		]);
	});

	test("formats synthesis insight labels and classes", () => {
		expect(getSynthesisInsightTypeLabel("example")).toBe("Example");
		expect(getSynthesisInsightTypeLabel("open_question")).toBe("Open Question");
		expect(getSynthesisInsightTypeLabel("tension")).toBe("Tension");
		expect(getSynthesisInsightTypeLabel("missing")).toBe("Unknown");
		expect(getSynthesisInsightTypeClass("tension")).toContain("rose");
		expect(getTensionKindLabel("competing_frame")).toBe("Competing Frame");
		expect(getTensionKindLabel(null)).toBe("Unclassified");
	});

	test("formats confidence defensively", () => {
		expect(formatConfidence(0.925)).toBe("93%");
		expect(formatConfidence(1.5)).toBe("100%");
		expect(formatConfidence(-1)).toBe("0%");
		expect(formatConfidence(Number.NaN)).toBe("0%");
	});

	test("formats source coverage labels", () => {
		expect(
			getCoverageLabel({
				completeness: "partial",
				claimPolicy: "limited_synthesis",
				evidenceCount: 2,
				weakened: true,
			}),
		).toBe("partial / limited synthesis / 2 evidence / weak");
	});

	test("formats Topic Page quality labels", () => {
		expect(
			getTopicPageQualityLabel({
				totalClaims: 3,
				evidenceCount: 7,
				weakClaims: 1,
				conflictedClaims: 1,
				limitedSourceCount: 1,
			}),
		).toBe("3 claims / 7 evidence / 3 caution");
		expect(getTopicPageQualityLabel({ totalClaims: 2, evidenceCount: 4 })).toBe(
			"2 claims / 4 evidence / source-backed",
		);
	});

	test("formats Topic freshness labels and classes", () => {
		expect(getTopicFreshnessLabel("fresh")).toBe("Fresh");
		expect(getTopicFreshnessLabel("stale")).toBe("Stale");
		expect(getTopicFreshnessLabel("failed")).toBe("Refresh Failed");
		expect(getTopicFreshnessLabel("missing")).toBe("Unknown");
		expect(getTopicFreshnessClass("refreshing")).toContain("sky");
		expect(getTopicFreshnessClass("failed")).toContain("red");
	});
});
