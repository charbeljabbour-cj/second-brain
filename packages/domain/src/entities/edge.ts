/**
 * Edge Entity
 *
 * Represents a relationship (edge) in the knowledge graph.
 * Edges connect documents, chunks, highlights, and concepts.
 */

import type { EdgeType } from "../enums/index.ts";
import type { ConceptId } from "./concept.ts";
import type { DocId } from "./doc.ts";
import type { HighlightId } from "./highlight.ts";

/**
 * Unique identifier for an edge
 */
export type EdgeId = string & { readonly __brand: "EdgeId" };

/**
 * Create an EdgeId from a string
 */
export function edgeId(id: string): EdgeId {
	return id as EdgeId;
}

/**
 * Unique identifier for a chunk
 */
export type ChunkId = string & { readonly __brand: "ChunkId" };

/**
 * Create a ChunkId from a string
 */
export function chunkId(id: string): ChunkId {
	return id as ChunkId;
}

/**
 * Node reference in the graph
 */
export type NodeRef =
	| { readonly type: "document"; readonly id: DocId }
	| { readonly type: "chunk"; readonly id: ChunkId }
	| { readonly type: "highlight"; readonly id: HighlightId }
	| { readonly type: "concept"; readonly id: ConceptId };

/**
 * Create a document node reference
 */
export function docNode(id: DocId): NodeRef {
	return { type: "document", id };
}

/**
 * Create a chunk node reference
 */
export function chunkNode(id: ChunkId): NodeRef {
	return { type: "chunk", id };
}

/**
 * Create a highlight node reference
 */
export function highlightNode(id: HighlightId): NodeRef {
	return { type: "highlight", id };
}

/**
 * Create a concept node reference
 */
export function conceptNode(id: ConceptId): NodeRef {
	return { type: "concept", id };
}

/**
 * Provenance information for an edge
 */
export interface EdgeProvenance {
	/** AI model that created this edge (if AI-generated) */
	readonly modelId: string | undefined;
	/** Method used to create the edge */
	readonly method: string;
	/** Confidence score (0-1) */
	readonly confidence: number;
	/** Source point IDs that led to this edge */
	readonly sourcePointIds: readonly string[];
	/** User who created/approved (if applicable) */
	readonly userId: string | undefined;
	/** Timestamp */
	readonly timestamp: Date;
}

/**
 * Edge entity - a relationship in the knowledge graph
 */
export interface Edge {
	/** Unique identifier */
	readonly id: EdgeId;

	/** Source node */
	readonly from: NodeRef;

	/** Target node */
	readonly to: NodeRef;

	/** Relationship type */
	readonly type: EdgeType;

	/** Edge weight/strength (0-1) */
	readonly weight: number;

	/** Provenance information */
	readonly provenance: EdgeProvenance;

	/** Additional properties (e.g., context, rationale) */
	readonly properties: Readonly<Record<string, unknown>>;

	/** Timestamps */
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

/**
 * Input for creating a new edge
 */
export interface CreateEdgeInput {
	readonly id: EdgeId;
	readonly from: NodeRef;
	readonly to: NodeRef;
	readonly type: EdgeType;
	readonly weight?: number;
	readonly provenance: EdgeProvenance;
	readonly properties?: Record<string, unknown>;
}

/**
 * Create a new edge entity
 */
export function createEdge(input: CreateEdgeInput): Edge {
	const now = new Date();

	return {
		id: input.id,
		from: input.from,
		to: input.to,
		type: input.type,
		weight: input.weight ?? 1.0,
		provenance: input.provenance,
		properties: input.properties ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

/**
 * Update edge weight
 */
export function updateWeight(edge: Edge, weight: number): Edge {
	return {
		...edge,
		weight,
		updatedAt: new Date(),
	};
}

/**
 * Check if edge needs human review
 */
export function needsEdgeReview(edge: Edge): boolean {
	return edge.provenance.confidence < 0.75;
}

/**
 * Check if edge is bi-directional type
 */
export function isBidirectional(edge: Edge): boolean {
	return edge.type === "RELATED_TO" || edge.type === "CROSS_MODAL_LINK";
}

/**
 * Check if source and target are the same type
 */
export function isHomogeneous(edge: Edge): boolean {
	return edge.from.type === edge.to.type;
}

/**
 * Generate a deterministic edge ID from source, target, and type
 */
export function generateEdgeId(from: NodeRef, to: NodeRef, type: EdgeType): EdgeId {
	// Sort for bidirectional edges to ensure consistent IDs
	if (type === "RELATED_TO" || type === "CROSS_MODAL_LINK") {
		const ids = [`${from.type}:${from.id}`, `${to.type}:${to.id}`].sort();
		return edgeId(`${type}:${ids[0]}:${ids[1]}`);
	}

	return edgeId(`${type}:${from.type}:${from.id}:${to.type}:${to.id}`);
}

/**
 * Chunk entity - a portion of a document for indexing
 */
export interface Chunk {
	/** Unique identifier (deterministic from doc_id + position) */
	readonly id: ChunkId;

	/** Parent document ID */
	readonly documentId: DocId;

	/** Chunk text content */
	readonly text: string;

	/** Position within document (0-indexed) */
	readonly index: number;

	/** Character offsets */
	readonly charStart: number;
	readonly charEnd: number;

	/** Section/heading context (if available) */
	readonly section: string | undefined;

	/** Token count (for embedding limits) */
	readonly tokenCount: number | undefined;

	/** Timestamps */
	readonly createdAt: Date;
}

/**
 * Input for creating a chunk
 */
export interface CreateChunkInput {
	readonly id: ChunkId;
	readonly documentId: DocId;
	readonly text: string;
	readonly index: number;
	readonly charStart: number;
	readonly charEnd: number;
	readonly section?: string;
	readonly tokenCount?: number;
}

/**
 * Create a new chunk entity
 */
export function createChunk(input: CreateChunkInput): Chunk {
	return {
		id: input.id,
		documentId: input.documentId,
		text: input.text,
		index: input.index,
		charStart: input.charStart,
		charEnd: input.charEnd,
		section: input.section,
		tokenCount: input.tokenCount,
		createdAt: new Date(),
	};
}
