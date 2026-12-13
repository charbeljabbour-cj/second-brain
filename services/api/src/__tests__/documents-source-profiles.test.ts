import { describe, expect, mock, test } from "bun:test";
import {
	PointType,
	SourceProfileCompleteness,
	SourceProfileOrigin,
	SourceProfileTrust,
	summarizeCorpusCoverageCounts,
} from "@my-second-brain/domain";
import { ok } from "@my-second-brain/shared";
import { appRouter } from "../routers/app.ts";
import type { Dependencies, TRPCContext } from "../trpc/context.ts";
import { createCallerFactory } from "../trpc/trpc.ts";

const sourceProfile = {
	id: "source-profile-1",
	documentId: "doc-1",
	origin: "reader" as const,
	completeness: "complete" as const,
	trust: "standard" as const,
	claimPolicy: "full_synthesis" as const,
	availableMaterial: ["metadata", "text_content"],
	missingMaterial: [],
	highIntentSignal: false,
	privateSensitive: false,
	processingPolicy: {
		canUseForSynthesis: true,
		canUseForCreator: true,
		canUseForPublishing: true,
		autoRunnableGapTypes: ["fetch_reader_html"],
		manualGapReasons: [],
	},
	createdAt: new Date("2026-06-22T00:00:00Z"),
	updatedAt: new Date("2026-06-22T00:00:00Z"),
};

const document = {
	id: "doc-1",
	url: "https://example.com/article",
	title: "Source Profile Article",
	author: "Author",
	source: "example.com",
	category: "article" as const,
	location: "new" as const,
	modality: "text" as const,
	modalityMetadata: null,
	tags: {},
	siteName: "Example",
	wordCount: 1000,
	status: "queued" as const,
	summary: "Summary",
	content: "Full article text",
	htmlContent: "<p>Full article text</p>",
	imageUrl: null,
	readingProgress: 0,
	lastError: null,
	processingStatus: "completed" as const,
	processingError: null,
	processingAttempts: 1,
	processingStartedAt: new Date("2026-06-22T00:01:00Z"),
	processingCompletedAt: new Date("2026-06-22T00:02:00Z"),
	processingUpdatedAt: new Date("2026-06-22T00:02:00Z"),
	savedAt: new Date("2026-06-22T00:00:00Z"),
	publishedAt: null,
	firstOpenedAt: null,
	lastOpenedAt: null,
	processedAt: null,
	createdAt: new Date("2026-06-22T00:00:00Z"),
	updatedAt: new Date("2026-06-22T00:00:00Z"),
};

function createCaller() {
	const findAll = mock(async () =>
		ok({
			items: [document],
			total: 1,
			limit: 50,
			offset: 0,
			hasMore: false,
		}),
	);
	const scroll = mock(async () =>
		ok({
			points: [
				{
					id: "vector-1",
					score: 1,
					payload: {
						pointType: PointType.Highlight,
						documentId: "doc-1",
						highlightId: "highlight-1",
						text: "A useful embedded highlight.",
						charStart: 10,
						charEnd: 38,
						tags: ["manual-ingestion-done"],
						concepts: ["Knowledge Management"],
						createdAt: new Date("2026-06-22T00:00:00Z"),
					},
				},
			],
			nextOffset: null,
		}),
	);
	const deps = {
		documentRepo: {
			findAll,
			findById: async () => ok(document),
			countByStatus: async () =>
				ok(
					Object.fromEntries([
						["queued", 1],
						["proposing", 0],
						["awaiting_approval", 0],
						["committed", 0],
						["skipped", 0],
						["error", 0],
					]),
				),
			countByProcessingStatus: async () =>
				ok({ queued: 0, processing: 0, completed: 1, failed: 0 }),
		},
		sourceProfileRepo: {
			findByDocumentIds: async () => ok([sourceProfile]),
			findByDocumentId: async () => ok(sourceProfile),
			getCoverageSummary: async () =>
				ok(
					summarizeCorpusCoverageCounts({
						totalSources: 3,
						byCompleteness: {
							[SourceProfileCompleteness.Complete]: 1,
							[SourceProfileCompleteness.Partial]: 1,
							[SourceProfileCompleteness.MissingSource]: 1,
						},
						byOrigin: {
							[SourceProfileOrigin.Reader]: 1,
							[SourceProfileOrigin.BookHighlights]: 1,
							[SourceProfileOrigin.Unknown]: 1,
						},
						byTrust: {
							[SourceProfileTrust.Standard]: 1,
							[SourceProfileTrust.HighIntent]: 1,
							[SourceProfileTrust.Unknown]: 1,
						},
						synthesisAllowedSources: 2,
					}),
				),
		},
		vectorStore: {
			scroll,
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

	return { caller: createCallerFactory(appRouter)(ctx), findAll, scroll };
}

describe("documents router Source Profiles", () => {
	test("includes Source Profile policy in document list responses", async () => {
		const { caller } = createCaller();

		const result = await caller.documents.list({ limit: 50, offset: 0 });

		expect(result.items).toHaveLength(1);
		expect(result.items[0]?.sourceProfile?.origin).toBe("reader");
		expect(result.items[0]?.sourceProfile?.completeness).toBe("complete");
		expect(result.items[0]?.sourceProfile?.claimPolicy).toBe("full_synthesis");
		expect(result.items[0]?.processingStatus).toBe("completed");
	});

	test("includes Source Profile policy in document detail responses", async () => {
		const { caller } = createCaller();

		const result = await caller.documents.get({ id: "doc-1" });

		expect(result?.sourceProfile?.origin).toBe("reader");
		expect(result?.sourceProfile?.processingPolicy.canUseForSynthesis).toBe(true);
	});

	test("passes Source Profile filters into document list queries", async () => {
		const { caller, findAll } = createCaller();

		await caller.documents.list({
			limit: 50,
			offset: 0,
			sourceCompleteness: "partial",
			sourceOrigin: "book_highlights",
			processingStatus: "failed",
		});

		expect(findAll).toHaveBeenCalledWith(
			{ limit: 50, offset: 0 },
			{
				processingStatus: "failed",
				sourceCompleteness: "partial",
				sourceOrigin: "book_highlights",
			},
		);
	});

	test("returns Corpus Coverage summary derived from Source Profiles", async () => {
		const { caller } = createCaller();

		const result = await caller.documents.coverage();

		expect(result.totalSources).toBe(3);
		expect(result.partialUsefulSources).toBe(1);
		expect(result.missingOrUnknownSources).toBe(1);
		expect(result.byOrigin.book_highlights.count).toBe(1);
	});

	test("lists embedded highlights for a document from the vector store", async () => {
		const { caller, scroll } = createCaller();

		const result = await caller.documents.highlights({ id: "doc-1", limit: 50 });

		expect(scroll).toHaveBeenCalledWith({
			limit: 50,
			withPayload: true,
			filter: {
				documentId: "doc-1",
				pointType: PointType.Highlight,
			},
		});
		expect(result.items).toHaveLength(1);
		expect(result.items[0]?.text).toBe("A useful embedded highlight.");
		expect(result.items[0]?.highlightId).toBe("highlight-1");
		expect(result.items[0]?.tags).toEqual(["manual-ingestion-done"]);
		expect(result.hasMore).toBe(false);
	});
});
