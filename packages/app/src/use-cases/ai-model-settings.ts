import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import type { IAiModelCatalogClient } from "../ports/ai-models.ts";
import type { DatabaseError, IAiModelSettingsRepository } from "../ports/repositories.ts";

const DEFAULT_FAST_MODEL = "google/gemini-3-flash-preview";
const DEFAULT_REASONING_MODEL = "openai/gpt-4.1";
const DEFAULT_CREATOR_MODEL = "openai/gpt-4.1-mini";

export const aiModelTaskDefinitions = [
	task(
		"source_profile_classification",
		"Ingestion",
		"Source Profile classification",
		"Classifies source completeness, trust, claim policy, and recovery gaps.",
		"openai/gpt-4.1-mini",
		"Decision Service",
	),
	task(
		"highlight_proposal_generation",
		"Ingestion",
		"Highlight proposal generation",
		"Extracts valuable verbatim highlights from source documents.",
		DEFAULT_FAST_MODEL,
		"Distill",
	),
	task(
		"chunk_enrichment",
		"Ingestion",
		"Chunk enrichment",
		"Generates chunk summaries, keywords, and hypothetical retrieval questions.",
		DEFAULT_FAST_MODEL,
		"Worker indexing pipeline",
	),
	task(
		"transcript_chunk_normalization",
		"Ingestion",
		"Transcript chunk normalization",
		"Cleans transcript chunks after token chunking and before embedding without changing meaning.",
		DEFAULT_FAST_MODEL,
		"Worker video transcript pipeline",
	),
	task(
		"image_vision_analysis",
		"Ingestion",
		"Image vision analysis",
		"Extracts structured image descriptions, OCR text, objects, and layout metadata.",
		DEFAULT_FAST_MODEL,
		"Worker image pipeline",
	),
	task(
		"modality_routing",
		"Search",
		"Query modality routing",
		"Classifies queries as general, visual, audio, video, or document search.",
		DEFAULT_FAST_MODEL,
		"Search pipeline",
	),
	task(
		"query_planner",
		"Search",
		"Query planner",
		"Decomposes complex questions into structured search subqueries and filter hints.",
		DEFAULT_FAST_MODEL,
		"Search pipeline",
	),
	task(
		"query_expansion",
		"Search",
		"Query expansion",
		"Creates semantic query variants for broader retrieval recall.",
		DEFAULT_FAST_MODEL,
		"Search pipeline",
	),
	task(
		"conversation_rewriter",
		"Search",
		"Conversation rewriter",
		"Rewrites follow-up questions into standalone search questions.",
		DEFAULT_FAST_MODEL,
		"Ask My Brain",
	),
	task(
		"answer_generation",
		"Search",
		"Answer generation",
		"Generates source-cited answers from retrieved context.",
		DEFAULT_FAST_MODEL,
		"Ask My Brain",
	),
	task(
		"claim_extraction",
		"Synthesis",
		"Claim extraction",
		"Extracts evidence-backed claims from source material.",
		DEFAULT_FAST_MODEL,
		"Knowledge Assembly",
	),
	task(
		"synthesis_insight_extraction",
		"Synthesis",
		"Insight extraction",
		"Extracts examples, open questions, and tensions from source material.",
		DEFAULT_FAST_MODEL,
		"Knowledge Assembly",
	),
	task(
		"topic_page_generation",
		"Synthesis",
		"Topic Page generation",
		"Generates structured Topic Pages from claims, evidence, and insights.",
		DEFAULT_FAST_MODEL,
		"Knowledge Atlas",
	),
	task(
		"topic_page_refresh_materiality",
		"Synthesis",
		"Topic Page refresh materiality",
		"Decides whether new evidence is material enough to regenerate a Topic Page.",
		"openai/gpt-4.1-mini",
		"Decision Service",
	),
	task(
		"topic_anchor_resolution",
		"Synthesis",
		"Topic anchor resolution",
		"Decides whether a topic should become a frozen superset anchor.",
		DEFAULT_REASONING_MODEL,
		"Decision Service",
	),
	task(
		"topic_variant_resolution",
		"Synthesis",
		"Topic variant resolution",
		"Attaches observed topic labels to durable anchor topics when appropriate.",
		DEFAULT_REASONING_MODEL,
		"Decision Service",
	),
	task(
		"concept_canonicalization",
		"Graph",
		"Concept canonicalization",
		"Merges, aliases, relates, or keeps graph concepts distinct.",
		DEFAULT_REASONING_MODEL,
		"Decision Service",
	),
	task(
		"concept_resolver_arbitration",
		"Graph",
		"Concept resolver arbitration",
		"Arbitrates ambiguous concept matches during workflow graph resolution.",
		DEFAULT_FAST_MODEL,
		"Concept resolver",
	),
	task(
		"gap_queue_routing",
		"Automation",
		"Gap Queue routing",
		"Decides whether recovery work can run automatically, defer, or needs a hard blocker.",
		"openai/gpt-4.1-mini",
		"Decision Service",
	),
	task(
		"content_idea_generation",
		"Creator",
		"Content Idea generation",
		"Generates grounded Creator ideas from high-value Topic Pages.",
		DEFAULT_CREATOR_MODEL,
		"Creator",
	),
	task(
		"content_draft_generation",
		"Creator",
		"Content Draft generation",
		"Generates grounded posts, outlines, training material, and presentation narratives.",
		DEFAULT_CREATOR_MODEL,
		"Creator",
	),
	task(
		"content_draft_refinement",
		"Creator",
		"Content Draft refinement",
		"Rewrites an existing draft in conversation with the owner, bounded by its grounding.",
		DEFAULT_CREATOR_MODEL,
		"Creator",
	),
	task(
		"creator_grounding_risk",
		"Creator",
		"Creator grounding risk",
		"Assesses whether generated Creator output is grounded enough before publishing review.",
		DEFAULT_REASONING_MODEL,
		"Decision Service",
	),
	task(
		"evaluation_proposal_generation",
		"Evaluation",
		"Evaluation proposal generation",
		"Runs highlight proposal evaluation cases against the LLM.",
		DEFAULT_FAST_MODEL,
		"Evaluation harness",
	),
	task(
		"evaluation_answer_generation",
		"Evaluation",
		"Evaluation answer generation",
		"Runs answer-generation evaluation cases against the LLM.",
		DEFAULT_FAST_MODEL,
		"Evaluation harness",
	),
] as const;

export type AiModelTaskKey = (typeof aiModelTaskDefinitions)[number]["taskKey"];
export type AiModelTaskArea = (typeof aiModelTaskDefinitions)[number]["area"];

export interface AiModelTaskDefinition {
	readonly taskKey: string;
	readonly area: string;
	readonly label: string;
	readonly description: string;
	readonly defaultModelId: string;
	readonly currentCallSite: string;
}

export interface AiModelTaskSettingView extends AiModelTaskDefinition {
	readonly selectedModelId: string;
	readonly isDefault: boolean;
	readonly updatedAt: Date | null;
}

export interface AiModelSettingsView {
	readonly tasks: readonly AiModelTaskSettingView[];
}

export interface AiModelSettingsDeps {
	readonly aiModelSettingsRepo: IAiModelSettingsRepository;
}

export interface AiModelCatalogDeps {
	readonly aiModelCatalogClient: IAiModelCatalogClient;
}

export interface AiModelTaskUpdateInput {
	readonly taskKey: string;
	readonly modelId: string;
}

export function getAiModelTaskDefinitions(): readonly AiModelTaskDefinition[] {
	return aiModelTaskDefinitions;
}

export async function listAiModelTaskSettings(
	deps: AiModelSettingsDeps,
): Promise<Result<AiModelSettingsView, DatabaseError>> {
	const settings = await deps.aiModelSettingsRepo.findAll();
	if (isErr(settings)) return settings;
	const settingsByTask = new Map(settings.value.map((setting) => [setting.taskKey, setting]));
	return ok({
		tasks: aiModelTaskDefinitions.map((definition) => {
			const setting = settingsByTask.get(definition.taskKey);
			const selectedModelId = setting?.modelId ?? definition.defaultModelId;
			return {
				...definition,
				selectedModelId,
				isDefault: setting === undefined,
				updatedAt: setting?.updatedAt ?? null,
			};
		}),
	});
}

export async function updateAiModelTaskSetting(
	input: AiModelTaskUpdateInput,
	deps: AiModelSettingsDeps,
): Promise<Result<AiModelTaskSettingView, DatabaseError>> {
	const task = getAiModelTaskDefinition(input.taskKey);
	if (task === undefined) {
		return err(invalidData(`Unknown AI model task: ${input.taskKey}.`));
	}
	const modelId = input.modelId.trim();
	if (modelId.length === 0) {
		return err(invalidData("Model ID is required."));
	}
	if (modelId.length > 255) {
		return err(invalidData("Model ID must be 255 characters or fewer."));
	}

	const setting = await deps.aiModelSettingsRepo.upsert({
		taskKey: task.taskKey,
		modelId,
	});
	if (isErr(setting)) return setting;

	return ok({
		...task,
		selectedModelId: setting.value.modelId,
		isDefault: false,
		updatedAt: setting.value.updatedAt,
	});
}

export async function resetAiModelTaskSetting(
	taskKey: string,
	deps: AiModelSettingsDeps,
): Promise<Result<AiModelTaskSettingView, DatabaseError>> {
	const task = getAiModelTaskDefinition(taskKey);
	if (task === undefined) return err(invalidData(`Unknown AI model task: ${taskKey}.`));
	const deleted = await deps.aiModelSettingsRepo.delete(task.taskKey);
	if (isErr(deleted)) return deleted;
	return ok({
		...task,
		selectedModelId: task.defaultModelId,
		isDefault: true,
		updatedAt: null,
	});
}

export async function listOpenRouterModels(deps: AiModelCatalogDeps) {
	return deps.aiModelCatalogClient.listModels();
}

export async function resolveAiModelForTask(
	taskKey: AiModelTaskKey,
	deps?: { readonly aiModelSettingsRepo?: IAiModelSettingsRepository },
): Promise<string> {
	const task = getAiModelTaskDefinition(taskKey);
	const defaultModel = task?.defaultModelId ?? DEFAULT_FAST_MODEL;
	if (deps?.aiModelSettingsRepo === undefined) return defaultModel;
	const setting = await deps.aiModelSettingsRepo.findByTaskKey(taskKey);
	if (isErr(setting)) return defaultModel;
	return setting.value?.modelId ?? defaultModel;
}

export function getAiModelTaskDefinition(taskKey: string): AiModelTaskDefinition | undefined {
	return aiModelTaskDefinitions.find((taskDefinition) => taskDefinition.taskKey === taskKey);
}

function task(
	taskKey: string,
	area: string,
	label: string,
	description: string,
	defaultModelId: string,
	currentCallSite: string,
): AiModelTaskDefinition {
	return { taskKey, area, label, description, defaultModelId, currentCallSite };
}

function invalidData(message: string): DatabaseError {
	return { code: "INVALID_DATA", message };
}
