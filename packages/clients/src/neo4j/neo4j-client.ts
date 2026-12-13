/**
 * Neo4j Graph Store Client
 *
 * Implements IGraphStore interface for knowledge graph operations via Neo4j.
 * Uses the official neo4j-driver package.
 */

import type { GraphError as AppGraphError } from "@my-second-brain/app/errors";
import type {
	CommunityDetectionOptions,
	CommunityDetectionResult,
	CommunityNode,
	CommunityWithMembers,
	ConceptNode,
	CreateEdgeInput,
	CreateNodeInput,
	GraphEdge,
	GraphNode,
	GraphNodeType,
	GraphOverviewOptions,
	GraphPath,
	IGraphStore,
	Subgraph,
	SubgraphOptions,
} from "@my-second-brain/app/ports/graph-store";
import type { EdgeType } from "@my-second-brain/domain";
import { type Result, err, ok } from "@my-second-brain/shared";
import neo4j, { type Driver, type Session, type Record as Neo4jRecord } from "neo4j-driver";
import { graphError } from "./errors.ts";

// =============================================================================
// Configuration
// =============================================================================

interface Neo4jClientConfig {
	readonly uri: string;
	readonly username: string;
	readonly password: string;
	readonly database?: string;
}

function parseEdgeMetadata(value: unknown): Record<string, unknown> | undefined {
	if (value === undefined || value === null) return undefined;
	if (typeof value === "string") {
		try {
			const parsed: unknown = JSON.parse(value);
			return isRecord(parsed) ? parsed : undefined;
		} catch {
			return undefined;
		}
	}
	return isRecord(value) ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function deduplicateGraphNodes(nodes: readonly GraphNode[]): GraphNode[] {
	const unique = new Map<string, GraphNode>();
	for (const node of nodes) unique.set(node.id, node);
	return [...unique.values()];
}

// =============================================================================
// Client Implementation
// =============================================================================

export class Neo4jClient implements IGraphStore {
	private readonly driver: Driver;
	private readonly database: string;

	constructor(config: Neo4jClientConfig) {
		this.driver = neo4j.driver(config.uri, neo4j.auth.basic(config.username, config.password));
		this.database = config.database ?? "neo4j";
	}

	// ---------------------------------------------------------------------------
	// Node Operations
	// ---------------------------------------------------------------------------

	async createNode(input: CreateNodeInput): Promise<Result<GraphNode, AppGraphError>> {
		const session = this.getSession();
		try {
			const now = new Date().toISOString();
			const properties = {
				...input,
				updatedAt: now,
			};

			const result = await session.run(
				`MERGE (n:${input.type} {id: $id})
				 ON CREATE SET n.createdAt = $now
				 SET n += $props
				 RETURN n`,
				{
					id: input.id,
					now,
					props: properties,
				},
			);

			const record = result.records[0];
			if (record === undefined) {
				return err(graphError("Failed to create node - no record returned", "createNode"));
			}

			return ok(this.recordToNode(record, input.type));
		} catch (error) {
			return err(
				graphError(
					`Failed to create node: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async createNodes(
		inputs: readonly CreateNodeInput[],
	): Promise<Result<readonly GraphNode[], AppGraphError>> {
		if (inputs.length === 0) {
			return ok([]);
		}

		const session = this.getSession();
		try {
			const now = new Date().toISOString();
			const nodes: GraphNode[] = [];

			// Upsert nodes one by one (Neo4j doesn't support mixed label creation in UNWIND).
			for (const input of inputs) {
				const properties = {
					...input,
					updatedAt: now,
				};

				const result = await session.run(
					`MERGE (n:${input.type} {id: $id})
					 ON CREATE SET n.createdAt = $now
					 SET n += $props
					 RETURN n`,
					{
						id: input.id,
						now,
						props: properties,
					},
				);

				const record = result.records[0];
				if (record !== undefined) {
					nodes.push(this.recordToNode(record, input.type));
				}
			}

			return ok(nodes);
		} catch (error) {
			return err(
				graphError(
					`Failed to create nodes: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async getNode(id: string, type: GraphNodeType): Promise<Result<GraphNode | null, AppGraphError>> {
		const session = this.getSession();
		try {
			const result = await session.run(`MATCH (n:${type} {id: $id}) RETURN n`, { id });

			const record = result.records[0];
			if (record === undefined) {
				return ok(null);
			}

			return ok(this.recordToNode(record, type));
		} catch (error) {
			return err(
				graphError(
					`Failed to get node: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async updateNode(
		id: string,
		type: GraphNodeType,
		updates: Partial<GraphNode>,
	): Promise<Result<GraphNode | null, AppGraphError>> {
		const session = this.getSession();
		try {
			const now = new Date().toISOString();
			const { id: Id, type: Type, createdAt: CreatedAt, ...updateProps } = updates;

			const result = await session.run(
				`MATCH (n:${type} {id: $id})
				 SET n += $props, n.updatedAt = $now
				 RETURN n`,
				{ id, props: updateProps, now },
			);

			const record = result.records[0];
			if (record === undefined) {
				return ok(null);
			}

			return ok(this.recordToNode(record, type));
		} catch (error) {
			return err(
				graphError(
					`Failed to update node: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async deleteNode(id: string, type: GraphNodeType): Promise<Result<boolean, AppGraphError>> {
		const session = this.getSession();
		try {
			const result = await session.run(
				`MATCH (n:${type} {id: $id}) DETACH DELETE n RETURN count(n) as deleted`,
				{ id },
			);

			const record = result.records[0];
			const deleted = record?.get("deleted")?.toNumber() ?? 0;

			return ok(deleted > 0);
		} catch (error) {
			return err(
				graphError(
					`Failed to delete node: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	// ---------------------------------------------------------------------------
	// Edge Operations
	// ---------------------------------------------------------------------------

	async createEdge(input: CreateEdgeInput): Promise<Result<GraphEdge, AppGraphError>> {
		const session = this.getSession();
		try {
			const now = new Date().toISOString();
			const edgeId = `${input.sourceId}_${input.type}_${input.targetId}`;

			const properties = {
				id: edgeId,
				sourceType: input.sourceType,
				targetType: input.targetType,
				weight: input.weight ?? 1.0,
				confidence: input.confidence ?? 1.0,
				method: input.method ?? "manual",
				...(input.modelId !== undefined && { modelId: input.modelId }),
				...(input.metadata !== undefined && {
					metadata: JSON.stringify(input.metadata),
				}),
			};

			const result = await session.run(
				`MATCH (a:${input.sourceType} {id: $sourceId})
				 MATCH (b:${input.targetType} {id: $targetId})
				 MERGE (a)-[r:${input.type} {id: $edgeId}]->(b)
				 ON CREATE SET r.createdAt = $now
				 SET r += $props
				 RETURN r, $sourceType as sourceType, $targetType as targetType`,
				{
					sourceId: input.sourceId,
					targetId: input.targetId,
					edgeId,
					now,
					props: properties,
					sourceType: input.sourceType,
					targetType: input.targetType,
				},
			);

			const record = result.records[0];
			if (record === undefined) {
				return err(
					graphError("Failed to create edge - source or target node not found", "createEdge"),
				);
			}

			return ok(
				this.recordToEdge(
					record,
					input.type,
					input.sourceType,
					input.targetType,
					input.sourceId,
					input.targetId,
				),
			);
		} catch (error) {
			return err(
				graphError(
					`Failed to create edge: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async createEdges(
		inputs: readonly CreateEdgeInput[],
	): Promise<Result<readonly GraphEdge[], AppGraphError>> {
		if (inputs.length === 0) {
			return ok([]);
		}

		const edges: GraphEdge[] = [];
		for (const input of inputs) {
			const result = await this.createEdge(input);
			if (!result.ok) {
				return err(result.error);
			}
			edges.push(result.value);
		}

		return ok(edges);
	}

	async getEdge(id: string): Promise<Result<GraphEdge | null, AppGraphError>> {
		const session = this.getSession();
		try {
			const result = await session.run(
				`MATCH (a)-[r {id: $id}]->(b)
				 RETURN r, labels(a)[0] as sourceType, labels(b)[0] as targetType, a.id as sourceId, b.id as targetId, type(r) as edgeType`,
				{ id },
			);

			const record = result.records[0];
			if (record === undefined) {
				return ok(null);
			}

			const edgeType = record.get("edgeType") as EdgeType;
			const sourceType = record.get("sourceType") as GraphNodeType;
			const targetType = record.get("targetType") as GraphNodeType;
			const sourceId = record.get("sourceId") as string;
			const targetId = record.get("targetId") as string;

			return ok(this.recordToEdge(record, edgeType, sourceType, targetType, sourceId, targetId));
		} catch (error) {
			return err(
				graphError(
					`Failed to get edge: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async getEdgesBetween(
		sourceId: string,
		targetId: string,
	): Promise<Result<readonly GraphEdge[], AppGraphError>> {
		const session = this.getSession();
		try {
			const result = await session.run(
				`MATCH (a {id: $sourceId})-[r]->(b {id: $targetId})
				 RETURN r, labels(a)[0] as sourceType, labels(b)[0] as targetType, type(r) as edgeType`,
				{ sourceId, targetId },
			);

			const edges = result.records.map((record) => {
				const edgeType = record.get("edgeType") as EdgeType;
				const sourceType = record.get("sourceType") as GraphNodeType;
				const targetType = record.get("targetType") as GraphNodeType;
				return this.recordToEdge(record, edgeType, sourceType, targetType, sourceId, targetId);
			});

			return ok(edges);
		} catch (error) {
			return err(
				graphError(
					`Failed to get edges between nodes: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async updateEdge(
		id: string,
		updates: Partial<CreateEdgeInput>,
	): Promise<Result<GraphEdge | null, AppGraphError>> {
		const session = this.getSession();
		try {
			const {
				type: Type,
				sourceId: SourceId,
				targetId: TargetId,
				sourceType: SourceType,
				targetType: TargetType,
				...updateProps
			} = updates;

			const result = await session.run(
				`MATCH (a)-[r {id: $id}]->(b)
				 SET r += $props
				 RETURN r, labels(a)[0] as sourceType, labels(b)[0] as targetType, a.id as sourceId, b.id as targetId, type(r) as edgeType`,
				{ id, props: updateProps },
			);

			const record = result.records[0];
			if (record === undefined) {
				return ok(null);
			}

			const edgeType = record.get("edgeType") as EdgeType;
			const sourceType = record.get("sourceType") as GraphNodeType;
			const targetType = record.get("targetType") as GraphNodeType;
			const sourceId = record.get("sourceId") as string;
			const targetId = record.get("targetId") as string;

			return ok(this.recordToEdge(record, edgeType, sourceType, targetType, sourceId, targetId));
		} catch (error) {
			return err(
				graphError(
					`Failed to update edge: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async deleteEdge(id: string): Promise<Result<boolean, AppGraphError>> {
		const session = this.getSession();
		try {
			const result = await session.run(
				"MATCH ()-[r {id: $id}]->() DELETE r RETURN count(r) as deleted",
				{ id },
			);

			const record = result.records[0];
			const deleted = record?.get("deleted")?.toNumber() ?? 0;

			return ok(deleted > 0);
		} catch (error) {
			return err(
				graphError(
					`Failed to delete edge: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	// ---------------------------------------------------------------------------
	// Subgraph Queries
	// ---------------------------------------------------------------------------

	async getOverview(options?: GraphOverviewOptions): Promise<Result<Subgraph, AppGraphError>> {
		const session = this.getSession();
		try {
			const nodeLimit = Math.min(Math.max(options?.nodeLimit ?? 1000, 1), 1000);
			const edgeLimit = Math.min(Math.max(options?.edgeLimit ?? 5000, 0), 5000);
			const nodeTypes = [...(options?.nodeTypes ?? [])];
			const edgeTypes = [...(options?.edgeTypes ?? [])];

			const nodeResult = await session.run(
				`MATCH (n)
				 WHERE size($nodeTypes) = 0 OR any(label IN labels(n) WHERE label IN $nodeTypes)
				 RETURN n
				 ORDER BY coalesce(n.updatedAt, n.createdAt, "") DESC, n.id ASC
				 LIMIT $nodeLimit`,
				{
					nodeTypes,
					nodeLimit: neo4j.int(nodeLimit),
				},
			);

			const nodes = nodeResult.records.map((record) => {
				const node = record.get("n") as { labels: string[]; properties: Record<string, unknown> };
				return this.neo4jNodeToGraphNode(node, node.labels[0] as GraphNodeType);
			});

			if (nodes.length === 0 || edgeLimit === 0) {
				return ok({ nodes, edges: [] });
			}

			const nodeIds = nodes.map((node) => node.id);
			const edgeResult = await session.run(
				`MATCH (a)-[r]->(b)
				 WHERE a.id IN $nodeIds
				   AND b.id IN $nodeIds
				   AND (size($edgeTypes) = 0 OR type(r) IN $edgeTypes)
				 RETURN DISTINCT r,
				        labels(a)[0] as sourceType,
				        labels(b)[0] as targetType,
				        a.id as sourceId,
				        b.id as targetId,
				        type(r) as edgeType
				 ORDER BY coalesce(r.createdAt, "") DESC, r.id ASC
				 LIMIT $edgeLimit`,
				{
					nodeIds,
					edgeTypes,
					edgeLimit: neo4j.int(edgeLimit),
				},
			);

			const edges = edgeResult.records.map((record) =>
				this.recordToEdge(
					record,
					record.get("edgeType") as EdgeType,
					record.get("sourceType") as GraphNodeType,
					record.get("targetType") as GraphNodeType,
					record.get("sourceId") as string,
					record.get("targetId") as string,
				),
			);

			return ok({ nodes, edges });
		} catch (error) {
			return err(
				graphError(
					`Failed to get graph overview: ${error instanceof Error ? error.message : "Unknown error"}`,
					"getOverview",
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async getSubgraph(
		focusId: string,
		focusType: GraphNodeType,
		options?: SubgraphOptions,
	): Promise<Result<Subgraph, AppGraphError>> {
		const session = this.getSession();
		try {
			const depth = options?.depth ?? 2;
			const limit = options?.limit ?? 100;

			let edgeTypeFilter = "";
			if (options?.edgeTypes !== undefined && options.edgeTypes.length > 0) {
				edgeTypeFilter = `:${options.edgeTypes.join("|")}`;
			}

			const result = await session.run(
				`MATCH path = (n:${focusType} {id: $focusId})-[r${edgeTypeFilter}*0..${depth}]-(m)
				 WITH n, m, relationships(path) as rels
				 UNWIND (CASE WHEN size(rels) > 0 THEN rels ELSE [null] END) as rel
				 WITH DISTINCT n, m, rel
				 LIMIT ${limit}
				 RETURN collect(DISTINCT n) + collect(DISTINCT m) as nodes,
				        collect(DISTINCT rel) as edges`,
				{ focusId },
			);

			const record = result.records[0];
			if (record === undefined) {
				return ok({ nodes: [], edges: [] });
			}

			const nodes = deduplicateGraphNodes(this.extractNodes(record.get("nodes")));
			const edges = this.extractEdges(record.get("edges"));

			return ok({ nodes, edges });
		} catch (error) {
			return err(
				graphError(
					`Failed to get subgraph: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async getDocumentSubgraph(
		documentId: string,
		options?: SubgraphOptions,
	): Promise<Result<Subgraph, AppGraphError>> {
		return this.getSubgraph(documentId, "Document", options);
	}

	async getConceptSubgraph(
		conceptName: string,
		options?: SubgraphOptions,
	): Promise<Result<Subgraph, AppGraphError>> {
		const session = this.getSession();
		try {
			// First find the concept by name
			const findResult = await session.run(
				"MATCH (c:Concept {normalizedName: $name}) RETURN c.id as id",
				{ name: conceptName.toLowerCase() },
			);

			const conceptRecord = findResult.records[0];
			if (conceptRecord === undefined) {
				return ok({ nodes: [], edges: [] });
			}

			const conceptId = conceptRecord.get("id") as string;
			return this.getSubgraph(conceptId, "Concept", options);
		} catch (error) {
			return err(
				graphError(
					`Failed to get concept subgraph: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	// ---------------------------------------------------------------------------
	// Path Queries
	// ---------------------------------------------------------------------------

	async findPath(
		sourceId: string,
		targetId: string,
		maxDepth?: number,
	): Promise<Result<GraphPath | null, AppGraphError>> {
		const session = this.getSession();
		try {
			const depth = maxDepth ?? 5;

			const result = await session.run(
				`MATCH path = (a {id: $sourceId})-[*1..${depth}]-(b {id: $targetId})
				 RETURN path
				 ORDER BY length(path)
				 LIMIT 1`,
				{ sourceId, targetId },
			);

			const record = result.records[0];
			if (record === undefined) {
				return ok(null);
			}

			return ok(this.extractPath(record.get("path")));
		} catch (error) {
			return err(
				graphError(
					`Failed to find path: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async findShortestPath(
		sourceId: string,
		targetId: string,
	): Promise<Result<GraphPath | null, AppGraphError>> {
		const session = this.getSession();
		try {
			const result = await session.run(
				`MATCH path = shortestPath((a {id: $sourceId})-[*]-(b {id: $targetId}))
				 RETURN path`,
				{ sourceId, targetId },
			);

			const record = result.records[0];
			if (record === undefined) {
				return ok(null);
			}

			return ok(this.extractPath(record.get("path")));
		} catch (error) {
			return err(
				graphError(
					`Failed to find shortest path: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	// ---------------------------------------------------------------------------
	// Concept Operations
	// ---------------------------------------------------------------------------

	async findSimilarConcepts(
		name: string,
		limit?: number,
	): Promise<Result<readonly ConceptNode[], AppGraphError>> {
		const session = this.getSession();
		try {
			const maxResults = limit ?? 10;
			const normalizedName = name.toLowerCase();

			const result = await session.run(
				`MATCH (c:Concept)
				 WHERE c.normalizedName CONTAINS $name OR $name CONTAINS c.normalizedName
				 RETURN c
				 ORDER BY c.mentionCount DESC
				 LIMIT $limit`,
				{ name: normalizedName, limit: neo4j.int(maxResults) },
			);

			const concepts = result.records.map(
				(record) => this.recordToNode(record, "Concept") as ConceptNode,
			);

			return ok(concepts);
		} catch (error) {
			return err(
				graphError(
					`Failed to find similar concepts: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async mergeConcepts(
		targetId: string,
		sourceId: string,
	): Promise<Result<ConceptNode, AppGraphError>> {
		const session = this.getSession();
		try {
			const now = new Date().toISOString();

			// Transfer all relationships from source to target and delete source
			await session.run(
				`MATCH (source:Concept {id: $sourceId})
				 MATCH (target:Concept {id: $targetId})
				 // Transfer incoming relationships
				 OPTIONAL MATCH (source)<-[r1]-(other1)
				 FOREACH (x IN CASE WHEN r1 IS NOT NULL THEN [1] ELSE [] END |
				   CREATE (target)<-[newR:MENTIONS]-(other1)
				 )
				 // Transfer outgoing relationships
				 OPTIONAL MATCH (source)-[r2]->(other2)
				 FOREACH (x IN CASE WHEN r2 IS NOT NULL THEN [1] ELSE [] END |
				   CREATE (target)-[newR2:MENTIONS]->(other2)
				 )
				 // Update target mention count and aliases
				 SET target.mentionCount = target.mentionCount + source.mentionCount,
				     target.aliases = target.aliases + source.aliases + [source.name],
				     target.updatedAt = $now
				 // Delete source
				 DETACH DELETE source
				 RETURN target`,
				{ sourceId, targetId, now },
			);

			// Fetch and return the merged concept
			const getResult = await this.getNode(targetId, "Concept");
			if (!getResult.ok) {
				return getResult;
			}

			if (getResult.value === null) {
				return err(graphError("Failed to get merged concept", "mergeConcepts"));
			}

			return ok(getResult.value as ConceptNode);
		} catch (error) {
			return err(
				graphError(
					`Failed to merge concepts: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async getConceptNeighbors(
		conceptId: string,
		depth?: number,
	): Promise<Result<readonly ConceptNode[], AppGraphError>> {
		const session = this.getSession();
		try {
			const maxDepth = depth ?? 1;

			const result = await session.run(
				`MATCH (c:Concept {id: $conceptId})-[*1..${maxDepth}]-(neighbor:Concept)
				 WHERE neighbor.id <> $conceptId
				 RETURN DISTINCT neighbor
				 ORDER BY neighbor.mentionCount DESC`,
				{ conceptId },
			);

			const concepts = result.records.map((record) => {
				const node = record.get("neighbor");
				return this.neo4jNodeToGraphNode(node, "Concept") as ConceptNode;
			});

			return ok(concepts);
		} catch (error) {
			return err(
				graphError(
					`Failed to get concept neighbors: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	// ---------------------------------------------------------------------------
	// Aggregations
	// ---------------------------------------------------------------------------

	async countNodes(type?: GraphNodeType): Promise<Result<number, AppGraphError>> {
		const session = this.getSession();
		try {
			const query =
				type !== undefined
					? `MATCH (n:${type}) RETURN count(n) as count`
					: "MATCH (n) RETURN count(n) as count";

			const result = await session.run(query);
			const record = result.records[0];
			const count = record?.get("count")?.toNumber() ?? 0;

			return ok(count);
		} catch (error) {
			return err(
				graphError(
					`Failed to count nodes: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async countEdges(type?: EdgeType): Promise<Result<number, AppGraphError>> {
		const session = this.getSession();
		try {
			const query =
				type !== undefined
					? `MATCH ()-[r:${type}]->() RETURN count(r) as count`
					: "MATCH ()-[r]->() RETURN count(r) as count";

			const result = await session.run(query);
			const record = result.records[0];
			const count = record?.get("count")?.toNumber() ?? 0;

			return ok(count);
		} catch (error) {
			return err(
				graphError(
					`Failed to count edges: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	// ---------------------------------------------------------------------------
	// Batch Operations
	// ---------------------------------------------------------------------------

	async deleteNodesByDocument(documentId: string): Promise<Result<number, AppGraphError>> {
		const session = this.getSession();
		try {
			// Delete all nodes related to this document
			const result = await session.run(
				`MATCH (n)
				 WHERE n.documentId = $documentId OR n.id = $documentId
				 DETACH DELETE n
				 RETURN count(n) as deleted`,
				{ documentId },
			);

			const record = result.records[0];
			const documentNodesDeleted = record?.get("deleted")?.toNumber() ?? 0;
			const orphanConcepts = await session.run(
				`MATCH (concept:Concept)
				 WHERE NOT (concept)--()
				 DETACH DELETE concept
				 RETURN count(concept) as deleted`,
			);
			const orphanConceptRecord = orphanConcepts.records[0];
			const orphanConceptsDeleted = orphanConceptRecord?.get("deleted")?.toNumber() ?? 0;

			return ok(documentNodesDeleted + orphanConceptsDeleted);
		} catch (error) {
			return err(
				graphError(
					`Failed to delete nodes by document: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async deleteChunksByDocument(documentId: string): Promise<Result<number, AppGraphError>> {
		const session = this.getSession();
		try {
			const result = await session.run(
				`MATCH (chunk:Chunk {documentId: $documentId})
				 DETACH DELETE chunk
				 RETURN count(chunk) as deleted`,
				{ documentId },
			);

			const record = result.records[0];
			const deleted = record?.get("deleted")?.toNumber() ?? 0;

			return ok(deleted);
		} catch (error) {
			return err(
				graphError(
					`Failed to delete chunks by document: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async deleteEdgesByNode(nodeId: string): Promise<Result<number, AppGraphError>> {
		const session = this.getSession();
		try {
			const result = await session.run(
				`MATCH (n {id: $nodeId})-[r]-()
				 DELETE r
				 RETURN count(r) as deleted`,
				{ nodeId },
			);

			const record = result.records[0];
			const deleted = record?.get("deleted")?.toNumber() ?? 0;

			return ok(deleted);
		} catch (error) {
			return err(
				graphError(
					`Failed to delete edges by node: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	// ---------------------------------------------------------------------------
	// Community Detection (Neo4j GDS)
	// ---------------------------------------------------------------------------

	async detectCommunities(
		options?: CommunityDetectionOptions,
	): Promise<Result<CommunityDetectionResult, AppGraphError>> {
		const session = this.getSession();
		try {
			const algorithm = options?.algorithm ?? "louvain";
			const maxIterations = options?.maxIterations ?? 10;
			const minCommunitySize = options?.minCommunitySize ?? 2;
			const includeIntermediateCommunities = options?.includeIntermediateCommunities ?? false;

			const startTime = Date.now();

			// Create a projected graph for community detection
			const graphName = `concept_community_${Date.now()}`;

			// Project the graph
			await session.run(
				`CALL gds.graph.project(
					$graphName,
					'Concept',
					{
						RELATED_TO: { orientation: 'UNDIRECTED' },
						MENTIONS: { orientation: 'UNDIRECTED' }
					}
				)`,
				{ graphName },
			);

			try {
				// Run the community detection algorithm
				let algorithmResult: Awaited<ReturnType<typeof session.run>>;

				if (algorithm === "louvain") {
					algorithmResult = await session.run(
						`CALL gds.louvain.stream($graphName, {
							maxIterations: $maxIterations,
							includeIntermediateCommunities: $includeIntermediateCommunities
						})
						YIELD nodeId, communityId, intermediateCommunityIds
						RETURN gds.util.asNode(nodeId) AS node, communityId, intermediateCommunityIds`,
						{ graphName, maxIterations, includeIntermediateCommunities },
					);
				} else if (algorithm === "leiden") {
					algorithmResult = await session.run(
						`CALL gds.leiden.stream($graphName, {
							maxLevels: $maxIterations
						})
						YIELD nodeId, communityId
						RETURN gds.util.asNode(nodeId) AS node, communityId, [] AS intermediateCommunityIds`,
						{ graphName, maxIterations },
					);
				} else {
					// label_propagation
					algorithmResult = await session.run(
						`CALL gds.labelPropagation.stream($graphName, {
							maxIterations: $maxIterations
						})
						YIELD nodeId, communityId
						RETURN gds.util.asNode(nodeId) AS node, communityId, [] AS intermediateCommunityIds`,
						{ graphName, maxIterations },
					);
				}

				// Group concepts by community
				const communityMap = new Map<
					number,
					{ concepts: ConceptNode[]; intermediateCommunityIds: number[] }
				>();

				for (const record of algorithmResult.records) {
					const node = record.get("node");
					const communityId =
						typeof record.get("communityId") === "object"
							? (record.get("communityId") as { toNumber: () => number }).toNumber()
							: (record.get("communityId") as number);
					const intermediateCommunityIds = record.get("intermediateCommunityIds") as number[];

					const concept = this.neo4jNodeToGraphNode(node, "Concept") as ConceptNode;

					if (!communityMap.has(communityId)) {
						communityMap.set(communityId, { concepts: [], intermediateCommunityIds });
					}
					communityMap.get(communityId)?.concepts.push(concept);
				}

				// Filter by minimum community size and create community nodes
				const now = new Date();
				const communities: CommunityNode[] = [];
				let totalMembers = 0;

				for (const [algorithmId, data] of communityMap) {
					if (data.concepts.length >= minCommunitySize) {
						totalMembers += data.concepts.length;

						// Generate a name from top concepts
						const topConcepts = data.concepts
							.slice(0, 3)
							.map((c) => c.name)
							.join(", ");

						const communityNode: CommunityNode = {
							id: `community_${algorithmId}`,
							type: "Community",
							name: `${topConcepts}${data.concepts.length > 3 ? "..." : ""}`,
							description: `Community of ${data.concepts.length} related concepts`,
							memberCount: data.concepts.length,
							algorithmId,
							createdAt: now,
							updatedAt: now,
						};

						communities.push(communityNode);

						// Store the community and relationships in Neo4j
						await session.run(
							`MERGE (c:Community {algorithmId: $algorithmId})
							 SET c.id = $id, c.name = $name, c.description = $description,
							     c.memberCount = $memberCount, c.updatedAt = $now
							 ON CREATE SET c.createdAt = $now`,
							{
								algorithmId,
								id: communityNode.id,
								name: communityNode.name,
								description: communityNode.description,
								memberCount: communityNode.memberCount,
								now: now.toISOString(),
							},
						);

						// Create BELONGS_TO relationships
						for (const concept of data.concepts) {
							await session.run(
								`MATCH (concept:Concept {id: $conceptId})
								 MATCH (community:Community {algorithmId: $algorithmId})
								 MERGE (concept)-[:BELONGS_TO]->(community)`,
								{ conceptId: concept.id, algorithmId },
							);
						}
					}
				}

				// Calculate modularity (simplified approximation)
				const modularity = communities.length > 0 ? totalMembers / (communities.length * 10) : 0;
				const computeTimeMs = Date.now() - startTime;

				// Get levels from hierarchical algorithms
				const levels = includeIntermediateCommunities
					? Math.max(
							...Array.from(communityMap.values()).map((d) => d.intermediateCommunityIds.length),
							1,
						)
					: 1;

				return ok({
					communities,
					communityCount: communities.length,
					levels,
					modularity: Math.min(modularity, 1),
					computeTimeMs,
				});
			} finally {
				// Clean up the projected graph
				await session.run("CALL gds.graph.drop($graphName, false)", { graphName });
			}
		} catch (error) {
			// Check if error is due to GDS not being available
			const errorMessage = error instanceof Error ? error.message : "Unknown error";
			if (
				errorMessage.includes("gds") ||
				errorMessage.includes("Unknown procedure") ||
				errorMessage.includes("not found")
			) {
				return err(
					graphError(
						"Neo4j GDS plugin is not installed. Community detection requires the Graph Data Science library.",
						"detectCommunities",
						error,
					),
				);
			}
			return err(graphError(`Failed to detect communities: ${errorMessage}`, undefined, error));
		} finally {
			await session.close();
		}
	}

	async getCommunities(
		limit?: number,
	): Promise<Result<readonly CommunityWithMembers[], AppGraphError>> {
		const session = this.getSession();
		try {
			const maxResults = limit ?? 50;

			const result = await session.run(
				`MATCH (c:Community)
				 OPTIONAL MATCH (concept:Concept)-[:BELONGS_TO]->(c)
				 WITH c, collect(concept) AS members
				 ORDER BY c.memberCount DESC
				 LIMIT $limit
				 RETURN c, members`,
				{ limit: neo4j.int(maxResults) },
			);

			const communities: CommunityWithMembers[] = result.records.map((record) => {
				const communityNode = record.get("c");
				const memberNodes = record.get("members") as unknown[];

				const community = this.neo4jNodeToGraphNode(communityNode, "Community") as CommunityNode;
				const members = memberNodes
					.filter((m) => m !== null)
					.map((m) => this.neo4jNodeToGraphNode(m, "Concept") as ConceptNode);

				return { community, members };
			});

			return ok(communities);
		} catch (error) {
			return err(
				graphError(
					`Failed to get communities: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async getCommunity(
		communityId: string,
	): Promise<Result<CommunityWithMembers | null, AppGraphError>> {
		const session = this.getSession();
		try {
			const result = await session.run(
				`MATCH (c:Community {id: $communityId})
				 OPTIONAL MATCH (concept:Concept)-[:BELONGS_TO]->(c)
				 WITH c, collect(concept) AS members
				 RETURN c, members`,
				{ communityId },
			);

			const record = result.records[0];
			if (record === undefined) {
				return ok(null);
			}

			const communityNode = record.get("c");
			const memberNodes = record.get("members") as unknown[];

			const community = this.neo4jNodeToGraphNode(communityNode, "Community") as CommunityNode;
			const members = memberNodes
				.filter((m) => m !== null)
				.map((m) => this.neo4jNodeToGraphNode(m, "Concept") as ConceptNode);

			return ok({ community, members });
		} catch (error) {
			return err(
				graphError(
					`Failed to get community: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async getConceptCommunity(
		conceptId: string,
	): Promise<Result<CommunityNode | null, AppGraphError>> {
		const session = this.getSession();
		try {
			const result = await session.run(
				`MATCH (concept:Concept {id: $conceptId})-[:BELONGS_TO]->(c:Community)
				 RETURN c`,
				{ conceptId },
			);

			const record = result.records[0];
			if (record === undefined) {
				return ok(null);
			}

			const communityNode = record.get("c");
			return ok(this.neo4jNodeToGraphNode(communityNode, "Community") as CommunityNode);
		} catch (error) {
			return err(
				graphError(
					`Failed to get concept community: ${error instanceof Error ? error.message : "Unknown error"}`,
					undefined,
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	async isGdsAvailable(): Promise<Result<boolean, AppGraphError>> {
		const session = this.getSession();
		try {
			// Try to call a simple GDS procedure to check availability
			await session.run("CALL gds.list() YIELD name RETURN name LIMIT 1");
			return ok(true);
		} catch (_error) {
			// GDS not available, but this is not an error - just means GDS isn't installed
			return ok(false);
		} finally {
			await session.close();
		}
	}

	// ---------------------------------------------------------------------------
	// Health Check
	// ---------------------------------------------------------------------------

	async isReady(): Promise<Result<boolean, AppGraphError>> {
		const session = this.getSession();
		try {
			await session.run("RETURN 1");
			return ok(true);
		} catch (error) {
			return err(
				graphError(
					"Failed to connect to Neo4j. Check if the database is running.",
					"isReady",
					error,
				),
			);
		} finally {
			await session.close();
		}
	}

	// ---------------------------------------------------------------------------
	// Connection Management
	// ---------------------------------------------------------------------------

	async close(): Promise<void> {
		await this.driver.close();
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private getSession(): Session {
		return this.driver.session({ database: this.database });
	}

	private recordToNode(record: Neo4jRecord, type: GraphNodeType): GraphNode {
		const node = record.get("n");
		return this.neo4jNodeToGraphNode(node, type);
	}

	private neo4jNodeToGraphNode(node: unknown, type: GraphNodeType): GraphNode {
		const props = (node as { properties: Record<string, unknown> }).properties;

		const base = {
			id: props["id"] as string,
			type,
			createdAt: new Date(props["createdAt"] as string),
			updatedAt: new Date(props["updatedAt"] as string),
		};

		switch (type) {
			case "Document":
				return {
					...base,
					type: "Document",
					title: props["title"] as string,
					author: (props["author"] as string) ?? null,
					sourceUrl: (props["sourceUrl"] as string) ?? null,
					category: (props["category"] as string) ?? null,
				};
			case "Chunk":
				return {
					...base,
					type: "Chunk",
					documentId: props["documentId"] as string,
					text: props["text"] as string,
					charStart: (props["charStart"] as number) ?? 0,
					charEnd: (props["charEnd"] as number) ?? 0,
					index: (props["index"] as number) ?? 0,
					section: (props["section"] as string) ?? null,
				};
			case "Highlight":
				return {
					...base,
					type: "Highlight",
					documentId: props["documentId"] as string,
					text: props["text"] as string,
					charStart: (props["charStart"] as number) ?? 0,
					charEnd: (props["charEnd"] as number) ?? 0,
					readwiseId: (props["readwiseId"] as string) ?? null,
					origin: props["origin"] === "user_highlight" ? "user_highlight" : "system_highlight",
				};
			case "Concept":
				return {
					...base,
					type: "Concept",
					name: props["name"] as string,
					normalizedName: props["normalizedName"] as string,
					description: (props["description"] as string) ?? null,
					aliases: (props["aliases"] as readonly string[]) ?? [],
					isCanonical: (props["isCanonical"] as boolean) ?? true,
					mentionCount: (props["mentionCount"] as number) ?? 0,
					confidence: (props["confidence"] as number) ?? 1.0,
					...(props["conceptKind"] !== undefined && {
						conceptKind: props["conceptKind"] as "concept" | "topic" | "claim" | "claim_frame",
					}),
				};
			case "Entity":
				return {
					...base,
					type: "Entity",
					name: props["name"] as string,
					entityType: props["entityType"] as string,
					description: (props["description"] as string) ?? null,
				};
			case "Community":
				return {
					...base,
					type: "Community",
					name: props["name"] as string,
					description: (props["description"] as string) ?? null,
					memberCount: (props["memberCount"] as number) ?? 0,
					...(props["algorithmId"] !== undefined && {
						algorithmId: props["algorithmId"] as number,
					}),
					...(props["modularity"] !== undefined && { modularity: props["modularity"] as number }),
				};
		}
	}

	private recordToEdge(
		record: Neo4jRecord,
		type: EdgeType,
		sourceType: GraphNodeType,
		targetType: GraphNodeType,
		sourceId: string,
		targetId: string,
	): GraphEdge {
		const rel = record.get("r");
		const props = (rel as { properties: Record<string, unknown> }).properties;
		const metadata = parseEdgeMetadata(props["metadata"]);

		return {
			id: props["id"] as string,
			type,
			sourceId,
			sourceType,
			targetId,
			targetType,
			weight: (props["weight"] as number) ?? 1.0,
			confidence: (props["confidence"] as number) ?? 1.0,
			method: (props["method"] as string) ?? "manual",
			modelId: (props["modelId"] as string) ?? null,
			createdAt: new Date(props["createdAt"] as string),
			...(metadata !== undefined && { metadata }),
		};
	}

	private extractNodes(nodesData: unknown): GraphNode[] {
		if (!Array.isArray(nodesData)) return [];

		return nodesData
			.filter((n): n is { labels: string[]; properties: Record<string, unknown> } => n !== null)
			.map((node) => {
				const type = node.labels[0] as GraphNodeType;
				return this.neo4jNodeToGraphNode(node, type);
			});
	}

	private extractEdges(edgesData: unknown): GraphEdge[] {
		if (!Array.isArray(edgesData)) return [];

		return edgesData
			.filter(
				(
					e,
				): e is {
					type: string;
					properties: Record<string, unknown>;
					start: unknown;
					end: unknown;
				} => e !== null,
			)
			.map((rel) => {
				const props = rel.properties;
				return {
					id: (props["id"] as string) ?? "",
					type: rel.type as EdgeType,
					sourceId: (props["sourceId"] as string) ?? "",
					sourceType: (props["sourceType"] as GraphNodeType) ?? "Document",
					targetId: (props["targetId"] as string) ?? "",
					targetType: (props["targetType"] as GraphNodeType) ?? "Chunk",
					weight: (props["weight"] as number) ?? 1.0,
					confidence: (props["confidence"] as number) ?? 1.0,
					method: (props["method"] as string) ?? "manual",
					modelId: (props["modelId"] as string) ?? null,
					createdAt: props["createdAt"] ? new Date(props["createdAt"] as string) : new Date(),
				};
			});
	}

	private extractPath(pathData: unknown): GraphPath {
		const path = pathData as {
			segments: Array<{ start: unknown; end: unknown; relationship: unknown }>;
		};
		const nodes: GraphNode[] = [];
		const edges: GraphEdge[] = [];
		let totalWeight = 0;

		for (const segment of path.segments) {
			const startNode = segment.start as { labels: string[]; properties: Record<string, unknown> };
			const endNode = segment.end as { labels: string[]; properties: Record<string, unknown> };
			const rel = segment.relationship as { type: string; properties: Record<string, unknown> };

			if (nodes.length === 0) {
				nodes.push(this.neo4jNodeToGraphNode(startNode, startNode.labels[0] as GraphNodeType));
			}
			nodes.push(this.neo4jNodeToGraphNode(endNode, endNode.labels[0] as GraphNodeType));

			const props = rel.properties;
			const weight = (props["weight"] as number) ?? 1.0;
			totalWeight += weight;

			edges.push({
				id: (props["id"] as string) ?? "",
				type: rel.type as EdgeType,
				sourceId: (startNode.properties["id"] as string) ?? "",
				sourceType: startNode.labels[0] as GraphNodeType,
				targetId: (endNode.properties["id"] as string) ?? "",
				targetType: endNode.labels[0] as GraphNodeType,
				weight,
				confidence: (props["confidence"] as number) ?? 1.0,
				method: (props["method"] as string) ?? "manual",
				modelId: (props["modelId"] as string) ?? null,
				createdAt: props["createdAt"] ? new Date(props["createdAt"] as string) : new Date(),
			});
		}

		return { nodes, edges, totalWeight };
	}
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a Neo4j client instance
 */
export function createNeo4jClient(
	uri: string,
	username: string,
	password: string,
	options?: { database?: string },
): IGraphStore & { close: () => Promise<void> } {
	return new Neo4jClient({
		uri,
		username,
		password,
		...(options?.database !== undefined && { database: options.database }),
	});
}
