/** Read-only production benchmark: Docling variants + grounded vision repair vs stored Reducto output. */
import { resolveAiModelForTask } from "@my-second-brain/app";
import type {
	DocumentParseResult,
	DocumentParserOptions,
} from "@my-second-brain/app/ports/document-parser";
import {
	createAiModelSettingsRepository,
	createDatabase,
	createDoclingClient,
	createDocumentRepository,
	createSourceAssetRepository,
	createTableVisionClient,
} from "@my-second-brain/clients";
import { benchmarkDocumentParser } from "../services/worker/src/document-parsing/benchmark.ts";
import {
	type TableRepairDiagnostic,
	repairDocumentTables,
} from "../services/worker/src/document-parsing/table-repair.ts";
import { resolveDocumentInputForDocling } from "../services/worker/src/inngest/functions/process-document.ts";

interface BenchmarkVariant {
	readonly id: string;
	readonly options: DocumentParserOptions;
	readonly repairTables: boolean;
}

const variants: Record<string, BenchmarkVariant> = {
	s0: {
		id: "s0-heron-v1-matching",
		options: { tableCellMatching: true },
		repairTables: false,
	},
	s1: {
		id: "s1-heron-v1-no-matching",
		options: { tableCellMatching: false },
		repairTables: false,
	},
	s2: {
		id: "s2-egret-v1-matching",
		options: { layoutPreset: "layout_egret_large", tableCellMatching: true },
		repairTables: false,
	},
	s3: {
		id: "s3-egret-v1-no-matching",
		options: { layoutPreset: "layout_egret_large", tableCellMatching: false },
		repairTables: false,
	},
	t1: {
		id: "t1-egret-tableformer-v2",
		options: {
			layoutPreset: "layout_egret_large",
			tableStructurePreset: "tableformer_v2",
			tableCellMatching: true,
		},
		repairTables: false,
	},
	o1: {
		id: "o1-heron-v1-forced-ocr",
		options: { tableCellMatching: true, doOcr: true, forceOcr: true },
		repairTables: false,
	},
	c0: {
		id: "c0-heron-v1-grounded-vision",
		options: { tableCellMatching: true },
		repairTables: true,
	},
	c1: {
		id: "c1-heron-v1-forced-ocr-grounded-vision",
		options: { tableCellMatching: true, doOcr: true, forceOcr: true },
		repairTables: true,
	},
};

const databaseUrl = process.env["POSTGRES_URL"];
const doclingUrl = process.env["DOCLING_URL"];
const openRouterApiKey = process.env["OPENROUTER_API_KEY"];
if (databaseUrl === undefined || doclingUrl === undefined || openRouterApiKey === undefined) {
	throw new Error("POSTGRES_URL, DOCLING_URL, and OPENROUTER_API_KEY are required");
}

const requestedVariantIds = process.argv
	.find((arg) => arg.startsWith("--variants="))
	?.slice("--variants=".length)
	.split(",")
	.map((value) => value.trim().toLocaleLowerCase())
	.filter(Boolean) ?? ["s0", "s1", "c0"];
const selectedVariants = requestedVariantIds.map((id) => {
	const variant = variants[id];
	if (variant === undefined) {
		throw new Error(
			`Unknown Docling benchmark variant ${id}. Expected: ${Object.keys(variants).join(", ")}`,
		);
	}
	return variant;
});
const needsVisionRepair = selectedVariants.some((variant) => variant.repairTables);

const db = createDatabase({ url: databaseUrl });
const documents = createDocumentRepository(db);
const assets = createSourceAssetRepository(db);
const settings = createAiModelSettingsRepository(db);
const parser = createDoclingClient({
	baseUrl: doclingUrl,
	...(process.env["DOCLING_API_KEY"] !== undefined && {
		apiKey: process.env["DOCLING_API_KEY"],
	}),
});
const tableVision = createTableVisionClient({ apiKey: openRouterApiKey });
const benchmarkScanLimit = 60;
const assetLookupBatchSize = 10;
const visionModel = await resolveAiModelForTask("image_vision_analysis", {
	aiModelSettingsRepo: settings,
});

const requestedIds = process.argv
	.find((arg) => arg.startsWith("--ids="))
	?.slice("--ids=".length)
	.split(",")
	.map((id) => id.trim())
	.filter(Boolean);

const listed = await documents.findAll(
	{ limit: benchmarkScanLimit, offset: 0 },
	{ modality: "document", processingStatus: "completed" },
);
if (!listed.ok) throw new Error(`Could not list completed documents: ${listed.error.message}`);
console.error(`[docling-benchmark] scanning ${listed.value.items.length} completed documents`);

const candidates = [];
for (let offset = 0; offset < listed.value.items.length; offset += assetLookupBatchSize) {
	const batch = listed.value.items.slice(offset, offset + assetLookupBatchSize);
	const batchCandidates = await Promise.all(
		batch.map(async (document) => {
			if (requestedIds !== undefined && !requestedIds.includes(document.id)) return undefined;
			if (document.content === null || document.url === null) return undefined;
			const documentAssets = await assets.findAssetsByDocumentId(document.id);
			if (!documentAssets.ok) return undefined;
			const reductoAssets = documentAssets.value.filter((asset) => asset.provider === "reducto");
			return reductoAssets.length === 0 ? undefined : { document, assets: reductoAssets };
		}),
	);
	for (const candidate of batchCandidates) if (candidate !== undefined) candidates.push(candidate);
}

const selected =
	requestedIds !== undefined
		? candidates
		: [...candidates].sort((left, right) => right.assets.length - left.assets.length).slice(0, 3);

const results = [];
for (const { document, assets: baselineAssets } of selected) {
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

	const documentResults = [];
	let control: DocumentParseResult | undefined;
	for (const variant of selectedVariants) {
		console.error(`[docling-benchmark] ${document.id}: running ${variant.id}`);
		let parsed = variant.repairTables ? control : undefined;
		if (parsed === undefined) {
			const isReusableControl = variant.id === variants["s0"]?.id && needsVisionRepair;
			const parseResult = await parser.parse(source.value, {
				chunkMode: "variable",
				chunkSize: 400,
				tableFormat: "md",
				returnImages: ["figure", "table"],
				returnPageImages: variant.repairTables || isReusableControl,
				...variant.options,
			});
			if (!parseResult.ok) {
				documentResults.push({ variant: variant.id, error: parseResult.error });
				continue;
			}
			parsed = parseResult.value;
			if (variant.id === variants["s0"]?.id) control = parsed;
		}

		let repairDiagnostics: readonly TableRepairDiagnostic[] | undefined;
		let repairTokens = 0;
		if (variant.repairTables) {
			const baselineTablePages = baselineAssets
				.filter((asset) => asset.assetType === "table" && asset.pageNumber !== null)
				.map((asset) => asset.pageNumber)
				.filter((page): page is number => page !== null);
			const repaired = await repairDocumentTables({
				result: parsed,
				analyzer: tableVision,
				model: visionModel,
				...(baselineTablePages.length > 0 && { pageNumbers: baselineTablePages }),
			});
			parsed = repaired.result;
			repairDiagnostics = repaired.diagnostics;
			repairTokens = repaired.totalTokens;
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
			parsed,
		);
		documentResults.push({
			variant: variant.id,
			metrics,
			structuredTableCount: parsed.chunks
				.flatMap((chunk) => [...chunk.blocks])
				.filter((block) => block.type === "Table" && block.table !== undefined).length,
			repairTokens,
			...(repairDiagnostics !== undefined && { repairDiagnostics }),
		});
	}
	results.push({
		documentId: document.id,
		title: document.title,
		baselineAssetCount: baselineAssets.length,
		variants: documentResults,
	});
}

console.log("DOCLING_BENCHMARK_JSON_START");
console.log(
	JSON.stringify(
		{
			runAt: new Date().toISOString(),
			parser: "docling-serve-v1.30.0-cpu-experiments",
			visionModel,
			variants: selectedVariants.map((variant) => variant.id),
			selectedCount: selected.length,
			results,
		},
		null,
		2,
	),
);
console.log("DOCLING_BENCHMARK_JSON_END");
