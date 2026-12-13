import { expect, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared";
import type { ILLMClient } from "../../ports/llm.ts";
import { InMemoryEvalRepository } from "../repository.ts";
import { runEvaluation } from "../runner.ts";
import { createSampleTestSuite } from "../samples.ts";

function setup() {
	const repository = new InMemoryEvalRepository();
	const sample = createSampleTestSuite().answerTests[0];
	if (!sample) throw new Error("Missing sample");
	repository.createSuite("test", "Counting");
	repository.addAnswerTest("test", sample);
	return repository;
}
test("evaluation counts each reply once and resolves passage keys to source documents", async () => {
	const repository = setup();
	const llmClient = {
		generateAnswer: async () =>
			ok({
				answer: "Deep work [S1]",
				citations: [
					{
						source: "S1",
						sourceUrl: null,
						text: "Deep work is the ability to focus without distraction on a cognitively demanding task.",
					},
				],
				followUpQuestions: [],
				confidence: 0.9,
				model: "test",
				usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
			}),
	} as unknown as ILLMClient;
	const result = await runEvaluation("test", { repository, llmClient });
	if (!result.ok) throw new Error(result.error.message);
	expect(result.value.aggregateMetrics?.totalTests).toBe(1);
	expect(result.value.answerResults[0]?.citationResults?.[0]?.found).toBe(true);
	expect(result.value.aggregateMetrics?.usage.totalTokens).toBe(20);
});
test("a failed provider call cannot be silently skipped", async () => {
	const repository = setup();
	const llmClient = {
		generateAnswer: async () => err({ code: "LLM_FAILURE", message: "Unavailable" }),
	} as unknown as ILLMClient;
	const result = await runEvaluation("test", { repository, llmClient });
	expect(result.ok).toBe(false);
});
