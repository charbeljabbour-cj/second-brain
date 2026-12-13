import { describe, expect, mock, test } from "bun:test";
import type { Document } from "@my-second-brain/app/ports/repositories";
import { err, ok } from "@my-second-brain/shared";
import { NonRetriableError } from "inngest";
import {
	buildEpubSourceReadyEventData,
	createEpubProcessException,
	executeEpubBookProcessWithDeps,
} from "../inngest/functions/process-epub-book.ts";

const TEST_EPUB_BASE64 =
	"UEsDBBQACAgIAJGc+lwAAAAAAAAAAAAAAAAWAC0ATUVUQS1JTkYvY29udGFpbmVyLnhtbFVUBQABgylmagoAIAAAAAAAAQAYACBOeYoUHd0BIE55ihQd3QEgTnmKFB3dAbNJzs8rSczMSy2ysynKzy9Jy8xJLUYwFdJKc3J0CxJLMmyVQCpT80r08gvSlBT07Wz0kdTrI4wBAEZY2L05AAAAUgAAAFBLAwQUAAgICACRnPpcAAAAAAAAAAAAAAAACwAtAGNvbnRlbnQub3BmVVQFAAGDKWZqCgAgAAAAAAABABgAwHqJihQd3QHAeomKFB3dAcB6iYoUHd0BTY9BDsIgEEWvQjhA2RskceEJ9AIT+MCkBRuYhd7e1Fp0Of+/95OxK/mZEpwtEAok5GzwJ2FZ4G6vLihd3TPXmWuyZlQb5BtIHs1dJnWtiSvQPsSRW/PbLFQ5oouzLCiKw1n7TKugaZUb4jinZ5ayaGU2fUh95YrdbYiKw7+yw1/EHA+9AeBlM9SFAAAA2gAAAFBLAwQUAAgICACRnPpcAAAAAAAAAAAAAAAADQAtAGNoYXB0ZXIueGh0bWxVVAUAAYMpZmoKACAAAAAAAAEAGAAgZYqKFB3dASBliooUHd0BIGWKihQd3QElzVEKwyAMANCr5AKb0O+Qn8Lu4WxWpWokJqy7fWG9wHuYrVXCt2w/wrzQS7xv0Yr0iSEvhINWaaOyMUxxTQzGp8FHFKapJ3PlR/xGZUjZ+1H6/sQwCMNthn9wAVGoplRcAAAAZwAAAFBLAQIAAxQACAgIAJGc+lxGWNi9OQAAAFIAAAAWAC0AAAAAAAAAAACkAQAAAABNRVRBLUlORi9jb250YWluZXIueG1sVVQFAAGDKWZqCgAgAAAAAAABABgAIE55ihQd3QEgTnmKFB3dASBOeYoUHd0BUEsBAgADFAAICAgAkZz6XOBlM9SFAAAA2gAAAAsALQAAAAAAAAAAAKQBpgAAAGNvbnRlbnQub3BmVVQFAAGDKWZqCgAgAAAAAAABABgAwHqJihQd3QHAeomKFB3dAcB6iYoUHd0BUEsBAgADFAAICAgAkZz6XFGoplRcAAAAZwAAAA0ALQAAAAAAAAAAAKQBjQEAAGNoYXB0ZXIueGh0bWxVVAUAAYMpZmoKACAAAAAAAAEAGAAgZYqKFB3dASBliooUHd0BIGWKihQd3QFQSwUGAAAAAAMAAwA/AQAATQIAAAAA";

const bookDocument: Document = {
	id: "readwise_book_123",
	url: "https://readwise.io/bookreview/123",
	title: "Systems Thinking",
	author: null,
	source: "readwise",
	category: "highlight",
	location: "later",
	modality: "text",
	modalityMetadata: {
		readwiseBookId: "123",
		readwiseCategory: "books",
		sourceCoverage: "highlights_only",
		readwiseHighlights: [
			{
				id: "highlight-1",
				text: "Feedback loops determine system behavior.",
				rawText: null,
				note: "Important",
				startSec: null,
				location: 17,
				locationType: "page",
				url: null,
				highlightedAt: "2026-07-01T00:00:00.000Z",
				tags: [],
				origin: "user_highlight",
			},
		],
		bookSource: {
			fileUrl: "https://brain.example.com/uploads/systems-thinking.epub",
			fileName: "systems-thinking.epub",
			mimeType: "application/epub+zip",
			sizeBytes: 4096,
			format: "epub",
			status: "processing",
			uploadedAt: "2026-07-01T00:00:00.000Z",
			updatedAt: "2026-07-01T00:00:00.000Z",
			processedAt: null,
			error: null,
			chapterCount: null,
			wordCount: null,
		},
	},
	tags: {},
	siteName: null,
	wordCount: null,
	status: "queued",
	processingStatus: "queued",
	processingError: null,
	processingAttempts: 0,
	processingStartedAt: null,
	processingCompletedAt: null,
	processingUpdatedAt: new Date("2026-07-01T00:00:00.000Z"),
	summary: null,
	content: '"Feedback loops determine system behavior."',
	htmlContent: null,
	imageUrl: null,
	readingProgress: 0,
	lastError: null,
	savedAt: new Date("2026-07-01T00:00:00.000Z"),
	publishedAt: null,
	firstOpenedAt: null,
	lastOpenedAt: null,
	processedAt: null,
	createdAt: new Date("2026-07-01T00:00:00.000Z"),
	updatedAt: new Date("2026-07-01T00:00:00.000Z"),
};

const readerEpubDocument: Document = {
	...bookDocument,
	id: "reader-epub-456",
	url: "https://read.readwise.io/read/reader-epub-456",
	title: "Reader EPUB",
	source: "Reader add from import URL",
	category: "epub",
	modality: "document",
	modalityMetadata: {
		readerCategory: "epub",
	},
	content: null,
};

describe("executeEpubBookProcessWithDeps", () => {
	test("enriches the canonical Readwise book and preserves user highlights", async () => {
		const update = mock(async (_id: string, data: Partial<Document>) =>
			ok({ ...bookDocument, ...data }),
		);
		const result = await executeEpubBookProcessWithDeps(
			{
				documentId: bookDocument.id,
				documentUrl: "https://brain.example.com/uploads/systems-thinking.epub",
				origin: "book_queue",
			},
			{
				documentRepo: {
					findById: mock(async () => ok(bookDocument)),
					update,
				},
				fetchSource: mock(async () => ok(await createEpub())),
			},
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.documentId).toBe(bookDocument.id);
		expect(result.value.chapterCount).toBe(1);

		const stored = update.mock.calls[0]?.[1] as Partial<Document> | undefined;
		expect(stored?.category).toBe("epub");
		expect(stored?.content).toContain("## Foundations");
		expect(stored?.content).toContain("## Imported Readwise highlights");
		expect(stored?.content).toContain("> Feedback loops determine system behavior.");
		expect(stored?.modalityMetadata).toMatchObject({
			sourceCoverage: "full_book_source",
			bookSource: {
				status: "completed",
				chapterCount: 1,
				error: null,
			},
		});
	});

	test("processes a Reader EPUB without requiring Book Queue attachment metadata", async () => {
		const update = mock(async (_id: string, data: Partial<Document>) =>
			ok({ ...readerEpubDocument, ...data }),
		);
		const result = await executeEpubBookProcessWithDeps(
			{
				documentId: readerEpubDocument.id,
				documentUrl: "https://s3.amazonaws.com/readwise-reader/reader-book.epub",
				origin: "reader",
			},
			{
				documentRepo: {
					findById: mock(async () => ok(readerEpubDocument)),
					update,
				},
				fetchSource: mock(async () => ok(await createEpub())),
			},
		);

		expect(result.ok).toBe(true);
		const stored = update.mock.calls[0]?.[1] as Partial<Document> | undefined;
		expect(stored).toMatchObject({
			category: "epub",
			modality: "text",
			modalityMetadata: {
				readerCategory: "epub",
			},
		});
		expect(stored?.content).toContain("## Foundations");
		expect(stored?.content).not.toContain("Imported Readwise highlights");
	});

	test("authenticates protected Reader EPUB downloads with the Readwise token", async () => {
		const fetchSource = mock(async (_url: string, _options?: { readonly authorization?: string }) =>
			ok(await createEpub()),
		);
		const result = await executeEpubBookProcessWithDeps(
			{
				documentId: readerEpubDocument.id,
				documentUrl: "https://readwise.io/reader/document_raw_content/456",
				origin: "reader",
				readwiseToken: "reader-token",
			},
			{
				documentRepo: {
					findById: mock(async () => ok(readerEpubDocument)),
					update: mock(async (_id, data) => ok({ ...readerEpubDocument, ...data })),
				},
				fetchSource,
			},
		);

		expect(result.ok).toBe(true);
		expect(fetchSource).toHaveBeenCalledWith(
			"https://readwise.io/reader/document_raw_content/456",
			{ authorization: "Token reader-token" },
		);
	});

	test("refreshes Reader raw source URLs before downloading the EPUB", async () => {
		const resolveReaderSourceUrl = mock(async () =>
			ok("https://s3.amazonaws.com/readwise-reader/fresh-book.epub?signature=fresh"),
		);
		const fetchSource = mock(async () => ok(await createEpub()));
		const result = await executeEpubBookProcessWithDeps(
			{
				documentId: readerEpubDocument.id,
				documentUrl: "https://s3.amazonaws.com/readwise-reader/stale-book.epub?signature=stale",
				origin: "reader",
				readwiseToken: "reader-token",
			},
			{
				documentRepo: {
					findById: mock(async () => ok(readerEpubDocument)),
					update: mock(async (_id, data) => ok({ ...readerEpubDocument, ...data })),
				},
				fetchSource,
				resolveReaderSourceUrl,
			},
		);

		expect(result.ok).toBe(true);
		expect(resolveReaderSourceUrl).toHaveBeenCalledWith(readerEpubDocument.id, "reader-token");
		expect(fetchSource).toHaveBeenCalledWith(
			"https://s3.amazonaws.com/readwise-reader/fresh-book.epub?signature=fresh",
			undefined,
		);
	});

	test("does not retry permanent Reader source refresh failures", async () => {
		const result = await executeEpubBookProcessWithDeps(
			{
				documentId: readerEpubDocument.id,
				documentUrl: "https://s3.amazonaws.com/readwise-reader/stale-book.epub",
				origin: "reader",
				readwiseToken: "reader-token",
			},
			{
				documentRepo: {
					findById: mock(async () => ok(readerEpubDocument)),
					update: mock(async (_id, data) => ok({ ...readerEpubDocument, ...data })),
				},
				fetchSource: mock(async () => ok(await createEpub())),
				resolveReaderSourceUrl: mock(async () =>
					err({
						code: "DOCUMENT_SOURCE_AUTH_ERROR",
						message: "HTTP 401",
						retryable: false,
					}),
				),
			},
		);

		expect(result).toMatchObject({
			ok: false,
			error: {
				code: "DOCUMENT_SOURCE_AUTH_ERROR",
				retryable: false,
			},
		});
	});

	test("retries transient Reader source refresh failures", async () => {
		const result = await executeEpubBookProcessWithDeps(
			{
				documentId: readerEpubDocument.id,
				documentUrl: "https://s3.amazonaws.com/readwise-reader/stale-book.epub",
				origin: "reader",
				readwiseToken: "reader-token",
			},
			{
				documentRepo: {
					findById: mock(async () => ok(readerEpubDocument)),
					update: mock(async (_id, data) => ok({ ...readerEpubDocument, ...data })),
				},
				fetchSource: mock(async () => ok(await createEpub())),
				resolveReaderSourceUrl: mock(async () =>
					err({
						code: "DOCUMENT_SOURCE_METADATA_ERROR",
						message: "network unavailable",
						retryable: true,
					}),
				),
			},
		);

		expect(result).toMatchObject({
			ok: false,
			error: {
				code: "DOCUMENT_SOURCE_METADATA_ERROR",
				retryable: true,
			},
		});
	});

	test("rejects protected Reader EPUB downloads when the token is unavailable", async () => {
		const fetchSource = mock(async () => ok(await createEpub()));
		const result = await executeEpubBookProcessWithDeps(
			{
				documentId: readerEpubDocument.id,
				documentUrl: "https://readwise.io/reader/document_raw_content/456",
				origin: "reader",
			},
			{
				documentRepo: {
					findById: mock(async () => ok(readerEpubDocument)),
					update: mock(async (_id, data) => ok({ ...readerEpubDocument, ...data })),
				},
				fetchSource,
			},
		);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("EPUB_SOURCE_AUTH_ERROR");
		expect(result.error.retryable).toBe(false);
		expect(result.error.message).not.toContain("document_raw_content");
		expect(fetchSource).not.toHaveBeenCalled();
	});

	test("preserves force and Reader final-tag semantics in the assembly event", () => {
		const data = buildEpubSourceReadyEventData({
			documentId: readerEpubDocument.id,
			documentUrl: "https://example.com/book.epub",
			origin: "reader",
			force: false,
			readerFinalTag: "msb:manual-done",
			metadata: {
				correlationId: "corr-reader-epub",
				source: "workflow",
				timestamp: "2026-07-01T00:00:00.000Z",
			},
		});

		expect(data).toMatchObject({
			documentId: readerEpubDocument.id,
			sourceMaterialKind: "text",
			modality: "text",
			force: false,
			readerFinalTag: "msb:manual-done",
			metadata: {
				correlationId: "corr-reader-epub",
				source: "worker",
			},
		});
	});

	test("maps transient failures to retriable errors", () => {
		const error = createEpubProcessException({
			code: "EPUB_DOWNLOAD_ERROR",
			message: "temporary upstream failure",
			retryable: true,
		});

		expect(error).toBeInstanceOf(Error);
		expect(error).not.toBeInstanceOf(NonRetriableError);
		expect(error.message).toBe("temporary upstream failure");
	});

	test("maps permanent failures to Inngest non-retriable errors", () => {
		const error = createEpubProcessException({
			code: "EPUB_SOURCE_AUTH_ERROR",
			message: "invalid credentials",
			retryable: false,
		});

		expect(error).toBeInstanceOf(NonRetriableError);
		expect(error.message).toBe("invalid credentials");
	});
});

async function createEpub(): Promise<Blob> {
	return new Blob([Buffer.from(TEST_EPUB_BASE64, "base64")], {
		type: "application/epub+zip",
	});
}
