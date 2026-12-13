/**
 * Reminder & Digest Workflow
 *
 * Scheduled notifications for pending reviews, stale proposals,
 * and daily/weekly digests.
 */

import { isErr } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import type { WorkflowDeps } from "../../deps.ts";
import { inngest } from "../client.ts";
import { createEventMetadata } from "../events.ts";
import { inngestLogger as logger } from "../logger.ts";

// =============================================================================
// Constants
// =============================================================================

/** Daily digest cron: 9 AM UTC */
const DAILY_DIGEST_CRON = "0 9 * * *";

/** Weekly digest cron: Monday 9 AM UTC */
const WEEKLY_DIGEST_CRON = "0 9 * * 1";

/** Stale proposal threshold: 3 days */
const STALE_PROPOSAL_DAYS = 3;

/** Reminder cron: Every 12 hours */
const REMINDER_CRON = "0 */12 * * *";

function getDefaultUserId(): string {
	return process.env["DEFAULT_USER_ID"] ?? "default";
}

// =============================================================================
// Daily Digest Function
// =============================================================================

/**
 * Send daily digest notification
 *
 * Runs every day at 9 AM UTC.
 * Summarizes yesterday's activity and pending items.
 */
export const dailyDigest = inngest.createFunction(
	{
		id: "daily-digest",
		name: "Daily Digest",
		concurrency: { limit: 1 },
		retries: 2,
		triggers: { cron: DAILY_DIGEST_CRON },
	},
	async ({ step }) => {
		logger.info("Starting daily digest generation");

		// Step 1: Gather statistics
		const stats = await step.run("gather-stats", async () => {
			return gatherDailyStatsWithDeps(getWorkflowDeps());
		});

		// Step 2: Generate and send digest message
		await step.run("generate-and-send-digest", async () => {
			const message = formatDailyDigest(stats);
			const metadata = createEventMetadata("workflow");

			await inngest.send({
				name: "pkm/digest.requested",
				data: {
					userId: getDefaultUserId(),
					digestType: "daily",
					message,
					metadata,
				},
			});

			logger.info("Daily digest sent", { stats });

			return { message };
		});

		return {
			status: "completed",
			stats,
		};
	},
);

// =============================================================================
// Weekly Digest Function
// =============================================================================

/**
 * Send weekly digest notification
 *
 * Runs every Monday at 9 AM UTC.
 * Summarizes the week's activity and trends.
 */
export const weeklyDigest = inngest.createFunction(
	{
		id: "weekly-digest",
		name: "Weekly Digest",
		concurrency: { limit: 1 },
		retries: 2,
		triggers: { cron: WEEKLY_DIGEST_CRON },
	},
	async ({ step }) => {
		logger.info("Starting weekly digest generation");

		// Step 1: Gather weekly statistics
		const stats = await step.run("gather-weekly-stats", async () => {
			return gatherWeeklyStatsWithDeps(getWorkflowDeps());
		});

		// Step 2: Generate and send digest message
		await step.run("generate-and-send-weekly-digest", async () => {
			const message = formatWeeklyDigest(stats);
			const metadata = createEventMetadata("workflow");

			await inngest.send({
				name: "pkm/digest.requested",
				data: {
					userId: getDefaultUserId(),
					digestType: "weekly",
					message,
					metadata,
				},
			});

			logger.info("Weekly digest sent", { stats });

			return { message };
		});

		return {
			status: "completed",
			stats,
		};
	},
);

// =============================================================================
// Reminder Function
// =============================================================================

/**
 * Send reminder notifications
 *
 * Runs every 12 hours to remind users of pending items.
 */
export const reminderNotification = inngest.createFunction(
	{
		id: "reminder-notification",
		name: "Reminder Notification",
		concurrency: { limit: 1 },
		retries: 1,
		triggers: { cron: REMINDER_CRON },
	},
	async ({ step }) => {
		logger.info("Checking for pending reminders");

		// Step 1: Check for pending reviews
		const pendingReviews = await step.run("check-pending-reviews", async () => {
			const deps = getWorkflowDeps();
			const result = await deps.documentRepo.findByStatus("awaiting_approval", {
				limit: 100,
				offset: 0,
			});
			if (isErr(result)) {
				return { count: 0, documentIds: [] as string[] };
			}
			return {
				count: result.value.total,
				documentIds: result.value.items.map((d) => String(d.id)),
			};
		});

		// Step 2: Check for stale proposals
		const staleProposals = await step.run("check-stale-proposals", async () => {
			const deps = getWorkflowDeps();
			const staleThreshold = new Date(Date.now() - STALE_PROPOSAL_DAYS * 24 * 60 * 60 * 1000);
			const allProposalsResult = await deps.proposalRepo.findAll({ limit: 1000, offset: 0 });
			if (isErr(allProposalsResult)) {
				return { count: 0, proposalIds: [] as string[], threshold: staleThreshold.toISOString() };
			}
			const stale = allProposalsResult.value.items.filter((p) => p.createdAt <= staleThreshold);
			return {
				count: stale.length,
				proposalIds: stale.map((p) => String(p.id)),
				threshold: staleThreshold.toISOString(),
			};
		});

		// Step 3: Check for unindexed documents
		// NOTE: No direct tracking mechanism for indexing status; kept at 0
		const unindexedDocs = await step.run("check-unindexed-documents", async () => {
			return {
				count: 0,
				documentIds: [] as string[],
			};
		});

		// Step 4: Send reminders if needed
		const reminders: string[] = [];

		const defaultUserId = getDefaultUserId();

		if (pendingReviews.count > 0) {
			await step.run("send-pending-reviews-reminder", async () => {
				const metadata = createEventMetadata("workflow");

				await inngest.send({
					name: "pkm/reminder",
					data: {
						userId: defaultUserId,
						reminderType: "pending_reviews",
						itemCount: pendingReviews.count,
						metadata,
					},
				});

				reminders.push("pending_reviews");
			});
		}

		if (staleProposals.count > 0) {
			await step.run("send-stale-proposals-reminder", async () => {
				const metadata = createEventMetadata("workflow");

				await inngest.send({
					name: "pkm/reminder",
					data: {
						userId: defaultUserId,
						reminderType: "stale_proposals",
						itemCount: staleProposals.count,
						metadata,
					},
				});

				reminders.push("stale_proposals");
			});
		}

		if (unindexedDocs.count > 0) {
			await step.run("send-unindexed-reminder", async () => {
				const metadata = createEventMetadata("workflow");

				await inngest.send({
					name: "pkm/reminder",
					data: {
						userId: defaultUserId,
						reminderType: "unindexed_documents",
						itemCount: unindexedDocs.count,
						metadata,
					},
				});

				reminders.push("unindexed_documents");
			});
		}

		logger.info("Reminder check completed", {
			pendingReviews: pendingReviews.count,
			staleProposals: staleProposals.count,
			unindexedDocs: unindexedDocs.count,
			remindersSent: reminders,
		});

		return {
			status: "completed",
			pendingReviews: pendingReviews.count,
			staleProposals: staleProposals.count,
			unindexedDocs: unindexedDocs.count,
			remindersSent: reminders,
		};
	},
);

// =============================================================================
// Helper Functions
// =============================================================================

interface DailyStats {
	documentsIngested: number;
	documentsReviewed: number;
	highlightsCreated: number;
	pendingReviews: number;
	staleProposals: number;
	questionsAsked: number;
}

interface WeeklyStats {
	documentsIngested: number;
	documentsReviewed: number;
	highlightsCreated: number;
	conceptsDiscovered: number;
	questionsAsked: number;
	topConcepts: string[];
	topSources: string[];
}

/**
 * Format daily digest message
 */
function formatDailyDigest(stats: DailyStats): string {
	const lines = [
		"📊 <b>Daily Digest</b>",
		"",
		`📥 Documents ingested: ${stats.documentsIngested}`,
		`✅ Documents reviewed: ${stats.documentsReviewed}`,
		`💡 Highlights created: ${stats.highlightsCreated}`,
		`❓ Questions asked: ${stats.questionsAsked}`,
		"",
	];

	if (stats.pendingReviews > 0 || stats.staleProposals > 0) {
		lines.push("<b>Action Items:</b>");
		if (stats.pendingReviews > 0) {
			lines.push(`⏳ ${stats.pendingReviews} documents awaiting review`);
		}
		if (stats.staleProposals > 0) {
			lines.push(`⚠️ ${stats.staleProposals} stale proposals`);
		}
		lines.push("");
	}

	lines.push("Use /next to start reviewing!");

	return lines.join("\n");
}

/**
 * Format weekly digest message
 */
function formatWeeklyDigest(stats: WeeklyStats): string {
	const lines = [
		"📈 <b>Weekly Digest</b>",
		"",
		`📥 Documents ingested: ${stats.documentsIngested}`,
		`✅ Documents reviewed: ${stats.documentsReviewed}`,
		`💡 Highlights created: ${stats.highlightsCreated}`,
		`🔗 Concepts discovered: ${stats.conceptsDiscovered}`,
		`❓ Questions asked: ${stats.questionsAsked}`,
	];

	if (stats.topConcepts.length > 0) {
		lines.push("");
		lines.push("<b>Top Concepts:</b>");
		stats.topConcepts.slice(0, 5).forEach((concept, i) => {
			lines.push(`${i + 1}. ${concept}`);
		});
	}

	if (stats.topSources.length > 0) {
		lines.push("");
		lines.push("<b>Top Sources:</b>");
		stats.topSources.slice(0, 5).forEach((source, i) => {
			lines.push(`${i + 1}. ${source}`);
		});
	}

	lines.push("");
	lines.push("Keep building your second brain! 🧠");

	return lines.join("\n");
}

// =============================================================================
// Execute with Dependencies (for testing)
// =============================================================================

/**
 * Gather daily stats with injected dependencies
 *
 * Returns current system state rather than time-windowed deltas, since the
 * document repository does not expose time-filtered queries.
 */
export async function gatherDailyStatsWithDeps(deps: WorkflowDeps): Promise<DailyStats> {
	const countsResult = await deps.documentRepo.countByStatus();
	const counts = isErr(countsResult) ? null : countsResult.value;

	const staleThreshold = new Date(Date.now() - STALE_PROPOSAL_DAYS * 24 * 60 * 60 * 1000);
	const allProposalsResult = await deps.proposalRepo.findAll({ limit: 1000, offset: 0 });
	const staleCount = isErr(allProposalsResult)
		? 0
		: allProposalsResult.value.items.filter((p) => p.createdAt <= staleThreshold).length;

	const totalDocuments = counts
		? Object.values(counts).reduce((sum: number, c: number) => sum + c, 0)
		: 0;

	return {
		documentsIngested: totalDocuments,
		documentsReviewed: counts?.["committed"] ?? 0,
		highlightsCreated: counts?.["committed"] ?? 0, // approximate: one commit = one set of highlights
		pendingReviews: counts?.["awaiting_approval"] ?? 0,
		staleProposals: staleCount,
		questionsAsked: 0, // No query event tracking available
	};
}

/**
 * Gather weekly stats with injected dependencies
 *
 * Returns current system state. Top concepts and sources require Neo4j queries
 * that are not yet available through WorkflowDeps.
 */
export async function gatherWeeklyStatsWithDeps(deps: WorkflowDeps): Promise<WeeklyStats> {
	const countsResult = await deps.documentRepo.countByStatus();
	const counts = isErr(countsResult) ? null : countsResult.value;

	const totalDocuments = counts
		? Object.values(counts).reduce((sum: number, c: number) => sum + c, 0)
		: 0;

	return {
		documentsIngested: totalDocuments,
		documentsReviewed: counts?.["committed"] ?? 0,
		highlightsCreated: counts?.["committed"] ?? 0,
		conceptsDiscovered: 0, // Requires Neo4j graph query (not yet wired)
		questionsAsked: 0, // No query event tracking available
		topConcepts: [], // Requires Neo4j graph query (not yet wired)
		topSources: [], // Requires site-name aggregation (not yet wired)
	};
}
