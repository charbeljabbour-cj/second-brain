import { toAnswerContexts, verifyAnswer } from "../services/answer-evidence.ts";
/**
 * Query Use Case
 *
 * Implements hybrid search and question answering over the indexed content.
 * Combines vector search (Qdrant), graph expansion (Neo4j), and LLM synthesis.
 */

import type { PointType } from "@my-second-brain/domain";
import {
	type FusedResult,
	type ModalityResults,
	type ModalityWeights,
	type NamedVectorType,
	generateSparseVector,
	getActiveVectors,
	wrrf,
} from "@my-second-brain/domain";
import { type QueryPlan, resolveFilterHints } from "@my-second-brain/domain/services/query-plan";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import {
	type QueryError,
	embeddingError,
	graphError,
	llmFailureError,
	llmRateLimitError,
	noResultsError,
	queryValidationError,
	vectorStoreError,
} from "../errors.ts";
import type { IEmbeddingClient, IQueryEmbeddingClient } from "../ports/embedding.ts";
import type { GraphNode, GraphNodeType, IGraphStore, Subgraph } from "../ports/graph-store.ts";
import type { AnswerGenerationInput, ILLMClient } from "../ports/llm.ts";
import type {
	IAiModelSettingsRepository,
	IDocumentRepository,
	IEventRepository,
} from "../ports/repositories.ts";
import type { IRerankClient, RerankDocument } from "../ports/reranker.ts";
import type {
	DateRangeFilter,
	IVectorStore,
	VectorFilter,
	VectorSearchResult,
} from "../ports/vector-store.ts";
import { rewriteQuery } from "../services/conversation-rewriter.ts";
import { type ModalityHint, classifyQuery } from "../services/moda-route.ts";
import { expandQuery } from "../services/query-expansion.ts";
import { type QueryPlanResult, planQuery } from "../services/query-planner.ts";
import { resolveAiModelForTask } from "./ai-model-settings.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Input for search query
 */
export interface SearchInput {
	readonly query: string;
	readonly pointTypes?: readonly PointType[];
	readonly documentIds?: readonly string[];
	readonly tags?: readonly string[];
	readonly limit?: number;
	readonly offset?: number;
	readonly rerank?: boolean;
	readonly scoreThreshold?: number;
	/** Optional modality hint to route query to specific content types */
	readonly modalityHint?: ModalityHint;
	/** Enable multimodal search (ModaRoute + WRRF fusion). False uses legacy text-only path. */
	readonly multimodal?: boolean;
	/** Filter by document updatedAt date range (e.g., "what did I read last week?") */
	readonly dateRange?: DateRangeFilter;
	/** Filter by document categories (e.g., article, pdf, video) */
	readonly categories?: readonly string[];
	/** Filter by document locations (e.g., archive, new, later, shortlist, feed) */
	readonly locations?: readonly string[];
	/** Enable query planner: decomposes complex queries into sub-queries, extracts filters, and decides on graph expansion */
	readonly enablePlanner?: boolean;
	/** Enable query expansion: generates semantic paraphrases for broader recall */
	readonly enableExpansion?: boolean;
	/** Weight for expansion variants (0.1-1.0, default 0.6). Original query always gets 1.0. */
	readonly expansionWeight?: number;
}

/**
 * Search result item
 */
export interface SearchResultItem {
	readonly id: string;
	readonly text: string;
	readonly score: number;
	readonly pointType: PointType;
	readonly documentId: string;
	readonly highlightId?: string;
	readonly chunkId?: string;
	readonly charStart?: number;
	readonly charEnd?: number;
	readonly pageNumber?: number;
	readonly startSec?: number;
	readonly section?: string;
	readonly tags?: readonly string[];
	readonly concepts?: readonly string[];
	/** Which named vector(s) contributed to this result (multimodal search only) */
	readonly vectorNames?: readonly NamedVectorType[];
}

/**
 * Search response
 */
export interface SearchResult {
	readonly items: readonly SearchResultItem[];
	readonly total: number;
	readonly query: string;
	readonly hasMore: boolean;
	/** Individual multimodal branches that failed while other branches still returned results. */
	readonly modalityFailures?: readonly ModalityFailure[];
}

export interface ModalityFailure {
	readonly vectorName: NamedVectorType;
	readonly stage: "configuration" | "embedding" | "dimension_validation" | "vector_search";
	readonly message: string;
	readonly model?: string;
}

type DenseNamedVectorType = Exclude<NamedVectorType, "sparse">;
export type QueryEmbeddingClientRegistry = Partial<
	Readonly<Record<DenseNamedVectorType, IQueryEmbeddingClient>>
>;

/**
 * Input for question answering
 */
export interface AskInput {
	readonly mode?: "quick" | "research" | "compare" | "explore";
	readonly question: string;
	readonly contextDocumentIds?: readonly string[];
	readonly maxContextChunks?: number;
	readonly expandGraph?: boolean;
	readonly graphDepth?: number;
	readonly conversationHistory?: readonly { role: "user" | "assistant"; content: string }[];
	/** Optional modality hint to route query to specific content types */
	readonly modalityHint?: ModalityHint;
	/** Enable multimodal search (ModaRoute + WRRF fusion). False uses legacy text-only path. */
	readonly multimodal?: boolean;
	/** Filter by document updatedAt date range */
	readonly dateRange?: DateRangeFilter;
	/** Filter by document categories */
	readonly categories?: readonly string[];
	/** Filter by document locations */
	readonly locations?: readonly string[];
	/** Enable query planner for decomposition and automatic filter extraction */
	readonly enablePlanner?: boolean;
	/** Enable conversation-aware query rewriting (resolves coreferences from history) */
	readonly enableRewriting?: boolean;
	/** Enable query expansion: generates semantic paraphrases for broader recall */
	readonly enableExpansion?: boolean;
	/** Weight for expansion variants (0.1-1.0, default 0.6). Original query always gets 1.0. */
	readonly expansionWeight?: number;
}

/**
 * Citation in answer
 */
export interface Citation {
	readonly title?: string;
	readonly section?: string;
	readonly text: string;
	readonly documentId: string;
	readonly sourceUrl?: string;
	readonly charStart?: number;
	readonly charEnd?: number;
	readonly pageNumber?: number;
	readonly startSec?: number;
}

/**
 * Answer response
 */
export interface AnswerResult {
	readonly verified: boolean;
	readonly omitted: number;
	readonly model: string;
	readonly usage: import("../ports/llm.ts").LLMUsage;
	readonly retrievalIds: readonly string[];
	readonly modalityFailures: readonly ModalityFailure[];
	readonly graphPassages: number;
	readonly answer: string;
	readonly citations: readonly Citation[];
	readonly relatedConcepts: readonly string[];
	readonly followUpQuestions: readonly string[];
	readonly confidence: number;
}

/**
 * Graph subgraph query input
 */
export interface GraphQueryInput {
	readonly focus: string;
	readonly focusType: "concept" | "document";
	readonly depth?: number;
	readonly limit?: number;
}

/**
 * Input for full graph overview query.
 */
export interface GraphOverviewInput {
	readonly nodeTypes?: readonly GraphNodeType[];
	readonly edgeTypes?: readonly string[];
	readonly nodeLimit?: number;
	readonly edgeLimit?: number;
}

/**
 * Graph query result
 */
export interface GraphQueryResult {
	readonly nodes: readonly {
		readonly id: string;
		readonly type: string;
		readonly name: string;
		readonly properties: Record<string, unknown>;
	}[];
	readonly edges: readonly {
		readonly id: string;
		readonly type: string;
		readonly sourceId: string;
		readonly targetId: string;
		readonly weight: number;
	}[];
}

/**
 * Dependencies for query use case
 */
export interface QueryDeps {
	readonly documentRepo?: Pick<IDocumentRepository, "findById">;
	readonly embeddingClient: IEmbeddingClient;
	/** Model-specific query embedders keyed by their compatible Qdrant named vector. */
	readonly queryEmbeddingClients?: QueryEmbeddingClientRegistry;
	readonly rerankClient: IRerankClient;
	readonly vectorStore: IVectorStore;
	readonly graphStore: IGraphStore;
	readonly llmClient: ILLMClient;
	readonly eventRepo: IEventRepository;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
}

// =============================================================================
// Search
// =============================================================================

/**
 * Perform hybrid search over indexed content.
 *
 * When `multimodal` is true and the vector store supports named vectors,
 * uses ModaRoute to classify the query, runs parallel searches on relevant
 * named vectors, and fuses results with WRRF before reranking.
 *
 * Otherwise, falls back to the legacy single-vector search path.
 *
 * @param input - Search parameters
 * @param deps - External dependencies
 * @returns Search results
 */
export async function search(
	input: SearchInput,
	deps: QueryDeps,
): Promise<Result<SearchResult, QueryError>> {
	const { query, multimodal = false } = input;

	// Validate input
	if (!query || query.trim().length === 0) {
		return err(queryValidationError("Query cannot be empty", "query"));
	}

	if (query.length > 1000) {
		return err(queryValidationError("Query too long (max 1000 characters)", "query"));
	}

	// If query planner is enabled, decompose into sub-queries and fuse results
	if (input.enablePlanner) {
		return searchWithPlanner(input, deps);
	}

	// If query expansion is enabled (without planner), expand and fuse variants
	if (input.enableExpansion) {
		return searchWithExpansion(input, deps);
	}

	// Route to multimodal path if enabled and vector store supports named vectors
	if (multimodal && deps.vectorStore.searchNamedVector !== undefined) {
		return searchMultimodal(input, deps);
	}

	// Legacy single-vector search path
	return searchLegacy(input, deps);
}

/**
 * Default WRRF weights for hybrid dense+sparse search in legacy mode.
 * Dense gets 0.7 (semantic similarity), sparse gets 0.3 (keyword matching).
 */
const textDenseVectorName = "text_dense" as const;

const LEGACY_HYBRID_WEIGHTS: ModalityWeights = {
	[textDenseVectorName]: 0.7,
	sparse: 0.3,
};

/**
 * Legacy single-vector search path with hybrid dense+sparse support.
 *
 * When the vector store supports sparse search (`searchSparse`), runs
 * dense and sparse searches in parallel and fuses results using WRRF.
 * Otherwise, falls back to dense-only search.
 *
 * Pipeline: embed query -> dense search + sparse search -> WRRF fusion -> rerank
 */
async function searchLegacy(
	input: SearchInput,
	deps: QueryDeps,
): Promise<Result<SearchResult, QueryError>> {
	const { embeddingClient, rerankClient, vectorStore, eventRepo } = deps;
	const {
		query,
		pointTypes,
		documentIds,
		tags,
		limit = 20,
		offset = 0,
		rerank = true,
		scoreThreshold = 0.0,
		dateRange,
		categories,
		locations,
	} = input;

	// Generate query embedding
	const embeddingResult = await (deps.queryEmbeddingClients?.text_dense?.embedQuery(query) ??
		embeddingClient.embed(query));
	if (isErr(embeddingResult)) {
		return err(
			embeddingError(
				`Failed to embed query: ${embeddingResult.error.message}`,
				embeddingResult.error.model,
				embeddingResult.error.cause,
			),
		);
	}

	// Build filter
	const filter: VectorFilter = {
		...(pointTypes && pointTypes.length > 0 && { pointType: pointTypes }),
		...(documentIds && documentIds.length > 0 && { documentId: documentIds }),
		...(tags && tags.length > 0 && { tags: tags }),
		...(dateRange !== undefined && { dateRange }),
		...(categories && categories.length > 0 && { categories }),
		...(locations && locations.length > 0 && { locations }),
	};

	const hasFilter = Object.keys(filter).length > 0;
	const searchLimit = rerank
		? Math.min(Math.max(limit * 3, offset + limit + 1), 300)
		: limit + offset;
	const searchOpts = {
		limit: searchLimit,
		...(hasFilter && { filter }),
		scoreThreshold,
		withPayload: true,
	};

	// Run dense search (always) and sparse search (if supported) in parallel
	const searchSparse = vectorStore.searchSparse?.bind(vectorStore);
	const sparseSupported = searchSparse !== undefined;
	const querySparseVector = sparseSupported ? generateSparseVector(query) : null;

	const [denseResult, sparseResult] = await Promise.all([
		vectorStore.search(embeddingResult.value.vector, searchOpts),
		sparseSupported && querySparseVector !== null && querySparseVector.indices.length > 0
			? searchSparse(querySparseVector, searchOpts)
			: Promise.resolve(null),
	]);

	if (isErr(denseResult)) {
		return err(
			vectorStoreError(
				`Search failed: ${denseResult.error.message}`,
				"search",
				denseResult.error.cause,
			),
		);
	}

	// If sparse search is available and returned results, fuse with WRRF
	const hasSparseResults =
		sparseResult !== null && !isErr(sparseResult) && sparseResult.value.length > 0;

	let finalItems: SearchResultItem[];
	let totalResults: number;
	let usedHybrid = false;

	if (hasSparseResults) {
		// Fuse dense + sparse results via WRRF
		usedHybrid = true;
		const denseModality: ModalityResults = {
			vectorName: "text_dense",
			items: denseResult.value.map((r) => ({
				id: r.id,
				score: r.score,
				text: r.payload.text,
				payload: vectorPayloadToRecord(r.payload),
			})),
		};
		const sparseModality: ModalityResults = {
			vectorName: "sparse",
			items: sparseResult.value.map((r) => ({
				id: r.id,
				score: r.score,
				text: r.payload.text,
				payload: vectorPayloadToRecord(r.payload),
			})),
		};

		const fusedResults = wrrf([denseModality, sparseModality], LEGACY_HYBRID_WEIGHTS);

		if (fusedResults.length === 0) {
			return err(noResultsError(query));
		}

		totalResults = fusedResults.length;

		// Rerank fused results
		if (rerank && fusedResults.length > 1) {
			const rerankDocs: RerankDocument[] = fusedResults.map((r) => ({
				id: r.id,
				text: r.text,
				metadata: { score: r.score },
			}));

			const rerankResult = await rerankClient.rerank(query, rerankDocs, {
				topN: limit + offset,
			});

			if (isErr(rerankResult)) {
				console.warn(`Reranking failed: ${rerankResult.error.message}`);
				finalItems = fusedResults.slice(offset, offset + limit).map(fusedResultToItem);
			} else {
				const rerankedMap = new Map(rerankResult.value.results.map((rr) => [rr.id, rr]));
				const reranked = fusedResults
					.filter((r) => rerankedMap.has(r.id))
					.sort((a, b) => {
						const aScore = rerankedMap.get(a.id)?.score ?? 0;
						const bScore = rerankedMap.get(b.id)?.score ?? 0;
						return bScore - aScore;
					});

				finalItems = reranked.slice(offset, offset + limit).map((r) => ({
					...fusedResultToItem(r),
					score: rerankedMap.get(r.id)?.score ?? r.score,
				}));
			}
		} else {
			finalItems = fusedResults.slice(offset, offset + limit).map(fusedResultToItem);
		}
	} else {
		// Dense-only fallback
		let results = denseResult.value;

		if (results.length === 0) {
			return err(noResultsError(query));
		}

		totalResults = results.length;
		if (rerank && results.length > 1) {
			results = await rerankResults(query, results, rerankClient, limit + offset);
		}

		const paginatedResults = results.slice(offset, offset + limit);
		finalItems = paginatedResults.map(vectorSearchResultToItem);
	}

	// Log event
	await eventRepo.create({
		type: "question_asked",
		payload: {
			query,
			resultCount: finalItems.length,
			totalResults,
			reranked: rerank,
			hybrid: usedHybrid,
		},
	});

	return ok({
		items: finalItems,
		total: totalResults,
		query,
		hasMore: offset + finalItems.length < totalResults,
	});
}

/**
 * Multimodal search path.
 *
 * 1. ModaRoute classifies query -> gets modality weights
 * 2. Embed the query independently in each active named-vector model space
 * 3. Parallel Qdrant searches on relevant named vectors (weight > 0)
 * 4. WRRF fusion combines results
 * 5. Reranker reranks top-K fused results
 * 6. Return fused, reranked results
 */
async function searchMultimodal(
	input: SearchInput,
	deps: QueryDeps,
): Promise<Result<SearchResult, QueryError>> {
	const { rerankClient, vectorStore, llmClient, eventRepo } = deps;
	const {
		query,
		pointTypes,
		documentIds,
		tags,
		limit = 20,
		offset = 0,
		rerank = true,
		scoreThreshold = 0.0,
		modalityHint,
		dateRange,
		categories,
		locations,
	} = input;

	// Step 1: ModaRoute classifies query -> modality weights
	const modalityModel = await resolveAiModelForTask("modality_routing", deps);
	const classification = await classifyQuery(query, llmClient, modalityHint, {
		model: modalityModel,
	});
	const activeVectors = getActiveVectors(classification.weights);

	if (activeVectors.length === 0) {
		return err(noResultsError(query));
	}

	// Build filter
	const filter: VectorFilter = {
		...(pointTypes && pointTypes.length > 0 && { pointType: pointTypes }),
		...(documentIds && documentIds.length > 0 && { documentId: documentIds }),
		...(tags && tags.length > 0 && { tags: tags }),
		...(dateRange !== undefined && { dateRange }),
		...(categories && categories.length > 0 && { categories }),
		...(locations && locations.length > 0 && { locations }),
	};
	const hasFilter = Object.keys(filter).length > 0;
	const searchOpts = {
		limit: Math.min(Math.max(limit * 3, offset + limit + 1), 300),
		...(hasFilter && { filter }),
		scoreThreshold,
		withPayload: true,
	};

	// Step 3: Parallel searches on active named vectors + sparse
	// searchNamedVector is confirmed to exist from the outer check
	const searchNamedVector = vectorStore.searchNamedVector?.bind(vectorStore);
	if (searchNamedVector === undefined) {
		return err(vectorStoreError("Named vector search is not supported", "searchNamedVector"));
	}
	const searchSparse = vectorStore.searchSparse?.bind(vectorStore);

	// Separate dense named vectors from sparse
	const denseVectors = activeVectors.filter(isDenseNamedVector);
	const sparseActive = activeVectors.includes("sparse") && searchSparse !== undefined;
	const embeddingPromises = new Map<
		IQueryEmbeddingClient,
		ReturnType<IQueryEmbeddingClient["embedQuery"]>
	>();

	// Dense named vector searches
	const densePromises = denseVectors.map(async (vectorName): Promise<ModalitySearchOutcome> => {
		const queryEmbedder = resolveQueryEmbeddingClient(vectorName, deps);
		if (queryEmbedder === undefined) {
			return {
				result: null,
				failure: {
					vectorName,
					stage: "configuration",
					message: `No compatible query embedding client is configured for ${vectorName}`,
				},
			};
		}

		let embeddingPromise = embeddingPromises.get(queryEmbedder);
		if (embeddingPromise === undefined) {
			embeddingPromise = queryEmbedder.embedQuery(query);
			embeddingPromises.set(queryEmbedder, embeddingPromise);
		}
		const embeddingResult = await embeddingPromise;
		if (isErr(embeddingResult)) {
			return {
				result: null,
				failure: {
					vectorName,
					stage: "embedding",
					message: embeddingResult.error.message,
					...(embeddingResult.error.model !== undefined && {
						model: embeddingResult.error.model,
					}),
				},
			};
		}

		const expectedDimensions = queryEmbedder.getDefaultDimensions();
		const actualDimensions = embeddingResult.value.vector.length;
		if (
			embeddingResult.value.dimensions !== expectedDimensions ||
			actualDimensions !== expectedDimensions
		) {
			return {
				result: null,
				failure: {
					vectorName,
					stage: "dimension_validation",
					message: `${embeddingResult.value.model} returned ${actualDimensions} dimensions for ${vectorName}; expected ${expectedDimensions}`,
					model: embeddingResult.value.model,
				},
			};
		}

		const result = await searchNamedVector(vectorName, embeddingResult.value.vector, searchOpts);
		if (isErr(result)) {
			return {
				result: null,
				failure: {
					vectorName,
					stage: "vector_search",
					message: result.error.message,
					model: embeddingResult.value.model,
				},
			};
		}
		if (result.value.length === 0) return { result: null };

		return {
			result: {
				vectorName,
				items: result.value.map((r) => ({
					id: r.id,
					score: r.score,
					text: r.payload.text,
					payload: vectorPayloadToRecord(r.payload),
				})),
			},
		};
	});

	// Sparse search (if active and supported)
	const sparsePromise: Promise<ModalitySearchOutcome> = sparseActive
		? (async () => {
				const querySparseVector = generateSparseVector(query);
				if (querySparseVector.indices.length === 0) return { result: null };

				const result = await searchSparse(querySparseVector, searchOpts);
				if (isErr(result)) {
					return {
						result: null,
						failure: {
							vectorName: "sparse" as const,
							stage: "vector_search" as const,
							message: result.error.message,
						},
					};
				}
				if (result.value.length === 0) return { result: null };

				return {
					result: {
						vectorName: "sparse" as NamedVectorType,
						items: result.value.map((r) => ({
							id: r.id,
							score: r.score,
							text: r.payload.text,
							payload: vectorPayloadToRecord(r.payload),
						})),
					},
				};
			})()
		: Promise.resolve({ result: null });

	const searchOutcomes = await Promise.all([...densePromises, sparsePromise]);
	const validResults = searchOutcomes
		.map((outcome) => outcome.result)
		.filter((result): result is ModalityResults => result !== null);
	const modalityFailures = searchOutcomes
		.map((outcome) => outcome.failure)
		.filter((failure): failure is ModalityFailure => failure !== undefined);

	if (validResults.length === 0) {
		if (modalityFailures.length > 0) {
			return err(
				vectorStoreError(
					`All active multimodal retrieval branches failed: ${modalityFailures
						.map((failure) => `${failure.vectorName}: ${failure.message}`)
						.join("; ")}`,
					"searchMultimodal",
				),
			);
		}
		return err(noResultsError(query));
	}

	// Step 4: WRRF fusion
	const fusedResults = wrrf(validResults, classification.weights);

	if (fusedResults.length === 0) {
		return err(noResultsError(query));
	}

	// Step 5: Rerank fused results
	let finalItems: SearchResultItem[];

	if (rerank && fusedResults.length > 1) {
		const rerankDocs: RerankDocument[] = fusedResults.map((r) => ({
			id: r.id,
			text: r.text,
			metadata: { score: r.score },
		}));

		const rerankResult = await rerankClient.rerank(query, rerankDocs, {
			topN: limit + offset,
		});

		if (isErr(rerankResult)) {
			// Fall back to WRRF scores
			console.warn(`Reranking failed: ${rerankResult.error.message}`);
			finalItems = fusedResults.slice(offset, offset + limit).map((r) => fusedResultToItem(r));
		} else {
			// Reorder based on rerank scores
			const rerankedMap = new Map(rerankResult.value.results.map((rr) => [rr.id, rr]));
			const reranked = fusedResults
				.filter((r) => rerankedMap.has(r.id))
				.sort((a, b) => {
					const aScore = rerankedMap.get(a.id)?.score ?? 0;
					const bScore = rerankedMap.get(b.id)?.score ?? 0;
					return bScore - aScore;
				});

			finalItems = reranked.slice(offset, offset + limit).map((r) => ({
				...fusedResultToItem(r),
				score: rerankedMap.get(r.id)?.score ?? r.score,
			}));
		}
	} else {
		finalItems = fusedResults.slice(offset, offset + limit).map((r) => fusedResultToItem(r));
	}

	// Log event
	await eventRepo.create({
		type: "question_asked",
		payload: {
			query,
			resultCount: finalItems.length,
			totalResults: fusedResults.length,
			reranked: rerank,
			multimodal: true,
			queryType: classification.queryType,
			classificationSource: classification.source,
			activeVectors: [...activeVectors],
			modalityFailures,
		},
	});

	return ok({
		items: finalItems,
		total: fusedResults.length,
		query,
		hasMore: offset + finalItems.length < fusedResults.length,
		...(modalityFailures.length > 0 && { modalityFailures }),
	});
}

interface ModalitySearchOutcome {
	readonly result: ModalityResults | null;
	readonly failure?: ModalityFailure;
}

function isDenseNamedVector(vectorName: NamedVectorType): vectorName is DenseNamedVectorType {
	return vectorName !== "sparse";
}

function resolveQueryEmbeddingClient(
	vectorName: DenseNamedVectorType,
	deps: QueryDeps,
): IQueryEmbeddingClient | undefined {
	const configured = deps.queryEmbeddingClients?.[vectorName];
	if (configured !== undefined) return configured;

	if (vectorName !== "text_dense" && vectorName !== "audio_text") return undefined;

	return {
		embedQuery: (text) => deps.embeddingClient.embed(text),
		getDefaultDimensions: () => deps.embeddingClient.getDefaultDimensions(),
		getModel: () => deps.embeddingClient.getModel(),
	};
}

// =============================================================================
// Planner-Driven Search
// =============================================================================

/**
 * Search with query planner: decomposes complex queries into sub-queries,
 * runs them in parallel, and fuses results using WRRF.
 *
 * Falls back to a single-query search if decomposition fails or produces
 * only one sub-query.
 */
async function searchWithPlanner(
	input: SearchInput,
	deps: QueryDeps,
	existingPlan?: QueryPlanResult,
): Promise<Result<SearchResult, QueryError>> {
	const { llmClient, rerankClient, eventRepo } = deps;
	const { query, limit = 20, offset = 0, rerank = true } = input;

	// Run the query planner
	const plannerModel = await resolveAiModelForTask("query_planner", deps);
	const planResult = existingPlan ?? (await planQuery(query, llmClient, { model: plannerModel }));
	const { plan } = planResult;

	// Merge planner-extracted filters with user-provided filters
	const mergedInput = mergeFilterHints(input, plan);

	// If the plan has only one sub-query, delegate to the standard search path
	// (no need for parallel sub-query execution and fusion overhead)
	if (plan.subQueries.length <= 1) {
		const subQuery = plan.subQueries[0];
		const delegateInput: SearchInput = {
			...mergedInput,
			query: subQuery?.query ?? query,
			enablePlanner: false, // prevent re-entry
			// Forward expansion settings so single sub-query still benefits from expansion
			...(input.enableExpansion !== undefined && { enableExpansion: input.enableExpansion }),
			...(input.expansionWeight !== undefined && { expansionWeight: input.expansionWeight }),
		};

		return search(delegateInput, deps);
	}

	// Multiple sub-queries: run in parallel and fuse results
	// Each sub-query can individually benefit from expansion if enabled
	const failures = new Map<string, ModalityFailure>();
	const errors: QueryError[] = [];
	const subQueryPromises = plan.subQueries.map(async (subQuery) => {
		const subInput: SearchInput = {
			...mergedInput,
			query: subQuery.query,
			limit: Math.max(offset + limit, Math.min(limit * 2, 60)), // fetch more per sub-query for fusion
			offset: 0, // pagination applied after fusion
			rerank: false, // rerank after fusion instead
			enablePlanner: false, // prevent re-entry
			// Forward expansion settings so each sub-query benefits from semantic expansion
			...(input.enableExpansion !== undefined && { enableExpansion: input.enableExpansion }),
			...(input.expansionWeight !== undefined && { expansionWeight: input.expansionWeight }),
		};

		const result = await search(subInput, deps);

		if (isErr(result)) {
			if (result.error.code !== "NO_RESULTS") errors.push(result.error);
			return null;
		}
		for (const failure of result.value.modalityFailures ?? [])
			failures.set(failure.vectorName, failure);
		if (!result.value.items.length) return null;

		return {
			subQuery,
			items: result.value.items,
		};
	});

	const subQueryResults = await Promise.all(subQueryPromises);
	const validResults = subQueryResults.filter((r): r is NonNullable<typeof r> => r !== null);

	// If no sub-queries returned results, report no results
	if (validResults.length === 0) {
		return err(errors[0] ?? noResultsError(query));
	}

	// If only one sub-query returned results, use those directly
	if (validResults.length === 1) {
		const single = validResults[0];
		if (single === undefined) {
			return err(noResultsError(query));
		}
		const items = single.items.slice(offset, offset + limit);
		return ok({
			...(failures.size && { modalityFailures: [...failures.values()] }),
			items,
			total: single.items.length,
			query,
			hasMore: offset + items.length < single.items.length,
		});
	}

	// Build ModalityResults-compatible structures for WRRF fusion.
	// We treat each sub-query as a "modality" for fusion purposes,
	// using synthetic vector names to weight results.
	// Since WRRF expects NamedVectorType keys, we'll do manual fusion instead.
	const fusedMap = new Map<string, { item: SearchResultItem; score: number; weight: number }>();
	const k = 60; // Standard RRF smoothing constant

	for (const result of validResults) {
		const weight = result.subQuery.weight;

		for (let rank = 0; rank < result.items.length; rank++) {
			const item = result.items[rank];
			if (item === undefined) continue;

			const contribution = weight / (k + rank + 1);
			const existing = fusedMap.get(item.id);

			if (existing !== undefined) {
				existing.score += contribution;
				// Keep the higher-weighted sub-query's result item
				if (weight > existing.weight) {
					existing.item = item;
					existing.weight = weight;
				}
			} else {
				fusedMap.set(item.id, { item, score: contribution, weight });
			}
		}
	}

	// Sort by fused score descending
	const fusedEntries = [...fusedMap.values()].sort((a, b) => b.score - a.score);

	// Rerank the fused results if requested
	let finalItems: SearchResultItem[];

	if (rerank && fusedEntries.length > 1) {
		const rerankDocs: RerankDocument[] = fusedEntries.map((entry) => ({
			id: entry.item.id,
			text: entry.item.text,
			metadata: { score: entry.score },
		}));

		const rerankResult = await rerankClient.rerank(query, rerankDocs, {
			topN: limit + offset,
		});

		if (isErr(rerankResult)) {
			// Fall back to WRRF scores
			finalItems = fusedEntries.slice(offset, offset + limit).map((entry) => ({
				...entry.item,
				score: entry.score,
			}));
		} else {
			const rerankedMap = new Map(rerankResult.value.results.map((rr) => [rr.id, rr]));
			const reranked = fusedEntries
				.filter((entry) => rerankedMap.has(entry.item.id))
				.sort((a, b) => {
					const aScore = rerankedMap.get(a.item.id)?.score ?? 0;
					const bScore = rerankedMap.get(b.item.id)?.score ?? 0;
					return bScore - aScore;
				});

			finalItems = reranked.slice(offset, offset + limit).map((entry) => ({
				...entry.item,
				score: rerankedMap.get(entry.item.id)?.score ?? entry.score,
			}));
		}
	} else {
		finalItems = fusedEntries.slice(offset, offset + limit).map((entry) => ({
			...entry.item,
			score: entry.score,
		}));
	}

	// Log event
	await eventRepo.create({
		type: "question_asked",
		payload: {
			query,
			resultCount: finalItems.length,
			totalResults: fusedEntries.length,
			reranked: rerank,
			plannerSource: planResult.source,
			subQueryCount: plan.subQueries.length,
			complexity: plan.complexity,
			needsGraphExpansion: plan.needsGraphExpansion,
		},
	});

	return ok({
		...(failures.size && { modalityFailures: [...failures.values()] }),
		items: finalItems,
		total: fusedEntries.length,
		query,
		hasMore: offset + finalItems.length < fusedEntries.length,
	});
}

/**
 * Merge planner-extracted filter hints with user-provided filters in SearchInput.
 * User-provided filters take precedence over planner hints.
 */
function mergeFilterHints(input: SearchInput, plan: QueryPlan): SearchInput {
	const resolved = resolveFilterHints(plan.filters);

	const dateRange = input.dateRange ?? resolved.dateRange;
	const categories = input.categories ?? (resolved.categories as readonly string[] | undefined);
	return {
		...input,
		// User-provided filters take precedence over planner hints
		...(dateRange !== undefined ? { dateRange } : {}),
		...(categories !== undefined ? { categories } : {}),
	};
}

// =============================================================================
// Expansion-Driven Search
// =============================================================================

/**
 * Search with query expansion: generates semantic paraphrases of the query,
 * runs them in parallel, and fuses results using weighted RRF.
 *
 * Falls back to a standard single-query search if expansion fails or produces
 * only the original query (no expansions generated).
 */
async function searchWithExpansion(
	input: SearchInput,
	deps: QueryDeps,
): Promise<Result<SearchResult, QueryError>> {
	const { llmClient, rerankClient, eventRepo } = deps;
	const { query, limit = 20, offset = 0, rerank = true, expansionWeight } = input;

	// Generate expanded query variants
	const expansionModel = await resolveAiModelForTask("query_expansion", deps);
	const expanded = await expandQuery(query, llmClient, {
		enabled: true,
		...(expansionWeight !== undefined && { expansionWeight }),
		model: expansionModel,
	});

	// If expansion produced only the original, delegate to the standard path
	if (expanded.variants.length <= 1) {
		return search({ ...input, enableExpansion: false }, deps);
	}

	// Run parallel searches for each variant
	const failures = new Map<string, ModalityFailure>();
	const errors: QueryError[] = [];
	const variantPromises = expanded.variants.map(async (variant) => {
		const variantInput: SearchInput = {
			...input,
			query: variant.query,
			limit: Math.max(offset + limit, Math.min(limit * 2, 60)), // fetch more per variant for fusion
			offset: 0, // pagination applied after fusion
			rerank: false, // rerank after fusion instead
			enableExpansion: false, // prevent re-entry
			enablePlanner: false, // expansion is separate from planner
		};

		const result = await search(variantInput, deps);

		if (isErr(result)) {
			if (result.error.code !== "NO_RESULTS") errors.push(result.error);
			return null;
		}
		for (const failure of result.value.modalityFailures ?? [])
			failures.set(failure.vectorName, failure);
		if (!result.value.items.length) return null;

		return {
			variant,
			items: result.value.items,
		};
	});

	const variantResults = await Promise.all(variantPromises);
	const validResults = variantResults.filter((r): r is NonNullable<typeof r> => r !== null);

	// If no variants returned results, report no results
	if (validResults.length === 0) {
		return err(errors[0] ?? noResultsError(query));
	}

	// If only one variant returned results, use those directly
	if (validResults.length === 1) {
		const single = validResults[0];
		if (single === undefined) {
			return err(noResultsError(query));
		}
		const items = single.items.slice(offset, offset + limit);
		return ok({
			...(failures.size && { modalityFailures: [...failures.values()] }),
			items,
			total: single.items.length,
			query,
			hasMore: offset + items.length < single.items.length,
		});
	}

	// Fuse results from all variants using weighted RRF
	const fusedMap = new Map<string, { item: SearchResultItem; score: number }>();
	const k = 60; // Standard RRF smoothing constant

	for (const result of validResults) {
		const weight = result.variant.weight;

		for (let rank = 0; rank < result.items.length; rank++) {
			const item = result.items[rank];
			if (item === undefined) continue;

			const contribution = weight / (k + rank + 1);
			const existing = fusedMap.get(item.id);

			if (existing !== undefined) {
				existing.score += contribution;
			} else {
				fusedMap.set(item.id, { item, score: contribution });
			}
		}
	}

	// Sort by fused score descending
	const fusedEntries = [...fusedMap.values()].sort((a, b) => b.score - a.score);

	// Rerank the fused results if requested
	let finalItems: SearchResultItem[];

	if (rerank && fusedEntries.length > 1) {
		const rerankDocs: RerankDocument[] = fusedEntries.map((entry) => ({
			id: entry.item.id,
			text: entry.item.text,
			metadata: { score: entry.score },
		}));

		const rerankResult = await rerankClient.rerank(query, rerankDocs, {
			topN: limit + offset,
		});

		if (isErr(rerankResult)) {
			finalItems = fusedEntries.slice(offset, offset + limit).map((entry) => ({
				...entry.item,
				score: entry.score,
			}));
		} else {
			const rerankedMap = new Map(rerankResult.value.results.map((rr) => [rr.id, rr]));
			const reranked = fusedEntries
				.filter((entry) => rerankedMap.has(entry.item.id))
				.sort((a, b) => {
					const aScore = rerankedMap.get(a.item.id)?.score ?? 0;
					const bScore = rerankedMap.get(b.item.id)?.score ?? 0;
					return bScore - aScore;
				});

			finalItems = reranked.slice(offset, offset + limit).map((entry) => ({
				...entry.item,
				score: rerankedMap.get(entry.item.id)?.score ?? entry.score,
			}));
		}
	} else {
		finalItems = fusedEntries.slice(offset, offset + limit).map((entry) => ({
			...entry.item,
			score: entry.score,
		}));
	}

	// Log event
	await eventRepo.create({
		type: "question_asked",
		payload: {
			query,
			resultCount: finalItems.length,
			totalResults: fusedEntries.length,
			reranked: rerank,
			expansion: true,
			expansionSource: expanded.source,
			variantCount: expanded.variants.length,
		},
	});

	return ok({
		...(failures.size && { modalityFailures: [...failures.values()] }),
		items: finalItems,
		total: fusedEntries.length,
		query,
		hasMore: offset + finalItems.length < fusedEntries.length,
	});
}

// =============================================================================
// Ask (Question Answering)
// =============================================================================

/**
 * Answer a question using retrieved context
 *
 * Performs hybrid search, optionally expands via graph, and synthesizes answer.
 *
 * @param input - Question parameters
 * @param deps - External dependencies
 * @returns Generated answer with citations
 */
export async function ask(
	input: AskInput,
	deps: QueryDeps,
): Promise<Result<AnswerResult, QueryError>> {
	const { llmClient, graphStore, eventRepo } = deps;
	const {
		question,
		contextDocumentIds,
		maxContextChunks = 10,
		expandGraph = true,
		graphDepth = 1,
		conversationHistory,
		enablePlanner = false,
		enableRewriting = true,
	} = input;

	// Validate input
	if (!question || question.trim().length === 0) {
		return err(queryValidationError("Question cannot be empty", "question"));
	}

	// Step 0: Conversation-aware query rewriting (resolves coreferences)
	// Runs before query planning so the planner sees a self-contained query.
	const rewriteModel = await resolveAiModelForTask("conversation_rewriter", deps);
	const rewriteResult = await rewriteQuery(question, conversationHistory, llmClient, {
		enabled: enableRewriting,
		model: rewriteModel,
	});
	const effectiveQuestion = rewriteResult.rewrittenQuery;

	// Optionally run the query planner to get graph expansion hints
	let plannerHints: QueryPlanResult | null = null;
	if (enablePlanner) {
		const plannerModel = await resolveAiModelForTask("query_planner", deps);
		plannerHints = await planQuery(effectiveQuestion, llmClient, { model: plannerModel });
	}

	// Determine graph expansion: planner can activate graph expansion even if not explicitly requested
	const shouldExpandGraph =
		plannerHints !== null ? plannerHints.plan.needsGraphExpansion || expandGraph : expandGraph;

	// Search for relevant context (planner handles decomposition internally via search)
	// Use the rewritten query for search so coreferences are resolved
	const queryInput: SearchInput = {
		query: effectiveQuestion,
		limit: maxContextChunks,
		rerank: true,
		...(contextDocumentIds?.length && { documentIds: contextDocumentIds }),
		...(input.multimodal !== undefined && { multimodal: input.multimodal }),
		...(input.modalityHint && { modalityHint: input.modalityHint }),
		...(input.dateRange && { dateRange: input.dateRange }),
		...(input.categories && { categories: input.categories }),
		...(input.locations && { locations: input.locations }),
		...(input.enableExpansion && { enableExpansion: true }),
		...(input.expansionWeight !== undefined && { expansionWeight: input.expansionWeight }),
	};
	let searchResult = plannerHints
		? await searchWithPlanner(queryInput, deps, plannerHints)
		: await search(queryInput, deps);
	if (
		input.mode === "research" &&
		(searchResult.ok
			? searchResult.value.items.length < 3
			: searchResult.error.code === "NO_RESULTS")
	) {
		const expanded = await search({ ...queryInput, enableExpansion: true }, deps);
		if (
			expanded.ok &&
			(!searchResult.ok || expanded.value.items.length > searchResult.value.items.length)
		)
			searchResult = expanded;
	}
	if (isErr(searchResult)) return searchResult;
	const items = searchResult.value.items.filter((item) => item.documentId && item.text.trim());
	const related = new Set(items.flatMap((item) => item.concepts ?? []));
	const seen = new Set(items.map((i) => i.text));
	const documents = [...new Set(items.map((i) => i.documentId))];
	let graphPassages = 0;
	if (shouldExpandGraph) {
		const graphs = await Promise.all(
			documents
				.slice(0, 4)
				.map((id) => graphStore.getDocumentSubgraph(id, { depth: graphDepth, limit: 24 })),
		);
		for (const graph of graphs) {
			if (isErr(graph)) continue;
			for (const node of graph.value.nodes) {
				if (node.type === "Concept") related.add(node.name);
				if (node.type !== "Highlight" && node.type !== "Chunk") continue;
				if (graphPassages >= 5 || !node.text.trim() || seen.has(node.text) || !node.documentId)
					continue;
				if (contextDocumentIds?.length && !contextDocumentIds.includes(node.documentId)) continue;
				if (
					(input.dateRange || input.categories?.length || input.locations?.length) &&
					!documents.includes(node.documentId)
				)
					continue;
				seen.add(node.text);
				items.push({
					id: node.id,
					text: node.text.slice(0, 2400),
					pointType: node.type === "Highlight" ? "highlight" : "raw_chunk",
					documentId: node.documentId,
					score: 0,
					charStart: node.charStart,
				});
				graphPassages++;
			}
		}
	}
	if (!items.length) return err(noResultsError(question));
	const contexts = toAnswerContexts(items);
	const relatedConcepts = [...related].slice(0, 10);

	// Generate answer via LLM
	// Use the rewritten query so the answer generator sees a self-contained question
	const answerInput: AnswerGenerationInput = {
		mode: input.mode ?? "quick",
		relatedConcepts,
		question: effectiveQuestion,
		contexts,
		...(conversationHistory !== undefined && {
			conversationHistory: conversationHistory.map((h) => ({
				role: h.role,
				content: h.content,
			})),
		}),
	};

	const answerModel = await resolveAiModelForTask("answer_generation", deps);
	const answerResult = await llmClient.generateAnswer(answerInput, { model: answerModel });

	if (isErr(answerResult)) {
		const llmError = answerResult.error;
		switch (llmError.code) {
			case "LLM_FAILURE":
				return err(llmFailureError(llmError.message, llmError.model, llmError.cause));
			case "LLM_RATE_LIMIT":
				return err(llmRateLimitError(llmError.retryAfterMs, llmError.cause));
			case "LLM_PARSE_ERROR":
				return err(llmFailureError(llmError.message, undefined, llmError.cause));
		}
	}

	const result = answerResult.value;
	const evidence = verifyAnswer(result.answer, result.citations, items);
	const { answer, confidence } = evidence;
	const followUpQuestions = evidence.verified ? result.followUpQuestions : [];
	const documentRepo = deps.documentRepo;
	const references = new Map<string, { title: string; sourceUrl?: string }>();
	if (documentRepo)
		await Promise.all(
			[...new Set(evidence.citations.map((c) => c.documentId))].map(async (id) => {
				const doc = await documentRepo.findById(id);
				if (doc.ok && doc.value)
					references.set(id, {
						title: doc.value.title,
						...(/^https?:\/\//i.test(doc.value.url) && { sourceUrl: doc.value.url }),
					});
			}),
		);
	const citations = evidence.citations.map((c) => ({ ...c, ...references.get(c.documentId) }));
	// Log event
	await eventRepo.create({
		type: "answer_generated",
		payload: {
			question,
			...(rewriteResult.wasRewritten && {
				rewrittenQuery: effectiveQuestion,
				rewriteSource: rewriteResult.source,
			}),
			contextCount: contexts.length,
			citationCount: citations.length,
			confidence,
			graphExpanded: graphPassages > 0,
			graphPassages,
			omitted: evidence.omitted,
			...(plannerHints !== null && {
				plannerSource: plannerHints.source,
				complexity: plannerHints.plan.complexity,
			}),
		},
	});

	return ok({
		verified: evidence.verified,
		omitted: evidence.omitted,
		model: result.model,
		usage: result.usage,
		retrievalIds: items.map((item) => item.documentId),
		graphPassages,
		modalityFailures: searchResult.value.modalityFailures ?? [],
		answer,
		citations,
		relatedConcepts,
		followUpQuestions,
		confidence,
	});
}

// =============================================================================
// Graph Query
// =============================================================================

const DEFAULT_GRAPH_OVERVIEW_NODE_LIMIT = 1000;
const DEFAULT_GRAPH_OVERVIEW_EDGE_LIMIT = 5000;
const MAX_GRAPH_OVERVIEW_NODE_LIMIT = 1000;
const MAX_GRAPH_OVERVIEW_EDGE_LIMIT = 5000;

/**
 * Get the default knowledge graph overview.
 *
 * @param input - Overview limits and optional filters
 * @param deps - External dependencies
 * @returns Graph overview
 */
export async function getGraphOverview(
	input: GraphOverviewInput,
	deps: Pick<QueryDeps, "graphStore">,
): Promise<Result<GraphQueryResult, QueryError>> {
	const { graphStore } = deps;
	const nodeLimit = input.nodeLimit ?? DEFAULT_GRAPH_OVERVIEW_NODE_LIMIT;
	const edgeLimit = input.edgeLimit ?? DEFAULT_GRAPH_OVERVIEW_EDGE_LIMIT;

	if (!Number.isInteger(nodeLimit) || nodeLimit < 1 || nodeLimit > MAX_GRAPH_OVERVIEW_NODE_LIMIT) {
		return err(
			queryValidationError(
				`nodeLimit must be between 1 and ${MAX_GRAPH_OVERVIEW_NODE_LIMIT}`,
				"nodeLimit",
			),
		);
	}

	if (!Number.isInteger(edgeLimit) || edgeLimit < 0 || edgeLimit > MAX_GRAPH_OVERVIEW_EDGE_LIMIT) {
		return err(
			queryValidationError(
				`edgeLimit must be between 0 and ${MAX_GRAPH_OVERVIEW_EDGE_LIMIT}`,
				"edgeLimit",
			),
		);
	}

	const overviewResult = await graphStore.getOverview({
		nodeLimit,
		edgeLimit,
		...(input.nodeTypes !== undefined &&
			input.nodeTypes.length > 0 && { nodeTypes: input.nodeTypes }),
		...(input.edgeTypes !== undefined &&
			input.edgeTypes.length > 0 && {
				edgeTypes: input.edgeTypes as readonly import("@my-second-brain/domain").EdgeType[],
			}),
	});

	if (isErr(overviewResult)) {
		return err(
			graphError(
				`Graph overview failed: ${overviewResult.error.message}`,
				"getOverview",
				overviewResult.error.cause,
			),
		);
	}

	const overview = edgeLimit > 0 ? removeIsolatedNodes(overviewResult.value) : overviewResult.value;

	return ok(subgraphToGraphQueryResult(overview));
}

/**
 * Query the knowledge graph
 *
 * @param input - Graph query parameters
 * @param deps - External dependencies
 * @returns Subgraph
 */
export async function queryGraph(
	input: GraphQueryInput,
	deps: Pick<QueryDeps, "graphStore">,
): Promise<Result<GraphQueryResult, QueryError>> {
	const { graphStore } = deps;
	const { focus, focusType, depth = 1, limit = 50 } = input;

	// Validate input
	if (!focus || focus.trim().length === 0) {
		return err(queryValidationError("Focus cannot be empty", "focus"));
	}

	// Query based on focus type
	let subgraphResult: Result<Subgraph, { code: string; message: string; cause?: unknown }>;

	if (focusType === "document") {
		subgraphResult = await graphStore.getDocumentSubgraph(focus, { depth, limit });
	} else {
		subgraphResult = await graphStore.getConceptSubgraph(focus, { depth, limit });
	}

	if (isErr(subgraphResult)) {
		return err(
			graphError(
				`Graph query failed: ${subgraphResult.error.message}`,
				"getSubgraph",
				subgraphResult.error.cause,
			),
		);
	}

	const subgraph = subgraphResult.value;

	return ok(subgraphToGraphQueryResult(subgraph));
}

// =============================================================================
// Helper Functions
// =============================================================================

function subgraphToGraphQueryResult(subgraph: Subgraph): GraphQueryResult {
	const nodes = subgraph.nodes.map(
		(n) =>
			({
				id: n.id,
				type: n.type,
				name: getNodeName(n),
				properties: getNodeProperties(n),
			}) as const,
	);

	const edges = subgraph.edges.map((e) => ({
		id: e.id,
		type: e.type,
		sourceId: e.sourceId,
		targetId: e.targetId,
		weight: e.weight,
	}));

	return { nodes, edges };
}

function removeIsolatedNodes(subgraph: Subgraph): Subgraph {
	if (subgraph.edges.length === 0) return { nodes: [], edges: [] };

	const connectedNodeIds = new Set<string>();
	for (const edge of subgraph.edges) {
		connectedNodeIds.add(edge.sourceId);
		connectedNodeIds.add(edge.targetId);
	}

	const nodes = subgraph.nodes.filter((node) => connectedNodeIds.has(node.id));
	const nodeIds = new Set(nodes.map((node) => node.id));
	const edges = subgraph.edges.filter(
		(edge) => nodeIds.has(edge.sourceId) && nodeIds.has(edge.targetId),
	);

	return { nodes, edges };
}

// =============================================================================
// Result Conversion Helpers
// =============================================================================

/**
 * Convert a VectorSearchResult to a SearchResultItem
 */
function vectorSearchResultToItem(r: VectorSearchResult): SearchResultItem {
	return {
		id: r.id,
		text: r.payload.text,
		score: r.score,
		pointType: r.payload.pointType,
		documentId: r.payload.documentId,
		...(r.payload.highlightId !== undefined && { highlightId: r.payload.highlightId }),
		...(r.payload.chunkId !== undefined && { chunkId: r.payload.chunkId }),
		...(r.payload.charStart !== undefined && { charStart: r.payload.charStart }),
		...(r.payload.charEnd !== undefined && { charEnd: r.payload.charEnd }),
		...locationFields(r.payload.metadata),
		...(r.payload.section !== undefined && { section: r.payload.section }),
		...(r.payload.tags !== undefined && { tags: r.payload.tags }),
		...(r.payload.concepts !== undefined && { concepts: r.payload.concepts }),
	};
}

/**
 * Convert a VectorPointPayload to a plain Record for WRRF ModalityResultItem payload.
 */
function vectorPayloadToRecord(
	payload: import("../ports/vector-store.ts").VectorPointPayload,
): Record<string, unknown> {
	return {
		pointType: payload.pointType,
		documentId: payload.documentId,
		...(payload.chunkId !== undefined && { chunkId: payload.chunkId }),
		...(payload.highlightId !== undefined && { highlightId: payload.highlightId }),
		...(payload.charStart !== undefined && { charStart: payload.charStart }),
		...(payload.charEnd !== undefined && { charEnd: payload.charEnd }),
		...locationFields(payload.metadata),
		...(payload.section !== undefined && { section: payload.section }),
		...(payload.tags !== undefined && { tags: [...payload.tags] }),
		...(payload.concepts !== undefined && { concepts: [...payload.concepts] }),
	};
}

/**
 * Convert a FusedResult to a SearchResultItem
 */
function fusedResultToItem(r: FusedResult): SearchResultItem {
	const payload = r.payload;
	return {
		id: r.id,
		text: r.text,
		score: r.score,
		pointType: (payload["pointType"] as PointType) ?? "raw_chunk",
		documentId: (payload["documentId"] as string) ?? "",
		...(payload["highlightId"] !== undefined && { highlightId: payload["highlightId"] as string }),
		...(payload["chunkId"] !== undefined && { chunkId: payload["chunkId"] as string }),
		...(payload["charStart"] !== undefined && { charStart: payload["charStart"] as number }),
		...(payload["charEnd"] !== undefined && { charEnd: payload["charEnd"] as number }),
		...locationFields(payload),
		...(payload["section"] !== undefined && { section: payload["section"] as string }),
		...(payload["tags"] !== undefined && { tags: payload["tags"] as readonly string[] }),
		...(payload["concepts"] !== undefined && {
			concepts: payload["concepts"] as readonly string[],
		}),
		vectorNames: r.contributions.map((c) => c.vectorName),
	};
}

/**
 * Rerank vector search results using the reranker client.
 * Returns reranked results on success, or original results on failure.
 */
async function rerankResults(
	query: string,
	results: readonly VectorSearchResult[],
	rerankClient: IRerankClient,
	topN: number,
): Promise<readonly VectorSearchResult[]> {
	const rerankDocs: RerankDocument[] = results.map((r) => ({
		id: r.id,
		text: r.payload.text,
		metadata: { score: r.score },
	}));

	const rerankResult = await rerankClient.rerank(query, rerankDocs, { topN });

	if (isErr(rerankResult)) {
		console.warn(`Reranking failed: ${rerankResult.error.message}`);
		return results;
	}

	const rerankedMap = new Map(rerankResult.value.results.map((r) => [r.id, r]));
	return [...results]
		.filter((r) => rerankedMap.has(r.id))
		.sort((a, b) => {
			const aRank = rerankedMap.get(a.id)?.score ?? 0;
			const bRank = rerankedMap.get(b.id)?.score ?? 0;
			return bRank - aRank;
		})
		.map((r) => ({
			...r,
			score: rerankedMap.get(r.id)?.score ?? r.score,
		}));
}

// =============================================================================
// Graph Expansion Helpers
// =============================================================================

/**
 * Get display name for a graph node
 */
function getNodeName(node: GraphNode): string {
	switch (node.type) {
		case "Document":
			return node.title ?? "Untitled";
		case "Concept":
		case "Entity":
		case "Community":
			return node.name ?? "Unknown";
		case "Chunk":
		case "Highlight":
			return node.text.length > 50 ? `${node.text.substring(0, 50)}...` : node.text;
	}
}

/**
 * Get relevant properties for a graph node
 */
function getNodeProperties(node: GraphNode): Record<string, unknown> {
	// Extract all properties except common ones
	const { id: Id, type: Type, createdAt: CreatedAt, updatedAt: UpdatedAt, ...rest } = node;
	return rest;
}

// =============================================================================
// Additional Query Functions
// =============================================================================

/**
 * Find similar documents
 */
export async function findSimilarDocuments(
	documentId: string,
	deps: Pick<QueryDeps, "vectorStore" | "embeddingClient">,
	limit = 5,
): Promise<Result<readonly SearchResultItem[], QueryError>> {
	const { vectorStore } = deps;

	// Get document's chunks
	const scrollResult = await vectorStore.scroll({
		filter: { documentId },
		limit: 3,
		withPayload: true,
	});

	if (isErr(scrollResult) || scrollResult.value.points.length === 0) {
		return err(queryValidationError("Document not found in index", "documentId"));
	}

	// Use first chunk's embedding for similarity search
	// Note: This is simplified - could average embeddings
	const firstPoint = scrollResult.value.points[0];
	if (!firstPoint) {
		return err(queryValidationError("Document has no indexed content", "documentId"));
	}

	// We need the vector - in real impl would store or re-embed
	// For now, search by text
	const searchResult = await search(
		{
			query: firstPoint.payload.text.substring(0, 500),
			limit: limit + 1, // +1 to exclude self
			rerank: false,
		},
		deps as QueryDeps,
	);

	if (isErr(searchResult)) {
		return searchResult;
	}

	// Filter out the original document
	const similar = searchResult.value.items.filter((r) => r.documentId !== documentId);

	return ok(similar.slice(0, limit));
}

/**
 * Get related concepts for a query
 */
export async function getRelatedConcepts(
	query: string,
	deps: Pick<QueryDeps, "graphStore">,
	limit = 10,
): Promise<Result<readonly string[], QueryError>> {
	const { graphStore } = deps;

	// Find similar concepts
	const conceptsResult = await graphStore.findSimilarConcepts(query, limit);

	if (isErr(conceptsResult)) {
		return err(
			graphError(
				`Failed to find concepts: ${conceptsResult.error.message}`,
				"findSimilarConcepts",
				conceptsResult.error.cause,
			),
		);
	}

	return ok(conceptsResult.value.map((c) => c.name));
}

// =============================================================================
// Subgraph Queries (for Visualization)
// =============================================================================

/**
 * Input for subgraph query
 */
export interface SubgraphQueryInput {
	readonly focusId: string;
	readonly focusType: "concept" | "document" | "chunk" | "highlight";
	readonly depth?: number;
	readonly limit?: number;
	readonly edgeTypes?: readonly string[];
}

/**
 * Subgraph node for visualization
 */
export interface SubgraphNode {
	readonly id: string;
	readonly type: string;
	readonly label: string;
	readonly properties: Record<string, unknown>;
}

/**
 * Subgraph edge for visualization
 */
export interface SubgraphEdge {
	readonly id: string;
	readonly type: string;
	readonly sourceId: string;
	readonly targetId: string;
	readonly weight: number;
	readonly label?: string;
}

/**
 * Subgraph result for visualization
 */
export interface SubgraphResult {
	readonly focusNode: SubgraphNode | null;
	readonly nodes: readonly SubgraphNode[];
	readonly edges: readonly SubgraphEdge[];
	readonly stats: {
		readonly nodeCount: number;
		readonly edgeCount: number;
		readonly maxDepth: number;
	};
}

/**
 * Get a subgraph centered on a focus node (for visualization)
 *
 * @param input - Subgraph query parameters
 * @param deps - External dependencies
 * @returns Subgraph data suitable for rendering
 */
export async function getSubgraph(
	input: SubgraphQueryInput,
	deps: Pick<QueryDeps, "graphStore">,
): Promise<Result<SubgraphResult, QueryError>> {
	const { graphStore } = deps;
	const { focusId, focusType, depth = 2, limit = 100, edgeTypes } = input;

	// Validate input
	if (!focusId || focusId.trim().length === 0) {
		return err(queryValidationError("Focus ID cannot be empty", "focusId"));
	}

	// Map focus type to graph node type
	const graphNodeType = mapFocusTypeToNodeType(focusType);

	// Query based on focus type
	const subgraphResult = await graphStore.getSubgraph(focusId, graphNodeType, {
		depth,
		limit,
		...(edgeTypes !== undefined &&
			edgeTypes.length > 0 && {
				edgeTypes: edgeTypes as readonly import("@my-second-brain/domain").EdgeType[],
			}),
	});

	if (isErr(subgraphResult)) {
		return err(
			graphError(
				`Subgraph query failed: ${subgraphResult.error.message}`,
				"getSubgraph",
				subgraphResult.error.cause,
			),
		);
	}

	const subgraph = subgraphResult.value;

	// Convert nodes to visualization format
	const nodes: SubgraphNode[] = subgraph.nodes.map((n) => ({
		id: n.id,
		type: n.type,
		label: getNodeName(n),
		properties: getNodeProperties(n),
	}));

	// Find focus node
	const focusNode = nodes.find((n) => n.id === focusId) ?? null;

	// Convert edges to visualization format
	const edges: SubgraphEdge[] = subgraph.edges.map((e) => ({
		id: e.id,
		type: e.type,
		sourceId: e.sourceId,
		targetId: e.targetId,
		weight: e.weight,
		label: formatEdgeLabel(e.type),
	}));

	return ok({
		focusNode,
		nodes,
		edges,
		stats: {
			nodeCount: nodes.length,
			edgeCount: edges.length,
			maxDepth: depth,
		},
	});
}

/**
 * Input for document graph query
 */
export interface DocumentGraphInput {
	readonly documentId: string;
	readonly depth?: number;
	readonly includeChunks?: boolean;
	readonly includeHighlights?: boolean;
	readonly includeConcepts?: boolean;
}

/**
 * Get the knowledge graph around a document
 *
 * @param input - Document graph parameters
 * @param deps - External dependencies
 * @returns Subgraph centered on the document
 */
export async function getDocumentGraph(
	input: DocumentGraphInput,
	deps: Pick<QueryDeps, "graphStore">,
): Promise<Result<SubgraphResult, QueryError>> {
	const { graphStore } = deps;
	const {
		documentId,
		depth = 2,
		includeChunks = true,
		includeHighlights = true,
		includeConcepts = true,
	} = input;

	// Validate input
	if (!documentId || documentId.trim().length === 0) {
		return err(queryValidationError("Document ID cannot be empty", "documentId"));
	}

	// Build edge type filter based on options
	const edgeTypes: string[] = [];
	if (includeChunks) {
		edgeTypes.push("HAS_CHUNK");
	}
	if (includeHighlights) {
		edgeTypes.push("HAS_HIGHLIGHT");
	}
	if (includeConcepts) {
		edgeTypes.push("MENTIONS", "RELATED_TO");
	}

	// Query document subgraph
	const subgraphResult = await graphStore.getDocumentSubgraph(documentId, {
		depth,
		limit: 200,
		...(edgeTypes.length > 0 && {
			edgeTypes: edgeTypes as readonly import("@my-second-brain/domain").EdgeType[],
		}),
	});

	if (isErr(subgraphResult)) {
		return err(
			graphError(
				`Document graph query failed: ${subgraphResult.error.message}`,
				"getDocumentSubgraph",
				subgraphResult.error.cause,
			),
		);
	}

	const subgraph = subgraphResult.value;

	// Convert nodes to visualization format
	const nodes: SubgraphNode[] = subgraph.nodes.map((n) => ({
		id: n.id,
		type: n.type,
		label: getNodeName(n),
		properties: getNodeProperties(n),
	}));

	// Find focus node (the document)
	const focusNode = nodes.find((n) => n.id === documentId) ?? null;

	// Convert edges to visualization format
	const edges: SubgraphEdge[] = subgraph.edges.map((e) => ({
		id: e.id,
		type: e.type,
		sourceId: e.sourceId,
		targetId: e.targetId,
		weight: e.weight,
		label: formatEdgeLabel(e.type),
	}));

	return ok({
		focusNode,
		nodes,
		edges,
		stats: {
			nodeCount: nodes.length,
			edgeCount: edges.length,
			maxDepth: depth,
		},
	});
}

/**
 * Map focus type string to GraphNodeType
 */
function mapFocusTypeToNodeType(
	focusType: string,
): import("../ports/graph-store.ts").GraphNodeType {
	switch (focusType) {
		case "concept":
			return "Concept";
		case "document":
			return "Document";
		case "chunk":
			return "Chunk";
		case "highlight":
			return "Highlight";
		default:
			return "Concept";
	}
}

/**
 * Format edge type as human-readable label
 */
function formatEdgeLabel(edgeType: string): string {
	// Convert SCREAMING_SNAKE_CASE to Title Case
	return edgeType
		.toLowerCase()
		.split("_")
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join(" ");
}

function locationFields(data?: Record<string, unknown>) {
	const pageNumber = data?.["pageNumber"];
	const startSec = data?.["startSec"] ?? data?.["timestampSec"];
	return {
		...(typeof pageNumber === "number" && { pageNumber }),
		...(typeof startSec === "number" && { startSec }),
	};
}
