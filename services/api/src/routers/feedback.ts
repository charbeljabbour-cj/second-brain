/**
 * Feedback Router
 *
 * tRPC procedures for the rejection feedback loop:
 * - Get rejection analytics
 * - Get category breakdown
 * - Get rejection trends
 * - Generate prompt improvement suggestions
 */

import {
	formatAnalyticsReport,
	formatSuggestionsReport,
	generatePromptSuggestions,
	getCategoryBreakdown,
	getRejectionAnalytics,
	getRejectionTrend,
} from "@my-second-brain/app";
import { z } from "zod";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { loggedProcedure, router } from "../trpc/trpc.ts";

// =============================================================================
// Input Schemas
// =============================================================================

const analyticsFiltersSchema = z.object({
	startDate: z
		.string()
		.datetime()
		.optional()
		.transform((s) => (s ? new Date(s) : undefined)),
	endDate: z
		.string()
		.datetime()
		.optional()
		.transform((s) => (s ? new Date(s) : undefined)),
	modelUsed: z.string().optional(),
});

const trendInputSchema = z.object({
	days: z.number().int().min(1).max(365).default(30),
});

// =============================================================================
// Router
// =============================================================================

export const feedbackRouter = router({
	/**
	 * Get comprehensive rejection analytics
	 *
	 * Returns total rejections, breakdown by category, document type, and model.
	 */
	analytics: loggedProcedure
		.input(analyticsFiltersSchema.optional())
		.query(async ({ ctx, input }) => {
			// Filter out undefined values to satisfy exactOptionalPropertyTypes
			const filters = input
				? {
						...(input.startDate !== undefined && { startDate: input.startDate }),
						...(input.endDate !== undefined && { endDate: input.endDate }),
						...(input.modelUsed !== undefined && { modelUsed: input.modelUsed }),
					}
				: undefined;
			const result = await getRejectionAnalytics(
				{ rejectionRepo: ctx.deps.rejectionRepo },
				filters,
			);
			return unwrapOrThrow(result);
		}),

	/**
	 * Get rejection breakdown by category
	 */
	categoryBreakdown: loggedProcedure
		.input(analyticsFiltersSchema.optional())
		.query(async ({ ctx, input }) => {
			// Filter out undefined values to satisfy exactOptionalPropertyTypes
			const filters = input
				? {
						...(input.startDate !== undefined && { startDate: input.startDate }),
						...(input.endDate !== undefined && { endDate: input.endDate }),
					}
				: undefined;
			const result = await getCategoryBreakdown({ rejectionRepo: ctx.deps.rejectionRepo }, filters);
			return unwrapOrThrow(result);
		}),

	/**
	 * Get rejection trend over time
	 */
	trend: loggedProcedure.input(trendInputSchema.optional()).query(async ({ ctx, input }) => {
		const result = await getRejectionTrend(
			{ rejectionRepo: ctx.deps.rejectionRepo },
			input?.days ?? 30,
		);
		return unwrapOrThrow(result);
	}),

	/**
	 * Generate prompt improvement suggestions
	 *
	 * Analyzes rejection patterns and returns actionable suggestions
	 * for improving LLM prompts.
	 */
	suggestions: loggedProcedure.query(async ({ ctx }) => {
		const result = await generatePromptSuggestions({
			rejectionRepo: ctx.deps.rejectionRepo,
		});
		return unwrapOrThrow(result);
	}),

	/**
	 * Get formatted analytics report (text)
	 */
	report: loggedProcedure.input(analyticsFiltersSchema.optional()).query(async ({ ctx, input }) => {
		// Filter out undefined values to satisfy exactOptionalPropertyTypes
		const filters = input
			? {
					...(input.startDate !== undefined && { startDate: input.startDate }),
					...(input.endDate !== undefined && { endDate: input.endDate }),
					...(input.modelUsed !== undefined && { modelUsed: input.modelUsed }),
				}
			: undefined;
		const analyticsResult = await getRejectionAnalytics(
			{ rejectionRepo: ctx.deps.rejectionRepo },
			filters,
		);
		const analytics = unwrapOrThrow(analyticsResult);
		return formatAnalyticsReport(analytics);
	}),

	/**
	 * Get formatted suggestions report (text)
	 */
	suggestionsReport: loggedProcedure.query(async ({ ctx }) => {
		const suggestionsResult = await generatePromptSuggestions({
			rejectionRepo: ctx.deps.rejectionRepo,
		});

		// Handle insufficient data error
		if (!suggestionsResult.ok && suggestionsResult.error.code === "INSUFFICIENT_DATA") {
			return "Need at least 10 rejections to generate meaningful suggestions.";
		}

		const suggestions = unwrapOrThrow(suggestionsResult);
		return formatSuggestionsReport(suggestions);
	}),
});

export type FeedbackRouter = typeof feedbackRouter;
