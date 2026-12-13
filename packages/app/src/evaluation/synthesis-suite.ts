/**
 * Knowledge Synthesis Evaluation Suite
 *
 * Evaluates already-produced synthesis objects for plan-level quality gates.
 * The runner stores results in the shared evaluation repository so snapshot
 * evaluations have the same audit path as LLM answer/proposal evals.
 */

import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import type { EvalRepoError, IEvalRepository } from "./repository.ts";
import type {
	AggregateMetrics,
	EvaluationRun,
	SynthesisEvalResult,
	SynthesisEvaluationCategory,
	SynthesisTestCase,
	TestSuite,
} from "./schemas.ts";

const SUITE_ID = "knowledge-synthesis-hardening";
const DEFAULT_MODEL_LABEL = "synthesis-snapshot";

export interface SynthesisEvaluationSnapshot {
	readonly sourceProfileClassifications: readonly SourceProfileClassificationEvaluationItem[];
	readonly gapDetections: readonly GapDetectionEvaluationItem[];
	readonly claimExtractions: readonly ClaimExtractionEvaluationItem[];
	readonly evidenceLinks: readonly EvidenceLinkEvaluationItem[];
	readonly topicPages: readonly TopicPageCorrectnessEvaluationItem[];
	readonly tensions: readonly TensionPreservationEvaluationItem[];
}

export interface SourceProfileClassificationEvaluationItem {
	readonly sourceProfileId: string;
	readonly expectedCompleteness?: string;
	readonly actualCompleteness?: string;
	readonly expectedClaimPolicy?: string;
	readonly actualClaimPolicy?: string;
	readonly expectedOrigin?: string;
	readonly actualOrigin?: string;
	readonly expectedCanUseForSynthesis?: boolean;
	readonly actualCanUseForSynthesis?: boolean;
}

export interface GapDetectionEvaluationItem {
	readonly sourceProfileId: string;
	readonly expectedGapTypes: readonly string[];
	readonly actualGapTypes: readonly string[];
}

export interface ClaimExtractionEvaluationItem {
	readonly claimId: string;
	readonly statement: string;
	readonly confidence: number;
	readonly evidenceCount: number;
	readonly expectedMinimumEvidence?: number;
}

export interface EvidenceLinkEvaluationItem {
	readonly objectId: string;
	readonly objectType: "claim" | "insight" | "topic_page_key_point";
	readonly requiredEvidenceIds: readonly string[];
	readonly linkedEvidenceIds: readonly string[];
}

export interface TopicPageCorrectnessEvaluationItem {
	readonly topicPageId: string;
	readonly keyPoints: readonly {
		readonly text: string;
		readonly claimIds: readonly string[];
		readonly evidenceIds: readonly string[];
	}[];
	readonly availableClaimIds: readonly string[];
	readonly availableEvidenceIds: readonly string[];
	readonly sourceQualityWarnings?: readonly string[];
}

export interface TensionPreservationEvaluationItem {
	readonly insightId: string;
	readonly tensionKind: string | null;
	readonly frameA: string | null;
	readonly frameB: string | null;
	readonly evidenceCount: number;
	readonly preservedInTopicPage: boolean;
}

export interface SynthesisEvaluationSuiteResult {
	readonly run: EvaluationRun;
	readonly results: readonly SynthesisEvalResult[];
	readonly summary: SynthesisEvaluationRunSummary;
}

export interface SynthesisEvaluationRunSummary {
	readonly totalChecks: number;
	readonly passed: number;
	readonly failed: number;
	readonly passRate: number;
	readonly categoryScores: Record<SynthesisEvaluationCategory, number>;
}

export interface SynthesisEvaluationRunnerInput {
	readonly snapshot: SynthesisEvaluationSnapshot;
	readonly model?: string;
	readonly now?: Date;
}

export interface SynthesisEvaluationRunnerDeps {
	readonly repository: IEvalRepository;
}

interface CategoryEvaluation {
	readonly category: SynthesisEvaluationCategory;
	readonly score: number;
	readonly itemsEvaluated: number;
	readonly metrics: Record<string, number>;
	readonly failureReasons: readonly string[];
}

export function createSynthesisEvaluationSuite(now: Date = new Date()): TestSuite {
	const tests: SynthesisTestCase[] = [
		{
			id: "source-profile-classification",
			name: "Source Profile classification",
			description:
				"Source Profile origin, completeness, policy, and synthesis eligibility match expected policy.",
			category: "source_profile_classification",
			threshold: 1,
			enabled: true,
			createdAt: now,
			updatedAt: now,
		},
		{
			id: "gap-detection",
			name: "Gap detection",
			description: "Expected missing-material gaps are present in the Gap Queue.",
			category: "gap_detection",
			threshold: 1,
			enabled: true,
			createdAt: now,
			updatedAt: now,
		},
		{
			id: "claim-extraction",
			name: "Claim extraction",
			description: "Claims are non-empty, confidently scored, and evidence-backed.",
			category: "claim_extraction",
			threshold: 0.95,
			enabled: true,
			createdAt: now,
			updatedAt: now,
		},
		{
			id: "evidence-linking",
			name: "Evidence linking",
			description:
				"Claims, Insights, and Topic Page key points link to their required Evidence records.",
			category: "evidence_linking",
			threshold: 1,
			enabled: true,
			createdAt: now,
			updatedAt: now,
		},
		{
			id: "topic-page-correctness",
			name: "Topic Page correctness",
			description: "Topic Page key points cite available Claims and Evidence.",
			category: "topic_page_correctness",
			threshold: 1,
			enabled: true,
			createdAt: now,
			updatedAt: now,
		},
		{
			id: "tension-preservation",
			name: "Tension preservation",
			description: "Tensions retain both frames, evidence, and Topic Page visibility.",
			category: "tension_preservation",
			threshold: 1,
			enabled: true,
			createdAt: now,
			updatedAt: now,
		},
	];

	return {
		id: SUITE_ID,
		name: "Knowledge Synthesis Hardening",
		description:
			"Plan-level checks for Source Profiles, Gap Queue, Claims, Evidence, Topic Pages, and Tensions.",
		version: "1.0.0",
		proposalTests: [],
		answerTests: [],
		synthesisTests: tests,
		createdAt: now,
		updatedAt: now,
	};
}

export async function runSynthesisEvaluationSuite(
	input: SynthesisEvaluationRunnerInput,
	deps: SynthesisEvaluationRunnerDeps,
): Promise<Result<SynthesisEvaluationSuiteResult, EvalRepoError>> {
	const now = input.now ?? new Date();
	const model = input.model ?? DEFAULT_MODEL_LABEL;
	const suite = createSynthesisEvaluationSuite(now);
	const suiteResult = deps.repository.upsertSuite(suite);
	if (isErr(suiteResult)) return suiteResult;

	const runResult = deps.repository.createRun(suite.id, model);
	if (isErr(runResult)) return runResult;

	const results = suite.synthesisTests
		.filter((test) => test.enabled)
		.map((test) => buildSynthesisResult(test, input.snapshot, model, now));
	const aggregateMetrics = buildAggregateMetrics(results, model, now);
	const run: EvaluationRun = {
		...runResult.value,
		completedAt: now,
		status: "completed",
		synthesisResults: results,
		aggregateMetrics,
	};

	const updateResult = deps.repository.updateRun(run);
	if (isErr(updateResult)) return err(updateResult.error);

	return ok({
		run,
		results,
		summary: summarizeResults(results),
	});
}

function buildSynthesisResult(
	test: SynthesisTestCase,
	snapshot: SynthesisEvaluationSnapshot,
	model: string,
	now: Date,
): SynthesisEvalResult {
	const startedAt = Date.now();
	const evaluation = evaluateCategory(test.category, snapshot);
	const passed = evaluation.score >= test.threshold && evaluation.failureReasons.length === 0;
	const durationMs = Math.max(0, Date.now() - startedAt);

	return {
		testCaseId: test.id,
		timestamp: now,
		model,
		durationMs,
		category: test.category,
		score: evaluation.score,
		threshold: test.threshold,
		itemsEvaluated: evaluation.itemsEvaluated,
		passed,
		failureReasons:
			evaluation.failureReasons.length > 0 ? [...evaluation.failureReasons] : undefined,
		metrics: evaluation.metrics,
		rawSnapshot: undefined,
	};
}

function evaluateCategory(
	category: SynthesisEvaluationCategory,
	snapshot: SynthesisEvaluationSnapshot,
): CategoryEvaluation {
	switch (category) {
		case "source_profile_classification":
			return evaluateSourceProfiles(snapshot.sourceProfileClassifications);
		case "gap_detection":
			return evaluateGaps(snapshot.gapDetections);
		case "claim_extraction":
			return evaluateClaims(snapshot.claimExtractions);
		case "evidence_linking":
			return evaluateEvidenceLinks(snapshot.evidenceLinks);
		case "topic_page_correctness":
			return evaluateTopicPages(snapshot.topicPages);
		case "tension_preservation":
			return evaluateTensions(snapshot.tensions);
	}
}

function evaluateSourceProfiles(
	items: readonly SourceProfileClassificationEvaluationItem[],
): CategoryEvaluation {
	if (items.length === 0) {
		return emptyEvaluation("source_profile_classification", "No Source Profiles were evaluated.");
	}

	let checks = 0;
	let matches = 0;
	const failures: string[] = [];

	for (const item of items) {
		const result = evaluateSourceProfileItem(item);
		checks += result.checks;
		matches += result.matches;
		failures.push(...result.failures);
	}

	return {
		category: "source_profile_classification",
		score: ratio(matches, checks),
		itemsEvaluated: items.length,
		metrics: { checks, matches },
		failureReasons: failures,
	};
}

function evaluateSourceProfileItem(item: SourceProfileClassificationEvaluationItem): {
	readonly checks: number;
	readonly matches: number;
	readonly failures: readonly string[];
} {
	const checks = [
		evaluateExpectedValue(
			item.sourceProfileId,
			"completeness",
			item.expectedCompleteness,
			item.actualCompleteness,
		),
		evaluateExpectedValue(
			item.sourceProfileId,
			"claim policy",
			item.expectedClaimPolicy,
			item.actualClaimPolicy,
		),
		evaluateExpectedValue(item.sourceProfileId, "origin", item.expectedOrigin, item.actualOrigin),
		evaluateExpectedValue(
			item.sourceProfileId,
			"synthesis eligibility",
			item.expectedCanUseForSynthesis,
			item.actualCanUseForSynthesis,
		),
	].filter((check): check is SourceProfileCheckResult => check !== null);

	return {
		checks: checks.length,
		matches: checks.filter((check) => check.matches).length,
		failures: checks.flatMap((check) =>
			check.failureReason === undefined ? [] : [check.failureReason],
		),
	};
}

interface SourceProfileCheckResult {
	readonly matches: boolean;
	readonly failureReason?: string;
}

function evaluateExpectedValue<T extends string | boolean>(
	sourceProfileId: string,
	label: string,
	expected: T | undefined,
	actual: T | undefined,
): SourceProfileCheckResult | null {
	if (expected === undefined) return null;
	if (expected === actual) return { matches: true };
	return {
		matches: false,
		failureReason: `${sourceProfileId} ${label} expected ${String(expected)} but saw ${actual === undefined ? "missing" : String(actual)}.`,
	};
}

function evaluateGaps(items: readonly GapDetectionEvaluationItem[]): CategoryEvaluation {
	if (items.length === 0) {
		return emptyEvaluation("gap_detection", "No Gap Queue expectations were evaluated.");
	}

	let expected = 0;
	let matched = 0;
	const failures: string[] = [];

	for (const item of items) {
		const actual = new Set(item.actualGapTypes);
		for (const gapType of item.expectedGapTypes) {
			expected += 1;
			if (actual.has(gapType)) {
				matched += 1;
			} else {
				failures.push(`${item.sourceProfileId} is missing expected Gap Queue item ${gapType}.`);
			}
		}
	}

	return {
		category: "gap_detection",
		score: ratio(matched, expected),
		itemsEvaluated: items.length,
		metrics: { expected, matched },
		failureReasons: failures,
	};
}

function evaluateClaims(items: readonly ClaimExtractionEvaluationItem[]): CategoryEvaluation {
	if (items.length === 0) {
		return emptyEvaluation("claim_extraction", "No Claims were evaluated.");
	}

	let valid = 0;
	const failures: string[] = [];

	for (const item of items) {
		const requiredEvidence = item.expectedMinimumEvidence ?? 1;
		const itemFailures: string[] = [];
		if (item.statement.trim().length === 0) itemFailures.push("empty statement");
		if (item.confidence < 0 || item.confidence > 1) itemFailures.push("invalid confidence");
		if (item.evidenceCount < requiredEvidence) {
			itemFailures.push(`needs ${requiredEvidence} Evidence records but has ${item.evidenceCount}`);
		}

		if (itemFailures.length === 0) {
			valid += 1;
		} else {
			failures.push(`${item.claimId}: ${itemFailures.join(", ")}.`);
		}
	}

	return {
		category: "claim_extraction",
		score: ratio(valid, items.length),
		itemsEvaluated: items.length,
		metrics: { validClaims: valid, totalClaims: items.length },
		failureReasons: failures,
	};
}

function evaluateEvidenceLinks(items: readonly EvidenceLinkEvaluationItem[]): CategoryEvaluation {
	if (items.length === 0) {
		return emptyEvaluation("evidence_linking", "No Evidence links were evaluated.");
	}

	let required = 0;
	let linked = 0;
	const failures: string[] = [];

	for (const item of items) {
		const linkedIds = new Set(item.linkedEvidenceIds);
		for (const evidenceId of item.requiredEvidenceIds) {
			required += 1;
			if (linkedIds.has(evidenceId)) {
				linked += 1;
			} else {
				failures.push(`${item.objectType} ${item.objectId} is missing Evidence ${evidenceId}.`);
			}
		}
	}

	return {
		category: "evidence_linking",
		score: ratio(linked, required),
		itemsEvaluated: items.length,
		metrics: { requiredLinks: required, linked },
		failureReasons: failures,
	};
}

function evaluateTopicPages(
	items: readonly TopicPageCorrectnessEvaluationItem[],
): CategoryEvaluation {
	if (items.length === 0) {
		return emptyEvaluation("topic_page_correctness", "No Topic Pages were evaluated.");
	}

	let keyPoints = 0;
	let valid = 0;
	const failures: string[] = [];

	for (const item of items) {
		const claimIds = new Set(item.availableClaimIds);
		const evidenceIds = new Set(item.availableEvidenceIds);
		if (item.keyPoints.length === 0) {
			failures.push(`${item.topicPageId} has no key points.`);
			continue;
		}

		for (const point of item.keyPoints) {
			keyPoints += 1;
			const missingClaims = point.claimIds.filter((claimId) => !claimIds.has(claimId));
			const missingEvidence = point.evidenceIds.filter(
				(evidenceId) => !evidenceIds.has(evidenceId),
			);
			const pointIsValid =
				point.text.trim().length > 0 &&
				point.claimIds.length > 0 &&
				point.evidenceIds.length > 0 &&
				missingClaims.length === 0 &&
				missingEvidence.length === 0;

			if (pointIsValid) {
				valid += 1;
			} else {
				failures.push(
					`${item.topicPageId} key point "${truncate(point.text)}" has missing Claims [${missingClaims.join(", ")}] or Evidence [${missingEvidence.join(", ")}].`,
				);
			}
		}
	}

	return {
		category: "topic_page_correctness",
		score: ratio(valid, keyPoints),
		itemsEvaluated: items.length,
		metrics: { keyPoints, validKeyPoints: valid },
		failureReasons: failures,
	};
}

function evaluateTensions(items: readonly TensionPreservationEvaluationItem[]): CategoryEvaluation {
	if (items.length === 0) {
		return emptyEvaluation("tension_preservation", "No Tensions were evaluated.");
	}

	let preserved = 0;
	const failures: string[] = [];

	for (const item of items) {
		const itemFailures = getTensionFailures(item);

		if (itemFailures.length === 0) {
			preserved += 1;
		} else {
			failures.push(`${item.insightId}: ${itemFailures.join(", ")}.`);
		}
	}

	return {
		category: "tension_preservation",
		score: ratio(preserved, items.length),
		itemsEvaluated: items.length,
		metrics: { tensions: items.length, preserved },
		failureReasons: failures,
	};
}

function getTensionFailures(item: TensionPreservationEvaluationItem): readonly string[] {
	const failures: string[] = [];
	if (item.tensionKind === null) failures.push("missing tension kind");
	if (isBlank(item.frameA)) failures.push("missing Frame A");
	if (isBlank(item.frameB)) failures.push("missing Frame B");
	if (item.evidenceCount < 1) failures.push("missing Evidence");
	if (!item.preservedInTopicPage) failures.push("not visible in a Topic Page");
	return failures;
}

function emptyEvaluation(
	category: SynthesisEvaluationCategory,
	reason: string,
): CategoryEvaluation {
	return {
		category,
		score: 0,
		itemsEvaluated: 0,
		metrics: {},
		failureReasons: [reason],
	};
}

function buildAggregateMetrics(
	results: readonly SynthesisEvalResult[],
	model: string,
	now: Date,
): AggregateMetrics {
	const passed = results.filter((result) => result.passed).length;
	const durations = results.map((result) => result.durationMs);
	return {
		totalTests: results.length,
		passed,
		failed: results.length - passed,
		passRate: ratio(passed, results.length),
		timing: {
			totalDurationMs: sum(durations),
			avgDurationMs: average(durations),
			minDurationMs: durations.length > 0 ? Math.min(...durations) : 0,
			maxDurationMs: durations.length > 0 ? Math.max(...durations) : 0,
		},
		usage: {
			totalTokens: 0,
			avgTokensPerTest: 0,
			estimatedCost: undefined,
		},
		model,
		timestamp: now,
	};
}

function summarizeResults(results: readonly SynthesisEvalResult[]): SynthesisEvaluationRunSummary {
	const passed = results.filter((result) => result.passed).length;
	const categoryScores = {} as Record<SynthesisEvaluationCategory, number>;
	for (const result of results) {
		categoryScores[result.category] = result.score;
	}

	return {
		totalChecks: results.length,
		passed,
		failed: results.length - passed,
		passRate: ratio(passed, results.length),
		categoryScores,
	};
}

function ratio(numerator: number, denominator: number): number {
	if (denominator <= 0) return 0;
	return Math.min(1, Math.max(0, numerator / denominator));
}

function average(values: readonly number[]): number {
	if (values.length === 0) return 0;
	return sum(values) / values.length;
}

function sum(values: readonly number[]): number {
	return values.reduce((total, value) => total + value, 0);
}

function truncate(value: string): string {
	return value.length <= 80 ? value : `${value.slice(0, 77)}...`;
}

function isBlank(value: string | null): boolean {
	return value === null || value.trim().length === 0;
}
