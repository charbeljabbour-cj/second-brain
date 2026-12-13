/**
 * Rejection Feedback Analytics
 *
 * Analyzes rejection patterns to generate actionable insights for prompt improvement.
 */

import type { Result } from "@my-second-brain/shared";
import { err, isErr, ok } from "@my-second-brain/shared";
import type {
	CategoryStats,
	IRejectionRepository,
	RejectionAnalyticsSummary,
} from "../ports/repositories.ts";
import {
	type PromptImprovementSuggestion,
	REJECTION_CATEGORY_LABELS,
	type RejectionCategory,
} from "./schemas.ts";

// =============================================================================
// Error Types
// =============================================================================

export interface FeedbackAnalyticsError {
	readonly code: "ANALYTICS_ERROR" | "INSUFFICIENT_DATA";
	readonly message: string;
	readonly cause?: unknown;
}

// =============================================================================
// Analytics Service
// =============================================================================

export interface FeedbackAnalyticsDeps {
	readonly rejectionRepo: IRejectionRepository;
}

/**
 * Get comprehensive rejection analytics
 */
export async function getRejectionAnalytics(
	deps: FeedbackAnalyticsDeps,
	filters?: {
		readonly startDate?: Date;
		readonly endDate?: Date;
		readonly modelUsed?: string;
	},
): Promise<Result<RejectionAnalyticsSummary, FeedbackAnalyticsError>> {
	const result = await deps.rejectionRepo.getAnalytics(filters);

	if (isErr(result)) {
		return err({
			code: "ANALYTICS_ERROR",
			message: `Failed to get analytics: ${result.error.message}`,
			cause: result.error,
		});
	}

	return ok(result.value);
}

/**
 * Get rejection breakdown by category
 */
export async function getCategoryBreakdown(
	deps: FeedbackAnalyticsDeps,
	filters?: {
		readonly startDate?: Date;
		readonly endDate?: Date;
	},
): Promise<Result<readonly CategoryStats[], FeedbackAnalyticsError>> {
	const result = await deps.rejectionRepo.getCategoryBreakdown(filters);

	if (isErr(result)) {
		return err({
			code: "ANALYTICS_ERROR",
			message: `Failed to get category breakdown: ${result.error.message}`,
			cause: result.error,
		});
	}

	return ok(result.value);
}

/**
 * Get rejection trend over time
 */
export async function getRejectionTrend(
	deps: FeedbackAnalyticsDeps,
	days = 30,
): Promise<Result<readonly { date: string; count: number }[], FeedbackAnalyticsError>> {
	const result = await deps.rejectionRepo.getRejectionTrend(days);

	if (isErr(result)) {
		return err({
			code: "ANALYTICS_ERROR",
			message: `Failed to get rejection trend: ${result.error.message}`,
			cause: result.error,
		});
	}

	return ok(result.value);
}

/**
 * Generate prompt improvement suggestions based on rejection patterns
 */
export async function generatePromptSuggestions(
	deps: FeedbackAnalyticsDeps,
): Promise<Result<readonly PromptImprovementSuggestion[], FeedbackAnalyticsError>> {
	// Get analytics data
	const analyticsResult = await deps.rejectionRepo.getAnalytics();
	if (isErr(analyticsResult)) {
		return err({
			code: "ANALYTICS_ERROR",
			message: `Failed to get analytics: ${analyticsResult.error.message}`,
			cause: analyticsResult.error,
		});
	}

	const analytics = analyticsResult.value;

	if (analytics.totalRejections < 10) {
		return err({
			code: "INSUFFICIENT_DATA",
			message: "Need at least 10 rejections to generate meaningful suggestions",
		});
	}

	// Get top rejected patterns
	const patternsResult = await deps.rejectionRepo.getTopRejectedPatterns(5);
	if (isErr(patternsResult)) {
		return err({
			code: "ANALYTICS_ERROR",
			message: `Failed to get patterns: ${patternsResult.error.message}`,
			cause: patternsResult.error,
		});
	}

	const suggestions: PromptImprovementSuggestion[] = [];

	// Analyze category patterns and generate suggestions
	for (const stat of analytics.byCategory) {
		if (stat.percentage >= 10) {
			// Only suggest for categories with 10%+ of rejections
			const suggestion = generateSuggestionForCategory(stat.category, stat.count, stat.percentage);
			if (suggestion) {
				suggestions.push(suggestion);
			}
		}
	}

	// Sort by impact score
	suggestions.sort((a, b) => b.impactScore - a.impactScore);

	return ok(suggestions);
}

/**
 * Generate a suggestion for a specific rejection category
 */
function generateSuggestionForCategory(
	category: RejectionCategory,
	count: number,
	percentage: number,
): PromptImprovementSuggestion | null {
	const impactScore = percentage / 100;
	const suggestionEntries = [
		[
			"too_generic",
			{
				issue: "Highlights are too vague or generic",
				suggestion:
					"Add instruction: 'Select specific, actionable statements rather than general overviews. Avoid highlighting introductory or summary paragraphs that don't contain unique insights.'",
			},
		],
		[
			"too_specific",
			{
				issue: "Highlights are overly narrow or context-dependent",
				suggestion:
					"Add instruction: 'Ensure highlights are self-contained and understandable without surrounding context. Avoid highlighting technical details without explanation.'",
			},
		],
		[
			"wrong_section",
			{
				issue: "Wrong sections are being highlighted",
				suggestion:
					"Add instruction: 'Focus on the main body content. Skip headers, footers, navigation elements, author bios, and promotional content.'",
			},
		],
		[
			"out_of_context",
			{
				issue: "Highlights lose meaning without surrounding text",
				suggestion:
					"Add instruction: 'Each highlight should be a complete thought. If referencing something earlier, include enough context to be standalone.'",
			},
		],
		[
			"incomplete",
			{
				issue: "Highlights are cut off mid-thought",
				suggestion:
					"Add instruction: 'Never cut off mid-sentence. Ensure each highlight captures a complete idea from start to finish.'",
			},
		],
		[
			"not_interesting",
			{
				issue: "Highlights lack value or interest",
				suggestion:
					"Add instruction: 'Prioritize surprising facts, counterintuitive insights, and novel perspectives. Skip obvious statements and common knowledge.'",
			},
		],
		[
			"already_known",
			{
				issue: "Highlights contain commonly known information",
				suggestion:
					"Add instruction: 'Focus on new information or unique perspectives. Skip definitions, basic explanations, and widely known facts.'",
			},
		],
		[
			"not_actionable",
			{
				issue: "Highlights lack actionable takeaways",
				suggestion:
					"Add instruction: 'Prefer highlights with clear implications or applications. Include practical advice, techniques, and strategies.'",
			},
		],
		[
			"off_topic",
			{
				issue: "Highlights stray from the main topic",
				suggestion:
					"Add instruction: 'Stay focused on the document\\'s main thesis. Skip tangential anecdotes and unrelated examples.'",
			},
		],
		[
			"factually_wrong",
			{
				issue: "Highlights contain incorrect information",
				suggestion:
					"Add instruction: 'Verify factual claims are accurately quoted. Do not paraphrase in a way that changes meaning.'",
			},
		],
		[
			"misleading",
			{
				issue: "Highlights could be misinterpreted",
				suggestion:
					"Add instruction: 'Ensure context is preserved. If a statement has important caveats, include them.'",
			},
		],
		[
			"duplicate",
			{
				issue: "Same ideas are highlighted multiple times",
				suggestion:
					"Add instruction: 'Check for semantic similarity before selecting. If the same idea appears multiple times, select the best-phrased instance.'",
			},
		],
		[
			"poor_phrasing",
			{
				issue: "Original text is poorly written",
				suggestion:
					"Add instruction: 'Skip passages with unclear writing, grammatical errors, or convoluted phrasing even if the idea is good.'",
			},
		],
		[
			"formatting_issue",
			{
				issue: "Formatting artifacts in highlights",
				suggestion:
					"Add instruction: 'Clean up formatting. Remove markdown artifacts, excess whitespace, and special characters that don\\'t render properly.'",
			},
		],
		[
			"truncated",
			{
				issue: "Text is incorrectly truncated",
				suggestion:
					"Add instruction: 'Ensure character offsets capture complete sentences. Double-check start and end positions.'",
			},
		],
		[
			"encoding_issue",
			{
				issue: "Character encoding problems",
				suggestion:
					"Add instruction: 'Handle special characters properly. Skip text with encoding issues.'",
			},
		],
		[
			"summary_too_long",
			{
				issue: "Summary highlights are too verbose",
				suggestion:
					"Add instruction: 'Keep summary to 2-3 sentences maximum. Focus on the single most important takeaway.'",
			},
		],
		[
			"summary_too_short",
			{
				issue: "Summary highlights miss key points",
				suggestion:
					"Add instruction: 'Summary should capture the main thesis and key supporting points. Include enough detail to be useful.'",
			},
		],
		[
			"summary_inaccurate",
			{
				issue: "Summary doesn't reflect actual content",
				suggestion:
					"Add instruction: 'Summary must accurately reflect the document. Verify all claims in the summary appear in the source.'",
			},
		],
		["other", null],
	] as const satisfies readonly (readonly [
		RejectionCategory,
		{ issue: string; suggestion: string } | null,
	])[];

	const suggestionMap = new Map<RejectionCategory, { issue: string; suggestion: string } | null>(
		suggestionEntries,
	);
	const mapping = suggestionMap.get(category);
	if (!mapping) {
		return null;
	}

	return {
		issue: mapping.issue,
		frequency: count,
		impactScore,
		suggestion: mapping.suggestion,
		examples: [], // Would be populated from actual rejection data
	};
}

/**
 * Format analytics as a human-readable report
 */
export function formatAnalyticsReport(analytics: RejectionAnalyticsSummary): string {
	const lines: string[] = [];

	lines.push("📊 Rejection Feedback Report");
	lines.push("════════════════════════════════════════");
	lines.push("");
	lines.push(`Total Rejections: ${analytics.totalRejections}`);
	lines.push(
		`Period: ${analytics.timeRange.start.toLocaleDateString()} - ${analytics.timeRange.end.toLocaleDateString()}`,
	);
	lines.push("");

	// By category
	lines.push("📋 By Rejection Reason:");
	lines.push("────────────────────────────────────────");
	for (const stat of analytics.byCategory.slice(0, 10)) {
		const label = REJECTION_CATEGORY_LABELS[stat.category];
		const bar = "█".repeat(Math.ceil(stat.percentage / 5));
		lines.push(`  ${label.padEnd(20)} ${bar} ${stat.percentage.toFixed(1)}% (${stat.count})`);
	}
	lines.push("");

	// By document category
	if (Object.keys(analytics.byDocumentCategory).length > 0) {
		lines.push("📄 By Document Type:");
		lines.push("────────────────────────────────────────");
		for (const [category, count] of Object.entries(analytics.byDocumentCategory)) {
			lines.push(`  ${category.padEnd(20)} ${count}`);
		}
		lines.push("");
	}

	// By model
	if (Object.keys(analytics.byModel).length > 0) {
		lines.push("🤖 By Model:");
		lines.push("────────────────────────────────────────");
		for (const [model, count] of Object.entries(analytics.byModel)) {
			lines.push(`  ${model.padEnd(30)} ${count}`);
		}
	}

	return lines.join("\n");
}

/**
 * Format improvement suggestions as a report
 */
export function formatSuggestionsReport(
	suggestions: readonly PromptImprovementSuggestion[],
): string {
	const lines: string[] = [];

	lines.push("💡 Prompt Improvement Suggestions");
	lines.push("════════════════════════════════════════");
	lines.push("");

	if (suggestions.length === 0) {
		lines.push("No significant patterns detected. Need more data for analysis.");
		return lines.join("\n");
	}

	for (let i = 0; i < suggestions.length; i++) {
		const s = suggestions[i];
		if (s) {
			lines.push(`${i + 1}. ${s.issue}`);
			lines.push(`   Frequency: ${s.frequency} (${(s.impactScore * 100).toFixed(1)}% impact)`);
			lines.push(`   Suggestion: ${s.suggestion}`);
			lines.push("");
		}
	}

	return lines.join("\n");
}
