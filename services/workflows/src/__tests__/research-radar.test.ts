import { describe, expect, mock, test } from "bun:test";
import type {
	IResearchRadarAutomationRepository,
	ResearchRadarRun,
	ResearchRadarRunUpdate,
} from "@my-second-brain/app";
import { ok } from "@my-second-brain/shared";
import type { WorkflowDeps } from "../deps.ts";
import {
	executeResearchRadarRunWithDeps,
	executeResearchRadarScheduleScanWithDeps,
} from "../inngest/functions/research-radar.ts";

const runId = "550e8400-e29b-41d4-a716-446655440077";
const now = new Date("2026-08-01T08:00:00.000Z");

describe("Research Radar workflows", () => {
	test("executes an on-demand run through workflow dependencies", async () => {
		const { deps, research } = makeDeps();

		const result = await executeResearchRadarRunWithDeps(runId, deps);

		expect(result.status).toBe("completed");
		expect(result.candidates).toBe(0);
		expect(research).toHaveBeenCalledTimes(1);
	});

	test("recovers and executes queued runs during the scheduled scan", async () => {
		const { deps, research } = makeDeps();

		const result = await executeResearchRadarScheduleScanWithDeps(now, deps);

		expect(result.status).toBe("completed");
		expect(result.executed).toBe(1);
		expect(result.results[0]?.runId).toBe(runId);
		expect(research).toHaveBeenCalledTimes(1);
	});
});

function makeDeps() {
	let run = makeRun();
	const research = mock(async () =>
		ok({
			model: "x-ai/grok-4.1-fast",
			usage: { promptTokens: 8, completionTokens: 3, totalTokens: 11 },
			searchedAt: now,
			candidates: [],
		}),
	);
	const notUsed = async () => {
		throw new Error("Repository method was not expected in this workflow test.");
	};
	const repo: IResearchRadarAutomationRepository = {
		createResearchRadarProfile: notUsed,
		findResearchRadarProfileById: async () => ok(null),
		createResearchRadarSchedule: notUsed,
		findResearchRadarSchedules: async () => ok([]),
		findDueResearchRadarSchedules: async () => ok([]),
		updateResearchRadarSchedule: async () => ok(null),
		createResearchRadarRun: notUsed,
		findResearchRadarRunById: async (id) => ok(id === run.id ? run : null),
		claimResearchRadarRun: async (id, startedAt, staleBefore) => {
			const stale = run.startedAt === null || run.startedAt <= staleBefore;
			if (id !== run.id || (run.status === "running" && !stale)) return ok(null);
			run = { ...run, status: "running", startedAt, updatedAt: startedAt };
			return ok(run);
		},
		findRecoverableResearchRadarRuns: async () => ok(run.status === "queued" ? [run] : []),
		findResearchRadarRuns: async () => ok({ items: [run], total: 1 }),
		updateResearchRadarRun: async (id: string, update: ResearchRadarRunUpdate) => {
			if (id !== run.id) return ok(null);
			run = { ...run, ...update, updatedAt: now };
			return ok(run);
		},
		findResearchRadarItemIdByDeduplicationKey: async () => ok(null),
		upsertResearchRadarObservation: notUsed,
		findResearchRadarObservationsByItemId: async () => ok([]),
		findResearchRadarObservationsByItemIds: async () => ok({}),
		linkResearchRadarRunObservation: async () => ok(true),
		linkResearchRadarItemObservation: async () => ok(true),
	};
	const deps = {
		researchRadarAutomationRepo: repo,
		radarResearchClient: { research },
		creatorRepo: {},
		synthesisRepo: {},
	} as unknown as WorkflowDeps;
	return { deps, research };
}

function makeRun(): ResearchRadarRun {
	return {
		id: runId,
		profileId: null,
		scheduleId: null,
		trigger: "manual",
		status: "queued",
		scope: {
			domains: ["ai"],
			platforms: ["x", "linkedin"],
			lookbackHours: 72,
			keywords: [],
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
		createdAt: now,
		updatedAt: now,
	};
}
