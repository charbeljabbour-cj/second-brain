/**
 * Publishing metrics import workflow.
 *
 * Scans posted publishing jobs and imports platform metrics into Performance
 * Feedback through the app-layer use case, preserving retry metadata on jobs.
 */

import { createRequire } from "node:module";
import {
	type ImportPublishingMetricsInput,
	type ImportPublishingMetricsResult,
	importPublishingMetrics,
} from "@my-second-brain/app";
import { isErr } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import { type WorkflowDeps, createPublishingPlatformDeps } from "../../deps.ts";
import type { InngestClient } from "../client.ts";
import { inngestLogger as logger } from "../logger.ts";

const require = createRequire(import.meta.url);
const PUBLISHING_METRICS_SCAN_CRON = "*/30 * * * *";

function getInngest(): InngestClient {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

export async function importPublishingMetricsWithDeps(
	input: ImportPublishingMetricsInput,
	deps: WorkflowDeps,
): Promise<ImportPublishingMetricsResult> {
	const result = await importPublishingMetrics(input, createPublishingPlatformDeps(deps));
	if (isErr(result)) throw new Error(result.error.message);
	return result.value;
}

function createPublishingMetricsScheduled() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "publishing-metrics-import-scheduled",
				name: "Publishing Metrics Import (Scheduled)",
				concurrency: { limit: 1 },
				retries: 0,
				triggers: { cron: PUBLISHING_METRICS_SCAN_CRON },
			},
			async ({ step }) => {
				logger.info("Starting scheduled publishing metrics import scan");
				const result = await step.run("import-publishing-metrics", async () =>
					importPublishingMetricsWithDeps({ limit: 25 }, getWorkflowDeps()),
				);
				logger.info("Scheduled publishing metrics import scan completed", result);
				return { status: "completed", ...result };
			},
		);
	} catch {
		return undefined;
	}
}

function createPublishingMetricsManual() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "publishing-metrics-import-manual",
				name: "Publishing Metrics Import (Manual)",
				concurrency: { limit: 1 },
				retries: 0,
				triggers: { event: "pkm/publishing.metrics_requested" },
			},
			async ({ event, step }) => {
				const { limit, now, force, publishingJobId, publishSnapshotId } = event.data;
				logger.info("Starting manual publishing metrics import scan", {
					limit,
					now,
					force,
					publishingJobId,
					publishSnapshotId,
				});
				const result = await step.run("import-publishing-metrics", async () =>
					importPublishingMetricsWithDeps(
						{
							...(typeof limit === "number" && { limit }),
							...(typeof now === "string" && { now }),
							...(typeof force === "boolean" && { force }),
							...(typeof publishingJobId === "string" && { publishingJobId }),
							...(typeof publishSnapshotId === "string" && { publishSnapshotId }),
						},
						getWorkflowDeps(),
					),
				);
				logger.info("Manual publishing metrics import scan completed", result);
				return { status: "completed", ...result };
			},
		);
	} catch {
		return undefined;
	}
}

export const publishingMetricsScheduled = createPublishingMetricsScheduled();
export const publishingMetricsManual = createPublishingMetricsManual();
