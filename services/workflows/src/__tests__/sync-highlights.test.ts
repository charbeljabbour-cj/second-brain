import { describe, expect, mock, test } from "bun:test";
import type { IRunRepository, Run } from "@my-second-brain/app";
import { err, ok } from "@my-second-brain/shared";
import { resolveScheduledHighlightsSyncInput } from "../inngest/functions/sync-highlights.ts";

describe("scheduled Readwise highlights sync", () => {
	test("runs a full export when no successful watermark exists", async () => {
		const result = await resolveScheduledHighlightsSyncInput({
			runRepo: runRepoReturning([]),
		});

		expect(result).toEqual({ fullResync: true });
	});

	test("resumes from the latest completed run with boundary overlap", async () => {
		const result = await resolveScheduledHighlightsSyncInput({
			runRepo: runRepoReturning([completedRun]),
		});

		expect(result).toEqual({ updatedAfter: new Date("2026-07-20T11:55:00.000Z") });
	});

	test("fails retryably when the watermark repository is unavailable", async () => {
		const runRepo = {
			findAll: mock(async () => err({ code: "DATABASE_ERROR", message: "offline" })),
		} as unknown as IRunRepository;

		expect(resolveScheduledHighlightsSyncInput({ runRepo })).rejects.toThrow(
			"Failed to resolve Readwise highlights sync cursor: offline",
		);
	});
});

const completedRun: Run = {
	id: "run-1",
	workflowName: "sync-highlights",
	workflowVersion: "1.0.0",
	triggeredBy: "cron",
	documentId: null,
	status: "completed",
	errorMessage: null,
	errorStack: null,
	durationMs: 1000,
	stepsCompleted: 3,
	totalSteps: 3,
	input: null,
	output: null,
	createdAt: new Date("2026-07-20T11:59:00.000Z"),
	startedAt: new Date("2026-07-20T11:59:00.000Z"),
	completedAt: new Date("2026-07-20T12:00:00.000Z"),
};

function runRepoReturning(items: readonly Run[]): IRunRepository {
	return {
		findAll: mock(async () =>
			ok({ items, total: items.length, limit: 1, offset: 0, hasMore: false }),
		),
	} as unknown as IRunRepository;
}
