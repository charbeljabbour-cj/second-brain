import type {
	DocumentBlock,
	DocumentChunk,
	DocumentPageImage,
	DocumentParseResult,
	DocumentTableData,
} from "@my-second-brain/app/ports/document-parser";
import type { TableRepairTable, TableVisionResult } from "@my-second-brain/clients";
import type { Result } from "@my-second-brain/shared";
import sharp from "sharp";

const minimumConfidence = 0.7;
const minimumTokenCoverage = 0.7;

export interface TableRepairAnalyzer {
	analyzePage(input: {
		readonly imageBase64: string;
		readonly mimeType: string;
		readonly pageText: string;
		readonly model: string;
	}): Promise<Result<TableVisionResult, { readonly code: string; readonly message: string }>>;
}

export interface TableRepairDiagnostic {
	readonly page: number;
	readonly status: "accepted" | "abstained" | "rejected" | "failed" | "skipped";
	readonly detected: number;
	readonly accepted: number;
	readonly finishReason?: string;
	readonly reason?: string;
}

export interface TableRepairOutcome {
	readonly result: DocumentParseResult;
	readonly diagnostics: readonly TableRepairDiagnostic[];
	readonly acceptedTables: number;
	readonly totalTokens: number;
}

function tokens(value: string): readonly string[] {
	return value.toLocaleLowerCase().match(/[\p{L}\p{N}]+(?:[.,:/-][\p{L}\p{N}]+)*/gu) ?? [];
}

function numericTokens(value: string): readonly string[] {
	return value.match(/[-+]?\d[\d,.]*(?:%|[a-z]{1,3})?/giu) ?? [];
}

function tokenCoverage(candidate: string, evidence: string): number {
	const expected = tokens(candidate);
	if (expected.length === 0) return 1;
	const available = new Map<string, number>();
	for (const token of tokens(evidence)) available.set(token, (available.get(token) ?? 0) + 1);
	let matched = 0;
	for (const token of expected) {
		const remaining = available.get(token) ?? 0;
		if (remaining <= 0) continue;
		matched++;
		available.set(token, remaining - 1);
	}
	return matched / expected.length;
}

function supportedNumbers(candidate: string, evidence: string): boolean {
	const haystack = new Set(numericTokens(evidence).map((value) => value.toLocaleLowerCase()));
	return numericTokens(candidate).every((value) => haystack.has(value.toLocaleLowerCase()));
}

function validTable(table: TableRepairTable, evidence: string): string | undefined {
	if (table.confidence < minimumConfidence)
		return `confidence ${table.confidence.toFixed(3)} is below ${minimumConfidence}`;
	if (table.bbox.left + table.bbox.width > 1.001 || table.bbox.top + table.bbox.height > 1.001) {
		return "bounding box extends outside the page";
	}
	for (const cell of table.cells) {
		if (
			cell.rowEnd <= cell.rowStart ||
			cell.columnEnd <= cell.columnStart ||
			cell.rowEnd > table.rowCount ||
			cell.columnEnd > table.columnCount
		) {
			return "cell spans are inconsistent with table dimensions";
		}
	}
	const content = table.cells.map((cell) => cell.text).join(" ");
	if (!supportedNumbers(content, evidence))
		return "one or more numeric values lack parser/OCR support";
	const coverage = tokenCoverage(content, evidence);
	if (coverage < minimumTokenCoverage) {
		return `grounding token coverage ${coverage.toFixed(3)} is below ${minimumTokenCoverage}`;
	}
	return undefined;
}

function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function tableGrid(table: TableRepairTable): readonly (readonly string[])[] {
	const grid = Array.from({ length: table.rowCount }, () =>
		Array<string>(table.columnCount).fill(""),
	);
	for (const cell of table.cells) {
		const row = grid[cell.rowStart];
		if (row !== undefined) row[cell.columnStart] = cell.text;
	}
	return grid;
}

function tableMarkdown(table: TableRepairTable): string {
	const grid = tableGrid(table);
	const escaped = grid.map((row) => row.map((value) => value.replaceAll("|", "\\|")));
	const header = escaped[0] ?? [];
	return [
		`| ${header.join(" | ")} |`,
		`| ${header.map(() => "---").join(" | ")} |`,
		...escaped.slice(1).map((row) => `| ${row.join(" | ")} |`),
	].join("\n");
}

function tableCellHtml(cell: TableRepairTable["cells"][number]): string {
	const tag = cell.columnHeader || cell.rowHeader ? "th" : "td";
	const rowSpan = cell.rowEnd - cell.rowStart;
	const columnSpan = cell.columnEnd - cell.columnStart;
	return `<${tag}${rowSpan > 1 ? ` rowspan="${rowSpan}"` : ""}${columnSpan > 1 ? ` colspan="${columnSpan}"` : ""}>${escapeHtml(cell.text)}</${tag}>`;
}

function tableHtml(table: TableRepairTable): string {
	const byOrigin = new Map(
		table.cells.map((cell) => [`${cell.rowStart}:${cell.columnStart}`, cell] as const),
	);
	const rows: string[] = [];
	for (let row = 0; row < table.rowCount; row++) {
		const cells: string[] = [];
		for (let column = 0; column < table.columnCount; column++) {
			const cell = byOrigin.get(`${row}:${column}`);
			if (cell === undefined) continue;
			cells.push(tableCellHtml(cell));
		}
		rows.push(`<tr>${cells.join("")}</tr>`);
	}
	return `<table>${rows.join("")}</table>`;
}

function toTableData(table: TableRepairTable): DocumentTableData {
	return {
		rowCount: table.rowCount,
		columnCount: table.columnCount,
		cells: table.cells.map((cell) => ({
			text: cell.text,
			rowStart: cell.rowStart,
			rowEnd: cell.rowEnd,
			columnStart: cell.columnStart,
			columnEnd: cell.columnEnd,
			rowSpan: cell.rowEnd - cell.rowStart,
			columnSpan: cell.columnEnd - cell.columnStart,
			columnHeader: cell.columnHeader,
			rowHeader: cell.rowHeader,
		})),
		markdown: tableMarkdown(table),
		html: tableHtml(table),
	};
}

async function cropTableImage(page: DocumentPageImage, table: TableRepairTable) {
	if (page.image?.kind !== "inline") return page.image;
	try {
		const metadata = await sharp(page.image.bytes).metadata();
		if (metadata.width === undefined || metadata.height === undefined) return page.image;
		const left = Math.max(0, Math.floor(table.bbox.left * metadata.width));
		const top = Math.max(0, Math.floor(table.bbox.top * metadata.height));
		const width = Math.min(
			metadata.width - left,
			Math.max(1, Math.ceil(table.bbox.width * metadata.width)),
		);
		const height = Math.min(
			metadata.height - top,
			Math.max(1, Math.ceil(table.bbox.height * metadata.height)),
		);
		const bytes = await sharp(page.image.bytes)
			.extract({ left, top, width, height })
			.png()
			.toBuffer();
		return { kind: "inline" as const, bytes: new Uint8Array(bytes), contentType: "image/png" };
	} catch {
		return page.image;
	}
}

function candidatePages(result: DocumentParseResult, requested?: readonly number[]) {
	const requestedSet = requested === undefined ? undefined : new Set(requested);
	const existingTablePages = new Set(
		result.chunks
			.flatMap((chunk) => [...chunk.blocks])
			.filter((block) => block.type === "Table")
			.map((block) => block.bbox?.page)
			.filter((page): page is number => page !== undefined),
	);
	return (result.pages ?? []).filter((page) => {
		if (requestedSet !== undefined) return requestedSet.has(page.page);
		if (existingTablePages.has(page.page)) return true;
		const numericLines = page.text
			.split(/\r?\n/)
			.filter((line) => numericTokens(line).length >= 2).length;
		return numericLines >= 3 || /\t| {3,}/.test(page.text);
	});
}

function evidenceForPage(result: DocumentParseResult, page: DocumentPageImage): string {
	const tableText = result.chunks
		.flatMap((chunk) => [...chunk.blocks])
		.filter((block) => block.type === "Table" && block.bbox?.page === page.page)
		.map((block) => block.table?.cells.map((cell) => cell.text).join(" ") ?? block.content)
		.join("\n");
	return `${page.text}\n${tableText}`.trim();
}

function overlapsExisting(block: DocumentBlock, existing: DocumentBlock): boolean {
	const blockBox = block.bbox;
	const existingBox = existing.bbox;
	if (blockBox === undefined || existingBox === undefined || blockBox.page !== existingBox.page) {
		return false;
	}
	const left = Math.max(blockBox.left, existingBox.left);
	const top = Math.max(blockBox.top, existingBox.top);
	const right = Math.min(blockBox.left + blockBox.width, existingBox.left + existingBox.width);
	const bottom = Math.min(blockBox.top + blockBox.height, existingBox.top + existingBox.height);
	const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
	const smallest = Math.min(
		blockBox.width * blockBox.height,
		existingBox.width * existingBox.height,
	);
	return smallest > 0 && intersection / smallest >= 0.5;
}

function mergeRepairedTables(
	result: DocumentParseResult,
	repaired: readonly DocumentBlock[],
): DocumentParseResult {
	const unmatched = [...repaired];
	const chunks: DocumentChunk[] = result.chunks.map((chunk) => ({
		...chunk,
		blocks: chunk.blocks.map((block) => {
			if (block.type !== "Table") return block;
			const index = unmatched.findIndex((candidate) => overlapsExisting(candidate, block));
			if (index < 0) return block;
			const candidate = unmatched.splice(index, 1)[0];
			if (candidate === undefined) return block;
			const existingCells = block.table?.cells.length ?? 0;
			const candidateCells = candidate.table?.cells.length ?? 0;
			return candidateCells >= existingCells ? candidate : block;
		}),
	}));
	for (const block of unmatched)
		chunks.push({ content: block.content, embed: block.content, blocks: [block] });
	return { ...result, chunks };
}

async function repairedBlock(input: {
	readonly table: TableRepairTable;
	readonly index: number;
	readonly page: DocumentPageImage;
	readonly evidence: string;
}): Promise<{ readonly block?: DocumentBlock; readonly rejection?: string }> {
	const rejection = validTable(input.table, input.evidence);
	if (rejection !== undefined) return { rejection: `table ${input.index + 1}: ${rejection}` };
	const data = toTableData(input.table);
	const image = await cropTableImage(input.page, input.table);
	return {
		block: {
			type: "Table",
			content: data.markdown,
			table: data,
			confidence: input.table.confidence,
			providerItemRef: `vision-table:${input.page.page}:${input.index}`,
			bbox: {
				left: input.table.bbox.left * input.page.width,
				top: input.table.bbox.top * input.page.height,
				width: input.table.bbox.width * input.page.width,
				height: input.table.bbox.height * input.page.height,
				page: input.page.page,
			},
			...(image !== undefined && { image }),
		},
	};
}

async function repairPage(input: {
	readonly result: DocumentParseResult;
	readonly page: DocumentPageImage;
	readonly analyzer: TableRepairAnalyzer;
	readonly model: string;
}): Promise<{
	readonly diagnostic: TableRepairDiagnostic;
	readonly blocks: readonly DocumentBlock[];
	readonly totalTokens: number;
}> {
	if (input.page.image?.kind !== "inline") {
		return {
			diagnostic: {
				page: input.page.page,
				status: "skipped",
				detected: 0,
				accepted: 0,
				reason: "page image unavailable",
			},
			blocks: [],
			totalTokens: 0,
		};
	}
	const evidence = evidenceForPage(input.result, input.page);
	const analyzed = await input.analyzer.analyzePage({
		imageBase64: Buffer.from(input.page.image.bytes).toString("base64"),
		mimeType: input.page.image.contentType,
		pageText: evidence,
		model: input.model,
	});
	if (!analyzed.ok) {
		return {
			diagnostic: {
				page: input.page.page,
				status: "failed",
				detected: 0,
				accepted: 0,
				reason: analyzed.error.message,
			},
			blocks: [],
			totalTokens: 0,
		};
	}
	const candidates = await Promise.all(
		analyzed.value.response.tables.map((table, index) =>
			repairedBlock({ table, index, page: input.page, evidence }),
		),
	);
	const blocks = candidates
		.map((candidate) => candidate.block)
		.filter((block): block is DocumentBlock => block !== undefined);
	const reasons = candidates
		.map((candidate) => candidate.rejection)
		.filter((reason): reason is string => reason !== undefined);
	if (analyzed.value.response.abstentionReason.length > 0) {
		reasons.push(analyzed.value.response.abstentionReason);
	}
	const detected = analyzed.value.response.tables.length;
	return {
		diagnostic: {
			page: input.page.page,
			status: detected === 0 ? "abstained" : blocks.length === 0 ? "rejected" : "accepted",
			detected,
			accepted: blocks.length,
			finishReason: analyzed.value.finishReason,
			...(reasons.length > 0 && { reason: reasons.join("; ") }),
		},
		blocks,
		totalTokens: analyzed.value.totalTokens,
	};
}

export async function repairDocumentTables(input: {
	readonly result: DocumentParseResult;
	readonly analyzer: TableRepairAnalyzer;
	readonly model: string;
	readonly pageNumbers?: readonly number[];
}): Promise<TableRepairOutcome> {
	const diagnostics: TableRepairDiagnostic[] = [];
	const accepted: DocumentBlock[] = [];
	let totalTokens = 0;
	for (const page of candidatePages(input.result, input.pageNumbers)) {
		const repaired = await repairPage({
			result: input.result,
			page,
			analyzer: input.analyzer,
			model: input.model,
		});
		diagnostics.push(repaired.diagnostic);
		accepted.push(...repaired.blocks);
		totalTokens += repaired.totalTokens;
	}
	return {
		result: mergeRepairedTables(input.result, accepted),
		diagnostics,
		acceptedTables: accepted.length,
		totalTokens,
	};
}
