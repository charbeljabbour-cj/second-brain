import { describe, expect, mock, test } from "bun:test";
import type { IGraphStore } from "../ports/graph-store.ts";
import { getDocumentGraph } from "../use-cases/query.ts";

describe("getDocumentGraph", () => {
	test("queries chunk relationships with HAS_CHUNK edges", async () => {
		const getDocumentSubgraph = mock(async () => ({
			ok: true as const,
			value: { nodes: [], edges: [] },
		}));
		const graphStore = { getDocumentSubgraph } as unknown as IGraphStore;

		const result = await getDocumentGraph(
			{
				documentId: "doc-1",
				includeChunks: true,
				includeHighlights: false,
				includeConcepts: false,
			},
			{ graphStore },
		);

		expect(result.ok).toBe(true);
		expect(getDocumentSubgraph).toHaveBeenCalledWith("doc-1", {
			depth: 2,
			limit: 200,
			edgeTypes: ["HAS_CHUNK"],
		});
	});
});
