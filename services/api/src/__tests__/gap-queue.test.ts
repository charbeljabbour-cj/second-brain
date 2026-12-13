import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import { inngest } from "../inngest.ts";
import { appRouter } from "../routers/app.ts";
import type { Dependencies, TRPCContext } from "../trpc/context.ts";
import { createCallerFactory } from "../trpc/trpc.ts";

type AutomationRunUpdate = Parameters<Dependencies["gapQueueRepo"]["recordAutomationRun"]>[1];
type NewAutomationEvent = Parameters<Dependencies["gapQueueRepo"]["createEvent"]>[0];
type NewAutomationSetting = Parameters<Dependencies["gapQueueRepo"]["upsertAutomationSetting"]>[0];

const sourceProfile = {
	id: "550e8400-e29b-41d4-a716-446655440000",
	documentId: "doc-1",
	origin: "reader" as const,
	completeness: "metadata_only" as const,
	trust: "unknown" as const,
	claimPolicy: "metadata_only" as const,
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
	createdAt: new Date("2026-06-21T00:00:00Z"),
	updatedAt: new Date("2026-06-21T00:00:00Z"),
};

const gapItem = {
	id: "650e8400-e29b-41d4-a716-446655440000",
	sourceProfileId: sourceProfile.id,
	documentId: "doc-1",
	gapType: "fetch_reader_html",
	reason: "fetch reader html can run automatically for source content.",
	automationSafety: "auto_runnable" as const,
	status: "open" as const,
	priority: 70,
	priorityFactors: {
		sourceValue: 24,
		topicDensity: 9,
		freshness: 14,
		contentRelevance: 8,
		automationSafety: 14,
	},
	automationMetadata: {
		canRunAutomatically: true,
		autoRunnableGapType: "fetch_reader_html",
		missingMaterial: "source_content",
		resolvesMissingMaterial: ["source_content"],
	},
	lastRunStatus: "not_run" as const,
	lastRunAt: null,
	lastRunReason: null,
	runAttempts: 0,
	deferredUntil: null,
	resolvedAt: null,
	dismissedAt: null,
	createdAt: new Date("2026-06-22T00:00:00Z"),
	updatedAt: new Date("2026-06-22T00:00:00Z"),
};

function createCaller() {
	const now = new Date("2026-06-22T12:00:00Z");
	const findAll = mock(async () =>
		ok({
			items: [gapItem],
			total: 1,
			limit: 50,
			offset: 0,
			hasMore: false,
		}),
	);
	const upsertManyForSourceProfile = mock(async () => ok([{ item: gapItem, created: true }]));
	const update = mock(async () => ok({ ...sourceProfile, missingMaterial: [] }));
	const updateStatus = mock(async () =>
		ok({
			...gapItem,
			status: "resolved" as const,
			resolvedAt: now,
		}),
	);
	const createEvent = mock(async (data: NewAutomationEvent) =>
		ok({
			id: `event-${createEvent.mock.calls.length}`,
			gapQueueItemId: gapItem.id,
			eventType: data.eventType,
			fromStatus: data.fromStatus ?? null,
			toStatus: data.toStatus ?? null,
			reason: data.reason,
			metadata: data.metadata ?? {},
			createdAt: now,
		}),
	);
	const recordAutomationRun = mock(async (_id: string, data: AutomationRunUpdate) =>
		ok({
			...gapItem,
			lastRunStatus: data.lastRunStatus,
			lastRunAt: now,
			lastRunReason: data.lastRunReason,
			runAttempts: data.incrementAttempts ? 1 : gapItem.runAttempts,
			status: data.lastRunStatus === "succeeded" ? ("resolved" as const) : gapItem.status,
			updatedAt: now,
		}),
	);
	const ensureAutomationSettings = mock(async () =>
		ok([
			{
				id: "setting-reader",
				sourceOrigin: "reader" as const,
				autoRunEnabled: true,
				allowedGapTypes: ["fetch_reader_html"],
				manualOnlyGapTypes: [],
				maxAttempts: 3,
				createdAt: now,
				updatedAt: now,
			},
		]),
	);
	const upsertAutomationSetting = mock(async (data: NewAutomationSetting) =>
		ok({
			id: "setting-reader",
			sourceOrigin: data.sourceOrigin,
			autoRunEnabled: data.autoRunEnabled ?? true,
			allowedGapTypes: data.allowedGapTypes ?? [],
			manualOnlyGapTypes: data.manualOnlyGapTypes ?? [],
			maxAttempts: data.maxAttempts ?? 3,
			createdAt: now,
			updatedAt: now,
		}),
	);
	const documentUpdate = mock(async () =>
		ok({
			id: "doc-1",
			url: "https://example.com/article",
			title: "Queued Source",
			author: null,
			source: "example.com",
			category: "article" as const,
			location: "new" as const,
			modality: "text" as const,
			modalityMetadata: null,
			tags: {},
			siteName: "Example",
			wordCount: 100,
			status: "queued" as const,
			summary: null,
			content: "Fetched text",
			htmlContent: "<article>Fetched text</article>",
			imageUrl: null,
			readingProgress: 0,
			lastError: null,
			savedAt: new Date("2026-06-21T00:00:00Z"),
			publishedAt: null,
			firstOpenedAt: null,
			lastOpenedAt: null,
			processedAt: null,
			createdAt: new Date("2026-06-21T00:00:00Z"),
			updatedAt: now,
		}),
	);

	const deps = {
		readerClient: {
			getDocument: mock(async () =>
				ok({
					id: "doc-1",
					url: "https://example.com/article",
					title: "Queued Source",
					author: null,
					source: "example.com",
					category: "article" as const,
					location: "new" as const,
					tags: {},
					siteName: "Example",
					wordCount: 100,
					createdAt: new Date("2026-06-21T00:00:00Z"),
					updatedAt: now,
					publishedDate: null,
					summary: null,
					imageUrl: null,
					content: "Fetched text",
					htmlContent: "<article>Fetched text</article>",
					readingProgress: 0,
					firstOpenedAt: null,
					lastOpenedAt: null,
					savedAt: new Date("2026-06-21T00:00:00Z"),
					lastMovedAt: new Date("2026-06-21T00:00:00Z"),
					notes: null,
					parentId: null,
				}),
			),
		},
		documentRepo: {
			update: documentUpdate,
		},
		sourceProfileRepo: {
			findById: mock(async () => ok(sourceProfile)),
			findAll: mock(async () =>
				ok({
					items: [sourceProfile],
					total: 1,
					limit: 100,
					offset: 0,
					hasMore: false,
				}),
			),
			update,
		},
		gapQueueRepo: {
			findById: mock(async () => ok(gapItem)),
			findAll,
			upsertManyForSourceProfile,
			updateStatus,
			recordAutomationRun,
			ensureAutomationSettings,
			upsertAutomationSetting,
			createEvent,
			findEvents: mock(async () =>
				ok([
					{
						id: "event-1",
						gapQueueItemId: gapItem.id,
						eventType: "created" as const,
						fromStatus: null,
						toStatus: "open" as const,
						reason: "created",
						metadata: {},
						createdAt: new Date("2026-06-22T00:00:00Z"),
					},
				]),
			),
		},
	} as unknown as Dependencies;

	const ctx: TRPCContext = {
		deps,
		request: {
			requestId: "test-request",
			timestamp: new Date("2026-06-22T00:00:00Z"),
			ip: null,
			userAgent: null,
		},
		auth: {
			authenticated: true,
			source: "hmac",
		},
	};

	return {
		caller: createCallerFactory(appRouter)(ctx),
		findAll,
		upsertManyForSourceProfile,
		update,
		updateStatus,
		recordAutomationRun,
		ensureAutomationSettings,
		upsertAutomationSetting,
		documentUpdate,
		createEvent,
	};
}

describe("gapQueue router", () => {
	test("lists items with status and automation-safety filters", async () => {
		const { caller, findAll } = createCaller();

		const result = await caller.gapQueue.list({
			limit: 50,
			offset: 0,
			status: "open",
			automationSafety: "auto_runnable",
		});

		expect(result.items).toHaveLength(1);
		expect(result.items[0]?.gapType).toBe("fetch_reader_html");
		expect(findAll).toHaveBeenCalledWith(
			{ limit: 50, offset: 0 },
			{ status: "open", automationSafety: "auto_runnable" },
		);
	});

	test("creates queue items for one Source Profile", async () => {
		const { caller, upsertManyForSourceProfile, createEvent } = createCaller();

		const result = await caller.gapQueue.createForSourceProfile({
			sourceProfileId: sourceProfile.id,
		});

		expect(result.created).toBe(1);
		expect(upsertManyForSourceProfile).toHaveBeenCalledTimes(1);
		expect(createEvent).toHaveBeenCalled();
	});

	test("returns and updates automation settings", async () => {
		const { caller, ensureAutomationSettings, upsertAutomationSetting } = createCaller();

		const settings = await caller.gapQueue.settings();
		expect(settings).toHaveLength(1);
		expect(settings[0]?.sourceOrigin).toBe("reader");
		expect(ensureAutomationSettings).toHaveBeenCalled();

		const updated = await caller.gapQueue.updateSetting({
			sourceOrigin: "reader",
			autoRunEnabled: false,
			allowedGapTypes: ["fetch_reader_html"],
			manualOnlyGapTypes: ["ambiguous_duplicate_source"],
			maxAttempts: 2,
		});

		expect(updated.autoRunEnabled).toBe(false);
		expect(upsertAutomationSetting).toHaveBeenCalledWith(
			expect.objectContaining({
				sourceOrigin: "reader",
				autoRunEnabled: false,
				maxAttempts: 2,
			}),
		);
	});

	test("resolves items and updates Source Profile state", async () => {
		const { caller, update, updateStatus, createEvent } = createCaller();

		const result = await caller.gapQueue.resolve({
			id: gapItem.id,
			reason: "Fetched Reader HTML.",
		});

		expect(result.status).toBe("resolved");
		expect(updateStatus).toHaveBeenCalledWith(
			gapItem.id,
			expect.objectContaining({ status: "resolved" }),
		);
		expect(createEvent).toHaveBeenCalledWith(
			expect.objectContaining({
				eventType: "resolved",
				reason: "Fetched Reader HTML.",
			}),
		);
		expect(update).toHaveBeenCalledWith(
			sourceProfile.documentId,
			expect.objectContaining({
				completeness: "complete",
				missingMaterial: [],
			}),
		);
	});

	test("queues one automatic item through the workflow service", async () => {
		const { caller } = createCaller();
		const originalSend = inngest.send;
		const send = mock(async () => undefined);
		inngest.send = send;

		try {
			const result = await caller.gapQueue.runItem({ id: gapItem.id });

			expect(result.started).toBe(true);
			expect(result.correlationId).toStartWith("gap_");
			expect(send).toHaveBeenCalledWith(
				expect.objectContaining({
					name: "pkm/gap_queue.run_requested",
					data: expect.objectContaining({ itemId: gapItem.id, triggeredBy: "api" }),
				}),
			);
		} finally {
			inngest.send = originalSend;
		}
	});

	test("queues eligible automation with origin and gap filters", async () => {
		const { caller } = createCaller();
		const originalSend = inngest.send;
		const send = mock(async () => undefined);
		inngest.send = send;

		try {
			const result = await caller.gapQueue.runEligible({
				limit: 1,
				sourceOrigin: "podcast",
				gapType: "rerun_embeddings",
			});

			expect(result.started).toBe(true);
			expect(send).toHaveBeenCalledWith(
				expect.objectContaining({
					name: "pkm/gap_queue.run_requested",
					data: expect.objectContaining({
						limit: 1,
						sourceOrigin: "podcast",
						gapType: "rerun_embeddings",
					}),
				}),
			);
		} finally {
			inngest.send = originalSend;
		}
	});

	test("returns audit events for an item", async () => {
		const { caller } = createCaller();

		const result = await caller.gapQueue.events({ id: gapItem.id });

		expect(result).toHaveLength(1);
		expect(result[0]?.eventType).toBe("created");
	});
});
