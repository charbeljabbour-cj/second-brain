/**
 * Domain Services
 *
 * Pure functions for domain operations.
 * These services have no external dependencies or side effects.
 */

// Chunking service
export {
	DEFAULT_CHUNK_SIZE,
	DEFAULT_CHUNK_OVERLAP,
	MAX_CHUNK_SIZE,
	MIN_CHUNK_SIZE,
	type ChunkOptions,
	type ChunkResult,
	type TokenCounter,
	chunkDocument,
	estimateChunkCount,
	estimateTokenCount,
	getChunksInRange,
	findChunkAtPosition,
} from "./chunk.ts";

// Verbatim validation service
export {
	MIN_HIGHLIGHT_LENGTH,
	MAX_HIGHLIGHT_LENGTH,
	type VerbatimValidationResult,
	type CandidateValidationResult,
	computeTextHash,
	verifyHash,
	normalizeForComparison,
	normalizeForFuzzyMatch,
	validateVerbatim,
	validatePositionAndHash,
	validateCandidate,
	validateAllCandidates,
	areAllCandidatesValid,
	getValidCandidates,
	getInvalidCandidates,
} from "./verbatim.ts";

// WRRF fusion service
export {
	DEFAULT_K,
	WEIGHT_PRESETS,
	MODALITY_TO_VECTOR,
	type NamedVectorType,
	type ModalityResultItem,
	type ModalityResults,
	type ModalityWeights,
	type FusedResult,
	type ModalityContribution,
	type QueryType,
	wrrf,
	getActiveVectors,
	getWeightPreset,
} from "./wrrf.ts";

// Concept canonicalization service
export {
	AUTO_MERGE_THRESHOLD,
	DEFINITELY_DIFFERENT_THRESHOLD,
	MAX_ALIASES,
	type SimilarityWeights,
	DEFAULT_SIMILARITY_WEIGHTS,
	computeStringSimilarity,
	computeCosineSimilarity,
	computeAliasOverlap,
	computeConceptSimilarity,
	findMatchCandidates,
	getMergeDecision,
	mergeConcepts,
	processCanonalization,
	validateConcept,
} from "./concepts.ts";

// Chunk enrichment types (HyDE, summaries, keywords)
export {
	ChunkEnrichmentSchema,
	ChunkEnrichmentBatchSchema,
	type ChunkEnrichment,
	type ChunkEnrichmentBatchEntry,
	type ChunkEnrichmentInput,
	parseChunkEnrichment,
	safeParseChunkEnrichment,
} from "./chunk-enrichment.ts";

// Query plan types (query decomposition and planning)
export {
	MAX_SUB_QUERIES,
	MIN_SUB_QUERY_WEIGHT,
	QueryComplexity,
	SubQuerySchema,
	FilterHintsSchema,
	QueryPlanSchema,
	type SubQuery,
	type FilterHints,
	type QueryPlan,
	type ResolvedFilterHints,
	parseQueryPlan,
	safeParseQueryPlan,
	createPassthroughPlan,
	resolveFilterHints,
} from "./query-plan.ts";

// BM25 sparse vector generation service
export {
	type SparseVector,
	type TokenFrequencies,
	type BM25Params,
	DEFAULT_BM25_PARAMS,
	tokenize,
	isStopword,
	computeTermFrequencies,
	hashToken,
	bm25Score,
	generateSparseVector,
	sparseVectorFromFrequencies,
} from "./sparse-vectors.ts";

// Modality routing (Reader category + URL → Modality)
export {
	detectModalityFromReaderDoc,
	detectVideoPlatformFromUrl,
	detectDocumentFormatFromUrl,
} from "./modality-routing.ts";

// Embedded image extraction from HTML
export {
	type EmbeddedImage,
	extractImagesFromHtml,
} from "./image-extraction.ts";

// Cross-modal concept extraction and linking service
export {
	type ExtractedConcept,
	type ModalityConceptInput,
	gatherConceptSources,
	buildModalityExtractionPrompt,
	resolveSpeakerAttribution,
	type CrossModalLink,
	type DocumentConceptAssociation,
	findCrossModalLinks,
} from "./cross-modal.ts";
