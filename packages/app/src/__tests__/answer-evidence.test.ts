import { expect, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import type { AnswerGenerationInput } from "../ports/llm.ts";
import { verifyAnswer } from "../services/answer-evidence.ts";
import { type QueryDeps, ask, search } from "../use-cases/query.ts";

const item = {
	id: "raw",
	text: "Launch is on Monday.",
	documentId: "calendar",
	pointType: "raw_chunk" as const,
	score: 1,
	charStart: 100,
	pageNumber: 4,
};
test("citations require exact quotes and canonical passage identifiers", () => {
	const valid = { source: "S1", text: "Monday", sourceUrl: "https://invented.invalid" };
	const passages = [item];
	const evidence = verifyAnswer(
		"Monday [S1]\nFriday [S2]",
		[valid, { ...valid, source: "S2" }],
		passages,
	);
	expect(evidence.answer).toBe("Monday [1]");
	expect(evidence.citations).toEqual([
		{ documentId: "calendar", text: "Monday", charStart: 113, charEnd: 119, pageNumber: 4 },
	]);
	expect(evidence.omitted).toBe(1);
	for (const bad of [
		{ ...valid, source: "calendar" },
		{ ...valid, text: "Friday" },
		{ ...valid, text: "" },
	]) {
		expect(verifyAnswer("Friday [S1]", [bad], passages).verified).toBe(false);
	}
});
test("query embeddings, sparse-only results and scoped graph evidence reach generation", async () => {
	let queries = 0;
	const inputs: AnswerGenerationInput[] = [];
	const deps = {
		queryEmbeddingClients: {
			["text_dense"]: {
				embedQuery: async () => {
					queries++;
					return ok({ vector: [1] });
				},
			},
		},
		vectorStore: {
			search: async () => ok([]),
			searchSparse: async () => ok([{ id: "raw", payload: item, score: 1 }]),
		},
		eventRepo: { create: async () => ok({}) },
		graphStore: {
			getDocumentSubgraph: async () =>
				ok({
					nodes: [
						{ id: "1", type: "Highlight", documentId: "calendar", text: "Monday meeting" },
						{ id: "2", type: "Chunk", documentId: "other", text: "Out of scope" },
						{ type: "Concept", name: "Plans" },
					],
				}),
		},
		llmClient: {
			generateAnswer: async (input: AnswerGenerationInput) => {
				inputs.push(input);
				return ok({
					answer: "Meeting [S2]",
					citations: [{ source: "S2", text: "Monday meeting" }],
					followUpQuestions: [],
					confidence: 0.99,
				});
			},
		},
	} as unknown as QueryDeps;
	const results = await search({ query: "project launch" }, deps);
	expect(results.ok && results.value.items.length).toBe(1);
	const answer = await ask({ question: "project launch", contextDocumentIds: ["calendar"] }, deps);
	expect(queries).toBe(2);
	expect(inputs[0]?.contexts.map((c) => c.text)).toEqual([item.text, "Monday meeting"]);
	expect(inputs[0]?.relatedConcepts).toEqual(["Plans"]);
	expect(answer.ok && answer.value.verified).toBe(true);
});
test("citation numbering follows first use and rejects fabricated inline quotations", () => {
	const evidence = verifyAnswer(
		"“Friday” [S1]\n“morning” [S2]\nMorning [S2]",
		[
			{ source: "S1", text: "Monday", sourceUrl: null },
			{ source: "S2", text: "morning", sourceUrl: null },
		],
		[item, { ...item, text: "Tuesday morning", startSec: 0, documentId: "media" }],
	);
	expect(evidence.answer).toBe("“morning” [1]\n\nMorning [1]");
	expect(evidence.citations).toHaveLength(1);
	expect(evidence.citations[0]?.startSec).toBe(0);
	expect(evidence.confidence).toBeCloseTo(2 / 3);
});
