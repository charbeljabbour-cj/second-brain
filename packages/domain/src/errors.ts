/**
 * Domain Errors
 *
 * Typed error variants for domain operations.
 * These are used with the Result type for explicit error handling.
 */

/**
 * Base domain error
 */
export interface DomainError {
	readonly code: string;
	readonly message: string;
	readonly details?: unknown;
}

// =============================================================================
// Chunking Errors
// =============================================================================

export interface ChunkingError extends DomainError {
	readonly code: "CHUNKING_ERROR";
}

export interface EmptyContentError extends DomainError {
	readonly code: "EMPTY_CONTENT";
}

export interface ChunkTooLargeError extends DomainError {
	readonly code: "CHUNK_TOO_LARGE";
	readonly details: {
		readonly chunkSize: number;
		readonly maxSize: number;
	};
}

export interface InvalidChunkOptionsError extends DomainError {
	readonly code: "INVALID_CHUNK_OPTIONS";
	readonly details: {
		readonly field: string;
		readonly reason: string;
	};
}

export type ChunkError =
	| ChunkingError
	| EmptyContentError
	| ChunkTooLargeError
	| InvalidChunkOptionsError;

// =============================================================================
// Verbatim Validation Errors
// =============================================================================

export interface VerbatimNotFoundError extends DomainError {
	readonly code: "VERBATIM_NOT_FOUND";
	readonly details: {
		readonly candidateText: string;
		readonly searchedLength: number;
	};
}

export interface VerbatimHashMismatchError extends DomainError {
	readonly code: "VERBATIM_HASH_MISMATCH";
	readonly details: {
		readonly expectedHash: string;
		readonly actualHash: string;
	};
}

export interface VerbatimPositionMismatchError extends DomainError {
	readonly code: "VERBATIM_POSITION_MISMATCH";
	readonly details: {
		readonly expectedStart: number;
		readonly expectedEnd: number;
		readonly actualStart: number;
		readonly actualEnd: number;
	};
}

export interface InvalidVerbatimTextError extends DomainError {
	readonly code: "INVALID_VERBATIM_TEXT";
	readonly details: {
		readonly reason: string;
	};
}

export type VerbatimError =
	| VerbatimNotFoundError
	| VerbatimHashMismatchError
	| VerbatimPositionMismatchError
	| InvalidVerbatimTextError;

// =============================================================================
// Concept Errors
// =============================================================================

export interface ConceptNotFoundError extends DomainError {
	readonly code: "CONCEPT_NOT_FOUND";
	readonly details: {
		readonly conceptId: string;
	};
}

export interface MergeConflictError extends DomainError {
	readonly code: "MERGE_CONFLICT";
	readonly details: {
		readonly sourceId: string;
		readonly targetId: string;
		readonly reason: string;
	};
}

export interface CyclicMergeError extends DomainError {
	readonly code: "CYCLIC_MERGE";
	readonly details: {
		readonly conceptIds: readonly string[];
	};
}

export interface InvalidConceptError extends DomainError {
	readonly code: "INVALID_CONCEPT";
	readonly details: {
		readonly field: string;
		readonly reason: string;
	};
}

export type ConceptError =
	| ConceptNotFoundError
	| MergeConflictError
	| CyclicMergeError
	| InvalidConceptError;

// =============================================================================
// Error Factory Functions
// =============================================================================

export function chunkingError(message: string): ChunkingError {
	return { code: "CHUNKING_ERROR", message };
}

export function emptyContentError(): EmptyContentError {
	return { code: "EMPTY_CONTENT", message: "Document has no content to chunk" };
}

export function chunkTooLargeError(chunkSize: number, maxSize: number): ChunkTooLargeError {
	return {
		code: "CHUNK_TOO_LARGE",
		message: `Chunk size ${chunkSize} exceeds maximum ${maxSize}`,
		details: { chunkSize, maxSize },
	};
}

export function invalidChunkOptionsError(field: string, reason: string): InvalidChunkOptionsError {
	return {
		code: "INVALID_CHUNK_OPTIONS",
		message: `Invalid chunk option '${field}': ${reason}`,
		details: { field, reason },
	};
}

export function verbatimNotFoundError(
	candidateText: string,
	searchedLength: number,
): VerbatimNotFoundError {
	const truncated = candidateText.length > 50 ? `${candidateText.slice(0, 50)}...` : candidateText;
	return {
		code: "VERBATIM_NOT_FOUND",
		message: `Candidate text not found in source: "${truncated}"`,
		details: { candidateText, searchedLength },
	};
}

export function verbatimHashMismatchError(
	expectedHash: string,
	actualHash: string,
): VerbatimHashMismatchError {
	return {
		code: "VERBATIM_HASH_MISMATCH",
		message: `Text hash mismatch: expected ${expectedHash}, got ${actualHash}`,
		details: { expectedHash, actualHash },
	};
}

export function verbatimPositionMismatchError(
	expectedStart: number,
	expectedEnd: number,
	actualStart: number,
	actualEnd: number,
): VerbatimPositionMismatchError {
	return {
		code: "VERBATIM_POSITION_MISMATCH",
		message: `Position mismatch: expected [${expectedStart}, ${expectedEnd}], found at [${actualStart}, ${actualEnd}]`,
		details: { expectedStart, expectedEnd, actualStart, actualEnd },
	};
}

export function invalidVerbatimTextError(reason: string): InvalidVerbatimTextError {
	return {
		code: "INVALID_VERBATIM_TEXT",
		message: `Invalid verbatim text: ${reason}`,
		details: { reason },
	};
}

export function conceptNotFoundError(conceptId: string): ConceptNotFoundError {
	return {
		code: "CONCEPT_NOT_FOUND",
		message: `Concept not found: ${conceptId}`,
		details: { conceptId },
	};
}

export function mergeConflictError(
	sourceId: string,
	targetId: string,
	reason: string,
): MergeConflictError {
	return {
		code: "MERGE_CONFLICT",
		message: `Cannot merge concept ${sourceId} into ${targetId}: ${reason}`,
		details: { sourceId, targetId, reason },
	};
}

export function cyclicMergeError(conceptIds: readonly string[]): CyclicMergeError {
	return {
		code: "CYCLIC_MERGE",
		message: `Cyclic merge detected involving concepts: ${conceptIds.join(", ")}`,
		details: { conceptIds },
	};
}

export function invalidConceptError(field: string, reason: string): InvalidConceptError {
	return {
		code: "INVALID_CONCEPT",
		message: `Invalid concept field '${field}': ${reason}`,
		details: { field, reason },
	};
}

// =============================================================================
// Type Guards
// =============================================================================

export function isChunkError(error: DomainError): error is ChunkError {
	return (
		error.code === "CHUNKING_ERROR" ||
		error.code === "EMPTY_CONTENT" ||
		error.code === "CHUNK_TOO_LARGE" ||
		error.code === "INVALID_CHUNK_OPTIONS"
	);
}

export function isVerbatimError(error: DomainError): error is VerbatimError {
	return (
		error.code === "VERBATIM_NOT_FOUND" ||
		error.code === "VERBATIM_HASH_MISMATCH" ||
		error.code === "VERBATIM_POSITION_MISMATCH" ||
		error.code === "INVALID_VERBATIM_TEXT"
	);
}

export function isConceptError(error: DomainError): error is ConceptError {
	return (
		error.code === "CONCEPT_NOT_FOUND" ||
		error.code === "MERGE_CONFLICT" ||
		error.code === "CYCLIC_MERGE" ||
		error.code === "INVALID_CONCEPT"
	);
}
