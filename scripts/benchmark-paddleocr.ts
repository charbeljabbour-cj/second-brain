/** Read-only production benchmark: PaddleOCR PP-StructureV3 vs stored Reducto output. */
import type { DocumentParseResult } from "@my-second-brain/app/ports/document-parser";
import {
	createDatabase,
	createDocumentRepository,
	createPaddleOcrClient,
	createSourceAssetRepository,
} from "@my-second-brain/clients";
import { benchmarkDocumentParser } from "../services/worker/src/document-parsing/benchmark.ts";
import { resolveDocumentInputForDocling } from "../services/worker/src/inngest/functions/process-document.ts";

const databaseUrl = process.env["POSTGRES_URL"];
const paddleOcrUrl = process.env["PADDLEOCR_URL"];
if (databaseUrl === undefined || paddleOcrUrl === undefined) {
	throw new Error("POSTGRES_URL and PADDLEOCR_URL are required");
}

const requestedIds = process.argv
	.find((arg) => arg.startsWith("--ids="))
	?.slice("--ids=".length)
	.split(",")
	.map((id) => id.trim())
	.filter(Boolean);
const requestedLimit = Number.parseInt(
	process.argv.find((arg) => arg.startsWith("--limit="))?.slice("--limit=".length) ?? "3",
	10,
);
if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 10) {
	throw new Error("--limit must be an integer from 1 through 10");
}

const db = createDatabase({ url: databaseUrl });
const documents = createDocumentRepository(db);
const assets = createSourceAssetRepository(db);
const parser = createPaddleOcrClient({ baseUrl: paddleOcrUrl });
const listed = await documents.findAll(
	{ limit: 60, offset: 0 },
	{ modality: "document", processingStatus: "completed" },
);
if (!listed.ok) throw new Error(`Could not list completed documents: ${listed.error.message}`);
console.error(`[paddleocr-benchmark] scanning ${listed.value.items.length} completed documents`);

const candidates = [];
for (const document of listed.value.items) {
	if (requestedIds !== undefined && !requestedIds.includes(document.id)) continue;
	if (document.content === null || document.url === null) continue;
	const documentAssets = await assets.findAssetsByDocumentId(document.id);
	if (!documentAssets.ok) continue;
	const reductoAssets = documentAssets.value.filter((asset) => asset.provider === "reducto");
	if (reductoAssets.length > 0) candidates.push({ document, assets: reductoAssets });
}

const selected =
	requestedIds !== undefined
		? candidates
		: [...candidates]
				.sort((left, right) => right.assets.length - left.assets.length)
				.slice(0, requestedLimit);
const results = [];
for (const { document, assets: baselineAssets } of selected) {
	console.error(`[paddleocr-benchmark] ${document.id}: resolving source`);
	const source = await resolveDocumentInputForDocling({
		documentId: document.id,
		documentUrl: document.url,
		format: "pdf",
		...(process.env["READWISE_TOKEN"] !== undefined && {
			readwiseToken: process.env["READWISE_TOKEN"],
		}),
	});
	if (!source.ok) {
		results.push({ documentId: document.id, title: document.title, error: source.error });
		continue;
	}

	console.error(`[paddleocr-benchmark] ${document.id}: parsing`);
	const parsed = await parser.parse(source.value, {
		chunkMode: "variable",
		chunkSize: 400,
		tableFormat: "md",
		returnImages: ["figure", "table"],
		returnPageImages: false,
	});
	if (!parsed.ok) {
		results.push({ documentId: document.id, title: document.title, error: parsed.error });
		continue;
	}

	const metadata = (document.modalityMetadata ?? {}) as Record<string, unknown>;
	const pageCount = typeof metadata["pageCount"] === "number" ? metadata["pageCount"] : 0;
	const metrics = benchmarkDocumentParser(
		{
			content: document.content,
			pageCount,
			figureCount: baselineAssets.filter((asset) => asset.assetType === "figure").length,
			tableCount: baselineAssets.filter((asset) => asset.assetType === "table").length,
		},
		parsed.value,
	);
	results.push({
		documentId: document.id,
		title: document.title,
		baselineAssetCount: baselineAssets.length,
		metrics,
		structuredTableCount: countStructuredTables(parsed.value),
	});
}

console.log("PADDLEOCR_BENCHMARK_JSON_START");
console.log(
	JSON.stringify(
		{
			runAt: new Date().toISOString(),
			parser: "paddleocr-3.7.0-pp-structure-v3-cpu-m960",
			selectedCount: selected.length,
			passedCount: results.filter(
				(result) => "metrics" in result && result.metrics !== undefined && result.metrics.passed,
			).length,
			results,
		},
		null,
		2,
	),
);
console.log("PADDLEOCR_BENCHMARK_JSON_END");

function countStructuredTables(parsed: DocumentParseResult): number {
	return parsed.chunks
		.flatMap((chunk) => [...chunk.blocks])
		.filter((block) => block.type === "Table" && block.table !== undefined).length;
}
