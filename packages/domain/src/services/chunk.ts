/**
 * Document Chunking Service
 *
 * Pure functions for splitting documents into token-budgeted chunks for indexing.
 *
 * Pipeline:
 *   1. Header-first split — document divided at Markdown `#` / `##` / `###`
 *      boundaries; the full header breadcrumb ("H1 > H2 > H3") is stored as
 *      the chunk's `section` field so retrieval filters can target sections.
 *   2. Structure-aware split — within each header section, code blocks, tables,
 *      and lists are kept atomic. Oversized structures are split at internal
 *      boundaries (rows, lines, items) rather than arbitrarily.
 *   3. Recursive text split — plain-text segments are split by token budget at
 *      paragraph → sentence → word boundaries to keep semantic units together.
 *      Overlap is token-budgeted and snapped to a word boundary so chunks never
 *      start mid-word.
 */

import { type Result, err, ok } from "@my-second-brain/shared";
import type { DocId } from "../entities/doc.ts";
import { chunkId, createChunk } from "../entities/edge.ts";
import type { Chunk, ChunkId } from "../entities/index.ts";
import { type ChunkError, emptyContentError, invalidChunkOptionsError } from "../errors.ts";

// =============================================================================
// Configuration
// =============================================================================

/** Default chunk size in estimated model tokens */
export const DEFAULT_CHUNK_SIZE = 400;

/** Default overlap between chunks in estimated model tokens */
export const DEFAULT_CHUNK_OVERLAP = 60;

/** Maximum token-budgeted chunk size allowed */
export const MAX_CHUNK_SIZE = 2000;

/** Minimum chunk size (to avoid tiny chunks) */
export const MIN_CHUNK_SIZE = 50;

/**
 * Conservative local token estimate used by the pure domain chunker.
 *
 * Voyage reports token usage only after an embedding request, so chunking must
 * estimate before calling the embedding API. Four characters per token is a
 * deliberately conservative budget for English prose and mixed Markdown.
 */
const ESTIMATED_CHARS_PER_TOKEN = 4;

/**
 * Chunking options
 */
export interface ChunkOptions {
	/** Target chunk size in estimated model tokens */
	readonly chunkSize?: number;
	/** Overlap between chunks in estimated model tokens */
	readonly overlap?: number;
	/** Model-specific token counter. Falls back to the local estimator when omitted. */
	readonly tokenCounter?: TokenCounter;
	/** Preserve paragraph boundaries when possible */
	readonly preserveParagraphs?: boolean;
	/** Preserve sentence boundaries when possible */
	readonly preserveSentences?: boolean;
	/** Split at Markdown header boundaries first, propagating header breadcrumbs */
	readonly includeSections?: boolean;
}

/**
 * Validated chunk options with defaults applied
 */
interface ValidatedChunkOptions {
	readonly chunkSize: number;
	readonly overlap: number;
	readonly tokenCounter?: TokenCounter;
	readonly preserveParagraphs: boolean;
	readonly preserveSentences: boolean;
	readonly includeSections: boolean;
}

/**
 * Result of chunking a document
 */
export interface ChunkResult {
	/** The chunks created */
	readonly chunks: readonly Chunk[];
	/** Total characters processed */
	readonly totalCharacters: number;
	/** Number of header sections detected */
	readonly sectionsDetected: number;
	/** Estimated tokens processed */
	readonly totalTokens: number;
}

/**
 * Synchronous token counter used by the chunker.
 *
 * Provider adapters can perform asynchronous setup before constructing this
 * object, but `count()` itself must be synchronous because chunking calls it
 * many times while binary-searching split points.
 */
export interface TokenCounter {
	/** Model this counter is calibrated for, e.g. "voyage-4-large". */
	readonly model: string;
	/** Whether this counter uses the provider tokenizer or the local fallback. */
	readonly accuracy: "exact" | "estimated";
	/** Count model tokens for the provided text. */
	count(text: string): number;
}

// =============================================================================
// Validation
// =============================================================================

function validateOptions(
	options: ChunkOptions | undefined,
): Result<ValidatedChunkOptions, ChunkError> {
	const chunkSize = options?.chunkSize ?? DEFAULT_CHUNK_SIZE;
	const overlap = options?.overlap ?? DEFAULT_CHUNK_OVERLAP;

	if (chunkSize < MIN_CHUNK_SIZE) {
		return err(invalidChunkOptionsError("chunkSize", `must be at least ${MIN_CHUNK_SIZE}`));
	}
	if (chunkSize > MAX_CHUNK_SIZE) {
		return err(invalidChunkOptionsError("chunkSize", `must be at most ${MAX_CHUNK_SIZE}`));
	}
	if (overlap < 0) {
		return err(invalidChunkOptionsError("overlap", "must be non-negative"));
	}
	if (overlap >= chunkSize) {
		return err(invalidChunkOptionsError("overlap", "must be less than chunkSize"));
	}

	return ok({
		chunkSize,
		overlap,
		...(options?.tokenCounter !== undefined && { tokenCounter: options.tokenCounter }),
		preserveParagraphs: options?.preserveParagraphs ?? true,
		preserveSentences: options?.preserveSentences ?? true,
		includeSections: options?.includeSections ?? true,
	});
}

// =============================================================================
// Header Section Parsing
// =============================================================================

/**
 * A document section bounded by Markdown headers.
 * `headerPath` is the full ancestor chain, e.g. ["Introduction", "Background"].
 * `text` includes the header line itself so retrieved chunks are self-contained.
 * `start` is the byte offset of this section within the full document.
 */
interface HeaderSection {
	readonly headerPath: readonly string[];
	readonly text: string;
	readonly start: number;
}

/**
 * Split the document at Markdown header boundaries and build the full
 * header breadcrumb for each section.
 *
 * Algorithm:
 *   - Find all `#`…`######` header lines.
 *   - Maintain a stack of ancestor headers keyed by depth.
 *   - When a level-N header is encountered, pop everything at depth ≥ N, then
 *     push the new title, giving the path ["H1 title", "H2 title", …].
 *   - Each section runs from the start of its header line to the start of the
 *     next header (or end of document).
 *   - Text before the first header is kept as a preamble section with an empty
 *     header path.
 *
 * If the document has no headers the entire text is returned as a single
 * section with an empty header path.
 */
function parseHeaderSections(text: string): readonly HeaderSection[] {
	const sections: HeaderSection[] = [];

	// Collect all header positions
	const headerRegex = /^(#{1,6})\s+(.+)$/gm;
	const headers: Array<{
		readonly level: number;
		readonly title: string;
		readonly lineStart: number;
		readonly lineEnd: number; // index just after the trailing newline
	}> = [];

	let match: RegExpExecArray | null;
	match = headerRegex.exec(text);
	while (match !== null) {
		const levelMarker = match[1];
		const rawTitle = match[2];
		if (levelMarker === undefined || rawTitle === undefined) {
			match = headerRegex.exec(text);
			continue;
		}

		const newlineIdx = text.indexOf("\n", match.index);
		headers.push({
			level: levelMarker.length,
			title: rawTitle.trim(),
			lineStart: match.index,
			lineEnd: newlineIdx === -1 ? text.length : newlineIdx + 1,
		});
		match = headerRegex.exec(text);
	}

	// No headers → whole document is one section
	if (headers.length === 0) {
		return [{ headerPath: [], text, start: 0 }];
	}

	// Preamble: text before the first header
	const firstHeader = headers[0];
	if (firstHeader === undefined) {
		return [{ headerPath: [], text, start: 0 }];
	}
	const preamble = text.slice(0, firstHeader.lineStart);
	if (preamble.trim().length > 0) {
		sections.push({ headerPath: [], text: preamble, start: 0 });
	}

	// Build sections, maintaining the header breadcrumb stack
	const headerStack: string[] = [];

	for (let i = 0; i < headers.length; i++) {
		const header = headers[i];
		if (header === undefined) {
			continue;
		}
		const nextHeader = headers[i + 1];

		// Pop headers at the same depth or deeper, then push this one
		headerStack.length = header.level - 1;
		headerStack.push(header.title);

		// Section text: from the start of the header line to the start of the
		// next header (or end of document). Including the header line keeps the
		// chunk self-contained when retrieved in isolation.
		const sectionStart = header.lineStart;
		const sectionEnd = nextHeader?.lineStart ?? text.length;
		const sectionText = text.slice(sectionStart, sectionEnd);

		if (sectionText.trim().length > 0) {
			sections.push({
				headerPath: [...headerStack],
				text: sectionText,
				start: sectionStart,
			});
		}
	}

	return sections;
}

// =============================================================================
// Text Processing Utilities
// =============================================================================

/** Sentence boundary regex — matches `. ! ?` followed by space + capital letter, or end of string */
const SENTENCE_BOUNDARY = /[.!?]\s+(?=[A-Z])|[.!?]$/g;

/** Paragraph boundary regex (double newline or more) */
const PARAGRAPH_BOUNDARY = /\n\s*\n/g;

/**
 * Estimate model tokens for chunk budgeting.
 *
 * This is intentionally dependency-free so the domain package stays pure. It
 * should overestimate rather than underestimate; exact tokenizer support can be
 * added later behind this function without changing chunking call sites.
 */
export function estimateTokenCount(text: string): number {
	const normalized = text.trim();
	if (normalized.length === 0) return 0;

	const compactWhitespace = normalized.replace(/\s+/g, " ");
	const punctuationCount = compactWhitespace.match(/[.,;:!?()[\]{}"'`~|]/g)?.length ?? 0;
	const structuralLineBonus = Math.floor((normalized.match(/\n/g)?.length ?? 0) / 2);

	return Math.max(
		1,
		Math.ceil((compactWhitespace.length + punctuationCount * 0.5) / ESTIMATED_CHARS_PER_TOKEN) +
			structuralLineBonus,
	);
}

function countTokens(text: string, tokenCounter: TokenCounter | undefined): number {
	if (tokenCounter === undefined) return estimateTokenCount(text);
	return tokenCounter.count(text);
}

function findParagraphBreaks(text: string): number[] {
	const breaks: number[] = [];
	const regex = new RegExp(PARAGRAPH_BOUNDARY.source, "g");
	let m: RegExpExecArray | null;
	m = regex.exec(text);
	while (m !== null) {
		breaks.push(m.index + m[0].length);
		m = regex.exec(text);
	}
	return breaks;
}

function findSentenceBreaks(text: string): number[] {
	const breaks: number[] = [];
	const regex = new RegExp(SENTENCE_BOUNDARY.source, "g");
	let m: RegExpExecArray | null;
	m = regex.exec(text);
	while (m !== null) {
		breaks.push(m.index + m[0].length);
		m = regex.exec(text);
	}
	return breaks;
}

/**
 * Find the best break point at or before a hard token-budget end position.
 * Preference order: paragraph break → sentence break → word boundary.
 */
function findBestBreakPoint(
	text: string,
	currentPos: number,
	hardEnd: number,
	options: ValidatedChunkOptions,
): number {
	const searchWindow = Math.min(options.overlap * ESTIMATED_CHARS_PER_TOKEN, 500);
	const windowStart = Math.max(currentPos, hardEnd - searchWindow);
	const windowEnd = hardEnd;

	if (options.preserveParagraphs) {
		let bestParagraphBreak: number | undefined;
		for (const bp of findParagraphBreaks(text)) {
			if (bp >= windowStart && bp <= windowEnd) {
				bestParagraphBreak = bp;
			}
		}
		if (bestParagraphBreak !== undefined) return bestParagraphBreak;
	}

	if (options.preserveSentences) {
		const sentenceBreaks = findSentenceBreaks(text);
		let closest = hardEnd;
		let closestDist = Number.MAX_VALUE;
		for (const bp of sentenceBreaks) {
			if (bp >= windowStart && bp <= windowEnd) {
				const d = Math.abs(bp - hardEnd);
				if (d < closestDist) {
					closestDist = d;
					closest = bp;
				}
			}
		}
		if (closestDist !== Number.MAX_VALUE) return closest;
	}

	const wordBoundary = text.lastIndexOf(" ", hardEnd);
	if (wordBoundary > windowStart) return wordBoundary + 1;

	return hardEnd;
}

function findMaxEndForTokenBudget(
	text: string,
	currentPos: number,
	tokenBudget: number,
	tokenCounter: TokenCounter | undefined,
): number {
	let low = currentPos + 1;
	let high = text.length;
	let best = currentPos;

	while (low <= high) {
		const mid = Math.floor((low + high) / 2);
		const tokenCount = countTokens(text.slice(currentPos, mid), tokenCounter);
		if (tokenCount <= tokenBudget) {
			best = mid;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}

	return best > currentPos ? best : Math.min(text.length, currentPos + 1);
}

function findChunkEnd(text: string, currentPos: number, opts: ValidatedChunkOptions): number {
	if (countTokens(text.slice(currentPos), opts.tokenCounter) <= opts.chunkSize) {
		return text.length;
	}

	const hardEnd = findMaxEndForTokenBudget(text, currentPos, opts.chunkSize, opts.tokenCounter);
	return findBestBreakPoint(text, currentPos, hardEnd, opts);
}

function findOverlapStart(
	text: string,
	currentPos: number,
	endPos: number,
	overlapTokens: number,
	tokenCounter: TokenCounter | undefined,
): number {
	if (overlapTokens <= 0) return endPos;
	if (countTokens(text.slice(currentPos, endPos), tokenCounter) <= overlapTokens) return currentPos;

	let low = currentPos;
	let high = endPos;
	let best = endPos;

	while (low <= high) {
		const mid = Math.floor((low + high) / 2);
		const tokenCount = countTokens(text.slice(mid, endPos), tokenCounter);
		if (tokenCount <= overlapTokens) {
			best = mid;
			high = mid - 1;
		} else {
			low = mid + 1;
		}
	}

	while (best > currentPos) {
		const previousChar = text[best - 1];
		if (previousChar === undefined || !/\S/.test(previousChar)) break;
		best--;
	}

	return best;
}

// =============================================================================
// Chunk ID Generation
// =============================================================================

/**
 * Generate a deterministic chunk ID as a proper UUID.
 *
 * Produces a UUID v4-shaped identifier (version nibble = 4, variant bits = 10xx)
 * from four independent 32-bit MurmurHash-style hashes of the chunk key.
 * This satisfies Qdrant's requirement that point IDs be either a UUID or an
 * unsigned integer, while remaining fully deterministic and collision-resistant.
 */
function generateChunkId(
	documentId: DocId,
	index: number,
	charStart: number,
	charEnd: number,
): ChunkId {
	const input = `${documentId}:${index}:${charStart}:${charEnd}`;

	const seeds: readonly number[] = [0x9e3779b9, 0x6c62272e, 0xbf58476d, 0x94d049bb];
	const h = seeds.map((seed) => {
		let v = seed;
		for (let i = 0; i < input.length; i++) {
			v = Math.imul(v ^ input.charCodeAt(i), 0x5bd1e995);
			v ^= v >>> 13;
			v = Math.imul(v, 0x9e3779b9);
		}
		return v >>> 0;
	}) as [number, number, number, number];

	const g1 = h[0].toString(16).padStart(8, "0");
	const g2 = (h[1] >>> 16).toString(16).padStart(4, "0");
	const g3 = `4${(h[1] & 0x0fff).toString(16).padStart(3, "0")}`;
	const g4 = (0x8000 | (h[2] & 0x3fff)).toString(16).padStart(4, "0");
	const g5 = (h[2] & 0xffff).toString(16).padStart(4, "0") + h[3].toString(16).padStart(8, "0");

	return chunkId(`${g1}-${g2}-${g3}-${g4}-${g5}`);
}

// =============================================================================
// Structure Detection
// =============================================================================

type StructureType = "code_block" | "table" | "list";

interface TextSegment {
	readonly text: string;
	readonly start: number;
	readonly end: number;
	readonly type: StructureType | "text";
}

interface StructuralBlock {
	readonly type: StructureType;
	readonly start: number;
	readonly end: number;
}

function detectCodeBlocks(text: string): StructuralBlock[] {
	const blocks: StructuralBlock[] = [];
	const regex = /^(`{3,}|~{3,}).*\n[\s\S]*?^(\1)\s*$/gm;
	let m: RegExpExecArray | null;
	m = regex.exec(text);
	while (m !== null) {
		blocks.push({ type: "code_block", start: m.index, end: m.index + m[0].length });
		m = regex.exec(text);
	}
	return blocks;
}

function detectTables(text: string): StructuralBlock[] {
	const blocks: StructuralBlock[] = [];
	const regex = /^(\|[^\n]+\|\s*\n)(\|[\s:]*-+[\s:|-]*\|\s*\n)((?:\|[^\n]+\|[ \t]*(?:\n|$))*)/gm;
	let m: RegExpExecArray | null;
	m = regex.exec(text);
	while (m !== null) {
		const matchText = m[0].replace(/\n$/, "");
		blocks.push({ type: "table", start: m.index, end: m.index + matchText.length });
		m = regex.exec(text);
	}
	return blocks;
}

function detectLists(text: string): StructuralBlock[] {
	const blocks: StructuralBlock[] = [];
	const lines = text.split("\n");
	let listStart = -1;
	let listEnd = -1;
	let charPos = 0;
	let inList = false;

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] as string;
		const lineStart = charPos;
		const lineEnd = charPos + line.length;
		charPos = lineEnd + 1;

		const isListItem = /^(\s*)([-*+]|\d+\.)\s+/.test(line);
		const isContinuation = inList && /^\s+\S/.test(line) && !isListItem;
		const isEmptyInList = inList && line.trim() === "";

		if (isListItem || isContinuation) {
			if (!inList) {
				listStart = lineStart;
				inList = true;
			}
			listEnd = lineEnd;
		} else if (isEmptyInList) {
			let continuesList = false;
			for (let j = i + 1; j < lines.length; j++) {
				const nextLine = lines[j] as string;
				if (nextLine.trim() === "") continue;
				if (/^(\s*)([-*+]|\d+\.)\s+/.test(nextLine)) continuesList = true;
				break;
			}
			if (!continuesList) {
				if (listStart >= 0) blocks.push({ type: "list", start: listStart, end: listEnd });
				inList = false;
				listStart = -1;
			}
		} else {
			if (inList && listStart >= 0) blocks.push({ type: "list", start: listStart, end: listEnd });
			inList = false;
			listStart = -1;
		}
	}

	if (inList && listStart >= 0) blocks.push({ type: "list", start: listStart, end: listEnd });
	return blocks;
}

/**
 * Parse text into segments of plain text and structural blocks.
 * Code blocks take priority over tables, which take priority over lists.
 */
function parseSegments(text: string): TextSegment[] {
	const allBlocks: StructuralBlock[] = [
		...detectCodeBlocks(text),
		...detectTables(text),
		...detectLists(text),
	].sort((a, b) => a.start - b.start);

	const resolvedBlocks: StructuralBlock[] = [];
	for (const block of allBlocks) {
		if (!resolvedBlocks.some((e) => block.start < e.end && block.end > e.start)) {
			resolvedBlocks.push(block);
		}
	}

	const segments: TextSegment[] = [];
	let pos = 0;

	for (const block of resolvedBlocks) {
		if (block.start > pos) {
			const plainText = text.slice(pos, block.start);
			if (plainText.trim().length > 0) {
				segments.push({ text: plainText, start: pos, end: block.start, type: "text" });
			}
		}
		segments.push({
			text: text.slice(block.start, block.end),
			start: block.start,
			end: block.end,
			type: block.type,
		});
		pos = block.end;
	}

	if (pos < text.length) {
		const plainText = text.slice(pos);
		if (plainText.trim().length > 0) {
			segments.push({ text: plainText, start: pos, end: text.length, type: "text" });
		}
	}

	return segments;
}

// =============================================================================
// Structure Splitting (for oversized structures)
// =============================================================================

function splitTable(
	tableText: string,
	maxTokens: number,
	tokenCounter: TokenCounter | undefined,
): string[] {
	const lines = tableText.split("\n").filter((l) => l.trim().length > 0);
	if (lines.length < 2) return [tableText];
	const headerRow = lines[0] as string;
	const separatorRow = lines[1] as string;
	const dataRows = lines.slice(2);
	const headerBlock = `${headerRow}\n${separatorRow}`;
	if (dataRows.length === 0) return [tableText];

	const parts: string[] = [];
	let currentRows: string[] = [];

	for (const row of dataRows) {
		const candidateRows = [...currentRows, row];
		const candidate = `${headerBlock}\n${candidateRows.join("\n")}`;
		if (countTokens(candidate, tokenCounter) > maxTokens && currentRows.length > 0) {
			parts.push(`${headerBlock}\n${currentRows.join("\n")}`);
			currentRows = [];
		}
		currentRows.push(row);
	}
	if (currentRows.length > 0) parts.push(`${headerBlock}\n${currentRows.join("\n")}`);
	return parts;
}

function splitCodeBlock(
	codeText: string,
	maxTokens: number,
	tokenCounter: TokenCounter | undefined,
): string[] {
	const lines = codeText.split("\n");
	if (lines.length < 3) return [codeText];
	const openFence = lines[0] as string;
	const closeFence = lines[lines.length - 1] as string;
	const codeLines = lines.slice(1, -1);
	if (codeLines.length === 0) return [codeText];

	const parts: string[] = [];
	let currentLines: string[] = [];

	for (const line of codeLines) {
		const candidateLines = [...currentLines, line];
		const candidate = `${openFence}\n${candidateLines.join("\n")}\n${closeFence}`;
		if (countTokens(candidate, tokenCounter) > maxTokens && currentLines.length > 0) {
			parts.push(`${openFence}\n${currentLines.join("\n")}\n${closeFence}`);
			currentLines = [];
		}
		currentLines.push(line);
	}
	if (currentLines.length > 0)
		parts.push(`${openFence}\n${currentLines.join("\n")}\n${closeFence}`);
	return parts;
}

function splitList(
	listText: string,
	maxTokens: number,
	tokenCounter: TokenCounter | undefined,
): string[] {
	const lines = listText.split("\n");
	const items: string[][] = [];
	let currentItem: string[] = [];

	for (const line of lines) {
		if (line.trim() === "") {
			if (currentItem.length > 0) currentItem.push(line);
			continue;
		}
		const isTopLevel = /^([-*+]|\d+\.)\s+/.test(line);
		if (isTopLevel && currentItem.length > 0) {
			items.push(currentItem);
			currentItem = [line];
		} else {
			currentItem.push(line);
		}
	}
	if (currentItem.length > 0) items.push(currentItem);
	if (items.length === 0) return [listText];

	const parts: string[] = [];
	let currentItems: string[][] = [];

	for (const item of items) {
		const candidateItems = [...currentItems, item];
		const candidate = candidateItems.map((i) => i.join("\n")).join("\n");
		if (countTokens(candidate, tokenCounter) > maxTokens && currentItems.length > 0) {
			parts.push(currentItems.map((i) => i.join("\n")).join("\n"));
			currentItems = [];
		}
		currentItems.push(item);
	}
	if (currentItems.length > 0) parts.push(currentItems.map((i) => i.join("\n")).join("\n"));
	return parts;
}

function splitStructure(
	segment: TextSegment,
	maxTokens: number,
	tokenCounter: TokenCounter | undefined,
): string[] {
	switch (segment.type) {
		case "table":
			return splitTable(segment.text, maxTokens, tokenCounter);
		case "code_block":
			return splitCodeBlock(segment.text, maxTokens, tokenCounter);
		case "list":
			return splitList(segment.text, maxTokens, tokenCounter);
		default:
			return [segment.text];
	}
}

// =============================================================================
// Plain Text Chunking
// =============================================================================

interface PlainTextChunk {
	readonly text: string;
	readonly start: number;
	readonly end: number;
	readonly tokenCount: number;
}

/**
 * Chunk plain text using paragraph/sentence boundary detection.
 * Overlap is snapped to a word boundary so chunks never start mid-word.
 *
 * @param text - text to chunk (relative to baseOffset)
 * @param baseOffset - byte offset of `text` within the full document
 */
function chunkPlainText(
	text: string,
	baseOffset: number,
	opts: ValidatedChunkOptions,
): PlainTextChunk[] {
	const result: PlainTextChunk[] = [];
	let currentPos = 0;

	while (currentPos < text.length) {
		const endPos = findChunkEnd(text, currentPos, opts);

		const chunkText = text.slice(currentPos, endPos).trim();
		if (chunkText.length > 0) {
			result.push({
				text: chunkText,
				start: baseOffset + currentPos,
				end: baseOffset + endPos,
				tokenCount: countTokens(chunkText, opts.tokenCounter),
			});
		}

		// If we consumed the entire remaining text, stop — no overlap tail needed.
		if (endPos >= text.length) break;

		const nextPos = findOverlapStart(text, currentPos, endPos, opts.overlap, opts.tokenCounter);
		if (nextPos <= currentPos) {
			currentPos = endPos;
		} else {
			currentPos = nextPos;
		}
	}

	return result;
}

// =============================================================================
// Main Chunking Function
// =============================================================================

/**
 * Split document text into chunks for indexing.
 *
 * The pipeline is:
 *   1. `parseHeaderSections` — split at Markdown headers, building the full
 *      breadcrumb path for each section.
 *   2. `parseSegments` — within each section, detect code blocks, tables, and
 *      lists and keep them atomic.
 *   3. `chunkPlainText` — split plain-text runs at paragraph/sentence/word
 *      boundaries with word-boundary-snapped overlap.
 *
 * Every chunk carries `section` = "H1 > H2 > H3" so the embedding includes
 * structural context and retrieval filters can target specific sections.
 */
export function chunkDocument(
	documentId: DocId,
	text: string,
	options?: ChunkOptions,
): Result<ChunkResult, ChunkError> {
	if (text.length === 0) {
		return err(emptyContentError());
	}

	const validatedOptions = validateOptions(options);
	if (!validatedOptions.ok) return validatedOptions;
	const opts = validatedOptions.value;

	// --- Pass 1: header-first split ---
	const headerSections = opts.includeSections
		? parseHeaderSections(text)
		: [{ headerPath: [] as string[], text, start: 0 }];

	const chunks: Chunk[] = [];
	let chunkIndex = 0;

	for (const section of headerSections) {
		// Format the breadcrumb label stored in each chunk's `section` field.
		const sectionLabel = section.headerPath.length > 0 ? section.headerPath.join(" > ") : undefined;

		// --- Pass 2: structure-aware segmentation within the section ---
		const segments = parseSegments(section.text);

		// Accumulate small adjacent text segments so they form a single chunk
		// rather than many tiny ones. Structural blocks flush the accumulator.
		let accText = "";
		let accRelativeStart = -1; // position within section.text

		const flushAccumulator = (): void => {
			if (accText.trim().length === 0) return;

			const baseOffset = section.start + accRelativeStart;
			const subChunks = chunkPlainText(accText, baseOffset, opts);

			for (const sc of subChunks) {
				const id = generateChunkId(documentId, chunkIndex, sc.start, sc.end);
				chunks.push(
					createChunk({
						id,
						documentId,
						text: sc.text,
						index: chunkIndex,
						charStart: sc.start,
						charEnd: sc.end,
						tokenCount: sc.tokenCount,
						...(sectionLabel !== undefined ? { section: sectionLabel } : {}),
					}),
				);
				chunkIndex++;
			}

			accText = "";
			accRelativeStart = -1;
		};

		for (const segment of segments) {
			if (segment.type === "text") {
				if (accRelativeStart === -1) accRelativeStart = segment.start;
				accText += segment.text;
				continue;
			}

			// Structural block —
			const segmentTokens = countTokens(segment.text, opts.tokenCounter);
			if (segmentTokens <= opts.chunkSize) {
				if (countTokens(accText + segment.text, opts.tokenCounter) <= opts.chunkSize) {
					// Fits in the accumulator
					if (accRelativeStart === -1) accRelativeStart = segment.start;
					accText += segment.text;
				} else {
					// Flush, then emit structure as its own chunk
					flushAccumulator();
					const absStart = section.start + segment.start;
					const absEnd = section.start + segment.end;
					const id = generateChunkId(documentId, chunkIndex, absStart, absEnd);
					chunks.push(
						createChunk({
							id,
							documentId,
							text: segment.text.trim(),
							index: chunkIndex,
							charStart: absStart,
							charEnd: absEnd,
							tokenCount: countTokens(segment.text.trim(), opts.tokenCounter),
							...(sectionLabel !== undefined ? { section: sectionLabel } : {}),
						}),
					);
					chunkIndex++;
				}
			} else {
				// Oversized structure: flush, then split at internal boundaries
				flushAccumulator();
				const parts = splitStructure(segment, opts.chunkSize, opts.tokenCounter);
				let partStart = section.start + segment.start;
				for (const part of parts) {
					const trimmed = part.trim();
					if (trimmed.length === 0) continue;
					const partEnd = partStart + part.length;
					const id = generateChunkId(documentId, chunkIndex, partStart, partEnd);
					chunks.push(
						createChunk({
							id,
							documentId,
							text: trimmed,
							index: chunkIndex,
							charStart: partStart,
							charEnd: partEnd,
							tokenCount: countTokens(trimmed, opts.tokenCounter),
							...(sectionLabel !== undefined ? { section: sectionLabel } : {}),
						}),
					);
					chunkIndex++;
					partStart = partEnd;
				}
			}
		}

		// Flush any remaining text from this section
		flushAccumulator();
	}

	return ok({
		chunks,
		totalCharacters: text.length,
		totalTokens: countTokens(text, opts.tokenCounter),
		sectionsDetected: headerSections.filter((s) => s.headerPath.length > 0).length,
	});
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Estimate the number of chunks for a given text or character length.
 */
export function estimateChunkCount(textOrLength: string | number, options?: ChunkOptions): number {
	const chunkSize = options?.chunkSize ?? DEFAULT_CHUNK_SIZE;
	const overlap = options?.overlap ?? DEFAULT_CHUNK_OVERLAP;
	const tokenCount =
		typeof textOrLength === "number"
			? Math.ceil(textOrLength / ESTIMATED_CHARS_PER_TOKEN)
			: countTokens(textOrLength, options?.tokenCounter);
	if (tokenCount <= chunkSize) return 1;
	return Math.ceil((tokenCount - overlap) / (chunkSize - overlap));
}

/**
 * Get chunks within a character range
 */
export function getChunksInRange(
	chunks: readonly Chunk[],
	startChar: number,
	endChar: number,
): readonly Chunk[] {
	return chunks.filter((c) => c.charStart < endChar && c.charEnd > startChar);
}

/**
 * Find the chunk containing a specific character position
 */
export function findChunkAtPosition(
	chunks: readonly Chunk[],
	charPosition: number,
): Chunk | undefined {
	return chunks.find((c) => c.charStart <= charPosition && c.charEnd > charPosition);
}
