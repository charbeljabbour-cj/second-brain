/**
 * Graph Canonicalization Workflow Tests
 *
 * Tests for the concept resolution workflow functions.
 */

import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import type { WorkflowDeps } from "../deps.ts";
import { performAIArbitration } from "../inngest/functions/graph-canonicalization.ts";

// =============================================================================
// Mock Helpers
// =============================================================================

function createMockDeps(): WorkflowDeps {
	return {
		documentRepo: {} as any,
		sourceProfileRepo: {} as any,
		gapQueueRepo: {} as WorkflowDeps["gapQueueRepo"],
		proposalRepo: {} as any,
		approvalRepo: {} as any,
		eventRepo: {} as any,
		decisionRecordRepo: {
			create: mock(async (input: any) =>
				ok({
					id: "decision-1",
					output: input.output ?? null,
					confidence: input.confidence ?? null,
					rationale: input.rationale ?? null,
					errorMessage: input.errorMessage ?? null,
					documentId: input.documentId ?? null,
					runId: input.runId ?? null,
					correlationId: input.correlationId ?? null,
					inputTokens: input.inputTokens ?? null,
					outputTokens: input.outputTokens ?? null,
					totalTokens: input.totalTokens ?? null,
					latencyMs: input.latencyMs ?? null,
					createdAt: new Date("2026-06-28T00:00:00Z"),
					...input,
				}),
			),
		} as any,
		runRepo: {} as any,
		embeddingCacheRepo: {} as WorkflowDeps["embeddingCacheRepo"],
		synthesisRepo: {} as any,
		aiUsageRepo: {} as any,
		aiModelSettingsRepo: {
			findByTaskKey: mock(async () => ok(null)),
			findAll: mock(async () => ok([])),
			upsert: mock(async () => {
				throw new Error("aiModelSettings.upsert not implemented");
			}),
			delete: mock(async () => {
				throw new Error("aiModelSettings.delete not implemented");
			}),
		} as any,
		creatorRepo: {} as any,
		researchRadarAutomationRepo: {} as WorkflowDeps["researchRadarAutomationRepo"],
		readerClient: {} as any,
		llmClient: {
			generateJSON: mock(async () =>
				ok({
					data: {
						action: "merge",
						targetConceptId: "concept_456",
						relationLabel: "same_concept",
						evidenceSummary: "The labels describe the same concept in context.",
						confidence: 0.82,
						rationale: "The candidate is an abbreviation of the observed concept.",
					},
					model: "gpt-4.1",
					usage: { promptTokens: 10, completionTokens: 8, totalTokens: 18 },
				}),
			),
		} as any,
		radarResearchClient: {} as WorkflowDeps["radarResearchClient"],
		readwiseClient: {} as any,
		vectorStore: {} as any,
		graphStore: {} as any,
		embeddingClient: {} as any,
		rerankClient: {} as any,
		publishingPlatformAdapters: {},
	};
}

// =============================================================================
// AI Arbitration Tests
// =============================================================================

describe("performAIArbitration", () => {
	test("returns created when no match candidates", async () => {
		const deps = createMockDeps();

		const result = await performAIArbitration("Machine Learning", [], deps);

		expect(result.action).toBe("created");
		expect(result.confidence).toBe("high");
		expect(result.rationale).toContain("No match candidates");
	});

	test("returns merged for high similarity match", async () => {
		const deps = createMockDeps();
		const candidates = [
			{
				conceptId: "concept_456",
				conceptName: "ML",
				similarityScore: 0.9,
			},
		];

		const result = await performAIArbitration("Machine Learning", candidates, deps);

		expect(result.action).toBe("merged");
		expect(result.confidence).toBe("high");
		expect(result.suggestedMergeId).toBe("concept_456");
	});

	test("uses Decision Service for ambiguous matches", async () => {
		const deps = createMockDeps();
		const candidates = [
			{
				conceptId: "concept_456",
				conceptName: "ML",
				similarityScore: 0.5,
			},
			{
				conceptId: "concept_789",
				conceptName: "Deep Learning",
				similarityScore: 0.45,
			},
		];

		const result = await performAIArbitration("Machine Learning", candidates, deps);

		expect(result.action).toBe("merged");
		expect(result.suggestedMergeId).toBe("concept_456");
		expect(deps.llmClient.generateJSON).toHaveBeenCalled();
	});

	test("includes rationale in result", async () => {
		const deps = createMockDeps();
		const candidates = [
			{
				conceptId: "concept_456",
				conceptName: "ML",
				similarityScore: 0.8,
			},
		];

		const result = await performAIArbitration("Machine Learning", candidates, deps);

		expect(result.rationale).toBeDefined();
		expect(result.rationale.length).toBeGreaterThan(0);
	});

	test("suggests merge ID for non-pending results", async () => {
		const deps = createMockDeps();
		const candidates = [
			{
				conceptId: "concept_456",
				conceptName: "ML",
				similarityScore: 0.9,
			},
		];

		const result = await performAIArbitration("Machine Learning", candidates, deps);

		if (result.action === "merged") {
			expect(result.suggestedMergeId).toBeDefined();
		}
	});
});

// =============================================================================
// Threshold Tests
// =============================================================================

describe("Canonicalization thresholds", () => {
	test("high similarity triggers merge", async () => {
		const deps = createMockDeps();
		const candidates = [
			{
				conceptId: "concept_456",
				conceptName: "ML",
				similarityScore: 0.95,
			},
		];

		const result = await performAIArbitration("Machine Learning", candidates, deps);

		expect(result.action).toBe("merged");
	});

	test("medium similarity is decided by the Decision Service", async () => {
		const deps = createMockDeps();
		const candidates = [
			{
				conceptId: "concept_456",
				conceptName: "ML",
				similarityScore: 0.6,
			},
		];

		const result = await performAIArbitration("Machine Learning", candidates, deps);

		expect(result.action).toBe("merged");
		expect(deps.llmClient.generateJSON).toHaveBeenCalled();
	});

	test("low similarity suggests new concept", async () => {
		const deps = createMockDeps();
		const candidates = [
			{
				conceptId: "concept_456",
				conceptName: "Something Unrelated",
				similarityScore: 0.2, // Below AUTO_CREATE_THRESHOLD (0.3)
			},
		];

		const result = await performAIArbitration("Machine Learning", candidates, deps);

		// Low similarity should lead to created
		expect(result.action).toBe("created");
	});
});

// =============================================================================
// Multiple Candidates Tests
// =============================================================================

describe("Multiple candidate handling", () => {
	test("processes multiple candidates", async () => {
		const deps = createMockDeps();
		const candidates = [
			{
				conceptId: "concept_1",
				conceptName: "ML",
				similarityScore: 0.7,
			},
			{
				conceptId: "concept_2",
				conceptName: "Machine Learning Systems",
				similarityScore: 0.65,
			},
			{
				conceptId: "concept_3",
				conceptName: "Deep Learning",
				similarityScore: 0.5,
			},
		];

		const result = await performAIArbitration("Machine Learning", candidates, deps);

		expect(result).toBeDefined();
		expect(result.action).toBeDefined();
	});

	test("uses Decision Service target for ambiguous merge suggestion", async () => {
		const deps = createMockDeps();
		const candidates = [
			{
				conceptId: "concept_top",
				conceptName: "Top Match",
				similarityScore: 0.6,
			},
			{
				conceptId: "concept_2",
				conceptName: "Second Match",
				similarityScore: 0.55,
			},
		];

		const result = await performAIArbitration("Test Concept", candidates, deps);

		expect(result.suggestedMergeId).toBe("concept_456");
	});
});

// =============================================================================
// Confidence Level Tests
// =============================================================================

describe("Confidence levels", () => {
	test("returns valid confidence level", async () => {
		const deps = createMockDeps();
		const candidates = [
			{
				conceptId: "concept_456",
				conceptName: "ML",
				similarityScore: 0.7,
			},
		];

		const result = await performAIArbitration("Machine Learning", candidates, deps);

		expect(["high", "medium", "low"]).toContain(result.confidence);
	});

	test("deferred Decision Service output returns pending_review internally", async () => {
		const deps = createMockDeps();
		(deps.llmClient.generateJSON as ReturnType<typeof mock>).mockReturnValueOnce(
			Promise.resolve(
				ok({
					data: {
						action: "defer",
						targetConceptId: "concept_1",
						relationLabel: "ambiguous",
						evidenceSummary: "Evidence is too thin.",
						confidence: 0.4,
						rationale: "The candidate overlap is ambiguous.",
					},
					model: "gpt-4.1",
					usage: { promptTokens: 10, completionTokens: 8, totalTokens: 18 },
				}),
			),
		);
		const candidates = [
			{
				conceptId: "concept_1",
				conceptName: "ML",
				similarityScore: 0.55,
			},
			{
				conceptId: "concept_2",
				conceptName: "DL",
				similarityScore: 0.52,
			},
		];

		const result = await performAIArbitration("Machine Learning", candidates, deps);

		expect(result.action).toBe("pending_review");
		expect(result.confidence).toBe("low");
	});
});
