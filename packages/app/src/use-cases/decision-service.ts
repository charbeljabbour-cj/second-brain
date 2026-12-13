/**
 * Decision Service
 *
 * Shared structured LLM decision layer for automation touchpoints that need
 * semantic judgment rather than deterministic routing alone.
 */

import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import { z } from "zod";
import type { ILLMClient, JSONSchema, LLMJSONResponse, LLMModel, LLMUsage } from "../ports/llm.ts";
import type {
	DecisionRecord,
	DecisionStatus,
	DecisionType,
	IAiModelSettingsRepository,
	IDecisionRecordRepository,
	NewDecisionRecord,
} from "../ports/repositories.ts";
import { resolveAiModelForTask } from "./ai-model-settings.ts";

export interface DecisionServiceDeps {
	readonly llmClient: ILLMClient;
	readonly decisionRecordRepo: IDecisionRecordRepository;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
}

export interface DecisionExecutionContext {
	readonly documentId?: string;
	readonly runId?: string;
	readonly correlationId?: string;
}

export interface SourceProfileClassificationDecisionInput {
	readonly title: string;
	readonly url?: string | null;
	readonly category?: string | null;
	readonly modality?: string | null;
	readonly originHint?: string | null;
	readonly contentAvailable: boolean;
	readonly htmlAvailable: boolean;
	readonly contentCharacters?: number;
	readonly htmlTextCharacters?: number;
	readonly wordCount?: number | null;
	readonly transcriptAvailable?: boolean;
	readonly summaryAvailable?: boolean;
	readonly tags?: readonly string[];
	readonly missingMaterial?: readonly string[];
}

export interface GapQueueRoutingDecisionInput {
	readonly gapType: string;
	readonly reason: string;
	readonly sourceOrigin: string;
	readonly sourceCompleteness: string;
	readonly missingMaterial: readonly string[];
	readonly runAttempts: number;
	readonly accessSignals?: readonly string[];
}

export interface ConceptCanonicalizationDecisionInput {
	readonly conceptLabel: string;
	readonly conceptSummary?: string;
	readonly documentTitle?: string;
	readonly evidenceSnippets: readonly string[];
	readonly candidateConcepts: readonly {
		readonly id: string;
		readonly label: string;
		readonly summary?: string;
		readonly aliases?: readonly string[];
	}[];
}

export interface TopicAnchorResolutionDecisionInput {
	readonly topicTitle: string;
	readonly topicSummary: string;
	readonly evidenceCount: number;
	readonly sourceCount: number;
	readonly claimSummaries: readonly string[];
}

export interface TopicVariantResolutionDecisionInput {
	readonly observedTopicTitle: string;
	readonly observedTopicSummary: string;
	readonly contextSnippets: readonly string[];
	readonly candidateAnchors: readonly {
		readonly id: string;
		readonly title: string;
		readonly summary?: string;
		readonly aliases?: readonly string[];
		readonly relationEvidence?: readonly string[];
	}[];
}

export interface TopicPageRefreshMaterialityDecisionInput {
	readonly topicTitle: string;
	readonly previousSummary: string;
	readonly newClaimSummaries: readonly string[];
	readonly newInsightSummaries: readonly string[];
	readonly staleReason?: string | null;
	readonly previousUpdatedAt?: string | null;
}

export interface CreatorGroundingRiskDecisionInput {
	readonly generationBatchId?: string;
	readonly targetPlatform: string;
	readonly draftPurpose: string;
	readonly sourceStrengthBucket: string;
	readonly sourceBackedClaims: readonly string[];
	readonly speculativeClaims: readonly string[];
	readonly groundingWarnings: readonly string[];
}

export type DecisionInputByType = {
	readonly [Type in DecisionType]: DecisionInputForType<Type>;
};

type DecisionInputForType<T extends DecisionType> = T extends "source_profile_classification"
	? SourceProfileClassificationDecisionInput
	: T extends "gap_queue_routing"
		? GapQueueRoutingDecisionInput
		: T extends "concept_canonicalization"
			? ConceptCanonicalizationDecisionInput
			: T extends "topic_anchor_resolution"
				? TopicAnchorResolutionDecisionInput
				: T extends "topic_variant_resolution"
					? TopicVariantResolutionDecisionInput
					: T extends "topic_page_refresh_materiality"
						? TopicPageRefreshMaterialityDecisionInput
						: T extends "creator_grounding_risk"
							? CreatorGroundingRiskDecisionInput
							: never;

const baseDecisionSchema = {
	confidence: z.number().min(0).max(1),
	rationale: z.string().min(1).max(1600),
};

const sourceProfileClassificationOutputSchema = z.object({
	...baseDecisionSchema,
	origin: z.enum([
		"reader",
		"readwise",
		"book_highlights",
		"upload",
		"url",
		"podcast",
		"video",
		"chatgpt_to_readwise",
		"future_connector",
		"unknown",
	]),
	completeness: z.enum([
		"complete",
		"partial",
		"transcript_only",
		"metadata_only",
		"missing_source",
	]),
	trust: z.enum(["high_intent", "standard", "limited", "unknown"]),
	claimPolicy: z.enum([
		"full_synthesis",
		"limited_synthesis",
		"metadata_only",
		"no_claims",
		"unknown",
	]),
	shouldProceedToSynthesis: z.boolean(),
	missingMaterial: z.array(z.string()).max(10),
	recoveryGapTypes: z.array(z.string()).max(10),
});

const gapQueueRoutingOutputSchema = z.object({
	...baseDecisionSchema,
	action: z.enum(["run_executor", "emit_workflow_event", "defer", "manual_blocker"]),
	automationSafety: z.enum(["auto_runnable", "manual_required", "blocked"]),
	executor: z.string().max(120),
	workflowEventName: z.string().max(160),
	manualBlockerReason: z.string().max(500),
});

const conceptCanonicalizationOutputSchema = z.object({
	...baseDecisionSchema,
	action: z.enum([
		"merge",
		"create",
		"alias",
		"related_to",
		"broader_than",
		"narrower_than",
		"contradicts",
		"defer",
	]),
	targetConceptId: z.string().max(255),
	relationLabel: z.string().max(120),
	evidenceSummary: z.string().max(800),
});

const topicAnchorResolutionOutputSchema = z.object({
	...baseDecisionSchema,
	shouldFreeze: z.boolean(),
	canonicalLabel: z.string().min(1).max(180),
	anchorRole: z.enum(["superset_anchor", "narrow_variant", "generic_bucket", "transient_topic"]),
});

const topicVariantResolutionOutputSchema = z.object({
	...baseDecisionSchema,
	relation: z.enum([
		"exact_alias",
		"same_anchor",
		"narrower_variant",
		"broader_anchor",
		"related",
		"distinct",
		"contradicts",
		"defer",
	]),
	anchorTopicId: z.string().max(255),
	canonicalLabel: z.string().max(180),
	relationEvidence: z.string().max(800),
});

const topicPageRefreshMaterialityOutputSchema = z.object({
	...baseDecisionSchema,
	shouldRefresh: z.boolean(),
	materialityScore: z.number().min(0).max(1),
	refreshReason: z.string().max(500),
});

const creatorGroundingRiskOutputSchema = z.object({
	...baseDecisionSchema,
	riskLevel: z.enum(["low", "medium", "high"]),
	approvalRequired: z.boolean(),
	groundingIssues: z.array(z.string()).max(12),
	warnings: z.array(z.string()).max(12),
});

export type DecisionOutputByType = {
	readonly [Type in DecisionType]: DecisionOutputForType<Type>;
};

type DecisionOutputForType<T extends DecisionType> = T extends "source_profile_classification"
	? z.infer<typeof sourceProfileClassificationOutputSchema>
	: T extends "gap_queue_routing"
		? z.infer<typeof gapQueueRoutingOutputSchema>
		: T extends "concept_canonicalization"
			? z.infer<typeof conceptCanonicalizationOutputSchema>
			: T extends "topic_anchor_resolution"
				? z.infer<typeof topicAnchorResolutionOutputSchema>
				: T extends "topic_variant_resolution"
					? z.infer<typeof topicVariantResolutionOutputSchema>
					: T extends "topic_page_refresh_materiality"
						? z.infer<typeof topicPageRefreshMaterialityOutputSchema>
						: T extends "creator_grounding_risk"
							? z.infer<typeof creatorGroundingRiskOutputSchema>
							: never;

export type DecisionOutput<T extends DecisionType> = DecisionOutputForType<T>;

export interface DecisionRunInput<T extends DecisionType> extends DecisionExecutionContext {
	readonly decisionType: T;
	readonly input: DecisionInputByType[T];
}

export interface DecisionRunResult<T extends DecisionType> {
	readonly decisionType: T;
	readonly output: DecisionOutput<T>;
	readonly record: DecisionRecord;
}

export type DecisionServiceErrorCode =
	| "DECISION_UNKNOWN_TYPE"
	| "DECISION_LLM_ERROR"
	| "DECISION_SCHEMA_ERROR"
	| "DECISION_RECORD_ERROR";

export interface DecisionServiceError {
	readonly code: DecisionServiceErrorCode;
	readonly message: string;
	readonly decisionType?: DecisionType;
	readonly cause?: unknown;
}

interface DecisionPromptDefinition<T extends DecisionType> {
	readonly decisionType: T;
	readonly promptVersion: string;
	readonly schemaVersion: string;
	readonly model: LLMModel;
	readonly maxAttempts: number;
	readonly temperature: number;
	readonly outputSchema: z.ZodType<DecisionOutput<T>>;
	readonly jsonSchema: JSONSchema;
	readonly systemPrompt: string;
	readonly buildUserPrompt: (input: DecisionInputByType[T]) => string;
}

type AnyDecisionPromptDefinition = {
	readonly [Type in DecisionType]: DecisionPromptDefinition<Type>;
}[DecisionType];

export async function runDecision<T extends DecisionType>(
	input: DecisionRunInput<T>,
	deps: DecisionServiceDeps,
): Promise<Result<DecisionRunResult<T>, DecisionServiceError>> {
	const definition = getDecisionDefinition(input.decisionType);
	if (definition === undefined) {
		return err({
			code: "DECISION_UNKNOWN_TYPE",
			message: `No Decision Service prompt is registered for ${input.decisionType}.`,
			decisionType: input.decisionType,
		});
	}

	const startedAt = Date.now();
	const inputSummary = summarizeDecisionInput(input.input);

	for (let attempt = 1; attempt <= definition.maxAttempts; attempt++) {
		const llmResult = await callDecisionModel(definition, input, deps);

		if (isErr(llmResult)) {
			if (attempt < definition.maxAttempts) continue;
			return recordLlmFailure(definition, input, deps, {
				inputSummary,
				startedAt,
				errorMessage: llmResult.error.message,
				cause: llmResult.error,
			});
		}

		const validation = definition.outputSchema.safeParse(llmResult.value.data);
		if (!validation.success) {
			return recordSchemaFailure(definition, input, deps, {
				inputSummary,
				startedAt,
				response: llmResult.value,
				validationError: validation.error,
			});
		}

		return recordDecisionSuccess(definition, input, deps, {
			inputSummary,
			startedAt,
			response: llmResult.value,
			output: validation.data as DecisionOutput<T>,
		});
	}

	return err({
		code: "DECISION_LLM_ERROR",
		message: `Decision LLM call failed for ${definition.decisionType}: unknown error`,
		decisionType: definition.decisionType,
	});
}

function getDecisionDefinition<T extends DecisionType>(
	decisionType: T,
): DecisionPromptDefinition<T> | undefined {
	return decisionPromptDefinitions.find((definition) => definition.decisionType === decisionType) as
		| DecisionPromptDefinition<T>
		| undefined;
}

async function callDecisionModel<T extends DecisionType>(
	definition: DecisionPromptDefinition<T>,
	input: DecisionRunInput<T>,
	deps: DecisionServiceDeps,
) {
	const model = await resolveAiModelForTask(definition.decisionType, deps);
	return deps.llmClient.generateJSON<unknown>(
		[
			{ role: "system", content: definition.systemPrompt },
			{ role: "user", content: definition.buildUserPrompt(input.input) },
		],
		{
			model,
			temperature: definition.temperature,
			maxTokens: 1200,
			schema: definition.jsonSchema,
		},
	);
}

async function recordLlmFailure<T extends DecisionType>(
	definition: DecisionPromptDefinition<T>,
	input: DecisionRunInput<T>,
	deps: DecisionServiceDeps,
	context: {
		readonly inputSummary: Record<string, unknown>;
		readonly startedAt: number;
		readonly errorMessage: string;
		readonly cause: unknown;
	},
): Promise<Result<DecisionRunResult<T>, DecisionServiceError>> {
	const model = await resolveAiModelForTask(definition.decisionType, deps);
	const record = await persistDecisionRecord(deps, {
		decisionType: definition.decisionType,
		status: "failed",
		promptVersion: definition.promptVersion,
		modelId: model,
		schemaVersion: definition.schemaVersion,
		inputSummary: context.inputSummary,
		output: null,
		confidence: null,
		rationale: null,
		errorMessage: context.errorMessage,
		latencyMs: Date.now() - context.startedAt,
		...optionalContext(input),
	});
	if (isErr(record)) return record;

	return err({
		code: "DECISION_LLM_ERROR",
		message: `Decision LLM call failed for ${definition.decisionType}: ${context.errorMessage}`,
		decisionType: definition.decisionType,
		cause: context.cause,
	});
}

async function recordSchemaFailure<T extends DecisionType>(
	definition: DecisionPromptDefinition<T>,
	input: DecisionRunInput<T>,
	deps: DecisionServiceDeps,
	context: {
		readonly inputSummary: Record<string, unknown>;
		readonly startedAt: number;
		readonly response: LLMJSONResponse<unknown>;
		readonly validationError: z.ZodError;
	},
): Promise<Result<DecisionRunResult<T>, DecisionServiceError>> {
	const errorMessage = context.validationError.issues
		.map((issue) => `${issue.path.join(".") || "output"}: ${issue.message}`)
		.join("; ");
	const record = await persistDecisionRecord(deps, {
		decisionType: definition.decisionType,
		status: "failed",
		promptVersion: definition.promptVersion,
		modelId: context.response.model,
		schemaVersion: definition.schemaVersion,
		inputSummary: context.inputSummary,
		output: asRecordOrNull(context.response.data),
		confidence: null,
		rationale: null,
		errorMessage,
		latencyMs: Date.now() - context.startedAt,
		...usageFields(context.response.usage),
		...optionalContext(input),
	});
	if (isErr(record)) return record;

	return err({
		code: "DECISION_SCHEMA_ERROR",
		message: `Decision output failed schema validation for ${definition.decisionType}: ${errorMessage}`,
		decisionType: definition.decisionType,
		cause: context.validationError,
	});
}

async function recordDecisionSuccess<T extends DecisionType>(
	definition: DecisionPromptDefinition<T>,
	input: DecisionRunInput<T>,
	deps: DecisionServiceDeps,
	context: {
		readonly inputSummary: Record<string, unknown>;
		readonly startedAt: number;
		readonly response: LLMJSONResponse<unknown>;
		readonly output: DecisionOutput<T>;
	},
): Promise<Result<DecisionRunResult<T>, DecisionServiceError>> {
	const record = await persistDecisionRecord(deps, {
		decisionType: definition.decisionType,
		status: inferDecisionStatus(context.output),
		promptVersion: definition.promptVersion,
		modelId: context.response.model,
		schemaVersion: definition.schemaVersion,
		inputSummary: context.inputSummary,
		output: context.output as Record<string, unknown>,
		confidence: context.output.confidence,
		rationale: context.output.rationale,
		errorMessage: null,
		latencyMs: Date.now() - context.startedAt,
		...usageFields(context.response.usage),
		...optionalContext(input),
	});
	if (isErr(record)) return record;

	return ok({
		decisionType: input.decisionType,
		output: context.output,
		record: record.value,
	});
}

export function getDecisionPromptRegistry(): readonly AnyDecisionPromptDefinition[] {
	return decisionPromptDefinitions;
}

const automationDecisionSystemPrompt = [
	"You are the Decision Service for an automation-first personal knowledge system.",
	"Make semantic routing decisions from the provided evidence only.",
	"Do not invent source facts. Treat missing access, legal restrictions, credentials, and identity ambiguity as hard blockers.",
	"Prefer automation when the source material is sufficient and action is reversible or idempotent.",
	"Use defer only when the system lacks enough evidence to decide safely.",
	"Return compact JSON only, matching the provided schema.",
].join(" ");

const decisionPromptRegistry = {
	sourceProfileClassification: defineDecisionPrompt({
		decisionType: "source_profile_classification",
		promptVersion: "source_profile_classification_v1",
		schemaVersion: "decision_schema_v1",
		model: "gpt-4.1-mini",
		maxAttempts: 2,
		temperature: 0,
		outputSchema: sourceProfileClassificationOutputSchema,
		jsonSchema: objectSchema(
			{
				origin: enumSchema([
					"reader",
					"readwise",
					"book_highlights",
					"upload",
					"url",
					"podcast",
					"video",
					"chatgpt_to_readwise",
					"future_connector",
					"unknown",
				]),
				completeness: enumSchema([
					"complete",
					"partial",
					"transcript_only",
					"metadata_only",
					"missing_source",
				]),
				trust: enumSchema(["high_intent", "standard", "limited", "unknown"]),
				claimPolicy: enumSchema([
					"full_synthesis",
					"limited_synthesis",
					"metadata_only",
					"no_claims",
					"unknown",
				]),
				shouldProceedToSynthesis: { type: "boolean" },
				missingMaterial: stringArraySchema(),
				recoveryGapTypes: stringArraySchema(),
				confidence: numberSchema(),
				rationale: stringSchema(),
			},
			[
				"origin",
				"completeness",
				"trust",
				"claimPolicy",
				"shouldProceedToSynthesis",
				"missingMaterial",
				"recoveryGapTypes",
				"confidence",
				"rationale",
			],
		),
		systemPrompt: automationDecisionSystemPrompt,
		buildUserPrompt: (input) =>
			[
				"Decision: classify source profile and synthesis eligibility.",
				"Criteria:",
				"- Complete Reader text or parsed owned documents can use full synthesis.",
				"- htmlAvailable=true means HTML source material exists; when htmlTextCharacters is substantive, treat it as source text rather than metadata or a preview.",
				"- contentAvailable=false does not negate available HTML source material.",
				"- Partial, transcript-only, or generated descriptions can proceed with explicit limitations.",
				"- Metadata-only or missing source should not synthesize claims, but may create recovery gaps.",
				"- Prefer automated recovery gaps over owner approval unless access, legal, credential, or identity ambiguity blocks automation.",
				`Input JSON: ${JSON.stringify(input)}`,
			].join("\n"),
	}),
	gapQueueRouting: defineDecisionPrompt({
		decisionType: "gap_queue_routing",
		promptVersion: "gap_queue_routing_v1",
		schemaVersion: "decision_schema_v1",
		model: "gpt-4.1-mini",
		maxAttempts: 2,
		temperature: 0,
		outputSchema: gapQueueRoutingOutputSchema,
		jsonSchema: objectSchema(
			{
				action: enumSchema(["run_executor", "emit_workflow_event", "defer", "manual_blocker"]),
				automationSafety: enumSchema(["auto_runnable", "manual_required", "blocked"]),
				executor: stringSchema(),
				workflowEventName: stringSchema(),
				manualBlockerReason: stringSchema(),
				confidence: numberSchema(),
				rationale: stringSchema(),
			},
			[
				"action",
				"automationSafety",
				"executor",
				"workflowEventName",
				"manualBlockerReason",
				"confidence",
				"rationale",
			],
		),
		systemPrompt: automationDecisionSystemPrompt,
		buildUserPrompt: (input) =>
			[
				"Decision: route this Gap Queue item.",
				"Criteria:",
				"- Use run_executor for local idempotent repair work.",
				"- Use emit_workflow_event when a downstream workflow owns the repair.",
				"- Use manual_blocker only for missing credentials, restricted/copyrighted source access, or unsafe identity ambiguity.",
				"- Use defer when evidence is insufficient but no owner action is clearly required.",
				`Input JSON: ${JSON.stringify(input)}`,
			].join("\n"),
	}),
	conceptCanonicalization: defineDecisionPrompt({
		decisionType: "concept_canonicalization",
		promptVersion: "concept_canonicalization_v1",
		schemaVersion: "decision_schema_v1",
		model: "gpt-4.1",
		maxAttempts: 2,
		temperature: 0,
		outputSchema: conceptCanonicalizationOutputSchema,
		jsonSchema: objectSchema(
			{
				action: enumSchema([
					"merge",
					"create",
					"alias",
					"related_to",
					"broader_than",
					"narrower_than",
					"contradicts",
					"defer",
				]),
				targetConceptId: stringSchema(),
				relationLabel: stringSchema(),
				evidenceSummary: stringSchema(),
				confidence: numberSchema(),
				rationale: stringSchema(),
			},
			["action", "targetConceptId", "relationLabel", "evidenceSummary", "confidence", "rationale"],
		),
		systemPrompt: automationDecisionSystemPrompt,
		buildUserPrompt: (input) =>
			[
				"Decision: canonicalize or relate a graph concept.",
				"Criteria:",
				"- Merge only when labels mean the same concept in this evidence context.",
				"- Keep distinct concepts separate when one is a process, outcome, example, or narrower variant.",
				"- Use broader_than/narrower_than for hierarchy, related_to for topical association, contradicts for explicit tension.",
				"- Use defer only when the evidence is too thin to choose safely.",
				`Input JSON: ${JSON.stringify(input)}`,
			].join("\n"),
	}),
	topicAnchorResolution: defineDecisionPrompt({
		decisionType: "topic_anchor_resolution",
		promptVersion: "topic_anchor_resolution_v1",
		schemaVersion: "decision_schema_v1",
		model: "gpt-4.1",
		maxAttempts: 2,
		temperature: 0,
		outputSchema: topicAnchorResolutionOutputSchema,
		jsonSchema: objectSchema(
			{
				shouldFreeze: { type: "boolean" },
				canonicalLabel: stringSchema(),
				anchorRole: enumSchema([
					"superset_anchor",
					"narrow_variant",
					"generic_bucket",
					"transient_topic",
				]),
				confidence: numberSchema(),
				rationale: stringSchema(),
			},
			["shouldFreeze", "canonicalLabel", "anchorRole", "confidence", "rationale"],
		),
		systemPrompt: automationDecisionSystemPrompt,
		buildUserPrompt: (input) =>
			[
				"Decision: decide whether this Topic should become a frozen superset anchor.",
				"Criteria:",
				"- Freeze broad reusable subjects that can collect semantically related variants across documents.",
				"- Do not freeze generic synthesis buckets, title fragments, narrow process steps, or one-off expressions.",
				"- Prefer the current topic label unless a shorter obvious canonical label improves reuse.",
				`Input JSON: ${JSON.stringify(input)}`,
			].join("\n"),
	}),
	topicVariantResolution: defineDecisionPrompt({
		decisionType: "topic_variant_resolution",
		promptVersion: "topic_variant_resolution_v1",
		schemaVersion: "decision_schema_v1",
		model: "gpt-4.1",
		maxAttempts: 2,
		temperature: 0,
		outputSchema: topicVariantResolutionOutputSchema,
		jsonSchema: objectSchema(
			{
				relation: enumSchema([
					"exact_alias",
					"same_anchor",
					"narrower_variant",
					"broader_anchor",
					"related",
					"distinct",
					"contradicts",
					"defer",
				]),
				anchorTopicId: stringSchema(),
				canonicalLabel: stringSchema(),
				relationEvidence: stringSchema(),
				confidence: numberSchema(),
				rationale: stringSchema(),
			},
			[
				"relation",
				"anchorTopicId",
				"canonicalLabel",
				"relationEvidence",
				"confidence",
				"rationale",
			],
		),
		systemPrompt: automationDecisionSystemPrompt,
		buildUserPrompt: (input) =>
			[
				"Decision: resolve an observed topic against frozen anchor candidates.",
				"Criteria:",
				"- Preserve observed topic nuance while anchoring close semantic variants to the same superset when appropriate.",
				"- Use exact_alias only for interchangeable labels.",
				"- Use narrower_variant for examples like shipping to production under Production.",
				"- Use distinct when semantic overlap is weak or context differs materially.",
				`Input JSON: ${JSON.stringify(input)}`,
			].join("\n"),
	}),
	topicPageRefreshMateriality: defineDecisionPrompt({
		decisionType: "topic_page_refresh_materiality",
		promptVersion: "topic_page_refresh_materiality_v1",
		schemaVersion: "decision_schema_v1",
		model: "gpt-4.1-mini",
		maxAttempts: 2,
		temperature: 0,
		outputSchema: topicPageRefreshMaterialityOutputSchema,
		jsonSchema: objectSchema(
			{
				shouldRefresh: { type: "boolean" },
				materialityScore: numberSchema(),
				refreshReason: stringSchema(),
				confidence: numberSchema(),
				rationale: stringSchema(),
			},
			["shouldRefresh", "materialityScore", "refreshReason", "confidence", "rationale"],
		),
		systemPrompt: automationDecisionSystemPrompt,
		buildUserPrompt: (input) =>
			[
				"Decision: decide whether new material is significant enough to refresh this Topic Page now.",
				"Criteria:",
				"- Refresh when new claims change the summary, add important evidence, introduce tensions, or alter creator usefulness.",
				"- Skip when new material is duplicative, minor, or already captured by the current page.",
				"- Budget can limit when refresh happens, but materiality should judge semantic value.",
				`Input JSON: ${JSON.stringify(input)}`,
			].join("\n"),
	}),
	creatorGroundingRisk: defineDecisionPrompt({
		decisionType: "creator_grounding_risk",
		promptVersion: "creator_grounding_risk_v1",
		schemaVersion: "decision_schema_v1",
		model: "gpt-4.1",
		maxAttempts: 2,
		temperature: 0,
		outputSchema: creatorGroundingRiskOutputSchema,
		jsonSchema: objectSchema(
			{
				riskLevel: enumSchema(["low", "medium", "high"]),
				approvalRequired: { type: "boolean" },
				groundingIssues: stringArraySchema(),
				warnings: stringArraySchema(),
				confidence: numberSchema(),
				rationale: stringSchema(),
			},
			["riskLevel", "approvalRequired", "groundingIssues", "warnings", "confidence", "rationale"],
		),
		systemPrompt: automationDecisionSystemPrompt,
		buildUserPrompt: (input) =>
			[
				"Decision: assess grounding risk for generated creator output.",
				"Criteria:",
				"- High risk when the draft makes unsupported factual claims, overstates weak evidence, or mixes speculation into source-backed claims.",
				"- Approval is required before public publishing for high-risk or platform-sensitive output.",
				"- Low risk means source-backed and clear about uncertainty.",
				`Input JSON: ${JSON.stringify(input)}`,
			].join("\n"),
	}),
};

const decisionPromptDefinitions: readonly AnyDecisionPromptDefinition[] =
	Object.values(decisionPromptRegistry);

function defineDecisionPrompt<T extends DecisionType>(
	definition: DecisionPromptDefinition<T>,
): DecisionPromptDefinition<T> {
	return definition;
}

async function persistDecisionRecord(
	deps: DecisionServiceDeps,
	record: NewDecisionRecord,
): Promise<Result<DecisionRecord, DecisionServiceError>> {
	const result = await deps.decisionRecordRepo.create(record);
	if (isErr(result)) {
		return err({
			code: "DECISION_RECORD_ERROR",
			message: `Failed to persist decision record: ${result.error.message}`,
			decisionType: record.decisionType,
			cause: result.error,
		});
	}
	return ok(result.value);
}

function inferDecisionStatus(output: { readonly [key: string]: unknown }): DecisionStatus {
	if (output["action"] === "defer" || output["relation"] === "defer") return "deferred";
	return "succeeded";
}

function optionalContext(input: DecisionExecutionContext) {
	return {
		documentId: input.documentId ?? null,
		runId: optionalUuid(input.runId),
		correlationId: optionalUuid(input.correlationId),
	};
}

function optionalUuid(value: string | undefined): string | null {
	if (value === undefined) return null;
	return z.string().uuid().safeParse(value).success ? value : null;
}

function usageFields(usage: LLMUsage) {
	return {
		inputTokens: usage.promptTokens,
		outputTokens: usage.completionTokens,
		totalTokens: usage.totalTokens,
	};
}

function summarizeDecisionInput(input: unknown): Record<string, unknown> {
	const serialized = JSON.stringify(input);
	if (serialized.length <= 12000) return input as Record<string, unknown>;
	return {
		truncated: true,
		characters: serialized.length,
		preview: serialized.slice(0, 12000),
	};
}

function asRecordOrNull(value: unknown): Record<string, unknown> | null {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

function objectSchema(
	properties: Record<string, JSONSchema>,
	required: readonly string[],
): JSONSchema {
	return {
		type: "object",
		properties,
		required,
	};
}

function enumSchema(values: readonly string[]): JSONSchema {
	return {
		type: "string",
		enum: values,
	};
}

function stringSchema(): JSONSchema {
	return { type: "string" };
}

function numberSchema(): JSONSchema {
	return { type: "number" };
}

function stringArraySchema(): JSONSchema {
	return {
		type: "array",
		items: { type: "string" },
	};
}
