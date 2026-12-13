import { describe, expect, mock, test } from "bun:test";
import { type IGapQueueRepository, READER_INGESTION_TAGS } from "@my-second-brain/app";
import { ok } from "@my-second-brain/shared";
import type { WorkflowDeps } from "../deps.ts";
import {
	createWorkflowGapQueueExecutor,
	executeGapQueueAutomationItemWithDeps,
	executeGapQueueAutomationWithDeps,
} from "../inngest/functions/gap-queue-runner.ts";

type AutomationRunUpdate = Parameters<IGapQueueRepository["recordAutomationRun"]>[1];
type NewAutomationEvent = Parameters<IGapQueueRepository["createEvent"]>[0];

const profile = {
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
	sourceProfileId: profile.id,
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

describe("Gap Queue automation workflow", () => {
	test("runs eligible Reader HTML gaps through workflow dependencies", async () => {
		const documentUpdate = mock(async () => ok({ id: "doc-1" }));
		const recordAutomationRun = mock(async (_id: string, data: AutomationRunUpdate) =>
			ok({
				...gapItem,
				lastRunStatus: data.lastRunStatus,
				lastRunAt: new Date("2026-06-22T12:00:00Z"),
				lastRunReason: data.lastRunReason,
				runAttempts: data.incrementAttempts ? 1 : 1,
				status: data.lastRunStatus === "succeeded" ? ("resolved" as const) : gapItem.status,
			}),
		);
		const deps = createWorkflowDeps({
			documentUpdate,
			recordAutomationRun,
			sourceProfile: profile,
		});

		const result = await executeGapQueueAutomationWithDeps({ limit: 10 }, deps);

		expect(result.scanned).toBe(1);
		expect(result.succeeded).toBe(1);
		expect(documentUpdate).toHaveBeenCalled();
		expect(recordAutomationRun).toHaveBeenCalledWith(
			gapItem.id,
			expect.objectContaining({ lastRunStatus: "running", incrementAttempts: true }),
		);
		expect(recordAutomationRun).toHaveBeenCalledWith(
			gapItem.id,
			expect.objectContaining({ lastRunStatus: "succeeded" }),
		);
	});

	test("records refusals for private sources", async () => {
		const recordAutomationRun = mock(async (_id: string, data: AutomationRunUpdate) =>
			ok({
				...gapItem,
				lastRunStatus: data.lastRunStatus,
				lastRunAt: new Date("2026-06-22T12:00:00Z"),
				lastRunReason: data.lastRunReason,
			}),
		);
		const deps = createWorkflowDeps({
			documentUpdate: mock(async () => ok({ id: "doc-1" })),
			recordAutomationRun,
			sourceProfile: { ...profile, privateSensitive: true },
		});

		const result = await executeGapQueueAutomationWithDeps({ limit: 10 }, deps);

		expect(result.succeeded).toBe(0);
		expect(result.refused).toBe(1);
		expect(recordAutomationRun).toHaveBeenCalledWith(
			gapItem.id,
			expect.objectContaining({ lastRunStatus: "refused" }),
		);
	});

	test("runs one exact queue item through workflow dependencies", async () => {
		const documentUpdate = mock(async () => ok({ id: "doc-1" }));
		const recordAutomationRun = mock(async (_id: string, data: AutomationRunUpdate) =>
			ok({
				...gapItem,
				lastRunStatus: data.lastRunStatus,
				lastRunAt: new Date("2026-06-22T12:00:00Z"),
				lastRunReason: data.lastRunReason,
				runAttempts: data.incrementAttempts ? 1 : 1,
			}),
		);
		const deps = createWorkflowDeps({
			documentUpdate,
			recordAutomationRun,
			sourceProfile: profile,
		});

		const result = await executeGapQueueAutomationItemWithDeps(gapItem.id, deps);

		expect(result).toMatchObject({ scanned: 1, succeeded: 1, refused: 0 });
		expect(documentUpdate).toHaveBeenCalled();
	});
});

describe("Gap Queue workflow executor", () => {
	test("emits raw indexing for rerun_embeddings gaps", async () => {
		const send = mock(async () => undefined);
		const executor = createWorkflowGapQueueExecutor(createExecutorDeps(makeDocument()), {
			send,
		} as any);

		const result = await executor.run({
			item: { ...gapItem, gapType: "rerun_embeddings" },
			sourceProfile: profile,
		});

		expect(result.ok).toBe(true);
		expect(send).toHaveBeenCalledWith(
			expect.objectContaining({
				name: "pkm/index.requested",
				data: expect.objectContaining({
					documentId: "doc-1",
					scope: "raw",
					force: true,
				}),
			}),
		);
	});

	test("emits Knowledge Assembly for graph and topic rerun gaps", async () => {
		const send = mock(async () => undefined);
		const executor = createWorkflowGapQueueExecutor(
			createExecutorDeps(makeDocument({ htmlContent: "<article>Text</article>" })),
			{ send } as any,
		);

		const result = await executor.run({
			item: { ...gapItem, gapType: "rerun_topic_synthesis" },
			sourceProfile: profile,
		});

		expect(result.ok).toBe(true);
		expect(send).toHaveBeenCalledWith(
			expect.objectContaining({
				name: "pkm/source.ready_for_synthesis",
				data: expect.objectContaining({
					documentId: "doc-1",
					sourceMaterialKind: "html",
					modality: "text",
					force: true,
				}),
			}),
		);
	});

	test("emits media processing for transcript gaps", async () => {
		const send = mock(async () => undefined);
		const executor = createWorkflowGapQueueExecutor(
			createExecutorDeps(makeDocument({ modality: "video", url: "https://youtu.be/video-1" })),
			{ send } as any,
		);

		const result = await executor.run({
			item: { ...gapItem, gapType: "fetch_public_transcript" },
			sourceProfile: { ...profile, origin: "video" as const },
		});

		expect(result.ok).toBe(true);
		expect(send).toHaveBeenCalledWith(
			expect.objectContaining({
				name: "pkm/video.process_requested",
				data: expect.objectContaining({
					documentId: "doc-1",
					videoUrl: "https://youtu.be/video-1",
					force: true,
				}),
			}),
		);
	});

	test("keeps Reader videos deferred to Video Queue without emitting processing", async () => {
		const send = mock(async () => undefined);
		const executor = createWorkflowGapQueueExecutor(
			createExecutorDeps(
				makeDocument({
					modality: "video",
					url: "https://youtu.be/reader-video-1",
					tags: {
						[READER_INGESTION_TAGS.processing]: READER_INGESTION_TAGS.processing,
					},
				}),
			),
			{ send } as any,
		);

		const result = await executor.run({
			item: { ...gapItem, gapType: "fetch_public_transcript" },
			sourceProfile: { ...profile, origin: "video" as const },
		});

		expect(result).toEqual({
			ok: false,
			retryable: false,
			reason:
				"Reader videos are deferred to Video Queue and require an explicit manual processing request.",
		});
		expect(send).not.toHaveBeenCalled();
	});

	test("emits structured document processing for owned document gaps", async () => {
		const send = mock(async () => undefined);
		const executor = createWorkflowGapQueueExecutor(
			createExecutorDeps(
				makeDocument({ modality: "document", url: "https://example.com/source.pdf" }),
			),
			{ send } as any,
		);

		const result = await executor.run({
			item: { ...gapItem, gapType: "parse_owned_document" },
			sourceProfile: { ...profile, origin: "upload" as const },
		});

		expect(result.ok).toBe(true);
		expect(send).toHaveBeenCalledWith(
			expect.objectContaining({
				name: "pkm/document.process_requested",
				data: expect.objectContaining({
					documentId: "doc-1",
					documentUrl: "https://example.com/source.pdf",
					format: "pdf",
					force: true,
				}),
			}),
		);
	});
});

function createWorkflowDeps({
	documentUpdate,
	recordAutomationRun,
	sourceProfile,
}: {
	readonly documentUpdate: ReturnType<typeof mock>;
	readonly recordAutomationRun: ReturnType<typeof mock>;
	readonly sourceProfile: typeof profile;
}): WorkflowDeps {
	return {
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
					updatedAt: new Date("2026-06-22T12:00:00Z"),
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
			findByDocumentIds: mock(async () => ok([sourceProfile])),
			update: mock(async () => ok({ ...sourceProfile, missingMaterial: [] })),
		},
		gapQueueRepo: {
			findById: mock(async () => ok(gapItem)),
			findAll: mock(async () =>
				ok({
					items: [gapItem],
					total: 1,
					limit: 10,
					offset: 0,
					hasMore: false,
				}),
			),
			updateStatus: mock(async () =>
				ok({
					...gapItem,
					status: "resolved" as const,
					resolvedAt: new Date("2026-06-22T12:00:00Z"),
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
						createdAt: new Date("2026-06-22T00:00:00Z"),
						updatedAt: new Date("2026-06-22T00:00:00Z"),
					},
				]),
			),
			createEvent: mock(async (data: NewAutomationEvent) =>
				ok({
					id: "event-1",
					gapQueueItemId: gapItem.id,
					eventType: data.eventType,
					fromStatus: data.fromStatus ?? null,
					toStatus: data.toStatus ?? null,
					reason: data.reason,
					metadata: data.metadata ?? {},
					createdAt: new Date("2026-06-22T12:00:00Z"),
				}),
			),
		},
	} as unknown as WorkflowDeps;
}

function createExecutorDeps(document: ReturnType<typeof makeDocument>): WorkflowDeps {
	return {
		documentRepo: {
			findById: mock(async () => ok(document)),
		},
		readerClient: {
			getDocument: mock(async () => ok(null)),
		},
	} as unknown as WorkflowDeps;
}

function makeDocument(
	overrides: Partial<{
		readonly modality: "text" | "audio" | "image" | "video" | "document";
		readonly url: string;
		readonly htmlContent: string | null;
		readonly tags: Record<string, string>;
	}> = {},
) {
	return {
		id: "doc-1",
		url: overrides.url ?? "https://example.com/article",
		title: "Queued Source",
		author: null,
		source: "example.com",
		category: "article",
		location: "new",
		modality: overrides.modality ?? "text",
		modalityMetadata: null,
		tags: overrides.tags ?? {},
		siteName: "Example",
		wordCount: 100,
		status: "queued",
		summary: null,
		content: "Text",
		htmlContent: overrides.htmlContent ?? null,
		imageUrl: null,
		readingProgress: 0,
		lastError: null,
		savedAt: new Date("2026-06-21T00:00:00Z"),
		publishedAt: null,
		firstOpenedAt: null,
		lastOpenedAt: null,
		processedAt: null,
		createdAt: new Date("2026-06-21T00:00:00Z"),
		updatedAt: new Date("2026-06-22T12:00:00Z"),
	};
}
