import { expect, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import type {
	IResearchRadarAutomationRepository,
	NewResearchRadarProfile,
	NewResearchRadarRun,
	NewResearchRadarSchedule,
	RadarResearchScope,
	ResearchRadarProfile,
	ResearchRadarRun,
	ResearchRadarRunUpdate,
	ResearchRadarSchedule,
	ResearchRadarScheduleUpdate,
} from "../ports/research-radar.ts";
import {
	createResearchRadarSchedule,
	queueDueResearchRadarRuns,
	queueResearchRadarRun,
} from "../use-cases/index.ts";

const scope: RadarResearchScope = {
	domains: ["ai", "software_development"],
	platforms: ["x", "linkedin", "web"],
	lookbackHours: 72,
	keywords: ["agents"],
	excludedTerms: [],
	watchedAccounts: [],
	language: "en",
	region: null,
	maxCandidates: 10,
	minConfidence: 0.65,
};

test("queues an on-demand Radar research run with a validated scope", async () => {
	const repo = createMemoryAutomationRepo();
	const result = await queueResearchRadarRun(
		{ scope, trigger: "manual" },
		{ automationRepo: repo, createId: () => "manual-occurrence" },
	);

	expect(result.ok).toBe(true);
	if (!result.ok) return;
	expect(result.value.status).toBe("queued");
	expect(result.value.trigger).toBe("manual");
	expect(result.value.scope.platforms).toEqual(["x", "linkedin", "web"]);
});

test("creates a daily schedule at the requested Dubai wall-clock time", async () => {
	const repo = createMemoryAutomationRepo();
	const result = await createResearchRadarSchedule(
		{
			name: "Daily AI Radar",
			scope,
			cadence: "daily",
			localTime: "10:30",
			timezone: "Asia/Dubai",
		},
		{ automationRepo: repo, now: () => new Date("2026-08-01T05:00:00.000Z") },
	);

	expect(result.ok).toBe(true);
	if (!result.ok) return;
	expect(result.value.schedule.nextRunAt.toISOString()).toBe("2026-08-01T06:30:00.000Z");
	expect(result.value.profile.scope.domains).toEqual(["ai", "software_development"]);
});

test("queues each due schedule once and advances its next occurrence", async () => {
	const repo = createMemoryAutomationRepo();
	const created = await createResearchRadarSchedule(
		{
			name: "Daily AI Radar",
			scope,
			cadence: "daily",
			localTime: "09:00",
			timezone: "Asia/Dubai",
		},
		{ automationRepo: repo, now: () => new Date("2026-08-01T06:00:00.000Z") },
	);
	expect(created.ok).toBe(true);
	if (!created.ok) return;

	const first = await queueDueResearchRadarRuns(
		{ now: new Date("2026-08-02T05:01:00.000Z"), limit: 10 },
		{ automationRepo: repo },
	);
	const second = await queueDueResearchRadarRuns(
		{ now: new Date("2026-08-02T05:01:00.000Z"), limit: 10 },
		{ automationRepo: repo },
	);

	expect(first.ok && first.value.runs).toHaveLength(1);
	expect(second.ok && second.value.runs).toHaveLength(0);
	if (!first.ok) return;
	expect(first.value.runs[0]?.trigger).toBe("scheduled");
	const schedules = await repo.findResearchRadarSchedules();
	expect(schedules.ok && schedules.value[0]?.nextRunAt.toISOString()).toBe(
		"2026-08-03T05:00:00.000Z",
	);
});

test("keeps a weekly wall-clock time across a daylight-saving transition", async () => {
	const result = await createResearchRadarSchedule(
		{
			name: "Sunday Radar",
			scope,
			cadence: "weekly",
			weekdays: [0],
			localTime: "09:00",
			timezone: "Europe/Berlin",
		},
		{
			automationRepo: createMemoryAutomationRepo(),
			now: () => new Date("2026-03-28T12:00:00.000Z"),
		},
	);

	expect(result.ok).toBe(true);
	if (!result.ok) return;
	expect(result.value.schedule.nextRunAt.toISOString()).toBe("2026-03-29T07:00:00.000Z");
});

test("advances every-N-days schedules from their prior local occurrence", async () => {
	const repo = createMemoryAutomationRepo();
	const created = await createResearchRadarSchedule(
		{
			name: "Three-day Radar",
			scope,
			cadence: "interval",
			intervalDays: 3,
			localTime: "10:00",
			timezone: "Asia/Dubai",
		},
		{ automationRepo: repo, now: () => new Date("2026-08-01T05:00:00.000Z") },
	);
	expect(created.ok).toBe(true);
	if (!created.ok) return;

	const queued = await queueDueResearchRadarRuns(
		{ now: new Date("2026-08-01T06:01:00.000Z") },
		{ automationRepo: repo },
	);

	expect(queued.ok).toBe(true);
	const schedules = await repo.findResearchRadarSchedules();
	expect(schedules.ok && schedules.value[0]?.nextRunAt.toISOString()).toBe(
		"2026-08-04T06:00:00.000Z",
	);
});

function createMemoryAutomationRepo(): IResearchRadarAutomationRepository {
	const profiles: ResearchRadarProfile[] = [];
	const schedules: ResearchRadarSchedule[] = [];
	const runs: ResearchRadarRun[] = [];
	let sequence = 0;
	const timestamp = new Date("2026-08-01T05:00:00.000Z");
	return {
		createResearchRadarProfile: async (data: NewResearchRadarProfile) => {
			const profile = {
				...data,
				id: `profile-${++sequence}`,
				createdAt: timestamp,
				updatedAt: timestamp,
			};
			profiles.push(profile);
			return ok(profile);
		},
		findResearchRadarProfileById: async (id) => ok(profiles.find((item) => item.id === id) ?? null),
		createResearchRadarSchedule: async (data: NewResearchRadarSchedule) => {
			const schedule: ResearchRadarSchedule = {
				id: `schedule-${++sequence}`,
				profileId: data.profileId,
				name: data.name,
				cadence: data.cadence,
				intervalDays: data.intervalDays ?? null,
				weekdays: data.weekdays ?? [],
				localTime: data.localTime,
				timezone: data.timezone,
				enabled: data.enabled ?? true,
				nextRunAt: data.nextRunAt,
				lastRunAt: null,
				createdAt: timestamp,
				updatedAt: timestamp,
			};
			schedules.push(schedule);
			return ok(schedule);
		},
		findResearchRadarSchedules: async () => ok([...schedules]),
		findDueResearchRadarSchedules: async (now, limit) =>
			ok(schedules.filter((item) => item.enabled && item.nextRunAt <= now).slice(0, limit)),
		updateResearchRadarSchedule: async (id: string, data: ResearchRadarScheduleUpdate) => {
			const index = schedules.findIndex((item) => item.id === id);
			if (index < 0) return ok(null);
			const current = schedules[index];
			if (current === undefined) return ok(null);
			const updated = { ...current, ...data, updatedAt: timestamp };
			schedules[index] = updated;
			return ok(updated);
		},
		createResearchRadarRun: async (data: NewResearchRadarRun) => {
			const existing = runs.find(
				(item) => item.metadata["deduplicationKey"] === data.deduplicationKey,
			);
			if (existing !== undefined) return ok(existing);
			const run: ResearchRadarRun = {
				id: `run-${++sequence}`,
				profileId: data.profileId ?? null,
				scheduleId: data.scheduleId ?? null,
				trigger: data.trigger,
				status: "queued",
				scope: data.scope,
				modelId: null,
				startedAt: null,
				finishedAt: null,
				candidateCount: 0,
				createdItemCount: 0,
				duplicateCount: 0,
				observationCount: 0,
				errorMessage: null,
				metadata: { ...data.metadata, deduplicationKey: data.deduplicationKey },
				createdAt: timestamp,
				updatedAt: timestamp,
			};
			runs.push(run);
			return ok(run);
		},
		findResearchRadarRunById: async (id) => ok(runs.find((item) => item.id === id) ?? null),
		findResearchRadarRuns: async (limit, offset) =>
			ok({ items: runs.slice(offset, offset + limit), total: runs.length }),
		updateResearchRadarRun: async (id: string, data: ResearchRadarRunUpdate) => {
			const index = runs.findIndex((item) => item.id === id);
			if (index < 0) return ok(null);
			const current = runs[index];
			if (current === undefined) return ok(null);
			const updated = { ...current, ...data, updatedAt: timestamp };
			runs[index] = updated;
			return ok(updated);
		},
	} as IResearchRadarAutomationRepository;
}
