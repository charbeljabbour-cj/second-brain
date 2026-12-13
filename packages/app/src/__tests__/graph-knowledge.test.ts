import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import type { IGraphStore } from "../ports/graph-store.ts";
import type { Topic } from "../ports/repositories.ts";
import { syncSynthesisToGraph } from "../use-cases/graph-knowledge.ts";
import type { TopicResolution } from "../use-cases/topic-resolution.ts";

const now = new Date("2026-07-19T00:00:00Z");

describe("synthesis graph sync", () => {
	test("connects documents through a shared resolved topic even without claims or insights", async () => {
		const createNodes = mock(async (inputs: readonly unknown[]) => ok(inputs));
		const createEdges = mock(async (inputs: readonly unknown[]) => ok(inputs));
		const graphStore = { createNodes, createEdges } as unknown as IGraphStore;
		const anchor = makeTopic("topic-ai-agents", "AI Agents", "ai-agents", "frozen");

		await syncSynthesisToGraph(
			{
				document: makeDocument("doc-video", "AI engineering video"),
				claims: [],
				insights: [],
				topicResolutions: [makeResolution("AI Agents", anchor, null, null)],
			},
			{ graphStore },
		);
		await syncSynthesisToGraph(
			{
				document: makeDocument("doc-article", "Agentic Engineering"),
				claims: [],
				insights: [],
				topicResolutions: [
					makeResolution(
						"Agentic Engineering",
						anchor,
						makeTopic(
							"topic-agentic-engineering",
							"Agentic Engineering",
							"agentic-engineering",
							"candidate",
						),
						"narrower_than",
					),
				],
			},
			{ graphStore },
		);

		const firstEdges = createEdges.mock.calls[0]?.[0] ?? [];
		const secondEdges = createEdges.mock.calls[1]?.[0] ?? [];
		const firstAnchorEdge = firstEdges.find(
			(edge) => edge.type === "ABOUT" && edge.sourceId === "doc-video",
		);
		const secondAnchorEdge = secondEdges.find(
			(edge) => edge.type === "ABOUT" && edge.sourceId === "doc-article",
		);

		expect(firstAnchorEdge?.targetId).toBeDefined();
		expect(secondAnchorEdge?.targetId).toBe(firstAnchorEdge?.targetId);
		expect(secondEdges).toContainEqual(
			expect.objectContaining({
				type: "NARROWER_THAN",
				sourceType: "Concept",
				targetId: firstAnchorEdge?.targetId,
			}),
		);
	});
});

function makeDocument(id: string, title: string) {
	return {
		id,
		title,
		author: "Author",
		url: `https://example.com/${id}`,
		category: "article" as const,
	};
}

function makeResolution(
	rawLabel: string,
	topic: Topic,
	observedTopic: Topic | null,
	relationType: TopicResolution["relationType"],
): TopicResolution {
	return {
		rawLabel,
		normalizedLabel: rawLabel.toLowerCase(),
		resolutionType: relationType === null ? "same_topic" : "narrower_than",
		relationType,
		confidence: 0.92,
		topic,
		observedTopic,
		metadata: { source: "test" },
	};
}

function makeTopic(
	id: string,
	title: string,
	slug: string,
	canonicalStatus: Topic["canonicalStatus"],
): Topic {
	return {
		id,
		title,
		slug,
		description: null,
		canonicalStatus,
		strategicPinned: false,
		userInterestScore: 0,
		creatorRelevanceScore: 0,
		highValueScore: 0,
		highValueSignals: {
			sourceDensity: 0,
			userInterest: 0,
			freshness: 0,
			creatorRelevance: 0,
			strategicPin: false,
		},
		isHighValue: false,
		freshnessStatus: "fresh",
		staleSince: null,
		staleReason: null,
		lastRefreshAt: null,
		lastRefreshReason: null,
		nextRefreshAfter: null,
		createdAt: now,
		updatedAt: now,
	};
}
