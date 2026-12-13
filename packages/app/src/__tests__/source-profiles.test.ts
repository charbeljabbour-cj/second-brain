import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import type { ILLMClient } from "../ports/llm.ts";
import type {
	DecisionRecord,
	Document,
	IDecisionRecordRepository,
	ISourceProfileRepository,
	NewDecisionRecord,
	NewSourceProfile,
} from "../ports/repositories.ts";
import { upsertSourceProfileForDocument } from "../use-cases/source-profiles.ts";

const now = new Date("2026-07-19T00:00:00Z");

describe("source profile decisions", () => {
	test("does not let an LLM downgrade substantive Reader HTML to metadata-only", async () => {
		const upsertForDocument = mock(async (input: NewSourceProfile) =>
			ok({ id: "profile-1", createdAt: now, updatedAt: now, ...input }),
		);
		const create = mock(async (input: NewDecisionRecord) => ok(makeDecisionRecord(input)));
		const generateJSON = mock(async () =>
			ok({
				data: {
					origin: "url",
					completeness: "metadata_only",
					trust: "standard",
					claimPolicy: "metadata_only",
					shouldProceedToSynthesis: false,
					missingMaterial: ["full page text/content"],
					recoveryGapTypes: ["fetch_url_content"],
					confidence: 0.94,
					rationale: "HTML was incorrectly treated as preview-only metadata.",
				},
				model: "test-model",
				usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
			}),
		);

		const result = await upsertSourceProfileForDocument(
			makeReaderArticle(),
			{ upsertForDocument } as unknown as ISourceProfileRepository,
			{
				llmClient: { generateJSON } as unknown as ILLMClient,
				decisionRecordRepo: { create } as unknown as IDecisionRecordRepository,
			},
		);

		expect(result.ok).toBe(true);
		expect(upsertForDocument).toHaveBeenCalledWith(
			expect.objectContaining({
				origin: "reader",
				completeness: "complete",
				claimPolicy: "full_synthesis",
				availableMaterial: expect.arrayContaining(["html_content"]),
				missingMaterial: [],
				processingPolicy: expect.objectContaining({ canUseForSynthesis: true }),
			}),
		);
	});
});

function makeReaderArticle(): Document {
	return {
		id: "reader-article",
		url: "https://example.com/agentic-engineering",
		title: "Agentic Engineering",
		author: "Author",
		source: "reader",
		category: "article",
		location: "new",
		modality: "text",
		modalityMetadata: null,
		tags: { "msb:processing": "msb:processing" },
		siteName: "Example",
		wordCount: 1_396,
		status: "committed",
		summary: "Agents use language models to plan, code, and test.",
		content: null,
		htmlContent: `<article>${"Substantive source text. ".repeat(100)}</article>`,
		imageUrl: null,
		readingProgress: 0,
		lastError: null,
		savedAt: now,
		publishedAt: now,
		firstOpenedAt: null,
		lastOpenedAt: null,
		processedAt: now,
		createdAt: now,
		updatedAt: now,
	};
}

function makeDecisionRecord(input: NewDecisionRecord): DecisionRecord {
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
		createdAt: now,
		...input,
	};
}
