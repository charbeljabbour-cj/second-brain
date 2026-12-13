import { describe, expect, test } from "bun:test";
import {
	gapQueueAutomationSafetyFilters,
	gapQueueStatusFilters,
	getGapQueueActionLabel,
	getGapQueueAutomationSafetyClass,
	getGapQueueAutomationSafetyLabel,
	getGapQueueEligibilityClass,
	getGapQueueEligibilityLabel,
	getGapQueueRunStatusClass,
	getGapQueueRunStatusLabel,
	getGapQueueStatusClass,
	getGapQueueStatusLabel,
	isGapQueueAutoEligible,
} from "../../../services/frontend/src/routes/gap-queue-ui.ts";

describe("Gap Queue UI helpers", () => {
	test("exposes stable status and automation safety filters", () => {
		expect(gapQueueStatusFilters.map((filter) => filter.value)).toEqual([
			"all",
			"open",
			"deferred",
			"resolved",
			"dismissed",
		]);
		expect(gapQueueAutomationSafetyFilters.map((filter) => filter.value)).toEqual([
			"all",
			"auto_runnable",
			"manual_required",
			"blocked",
		]);
	});

	test("formats status labels and classes", () => {
		expect(getGapQueueStatusLabel("open")).toBe("Open");
		expect(getGapQueueStatusLabel("resolved")).toBe("Resolved");
		expect(getGapQueueStatusLabel("missing")).toBe("Unknown");
		expect(getGapQueueStatusClass("resolved")).toContain("emerald");
		expect(getGapQueueStatusClass("dismissed")).toContain("zinc");
	});

	test("formats automation safety labels and classes", () => {
		expect(getGapQueueAutomationSafetyLabel("auto_runnable")).toBe("Auto");
		expect(getGapQueueAutomationSafetyLabel("manual_required")).toBe("Manual");
		expect(getGapQueueAutomationSafetyClass("blocked")).toContain("red");
	});

	test("uses reopen action label for non-open items", () => {
		expect(getGapQueueActionLabel("resolved")).toBe("Reopen");
		expect(getGapQueueActionLabel("open")).toBe("Mark");
	});

	test("formats run status labels and classes", () => {
		expect(getGapQueueRunStatusLabel("not_run")).toBe("Not run");
		expect(getGapQueueRunStatusLabel("retryable_failed")).toBe("Retryable");
		expect(getGapQueueRunStatusLabel("terminal_failed")).toBe("Failed");
		expect(getGapQueueRunStatusClass("succeeded")).toContain("emerald");
		expect(getGapQueueRunStatusClass("terminal_failed")).toContain("red");
	});

	test("derives row-level automation eligibility", () => {
		const item = {
			status: "open",
			automationSafety: "auto_runnable",
			lastRunStatus: "not_run",
			automationMetadata: { canRunAutomatically: true },
		};

		expect(isGapQueueAutoEligible(item)).toBe(true);
		expect(getGapQueueEligibilityLabel(item)).toBe("Eligible");
		expect(getGapQueueEligibilityClass(item)).toContain("emerald");
		expect(
			getGapQueueEligibilityLabel({
				...item,
				lastRunStatus: "terminal_failed",
			}),
		).toBe("Review");
		expect(
			getGapQueueEligibilityLabel({
				...item,
				automationSafety: "manual_required",
			}),
		).toBe("Manual");
	});
});
