/**
 * Inngest Functions Index
 *
 * Exports all Inngest functions for registration with the Hono server.
 */

// Sync functions
export { syncReaderManual, executeSyncWithDeps } from "./sync-reader.ts";
export {
	syncHighlightsManual,
	syncHighlightsScheduled,
	executeHighlightsSyncWithDeps,
	type HighlightsSyncResult,
} from "./sync-highlights.ts";

// Webhook-triggered functions
export { processTaggedReaderDocument } from "./process-tagged-document.ts";

// Proposal functions
export {
	bridgeAudioCompletionToKnowledgeAssembly,
	bridgeDocumentCompletionToKnowledgeAssembly,
	bridgeEmbeddedImagesCompletionToKnowledgeAssembly,
	bridgeImageCompletionToKnowledgeAssembly,
	bridgeVideoCompletionToKnowledgeAssembly,
	directDocumentPipeline,
	executeKnowledgeAssemblyWithDeps,
	executeDirectPipelineWithDeps,
	finalizeReaderTagAfterCuratedIndex,
	knowledgeAssemblyPipeline,
	resolveIndexCompletedGaps,
	resolveOpenGapsForDocument,
} from "./direct-pipeline.ts";
export {
	proposalPrecompute,
	proposalBatchProcessor,
	executeProposalGenerationWithDeps,
} from "./proposal-precompute.ts";
export {
	documentProcessingReconciler,
	executeDocumentProcessingReconciliationWithDeps,
} from "./document-processing-reconciler.ts";

// Reminder and digest functions
export {
	dailyDigest,
	weeklyDigest,
	reminderNotification,
	gatherDailyStatsWithDeps,
	gatherWeeklyStatsWithDeps,
} from "./reminder-digest.ts";

// Autopublish functions
export {
	autopublishOnApproval,
	commitPipeline,
	staleProposalCleanup,
	executeCommitWithDeps,
	checkReviewStatusWithDeps,
} from "./autopublish.ts";

// Graph canonicalization functions
export {
	graphCanonicalizationHandler,
	humanReviewFollowup,
	performAIArbitration,
} from "./graph-canonicalization.ts";

// Gap Queue automation functions
export {
	gapQueueAutomationManual,
	gapQueueAutomationScheduled,
	executeGapQueueAutomationWithDeps,
} from "./gap-queue-runner.ts";

// Topic Page refresh functions
export {
	topicPageGenerateRequested,
	topicPageRefreshManual,
	topicPageRefreshScheduled,
	executeTopicPageGenerateWithDeps,
	executeTopicPageRefreshWithDeps,
} from "./topic-page-refresh.ts";

// Publishing auto-post functions
export {
	publishingAutoPostManual,
	publishingAutoPostScheduled,
	executeDuePublishingJobsWithDeps,
} from "./publishing-runner.ts";
export {
	publishingMetricsManual,
	publishingMetricsScheduled,
	importPublishingMetricsWithDeps,
} from "./publishing-metrics-runner.ts";

export {
	researchRadarRunRequested,
	researchRadarScheduled,
	executeResearchRadarRunWithDeps,
} from "./research-radar.ts";

// =============================================================================
// All Functions Array (for Inngest registration)
// =============================================================================

import { autopublishOnApproval, commitPipeline, staleProposalCleanup } from "./autopublish.ts";
import {
	bridgeAudioCompletionToKnowledgeAssembly,
	bridgeDocumentCompletionToKnowledgeAssembly,
	bridgeEmbeddedImagesCompletionToKnowledgeAssembly,
	bridgeImageCompletionToKnowledgeAssembly,
	bridgeVideoCompletionToKnowledgeAssembly,
	directDocumentPipeline,
	finalizeReaderTagAfterCuratedIndex,
	knowledgeAssemblyPipeline,
	resolveIndexCompletedGaps,
} from "./direct-pipeline.ts";
import { documentProcessingReconciler } from "./document-processing-reconciler.ts";
import { gapQueueAutomationManual, gapQueueAutomationScheduled } from "./gap-queue-runner.ts";
import { graphCanonicalizationHandler, humanReviewFollowup } from "./graph-canonicalization.ts";
import { processTaggedReaderDocument } from "./process-tagged-document.ts";
import { proposalBatchProcessor, proposalPrecompute } from "./proposal-precompute.ts";
import {
	publishingMetricsManual,
	publishingMetricsScheduled,
} from "./publishing-metrics-runner.ts";
import { publishingAutoPostManual, publishingAutoPostScheduled } from "./publishing-runner.ts";
import { dailyDigest, reminderNotification, weeklyDigest } from "./reminder-digest.ts";
import { researchRadarRunRequested, researchRadarScheduled } from "./research-radar.ts";
import { syncHighlightsManual, syncHighlightsScheduled } from "./sync-highlights.ts";
import { syncReaderManual } from "./sync-reader.ts";
import {
	topicPageGenerateRequested,
	topicPageRefreshManual,
	topicPageRefreshScheduled,
} from "./topic-page-refresh.ts";

/**
 * All Inngest functions to register with the server
 */
export const allFunctions = [
	// Sync
	syncReaderManual,
	syncHighlightsManual,
	syncHighlightsScheduled,

	// Webhook-triggered
	processTaggedReaderDocument,

	// Knowledge Assembly
	directDocumentPipeline,
	knowledgeAssemblyPipeline,
	proposalPrecompute,
	proposalBatchProcessor,
	documentProcessingReconciler,

	// Gap resolution from worker completion events
	resolveIndexCompletedGaps,
	finalizeReaderTagAfterCuratedIndex,
	bridgeAudioCompletionToKnowledgeAssembly,
	bridgeVideoCompletionToKnowledgeAssembly,
	bridgeDocumentCompletionToKnowledgeAssembly,
	bridgeImageCompletionToKnowledgeAssembly,
	bridgeEmbeddedImagesCompletionToKnowledgeAssembly,

	// Digests & Reminders
	dailyDigest,
	weeklyDigest,
	reminderNotification,

	// Autopublish
	autopublishOnApproval,
	commitPipeline,
	staleProposalCleanup,

	// Graph Canonicalization
	graphCanonicalizationHandler,
	humanReviewFollowup,

	// Gap Queue Automation
	gapQueueAutomationScheduled,
	gapQueueAutomationManual,

	// Topic Page Refresh
	topicPageGenerateRequested,
	topicPageRefreshScheduled,
	topicPageRefreshManual,

	// Publishing Auto-Post
	publishingAutoPostScheduled,
	publishingAutoPostManual,

	// Publishing Metrics
	publishingMetricsScheduled,
	publishingMetricsManual,

	// Research Radar
	researchRadarRunRequested,
	researchRadarScheduled,
].filter(<T>(handler: T | undefined): handler is T => handler !== undefined);
