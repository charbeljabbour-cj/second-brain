/**
 * BM25 Sparse Vector Generation
 *
 * Pure domain service for generating sparse vectors from text using BM25-style
 * term frequency scoring. Produces Qdrant-compatible sparse vector format
 * (indices + values) where indices are token hashes and values are BM25 scores.
 *
 * This enables hybrid search: dense vectors for semantic similarity +
 * sparse vectors for exact keyword matching, fused via WRRF.
 *
 * Pure functions, no IO, no side effects.
 */

// =============================================================================
// Types
// =============================================================================

/**
 * Sparse vector in Qdrant format: parallel arrays of indices and values.
 * Indices are unsigned 32-bit integers (token hashes).
 * Values are float scores (BM25 term weights).
 */
export interface SparseVector {
	readonly indices: readonly number[];
	readonly values: readonly number[];
}

/**
 * Token frequency map: token -> count in document
 */
export type TokenFrequencies = ReadonlyMap<string, number>;

/**
 * BM25 parameters for scoring
 */
export interface BM25Params {
	/** Term frequency saturation parameter (default: 1.2) */
	readonly k1: number;
	/** Length normalization parameter (default: 0.75) */
	readonly b: number;
	/** Average document length in tokens (estimated) */
	readonly avgDocLength: number;
}

// =============================================================================
// Constants
// =============================================================================

/**
 * Default BM25 parameters. k1=1.2 and b=0.75 are standard values
 * from the original BM25 paper (Robertson & Zaragoza).
 */
export const DEFAULT_BM25_PARAMS: BM25Params = {
	k1: 1.2,
	b: 0.75,
	avgDocLength: 256,
} as const;

/**
 * Common English stopwords to remove during tokenization.
 * Kept minimal to avoid filtering domain-specific terms that may be important.
 */
const STOPWORDS: ReadonlySet<string> = new Set([
	"a",
	"an",
	"the",
	"and",
	"or",
	"but",
	"in",
	"on",
	"at",
	"to",
	"for",
	"of",
	"with",
	"by",
	"from",
	"is",
	"it",
	"as",
	"be",
	"was",
	"are",
	"were",
	"been",
	"being",
	"have",
	"has",
	"had",
	"do",
	"does",
	"did",
	"will",
	"would",
	"could",
	"should",
	"may",
	"might",
	"shall",
	"can",
	"this",
	"that",
	"these",
	"those",
	"i",
	"you",
	"he",
	"she",
	"we",
	"they",
	"me",
	"him",
	"her",
	"us",
	"them",
	"my",
	"your",
	"his",
	"its",
	"our",
	"their",
	"what",
	"which",
	"who",
	"whom",
	"whose",
	"when",
	"where",
	"why",
	"how",
	"not",
	"no",
	"nor",
	"if",
	"then",
	"than",
	"too",
	"very",
	"just",
	"about",
	"above",
	"after",
	"again",
	"all",
	"also",
	"am",
	"any",
	"because",
	"before",
	"between",
	"both",
	"each",
	"few",
	"more",
	"most",
	"other",
	"own",
	"same",
	"so",
	"some",
	"such",
	"only",
	"into",
	"over",
	"out",
	"up",
	"down",
]);

/**
 * Minimum token length to include after tokenization.
 * Single-character tokens are usually noise.
 */
const MIN_TOKEN_LENGTH = 2;

/**
 * Maximum number of unique tokens to include in sparse vector.
 * Prevents excessively large sparse vectors from very long documents.
 */
const MAX_SPARSE_DIMENSIONS = 30_000;

// =============================================================================
// Tokenization
// =============================================================================

/**
 * Tokenize text into normalized tokens suitable for BM25 scoring.
 *
 * Steps:
 * 1. Lowercase
 * 2. Split on whitespace and punctuation
 * 3. Remove stopwords
 * 4. Filter short tokens (< MIN_TOKEN_LENGTH)
 *
 * @param text - Input text to tokenize
 * @returns Array of normalized tokens (may contain duplicates)
 */
export function tokenize(text: string): readonly string[] {
	if (text.length === 0) {
		return [];
	}

	// Lowercase and split on non-alphanumeric characters
	const rawTokens = text.toLowerCase().split(/[^a-z0-9]+/);

	const tokens: string[] = [];
	for (const token of rawTokens) {
		if (token.length >= MIN_TOKEN_LENGTH && !STOPWORDS.has(token)) {
			tokens.push(token);
		}
	}

	return tokens;
}

/**
 * Check if a token is a stopword.
 *
 * @param token - Token to check (should be lowercase)
 * @returns true if the token is a stopword
 */
export function isStopword(token: string): boolean {
	return STOPWORDS.has(token);
}

// =============================================================================
// Term Frequencies
// =============================================================================

/**
 * Compute term frequencies from a list of tokens.
 *
 * @param tokens - Array of tokens (may contain duplicates)
 * @returns Map of token -> frequency count
 */
export function computeTermFrequencies(tokens: readonly string[]): TokenFrequencies {
	const frequencies = new Map<string, number>();

	for (const token of tokens) {
		frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
	}

	return frequencies;
}

// =============================================================================
// Token Hashing
// =============================================================================

/**
 * Hash a token string to a 32-bit unsigned integer for use as a sparse vector index.
 * Uses MurmurHash3-like mixing for good distribution.
 *
 * @param token - Token to hash
 * @returns 32-bit unsigned integer hash
 */
export function hashToken(token: string): number {
	let hash = 0x811c9dc5; // FNV offset basis

	for (let i = 0; i < token.length; i++) {
		hash ^= token.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193); // FNV prime
	}

	// Ensure non-negative 32-bit integer
	return hash >>> 0;
}

// =============================================================================
// BM25 Scoring
// =============================================================================

/**
 * Compute BM25 score for a single term in a document.
 *
 * BM25(t, d) = tf(t, d) * (k1 + 1) / (tf(t, d) + k1 * (1 - b + b * |d| / avgdl))
 *
 * Note: IDF is omitted because we don't have corpus-level statistics at indexing
 * time. The sparse vector values represent term importance within the document.
 * At query time, Qdrant's sparse vector dot product effectively combines
 * document TF scores with query TF scores, providing a reasonable approximation.
 *
 * @param tf - Term frequency in the document
 * @param docLength - Document length in tokens
 * @param params - BM25 parameters
 * @returns BM25 score for the term
 */
export function bm25Score(
	tf: number,
	docLength: number,
	params: BM25Params = DEFAULT_BM25_PARAMS,
): number {
	const { k1, b, avgDocLength } = params;

	// Length normalization factor
	const norm = 1 - b + b * (docLength / avgDocLength);

	// BM25 term weight (without IDF)
	return (tf * (k1 + 1)) / (tf + k1 * norm);
}

// =============================================================================
// Sparse Vector Generation
// =============================================================================

/**
 * Generate a sparse vector from text using BM25 scoring.
 *
 * Pipeline:
 * 1. Tokenize text
 * 2. Compute term frequencies
 * 3. Score each term with BM25
 * 4. Hash terms to indices
 * 5. Handle hash collisions by summing scores
 * 6. Return parallel arrays of indices and values
 *
 * @param text - Input text to vectorize
 * @param params - Optional BM25 parameters (uses defaults if not provided)
 * @returns Sparse vector with indices (token hashes) and values (BM25 scores)
 */
export function generateSparseVector(
	text: string,
	params: BM25Params = DEFAULT_BM25_PARAMS,
): SparseVector {
	if (text.length === 0) {
		return { indices: [], values: [] };
	}

	const tokens = tokenize(text);
	if (tokens.length === 0) {
		return { indices: [], values: [] };
	}

	const tf = computeTermFrequencies(tokens);
	const docLength = tokens.length;

	// Compute BM25 score for each unique term and hash to index
	const indexScoreMap = new Map<number, number>();

	for (const [term, freq] of tf) {
		const score = bm25Score(freq, docLength, params);
		const index = hashToken(term);

		// Sum scores for hash collisions (rare with FNV-1a on typical vocab)
		indexScoreMap.set(index, (indexScoreMap.get(index) ?? 0) + score);
	}

	// Convert to sorted parallel arrays (sorted by index for consistency)
	const entries = [...indexScoreMap.entries()]
		.sort((a, b) => a[0] - b[0])
		.slice(0, MAX_SPARSE_DIMENSIONS);

	const indices: number[] = [];
	const values: number[] = [];

	for (const [index, value] of entries) {
		indices.push(index);
		values.push(value);
	}

	return { indices, values };
}

/**
 * Generate a sparse vector from pre-computed token frequencies.
 * Useful when you already have tokens and want to avoid re-tokenizing.
 *
 * @param tf - Pre-computed term frequencies
 * @param docLength - Document length in tokens
 * @param params - Optional BM25 parameters
 * @returns Sparse vector
 */
export function sparseVectorFromFrequencies(
	tf: TokenFrequencies,
	docLength: number,
	params: BM25Params = DEFAULT_BM25_PARAMS,
): SparseVector {
	if (tf.size === 0) {
		return { indices: [], values: [] };
	}

	const indexScoreMap = new Map<number, number>();

	for (const [term, freq] of tf) {
		const score = bm25Score(freq, docLength, params);
		const index = hashToken(term);
		indexScoreMap.set(index, (indexScoreMap.get(index) ?? 0) + score);
	}

	const entries = [...indexScoreMap.entries()]
		.sort((a, b) => a[0] - b[0])
		.slice(0, MAX_SPARSE_DIMENSIONS);

	const indices: number[] = [];
	const values: number[] = [];

	for (const [index, value] of entries) {
		indices.push(index);
		values.push(value);
	}

	return { indices, values };
}
