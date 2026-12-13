/**
 * Qdrant Client Errors
 *
 * Typed errors for Qdrant vector store client.
 */

// =============================================================================
// Base Error Type
// =============================================================================

interface BaseClientError {
	readonly code: string;
	readonly message: string;
	readonly cause?: unknown;
}

// =============================================================================
// Vector Store Errors
// =============================================================================

export interface VectorStoreError extends BaseClientError {
	readonly code: "VECTOR_STORE_ERROR";
	readonly operation?: string;
}

export interface VectorStoreConnectionError extends BaseClientError {
	readonly code: "VECTOR_STORE_CONNECTION_ERROR";
}

export interface VectorStoreNotFoundError extends BaseClientError {
	readonly code: "VECTOR_STORE_NOT_FOUND";
	readonly pointId?: string;
}

export type QdrantError = VectorStoreError | VectorStoreConnectionError | VectorStoreNotFoundError;

// =============================================================================
// Error Constructors
// =============================================================================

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

export function vectorStoreConnectionError(cause?: unknown): VectorStoreConnectionError {
	return {
		code: "VECTOR_STORE_CONNECTION_ERROR",
		message: "Failed to connect to Qdrant. Check if the server is running.",
		...(cause !== undefined && { cause }),
	};
}

export function vectorStoreNotFoundError(pointId?: string): VectorStoreNotFoundError {
	return {
		code: "VECTOR_STORE_NOT_FOUND",
		message: pointId !== undefined ? `Point not found: ${pointId}` : "Resource not found",
		...(pointId !== undefined && { pointId }),
	};
}
