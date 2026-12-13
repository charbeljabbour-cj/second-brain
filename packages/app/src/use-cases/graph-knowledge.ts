/**
 * Knowledge Graph Sync Use Cases
 *
 * Writes durable knowledge relationships to Neo4j from already-accepted
 * highlights and synthesis outputs.
 */

import { EdgeType, computeTextHash } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import { type GraphError, graphError } from "../errors.ts";
import type {
	CreateEdgeInput,
	CreateNodeInput,
	GraphNodeType,
	IGraphStore,
} from "../ports/graph-store.ts";
import type {
	ClaimWithEvidence,
	Document,
	SynthesisInsightWithEvidence,
	TopicRelationType,
} from "../ports/repositories.ts";
import type { TopicResolution } from "./topic-resolution.ts";

export interface HighlightGraphRecord {
	readonly id: string;
	readonly text: string;
	readonly charStart: number;
	readonly charEnd: number;
	readonly readwiseId: string | null;
	readonly origin: "user_highlight" | "system_highlight";
	readonly confidence: number;
	readonly suggestedConcepts: readonly string[];
}

export interface SyncCommittedHighlightsGraphInput {
	readonly document: Pick<Document, "id" | "title" | "author" | "url" | "category">;
	readonly highlights: readonly HighlightGraphRecord[];
}

export interface SyncSynthesisGraphInput {
	readonly document: Pick<Document, "id" | "title" | "author" | "url" | "category">;
	readonly claims: readonly ClaimWithEvidence[];
	readonly insights: readonly SynthesisInsightWithEvidence[];
	readonly topicResolutions?: readonly TopicResolution[];
}

export interface GraphSyncResult {
	readonly nodesUpserted: number;
	readonly edgesUpserted: number;
}

export async function syncCommittedHighlightsToGraph(
	input: SyncCommittedHighlightsGraphInput,
	deps: PickGraphDeps,
): Promise<Result<GraphSyncResult, GraphError>> {
	const nodes = new Map<string, CreateNodeInput>();
	const edges = new Map<string, CreateEdgeInput>();

	addNode(nodes, buildDocumentNode(input.document));

	for (const highlight of input.highlights) {
		const highlightNode = {
			id: highlight.id,
			type: "Highlight" as const,
			documentId: input.document.id,
			text: highlight.text,
			charStart: highlight.charStart,
			charEnd: highlight.charEnd,
			readwiseId: highlight.readwiseId,
			origin: highlight.origin,
		};
		addNode(nodes, highlightNode);
		addEdge(
			edges,
			buildEdge({
				type: EdgeType.HasHighlight,
				sourceId: input.document.id,
				sourceType: "Document",
				targetId: highlight.id,
				targetType: "Highlight",
				weight: 1,
				confidence: 1,
				method: "highlight_commit",
				metadata: { readwiseId: highlight.readwiseId, origin: highlight.origin },
			}),
		);

		for (const conceptName of normalizeUniqueLabels(highlight.suggestedConcepts)) {
			const concept = buildConceptNode(conceptName, "concept", highlight.confidence);
			addNode(nodes, concept);
			addEdge(
				edges,
				buildEdge({
					type: EdgeType.Mentions,
					sourceId: highlight.id,
					sourceType: "Highlight",
					targetId: concept.id,
					targetType: "Concept",
					weight: highlight.confidence,
					confidence: highlight.confidence,
					method: "highlight_proposal",
					metadata: { documentId: input.document.id, conceptName },
				}),
			);
			addEdge(
				edges,
				buildEdge({
					type: EdgeType.About,
					sourceId: input.document.id,
					sourceType: "Document",
					targetId: concept.id,
					targetType: "Concept",
					weight: 0.7,
					confidence: highlight.confidence,
					method: "highlight_proposal",
					metadata: { highlightId: highlight.id, conceptName },
				}),
			);
		}
	}

	return writeGraph(nodes, edges, deps);
}

export async function syncSynthesisToGraph(
	input: SyncSynthesisGraphInput,
	deps: PickGraphDeps,
): Promise<Result<GraphSyncResult, GraphError>> {
	const nodes = new Map<string, CreateNodeInput>();
	const edges = new Map<string, CreateEdgeInput>();
	const topicResolutionByLabel = buildTopicResolutionMap(input.topicResolutions ?? []);
	const linkedTopicLabels = new Set<string>();

	addNode(nodes, buildDocumentNode(input.document));

	for (const claimWithEvidence of input.claims) {
		const claim = claimWithEvidence.claim;
		const claimNode = buildConceptNode(claim.statement, "claim", claim.confidence);
		addNode(nodes, claimNode);
		addEdge(
			edges,
			buildEdge({
				type: EdgeType.Supports,
				sourceId: input.document.id,
				sourceType: "Document",
				targetId: claimNode.id,
				targetType: "Concept",
				weight: claim.confidence,
				confidence: claim.confidence,
				method: "claim_extraction",
				modelId: claim.modelId,
				metadata: { claimId: claim.id, trustState: claim.trustState },
			}),
		);

		for (const topic of getClaimTopicLabels(claim)) {
			linkedTopicLabels.add(normalizeGraphLabel(topic));
			addSynthesisTopicEdges(nodes, edges, {
				rawLabel: topic,
				resolutionByLabel: topicResolutionByLabel,
				documentId: input.document.id,
				confidence: claim.confidence,
				metadata: {
					source: "claim_extraction",
					claimId: claim.id,
					topic,
				},
				relatedConceptId: claimNode.id,
			});
		}
	}

	for (const insightWithEvidence of input.insights) {
		const insight = insightWithEvidence.insight;
		const topicNodes = normalizeUniqueLabels(insight.topicLabels).map((topic) => {
			linkedTopicLabels.add(normalizeGraphLabel(topic));
			return addSynthesisTopicEdges(nodes, edges, {
				rawLabel: topic,
				resolutionByLabel: topicResolutionByLabel,
				documentId: input.document.id,
				confidence: insight.confidence,
				metadata: {
					source: "insight_extraction",
					insightId: insight.id,
					topic,
				},
			});
		});

		if (insight.insightType === "tension" && insight.frameA !== null && insight.frameB !== null) {
			const frameA = buildConceptNode(insight.frameA, "claim_frame", insight.confidence);
			const frameB = buildConceptNode(insight.frameB, "claim_frame", insight.confidence);
			addNode(nodes, frameA);
			addNode(nodes, frameB);

			addContradictionEdges(edges, frameA.id, frameB.id, insight.confidence, {
				documentId: input.document.id,
				insightId: insight.id,
				tensionKind: insight.tensionKind,
				text: insight.text,
			});

			for (const topicNode of topicNodes) {
				addRelatedConceptEdge(edges, topicNode.id, frameA.id, insight.confidence, {
					source: "tension_topic",
					insightId: insight.id,
				});
				addRelatedConceptEdge(edges, topicNode.id, frameB.id, insight.confidence, {
					source: "tension_topic",
					insightId: insight.id,
				});
			}
		}
	}

	// Topic resolution can legitimately fall back to the document title when
	// extraction produces no claims or insights. Persist those decisions too so
	// every resolved Topic can connect this source to the rest of the corpus.
	for (const resolution of input.topicResolutions ?? []) {
		const normalizedLabel = normalizeGraphLabel(resolution.rawLabel);
		if (linkedTopicLabels.has(normalizedLabel)) continue;
		addSynthesisTopicEdges(nodes, edges, {
			rawLabel: resolution.rawLabel,
			resolutionByLabel: topicResolutionByLabel,
			documentId: input.document.id,
			confidence: resolution.confidence,
			metadata: {
				source: "topic_resolution",
				resolutionType: resolution.resolutionType,
				relationType: resolution.relationType,
			},
		});
	}

	return writeGraph(nodes, edges, deps);
}

type PickGraphDeps = { readonly graphStore: IGraphStore };

function buildDocumentNode(
	document: Pick<Document, "id" | "title" | "author" | "url" | "category">,
): CreateNodeInput {
	return {
		id: document.id,
		type: "Document",
		title: document.title,
		author: document.author,
		sourceUrl: document.url,
		category: document.category,
	};
}

function buildConceptNode(
	name: string,
	conceptKind: "concept" | "topic" | "claim" | "claim_frame",
	confidence: number,
): CreateNodeInput {
	const normalizedName = normalizeGraphLabel(name);
	return {
		id: conceptIdFor(normalizedName),
		type: "Concept",
		name: name.trim(),
		normalizedName,
		description: null,
		aliases: [],
		isCanonical: true,
		mentionCount: 1,
		confidence,
		conceptKind,
	};
}

function addDocumentTopicEdges(
	edges: Map<string, CreateEdgeInput>,
	documentId: string,
	topicId: string,
	confidence: number,
	metadata: Record<string, unknown>,
): void {
	addEdge(
		edges,
		buildEdge({
			type: EdgeType.About,
			sourceId: documentId,
			sourceType: "Document",
			targetId: topicId,
			targetType: "Concept",
			weight: confidence,
			confidence,
			method: String(metadata["source"] ?? "synthesis"),
			metadata,
		}),
	);
}

function addSynthesisTopicEdges(
	nodes: Map<string, CreateNodeInput>,
	edges: Map<string, CreateEdgeInput>,
	input: {
		readonly rawLabel: string;
		readonly resolutionByLabel: ReadonlyMap<string, TopicResolution>;
		readonly documentId: string;
		readonly confidence: number;
		readonly metadata: Record<string, unknown>;
		readonly relatedConceptId?: string;
	},
): CreateNodeInput {
	const resolution = input.resolutionByLabel.get(normalizeGraphLabel(input.rawLabel));
	const primaryLabel = resolution?.topic.title ?? input.rawLabel;
	const primaryNode = buildConceptNode(primaryLabel, "topic", input.confidence);
	addNode(nodes, primaryNode);

	const resolutionMetadata =
		resolution === undefined
			? {}
			: {
					rawLabel: resolution.rawLabel,
					resolutionType: resolution.resolutionType,
					relationType: resolution.relationType,
					resolvedTopicId: resolution.topic.id,
					observedTopicId: resolution.observedTopic?.id ?? null,
				};

	addDocumentTopicEdges(edges, input.documentId, primaryNode.id, input.confidence, {
		...input.metadata,
		...resolutionMetadata,
		resolvedTopic: primaryLabel,
	});

	if (input.relatedConceptId !== undefined) {
		addRelatedConceptEdge(edges, primaryNode.id, input.relatedConceptId, input.confidence, {
			...input.metadata,
			...resolutionMetadata,
			source: `${String(input.metadata["source"] ?? "synthesis")}_topic`,
		});
	}

	if (
		resolution?.observedTopic !== null &&
		resolution?.observedTopic !== undefined &&
		resolution.observedTopic.id !== resolution.topic.id
	) {
		const observedNode = buildConceptNode(
			resolution.observedTopic.title,
			"topic",
			resolution.confidence,
		);
		addNode(nodes, observedNode);
		addDocumentTopicEdges(edges, input.documentId, observedNode.id, resolution.confidence, {
			...input.metadata,
			...resolutionMetadata,
			resolvedTopic: primaryLabel,
			observedTopic: resolution.observedTopic.title,
		});
		if (input.relatedConceptId !== undefined) {
			addRelatedConceptEdge(edges, observedNode.id, input.relatedConceptId, resolution.confidence, {
				...input.metadata,
				...resolutionMetadata,
				source: `${String(input.metadata["source"] ?? "synthesis")}_observed_topic`,
			});
		}
		if (resolution.relationType !== null) {
			addTopicRelationEdge(
				edges,
				observedNode.id,
				primaryNode.id,
				resolution.relationType,
				resolution.confidence,
				{
					...resolutionMetadata,
					source: "topic_resolution",
					observedTopic: resolution.observedTopic.title,
					resolvedTopic: primaryLabel,
				},
			);
		}
	}

	return primaryNode;
}

function addRelatedConceptEdge(
	edges: Map<string, CreateEdgeInput>,
	leftId: string,
	rightId: string,
	confidence: number,
	metadata: Record<string, unknown>,
): void {
	const [sourceId, targetId] = [leftId, rightId].sort();
	if (sourceId === undefined || targetId === undefined || sourceId === targetId) return;
	addEdge(
		edges,
		buildEdge({
			type: EdgeType.RelatedTo,
			sourceId,
			sourceType: "Concept",
			targetId,
			targetType: "Concept",
			weight: Math.max(0.2, confidence),
			confidence,
			method: String(metadata["source"] ?? "synthesis"),
			metadata,
		}),
	);
}

function addTopicRelationEdge(
	edges: Map<string, CreateEdgeInput>,
	sourceId: string,
	targetId: string,
	relationType: TopicRelationType,
	confidence: number,
	metadata: Record<string, unknown>,
): void {
	if (sourceId === targetId) return;
	addEdge(
		edges,
		buildEdge({
			type: edgeTypeForTopicRelation(relationType),
			sourceId,
			sourceType: "Concept",
			targetId,
			targetType: "Concept",
			weight: Math.max(0.4, confidence),
			confidence,
			method: "topic_resolution",
			metadata,
		}),
	);
}

function edgeTypeForTopicRelation(relationType: TopicRelationType): EdgeType {
	switch (relationType) {
		case "alias_of":
			return EdgeType.AliasOf;
		case "narrower_than":
			return EdgeType.NarrowerThan;
		case "broader_than":
			return EdgeType.BroaderThan;
		case "close_match":
			return EdgeType.CloseMatch;
		case "related_to":
			return EdgeType.RelatedTo;
		case "contradicts":
			return EdgeType.Contradicts;
	}
}

function addContradictionEdges(
	edges: Map<string, CreateEdgeInput>,
	leftId: string,
	rightId: string,
	confidence: number,
	metadata: Record<string, unknown>,
): void {
	if (leftId === rightId) return;
	for (const [sourceId, targetId] of [
		[leftId, rightId],
		[rightId, leftId],
	] as const) {
		addEdge(
			edges,
			buildEdge({
				type: EdgeType.Contradicts,
				sourceId,
				sourceType: "Concept",
				targetId,
				targetType: "Concept",
				weight: Math.max(0.5, confidence),
				confidence,
				method: "tension_extraction",
				metadata: { ...metadata, bidirectional: true },
			}),
		);
	}
}

function buildEdge(input: {
	readonly type: CreateEdgeInput["type"];
	readonly sourceId: string;
	readonly sourceType: GraphNodeType;
	readonly targetId: string;
	readonly targetType: GraphNodeType;
	readonly weight: number;
	readonly confidence: number;
	readonly method: string;
	readonly modelId?: string | null;
	readonly metadata?: Record<string, unknown>;
}): CreateEdgeInput {
	return {
		type: input.type,
		sourceId: input.sourceId,
		sourceType: input.sourceType,
		targetId: input.targetId,
		targetType: input.targetType,
		weight: input.weight,
		confidence: input.confidence,
		method: input.method,
		...(input.modelId !== undefined && input.modelId !== null && { modelId: input.modelId }),
		...(input.metadata !== undefined && { metadata: input.metadata }),
	};
}

async function writeGraph(
	nodes: ReadonlyMap<string, CreateNodeInput>,
	edges: ReadonlyMap<string, CreateEdgeInput>,
	deps: PickGraphDeps,
): Promise<Result<GraphSyncResult, GraphError>> {
	const nodeInputs = [...nodes.values()];
	const edgeInputs = [...edges.values()];

	const nodeResult = await deps.graphStore.createNodes(nodeInputs);
	if (isErr(nodeResult)) {
		return err(graphError(nodeResult.error.message, "createNodes", nodeResult.error.cause));
	}

	const edgeResult = await deps.graphStore.createEdges(edgeInputs);
	if (isErr(edgeResult)) {
		return err(graphError(edgeResult.error.message, "createEdges", edgeResult.error.cause));
	}

	return ok({
		nodesUpserted: nodeResult.value.length,
		edgesUpserted: edgeResult.value.length,
	});
}

function addNode(nodes: Map<string, CreateNodeInput>, node: CreateNodeInput): void {
	nodes.set(`${node.type}:${node.id}`, node);
}

function addEdge(edges: Map<string, CreateEdgeInput>, edge: CreateEdgeInput): void {
	edges.set(`${edge.sourceId}:${edge.type}:${edge.targetId}`, edge);
}

function normalizeUniqueLabels(labels: readonly string[]): readonly string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const label of labels) {
		const trimmed = label.trim();
		if (trimmed.length === 0) continue;
		const normalized = normalizeGraphLabel(trimmed);
		if (seen.has(normalized)) continue;
		seen.add(normalized);
		result.push(trimmed);
	}
	return result;
}

function buildTopicResolutionMap(
	resolutions: readonly TopicResolution[],
): ReadonlyMap<string, TopicResolution> {
	const result = new Map<string, TopicResolution>();
	for (const resolution of resolutions) {
		result.set(normalizeGraphLabel(resolution.rawLabel), resolution);
	}
	return result;
}

function normalizeGraphLabel(value: string): string {
	return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function conceptIdFor(normalizedName: string): string {
	return `concept_${computeTextHash(normalizedName)}`;
}

function getClaimTopicLabels(claim: ClaimWithEvidence["claim"]): readonly string[] {
	const value = claim.metadata["topicLabels"];
	if (!Array.isArray(value)) return [];
	return normalizeUniqueLabels(value.filter((item): item is string => typeof item === "string"));
}
