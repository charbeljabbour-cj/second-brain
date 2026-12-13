/**
 * Publishing auto-post workflow.
 *
 * Scans due publishing jobs and executes them through the app-layer publishing
 * use case, which owns validation, idempotency, retry, and calendar sync.
 */

import { createRequire } from "node:module";
import {
	type ExecuteDuePublishingJobsInput,
	type ExecuteDuePublishingJobsResult,
	executeDuePublishingJobs,
} from "@my-second-brain/app";
import { isErr } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import { type WorkflowDeps, createPublishingPlatformDeps } from "../../deps.ts";
import type { InngestClient } from "../client.ts";
import { inngestLogger as logger } from "../logger.ts";

const require = createRequire(import.meta.url);
const PUBLISHING_SCAN_CRON = "* * * * *";

function getInngest(): InngestClient {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

export async function executeDuePublishingJobsWithDeps(
	input: ExecuteDuePublishingJobsInput,
	deps: WorkflowDeps,
): Promise<ExecuteDuePublishingJobsResult> {
	const result = await executeDuePublishingJobs(input, createPublishingPlatformDeps(deps));
	if (isErr(result)) throw new Error(result.error.message);
	return result.value;
}

function createPublishingAutoPostScheduled() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "publishing-auto-post-scheduled",
				name: "Publishing Auto-Post (Scheduled)",
				concurrency: { limit: 1 },
				retries: 0,
				triggers: { cron: PUBLISHING_SCAN_CRON },
			},
			async ({ step }) => {
				logger.info("Starting scheduled publishing auto-post scan");
				const result = await step.run("execute-due-publishing-jobs", async () =>
					executeDuePublishingJobsWithDeps({ limit: 10 }, getWorkflowDeps()),
				);
				logger.info("Scheduled publishing auto-post scan completed", result);
				return { status: "completed", ...result };
			},
		);
	} catch {
		return undefined;
	}
}

function createPublishingAutoPostManual() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "publishing-auto-post-manual",
				name: "Publishing Auto-Post (Manual)",
				concurrency: { limit: 1 },
				retries: 0,
				triggers: { event: "pkm/publishing.scan_requested" },
			},
			async ({ event, step }) => {
				const { limit, now } = event.data;
				logger.info("Starting manual publishing auto-post scan", { limit, now });
				const result = await step.run("execute-due-publishing-jobs", async () =>
					executeDuePublishingJobsWithDeps(
						{
							...(typeof limit === "number" && { limit }),
							...(typeof now === "string" && { now }),
						},
						getWorkflowDeps(),
					),
				);
				logger.info("Manual publishing auto-post scan completed", result);
				return { status: "completed", ...result };
			},
		);
	} catch {
		return undefined;
	}
}

export const publishingAutoPostScheduled = createPublishingAutoPostScheduled();
export const publishingAutoPostManual = createPublishingAutoPostManual();
