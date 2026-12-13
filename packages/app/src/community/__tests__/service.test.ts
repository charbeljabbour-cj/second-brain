/**
 * Unit tests for community detection service.
 */

import { describe, expect, test } from "bun:test";
import type {
	CommunityDetectionOptions,
	CommunityDetectionResult,
	CommunityNode,
	CommunityWithMembers,
	ConceptNode,
	GraphEdge,
	IGraphStore,
} from "@my-second-brain/app/ports/graph-store";
import { EdgeType } from "@my-second-brain/domain";
import { AppError, err, ok } from "@my-second-brain/shared";
import {
	checkGdsAvailability,
	detectCommunities,
	formatCommunityReport,
	getCommunities,
	getCommunity,
	getConceptCommunity,
} from "../service.ts";

// Mock graph error class
class MockGraphError extends AppError {
	readonly code = "GRAPH_ERROR" as const;
	readonly statusCode = 500;
}

// =============================================================================
// Mock Graph Store
// =============================================================================

const now = new Date();

const mockConcept = (id: string, name: string, mentionCount = 5): ConceptNode => ({
	id,
	type: "Concept",
	name,
	normalizedName: name.toLowerCase(),
	description: null,
	aliases: [],
	isCanonical: true,
	mentionCount,
	confidence: 0.9,
	createdAt: now,
	updatedAt: now,
});

const mockCommunity = (
	id: string,
	name: string,
	memberCount: number,
	algorithmId?: number,
): CommunityNode => {
	const base = {
		id,
		type: "Community" as const,
		name,
		description: `Community of ${memberCount} related concepts`,
		memberCount,
		createdAt: now,
		updatedAt: now,
	};
	if (algorithmId !== undefined) {
		return { ...base, algorithmId };
	}
	return base;
};

const mockEdge = (): GraphEdge => ({
	id: "edge-1",
	type: EdgeType.RelatedTo,
	sourceId: "source-1",
	sourceType: "Concept",
	targetId: "target-1",
	targetType: "Concept",
	weight: 1,
	confidence: 1,
	method: "test",
	modelId: null,
	createdAt: now,
});

function createMockGraphStore(overrides?: Partial<IGraphStore>): IGraphStore {
	const defaultDetectionResult: CommunityDetectionResult = {
		communities: [
			mockCommunity("community_1", "AI, Machine Learning, Deep Learning", 5, 1),
			mockCommunity("community_2", "Web, JavaScript, React", 3, 2),
		],
		communityCount: 2,
		levels: 1,
		modularity: 0.65,
		computeTimeMs: 150,
	};

	const defaultCommunityWithMembers: CommunityWithMembers = {
		community: mockCommunity("community_1", "AI, Machine Learning, Deep Learning", 5, 1),
		members: [
			mockConcept("c1", "AI", 10),
			mockConcept("c2", "Machine Learning", 8),
			mockConcept("c3", "Deep Learning", 6),
			mockConcept("c4", "Neural Networks", 4),
			mockConcept("c5", "TensorFlow", 2),
		],
	};

	return {
		// Node operations (not used in community detection)
		createNode: async () => ok(mockConcept("test", "Test")),
		createNodes: async () => ok([]),
		getNode: async () => ok(null),
		updateNode: async () => ok(null),
		deleteNode: async () => ok(false),

		// Edge operations (not used)
		createEdge: async () => ok(mockEdge()),
		createEdges: async () => ok([]),
		getEdge: async () => ok(null),
		getEdgesBetween: async () => ok([]),
		updateEdge: async () => ok(null),
		deleteEdge: async () => ok(false),

		// Subgraph operations (not used)
		getSubgraph: async () => ok({ nodes: [], edges: [] }),
		getDocumentSubgraph: async () => ok({ nodes: [], edges: [] }),
		getConceptSubgraph: async () => ok({ nodes: [], edges: [] }),

		// Path operations (not used)
		findPath: async () => ok(null),
		findShortestPath: async () => ok(null),

		// Concept operations (not used directly)
		findSimilarConcepts: async () => ok([]),
		mergeConcepts: async () => ok(mockConcept("merged", "Merged")),
		getConceptNeighbors: async () => ok([]),

		// Aggregations
		countNodes: async () => ok(10),
		countEdges: async () => ok(20),

		// Batch operations (not used)
		deleteNodesByDocument: async () => ok(0),
		deleteEdgesByNode: async () => ok(0),

		// Community detection - the methods we're testing
		detectCommunities: async () => ok(defaultDetectionResult),
		getCommunities: async () => ok([defaultCommunityWithMembers]),
		getCommunity: async () => ok(defaultCommunityWithMembers),
		getConceptCommunity: async () => ok(defaultCommunityWithMembers.community),
		isGdsAvailable: async () => ok(true),

		// Health
		isReady: async () => ok(true),

		...overrides,
	} as IGraphStore;
}

// =============================================================================
// Tests
// =============================================================================

describe("checkGdsAvailability", () => {
	test("should return true when GDS is available", async () => {
		const graphStore = createMockGraphStore();
		const result = await checkGdsAvailability({ graphStore });

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toBe(true);
		}
	});

	test("should return false when GDS is not available", async () => {
		const graphStore = createMockGraphStore({
			isGdsAvailable: async () => ok(false),
		});
		const result = await checkGdsAvailability({ graphStore });

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toBe(false);
		}
	});

	test("should return error on graph store failure", async () => {
		const graphStore = createMockGraphStore({
			isGdsAvailable: async () => err(new MockGraphError("Connection failed")),
		});
		const result = await checkGdsAvailability({ graphStore });

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("COMMUNITY_ERROR");
		}
	});
});

describe("detectCommunities", () => {
	test("should detect communities successfully", async () => {
		const graphStore = createMockGraphStore();
		const result = await detectCommunities({ graphStore });

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.communityCount).toBe(2);
			expect(result.value.communities.length).toBe(2);
			expect(result.value.modularity).toBeGreaterThan(0);
		}
	});

	test("should return error when GDS is not available", async () => {
		const graphStore = createMockGraphStore({
			isGdsAvailable: async () => ok(false),
		});
		const result = await detectCommunities({ graphStore });

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("GDS_NOT_AVAILABLE" as const);
		}
	});

	test("should return error with insufficient concepts", async () => {
		const graphStore = createMockGraphStore({
			countNodes: async () => ok(2), // Less than minCommunitySize * 2
		});
		const result = await detectCommunities({ graphStore });

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("INSUFFICIENT_DATA" as const);
		}
	});

	test("should pass options to graph store", async () => {
		let capturedOptions: CommunityDetectionOptions | undefined;
		const graphStore = createMockGraphStore({
			detectCommunities: async (opts) => {
				capturedOptions = opts;
				return ok({
					communities: [],
					communityCount: 0,
					levels: 1,
					modularity: 0,
					computeTimeMs: 0,
				});
			},
		});

		await detectCommunities(
			{ graphStore },
			{
				algorithm: "leiden",
				maxIterations: 20,
				minCommunitySize: 5,
			},
		);

		expect(capturedOptions).toBeDefined();
		expect(capturedOptions.algorithm).toBe("leiden");
		expect(capturedOptions.maxIterations).toBe(20);
		expect(capturedOptions.minCommunitySize).toBe(5);
	});
});

describe("getCommunities", () => {
	test("should return communities with members", async () => {
		const graphStore = createMockGraphStore();
		const result = await getCommunities({ graphStore });

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.length).toBeGreaterThan(0);
			const first = result.value[0];
			if (first) {
				expect(first.community).toBeDefined();
				expect(first.members).toBeDefined();
				expect(first.members.length).toBeGreaterThan(0);
			}
		}
	});

	test("should pass limit parameter", async () => {
		let capturedLimit: number | undefined;
		const graphStore = createMockGraphStore({
			getCommunities: async (limit) => {
				capturedLimit = limit;
				return ok([]);
			},
		});

		await getCommunities({ graphStore }, 10);

		expect(capturedLimit).toBe(10);
	});
});

describe("getCommunity", () => {
	test("should return community with members by ID", async () => {
		const graphStore = createMockGraphStore();
		const result = await getCommunity({ graphStore }, "community_1");

		expect(result.ok).toBe(true);
		if (result.ok && result.value) {
			expect(result.value.community.id).toBe("community_1");
			expect(result.value.members.length).toBe(5);
		}
	});

	test("should return null for non-existent community", async () => {
		const graphStore = createMockGraphStore({
			getCommunity: async () => ok(null),
		});
		const result = await getCommunity({ graphStore }, "nonexistent");

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toBeNull();
		}
	});
});

describe("getConceptCommunity", () => {
	test("should return community for concept", async () => {
		const graphStore = createMockGraphStore();
		const result = await getConceptCommunity({ graphStore }, "c1");

		expect(result.ok).toBe(true);
		if (result.ok && result.value) {
			expect(result.value.type).toBe("Community");
			expect(result.value.memberCount).toBeGreaterThan(0);
		}
	});

	test("should return null for concept without community", async () => {
		const graphStore = createMockGraphStore({
			getConceptCommunity: async () => ok(null),
		});
		const result = await getConceptCommunity({ graphStore }, "orphan");

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toBeNull();
		}
	});
});

describe("formatCommunityReport", () => {
	test("should format detection results as readable text", () => {
		const detectionResult: CommunityDetectionResult = {
			communities: [
				mockCommunity("community_1", "AI, Machine Learning, Deep Learning", 5, 1),
				mockCommunity("community_2", "Web, JavaScript, React", 3, 2),
			],
			communityCount: 2,
			levels: 1,
			modularity: 0.65,
			computeTimeMs: 150,
		};

		const report = formatCommunityReport(detectionResult);

		expect(report).toContain("Community Detection Report");
		expect(report).toContain("Total Communities: 2");
		expect(report).toContain("Modularity Score: 65.0%");
		expect(report).toContain("Computation Time: 150ms");
		expect(report).toContain("AI, Machine Learning, Deep Learning");
		expect(report).toContain("Web, JavaScript, React");
		expect(report).toContain("Members: 5");
	});

	test("should handle empty results", () => {
		const detectionResult: CommunityDetectionResult = {
			communities: [],
			communityCount: 0,
			levels: 0,
			modularity: 0,
			computeTimeMs: 10,
		};

		const report = formatCommunityReport(detectionResult);

		expect(report).toContain("Total Communities: 0");
		expect(report).toContain("Modularity Score: 0.0%");
	});
});
