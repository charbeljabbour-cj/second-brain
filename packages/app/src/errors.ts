/**
 * Application Layer Error Types
 *
 * Typed errors for all use cases. Each error has a unique code and contextual message.
 */

// =============================================================================
// Base Error Types
// =============================================================================

/**
 * Base application error with code for discrimination
 */
interface BaseAppError {
	readonly code: string;
	readonly message: string;
	readonly cause?: unknown;
}

// =============================================================================
// Ingest Errors
// =============================================================================

export interface ReaderRateLimitError extends BaseAppError {
	readonly code: "READER_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface ReaderAuthError extends BaseAppError {
	readonly code: "READER_AUTH_ERROR";
}

export interface ReaderApiError extends BaseAppError {
	readonly code: "READER_API_ERROR";
	readonly statusCode?: number;
}

export interface IngestValidationError extends BaseAppError {
	readonly code: "INGEST_VALIDATION_ERROR";
	readonly field?: string;
}

export interface IngestDbError extends BaseAppError {
	readonly code: "INGEST_DB_ERROR";
}

export type IngestError =
	| ReaderRateLimitError
	| ReaderAuthError
	| ReaderApiError
	| IngestValidationError
	| IngestDbError;

// =============================================================================
// Distill Errors
// =============================================================================

export interface LLMFailureError extends BaseAppError {
	readonly code: "LLM_FAILURE";
	readonly model?: string;
}

export interface LLMRateLimitError extends BaseAppError {
	readonly code: "LLM_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface LLMParseError extends BaseAppError {
	readonly code: "LLM_PARSE_ERROR";
	readonly rawResponse?: string;
	readonly finishReason?: "stop" | "length" | "content_filter" | "tool_calls" | "error";
	readonly generationId?: string;
}

export interface VerbatimMismatchError extends BaseAppError {
	readonly code: "VERBATIM_MISMATCH";
	readonly candidateIndex: number;
	readonly text: string;
}

export interface ReadwiseApiError extends BaseAppError {
	readonly code: "READWISE_API_ERROR";
	readonly statusCode?: number;
}

// =============================================================================
// Highlight Ingest Errors
// =============================================================================

export interface ReadwiseRateLimitError extends BaseAppError {
	readonly code: "READWISE_RATE_LIMIT";
	readonly retryAfterMs?: number;
}

export interface ReadwiseAuthError extends BaseAppError {
	readonly code: "READWISE_AUTH_ERROR";
}

export interface HighlightIngestDbError extends BaseAppError {
	readonly code: "HIGHLIGHT_INGEST_DB_ERROR";
}

export interface HighlightIngestValidationError extends BaseAppError {
	readonly code: "HIGHLIGHT_INGEST_VALIDATION_ERROR";
	readonly field?: string;
}

export type HighlightIngestError =
	| ReadwiseRateLimitError
	| ReadwiseAuthError
	| ReadwiseApiError
	| HighlightIngestDbError
	| HighlightIngestValidationError;

export interface DistillValidationError extends BaseAppError {
	readonly code: "DISTILL_VALIDATION_ERROR";
	readonly field?: string;
}

export interface DistillDbError extends BaseAppError {
	readonly code: "DISTILL_DB_ERROR";
}

export interface DocumentNotFoundError extends BaseAppError {
	readonly code: "DOCUMENT_NOT_FOUND";
	readonly docId: string;
}

export interface ProposalNotFoundError extends BaseAppError {
	readonly code: "PROPOSAL_NOT_FOUND";
	readonly proposalId?: string;
	readonly docId?: string;
}

export interface NoApprovedHighlightsError extends BaseAppError {
	readonly code: "NO_APPROVED_HIGHLIGHTS";
	readonly docId: string;
}

export type DistillError =
	| LLMFailureError
	| LLMRateLimitError
	| LLMParseError
	| VerbatimMismatchError
	| ReadwiseApiError
	| DistillValidationError
	| DistillDbError
	| DocumentNotFoundError
	| ProposalNotFoundError
	| NoApprovedHighlightsError;

// =============================================================================
// Transcription Errors
// =============================================================================

export interface TranscriptionError extends BaseAppError {
	readonly code: "TRANSCRIPTION_ERROR";
	readonly model?: string;
}

// =============================================================================
// Document Parsing Errors
// =============================================================================

export interface DocumentParsingError extends BaseAppError {
	readonly code: "DOCUMENT_PARSING_ERROR";
	readonly jobId?: string;
}

// =============================================================================
// Video Understanding Errors
// =============================================================================

export interface VideoUnderstandingError extends BaseAppError {
	readonly code: "VIDEO_UNDERSTANDING_ERROR";
	readonly taskId?: string;
}

// =============================================================================
// Index Errors
// =============================================================================

export interface EmbeddingError extends BaseAppError {
	readonly code: "EMBEDDING_ERROR";
	readonly model?: string;
}

export interface VectorStoreError extends BaseAppError {
	readonly code: "VECTOR_STORE_ERROR";
	readonly operation?: string;
}

export interface GraphError extends BaseAppError {
	readonly code: "GRAPH_ERROR";
	readonly operation?: string;
}

export interface IndexValidationError extends BaseAppError {
	readonly code: "INDEX_VALIDATION_ERROR";
	readonly field?: string;
}

export interface IndexDbError extends BaseAppError {
	readonly code: "INDEX_DB_ERROR";
}

export interface ChunkingError extends BaseAppError {
	readonly code: "CHUNKING_ERROR";
}

export type IndexError =
	| EmbeddingError
	| VectorStoreError
	| GraphError
	| IndexValidationError
	| IndexDbError
	| DocumentNotFoundError
	| ChunkingError;

// =============================================================================
// Query Errors
// =============================================================================

export interface RerankError extends BaseAppError {
	readonly code: "RERANK_ERROR";
}

export interface QueryValidationError extends BaseAppError {
	readonly code: "QUERY_VALIDATION_ERROR";
	readonly field?: string;
}

export interface NoResultsError extends BaseAppError {
	readonly code: "NO_RESULTS";
	readonly query: string;
}

export type QueryError =
	| EmbeddingError
	| VectorStoreError
	| GraphError
	| RerankError
	| LLMFailureError
	| LLMRateLimitError
	| QueryValidationError
	| NoResultsError;

// =============================================================================
// Error Constructors
// =============================================================================

export function readerRateLimitError(retryAfterMs?: number, cause?: unknown): ReaderRateLimitError {
	return {
		code: "READER_RATE_LIMIT",
		message: `Reader API rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function readerAuthError(cause?: unknown): ReaderAuthError {
	return {
		code: "READER_AUTH_ERROR",
		message: "Reader API authentication failed. Check your API token.",
		...(cause !== undefined && { cause }),
	};
}

export function readerApiError(
	message: string,
	statusCode?: number,
	cause?: unknown,
): ReaderApiError {
	return {
		code: "READER_API_ERROR",
		message,
		...(statusCode !== undefined && { statusCode }),
		...(cause !== undefined && { cause }),
	};
}

export function ingestValidationError(message: string, field?: string): IngestValidationError {
	return {
		code: "INGEST_VALIDATION_ERROR",
		message,
		...(field !== undefined && { field }),
	};
}

export function ingestDbError(message: string, cause?: unknown): IngestDbError {
	return {
		code: "INGEST_DB_ERROR",
		message,
		...(cause !== undefined && { cause }),
	};
}

export function llmFailureError(message: string, model?: string, cause?: unknown): LLMFailureError {
	return {
		code: "LLM_FAILURE",
		message,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}

export function llmRateLimitError(retryAfterMs?: number, cause?: unknown): LLMRateLimitError {
	return {
		code: "LLM_RATE_LIMIT",
		message: `LLM rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function llmParseError(
	message: string,
	rawResponse?: string,
	cause?: unknown,
	metadata?: Pick<LLMParseError, "finishReason" | "generationId">,
): LLMParseError {
	return {
		code: "LLM_PARSE_ERROR",
		message,
		...(rawResponse !== undefined && { rawResponse }),
		...(cause !== undefined && { cause }),
		...(metadata?.finishReason !== undefined && { finishReason: metadata.finishReason }),
		...(metadata?.generationId !== undefined && { generationId: metadata.generationId }),
	};
}

export function verbatimMismatchError(
	candidateIndex: number,
	text: string,
	message?: string,
): VerbatimMismatchError {
	return {
		code: "VERBATIM_MISMATCH",
		message: message ?? `Candidate ${candidateIndex} is not a verbatim substring of source text`,
		candidateIndex,
		text,
	};
}

export function readwiseApiError(
	message: string,
	statusCode?: number,
	cause?: unknown,
): ReadwiseApiError {
	return {
		code: "READWISE_API_ERROR",
		message,
		...(statusCode !== undefined && { statusCode }),
		...(cause !== undefined && { cause }),
	};
}

export function readwiseRateLimitError(
	retryAfterMs?: number,
	cause?: unknown,
): ReadwiseRateLimitError {
	return {
		code: "READWISE_RATE_LIMIT",
		message: `Readwise API rate limit exceeded${retryAfterMs !== undefined ? `, retry after ${retryAfterMs}ms` : ""}`,
		...(retryAfterMs !== undefined && { retryAfterMs }),
		...(cause !== undefined && { cause }),
	};
}

export function readwiseAuthError(cause?: unknown): ReadwiseAuthError {
	return {
		code: "READWISE_AUTH_ERROR",
		message: "Readwise API authentication failed. Check your API token.",
		...(cause !== undefined && { cause }),
	};
}

export function highlightIngestDbError(message: string, cause?: unknown): HighlightIngestDbError {
	return {
		code: "HIGHLIGHT_INGEST_DB_ERROR",
		message,
		...(cause !== undefined && { cause }),
	};
}

export function highlightIngestValidationError(
	message: string,
	field?: string,
): HighlightIngestValidationError {
	return {
		code: "HIGHLIGHT_INGEST_VALIDATION_ERROR",
		message,
		...(field !== undefined && { field }),
	};
}

export function distillValidationError(message: string, field?: string): DistillValidationError {
	return {
		code: "DISTILL_VALIDATION_ERROR",
		message,
		...(field !== undefined && { field }),
	};
}

export function distillDbError(message: string, cause?: unknown): DistillDbError {
	return {
		code: "DISTILL_DB_ERROR",
		message,
		...(cause !== undefined && { cause }),
	};
}

export function documentNotFoundError(docId: string): DocumentNotFoundError {
	return {
		code: "DOCUMENT_NOT_FOUND",
		message: `Document not found: ${docId}`,
		docId,
	};
}

export function proposalNotFoundError(opts: {
	proposalId?: string;
	docId?: string;
}): ProposalNotFoundError {
	const identifier = opts.proposalId ?? opts.docId ?? "unknown";
	return {
		code: "PROPOSAL_NOT_FOUND",
		message: `Proposal not found for: ${identifier}`,
		...(opts.proposalId !== undefined && { proposalId: opts.proposalId }),
		...(opts.docId !== undefined && { docId: opts.docId }),
	};
}

export function noApprovedHighlightsError(docId: string): NoApprovedHighlightsError {
	return {
		code: "NO_APPROVED_HIGHLIGHTS",
		message: `No approved highlights to commit for document: ${docId}`,
		docId,
	};
}

export function embeddingError(message: string, model?: string, cause?: unknown): EmbeddingError {
	return {
		code: "EMBEDDING_ERROR",
		message,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}

export function vectorStoreError(
	message: string,
	operation?: string,
	cause?: unknown,
): VectorStoreError {
	return {
		code: "VECTOR_STORE_ERROR",
		message,
		...(operation !== undefined && { operation }),
		...(cause !== undefined && { cause }),
	};
}

export function graphError(message: string, operation?: string, cause?: unknown): GraphError {
	return {
		code: "GRAPH_ERROR",
		message,
		...(operation !== undefined && { operation }),
		...(cause !== undefined && { cause }),
	};
}

export function indexValidationError(message: string, field?: string): IndexValidationError {
	return {
		code: "INDEX_VALIDATION_ERROR",
		message,
		...(field !== undefined && { field }),
	};
}

export function indexDbError(message: string, cause?: unknown): IndexDbError {
	return {
		code: "INDEX_DB_ERROR",
		message,
		...(cause !== undefined && { cause }),
	};
}

export function chunkingError(message: string, cause?: unknown): ChunkingError {
	return {
		code: "CHUNKING_ERROR",
		message,
		...(cause !== undefined && { cause }),
	};
}

export function transcriptionError(
	message: string,
	model?: string,
	cause?: unknown,
): TranscriptionError {
	return {
		code: "TRANSCRIPTION_ERROR",
		message,
		...(model !== undefined && { model }),
		...(cause !== undefined && { cause }),
	};
}

export function documentParsingError(
	message: string,
	jobId?: string,
	cause?: unknown,
): DocumentParsingError {
	return {
		code: "DOCUMENT_PARSING_ERROR",
		message,
		...(jobId !== undefined && { jobId }),
		...(cause !== undefined && { cause }),
	};
}

export function videoUnderstandingError(
	message: string,
	taskId?: string,
	cause?: unknown,
): VideoUnderstandingError {
	return {
		code: "VIDEO_UNDERSTANDING_ERROR",
		message,
		...(taskId !== undefined && { taskId }),
		...(cause !== undefined && { cause }),
	};
}

export function rerankError(message: string, cause?: unknown): RerankError {
	return {
		code: "RERANK_ERROR",
		message,
		...(cause !== undefined && { cause }),
	};
}

export function queryValidationError(message: string, field?: string): QueryValidationError {
	return {
		code: "QUERY_VALIDATION_ERROR",
		message,
		...(field !== undefined && { field }),
	};
}

export function noResultsError(query: string): NoResultsError {
	return {
		code: "NO_RESULTS",
		message: `No results found for query: "${query}"`,
		query,
	};
}

// =============================================================================
// Type Guards
// =============================================================================

export function isHighlightIngestError(error: unknown): error is HighlightIngestError {
	if (typeof error !== "object" || error === null) return false;
	const code = (error as { code?: string }).code;
	return (
		code === "READWISE_RATE_LIMIT" ||
		code === "READWISE_AUTH_ERROR" ||
		code === "READWISE_API_ERROR" ||
		code === "HIGHLIGHT_INGEST_DB_ERROR" ||
		code === "HIGHLIGHT_INGEST_VALIDATION_ERROR"
	);
}

export function isIngestError(error: unknown): error is IngestError {
	if (typeof error !== "object" || error === null) return false;
	const code = (error as { code?: string }).code;
	return (
		code === "READER_RATE_LIMIT" ||
		code === "READER_AUTH_ERROR" ||
		code === "READER_API_ERROR" ||
		code === "INGEST_VALIDATION_ERROR" ||
		code === "INGEST_DB_ERROR"
	);
}

export function isDistillError(error: unknown): error is DistillError {
	if (typeof error !== "object" || error === null) return false;
	const code = (error as { code?: string }).code;
	return (
		code === "LLM_FAILURE" ||
		code === "LLM_RATE_LIMIT" ||
		code === "LLM_PARSE_ERROR" ||
		code === "VERBATIM_MISMATCH" ||
		code === "READWISE_API_ERROR" ||
		code === "DISTILL_VALIDATION_ERROR" ||
		code === "DISTILL_DB_ERROR" ||
		code === "DOCUMENT_NOT_FOUND" ||
		code === "PROPOSAL_NOT_FOUND" ||
		code === "NO_APPROVED_HIGHLIGHTS"
	);
}

export function isIndexError(error: unknown): error is IndexError {
	if (typeof error !== "object" || error === null) return false;
	const code = (error as { code?: string }).code;
	return (
		code === "EMBEDDING_ERROR" ||
		code === "VECTOR_STORE_ERROR" ||
		code === "GRAPH_ERROR" ||
		code === "INDEX_VALIDATION_ERROR" ||
		code === "INDEX_DB_ERROR" ||
		code === "DOCUMENT_NOT_FOUND" ||
		code === "CHUNKING_ERROR"
	);
}

export function isQueryError(error: unknown): error is QueryError {
	if (typeof error !== "object" || error === null) return false;
	const code = (error as { code?: string }).code;
	return (
		code === "EMBEDDING_ERROR" ||
		code === "VECTOR_STORE_ERROR" ||
		code === "GRAPH_ERROR" ||
		code === "RERANK_ERROR" ||
		code === "LLM_FAILURE" ||
		code === "LLM_RATE_LIMIT" ||
		code === "QUERY_VALIDATION_ERROR" ||
		code === "NO_RESULTS"
	);
}

export function isRetryableError(error: unknown): boolean {
	if (typeof error !== "object" || error === null) return false;
	const code = (error as { code?: string }).code;
	return (
		code === "READER_RATE_LIMIT" ||
		code === "READWISE_RATE_LIMIT" ||
		code === "LLM_RATE_LIMIT" ||
		code === "READER_API_ERROR" ||
		code === "READWISE_API_ERROR" ||
		code === "LLM_FAILURE" ||
		code === "EMBEDDING_ERROR" ||
		code === "VECTOR_STORE_ERROR" ||
		code === "GRAPH_ERROR" ||
		code === "RERANK_ERROR"
	);
}
