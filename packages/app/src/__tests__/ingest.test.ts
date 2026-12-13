import { describe, expect, mock, test } from "bun:test";
import { SourceProfileCompleteness, summarizeCorpusCoverageCounts } from "@my-second-brain/domain";
import { err, ok } from "@my-second-brain/shared";
import type { IReaderClient, ReaderDocument } from "../ports/reader.ts";
import type {
	Document,
	IDocumentRepository,
	IEventRepository,
	ISourceProfileRepository,
	NewDocument,
	NewSourceProfile,
} from "../ports/repositories.ts";
import {
	type IngestDeps,
	READER_INGESTION_TAGS,
	getIngestStats,
	ingestDocuments,
	syncDocument,
} from "../use-cases/ingest.ts";

// =============================================================================
// Mock Data
// =============================================================================

const mockReaderDoc: ReaderDocument = {
	id: "doc-1",
	url: "https://example.com/article",
	sourceUrl: null,
	rawSourceUrl: null,
	title: "Test Article",
	author: "Test Author",
	source: "example.com",
	category: "article",
	location: "new",
	tags: { topic: "testing" },
	siteName: "Example",
	wordCount: 1000,
	createdAt: new Date("2024-01-01"),
	updatedAt: new Date("2024-01-02"),
	publishedDate: new Date("2024-01-01"),
	summary: "A test summary",
	imageUrl: "https://example.com/image.jpg",
	content: "This is the article content.",
	htmlContent: "<p>This is the article content.</p>",
	readingProgress: 0,
	firstOpenedAt: null,
	lastOpenedAt: null,
	savedAt: new Date("2024-01-01"),
	lastMovedAt: new Date("2024-01-02"),
	notes: null,
	parentId: null,
};

const mockDbDoc: Document = {
	id: "doc-1",
	url: "https://example.com/article",
	title: "Test Article",
	author: "Test Author",
	source: "example.com",
	category: "article",
	location: "new",
	modality: "text",
	modalityMetadata: null,
	tags: { topic: "testing" },
	siteName: "Example",
	wordCount: 1000,
	status: "queued",
	summary: "A test summary",
	content: "This is the article content.",
	htmlContent: "<p>This is the article content.</p>",
	imageUrl: "https://example.com/image.jpg",
	readingProgress: 0,
	lastError: null,
	savedAt: new Date("2024-01-01"),
	publishedAt: new Date("2024-01-01"),
	firstOpenedAt: null,
	lastOpenedAt: null,
	processedAt: null,
	createdAt: new Date("2024-01-01"),
	updatedAt: new Date("2024-01-02"),
};

const awaitingApprovalStatus = "awaiting_approval" as const;

function mockReaderDocWithTags(tags: readonly string[]): ReaderDocument {
	return {
		...mockReaderDoc,
		tags: Object.fromEntries(tags.map((tag) => [tag, tag])),
	};
}

// =============================================================================
// Mock Factories
// =============================================================================

function createMockReaderClient(): IReaderClient {
	return {
		listDocuments: mock(() =>
			Promise.resolve(
				ok({
					documents: [mockReaderDoc],
					nextCursor: null,
					count: 1,
				}),
			),
		),
		fetchAllDocuments: mock(() => Promise.resolve(ok([mockReaderDoc]))),
		getDocument: mock(() => Promise.resolve(ok(mockReaderDoc))),
		updateDocument: mock(() => Promise.resolve(ok(mockReaderDoc))),
		archiveDocument: mock(() => Promise.resolve(ok(mockReaderDoc))),
		deleteDocument: mock(() => Promise.resolve(ok(true))),
	};
}

function createMockDocumentRepo(): IDocumentRepository {
	return {
		findById: mock(() => Promise.resolve(ok(null))),
		findAll: mock(() =>
			Promise.resolve(
				ok({
					items: [],
					total: 0,
					limit: 10,
					offset: 0,
					hasMore: false,
				}),
			),
		),
		findByStatus: mock(() =>
			Promise.resolve(
				ok({
					items: [],
					total: 0,
					limit: 10,
					offset: 0,
					hasMore: false,
				}),
			),
		),
		findQueued: mock(() => Promise.resolve(ok([]))),
		create: mock((data: NewDocument) => Promise.resolve(ok({ ...mockDbDoc, ...data }))),
		createMany: mock(() => Promise.resolve(ok([mockDbDoc]))),
		update: mock(() => Promise.resolve(ok(mockDbDoc))),
		updateStatus: mock(() => Promise.resolve(ok(mockDbDoc))),
		updateProcessingStatus: mock(() => Promise.resolve(ok(mockDbDoc))),
		updateModalityMetadata: mock(() => Promise.resolve(ok(mockDbDoc))),
		delete: mock(() => Promise.resolve(ok(true))),
		countByStatus: mock(() =>
			Promise.resolve(
				ok({
					queued: 5,
					proposing: 0,
					[awaitingApprovalStatus]: 2,
					committed: 10,
					skipped: 1,
					error: 0,
				}),
			),
		),
		countByProcessingStatus: mock(() =>
			Promise.resolve(ok({ queued: 3, processing: 1, completed: 14, failed: 0 })),
		),
	};
}

function createMockEventRepo(): IEventRepository {
	return {
		findById: mock(() => Promise.resolve(ok(null))),
		findByCorrelationId: mock(() => Promise.resolve(ok([]))),
		findUnprocessed: mock(() => Promise.resolve(ok([]))),
		create: mock(() =>
			Promise.resolve(
				ok({
					id: "event-1",
					type: "document_ingested" as const,
					payload: {},
					correlationId: null,
					causationId: null,
					processedAt: null,
					createdAt: new Date(),
				}),
			),
		),
		createMany: mock(() => Promise.resolve(ok([]))),
		markProcessed: mock(() => Promise.resolve(ok(null))),
		delete: mock(() => Promise.resolve(ok(true))),
	};
}

function createMockSourceProfileRepo(): ISourceProfileRepository {
	return {
		findById: mock(() => Promise.resolve(ok(null))),
		findByDocumentId: mock(() => Promise.resolve(ok(null))),
		findByDocumentIds: mock(() => Promise.resolve(ok([]))),
		findAll: mock(() =>
			Promise.resolve(ok({ items: [], total: 0, limit: 10, offset: 0, hasMore: false })),
		),
		create: mock((data: NewSourceProfile) =>
			Promise.resolve(
				ok({ id: "source-profile-1", ...data, createdAt: new Date(), updatedAt: new Date() }),
			),
		),
		upsertForDocument: mock((data: NewSourceProfile) =>
			Promise.resolve(
				ok({ id: "source-profile-1", ...data, createdAt: new Date(), updatedAt: new Date() }),
			),
		),
		update: mock(() => Promise.resolve(ok(null))),
		deleteByDocumentId: mock(() => Promise.resolve(ok(true))),
		countByCompleteness: mock(() =>
			Promise.resolve(
				ok({
					[SourceProfileCompleteness.Complete]: 0,
					[SourceProfileCompleteness.Partial]: 0,
					[SourceProfileCompleteness.TranscriptOnly]: 0,
					[SourceProfileCompleteness.MetadataOnly]: 0,
					[SourceProfileCompleteness.MissingSource]: 0,
					[SourceProfileCompleteness.Unknown]: 0,
				}),
			),
		),
		getCoverageSummary: mock(() =>
			Promise.resolve(
				ok(
					summarizeCorpusCoverageCounts({
						totalSources: 0,
						byCompleteness: {},
						byOrigin: {},
						byTrust: {},
						synthesisAllowedSources: 0,
					}),
				),
			),
		),
	};
}

function createDeps(overrides: Partial<IngestDeps> = {}): IngestDeps {
	return {
		readerClient: createMockReaderClient(),
		documentRepo: createMockDocumentRepo(),
		eventRepo: createMockEventRepo(),
		...overrides,
	};
}

// =============================================================================
// Tests
// =============================================================================

describe("ingestDocuments", () => {
	test("inserts new documents from Reader", async () => {
		const deps = createDeps();

		const result = await ingestDocuments(
			{
				locations: ["new"],
				withHtmlContent: true,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.inserted).toBe(1);
			expect(result.value.updated).toBe(0);
			expect(result.value.total).toBe(1);
			expect(result.value.insertedIds).toContain("doc-1");
		}

		expect(deps.readerClient.fetchAllDocuments).toHaveBeenCalled();
		expect(deps.documentRepo.create).toHaveBeenCalled();
		expect(deps.eventRepo.create).toHaveBeenCalled();
	});

	test("uses Reader sourceUrl for video storage and downstream routing", async () => {
		const videoDoc: ReaderDocument = {
			...mockReaderDoc,
			id: "video-doc-1",
			url: "https://read.readwise.io/read/video-doc-1",
			sourceUrl: "https://www.youtube.com/watch?v=TV6f2weVgCI",
			title: "Video Document",
			category: "video",
			tags: { [READER_INGESTION_TAGS.manualTrigger]: READER_INGESTION_TAGS.manualTrigger },
			siteName: "YouTube",
		};
		const create = mock((data: NewDocument) => Promise.resolve(ok({ ...mockDbDoc, ...data })));
		const updateDocument = mock((_id: string, options: { tags?: readonly string[] }) =>
			Promise.resolve(
				ok({
					...videoDoc,
					tags: Object.fromEntries((options.tags ?? []).map((tag) => [tag, tag])),
				}),
			),
		);
		const deps = createDeps({
			readerClient: {
				...createMockReaderClient(),
				fetchAllDocuments: mock(() => Promise.resolve(ok([videoDoc]))),
				updateDocument,
			},
			documentRepo: {
				...createMockDocumentRepo(),
				create,
			},
		});

		const result = await ingestDocuments(
			{
				locations: ["new"],
				withHtmlContent: true,
				mode: "manual_tag",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		expect(create).toHaveBeenCalledTimes(1);
		const created = create.mock.calls[0]?.[0];
		expect(created?.url).toBe("https://www.youtube.com/watch?v=TV6f2weVgCI");
		expect(created?.modality).toBe("video");
		if (result.ok) {
			expect(result.value.routableDocs[0]?.url).toBe("https://read.readwise.io/read/video-doc-1");
			expect(result.value.routableDocs[0]?.sourceUrl).toBe(
				"https://www.youtube.com/watch?v=TV6f2weVgCI",
			);
			expect(result.value.routableDocs[0]?.modality).toBe("video");
		}
	});

	test("carries Reader rawSourceUrl for PDF document routing", async () => {
		const pdfDoc: ReaderDocument = {
			...mockReaderDoc,
			id: "pdf-doc-1",
			url: "https://read.readwise.io/read/pdf-doc-1",
			sourceUrl: "https://readwise.io/reader/document_raw_content/466805538",
			rawSourceUrl: "https://s3.amazonaws.com/readwise-reader/report.pdf?signature=temporary",
			title: "Infrastructure Report",
			category: "pdf",
			tags: { [READER_INGESTION_TAGS.manualTrigger]: READER_INGESTION_TAGS.manualTrigger },
			htmlContent: null,
		};
		const updateDocument = mock((_id: string, options: { tags?: readonly string[] }) =>
			Promise.resolve(
				ok({
					...pdfDoc,
					tags: Object.fromEntries((options.tags ?? []).map((tag) => [tag, tag])),
				}),
			),
		);
		const create = mock((data: NewDocument) => Promise.resolve(ok({ ...mockDbDoc, ...data })));
		const deps = createDeps({
			readerClient: {
				...createMockReaderClient(),
				fetchAllDocuments: mock(() => Promise.resolve(ok([pdfDoc]))),
				updateDocument,
			},
			documentRepo: {
				...createMockDocumentRepo(),
				create,
			},
		});

		const result = await ingestDocuments(
			{
				locations: ["new"],
				mode: "manual_tag",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		expect(create).toHaveBeenCalledTimes(1);
		const created = create.mock.calls[0]?.[0];
		expect(created?.url).toBe("https://readwise.io/reader/document_raw_content/466805538");
		expect(created?.modality).toBe("document");
		if (result.ok) {
			expect(result.value.routableDocs[0]?.sourceUrl).toBe(
				"https://readwise.io/reader/document_raw_content/466805538",
			);
			expect(result.value.routableDocs[0]?.rawSourceUrl).toBe(
				"https://s3.amazonaws.com/readwise-reader/report.pdf?signature=temporary",
			);
			expect(result.value.routableDocs[0]?.modality).toBe("document");
		}
	});

	test("creates a complete Reader Source Profile for new documents", async () => {
		const sourceProfileRepo = createMockSourceProfileRepo();
		const deps = createDeps({ sourceProfileRepo });

		const result = await ingestDocuments(
			{
				locations: ["new"],
				withHtmlContent: true,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		expect(sourceProfileRepo.upsertForDocument).toHaveBeenCalled();
		const profile = (sourceProfileRepo.upsertForDocument as ReturnType<typeof mock>).mock
			.calls[0]?.[0] as NewSourceProfile;
		expect(profile.documentId).toBe("doc-1");
		expect(profile.origin).toBe("reader");
		expect(profile.completeness).toBe("complete");
		expect(profile.claimPolicy).toBe("full_synthesis");
		expect(profile.processingPolicy.canUseForSynthesis).toBe(true);
	});

	test("updates existing documents when newer", async () => {
		const deps = createDeps();
		const oldDoc = { ...mockDbDoc, updatedAt: new Date("2024-01-01") };
		(deps.documentRepo.findById as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok(oldDoc)),
		);

		const result = await ingestDocuments(
			{
				locations: ["new"],
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.updated).toBe(1);
			expect(result.value.inserted).toBe(0);
		}

		expect(deps.documentRepo.update).toHaveBeenCalled();
	});

	test("skips unchanged documents", async () => {
		const deps = createDeps();
		const upToDateDoc = { ...mockDbDoc, updatedAt: new Date("2024-01-02") };
		(deps.documentRepo.findById as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok(upToDateDoc)),
		);

		const result = await ingestDocuments(
			{
				locations: ["new"],
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.unchanged).toBe(1);
			expect(result.value.inserted).toBe(0);
			expect(result.value.updated).toBe(0);
		}

		expect(deps.documentRepo.update).not.toHaveBeenCalled();
		expect(deps.documentRepo.create).not.toHaveBeenCalled();
	});

	test("validates locations input", async () => {
		const deps = createDeps();

		const result = await ingestDocuments(
			{
				locations: [],
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("INGEST_VALIDATION_ERROR");
		}
	});

	test("handles Reader API rate limit error", async () => {
		const deps = createDeps();
		(deps.readerClient.fetchAllDocuments as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(
				err({
					code: "READER_RATE_LIMIT" as const,
					message: "Rate limited",
					retryAfterMs: 5000,
				}),
			),
		);

		const result = await ingestDocuments(
			{
				locations: ["new"],
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("READER_RATE_LIMIT");
		}
	});

	test("manual tag mode skips untagged Reader documents", async () => {
		const deps = createDeps();

		const result = await ingestDocuments(
			{
				locations: ["new"],
				mode: "manual_tag",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.skipped).toBe(1);
			expect(result.value.inserted).toBe(0);
			expect(result.value.routableDocs).toEqual([]);
		}
		expect(deps.documentRepo.create).not.toHaveBeenCalled();
	});

	test("manual tag mode ingests trigger-tagged documents and leaves them processing until downstream completion", async () => {
		const taggedDoc = mockReaderDocWithTags([READER_INGESTION_TAGS.manualTrigger, "topic"]);
		const updateDocument = mock((_id: string, options: { tags?: readonly string[] }) =>
			Promise.resolve(ok(mockReaderDocWithTags(options.tags ?? []))),
		);
		const deps = createDeps({
			readerClient: {
				...createMockReaderClient(),
				fetchAllDocuments: mock(() => Promise.resolve(ok([taggedDoc]))),
				updateDocument,
			},
		});

		const result = await ingestDocuments(
			{
				locations: ["new"],
				mode: "manual_tag",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.inserted).toBe(1);
			expect(result.value.tagTransitions).toBe(1);
			expect(result.value.routableDocs[0]?.approvalMode).toBe("direct");
			expect(result.value.routableDocs[0]?.readerFinalTag).toBe(READER_INGESTION_TAGS.manualDone);
			expect(result.value.insertedDocs[0]?.approvalMode).toBe("direct");
			expect(result.value.insertedDocs[0]?.readerFinalTag).toBe(READER_INGESTION_TAGS.manualDone);
		}
		expect(updateDocument).toHaveBeenNthCalledWith(1, "doc-1", {
			tags: ["topic", READER_INGESTION_TAGS.processing],
		});
		expect(updateDocument).toHaveBeenCalledTimes(1);
		expect(deps.documentRepo.updateProcessingStatus).toHaveBeenCalledWith("doc-1", "queued");
	});

	test("automatic tag mode marks unprocessed documents new then processing until downstream completion", async () => {
		const updateDocument = mock((_id: string, options: { tags?: readonly string[] }) =>
			Promise.resolve(ok(mockReaderDocWithTags(options.tags ?? []))),
		);
		const deps = createDeps({
			readerClient: {
				...createMockReaderClient(),
				updateDocument,
			},
		});

		const result = await ingestDocuments(
			{
				locations: ["new"],
				mode: "automatic_tag",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.inserted).toBe(1);
			expect(result.value.tagTransitions).toBe(2);
			expect(result.value.routableDocs[0]?.approvalMode).toBe("direct");
			expect(result.value.routableDocs[0]?.readerFinalTag).toBe(READER_INGESTION_TAGS.done);
		}
		expect(updateDocument).toHaveBeenNthCalledWith(1, "doc-1", {
			tags: ["topic", READER_INGESTION_TAGS.new],
		});
		expect(updateDocument).toHaveBeenNthCalledWith(2, "doc-1", {
			tags: ["topic", READER_INGESTION_TAGS.processing],
		});
		expect(updateDocument).toHaveBeenCalledTimes(2);
		expect(deps.documentRepo.updateProcessingStatus).toHaveBeenCalledWith("doc-1", "queued");
	});

	test("remove tag deletes document knowledge and marks Reader document removed", async () => {
		const removableDoc = mockReaderDocWithTags([
			READER_INGESTION_TAGS.done,
			READER_INGESTION_TAGS.remove,
		]);
		const updateDocument = mock((_id: string, options: { tags?: readonly string[] }) =>
			Promise.resolve(ok(mockReaderDocWithTags(options.tags ?? []))),
		);
		const vectorStore = {
			deleteByFilter: mock(() => Promise.resolve(ok(2))),
		};
		const graphStore = {
			deleteNodesByDocument: mock(() => Promise.resolve(ok(3))),
		};
		const embeddingCache = {
			deleteByDocumentId: mock(() => Promise.resolve(ok(2))),
		};
		const approvalRepo = {
			findByDocumentId: mock(() =>
				Promise.resolve(
					ok([
						{
							id: "approval-1",
							documentId: "doc-1",
							proposalId: "proposal-1",
							candidateIndex: 0,
							originalText: "Important source text.",
							editedText: null,
							status: "approved",
							annotatorNotes: null,
							readwiseHighlightId: "readwise-highlight-1",
							decidedAt: new Date(),
							publishedAt: new Date(),
							createdAt: new Date(),
						},
					]),
				),
			),
		};
		const readwiseClient = {
			deleteHighlight: mock(() => Promise.resolve(ok(true))),
		};
		const deps = createDeps({
			readerClient: {
				...createMockReaderClient(),
				fetchAllDocuments: mock(() => Promise.resolve(ok([removableDoc]))),
				updateDocument,
			},
			vectorStore,
			graphStore,
			embeddingCache,
			approvalRepo,
			readwiseClient,
		});

		const result = await ingestDocuments(
			{
				locations: ["new"],
				mode: "manual_tag",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.removed).toBe(1);
			expect(result.value.removedIds).toContain("doc-1");
			expect(result.value.routableDocs).toEqual([]);
		}
		expect(approvalRepo.findByDocumentId).toHaveBeenCalledWith("doc-1");
		expect(readwiseClient.deleteHighlight).toHaveBeenCalledWith("readwise-highlight-1");
		expect(vectorStore.deleteByFilter).toHaveBeenCalledWith({ documentId: "doc-1" });
		expect(graphStore.deleteNodesByDocument).toHaveBeenCalledWith("doc-1");
		expect(embeddingCache.deleteByDocumentId).toHaveBeenCalledWith("doc-1");
		expect(deps.documentRepo.delete).toHaveBeenCalledWith("doc-1");
		expect(updateDocument).toHaveBeenCalledWith("doc-1", {
			tags: [READER_INGESTION_TAGS.removed],
		});
	});
});

describe("syncDocument", () => {
	test("syncs a single document by ID", async () => {
		const deps = createDeps();

		const result = await syncDocument("doc-1", deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.id).toBe("doc-1");
			expect(result.value.action).toBe("inserted");
		}

		expect(deps.readerClient.getDocument).toHaveBeenCalledWith("doc-1");
	});

	test("returns error when document not found in Reader", async () => {
		const deps = createDeps();
		(deps.readerClient.getDocument as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok(null)),
		);

		const result = await syncDocument("nonexistent", deps);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("INGEST_VALIDATION_ERROR");
		}
	});
});

describe("getIngestStats", () => {
	test("returns document status counts", async () => {
		const deps = createDeps();

		const result = await getIngestStats({ documentRepo: deps.documentRepo });

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.counts["queued"]).toBe(5);
			expect(result.value.counts[awaitingApprovalStatus]).toBe(2);
			expect(result.value.counts["committed"]).toBe(10);
			expect(result.value.processingCounts["completed"]).toBe(14);
			expect(result.value.total).toBe(18); // 5 + 2 + 10 + 1
		}
	});
});
