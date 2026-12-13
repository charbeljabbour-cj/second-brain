import type {
	DocumentBlock,
	DocumentBlockType,
	DocumentChunk,
	DocumentImageSource,
	DocumentParserInput,
	DocumentParserOptions,
	DocumentTableCell,
	DocumentTableData,
	IDocumentParserClient,
} from "@my-second-brain/app/ports/document-parser";
import { err, ok } from "@my-second-brain/shared/result";
import { XMLParser } from "fast-xml-parser";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import {
	type PaddleOcrPageResult,
	type PaddleOcrParsingBlock,
	PaddleOcrResponseSchema,
} from "./schemas.ts";

const DEFAULT_TIMEOUT_MS = 20 * 60_000;
const DEFAULT_VERSION = "paddleocr-3.7.0-pp-structure-v3-cpu-m960";
const MAX_INPUT_BYTES = 100 * 1024 * 1024;

export interface PaddleOcrClientConfig {
	readonly baseUrl: string;
	readonly timeoutMs?: number;
	readonly providerVersion?: string;
	readonly fetchImpl?: typeof fetch;
}

interface XmlNode {
	readonly [name: string]: unknown;
	readonly ":@"?: Readonly<Record<string, string>>;
}

interface HtmlRow {
	readonly cells: readonly HtmlCell[];
	readonly headerSection: boolean;
}

interface HtmlCell {
	readonly text: string;
	readonly rowSpan: number;
	readonly columnSpan: number;
	readonly header: boolean;
}

function parserError(code: string, message: string, retryable: boolean) {
	return { code, message, retryable } as const;
}

function blockType(label: string): DocumentBlockType {
	switch (label.toLowerCase()) {
		case "doc_title":
		case "title":
			return "Title";
		case "paragraph_title":
		case "section_header":
			return "SectionHeader";
		case "header":
		case "header_image":
			return "Header";
		case "footer":
		case "footer_image":
			return "Footer";
		case "number":
		case "page_number":
			return "PageNumber";
		case "table":
			return "Table";
		case "image":
		case "figure":
		case "chart":
			return "Figure";
		case "reference":
		case "footnote":
		case "comment":
			return "Comment";
		case "list":
		case "list_item":
			return "ListItem";
		default:
			return "Text";
	}
}

function positiveSpan(value: string | undefined): number {
	if (value === undefined) return 1;
	const parsed = Number.parseInt(value, 10);
	return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

function isXmlNode(value: unknown): value is XmlNode {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textFromXml(nodes: unknown): string {
	if (!Array.isArray(nodes)) return "";
	const parts: string[] = [];
	for (const value of nodes) {
		if (!isXmlNode(value)) continue;
		for (const [name, child] of Object.entries(value)) {
			if (name === ":@") continue;
			if (name === "#text" && typeof child === "string") parts.push(child);
			else parts.push(textFromXml(child));
		}
	}
	return parts.join(" ").replace(/\s+/g, " ").trim();
}

function collectRows(nodes: unknown, headerSection = false): HtmlRow[] {
	if (!Array.isArray(nodes)) return [];
	const rows: HtmlRow[] = [];
	for (const value of nodes) {
		if (!isXmlNode(value)) continue;
		for (const [name, child] of Object.entries(value)) {
			if (name === ":@") continue;
			const nextHeaderSection = headerSection || name.toLowerCase() === "thead";
			if (name.toLowerCase() === "tr" && Array.isArray(child)) {
				const cells: HtmlCell[] = [];
				for (const candidate of child) {
					if (!isXmlNode(candidate)) continue;
					for (const tag of ["th", "td"] as const) {
						if (!(tag in candidate)) continue;
						const attributes = candidate[":@"] ?? {};
						cells.push({
							text: textFromXml(candidate[tag]),
							rowSpan: positiveSpan(attributes["rowspan"]),
							columnSpan: positiveSpan(attributes["colspan"]),
							header: tag === "th",
						});
					}
				}
				rows.push({ cells, headerSection: nextHeaderSection });
			} else {
				rows.push(...collectRows(child, nextHeaderSection));
			}
		}
	}
	return rows;
}

function escapeMarkdownCell(value: string): string {
	return value.replaceAll("|", "\\|").replace(/\s+/g, " ").trim();
}

function tableMarkdown(cells: readonly DocumentTableCell[], rows: number, columns: number): string {
	const grid = Array.from({ length: rows }, () => Array<string>(columns).fill(""));
	for (const cell of cells) {
		if (cell.rowStart < rows && cell.columnStart < columns) {
			grid[cell.rowStart]![cell.columnStart] = escapeMarkdownCell(cell.text);
		}
	}
	const header = grid[0] ?? [];
	return [
		`| ${header.join(" | ")} |`,
		`| ${header.map(() => "---").join(" | ")} |`,
		...grid.slice(1).map((row) => `| ${row.join(" | ")} |`),
	].join("\n");
}

export function parsePaddleOcrTable(html: string): DocumentTableData | undefined {
	if (html.trim().length === 0) return undefined;
	let parsed: unknown;
	try {
		parsed = new XMLParser({
			ignoreAttributes: false,
			attributeNamePrefix: "",
			preserveOrder: true,
			trimValues: false,
		}).parse(html);
	} catch {
		return undefined;
	}
	const rows = collectRows(parsed).filter((row) => row.cells.length > 0);
	if (rows.length === 0) return undefined;

	const occupied = new Set<string>();
	const cells: DocumentTableCell[] = [];
	let columnCount = 0;
	for (const [rowIndex, row] of rows.entries()) {
		let columnIndex = 0;
		for (const cell of row.cells) {
			while (occupied.has(`${rowIndex}:${columnIndex}`)) columnIndex++;
			const rowEnd = rowIndex + cell.rowSpan;
			const columnEnd = columnIndex + cell.columnSpan;
			for (let rowCursor = rowIndex; rowCursor < rowEnd; rowCursor++) {
				for (let columnCursor = columnIndex; columnCursor < columnEnd; columnCursor++) {
					occupied.add(`${rowCursor}:${columnCursor}`);
				}
			}
			cells.push({
				text: cell.text,
				rowStart: rowIndex,
				rowEnd,
				columnStart: columnIndex,
				columnEnd,
				rowSpan: cell.rowSpan,
				columnSpan: cell.columnSpan,
				columnHeader: cell.header && (row.headerSection || rowIndex === 0),
				rowHeader: cell.header && !row.headerSection && rowIndex > 0,
			});
			columnIndex = columnEnd;
			columnCount = Math.max(columnCount, columnEnd);
		}
	}
	const rowCount = Math.max(rows.length, ...cells.map((cell) => cell.rowEnd));
	if (rowCount <= 0 || columnCount <= 0) return undefined;
	return {
		rowCount,
		columnCount,
		cells,
		markdown: tableMarkdown(cells, rowCount, columnCount),
		html,
	};
}

function imageContentType(name: string): string {
	const normalized = name.toLowerCase();
	if (normalized.endsWith(".png")) return "image/png";
	if (normalized.endsWith(".webp")) return "image/webp";
	if (normalized.endsWith(".gif")) return "image/gif";
	return "image/jpeg";
}

function decodeImage(
	value: string | null | undefined,
	name: string,
): DocumentImageSource | undefined {
	if (value == null || value.length === 0) return undefined;
	if (/^https?:\/\//i.test(value)) return { kind: "url", url: value };
	const dataUri = /^data:([^;,]+);base64,(.+)$/s.exec(value);
	const encoded = dataUri?.[2] ?? value;
	try {
		const bytes = Uint8Array.from(Buffer.from(encoded, "base64"));
		if (bytes.length === 0) return undefined;
		return {
			kind: "inline",
			bytes,
			contentType: dataUri?.[1] ?? imageContentType(name),
		};
	} catch {
		return undefined;
	}
}

async function cropBlock(
	pageImage: DocumentImageSource | undefined,
	bbox: readonly [number, number, number, number],
): Promise<DocumentImageSource | undefined> {
	if (pageImage?.kind !== "inline") return undefined;
	const metadata = await sharp(pageImage.bytes).metadata();
	if (metadata.width === undefined || metadata.height === undefined) return undefined;
	const left = Math.max(0, Math.floor(bbox[0]));
	const top = Math.max(0, Math.floor(bbox[1]));
	const right = Math.min(metadata.width, Math.ceil(bbox[2]));
	const bottom = Math.min(metadata.height, Math.ceil(bbox[3]));
	if (right <= left || bottom <= top) return undefined;
	const bytes = await sharp(pageImage.bytes)
		.extract({ left, top, width: right - left, height: bottom - top })
		.png()
		.toBuffer();
	return { kind: "inline", bytes, contentType: "image/png" };
}

function wordCount(value: string): number {
	return value.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
}

function buildChunks(blocks: readonly DocumentBlock[], maxWords: number): DocumentChunk[] {
	const chunks: DocumentChunk[] = [];
	let content: string[] = [];
	let currentBlocks: DocumentBlock[] = [];
	let words = 0;
	const flush = () => {
		if (currentBlocks.length === 0) return;
		const value = content.filter(Boolean).join("\n\n");
		chunks.push({
			content: value,
			...(value.length > 0 && { embed: value }),
			blocks: currentBlocks,
		});
		content = [];
		currentBlocks = [];
		words = 0;
	};
	for (const block of blocks) {
		const blockWords = wordCount(block.content);
		if (words > 0 && words + blockWords > maxWords) flush();
		currentBlocks.push(block);
		if (block.content.trim().length > 0) content.push(block.content.trim());
		words += blockWords;
		if (blockWords === 0 && block.image !== undefined) flush();
	}
	flush();
	return chunks;
}

function tableHtmlForBlock(
	block: PaddleOcrParsingBlock,
	page: PaddleOcrPageResult,
	tableIndex: number,
): string {
	if (/<table[\s>]/i.test(block.block_content)) return block.block_content;
	return page.prunedResult.table_res_list[tableIndex]?.pred_html ?? "";
}

async function normalizePage(
	page: PaddleOcrPageResult,
	documentPageOffset: number,
	responsePageIndex: number,
	options: DocumentParserOptions | undefined,
) {
	const pageNumber = documentPageOffset + (page.prunedResult.page_index ?? responsePageIndex) + 1;
	const pageImage = decodeImage(page.inputImage, `page-${pageNumber}.jpg`);
	const markdownImages = page.markdown.images ?? {};
	const unusedImageEntries = Object.entries(markdownImages);
	let tableIndex = 0;
	const blocks: DocumentBlock[] = [];
	for (const providerBlock of page.prunedResult.parsing_res_list) {
		const type = blockType(providerBlock.block_label);
		const tableHtml = type === "Table" ? tableHtmlForBlock(providerBlock, page, tableIndex++) : "";
		const table = type === "Table" ? parsePaddleOcrTable(tableHtml) : undefined;
		const content =
			table === undefined
				? providerBlock.block_content
				: options?.tableFormat === "html"
					? table.html
					: table.markdown;
		let image: DocumentImageSource | undefined;
		if (type === "Figure") {
			const matchIndex = unusedImageEntries.findIndex(([name]) => content.includes(name));
			const entry = unusedImageEntries.splice(matchIndex >= 0 ? matchIndex : 0, 1)[0];
			if (entry !== undefined) image = decodeImage(entry[1], entry[0]);
		}
		if ((type === "Figure" || type === "Table") && image === undefined) {
			image = await cropBlock(pageImage, providerBlock.block_bbox);
		}
		const [left, top, right, bottom] = providerBlock.block_bbox;
		blocks.push({
			type,
			content,
			bbox: {
				left,
				top,
				width: Math.max(0, right - left),
				height: Math.max(0, bottom - top),
				page: pageNumber,
			},
			...(image !== undefined && { image }),
			providerItemRef: `paddleocr:${pageNumber}:${providerBlock.block_id}`,
			...(table !== undefined && { table }),
		});
	}
	return {
		pageNumber,
		pageImage,
		width: page.prunedResult.width,
		height: page.prunedResult.height,
		blocks,
	};
}

export class PaddleOcrClient implements IDocumentParserClient {
	private readonly baseUrl: string;
	private readonly timeoutMs: number;
	private readonly providerVersion: string;
	private readonly fetchImpl: typeof fetch;

	constructor(config: PaddleOcrClientConfig) {
		this.baseUrl = config.baseUrl.replace(/\/$/, "");
		this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
		this.providerVersion = config.providerVersion ?? DEFAULT_VERSION;
		this.fetchImpl = config.fetchImpl ?? fetch;
	}

	async parse(input: DocumentParserInput, options?: DocumentParserOptions) {
		if (options?.pageRange !== undefined) {
			return err(
				parserError(
					"PADDLEOCR_UNSUPPORTED_OPTION",
					"PaddleOCR page-range parsing is not supported by the pinned basic service",
					false,
				),
			);
		}
		const inputValidation = this.validateInput(input);
		if (!inputValidation.ok) return inputValidation;
		let pdf: PDFDocument | undefined;
		if (input.kind === "file" && inputValidation.value.fileType === 0) {
			try {
				pdf = await PDFDocument.load(input.bytes, {
					ignoreEncryption: false,
					updateMetadata: false,
				});
			} catch (error) {
				return err(
					parserError(
						"PADDLEOCR_INVALID_PDF",
						error instanceof Error ? error.message : "PaddleOCR could not read the PDF",
						false,
					),
				);
			}
			if (pdf.getPageCount() === 0) {
				return err(parserError("PADDLEOCR_INVALID_PDF", "PDF contains no pages", false));
			}
		}
		const startedAt = Date.now();
		try {
			const normalizedPages: Awaited<ReturnType<typeof normalizePage>>[] = [];
			const jobIds: string[] = [];
			const requestCount = pdf?.getPageCount() ?? 1;
			for (let requestIndex = 0; requestIndex < requestCount; requestIndex++) {
				const encodedInput =
					pdf === undefined ? inputValidation.value : await this.encodePdfPage(pdf, requestIndex);
				const response = await this.fetchImpl(`${this.baseUrl}/layout-parsing`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						file: encodedInput.file,
						fileType: encodedInput.fileType,
						useDocOrientationClassify: false,
						useDocUnwarping: false,
						useTextlineOrientation: false,
						useSealRecognition: false,
						useTableRecognition: true,
						useFormulaRecognition: false,
						useChartRecognition: false,
						useRegionDetection: true,
						formatBlockContent: true,
						useWiredTableCellsTransToHtml: true,
						useWirelessTableCellsTransToHtml: true,
						useTableOrientationClassify: true,
						useOcrResultsWithTableCells: true,
						visualize: true,
					}),
					signal: AbortSignal.timeout(this.timeoutMs),
				});
				if (!response.ok) {
					const body = (await response.text()).slice(0, 500);
					return err(
						parserError(
							"PADDLEOCR_HTTP_ERROR",
							`PaddleOCR returned HTTP ${response.status} for page ${requestIndex + 1}/${requestCount}${body.length > 0 ? `: ${body}` : ""}`,
							response.status === 408 || response.status === 429 || response.status >= 500,
						),
					);
				}
				const raw: unknown = await response.json();
				const parsed = PaddleOcrResponseSchema.safeParse(raw);
				if (!parsed.success) {
					return err(parserError("PADDLEOCR_INVALID_RESPONSE", parsed.error.message, false));
				}
				if (parsed.data.errorCode !== 0) {
					return err(
						parserError(
							"PADDLEOCR_PARSE_ERROR",
							`Page ${requestIndex + 1}/${requestCount}: ${parsed.data.errorMsg}`,
							parsed.data.errorCode === 408 ||
								parsed.data.errorCode === 429 ||
								parsed.data.errorCode >= 500,
						),
					);
				}
				jobIds.push(parsed.data.logId);
				const pageOffset = pdf === undefined ? 0 : requestIndex;
				normalizedPages.push(
					...(await Promise.all(
						parsed.data.result.layoutParsingResults.map((page, responsePageIndex) =>
							normalizePage(page, pageOffset, responsePageIndex, options),
						),
					)),
				);
			}
			const blocks = normalizedPages.flatMap((page) => [...page.blocks]);
			const chunks = buildChunks(blocks, options?.chunkSize ?? 400);
			if (chunks.length === 0) {
				return err(
					parserError("PADDLEOCR_EMPTY_RESULT", "PaddleOCR extracted no document blocks", false),
				);
			}
			const pages = normalizedPages.map((page) => ({
				page: page.pageNumber,
				width: page.width,
				height: page.height,
				text: page.blocks
					.map((block) => block.content)
					.filter(Boolean)
					.join("\n"),
				...(options?.returnPageImages === true && page.pageImage !== undefined
					? { image: page.pageImage }
					: {}),
			}));
			const firstJobId = jobIds[0] ?? "paddleocr";
			return ok({
				provider: "paddleocr" as const,
				providerVersion: this.providerVersion,
				jobId: jobIds.length === 1 ? firstJobId : `${firstJobId}+${jobIds.length - 1}-pages`,
				durationSec: (Date.now() - startedAt) / 1000,
				pageCount: normalizedPages.length,
				chunks,
				pages,
			});
		} catch (error) {
			return err(
				parserError(
					"PADDLEOCR_NETWORK_ERROR",
					error instanceof Error ? error.message : "PaddleOCR request failed",
					true,
				),
			);
		}
	}

	private validateInput(input: DocumentParserInput) {
		if (input.kind === "url") return ok({ file: input.url, fileType: undefined });
		if (input.bytes.length > MAX_INPUT_BYTES) {
			return err(
				parserError(
					"PADDLEOCR_INPUT_TOO_LARGE",
					`PaddleOCR input exceeds ${MAX_INPUT_BYTES} bytes`,
					false,
				),
			);
		}
		const name = input.filename.toLowerCase();
		const isPdf = name.endsWith(".pdf") || input.contentType === "application/pdf";
		const isImage =
			/\.(?:png|jpe?g|webp|bmp|tiff?)$/i.test(name) || input.contentType.startsWith("image/");
		if (!(isPdf || isImage)) {
			return err(
				parserError(
					"PADDLEOCR_UNSUPPORTED_FORMAT",
					`PaddleOCR basic service accepts PDF and image inputs, received ${input.filename}`,
					false,
				),
			);
		}
		return ok({
			file: Buffer.from(input.bytes).toString("base64"),
			fileType: isPdf ? 0 : 1,
		});
	}

	private async encodePdfPage(pdf: PDFDocument, pageIndex: number) {
		const pagePdf = await PDFDocument.create();
		const [page] = await pagePdf.copyPages(pdf, [pageIndex]);
		if (page === undefined) throw new Error(`PDF page ${pageIndex + 1} is unavailable`);
		pagePdf.addPage(page);
		const bytes = await pagePdf.save();
		return { file: Buffer.from(bytes).toString("base64"), fileType: 0 };
	}
}

export function createPaddleOcrClient(config: PaddleOcrClientConfig): IDocumentParserClient {
	return new PaddleOcrClient(config);
}
