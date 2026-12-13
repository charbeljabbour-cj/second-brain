import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import { executeDocumentProcessingReconciliationWithDeps } from "../inngest/functions/document-processing-reconciler.ts";

describe("document processing reconciler", () => {
	test("explicit retries reset failed documents and bypass the automatic attempt ceiling", async () => {
		const sendEvents = mock(async () => undefined);
		const document = {
			id: "readwise_book_1",
			source: "reader",
			modality: "text",
			url: "https://example.com/book",
			category: "highlight",
			htmlContent: null,
			status: "skipped",
			processingStatus: "failed",
			processingAttempts: 6,
			tags: { "msb:processing": "msb:processing" },
			modalityMetadata: { sourceCoverage: "highlights_only" },
		};
		const updateProcessingStatus = mock(async () => ok(document));
		const findAll = mock(async () =>
			ok({ items: [], total: 0, limit: 10, offset: 0, hasMore: false }),
		);
		const findById = mock(async () => ok(document));
		const documentRepo = {
			findAll,
			findById,
			updateStatus: mock(async () => ok(document)),
			updateProcessingStatus,
		};

		const result = await executeDocumentProcessingReconciliationWithDeps(
			{ documentIds: ["readwise_book_1"] },
			// The test supplies the intentionally narrow repository surface used by the function.
			{ documentRepo } as never,
			sendEvents,
		);

		expect(result).toEqual({ inspected: 1, enqueued: 1, failed: 0, hasMore: false });
		expect(findAll).not.toHaveBeenCalled();
		expect(findById).toHaveBeenCalledWith("readwise_book_1");
		expect(updateProcessingStatus).toHaveBeenCalledWith("readwise_book_1", "queued");
		expect(sendEvents).toHaveBeenCalledWith([
			expect.objectContaining({
				name: "pkm/source.ready_for_synthesis",
				data: expect.objectContaining({
					documentId: "readwise_book_1",
					readerFinalTag: "msb:manual-done",
				}),
			}),
		]);
	});

	test("explicit reconciliation finalizes stale Reader tags without rerunning processing", async () => {
		const sendEvents = mock(async () => undefined);
		const document = {
			id: "reader_completed_stale_tag",
			source: null,
			modality: "text",
			url: "https://example.com/article",
			category: "article",
			htmlContent: "<p>Already processed.</p>",
			status: "committed",
			processingStatus: "completed",
			tags: { "msb:processing": "msb:processing" },
			modalityMetadata: null,
		};
		const updateProcessingStatus = mock(async () => ok(document));
		const documentRepo = {
			findById: mock(async () => ok(document)),
			updateStatus: mock(async () => ok(document)),
			updateProcessingStatus,
		};

		const result = await executeDocumentProcessingReconciliationWithDeps(
			{ documentIds: [document.id] },
			{ documentRepo } as never,
			sendEvents,
		);

		expect(result).toEqual({ inspected: 1, enqueued: 1, failed: 0, hasMore: false });
		expect(updateProcessingStatus).not.toHaveBeenCalled();
		expect(sendEvents).toHaveBeenCalledWith([
			expect.objectContaining({
				name: "pkm/index.completed",
				data: expect.objectContaining({
					documentId: document.id,
					scope: "curated",
					readerFinalTag: "msb:manual-done",
				}),
			}),
		]);
	});

	test("explicit retries preflight every target before changing processing state", async () => {
		const failedDocument = {
			id: "readwise_book_failed",
			modality: "text",
			url: "https://example.com/failed",
			category: "highlight",
			htmlContent: null,
			status: "skipped",
			processingStatus: "failed",
			modalityMetadata: { sourceCoverage: "highlights_only" },
		};
		const completedDocument = {
			...failedDocument,
			id: "readwise_book_completed",
			processingStatus: "completed",
		};
		const updateProcessingStatus = mock(async () => ok(failedDocument));
		const sendEvents = mock(async () => undefined);
		const documentRepo = {
			findById: mock(async (id: string) =>
				ok(id === failedDocument.id ? failedDocument : completedDocument),
			),
			updateProcessingStatus,
		};

		const result = executeDocumentProcessingReconciliationWithDeps(
			{ documentIds: [failedDocument.id, completedDocument.id] },
			{ documentRepo } as never,
			sendEvents,
		);

		await expect(result).rejects.toThrow(
			"Document readwise_book_completed is completed; only failed documents, terminal book-source failures, or completed Reader documents with stale processing tags can be explicitly reconciled.",
		);
		expect(updateProcessingStatus).not.toHaveBeenCalled();
		expect(sendEvents).not.toHaveBeenCalled();
	});

	test("requeues bounded stale work through the standard modality router", async () => {
		const updateStatus = mock(async () => ok(null));
		const sendEvents = mock(async () => undefined);
		const document = {
			id: "readwise_book_1",
			modality: "text",
			url: "https://example.com/book",
			category: "highlight",
			htmlContent: null,
			status: "error",
			modalityMetadata: { sourceCoverage: "highlights_only" },
		};
		const documentRepo = {
			findAll: mock(async () =>
				ok({ items: [document], total: 1, limit: 10, offset: 0, hasMore: false }),
			),
			updateStatus,
			updateProcessingStatus: mock(async () => ok(document)),
		};

		const result = await executeDocumentProcessingReconciliationWithDeps(
			{ limit: 10, includeFresh: true, now: new Date("2026-08-08T00:00:00Z") },
			// The test supplies the intentionally narrow repository surface used by the function.
			{ documentRepo } as never,
			sendEvents,
		);

		expect(result).toEqual({ inspected: 1, enqueued: 1, failed: 0, hasMore: false });
		expect(updateStatus).toHaveBeenCalledWith("readwise_book_1", "skipped");
		expect(sendEvents).toHaveBeenCalledWith([
			expect.objectContaining({
				name: "pkm/source.ready_for_synthesis",
				data: expect.objectContaining({ documentId: "readwise_book_1" }),
			}),
		]);
	});

	test("does not automatically requeue a terminal book-source failure", async () => {
		const sendEvents = mock(async () => undefined);
		const document = {
			id: "reader_pdf_terminal",
			modality: "document",
			url: "https://readwise.io/reader/document_raw_content/123",
			category: "pdf",
			htmlContent: null,
			status: "queued",
			processingStatus: "queued",
			processingAttempts: 0,
			tags: { "msb:processing": "msb:processing" },
			modalityMetadata: {
				bookSource: {
					fileUrl: "https://readwise.io/reader/document_raw_content/123",
					fileName: "document.pdf",
					mimeType: "application/pdf",
					sizeBytes: 1,
					format: "pdf",
					status: "failed",
					uploadedAt: "2026-08-15T00:00:00.000Z",
					updatedAt: "2026-08-15T00:00:00.000Z",
					processedAt: null,
					error: "Reducto API authentication failed.",
					retryable: false,
					chapterCount: null,
					wordCount: null,
				},
			},
		};
		const documentRepo = {
			findAll: mock(async () =>
				ok({ items: [document], total: 1, limit: 10, offset: 0, hasMore: false }),
			),
			updateStatus: mock(async () => ok(document)),
			updateProcessingStatus: mock(async () => ok(document)),
		};

		const result = await executeDocumentProcessingReconciliationWithDeps(
			{ limit: 10, includeFresh: true, now: new Date("2026-08-15T00:00:00Z") },
			{ documentRepo } as never,
			sendEvents,
		);

		expect(result).toEqual({ inspected: 1, enqueued: 0, failed: 0, hasMore: false });
		expect(sendEvents).not.toHaveBeenCalled();

		const explicitDocumentRepo = {
			...documentRepo,
			findById: mock(async () => ok(document)),
		};
		const explicitResult = await executeDocumentProcessingReconciliationWithDeps(
			{ documentIds: [document.id] },
			{ documentRepo: explicitDocumentRepo } as never,
			sendEvents,
		);

		expect(explicitResult).toEqual({ inspected: 1, enqueued: 1, failed: 0, hasMore: false });
		expect(explicitDocumentRepo.updateProcessingStatus).toHaveBeenCalledWith(document.id, "queued");
		expect(sendEvents).toHaveBeenCalledTimes(1);
	});

	test("does not automatically requeue a terminal provider failure", async () => {
		const sendEvents = mock(async () => undefined);
		const document = {
			id: "reader_pdf_terminal_provider",
			modality: "document",
			url: "https://readwise.io/reader/document_raw_content/456",
			category: "pdf",
			htmlContent: null,
			status: "queued",
			processingStatus: "failed",
			processingError: "REDUCTO_AUTH_ERROR: Document processing failed: Authentication failed.",
			processingAttempts: 0,
			tags: { "msb:processing": "msb:processing" },
			modalityMetadata: null,
		};
		const documentRepo = {
			findAll: mock(async () =>
				ok({ items: [document], total: 1, limit: 10, offset: 0, hasMore: false }),
			),
			updateStatus: mock(async () => ok(document)),
			updateProcessingStatus: mock(async () => ok(document)),
		};

		const result = await executeDocumentProcessingReconciliationWithDeps(
			{ limit: 10, includeFresh: true, now: new Date("2026-08-15T00:00:00Z") },
			{ documentRepo } as never,
			sendEvents,
		);

		expect(result).toEqual({ inspected: 1, enqueued: 0, failed: 0, hasMore: false });
		expect(sendEvents).not.toHaveBeenCalled();
	});

	test("routes stored full podcast transcripts directly to synthesis", async () => {
		const sendEvents = mock(async () => undefined);
		const document = {
			id: "readwise_book_62120070",
			modality: "audio",
			url: "https://share.snipd.com/episode/not-an-audio-file",
			category: "podcast",
			content: "Podcast notes.\n\n## Full episode transcript\n\nStored transcript.",
			htmlContent: null,
			status: "queued",
			processingStatus: "queued",
			processingAttempts: 0,
			tags: [],
			modalityMetadata: { transcriptCoverage: "full" },
		};
		const documentRepo = {
			findAll: mock(async () =>
				ok({ items: [document], total: 1, limit: 10, offset: 0, hasMore: false }),
			),
			updateStatus: mock(async () => ok(document)),
			updateProcessingStatus: mock(async () => ok(document)),
		};

		await executeDocumentProcessingReconciliationWithDeps(
			{ limit: 10, includeFresh: true, now: new Date("2026-08-15T00:00:00Z") },
			{ documentRepo } as never,
			sendEvents,
		);

		expect(sendEvents).toHaveBeenCalledWith([
			expect.objectContaining({
				name: "pkm/source.ready_for_synthesis",
				data: expect.objectContaining({ documentId: "readwise_book_62120070" }),
			}),
		]);
	});
});
