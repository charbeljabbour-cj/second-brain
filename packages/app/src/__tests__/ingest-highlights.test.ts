import { describe, expect, mock, test } from "bun:test";
import { SourceProfileCompleteness, summarizeCorpusCoverageCounts } from "@my-second-brain/domain";
import { err, ok } from "@my-second-brain/shared";
import {
	type IReadwiseClient,
	READWISE_SYSTEM_HIGHLIGHT_NOTE_MARKER,
	READWISE_SYSTEM_HIGHLIGHT_TAG,
	type ReadwiseHighlight,
} from "../ports/readwise.ts";
import type {
	Document,
	IDocumentRepository,
	IEventRepository,
	ISourceProfileRepository,
	NewDocument,
	NewSourceProfile,
} from "../ports/repositories.ts";
import { type IngestHighlightsDeps, ingestHighlights } from "../use-cases/ingest-highlights.ts";

// =============================================================================
// Mock Data
// =============================================================================

const mockHighlight: ReadwiseHighlight = {
	id: "hl-1",
	text: "The best way to learn is to do.",
	title: "Learning by Doing",
	author: "John Doe",
	sourceUrl: "https://example.com/book",
	sourceType: "books",
	category: "books",
	note: null,
	location: 42,
	locationType: "page",
	highlightUrl: null,
	highlightedAt: new Date("2024-01-15"),
	createdAt: new Date("2024-01-15"),
	updatedAt: new Date("2024-01-15"),
	tags: ["learning"],
	bookId: "book-123",
};

const mockHighlightWithNote: ReadwiseHighlight = {
	...mockHighlight,
	id: "hl-2",
	text: "Practice makes perfect.",
	note: "This applies especially to coding.",
	location: 99,
	highlightedAt: new Date("2024-01-20"),
	updatedAt: new Date("2024-01-20"),
};

const mockHighlightNullBookId: ReadwiseHighlight = {
	...mockHighlight,
	id: "hl-orphan",
	bookId: null,
};

const mockPodcastHighlight: ReadwiseHighlight = {
	...mockHighlight,
	id: "podcast-highlight-1",
	text: "1min Snip\n\nTranscript:\nProduction systems need explicit operational ownership.",
	title: "Tech Interviews With NeetCode",
	author: "NeetCode",
	sourceUrl: "https://share.snipd.com/episode/308a6b2b-9133-44c9-8364-f95cda073830",
	sourceType: "snipd",
	category: "podcasts",
	note: "Connect this to production readiness.",
	location: 204,
	locationType: "time_offset",
	highlightUrl: "https://share.snipd.com/snip/snip-123",
	tags: ["architecture"],
	bookId: "62120070",
};

const mockDbDocument: Document = {
	id: "readwise_book_book-123",
	url: "https://example.com/book",
	title: "Learning by Doing",
	author: "John Doe",
	source: "readwise",
	category: "highlight",
	location: "later",
	modality: "text",
	modalityMetadata: null,
	tags: {},
	siteName: null,
	wordCount: null,
	status: "queued",
	summary: null,
	content: '"The best way to learn is to do."',
	htmlContent: null,
	imageUrl: null,
	readingProgress: 0,
	lastError: null,
	savedAt: new Date("2024-01-15"),
	publishedAt: null,
	firstOpenedAt: null,
	lastOpenedAt: null,
	processedAt: null,
	createdAt: new Date("2024-01-15"),
	updatedAt: new Date("2024-01-15"),
};

const awaitingApprovalStatus = "awaiting_approval" as const;

// =============================================================================
// Mock Factories
// =============================================================================

function createMockReadwiseClient(
	highlights: ReadwiseHighlight[] = [mockHighlight],
): IReadwiseClient {
	return {
		fetchAllHighlights: mock(() => Promise.resolve(ok(highlights))),
		listHighlights: mock(() =>
			Promise.resolve(
				ok({
					highlights,
					count: highlights.length,
					next: null,
					previous: null,
				}),
			),
		),
		createHighlight: mock(() => Promise.resolve(ok(mockHighlight))),
		createHighlightsBatch: mock(() => Promise.resolve(ok({ highlightIds: [], errors: [] }))),
		getHighlight: mock(() => Promise.resolve(ok(null))),
		updateHighlight: mock(() => Promise.resolve(ok(mockHighlight))),
		deleteHighlight: mock(() => Promise.resolve(ok(true))),
		addTags: mock(() => Promise.resolve(ok(mockHighlight))),
	};
}

function createMockDocumentRepo(existing: Document | null = null): IDocumentRepository {
	return {
		findById: mock(() => Promise.resolve(ok(existing))),
		findAll: mock(() =>
			Promise.resolve(ok({ items: [], total: 0, limit: 10, offset: 0, hasMore: false })),
		),
		findByStatus: mock(() =>
			Promise.resolve(ok({ items: [], total: 0, limit: 10, offset: 0, hasMore: false })),
		),
		findQueued: mock(() => Promise.resolve(ok([]))),
		create: mock((data: NewDocument) =>
			Promise.resolve(ok({ ...mockDbDocument, ...data } as Document)),
		),
		createMany: mock(() => Promise.resolve(ok([mockDbDocument]))),
		update: mock(() => Promise.resolve(ok(mockDbDocument))),
		updateStatus: mock(() => Promise.resolve(ok(mockDbDocument))),
		updateProcessingStatus: mock(() => Promise.resolve(ok(mockDbDocument))),
		updateModalityMetadata: mock(() => Promise.resolve(ok(mockDbDocument))),
		delete: mock(() => Promise.resolve(ok(true))),
		countByStatus: mock(() =>
			Promise.resolve(
				ok({
					queued: 0,
					proposing: 0,
					[awaitingApprovalStatus]: 0,
					committed: 0,
					skipped: 0,
					error: 0,
				}),
			),
		),
		countByProcessingStatus: mock(() =>
			Promise.resolve(ok({ queued: 0, processing: 0, completed: 0, failed: 0 })),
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

function createDeps(
	highlights: ReadwiseHighlight[] = [mockHighlight],
	existing: Document | null = null,
	overrides: Partial<IngestHighlightsDeps> = {},
): IngestHighlightsDeps {
	return {
		readwiseClient: createMockReadwiseClient(highlights),
		documentRepo: createMockDocumentRepo(existing),
		eventRepo: createMockEventRepo(),
		...overrides,
	};
}

// =============================================================================
// Tests
// =============================================================================

describe("ingestHighlights", () => {
	test("inserts new source documents from highlights", async () => {
		const deps = createDeps([mockHighlight]);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.booksInserted).toBe(1);
			expect(result.value.booksUpdated).toBe(0);
			expect(result.value.booksUnchanged).toBe(0);
			expect(result.value.highlightsTotal).toBe(1);
			expect(result.value.insertedIds).toContain("readwise_book_book-123");
			expect(result.value.importedHighlightIndexIds).toEqual(["readwise_book_book-123"]);
		}

		expect(deps.documentRepo.create).toHaveBeenCalled();
		expect(deps.eventRepo.create).toHaveBeenCalled();
	});

	test("creates a partial high-intent Source Profile for Readwise book highlights", async () => {
		const sourceProfileRepo = createMockSourceProfileRepo();
		const deps = createDeps([mockHighlight], null, { sourceProfileRepo });

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		expect(sourceProfileRepo.upsertForDocument).toHaveBeenCalled();
		const profile = (sourceProfileRepo.upsertForDocument as ReturnType<typeof mock>).mock
			.calls[0]?.[0] as NewSourceProfile;
		expect(profile.documentId).toBe("readwise_book_book-123");
		expect(profile.origin).toBe("book_highlights");
		expect(profile.completeness).toBe("partial");
		expect(profile.highIntentSignal).toBe(true);
		expect(profile.missingMaterial).toContain("copyrighted_full_book_text");
		expect(profile.claimPolicy).toBe("limited_synthesis");
	});

	test("new document has status queued (DB default — no override in NewDocument)", async () => {
		const deps = createDeps([mockHighlight]);
		let capturedDoc: NewDocument | undefined;
		(deps.documentRepo.create as ReturnType<typeof mock>).mockImplementation(
			(data: NewDocument) => {
				capturedDoc = data;
				return Promise.resolve(ok({ ...mockDbDocument, ...data } as Document));
			},
		);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		// status is not in NewDocument — DB applies the "queued" default
		expect(capturedDoc).toBeDefined();
		expect((capturedDoc as unknown as Record<string, unknown>)["status"]).toBeUndefined();
		expect(capturedDoc?.category).toBe("highlight");
		expect(capturedDoc?.modality).toBe("text");
		expect(capturedDoc?.location).toBe("later");
	});

	test("updates existing source when highlights are newer", async () => {
		// Existing document is older than the highlight
		const oldDoc: Document = {
			...mockDbDocument,
			updatedAt: new Date("2024-01-01"), // older than mockHighlight.updatedAt
		};
		const deps = createDeps([mockHighlight], oldDoc);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.booksUpdated).toBe(1);
			expect(result.value.booksInserted).toBe(0);
			expect(result.value.updatedIds).toContain("readwise_book_book-123");
		}

		expect(deps.documentRepo.update).toHaveBeenCalled();
		expect(deps.documentRepo.create).not.toHaveBeenCalled();
	});

	test("refreshes user highlights without replacing an attached full book source", async () => {
		const existing: Document = {
			...mockDbDocument,
			category: "epub",
			content:
				"# Learning by Doing\n\n## Chapter 1\n\nFull owned book text.\n\n<!-- msb:imported-readwise-highlights:start -->\n## Imported Readwise highlights\n\n> Old highlight\n<!-- msb:imported-readwise-highlights:end -->",
			modalityMetadata: {
				readwiseBookId: "book-123",
				readwiseCategory: "books",
				sourceCoverage: "full_book_source",
				readwiseHighlights: [],
				bookSource: {
					fileUrl: "https://brain.example.com/uploads/owned.epub",
					fileName: "owned.epub",
					mimeType: "application/epub+zip",
					sizeBytes: 1024,
					format: "epub",
					status: "completed",
					uploadedAt: "2026-07-01T00:00:00.000Z",
					updatedAt: "2026-07-01T00:00:00.000Z",
					processedAt: "2026-07-01T00:00:00.000Z",
					error: null,
					chapterCount: 12,
					wordCount: 50_000,
				},
			},
			updatedAt: new Date("2024-01-01"),
		};
		const deps = createDeps([mockHighlightWithNote], existing);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value.importedHighlightIndexIds).toEqual([]);
		const update = (deps.documentRepo.update as ReturnType<typeof mock>).mock.calls[0]?.[1] as
			| Partial<Document>
			| undefined;
		expect(update?.category).toBe("epub");
		expect(update?.modality).toBe("text");
		expect(update?.content).toContain("Full owned book text.");
		expect(update?.content).not.toContain("Old highlight");
		expect(update?.content).toContain("> Practice makes perfect.");
		expect(update?.content?.match(/msb:imported-readwise-highlights:start/g)).toHaveLength(1);
		expect(update?.modalityMetadata).toMatchObject({
			sourceCoverage: "full_book_source",
			bookSource: {
				fileName: "owned.epub",
				status: "completed",
				chapterCount: 12,
			},
		});
	});

	test("skips unchanged sources (highlight not newer than stored doc)", async () => {
		// Existing document is same age or newer
		const upToDateDoc: Document = {
			...mockDbDocument,
			modalityMetadata: { sourceCoverage: "highlights_only" },
			updatedAt: new Date("2024-01-15"), // same as mockHighlight.updatedAt
		};
		const deps = createDeps([mockHighlight], upToDateDoc);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.booksUnchanged).toBe(1);
			expect(result.value.booksInserted).toBe(0);
			expect(result.value.booksUpdated).toBe(0);
			expect(result.value.importedHighlightIndexIds).toEqual([]);
		}

		expect(deps.documentRepo.create).not.toHaveBeenCalled();
		expect(deps.documentRepo.update).not.toHaveBeenCalled();
	});

	test("reindexes unchanged highlights-only sources during an explicit full resync", async () => {
		const upToDateDoc: Document = {
			...mockDbDocument,
			modalityMetadata: { sourceCoverage: "highlights_only" },
			updatedAt: new Date("2024-01-15"),
		};
		const deps = createDeps([mockHighlight], upToDateDoc);

		const result = await ingestHighlights({ fullResync: true }, deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.booksUnchanged).toBe(1);
			expect(result.value.importedHighlightIndexIds).toEqual(["readwise_book_book-123"]);
		}
	});

	test("filters out highlights with null bookId", async () => {
		const deps = createDeps([mockHighlightNullBookId]);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.booksInserted).toBe(0);
			expect(result.value.highlightsTotal).toBe(1); // still counted in total
		}

		expect(deps.documentRepo.create).not.toHaveBeenCalled();
	});

	test("filters out system-generated Readwise highlights", async () => {
		const deps = createDeps([
			{
				...mockHighlight,
				tags: [READWISE_SYSTEM_HIGHLIGHT_TAG],
			},
		]);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.booksInserted).toBe(0);
			expect(result.value.highlightsTotal).toBe(1);
			expect(result.value.routableDocs).toHaveLength(0);
		}
		expect(deps.documentRepo.create).not.toHaveBeenCalled();
	});

	test("filters generated highlights by note while Readwise tag export catches up", async () => {
		const deps = createDeps([
			{
				...mockHighlight,
				note: `${READWISE_SYSTEM_HIGHLIGHT_NOTE_MARKER}\nGenerated by the pipeline.`,
				tags: [],
			},
		]);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value.booksInserted).toBe(0);
		expect(deps.documentRepo.create).not.toHaveBeenCalled();
	});

	test("filters legacy generated highlights by their pipeline note", async () => {
		const deps = createDeps([
			{
				...mockHighlight,
				note: "Auto-approved by direct Reader tag pipeline.",
				tags: [],
			},
		]);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value.booksInserted).toBe(0);
		expect(deps.documentRepo.create).not.toHaveBeenCalled();
	});

	test("handles Readwise API error", async () => {
		const deps = createDeps();
		(deps.readwiseClient.fetchAllHighlights as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(
				err({
					code: "READWISE_API_ERROR" as const,
					message: "API error",
					statusCode: 500,
				}),
			),
		);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("READWISE_API_ERROR");
		}
	});

	test("handles Readwise API rate limit (statusCode 429)", async () => {
		const deps = createDeps();
		(deps.readwiseClient.fetchAllHighlights as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(
				err({
					code: "READWISE_API_ERROR" as const,
					message: "Rate limited",
					statusCode: 429,
				}),
			),
		);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			// Client maps all errors to READWISE_API_ERROR; statusCode carries the info
			expect(result.error.code).toBe("READWISE_API_ERROR");
			expect((result.error as { statusCode?: number }).statusCode).toBe(429);
		}
	});

	test("handles Readwise API auth error (statusCode 401)", async () => {
		const deps = createDeps();
		(deps.readwiseClient.fetchAllHighlights as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(
				err({
					code: "READWISE_API_ERROR" as const,
					message: "Unauthorized",
					statusCode: 401,
				}),
			),
		);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("READWISE_API_ERROR");
			expect((result.error as { statusCode?: number }).statusCode).toBe(401);
		}
	});

	test("fullResync:true passes no updatedAfter to client", async () => {
		const deps = createDeps([mockHighlight]);

		await ingestHighlights({ fullResync: true }, deps);

		expect(deps.readwiseClient.fetchAllHighlights).toHaveBeenCalledWith({});
	});

	test("passes targeted Readwise book IDs to the export client", async () => {
		const deps = createDeps([mockPodcastHighlight]);

		await ingestHighlights({ bookIds: ["62120070"] }, deps);

		expect(deps.readwiseClient.fetchAllHighlights).toHaveBeenCalledWith({
			bookIds: ["62120070"],
		});
	});

	test("preserves Snipd user highlights as structured podcast metadata", async () => {
		const sourceProfileRepo = createMockSourceProfileRepo();
		const deps = createDeps([mockPodcastHighlight], null, { sourceProfileRepo });
		let capturedDoc: NewDocument | undefined;
		(deps.documentRepo.create as ReturnType<typeof mock>).mockImplementation(
			(data: NewDocument) => {
				capturedDoc = data;
				return Promise.resolve(ok({ ...mockDbDocument, ...data } as Document));
			},
		);

		const result = await ingestHighlights({ bookIds: ["62120070"] }, deps);

		expect(result.ok).toBe(true);
		expect(capturedDoc?.category).toBe("podcast");
		expect(capturedDoc?.source).toBe("snipd");
		expect(capturedDoc?.content).toContain("[Start: 3:24]");
		expect(capturedDoc?.content).toContain("[Snip: https://share.snipd.com/snip/snip-123]");
		expect(capturedDoc?.content).toContain(
			"Production systems need explicit operational ownership.",
		);
		expect(capturedDoc?.content).not.toContain("1min Snip");

		const imported = capturedDoc?.modalityMetadata?.["readwiseHighlights"] as Array<
			Record<string, unknown>
		>;
		expect(imported).toHaveLength(1);
		expect(imported[0]).toMatchObject({
			id: "podcast-highlight-1",
			origin: "user_highlight",
			startSec: 204,
			note: "Connect this to production readiness.",
			url: "https://share.snipd.com/snip/snip-123",
		});

		const profile = (sourceProfileRepo.upsertForDocument as ReturnType<typeof mock>).mock
			.calls[0]?.[0] as NewSourceProfile;
		expect(profile.origin).toBe("podcast");
		expect(profile.completeness).toBe("transcript_only");
		expect(profile.claimPolicy).toBe("limited_synthesis");
		expect(profile.missingMaterial).toContain("full_podcast_context");
	});

	test("best-effort enriches a podcast with the Snipd episode export", async () => {
		const exportEpisode = mock(() =>
			Promise.resolve(
				ok({
					episodeId: "308a6b2b-9133-44c9-8364-f95cda073830",
					content: "# Episode\n\n## AI description\nA detailed episode summary.",
					metadata: { ["latest_snip_update_ts"]: "2026-07-19T00:00:00Z" },
					audioUrl: "https://cdn.example.com/episode.mp3",
					feedUrl: "https://feeds.example.com/show.xml",
				}),
			),
		);
		const deps = createDeps([mockPodcastHighlight], null, {
			snipdClient: { exportEpisode },
		});
		let capturedDoc: NewDocument | undefined;
		(deps.documentRepo.create as ReturnType<typeof mock>).mockImplementation(
			(data: NewDocument) => {
				capturedDoc = data;
				return Promise.resolve(ok({ ...mockDbDocument, ...data } as Document));
			},
		);

		const result = await ingestHighlights({ bookIds: ["62120070"] }, deps);

		expect(exportEpisode).toHaveBeenCalledWith("308a6b2b-9133-44c9-8364-f95cda073830");
		expect(capturedDoc?.content).toContain("A detailed episode summary.");
		expect(capturedDoc?.content).toContain("## Imported Readwise highlights");
		expect(capturedDoc?.modality).toBe("audio");
		expect(capturedDoc?.modalityMetadata).toMatchObject({
			sourceCoverage: "snipd_export",
			transcriptCoverage: "snippets",
			sourceAudioUrl: "https://cdn.example.com/episode.mp3",
			sourceFeedUrl: "https://feeds.example.com/show.xml",
			snipdEpisodeId: "308a6b2b-9133-44c9-8364-f95cda073830",
			snipdExportMetadata: { ["latest_snip_update_ts"]: "2026-07-19T00:00:00Z" },
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.routableDocs[0]).toMatchObject({
				modality: "audio",
				sourceUrl: "https://cdn.example.com/episode.mp3",
			});
		}
	});

	test("preserves an acquired full transcript and avoids retranscription on later Snipd syncs", async () => {
		const exportEpisode = mock(() =>
			Promise.resolve(
				ok({
					episodeId: "308a6b2b-9133-44c9-8364-f95cda073830",
					content: "# Episode\n\n## AI description\nUpdated episode summary.",
					metadata: null,
					audioUrl: "https://cdn.example.com/episode.mp3",
				}),
			),
		);
		const existing = {
			...mockDbDocument,
			id: "readwise_book_62120070",
			content: "Old imported material.\n\n## Full episode transcript\n\nComplete transcript text.",
			modality: "audio" as const,
			modalityMetadata: {
				transcriptCoverage: "full",
				sourceCoverage: "full_transcript",
				sourceAudioUrl: "https://cdn.example.com/episode.mp3",
			},
			updatedAt: new Date("2026-07-20T00:00:00.000Z"),
		};
		const deps = createDeps([mockPodcastHighlight], existing, {
			snipdClient: { exportEpisode },
		});

		const result = await ingestHighlights({ fullResync: true }, deps);

		expect(result.ok).toBe(true);
		expect(deps.documentRepo.update).toHaveBeenCalledWith(
			"readwise_book_62120070",
			expect.objectContaining({
				content: expect.stringContaining("Complete transcript text."),
				modalityMetadata: expect.objectContaining({
					sourceCoverage: "full_transcript",
					transcriptCoverage: "full",
				}),
			}),
		);
		if (result.ok) expect(result.value.routableDocs[0]?.modality).toBe("text");
	});

	test("stores a publisher transcript and bypasses Deepgram routing on first Snipd ingestion", async () => {
		const exportEpisode = mock(() =>
			Promise.resolve(
				ok({
					episodeId: "308a6b2b-9133-44c9-8364-f95cda073830",
					content: "# Episode\n\n## AI description\nA detailed episode summary.",
					metadata: null,
					audioUrl: "https://cdn.example.com/episode.mp3",
					feedUrl: "https://feeds.example.com/show.xml",
					transcript: {
						transcript:
							"Host: Welcome to the complete episode. Guest: This is the publisher transcript.",
						segments: [
							{
								start: 0,
								end: 4,
								text: "Welcome to the complete episode.",
								speaker: "Host",
							},
							{
								start: 4,
								end: 9,
								text: "This is the publisher transcript.",
								speaker: "Guest",
							},
						],
						chapters: [
							{
								id: "intro",
								title: "Introduction",
								start: 0,
								end: 9,
							},
						],
						durationSec: 9,
						speakerCount: 2,
						language: "en",
						provider: "publisher" as const,
						sourceUrl: "https://publisher.example.com/episode",
					},
				}),
			),
		);
		const deps = createDeps([mockPodcastHighlight], null, {
			snipdClient: { exportEpisode },
		});
		let capturedDoc: NewDocument | undefined;
		(deps.documentRepo.create as ReturnType<typeof mock>).mockImplementation(
			(data: NewDocument) => {
				capturedDoc = data;
				return Promise.resolve(ok({ ...mockDbDocument, ...data } as Document));
			},
		);

		const result = await ingestHighlights({ bookIds: ["62120070"] }, deps);

		expect(result.ok).toBe(true);
		expect(capturedDoc?.modality).toBe("audio");
		expect(capturedDoc?.content).toContain("## Full episode transcript");
		expect(capturedDoc?.content).toContain("This is the publisher transcript.");
		expect(capturedDoc?.modalityMetadata).toMatchObject({
			sourceCoverage: "full_transcript",
			transcriptCoverage: "full",
			transcriptProvider: "publisher",
			transcriptSourceUrl: "https://publisher.example.com/episode",
			durationSec: 9,
			speakerCount: 2,
			language: "en",
			transcriptChapters: [
				{
					id: "intro",
					title: "Introduction",
					start: 0,
					end: 9,
				},
			],
		});
		if (result.ok) {
			expect(result.value.routableDocs[0]).toMatchObject({
				modality: "text",
			});
			expect(result.value.routableDocs[0]?.sourceUrl).toBeUndefined();
		}
	});

	test("full resync enriches an unchanged existing podcast", async () => {
		const exportEpisode = mock(() =>
			Promise.resolve(
				ok({
					episodeId: "308a6b2b-9133-44c9-8364-f95cda073830",
					content: "# Episode\n\n## AI description\nRetrospective enrichment.",
					metadata: null,
				}),
			),
		);
		const existing = {
			...mockDbDocument,
			id: "readwise_book_62120070",
			updatedAt: new Date("2026-07-20T00:00:00.000Z"),
		};
		const deps = createDeps([mockPodcastHighlight], existing, {
			snipdClient: { exportEpisode },
		});

		const result = await ingestHighlights({ fullResync: true }, deps);

		expect(result.ok).toBe(true);
		expect(exportEpisode).toHaveBeenCalledTimes(1);
		expect(deps.documentRepo.update).toHaveBeenCalledWith(
			"readwise_book_62120070",
			expect.objectContaining({
				content: expect.stringContaining("Retrospective enrichment."),
				modalityMetadata: expect.objectContaining({ sourceCoverage: "snipd_export" }),
			}),
		);
		if (result.ok) expect(result.value.routableDocs).toHaveLength(1);
	});

	test("builds correct content format with note and location", async () => {
		const deps = createDeps([mockHighlightWithNote]);
		let capturedDoc: NewDocument | undefined;
		(deps.documentRepo.create as ReturnType<typeof mock>).mockImplementation(
			(data: NewDocument) => {
				capturedDoc = data;
				return Promise.resolve(ok({ ...mockDbDocument, ...data } as Document));
			},
		);

		await ingestHighlights({}, deps);

		expect(capturedDoc?.content).toBeDefined();
		const content = capturedDoc?.content ?? "";
		expect(content).toContain("[Highlights from:");
		expect(content).toContain("[Author: John Doe]");
		expect(content).toContain("[Source: books]");
		expect(content).toContain("---");
		expect(content).toContain('"Practice makes perfect."');
		expect(content).toContain("Note: This applies especially to coding.");
		expect(content).toContain("Location: 99");
	});

	test("builds correct content format without note", async () => {
		const deps = createDeps([mockHighlight]);
		let capturedDoc: NewDocument | undefined;
		(deps.documentRepo.create as ReturnType<typeof mock>).mockImplementation(
			(data: NewDocument) => {
				capturedDoc = data;
				return Promise.resolve(ok({ ...mockDbDocument, ...data } as Document));
			},
		);

		await ingestHighlights({}, deps);

		const content = capturedDoc?.content ?? "";
		expect(content).toContain('"The best way to learn is to do."');
		expect(content).not.toContain("Note:");
	});

	test("emits document_ingested event for each new source document", async () => {
		const highlight2: ReadwiseHighlight = {
			...mockHighlight,
			id: "hl-3",
			bookId: "book-456",
			title: "Second Book",
		};
		const deps = createDeps([mockHighlight, highlight2]);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.booksInserted).toBe(2);
		}
		// eventRepo.create called once per inserted book
		expect(deps.eventRepo.create).toHaveBeenCalledTimes(2);
	});

	test("processes source groups with bounded concurrency", async () => {
		const highlights = Array.from({ length: 12 }, (_, index) => ({
			...mockHighlight,
			id: `hl-${index}`,
			bookId: `book-${index}`,
			title: `Book ${index}`,
		}));
		let active = 0;
		let maxActive = 0;
		const documentRepo = createMockDocumentRepo(null);
		const findById = mock(async () => {
			active++;
			maxActive = Math.max(maxActive, active);
			await new Promise((resolve) => setTimeout(resolve, 10));
			active--;
			return ok(null);
		});
		const deps = createDeps(highlights, null, {
			documentRepo: { ...documentRepo, findById },
		});

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		expect(maxActive).toBe(8);
		expect(findById).toHaveBeenCalledTimes(12);
		if (result.ok) expect(result.value.booksInserted).toBe(12);
	});

	test("returns insertedDocs with correct modality/url/category shape for routing", async () => {
		const deps = createDeps([mockHighlight]);

		const result = await ingestHighlights({}, deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.insertedDocs).toHaveLength(1);
			const doc = result.value.insertedDocs[0];
			expect(doc?.modality).toBe("text");
			expect(doc?.category).toBe("highlight");
			expect(doc?.htmlContent).toBeNull();
			expect(doc?.url).toBe("https://example.com/book");
			expect(doc?.id).toBe("readwise_book_book-123");
			expect(doc?.approvalMode).toBe("direct");
		}
	});

	test("reroutes updated books so new user highlights reach Knowledge Assembly", async () => {
		const oldDoc: Document = {
			...mockDbDocument,
			id: "readwise_book_62120070",
			updatedAt: new Date("2024-01-01"),
		};
		const deps = createDeps([mockPodcastHighlight], oldDoc);

		const result = await ingestHighlights({ bookIds: ["62120070"] }, deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.insertedDocs).toHaveLength(0);
			expect(result.value.routableDocs).toEqual([
				expect.objectContaining({
					id: "readwise_book_62120070",
					category: "podcast",
					approvalMode: "direct",
				}),
			]);
		}
		expect(deps.documentRepo.updateProcessingStatus).toHaveBeenCalledWith(
			"readwise_book_62120070",
			"queued",
		);
	});

	test("returns validation error when fullResync and updatedAfter both specified", async () => {
		const deps = createDeps([mockHighlight]);

		const result = await ingestHighlights(
			{ fullResync: true, updatedAfter: new Date("2024-01-01") },
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("HIGHLIGHT_INGEST_VALIDATION_ERROR");
		}
	});

	test("uses sourceUrl from highlight as document URL, falls back to bookreview", async () => {
		const noUrlHighlight: ReadwiseHighlight = {
			...mockHighlight,
			sourceUrl: null,
			bookId: "book-999",
		};
		const deps = createDeps([noUrlHighlight]);
		let capturedDoc: NewDocument | undefined;
		(deps.documentRepo.create as ReturnType<typeof mock>).mockImplementation(
			(data: NewDocument) => {
				capturedDoc = data;
				return Promise.resolve(ok({ ...mockDbDocument, ...data } as Document));
			},
		);

		await ingestHighlights({}, deps);

		expect(capturedDoc?.url).toBe("https://readwise.io/bookreview/book-999");
	});
});
