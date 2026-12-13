import { describe, expect, test } from "bun:test";
import {
	GapQueueAutomationSafety,
	GapQueueRunStatus,
	type GapQueueSourceProfile,
	GapQueueStatus,
	createGapQueueItemsFromSourceProfile,
	evaluateGapQueueAutomationEligibility,
	getDefaultGapQueueAutomationSettings,
	resolveSourceProfileGap,
	transitionGapQueueStatus,
} from "@my-second-brain/domain";

const baseProfile: GapQueueSourceProfile = {
	id: "source-profile-1",
	documentId: "doc-1",
	origin: "reader",
	completeness: "metadata_only",
	trust: "unknown",
	claimPolicy: "metadata_only",
	availableMaterial: ["metadata"],
	missingMaterial: ["source_content"],
	highIntentSignal: false,
	privateSensitive: false,
	processingPolicy: {
		canUseForSynthesis: false,
		canUseForCreator: false,
		canUseForPublishing: false,
		autoRunnableGapTypes: ["fetch_reader_html"],
		manualGapReasons: [],
	},
	createdAt: new Date("2026-06-20T00:00:00Z"),
	updatedAt: new Date("2026-06-21T00:00:00Z"),
};

describe("Gap Queue domain", () => {
	test("creates auto-runnable items from Source Profile gaps", () => {
		const items = createGapQueueItemsFromSourceProfile(baseProfile, {
			now: new Date("2026-06-22T00:00:00Z"),
			topicDensity: 0.5,
			contentRelevance: 0.7,
		});

		expect(items).toHaveLength(1);
		expect(items[0]?.sourceProfileId).toBe("source-profile-1");
		expect(items[0]?.documentId).toBe("doc-1");
		expect(items[0]?.gapType).toBe("fetch_reader_html");
		expect(items[0]?.automationSafety).toBe(GapQueueAutomationSafety.AutoRunnable);
		expect(items[0]?.priority).toBeGreaterThan(0);
		expect(items[0]?.automationMetadata.canRunAutomatically).toBe(true);
		expect(items[0]?.automationMetadata.resolvesMissingMaterial).toEqual(["source_content"]);
	});

	test("distinguishes manual-only gaps from automatically runnable gaps", () => {
		const profile: GapQueueSourceProfile = {
			...baseProfile,
			id: "source-profile-2",
			origin: "book_highlights",
			completeness: "partial",
			trust: "high_intent",
			claimPolicy: "limited_synthesis",
			missingMaterial: ["copyrighted_full_book_text", "full_source_text"],
			highIntentSignal: true,
			processingPolicy: {
				canUseForSynthesis: true,
				canUseForCreator: true,
				canUseForPublishing: true,
				autoRunnableGapTypes: [],
				manualGapReasons: ["copyrighted_full_book_text"],
			},
		};

		const items = createGapQueueItemsFromSourceProfile(profile);

		expect(items).toHaveLength(1);
		expect(items.every((item) => item.automationSafety === "manual_required")).toBe(true);
		expect(items.map((item) => item.gapType).sort()).toEqual(["copyrighted_full_book_text"]);
	});

	test("records auditable status transitions", () => {
		const [draft] = createGapQueueItemsFromSourceProfile(baseProfile);
		if (!draft) throw new Error("expected draft");
		const now = new Date("2026-06-22T12:00:00Z");

		const result = transitionGapQueueStatus(
			{
				...draft,
				id: "gap-1",
				status: GapQueueStatus.Open,
				lastRunStatus: GapQueueRunStatus.NotRun,
				lastRunAt: null,
				lastRunReason: null,
				runAttempts: 0,
				deferredUntil: null,
				resolvedAt: null,
				dismissedAt: null,
				createdAt: new Date("2026-06-22T00:00:00Z"),
				updatedAt: new Date("2026-06-22T00:00:00Z"),
			},
			{
				status: GapQueueStatus.Resolved,
				reason: "Fetched Reader HTML and reprocessed source.",
				now,
			},
		);

		expect(result.item.status).toBe(GapQueueStatus.Resolved);
		expect(result.item.resolvedAt).toEqual(now);
		expect(result.event.eventType).toBe("resolved");
		expect(result.event.reason).toBe("Fetched Reader HTML and reprocessed source.");
	});

	test("resolved gaps update Source Profile missing state and policy", () => {
		const [draft] = createGapQueueItemsFromSourceProfile(baseProfile);
		if (!draft) throw new Error("expected draft");

		const update = resolveSourceProfileGap(baseProfile, draft);

		expect(update.missingMaterial).toEqual([]);
		expect(update.completeness).toBe("complete");
		expect(update.claimPolicy).toBe("full_synthesis");
		expect(update.processingPolicy.autoRunnableGapTypes).toEqual([]);
		expect(update.processingPolicy.canUseForSynthesis).toBe(true);
		expect(update.processingPolicy.canUseForCreator).toBe(true);
	});

	test("defaults automation settings to safe source origins and manual-only restricted work", () => {
		const settings = getDefaultGapQueueAutomationSettings();

		expect(settings.map((setting) => setting.sourceOrigin).sort()).toEqual([
			"book_highlights",
			"chatgpt_to_readwise",
			"future_connector",
			"podcast",
			"reader",
			"readwise",
			"unknown",
			"upload",
			"url",
			"video",
		]);
		expect(
			settings.find((setting) => setting.sourceOrigin === "reader")?.allowedGapTypes,
		).toContain("fetch_reader_html");
		expect(
			settings.find((setting) => setting.sourceOrigin === "book_highlights")?.autoRunEnabled,
		).toBe(false);
		expect(
			settings.find((setting) => setting.sourceOrigin === "book_highlights")?.manualOnlyGapTypes,
		).toContain("copyrighted_full_book_text");
	});

	test("marks a safe open Reader gap eligible for automation", () => {
		const [draft] = createGapQueueItemsFromSourceProfile(baseProfile);
		if (!draft) throw new Error("expected draft");
		const eligibility = evaluateGapQueueAutomationEligibility(
			{
				...draft,
				id: "gap-eligible",
				status: GapQueueStatus.Open,
				lastRunStatus: GapQueueRunStatus.NotRun,
				lastRunAt: null,
				lastRunReason: null,
				runAttempts: 0,
				deferredUntil: null,
				resolvedAt: null,
				dismissedAt: null,
				createdAt: new Date("2026-06-22T00:00:00Z"),
				updatedAt: new Date("2026-06-22T00:00:00Z"),
			},
			baseProfile,
			getDefaultGapQueueAutomationSettings(),
		);

		expect(eligibility.canRun).toBe(true);
		expect(eligibility.attemptsRemaining).toBe(3);
		expect(eligibility.reason).toContain("fetch_reader_html");
	});

	test("explains why unsafe or exhausted gaps stay manual-only", () => {
		const [draft] = createGapQueueItemsFromSourceProfile(baseProfile);
		if (!draft) throw new Error("expected draft");
		const item = {
			...draft,
			id: "gap-refused",
			status: GapQueueStatus.Open,
			lastRunStatus: GapQueueRunStatus.NotRun,
			lastRunAt: null,
			lastRunReason: null,
			runAttempts: 3,
			deferredUntil: null,
			resolvedAt: null,
			dismissedAt: null,
			createdAt: new Date("2026-06-22T00:00:00Z"),
			updatedAt: new Date("2026-06-22T00:00:00Z"),
		};

		expect(
			evaluateGapQueueAutomationEligibility(
				item,
				baseProfile,
				getDefaultGapQueueAutomationSettings(),
			).reason,
		).toContain("attempt limit");
		expect(
			evaluateGapQueueAutomationEligibility(
				{ ...item, runAttempts: 0 },
				{ ...baseProfile, privateSensitive: true },
				getDefaultGapQueueAutomationSettings(),
			).reason,
		).toContain("Private or sensitive");
		expect(
			evaluateGapQueueAutomationEligibility(
				{ ...item, runAttempts: 0, automationSafety: GapQueueAutomationSafety.ManualRequired },
				baseProfile,
				getDefaultGapQueueAutomationSettings(),
			).reason,
		).toContain("owner action");
		expect(
			evaluateGapQueueAutomationEligibility(
				{ ...item, runAttempts: 0, lastRunStatus: GapQueueRunStatus.TerminalFailed },
				baseProfile,
				getDefaultGapQueueAutomationSettings(),
			).reason,
		).toContain("terminal");
	});
});
