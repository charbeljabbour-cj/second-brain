/**
 * Readwise Clients
 *
 * Exports for Reader and Readwise Highlights API clients.
 */

// Reader Client
export { ReaderClient, createReaderClient } from "./reader-client.ts";

// Readwise Highlights Client
export { ReadwiseClient, createReadwiseClient } from "./readwise-client.ts";

// Errors
export {
	type ReaderError,
	type ReaderRateLimitError,
	type ReaderAuthError,
	type ReaderApiError,
	type ReadwiseError,
	type ReadwiseRateLimitError,
	type ReadwiseAuthError,
	type ReadwiseApiError,
	readerRateLimitError,
	readerAuthError,
	readerApiError,
	readwiseRateLimitError,
	readwiseAuthError,
	readwiseApiError,
} from "./errors.ts";

// Schemas (for testing and validation)
export {
	ReaderDocumentSchema,
	ReaderListResponseSchema,
	ReadwiseHighlightSchema,
	ReadwiseListResponseSchema,
	ReadwiseExportBookSchema,
	ReadwiseExportHighlightSchema,
	ReadwiseExportResponseSchema,
	CreateHighlightRequestSchema,
	BatchCreateResponseSchema,
	type ReaderDocumentResponse,
	type ReaderListResponse,
	type ReadwiseHighlightResponse,
	type ReadwiseListResponse,
	type ReadwiseExportBookResponse,
	type ReadwiseExportHighlightResponse,
	type ReadwiseExportResponse,
} from "./schemas.ts";
