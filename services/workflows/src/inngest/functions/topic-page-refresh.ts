/**
 * High-Value Topic Page Refresh Workflow
 *
 * Keeps stale, strategically important Topic Pages current through the shared
 * synthesis refresh use case.
 */

import { createRequire } from "node:module";
import {
	type RefreshHighValueTopicPagesInput,
	type RefreshHighValueTopicPagesResult,
	type TopicPageGenerationResult,
	generateTopicPage,
	refreshHighValueTopicPages,
} from "@my-second-brain/app";
import { isErr } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import { type WorkflowDeps, createTopicPageGenerationDeps } from "../../deps.ts";
import type { InngestClient } from "../client.ts";
import { createEventMetadata } from "../events.ts";
import { inngestLogger as logger } from "../logger.ts";

const require = createRequire(import.meta.url);

const TOPIC_PAGE_REFRESH_CRON = "30 */6 * * *";

function getInngest(): InngestClient {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

export async function executeTopicPageRefreshWithDeps(
	input: RefreshHighValueTopicPagesInput,
	deps: WorkflowDeps,
): Promise<RefreshHighValueTopicPagesResult> {
	const result = await refreshHighValueTopicPages(input, createTopicPageGenerationDeps(deps));
	if (isErr(result)) {
		throw new Error(result.error.message);
	}
	return result.value;
}

export async function executeTopicPageGenerateWithDeps(
	input: {
		readonly topicId: string;
		readonly refreshReason: string;
	},
	deps: WorkflowDeps,
): Promise<TopicPageGenerationResult> {
	const result = await generateTopicPage(
		{
			topicId: input.topicId,
			generationTrigger: "workflow_refresh",
			refreshReason: input.refreshReason,
		},
		createTopicPageGenerationDeps(deps),
	);
	if (isErr(result)) {
		throw new Error(result.error.message);
	}
	return result.value;
}

function createTopicPageRefreshScheduled() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "topic-page-refresh-scheduled",
				name: "High-Value Topic Page Refresh (Scheduled)",
				concurrency: { limit: 1 },
				retries: 2,
				triggers: { cron: TOPIC_PAGE_REFRESH_CRON },
			},
			async ({ step }) => {
				logger.info("Starting scheduled High-Value Topic Page refresh");

				const result = await step.run("refresh-high-value-topic-pages", async () =>
					executeTopicPageRefreshWithDeps({ maxTopics: 5 }, getWorkflowDeps()),
				);

				logger.info("Scheduled High-Value Topic Page refresh completed", result);
				return {
					status: "completed",
					...result,
				};
			},
		);
	} catch {
		return undefined;
	}
}

function createTopicPageRefreshManual() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "topic-page-refresh-manual",
				name: "High-Value Topic Page Refresh (Manual)",
				concurrency: { limit: 1 },
				retries: 2,
				triggers: { event: "pkm/topic_pages.refresh_requested" },
			},
			async ({ event, step }) => {
				const { maxTopics, maxEstimatedTokens, minRefreshIntervalHours, metadata } = event.data;
				logger.info("Starting manual High-Value Topic Page refresh", {
					maxTopics,
					maxEstimatedTokens,
					minRefreshIntervalHours,
					correlationId: metadata.correlationId,
				});

				const result = await step.run("refresh-high-value-topic-pages", async () =>
					executeTopicPageRefreshWithDeps(
						{
							...(maxTopics !== undefined ? { maxTopics } : {}),
							...(maxEstimatedTokens !== undefined ? { maxEstimatedTokens } : {}),
							...(minRefreshIntervalHours !== undefined ? { minRefreshIntervalHours } : {}),
						},
						getWorkflowDeps(),
					),
				);

				await step.run("emit-completion-event", async () => {
					await inngest.send({
						name: "pkm/topic_pages.refresh_completed",
						data: {
							scanned: result.scanned,
							stale: result.stale,
							refreshed: result.refreshed,
							skippedFresh: result.skippedFresh,
							skippedBudget: result.skippedBudget,
							skippedEmpty: result.skippedEmpty,
							failed: result.failed,
							pending: result.pending,
							hasMore: result.hasMore,
							estimatedTokens: result.estimatedTokens,
							refreshedTopicIds: result.refreshedTopicIds,
							metadata: createEventMetadata("workflow", metadata.correlationId),
						},
					});
				});

				logger.info("Manual High-Value Topic Page refresh completed", {
					...result,
					correlationId: metadata.correlationId,
				});

				return {
					status: "completed",
					correlationId: metadata.correlationId,
					...result,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const topicPageRefreshScheduled = createTopicPageRefreshScheduled();
export const topicPageRefreshManual = createTopicPageRefreshManual();

function createTopicPageGenerateRequested() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "topic-page-generate-requested",
				name: "Topic Page Generate Requested",
				concurrency: { limit: 2 },
				retries: 2,
				triggers: { event: "pkm/topic_page.generate_requested" },
			},
			async ({ event, step }) => {
				const { topicId, refreshReason, sourceDocumentId, metadata } = event.data;
				logger.info("Starting Topic Page continuation generation", {
					topicId,
					sourceDocumentId,
					correlationId: metadata.correlationId,
				});

				const result = await step.run("generate-topic-page", async () =>
					executeTopicPageGenerateWithDeps({ topicId, refreshReason }, getWorkflowDeps()),
				);

				logger.info("Topic Page continuation generation completed", {
					topicId,
					status: result.status,
					correlationId: metadata.correlationId,
				});

				return {
					status: "completed",
					topicId,
					sourceDocumentId,
					pageStatus: result.status,
					correlationId: metadata.correlationId,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const topicPageGenerateRequested = createTopicPageGenerateRequested();
