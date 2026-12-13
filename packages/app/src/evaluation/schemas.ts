/**
 * LLM Evaluation Harness - Schemas
 *
 * Defines Zod schemas for test cases, evaluation results, and metrics.
 * These schemas enable type-safe evaluation of LLM outputs.
 */

import { z } from "zod";

// =============================================================================
// Test Case Schemas
// =============================================================================

/**
 * Expected highlight in a proposal evaluation
 */
export const ExpectedHighlightSchema = z.object({
	/** The verbatim text that should be extracted */
	text: z.string().min(10).max(5000),
	/** Acceptable alternative phrasings (for fuzzy matching) */
	alternativeTexts: z.array(z.string()).optional(),
	/** Expected tags that should be suggested */
	expectedTags: z.array(z.string()).optional(),
	/** Expected concepts that should be identified */
	expectedConcepts: z.array(z.string()).optional(),
	/** Whether this highlight is required (vs nice-to-have) */
	required: z.boolean().default(true),
	/** Rationale for why this should be highlighted */
	rationale: z.string().optional(),
});

export type ExpectedHighlight = z.infer<typeof ExpectedHighlightSchema>;

/**
 * Test case for proposal (highlight extraction) evaluation
 */
export const ProposalTestCaseSchema = z.object({
	/** Unique identifier for this test case */
	id: z.string(),
	/** Human-readable name */
	name: z.string(),
	/** Description of what this test evaluates */
	description: z.string().optional(),
	/** Test category for grouping */
	category: z.enum([
		"article",
		"book",
		"podcast",
		"tweet",
		"pdf",
		"highlight_quality",
		"edge_case",
	]),
	/** Document metadata */
	document: z.object({
		title: z.string(),
		author: z.string().nullable(),
		content: z.string(),
		wordCount: z.number().optional(),
		category: z.string().default("article"),
		existingTags: z.array(z.string()).default([]),
	}),
	/** Expected highlights that should be extracted */
	expectedHighlights: z.array(ExpectedHighlightSchema).min(1),
	/** Highlights that should NOT be extracted (negative examples) */
	forbiddenHighlights: z.array(z.string()).optional(),
	/** Minimum number of highlights expected */
	minHighlights: z.number().min(1).default(1),
	/** Maximum number of highlights expected */
	maxHighlights: z.number().optional(),
	/** Tags that should appear in suggestions */
	expectedDocumentTags: z.array(z.string()).optional(),
	/** Whether this test is enabled */
	enabled: z.boolean().default(true),
	/** Creation timestamp */
	createdAt: z.coerce.date().optional(),
	/** Last update timestamp */
	updatedAt: z.coerce.date().optional(),
});

export type ProposalTestCase = z.infer<typeof ProposalTestCaseSchema>;

/**
 * Expected citation in an answer evaluation
 */
export const ExpectedCitationSchema = z.object({
	/** Text snippet that should be cited */
	text: z.string(),
	/** Source document this should come from */
	sourceId: z.string(),
	/** Whether this citation is required */
	required: z.boolean().default(true),
});

export type ExpectedCitation = z.infer<typeof ExpectedCitationSchema>;

/**
 * Test case for answer (Q&A) evaluation
 */
export const AnswerTestCaseSchema = z.object({
	/** Unique identifier */
	id: z.string(),
	/** Human-readable name */
	name: z.string(),
	/** Description */
	description: z.string().optional(),
	/** Test category */
	category: z.enum([
		"factual",
		"synthesis",
		"comparison",
		"explanation",
		"edge_case",
		"multi_source",
	]),
	/** The question being asked */
	question: z.string(),
	/** Context documents available for answering */
	contexts: z.array(
		z.object({
			id: z.string(),
			text: z.string(),
			source: z.string(),
			sourceUrl: z.string().nullable().optional(),
		}),
	),
	/** Expected key points in the answer */
	expectedKeyPoints: z.array(z.string()).min(1),
	/** Phrases/facts that must NOT appear (hallucination check) */
	forbiddenContent: z.array(z.string()).optional(),
	/** Expected citations */
	expectedCitations: z.array(ExpectedCitationSchema).optional(),
	/** Minimum citations expected */
	minCitations: z.number().min(0).default(1),
	/** Expected follow-up questions */
	expectedFollowUps: z.array(z.string()).optional(),
	/** Golden answer for comparison (if available) */
	goldenAnswer: z.string().optional(),
	/** Whether enabled */
	enabled: z.boolean().default(true),
	/** Timestamps */
	createdAt: z.coerce.date().optional(),
	updatedAt: z.coerce.date().optional(),
});

export type AnswerTestCase = z.infer<typeof AnswerTestCaseSchema>;

/**
 * Evaluation category for synthesis-layer quality gates
 */
export const SynthesisEvaluationCategorySchema = z.enum([
	"source_profile_classification",
	"gap_detection",
	"claim_extraction",
	"evidence_linking",
	"topic_page_correctness",
	"tension_preservation",
]);

export type SynthesisEvaluationCategory = z.infer<typeof SynthesisEvaluationCategorySchema>;

/**
 * Test case for synthesis-layer snapshot evaluation
 */
export const SynthesisTestCaseSchema = z.object({
	/** Unique identifier */
	id: z.string(),
	/** Human-readable name */
	name: z.string(),
	/** Description */
	description: z.string().optional(),
	/** Synthesis quality area */
	category: SynthesisEvaluationCategorySchema,
	/** Minimum passing score for this check */
	threshold: z.number().min(0).max(1).default(1),
	/** Whether enabled */
	enabled: z.boolean().default(true),
	/** Timestamps */
	createdAt: z.coerce.date().optional(),
	updatedAt: z.coerce.date().optional(),
});

export type SynthesisTestCase = z.infer<typeof SynthesisTestCaseSchema>;

// =============================================================================
// Evaluation Result Schemas
// =============================================================================

/**
 * Result of evaluating a single highlight candidate
 */
export const HighlightEvalResultSchema = z.object({
	/** The generated highlight text */
	generatedText: z.string(),
	/** Whether it matched an expected highlight */
	matched: z.boolean(),
	/** The expected highlight it matched (if any) */
	matchedExpected: ExpectedHighlightSchema.optional(),
	/** Match type */
	matchType: z.enum(["exact", "fuzzy", "partial", "none"]),
	/** Similarity score (0-1) */
	similarity: z.number().min(0).max(1),
	/** Whether it was verbatim (found in source) */
	isVerbatim: z.boolean(),
	/** Tag match score (how many expected tags were suggested) */
	tagMatchScore: z.number().min(0).max(1).optional(),
	/** Concept match score */
	conceptMatchScore: z.number().min(0).max(1).optional(),
});

export type HighlightEvalResult = z.infer<typeof HighlightEvalResultSchema>;

/**
 * Result of proposal (highlight extraction) evaluation
 */
export const ProposalEvalResultSchema = z.object({
	/** Test case ID */
	testCaseId: z.string(),
	/** Timestamp */
	timestamp: z.coerce.date(),
	/** Model used */
	model: z.string(),
	/** Duration in ms */
	durationMs: z.number(),
	/** Token usage */
	usage: z.object({
		promptTokens: z.number(),
		completionTokens: z.number(),
		totalTokens: z.number(),
		cost: z.number().optional(),
	}),
	/** Per-highlight evaluation */
	highlightResults: z.array(HighlightEvalResultSchema),
	/** Metrics */
	metrics: z.object({
		/** % of required expected highlights found */
		recall: z.number().min(0).max(1),
		/** % of generated highlights that matched expected */
		precision: z.number().min(0).max(1),
		/** F1 score */
		f1Score: z.number().min(0).max(1),
		/** % of generated highlights that were verbatim */
		verbatimCompliance: z.number().min(0).max(1),
		/** % of forbidden highlights that were (incorrectly) generated */
		forbiddenViolations: z.number().min(0).max(1),
		/** Average tag match score across highlights */
		avgTagMatchScore: z.number().min(0).max(1).optional(),
		/** Average concept match score */
		avgConceptMatchScore: z.number().min(0).max(1).optional(),
	}),
	/** Number of highlights generated */
	highlightsGenerated: z.number(),
	/** Number of valid verbatim highlights */
	validHighlights: z.number(),
	/** Number of invalid (non-verbatim) highlights */
	invalidHighlights: z.number(),
	/** Whether overall test passed */
	passed: z.boolean(),
	/** Failure reasons if not passed */
	failureReasons: z.array(z.string()).optional(),
	/** Raw LLM response (for debugging) */
	rawResponse: z.unknown().optional(),
});

export type ProposalEvalResult = z.infer<typeof ProposalEvalResultSchema>;

/**
 * Result of evaluating an answer
 */
export const AnswerEvalResultSchema = z.object({
	/** Test case ID */
	testCaseId: z.string(),
	/** Timestamp */
	timestamp: z.coerce.date(),
	/** Model used */
	model: z.string(),
	/** Duration in ms */
	durationMs: z.number(),
	/** Token usage */
	usage: z.object({
		promptTokens: z.number(),
		completionTokens: z.number(),
		totalTokens: z.number(),
		cost: z.number().optional(),
	}),
	/** The generated answer */
	generatedAnswer: z.string(),
	/** Metrics */
	metrics: z.object({
		/** % of expected key points covered */
		keyPointCoverage: z.number().min(0).max(1),
		/** % of expected citations included */
		citationCoverage: z.number().min(0).max(1),
		/** Number of citations provided */
		citationCount: z.number(),
		/** Whether any forbidden content appeared */
		hasForbiddenContent: z.boolean(),
		/** Forbidden phrases that appeared */
		forbiddenMatches: z.array(z.string()).optional(),
		/** Similarity to golden answer (if available) */
		goldenSimilarity: z.number().min(0).max(1).optional(),
		/** Confidence score from LLM */
		confidence: z.number().min(0).max(1),
		/** % of expected follow-ups suggested */
		followUpCoverage: z.number().min(0).max(1).optional(),
	}),
	/** Per-key-point match status */
	keyPointMatches: z.array(
		z.object({
			keyPoint: z.string(),
			found: z.boolean(),
			matchedSnippet: z.string().optional(),
		}),
	),
	/** Per-citation evaluation */
	citationResults: z
		.array(
			z.object({
				expectedText: z.string(),
				found: z.boolean(),
				generatedCitation: z.string().optional(),
			}),
		)
		.optional(),
	/** Whether test passed */
	passed: z.boolean(),
	/** Failure reasons */
	failureReasons: z.array(z.string()).optional(),
	/** Raw response for debugging */
	rawResponse: z.unknown().optional(),
});

export type AnswerEvalResult = z.infer<typeof AnswerEvalResultSchema>;

/**
 * Result of evaluating one synthesis-layer quality check
 */
export const SynthesisEvalResultSchema = z.object({
	/** Test case ID */
	testCaseId: z.string(),
	/** Timestamp */
	timestamp: z.coerce.date(),
	/** Model or snapshot label used for evaluation */
	model: z.string(),
	/** Duration in ms */
	durationMs: z.number(),
	/** Synthesis quality category */
	category: SynthesisEvaluationCategorySchema,
	/** Score for the category */
	score: z.number().min(0).max(1),
	/** Minimum passing score */
	threshold: z.number().min(0).max(1),
	/** Number of evaluated objects */
	itemsEvaluated: z.number().min(0),
	/** Whether overall test passed */
	passed: z.boolean(),
	/** Failure reasons if not passed */
	failureReasons: z.array(z.string()).optional(),
	/** Additional category-specific metrics */
	metrics: z.record(z.string(), z.number()).default({}),
	/** Raw evidence for debugging */
	rawSnapshot: z.unknown().optional(),
});

export type SynthesisEvalResult = z.infer<typeof SynthesisEvalResultSchema>;

// =============================================================================
// Aggregate Metrics Schemas
// =============================================================================

/**
 * Aggregate metrics across multiple test runs
 */
export const AggregateMetricsSchema = z.object({
	/** Total test cases run */
	totalTests: z.number(),
	/** Tests passed */
	passed: z.number(),
	/** Tests failed */
	failed: z.number(),
	/** Pass rate */
	passRate: z.number().min(0).max(1),
	/** Average metrics (for proposals) */
	proposalMetrics: z
		.object({
			avgRecall: z.number().min(0).max(1),
			avgPrecision: z.number().min(0).max(1),
			avgF1: z.number().min(0).max(1),
			avgVerbatimCompliance: z.number().min(0).max(1),
			forbiddenViolationRate: z.number().min(0).max(1),
		})
		.optional(),
	/** Average metrics (for answers) */
	answerMetrics: z
		.object({
			avgKeyPointCoverage: z.number().min(0).max(1),
			avgCitationCoverage: z.number().min(0).max(1),
			avgCitationCount: z.number(),
			hallucinationRate: z.number().min(0).max(1),
			avgConfidence: z.number().min(0).max(1),
		})
		.optional(),
	/** Timing stats */
	timing: z.object({
		totalDurationMs: z.number(),
		avgDurationMs: z.number(),
		minDurationMs: z.number(),
		maxDurationMs: z.number(),
	}),
	/** Token usage stats */
	usage: z.object({
		totalTokens: z.number(),
		avgTokensPerTest: z.number(),
		estimatedCost: z.number().optional(),
	}),
	/** Model used */
	model: z.string(),
	/** Run timestamp */
	timestamp: z.coerce.date(),
});

export type AggregateMetrics = z.infer<typeof AggregateMetricsSchema>;

// =============================================================================
// Test Suite Schema
// =============================================================================

/**
 * A collection of test cases
 */
export const TestSuiteSchema = z.object({
	/** Suite identifier */
	id: z.string(),
	/** Suite name */
	name: z.string(),
	/** Description */
	description: z.string().optional(),
	/** Version */
	version: z.string().default("1.0.0"),
	/** Proposal test cases */
	proposalTests: z.array(ProposalTestCaseSchema).default([]),
	/** Answer test cases */
	answerTests: z.array(AnswerTestCaseSchema).default([]),
	/** Synthesis-layer test cases */
	synthesisTests: z.array(SynthesisTestCaseSchema).default([]),
	/** Created timestamp */
	createdAt: z.coerce.date(),
	/** Updated timestamp */
	updatedAt: z.coerce.date(),
});

export type TestSuite = z.infer<typeof TestSuiteSchema>;

// =============================================================================
// Evaluation Run Schema
// =============================================================================

/**
 * A complete evaluation run
 */
export const EvaluationRunSchema = z.object({
	/** Run ID */
	id: z.string(),
	/** Suite ID */
	suiteId: z.string(),
	/** Model evaluated */
	model: z.string(),
	/** Start time */
	startedAt: z.coerce.date(),
	/** End time */
	completedAt: z.coerce.date().optional(),
	/** Status */
	status: z.enum(["running", "completed", "failed", "cancelled"]),
	/** Proposal results */
	proposalResults: z.array(ProposalEvalResultSchema).default([]),
	/** Answer results */
	answerResults: z.array(AnswerEvalResultSchema).default([]),
	/** Synthesis-layer results */
	synthesisResults: z.array(SynthesisEvalResultSchema).default([]),
	/** Aggregate metrics */
	aggregateMetrics: AggregateMetricsSchema.optional(),
	/** Error message if failed */
	error: z.string().optional(),
});

export type EvaluationRun = z.infer<typeof EvaluationRunSchema>;
