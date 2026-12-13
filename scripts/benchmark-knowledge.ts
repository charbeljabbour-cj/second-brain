/** Generate a local, reviewable corpus benchmark or execute it against the configured pipeline. */
import { parseArgs } from "node:util";
import { z } from "zod";
import { ask } from "../packages/app/src/use-cases/query.ts";
import { createRealDependencies } from "../services/api/src/index.ts";
const cases = z
	.array(
		z.object({
			question: z.string().min(1).max(1000),
			documents: z.array(z.string().min(1)).min(1),
			terms: z.array(z.string()).default([]),
		}),
	)
	.min(1)
	.max(100);
const { values } = parseArgs({
	args: Bun.argv.slice(2),
	options: {
		prepare: { type: "boolean" },
		live: { type: "boolean" },
		suite: { type: "string" },
		output: { type: "string" },
		mode: { type: "string", default: "quick" },
		model: { type: "string" },
	},
});
if (!values.suite || !!values.prepare === !!values.live)
	throw new Error(
		"Use --prepare --suite /private/path.json or --live --suite /private/path.json [--mode research] [--model provider/model] [--output report.json]",
	);
const mode = z.enum(["quick", "research", "compare", "explore"]).parse(values.mode);
const { deps, close } = createRealDependencies();
try {
	if (values.prepare) {
		if (await Bun.file(values.suite).exists())
			throw new Error("Choose a new suite path to avoid overwriting reviewed questions.");
		const topics = await deps.synthesisRepo.findTopicPages({ limit: 100, offset: 0 });
		if (!topics.ok) throw new Error(topics.error.message);
		const draft = [];
		for (const { page } of topics.value.items) {
			const detail = await deps.synthesisRepo.findTopicPageById(page.id);
			if (!detail.ok) throw new Error(detail.error.message);
			const documents = [
				...new Set(detail.value?.claims.flatMap((c) => c.evidence.map((e) => e.documentId)) ?? []),
			];
			if (documents.length)
				draft.push({
					question: `What does my library say about ${page.title}?`,
					documents,
					terms: [],
				});
		}
		await Bun.write(values.suite, JSON.stringify(cases.parse(draft), null, 2), { mode: 0o600 });
	} else {
		const suite = cases.parse(await Bun.file(values.suite).json());
		const rows = [];
		for (const [index, item] of suite.entries()) {
			const start = performance.now();
			const result = await ask(
				{
					question: item.question,
					mode,
					multimodal: mode !== "quick",
					expandGraph: mode !== "quick",
					enablePlanner: mode === "research" || mode === "compare",
					enableExpansion: mode === "explore",
				},
				{
					...deps,
					eventRepo: {
						...deps.eventRepo,
						create: async (event) => ({
							ok: true,
							value: {
								correlationId: null,
								causationId: null,
								...event,
								id: "benchmark",
								createdAt: new Date(),
								processedAt: null,
							},
						}),
					},
					...(values.model && {
						aiModelSettingsRepo: {
							...deps.aiModelSettingsRepo,
							findByTaskKey: async (key) =>
								key === "answer_generation"
									? {
											ok: true,
											value: {
												id: "benchmark",
												createdAt: new Date(),
												taskKey: key,
												modelId: values.model ?? "",
												updatedAt: new Date(),
											},
										}
									: deps.aiModelSettingsRepo.findByTaskKey(key),
						},
					}),
				},
			);
			const ms = Math.round(performance.now() - start);
			if (!result.ok) {
				rows.push({ index, ms, error: result.error.code });
				continue;
			}
			const a = result.value;
			const recall = (ids: readonly string[]) =>
				item.documents.filter((id) => ids.includes(id)).length / item.documents.length;
			rows.push({
				index,
				ms,
				model: a.model,
				recall: recall(a.retrievalIds),
				citationRecall: recall(a.citations.map((c) => c.documentId)),
				verified: a.verified,
				omitted: a.omitted,
				sources: new Set(a.citations.map((c) => c.documentId)).size,
				missingTerms: item.terms.filter((t) => !a.answer.toLowerCase().includes(t.toLowerCase())),
				answerTokens: a.usage.totalTokens,
				answerCost: a.usage.cost ?? null,
			});
		}
		const report = JSON.stringify({ mode, rows }, null, 2);
		if (values.output) await Bun.write(values.output, report);
		else process.stdout.write(report);
		if (rows.some((r) => "error" in r || !r.verified || r.missingTerms.length || !r.citationRecall))
			process.exitCode = 1;
	}
} finally {
	await close();
}
