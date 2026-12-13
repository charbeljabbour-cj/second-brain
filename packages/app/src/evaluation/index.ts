/**
 * LLM Evaluation Harness
 *
 * A comprehensive evaluation framework for testing LLM outputs.
 * Measures acceptance rate, citation compliance, and verbatim accuracy.
 *
 * @module evaluation
 *
 * @example
 * ```typescript
 * import {
 *   createEvalRepository,
 *   runEvaluation,
 *   generateEvalSummary,
 * } from "@my-second-brain/app/evaluation";
 *
 * // Load test suite
 * const repo = createEvalRepository();
 * await repo.loadSuite("./tests/evaluation/suite.json");
 *
 * // Run evaluation
 * const result = await runEvaluation("default", { llmClient, repository: repo });
 *
 * // Print summary
 * if (result.ok) {
 *   console.log(generateEvalSummary(result.value));
 * }
 * ```
 */

// Schemas
export {
	// Test case schemas
	ExpectedHighlightSchema,
	ProposalTestCaseSchema,
	ExpectedCitationSchema,
	AnswerTestCaseSchema,
	SynthesisEvaluationCategorySchema,
	SynthesisTestCaseSchema,
	// Result schemas
	HighlightEvalResultSchema,
	ProposalEvalResultSchema,
	AnswerEvalResultSchema,
	SynthesisEvalResultSchema,
	// Aggregate schemas
	AggregateMetricsSchema,
	TestSuiteSchema,
	EvaluationRunSchema,
	// Types
	type ExpectedHighlight,
	type ProposalTestCase,
	type ExpectedCitation,
	type AnswerTestCase,
	type SynthesisEvaluationCategory,
	type SynthesisTestCase,
	type HighlightEvalResult,
	type ProposalEvalResult,
	type AnswerEvalResult,
	type SynthesisEvalResult,
	type AggregateMetrics,
	type TestSuite,
	type EvaluationRun,
} from "./schemas.ts";

// Repository
export {
	createEvalRepository,
	InMemoryEvalRepository,
	type IEvalRepository,
	type EvalRepoError,
} from "./repository.ts";

// Synthesis suite
export {
	createSynthesisEvaluationSuite,
	runSynthesisEvaluationSuite,
	type SynthesisEvaluationRunSummary,
	type SynthesisEvaluationSnapshot,
	type SynthesisEvaluationSuiteResult,
} from "./synthesis-suite.ts";

// Creator suite
export {
	evaluateContentDraftGeneration,
	evaluateContentIdeaGeneration,
	type CreatorDraftEvaluationResult,
	type CreatorIdeaEvaluationResult,
} from "./creator-suite.ts";

// Metrics
export {
	// Text utilities
	normalizeText,
	textSimilarity,
	levenshteinDistance,
	containsText,
	findBestMatch,
	// Highlight evaluation
	evaluateHighlight,
	calculateProposalMetrics,
	// Answer evaluation
	isKeyPointCovered,
	isCitationPresent,
	checkForbiddenContent,
	calculateAnswerMetrics,
	// Aggregate
	calculateAggregateMetrics,
	// Pass/fail
	didProposalPass,
	didAnswerPass,
	PASS_THRESHOLDS,
} from "./metrics.ts";

// Runner
export {
	runEvaluation,
	runEvaluationQuick,
	runProposalTest,
	runAnswerTest,
	quickProposalTest,
	quickAnswerTest,
	generateEvalSummary,
	type EvalRunnerError,
	type EvalRunOptions,
	type EvalProgress,
	type EvalRunnerDeps,
} from "./runner.ts";

// Sample test cases
export { createSampleTestSuite } from "./samples.ts";
