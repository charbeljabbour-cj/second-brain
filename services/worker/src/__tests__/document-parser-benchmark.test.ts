import { describe, expect, test } from "bun:test";
import { benchmarkDocumentParser } from "../document-parsing/benchmark.ts";

describe("benchmarkDocumentParser", () => {
	test("passes equivalent normalized extraction", () => {
		const result = benchmarkDocumentParser(
			{
				content: "Revenue increased by twenty percent.",
				pageCount: 2,
				figureCount: 1,
				tableCount: 1,
			},
			{
				provider: "docling",
				providerVersion: "test",
				jobId: "job",
				durationSec: 1,
				pageCount: 2,
				chunks: [
					{
						content: "Revenue increased by twenty percent.",
						blocks: [
							{ type: "Figure", content: "chart" },
							{ type: "Table", content: "table" },
						],
					},
				],
			},
		);
		expect(result.passed).toBe(true);
		expect(result.textRecall).toBe(1);
		expect(result.figureRecall).toBe(1);
	});

	test("reports material extraction regressions", () => {
		const result = benchmarkDocumentParser(
			{
				content: "one two three four five six seven eight nine ten",
				pageCount: 3,
				figureCount: 2,
				tableCount: 1,
			},
			{
				provider: "docling",
				providerVersion: "test",
				jobId: "job",
				durationSec: 1,
				pageCount: 2,
				chunks: [{ content: "one two", blocks: [] }],
			},
		);
		expect(result.passed).toBe(false);
		expect(result.failures).toEqual(
			expect.arrayContaining([
				expect.stringContaining("text recall"),
				expect.stringContaining("page count"),
				expect.stringContaining("figure recall"),
			]),
		);
	});
});
