/**
 * Neo4j Client Errors
 *
 * Typed errors for Neo4j graph store client.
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
// Graph Store Errors
// =============================================================================

export interface GraphError extends BaseClientError {
	readonly code: "GRAPH_ERROR";
	readonly operation?: string;
}

export interface GraphConnectionError extends BaseClientError {
	readonly code: "GRAPH_CONNECTION_ERROR";
}

export interface GraphQueryError extends BaseClientError {
	readonly code: "GRAPH_QUERY_ERROR";
	readonly query?: string;
}

export interface GraphNotFoundError extends BaseClientError {
	readonly code: "GRAPH_NOT_FOUND";
	readonly nodeId?: string;
	readonly nodeType?: string;
}

export type Neo4jError = GraphError | GraphConnectionError | GraphQueryError | GraphNotFoundError;

// =============================================================================
// Error Constructors
// =============================================================================

export function graphError(message: string, operation?: string, cause?: unknown): GraphError {
	return {
		code: "GRAPH_ERROR",
		message,
		...(operation !== undefined && { operation }),
		...(cause !== undefined && { cause }),
	};
}

export function graphConnectionError(cause?: unknown): GraphConnectionError {
	return {
		code: "GRAPH_CONNECTION_ERROR",
		message: "Failed to connect to Neo4j. Check if the database is running.",
		...(cause !== undefined && { cause }),
	};
}

export function graphQueryError(message: string, query?: string, cause?: unknown): GraphQueryError {
	return {
		code: "GRAPH_QUERY_ERROR",
		message,
		...(query !== undefined && { query }),
		...(cause !== undefined && { cause }),
	};
}

export function graphNotFoundError(nodeId?: string, nodeType?: string): GraphNotFoundError {
	return {
		code: "GRAPH_NOT_FOUND",
		message:
			nodeId !== undefined
				? `Node not found: ${nodeType !== undefined ? `${nodeType}:` : ""}${nodeId}`
				: "Resource not found",
		...(nodeId !== undefined && { nodeId }),
		...(nodeType !== undefined && { nodeType }),
	};
}
