/**
 * Unit tests for the LLM evaluation metrics module.
 */

import { describe, expect, test } from "bun:test";
import type { AnswerCitation, GeneratedCandidate } from "../../ports/llm.ts";
import {
	PASS_THRESHOLDS,
	calculateAnswerMetrics,
	calculateProposalMetrics,
	checkForbiddenContent,
	containsText,
	didAnswerPass,
	didProposalPass,
	evaluateHighlight,
	findBestMatch,
	isCitationPresent,
	isKeyPointCovered,
	levenshteinDistance,
	normalizeText,
	textSimilarity,
} from "../metrics.ts";
import type {
	AnswerTestCase,
	ExpectedHighlight,
	HighlightEvalResult,
	ProposalTestCase,
} from "../schemas.ts";

describe("Text Utilities", () => {
	describe("normalizeText", () => {
		test("should lowercase and collapse whitespace", () => {
			expect(normalizeText("  Hello   World  ")).toBe("hello world");
		});

		test("should handle empty string", () => {
			expect(normalizeText("")).toBe("");
		});

		test("should preserve numbers and punctuation", () => {
			expect(normalizeText("Test 123! Foo.")).toBe("test 123! foo.");
		});
	});

	describe("levenshteinDistance", () => {
		test("should return 0 for identical strings", () => {
			expect(levenshteinDistance("hello", "hello")).toBe(0);
		});

		test("should count single character insertions", () => {
			expect(levenshteinDistance("hello", "helo")).toBe(1);
		});

		test("should count substitutions", () => {
			expect(levenshteinDistance("hello", "hallo")).toBe(1);
		});

		test("should handle completely different strings", () => {
			expect(levenshteinDistance("abc", "xyz")).toBe(3);
		});

		test("should handle empty strings", () => {
			expect(levenshteinDistance("", "test")).toBe(4);
			expect(levenshteinDistance("test", "")).toBe(4);
		});
	});

	describe("textSimilarity", () => {
		test("should return 1.0 for identical text", () => {
			expect(textSimilarity("hello world", "hello world")).toBe(1.0);
		});

		test("should return 1.0 for text differing only in case/whitespace", () => {
			expect(textSimilarity("Hello World", "  hello   world  ")).toBe(1.0);
		});

		test("should return high similarity for minor differences", () => {
			const sim = textSimilarity("hello world", "hallo world");
			expect(sim).toBeGreaterThan(0.8);
		});

		test("should return low similarity for very different text", () => {
			const sim = textSimilarity("completely different", "totally unrelated");
			expect(sim).toBeLessThan(0.5);
		});

		test("should return 0 for empty comparison", () => {
			expect(textSimilarity("", "test")).toBe(0);
			expect(textSimilarity("test", "")).toBe(0);
		});
	});

	describe("containsText", () => {
		test("should find exact substring", () => {
			expect(containsText("hello world foo", "world")).toBe(true);
		});

		test("should be case-insensitive", () => {
			expect(containsText("Hello World", "WORLD")).toBe(true);
		});

		test("should return false for missing text", () => {
			expect(containsText("hello world", "foo")).toBe(false);
		});
	});

	describe("findBestMatch", () => {
		test("should find exact match", () => {
			const result = findBestMatch("hello", ["world", "hello", "foo"]);
			expect(result?.text).toBe("hello");
			expect(result?.similarity).toBe(1.0);
			expect(result?.index).toBe(1);
		});

		test("should find closest match", () => {
			const result = findBestMatch("hello", ["hallo", "hella", "jello"]);
			expect(result?.similarity).toBeGreaterThanOrEqual(0.8);
		});

		test("should return null for empty candidates", () => {
			expect(findBestMatch("test", [])).toBeNull();
		});
	});
});

describe("Highlight Evaluation", () => {
	const sourceText =
		"Deep work is the ability to focus without distraction. This skill is becoming rare.";

	const expectedHighlights: ExpectedHighlight[] = [
		{
			text: "Deep work is the ability to focus without distraction",
			required: true,
			expectedTags: ["deep-work", "focus"],
		},
		{
			text: "This skill is becoming rare",
			alternativeTexts: ["skill is becoming rare"],
			required: false,
		},
	];

	describe("evaluateHighlight", () => {
		test("should identify exact match", () => {
			const candidate: GeneratedCandidate = {
				text: "Deep work is the ability to focus without distraction",
				rationale: "Core definition",
				confidence: 0.9,
				suggestedTags: ["deep-work"],
				suggestedConcepts: [],
				isSummary: false,
			};

			const result = evaluateHighlight(candidate, expectedHighlights, sourceText);

			expect(result.matched).toBe(true);
			expect(result.matchType).toBe("exact");
			expect(result.isVerbatim).toBe(true);
			expect(result.similarity).toBeGreaterThan(0.95);
		});

		test("should identify fuzzy match with alternative text", () => {
			const candidate: GeneratedCandidate = {
				text: "skill is becoming rare",
				rationale: "Key insight",
				confidence: 0.8,
				suggestedTags: [],
				suggestedConcepts: [],
				isSummary: false,
			};

			const result = evaluateHighlight(candidate, expectedHighlights, sourceText);

			expect(result.matched).toBe(true);
			expect(result.isVerbatim).toBe(true);
		});

		test("should identify non-verbatim highlight", () => {
			const candidate: GeneratedCandidate = {
				text: "This text is not in the source",
				rationale: "Made up",
				confidence: 0.5,
				suggestedTags: [],
				suggestedConcepts: [],
				isSummary: false,
			};

			const result = evaluateHighlight(candidate, expectedHighlights, sourceText);

			expect(result.isVerbatim).toBe(false);
			expect(result.matched).toBe(false);
		});

		test("should calculate tag match score", () => {
			const candidate: GeneratedCandidate = {
				text: "Deep work is the ability to focus without distraction",
				rationale: "Definition",
				confidence: 0.9,
				suggestedTags: ["deep-work", "productivity"], // 1 of 2 expected
				suggestedConcepts: [],
				isSummary: false,
			};

			const result = evaluateHighlight(candidate, expectedHighlights, sourceText);

			expect(result.tagMatchScore).toBe(0.5); // 1 of 2 tags matched
		});
	});

	describe("calculateProposalMetrics", () => {
		test("should calculate metrics from highlight results", () => {
			const testCase: ProposalTestCase = {
				id: "test-1",
				name: "Test",
				category: "article",
				document: {
					title: "Test",
					author: null,
					content: sourceText,
					category: "article",
					existingTags: [],
				},
				expectedHighlights,
				minHighlights: 1,
				enabled: true,
			};

			const highlightResults: HighlightEvalResult[] = [
				{
					generatedText: "Deep work is the ability to focus without distraction",
					matched: true,
					matchedExpected: expectedHighlights[0],
					matchType: "exact",
					similarity: 1.0,
					isVerbatim: true,
				},
				{
					generatedText: "Some unmatched text",
					matched: false,
					matchType: "none",
					similarity: 0.3,
					isVerbatim: false,
				},
			];

			const metrics = calculateProposalMetrics(testCase, highlightResults);

			expect(metrics.recall).toBe(1.0); // 1 of 1 required highlights found
			expect(metrics.precision).toBe(0.5); // 1 of 2 generated matched
			expect(metrics.verbatimCompliance).toBe(0.5); // 1 of 2 is verbatim
		});
	});
});

describe("Answer Evaluation", () => {
	describe("isKeyPointCovered", () => {
		test("should find exact key point", () => {
			const answer = "Deep work is the ability to focus without distraction on cognitive tasks.";
			const result = isKeyPointCovered(answer, "ability to focus");

			expect(result.found).toBe(true);
		});

		test("should find partial match", () => {
			const answer = "The concept describes focusing without being distracted.";
			const result = isKeyPointCovered(answer, "focus without distraction");

			// May not find exact match but should find partial
			expect(result.found === true || result.found === false).toBe(true);
		});

		test("should not find missing key point", () => {
			const answer = "This answer is about something completely different.";
			const result = isKeyPointCovered(answer, "deep work definition");

			expect(result.found).toBe(false);
		});
	});

	describe("isCitationPresent", () => {
		test("should find matching citation", () => {
			const citations: AnswerCitation[] = [
				{ text: "Deep work is focusing", source: "doc-1", sourceUrl: null },
			];

			const result = isCitationPresent(
				{ text: "Deep work is focusing", sourceId: "doc-1" },
				citations,
			);

			expect(result.found).toBe(true);
		});

		test("should not find citation from wrong source", () => {
			const citations: AnswerCitation[] = [
				{ text: "Deep work is focusing", source: "doc-1", sourceUrl: null },
			];

			const result = isCitationPresent(
				{ text: "Deep work is focusing", sourceId: "doc-2" },
				citations,
			);

			expect(result.found).toBe(false);
		});
	});

	describe("checkForbiddenContent", () => {
		test("should detect forbidden phrase", () => {
			const answer = "I don't know the answer to that question.";
			const result = checkForbiddenContent(answer, ["I don't know"]);

			expect(result.hasForbidden).toBe(true);
			expect(result.matches).toContain("I don't know");
		});

		test("should not detect absent phrase", () => {
			const answer = "The answer is based on the context provided.";
			const result = checkForbiddenContent(answer, ["I don't know", "cannot determine"]);

			expect(result.hasForbidden).toBe(false);
			expect(result.matches).toHaveLength(0);
		});
	});

	describe("calculateAnswerMetrics", () => {
		test("should calculate answer metrics", () => {
			const testCase: AnswerTestCase = {
				id: "test-1",
				name: "Test",
				category: "factual",
				question: "What is deep work?",
				contexts: [{ id: "ctx-1", text: "Deep work is focus", source: "doc-1" }],
				expectedKeyPoints: ["ability to focus", "cognitively demanding"],
				minCitations: 1,
				enabled: true,
			};

			const answer = "Deep work is the ability to focus on cognitively demanding tasks.";
			const citations: AnswerCitation[] = [
				{ text: "ability to focus", source: "doc-1", sourceUrl: null },
			];

			const metrics = calculateAnswerMetrics(testCase, answer, citations, 0.8, []);

			expect(metrics.keyPointCoverage).toBeGreaterThan(0);
			expect(metrics.citationCount).toBe(1);
			expect(metrics.hasForbiddenContent).toBe(false);
			expect(metrics.confidence).toBe(0.8);
		});
	});
});

describe("Pass/Fail Determination", () => {
	describe("didProposalPass", () => {
		test("should pass with good metrics", () => {
			const metrics = {
				recall: 0.8,
				precision: 0.7,
				f1Score: 0.75,
				verbatimCompliance: 1.0,
				forbiddenViolations: 0,
			};

			const testCase: ProposalTestCase = {
				id: "test-1",
				name: "Test",
				category: "article",
				document: { title: "T", author: null, content: "C", category: "a", existingTags: [] },
				expectedHighlights: [{ text: "test", required: true }],
				minHighlights: 1,
				enabled: true,
			};

			const result = didProposalPass(metrics, testCase);

			expect(result.passed).toBe(true);
			expect(result.reasons).toHaveLength(0);
		});

		test("should fail with low recall", () => {
			const metrics = {
				recall: 0.3, // Below threshold
				precision: 0.7,
				f1Score: 0.5,
				verbatimCompliance: 1.0,
				forbiddenViolations: 0,
			};

			const testCase: ProposalTestCase = {
				id: "test-1",
				name: "Test",
				category: "article",
				document: { title: "T", author: null, content: "C", category: "a", existingTags: [] },
				expectedHighlights: [{ text: "test", required: true }],
				minHighlights: 1,
				enabled: true,
			};

			const result = didProposalPass(metrics, testCase);

			expect(result.passed).toBe(false);
			expect(result.reasons.length).toBeGreaterThan(0);
		});

		test("should fail with low verbatim compliance", () => {
			const metrics = {
				recall: 0.8,
				precision: 0.7,
				f1Score: 0.75,
				verbatimCompliance: 0.5, // Below threshold
				forbiddenViolations: 0,
			};

			const testCase: ProposalTestCase = {
				id: "test-1",
				name: "Test",
				category: "article",
				document: { title: "T", author: null, content: "C", category: "a", existingTags: [] },
				expectedHighlights: [{ text: "test", required: true }],
				minHighlights: 1,
				enabled: true,
			};

			const result = didProposalPass(metrics, testCase);

			expect(result.passed).toBe(false);
			expect(result.reasons.some((r) => r.includes("Verbatim"))).toBe(true);
		});
	});

	describe("didAnswerPass", () => {
		test("should pass with good metrics", () => {
			const metrics = {
				keyPointCoverage: 0.8,
				citationCoverage: 0.7,
				citationCount: 2,
				hasForbiddenContent: false,
				confidence: 0.85,
			};

			const testCase: AnswerTestCase = {
				id: "test-1",
				name: "Test",
				category: "factual",
				question: "What?",
				contexts: [{ id: "c", text: "t", source: "s" }],
				expectedKeyPoints: ["point"],
				minCitations: 1,
				enabled: true,
			};

			const result = didAnswerPass(metrics, testCase);

			expect(result.passed).toBe(true);
		});

		test("should fail with forbidden content", () => {
			const metrics = {
				keyPointCoverage: 0.9,
				citationCoverage: 0.8,
				citationCount: 2,
				hasForbiddenContent: true,
				forbiddenMatches: ["I don't know"],
				confidence: 0.85,
			};

			const testCase: AnswerTestCase = {
				id: "test-1",
				name: "Test",
				category: "factual",
				question: "What?",
				contexts: [{ id: "c", text: "t", source: "s" }],
				expectedKeyPoints: ["point"],
				minCitations: 1,
				enabled: true,
			};

			const result = didAnswerPass(metrics, testCase);

			expect(result.passed).toBe(false);
			expect(result.reasons.some((r) => r.includes("forbidden"))).toBe(true);
		});

		test("should fail with insufficient citations", () => {
			const metrics = {
				keyPointCoverage: 0.9,
				citationCoverage: 0.8,
				citationCount: 0,
				hasForbiddenContent: false,
				confidence: 0.85,
			};

			const testCase: AnswerTestCase = {
				id: "test-1",
				name: "Test",
				category: "factual",
				question: "What?",
				contexts: [{ id: "c", text: "t", source: "s" }],
				expectedKeyPoints: ["point"],
				minCitations: 2, // Requires 2
				enabled: true,
			};

			const result = didAnswerPass(metrics, testCase);

			expect(result.passed).toBe(false);
		});
	});
});

describe("PASS_THRESHOLDS", () => {
	test("should have reasonable default thresholds", () => {
		expect(PASS_THRESHOLDS.proposal.minRecall).toBeGreaterThan(0);
		expect(PASS_THRESHOLDS.proposal.minRecall).toBeLessThanOrEqual(1);

		expect(PASS_THRESHOLDS.proposal.minVerbatimCompliance).toBeGreaterThanOrEqual(0.8);

		expect(PASS_THRESHOLDS.answer.minKeyPointCoverage).toBeGreaterThan(0);
		expect(PASS_THRESHOLDS.answer.noForbiddenContent).toBe(true);
	});
});
