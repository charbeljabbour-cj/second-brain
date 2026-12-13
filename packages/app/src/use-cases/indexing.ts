/**
 * Index Use Case
 *
 * Handles document indexing: chunking text, generating embeddings,
 * storing in Qdrant (vectors) and Neo4j (knowledge graph).
 */

import {
	DEFAULT_CHUNK_OVERLAP,
	DEFAULT_CHUNK_SIZE,
	PointType,
	type TokenCounter,
	chunkDocument,
	generateSparseVector,
	docId as toDocId,
} from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import {
	type IndexError,
	documentNotFoundError,
	embeddingError,
	graphError,
	indexDbError,
	indexValidationError,
	vectorStoreError,
} from "../errors.ts";
import type { IEmbeddingClient } from "../ports/embedding.ts";
import type { CreateEdgeInput, CreateNodeInput, IGraphStore } from "../ports/graph-store.ts";
import type { Document, IDocumentRepository, IEventRepository } from "../ports/repositories.ts";
import type { IVectorStore, VectorPoint } from "../ports/vector-store.ts";
import { stripImportedHighlightsAppendix } from "./imported-highlights.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Scope of what to index
 */
export type IndexScope = "raw" | "curated" | "both";

/**
 * Input for document indexing
 */
export interface IndexInput {
	readonly documentId: string;
	readonly scope: IndexScope;
	readonly force?: boolean;
}

/**
 * Result of document indexing
 */
export interface IndexResult {
	readonly documentId: string;
	readonly chunksIndexed: number;
	readonly highlightsIndexed: number;
	readonly conceptsExtracted: number;
	readonly graphNodesCreated: number;
	readonly graphEdgesCreated: number;
}

/**
 * Dependencies for the index use case
 */
export interface IndexDeps {
	readonly embeddingClient: IEmbeddingClient;
	readonly vectorStore: IVectorStore;
	readonly graphStore: IGraphStore;
	readonly documentRepo: IDocumentRepository;
	readonly eventRepo: IEventRepository;
	readonly tokenCounter?: TokenCounter;
}

// =============================================================================
// Index Document
// =============================================================================

/**
 * Index a document's content
 *
 * Chunks the document, generates embeddings, and stores in vector/graph stores.
 *
 * @param input - Index parameters
 * @param deps - External dependencies
 * @returns Index result
 */
export async function indexDocument(
	input: IndexInput,
	deps: IndexDeps,
): Promise<Result<IndexResult, IndexError>> {
	const { vectorStore, graphStore, documentRepo, eventRepo } = deps;
	const { documentId, scope, force = false } = input;

	// Fetch document
	const docResult = await documentRepo.findById(documentId);
	if (isErr(docResult)) {
		return err(
			indexDbError(`Failed to fetch document: ${docResult.error.message}`, docResult.error),
		);
	}

	const document = docResult.value;
	if (document === null) {
		return err(documentNotFoundError(documentId));
	}

	// Get content to index
	const content = document.content ?? document.htmlContent;
	if (!content || content.trim().length === 0) {
		return err(indexValidationError("Document has no content to index", "content"));
	}

	await cleanupRawIndexIfRequested({ force, scope, documentId, vectorStore, graphStore });

	let chunksIndexed = 0;
	const highlightsIndexed = 0;
	const conceptsExtracted = 0;
	let graphNodesCreated = 0;
	let graphEdgesCreated = 0;

	// Index raw chunks if scope includes raw content
	if (scope === "raw" || scope === "both") {
		const chunkResult = await indexRawContent(document, deps);
		if (isErr(chunkResult)) {
			return chunkResult;
		}
		chunksIndexed = chunkResult.value.chunksIndexed;
		graphNodesCreated += chunkResult.value.nodesCreated;
		graphEdgesCreated += chunkResult.value.edgesCreated;
	}

	// Index curated highlights if scope includes curated content
	if (scope === "curated" || scope === "both") {
		// For now, highlights are indexed separately via commit workflow
		// This could be enhanced to re-index existing highlights
	}

	// Emit event
	await eventRepo.create({
		type: "index_upserted",
		payload: {
			documentId,
			scope,
			chunksIndexed,
			highlightsIndexed,
			conceptsExtracted,
			graphNodesCreated,
			graphEdgesCreated,
		},
	});

	return ok({
		documentId,
		chunksIndexed,
		highlightsIndexed,
		conceptsExtracted,
		graphNodesCreated,
		graphEdgesCreated,
	});
}

async function cleanupRawIndexIfRequested(input: {
	readonly force: boolean;
	readonly scope: IndexScope;
	readonly documentId: string;
	readonly vectorStore: IVectorStore;
	readonly graphStore: IGraphStore;
}): Promise<void> {
	if (!(input.force && scopeIncludesRaw(input.scope))) return;

	await input.vectorStore.deleteByFilter({
		documentId: input.documentId,
		pointType: PointType.RawChunk,
	});

	if (input.graphStore.deleteChunksByDocument !== undefined) {
		await input.graphStore.deleteChunksByDocument(input.documentId);
		return;
	}

	await input.graphStore.deleteNodesByDocument(input.documentId);
}

function scopeIncludesRaw(scope: IndexScope): boolean {
	return scope === "raw" || scope === "both";
}

// =============================================================================
// Reindex All
// =============================================================================

/**
 * Reindex all documents
 *
 * @param scope - What to reindex
 * @param deps - External dependencies
 * @returns Total index results
 */
export async function reindexAll(
	scope: IndexScope,
	deps: IndexDeps,
): Promise<Result<{ total: number; indexed: number; failed: number }, IndexError>> {
	const { documentRepo } = deps;

	// Fetch all documents
	const docsResult = await documentRepo.findAll({ limit: 1000, offset: 0 });
	if (isErr(docsResult)) {
		return err(
			indexDbError(`Failed to fetch documents: ${docsResult.error.message}`, docsResult.error),
		);
	}

	let indexed = 0;
	let failed = 0;

	for (const doc of docsResult.value.items) {
		const result = await indexDocument({ documentId: doc.id, scope, force: true }, deps);

		if (isErr(result)) {
			failed++;
		} else {
			indexed++;
		}
	}

	return ok({
		total: docsResult.value.items.length,
		indexed,
		failed,
	});
}

// =============================================================================
// Get Index Stats
// =============================================================================

/**
 * Get statistics about the index
 *
 * @param deps - External dependencies
 * @returns Index statistics
 */
export async function getIndexStats(deps: Pick<IndexDeps, "vectorStore" | "graphStore">): Promise<
	Result<
		{
			vectorPointCount: number;
			graphNodeCount: number;
			graphEdgeCount: number;
		},
		IndexError
	>
> {
	const { vectorStore, graphStore } = deps;

	// Get vector count
	const vectorCountResult = await vectorStore.count();
	if (isErr(vectorCountResult)) {
		return err(
			vectorStoreError(
				`Failed to get vector count: ${vectorCountResult.error.message}`,
				"count",
				vectorCountResult.error.cause,
			),
		);
	}

	// Get graph counts
	const nodeCountResult = await graphStore.countNodes();
	if (isErr(nodeCountResult)) {
		return err(
			graphError(
				`Failed to get node count: ${nodeCountResult.error.message}`,
				"countNodes",
				nodeCountResult.error.cause,
			),
		);
	}

	const edgeCountResult = await graphStore.countEdges();
	if (isErr(edgeCountResult)) {
		return err(
			graphError(
				`Failed to get edge count: ${edgeCountResult.error.message}`,
				"countEdges",
				edgeCountResult.error.cause,
			),
		);
	}

	return ok({
		vectorPointCount: vectorCountResult.value,
		graphNodeCount: nodeCountResult.value,
		graphEdgeCount: edgeCountResult.value,
	});
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Index raw document content
 *
 * Uses the domain chunkDocument() for structure-aware chunking (tables,
 * code blocks, lists are preserved as atomic units).
 */
async function indexRawContent(
	document: Document,
	deps: IndexDeps,
): Promise<
	Result<{ chunksIndexed: number; nodesCreated: number; edgesCreated: number }, IndexError>
> {
	const { embeddingClient, vectorStore, graphStore } = deps;

	const content =
		document.content === null
			? stripHtmlTags(document.htmlContent ?? "")
			: stripImportedHighlightsAppendix(document.content);
	if (!content || content.trim().length === 0) {
		return ok({ chunksIndexed: 0, nodesCreated: 0, edgesCreated: 0 });
	}

	// Chunk the content using the domain chunking service (single source of truth)
	const chunkResult = chunkDocument(toDocId(document.id), content, {
		chunkSize: DEFAULT_CHUNK_SIZE,
		overlap: DEFAULT_CHUNK_OVERLAP,
		...(deps.tokenCounter !== undefined && { tokenCounter: deps.tokenCounter }),
		preserveParagraphs: true,
		preserveSentences: true,
		includeSections: true,
	});

	if (isErr(chunkResult)) {
		return err(indexValidationError(`Chunking failed: ${chunkResult.error.message}`, "content"));
	}

	const chunks = chunkResult.value.chunks;

	if (chunks.length === 0) {
		return ok({ chunksIndexed: 0, nodesCreated: 0, edgesCreated: 0 });
	}

	// Generate embeddings for all chunks
	const texts = chunks.map((c) => c.text);
	const embeddingResult = await embeddingClient.embedBatch(texts);

	if (isErr(embeddingResult)) {
		return err(
			embeddingError(
				`Failed to embed chunks: ${embeddingResult.error.message}`,
				embeddingResult.error.model,
				embeddingResult.error.cause,
			),
		);
	}

	const embeddingsList = embeddingResult.value.embeddings;

	// Create vector points
	const now = new Date();
	const points: VectorPoint[] = await Promise.all(
		chunks.map((chunk, i) =>
			buildRawChunkVectorPoint(document.id, chunk, embeddingsList[i]?.vector ?? [], now),
		),
	);

	// Upsert to vector store
	const upsertResult = await vectorStore.upsertBatch(points);
	if (isErr(upsertResult)) {
		return err(
			vectorStoreError(
				`Failed to upsert vectors: ${upsertResult.error.message}`,
				"upsert",
				upsertResult.error.cause,
			),
		);
	}

	const { nodesCreated, edgesCreated } = await createRawContentGraph(document, chunks, graphStore);

	return ok({
		chunksIndexed: chunks.length,
		nodesCreated,
		edgesCreated,
	});
}

async function createRawContentGraph(
	document: Document,
	chunks: readonly IndexedChunk[],
	graphStore: IGraphStore,
): Promise<{ nodesCreated: number; edgesCreated: number }> {
	let nodesCreated = 0;
	let edgesCreated = 0;

	const docNodeResult = await graphStore.createNode(buildDocumentNodeInput(document));
	if (!isErr(docNodeResult)) {
		nodesCreated++;
	}

	for (const chunk of chunks) {
		const chunkNodeResult = await graphStore.createNode(buildChunkNodeInput(document.id, chunk));
		if (isErr(chunkNodeResult)) {
			continue;
		}
		nodesCreated++;

		const edgeResult = await graphStore.createEdge(buildChunkEdgeInput(document.id, chunk));
		if (!isErr(edgeResult)) {
			edgesCreated++;
		}
	}

	return { nodesCreated, edgesCreated };
}

function buildDocumentNodeInput(document: Document): CreateNodeInput {
	return {
		id: document.id,
		type: "Document",
		title: document.title,
		author: document.author,
		sourceUrl: document.url,
		category: document.category,
	};
}

interface IndexedChunk {
	readonly index: number;
	readonly text: string;
	readonly charStart: number;
	readonly charEnd: number;
	readonly section?: string | undefined;
	readonly tokenCount?: number | undefined;
}

function buildChunkNodeInput(documentId: string, chunk: IndexedChunk): CreateNodeInput {
	const chunkId = buildChunkId(documentId, chunk);
	return {
		id: chunkId,
		type: "Chunk",
		documentId,
		text: chunk.text,
		charStart: chunk.charStart,
		charEnd: chunk.charEnd,
		index: chunk.index,
		section: chunk.section ?? null,
	};
}

function buildChunkEdgeInput(documentId: string, chunk: IndexedChunk): CreateEdgeInput {
	const chunkId = buildChunkId(documentId, chunk);
	return {
		type: "HAS_CHUNK",
		sourceId: documentId,
		sourceType: "Document",
		targetId: chunkId,
		targetType: "Chunk",
		weight: 1.0,
		confidence: 1.0,
		method: "chunking",
	};
}

async function buildRawChunkVectorPoint(
	documentId: string,
	chunk: IndexedChunk,
	vector: readonly number[],
	createdAt: Date,
): Promise<VectorPoint> {
	const chunkId = buildChunkId(documentId, chunk);
	const sparseVector = generateSparseVector(chunk.text);
	return {
		id: await toDeterministicUuid(chunkId),
		vector,
		payload: {
			text: chunk.text,
			pointType: PointType.RawChunk,
			documentId,
			chunkId,
			charStart: chunk.charStart,
			charEnd: chunk.charEnd,
			createdAt,
			...(chunk.tokenCount !== undefined && { tokenCount: chunk.tokenCount }),
			...(chunk.section !== undefined && { section: chunk.section }),
		},
		...(sparseVector.indices.length > 0 && { sparseVector }),
	};
}

function buildChunkId(documentId: string, chunk: Pick<IndexedChunk, "index">): string {
	return `${documentId}_chunk_${chunk.index}`;
}

async function toDeterministicUuid(input: string): Promise<string> {
	const hashBuffer = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(input));
	const view = new DataView(hashBuffer);
	const bytes = new Uint8Array(hashBuffer);
	view.setUint8(6, (view.getUint8(6) & 0x0f) | 0x50);
	view.setUint8(8, (view.getUint8(8) & 0x3f) | 0x80);
	const hex = Array.from(bytes.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Strip HTML tags from content
 */
function stripHtmlTags(html: string): string {
	return html
		.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
		.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}
