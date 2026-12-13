/**
 * Index Document Function Tests
 *
 * Unit tests for executeIndexDocumentWithDeps — both the raw pipeline path
 * and the curated highlights path.
 */

import { describe, expect, mock, test } from "bun:test";
import type {
	IApprovalRepository,
	IDocumentRepository,
} from "@my-second-brain/app/ports/repositories";
import type { IIndexingJobRepository } from "@my-second-brain/clients";
import { estimateTokenCount } from "@my-second-brain/domain";
import { err, ok } from "@my-second-brain/shared/result";
import type { WorkerDeps } from "../deps.ts";
import { executeIndexDocumentWithDeps } from "../inngest/functions/index-document.ts";

// =============================================================================
// Helpers
// =============================================================================

/** Cast bun mock call args to typed event payload (avoids repeating `as unknown` casts) */
type InngestCall = { name: string; data: Record<string, unknown> };
function inngestCalls(m: ReturnType<typeof mock>): Array<[InngestCall]> {
	return m.mock.calls as unknown as Array<[InngestCall]>;
}

// =============================================================================
// Test Fixtures
// =============================================================================

const DOC_ID = "doc-test-123";
const CORR_ID = "00000000-0000-0000-0000-000000000001";
const JOB_ID = "job-uuid-abc";

const FAKE_JOB = {
	id: JOB_ID,
	documentId: DOC_ID,
	scope: "raw" as const,
	status: "pending" as const,
	priority: 0,
	totalChunks: null,
	processedChunks: 0,
	cachedChunks: 0,
	errorMessage: null,
	errorStack: null,
	retryCount: 0,
	maxRetries: 3,
	correlationId: CORR_ID,
	createdAt: new Date(),
	startedAt: null,
	completedAt: null,
};

const FAKE_APPROVAL = {
	id: "approval-1",
	documentId: DOC_ID,
	proposalId: "proposal-1",
	candidateIndex: 0,
	originalText: "This is a test highlight",
	editedText: null,
	status: "approved" as const,
	annotatorNotes: null,
	readwiseHighlightId: null,
	decidedAt: new Date(),
	publishedAt: new Date(),
	createdAt: new Date(),
};

const FAKE_DOC_TEXT_WITH_IMAGES = {
	id: DOC_ID,
	url: "https://example.com/article",
	title: "Test Article",
	author: null,
	source: "reader",
	category: "article" as const,
	location: "archive" as const,
	modality: "text" as const,
	modalityMetadata: null,
	tags: {},
	siteName: null,
	wordCount: 500,
	status: "committed" as const,
	summary: null,
	content: null,
	htmlContent:
		"<p>Introduction paragraph with enough text to qualify as nearby context for images.</p>" +
		'<img src="https://example.com/image1.png" alt="diagram"><p>More text after image.</p>',
	imageUrl: null,
	readingProgress: 1,
	lastError: null,
	savedAt: new Date(),
	publishedAt: null,
	firstOpenedAt: null,
	lastOpenedAt: null,
	processedAt: null,
	createdAt: new Date(),
	updatedAt: new Date(),
};

const FAKE_DOC_TEXT_NO_IMAGES = {
	...FAKE_DOC_TEXT_WITH_IMAGES,
	htmlContent: "<p>Plain text content with no images at all.</p>",
};

const FAKE_DOC_AUDIO = {
	...FAKE_DOC_TEXT_WITH_IMAGES,
	modality: "audio" as const,
};

const FAKE_DOC_WITH_IMPORTED_HIGHLIGHTS = {
	...FAKE_DOC_TEXT_NO_IMAGES,
	source: "snipd",
	category: "podcast" as const,
	modalityMetadata: {
		readwiseHighlights: [
			{
				id: "rw-123",
				text: "A user-selected podcast insight.",
				rawText: "1min Snip\n\nTranscript:\nA user-selected podcast insight.",
				note: "My note",
				startSec: 204,
				location: 204,
				locationType: "time_offset",
				url: "https://share.snipd.com/snip/rw-123",
				highlightedAt: "2024-01-15T00:00:00.000Z",
				tags: ["architecture"],
				origin: "user_highlight",
			},
		],
	},
};

// =============================================================================
// Mock Factory
// =============================================================================

function makeMockJobRepo(
	overrides?: Partial<Record<keyof IIndexingJobRepository, ReturnType<typeof mock>>>,
) {
	return {
		create: mock(() => Promise.resolve(ok(FAKE_JOB))),
		getById: mock(() => Promise.resolve(ok(null))),
		getByDocumentId: mock(() => Promise.resolve(ok([]))),
		getLatestForDocument: mock(() => Promise.resolve(ok(null))),
		list: mock(() =>
			Promise.resolve(ok({ items: [], total: 0, limit: 10, offset: 0, hasMore: false })),
		),
		updateStatus: mock(() => Promise.resolve(ok(FAKE_JOB))),
		updateProgress: mock(() => Promise.resolve(ok(FAKE_JOB))),
		markStarted: mock(() => Promise.resolve(ok(FAKE_JOB))),
		markCompleted: mock(() => Promise.resolve(ok(FAKE_JOB))),
		markFailed: mock(() => Promise.resolve(ok(FAKE_JOB))),
		incrementRetry: mock(() => Promise.resolve(ok(FAKE_JOB))),
		getNextPending: mock(() => Promise.resolve(ok(null))),
		getRetryableJobs: mock(() => Promise.resolve(ok([]))),
		delete: mock(() => Promise.resolve(ok(undefined))),
		deleteCompletedOlderThan: mock(() => Promise.resolve(ok(0))),
		...overrides,
	};
}

function makeMockApprovalRepo(approvals: Array<Record<string, unknown>> = []): IApprovalRepository {
	return {
		findById: mock(() => Promise.resolve(ok(null))),
		findByProposalId: mock(() => Promise.resolve(ok([]))),
		findByDocumentId: mock(() =>
			Promise.resolve(ok(approvals as unknown as (typeof FAKE_APPROVAL)[])),
		),
		findPendingByDocumentId: mock(() => Promise.resolve(ok([]))),
		findAll: mock(() =>
			Promise.resolve(ok({ items: [], total: 0, limit: 10, offset: 0, hasMore: false })),
		),
		create: mock(() => Promise.resolve(ok(FAKE_APPROVAL))),
		createMany: mock(() => Promise.resolve(ok([]))),
		update: mock(() => Promise.resolve(ok(null))),
		approve: mock(() => Promise.resolve(ok(null))),
		reject: mock(() => Promise.resolve(ok(null))),
		markPublished: mock(() => Promise.resolve(ok(null))),
		delete: mock(() => Promise.resolve(ok(false))),
		countByStatus: mock(() =>
			Promise.resolve(ok({ pending: 0, approved: 0, rejected: 0, edited: 0 })),
		),
	} as unknown as IApprovalRepository;
}

function makeMockDocumentRepo(doc: Record<string, unknown> | null = null): IDocumentRepository {
	return {
		findById: mock(() =>
			Promise.resolve(ok(doc as unknown as typeof FAKE_DOC_TEXT_WITH_IMAGES | null)),
		),
	} as unknown as IDocumentRepository;
}

function createMockDeps(overrides: Partial<WorkerDeps> = {}): WorkerDeps {
	const mockSend = mock(() => Promise.resolve());

	return {
		documentRepo: makeMockDocumentRepo(FAKE_DOC_TEXT_WITH_IMAGES),
		approvalRepo: makeMockApprovalRepo([]),
		indexingJobRepo: makeMockJobRepo(),
		pipeline: {
			process: mock(() =>
				Promise.resolve(
					ok({
						metrics: {
							totalChunks: 9,
							cachedChunks: 2,
							totalTokens: 1500,
							durationMs: 800,
						},
					}),
				),
			),
		} as unknown as WorkerDeps["pipeline"],
		inngest: { send: mockSend } as unknown as WorkerDeps["inngest"],
		deepgramClient: {} as WorkerDeps["deepgramClient"],
		geminiVisionClient: {} as WorkerDeps["geminiVisionClient"],
		cohereEmbeddingClient: {} as WorkerDeps["cohereEmbeddingClient"],
		voyageMultimodalEmbeddingClient: {} as WorkerDeps["voyageMultimodalEmbeddingClient"],
		reductoClient: {} as WorkerDeps["reductoClient"],
		videoClient: {} as WorkerDeps["videoClient"],
		sourceAssetRepo: {
			upsertAssets: mock(() => Promise.resolve(ok([]))),
			findAssetsByDocumentId: mock(() => Promise.resolve(ok([]))),
			deleteAssetsByDocumentId: mock(() => Promise.resolve(ok(0))),
			upsertVideoScenes: mock(() => Promise.resolve(ok([]))),
			findVideoScenesByDocumentId: mock(() => Promise.resolve(ok([]))),
			deleteVideoScenesByDocumentId: mock(() => Promise.resolve(ok(0))),
		} as unknown as WorkerDeps["sourceAssetRepo"],
		assetStorage: {
			put: mock(() =>
				Promise.resolve(
					ok({
						storageKey: "documents/test/asset.png",
						contentType: "image/png",
						sizeBytes: 4,
						checksum: "abcd",
					}),
				),
			),
		} as unknown as WorkerDeps["assetStorage"],
		voyageEmbeddingClient: {
			embedBatch: mock(() =>
				Promise.resolve(
					ok({
						embeddings: [{ vector: [0.1, 0.2, 0.3], model: "voyage-4-large", dimensions: 3 }],
						model: "voyage-4-large",
						totalTokens: 10,
					}),
				),
			),
		} as unknown as WorkerDeps["voyageEmbeddingClient"],
		qdrantClient: {
			upsertBatch: mock(() => Promise.resolve(ok(undefined))),
		} as unknown as WorkerDeps["qdrantClient"],
		...overrides,
	} as WorkerDeps;
}

// =============================================================================
// Tests: Skip / Already-Indexed
// =============================================================================

describe("executeIndexDocumentWithDeps — skip logic", () => {
	test("should skip when job already completed and force=false", async () => {
		const deps = createMockDeps({
			indexingJobRepo: makeMockJobRepo({
				getLatestForDocument: mock(() => Promise.resolve(ok({ ...FAKE_JOB, status: "completed" }))),
			}),
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: false, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("skipped");
		expect(result.documentId).toBe(DOC_ID);
	});

	test("should NOT skip when force=true even if already completed", async () => {
		const deps = createMockDeps({
			indexingJobRepo: makeMockJobRepo({
				getLatestForDocument: mock(() => Promise.resolve(ok({ ...FAKE_JOB, status: "completed" }))),
			}),
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("completed");
	});

	test("should proceed when no previous job exists", async () => {
		const deps = createMockDeps();

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: false, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("completed");
	});

	test("should return failed when job create fails", async () => {
		const deps = createMockDeps({
			indexingJobRepo: makeMockJobRepo({
				create: mock(() =>
					Promise.resolve(err({ code: "QUERY_ERROR" as const, message: "DB down" })),
				),
				getLatestForDocument: mock(() => Promise.resolve(ok(null))),
			}),
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: false, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("failed");
		expect(result.error).toContain("DB down");
	});
});

// =============================================================================
// Tests: Raw Scope
// =============================================================================

describe("executeIndexDocumentWithDeps — scope: raw", () => {
	test("should run pipeline and return metrics on success", async () => {
		const deps = createMockDeps();

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("completed");
		expect(result.scope).toBe("raw");
		expect(result.metrics?.totalChunks).toBe(9);
		expect(result.metrics?.cachedChunks).toBe(2);
	});

	test("should call pipeline.process with documentId and jobId", async () => {
		const processMock = mock(() =>
			Promise.resolve(
				ok({
					metrics: { totalChunks: 5, cachedChunks: 0, totalTokens: 800, durationMs: 300 },
				}),
			),
		);
		const deps = createMockDeps({
			pipeline: { process: processMock } as unknown as WorkerDeps["pipeline"],
		});

		await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(processMock).toHaveBeenCalledTimes(1);
		const [calledDocId, calledJobId] = processMock.mock.calls[0] as unknown as [string, string];
		expect(calledDocId).toBe(DOC_ID);
		expect(typeof calledJobId).toBe("string"); // UUID from job create
	});

	test("should emit pkm/index.completed with chunkCount after raw index", async () => {
		const sendMock = mock(() => Promise.resolve());
		const deps = createMockDeps({
			inngest: { send: sendMock } as unknown as WorkerDeps["inngest"],
			// No images in doc → no embedded_images event
			documentRepo: makeMockDocumentRepo(FAKE_DOC_TEXT_NO_IMAGES),
		});

		await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: true, correlationId: CORR_ID },
			deps,
		);

		const completedCall = inngestCalls(sendMock).find((c) => c[0].name === "pkm/index.completed");
		expect(completedCall).toBeDefined();
		expect(completedCall?.[0].data["chunkCount"]).toBe(9);
		expect(completedCall?.[0].data["scope"]).toBe("raw");
		expect(completedCall?.[0].data["highlightCount"]).toBe(0);
	});

	test("should emit embedded_images event for text doc with images", async () => {
		const sendMock = mock(() => Promise.resolve());
		const deps = createMockDeps({
			inngest: { send: sendMock } as unknown as WorkerDeps["inngest"],
			documentRepo: makeMockDocumentRepo(FAKE_DOC_TEXT_WITH_IMAGES),
		});

		await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: true, correlationId: CORR_ID },
			deps,
		);

		const imagesCall = inngestCalls(sendMock).find(
			(c) => c[0].name === "pkm/embedded_images.process_requested",
		);
		expect(imagesCall).toBeDefined();
		expect(imagesCall?.[0].data["documentId"]).toBe(DOC_ID);
		expect((imagesCall?.[0].data["images"] as unknown[]).length).toBeGreaterThan(0);
	});

	test("should NOT emit embedded_images event for text doc without images", async () => {
		const sendMock = mock(() => Promise.resolve());
		const deps = createMockDeps({
			inngest: { send: sendMock } as unknown as WorkerDeps["inngest"],
			documentRepo: makeMockDocumentRepo(FAKE_DOC_TEXT_NO_IMAGES),
		});

		await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: true, correlationId: CORR_ID },
			deps,
		);

		const imagesCall = inngestCalls(sendMock).find(
			(c) => c[0].name === "pkm/embedded_images.process_requested",
		);
		expect(imagesCall).toBeUndefined();
	});

	test("should NOT emit embedded_images event for non-text documents", async () => {
		const sendMock = mock(() => Promise.resolve());
		const deps = createMockDeps({
			inngest: { send: sendMock } as unknown as WorkerDeps["inngest"],
			documentRepo: makeMockDocumentRepo(FAKE_DOC_AUDIO),
		});

		await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: true, correlationId: CORR_ID },
			deps,
		);

		const imagesCall = inngestCalls(sendMock).find(
			(c) => c[0].name === "pkm/embedded_images.process_requested",
		);
		expect(imagesCall).toBeUndefined();
	});

	test("should mark job failed when pipeline fails", async () => {
		const markFailedMock = mock(() => Promise.resolve(ok(FAKE_JOB)));
		const deps = createMockDeps({
			indexingJobRepo: makeMockJobRepo({ markFailed: markFailedMock }),
			pipeline: {
				process: mock(() =>
					Promise.resolve(err({ code: "PIPELINE_ERROR" as const, message: "chunking failed" })),
				),
			} as unknown as WorkerDeps["pipeline"],
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "raw", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("failed");
		expect(result.error).toContain("chunking failed");
		expect(markFailedMock).toHaveBeenCalledTimes(1);
		const failArgs = markFailedMock.mock.calls[0] as unknown as [string, string, string?];
		expect(failArgs[1]).toContain("chunking failed");
	});
});

// =============================================================================
// Tests: Curated Scope
// =============================================================================

describe("executeIndexDocumentWithDeps — scope: curated", () => {
	test("should embed and upsert approved highlights", async () => {
		const upsertMock = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([FAKE_APPROVAL]),
			qdrantClient: { upsertBatch: upsertMock } as unknown as WorkerDeps["qdrantClient"],
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("completed");
		expect(result.scope).toBe("curated");
		expect(result.highlightCount).toBe(1);
		expect(upsertMock).toHaveBeenCalledTimes(1);
	});

	test("should NOT run raw pipeline for curated scope", async () => {
		const processMock = mock(() => Promise.resolve(ok({ metrics: {} })));
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([FAKE_APPROVAL]),
			pipeline: { process: processMock } as unknown as WorkerDeps["pipeline"],
		});

		await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(processMock).not.toHaveBeenCalled();
	});

	test("should use editedText over originalText for edited approvals", async () => {
		const editedApproval = {
			...FAKE_APPROVAL,
			status: "edited" as const,
			editedText: "Edited version",
		};
		const embedMock = mock(() =>
			Promise.resolve(
				ok({
					embeddings: [{ vector: [0.5, 0.6], model: "voyage-4-large", dimensions: 2 }],
					model: "voyage-4-large",
					totalTokens: 5,
				}),
			),
		);
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([editedApproval]),
			voyageEmbeddingClient: {
				embedBatch: embedMock,
			} as unknown as WorkerDeps["voyageEmbeddingClient"],
		});

		await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(embedMock).toHaveBeenCalledTimes(1);
		const embedArgs = embedMock.mock.calls[0] as unknown as [string[]];
		const texts = embedArgs[0];
		expect(texts[0]).toBe("Edited version");
	});

	test("should include approved and edited highlights, exclude rejected and pending", async () => {
		const approvedApproval = { ...FAKE_APPROVAL, id: "a1", status: "approved" as const };
		const editedApproval = {
			...FAKE_APPROVAL,
			id: "a2",
			status: "edited" as const,
			editedText: "Edited",
		};
		const rejectedApproval = { ...FAKE_APPROVAL, id: "a3", status: "rejected" as const };
		const pendingApproval = { ...FAKE_APPROVAL, id: "a4", status: "pending" as const };

		const embedMock = mock(() =>
			Promise.resolve(
				ok({
					embeddings: [
						{ vector: [0.1, 0.2], model: "voyage-4-large", dimensions: 2 },
						{ vector: [0.3, 0.4], model: "voyage-4-large", dimensions: 2 },
					],
					model: "voyage-4-large",
					totalTokens: 10,
				}),
			),
		);
		const upsertMock = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([
				approvedApproval,
				editedApproval,
				rejectedApproval,
				pendingApproval,
			]),
			voyageEmbeddingClient: {
				embedBatch: embedMock,
			} as unknown as WorkerDeps["voyageEmbeddingClient"],
			qdrantClient: { upsertBatch: upsertMock } as unknown as WorkerDeps["qdrantClient"],
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		// Only approved + edited = 2
		expect(result.highlightCount).toBe(2);
		const textsArgs = embedMock.mock.calls[0] as unknown as [string[]];
		const textsArg = textsArgs[0];
		expect(textsArg.length).toBe(2);
	});

	test("should pace curated highlight batches below reduced Voyage token limits", async () => {
		const approvals = Array.from({ length: 4 }, (_, index) => ({
			...FAKE_APPROVAL,
			id: `approval-${index}`,
			candidateIndex: index,
			originalText: `Highlight ${index}. ${"word ".repeat(1_800)}`,
		}));
		const embedMock = mock((texts: readonly string[]) =>
			Promise.resolve(
				ok({
					embeddings: texts.map(() => ({
						vector: [0.1, 0.2],
						model: "voyage-4-large",
						dimensions: 2,
					})),
					model: "voyage-4-large",
					totalTokens: texts.reduce((total, text) => total + estimateTokenCount(text), 0),
				}),
			),
		);
		const wait = mock(async () => {});
		const upsertMock = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo(approvals),
			voyageEmbeddingClient: {
				embedBatch: embedMock,
			} as unknown as WorkerDeps["voyageEmbeddingClient"],
			qdrantClient: { upsertBatch: upsertMock } as unknown as WorkerDeps["qdrantClient"],
		});

		const result = await executeIndexDocumentWithDeps(
			{
				documentId: DOC_ID,
				scope: "curated",
				force: true,
				correlationId: CORR_ID,
				wait,
			},
			deps,
		);

		expect(result.status).toBe("completed");
		expect(result.highlightCount).toBe(4);
		expect(embedMock.mock.calls.length).toBeGreaterThan(1);
		for (const call of embedMock.mock.calls as unknown as Array<[readonly string[]]>) {
			expect(
				call[0].reduce((total, text) => total + estimateTokenCount(text), 0),
			).toBeLessThanOrEqual(6_000);
		}
		expect(wait).toHaveBeenCalledTimes(embedMock.mock.calls.length - 1);
		expect(wait).toHaveBeenCalledWith(61_000);
		expect(upsertMock).toHaveBeenCalledTimes(1);
	});

	test("should return 0 highlights when no approvals exist", async () => {
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([]),
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("completed");
		expect(result.highlightCount).toBe(0);
	});

	test("should fail the indexing job when highlight repositories are unavailable", async () => {
		const markFailed = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			approvalRepo: {
				findByDocumentId: mock(() =>
					Promise.resolve(err({ code: "DATABASE_ERROR", message: "offline" })),
				),
			} as unknown as WorkerDeps["approvalRepo"],
			indexingJobRepo: {
				...createMockDeps().indexingJobRepo,
				markFailed,
			} as unknown as WorkerDeps["indexingJobRepo"],
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("failed");
		expect(result.error).toBe("Failed to load generated highlights: offline");
		expect(markFailed).toHaveBeenCalled();
	});

	test("should embed imported Readwise podcast highlights without approvals", async () => {
		const upsertMock = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			documentRepo: makeMockDocumentRepo(FAKE_DOC_WITH_IMPORTED_HIGHLIGHTS),
			approvalRepo: makeMockApprovalRepo([]),
			qdrantClient: { upsertBatch: upsertMock } as unknown as WorkerDeps["qdrantClient"],
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.highlightCount).toBe(1);
		const points = (
			upsertMock.mock.calls[0] as unknown as [
				Array<{ id: string; payload: Record<string, unknown> }>,
			]
		)[0];
		expect(points[0]?.payload).toMatchObject({
			pointType: "highlight",
			highlightId: "rw-123",
			text: "A user-selected podcast insight.",
			tags: ["user_highlight", "readwise", "architecture"],
			metadata: {
				origin: "user_highlight",
				readwiseHighlightId: "rw-123",
				note: "My note",
				startSec: 204,
				sourceUrl: "https://share.snipd.com/snip/rw-123",
			},
		});
	});

	test("should keep generated and imported highlights as separate vector records", async () => {
		const upsertMock = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			documentRepo: makeMockDocumentRepo(FAKE_DOC_WITH_IMPORTED_HIGHLIGHTS),
			approvalRepo: makeMockApprovalRepo([FAKE_APPROVAL]),
			voyageEmbeddingClient: {
				embedBatch: mock(() =>
					Promise.resolve(
						ok({
							embeddings: [
								{ vector: [0.1, 0.2], model: "voyage-4-large", dimensions: 2 },
								{ vector: [0.3, 0.4], model: "voyage-4-large", dimensions: 2 },
							],
							model: "voyage-4-large",
							totalTokens: 12,
						}),
					),
				),
			} as unknown as WorkerDeps["voyageEmbeddingClient"],
			qdrantClient: { upsertBatch: upsertMock } as unknown as WorkerDeps["qdrantClient"],
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.highlightCount).toBe(2);
		const points = (
			upsertMock.mock.calls[0] as unknown as [
				Array<{ id: string; payload: { metadata?: Record<string, unknown> } }>,
			]
		)[0];
		expect(new Set(points.map((point) => point.payload.metadata?.["origin"]))).toEqual(
			new Set(["system_highlight", "user_highlight"]),
		);
		expect(new Set(points.map((point) => point.id)).size).toBe(2);
	});

	test("should collapse repeated generated highlight text across reruns", async () => {
		const upsertMock = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([
				FAKE_APPROVAL,
				{
					...FAKE_APPROVAL,
					id: "approval-rerun",
					originalText: `  ${FAKE_APPROVAL.originalText.replaceAll(" ", "   ")}  `,
				},
			]),
			qdrantClient: { upsertBatch: upsertMock } as unknown as WorkerDeps["qdrantClient"],
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.highlightCount).toBe(1);
		const points = (upsertMock.mock.calls[0] as unknown as [readonly unknown[]])[0];
		expect(points).toHaveLength(1);
	});

	test("should fail retryably when curated highlight embedding fails", async () => {
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([FAKE_APPROVAL]),
			voyageEmbeddingClient: {
				embedBatch: mock(() =>
					Promise.resolve(
						err({
							code: "EMBEDDING_ERROR" as const,
							message: "quota exceeded",
							model: "voyage-4-large",
						}),
					),
				),
			} as unknown as WorkerDeps["voyageEmbeddingClient"],
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("failed");
		expect(result.error).toBe("Failed to embed curated highlights: quota exceeded");
	});

	test("should fail retryably when curated highlight upsert fails", async () => {
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([FAKE_APPROVAL]),
			qdrantClient: {
				upsertBatch: mock(() =>
					Promise.resolve(
						err({ code: "CONNECTION_ERROR" as const, message: "Qdrant unreachable" }),
					),
				),
			} as unknown as WorkerDeps["qdrantClient"],
		});

		const result = await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		expect(result.status).toBe("failed");
		expect(result.error).toBe("Failed to store curated highlights: Qdrant unreachable");
	});

	test("should emit pkm/index.completed with highlightCount", async () => {
		const sendMock = mock(() => Promise.resolve());
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([FAKE_APPROVAL]),
			inngest: { send: sendMock } as unknown as WorkerDeps["inngest"],
		});

		await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		const completedCall = inngestCalls(sendMock).find((c) => c[0].name === "pkm/index.completed");
		expect(completedCall).toBeDefined();
		expect(completedCall?.[0].data["scope"]).toBe("curated");
		expect(completedCall?.[0].data["highlightCount"]).toBe(1);
		expect(completedCall?.[0].data["chunkCount"]).toBe(0);
	});

	test("should not persist non-UUID correlation IDs to indexing_jobs", async () => {
		const createMock = mock(() => Promise.resolve(ok(FAKE_JOB)));
		const sendMock = mock(() => Promise.resolve());
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([FAKE_APPROVAL]),
			indexingJobRepo: makeMockJobRepo({ create: createMock }),
			inngest: { send: sendMock } as unknown as WorkerDeps["inngest"],
		});

		const result = await executeIndexDocumentWithDeps(
			{
				documentId: DOC_ID,
				scope: "curated",
				force: true,
				correlationId: "corr_mr63koa2_l73iuwy",
			},
			deps,
		);

		expect(result.status).toBe("completed");
		const createArgs = createMock.mock.calls[0] as unknown as [Record<string, unknown>];
		expect(createArgs[0]["correlationId"]).toBeUndefined();

		const completedCall = inngestCalls(sendMock).find((c) => c[0].name === "pkm/index.completed");
		expect(completedCall?.[0].data["metadata"]).toMatchObject({
			correlationId: "corr_mr63koa2_l73iuwy",
		});
	});

	test("should store highlight with correct Qdrant payload shape", async () => {
		const upsertMock = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			approvalRepo: makeMockApprovalRepo([FAKE_APPROVAL]),
			qdrantClient: { upsertBatch: upsertMock } as unknown as WorkerDeps["qdrantClient"],
		});

		await executeIndexDocumentWithDeps(
			{ documentId: DOC_ID, scope: "curated", force: true, correlationId: CORR_ID },
			deps,
		);

		type Point = {
			id: string;
			vector: number[];
			payload: Record<string, unknown>;
			sparseVector?: { indices: readonly number[]; values: readonly number[] };
		};
		const upsertCallArgs = upsertMock.mock.calls[0] as unknown as [Point[]];
		const points = upsertCallArgs[0];
		expect(points.length).toBe(1);

		const point = points[0];
		if (point === undefined) {
			throw new Error("Expected one highlight vector point");
		}
		expect(typeof point.id).toBe("string");
		expect(point.vector.length).toBeGreaterThan(0);
		expect(point.payload["pointType"]).toBe("highlight");
		expect(point.payload["documentId"]).toBe(DOC_ID);
		expect(point.payload["highlightId"]).toBe("approval-1");
		expect(point.payload["text"]).toBe("This is a test highlight");
		expect(point.payload["tokenCount"]).toBe(estimateTokenCount("This is a test highlight"));
		expect(point.payload["createdAt"]).toBeInstanceOf(Date);
		expect(point.sparseVector?.indices.length).toBeGreaterThan(0);
		expect(point.sparseVector?.values.length).toBe(point.sparseVector?.indices.length);
	});
});
