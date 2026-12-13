/**
 * Sync Reader Workflow Tests
 *
 * Tests for the Reader sync workflow functions.
 */

import { describe, expect, test } from "bun:test";
import { summarizeCorpusCoverageCounts } from "@my-second-brain/domain";
import { err, ok } from "@my-second-brain/shared";
import type { WorkflowDeps } from "../deps.ts";
import { createEventMetadata } from "../inngest/events.ts";
import { buildTaggedReaderRoutingEvents } from "../inngest/functions/process-tagged-document.ts";
import { buildRoutingEvents, executeSyncWithDeps } from "../inngest/functions/sync-reader.ts";

// =============================================================================
// Mock Helpers
// =============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockDeps(overrides: Partial<WorkflowDeps> = {}): WorkflowDeps {
	return {
		documentRepo: createMockDocumentRepo(),
		sourceProfileRepo: createMockSourceProfileRepo(),
		proposalRepo: createMockProposalRepo(),
		approvalRepo: createMockApprovalRepo(),
		eventRepo: createMockEventRepo(),
		runRepo: createMockRunRepo(),
		readerClient: createMockReaderClient(),
		llmClient: createMockLLMClient(),
		readwiseClient: createMockReadwiseClient(),
		...overrides,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockRunRepo(): any {
	let runIdCounter = 0;
	return {
		findById: async () => ok(null),
		findByDocumentId: async () => ok([]),
		findAll: async () => ok({ items: [], total: 0, hasMore: false }),
		create: async () => {
			runIdCounter++;
			return ok({ id: `run_${runIdCounter}`, status: "pending", startedAt: null });
		},
		update: async () => ok({ id: "run_123" }),
		start: async () => ok({ id: "run_123", status: "running", startedAt: new Date() }),
		complete: async () => ok({ id: "run_123", status: "completed" }),
		fail: async () => ok({ id: "run_123", status: "failed" }),
		cancel: async () => ok({ id: "run_123", status: "cancelled" }),
		updateProgress: async () => ok({ id: "run_123" }),
		delete: async () => ok(true),
		getMetrics: async () => ok({ total: 0, byStatus: {}, averageDurationMs: null, successRate: 0 }),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockDocumentRepo(): any {
	return {
		findById: async () => ok(null),
		findAll: async () => ok({ items: [], total: 0, hasMore: false }),
		findQueued: async () => ok([]),
		create: async () => ok({ id: "doc_123" }),
		update: async () => ok({ id: "doc_123" }),
		updateStatus: async () => ok({ id: "doc_123" }),
		delete: async () => ok(true),
		countByStatus: async () => ok({ queued: 0, proposing: 0, completed: 0 }),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockSourceProfileRepo(): any {
	return {
		findById: async () => ok(null),
		findByDocumentId: async () => ok(null),
		findByDocumentIds: async () => ok([]),
		findAll: async () => ok({ items: [], total: 0, hasMore: false }),
		create: async () => ok({ id: "source_profile_123" }),
		upsertForDocument: async () => ok({ id: "source_profile_123" }),
		update: async () => ok({ id: "source_profile_123" }),
		deleteByDocumentId: async () => ok(true),
		countByCompleteness: async () => ok({}),
		getCoverageSummary: async () =>
			ok(
				summarizeCorpusCoverageCounts({
					totalSources: 0,
					byCompleteness: {},
					byOrigin: {},
					byTrust: {},
					synthesisAllowedSources: 0,
				}),
			),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockProposalRepo(): any {
	return {
		findById: async () => ok(null),
		findByDocumentId: async () => ok(null),
		create: async () => ok({ id: "prop_123" }),
		updateCandidates: async () => ok({ id: "prop_123" }),
		delete: async () => ok(true),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockApprovalRepo(): any {
	return {
		findById: async () => ok(null),
		findByDocumentId: async () => ok([]),
		create: async () => ok({ id: "appr_123" }),
		approve: async () => ok({ id: "appr_123" }),
		reject: async () => ok({ id: "appr_123" }),
		markPublished: async () => ok({ id: "appr_123" }),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockEventRepo(): any {
	return {
		create: async () => ok({ id: "evt_123" }),
		findByCorrelationId: async () => ok([]),
		findByType: async () => ok({ items: [], total: 0, hasMore: false }),
		findRecent: async () => ok([]),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockReaderClient(): any {
	return {
		listDocuments: async () => ok({ documents: [], nextPageCursor: undefined }),
		fetchAllDocuments: async () => ok([]),
		getDocument: async () => ok(null),
		updateDocument: async () => ok({ id: "doc_123" }),
		archiveDocument: async () => ok(true),
		deleteDocument: async () => ok(true),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockLLMClient(): any {
	return {
		generate: async () => ok({ text: "test", model: "test-model" }),
		generateJSON: async () => ok({ data: {}, model: "test-model" }),
		generateProposals: async () => ok({ candidates: [], model: "test-model" }),
		generateAnswer: async () => ok({ answer: "test", model: "test-model" }),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockReadwiseClient(): any {
	return {
		createHighlight: async () => ok({ id: "hl_123" }),
		createHighlightsBatch: async () => ok({ highlightIds: [], errors: [] }),
		listHighlights: async () => ok({ highlights: [] }),
		getHighlight: async () => ok(null),
		updateHighlight: async () => ok({ id: "hl_123" }),
		deleteHighlight: async () => ok(true),
		addTags: async () => ok(true),
	};
}

// =============================================================================
// Execute Sync Tests
// =============================================================================

describe("executeSyncWithDeps", () => {
	test("returns empty result when no documents found", async () => {
		const deps = createMockDeps();

		const result = await executeSyncWithDeps({ locations: ["new", "later"] }, deps);

		expect(result.inserted).toBe(0);
		expect(result.updated).toBe(0);
		expect(result.unchanged).toBe(0);
		expect(result.total).toBe(0);
		expect(result.insertedIds).toEqual([]);
		expect(result.error).toBeNull();
	});

	test("respects updatedAfter parameter", async () => {
		const updatedAfter = new Date("2024-01-01").toISOString();
		const deps = createMockDeps();

		const result = await executeSyncWithDeps({ locations: ["new"], updatedAfter }, deps);

		expect(result.error).toBeNull();
	});

	test("handles reader client errors", async () => {
		const deps = createMockDeps({
			readerClient: {
				...createMockReaderClient(),
				fetchAllDocuments: async () =>
					err({
						code: "READER_API_ERROR" as const,
						message: "API error",
						statusCode: 500,
					}),
			},
		});

		const result = await executeSyncWithDeps({ locations: ["new"] }, deps);

		expect(result.error).toBeDefined();
		expect(result.error).toContain("API error");
	});

	test("handles rate limit errors", async () => {
		const deps = createMockDeps({
			readerClient: {
				...createMockReaderClient(),
				fetchAllDocuments: async () =>
					err({
						code: "READER_RATE_LIMIT" as const,
						message: "Rate limited",
						retryAfterMs: 60000,
					}),
			},
		});

		const result = await executeSyncWithDeps({ locations: ["new"] }, deps);

		expect(result.error).toBeDefined();
	});

	test("processes multiple locations", async () => {
		const deps = createMockDeps();

		const result = await executeSyncWithDeps({ locations: ["new", "later", "shortlist"] }, deps);

		expect(result.error).toBeNull();
	});
});

// =============================================================================
// Sync Result Structure Tests
// =============================================================================

describe("Sync result structure", () => {
	test("result has correct shape", async () => {
		const deps = createMockDeps();

		const result = await executeSyncWithDeps({ locations: ["new"] }, deps);

		expect(typeof result.inserted).toBe("number");
		expect(typeof result.updated).toBe("number");
		expect(typeof result.unchanged).toBe("number");
		expect(typeof result.total).toBe("number");
		expect(Array.isArray(result.insertedIds)).toBe(true);
		expect(Array.isArray(result.updatedIds)).toBe(true);
		// New run tracking fields
		expect("runId" in result).toBe(true);
		expect("durationMs" in result).toBe(true);
	});

	test("latestUpdate is ISO string or null", async () => {
		const deps = createMockDeps();

		const result = await executeSyncWithDeps({ locations: ["new"] }, deps);

		if (result.latestUpdate !== null) {
			const parsed = new Date(result.latestUpdate);
			expect(parsed.toString()).not.toBe("Invalid Date");
		}
	});

	test("includes run tracking fields", async () => {
		const deps = createMockDeps();

		const result = await executeSyncWithDeps({ locations: ["new"], triggeredBy: "test" }, deps);

		// runId should be set from the run logging
		expect(result.runId).not.toBeNull();
		expect(result.durationMs).not.toBeNull();
		expect(typeof result.durationMs).toBe("number");
	});
});

describe("buildRoutingEvents", () => {
	test("always defers tagged Reader videos to the Video Queue", () => {
		const events = buildTaggedReaderRoutingEvents(
			{
				id: "tagged-video-doc",
				modality: "video",
				url: "https://read.readwise.io/read/tagged-video-doc",
				sourceUrl: "https://www.youtube.com/watch?v=TV6f2weVgCI",
				category: "video",
				htmlContent: null,
				approvalMode: "direct",
			},
			createEventMetadata("test"),
		);

		expect(events.map((event) => event.name)).toEqual(["pkm/source.ready_for_synthesis"]);
		expect(events[0]?.data).toMatchObject({
			documentId: "tagged-video-doc",
			sourceMaterialKind: "transcript",
			modality: "video",
		});
	});

	test("routes direct text ingestion to Knowledge Assembly", () => {
		const events = buildRoutingEvents(
			[
				{
					id: "doc-1",
					modality: "text",
					url: "https://example.com/article",
					category: "article",
					htmlContent: null,
					approvalMode: "direct",
				},
			],
			createEventMetadata("test"),
		);

		expect(events.map((event) => event.name)).toEqual(["pkm/source.ready_for_synthesis"]);
		const pipelineEvent = events[0];
		expect(pipelineEvent?.name).toBe("pkm/source.ready_for_synthesis");
		if (pipelineEvent?.name === "pkm/source.ready_for_synthesis") {
			expect(pipelineEvent.data.force).toBe(true);
			expect(pipelineEvent.data.sourceMaterialKind).toBe("text");
			expect(pipelineEvent.data.modality).toBe("text");
		}
	});

	test("routes legacy review text ingestion to Knowledge Assembly without approval", () => {
		const events = buildRoutingEvents(
			[
				{
					id: "doc-1",
					modality: "text",
					url: "https://example.com/article",
					category: "article",
					htmlContent: null,
					approvalMode: "review",
				},
			],
			createEventMetadata("test"),
		);

		expect(events.map((event) => event.name)).toEqual(["pkm/source.ready_for_synthesis"]);
		const pipelineEvent = events[0];
		expect(pipelineEvent?.name).toBe("pkm/source.ready_for_synthesis");
		if (pipelineEvent?.name === "pkm/source.ready_for_synthesis") {
			expect(pipelineEvent.data.force).toBe(false);
		}
	});

	test("routes Reader videos with the original source URL", () => {
		const events = buildRoutingEvents(
			[
				{
					id: "video-doc-1",
					modality: "video",
					url: "https://read.readwise.io/read/video-doc-1",
					sourceUrl: "https://www.youtube.com/watch?v=TV6f2weVgCI",
					category: "video",
					htmlContent: null,
					approvalMode: "direct",
				},
			],
			createEventMetadata("test"),
		);

		expect(events.map((event) => event.name)).toEqual(["pkm/video.process_requested"]);
		const event = events[0];
		expect(event?.name).toBe("pkm/video.process_requested");
		if (event?.name === "pkm/video.process_requested") {
			expect(event.data.videoUrl).toBe("https://www.youtube.com/watch?v=TV6f2weVgCI");
			expect(event.data.sourcePlatform).toBe("youtube");
		}
	});

	test("keeps Reader videos queued when bulk sync defers visual processing", () => {
		const events = buildRoutingEvents(
			[
				{
					id: "video-doc-queued",
					modality: "video",
					url: "https://read.readwise.io/read/video-doc-queued",
					sourceUrl: "https://www.youtube.com/watch?v=TV6f2weVgCI",
					category: "video",
					htmlContent: null,
					approvalMode: "direct",
				},
			],
			createEventMetadata("test"),
			{ deferVideosToQueue: true },
		);

		expect(events.map((event) => event.name)).toEqual(["pkm/source.ready_for_synthesis"]);
		expect(events[0]?.data).toMatchObject({
			documentId: "video-doc-queued",
			sourceMaterialKind: "transcript",
			modality: "video",
		});
	});

	test("routes Reader PDFs with raw source URL and PDF format", () => {
		const events = buildRoutingEvents(
			[
				{
					id: "pdf-doc-1",
					modality: "document",
					url: "https://read.readwise.io/read/pdf-doc-1",
					sourceUrl: "https://readwise.io/reader/document_raw_content/466805538",
					rawSourceUrl: "https://s3.amazonaws.com/readwise-reader/report?signature=temporary",
					category: "pdf",
					htmlContent: null,
					approvalMode: "direct",
				},
			],
			createEventMetadata("test"),
		);

		expect(events.map((event) => event.name)).toEqual(["pkm/document.process_requested"]);
		const event = events[0];
		expect(event?.name).toBe("pkm/document.process_requested");
		if (event?.name === "pkm/document.process_requested") {
			expect(event.data.documentUrl).toBe(
				"https://s3.amazonaws.com/readwise-reader/report?signature=temporary",
			);
			expect(event.data.format).toBe("pdf");
		}
	});

	test("routes Reader EPUBs through the chapter-aware EPUB processor", () => {
		const events = buildRoutingEvents(
			[
				{
					id: "epub-doc-1",
					modality: "document",
					url: "https://read.readwise.io/read/epub-doc-1",
					sourceUrl: "https://readwise.io/reader/document_raw_content/60493111",
					rawSourceUrl: "https://s3.amazonaws.com/readwise-reader/book?signature=temporary",
					category: "epub",
					htmlContent: null,
					approvalMode: "direct",
					readerFinalTag: "msb:manual-done",
				},
			],
			createEventMetadata("test"),
		);

		expect(events.map((event) => event.name)).toEqual(["pkm/book.epub_process_requested"]);
		const event = events[0];
		expect(event?.name).toBe("pkm/book.epub_process_requested");
		if (event?.name === "pkm/book.epub_process_requested") {
			expect(event.data.documentUrl).toBe(
				"https://s3.amazonaws.com/readwise-reader/book?signature=temporary",
			);
			expect(event.data.origin).toBe("reader");
			expect(event.data.force).toBe(true);
			expect(event.data.readerFinalTag).toBe("msb:manual-done");
		}
	});
});
