/**
 * LLM Evaluation Harness - Metrics Calculators
 *
 * Functions for calculating evaluation metrics:
 * - Text similarity (for matching highlights and key points)
 * - Precision, recall, F1 score
 * - Verbatim compliance
 * - Citation coverage
 * - Aggregate metrics
 */

import type { AnswerCitation, GeneratedCandidate } from "../ports/llm.ts";
import type {
	AggregateMetrics,
	AnswerEvalResult,
	AnswerTestCase,
	ExpectedHighlight,
	HighlightEvalResult,
	ProposalEvalResult,
	ProposalTestCase,
} from "./schemas.ts";

// =============================================================================
// Text Similarity Functions
// =============================================================================

/**
 * Normalize text for comparison (lowercase, collapse whitespace, trim)
 */
export function normalizeText(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Calculate Levenshtein distance between two strings
 */
export function levenshteinDistance(a: string, b: string): number {
	let previousRow = Array.from({ length: a.length + 1 }, (_, j) => j);

	for (let i = 1; i <= b.length; i++) {
		const currentRow = [i];
		for (let j = 1; j <= a.length; j++) {
			if (b.charAt(i - 1) === a.charAt(j - 1)) {
				currentRow.push(previousRow[j - 1] ?? 0);
			} else {
				currentRow.push(
					Math.min(
						(previousRow[j - 1] ?? 0) + 1, // substitution
						(currentRow[j - 1] ?? 0) + 1, // insertion
						(previousRow[j] ?? 0) + 1, // deletion
					),
				);
			}
		}

		previousRow = currentRow;
	}

	return previousRow[a.length] ?? 0;
}

/**
 * Calculate similarity score between two strings (0-1)
 * Uses normalized Levenshtein distance
 */
export function textSimilarity(a: string, b: string): number {
	const normA = normalizeText(a);
	const normB = normalizeText(b);

	if (normA === normB) return 1.0;
	if (normA.length === 0 || normB.length === 0) return 0.0;

	const distance = levenshteinDistance(normA, normB);
	const maxLength = Math.max(normA.length, normB.length);

	return 1 - distance / maxLength;
}

/**
 * Check if text A contains text B (case-insensitive)
 */
export function containsText(haystack: string, needle: string): boolean {
	return normalizeText(haystack).includes(normalizeText(needle));
}

/**
 * Find the best matching text from a list of candidates
 */
export function findBestMatch(
	target: string,
	candidates: readonly string[],
): { text: string; similarity: number; index: number } | null {
	const firstCandidate = candidates[0];
	if (firstCandidate === undefined) return null;

	let bestMatch = {
		text: firstCandidate,
		similarity: textSimilarity(target, firstCandidate),
		index: 0,
	};

	for (let i = 1; i < candidates.length; i++) {
		const candidate = candidates[i];
		if (candidate === undefined) {
			continue;
		}

		const similarity = textSimilarity(target, candidate);
		if (similarity > bestMatch.similarity) {
			bestMatch = { text: candidate, similarity, index: i };
		}
	}

	return bestMatch;
}

// =============================================================================
// Highlight Evaluation
// =============================================================================

/** Threshold for considering a highlight a "match" */
const EXACT_MATCH_THRESHOLD = 0.95;
const FUZZY_MATCH_THRESHOLD = 0.8;
const PARTIAL_MATCH_THRESHOLD = 0.6;

function collectExpectedHighlightTexts(expected: readonly ExpectedHighlight[]): {
	readonly allExpectedTexts: string[];
	readonly textToExpected: Map<string, ExpectedHighlight>;
} {
	const allExpectedTexts: string[] = [];
	const textToExpected = new Map<string, ExpectedHighlight>();

	for (const exp of expected) {
		allExpectedTexts.push(exp.text);
		textToExpected.set(exp.text, exp);
		if (exp.alternativeTexts) {
			for (const alt of exp.alternativeTexts) {
				allExpectedTexts.push(alt);
				textToExpected.set(alt, exp);
			}
		}
	}

	return { allExpectedTexts, textToExpected };
}

function getHighlightMatchType(similarity: number): "exact" | "fuzzy" | "partial" | "none" {
	if (similarity >= EXACT_MATCH_THRESHOLD) {
		return "exact";
	}
	if (similarity >= FUZZY_MATCH_THRESHOLD) {
		return "fuzzy";
	}
	if (similarity >= PARTIAL_MATCH_THRESHOLD) {
		return "partial";
	}
	return "none";
}

function getSetOverlapScore(
	expectedValues: readonly string[] | undefined,
	generatedValues: readonly string[],
): number | undefined {
	if (!expectedValues || expectedValues.length === 0) {
		return undefined;
	}

	const expectedSet = new Set(expectedValues.map((value) => value.toLowerCase()));
	const generatedSet = new Set(generatedValues.map((value) => value.toLowerCase()));
	const intersection = new Set([...expectedSet].filter((value) => generatedSet.has(value)));

	return intersection.size / expectedSet.size;
}

function countForbiddenViolations(
	highlightResults: readonly HighlightEvalResult[],
	forbiddenHighlights: readonly string[] | undefined,
): number {
	if (!forbiddenHighlights || forbiddenHighlights.length === 0) {
		return 0;
	}

	let forbiddenViolations = 0;
	for (const result of highlightResults) {
		for (const forbidden of forbiddenHighlights) {
			if (textSimilarity(result.generatedText, forbidden) >= FUZZY_MATCH_THRESHOLD) {
				forbiddenViolations++;
				break;
			}
		}
	}

	return forbiddenViolations / forbiddenHighlights.length;
}

function summarizeHighlightResults(highlightResults: readonly HighlightEvalResult[]): {
	readonly matchedExpectedTexts: Set<string>;
	readonly matchedCount: number;
	readonly verbatimCount: number;
	readonly avgTagMatchScore: number | undefined;
	readonly avgConceptMatchScore: number | undefined;
} {
	const matchedExpectedTexts = new Set<string>();
	let matchedCount = 0;
	let verbatimCount = 0;
	let totalTagScore = 0;
	let tagScoreCount = 0;
	let totalConceptScore = 0;
	let conceptScoreCount = 0;

	for (const result of highlightResults) {
		if (result.isVerbatim) {
			verbatimCount++;
		}
		if (result.matched) {
			matchedCount++;
			if (result.matchedExpected) {
				matchedExpectedTexts.add(result.matchedExpected.text);
			}
		}
		if (result.tagMatchScore !== undefined) {
			totalTagScore += result.tagMatchScore;
			tagScoreCount++;
		}
		if (result.conceptMatchScore !== undefined) {
			totalConceptScore += result.conceptMatchScore;
			conceptScoreCount++;
		}
	}

	return {
		matchedExpectedTexts,
		matchedCount,
		verbatimCount,
		avgTagMatchScore: tagScoreCount > 0 ? totalTagScore / tagScoreCount : undefined,
		avgConceptMatchScore: conceptScoreCount > 0 ? totalConceptScore / conceptScoreCount : undefined,
	};
}

/**
 * Evaluate a single generated highlight against expected highlights
 */
export function evaluateHighlight(
	generated: GeneratedCandidate,
	expected: readonly ExpectedHighlight[],
	sourceText: string,
): HighlightEvalResult {
	// Check if verbatim (exists in source)
	const isVerbatim = containsText(sourceText, generated.text);

	// Find best matching expected highlight
	const { allExpectedTexts, textToExpected } = collectExpectedHighlightTexts(expected);
	const bestMatch = findBestMatch(generated.text, allExpectedTexts);

	if (!bestMatch) {
		return {
			generatedText: generated.text,
			matched: false,
			matchedExpected: undefined,
			matchType: "none",
			similarity: 0,
			isVerbatim,
			tagMatchScore: undefined,
			conceptMatchScore: undefined,
		};
	}

	// Determine match type based on similarity
	const matchType = getHighlightMatchType(bestMatch.similarity);
	const matchedExpected = textToExpected.get(bestMatch.text);
	const matched = matchType !== "none";

	// Calculate tag match score
	const tagMatchScore =
		matched && matchedExpected
			? getSetOverlapScore(matchedExpected.expectedTags, generated.suggestedTags)
			: undefined;

	// Calculate concept match score
	const conceptMatchScore =
		matched && matchedExpected
			? getSetOverlapScore(matchedExpected.expectedConcepts, generated.suggestedConcepts)
			: undefined;

	return {
		generatedText: generated.text,
		matched,
		matchedExpected: matched ? matchedExpected : undefined,
		matchType,
		similarity: bestMatch.similarity,
		isVerbatim,
		tagMatchScore,
		conceptMatchScore,
	};
}

/**
 * Calculate proposal metrics from highlight results
 */
export function calculateProposalMetrics(
	testCase: ProposalTestCase,
	highlightResults: readonly HighlightEvalResult[],
): ProposalEvalResult["metrics"] {
	const requiredExpected = testCase.expectedHighlights.filter((h) => h.required);
	const totalExpected = requiredExpected.length;
	const summary = summarizeHighlightResults(highlightResults);

	// Calculate recall (% of required expected highlights found)
	const recall = totalExpected > 0 ? summary.matchedExpectedTexts.size / totalExpected : 1;

	// Calculate precision (% of generated that matched expected)
	const precision =
		highlightResults.length > 0 ? summary.matchedCount / highlightResults.length : 0;

	// F1 Score
	const f1Score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

	// Verbatim compliance
	const verbatimCompliance =
		highlightResults.length > 0 ? summary.verbatimCount / highlightResults.length : 1;

	// Forbidden violations (check if any forbidden highlights were generated)
	const forbiddenViolations = countForbiddenViolations(
		highlightResults,
		testCase.forbiddenHighlights,
	);

	return {
		recall,
		precision,
		f1Score,
		verbatimCompliance,
		forbiddenViolations,
		avgTagMatchScore: summary.avgTagMatchScore,
		avgConceptMatchScore: summary.avgConceptMatchScore,
	};
}

// =============================================================================
// Answer Evaluation
// =============================================================================

/**
 * Check if a key point is covered in the answer
 */
export function isKeyPointCovered(
	answer: string,
	keyPoint: string,
): { found: boolean; matchedSnippet?: string } {
	const normAnswer = normalizeText(answer);
	const normKeyPoint = normalizeText(keyPoint);

	// Exact containment
	if (normAnswer.includes(normKeyPoint)) {
		return { found: true, matchedSnippet: keyPoint };
	}

	// Check for high similarity substring
	const words = normKeyPoint.split(" ");
	const minWords = Math.max(2, Math.floor(words.length * 0.6));

	// Sliding window check for partial matches
	for (let windowSize = words.length; windowSize >= minWords; windowSize--) {
		for (let i = 0; i <= words.length - windowSize; i++) {
			const substring = words.slice(i, i + windowSize).join(" ");
			if (normAnswer.includes(substring)) {
				return { found: true, matchedSnippet: substring };
			}
		}
	}

	// Fuzzy match check using similarity
	// Split answer into sentences and check each
	const sentences = answer.split(/[.!?]+/).filter((s) => s.trim().length > 0);
	for (const sentence of sentences) {
		if (textSimilarity(sentence, keyPoint) >= FUZZY_MATCH_THRESHOLD) {
			return { found: true, matchedSnippet: sentence.trim() };
		}
	}

	return { found: false };
}

/**
 * Check if a citation is present in the answer citations
 */
export function isCitationPresent(
	expectedCitation: { text: string; sourceId: string },
	generatedCitations: readonly AnswerCitation[],
): { found: boolean; generatedCitation?: string } {
	for (const gen of generatedCitations) {
		// Check source match
		if (gen.source !== expectedCitation.sourceId) continue;

		// Check text similarity
		const expected = normalizeText(expectedCitation.text);
		if (
			expected &&
			(normalizeText(gen.text).includes(expected) ||
				textSimilarity(gen.text, expectedCitation.text) >= PARTIAL_MATCH_THRESHOLD)
		) {
			return { found: true, generatedCitation: gen.text };
		}
	}

	return { found: false };
}

/**
 * Check for forbidden content in the answer
 */
export function checkForbiddenContent(
	answer: string,
	forbiddenPhrases: readonly string[],
): { hasForbidden: boolean; matches: string[] } {
	const matches: string[] = [];
	const normAnswer = normalizeText(answer);

	for (const forbidden of forbiddenPhrases) {
		const normForbidden = normalizeText(forbidden);
		if (normAnswer.includes(normForbidden)) {
			matches.push(forbidden);
		}
	}

	return { hasForbidden: matches.length > 0, matches };
}

/**
 * Calculate answer metrics from evaluation results
 */
export function calculateAnswerMetrics(
	testCase: AnswerTestCase,
	generatedAnswer: string,
	generatedCitations: readonly AnswerCitation[],
	confidence: number,
	followUpQuestions: readonly string[],
): AnswerEvalResult["metrics"] {
	// Key point coverage
	const keyPointMatches = testCase.expectedKeyPoints.map((kp) => ({
		keyPoint: kp,
		...isKeyPointCovered(generatedAnswer, kp),
	}));
	const keyPointCoverage = keyPointMatches.filter((m) => m.found).length / keyPointMatches.length;

	// Citation coverage
	let citationCoverage = 1; // Default to 1 if no expected citations
	if (testCase.expectedCitations && testCase.expectedCitations.length > 0) {
		const requiredCitations = testCase.expectedCitations.filter((c) => c.required);
		const foundCitations = requiredCitations.filter(
			(c) => isCitationPresent(c, generatedCitations).found,
		);
		citationCoverage =
			requiredCitations.length > 0 ? foundCitations.length / requiredCitations.length : 1;
	}

	// Forbidden content check
	const forbiddenCheck = testCase.forbiddenContent
		? checkForbiddenContent(generatedAnswer, testCase.forbiddenContent)
		: { hasForbidden: false, matches: [] as string[] };

	// Golden answer similarity (if available)
	let goldenSimilarity: number | undefined;
	if (testCase.goldenAnswer) {
		goldenSimilarity = textSimilarity(generatedAnswer, testCase.goldenAnswer);
	}

	// Follow-up coverage
	let followUpCoverage: number | undefined;
	if (testCase.expectedFollowUps && testCase.expectedFollowUps.length > 0) {
		const matchedFollowUps = testCase.expectedFollowUps.filter((expected) =>
			followUpQuestions.some((gen) => textSimilarity(gen, expected) >= FUZZY_MATCH_THRESHOLD),
		);
		followUpCoverage = matchedFollowUps.length / testCase.expectedFollowUps.length;
	}

	return {
		keyPointCoverage,
		citationCoverage,
		citationCount: generatedCitations.length,
		hasForbiddenContent: forbiddenCheck.hasForbidden,
		forbiddenMatches: forbiddenCheck.matches.length > 0 ? forbiddenCheck.matches : undefined,
		goldenSimilarity,
		confidence,
		followUpCoverage,
	};
}

// =============================================================================
// Aggregate Metrics
// =============================================================================

/**
 * Calculate aggregate metrics from multiple evaluation results
 */
export function calculateAggregateMetrics(
	proposalResults: readonly ProposalEvalResult[],
	answerResults: readonly AnswerEvalResult[],
	model: string,
): AggregateMetrics {
	const totalTests = proposalResults.length + answerResults.length;
	const passed =
		proposalResults.filter((r) => r.passed).length + answerResults.filter((r) => r.passed).length;

	// Proposal metrics
	let proposalMetrics: AggregateMetrics["proposalMetrics"];
	if (proposalResults.length > 0) {
		const metrics = proposalResults.map((r) => r.metrics);
		proposalMetrics = {
			avgRecall: average(metrics.map((m) => m.recall)),
			avgPrecision: average(metrics.map((m) => m.precision)),
			avgF1: average(metrics.map((m) => m.f1Score)),
			avgVerbatimCompliance: average(metrics.map((m) => m.verbatimCompliance)),
			forbiddenViolationRate: average(metrics.map((m) => m.forbiddenViolations)),
		};
	}

	// Answer metrics
	let answerMetrics: AggregateMetrics["answerMetrics"];
	if (answerResults.length > 0) {
		const metrics = answerResults.map((r) => r.metrics);
		answerMetrics = {
			avgKeyPointCoverage: average(metrics.map((m) => m.keyPointCoverage)),
			avgCitationCoverage: average(metrics.map((m) => m.citationCoverage)),
			avgCitationCount: average(metrics.map((m) => m.citationCount)),
			hallucinationRate: metrics.filter((m) => m.hasForbiddenContent).length / metrics.length,
			avgConfidence: average(metrics.map((m) => m.confidence)),
		};
	}

	// Timing
	const allDurations = [
		...proposalResults.map((r) => r.durationMs),
		...answerResults.map((r) => r.durationMs),
	];
	const timing = {
		totalDurationMs: sum(allDurations),
		avgDurationMs: average(allDurations),
		minDurationMs: allDurations.length > 0 ? Math.min(...allDurations) : 0,
		maxDurationMs: allDurations.length > 0 ? Math.max(...allDurations) : 0,
	};

	// Usage
	const allUsage = [...proposalResults.map((r) => r.usage), ...answerResults.map((r) => r.usage)];
	const usage = {
		totalTokens: sum(allUsage.map((u) => u.totalTokens)),
		avgTokensPerTest: average(allUsage.map((u) => u.totalTokens)),
		estimatedCost: sum(allUsage.map((u) => u.cost ?? 0)) || undefined,
	};

	return {
		totalTests,
		passed,
		failed: totalTests - passed,
		passRate: totalTests > 0 ? passed / totalTests : 0,
		proposalMetrics,
		answerMetrics,
		timing,
		usage,
		model,
		timestamp: new Date(),
	};
}

// =============================================================================
// Pass/Fail Determination
// =============================================================================

/** Minimum thresholds for passing tests */
export const PASS_THRESHOLDS = {
	proposal: {
		minRecall: 0.6,
		minPrecision: 0.5,
		minVerbatimCompliance: 0.9,
		maxForbiddenViolations: 0.1,
	},
	answer: {
		minKeyPointCoverage: 0.7,
		minCitationCoverage: 0.5,
		noForbiddenContent: true,
	},
} as const;

/**
 * Determine if a proposal evaluation passed
 */
export function didProposalPass(
	metrics: ProposalEvalResult["metrics"],
	testCase: ProposalTestCase,
): { passed: boolean; reasons: string[] } {
	const reasons: string[] = [];

	if (metrics.recall < PASS_THRESHOLDS.proposal.minRecall) {
		reasons.push(
			`Recall (${(metrics.recall * 100).toFixed(1)}%) below threshold (${PASS_THRESHOLDS.proposal.minRecall * 100}%)`,
		);
	}

	if (metrics.precision < PASS_THRESHOLDS.proposal.minPrecision) {
		reasons.push(
			`Precision (${(metrics.precision * 100).toFixed(1)}%) below threshold (${PASS_THRESHOLDS.proposal.minPrecision * 100}%)`,
		);
	}

	if (metrics.verbatimCompliance < PASS_THRESHOLDS.proposal.minVerbatimCompliance) {
		reasons.push(
			`Verbatim compliance (${(metrics.verbatimCompliance * 100).toFixed(1)}%) below threshold (${PASS_THRESHOLDS.proposal.minVerbatimCompliance * 100}%)`,
		);
	}

	if (metrics.forbiddenViolations > PASS_THRESHOLDS.proposal.maxForbiddenViolations) {
		reasons.push(
			`Forbidden violations (${(metrics.forbiddenViolations * 100).toFixed(1)}%) exceed threshold (${PASS_THRESHOLDS.proposal.maxForbiddenViolations * 100}%)`,
		);
	}

	// Check highlight count bounds
	if (testCase.minHighlights !== undefined) {
		// This would need to be passed in - for now we skip this check
	}

	return { passed: reasons.length === 0, reasons };
}

/**
 * Determine if an answer evaluation passed
 */
export function didAnswerPass(
	metrics: AnswerEvalResult["metrics"],
	testCase: AnswerTestCase,
): { passed: boolean; reasons: string[] } {
	const reasons: string[] = [];

	if (metrics.keyPointCoverage < PASS_THRESHOLDS.answer.minKeyPointCoverage) {
		reasons.push(
			`Key point coverage (${(metrics.keyPointCoverage * 100).toFixed(1)}%) below threshold (${PASS_THRESHOLDS.answer.minKeyPointCoverage * 100}%)`,
		);
	}

	if (metrics.citationCoverage < PASS_THRESHOLDS.answer.minCitationCoverage) {
		reasons.push(
			`Citation coverage (${(metrics.citationCoverage * 100).toFixed(1)}%) below threshold (${PASS_THRESHOLDS.answer.minCitationCoverage * 100}%)`,
		);
	}

	if (PASS_THRESHOLDS.answer.noForbiddenContent && metrics.hasForbiddenContent) {
		reasons.push(`Contains forbidden content: ${metrics.forbiddenMatches?.join(", ")}`);
	}

	// Check minimum citations
	if (testCase.minCitations !== undefined && metrics.citationCount < testCase.minCitations) {
		reasons.push(
			`Citation count (${metrics.citationCount}) below minimum (${testCase.minCitations})`,
		);
	}

	return { passed: reasons.length === 0, reasons };
}

// =============================================================================
// Utility Functions
// =============================================================================

function sum(values: readonly number[]): number {
	return values.reduce((a, b) => a + b, 0);
}

function average(values: readonly number[]): number {
	if (values.length === 0) return 0;
	return sum(values) / values.length;
}
