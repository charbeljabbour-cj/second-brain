/**
 * LLM Evaluation Harness - Test Case Repository
 *
 * JSON-based storage for test cases and evaluation results.
 * Supports loading from file system and in-memory operations.
 */

import { type Result, err, ok } from "@my-second-brain/shared";
import {
	type AnswerEvalResult,
	type AnswerTestCase,
	type EvaluationRun,
	EvaluationRunSchema,
	type ProposalEvalResult,
	type ProposalTestCase,
	type SynthesisEvalResult,
	type SynthesisTestCase,
	type TestSuite,
	TestSuiteSchema,
} from "./schemas.ts";

// =============================================================================
// Error Types
// =============================================================================

export interface EvalRepoError {
	readonly code:
		| "FILE_NOT_FOUND"
		| "PARSE_ERROR"
		| "VALIDATION_ERROR"
		| "WRITE_ERROR"
		| "NOT_FOUND";
	readonly message: string;
	readonly cause?: unknown;
}

function fileNotFoundError(path: string): EvalRepoError {
	return { code: "FILE_NOT_FOUND", message: `File not found: ${path}` };
}

function parseError(message: string, cause?: unknown): EvalRepoError {
	return { code: "PARSE_ERROR", message, cause };
}

function validationError(message: string, cause?: unknown): EvalRepoError {
	return { code: "VALIDATION_ERROR", message, cause };
}

function writeError(message: string, cause?: unknown): EvalRepoError {
	return { code: "WRITE_ERROR", message, cause };
}

function notFoundError(message: string): EvalRepoError {
	return { code: "NOT_FOUND", message };
}

// =============================================================================
// Repository Interface
// =============================================================================

/**
 * Repository for managing test suites and evaluation results
 */
export interface IEvalRepository {
	// Test Suite Operations
	loadSuite(path: string): Promise<Result<TestSuite, EvalRepoError>>;
	saveSuite(suite: TestSuite, path: string): Promise<Result<void, EvalRepoError>>;
	upsertSuite(suite: TestSuite): Result<TestSuite, EvalRepoError>;
	getSuite(id: string): Result<TestSuite | null, EvalRepoError>;

	// Test Case Operations
	getProposalTest(suiteId: string, testId: string): Result<ProposalTestCase | null, EvalRepoError>;
	getAnswerTest(suiteId: string, testId: string): Result<AnswerTestCase | null, EvalRepoError>;
	getSynthesisTest(
		suiteId: string,
		testId: string,
	): Result<SynthesisTestCase | null, EvalRepoError>;
	addProposalTest(suiteId: string, test: ProposalTestCase): Result<void, EvalRepoError>;
	addAnswerTest(suiteId: string, test: AnswerTestCase): Result<void, EvalRepoError>;
	addSynthesisTest(suiteId: string, test: SynthesisTestCase): Result<void, EvalRepoError>;

	// Evaluation Run Operations
	createRun(suiteId: string, model: string): Result<EvaluationRun, EvalRepoError>;
	updateRun(run: EvaluationRun): Result<void, EvalRepoError>;
	getRun(id: string): Result<EvaluationRun | null, EvalRepoError>;
	listRuns(suiteId?: string): Result<readonly EvaluationRun[], EvalRepoError>;

	// Result Operations
	addProposalResult(runId: string, result: ProposalEvalResult): Result<void, EvalRepoError>;
	addAnswerResult(runId: string, result: AnswerEvalResult): Result<void, EvalRepoError>;
	addSynthesisResult(runId: string, result: SynthesisEvalResult): Result<void, EvalRepoError>;
}

// =============================================================================
// In-Memory Implementation
// =============================================================================

/**
 * In-memory implementation of the evaluation repository.
 * Suitable for testing and CLI usage.
 */
export class InMemoryEvalRepository implements IEvalRepository {
	private suites: Map<string, TestSuite> = new Map();
	private runs: Map<string, EvaluationRun> = new Map();

	/**
	 * Load a test suite from a JSON file
	 */
	async loadSuite(path: string): Promise<Result<TestSuite, EvalRepoError>> {
		try {
			const file = Bun.file(path);
			const exists = await file.exists();

			if (!exists) {
				return err(fileNotFoundError(path));
			}

			const text = await file.text();
			let json: unknown;

			try {
				json = JSON.parse(text);
			} catch (e) {
				return err(parseError(`Failed to parse JSON: ${e}`, e));
			}

			const parsed = TestSuiteSchema.safeParse(json);
			if (!parsed.success) {
				return err(
					validationError(`Invalid test suite schema: ${parsed.error.message}`, parsed.error),
				);
			}

			const suite = parsed.data;
			this.suites.set(suite.id, suite);

			return ok(suite);
		} catch (e) {
			return err(parseError(`Failed to load suite: ${e}`, e));
		}
	}

	/**
	 * Save a test suite to a JSON file
	 */
	async saveSuite(suite: TestSuite, path: string): Promise<Result<void, EvalRepoError>> {
		try {
			// Validate before saving
			const parsed = TestSuiteSchema.safeParse(suite);
			if (!parsed.success) {
				return err(validationError(`Invalid test suite: ${parsed.error.message}`, parsed.error));
			}

			const json = JSON.stringify(parsed.data, null, 2);
			await Bun.write(path, json);

			// Update in-memory cache
			this.suites.set(suite.id, parsed.data);

			return ok(undefined);
		} catch (e) {
			return err(writeError(`Failed to save suite: ${e}`, e));
		}
	}

	/**
	 * Insert or replace a test suite in memory
	 */
	upsertSuite(suite: TestSuite): Result<TestSuite, EvalRepoError> {
		const parsed = TestSuiteSchema.safeParse(suite);
		if (!parsed.success) {
			return err(validationError(`Invalid test suite: ${parsed.error.message}`, parsed.error));
		}

		this.suites.set(parsed.data.id, parsed.data);
		return ok(parsed.data);
	}

	/**
	 * Get a suite by ID from memory
	 */
	getSuite(id: string): Result<TestSuite | null, EvalRepoError> {
		const suite = this.suites.get(id);
		return ok(suite ?? null);
	}

	/**
	 * Get a proposal test case by ID
	 */
	getProposalTest(suiteId: string, testId: string): Result<ProposalTestCase | null, EvalRepoError> {
		const suite = this.suites.get(suiteId);
		if (!suite) {
			return ok(null);
		}

		const test = suite.proposalTests.find((t) => t.id === testId);
		return ok(test ?? null);
	}

	/**
	 * Get an answer test case by ID
	 */
	getAnswerTest(suiteId: string, testId: string): Result<AnswerTestCase | null, EvalRepoError> {
		const suite = this.suites.get(suiteId);
		if (!suite) {
			return ok(null);
		}

		const test = suite.answerTests.find((t) => t.id === testId);
		return ok(test ?? null);
	}

	/**
	 * Get a synthesis test case by ID
	 */
	getSynthesisTest(
		suiteId: string,
		testId: string,
	): Result<SynthesisTestCase | null, EvalRepoError> {
		const suite = this.suites.get(suiteId);
		if (!suite) {
			return ok(null);
		}

		const test = suite.synthesisTests.find((t) => t.id === testId);
		return ok(test ?? null);
	}

	/**
	 * Add a proposal test case to a suite
	 */
	addProposalTest(suiteId: string, test: ProposalTestCase): Result<void, EvalRepoError> {
		const suite = this.suites.get(suiteId);
		if (!suite) {
			return err(notFoundError(`Suite not found: ${suiteId}`));
		}

		// Check for duplicate ID
		if (suite.proposalTests.some((t) => t.id === test.id)) {
			return err(validationError(`Test case with ID ${test.id} already exists`));
		}

		suite.proposalTests.push(test);
		suite.updatedAt = new Date();

		return ok(undefined);
	}

	/**
	 * Add an answer test case to a suite
	 */
	addAnswerTest(suiteId: string, test: AnswerTestCase): Result<void, EvalRepoError> {
		const suite = this.suites.get(suiteId);
		if (!suite) {
			return err(notFoundError(`Suite not found: ${suiteId}`));
		}

		// Check for duplicate ID
		if (suite.answerTests.some((t) => t.id === test.id)) {
			return err(validationError(`Test case with ID ${test.id} already exists`));
		}

		suite.answerTests.push(test);
		suite.updatedAt = new Date();

		return ok(undefined);
	}

	/**
	 * Add a synthesis test case to a suite
	 */
	addSynthesisTest(suiteId: string, test: SynthesisTestCase): Result<void, EvalRepoError> {
		const suite = this.suites.get(suiteId);
		if (!suite) {
			return err(notFoundError(`Suite not found: ${suiteId}`));
		}

		if (suite.synthesisTests.some((t) => t.id === test.id)) {
			return err(validationError(`Test case with ID ${test.id} already exists`));
		}

		suite.synthesisTests.push(test);
		suite.updatedAt = new Date();

		return ok(undefined);
	}

	/**
	 * Create a new evaluation run
	 */
	createRun(suiteId: string, model: string): Result<EvaluationRun, EvalRepoError> {
		const suite = this.suites.get(suiteId);
		if (!suite) {
			return err(notFoundError(`Suite not found: ${suiteId}`));
		}

		const id = `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
		const run: EvaluationRun = {
			id,
			suiteId,
			model,
			startedAt: new Date(),
			completedAt: undefined,
			status: "running",
			proposalResults: [],
			answerResults: [],
			synthesisResults: [],
			aggregateMetrics: undefined,
			error: undefined,
		};

		this.runs.set(id, run);
		return ok(run);
	}

	/**
	 * Update an evaluation run
	 */
	updateRun(run: EvaluationRun): Result<void, EvalRepoError> {
		const existing = this.runs.get(run.id);
		if (!existing) {
			return err(notFoundError(`Run not found: ${run.id}`));
		}

		// Validate the run
		const parsed = EvaluationRunSchema.safeParse(run);
		if (!parsed.success) {
			return err(validationError(`Invalid run data: ${parsed.error.message}`, parsed.error));
		}

		this.runs.set(run.id, parsed.data);
		return ok(undefined);
	}

	/**
	 * Get a run by ID
	 */
	getRun(id: string): Result<EvaluationRun | null, EvalRepoError> {
		const run = this.runs.get(id);
		return ok(run ?? null);
	}

	/**
	 * List all runs, optionally filtered by suite
	 */
	listRuns(suiteId?: string): Result<readonly EvaluationRun[], EvalRepoError> {
		let runs = Array.from(this.runs.values());

		if (suiteId) {
			runs = runs.filter((r) => r.suiteId === suiteId);
		}

		// Sort by start time descending
		runs.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());

		return ok(runs);
	}

	/**
	 * Add a proposal result to a run
	 */
	addProposalResult(runId: string, result: ProposalEvalResult): Result<void, EvalRepoError> {
		const run = this.runs.get(runId);
		if (!run) {
			return err(notFoundError(`Run not found: ${runId}`));
		}

		run.proposalResults.push(result);
		return ok(undefined);
	}

	/**
	 * Add an answer result to a run
	 */
	addAnswerResult(runId: string, result: AnswerEvalResult): Result<void, EvalRepoError> {
		const run = this.runs.get(runId);
		if (!run) {
			return err(notFoundError(`Run not found: ${runId}`));
		}

		run.answerResults.push(result);
		return ok(undefined);
	}

	/**
	 * Add a synthesis result to a run
	 */
	addSynthesisResult(runId: string, result: SynthesisEvalResult): Result<void, EvalRepoError> {
		const run = this.runs.get(runId);
		if (!run) {
			return err(notFoundError(`Run not found: ${runId}`));
		}

		run.synthesisResults.push(result);
		return ok(undefined);
	}

	// ==========================================================================
	// Helper Methods
	// ==========================================================================

	/**
	 * Create a new empty test suite
	 */
	createSuite(id: string, name: string, description?: string): TestSuite {
		const now = new Date();
		const suite: TestSuite = {
			id,
			name,
			description,
			version: "1.0.0",
			proposalTests: [],
			answerTests: [],
			synthesisTests: [],
			createdAt: now,
			updatedAt: now,
		};

		this.suites.set(id, suite);
		return suite;
	}

	/**
	 * Get all loaded suites
	 */
	getAllSuites(): readonly TestSuite[] {
		return Array.from(this.suites.values());
	}

	/**
	 * Clear all data (for testing)
	 */
	clear(): void {
		this.suites.clear();
		this.runs.clear();
	}
}

// =============================================================================
// Factory
// =============================================================================

/**
 * Create an in-memory evaluation repository
 */
export function createEvalRepository(): IEvalRepository {
	return new InMemoryEvalRepository();
}
