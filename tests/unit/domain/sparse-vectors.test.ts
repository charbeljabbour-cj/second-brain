/**
 * Unit tests for the BM25 sparse vector generation service.
 */

import { describe, expect, test } from "bun:test";
import {
	type BM25Params,
	DEFAULT_BM25_PARAMS,
	type SparseVector,
	bm25Score,
	computeTermFrequencies,
	generateSparseVector,
	hashToken,
	isStopword,
	sparseVectorFromFrequencies,
	tokenize,
} from "@my-second-brain/domain/services/sparse-vectors";

// =============================================================================
// Tokenization Tests
// =============================================================================

describe("Tokenization", () => {
	test("returns empty array for empty string", () => {
		expect(tokenize("")).toEqual([]);
	});

	test("lowercases all tokens", () => {
		const tokens = tokenize("TypeScript JavaScript Rust");
		expect(tokens).toEqual(["typescript", "javascript", "rust"]);
	});

	test("splits on whitespace", () => {
		const tokens = tokenize("hello  world\ttab\nnewline");
		expect(tokens).toEqual(["hello", "world", "tab", "newline"]);
	});

	test("splits on punctuation", () => {
		const tokens = tokenize("hello, world! foo-bar (baz)");
		expect(tokens).toEqual(["hello", "world", "foo", "bar", "baz"]);
	});

	test("removes stopwords", () => {
		const tokens = tokenize("the quick brown fox is a fast animal");
		// "the", "is", "a" are stopwords
		expect(tokens).not.toContain("the");
		expect(tokens).not.toContain("is");
		expect(tokens).not.toContain("a");
		expect(tokens).toContain("quick");
		expect(tokens).toContain("brown");
		expect(tokens).toContain("fox");
		expect(tokens).toContain("fast");
		expect(tokens).toContain("animal");
	});

	test("filters tokens shorter than 2 characters", () => {
		const tokens = tokenize("I x am 42 ok");
		// "I" and "x" are < 2 chars; "am" is a stopword
		expect(tokens).not.toContain("x");
		expect(tokens).toContain("42");
		expect(tokens).toContain("ok");
	});

	test("handles numeric tokens", () => {
		const tokens = tokenize("version 3.14 release 2024");
		expect(tokens).toContain("version");
		expect(tokens).toContain("14");
		expect(tokens).toContain("release");
		expect(tokens).toContain("2024");
	});

	test("handles real-world content", () => {
		const tokens = tokenize(
			"Machine learning algorithms such as gradient descent are fundamental to neural networks.",
		);
		expect(tokens).toContain("machine");
		expect(tokens).toContain("learning");
		expect(tokens).toContain("algorithms");
		expect(tokens).toContain("gradient");
		expect(tokens).toContain("descent");
		expect(tokens).toContain("fundamental");
		expect(tokens).toContain("neural");
		expect(tokens).toContain("networks");
	});
});

// =============================================================================
// Stopword Tests
// =============================================================================

describe("isStopword", () => {
	test("identifies common stopwords", () => {
		expect(isStopword("the")).toBe(true);
		expect(isStopword("is")).toBe(true);
		expect(isStopword("and")).toBe(true);
		expect(isStopword("of")).toBe(true);
		expect(isStopword("to")).toBe(true);
	});

	test("non-stopwords return false", () => {
		expect(isStopword("machine")).toBe(false);
		expect(isStopword("learning")).toBe(false);
		expect(isStopword("typescript")).toBe(false);
	});

	test("is case-sensitive (expects lowercase input)", () => {
		expect(isStopword("The")).toBe(false);
		expect(isStopword("the")).toBe(true);
	});
});

// =============================================================================
// Term Frequency Tests
// =============================================================================

describe("computeTermFrequencies", () => {
	test("returns empty map for empty input", () => {
		const tf = computeTermFrequencies([]);
		expect(tf.size).toBe(0);
	});

	test("counts single occurrences", () => {
		const tf = computeTermFrequencies(["hello", "world"]);
		expect(tf.get("hello")).toBe(1);
		expect(tf.get("world")).toBe(1);
	});

	test("counts multiple occurrences", () => {
		const tf = computeTermFrequencies(["foo", "bar", "foo", "foo", "bar"]);
		expect(tf.get("foo")).toBe(3);
		expect(tf.get("bar")).toBe(2);
	});

	test("handles large input", () => {
		const tokens = Array.from({ length: 10000 }, (_, i) => `token${i % 100}`);
		const tf = computeTermFrequencies(tokens);
		expect(tf.size).toBe(100);
		expect(tf.get("token0")).toBe(100);
	});
});

// =============================================================================
// Token Hashing Tests
// =============================================================================

describe("hashToken", () => {
	test("returns a non-negative integer", () => {
		const hash = hashToken("hello");
		expect(hash).toBeGreaterThanOrEqual(0);
		expect(Number.isInteger(hash)).toBe(true);
	});

	test("returns consistent hashes for the same input", () => {
		const hash1 = hashToken("typescript");
		const hash2 = hashToken("typescript");
		expect(hash1).toBe(hash2);
	});

	test("returns different hashes for different inputs", () => {
		const hash1 = hashToken("hello");
		const hash2 = hashToken("world");
		expect(hash1).not.toBe(hash2);
	});

	test("returns 32-bit unsigned integers", () => {
		const hash = hashToken("test");
		expect(hash).toBeLessThanOrEqual(0xffffffff);
		expect(hash).toBeGreaterThanOrEqual(0);
	});

	test("handles empty string", () => {
		const hash = hashToken("");
		expect(hash).toBeGreaterThanOrEqual(0);
		expect(Number.isInteger(hash)).toBe(true);
	});

	test("distributes hashes across the space", () => {
		// Hash 100 common words, ensure reasonable distribution
		const words = [
			"apple",
			"banana",
			"cherry",
			"date",
			"elderberry",
			"fig",
			"grape",
			"honeydew",
			"iris",
			"jackfruit",
			"kiwi",
			"lemon",
			"mango",
			"nectarine",
			"orange",
			"papaya",
			"quince",
			"raspberry",
			"strawberry",
			"tangerine",
		];
		const hashes = words.map(hashToken);
		const uniqueHashes = new Set(hashes);
		// All should be unique
		expect(uniqueHashes.size).toBe(words.length);
	});
});

// =============================================================================
// BM25 Scoring Tests
// =============================================================================

describe("bm25Score", () => {
	test("returns positive score for tf > 0", () => {
		const score = bm25Score(1, 100);
		expect(score).toBeGreaterThan(0);
	});

	test("returns 0 for tf = 0", () => {
		const score = bm25Score(0, 100);
		expect(score).toBe(0);
	});

	test("higher tf gives higher score (diminishing returns)", () => {
		const score1 = bm25Score(1, 100);
		const score2 = bm25Score(2, 100);
		const score3 = bm25Score(5, 100);
		expect(score2).toBeGreaterThan(score1);
		expect(score3).toBeGreaterThan(score2);
		// Diminishing returns: marginal increase should decrease
		expect(score2 - score1).toBeGreaterThan(score3 - score2);
	});

	test("score saturates as tf increases", () => {
		const scoreLow = bm25Score(1, 100);
		const scoreHigh = bm25Score(1000, 100);
		// Both should be positive, high tf should be higher but not unbounded
		expect(scoreHigh).toBeGreaterThan(scoreLow);
		// BM25 saturates around k1 + 1 = 2.2 (with default k1=1.2)
		expect(scoreHigh).toBeLessThan(DEFAULT_BM25_PARAMS.k1 + 1 + 0.01);
	});

	test("longer documents get lower scores (length normalization)", () => {
		const scoreShort = bm25Score(2, 50);
		const scoreLong = bm25Score(2, 500);
		expect(scoreShort).toBeGreaterThan(scoreLong);
	});

	test("works with custom parameters", () => {
		const params: BM25Params = { k1: 2.0, b: 0.5, avgDocLength: 100 };
		const score = bm25Score(3, 200, params);
		expect(score).toBeGreaterThan(0);
	});

	test("b=0 disables length normalization", () => {
		const params: BM25Params = { k1: 1.2, b: 0, avgDocLength: 256 };
		const scoreShort = bm25Score(2, 50, params);
		const scoreLong = bm25Score(2, 500, params);
		// Without length normalization, same tf gives same score regardless of doc length
		expect(scoreShort).toBeCloseTo(scoreLong, 10);
	});
});

// =============================================================================
// Sparse Vector Generation Tests
// =============================================================================

describe("generateSparseVector", () => {
	test("returns empty vectors for empty text", () => {
		const sv = generateSparseVector("");
		expect(sv.indices).toEqual([]);
		expect(sv.values).toEqual([]);
	});

	test("returns empty vectors for text with only stopwords", () => {
		const sv = generateSparseVector("the is a");
		expect(sv.indices).toEqual([]);
		expect(sv.values).toEqual([]);
	});

	test("generates sparse vector with correct structure", () => {
		const sv = generateSparseVector("TypeScript is a strongly typed programming language");
		expect(sv.indices.length).toBeGreaterThan(0);
		expect(sv.values.length).toBe(sv.indices.length);
	});

	test("all indices are non-negative integers", () => {
		const sv = generateSparseVector("machine learning deep neural networks");
		for (const idx of sv.indices) {
			expect(idx).toBeGreaterThanOrEqual(0);
			expect(Number.isInteger(idx)).toBe(true);
		}
	});

	test("all values are positive", () => {
		const sv = generateSparseVector("machine learning deep neural networks");
		for (const val of sv.values) {
			expect(val).toBeGreaterThan(0);
		}
	});

	test("indices are sorted in ascending order", () => {
		const sv = generateSparseVector("the quick brown fox jumps over the lazy dog");
		for (let i = 1; i < sv.indices.length; i++) {
			const current = sv.indices[i];
			const previous = sv.indices[i - 1];
			expect(current).toBeDefined();
			expect(previous).toBeDefined();
			expect(current).toBeGreaterThan(previous as number);
		}
	});

	test("repeated terms produce higher values", () => {
		// A document where "typescript" appears many times should have higher score for it
		const svOnce = generateSparseVector("typescript programming");
		const svMany = generateSparseVector("typescript typescript typescript typescript programming");

		// Find the typescript hash
		const tsHash = hashToken("typescript");
		const idxOnce = svOnce.indices.indexOf(tsHash);
		const idxMany = svMany.indices.indexOf(tsHash);

		expect(idxOnce).not.toBe(-1);
		expect(idxMany).not.toBe(-1);
		const manyValue = svMany.values[idxMany];
		const onceValue = svOnce.values[idxOnce];
		expect(manyValue).toBeDefined();
		expect(onceValue).toBeDefined();
		expect(manyValue).toBeGreaterThan(onceValue as number);
	});

	test("produces consistent output for same input", () => {
		const text = "deterministic sparse vector generation";
		const sv1 = generateSparseVector(text);
		const sv2 = generateSparseVector(text);
		expect(sv1.indices).toEqual(sv2.indices);
		expect(sv1.values).toEqual(sv2.values);
	});

	test("works with custom BM25 parameters", () => {
		const params: BM25Params = { k1: 2.0, b: 0.5, avgDocLength: 100 };
		const sv = generateSparseVector("custom parameters test", params);
		expect(sv.indices.length).toBeGreaterThan(0);
	});

	test("number of dimensions equals number of unique non-stopword tokens", () => {
		const text = "apple banana cherry apple banana";
		const sv = generateSparseVector(text);
		// 3 unique tokens: apple, banana, cherry
		expect(sv.indices.length).toBe(3);
	});

	test("handles very long text efficiently", () => {
		// 10K words
		const words = Array.from({ length: 10000 }, (_, i) => `word${i % 500}`);
		const text = words.join(" ");
		const start = Date.now();
		const sv = generateSparseVector(text);
		const elapsed = Date.now() - start;

		expect(sv.indices.length).toBeGreaterThan(0);
		expect(sv.indices.length).toBeLessThanOrEqual(500);
		// Should be fast - under 100ms for 10K words
		expect(elapsed).toBeLessThan(100);
	});
});

// =============================================================================
// sparseVectorFromFrequencies Tests
// =============================================================================

describe("sparseVectorFromFrequencies", () => {
	test("returns empty vectors for empty frequencies", () => {
		const sv = sparseVectorFromFrequencies(new Map(), 0);
		expect(sv.indices).toEqual([]);
		expect(sv.values).toEqual([]);
	});

	test("produces same output as generateSparseVector for same content", () => {
		const text = "apple banana cherry apple";
		const tokens = tokenize(text);
		const tf = computeTermFrequencies(tokens);

		const sv1 = generateSparseVector(text);
		const sv2 = sparseVectorFromFrequencies(tf, tokens.length);

		expect(sv1.indices).toEqual(sv2.indices);
		expect(sv1.values).toEqual(sv2.values);
	});
});

// =============================================================================
// End-to-End Scenario Tests
// =============================================================================

describe("End-to-end scenarios", () => {
	test("query and document sparse vectors have overlapping indices for matching terms", () => {
		const docText = "TypeScript is great for building scalable web applications";
		const queryText = "TypeScript applications";

		const docSV = generateSparseVector(docText);
		const querySV = generateSparseVector(queryText);

		// Both should contain "typescript" and "applications" hashes
		const tsHash = hashToken("typescript");
		const appHash = hashToken("applications");

		expect(docSV.indices).toContain(tsHash);
		expect(querySV.indices).toContain(tsHash);
		expect(docSV.indices).toContain(appHash);
		expect(querySV.indices).toContain(appHash);
	});

	test("dot product of matching sparse vectors is positive", () => {
		const docSV = generateSparseVector("machine learning neural networks deep learning");
		const querySV = generateSparseVector("deep learning networks");

		// Compute dot product (simulating what Qdrant does)
		let dotProduct = 0;
		const queryMap = new Map<number, number>();
		for (let i = 0; i < querySV.indices.length; i++) {
			const index = querySV.indices[i];
			const value = querySV.values[i];
			if (index !== undefined && value !== undefined) {
				queryMap.set(index, value);
			}
		}
		for (let i = 0; i < docSV.indices.length; i++) {
			const index = docSV.indices[i];
			const value = docSV.values[i];
			if (index === undefined || value === undefined) {
				continue;
			}
			const queryVal = queryMap.get(index);
			if (queryVal !== undefined) {
				dotProduct += value * queryVal;
			}
		}

		expect(dotProduct).toBeGreaterThan(0);
	});

	test("unrelated documents have zero dot product", () => {
		const docSV = generateSparseVector("quantum physics entanglement superposition");
		const querySV = generateSparseVector("cooking recipe pasta sauce");

		let dotProduct = 0;
		const queryMap = new Map<number, number>();
		for (let i = 0; i < querySV.indices.length; i++) {
			const index = querySV.indices[i];
			const value = querySV.values[i];
			if (index !== undefined && value !== undefined) {
				queryMap.set(index, value);
			}
		}
		for (let i = 0; i < docSV.indices.length; i++) {
			const index = docSV.indices[i];
			const value = docSV.values[i];
			if (index === undefined || value === undefined) {
				continue;
			}
			const queryVal = queryMap.get(index);
			if (queryVal !== undefined) {
				dotProduct += value * queryVal;
			}
		}

		expect(dotProduct).toBe(0);
	});

	test("more relevant documents score higher via dot product", () => {
		const queryText = "machine learning optimization";
		const querySV = generateSparseVector(queryText);

		const relevantDoc = generateSparseVector(
			"machine learning optimization techniques gradient descent algorithms",
		);
		const partialDoc = generateSparseVector(
			"machine learning fundamentals introduction classification",
		);
		const irrelevantDoc = generateSparseVector(
			"tropical fish aquarium maintenance water temperature",
		);

		const computeDotProduct = (docSV: SparseVector, qSV: SparseVector): number => {
			let dp = 0;
			const qMap = new Map<number, number>();
			for (let i = 0; i < qSV.indices.length; i++) {
				const index = qSV.indices[i];
				const value = qSV.values[i];
				if (index !== undefined && value !== undefined) {
					qMap.set(index, value);
				}
			}
			for (let i = 0; i < docSV.indices.length; i++) {
				const index = docSV.indices[i];
				const value = docSV.values[i];
				if (index === undefined || value === undefined) {
					continue;
				}
				const qVal = qMap.get(index);
				if (qVal !== undefined) {
					dp += value * qVal;
				}
			}
			return dp;
		};

		const relevantScore = computeDotProduct(relevantDoc, querySV);
		const partialScore = computeDotProduct(partialDoc, querySV);
		const irrelevantScore = computeDotProduct(irrelevantDoc, querySV);

		expect(relevantScore).toBeGreaterThan(partialScore);
		expect(partialScore).toBeGreaterThan(irrelevantScore);
		expect(irrelevantScore).toBe(0);
	});
});
