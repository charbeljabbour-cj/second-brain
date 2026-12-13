import {
	type ExecuteResearchRadarRunResult,
	executeResearchRadarRun,
	queueDueResearchRadarRuns,
} from "@my-second-brain/app";
import { isErr } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import type { WorkflowDeps } from "../../deps.ts";
import { inngest } from "../client.ts";
import { inngestLogger as logger } from "../logger.ts";

const RESEARCH_RADAR_SCAN_CRON = "*/5 * * * *";

export async function executeResearchRadarRunWithDeps(
	runId: string,
	deps: WorkflowDeps,
): Promise<ExecuteResearchRadarRunResult> {
	const result = await executeResearchRadarRun(
		{ runId },
		{
			automationRepo: deps.researchRadarAutomationRepo,
			creatorRepo: deps.creatorRepo,
			synthesisRepo: deps.synthesisRepo,
			researchClient: deps.radarResearchClient,
		},
	);
	if (isErr(result)) throw new Error(result.error.message);
	return result.value;
}

export async function executeResearchRadarScheduleScanWithDeps(
	now: Date,
	deps: WorkflowDeps,
): Promise<{
	readonly status: "completed";
	readonly executed: number;
	readonly results: readonly ExecuteResearchRadarRunResult[];
}> {
	const queued = await queueDueResearchRadarRuns(
		{ now, limit: 20 },
		{ automationRepo: deps.researchRadarAutomationRepo },
	);
	if (isErr(queued)) throw new Error(queued.error.message);
	const recoverable = await deps.researchRadarAutomationRepo.findRecoverableResearchRadarRuns(
		new Date(now.getTime() - 30 * 60 * 1000),
		100,
	);
	if (isErr(recoverable)) throw new Error(recoverable.error.message);
	const runIds = [
		...new Set([
			...queued.value.runs.map((run) => run.id),
			...recoverable.value.map((run) => run.id),
		]),
	];
	const results: ExecuteResearchRadarRunResult[] = [];
	for (const runId of runIds) {
		results.push(await executeResearchRadarRunWithDeps(runId, deps));
	}
	return { status: "completed", executed: results.length, results };
}

export const researchRadarRunRequested = inngest.createFunction(
	{
		id: "research-radar-run-requested",
		name: "Research Radar Run (On Demand)",
		concurrency: { limit: 1 },
		retries: 2,
		triggers: { event: "pkm/research_radar.run_requested" },
	},
	async ({ event, step }) => {
		const runId = String(event.data["runId"]);
		const metadata = event.data["metadata"] as { readonly correlationId?: string } | undefined;
		logger.info("Starting on-demand Research Radar run", {
			runId,
			correlationId: metadata?.correlationId,
		});
		return step.run("execute-research-radar-run", async () =>
			executeResearchRadarRunWithDeps(runId, getWorkflowDeps()),
		);
	},
);

export const researchRadarScheduled = inngest.createFunction(
	{
		id: "research-radar-scheduled",
		name: "Research Radar Schedule Scanner",
		concurrency: { limit: 1 },
		retries: 2,
		triggers: { cron: RESEARCH_RADAR_SCAN_CRON },
	},
	async ({ step }) => {
		const deps = getWorkflowDeps();
		const result = await step.run("execute-research-radar-schedule-scan", async () =>
			executeResearchRadarScheduleScanWithDeps(new Date(), deps),
		);
		logger.info("Scheduled Research Radar scan completed", {
			executed: result.executed,
		});
		return result;
	},
);
