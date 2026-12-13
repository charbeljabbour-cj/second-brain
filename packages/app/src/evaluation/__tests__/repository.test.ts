/**
 * Unit tests for the evaluation repository.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { isErr, isOk } from "@my-second-brain/shared";
import { InMemoryEvalRepository, createEvalRepository } from "../repository.ts";
import type { AnswerTestCase, ProposalTestCase } from "../schemas.ts";

describe("InMemoryEvalRepository", () => {
	let repo: InMemoryEvalRepository;

	beforeEach(() => {
		repo = new InMemoryEvalRepository();
	});

	describe("Suite Operations", () => {
		test("should create a new suite", () => {
			const suite = repo.createSuite("test-suite", "Test Suite", "A test suite");

			expect(suite.id).toBe("test-suite");
			expect(suite.name).toBe("Test Suite");
			expect(suite.description).toBe("A test suite");
			expect(suite.proposalTests).toHaveLength(0);
			expect(suite.answerTests).toHaveLength(0);
		});

		test("should get created suite", () => {
			repo.createSuite("my-suite", "My Suite");

			const result = repo.getSuite("my-suite");

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value?.id).toBe("my-suite");
			}
		});

		test("should return null for non-existent suite", () => {
			const result = repo.getSuite("non-existent");

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value).toBeNull();
			}
		});

		test("should list all suites", () => {
			repo.createSuite("suite-1", "Suite 1");
			repo.createSuite("suite-2", "Suite 2");

			const suites = repo.getAllSuites();

			expect(suites).toHaveLength(2);
		});

		test("should clear all data", () => {
			repo.createSuite("suite-1", "Suite 1");
			repo.clear();

			const suites = repo.getAllSuites();

			expect(suites).toHaveLength(0);
		});
	});

	describe("Test Case Operations", () => {
		const proposalTest: ProposalTestCase = {
			id: "proposal-1",
			name: "Proposal Test 1",
			category: "article",
			document: {
				title: "Test Doc",
				author: "Author",
				content: "Test content for the document.",
				category: "article",
				existingTags: [],
			},
			expectedHighlights: [{ text: "Test content", required: true }],
			minHighlights: 1,
			enabled: true,
		};

		const answerTest: AnswerTestCase = {
			id: "answer-1",
			name: "Answer Test 1",
			category: "factual",
			question: "What is test?",
			contexts: [{ id: "ctx-1", text: "Test context", source: "doc-1" }],
			expectedKeyPoints: ["test point"],
			minCitations: 1,
			enabled: true,
		};

		test("should add proposal test to suite", () => {
			repo.createSuite("suite", "Suite");

			const result = repo.addProposalTest("suite", proposalTest);

			expect(isOk(result)).toBe(true);

			const suite = repo.getSuite("suite");
			if (isOk(suite) && suite.value) {
				expect(suite.value.proposalTests).toHaveLength(1);
				expect(suite.value.proposalTests[0]?.id).toBe("proposal-1");
			}
		});

		test("should add answer test to suite", () => {
			repo.createSuite("suite", "Suite");

			const result = repo.addAnswerTest("suite", answerTest);

			expect(isOk(result)).toBe(true);

			const suite = repo.getSuite("suite");
			if (isOk(suite) && suite.value) {
				expect(suite.value.answerTests).toHaveLength(1);
				expect(suite.value.answerTests[0]?.id).toBe("answer-1");
			}
		});

		test("should reject duplicate test IDs", () => {
			repo.createSuite("suite", "Suite");
			repo.addProposalTest("suite", proposalTest);

			const result = repo.addProposalTest("suite", proposalTest);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("VALIDATION_ERROR");
			}
		});

		test("should error when adding to non-existent suite", () => {
			const result = repo.addProposalTest("non-existent", proposalTest);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("NOT_FOUND");
			}
		});

		test("should get proposal test by ID", () => {
			repo.createSuite("suite", "Suite");
			repo.addProposalTest("suite", proposalTest);

			const result = repo.getProposalTest("suite", "proposal-1");

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value?.id).toBe("proposal-1");
			}
		});

		test("should get answer test by ID", () => {
			repo.createSuite("suite", "Suite");
			repo.addAnswerTest("suite", answerTest);

			const result = repo.getAnswerTest("suite", "answer-1");

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value?.id).toBe("answer-1");
			}
		});

		test("should return null for non-existent test", () => {
			repo.createSuite("suite", "Suite");

			const result = repo.getProposalTest("suite", "non-existent");

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value).toBeNull();
			}
		});
	});

	describe("Evaluation Run Operations", () => {
		beforeEach(() => {
			repo.createSuite("suite", "Suite");
		});

		test("should create evaluation run", () => {
			const result = repo.createRun("suite", "gpt-4.1-mini");

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.suiteId).toBe("suite");
				expect(result.value.model).toBe("gpt-4.1-mini");
				expect(result.value.status).toBe("running");
				expect(result.value.proposalResults).toHaveLength(0);
				expect(result.value.answerResults).toHaveLength(0);
			}
		});

		test("should error when creating run for non-existent suite", () => {
			const result = repo.createRun("non-existent", "model");

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("NOT_FOUND");
			}
		});

		test("should get run by ID", () => {
			const createResult = repo.createRun("suite", "model");
			expect(isOk(createResult)).toBe(true);

			if (isOk(createResult)) {
				const getResult = repo.getRun(createResult.value.id);

				expect(isOk(getResult)).toBe(true);
				if (isOk(getResult)) {
					expect(getResult.value?.id).toBe(createResult.value.id);
				}
			}
		});

		test("should update run", () => {
			const createResult = repo.createRun("suite", "model");
			expect(isOk(createResult)).toBe(true);

			if (isOk(createResult)) {
				const run = createResult.value;
				run.status = "completed";
				run.completedAt = new Date();

				const updateResult = repo.updateRun(run);

				expect(isOk(updateResult)).toBe(true);

				const getResult = repo.getRun(run.id);
				if (isOk(getResult) && getResult.value) {
					expect(getResult.value.status).toBe("completed");
				}
			}
		});

		test("should list runs", () => {
			repo.createRun("suite", "model-1");
			repo.createRun("suite", "model-2");

			const result = repo.listRuns();

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value).toHaveLength(2);
			}
		});

		test("should filter runs by suite", () => {
			repo.createSuite("suite-2", "Suite 2");
			repo.createRun("suite", "model");
			repo.createRun("suite-2", "model");

			const result = repo.listRuns("suite");

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value).toHaveLength(1);
				expect(result.value[0]?.suiteId).toBe("suite");
			}
		});

		test("should add proposal result to run", () => {
			const createResult = repo.createRun("suite", "model");
			expect(isOk(createResult)).toBe(true);

			if (isOk(createResult)) {
				const result = repo.addProposalResult(createResult.value.id, {
					testCaseId: "test-1",
					timestamp: new Date(),
					model: "model",
					durationMs: 100,
					usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
					highlightResults: [],
					metrics: {
						recall: 0.8,
						precision: 0.7,
						f1Score: 0.75,
						verbatimCompliance: 1.0,
						forbiddenViolations: 0,
					},
					highlightsGenerated: 3,
					validHighlights: 3,
					invalidHighlights: 0,
					passed: true,
				});

				expect(isOk(result)).toBe(true);

				const getResult = repo.getRun(createResult.value.id);
				if (isOk(getResult) && getResult.value) {
					expect(getResult.value.proposalResults).toHaveLength(1);
				}
			}
		});

		test("should add answer result to run", () => {
			const createResult = repo.createRun("suite", "model");
			expect(isOk(createResult)).toBe(true);

			if (isOk(createResult)) {
				const result = repo.addAnswerResult(createResult.value.id, {
					testCaseId: "test-1",
					timestamp: new Date(),
					model: "model",
					durationMs: 100,
					usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
					generatedAnswer: "Test answer",
					metrics: {
						keyPointCoverage: 0.8,
						citationCoverage: 0.7,
						citationCount: 1,
						hasForbiddenContent: false,
						confidence: 0.9,
					},
					keyPointMatches: [{ keyPoint: "test", found: true }],
					passed: true,
				});

				expect(isOk(result)).toBe(true);

				const getResult = repo.getRun(createResult.value.id);
				if (isOk(getResult) && getResult.value) {
					expect(getResult.value.answerResults).toHaveLength(1);
				}
			}
		});
	});
});

describe("createEvalRepository", () => {
	test("should create an InMemoryEvalRepository instance", () => {
		const repo = createEvalRepository();

		expect(repo).toBeDefined();
		// Verify it's functional
		const suite = (repo as InMemoryEvalRepository).createSuite("test", "Test");
		expect(suite.id).toBe("test");
	});
});
