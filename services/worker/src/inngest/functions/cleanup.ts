/**
 * Cleanup Functions
 *
 * Inngest functions for cleaning up old data.
 */

import { inngest } from "../client.ts";

// =============================================================================
// Cache Cleanup
// =============================================================================

/**
 * Clean up old embedding cache entries
 *
 * Runs on a schedule to remove cache entries that haven't been used recently.
 */
export const cacheCleanupHandler = inngest.createFunction(
	{
		id: "cache-cleanup",
		name: "Embedding Cache Cleanup",
		retries: 2,
		triggers: { cron: "0 3 * * *" }, // Daily at 3 AM
	},
	async ({ step }) => {
		// Step 1: Calculate cutoff date (30 days ago)
		const cutoffDate = await step.run("calculate-cutoff", async () => {
			const thirtyDaysAgo = new Date();
			thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
			return thirtyDaysAgo.toISOString();
		});

		// Step 2: Delete old cache entries
		const deletedCount = await step.run("delete-old-entries", async () => {
			// This would use the actual deps
			// return deps.embeddingsCache.deleteOlderThan(new Date(cutoffDate));
			return 0;
		});

		return {
			status: "completed",
			cutoffDate,
			deletedCount,
		};
	},
);

// =============================================================================
// Job Cleanup
// =============================================================================

/**
 * Clean up old completed indexing jobs
 *
 * Runs on a schedule to remove job records that are no longer needed.
 */
export const jobCleanupHandler = inngest.createFunction(
	{
		id: "job-cleanup",
		name: "Indexing Job Cleanup",
		retries: 2,
		triggers: { cron: "0 4 * * 0" }, // Weekly on Sunday at 4 AM
	},
	async ({ step }) => {
		// Step 1: Calculate cutoff date (7 days ago)
		const cutoffDate = await step.run("calculate-cutoff", async () => {
			const sevenDaysAgo = new Date();
			sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
			return sevenDaysAgo.toISOString();
		});

		// Step 2: Delete old completed jobs
		const deletedCount = await step.run("delete-old-jobs", async () => {
			// This would use the actual deps
			// return deps.indexingJobRepo.deleteCompletedOlderThan(new Date(cutoffDate));
			return 0;
		});

		return {
			status: "completed",
			cutoffDate,
			deletedCount,
		};
	},
);

// =============================================================================
// Retry Failed Jobs
// =============================================================================

/**
 * Retry failed indexing jobs
 *
 * Periodically checks for failed jobs that can be retried.
 */
export const retryFailedJobsHandler = inngest.createFunction(
	{
		id: "retry-failed-jobs",
		name: "Retry Failed Indexing Jobs",
		retries: 1,
		triggers: { cron: "*/30 * * * *" }, // Every 30 minutes
	},
	async ({ step }) => {
		// Step 1: Get retryable jobs
		const retryableJobs = await step.run("get-retryable-jobs", async () => {
			// This would use the actual deps
			// const result = await deps.indexingJobRepo.getRetryableJobs();
			// return result.ok ? result.value : [];
			return [] as { id: string; documentId: string; scope: string }[];
		});

		if (retryableJobs.length === 0) {
			return {
				status: "skipped",
				reason: "No retryable jobs found",
			};
		}

		// Step 2: Reset jobs to pending
		const resetCount = await step.run("reset-jobs", async () => {
			let count = 0;
			for (const _job of retryableJobs) {
				// This would use the actual deps
				// await deps.indexingJobRepo.incrementRetry(_job.id);
				count++;
			}
			return count;
		});

		// Step 3: Send index requests
		await step.run("send-index-requests", async () => {
			const events = retryableJobs.map((job) => ({
				name: "pkm/index.requested" as const,
				data: {
					documentId: job.documentId,
					scope: job.scope as "raw" | "curated",
					force: true,
					metadata: {
						correlationId: `retry_${Date.now().toString(36)}`,
						source: "worker",
						timestamp: new Date().toISOString(),
					},
				},
			}));

			await inngest.send(events);

			return {
				sentCount: events.length,
			};
		});

		return {
			status: "completed",
			retriedCount: resetCount,
		};
	},
);
