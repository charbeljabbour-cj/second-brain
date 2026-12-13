/**
 * Synthesis Router
 *
 * Owner-facing Claim/Evidence extraction and inspection.
 */

import {
	evaluateTopicFreshness,
	explainTopicPageProvenance,
	extractClaimsForDocument,
	extractSynthesisInsightsForDocument,
	generateTopicPage,
	getLatestTopicPageForTopic,
	getSynthesisHardeningDashboard,
	getTopicPage,
	listClaimEvidence,
	listClaimReviewEvents,
	listClaimsWithEvidence,
	listInsightEvidence,
	listInsightsWithEvidence,
	listSourceEvidence,
	listSynthesisCanonicalizationCandidates,
	listTopicPages,
	mergeClaims,
	refreshHighValueTopicPages,
	reviewClaimTrustState,
	runSynthesisRebuild,
	setTopicCanonicalStatus,
} from "@my-second-brain/app";
import { z } from "zod";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { protectedProcedure, router } from "../trpc/trpc.ts";

const trustStateValues = [
	"draft",
	"supported",
	"reviewed",
	"weak",
	"conflicted",
	"deprecated",
] as const;

const insightTypeValues = ["example", "open_question", "tension"] as const;
const topicPageGenerationTriggerValues = [
	"on_demand",
	"manual_refresh",
	"workflow_refresh",
] as const;
const topicCanonicalStatusValues = ["candidate", "canonical", "frozen", "merged"] as const;

const listInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(50),
		offset: z.number().int().min(0).default(0),
		sourceProfileId: z.string().uuid().optional(),
		documentId: z.string().min(1).optional(),
		trustState: z.enum(trustStateValues).optional(),
	})
	.prefault({});

const insightListInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(50),
		offset: z.number().int().min(0).default(0),
		sourceProfileId: z.string().uuid().optional(),
		documentId: z.string().min(1).optional(),
		insightType: z.enum(insightTypeValues).optional(),
	})
	.prefault({});

const extractInput = z.object({
	documentId: z.string().trim().min(1),
	maxClaims: z.number().int().min(1).max(10).default(5),
	promptVersion: z.string().trim().min(1).max(80).optional(),
});

const extractInsightsInput = z.object({
	documentId: z.string().trim().min(1),
	maxInsights: z.number().int().min(1).max(8).default(4),
	promptVersion: z.string().trim().min(1).max(80).optional(),
});

const claimEvidenceInput = z.object({
	claimId: z.string().uuid(),
});

const reviewClaimInput = z.object({
	claimId: z.string().uuid(),
	trustState: z.enum(trustStateValues),
	actorId: z.string().trim().min(1).max(255).default("owner"),
	reason: z.string().trim().min(1).max(500).optional(),
});

const mergeClaimsInput = z.object({
	sourceClaimId: z.string().uuid(),
	targetClaimId: z.string().uuid(),
	actorId: z.string().trim().min(1).max(255).default("owner"),
	reason: z.string().trim().min(1).max(500).optional(),
});

const insightEvidenceInput = z.object({
	insightId: z.string().uuid(),
});

const sourceEvidenceInput = z.object({
	sourceProfileId: z.string().uuid(),
});

const topicPagesInput = z
	.object({
		search: z.string().trim().max(180).optional(),
		topicId: z.string().uuid().optional(),
		highValue: z.boolean().optional(),
		stale: z.boolean().optional(),
		limit: z.number().int().min(1).max(100).default(50),
		offset: z.number().int().min(0).default(0),
	})
	.prefault({});

const topicPageInput = z.object({
	topicPageId: z.string().uuid(),
});

const latestTopicPageInput = z.object({
	topicId: z.string().uuid(),
});

const generateTopicPageInput = z
	.object({
		topicId: z.string().uuid().optional(),
		topicTitle: z.string().trim().min(1).max(240).optional(),
		promptVersion: z.string().trim().min(1).max(80).optional(),
		maxClaims: z.number().int().min(1).max(24).default(12),
		maxInsights: z.number().int().min(0).max(30).default(12),
		generationTrigger: z.enum(topicPageGenerationTriggerValues).optional(),
		refreshReason: z.string().trim().min(1).max(500).optional(),
	})
	.refine((input) => input.topicId !== undefined || input.topicTitle !== undefined, {
		message: "Topic ID or Topic title is required.",
	});

const topicFreshnessInput = z.object({
	topicId: z.string().uuid(),
	maxAgeDays: z.number().int().min(1).max(365).optional(),
});

const topicCanonicalStatusInput = z.object({
	topicId: z.string().uuid(),
	status: z.enum(topicCanonicalStatusValues),
});

const refreshHighValueTopicPagesInput = z
	.object({
		maxTopics: z.number().int().min(1).max(20).default(5),
		maxEstimatedTokens: z.number().int().min(1000).max(100000).default(12_000),
		minRefreshIntervalHours: z.number().int().min(1).max(168).default(6),
	})
	.prefault({});

const hardeningDashboardInput = z
	.object({
		limit: z.number().int().min(1).max(200).default(100),
	})
	.prefault({});

const canonicalizationInput = z
	.object({
		limit: z.number().int().min(1).max(200).default(100),
	})
	.prefault({});

const rebuildInput = z
	.object({
		dryRun: z.boolean().default(true),
		sourceProfileLimit: z.number().int().min(1).max(200).default(100),
		topicPageLimit: z.number().int().min(1).max(200).default(100),
		maxAgeDays: z.number().int().min(1).max(365).optional(),
	})
	.prefault({});

export const synthesisRouter = router({
	claims: protectedProcedure.input(listInput).query(async ({ ctx, input }) => {
		const result = await listClaimsWithEvidence(
			{
				limit: input.limit,
				offset: input.offset,
				filters: {
					...(input.sourceProfileId !== undefined && { sourceProfileId: input.sourceProfileId }),
					...(input.documentId !== undefined && { documentId: input.documentId }),
					...(input.trustState !== undefined && { trustState: input.trustState }),
				},
			},
			{ synthesisRepo: ctx.deps.synthesisRepo },
		);
		return unwrapOrThrow(result);
	}),

	insights: protectedProcedure.input(insightListInput).query(async ({ ctx, input }) => {
		const result = await listInsightsWithEvidence(
			{
				limit: input.limit,
				offset: input.offset,
				filters: {
					...(input.sourceProfileId !== undefined && { sourceProfileId: input.sourceProfileId }),
					...(input.documentId !== undefined && { documentId: input.documentId }),
					...(input.insightType !== undefined && { insightType: input.insightType }),
				},
			},
			{ synthesisRepo: ctx.deps.synthesisRepo },
		);
		return unwrapOrThrow(result);
	}),

	extractForDocument: protectedProcedure.input(extractInput).mutation(async ({ ctx, input }) => {
		const result = await extractClaimsForDocument(
			{
				documentId: input.documentId,
				maxClaims: input.maxClaims,
				...(input.promptVersion !== undefined && { promptVersion: input.promptVersion }),
			},
			{
				documentRepo: ctx.deps.documentRepo,
				sourceProfileRepo: ctx.deps.sourceProfileRepo,
				synthesisRepo: ctx.deps.synthesisRepo,
				aiUsageRepo: ctx.deps.aiUsageRepo,
				llmClient: ctx.deps.llmClient,
				aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
			},
		);
		return unwrapOrThrow(result);
	}),

	extractInsightsForDocument: protectedProcedure
		.input(extractInsightsInput)
		.mutation(async ({ ctx, input }) => {
			const result = await extractSynthesisInsightsForDocument(
				{
					documentId: input.documentId,
					maxInsights: input.maxInsights,
					...(input.promptVersion !== undefined && { promptVersion: input.promptVersion }),
				},
				{
					documentRepo: ctx.deps.documentRepo,
					sourceProfileRepo: ctx.deps.sourceProfileRepo,
					synthesisRepo: ctx.deps.synthesisRepo,
					aiUsageRepo: ctx.deps.aiUsageRepo,
					llmClient: ctx.deps.llmClient,
					aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
				},
			);
			return unwrapOrThrow(result);
		}),

	claimEvidence: protectedProcedure.input(claimEvidenceInput).query(async ({ ctx, input }) => {
		const result = await listClaimEvidence(input.claimId, {
			synthesisRepo: ctx.deps.synthesisRepo,
		});
		return unwrapOrThrow(result);
	}),

	reviewClaimTrustState: protectedProcedure
		.input(reviewClaimInput)
		.mutation(async ({ ctx, input }) => {
			const result = await reviewClaimTrustState(
				{
					claimId: input.claimId,
					trustState: input.trustState,
					actorId: input.actorId,
					...(input.reason !== undefined && { reason: input.reason }),
				},
				{ synthesisRepo: ctx.deps.synthesisRepo },
			);
			return unwrapOrThrow(result);
		}),

	mergeClaims: protectedProcedure.input(mergeClaimsInput).mutation(async ({ ctx, input }) => {
		const result = await mergeClaims(
			{
				sourceClaimId: input.sourceClaimId,
				targetClaimId: input.targetClaimId,
				actorId: input.actorId,
				...(input.reason !== undefined && { reason: input.reason }),
			},
			{ synthesisRepo: ctx.deps.synthesisRepo },
		);
		return unwrapOrThrow(result);
	}),

	claimReviewEvents: protectedProcedure.input(claimEvidenceInput).query(async ({ ctx, input }) => {
		const result = await listClaimReviewEvents(input.claimId, {
			synthesisRepo: ctx.deps.synthesisRepo,
		});
		return unwrapOrThrow(result);
	}),

	insightEvidence: protectedProcedure.input(insightEvidenceInput).query(async ({ ctx, input }) => {
		const result = await listInsightEvidence(input.insightId, {
			synthesisRepo: ctx.deps.synthesisRepo,
		});
		return unwrapOrThrow(result);
	}),

	sourceEvidence: protectedProcedure.input(sourceEvidenceInput).query(async ({ ctx, input }) => {
		const result = await listSourceEvidence(input.sourceProfileId, {
			synthesisRepo: ctx.deps.synthesisRepo,
		});
		return unwrapOrThrow(result);
	}),

	topicPages: protectedProcedure.input(topicPagesInput).query(async ({ ctx, input }) => {
		const result = await listTopicPages(
			{
				limit: input.limit,
				offset: input.offset,
				...(input.search && { search: input.search }),
				...(input.topicId && { topicId: input.topicId }),
				...(input.highValue && { highValue: true }),
				...(input.stale && { stale: true }),
			},
			{ synthesisRepo: ctx.deps.synthesisRepo },
		);
		return unwrapOrThrow(result);
	}),

	topicPage: protectedProcedure.input(topicPageInput).query(async ({ ctx, input }) => {
		const result = await getTopicPage(input.topicPageId, {
			synthesisRepo: ctx.deps.synthesisRepo,
		});
		return unwrapOrThrow(result);
	}),

	latestTopicPage: protectedProcedure.input(latestTopicPageInput).query(async ({ ctx, input }) => {
		const result = await getLatestTopicPageForTopic(input.topicId, {
			synthesisRepo: ctx.deps.synthesisRepo,
		});
		return unwrapOrThrow(result);
	}),

	topicFreshness: protectedProcedure.input(topicFreshnessInput).mutation(async ({ ctx, input }) => {
		const result = await evaluateTopicFreshness(
			input.topicId,
			{
				synthesisRepo: ctx.deps.synthesisRepo,
				aiUsageRepo: ctx.deps.aiUsageRepo,
				llmClient: ctx.deps.llmClient,
				aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
			},
			{
				...(input.maxAgeDays !== undefined ? { maxAgeDays: input.maxAgeDays } : {}),
			},
		);
		return unwrapOrThrow(result);
	}),

	setTopicCanonicalStatus: protectedProcedure
		.input(topicCanonicalStatusInput)
		.mutation(async ({ ctx, input }) => {
			const result = await setTopicCanonicalStatus(input, {
				synthesisRepo: ctx.deps.synthesisRepo,
			});
			return unwrapOrThrow(result);
		}),

	generateTopicPage: protectedProcedure
		.input(generateTopicPageInput)
		.mutation(async ({ ctx, input }) => {
			const result = await generateTopicPage(
				{
					...(input.topicId !== undefined && { topicId: input.topicId }),
					...(input.topicTitle !== undefined && { topicTitle: input.topicTitle }),
					...(input.promptVersion !== undefined && { promptVersion: input.promptVersion }),
					maxClaims: input.maxClaims,
					maxInsights: input.maxInsights,
					...(input.generationTrigger !== undefined && {
						generationTrigger: input.generationTrigger,
					}),
					...(input.refreshReason !== undefined && { refreshReason: input.refreshReason }),
				},
				{
					synthesisRepo: ctx.deps.synthesisRepo,
					aiUsageRepo: ctx.deps.aiUsageRepo,
					llmClient: ctx.deps.llmClient,
					...(ctx.deps.decisionRecordRepo !== undefined && {
						decisionRecordRepo: ctx.deps.decisionRecordRepo,
					}),
					aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
				},
			);
			return unwrapOrThrow(result);
		}),

	refreshHighValueTopicPages: protectedProcedure
		.input(refreshHighValueTopicPagesInput)
		.mutation(async ({ ctx, input }) => {
			const result = await refreshHighValueTopicPages(input, {
				synthesisRepo: ctx.deps.synthesisRepo,
				aiUsageRepo: ctx.deps.aiUsageRepo,
				llmClient: ctx.deps.llmClient,
				...(ctx.deps.decisionRecordRepo !== undefined && {
					decisionRecordRepo: ctx.deps.decisionRecordRepo,
				}),
			});
			return unwrapOrThrow(result);
		}),

	hardeningDashboard: protectedProcedure
		.input(hardeningDashboardInput)
		.query(async ({ ctx, input }) => {
			const result = await getSynthesisHardeningDashboard(input, {
				documentRepo: ctx.deps.documentRepo,
				sourceProfileRepo: ctx.deps.sourceProfileRepo,
				gapQueueRepo: ctx.deps.gapQueueRepo,
				synthesisRepo: ctx.deps.synthesisRepo,
				aiUsageRepo: ctx.deps.aiUsageRepo,
				llmClient: ctx.deps.llmClient,
			});
			return unwrapOrThrow(result);
		}),

	canonicalizationCandidates: protectedProcedure
		.input(canonicalizationInput)
		.query(async ({ ctx, input }) => {
			const result = await listSynthesisCanonicalizationCandidates(input, {
				documentRepo: ctx.deps.documentRepo,
				sourceProfileRepo: ctx.deps.sourceProfileRepo,
				gapQueueRepo: ctx.deps.gapQueueRepo,
				synthesisRepo: ctx.deps.synthesisRepo,
				aiUsageRepo: ctx.deps.aiUsageRepo,
				llmClient: ctx.deps.llmClient,
			});
			return unwrapOrThrow(result);
		}),

	rebuild: protectedProcedure.input(rebuildInput).mutation(async ({ ctx, input }) => {
		const result = await runSynthesisRebuild(
			{
				dryRun: input.dryRun,
				sourceProfileLimit: input.sourceProfileLimit,
				topicPageLimit: input.topicPageLimit,
				...(input.maxAgeDays !== undefined ? { maxAgeDays: input.maxAgeDays } : {}),
			},
			{
				documentRepo: ctx.deps.documentRepo,
				sourceProfileRepo: ctx.deps.sourceProfileRepo,
				gapQueueRepo: ctx.deps.gapQueueRepo,
				synthesisRepo: ctx.deps.synthesisRepo,
				aiUsageRepo: ctx.deps.aiUsageRepo,
				llmClient: ctx.deps.llmClient,
			},
		);
		return unwrapOrThrow(result);
	}),

	topicPageProvenance: protectedProcedure.input(topicPageInput).query(async ({ ctx, input }) => {
		const result = await explainTopicPageProvenance(input.topicPageId, {
			synthesisRepo: ctx.deps.synthesisRepo,
		});
		return unwrapOrThrow(result);
	}),
});

export type SynthesisRouter = typeof synthesisRouter;
