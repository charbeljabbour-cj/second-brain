import { describe, expect, mock, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared";
import type { ILLMClient } from "../ports/llm.ts";
import type {
	DecisionRecord,
	IDecisionRecordRepository,
	NewDecisionRecord,
} from "../ports/repositories.ts";
import { runDecision } from "../use-cases/decision-service.ts";

describe("Decision Service", () => {
	test("runs a structured topic variant decision and records audit metadata", async () => {
		const create = mock(async (input: NewDecisionRecord) => ok(makeRecord(input)));
		const deps = createDeps({
			llmOutput: {
				relation: "narrower_variant",
				anchorTopicId: "topic-production",
				canonicalLabel: "Production",
				relationEvidence: "Shipping to production is a narrower practice under Production.",
				confidence: 0.91,
				rationale: "The observed topic describes a specific production workflow.",
			},
			create,
		});

		const result = await runDecision(
			{
				decisionType: "topic_variant_resolution",
				documentId: "doc-1",
				correlationId: "00000000-0000-4000-8000-000000000001",
				input: {
					observedTopicTitle: "Shipping to production",
					observedTopicSummary: "Deployment and release workflow",
					contextSnippets: ["Teams ship software to production after validation."],
					candidateAnchors: [{ id: "topic-production", title: "Production" }],
				},
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.output.relation).toBe("narrower_variant");
			expect(result.value.record.status).toBe("succeeded");
		}
		expect(create).toHaveBeenCalledWith(
			expect.objectContaining({
				decisionType: "topic_variant_resolution",
				status: "succeeded",
				promptVersion: "topic_variant_resolution_v1",
				modelId: "gpt-4.1",
				documentId: "doc-1",
				correlationId: "00000000-0000-4000-8000-000000000001",
				confidence: 0.91,
			}),
		);
	});

	test("omits invalid UUID-only context fields before persistence", async () => {
		const create = mock(async (input: NewDecisionRecord) => ok(makeRecord(input)));
		const deps = createDeps({
			llmOutput: {
				relation: "distinct",
				anchorTopicId: "",
				canonicalLabel: "Field Guides",
				relationEvidence: "The topic is distinct.",
				confidence: 0.85,
				rationale: "No existing anchor represents this workflow.",
			},
			create,
		});

		const result = await runDecision(
			{
				decisionType: "topic_variant_resolution",
				runId: "run_ms25qzgl",
				correlationId: "corr_ms25qzgl",
				input: {
					observedTopicTitle: "Field Guides",
					observedTopicSummary: "Durable project-specific agent feedback",
					contextSnippets: ["The agent stores generalized feedback in a field guide."],
					candidateAnchors: [],
				},
			},
			deps,
		);

		expect(result.ok).toBe(true);
		expect(create).toHaveBeenCalledWith(
			expect.objectContaining({
				runId: null,
				correlationId: null,
			}),
		);
	});

	test("fails closed and records invalid structured output", async () => {
		const create = mock(async (input: NewDecisionRecord) => ok(makeRecord(input)));
		const deps = createDeps({
			llmOutput: {
				relation: "invented_relation",
				anchorTopicId: "topic-production",
				canonicalLabel: "Production",
				relationEvidence: "Invalid",
				confidence: 0.7,
				rationale: "Invalid relation enum.",
			},
			create,
		});

		const result = await runDecision(
			{
				decisionType: "topic_variant_resolution",
				input: {
					observedTopicTitle: "Productization",
					observedTopicSummary: "Turning work into a product",
					contextSnippets: [],
					candidateAnchors: [{ id: "topic-production", title: "Production" }],
				},
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe("DECISION_SCHEMA_ERROR");
		expect(create).toHaveBeenCalledWith(
			expect.objectContaining({
				decisionType: "topic_variant_resolution",
				status: "failed",
				errorMessage: expect.stringContaining("relation"),
			}),
		);
	});

	test("records LLM failures after retry attempts", async () => {
		const create = mock(async (input: NewDecisionRecord) => ok(makeRecord(input)));
		const generateJSON = mock(async () =>
			err({
				code: "LLM_FAILURE" as const,
				message: "provider unavailable",
				model: "gpt-4.1",
			}),
		);
		const deps = createDeps({ generateJSON, create });

		const result = await runDecision(
			{
				decisionType: "concept_canonicalization",
				input: {
					conceptLabel: "Taste",
					evidenceSnippets: ["Taste defines what everyone else copies."],
					candidateConcepts: [],
				},
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe("DECISION_LLM_ERROR");
		expect(generateJSON).toHaveBeenCalledTimes(2);
		expect(create).toHaveBeenCalledWith(
			expect.objectContaining({
				decisionType: "concept_canonicalization",
				status: "failed",
				errorMessage: "provider unavailable",
			}),
		);
	});

	test("accepts Source Profile decisions that match domain enum values", async () => {
		const create = mock(async (input: NewDecisionRecord) => ok(makeRecord(input)));
		const deps = createDeps({
			llmOutput: {
				origin: "readwise",
				completeness: "partial",
				trust: "high_intent",
				claimPolicy: "no_claims",
				shouldProceedToSynthesis: false,
				missingMaterial: ["full_source_text"],
				recoveryGapTypes: ["rerun_enrichment"],
				confidence: 0.82,
				rationale: "Readwise highlights are high-intent partial material but cannot make claims.",
			},
			create,
		});

		const result = await runDecision(
			{
				decisionType: "source_profile_classification",
				documentId: "doc-readwise",
				input: {
					title: "Book highlights",
					url: null,
					category: "highlight",
					modality: "text",
					originHint: null,
					contentAvailable: true,
					htmlAvailable: false,
					summaryAvailable: false,
					tags: ["readwise"],
					missingMaterial: ["full_source_text"],
				},
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.output.origin).toBe("readwise");
		expect(result.value.output.claimPolicy).toBe("no_claims");
		expect(create).toHaveBeenCalledWith(
			expect.objectContaining({
				decisionType: "source_profile_classification",
				status: "succeeded",
				confidence: 0.82,
				documentId: "doc-readwise",
			}),
		);
	});
});

function createDeps(input: {
	readonly llmOutput?: unknown;
	readonly generateJSON?: ReturnType<typeof mock>;
	readonly create: ReturnType<typeof mock>;
}) {
	const generateJSON =
		input.generateJSON ??
		mock(async () =>
			ok({
				data: input.llmOutput,
				model: "gpt-4.1",
				usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
			}),
		);

	return {
		llmClient: {
			generateJSON,
		} as unknown as ILLMClient,
		decisionRecordRepo: {
			create: input.create,
		} as unknown as IDecisionRecordRepository,
	};
}

function makeRecord(input: NewDecisionRecord): DecisionRecord {
	return {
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
	};
}
