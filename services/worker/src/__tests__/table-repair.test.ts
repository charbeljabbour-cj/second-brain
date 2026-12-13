import { describe, expect, test } from "bun:test";
import type { DocumentParseResult } from "@my-second-brain/app/ports/document-parser";
import { ok } from "@my-second-brain/shared";
import { repairDocumentTables } from "../document-parsing/table-repair.ts";

function parsedResult(pageText = "Revenue 2026 $10m"): DocumentParseResult {
	return {
		provider: "docling",
		providerVersion: "test",
		jobId: "job",
		durationSec: 1,
		pageCount: 1,
		chunks: [{ content: pageText, blocks: [] }],
		pages: [
			{
				page: 1,
				width: 1_000,
				height: 1_000,
				text: pageText,
				image: {
					kind: "inline",
					bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
					contentType: "image/png",
				},
			},
		],
	};
}

function analyzer(value = "$10m") {
	return {
		analyzePage: async () =>
			ok({
				model: "vision-test",
				finishReason: "stop",
				promptTokens: 10,
				completionTokens: 20,
				totalTokens: 30,
				response: {
					tables: [
						{
							title: "Revenue",
							bbox: { left: 0.1, top: 0.2, width: 0.8, height: 0.4 },
							rowCount: 2,
							columnCount: 2,
							cells: [
								{
									text: "Revenue",
									rowStart: 0,
									rowEnd: 1,
									columnStart: 0,
									columnEnd: 2,
									columnHeader: true,
									rowHeader: false,
								},
								{
									text: "2026",
									rowStart: 1,
									rowEnd: 2,
									columnStart: 0,
									columnEnd: 1,
									columnHeader: false,
									rowHeader: true,
								},
								{
									text: value,
									rowStart: 1,
									rowEnd: 2,
									columnStart: 1,
									columnEnd: 2,
									columnHeader: false,
									rowHeader: false,
								},
							],
							confidence: 0.95,
						},
					],
					abstentionReason: "",
				},
			}),
	};
}

describe("repairDocumentTables", () => {
	test("accepts grounded schema-valid tables and preserves spans", async () => {
		const outcome = await repairDocumentTables({
			result: parsedResult(),
			analyzer: analyzer(),
			model: "vision-test",
			pageNumbers: [1],
		});
		expect(outcome.acceptedTables).toBe(1);
		expect(outcome.totalTokens).toBe(30);
		expect(outcome.diagnostics[0]).toMatchObject({ status: "accepted", finishReason: "stop" });
		const block = outcome.result.chunks.flatMap((chunk) => [...chunk.blocks])[0];
		expect(block?.table?.cells[0]?.columnSpan).toBe(2);
		expect(block?.bbox).toMatchObject({ page: 1, left: 100, top: 200 });
	});

	test("rejects unsupported numeric values", async () => {
		const outcome = await repairDocumentTables({
			result: parsedResult(),
			analyzer: analyzer("$99m"),
			model: "vision-test",
			pageNumbers: [1],
		});
		expect(outcome.acceptedTables).toBe(0);
		expect(outcome.diagnostics[0]).toMatchObject({ status: "rejected" });
		expect(outcome.diagnostics[0]?.reason).toContain("numeric values");
	});
});
