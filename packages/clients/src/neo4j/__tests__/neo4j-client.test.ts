import { describe, expect, test } from "bun:test";
import type { GraphNode } from "@my-second-brain/app/ports/graph-store";
import { deduplicateGraphNodes } from "../neo4j-client.ts";

function graphNode(id: string, label: string): GraphNode {
	return {
		id,
		type: "Document",
		label,
		metadata: {},
		createdAt: new Date("2026-07-26T00:00:00.000Z"),
		updatedAt: new Date("2026-07-26T00:00:00.000Z"),
	};
}

describe("deduplicateGraphNodes", () => {
	test("returns one node for each graph identity", () => {
		const first = graphNode("doc-1", "First projection");
		const duplicate = graphNode("doc-1", "Focus projection");
		const other = graphNode("concept-1", "Concept");

		expect(deduplicateGraphNodes([first, duplicate, other])).toEqual([duplicate, other]);
	});
});
