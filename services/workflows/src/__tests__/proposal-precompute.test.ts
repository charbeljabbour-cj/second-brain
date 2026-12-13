/**
 * Proposal Precompute Workflow Tests
 *
 * Tests for the proposal generation workflow functions.
 */

import { describe, expect, mock, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared";
import { RetryAfterError } from "inngest";
import type { WorkflowDeps } from "../deps.ts";
import {
	executeProposalGenerationWithDeps,
	prepareDocumentForProposal,
	toProposalWorkflowError,
} from "../inngest/functions/proposal-precompute.ts";

// =============================================================================
// Mock Helpers
// =============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockDeps(overrides: Partial<WorkflowDeps> = {}): WorkflowDeps {
	return {
		documentRepo: createMockDocumentRepo(),
		proposalRepo: createMockProposalRepo(),
		approvalRepo: createMockApprovalRepo(),
		eventRepo: createMockEventRepo(),
		runRepo: createMockRunRepo(),
		readerClient: createMockReaderClient(),
		llmClient: createMockLLMClient(),
		readwiseClient: createMockReadwiseClient(),
		...overrides,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockRunRepo(): any {
	let runIdCounter = 0;
	return {
		findById: async () => ok(null),
		findByDocumentId: async () => ok([]),
		findAll: async () => ok({ items: [], total: 0, hasMore: false }),
		create: async () => {
			runIdCounter++;
			return ok({ id: `run_${runIdCounter}`, status: "pending" });
		},
		update: async () => ok({ id: "run_123" }),
		start: async () => ok({ id: "run_123", status: "running" }),
		complete: async () => ok({ id: "run_123", status: "completed" }),
		fail: async () => ok({ id: "run_123", status: "failed" }),
		cancel: async () => ok({ id: "run_123", status: "cancelled" }),
		updateProgress: async () => ok({ id: "run_123" }),
		delete: async () => ok(true),
		getMetrics: async () => ok({ total: 0, byStatus: {}, averageDurationMs: null, successRate: 0 }),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockDocumentRepo(doc: any = null): any {
	return {
		findById: async () => ok(doc),
		findAll: async () => ok({ items: [], total: 0, hasMore: false }),
		findQueued: async () => ok([]),
		create: async () => ok({ id: "doc_123" }),
		update: async () => ok({ id: "doc_123" }),
		updateStatus: async () => ok({ id: "doc_123" }),
		updateProcessingStatus: async () => ok({ id: "doc_123" }),
		delete: async () => ok(true),
		countByStatus: async () => ok({ queued: 0, proposing: 0, completed: 0 }),
		countByProcessingStatus: async () => ok({ queued: 0, processing: 0, completed: 0, failed: 0 }),
	};
}

describe("proposal workflow routing", () => {
	test("marks imported-highlight documents as not requiring curation", async () => {
		const updateStatus = mock(async () => ok({ id: "doc_123" }));
		const documentRepo = {
			...createMockDocumentRepo({
				id: "doc_123",
				modalityMetadata: { sourceCoverage: "highlights_only" },
			}),
			updateStatus,
		};

		const eligible = await prepareDocumentForProposal("doc_123", { documentRepo });

		expect(eligible).toBe(false);
		expect(updateStatus).toHaveBeenCalledWith("doc_123", "skipped");
	});

	test("converts rate limits into delayed retriable workflow errors", () => {
		const error = toProposalWorkflowError({
			proposalId: null,
			candidateCount: 0,
			modelId: "",
			validCandidates: 0,
			invalidCandidates: 0,
			error: "rate limited",
			errorCode: "LLM_RATE_LIMIT",
			retryAfterMs: 4_000,
			runId: null,
			durationMs: null,
		});

		expect(error).toBeInstanceOf(RetryAfterError);
	});
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockProposalRepo(): any {
	return {
		findById: async () => ok(null),
		findByDocumentId: async () => ok(null),
		create: async () => ok({ id: "prop_123" }),
		updateCandidates: async () => ok({ id: "prop_123" }),
		delete: async () => ok(true),
		findExpired: async () => ok([]),
		markExpired: async () => ok(true),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockApprovalRepo(): any {
	return {
		findById: async () => ok(null),
		findByDocumentId: async () => ok([]),
		create: async () => ok({ id: "appr_123" }),
		approve: async () => ok({ id: "appr_123" }),
		reject: async () => ok({ id: "appr_123" }),
		markPublished: async () => ok({ id: "appr_123" }),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockEventRepo(): any {
	return {
		create: async () => ok({ id: "evt_123" }),
		findByCorrelationId: async () => ok([]),
		findByType: async () => ok({ items: [], total: 0, hasMore: false }),
		findRecent: async () => ok([]),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockReaderClient(): any {
	return {
		listDocuments: async () => ok({ documents: [], nextPageCursor: undefined }),
		fetchAllDocuments: async () => ok([]),
		getDocument: async () => ok(null),
		updateDocument: async () => ok({ id: "doc_123" }),
		archiveDocument: async () => ok(true),
		deleteDocument: async () => ok(true),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockLLMClient(candidates: any[] = []): any {
	return {
		generate: async () => ok({ text: "test", model: "test-model" }),
		generateJSON: async () => ok({ data: {}, model: "test-model" }),
		generateProposals: async () => ok({ candidates, model: "test-model" }),
		generateAnswer: async () => ok({ answer: "test", citations: [], model: "test-model" }),
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockReadwiseClient(): any {
	return {
		createHighlight: async () => ok({ id: "hl_123" }),
		createHighlightsBatch: async () => ok({ highlightIds: [], errors: [] }),
		listHighlights: async () => ok({ highlights: [] }),
		getHighlight: async () => ok(null),
		updateHighlight: async () => ok({ id: "hl_123" }),
		deleteHighlight: async () => ok(true),
		addTags: async () => ok(true),
	};
}

// =============================================================================
// Execute Proposal Generation Tests
// =============================================================================

describe("executeProposalGenerationWithDeps", () => {
	test("returns error when document not found", async () => {
		const deps = createMockDeps();

		const result = await executeProposalGenerationWithDeps({ documentId: "doc_123" }, deps);

		expect(result.proposalId).toBeNull();
		expect(result.error).toBeDefined();
		expect(result.error).toContain("not found");
	});

	test("returns error when document has no content", async () => {
		const doc = {
			id: "doc_123",
			title: "Test",
			content: null,
			htmlContent: null,
			category: "article",
			location: "new",
		};

		const deps = createMockDeps({
			documentRepo: createMockDocumentRepo(doc),
		});

		const result = await executeProposalGenerationWithDeps({ documentId: "doc_123" }, deps);

		expect(result.proposalId).toBeNull();
		expect(result.error).toBeDefined();
		expect(result.error).toContain("content");
	});

	test("returns error when LLM fails", async () => {
		const doc = {
			id: "doc_123",
			title: "Test",
			content: "Test content for processing",
			category: "article",
			location: "new",
			tags: {},
		};

		const mockLLMClient = {
			...createMockLLMClient(),
			generateProposals: async () =>
				err({
					code: "LLM_FAILURE" as const,
					message: "LLM failed",
					model: "test-model",
				}),
		};

		const deps = createMockDeps({
			documentRepo: createMockDocumentRepo(doc),
			llmClient: mockLLMClient,
		});

		const result = await executeProposalGenerationWithDeps({ documentId: "doc_123" }, deps);

		expect(result.proposalId).toBeNull();
		expect(result.error).toBeDefined();
	});

	test("returns a zero-candidate proposal when all candidates are invalid", async () => {
		const doc = {
			id: "doc_123",
			title: "Test",
			content: "Test content for processing",
			category: "article",
			location: "new",
			tags: {},
		};

		// Candidates that don't exist verbatim in the content
		const invalidCandidates = [
			{ text: "This text is not in the document", rationale: "test", confidence: 0.9 },
		];

		const deps = createMockDeps({
			documentRepo: createMockDocumentRepo(doc),
			llmClient: createMockLLMClient(invalidCandidates),
		});

		const result = await executeProposalGenerationWithDeps({ documentId: "doc_123" }, deps);

		expect(result.error).toBeNull();
		expect(result.proposalId).toBeDefined();
		expect(result.candidateCount).toBe(0);
		expect(result.validCandidates).toBe(0);
		expect(result.invalidCandidates).toBe(1);
	});

	test("processes valid candidates successfully", async () => {
		const content = "Test content for processing. This is an important insight.";
		const doc = {
			id: "doc_123",
			title: "Test",
			content,
			category: "article",
			location: "new",
			tags: {},
		};

		// Candidate that exists verbatim in the content
		const validCandidates = [
			{
				text: "This is an important insight",
				rationale: "Key insight",
				confidence: 0.9,
				suggestedTags: ["important"],
				suggestedConcepts: [],
				isSummary: false,
			},
		];

		const deps = createMockDeps({
			documentRepo: createMockDocumentRepo(doc),
			llmClient: createMockLLMClient(validCandidates),
		});

		const result = await executeProposalGenerationWithDeps({ documentId: "doc_123" }, deps);

		expect(result.error).toBeNull();
		expect(result.proposalId).toBeDefined();
		expect(result.candidateCount).toBe(1);
		expect(result.validCandidates).toBe(1);
		expect(result.invalidCandidates).toBe(0);
	});
});

// =============================================================================
// Result Structure Tests
// =============================================================================

describe("Proposal result structure", () => {
	test("result has correct shape", async () => {
		const deps = createMockDeps();

		const result = await executeProposalGenerationWithDeps({ documentId: "doc_123" }, deps);

		expect("proposalId" in result).toBe(true);
		expect("candidateCount" in result).toBe(true);
		expect("modelId" in result).toBe(true);
		expect("validCandidates" in result).toBe(true);
		expect("invalidCandidates" in result).toBe(true);
		expect("error" in result).toBe(true);
		expect("runId" in result).toBe(true);
		expect("durationMs" in result).toBe(true);
	});

	test("counts are numbers", async () => {
		const deps = createMockDeps();

		const result = await executeProposalGenerationWithDeps({ documentId: "doc_123" }, deps);

		expect(typeof result.candidateCount).toBe("number");
		expect(typeof result.validCandidates).toBe("number");
		expect(typeof result.invalidCandidates).toBe("number");
	});

	test("includes run tracking fields", async () => {
		const deps = createMockDeps();

		const result = await executeProposalGenerationWithDeps(
			{ documentId: "doc_123", triggeredBy: "test" },
			deps,
		);

		// runId should be set from the run logging
		expect(result.runId).not.toBeNull();
		expect(result.durationMs).not.toBeNull();
		expect(typeof result.durationMs).toBe("number");
	});
});
