/**
 * Rejection Feedback Module
 *
 * Captures and analyzes rejection feedback to improve LLM prompts.
 */

// Schemas
export {
	RejectionCategorySchema,
	type RejectionCategory,
	REJECTION_CATEGORY_LABELS,
	REJECTION_CATEGORY_GROUPS,
	RejectionFeedbackSchema,
	type RejectionFeedback,
	type NewRejectionFeedback,
	RejectionStatsSchema,
	type RejectionStats,
	RejectionAnalyticsSchema,
	type RejectionAnalytics,
	RejectionFiltersSchema,
	type RejectionFilters,
	PromptImprovementSuggestionSchema,
	type PromptImprovementSuggestion,
} from "./schemas.ts";

// Analytics
export {
	type FeedbackAnalyticsError,
	type FeedbackAnalyticsDeps,
	getRejectionAnalytics,
	getCategoryBreakdown,
	getRejectionTrend,
	generatePromptSuggestions,
	formatAnalyticsReport,
	formatSuggestionsReport,
} from "./analytics.ts";
