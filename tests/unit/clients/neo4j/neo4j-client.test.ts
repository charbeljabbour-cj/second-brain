import { beforeEach, describe, expect, mock, test } from "bun:test";
import { createRequire } from "node:module";
import { EdgeType } from "../../../../packages/domain/src/enums/index.ts";

interface RunCall {
	readonly query: string;
	readonly params: Record<string, unknown>;
}

interface MockRecord {
	get(key: string): unknown;
}

interface MockRunResult {
	readonly records: readonly MockRecord[];
}

const runCalls: RunCall[] = [];
let queuedRunResults: MockRunResult[] = [];

const session = {
	run: mock(async (query: string, params: Record<string, unknown>) => {
		runCalls.push({ query, params });
		return queuedRunResults.shift() ?? { records: [] };
	}),
	close: mock(async () => undefined),
};

const driver = {
	session: mock(() => session),
	close: mock(async () => undefined),
};

// Resolve from the client workspace so the mock replaces the same cached driver module.
const driverModule = createRequire(
	new URL("../../../../packages/clients/package.json", import.meta.url),
).resolve("neo4j-driver");
mock.module(driverModule, () => ({
	default: {
		driver: mock(() => driver),
		auth: {
			basic: mock(() => ({ scheme: "basic" })),
		},
		int: (value: number) => value,
	},
}));

function edgeRecord(properties: Record<string, unknown>): MockRecord {
	return {
		get(key: string) {
			if (key === "r") return { properties };
			return undefined;
		},
	};
}

describe("Neo4jClient edge writes", () => {
	beforeEach(() => {
		runCalls.length = 0;
		queuedRunResults = [];
		session.run.mockClear();
		session.close.mockClear();
		driver.session.mockClear();
	});

	test("serializes relationship metadata as JSON and parses it back", async () => {
		const { Neo4jClient } = await import("../../../../packages/clients/src/neo4j/neo4j-client.ts");
		queuedRunResults = [
			{
				records: [
					edgeRecord({
						id: "doc-1_HAS_CHUNK_chunk-1",
						weight: 1,
						confidence: 1,
						method: "indexing_pipeline",
						createdAt: "2026-06-27T00:00:00.000Z",
						metadata: '{"source":"reader"}',
					}),
				],
			},
		];

		const client = new Neo4jClient({
			uri: "bolt://neo4j.example",
			username: "neo4j",
			password: "password",
		});

		const result = await client.createEdge({
			type: EdgeType.HasChunk,
			sourceId: "doc-1",
			sourceType: "Document",
			targetId: "chunk-1",
			targetType: "Chunk",
			method: "indexing_pipeline",
			metadata: { source: "reader" },
		});

		expect(result.ok).toBe(true);
		expect(runCalls[0]?.params["props"]).toMatchObject({
			metadata: '{"source":"reader"}',
		});
		if (result.ok) {
			expect(result.value.metadata).toEqual({ source: "reader" });
		}
	});

	test("fails a batch when any edge cannot be created", async () => {
		const { Neo4jClient } = await import("../../../../packages/clients/src/neo4j/neo4j-client.ts");
		queuedRunResults = [
			{
				records: [
					edgeRecord({
						id: "doc-1_HAS_CHUNK_chunk-1",
						weight: 1,
						confidence: 1,
						method: "indexing_pipeline",
						createdAt: "2026-06-27T00:00:00.000Z",
					}),
				],
			},
			{ records: [] },
		];

		const client = new Neo4jClient({
			uri: "bolt://neo4j.example",
			username: "neo4j",
			password: "password",
		});

		const result = await client.createEdges([
			{
				type: EdgeType.HasChunk,
				sourceId: "doc-1",
				sourceType: "Document",
				targetId: "chunk-1",
				targetType: "Chunk",
			},
			{
				type: EdgeType.HasChunk,
				sourceId: "doc-1",
				sourceType: "Document",
				targetId: "missing-chunk",
				targetType: "Chunk",
			},
		]);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.message).toContain("source or target node not found");
		}
	});
});
