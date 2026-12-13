import { describe, expect, mock, test } from "bun:test";
import { PointType } from "@my-second-brain/domain";
import { ok } from "@my-second-brain/shared";
import type { IEmbeddingClient } from "../ports/embedding.ts";
import type { CreateNodeInput, IGraphStore } from "../ports/graph-store.ts";
import type { Document, IDocumentRepository, IEventRepository } from "../ports/repositories.ts";
import type { IVectorStore, VectorPoint } from "../ports/vector-store.ts";
import { appendImportedHighlightsAppendix } from "../use-cases/imported-highlights.ts";
import { indexDocument } from "../use-cases/indexing.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("indexDocument", () => {
	test("uses deterministic UUID point ids for raw chunks while preserving readable chunk ids", async () => {
		const document = makeDocument({
			id: "01kvjh1stn729n9kx2ca5ysh66",
			htmlContent: "<p>Before the cloud, building software required pre-acquired servers.</p>",
		});
		let capturedPoints: readonly VectorPoint[] = [];
		const createdNodes: CreateNodeInput[] = [];
		const deleteByFilter = mock(async () => ok(0));

		const result = await indexDocument(
			{ documentId: document.id, scope: "raw", force: true },
			{
				documentRepo: {
					findById: mock(async () => ok(document)),
				} as unknown as IDocumentRepository,
				embeddingClient: {
					embedBatch: mock(async (texts: readonly string[]) =>
						ok({
							embeddings: texts.map(() => ({
								vector: [0.1, 0.2, 0.3],
								model: "voyage-3.5",
								dimensions: 3,
							})),
							model: "voyage-3.5",
							totalTokens: 12,
						}),
					),
					getDefaultDimensions: mock(() => 3),
					getModel: mock(() => "voyage-3.5"),
				} as IEmbeddingClient,
				vectorStore: {
					deleteByFilter,
					upsertBatch: mock(async (points: readonly VectorPoint[]) => {
						capturedPoints = points;
						return ok(undefined);
					}),
				} as unknown as IVectorStore,
				graphStore: {
					deleteChunksByDocument: mock(async () => ok(0)),
					createNode: mock(async (input: CreateNodeInput) => {
						createdNodes.push(input);
						return ok(undefined as never);
					}),
					createEdge: mock(async () => ok(undefined as never)),
				} as unknown as IGraphStore,
				eventRepo: {
					create: mock(async () => ok(undefined as never)),
				} as unknown as IEventRepository,
			},
		);

		expect(result.ok).toBe(true);
		expect(deleteByFilter).toHaveBeenCalledWith({
			documentId: document.id,
			pointType: PointType.RawChunk,
		});
		expect(capturedPoints).toHaveLength(1);
		const point = capturedPoints[0];
		expect(point?.id).toMatch(uuidPattern);
		expect(point?.payload.pointType).toBe(PointType.RawChunk);
		expect(point?.payload.chunkId).toBe("01kvjh1stn729n9kx2ca5ysh66_chunk_0");

		const chunkNode = createdNodes.find((node) => node.type === "Chunk");
		expect(chunkNode?.id).toBe(point?.payload.chunkId);
	});

	test("does not delete vectors for force curated indexing while curated reindex is a no-op", async () => {
		const document = makeDocument({
			id: "01kvjh1stn729n9kx2ca5ysh66",
			htmlContent: "<p>Already committed transcript highlights.</p>",
		});
		const deleteByFilter = mock(async () => ok(0));
		const deleteChunksByDocument = mock(async () => ok(0));

		const result = await indexDocument(
			{ documentId: document.id, scope: "curated", force: true },
			{
				documentRepo: {
					findById: mock(async () => ok(document)),
				} as unknown as IDocumentRepository,
				embeddingClient: {
					embedBatch: mock(async () =>
						ok({
							embeddings: [],
							model: "voyage-3.5",
							totalTokens: 0,
						}),
					),
					getDefaultDimensions: mock(() => 3),
					getModel: mock(() => "voyage-3.5"),
				} as IEmbeddingClient,
				vectorStore: {
					deleteByFilter,
					upsertBatch: mock(async () => ok(undefined)),
				} as unknown as IVectorStore,
				graphStore: {
					deleteChunksByDocument,
					createNode: mock(async () => ok(undefined as never)),
					createEdge: mock(async () => ok(undefined as never)),
				} as unknown as IGraphStore,
				eventRepo: {
					create: mock(async () => ok(undefined as never)),
				} as unknown as IEventRepository,
			},
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.chunksIndexed).toBe(0);
		expect(deleteByFilter).not.toHaveBeenCalled();
		expect(deleteChunksByDocument).not.toHaveBeenCalled();
	});

	test("keeps imported user highlights out of raw book chunks", async () => {
		const content = appendImportedHighlightsAppendix("# Book\n\nFull owned source text.", [
			{
				id: "highlight-1",
				text: "A user-selected passage.",
				rawText: null,
				note: null,
				startSec: null,
				location: 12,
				locationType: "page",
				url: null,
				highlightedAt: null,
				tags: [],
				origin: "user_highlight",
			},
		]);
		const document = makeDocument({
			id: "readwise_book_1",
			category: "epub",
			content,
			htmlContent: null,
		});
		const embeddedTexts: string[] = [];

		const result = await indexDocument(
			{ documentId: document.id, scope: "raw", force: true },
			{
				documentRepo: {
					findById: mock(async () => ok(document)),
				} as unknown as IDocumentRepository,
				embeddingClient: {
					embedBatch: mock(async (texts: readonly string[]) => {
						embeddedTexts.push(...texts);
						return ok({
							embeddings: texts.map(() => ({
								vector: [0.1, 0.2, 0.3],
								model: "voyage-3.5",
								dimensions: 3,
							})),
							model: "voyage-3.5",
							totalTokens: 12,
						});
					}),
					getDefaultDimensions: mock(() => 3),
					getModel: mock(() => "voyage-3.5"),
				} as IEmbeddingClient,
				vectorStore: {
					deleteByFilter: mock(async () => ok(0)),
					upsertBatch: mock(async () => ok(undefined)),
				} as unknown as IVectorStore,
				graphStore: {
					deleteChunksByDocument: mock(async () => ok(0)),
					createNode: mock(async () => ok(undefined as never)),
					createEdge: mock(async () => ok(undefined as never)),
				} as unknown as IGraphStore,
				eventRepo: {
					create: mock(async () => ok(undefined as never)),
				} as unknown as IEventRepository,
			},
		);

		expect(result.ok).toBe(true);
		expect(embeddedTexts.join("\n")).toContain("Full owned source text.");
		expect(embeddedTexts.join("\n")).not.toContain("A user-selected passage.");
		expect(embeddedTexts.join("\n")).not.toContain("Imported Readwise highlights");
	});
});

function makeDocument(overrides: Partial<Document> = {}): Document {
	const now = new Date("2026-01-01T00:00:00.000Z");
	return {
		id: "doc-1",
		url: "https://example.com",
		title: "Document",
		author: null,
		source: "reader",
		category: "article",
		location: "archive",
		modality: "text",
		modalityMetadata: null,
		tags: {},
		siteName: null,
		wordCount: null,
		status: "queued",
		summary: null,
		content: null,
		htmlContent: "<p>Document content.</p>",
		imageUrl: null,
		readingProgress: 0,
		lastError: null,
		savedAt: now,
		publishedAt: null,
		firstOpenedAt: null,
		lastOpenedAt: null,
		processedAt: null,
		createdAt: now,
		updatedAt: now,
		...overrides,
	};
}
