import type {
	DocumentBlock,
	DocumentBlockType,
	DocumentBoundingBox,
	DocumentChunk,
	DocumentImageSource,
	DocumentParserInput,
	DocumentParserOptions,
	DocumentTableData,
	IDocumentParserClient,
} from "@my-second-brain/app/ports/document-parser";
import { err, ok } from "@my-second-brain/shared/result";
import sharp from "sharp";
import {
	DoclingChunkResultSchema,
	type DoclingDocument,
	DoclingDocumentSchema,
	type DoclingItem,
	type DoclingTableCell,
	DoclingTaskSchema,
} from "./schemas.ts";

const DEFAULT_TIMEOUT_MS = 10 * 60_000;
const DEFAULT_POLL_INTERVAL_MS = 2_000;
const DEFAULT_VERSION = "docling-serve-v1.30.0";

export interface DoclingClientConfig {
	readonly baseUrl: string;
	readonly apiKey?: string;
	readonly timeoutMs?: number;
	readonly pollIntervalMs?: number;
	readonly providerVersion?: string;
	readonly fetchImpl?: typeof fetch;
}

function parserError(code: string, message: string, retryable: boolean) {
	return { code, message, retryable } as const;
}

function labelToBlockType(label: string): DocumentBlockType {
	switch (label.toLowerCase()) {
		case "title":
			return "Title";
		case "section_header":
		case "section-header":
		case "heading":
			return "SectionHeader";
		case "list_item":
		case "list-item":
			return "ListItem";
		case "picture":
		case "figure":
			return "Figure";
		case "table":
			return "Table";
		case "header":
			return "Header";
		case "footer":
			return "Footer";
		case "page_number":
			return "PageNumber";
		case "key_value":
			return "KeyValue";
		default:
			return "Text";
	}
}

function wordCount(value: string): number {
	return value.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
}

function decodeDataUri(uri: string): DocumentImageSource | undefined {
	const match = /^data:([^;,]+);base64,(.+)$/s.exec(uri);
	if (match?.[1] === undefined || match[2] === undefined) return undefined;
	return {
		kind: "inline",
		contentType: match[1],
		bytes: Uint8Array.from(Buffer.from(match[2], "base64")),
	};
}

function tableCells(item: DoclingItem): readonly DoclingTableCell[] {
	if (item.data?.table_cells !== undefined) return item.data.table_cells;
	const unique = new Map<string, DoclingTableCell>();
	for (const row of item.data?.grid ?? []) {
		for (const cell of row) {
			const key = [
				cell.start_row_offset_idx,
				cell.end_row_offset_idx,
				cell.start_col_offset_idx,
				cell.end_col_offset_idx,
			].join(":");
			if (!unique.has(key)) unique.set(key, cell);
		}
	}
	return [...unique.values()];
}

function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function normalizeTable(item: DoclingItem): DocumentTableData | undefined {
	const cells = tableCells(item);
	const rowCount = Math.max(
		item.data?.num_rows ?? 0,
		...cells.map((cell) => cell.end_row_offset_idx),
	);
	const columnCount = Math.max(
		item.data?.num_cols ?? 0,
		...cells.map((cell) => cell.end_col_offset_idx),
	);
	if (rowCount === 0 || columnCount === 0) return undefined;

	const grid = Array.from({ length: rowCount }, () => Array<string>(columnCount).fill(""));
	for (const cell of cells) {
		if (cell.start_row_offset_idx >= rowCount || cell.start_col_offset_idx >= columnCount) continue;
		grid[cell.start_row_offset_idx]![cell.start_col_offset_idx] = cell.text;
	}
	const escapedGrid = grid.map((row) => row.map((value) => value.replaceAll("|", "\\|")));
	const header = escapedGrid[0] ?? [];
	const markdown = [
		`| ${header.join(" | ")} |`,
		`| ${header.map(() => "---").join(" | ")} |`,
		...escapedGrid.slice(1).map((row) => `| ${row.join(" | ")} |`),
	].join("\n");

	const byOrigin = new Map(
		cells.map(
			(cell) => [`${cell.start_row_offset_idx}:${cell.start_col_offset_idx}`, cell] as const,
		),
	);
	const htmlRows: string[] = [];
	for (let row = 0; row < rowCount; row++) {
		const htmlCells: string[] = [];
		for (let column = 0; column < columnCount; column++) {
			const cell = byOrigin.get(`${row}:${column}`);
			if (cell === undefined) continue;
			const tag = cell.column_header || cell.row_header ? "th" : "td";
			const rowSpan = Math.max(1, cell.end_row_offset_idx - cell.start_row_offset_idx);
			const columnSpan = Math.max(1, cell.end_col_offset_idx - cell.start_col_offset_idx);
			const attributes = [
				rowSpan > 1 ? ` rowspan="${rowSpan}"` : "",
				columnSpan > 1 ? ` colspan="${columnSpan}"` : "",
			].join("");
			htmlCells.push(`<${tag}${attributes}>${escapeHtml(cell.text)}</${tag}>`);
		}
		htmlRows.push(`<tr>${htmlCells.join("")}</tr>`);
	}

	return {
		rowCount,
		columnCount,
		cells: cells.map((cell) => ({
			text: cell.text,
			rowStart: cell.start_row_offset_idx,
			rowEnd: cell.end_row_offset_idx,
			columnStart: cell.start_col_offset_idx,
			columnEnd: cell.end_col_offset_idx,
			rowSpan: Math.max(1, cell.end_row_offset_idx - cell.start_row_offset_idx),
			columnSpan: Math.max(1, cell.end_col_offset_idx - cell.start_col_offset_idx),
			columnHeader: cell.column_header,
			rowHeader: cell.row_header,
		})),
		markdown,
		html: `<table>${htmlRows.join("")}</table>`,
	};
}

function itemContent(
	item: DoclingItem,
	refs: ReadonlyMap<string, DoclingItem>,
	tableFormat: "md" | "html",
): string {
	if (item.label.toLowerCase() === "table") {
		const table = normalizeTable(item);
		return table === undefined
			? (item.text ?? "")
			: tableFormat === "html"
				? table.html
				: table.markdown;
	}
	const captions = item.captions
		?.map((caption) => refs.get(caption.$ref)?.text?.trim())
		.filter((caption): caption is string => caption !== undefined && caption.length > 0);
	return [item.text?.trim(), ...(captions ?? [])].filter(Boolean).join("\n");
}

function toBoundingBox(item: DoclingItem): DocumentBoundingBox | undefined {
	const provenance = item.prov?.[0];
	const bbox = provenance?.bbox;
	if (provenance === undefined || bbox === undefined) return undefined;
	return {
		left: bbox.l,
		top: bbox.t,
		width: Math.max(0, bbox.r - bbox.l),
		height: Math.max(0, bbox.t - bbox.b),
		page: provenance.page_no,
	};
}

async function cropItemFromPage(
	item: DoclingItem,
	document: DoclingDocument,
): Promise<DocumentImageSource | undefined> {
	const provenance = item.prov?.[0];
	const bbox = provenance?.bbox;
	if (provenance === undefined || bbox === undefined) return undefined;
	const page = document.pages[String(provenance.page_no)];
	const pageImage = page?.image == null ? undefined : decodeDataUri(page.image.uri);
	if (pageImage?.kind !== "inline" || page?.size === undefined) return undefined;

	const imageMeta = await sharp(pageImage.bytes).metadata();
	if (imageMeta.width === undefined || imageMeta.height === undefined) return undefined;
	const scaleX = imageMeta.width / page.size.width;
	const scaleY = imageMeta.height / page.size.height;
	const top = bbox.coord_origin === "TOPLEFT" ? bbox.t : Math.max(0, page.size.height - bbox.t);
	const leftPx = Math.max(0, Math.floor(bbox.l * scaleX));
	const topPx = Math.max(0, Math.floor(top * scaleY));
	const widthPx = Math.min(
		imageMeta.width - leftPx,
		Math.max(1, Math.ceil((bbox.r - bbox.l) * scaleX)),
	);
	const heightPx = Math.min(
		imageMeta.height - topPx,
		Math.max(1, Math.ceil((bbox.t - bbox.b) * scaleY)),
	);
	if (widthPx <= 0 || heightPx <= 0) return undefined;

	const bytes = await sharp(pageImage.bytes)
		.extract({ left: leftPx, top: topPx, width: widthPx, height: heightPx })
		.png()
		.toBuffer();
	return { kind: "inline", contentType: "image/png", bytes };
}

async function normalizeItem(
	item: DoclingItem,
	document: DoclingDocument,
	refs: ReadonlyMap<string, DoclingItem>,
	tableFormat: "md" | "html",
): Promise<DocumentBlock> {
	const embedded = item.image == null ? undefined : decodeDataUri(item.image.uri);
	const type = labelToBlockType(item.label);
	const cropped =
		embedded ??
		(type === "Figure" || type === "Table" ? await cropItemFromPage(item, document) : undefined);
	const bbox = toBoundingBox(item);
	const table = type === "Table" ? normalizeTable(item) : undefined;
	return {
		type,
		content: itemContent(item, refs, tableFormat),
		...(bbox !== undefined && { bbox }),
		...(cropped !== undefined && { image: cropped }),
		providerItemRef: item.self_ref,
		...(table !== undefined && { table }),
	};
}

async function buildConvertedTextChunks(
	document: DoclingDocument,
	refs: ReadonlyMap<string, DoclingItem>,
	maxWords: number,
	tableFormat: "md" | "html",
): Promise<DocumentChunk[]> {
	const chunks: DocumentChunk[] = [];
	let content: string[] = [];
	let blocks: DocumentBlock[] = [];
	let words = 0;
	const flush = () => {
		if (content.length === 0) return;
		const value = content.join("\n\n");
		chunks.push({ content: value, embed: value, blocks });
		content = [];
		blocks = [];
		words = 0;
	};

	for (const item of document.texts) {
		const text = item.text?.trim();
		if (text === undefined || text.length === 0) continue;
		const itemWords = wordCount(text);
		if (words > 0 && words + itemWords > maxWords) flush();
		content.push(text);
		blocks.push(await normalizeItem(item, document, refs, tableFormat));
		words += itemWords;
	}
	flush();
	return chunks;
}

export class DoclingClient implements IDocumentParserClient {
	private readonly baseUrl: string;
	private readonly apiKey: string | undefined;
	private readonly timeoutMs: number;
	private readonly pollIntervalMs: number;
	private readonly providerVersion: string;
	private readonly fetchImpl: typeof fetch;

	constructor(config: DoclingClientConfig) {
		this.baseUrl = config.baseUrl.replace(/\/$/, "");
		this.apiKey = config.apiKey;
		this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
		this.pollIntervalMs = config.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
		this.providerVersion = config.providerVersion ?? DEFAULT_VERSION;
		this.fetchImpl = config.fetchImpl ?? fetch;
	}

	async parse(input: DocumentParserInput, options?: DocumentParserOptions) {
		const startedAt = Date.now();
		const source = await this.resolveInput(input);
		if (!source.ok) return source;

		const form = new FormData();
		form.append(
			"files",
			new Blob([Uint8Array.from(source.value.bytes)], { type: source.value.contentType }),
			source.value.filename,
		);
		form.append("convert_from_formats", source.value.format);
		form.append("convert_image_export_mode", "embedded");
		form.append("convert_do_ocr", String(options?.doOcr ?? true));
		form.append("convert_force_ocr", String(options?.forceOcr ?? false));
		form.append("convert_table_mode", "accurate");
		form.append("convert_table_cell_matching", String(options?.tableCellMatching ?? true));
		form.append("convert_include_images", "true");
		form.append("convert_include_page_images", String(options?.returnPageImages ?? false));
		form.append("convert_images_scale", String(options?.imagesScale ?? 2));
		form.append("convert_do_pdf_heading_hierarchy", "true");
		form.append("convert_abort_on_error", "false");
		form.append("chunking_max_tokens", String(options?.chunkSize ?? 400));
		form.append("chunking_include_raw_text", "true");
		form.append("chunking_use_markdown_tables", "true");
		form.append("include_converted_doc", "true");
		form.append("target_type", "inbody");
		if (options?.layoutPreset !== undefined)
			form.append("convert_layout_preset", options.layoutPreset);
		if (options?.tableStructurePreset !== undefined)
			form.append("convert_table_structure_preset", options.tableStructurePreset);
		if (options?.pageRange !== undefined) form.append("convert_page_range", options.pageRange);

		const submit = await this.request("/v1/chunk/hybrid/file/async", {
			method: "POST",
			body: form,
		});
		if (!submit.ok) return submit;
		const task = DoclingTaskSchema.safeParse(submit.value);
		if (!task.success) {
			return err(parserError("DOCLING_INVALID_RESPONSE", task.error.message, false));
		}

		const deadline = Date.now() + this.timeoutMs;
		let status = task.data;
		while (status.task_status === "pending" || status.task_status === "started") {
			if (Date.now() >= deadline) {
				return err(
					parserError("DOCLING_TIMEOUT", `Docling task ${status.task_id} timed out`, true),
				);
			}
			await Bun.sleep(this.pollIntervalMs);
			const polled = await this.request(`/v1/status/poll/${encodeURIComponent(status.task_id)}`);
			if (!polled.ok) return polled;
			const parsedStatus = DoclingTaskSchema.safeParse(polled.value);
			if (!parsedStatus.success) {
				return err(parserError("DOCLING_INVALID_RESPONSE", parsedStatus.error.message, false));
			}
			status = parsedStatus.data;
		}
		if (status.task_status === "failure") {
			return err(
				parserError(
					"DOCLING_PARSE_ERROR",
					status.failure ?? status.error ?? "Docling task failed",
					false,
				),
			);
		}

		const response = await this.request(`/v1/result/${encodeURIComponent(status.task_id)}`);
		if (!response.ok) return response;
		const result = DoclingChunkResultSchema.safeParse(response.value);
		if (!result.success) {
			return err(parserError("DOCLING_INVALID_RESPONSE", result.error.message, false));
		}
		const documentPayload = result.data.documents[0]?.content.json_content;
		const document = DoclingDocumentSchema.safeParse(documentPayload);
		if (!document.success) {
			return err(
				parserError(
					"DOCLING_INVALID_RESPONSE",
					"Docling result omitted a valid converted document",
					false,
				),
			);
		}

		const items = [...document.data.texts, ...document.data.pictures, ...document.data.tables];
		const refs = new Map(items.map((item) => [item.self_ref, item] as const));
		const tableFormat = options?.tableFormat ?? "md";
		const seenRefs = new Set<string>();
		const chunks: DocumentChunk[] = [];
		for (const chunk of result.data.chunks) {
			const blocks = [];
			for (const ref of chunk.doc_items) {
				const item = refs.get(ref);
				if (item === undefined) continue;
				seenRefs.add(ref);
				blocks.push(await normalizeItem(item, document.data, refs, tableFormat));
			}
			chunks.push({ content: chunk.raw_text ?? chunk.text, embed: chunk.text, blocks });
		}
		const convertedWordCount = document.data.texts.reduce(
			(total, item) => total + wordCount(item.text ?? ""),
			0,
		);
		const chunkWordCount = chunks.reduce((total, chunk) => total + wordCount(chunk.content), 0);
		if (convertedWordCount > 0 && chunkWordCount < convertedWordCount * 0.8) {
			chunks.splice(
				0,
				chunks.length,
				...(await buildConvertedTextChunks(
					document.data,
					refs,
					options?.chunkSize ?? 400,
					tableFormat,
				)),
			);
			seenRefs.clear();
			for (const item of document.data.texts) seenRefs.add(item.self_ref);
		}
		for (const item of [...document.data.pictures, ...document.data.tables]) {
			if (seenRefs.has(item.self_ref)) continue;
			const block = await normalizeItem(item, document.data, refs, tableFormat);
			chunks.push({ content: block.content, blocks: [block] });
		}
		const textByPage = new Map<number, string[]>();
		for (const item of document.data.texts) {
			const text = item.text?.trim();
			if (text === undefined || text.length === 0) continue;
			for (const provenance of item.prov ?? []) {
				const pageText = textByPage.get(provenance.page_no) ?? [];
				pageText.push(text);
				textByPage.set(provenance.page_no, pageText);
			}
		}
		const pages = Object.entries(document.data.pages)
			.map(([pageNumber, pageData]) => {
				const page = Number.parseInt(pageNumber, 10);
				if (!Number.isInteger(page) || page <= 0 || pageData.size === undefined) return undefined;
				const image = pageData.image == null ? undefined : decodeDataUri(pageData.image.uri);
				return {
					page,
					width: pageData.size.width,
					height: pageData.size.height,
					text: (textByPage.get(page) ?? []).join("\n"),
					...(image !== undefined && { image }),
				};
			})
			.filter((page): page is NonNullable<typeof page> => page !== undefined)
			.sort((left, right) => left.page - right.page);

		return ok({
			provider: "docling" as const,
			providerVersion: this.providerVersion,
			jobId: status.task_id,
			durationSec: result.data.processing_time ?? (Date.now() - startedAt) / 1000,
			pageCount: Object.keys(document.data.pages).length,
			chunks,
			pages,
		});
	}

	private async resolveInput(input: DocumentParserInput) {
		if (input.kind === "file") {
			return ok({ ...input, format: this.formatFromName(input.filename) });
		}
		try {
			const response = await this.fetchImpl(input.url, {
				signal: AbortSignal.timeout(this.timeoutMs),
			});
			if (!response.ok) {
				return err(
					parserError(
						"DOCUMENT_SOURCE_DOWNLOAD_ERROR",
						`Source download returned HTTP ${response.status}`,
						response.status === 429 || response.status >= 500,
					),
				);
			}
			const filename =
				input.filename ?? new URL(input.url).pathname.split("/").pop() ?? "document.pdf";
			return ok({
				kind: "file" as const,
				bytes: new Uint8Array(await response.arrayBuffer()),
				filename,
				contentType: response.headers.get("content-type") ?? "application/octet-stream",
				format: this.formatFromName(filename),
			});
		} catch (error) {
			return err(
				parserError(
					"DOCUMENT_SOURCE_DOWNLOAD_ERROR",
					error instanceof Error ? error.message : "Source download failed",
					true,
				),
			);
		}
	}

	private formatFromName(filename: string): "pdf" | "docx" | "pptx" {
		const normalized = filename.toLowerCase();
		if (normalized.endsWith(".docx")) return "docx";
		if (normalized.endsWith(".pptx")) return "pptx";
		return "pdf";
	}

	private async request(path: string, init: RequestInit = {}) {
		try {
			const headers = new Headers(init.headers);
			if (this.apiKey !== undefined && this.apiKey.length > 0)
				headers.set("X-Api-Key", this.apiKey);
			const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
				...init,
				headers,
				signal: AbortSignal.timeout(this.timeoutMs),
			});
			if (!response.ok) {
				const body = (await response.text()).slice(0, 500);
				return err(
					parserError(
						response.status === 401 || response.status === 403
							? "DOCLING_AUTH_ERROR"
							: "DOCLING_HTTP_ERROR",
						`Docling returned HTTP ${response.status}${body.length > 0 ? `: ${body}` : ""}`,
						response.status === 408 || response.status === 429 || response.status >= 500,
					),
				);
			}
			return ok(await response.json());
		} catch (error) {
			return err(
				parserError(
					"DOCLING_NETWORK_ERROR",
					error instanceof Error ? error.message : "Docling request failed",
					true,
				),
			);
		}
	}
}

export function createDoclingClient(config: DoclingClientConfig): IDocumentParserClient {
	return new DoclingClient(config);
}
