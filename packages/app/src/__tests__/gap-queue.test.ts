import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import type { ILLMClient } from "../ports/llm.ts";
import type {
	DecisionRecord,
	GapQueueItem,
	IDecisionRecordRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	NewDecisionRecord,
	SourceProfile,
} from "../ports/repositories.ts";
import {
	getGapQueueAutomationSettings,
	rebuildGapQueueFromSourceProfiles,
	resolveGapQueueItem,
	runEligibleGapQueueItems,
	runGapQueueAutomationItem,
	syncGapQueueForSourceProfile,
} from "../use-cases/gap-queue.ts";
import { upsertSourceProfileIfAvailable } from "../use-cases/source-profiles.ts";

const profile: SourceProfile = {
	id: "550e8400-e29b-41d4-a716-446655440000",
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
	createdAt: new Date("2026-06-21T00:00:00Z"),
	updatedAt: new Date("2026-06-21T00:00:00Z"),
};

const gapItem: GapQueueItem = {
	id: "650e8400-e29b-41d4-a716-446655440000",
	sourceProfileId: profile.id,
	documentId: profile.documentId,
	gapType: "fetch_reader_html",
	reason: "fetch reader html can run automatically for source content.",
	automationSafety: "auto_runnable",
	status: "open",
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
	lastRunStatus: "not_run",
	lastRunAt: null,
	lastRunReason: null,
	runAttempts: 0,
	deferredUntil: null,
	resolvedAt: null,
	dismissedAt: null,
	createdAt: new Date("2026-06-22T00:00:00Z"),
	updatedAt: new Date("2026-06-22T00:00:00Z"),
};

const document = {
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
	wordCount: null,
	status: "queued" as const,
	summary: null,
	content: null,
	htmlContent: null,
	imageUrl: null,
	readingProgress: 0,
	lastError: null,
	savedAt: new Date("2026-06-21T00:00:00Z"),
	publishedAt: null,
	firstOpenedAt: null,
	lastOpenedAt: null,
	processedAt: null,
	createdAt: new Date("2026-06-21T00:00:00Z"),
	updatedAt: new Date("2026-06-21T00:00:00Z"),
};

type AutomationRunUpdate = Parameters<IGapQueueRepository["recordAutomationRun"]>[1];
type AutomationSettingDefaults = Parameters<IGapQueueRepository["ensureAutomationSettings"]>[0];
type NewAutomationEvent = Parameters<IGapQueueRepository["createEvent"]>[0];

describe("Gap Queue use cases", () => {
	test("ensures default automation settings exist", async () => {
		const ensureAutomationSettings = mock(async (settings: AutomationSettingDefaults) =>
			ok(
				settings.map((setting, index) => ({
					id: `setting-${index}`,
					sourceOrigin: setting.sourceOrigin,
					autoRunEnabled: setting.autoRunEnabled ?? true,
					allowedGapTypes: setting.allowedGapTypes ?? [],
					manualOnlyGapTypes: setting.manualOnlyGapTypes ?? [],
					maxAttempts: setting.maxAttempts ?? 3,
					createdAt: new Date("2026-06-22T00:00:00Z"),
					updatedAt: new Date("2026-06-22T00:00:00Z"),
				})),
			),
		);
		const gapQueueRepo = { ensureAutomationSettings } as unknown as IGapQueueRepository;

		const result = await getGapQueueAutomationSettings({ gapQueueRepo });

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(ensureAutomationSettings).toHaveBeenCalled();
		expect(
			result.value.find((setting) => setting.sourceOrigin === "reader")?.allowedGapTypes,
		).toContain("fetch_reader_html");
	});

	test("syncs Source Profile gaps into queue items and creation audit events", async () => {
		const upsertManyForSourceProfile = mock(async () => ok([{ item: gapItem, created: true }]));
		const createEvent = mock(async () =>
			ok({
				id: "event-1",
				gapQueueItemId: gapItem.id,
				eventType: "created" as const,
				fromStatus: null,
				toStatus: "open" as const,
				reason: "Gap Queue item created from Source Profile policy.",
				metadata: {},
				createdAt: new Date("2026-06-22T00:00:00Z"),
			}),
		);
		const gapQueueRepo = {
			upsertManyForSourceProfile,
			createEvent,
		} as unknown as IGapQueueRepository;

		const result = await syncGapQueueForSourceProfile(profile, { gapQueueRepo });

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.created).toBe(1);
		expect(upsertManyForSourceProfile).toHaveBeenCalledWith(
			profile.id,
			expect.arrayContaining([
				expect.objectContaining({
					sourceProfileId: profile.id,
					documentId: "doc-1",
					gapType: "fetch_reader_html",
					automationSafety: "auto_runnable",
				}),
			]),
		);
		expect(createEvent).toHaveBeenCalledTimes(1);
	});

	test("rebuilds gaps across paginated Source Profiles", async () => {
		const sourceProfileRepo = {
			findAll: mock(async () =>
				ok({
					items: [profile],
					total: 1,
					limit: 100,
					offset: 0,
					hasMore: false,
				}),
			),
		} as unknown as ISourceProfileRepository;
		const gapQueueRepo = {
			upsertManyForSourceProfile: mock(async () => ok([{ item: gapItem, created: false }])),
			createEvent: mock(async () =>
				ok({
					id: "event-1",
					gapQueueItemId: gapItem.id,
					eventType: "created" as const,
					fromStatus: null,
					toStatus: "open" as const,
					reason: "created",
					metadata: {},
					createdAt: new Date("2026-06-22T00:00:00Z"),
				}),
			),
		} as unknown as IGapQueueRepository;

		const result = await rebuildGapQueueFromSourceProfiles({
			sourceProfileRepo,
			gapQueueRepo,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.sourceProfilesScanned).toBe(1);
		expect(result.value.itemsRefreshed).toBe(1);
	});

	test("Source Profile upsert syncs Gap Queue items when a queue repo is available", async () => {
		const upsertForDocument = mock(async () => ok(profile));
		const upsertManyForSourceProfile = mock(async () => ok([{ item: gapItem, created: true }]));
		const sourceProfileRepo = {
			upsertForDocument,
		} as unknown as ISourceProfileRepository;
		const gapQueueRepo = {
			upsertManyForSourceProfile,
			createEvent: mock(async () =>
				ok({
					id: "event-1",
					gapQueueItemId: gapItem.id,
					eventType: "created" as const,
					fromStatus: null,
					toStatus: "open" as const,
					reason: "created",
					metadata: {},
					createdAt: new Date("2026-06-22T00:00:00Z"),
				}),
			),
		} as unknown as IGapQueueRepository;

		const result = await upsertSourceProfileIfAvailable(
			document,
			sourceProfileRepo,
			{},
			gapQueueRepo,
		);

		expect(result.ok).toBe(true);
		expect(upsertForDocument).toHaveBeenCalled();
		expect(upsertManyForSourceProfile).toHaveBeenCalledWith(profile.id, expect.any(Array));
	});

	test("Source Profile decisions do not create a partial-source owner approval blocker", async () => {
		const upsertForDocument = mock(async (data) =>
			ok({
				...data,
				id: profile.id,
				createdAt: new Date("2026-06-22T00:00:00Z"),
				updatedAt: new Date("2026-06-22T00:00:00Z"),
			}),
		);
		const upsertManyForSourceProfile = mock(async () => ok([]));
		const result = await upsertSourceProfileIfAvailable(
			{
				...document,
				category: "highlight",
				source: "readwise",
				content: "Selected source highlights.",
			},
			{ upsertForDocument } as unknown as ISourceProfileRepository,
			{
				llmClient: createDecisionLlmClient({
					origin: "readwise",
					completeness: "partial",
					trust: "high_intent",
					claimPolicy: "limited_synthesis",
					shouldProceedToSynthesis: true,
					missingMaterial: ["full_source_text"],
					recoveryGapTypes: ["rerun_enrichment"],
					confidence: 0.86,
					rationale: "Highlights are partial but sufficient for limited synthesis.",
				}),
				decisionRecordRepo: createDecisionRecordRepo(),
			},
			{
				upsertManyForSourceProfile,
				createEvent: mock(async () =>
					ok({
						id: "event-1",
						gapQueueItemId: gapItem.id,
						eventType: "created" as const,
						fromStatus: null,
						toStatus: "open" as const,
						reason: "created",
						metadata: {},
						createdAt: new Date("2026-06-22T00:00:00Z"),
					}),
				),
			} as unknown as IGapQueueRepository,
		);

		expect(result.ok).toBe(true);
		expect(upsertForDocument).toHaveBeenCalledWith(
			expect.objectContaining({
				origin: "readwise",
				completeness: "partial",
				claimPolicy: "limited_synthesis",
				processingPolicy: expect.objectContaining({
					canUseForSynthesis: true,
					manualGapReasons: [],
					autoRunnableGapTypes: expect.arrayContaining(["rerun_enrichment"]),
				}),
			}),
		);
	});

	test("resolving a gap records an event and updates Source Profile state", async () => {
		const now = new Date("2026-06-22T12:00:00Z");
		const update = mock(async () => ok({ ...profile, missingMaterial: [] }));
		const sourceProfileRepo = {
			findById: mock(async () => ok(profile)),
			update,
		} as unknown as ISourceProfileRepository;
		const gapQueueRepo = {
			findById: mock(async () => ok(gapItem)),
			updateStatus: mock(async () =>
				ok({
					...gapItem,
					status: "resolved" as const,
					resolvedAt: now,
					updatedAt: now,
				}),
			),
			createEvent: mock(async () =>
				ok({
					id: "event-1",
					gapQueueItemId: gapItem.id,
					eventType: "resolved" as const,
					fromStatus: "open" as const,
					toStatus: "resolved" as const,
					reason: "Fetched Reader HTML.",
					metadata: {},
					createdAt: now,
				}),
			),
		} as unknown as IGapQueueRepository;

		const result = await resolveGapQueueItem(
			"650e8400-e29b-41d4-a716-446655440000",
			"Fetched Reader HTML.",
			{
				sourceProfileRepo,
				gapQueueRepo,
			},
		);

		expect(result.ok).toBe(true);
		expect(update).toHaveBeenCalledWith(
			profile.documentId,
			expect.objectContaining({
				completeness: "complete",
				claimPolicy: "full_synthesis",
				missingMaterial: [],
				processingPolicy: expect.objectContaining({
					autoRunnableGapTypes: [],
					canUseForSynthesis: true,
				}),
			}),
		);
	});

	test("eligible automation searches past higher-priority disabled origins", async () => {
		const disabledProfile = {
			...profile,
			id: "550e8400-e29b-41d4-a716-446655440001",
			documentId: "disabled-doc",
			origin: "readwise" as const,
		};
		const disabledItem = {
			...gapItem,
			id: "650e8400-e29b-41d4-a716-446655440001",
			sourceProfileId: disabledProfile.id,
			documentId: disabledProfile.documentId,
			priority: 99,
		};
		const findAll = mock(async ({ offset }: { limit: number; offset: number }) =>
			ok(
				offset === 0
					? {
							items: [disabledItem],
							total: 2,
							limit: 100,
							offset,
							hasMore: true,
						}
					: {
							items: [gapItem],
							total: 2,
							limit: 100,
							offset,
							hasMore: false,
						},
			),
		);
		const recordAutomationRun = mock(async (_id: string, data: AutomationRunUpdate) =>
			ok({
				...gapItem,
				lastRunStatus: data.lastRunStatus,
				lastRunReason: data.lastRunReason,
				runAttempts: data.incrementAttempts ? 1 : 0,
			}),
		);
		const gapQueueRepo = {
			findAll,
			findById: mock(async (id: string) => ok(id === gapItem.id ? gapItem : disabledItem)),
			ensureAutomationSettings: mock(async () =>
				ok([
					{
						id: "setting-reader",
						sourceOrigin: "reader" as const,
						autoRunEnabled: true,
						allowedGapTypes: ["fetch_reader_html"],
						manualOnlyGapTypes: [],
						maxAttempts: 3,
						createdAt: new Date("2026-06-22T00:00:00Z"),
						updatedAt: new Date("2026-06-22T00:00:00Z"),
					},
					{
						id: "setting-readwise",
						sourceOrigin: "readwise" as const,
						autoRunEnabled: false,
						allowedGapTypes: [],
						manualOnlyGapTypes: ["fetch_reader_html"],
						maxAttempts: 3,
						createdAt: new Date("2026-06-22T00:00:00Z"),
						updatedAt: new Date("2026-06-22T00:00:00Z"),
					},
				]),
			),
			recordAutomationRun,
			updateStatus: mock(async () => ok({ ...gapItem, status: "resolved" as const })),
			createEvent: mock(async (data: NewAutomationEvent) =>
				ok({
					id: `event-${data.eventType}`,
					gapQueueItemId: data.gapQueueItemId,
					eventType: data.eventType,
					fromStatus: data.fromStatus ?? null,
					toStatus: data.toStatus ?? null,
					reason: data.reason,
					metadata: data.metadata ?? {},
					createdAt: new Date("2026-06-22T00:00:00Z"),
				}),
			),
		} as unknown as IGapQueueRepository;
		const sourceProfileRepo = {
			findByDocumentIds: mock(async (documentIds: readonly string[]) =>
				ok(documentIds.includes(disabledProfile.documentId) ? [disabledProfile] : [profile]),
			),
			findById: mock(async (id: string) => ok(id === profile.id ? profile : disabledProfile)),
			update: mock(async () => ok({ ...profile, missingMaterial: [] })),
		} as unknown as ISourceProfileRepository;
		const executor = { run: mock(async () => okAutomation("Processed eligible Reader gap.")) };

		const result = await runEligibleGapQueueItems(
			{ limit: 1 },
			{ gapQueueRepo, sourceProfileRepo, executor },
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(findAll).toHaveBeenCalledTimes(2);
		expect(executor.run).toHaveBeenCalledTimes(1);
		expect(executor.run).toHaveBeenCalledWith(
			expect.objectContaining({ item: expect.objectContaining({ id: gapItem.id }) }),
		);
		expect(result.value).toMatchObject({ scanned: 1, succeeded: 1, refused: 0 });
	});

	test("runs an eligible item through an injected automation executor", async () => {
		const now = new Date("2026-06-22T12:00:00Z");
		const update = mock(async () => ok({ ...profile, missingMaterial: [] }));
		const recordAutomationRun = mock(async (_id: string, data: AutomationRunUpdate) =>
			ok({
				...gapItem,
				lastRunStatus: data.lastRunStatus,
				lastRunAt: now,
				lastRunReason: data.lastRunReason,
				runAttempts: data.incrementAttempts ? 1 : 1,
				status: data.lastRunStatus === "succeeded" ? ("resolved" as const) : gapItem.status,
				updatedAt: now,
			}),
		);
		const createEvent = mock(async (_data: NewAutomationEvent) =>
			ok({
				id: `event-${createEvent.mock.calls.length}`,
				gapQueueItemId: gapItem.id,
				eventType: _data.eventType,
				fromStatus: _data.fromStatus ?? null,
				toStatus: _data.toStatus ?? null,
				reason: _data.reason,
				metadata: _data.metadata ?? {},
				createdAt: now,
			}),
		);
		const sourceProfileRepo = {
			findById: mock(async () => ok(profile)),
			update,
		} as unknown as ISourceProfileRepository;
		const gapQueueRepo = {
			findById: mock(async () => ok(gapItem)),
			updateStatus: mock(async () =>
				ok({
					...gapItem,
					status: "resolved" as const,
					resolvedAt: now,
					updatedAt: now,
				}),
			),
			recordAutomationRun,
			ensureAutomationSettings: mock(async () =>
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
			),
			createEvent,
		} as unknown as IGapQueueRepository;

		const result = await runGapQueueAutomationItem(
			{ id: gapItem.id },
			{
				sourceProfileRepo,
				gapQueueRepo,
				executor: {
					run: mock(async () =>
						okAutomation("Fetched Reader HTML and updated the local source document."),
					),
				},
			},
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.runStatus).toBe("succeeded");
		expect(recordAutomationRun).toHaveBeenCalledWith(
			gapItem.id,
			expect.objectContaining({ lastRunStatus: "running", incrementAttempts: true }),
		);
		expect(recordAutomationRun).toHaveBeenCalledWith(
			gapItem.id,
			expect.objectContaining({ lastRunStatus: "succeeded" }),
		);
		expect(createEvent).toHaveBeenCalledWith(
			expect.objectContaining({ eventType: "automation_succeeded" }),
		);
		expect(update).toHaveBeenCalled();
	});

	test("refuses an eligible item when the Gap Queue routing decision blocks automation", async () => {
		const now = new Date("2026-06-22T12:00:00Z");
		const recordAutomationRun = mock(async (_id: string, data: AutomationRunUpdate) =>
			ok({
				...gapItem,
				lastRunStatus: data.lastRunStatus,
				lastRunAt: now,
				lastRunReason: data.lastRunReason,
				updatedAt: now,
			}),
		);
		const createEvent = mock(async (_data: NewAutomationEvent) =>
			ok({
				id: "event-refused",
				gapQueueItemId: gapItem.id,
				eventType: _data.eventType,
				fromStatus: _data.fromStatus ?? null,
				toStatus: _data.toStatus ?? null,
				reason: _data.reason,
				metadata: _data.metadata ?? {},
				createdAt: now,
			}),
		);
		const executor = { run: mock(async () => okAutomation("Should not run.")) };
		const sourceProfileRepo = {
			findById: mock(async () => ok(profile)),
		} as unknown as ISourceProfileRepository;
		const gapQueueRepo = {
			findById: mock(async () => ok(gapItem)),
			recordAutomationRun,
			ensureAutomationSettings: mock(async () =>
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
			),
			createEvent,
		} as unknown as IGapQueueRepository;

		const result = await runGapQueueAutomationItem(
			{ id: gapItem.id },
			{
				sourceProfileRepo,
				gapQueueRepo,
				executor,
				llmClient: createDecisionLlmClient({
					action: "manual_blocker",
					automationSafety: "manual_required",
					executor: "",
					workflowEventName: "",
					manualBlockerReason: "The source identity is ambiguous.",
					confidence: 0.88,
					rationale: "Running this repair could attach the wrong content.",
				}),
				decisionRecordRepo: createDecisionRecordRepo(),
			},
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.runStatus).toBe("refused");
		expect(result.value.reason).toContain("Decision Service refused automation");
		expect(executor.run).not.toHaveBeenCalled();
		expect(recordAutomationRun).toHaveBeenCalledWith(
			gapItem.id,
			expect.objectContaining({ lastRunStatus: "refused" }),
		);
	});

	test("refuses unsafe automatic runs with an audit event", async () => {
		const privateProfile = { ...profile, privateSensitive: true };
		const now = new Date("2026-06-22T12:00:00Z");
		const recordAutomationRun = mock(async (_id: string, data: AutomationRunUpdate) =>
			ok({
				...gapItem,
				lastRunStatus: data.lastRunStatus,
				lastRunAt: now,
				lastRunReason: data.lastRunReason,
				updatedAt: now,
			}),
		);
		const createEvent = mock(async (_data: NewAutomationEvent) =>
			ok({
				id: "event-refused",
				gapQueueItemId: gapItem.id,
				eventType: _data.eventType,
				fromStatus: _data.fromStatus ?? null,
				toStatus: _data.toStatus ?? null,
				reason: _data.reason,
				metadata: _data.metadata ?? {},
				createdAt: now,
			}),
		);
		const sourceProfileRepo = {
			findById: mock(async () => ok(privateProfile)),
		} as unknown as ISourceProfileRepository;
		const gapQueueRepo = {
			findById: mock(async () => ok(gapItem)),
			recordAutomationRun,
			ensureAutomationSettings: mock(async () =>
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
			),
			createEvent,
		} as unknown as IGapQueueRepository;

		const result = await runGapQueueAutomationItem(
			{ id: gapItem.id },
			{ sourceProfileRepo, gapQueueRepo },
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.runStatus).toBe("refused");
		expect(result.value.reason).toContain("Private or sensitive");
		expect(recordAutomationRun).toHaveBeenCalledWith(
			gapItem.id,
			expect.objectContaining({ lastRunStatus: "refused" }),
		);
		expect(createEvent).toHaveBeenCalledWith(
			expect.objectContaining({ eventType: "automation_refused" }),
		);
	});
});

function okAutomation(reason: string) {
	return {
		ok: true as const,
		reason,
	};
}

function createDecisionLlmClient(output: unknown): ILLMClient {
	return {
		generateJSON: mock(async () =>
			ok({
				data: output,
				model: "test-decision-model",
				usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
			}),
		),
	} as unknown as ILLMClient;
}

function createDecisionRecordRepo(): IDecisionRecordRepository {
	return {
		create: mock(async (input: NewDecisionRecord) => ok(makeDecisionRecord(input))),
	} as unknown as IDecisionRecordRepository;
}

function makeDecisionRecord(input: NewDecisionRecord): DecisionRecord {
	return {
		id: "decision-1",
		output: input.output ?? null,
		confidence: input.confidence ?? null,
		rationale: input.rationale ?? null,
		errorMessage: input.errorMessage ?? null,
		documentId: input.documentId ?? null,
		runId: input.runId ?? null,
		correlationId: input.correlationId ?? null,
		inputTokens: input.inputTokens ?? null,
		outputTokens: input.outputTokens ?? null,
		totalTokens: input.totalTokens ?? null,
		latencyMs: input.latencyMs ?? null,
		createdAt: new Date("2026-06-22T00:00:00Z"),
		...input,
	};
}
