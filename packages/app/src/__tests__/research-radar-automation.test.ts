import { describe, expect, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared";
import type {
	ICreatorRepository,
	ISynthesisRepository,
	NewResearchRadarItem,
	PaginatedResult,
	ResearchRadarFilters,
	ResearchRadarItem,
} from "../ports/repositories.ts";
import type {
	IRadarResearchClient,
	IResearchRadarAutomationRepository,
	ResearchRadarRun,
	ResearchRadarRunUpdate,
} from "../ports/research-radar.ts";
import { executeResearchRadarRun, listResearchRadarItems } from "../use-cases/index.ts";

const runId = "550e8400-e29b-41d4-a716-446655440000";

describe("automated Research Radar runs", () => {
	test("adds evidence-backed candidates to the radar as new items with run provenance", async () => {
		const automationRepo = createAutomationRepo();
		const creatorRepo = createCreatorRepo();
		const researchClient: IRadarResearchClient = {
			research: async () =>
				ok({
					model: "x-ai/grok-4.1-fast",
					usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
					searchedAt: new Date("2026-08-01T06:05:00.000Z"),
					candidates: [
						{
							title: "Agent evaluation is moving toward evidence traces",
							summary:
								"Teams are increasingly requiring source traces and reproducible evaluation artifacts for agent workflows.",
							domain: "ai",
							observedAt: new Date("2026-08-01T05:00:00.000Z"),
							confidence: 0.84,
							momentumScore: 0.76,
							relevanceScore: 0.91,
							whyTrending: "Independent authors on X and LinkedIn are discussing the same shift.",
							observations: [
								{
									platform: "x",
									externalId: "x-101",
									url: "https://x.com/example/status/101",
									title: "Evidence traces for agents",
									excerpt: "Agent evals need evidence traces, not only aggregate scores.",
									author: "Example Builder",
									publishedAt: new Date("2026-08-01T04:30:00.000Z"),
									metrics: { likes: 42, replies: 8, reposts: 11, views: 3200 },
								},
								{
									platform: "linkedin",
									externalId: "li-202",
									url: "https://www.linkedin.com/posts/example-202",
									title: "Auditable agent evaluation",
									excerpt: "Evaluation artifacts need auditable links back to evidence.",
									author: "Example Leader",
									publishedAt: new Date("2026-08-01T03:30:00.000Z"),
									metrics: {},
								},
							],
						},
					],
				}),
		};

		const result = await executeResearchRadarRun(
			{ runId },
			{
				automationRepo,
				creatorRepo,
				synthesisRepo: emptySynthesisRepo(),
				researchClient,
				now: () => new Date("2026-08-01T06:10:00.000Z"),
			},
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.status).toBe("completed");
		expect(result.value.createdItems).toBe(1);
		expect(result.value.observations).toBe(2);

		const radar = await listResearchRadarItems({ limit: 10 }, { creatorRepo });
		expect(radar.ok).toBe(true);
		if (!radar.ok) return;
		expect(radar.value.items).toHaveLength(1);
		const item = radar.value.items[0];
		expect(item?.status).toBe("new");
		expect(item?.source).toBe("ai_research");
		expect(item?.metadata["researchRadarRunId"]).toBe(runId);
		expect(item?.metadata["platforms"]).toEqual(["x", "linkedin"]);
		expect(item?.metadata["whyTrending"]).toBe(
			"Independent authors on X and LinkedIn are discussing the same shift.",
		);
		expect(item?.metadata["modelId"]).toBe("x-ai/grok-4.1-fast");
		expect(item?.metadata["promptVersion"]).toBe("research-radar-v1");
		expect(item?.metadata["pipelineVersion"]).toBe("1");
	});

	test("links fresh observations to an existing trend without creating a duplicate item", async () => {
		const automationRepo = createAutomationRepo({ existingItemId: "existing-item" });
		const creatorRepo = createCreatorRepo();
		const researchClient: IRadarResearchClient = {
			research: async () =>
				ok({
					model: "x-ai/grok-4.1-fast",
					usage: { promptTokens: 40, completionTokens: 20, totalTokens: 60 },
					searchedAt: new Date("2026-08-01T06:05:00.000Z"),
					candidates: [makeCandidate()],
				}),
		};

		const result = await executeResearchRadarRun(
			{ runId },
			{
				automationRepo,
				creatorRepo,
				synthesisRepo: emptySynthesisRepo(),
				researchClient,
			},
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.createdItems).toBe(0);
		expect(result.value.duplicates).toBe(1);
		expect(result.value.observations).toBe(2);
		const radar = await listResearchRadarItems({ limit: 10 }, { creatorRepo });
		expect(radar.ok && radar.value.items).toHaveLength(0);
	});

	test("returns the recorded outcome when a completed run event is delivered again", async () => {
		const automationRepo = createAutomationRepo();
		let researchCalls = 0;
		const deps = {
			automationRepo,
			creatorRepo: createCreatorRepo(),
			synthesisRepo: emptySynthesisRepo(),
			researchClient: {
				research: async () => {
					researchCalls += 1;
					return ok({
						model: "x-ai/grok-4.1-fast",
						usage: { promptTokens: 40, completionTokens: 20, totalTokens: 60 },
						searchedAt: new Date("2026-08-01T06:05:00.000Z"),
						candidates: [makeCandidate()],
					});
				},
			} satisfies IRadarResearchClient,
		};

		const first = await executeResearchRadarRun({ runId }, deps);
		const duplicateDelivery = await executeResearchRadarRun({ runId }, deps);

		expect(first.ok).toBe(true);
		expect(duplicateDelivery).toEqual(first);
		expect(researchCalls).toBe(1);
	});

	test("allows only one worker to claim a queued run", async () => {
		const automationRepo = createAutomationRepo();
		let releaseResearch: ((value: ReturnType<typeof emptyResearchResult>) => void) | undefined;
		let markResearchEntered: (() => void) | undefined;
		const researchEntered = new Promise<void>((resolve) => {
			markResearchEntered = resolve;
		});
		const pendingResearch = new Promise<ReturnType<typeof emptyResearchResult>>((resolve) => {
			releaseResearch = resolve;
		});
		const deps = {
			automationRepo,
			creatorRepo: createCreatorRepo(),
			synthesisRepo: emptySynthesisRepo(),
			researchClient: {
				research: async () => {
					markResearchEntered?.();
					return pendingResearch;
				},
			} satisfies IRadarResearchClient,
		};

		const first = executeResearchRadarRun({ runId }, deps);
		await researchEntered;
		const competingWorker = await executeResearchRadarRun({ runId }, deps);
		releaseResearch?.(emptyResearchResult());
		const completed = await first;

		expect(competingWorker.ok).toBe(false);
		if (!competingWorker.ok) expect(competingWorker.error.code).toBe("INVALID_STATE");
		expect(completed.ok).toBe(true);
	});

	test("reclaims a failed run so workflow retries can recover", async () => {
		let calls = 0;
		const deps = {
			automationRepo: createAutomationRepo(),
			creatorRepo: createCreatorRepo(),
			synthesisRepo: emptySynthesisRepo(),
			researchClient: {
				research: async () => {
					calls += 1;
					return calls === 1
						? err({ code: "RATE_LIMITED" as const, message: "Try later", retryAfterMs: 1000 })
						: emptyResearchResult();
				},
			} satisfies IRadarResearchClient,
		};

		const failedAttempt = await executeResearchRadarRun({ runId }, deps);
		const retriedAttempt = await executeResearchRadarRun({ runId }, deps);

		expect(failedAttempt.ok).toBe(false);
		expect(retriedAttempt.ok).toBe(true);
		expect(calls).toBe(2);
	});
});

function emptyResearchResult() {
	return ok({
		model: "x-ai/grok-4.1-fast",
		usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
		searchedAt: new Date("2026-08-01T06:05:00.000Z"),
		candidates: [],
	});
}

function createAutomationRepo(options?: {
	readonly existingItemId?: string;
}): IResearchRadarAutomationRepository {
	let run: ResearchRadarRun = {
		id: runId,
		profileId: null,
		scheduleId: null,
		trigger: "manual",
		status: "queued",
		scope: {
			domains: ["ai"],
			platforms: ["x", "linkedin"],
			lookbackHours: 72,
			keywords: ["agent evaluation"],
			excludedTerms: [],
			watchedAccounts: [],
			language: "en",
			region: null,
			maxCandidates: 10,
			minConfidence: 0.65,
		},
		modelId: null,
		startedAt: null,
		finishedAt: null,
		candidateCount: 0,
		createdItemCount: 0,
		duplicateCount: 0,
		observationCount: 0,
		errorMessage: null,
		metadata: {},
		createdAt: new Date("2026-08-01T06:00:00.000Z"),
		updatedAt: new Date("2026-08-01T06:00:00.000Z"),
	};
	return {
		findResearchRadarRunById: async (id) => ok(id === run.id ? run : null),
		claimResearchRadarRun: async (id, startedAt, staleBefore) => {
			const staleRunning =
				run.status === "running" &&
				(run.startedAt === null || run.startedAt.getTime() <= staleBefore.getTime());
			if (id !== run.id || (run.status !== "queued" && run.status !== "failed" && !staleRunning)) {
				return ok(null);
			}
			run = { ...run, status: "running", startedAt };
			return ok(run);
		},
		findRecoverableResearchRadarRuns: async () => ok([]),
		updateResearchRadarRun: async (_id: string, update: ResearchRadarRunUpdate) => {
			run = { ...run, ...update, updatedAt: new Date("2026-08-01T06:10:00.000Z") };
			return ok(run);
		},
		findResearchRadarItemIdByDeduplicationKey: async () => ok(options?.existingItemId ?? null),
		upsertResearchRadarObservation: async (observation) =>
			ok({
				id: `observation-${observation.externalId}`,
				...observation,
				createdAt: new Date("2026-08-01T06:10:00.000Z"),
				updatedAt: new Date("2026-08-01T06:10:00.000Z"),
			}),
		findResearchRadarObservationsByItemId: async () => ok([]),
		findResearchRadarObservationsByItemIds: async () => ok({}),
		linkResearchRadarRunObservation: async () => ok(true),
		linkResearchRadarItemObservation: async () => ok(true),
	} as IResearchRadarAutomationRepository;
}

function makeCandidate() {
	return {
		title: "Agent evaluation is moving toward evidence traces",
		summary:
			"Teams are increasingly requiring source traces and reproducible evaluation artifacts for agent workflows.",
		domain: "ai" as const,
		observedAt: new Date("2026-08-01T05:00:00.000Z"),
		confidence: 0.84,
		momentumScore: 0.76,
		relevanceScore: 0.91,
		whyTrending: "Independent authors on X and LinkedIn are discussing the same shift.",
		observations: [
			{
				platform: "x" as const,
				externalId: "x-101",
				url: "https://x.com/example/status/101",
				title: "Evidence traces for agents",
				excerpt: "Agent evals need evidence traces, not only aggregate scores.",
				author: "Example Builder",
				publishedAt: new Date("2026-08-01T04:30:00.000Z"),
				metrics: { likes: 42, replies: 8, reposts: 11, views: 3200 },
			},
			{
				platform: "linkedin" as const,
				externalId: "li-202",
				url: "https://www.linkedin.com/posts/example-202",
				title: "Auditable agent evaluation",
				excerpt: "Evaluation artifacts need auditable links back to evidence.",
				author: "Example Leader",
				publishedAt: new Date("2026-08-01T03:30:00.000Z"),
				metrics: {},
			},
		],
	};
}

function createCreatorRepo(): ICreatorRepository {
	const items: ResearchRadarItem[] = [];
	return {
		createResearchRadarItem: async (data: NewResearchRadarItem) => {
			const now = new Date("2026-08-01T06:10:00.000Z");
			const item: ResearchRadarItem = {
				id: `item-${items.length + 1}`,
				source: data.source ?? "manual",
				status: data.status ?? "new",
				domain: data.domain,
				title: data.title,
				summary: data.summary,
				url: data.url ?? null,
				observedAt: data.observedAt ?? now,
				topicIds: data.topicIds ?? [],
				claimIds: data.claimIds ?? [],
				evidenceIds: data.evidenceIds ?? [],
				openQuestionIds: data.openQuestionIds ?? [],
				mappingStatus: data.mappingStatus ?? "unmapped",
				mappingConfidence: data.mappingConfidence ?? 0,
				contentPlanningEligible: data.contentPlanningEligible ?? false,
				groundingSummary: data.groundingSummary ?? "",
				ownerNote: data.ownerNote ?? null,
				metadata: data.metadata ?? {},
				createdAt: now,
				updatedAt: now,
			};
			items.push(item);
			return ok(item);
		},
		findResearchRadarItems: async (
			pagination = { limit: 50, offset: 0 },
			_filters?: ResearchRadarFilters,
		) =>
			ok<PaginatedResult<ResearchRadarItem>>({
				items: items.slice(pagination.offset, pagination.offset + pagination.limit),
				total: items.length,
				limit: pagination.limit,
				offset: pagination.offset,
				hasMore: pagination.offset + pagination.limit < items.length,
			}),
	} as ICreatorRepository;
}

function emptySynthesisRepo(): ISynthesisRepository {
	return {
		findTopicPages: async () => ok({ items: [], total: 0, limit: 100, offset: 0, hasMore: false }),
		findClaims: async () => ok({ items: [], total: 0, limit: 150, offset: 0, hasMore: false }),
		findInsights: async () => ok({ items: [], total: 0, limit: 100, offset: 0, hasMore: false }),
		findEvidenceByClaimId: async () => ok([]),
	} as ISynthesisRepository;
}
