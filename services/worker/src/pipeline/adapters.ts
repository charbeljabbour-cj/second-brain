/**
 * Pipeline Adapters
 *
 * Adapters that implement pipeline interfaces using actual clients.
 */

import { resolveAiModelForTask } from "@my-second-brain/app";
import type { IEmbeddingClient } from "@my-second-brain/app/ports/embedding";
import type { ChunkNode, DocumentNode, IGraphStore } from "@my-second-brain/app/ports/graph-store";
import type { ILLMClient } from "@my-second-brain/app/ports/llm";
import type {
	IAiModelSettingsRepository,
	IDocumentRepository,
} from "@my-second-brain/app/ports/repositories";
import type { IVectorStore, VectorPoint } from "@my-second-brain/app/ports/vector-store";
import {
	type EnrichBatchResult,
	enrichChunkBatch,
} from "@my-second-brain/app/services/chunk-enrichment";
import type {
	IEmbeddingsCacheRepository,
	IIndexingJobRepository,
	IndexingJobStatus,
} from "@my-second-brain/clients";
import { EdgeType, PointType } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import {
	type FetchResult,
	type IChunkEnricher,
	type IDocumentFetcher,
	type IEmbedder,
	type IEmbeddingsCache,
	type IGraphStorer,
	type IJobTracker,
	type IVectorStorer,
	type PipelineError,
	pipelineError,
} from "./types.ts";

// =============================================================================
// Document Fetcher Adapter
// =============================================================================

/**
 * Adapter for document repository
 */
export class DocumentFetcherAdapter implements IDocumentFetcher {
	constructor(private readonly repo: IDocumentRepository) {}

	async getById(id: string): Promise<Result<FetchResult | null, PipelineError>> {
		const result = await this.repo.findById(id);

		if (isErr(result)) {
			return err(pipelineError("DOCUMENT_NOT_FOUND", result.error.message, "fetch", result.error));
		}

		if (result.value === null) {
			return ok(null);
		}

		const doc = result.value;

		// Prefer plain text content; fall back to HTML content with tags stripped.
		// Reader documents often have only htmlContent — same logic as getSourceText()
		// in the distill use case.
		const content = doc.content || (doc.htmlContent ? stripHtmlTags(doc.htmlContent) : "");

		return ok({
			documentId: doc.id,
			title: doc.title,
			content,
			wordCount: doc.wordCount ?? 0,
			metadata: {
				author: doc.author,
				source: doc.source,
				sourceUrl: doc.url,
				siteName: doc.siteName,
				category: doc.category,
				location: doc.location,
				tags: doc.tags,
				updatedAt: doc.updatedAt.toISOString(),
				modality: doc.modality,
				modalityMetadata: doc.modalityMetadata,
			},
		});
	}
}

// =============================================================================
// Embedder Adapter
// =============================================================================

/**
 * Adapter for embedding client
 */
export class EmbedderAdapter implements IEmbedder {
	constructor(private readonly client: IEmbeddingClient) {}

	async embedBatch(
		texts: readonly string[],
		_model?: string,
	): Promise<
		Result<{ vectors: readonly (readonly number[])[]; totalTokens: number }, PipelineError>
	> {
		const result = await this.client.embedBatch(texts);

		if (isErr(result)) {
			return err(pipelineError("EMBEDDING_FAILED", result.error.message, "embed", result.error));
		}

		return ok({
			vectors: result.value.embeddings.map((e) => e.vector),
			totalTokens: result.value.totalTokens,
		});
	}

	getDefaultDimensions(): number {
		return this.client.getDefaultDimensions();
	}

	getModel(): string {
		return this.client.getModel();
	}
}

// =============================================================================
// Vector Storer Adapter
// =============================================================================

/**
 * Adapter for vector store client
 */
export class VectorStorerAdapter implements IVectorStorer {
	constructor(private readonly store: IVectorStore) {}

	async upsertBatch(points: readonly VectorPoint[]): Promise<Result<void, PipelineError>> {
		const result = await this.store.upsertBatch(points);

		if (isErr(result)) {
			return err(pipelineError("VECTOR_STORE_FAILED", result.error.message, "store", result.error));
		}

		return ok(undefined);
	}

	async deleteRawChunksByDocumentId(documentId: string): Promise<Result<number, PipelineError>> {
		const result = await this.store.deleteByFilter({
			documentId,
			pointType: PointType.RawChunk,
		});

		if (isErr(result)) {
			return err(pipelineError("VECTOR_STORE_FAILED", result.error.message, "store", result.error));
		}

		return ok(result.value);
	}
}

// =============================================================================
// Graph Storer Adapter
// =============================================================================

/**
 * Adapter for graph store client
 */
export class GraphStorerAdapter implements IGraphStorer {
	constructor(private readonly store: IGraphStore) {}

	async createChunkNodes(
		document: {
			readonly id: string;
			readonly title: string;
			readonly author: string | null;
			readonly sourceUrl: string | null;
			readonly category: string | null;
		},
		chunks: readonly { chunkId: string; text: string; index: number }[],
	): Promise<
		Result<{ readonly nodesCreated: number; readonly edgesCreated: number }, PipelineError>
	> {
		const deleteExisting =
			this.store.deleteChunksByDocument !== undefined
				? await this.store.deleteChunksByDocument(document.id)
				: await this.store.deleteNodesByDocument(document.id);
		if (isErr(deleteExisting)) {
			return err(
				pipelineError(
					"GRAPH_STORE_FAILED",
					deleteExisting.error.message,
					"store",
					deleteExisting.error,
				),
			);
		}

		const documentInput: Omit<DocumentNode, "createdAt" | "updatedAt"> = {
			id: document.id,
			type: "Document",
			title: document.title,
			author: document.author,
			sourceUrl: document.sourceUrl,
			category: document.category,
		};
		const chunkInputs: Omit<ChunkNode, "createdAt" | "updatedAt">[] = chunks.map((chunk) => ({
			id: chunk.chunkId,
			type: "Chunk" as const,
			documentId: document.id,
			text: chunk.text.slice(0, 1000), // Limit text size in graph
			charStart: 0, // We don't have this info in the simplified input
			charEnd: chunk.text.length,
			index: chunk.index,
			section: null,
		}));

		const result = await this.store.createNodes([documentInput, ...chunkInputs]);

		if (isErr(result)) {
			return err(pipelineError("GRAPH_STORE_FAILED", result.error.message, "store", result.error));
		}
		if (result.value.length !== chunks.length + 1) {
			return err(
				pipelineError(
					"GRAPH_STORE_FAILED",
					`Expected ${chunks.length + 1} graph nodes, created ${result.value.length}.`,
					"store",
				),
			);
		}

		// Create edges linking chunks to document
		const edgeInputs = chunks.map((chunk) => ({
			type: EdgeType.HasChunk,
			sourceId: document.id,
			sourceType: "Document" as const,
			targetId: chunk.chunkId,
			targetType: "Chunk" as const,
			weight: 1.0,
			confidence: 1.0,
			method: "indexing_pipeline",
		}));

		const edgeResult = await this.store.createEdges(edgeInputs);

		if (isErr(edgeResult)) {
			return err(
				pipelineError("GRAPH_STORE_FAILED", edgeResult.error.message, "store", edgeResult.error),
			);
		}
		if (edgeResult.value.length !== edgeInputs.length) {
			return err(
				pipelineError(
					"GRAPH_STORE_FAILED",
					`Expected ${edgeInputs.length} graph edges, created ${edgeResult.value.length}.`,
					"store",
				),
			);
		}

		return ok({ nodesCreated: result.value.length, edgesCreated: edgeResult.value.length });
	}
}

// =============================================================================
// Embeddings Cache Adapter
// =============================================================================

/**
 * Adapter for embeddings cache repository
 */
export class EmbeddingsCacheAdapter implements IEmbeddingsCache {
	constructor(private readonly repo: IEmbeddingsCacheRepository) {}

	async lookupByHashes(
		hashes: readonly string[],
	): Promise<
		Result<{ hits: Map<string, { vectorId: string }>; misses: readonly string[] }, PipelineError>
	> {
		const result = await this.repo.lookupByHashes(hashes);

		if (isErr(result)) {
			return err(pipelineError("CACHE_FAILED", result.error.message, undefined, result.error));
		}

		const hits = new Map<string, { vectorId: string }>();
		for (const [hash, entry] of result.value.hits) {
			hits.set(hash, { vectorId: entry.vectorId });
		}

		return ok({
			hits,
			misses: result.value.misses,
		});
	}

	async storeBatch(
		entries: readonly {
			contentHash: string;
			documentId: string;
			chunkId: string;
			chunkIndex: number;
			model: string;
			dimensions: number;
			vectorId: string;
			textPreview: string;
			tokenCount?: number;
		}[],
	): Promise<Result<void, PipelineError>> {
		const result = await this.repo.storeBatch(
			entries.map((e) => ({
				contentHash: e.contentHash,
				documentId: e.documentId,
				chunkId: e.chunkId,
				chunkIndex: e.chunkIndex,
				model: e.model,
				dimensions: e.dimensions,
				vectorId: e.vectorId,
				textPreview: e.textPreview,
				tokenCount: e.tokenCount,
			})),
		);

		if (isErr(result)) {
			return err(pipelineError("CACHE_FAILED", result.error.message, undefined, result.error));
		}

		return ok(undefined);
	}

	async touchBatch(hashes: readonly string[]): Promise<Result<void, PipelineError>> {
		const result = await this.repo.touchBatch(hashes);

		if (isErr(result)) {
			return err(pipelineError("CACHE_FAILED", result.error.message, undefined, result.error));
		}

		return ok(undefined);
	}
}

// =============================================================================
// Job Tracker Adapter
// =============================================================================

/**
 * Adapter for indexing job repository
 */
export class JobTrackerAdapter implements IJobTracker {
	constructor(private readonly repo: IIndexingJobRepository) {}

	async updateProgress(
		jobId: string,
		progress: { processedChunks?: number; cachedChunks?: number; totalChunks?: number },
	): Promise<Result<void, PipelineError>> {
		const result = await this.repo.updateProgress(jobId, progress);

		if (isErr(result)) {
			return err(pipelineError("PIPELINE_FAILED", result.error.message, undefined, result.error));
		}

		return ok(undefined);
	}

	async updateStatus(jobId: string, status: string): Promise<Result<void, PipelineError>> {
		const result = await this.repo.updateStatus(jobId, status as IndexingJobStatus);

		if (isErr(result)) {
			return err(pipelineError("PIPELINE_FAILED", result.error.message, undefined, result.error));
		}

		return ok(undefined);
	}
}

// =============================================================================
// Chunk Enricher Adapter
// =============================================================================

/**
 * Adapter for chunk enrichment using the app-layer enrichment service.
 * Delegates to enrichChunkBatch which calls the LLM via ILLMClient.
 */
export class ChunkEnricherAdapter implements IChunkEnricher {
	constructor(
		private readonly llmClient: ILLMClient,
		private readonly aiModelSettingsRepo?: IAiModelSettingsRepository,
	) {}

	async enrichBatch(
		inputs: readonly {
			readonly chunkId: string;
			readonly text: string;
			readonly section?: string;
			readonly documentTitle?: string;
		}[],
	): Promise<EnrichBatchResult> {
		const model = await resolveAiModelForTask("chunk_enrichment", {
			...(this.aiModelSettingsRepo !== undefined && {
				aiModelSettingsRepo: this.aiModelSettingsRepo,
			}),
		});
		return enrichChunkBatch(inputs, this.llmClient, { model });
	}
}

// =============================================================================
// No-op Adapters for Optional Dependencies
// =============================================================================

/**
 * No-op job tracker for when job tracking is not needed
 */
export class NoOpJobTracker implements IJobTracker {
	async updateProgress(): Promise<Result<void, PipelineError>> {
		return ok(undefined);
	}

	async updateStatus(): Promise<Result<void, PipelineError>> {
		return ok(undefined);
	}
}

// =============================================================================
// Utilities
// =============================================================================

/**
 * Strip HTML tags, scripts, and styles from HTML content.
 * Mirrors the same function in packages/app/src/use-cases/distill.ts.
 */
function stripHtmlTags(html: string): string {
	return html
		.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
		.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * No-op cache for when caching is disabled
 */
export class NoOpEmbeddingsCache implements IEmbeddingsCache {
	async lookupByHashes(
		hashes: readonly string[],
	): Promise<
		Result<{ hits: Map<string, { vectorId: string }>; misses: readonly string[] }, PipelineError>
	> {
		return ok({
			hits: new Map(),
			misses: hashes,
		});
	}

	async storeBatch(): Promise<Result<void, PipelineError>> {
		return ok(undefined);
	}

	async touchBatch(): Promise<Result<void, PipelineError>> {
		return ok(undefined);
	}
}
