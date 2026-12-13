/**
 * Document Indexing Pipeline
 *
 * Pipeline for processing documents: fetch → chunk → [enrich] → embed → store.
 * Uses caching to avoid re-generating embeddings for identical content.
 * Optional enrichment stage adds LLM-generated summaries, keywords, and
 * hypothetical questions (HyDE) to improve retrieval quality.
 */

import type { VectorPoint, VectorPointPayload } from "@my-second-brain/app/ports/vector-store";
import { PointType, chunkDocument, docId, generateSparseVector } from "@my-second-brain/domain";
import type { ChunkEnrichment } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import { normalizeTranscriptChunksForEmbedding } from "../transcript-normalization.ts";
import {
	type ChunkEmbedding,
	type ChunkResult,
	DEFAULT_PIPELINE_CONFIG,
	type EmbedResult,
	type EnrichResult,
	type FetchResult,
	type PipelineConfig,
	type PipelineDeps,
	type PipelineError,
	type PipelineResult,
	type ResolvedPipelineConfig,
	type StoreResult,
	pipelineError,
} from "./types.ts";
import { batchByTokenBudget, estimateTokens, hashContent } from "./utils.ts";

// =============================================================================
// Pipeline Class
// =============================================================================

/**
 * Document indexing pipeline
 *
 * Processes documents through up to five stages:
 * 1. Fetch   - Get document content from repository
 * 2. Chunk   - Split content into semantic chunks
 * 3. Enrich  - (optional) Generate summaries, keywords, HyDE questions via LLM
 * 4. Embed   - Generate embeddings (with caching)
 * 5. Store   - Save to vector store and optionally graph store
 */
export class IndexingPipeline {
	private readonly config: ResolvedPipelineConfig;

	constructor(
		private readonly deps: PipelineDeps,
		config?: PipelineConfig,
	) {
		this.config = { ...DEFAULT_PIPELINE_CONFIG, ...config };
	}

	/**
	 * Process a document through the full pipeline
	 */
	async process(
		documentId: string,
		jobId?: string,
	): Promise<Result<PipelineResult, PipelineError>> {
		const startTime = Date.now();

		// Stage 1: Fetch
		const fetchResult = await this.fetchDocument(documentId);
		if (isErr(fetchResult)) {
			return fetchResult;
		}

		// Stage 2: Chunk
		const chunkResult = await this.chunkContent(fetchResult.value);
		if (isErr(chunkResult)) {
			return chunkResult;
		}
		const processedChunkResult = await this.normalizeSnipdTranscriptChunks(
			fetchResult.value,
			chunkResult.value,
		);

		// Update job progress
		if (jobId !== undefined) {
			await this.deps.jobRepo.updateProgress(jobId, {
				totalChunks: processedChunkResult.chunks.length,
			});
		}

		// Stage 3: Enrich (optional)
		let enrichResult: EnrichResult | undefined;
		if (this.config.enrichChunks && this.deps.chunkEnricher !== undefined) {
			if (jobId !== undefined) {
				await this.deps.jobRepo.updateStatus(jobId, "enriching");
			}

			enrichResult = await this.enrichChunks(processedChunkResult, fetchResult.value.title);

			if (enrichResult.failedCount > 0) {
				console.warn(
					`Enrichment: ${enrichResult.failedCount}/${processedChunkResult.chunks.length} chunks failed`,
				);
			}
		}

		if (jobId !== undefined) {
			await this.deps.jobRepo.updateStatus(jobId, "embedding");
		}

		// Stage 4: Embed
		// Pass enrichments so the context summary can be prepended to each
		// chunk's embedding input (Anthropic contextual-retrieval pattern).
		const embedResult = await this.embedChunks(
			processedChunkResult,
			enrichResult?.enrichments,
			jobId,
		);
		if (isErr(embedResult)) {
			return embedResult;
		}

		// Update job progress
		if (jobId !== undefined) {
			await this.deps.jobRepo.updateProgress(jobId, {
				processedChunks: embedResult.value.embeddings.length,
				cachedChunks: embedResult.value.cachedCount,
			});
			await this.deps.jobRepo.updateStatus(jobId, "storing");
		}

		// Stage 5: Store
		const storeResult = await this.storeEmbeddings(
			documentId,
			processedChunkResult,
			embedResult.value,
			fetchResult.value.title,
			fetchResult.value.metadata,
			enrichResult?.enrichments,
		);
		if (isErr(storeResult)) {
			return storeResult;
		}

		const durationMs = Date.now() - startTime;

		return ok({
			documentId,
			scope: this.config.scope,
			stages: {
				fetch: fetchResult.value,
				chunk: processedChunkResult,
				...(enrichResult !== undefined && { enrich: enrichResult }),
				embed: embedResult.value,
				store: storeResult.value,
			},
			metrics: {
				totalChunks: processedChunkResult.chunks.length,
				cachedChunks: embedResult.value.cachedCount,
				totalTokens: embedResult.value.totalTokens,
				enrichmentTokens: enrichResult?.totalTokensUsed ?? 0,
				durationMs,
			},
		});
	}

	/**
	 * Stage 1: Fetch document content
	 */
	private async fetchDocument(documentId: string): Promise<Result<FetchResult, PipelineError>> {
		const result = await this.deps.documentRepo.getById(documentId);

		if (isErr(result)) {
			return err(
				pipelineError(
					"DOCUMENT_NOT_FOUND",
					`Failed to fetch document: ${result.error.message}`,
					"fetch",
					result.error,
				),
			);
		}

		if (result.value === null) {
			return err(pipelineError("DOCUMENT_NOT_FOUND", `Document not found: ${documentId}`, "fetch"));
		}

		return ok(result.value);
	}

	/**
	 * Stage 2: Chunk document content
	 */
	private async chunkContent(document: FetchResult): Promise<Result<ChunkResult, PipelineError>> {
		if (document.content.length === 0) {
			return err(pipelineError("EMPTY_CONTENT", "Document has no content to chunk", "chunk"));
		}

		const result = chunkDocument(docId(document.documentId), document.content, {
			chunkSize: this.config.chunkSize,
			overlap: this.config.chunkOverlap,
			...(this.config.tokenCounter !== undefined && { tokenCounter: this.config.tokenCounter }),
			preserveParagraphs: true,
			preserveSentences: true,
			includeSections: true,
		});

		if (isErr(result)) {
			return err(
				pipelineError(
					"CHUNKING_FAILED",
					`Chunking failed: ${result.error.message}`,
					"chunk",
					result.error,
				),
			);
		}

		return ok({
			documentId: document.documentId,
			chunks: result.value.chunks,
			totalCharacters: result.value.totalCharacters,
			sectionsDetected: result.value.sectionsDetected,
		});
	}

	private async normalizeSnipdTranscriptChunks(
		document: FetchResult,
		chunkResult: ChunkResult,
	): Promise<ChunkResult> {
		if (this.deps.transcriptNormalizer === undefined || !isFullSnipdTranscript(document.metadata)) {
			return chunkResult;
		}

		const transcriptChunks = chunkResult.chunks.filter(
			(chunk) => isFullEpisodeTranscriptSection(chunk.section) && hasTranscriptBody(chunk.text),
		);
		const normalization = await normalizeTranscriptChunksForEmbedding(
			transcriptChunks,
			{
				transcriptNormalizer: this.deps.transcriptNormalizer,
				...(this.config.tokenCounter !== undefined && {
					tokenCounter: this.config.tokenCounter,
				}),
			},
			{ documentTitle: document.title },
		);
		const normalizedById = new Map(normalization.chunks.map((chunk) => [chunk.id, chunk]));

		return {
			...chunkResult,
			chunks: chunkResult.chunks.map((chunk) => normalizedById.get(chunk.id) ?? chunk),
		};
	}

	/**
	 * Stage 3: Enrich chunks with LLM-generated metadata
	 */
	private async enrichChunks(
		chunkResult: ChunkResult,
		documentTitle: string,
	): Promise<EnrichResult> {
		const enricher = this.deps.chunkEnricher;
		if (enricher === undefined) {
			throw new Error("Chunk enricher is required when enrichment is enabled");
		}

		const inputs = chunkResult.chunks.map((chunk) => ({
			chunkId: chunk.id as string,
			text: chunk.text,
			...(chunk.section !== undefined && { section: chunk.section }),
			documentTitle,
		}));

		const batchResult = await enricher.enrichBatch(inputs);

		const enrichmentMap = new Map<string, ChunkEnrichment>();
		for (const entry of batchResult.enrichments) {
			enrichmentMap.set(entry.chunkId, entry.enrichment);
		}

		return {
			documentId: chunkResult.documentId,
			enrichedCount: batchResult.enrichments.length,
			failedCount: batchResult.failedChunkIds.length,
			totalTokensUsed: batchResult.totalTokensUsed,
			enrichments: enrichmentMap,
		};
	}

	/**
	 * Stage 4: Generate embeddings for chunks.
	 *
	 * When `enrichments` are provided, the context summary is prepended to each
	 * chunk's text before embedding (Anthropic contextual-retrieval pattern).
	 * This embeds the *contextualized* form while the Qdrant payload always
	 * stores the original chunk text. The content hash keys off the text that
	 * is actually fed to the embedding model, so cache entries are automatically
	 * invalidated when the context changes.
	 */
	private async embedChunks(
		chunkResult: ChunkResult,
		enrichments: ReadonlyMap<string, ChunkEnrichment> | undefined,
		jobId?: string,
	): Promise<Result<EmbedResult, PipelineError>> {
		const embeddings: ChunkEmbedding[] = [];
		const cachedCount = 0;
		let generatedCount = 0;
		let totalTokens = 0;

		// Build the text to embed for each chunk.
		// When an enrichment summary exists, prepend it so the embedding captures
		// both the structural context ("this chunk discusses…") and the raw text.
		const buildEmbedText = (chunk: { id: string; text: string }): string => {
			const summary = enrichments?.get(chunk.id)?.summary;
			return summary ? `${summary}\n\n${chunk.text}` : chunk.text;
		};

		// Compute content hashes against the actual embed input (not raw text)
		// so the cache is keyed on what was really embedded.
		const chunkHashes = await Promise.all(
			chunkResult.chunks.map(async (chunk) => ({
				chunk,
				embedText: buildEmbedText(chunk),
				hash: await hashContent(buildEmbedText(chunk)),
			})),
		);

		// The cache stores embedding metadata, not the vector itself. Because this
		// pipeline refreshes Qdrant points before writing, cached metadata cannot
		// replace embedding generation without risking empty vector stores.
		if (this.config.useCache) {
			const hashes = chunkHashes.map((c) => c.hash);
			const cacheResult = await this.deps.embeddingsCache.lookupByHashes(hashes);

			if (isErr(cacheResult)) {
				// Log but continue without cache
				console.warn("Cache lookup failed:", cacheResult.error);
			}
		}

		// Generate embeddings for every chunk. Cache rows are still refreshed in
		// the store stage so future cache designs can safely include vector data.
		const uncachedChunks = chunkHashes;

		if (uncachedChunks.length > 0) {
			const embeddingBatches = batchByTokenBudget(
				uncachedChunks,
				(item) => this.config.tokenCounter?.count(item.embedText) ?? estimateTokens(item.embedText),
				this.config.embeddingBatchSize,
				this.config.embeddingBatchTokenLimit,
			);

			for (let batchIndex = 0; batchIndex < embeddingBatches.length; batchIndex++) {
				const batch = embeddingBatches[batchIndex];
				if (batch === undefined) {
					continue;
				}
				if (batchIndex > 0 && this.config.embeddingBatchDelayMs > 0) {
					await (this.deps.wait ?? delay)(this.config.embeddingBatchDelayMs);
				}
				// Use the contextualized text (summary prepended if available)
				const texts = batch.map((c) => c.embedText);

				const embedResult = await this.deps.embeddingClient.embedBatch(
					texts,
					this.config.embeddingModel,
				);

				if (isErr(embedResult)) {
					return err(
						pipelineError(
							"EMBEDDING_FAILED",
							`Embedding generation failed: ${embedResult.error.message}`,
							"embed",
							embedResult.error,
						),
					);
				}

				// Add embeddings to result
				for (let j = 0; j < batch.length; j++) {
					const batchItem = batch[j];
					const vector = embedResult.value.vectors[j];

					if (batchItem === undefined || vector === undefined) {
						continue;
					}

					embeddings.push({
						chunkId: batchItem.chunk.id,
						chunkIndex: batchItem.chunk.index,
						vector,
						text: batchItem.chunk.text,
						contentHash: batchItem.hash,
						cached: false,
					});
					generatedCount++;
				}

				totalTokens += embedResult.value.totalTokens;

				// Update job progress if tracking
				if (jobId !== undefined) {
					await this.deps.jobRepo.updateProgress(jobId, {
						processedChunks: cachedCount + generatedCount,
					});
				}
			}
		}

		return ok({
			documentId: chunkResult.documentId,
			embeddings,
			cachedCount,
			generatedCount,
			totalTokens,
		});
	}

	/**
	 * Stage 5: Store embeddings in vector store and cache
	 */
	private async storeEmbeddings(
		documentId: string,
		chunkResult: ChunkResult,
		embedResult: EmbedResult,
		documentTitle: string,
		documentMetadata: Record<string, unknown>,
		enrichments?: ReadonlyMap<string, ChunkEnrichment>,
	): Promise<Result<StoreResult, PipelineError>> {
		// Replace only raw chunks. Highlights and multimodal vectors belong to
		// independent pipeline stages and must survive transcript/text reindexing.
		const deleteResult = await this.deps.vectorStore.deleteRawChunksByDocumentId(documentId);
		if (isErr(deleteResult)) {
			// Log but continue
			console.warn("Failed to delete existing raw chunk vectors:", deleteResult.error);
		}

		// Extract temporal/category/location metadata for Qdrant payload
		const updatedAtStr = documentMetadata["updatedAt"];
		const updatedAt = typeof updatedAtStr === "string" ? new Date(updatedAtStr) : undefined;
		const category =
			typeof documentMetadata["category"] === "string" ? documentMetadata["category"] : undefined;
		const location =
			typeof documentMetadata["location"] === "string" ? documentMetadata["location"] : undefined;

		// Prepare vector points for all embeddings with vectors. Cached metadata
		// cannot be used as a vector substitute because the cache does not store
		// vector values.
		const storableEmbeddings = embedResult.embeddings.filter((e) => e.vector.length > 0);
		const vectorPoints: VectorPoint[] = [];

		for (const embedding of storableEmbeddings) {
			const chunk = chunkResult.chunks.find((c) => c.id === embedding.chunkId);
			if (chunk === undefined) continue;

			// Look up enrichment data for this chunk
			const enrichment = enrichments?.get(embedding.chunkId);

			const payload: VectorPointPayload = {
				pointType: PointType.RawChunk,
				documentId,
				chunkId: embedding.chunkId,
				text: embedding.text,
				charStart: chunk.charStart,
				charEnd: chunk.charEnd,
				...(chunk.tokenCount !== undefined && { tokenCount: chunk.tokenCount }),
				createdAt: new Date(),
				...(updatedAt !== undefined && { updatedAt }),
				...(category !== undefined && { category }),
				...(location !== undefined && { location }),
				...(chunk.section !== undefined && { section: chunk.section }),
				...(enrichment !== undefined && {
					summary: enrichment.summary,
					keywords: enrichment.keywords,
					hypotheticalQuestions: enrichment.hypotheticalQuestions,
				}),
				metadata: {
					index: embedding.chunkIndex,
					contentHash: embedding.contentHash,
					...(chunk.rawText !== undefined && { rawText: chunk.rawText }),
					...(chunk.transcriptNormalization !== undefined && {
						transcriptNormalization: chunk.transcriptNormalization,
					}),
				},
			};

			// Generate BM25 sparse vector for keyword search
			const sparseVector = generateSparseVector(embedding.text);

			vectorPoints.push({
				id: embedding.chunkId,
				vector: embedding.vector,
				payload,
				...(sparseVector.indices.length > 0 && { sparseVector }),
			});
		}

		if (vectorPoints.length !== chunkResult.chunks.length) {
			return err(
				pipelineError(
					"VECTOR_STORE_FAILED",
					`Expected ${chunkResult.chunks.length} raw chunk vectors, prepared ${vectorPoints.length}.`,
					"store",
				),
			);
		}

		// Store in vector store
		let vectorPointsStored = 0;
		if (vectorPoints.length > 0) {
			const storeResult = await this.deps.vectorStore.upsertBatch(vectorPoints);
			if (isErr(storeResult)) {
				return err(
					pipelineError(
						"VECTOR_STORE_FAILED",
						`Vector store failed: ${storeResult.error.message}`,
						"store",
						storeResult.error,
					),
				);
			}
			vectorPointsStored = vectorPoints.length;
		}

		// Store in graph if enabled
		let graphNodesCreated = 0;
		let graphEdgesCreated = 0;
		if (this.config.storeInGraph && this.deps.graphStore !== undefined) {
			const graphResult = await this.deps.graphStore.createChunkNodes(
				{
					id: documentId,
					title: documentTitle,
					author:
						typeof documentMetadata["author"] === "string" ? documentMetadata["author"] : null,
					sourceUrl:
						typeof documentMetadata["sourceUrl"] === "string"
							? documentMetadata["sourceUrl"]
							: null,
					category:
						typeof documentMetadata["category"] === "string" ? documentMetadata["category"] : null,
				},
				chunkResult.chunks.map((c) => ({
					chunkId: c.id,
					text: c.text,
					index: c.index,
				})),
			);

			if (isErr(graphResult)) {
				return err(graphResult.error);
			}

			if (graphResult.value.nodesCreated < chunkResult.chunks.length + 1) {
				return err(
					pipelineError(
						"GRAPH_STORE_FAILED",
						`Expected at least ${chunkResult.chunks.length + 1} graph nodes, created ${graphResult.value.nodesCreated}.`,
						"store",
					),
				);
			}

			if (graphResult.value.edgesCreated < chunkResult.chunks.length) {
				return err(
					pipelineError(
						"GRAPH_STORE_FAILED",
						`Expected ${chunkResult.chunks.length} graph chunk edges, created ${graphResult.value.edgesCreated}.`,
						"store",
					),
				);
			}

			graphNodesCreated = graphResult.value.nodesCreated;
			graphEdgesCreated = graphResult.value.edgesCreated;
		}

		// Store in embeddings cache
		let cacheEntriesCreated = 0;
		if (this.config.useCache && storableEmbeddings.length > 0) {
			const cacheEntries = storableEmbeddings.map((e) => ({
				contentHash: e.contentHash,
				documentId,
				chunkId: e.chunkId,
				chunkIndex: e.chunkIndex,
				model: this.deps.embeddingClient.getModel(),
				dimensions: this.deps.embeddingClient.getDefaultDimensions(),
				vectorId: e.chunkId,
				textPreview: e.text.slice(0, 200),
			}));

			const cacheResult = await this.deps.embeddingsCache.storeBatch(cacheEntries);
			if (isErr(cacheResult)) {
				// Log but continue
				console.warn("Cache store failed:", cacheResult.error);
			} else {
				cacheEntriesCreated = cacheEntries.length;
			}
		}

		return ok({
			documentId,
			vectorPointsStored,
			graphNodesCreated,
			graphEdgesCreated,
			cacheEntriesCreated,
		});
	}
}

function delay(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isFullSnipdTranscript(metadata: Record<string, unknown>): boolean {
	const modalityMetadata = metadata["modalityMetadata"];
	if (
		typeof modalityMetadata !== "object" ||
		modalityMetadata === null ||
		Array.isArray(modalityMetadata)
	) {
		return false;
	}
	const values = modalityMetadata as Record<string, unknown>;
	return values["transcriptProvider"] === "snipd" && values["transcriptCoverage"] === "full";
}

function isFullEpisodeTranscriptSection(section: string | undefined): boolean {
	return (
		section
			?.split(" > ")
			.map((part) => part.trim())
			.some(
				(part) =>
					part === "Full episode transcript" || part.startsWith("Full episode transcript: "),
			) ?? false
	);
}

function hasTranscriptBody(text: string): boolean {
	return text.split("\n").some((line) => line.trim().length > 0 && !/^#{1,6}\s+/.test(line.trim()));
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a new indexing pipeline
 */
export function createIndexingPipeline(
	deps: PipelineDeps,
	config?: PipelineConfig,
): IndexingPipeline {
	return new IndexingPipeline(deps, config);
}
