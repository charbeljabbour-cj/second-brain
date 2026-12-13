/**
 * Autopublish Pipeline Workflow
 *
 * Automatically commits approved highlights and archives documents
 * when all candidates have been reviewed.
 */

import { commitHighlights } from "@my-second-brain/app";
import { isErr } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import { type WorkflowDeps, createDistillDeps } from "../../deps.ts";
import { inngest } from "../client.ts";
import { createEventMetadata } from "../events.ts";
import { inngestLogger as logger } from "../logger.ts";

// =============================================================================
// Constants
// =============================================================================

/** Maximum concurrent commit operations */
const MAX_CONCURRENT_COMMITS = 2;

/** Delay before auto-commit after last approval (allows time to review) */
const AUTO_COMMIT_DELAY_MS = 5 * 60 * 1000; // 5 minutes

// =============================================================================
// Autopublish on Approval
// =============================================================================

/**
 * Check and trigger autopublish when candidate is approved
 *
 * Triggered by candidate approval events.
 * Checks if all candidates are reviewed and triggers commit.
 */
export const autopublishOnApproval = inngest.createFunction(
	{
		id: "autopublish-on-approval",
		name: "Autopublish on Approval",
		concurrency: { limit: MAX_CONCURRENT_COMMITS },
		retries: 2,
		triggers: { event: "pkm/candidate.approved" },
	},
	async ({ event, step }) => {
		const { documentId, proposalId, candidateIndex, metadata } = event.data;

		logger.info("Checking autopublish eligibility", {
			documentId,
			proposalId,
			candidateIndex,
			correlationId: metadata.correlationId,
		});

		// Step 1: Check if all candidates have been reviewed
		const reviewStatus = await step.run("check-review-status", async () => {
			return checkReviewStatusWithDeps(proposalId, documentId, getWorkflowDeps());
		});

		if (!reviewStatus.allReviewed) {
			logger.info("Not all candidates reviewed, skipping autopublish", {
				documentId,
				pending: reviewStatus.pending,
			});

			return {
				status: "waiting",
				reason: "pending_reviews",
				pending: reviewStatus.pending,
			};
		}

		if (!reviewStatus.hasApprovals) {
			logger.info("No approved candidates, skipping autopublish", {
				documentId,
			});

			return {
				status: "skipped",
				reason: "no_approvals",
			};
		}

		// Step 2: Wait a short delay to allow for last-minute changes
		await step.sleep("auto-commit-delay", `${AUTO_COMMIT_DELAY_MS}ms`);

		// Step 3: Trigger commit
		await step.run("trigger-commit", async () => {
			const commitMetadata = createEventMetadata("workflow", metadata.correlationId);

			await inngest.send({
				name: "pkm/commit.requested",
				data: {
					documentId,
					autoArchive: true,
					metadata: commitMetadata,
				},
			});
		});

		logger.info("Autopublish triggered", {
			documentId,
			approved: reviewStatus.approved,
			rejected: reviewStatus.rejected,
		});

		return {
			status: "triggered",
			documentId,
			approved: reviewStatus.approved,
			rejected: reviewStatus.rejected,
		};
	},
);

// =============================================================================
// Commit Workflow
// =============================================================================

/**
 * Commit approved highlights to Readwise
 *
 * Triggered by commit request event.
 * Creates highlights in Readwise and optionally archives the Reader document.
 */
export const commitPipeline = inngest.createFunction(
	{
		id: "commit-pipeline",
		name: "Commit Pipeline",
		concurrency: { limit: MAX_CONCURRENT_COMMITS },
		retries: 3,
		triggers: { event: "pkm/commit.requested" },
	},
	async ({ event, step }) => {
		const { documentId, autoArchive, metadata } = event.data;

		logger.info("Starting commit pipeline", {
			documentId,
			autoArchive,
			correlationId: metadata.correlationId,
		});

		// Step 1: Commit highlights to Readwise
		const commitResult = await step.run("commit-highlights", async () => {
			return executeCommitWithDeps(documentId, getWorkflowDeps());
		});

		if (commitResult.error) {
			logger.error("Commit failed", {
				documentId,
				error: commitResult.error,
			});

			return {
				status: "failed",
				error: commitResult.error,
			};
		}

		// Step 2: Tag the Reader document as "pkm-synced" (best-effort)
		await step.run("tag-reader-document-synced", async () => {
			const deps = getWorkflowDeps();

			const docResult = await deps.documentRepo.findById(documentId);
			if (isErr(docResult) || docResult.value === null) {
				return { skipped: true };
			}

			// Only apply to Reader-sourced documents
			if (docResult.value.source !== "reader") {
				return { skipped: true, reason: "not a reader document" };
			}

			// Send full tag list with "pkm-synced" added (deduplicates via Set)
			const currentTags = Object.keys(docResult.value.tags);
			const newTags = [...new Set([...currentTags, "pkm-synced"])];

			const result = await deps.readerClient.updateDocument(documentId, { tags: newTags });
			if (isErr(result)) {
				logger.warn("Failed to tag Reader document as pkm-synced", {
					documentId,
					error: result.error.message,
				});
				return { ok: false };
			}

			return { ok: true };
		});

		// Step 3: Archive the Reader document (if requested)
		if (autoArchive && commitResult.highlightsCreated > 0) {
			await step.run("archive-document", async () => {
				const result = await getWorkflowDeps().readerClient.archiveDocument(documentId);
				if (isErr(result)) {
					// Archive failure is non-fatal — the commit already succeeded
					logger.warn("Failed to archive document in Reader", {
						documentId,
						error: result.error.message,
					});
					return { archived: false };
				}
				logger.info("Document archived in Reader", { documentId });
				return { archived: true };
			});
		}

		// Step 4: Trigger indexing for the committed highlights
		await step.run("trigger-indexing", async () => {
			const indexMetadata = createEventMetadata("workflow", metadata.correlationId);

			await inngest.send({
				name: "pkm/index.requested",
				data: {
					documentId,
					scope: "curated",
					force: true, // Re-index with new highlights
					metadata: indexMetadata,
				},
			});
		});

		// Step 5: Emit completion event
		await step.run("emit-completion-event", async () => {
			const publishMetadata = createEventMetadata("workflow", metadata.correlationId);

			await inngest.send({
				name: "pkm/highlights.published",
				data: {
					documentId,
					highlightIds: commitResult.highlightIds,
					count: commitResult.highlightsCreated,
					metadata: publishMetadata,
				},
			});
		});

		logger.info("Commit pipeline completed", {
			documentId,
			highlightsCreated: commitResult.highlightsCreated,
		});

		return {
			status: "completed",
			documentId,
			highlightsCreated: commitResult.highlightsCreated,
			highlightIds: commitResult.highlightIds,
			archived: autoArchive,
		};
	},
);

// =============================================================================
// Stale Proposal Cleanup
// =============================================================================

/**
 * Clean up stale proposals
 *
 * Runs periodically to expire old proposals that haven't been reviewed.
 */
export const staleProposalCleanup = inngest.createFunction(
	{
		id: "stale-proposal-cleanup",
		name: "Stale Proposal Cleanup",
		concurrency: { limit: 1 },
		retries: 1,
		triggers: { cron: "0 0 * * *" }, // Daily at midnight
	},
	async ({ step }) => {
		logger.info("Starting stale proposal cleanup");

		// Step 1: Find expired proposals and collect their document IDs before deleting
		const expiredProposals = await step.run("find-expired-proposals", async () => {
			const deps = getWorkflowDeps();
			const now = new Date();
			const allProposalsResult = await deps.proposalRepo.findAll({ limit: 1000, offset: 0 });
			if (isErr(allProposalsResult)) {
				return { count: 0, proposalIds: [] as string[], documentIds: [] as string[] };
			}
			const expired = allProposalsResult.value.items.filter(
				(p) => p.expiresAt !== undefined && p.expiresAt <= now,
			);
			return {
				count: expired.length,
				proposalIds: expired.map((p) => String(p.id)),
				documentIds: expired.map((p) => String(p.documentId)),
			};
		});

		if (expiredProposals.count === 0) {
			logger.info("No expired proposals to clean up");
			return { status: "skipped", reason: "no_expired_proposals" };
		}

		// Step 2: Delete expired proposals from the database
		await step.run("expire-proposals", async () => {
			const result = await getWorkflowDeps().proposalRepo.deleteExpired();
			if (isErr(result)) {
				throw new Error(`Failed to delete expired proposals: ${result.error.message}`);
			}
			logger.info("Proposals deleted", { count: result.value });
			return { expired: result.value };
		});

		// Step 3: Reset associated document statuses back to queued for re-processing
		await step.run("reset-document-status", async () => {
			const deps = getWorkflowDeps();
			let reset = 0;
			for (const docId of expiredProposals.documentIds) {
				const result = await deps.documentRepo.updateStatus(docId, "queued");
				if (!isErr(result)) {
					reset++;
				}
			}
			return { reset };
		});

		logger.info("Stale proposal cleanup completed", {
			expired: expiredProposals.count,
		});

		return {
			status: "completed",
			expired: expiredProposals.count,
		};
	},
);

// =============================================================================
// Execute with Dependencies (for testing)
// =============================================================================

/**
 * Execute commit with injected dependencies
 */
export async function executeCommitWithDeps(
	documentId: string,
	deps: WorkflowDeps,
): Promise<{
	highlightsCreated: number;
	highlightIds: readonly string[];
	error: string | null;
}> {
	const distillDeps = createDistillDeps(deps);

	const result = await commitHighlights(documentId, distillDeps);

	if (isErr(result)) {
		return {
			highlightsCreated: 0,
			highlightIds: [],
			error: result.error.message,
		};
	}

	return {
		highlightsCreated: result.value.highlightsCreated,
		highlightIds: result.value.highlightIds,
		error: null,
	};
}

/**
 * Check review status with injected dependencies
 */
export async function checkReviewStatusWithDeps(
	proposalId: string,
	documentId: string,
	deps: WorkflowDeps,
): Promise<{
	totalCandidates: number;
	approved: number;
	rejected: number;
	pending: number;
	allReviewed: boolean;
	hasApprovals: boolean;
}> {
	const fallback = {
		totalCandidates: 0,
		approved: 0,
		rejected: 0,
		pending: 0,
		allReviewed: false,
		hasApprovals: false,
	};

	// Get total candidate count from the proposal (excluding summary candidate)
	const proposalResult = await deps.proposalRepo.findById(proposalId);
	if (isErr(proposalResult) || proposalResult.value === null) {
		return fallback;
	}
	const totalCandidates = proposalResult.value.candidates.filter((c) => !c.isSummary).length;
	if (totalCandidates === 0) {
		return fallback;
	}

	// Get per-status approval counts for this document
	const countsResult = await deps.approvalRepo.countByStatus(documentId);
	if (isErr(countsResult)) {
		return { ...fallback, totalCandidates };
	}
	const counts = countsResult.value;

	const approved = counts["approved"] ?? 0;
	const edited = counts["edited"] ?? 0;
	const rejected = counts["rejected"] ?? 0;
	const pending = counts["pending"] ?? 0;

	// A document is fully reviewed when actioned candidates cover all non-summary candidates.
	// This handles both pre-created "pending" approval records and on-demand creation.
	const actioned = approved + edited + rejected;
	const allReviewed = actioned >= totalCandidates && totalCandidates > 0;
	const hasApprovals = approved + edited > 0;

	return {
		totalCandidates,
		approved: approved + edited, // edited counts as approved for commit purposes
		rejected,
		pending,
		allReviewed,
		hasApprovals,
	};
}
