import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import type { ILLMClient } from "../../../packages/app/src/ports/llm.ts";
import type {
	DecisionRecord,
	IDecisionRecordRepository,
	NewDecisionRecord,
	Topic,
	TopicAlias,
	TopicMention,
	TopicRelation,
} from "../../../packages/app/src/ports/repositories.ts";
import {
	type TopicResolutionDeps,
	autoFreezeTopicAnchor,
	resolveTopicLabel,
	setTopicCanonicalStatus,
} from "../../../packages/app/src/use-cases/topic-resolution.ts";

const now = new Date("2026-06-28T00:00:00Z");

describe("topic resolution", () => {
	test("resolves exact topic labels without creating a variant", async () => {
		const deps = createDeps([makeTopic({ id: "topic-taste", title: "Taste", slug: "taste" })]);

		const result = await resolveTopicLabel(
			{ rawLabel: "Taste", documentId: "doc-1", sourceProfileId: "profile-1" },
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.topic.id).toBe("topic-taste");
		expect(result.value.resolutionType).toBe("same_topic");
		expect(result.value.observedTopic).toBeNull();
		expect(deps.synthesisRepo.recordTopicMention).toHaveBeenCalledWith(
			expect.objectContaining({
				rawLabel: "Taste",
				resolvedTopicId: "topic-taste",
				resolutionType: "same_topic",
			}),
		);
	});

	test("anchors narrower labels to frozen canonical topics and preserves the child topic", async () => {
		const deps = createDeps([
			makeTopic({
				id: "topic-production",
				title: "Production",
				slug: "production",
				canonicalStatus: "frozen",
			}),
		]);

		const result = await resolveTopicLabel(
			{ rawLabel: "shipping to production", documentId: "doc-1" },
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.topic.id).toBe("topic-production");
		expect(result.value.observedTopic?.title).toBe("shipping to production");
		expect(result.value.resolutionType).toBe("narrower_than");
		expect(deps.llmClient?.generateJSON).toHaveBeenCalled();
		expect(deps.decisionRecordRepo?.create).toHaveBeenCalledWith(
			expect.objectContaining({
				decisionType: "topic_variant_resolution",
				status: "succeeded",
			}),
		);
		expect(deps.synthesisRepo.upsertTopicRelation).toHaveBeenCalledWith(
			expect.objectContaining({
				sourceTopicId: result.value.observedTopic?.id,
				targetTopicId: "topic-production",
				relationType: "narrower_than",
				method: "decision_service_topic_variant_resolution_v1",
				evidence: expect.objectContaining({
					decisionRecordId: "decision-1",
					decisionRelation: "narrower_variant",
				}),
			}),
		);
	});

	test("keeps productization related to a frozen production anchor instead of hard merging it", async () => {
		const deps = createDeps(
			[
				makeTopic({
					id: "topic-production",
					title: "Production",
					slug: "production",
					canonicalStatus: "frozen",
				}),
			],
			{
				relation: "related",
				anchorTopicId: "topic-production",
				canonicalLabel: "Production",
				relationEvidence: "Productization is related to production without being identical.",
				confidence: 0.82,
				rationale: "The terms overlap semantically but should remain distinct.",
			},
		);

		const result = await resolveTopicLabel({ rawLabel: "Productization" }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.topic.id).toBe("topic-production");
		expect(result.value.observedTopic?.title).toBe("Productization");
		expect(result.value.resolutionType).toBe("related_to");
	});

	test("keeps LLM-distinct topics as new candidates instead of anchoring by lexical overlap", async () => {
		const deps = createDeps(
			[
				makeTopic({
					id: "topic-production",
					title: "Production",
					slug: "production",
					canonicalStatus: "frozen",
				}),
			],
			{
				relation: "distinct",
				anchorTopicId: "topic-production",
				canonicalLabel: "Product",
				relationEvidence: "The overlap is lexical but the topic is materially different.",
				confidence: 0.79,
				rationale: "The observed topic should stand alone.",
			},
		);

		const result = await resolveTopicLabel({ rawLabel: "Product Strategy" }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.topic.title).toBe("Product Strategy");
		expect(result.value.resolutionType).toBe("new_topic");
		expect(result.value.observedTopic).toBeNull();
		expect(deps.synthesisRepo.upsertTopicRelation).not.toHaveBeenCalled();
	});

	test("records LLM exact aliases on the frozen topic without creating a child topic", async () => {
		const deps = createDeps(
			[
				makeTopic({
					id: "topic-ai",
					title: "AI",
					slug: "ai",
					canonicalStatus: "frozen",
				}),
			],
			{
				relation: "exact_alias",
				anchorTopicId: "topic-ai",
				canonicalLabel: "AI",
				relationEvidence: "Artificial intelligence is an interchangeable label for AI.",
				confidence: 0.95,
				rationale: "The observed label is a semantic alias.",
			},
		);

		const result = await resolveTopicLabel({ rawLabel: "Artificial intelligence" }, deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.topic.id).toBe("topic-ai");
		expect(result.value.resolutionType).toBe("alias_of");
		expect(result.value.observedTopic).toBeNull();
		expect(deps.synthesisRepo.upsertTopicAlias).toHaveBeenCalledWith(
			expect.objectContaining({
				topicId: "topic-ai",
				label: "Artificial intelligence",
				normalizedLabel: "artificial intelligence",
				source: "ai",
			}),
		);
	});

	test("freezes a topic and records its owner alias", async () => {
		const deps = createDeps([makeTopic({ id: "topic-production", title: "Production" })]);

		const result = await setTopicCanonicalStatus(
			{ topicId: "topic-production", status: "frozen" },
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.canonicalStatus).toBe("frozen");
		expect(deps.synthesisRepo.upsertTopicAlias).toHaveBeenCalledWith(
			expect.objectContaining({
				topicId: "topic-production",
				label: "Production",
				normalizedLabel: "production",
				source: "owner",
			}),
		);
	});

	test("freezes topics when the LLM anchor decision approves them", async () => {
		const topic = makeTopic({ id: "topic-production", title: "Production" });
		const deps = createDeps([topic]);

		const result = await autoFreezeTopicAnchor(
			{
				topic,
				decision: {
					shouldFreeze: true,
					canonicalLabel: "Production",
					anchorRole: "superset_anchor",
					confidence: 0.92,
					rationale: "Production is a broad durable subject with source-backed claims.",
					appliedRules: ["broad-scope", "evidence-backed"],
					suggestedAliases: ["Production systems"],
				},
				claimCount: 2,
				insightCount: 1,
				evidenceCount: 3,
				sourceCount: 1,
				highValueScore: 0.28,
				sourceDensity: 0.2,
				isHighValue: false,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.frozen).toBe(true);
		expect(result.value.topic.canonicalStatus).toBe("frozen");
		expect(deps.synthesisRepo.updateTopicCanonicalStatus).toHaveBeenCalledWith(
			"topic-production",
			"frozen",
		);
		expect(deps.synthesisRepo.upsertTopicAlias).toHaveBeenCalledWith(
			expect.objectContaining({
				topicId: "topic-production",
				label: "Production",
				normalizedLabel: "production",
				source: "system",
				metadata: expect.objectContaining({
					method: "auto_topic_anchor_v1",
					anchorRole: "superset_anchor",
					confidence: 0.92,
					evidenceCount: 3,
					claimCount: 2,
				}),
			}),
		);
		expect(deps.synthesisRepo.upsertTopicAlias).toHaveBeenCalledWith(
			expect.objectContaining({
				topicId: "topic-production",
				label: "Production systems",
				normalizedLabel: "production systems",
				source: "system",
			}),
		);
	});

	test("keeps topics unfrozen when the LLM anchor decision rejects them", async () => {
		const topic = makeTopic({ id: "topic-shipping-production", title: "Shipping to Production" });
		const deps = createDeps([topic]);

		const result = await autoFreezeTopicAnchor(
			{
				topic,
				decision: {
					shouldFreeze: false,
					canonicalLabel: "Production",
					anchorRole: "topic_variant",
					confidence: 0.88,
					rationale: "This is a narrower phrase that should link to Production.",
					appliedRules: ["too-narrow"],
					suggestedAliases: [],
				},
				claimCount: 5,
				insightCount: 2,
				evidenceCount: 8,
				sourceCount: 2,
				highValueScore: 0.7,
				sourceDensity: 0.5,
				isHighValue: true,
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.frozen).toBe(false);
		expect(result.value.reason).toBe("This is a narrower phrase that should link to Production.");
		expect(deps.synthesisRepo.updateTopicCanonicalStatus).not.toHaveBeenCalled();
		expect(deps.synthesisRepo.upsertTopicAlias).not.toHaveBeenCalled();
	});
});

function createDeps(
	initialTopics: readonly Topic[],
	decisionOutput: TopicVariantDecisionOutput = {
		relation: "narrower_variant",
		anchorTopicId: "topic-production",
		canonicalLabel: "Production",
		relationEvidence: "The observed topic is a narrower variant of Production.",
		confidence: 0.91,
		rationale: "The observed topic describes a specific production workflow.",
	},
): TopicResolutionDeps {
	const topics = new Map(initialTopics.map((topic) => [topic.id, topic]));
	const aliases = new Map<string, { alias: TopicAlias; topic: Topic }>();
	const relations: TopicRelation[] = [];
	const mentions: TopicMention[] = [];
	const generateJSON = mock(async () =>
		ok({
			data: decisionOutput,
			model: "gpt-4.1",
			usage: { promptTokens: 10, completionTokens: 8, totalTokens: 18 },
		}),
	);
	const createDecisionRecord = mock(async (input: NewDecisionRecord) =>
		ok(makeDecisionRecord(input)),
	);

	const synthesisRepo: TopicResolutionDeps["synthesisRepo"] = {
		findTopicById: mock(async (topicId: string) => ok(topics.get(topicId) ?? null)),
		findTopicBySlug: mock(async (slug: string) =>
			ok([...topics.values()].find((topic) => topic.slug === slug) ?? null),
		),
		findTopics: mock(async () =>
			ok({
				items: [...topics.values()],
				total: topics.size,
				limit: 250,
				offset: 0,
				hasMore: false,
			}),
		),
		findTopicAliasByNormalizedLabel: mock(async (normalizedLabel: string) =>
			ok(aliases.get(normalizedLabel) ?? null),
		),
		findTopicResolutionLabels: mock(async (topicId: string) => {
			const topic = topics.get(topicId);
			if (topic === undefined) return ok([]);
			const topicAliases = [...aliases.values()]
				.filter((entry) => entry.topic.id === topicId)
				.map((entry) => entry.alias.label);
			return ok([topic.title, ...topicAliases]);
		}),
		upsertTopic: mock(async (input) => {
			const existing = [...topics.values()].find((topic) => topic.slug === input.slug);
			if (existing !== undefined) {
				const updated = {
					...existing,
					...input,
					canonicalStatus: input.canonicalStatus ?? existing.canonicalStatus,
					updatedAt: now,
				};
				topics.set(existing.id, updated);
				return ok(updated);
			}
			const topic = makeTopic({
				id: `topic-${topics.size + 1}`,
				title: input.title,
				slug: input.slug,
				canonicalStatus: input.canonicalStatus ?? "candidate",
			});
			topics.set(topic.id, topic);
			return ok(topic);
		}),
		upsertTopicAlias: mock(async (input) => {
			const topic = topics.get(input.topicId);
			if (topic === undefined) throw new Error("Unknown topic.");
			const alias = {
				id: `alias-${aliases.size + 1}`,
				source: input.source ?? "observed",
				confidence: input.confidence ?? 1,
				metadata: input.metadata ?? {},
				createdAt: now,
				updatedAt: now,
				...input,
			};
			aliases.set(input.normalizedLabel, { alias, topic });
			return ok(alias);
		}),
		upsertTopicRelation: mock(async (input) => {
			const relation = {
				id: `relation-${relations.length + 1}`,
				confidence: input.confidence ?? 1,
				method: input.method ?? "manual",
				evidence: input.evidence ?? {},
				createdAt: now,
				updatedAt: now,
				...input,
			};
			relations.push(relation);
			return ok(relation);
		}),
		recordTopicMention: mock(async (input) => {
			const mention = {
				id: `mention-${mentions.length + 1}`,
				sourceProfileId: input.sourceProfileId ?? null,
				observedTopicId: input.observedTopicId ?? null,
				confidence: input.confidence ?? 1,
				method: input.method ?? "topic_resolver_v1",
				metadata: input.metadata ?? {},
				createdAt: now,
				...input,
			};
			mentions.push(mention);
			return ok(mention);
		}),
		updateTopicCanonicalStatus: mock(async (topicId: string, canonicalStatus) => {
			const topic = topics.get(topicId);
			if (topic === undefined) return ok(null);
			const updated = { ...topic, canonicalStatus, updatedAt: now };
			topics.set(topicId, updated);
			return ok(updated);
		}),
	};

	return {
		synthesisRepo,
		llmClient: { generateJSON } as unknown as ILLMClient,
		decisionRecordRepo: { create: createDecisionRecord } as unknown as IDecisionRecordRepository,
	};
}

interface TopicVariantDecisionOutput {
	readonly relation:
		| "exact_alias"
		| "same_anchor"
		| "narrower_variant"
		| "broader_anchor"
		| "related"
		| "distinct"
		| "contradicts"
		| "defer";
	readonly anchorTopicId: string;
	readonly canonicalLabel: string;
	readonly relationEvidence: string;
	readonly confidence: number;
	readonly rationale: string;
}

function makeDecisionRecord(input: NewDecisionRecord): DecisionRecord {
	return {
		id: "decision-1",
		output: input.output ?? null,
		confidence: input.confidence ?? null,
		rationale: input.rationale ?? null,
		errorMessage: input.errorMessage ?? null,
		documentId: input.documentId ?? null,
		runId: input.runId ?? null,
		correlationId: input.correlationId ?? null,
		inputTokens: input.inputTokens ?? null,
		outputTokens: input.outputTokens ?? null,
		totalTokens: input.totalTokens ?? null,
		latencyMs: input.latencyMs ?? null,
		createdAt: now,
		...input,
	};
}

function makeTopic(input: {
	readonly id: string;
	readonly title: string;
	readonly slug?: string;
	readonly canonicalStatus?: Topic["canonicalStatus"];
}): Topic {
	return {
		id: input.id,
		title: input.title,
		slug: input.slug ?? input.title.toLowerCase().replace(/\s+/g, "-"),
		description: null,
		canonicalStatus: input.canonicalStatus ?? "candidate",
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
