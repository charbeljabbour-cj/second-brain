import { describe, expect, mock, test } from "bun:test";
import { EdgeType } from "@my-second-brain/domain";
import { ok } from "@my-second-brain/shared";
import type { IGraphStore } from "../ports/graph-store.ts";
import { getGraphOverview } from "../use-cases/query.ts";

describe("getGraphOverview", () => {
	test("returns graph nodes and edges without a focus concept", async () => {
		const getOverview = mock(async () =>
			ok({
				nodes: [
					{
						id: "doc-1",
						type: "Document" as const,
						title: "Graph Systems",
						author: null,
						sourceUrl: "https://example.com/graph-systems",
						category: "article",
						createdAt: new Date("2026-06-27T00:00:00Z"),
						updatedAt: new Date("2026-06-27T00:00:00Z"),
					},
					{
						id: "concept-1",
						type: "Concept" as const,
						name: "Knowledge Graphs",
						normalizedName: "knowledge graphs",
						description: null,
						aliases: [],
						isCanonical: true,
						mentionCount: 1,
						confidence: 0.9,
						createdAt: new Date("2026-06-27T00:00:00Z"),
						updatedAt: new Date("2026-06-27T00:00:00Z"),
					},
				],
				edges: [
					{
						id: "edge-1",
						type: EdgeType.Mentions,
						sourceId: "doc-1",
						sourceType: "Document" as const,
						targetId: "concept-1",
						targetType: "Concept" as const,
						weight: 1,
						confidence: 0.9,
						method: "llm",
						modelId: null,
						createdAt: new Date("2026-06-27T00:00:00Z"),
					},
				],
			}),
		);
		const graphStore = { getOverview } as unknown as IGraphStore;

		const result = await getGraphOverview({}, { graphStore });

		expect(result.ok).toBe(true);
		if (!result.ok) return;

		expect(getOverview).toHaveBeenCalledWith({
			nodeLimit: 1000,
			edgeLimit: 5000,
		});
		expect(result.value.nodes).toHaveLength(2);
		expect(result.value.edges).toHaveLength(1);
		expect(result.value.nodes[0]?.name).toBe("Graph Systems");
		expect(result.value.nodes[1]?.name).toBe("Knowledge Graphs");
		expect(result.value.edges[0]?.sourceId).toBe("doc-1");
	});

	test("omits isolated nodes from graph overview results", async () => {
		const getOverview = mock(async () =>
			ok({
				nodes: [
					{
						id: "doc-1",
						type: "Document" as const,
						title: "Graph Systems",
						author: null,
						sourceUrl: "https://example.com/graph-systems",
						category: "article",
						createdAt: new Date("2026-06-27T00:00:00Z"),
						updatedAt: new Date("2026-06-27T00:00:00Z"),
					},
					{
						id: "concept-1",
						type: "Concept" as const,
						name: "Knowledge Graphs",
						normalizedName: "knowledge graphs",
						description: null,
						aliases: [],
						isCanonical: true,
						mentionCount: 1,
						confidence: 0.9,
						createdAt: new Date("2026-06-27T00:00:00Z"),
						updatedAt: new Date("2026-06-27T00:00:00Z"),
					},
					{
						id: "orphan-concept",
						type: "Concept" as const,
						name: "Detached Concept",
						normalizedName: "detached concept",
						description: null,
						aliases: [],
						isCanonical: true,
						mentionCount: 1,
						confidence: 0.7,
						createdAt: new Date("2026-06-27T00:00:00Z"),
						updatedAt: new Date("2026-06-27T00:00:00Z"),
					},
				],
				edges: [
					{
						id: "edge-1",
						type: EdgeType.Mentions,
						sourceId: "doc-1",
						sourceType: "Document" as const,
						targetId: "concept-1",
						targetType: "Concept" as const,
						weight: 1,
						confidence: 0.9,
						method: "llm",
						modelId: null,
						createdAt: new Date("2026-06-27T00:00:00Z"),
					},
				],
			}),
		);
		const graphStore = { getOverview } as unknown as IGraphStore;

		const result = await getGraphOverview({}, { graphStore });

		expect(result.ok).toBe(true);
		if (!result.ok) return;

		expect(result.value.nodes.map((node) => node.id)).toEqual(["doc-1", "concept-1"]);
		expect(result.value.edges).toHaveLength(1);
	});

	test("rejects unbounded overview requests", async () => {
		const getOverview = mock(async () => ok({ nodes: [], edges: [] }));
		const graphStore = { getOverview } as unknown as IGraphStore;

		const result = await getGraphOverview({ nodeLimit: 1001 }, { graphStore });

		expect(result.ok).toBe(false);
		expect(getOverview).not.toHaveBeenCalled();
	});
});
