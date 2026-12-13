/**
 * LLM Evaluation Harness - Runner
 *
 * Executes evaluation test cases against the LLM and collects results.
 * Supports running individual tests, test suites, or filtered subsets.
 */

import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import type {
	AnswerContext,
	AnswerGenerationInput,
	ILLMClient,
	ProposalGenerationInput,
} from "../ports/llm.ts";
import {
	calculateAggregateMetrics,
	calculateAnswerMetrics,
	calculateProposalMetrics,
	didAnswerPass,
	didProposalPass,
	evaluateHighlight,
	isCitationPresent,
	isKeyPointCovered,
} from "./metrics.ts";
import type { EvalRepoError, IEvalRepository } from "./repository.ts";
import type {
	AggregateMetrics,
	AnswerEvalResult,
	AnswerTestCase,
	EvaluationRun,
	HighlightEvalResult,
	ProposalEvalResult,
	ProposalTestCase,
} from "./schemas.ts";

// =============================================================================
// Types
// =============================================================================

export interface EvalRunnerError {
	readonly code: "LLM_ERROR" | "REPO_ERROR" | "TEST_NOT_FOUND" | "SUITE_NOT_FOUND" | "RUN_ERROR";
	readonly message: string;
	readonly cause?: unknown;
}

function llmError(message: string, cause?: unknown): EvalRunnerError {
	return { code: "LLM_ERROR", message, cause };
}

function repoError(message: string, cause?: EvalRepoError): EvalRunnerError {
	return { code: "REPO_ERROR", message, cause };
}

function suiteNotFoundError(id: string): EvalRunnerError {
	return { code: "SUITE_NOT_FOUND", message: `Test suite not found: ${id}` };
}

function runError(message: string, cause?: unknown): EvalRunnerError {
	return { code: "RUN_ERROR", message, cause };
}

/**
 * Options for running evaluations
 */
export interface EvalRunOptions {
	/** Model to use for evaluation */
	model?: string;
	/** Only run tests in these categories */
	categories?: readonly string[];
	/** Only run tests matching these IDs */
	testIds?: readonly string[];
	/** Skip disabled tests */
	skipDisabled?: boolean;
	/** Callback for progress updates */
	onProgress?: (progress: EvalProgress) => void;
	/** Abort signal for cancellation */
	signal?: AbortSignal;
}

/**
 * Progress update during evaluation
 */
export interface EvalProgress {
	readonly phase: "proposal" | "answer";
	readonly current: number;
	readonly total: number;
	readonly testId: string;
	readonly testName: string;
	readonly status: "running" | "completed" | "failed" | "skipped";
	readonly durationMs?: number;
	readonly passed?: boolean;
}

/**
 * Dependencies for the evaluation runner
 */
export interface EvalRunnerDeps {
	readonly llmClient: ILLMClient;
	readonly repository: IEvalRepository;
}

type EvalPhase = EvalProgress["phase"];
type EvalTestCase = ProposalTestCase | AnswerTestCase;

async function runEvaluationPhase<
	TTest extends EvalTestCase,
	TResult extends { durationMs: number; passed: boolean },
>(
	tests: readonly TTest[],
	phase: EvalPhase,
	runTest: (test: TTest) => Promise<Result<TResult, EvalRunnerError>>,
	pushResult: (result: TResult) => void,
	onProgress?: (progress: EvalProgress) => void,
	signal?: AbortSignal,
): Promise<"completed" | "cancelled"> {
	for (let i = 0; i < tests.length; i++) {
		if (signal?.aborted) {
			return "cancelled";
		}

		const test = tests[i];
		if (!test) {
			continue;
		}

		onProgress?.({
			phase,
			current: i + 1,
			total: tests.length,
			testId: test.id,
			testName: test.name,
			status: "running",
		});

		const result = await runTest(test);
		if (isErr(result)) {
			onProgress?.({
				phase,
				current: i + 1,
				total: tests.length,
				testId: test.id,
				testName: test.name,
				status: "failed",
			});
			throw new Error(`Evaluation failed for ${test.id}: ${result.error.message}`);
		}

		pushResult(result.value);
		onProgress?.({
			phase,
			current: i + 1,
			total: tests.length,
			testId: test.id,
			testName: test.name,
			status: "completed",
			durationMs: result.value.durationMs,
			passed: result.value.passed,
		});
	}

	return "completed";
}

function appendSummaryHeader(lines: string[], run: EvaluationRun): void {
	lines.push("=".repeat(60));
	lines.push("LLM Evaluation Report");
	lines.push(`Suite: ${run.suiteId} | Model: ${run.model}`);
	lines.push(`Status: ${run.status.toUpperCase()}`);
	lines.push(`Started: ${run.startedAt.toISOString()}`);
	if (run.completedAt) {
		lines.push(`Completed: ${run.completedAt.toISOString()}`);
	}
	lines.push("=".repeat(60));
	lines.push("");
}

function appendAggregateMetrics(lines: string[], run: EvaluationRun): void {
	if (!run.aggregateMetrics) {
		return;
	}

	const metrics = run.aggregateMetrics;
	lines.push("## Overall Results");
	lines.push(`Total Tests: ${metrics.totalTests}`);
	lines.push(`Passed: ${metrics.passed} | Failed: ${metrics.failed}`);
	lines.push(`Pass Rate: ${(metrics.passRate * 100).toFixed(1)}%`);
	lines.push("");

	if (metrics.proposalMetrics) {
		lines.push("## Proposal (Highlight Extraction) Metrics");
		lines.push(`  Recall: ${(metrics.proposalMetrics.avgRecall * 100).toFixed(1)}%`);
		lines.push(`  Precision: ${(metrics.proposalMetrics.avgPrecision * 100).toFixed(1)}%`);
		lines.push(`  F1 Score: ${(metrics.proposalMetrics.avgF1 * 100).toFixed(1)}%`);
		lines.push(
			`  Verbatim Compliance: ${(metrics.proposalMetrics.avgVerbatimCompliance * 100).toFixed(1)}%`,
		);
		lines.push(
			`  Forbidden Violation Rate: ${(metrics.proposalMetrics.forbiddenViolationRate * 100).toFixed(1)}%`,
		);
		lines.push("");
	}

	if (metrics.answerMetrics) {
		lines.push("## Answer (Q&A) Metrics");
		lines.push(
			`  Key Point Coverage: ${(metrics.answerMetrics.avgKeyPointCoverage * 100).toFixed(1)}%`,
		);
		lines.push(
			`  Citation Coverage: ${(metrics.answerMetrics.avgCitationCoverage * 100).toFixed(1)}%`,
		);
		lines.push(`  Avg Citations: ${metrics.answerMetrics.avgCitationCount.toFixed(1)}`);
		lines.push(
			`  Hallucination Rate: ${(metrics.answerMetrics.hallucinationRate * 100).toFixed(1)}%`,
		);
		lines.push(`  Avg Confidence: ${(metrics.answerMetrics.avgConfidence * 100).toFixed(1)}%`);
		lines.push("");
	}

	lines.push("## Performance");
	lines.push(`  Total Duration: ${(metrics.timing.totalDurationMs / 1000).toFixed(2)}s`);
	lines.push(`  Avg per Test: ${(metrics.timing.avgDurationMs / 1000).toFixed(2)}s`);
	lines.push(`  Total Tokens: ${metrics.usage.totalTokens.toLocaleString()}`);
	if (metrics.usage.estimatedCost) {
		lines.push(`  Estimated Cost: $${metrics.usage.estimatedCost.toFixed(4)}`);
	}
	lines.push("");
}

function appendFailedTestSection(lines: string[], run: EvaluationRun): void {
	const failedProposals = run.proposalResults.filter((result) => !result.passed);
	const failedAnswers = run.answerResults.filter((result) => !result.passed);

	if (failedProposals.length === 0 && failedAnswers.length === 0) {
		return;
	}

	lines.push("## Failed Tests");

	for (const result of failedProposals) {
		lines.push(`  [PROPOSAL] ${result.testCaseId}`);
		if (result.failureReasons) {
			for (const reason of result.failureReasons) {
				lines.push(`    - ${reason}`);
			}
		}
	}

	for (const result of failedAnswers) {
		lines.push(`  [ANSWER] ${result.testCaseId}`);
		if (result.failureReasons) {
			for (const reason of result.failureReasons) {
				lines.push(`    - ${reason}`);
			}
		}
	}

	lines.push("");
}

// =============================================================================
// Evaluation Runner
// =============================================================================

/**
 * Run a complete evaluation suite
 */
export async function runEvaluation(
	suiteId: string,
	deps: EvalRunnerDeps,
	options: EvalRunOptions = {},
): Promise<Result<EvaluationRun, EvalRunnerError>> {
	const { llmClient, repository } = deps;
	const { model = "gemini-3-flash-preview", skipDisabled = true, onProgress, signal } = options;

	// Load suite
	const suiteResult = repository.getSuite(suiteId);
	if (isErr(suiteResult)) {
		return err(repoError(`Failed to get suite: ${suiteResult.error.message}`, suiteResult.error));
	}

	const suite = suiteResult.value;
	if (!suite) {
		return err(suiteNotFoundError(suiteId));
	}

	// Create run
	const runResult = repository.createRun(suiteId, model);
	if (isErr(runResult)) {
		return err(repoError(`Failed to create run: ${runResult.error.message}`, runResult.error));
	}

	// The in-memory repository mutates its stored run on each append.
	// Keep the aggregate independent of whether a repository returns shared objects.
	const run = structuredClone(runResult.value);

	try {
		// Filter test cases
		const proposalTests = filterTests(suite.proposalTests, options, skipDisabled);
		const answerTests = filterTests(suite.answerTests, options, skipDisabled);
		const proposalPhaseStatus = await runEvaluationPhase(
			proposalTests,
			"proposal",
			(test) => runProposalTest(test, llmClient, model),
			(result) => {
				run.proposalResults.push(result);
				const saved = repository.addProposalResult(run.id, result);
				if (isErr(saved)) throw new Error(saved.error.message);
			},
			onProgress,
			signal,
		);
		if (proposalPhaseStatus === "cancelled") {
			run.status = "cancelled";
		}

		if (run.status !== "cancelled") {
			const answerPhaseStatus = await runEvaluationPhase(
				answerTests,
				"answer",
				(test) => runAnswerTest(test, llmClient, model),
				(result) => {
					run.answerResults.push(result);
					const saved = repository.addAnswerResult(run.id, result);
					if (isErr(saved)) throw new Error(saved.error.message);
				},
				onProgress,
				signal,
			);
			if (answerPhaseStatus === "cancelled") {
				run.status = "cancelled";
			}
		}

		// Calculate aggregate metrics
		if (run.status !== "cancelled") {
			run.aggregateMetrics = calculateAggregateMetrics(
				run.proposalResults,
				run.answerResults,
				model,
			);
			run.status = "completed";
		}

		run.completedAt = new Date();
		const updated = repository.updateRun(run);
		if (isErr(updated)) throw new Error(updated.error.message);

		return ok(run);
	} catch (e) {
		run.status = "failed";
		run.error = e instanceof Error ? e.message : String(e);
		run.completedAt = new Date();
		repository.updateRun(run);

		return err(runError(`Evaluation failed: ${run.error}`, e));
	}
}

/**
 * Run a single proposal test case
 */
export async function runProposalTest(
	testCase: ProposalTestCase,
	llmClient: ILLMClient,
	model: string,
): Promise<Result<ProposalEvalResult, EvalRunnerError>> {
	const startTime = Date.now();

	// Build input for LLM
	const input: ProposalGenerationInput = {
		documentId: `eval_${testCase.id}`,
		title: testCase.document.title,
		author: testCase.document.author,
		content: testCase.document.content,
		wordCount: testCase.document.wordCount ?? testCase.document.content.split(/\s+/).length,
		category: testCase.document.category,
		existingTags: testCase.document.existingTags,
	};

	// Generate proposals
	const llmResult = await llmClient.generateProposals(input, { model });

	if (isErr(llmResult)) {
		return err(llmError(`LLM failed: ${llmResult.error.message}`, llmResult.error));
	}

	const { candidates, model: usedModel, usage } = llmResult.value;
	const durationMs = Date.now() - startTime;

	// Evaluate each candidate
	const highlightResults: HighlightEvalResult[] = candidates.map((candidate) =>
		evaluateHighlight(candidate, testCase.expectedHighlights, testCase.document.content),
	);

	// Calculate metrics
	const metrics = calculateProposalMetrics(testCase, highlightResults);

	// Determine pass/fail
	const { passed, reasons } = didProposalPass(metrics, testCase);

	// Check highlight count bounds
	const failureReasons = [...reasons];
	if (testCase.minHighlights && candidates.length < testCase.minHighlights) {
		failureReasons.push(
			`Generated ${candidates.length} highlights, minimum required: ${testCase.minHighlights}`,
		);
	}
	if (testCase.maxHighlights && candidates.length > testCase.maxHighlights) {
		failureReasons.push(
			`Generated ${candidates.length} highlights, maximum allowed: ${testCase.maxHighlights}`,
		);
	}

	const validHighlights = highlightResults.filter((r) => r.isVerbatim).length;
	const invalidHighlights = highlightResults.length - validHighlights;

	return ok({
		testCaseId: testCase.id,
		timestamp: new Date(),
		model: usedModel,
		durationMs,
		usage: {
			promptTokens: usage.promptTokens,
			completionTokens: usage.completionTokens,
			totalTokens: usage.totalTokens,
			cost: usage.cost,
		},
		highlightResults,
		metrics,
		highlightsGenerated: candidates.length,
		validHighlights,
		invalidHighlights,
		passed: passed && failureReasons.length === reasons.length,
		failureReasons: failureReasons.length > 0 ? failureReasons : undefined,
		rawResponse: undefined, // Could store for debugging
	});
}

/**
 * Run a single answer test case
 */
export async function runAnswerTest(
	testCase: AnswerTestCase,
	llmClient: ILLMClient,
	model: string,
): Promise<Result<AnswerEvalResult, EvalRunnerError>> {
	const startTime = Date.now();

	// Build contexts for LLM
	const contexts: AnswerContext[] = testCase.contexts.map((ctx, index) => ({
		text: ctx.text,
		source: `S${index + 1}`,
		sourceUrl: ctx.sourceUrl ?? null,
		relevanceScore: 1.0, // All test contexts are relevant
	}));

	// Build input for LLM
	const input: AnswerGenerationInput = {
		question: testCase.question,
		contexts,
	};

	// Generate answer
	const llmResult = await llmClient.generateAnswer(input, { model });

	if (isErr(llmResult)) {
		return err(llmError(`LLM failed: ${llmResult.error.message}`, llmResult.error));
	}

	const {
		answer,
		citations: proposed,
		followUpQuestions,
		confidence,
		model: usedModel,
		usage,
	} = llmResult.value;
	const citations = proposed.flatMap((citation) => {
		const index = contexts.findIndex((context) => context.source === citation.source);
		const original = testCase.contexts[index];
		if (
			!original ||
			!citation.text.trim() ||
			!original.text.includes(citation.text.trim()) ||
			!answer.includes(`[${citation.source}]`)
		)
			return [];
		return [{ ...citation, source: original.source, sourceUrl: original.sourceUrl ?? null }];
	});
	const durationMs = Date.now() - startTime;

	// Calculate metrics
	const metrics = calculateAnswerMetrics(
		testCase,
		answer,
		citations,
		confidence,
		followUpQuestions,
	);

	// Evaluate key points
	const keyPointMatches = testCase.expectedKeyPoints.map((kp) => ({
		keyPoint: kp,
		...isKeyPointCovered(answer, kp),
	}));

	// Evaluate citations
	let citationResults: AnswerEvalResult["citationResults"];
	if (testCase.expectedCitations && testCase.expectedCitations.length > 0) {
		citationResults = testCase.expectedCitations.map((exp) => ({
			expectedText: exp.text,
			...isCitationPresent(exp, citations),
		}));
	}

	// Determine pass/fail
	const { passed, reasons } = didAnswerPass(metrics, testCase);

	return ok({
		testCaseId: testCase.id,
		timestamp: new Date(),
		model: usedModel,
		durationMs,
		usage: {
			promptTokens: usage.promptTokens,
			completionTokens: usage.completionTokens,
			totalTokens: usage.totalTokens,
			cost: usage.cost,
		},
		generatedAnswer: answer,
		metrics,
		keyPointMatches,
		citationResults,
		passed,
		failureReasons: reasons.length > 0 ? reasons : undefined,
		rawResponse: undefined,
	});
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Filter test cases based on options
 */
function filterTests<T extends { id: string; category: string; enabled: boolean }>(
	tests: readonly T[],
	options: EvalRunOptions,
	skipDisabled: boolean,
): T[] {
	let filtered = [...tests];

	// Filter by enabled
	if (skipDisabled) {
		filtered = filtered.filter((t) => t.enabled);
	}

	// Filter by categories
	if (options.categories && options.categories.length > 0) {
		const categories = new Set(options.categories);
		filtered = filtered.filter((t) => categories.has(t.category));
	}

	// Filter by IDs
	if (options.testIds && options.testIds.length > 0) {
		const ids = new Set(options.testIds);
		filtered = filtered.filter((t) => ids.has(t.id));
	}

	return filtered;
}

// =============================================================================
// Convenience Functions
// =============================================================================

/**
 * Run evaluation and return only aggregate metrics
 */
export async function runEvaluationQuick(
	suiteId: string,
	deps: EvalRunnerDeps,
	options: EvalRunOptions = {},
): Promise<Result<AggregateMetrics, EvalRunnerError>> {
	const result = await runEvaluation(suiteId, deps, options);

	if (isErr(result)) {
		return result;
	}

	if (!result.value.aggregateMetrics) {
		return err(runError("Evaluation completed but no aggregate metrics available"));
	}

	return ok(result.value.aggregateMetrics);
}

/**
 * Run a single proposal test and return pass/fail
 */
export async function quickProposalTest(
	testCase: ProposalTestCase,
	llmClient: ILLMClient,
	model = "gemini-3-flash-preview",
): Promise<Result<{ passed: boolean; metrics: ProposalEvalResult["metrics"] }, EvalRunnerError>> {
	const result = await runProposalTest(testCase, llmClient, model);

	if (isErr(result)) {
		return result;
	}

	return ok({
		passed: result.value.passed,
		metrics: result.value.metrics,
	});
}

/**
 * Run a single answer test and return pass/fail
 */
export async function quickAnswerTest(
	testCase: AnswerTestCase,
	llmClient: ILLMClient,
	model = "gemini-3-flash-preview",
): Promise<Result<{ passed: boolean; metrics: AnswerEvalResult["metrics"] }, EvalRunnerError>> {
	const result = await runAnswerTest(testCase, llmClient, model);

	if (isErr(result)) {
		return result;
	}

	return ok({
		passed: result.value.passed,
		metrics: result.value.metrics,
	});
}

// =============================================================================
// Summary Report Generation
// =============================================================================

/**
 * Generate a human-readable summary of evaluation results
 */
export function generateEvalSummary(run: EvaluationRun): string {
	const lines: string[] = [];
	appendSummaryHeader(lines, run);
	appendAggregateMetrics(lines, run);
	appendFailedTestSection(lines, run);
	lines.push("=".repeat(60));

	return lines.join("\n");
}
