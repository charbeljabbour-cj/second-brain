/**
 * Graph Store Port
 *
 * Interface for knowledge graph operations.
 * Infrastructure layer implements this interface using Neo4j.
 */

import type { EdgeType } from "@my-second-brain/domain";
import type { Result } from "@my-second-brain/shared";
import type { GraphError } from "../errors.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Node types in the graph
 */
export type GraphNodeType = "Document" | "Chunk" | "Highlight" | "Concept" | "Entity" | "Community";

/**
 * Base node properties
 */
export interface GraphNodeBase {
	readonly id: string;
	readonly type: GraphNodeType;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

/**
 * Document node
 */
export interface DocumentNode extends GraphNodeBase {
	readonly type: "Document";
	readonly title: string;
	readonly author: string | null;
	readonly sourceUrl: string | null;
	readonly category: string | null;
}

/**
 * Chunk node
 */
export interface ChunkNode extends GraphNodeBase {
	readonly type: "Chunk";
	readonly documentId: string;
	readonly text: string;
	readonly charStart: number;
	readonly charEnd: number;
	readonly index: number;
	readonly section: string | null;
}

/**
 * Highlight node
 */
export interface HighlightNode extends GraphNodeBase {
	readonly type: "Highlight";
	readonly documentId: string;
	readonly text: string;
	readonly charStart: number;
	readonly charEnd: number;
	readonly readwiseId: string | null;
	readonly origin: "user_highlight" | "system_highlight";
}

/**
 * Concept node
 */
export interface ConceptNode extends GraphNodeBase {
	readonly type: "Concept";
	readonly name: string;
	readonly normalizedName: string;
	readonly description: string | null;
	readonly aliases: readonly string[];
	readonly isCanonical: boolean;
	readonly mentionCount: number;
	readonly confidence: number;
	readonly conceptKind?: "concept" | "topic" | "claim" | "claim_frame";
}

/**
 * Entity node (named entity)
 */
export interface EntityNode extends GraphNodeBase {
	readonly type: "Entity";
	readonly name: string;
	readonly entityType: string;
	readonly description: string | null;
}

/**
 * Community node (cluster of related concepts)
 */
export interface CommunityNode extends GraphNodeBase {
	readonly type: "Community";
	readonly name: string;
	readonly description: string | null;
	readonly memberCount: number;
	/** Algorithm-assigned community ID (e.g., from Louvain) */
	readonly algorithmId?: number;
	/** Modularity score for this community */
	readonly modularity?: number;
}

/**
 * Result from community detection algorithm
 */
export interface CommunityDetectionResult {
	/** Detected communities */
	readonly communities: readonly CommunityNode[];
	/** Total number of communities */
	readonly communityCount: number;
	/** Number of levels in hierarchy (for hierarchical algorithms) */
	readonly levels: number;
	/** Overall modularity score */
	readonly modularity: number;
	/** Computation time in milliseconds */
	readonly computeTimeMs: number;
}

/**
 * Options for community detection algorithms
 */
export interface CommunityDetectionOptions {
	/** Algorithm to use */
	readonly algorithm?: "louvain" | "leiden" | "label_propagation";
	/** Maximum iterations */
	readonly maxIterations?: number;
	/** Include intermediate community IDs (hierarchical) */
	readonly includeIntermediateCommunities?: boolean;
	/** Minimum community size to include */
	readonly minCommunitySize?: number;
	/** Relationship types to consider */
	readonly relationshipTypes?: readonly string[];
	/** Seed property for deterministic results */
	readonly seedProperty?: string;
}

/**
 * Community with its members
 */
export interface CommunityWithMembers {
	readonly community: CommunityNode;
	readonly members: readonly ConceptNode[];
}

export type GraphNode =
	| DocumentNode
	| ChunkNode
	| HighlightNode
	| ConceptNode
	| EntityNode
	| CommunityNode;

/**
 * Edge properties
 */
export interface GraphEdge {
	readonly id: string;
	readonly type: EdgeType;
	readonly sourceId: string;
	readonly sourceType: GraphNodeType;
	readonly targetId: string;
	readonly targetType: GraphNodeType;
	readonly weight: number;
	readonly confidence: number;
	readonly method: string;
	readonly modelId: string | null;
	readonly createdAt: Date;
	readonly metadata?: Record<string, unknown>;
}

/**
 * Input for creating a node
 */
export type CreateNodeInput =
	| Omit<DocumentNode, "createdAt" | "updatedAt">
	| Omit<ChunkNode, "createdAt" | "updatedAt">
	| Omit<HighlightNode, "createdAt" | "updatedAt">
	| Omit<ConceptNode, "createdAt" | "updatedAt">
	| Omit<EntityNode, "createdAt" | "updatedAt">
	| Omit<CommunityNode, "createdAt" | "updatedAt">;

/**
 * Input for creating an edge
 */
export interface CreateEdgeInput {
	readonly type: EdgeType;
	readonly sourceId: string;
	readonly sourceType: GraphNodeType;
	readonly targetId: string;
	readonly targetType: GraphNodeType;
	readonly weight?: number;
	readonly confidence?: number;
	readonly method?: string;
	readonly modelId?: string;
	readonly metadata?: Record<string, unknown>;
}

/**
 * Subgraph result
 */
export interface Subgraph {
	readonly nodes: readonly GraphNode[];
	readonly edges: readonly GraphEdge[];
}

/**
 * Options for subgraph queries
 */
export interface SubgraphOptions {
	readonly depth?: number;
	readonly nodeTypes?: readonly GraphNodeType[];
	readonly edgeTypes?: readonly EdgeType[];
	readonly limit?: number;
}

/**
 * Options for graph overview queries.
 */
export interface GraphOverviewOptions {
	readonly nodeTypes?: readonly GraphNodeType[];
	readonly edgeTypes?: readonly EdgeType[];
	readonly nodeLimit?: number;
	readonly edgeLimit?: number;
}

/**
 * Path between nodes
 */
export interface GraphPath {
	readonly nodes: readonly GraphNode[];
	readonly edges: readonly GraphEdge[];
	readonly totalWeight: number;
}

// =============================================================================
// Port Interface
// =============================================================================

/**
 * Graph Store Port Interface
 *
 * Defines the contract for knowledge graph operations.
 * Infrastructure layer provides the concrete implementation via Neo4j.
 */
export interface IGraphStore {
	// Node operations
	createNode(input: CreateNodeInput): Promise<Result<GraphNode, GraphError>>;
	createNodes(
		inputs: readonly CreateNodeInput[],
	): Promise<Result<readonly GraphNode[], GraphError>>;
	getNode(id: string, type: GraphNodeType): Promise<Result<GraphNode | null, GraphError>>;
	updateNode(
		id: string,
		type: GraphNodeType,
		updates: Partial<GraphNode>,
	): Promise<Result<GraphNode | null, GraphError>>;
	deleteNode(id: string, type: GraphNodeType): Promise<Result<boolean, GraphError>>;

	// Edge operations
	createEdge(input: CreateEdgeInput): Promise<Result<GraphEdge, GraphError>>;
	createEdges(
		inputs: readonly CreateEdgeInput[],
	): Promise<Result<readonly GraphEdge[], GraphError>>;
	getEdge(id: string): Promise<Result<GraphEdge | null, GraphError>>;
	getEdgesBetween(
		sourceId: string,
		targetId: string,
	): Promise<Result<readonly GraphEdge[], GraphError>>;
	updateEdge(
		id: string,
		updates: Partial<CreateEdgeInput>,
	): Promise<Result<GraphEdge | null, GraphError>>;
	deleteEdge(id: string): Promise<Result<boolean, GraphError>>;

	// Subgraph queries
	getOverview(options?: GraphOverviewOptions): Promise<Result<Subgraph, GraphError>>;
	getSubgraph(
		focusId: string,
		focusType: GraphNodeType,
		options?: SubgraphOptions,
	): Promise<Result<Subgraph, GraphError>>;
	getDocumentSubgraph(
		documentId: string,
		options?: SubgraphOptions,
	): Promise<Result<Subgraph, GraphError>>;
	getConceptSubgraph(
		conceptName: string,
		options?: SubgraphOptions,
	): Promise<Result<Subgraph, GraphError>>;

	// Path queries
	findPath(
		sourceId: string,
		targetId: string,
		maxDepth?: number,
	): Promise<Result<GraphPath | null, GraphError>>;
	findShortestPath(
		sourceId: string,
		targetId: string,
	): Promise<Result<GraphPath | null, GraphError>>;

	// Concept operations
	findSimilarConcepts(
		name: string,
		limit?: number,
	): Promise<Result<readonly ConceptNode[], GraphError>>;
	mergeConcepts(targetId: string, sourceId: string): Promise<Result<ConceptNode, GraphError>>;
	getConceptNeighbors(
		conceptId: string,
		depth?: number,
	): Promise<Result<readonly ConceptNode[], GraphError>>;

	// Aggregations
	countNodes(type?: GraphNodeType): Promise<Result<number, GraphError>>;
	countEdges(type?: EdgeType): Promise<Result<number, GraphError>>;

	// Batch operations
	deleteNodesByDocument(documentId: string): Promise<Result<number, GraphError>>;
	deleteChunksByDocument?(documentId: string): Promise<Result<number, GraphError>>;
	deleteEdgesByNode(nodeId: string): Promise<Result<number, GraphError>>;

	// Community detection (Neo4j GDS)
	/**
	 * Run community detection on concept nodes.
	 * Requires Neo4j GDS plugin to be installed.
	 */
	detectCommunities(
		options?: CommunityDetectionOptions,
	): Promise<Result<CommunityDetectionResult, GraphError>>;

	/**
	 * Get all communities with their member concepts
	 */
	getCommunities(limit?: number): Promise<Result<readonly CommunityWithMembers[], GraphError>>;

	/**
	 * Get a specific community by ID with its members
	 */
	getCommunity(communityId: string): Promise<Result<CommunityWithMembers | null, GraphError>>;

	/**
	 * Get the community a concept belongs to
	 */
	getConceptCommunity(conceptId: string): Promise<Result<CommunityNode | null, GraphError>>;

	/**
	 * Check if GDS plugin is available
	 */
	isGdsAvailable(): Promise<Result<boolean, GraphError>>;

	// Health check
	isReady(): Promise<Result<boolean, GraphError>>;
}
