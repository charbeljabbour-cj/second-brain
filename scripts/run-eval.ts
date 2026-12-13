#!/usr/bin/env bun
import { createLLMClient } from "../packages/clients/src/openrouter/index.ts";
import { getRequiredEnv } from "../packages/shared/src/env.ts";
/**
 * LLM Evaluation CLI
 *
 * Run LLM evaluations from the command line.
 *
 * Usage:
 *   bun scripts/run-eval.ts [options]
 *
 * Options:
 *   --suite <path>    Path to test suite JSON file
 *   --sample          Use sample test suite instead of loading from file
 *   --model <name>    Model to evaluate (default: gpt-4.1-mini)
 *   --category <cat>  Only run tests in this category (can repeat)
 *   --test <id>       Only run test with this ID (can repeat)
 *   --output <path>   Path to save results JSON
 *   --verbose         Show detailed progress
 *   --help            Show this help message
 *
 * Examples:
 *   bun scripts/run-eval.ts --sample --verbose
 *   bun scripts/run-eval.ts --suite ./tests/eval-suite.json --model gpt-4.1
 *   bun scripts/run-eval.ts --sample --category article --output ./results.json
 */

import { parseArgs } from "node:util";
import { isErr } from "@my-second-brain/shared";
import {
	type EvalProgress,
	InMemoryEvalRepository,
	createSampleTestSuite,
	generateEvalSummary,
	runEvaluation,
} from "../packages/app/src/evaluation/index.ts";

import { type Result, err, ok } from "@my-second-brain/shared";
// For now, we'll create a mock LLM client for demonstration
// In production, you would use the real OpenRouter client
import type {
	AnswerGenerationResult,
	ILLMClient,
	LLMError,
	ProposalGenerationResult,
} from "../packages/app/src/ports/llm.ts";

// =============================================================================
// Mock LLM Client (for testing the harness itself)
// =============================================================================

function createMockLLMClient(): ILLMClient {
	return {
		async generate() {
			return err({ code: "LLM_FAILURE", message: "Not implemented" } as LLMError);
		},

		async generateJSON() {
			return err({ code: "LLM_FAILURE", message: "Not implemented" } as LLMError);
		},

		async generateProposals(input): Promise<Result<ProposalGenerationResult, LLMError>> {
			// Generate mock proposals based on content
			// In production, this would call OpenRouter
			const sentences = input.content.split(/[.!?]+/).filter((s) => s.trim().length > 20);
			const candidates = sentences.slice(0, 3).map((text) => ({
				text: text.trim(),
				rationale: "Mock rationale",
				confidence: 0.8,
				suggestedTags: ["mock-tag"],
				suggestedConcepts: ["mock-concept"],
				isSummary: false,
			}));

			return ok({
				candidates,
				suggestedTags: ["mock-tag"],
				model: "mock-model",
				usage: {
					promptTokens: 100,
					completionTokens: 50,
					totalTokens: 150,
					cost: 0,
				},
			});
		},

		async generateAnswer(input): Promise<Result<AnswerGenerationResult, LLMError>> {
			// Generate mock answer based on contexts
			const keywords =
				input.question
					.toLowerCase()
					.match(/[\p{L}\p{N}]{4,}/gu)
					?.filter(
						(word) =>
							![
								"what",
								"when",
								"does",
								"which",
								"from",
								"this",
								"that",
								"have",
								"with",
								"where",
							].includes(word),
					) ?? [];
			const contexts = input.contexts
				.filter((c) => keywords.some((word) => c.text.toLowerCase().includes(word)))
				.slice(0, 2);
			const contextText = contexts.map((c) => c.text).join(" ");

			return ok({
				answer: !contexts.length
					? "I cannot answer because the context doesn't contain the requested details. I found no relevant information."
					: `Based on the provided context: ${contextText.substring(0, 200)}... ${contexts
							.slice(0, 2)
							.map((c) => `[${c.source}]`)
							.join(" ")}`,
				citations: contexts.map((c) => ({
					text: c.text.substring(0, 120),
					source: c.source,
					sourceUrl: c.sourceUrl,
				})),
				followUpQuestions: ["What else would you like to know?"],
				confidence: contexts.length ? 0.75 : 0,
				model: "mock-model",
				usage: {
					promptTokens: 200,
					completionTokens: 100,
					totalTokens: 300,
					cost: 0,
				},
			});
		},
	};
}

// =============================================================================
// CLI Implementation
// =============================================================================

async function main(): Promise<void> {
	const { values } = parseArgs({
		args: Bun.argv.slice(2),
		options: {
			suite: { type: "string", short: "s" },
			live: { type: "boolean" },
			sample: { type: "boolean" },
			model: { type: "string", short: "m", default: "openai/gpt-4.1-mini" },
			category: { type: "string", short: "c", multiple: true },
			test: { type: "string", short: "t", multiple: true },
			output: { type: "string", short: "o" },
			verbose: { type: "boolean", short: "v" },
			help: { type: "boolean", short: "h" },
		},
		allowPositionals: false,
	});

	if (values.help) {
		printHelp();
		process.exit(0);
	}

	const repository = new InMemoryEvalRepository();

	// Load or create test suite
	let suiteId: string;

	if (values.sample) {
		const suite = createSampleTestSuite("cli-sample");
		repository.createSuite(suite.id, suite.name, suite.description);

		// Copy tests to the created suite
		const repoSuite = repository.getSuite(suite.id);
		if (isErr(repoSuite) || !repoSuite.value) {
			console.error("Failed to create sample suite");
			process.exit(1);
		}

		for (const test of suite.proposalTests) {
			repository.addProposalTest(suite.id, test);
		}
		for (const test of suite.answerTests) {
			repository.addAnswerTest(suite.id, test);
		}

		suiteId = suite.id;
		console.log("📋 Loaded sample test suite");
	} else if (values.suite) {
		const loadResult = await repository.loadSuite(values.suite);
		if (isErr(loadResult)) {
			console.error(`Failed to load suite: ${loadResult.error.message}`);
			process.exit(1);
		}
		suiteId = loadResult.value.id;
		console.log(`📋 Loaded suite from ${values.suite}`);
	} else {
		console.error("Error: Must specify --suite <path> or --sample");
		console.log("Use --help for usage information");
		process.exit(1);
	}

	const llmClient = values.live
		? createLLMClient(getRequiredEnv("OPENROUTER_API_KEY"))
		: createMockLLMClient();
	console.log(
		values.live
			? "Live OpenRouter evaluation"
			: "Offline simulation. Pass --live to evaluate a model.",
	);
	// Progress callback
	const onProgress = values.verbose
		? (progress: EvalProgress) => {
				const icon = progress.status === "running" ? "🔄" : progress.passed ? "✅" : "❌";
				const duration = progress.durationMs
					? ` (${(progress.durationMs / 1000).toFixed(2)}s)`
					: "";
				console.log(
					`${icon} [${progress.phase.toUpperCase()}] ${progress.current}/${progress.total} ${progress.testName}${duration}`,
				);
			}
		: undefined;

	// Run evaluation
	const model = values.live ? values.model : "mock-model";
	console.log(`\nStarting evaluation with ${model}\n`);

	const result = await runEvaluation(
		suiteId,
		{ llmClient, repository },
		{
			model,
			...(values.category && { categories: values.category }),
			...(values.test && { testIds: values.test }),
			...(onProgress && { onProgress }),
		},
	);

	if (isErr(result)) {
		console.error(`\n❌ Evaluation failed: ${result.error.message}`);
		process.exit(1);
	}

	// Print summary
	console.log(`\n${generateEvalSummary(result.value)}`);

	// Save results if output path specified
	if (values.output) {
		await Bun.write(values.output, JSON.stringify(result.value, null, 2));
		console.log(`\n💾 Results saved to ${values.output}`);
	}

	// Exit with appropriate code
	const passRate = result.value.aggregateMetrics?.passRate ?? 0;
	process.exit(passRate >= 0.8 ? 0 : 1);
}

function printHelp(): void {
	console.log("--live uses billable OpenRouter generation. Default is offline simulation.");
	console.log(`
LLM Evaluation CLI
==================

Run LLM evaluations to test highlight extraction and Q&A quality.

USAGE:
  bun scripts/run-eval.ts [options]

OPTIONS:
  --suite, -s <path>    Path to test suite JSON file
  --sample              Use sample test suite instead of loading from file
  --model, -m <name>    Model to evaluate (default: gpt-4.1-mini)
  --category, -c <cat>  Only run tests in this category (can repeat)
  --test, -t <id>       Only run test with this ID (can repeat)
  --output, -o <path>   Path to save results JSON
  --verbose, -v         Show detailed progress
  --help, -h            Show this help message

EXAMPLES:
  # Run with sample test suite
  bun scripts/run-eval.ts --sample --verbose

  # Run with custom suite
  bun scripts/run-eval.ts --suite ./tests/eval-suite.json --model gpt-4.1

  # Filter by category and save results
  bun scripts/run-eval.ts --sample --category article --output ./results.json

TEST CATEGORIES:
  Proposal tests: article, book, podcast, tweet, pdf, highlight_quality, edge_case
  Answer tests: factual, synthesis, comparison, explanation, edge_case, multi_source
`);
}

// Run the CLI
main().catch((e) => {
	console.error("Fatal error:", e);
	process.exit(1);
});
