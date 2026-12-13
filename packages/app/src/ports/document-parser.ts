/**
 * Provider-neutral structured document parsing port.
 *
 * Parser implementations may be hosted services (Reducto) or internal
 * services (Docling). Downstream indexing only depends on this normalized
 * result and never on a provider response shape.
 */

import type { Result } from "@my-second-brain/shared";

export type DocumentBlockType =
	| "Header"
	| "Footer"
	| "Title"
	| "SectionHeader"
	| "PageNumber"
	| "ListItem"
	| "Figure"
	| "Table"
	| "KeyValue"
	| "Text"
	| "Comment"
	| "Signature";

export interface DocumentBoundingBox {
	readonly left: number;
	readonly top: number;
	readonly width: number;
	readonly height: number;
	readonly page: number;
}

export type DocumentImageSource =
	| { readonly kind: "url"; readonly url: string }
	| { readonly kind: "inline"; readonly bytes: Uint8Array; readonly contentType: string };

export interface DocumentTableCell {
	readonly text: string;
	readonly rowStart: number;
	readonly rowEnd: number;
	readonly columnStart: number;
	readonly columnEnd: number;
	readonly rowSpan: number;
	readonly columnSpan: number;
	readonly columnHeader: boolean;
	readonly rowHeader: boolean;
}

export interface DocumentTableData {
	readonly rowCount: number;
	readonly columnCount: number;
	readonly cells: readonly DocumentTableCell[];
	readonly markdown: string;
	readonly html: string;
}

export interface DocumentPageImage {
	readonly page: number;
	readonly width: number;
	readonly height: number;
	readonly text: string;
	readonly image?: DocumentImageSource;
}

export interface DocumentBlock {
	readonly type: DocumentBlockType;
	readonly content: string;
	readonly bbox?: DocumentBoundingBox;
	readonly image?: DocumentImageSource;
	readonly confidence?: number;
	readonly providerItemRef?: string;
	readonly table?: DocumentTableData;
}

export interface DocumentChunk {
	readonly content: string;
	readonly embed?: string;
	readonly blocks: readonly DocumentBlock[];
}

export interface DocumentParseResult {
	readonly provider: "reducto" | "docling" | "paddleocr";
	readonly providerVersion: string;
	readonly jobId: string;
	readonly durationSec: number;
	readonly pageCount: number;
	readonly chunks: readonly DocumentChunk[];
	readonly pages?: readonly DocumentPageImage[];
}

export type DocumentParserInput =
	| { readonly kind: "url"; readonly url: string; readonly filename?: string }
	| {
			readonly kind: "file";
			readonly bytes: Uint8Array;
			readonly filename: string;
			readonly contentType: string;
	  };

export interface DocumentParserError {
	readonly code: string;
	readonly message: string;
	readonly retryable: boolean;
}

export interface DocumentParserOptions {
	readonly chunkMode?: "variable" | "section" | "page" | "disabled";
	readonly chunkSize?: number;
	readonly embeddingOptimized?: boolean;
	readonly summarizeFigures?: boolean;
	readonly tableFormat?: "md" | "html";
	readonly returnImages?: readonly ("figure" | "table")[];
	readonly returnPageImages?: boolean;
	readonly pageRange?: string;
	readonly doOcr?: boolean;
	readonly forceOcr?: boolean;
	readonly tableCellMatching?: boolean;
	readonly tableStructurePreset?: string;
	readonly layoutPreset?: string;
	readonly imagesScale?: number;
}

export interface IDocumentParserClient {
	parse(
		input: DocumentParserInput,
		options?: DocumentParserOptions,
	): Promise<Result<DocumentParseResult, DocumentParserError>>;
}
