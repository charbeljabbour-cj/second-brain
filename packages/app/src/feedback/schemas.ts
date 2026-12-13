/**
 * Rejection Feedback Schemas
 *
 * Structured categorization of rejection reasons for feedback loop analysis.
 */

import { z } from "zod";

// =============================================================================
// Rejection Reason Categories
// =============================================================================

/**
 * Categories of rejection reasons for highlight proposals
 */
export const RejectionCategorySchema = z.enum([
	// Content quality issues
	"too_generic", // Highlight is too vague or generic
	"too_specific", // Too narrow/specific to be useful
	"wrong_section", // Highlighted wrong part of document
	"out_of_context", // Makes no sense without surrounding text
	"incomplete", // Cuts off mid-thought or sentence

	// Relevance issues
	"not_interesting", // Not worth saving for later reference
	"already_known", // Information I already know well
	"not_actionable", // No takeaway or action
	"off_topic", // Doesn't match document's main theme

	// Quality issues
	"factually_wrong", // Contains incorrect information
	"misleading", // Could be misinterpreted
	"duplicate", // Same idea already captured
	"poor_phrasing", // Original text poorly written

	// Technical issues
	"formatting_issue", // Code blocks, tables, etc. not captured well
	"truncated", // Text was cut off incorrectly
	"encoding_issue", // Special characters or encoding problems

	// Summary-specific
	"summary_too_long", // Summary exceeds ideal length
	"summary_too_short", // Summary misses key points
	"summary_inaccurate", // Summary doesn't reflect content

	// Other
	"other", // Free-form reason
]);

export type RejectionCategory = z.infer<typeof RejectionCategorySchema>;

type RejectionCategoryGroup =
	| "content_quality"
	| "relevance"
	| "quality"
	| "technical"
	| "summary"
	| "other";

const rejectionCategoryLabelEntries = [
	["too_generic", "Too Generic"],
	["too_specific", "Too Specific"],
	["wrong_section", "Wrong Section"],
	["out_of_context", "Out of Context"],
	["incomplete", "Incomplete"],
	["not_interesting", "Not Interesting"],
	["already_known", "Already Known"],
	["not_actionable", "Not Actionable"],
	["off_topic", "Off Topic"],
	["factually_wrong", "Factually Wrong"],
	["misleading", "Misleading"],
	["duplicate", "Duplicate"],
	["poor_phrasing", "Poor Phrasing"],
	["formatting_issue", "Formatting Issue"],
	["truncated", "Truncated"],
	["encoding_issue", "Encoding Issue"],
	["summary_too_long", "Summary Too Long"],
	["summary_too_short", "Summary Too Short"],
	["summary_inaccurate", "Summary Inaccurate"],
	["other", "Other"],
] as const satisfies readonly (readonly [RejectionCategory, string])[];

const rejectionCategoryGroupEntries = [
	[
		"content_quality",
		["too_generic", "too_specific", "wrong_section", "out_of_context", "incomplete"],
	],
	["relevance", ["not_interesting", "already_known", "not_actionable", "off_topic"]],
	["quality", ["factually_wrong", "misleading", "duplicate", "poor_phrasing"]],
	["technical", ["formatting_issue", "truncated", "encoding_issue"]],
	["summary", ["summary_too_long", "summary_too_short", "summary_inaccurate"]],
	["other", ["other"]],
] as const satisfies readonly (readonly [RejectionCategoryGroup, readonly RejectionCategory[]])[];

/**
 * Human-readable labels for rejection categories
 */
export const REJECTION_CATEGORY_LABELS = Object.fromEntries(
	rejectionCategoryLabelEntries,
) as Record<RejectionCategory, string>;

/**
 * Group categories for UI presentation
 */
export const REJECTION_CATEGORY_GROUPS = Object.fromEntries(
	rejectionCategoryGroupEntries,
) as Record<RejectionCategoryGroup, readonly RejectionCategory[]>;

// =============================================================================
// Rejection Record Schema
// =============================================================================

/**
 * A single rejection feedback record
 */
export const RejectionFeedbackSchema = z.object({
	id: z.string().uuid(),

	// Reference to the rejected item
	documentId: z.string(),
	proposalId: z.string(),
	approvalId: z.string(),
	candidateIndex: z.number().int().min(0),

	// The rejected text
	rejectedText: z.string(),
	isSummary: z.boolean().default(false),

	// Categorization
	category: RejectionCategorySchema,
	freeformReason: z.string().optional(),

	// Context for analysis
	documentCategory: z.string().optional(), // article, book, podcast, etc.
	documentTitle: z.string().optional(),
	modelUsed: z.string().optional(),
	promptVersion: z.string().optional(),

	// Timestamps
	createdAt: z.date(),
});

export type RejectionFeedback = z.infer<typeof RejectionFeedbackSchema>;
export type NewRejectionFeedback = Omit<RejectionFeedback, "id" | "createdAt">;

// =============================================================================
// Analytics Schemas
// =============================================================================

/**
 * Rejection statistics by category
 */
export const RejectionStatsSchema = z.object({
	category: RejectionCategorySchema,
	count: z.number().int().min(0),
	percentage: z.number().min(0).max(100),
});

export type RejectionStats = z.infer<typeof RejectionStatsSchema>;

/**
 * Overall rejection analytics
 */
export const RejectionAnalyticsSchema = z.object({
	totalRejections: z.number().int().min(0),
	totalApprovals: z.number().int().min(0),
	rejectionRate: z.number().min(0).max(100),
	byCategory: z.array(RejectionStatsSchema),
	byDocumentCategory: z.record(z.string(), z.number().int()),
	byModel: z.record(z.string(), z.number().int()),
	topRejectedPatterns: z.array(
		z.object({
			pattern: z.string(),
			count: z.number().int(),
			examples: z.array(z.string()),
		}),
	),
	timeRange: z.object({
		start: z.date(),
		end: z.date(),
	}),
});

export type RejectionAnalytics = z.infer<typeof RejectionAnalyticsSchema>;

/**
 * Filter parameters for rejection queries
 */
export const RejectionFiltersSchema = z.object({
	category: RejectionCategorySchema.optional(),
	documentCategory: z.string().optional(),
	modelUsed: z.string().optional(),
	startDate: z.date().optional(),
	endDate: z.date().optional(),
	limit: z.number().int().min(1).max(100).default(50),
	offset: z.number().int().min(0).default(0),
});

export type RejectionFilters = z.infer<typeof RejectionFiltersSchema>;

// =============================================================================
// Prompt Improvement Suggestions
// =============================================================================

/**
 * Suggestion for improving prompts based on rejection patterns
 */
export const PromptImprovementSuggestionSchema = z.object({
	issue: z.string(),
	frequency: z.number().int(),
	impactScore: z.number().min(0).max(1),
	suggestion: z.string(),
	examples: z.array(
		z.object({
			rejectedText: z.string(),
			reason: z.string(),
			documentTitle: z.string().optional(),
		}),
	),
});

export type PromptImprovementSuggestion = z.infer<typeof PromptImprovementSuggestionSchema>;
