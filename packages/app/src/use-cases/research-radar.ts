/**
 * Research Radar Use Cases
 *
 * Intake for external technology trends. Trends are allowed to influence
 * Creator planning only after they map back to owned knowledge.
 */

import {
	GapQueueAutomationSafety,
	GapQueueEventType,
	ResearchRadarDomain,
	ResearchRadarMappingStatus,
	ResearchRadarSource,
	ResearchRadarStatus,
	ResearchRadarTaskType,
	evaluateResearchRadarMapping,
} from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import type {
	Claim,
	DatabaseError,
	Document,
	EvidenceRecord,
	GapQueueItem,
	ICreatorRepository,
	IDocumentRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
	NewGapQueueItem,
	NewResearchRadarItem,
	NewSourceProfile,
	PaginatedResult,
	PaginationParams,
	ResearchRadarDomain as ResearchRadarDomainValue,
	ResearchRadarFilters,
	ResearchRadarItem,
	ResearchRadarItemUpdate,
	ResearchRadarMappingStatus as ResearchRadarMappingStatusValue,
	ResearchRadarSource as ResearchRadarSourceValue,
	ResearchRadarStatus as ResearchRadarStatusValue,
	ResearchRadarTask,
	ResearchRadarTaskFilters,
	ResearchRadarTaskType as ResearchRadarTaskTypeValue,
	SourceProfile,
	SynthesisInsight,
	Topic,
	TopicPageListItem,
} from "../ports/repositories.ts";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const TOPIC_MATCH_THRESHOLD = 0.18;
const CLAIM_MATCH_THRESHOLD = 0.18;
const EVIDENCE_MATCH_THRESHOLD = 0.16;
const OPEN_QUESTION_MATCH_THRESHOLD = 0.16;

const researchRadarDomainValues = [
	ResearchRadarDomain.ai,
	ResearchRadarDomain.softwareDevelopment,
	ResearchRadarDomain.it,
	ResearchRadarDomain.cybersecurity,
	ResearchRadarDomain.digitalTransformation,
	ResearchRadarDomain.otherTechnology,
] as const;

const researchRadarSourceValues = [
	ResearchRadarSource.manual,
	ResearchRadarSource.csvImport,
	ResearchRadarSource.feedImport,
	ResearchRadarSource.aiResearch,
] as const;

const researchRadarStatusValues = [
	ResearchRadarStatus.new,
	ResearchRadarStatus.saved,
	ResearchRadarStatus.dismissed,
] as const;

const researchRadarMappingStatusValues = [
	ResearchRadarMappingStatus.unmapped,
	ResearchRadarMappingStatus.weak,
	ResearchRadarMappingStatus.mapped,
	ResearchRadarMappingStatus.strong,
] as const;

const researchRadarTaskTypeValues = [
	ResearchRadarTaskType.learning,
	ResearchRadarTaskType.research,
] as const;

const DEFAULT_TREND_GAP_TYPE = "collect_trend_source_context";
const DEFAULT_TREND_MISSING_MATERIAL = "source_context";

type ResearchRadarResult<T> = Result<T, DatabaseError>;

export interface ResearchRadarDeps {
	readonly creatorRepo: ICreatorRepository;
	readonly synthesisRepo: ISynthesisRepository;
}

export interface ResearchRadarReadDeps {
	readonly creatorRepo: ICreatorRepository;
}

export interface ResearchRadarGapQueueDeps extends ResearchRadarReadDeps {
	readonly documentRepo: IDocumentRepository;
	readonly sourceProfileRepo: ISourceProfileRepository;
	readonly gapQueueRepo: IGapQueueRepository;
}

export interface ResearchRadarListInput {
	readonly limit?: number;
	readonly offset?: number;
	readonly filters?: ResearchRadarFilters;
}

export interface ResearchRadarItemInput {
	readonly title: string;
	readonly summary: string;
	readonly domain: ResearchRadarDomainValue;
	readonly source?: ResearchRadarSourceValue;
	readonly url?: string | null;
	readonly observedAt?: Date;
	readonly metadata?: Record<string, unknown>;
	readonly deduplicationKey?: string | null;
	readonly actorId?: string | null;
}

export interface ResearchRadarItemGetInput {
	readonly itemId: string;
}

export interface ResearchRadarStatusInput {
	readonly itemId: string;
	readonly ownerNote?: string | null;
	readonly actorId?: string | null;
}

export interface ResearchRadarManualMappingInput {
	readonly itemId: string;
	readonly topicIds?: readonly string[];
	readonly claimIds?: readonly string[];
	readonly openQuestionIds?: readonly string[];
	readonly ownerNote?: string | null;
	readonly actorId?: string | null;
}

export interface ResearchRadarTaskListInput {
	readonly limit?: number;
	readonly offset?: number;
	readonly filters?: ResearchRadarTaskFilters;
}

export interface ResearchRadarTaskInput {
	readonly itemId: string;
	readonly taskType: ResearchRadarTaskTypeValue;
	readonly title?: string;
	readonly instructions?: string;
	readonly topicId?: string | null;
	readonly ownerNote?: string | null;
	readonly actorId?: string | null;
}

export interface ResearchRadarTopicConversionInput {
	readonly itemId: string;
	readonly title?: string;
	readonly description?: string | null;
	readonly ownerNote?: string | null;
	readonly actorId?: string | null;
}

export interface ResearchRadarGapQueueConversionInput {
	readonly itemId: string;
	readonly gapType?: string;
	readonly missingMaterial?: string;
	readonly reason?: string;
	readonly ownerNote?: string | null;
	readonly actorId?: string | null;
}

export interface ResearchRadarPlanningOverrideInput {
	readonly itemId: string;
	readonly reason: string;
	readonly actorId?: string | null;
}

export interface ResearchRadarTaskConversionResult {
	readonly item: ResearchRadarItem;
	readonly task: ResearchRadarTask;
}

export interface ResearchRadarTopicConversionResult {
	readonly item: ResearchRadarItem;
	readonly topic: Topic;
}

export interface ResearchRadarGapQueueConversionResult {
	readonly item: ResearchRadarItem;
	readonly document: Document;
	readonly sourceProfile: SourceProfile;
	readonly gapQueueItem: GapQueueItem;
}

export interface ResearchRadarCsvImportInput {
	readonly csvText: string;
	readonly actorId?: string | null;
}

export interface ResearchRadarImportFailure {
	readonly row: number;
	readonly message: string;
}

export interface ResearchRadarImportResult {
	readonly imported: readonly ResearchRadarItem[];
	readonly failures: readonly ResearchRadarImportFailure[];
}

interface NormalizedResearchRadarItemInput {
	readonly title: string;
	readonly summary: string;
	readonly domain: ResearchRadarDomainValue;
	readonly source: ResearchRadarSourceValue;
	readonly url: string | null;
	readonly observedAt: Date;
	readonly metadata: Record<string, unknown>;
	readonly deduplicationKey: string | null;
	readonly actorId: string | null;
}

interface OwnedKnowledgeMapping {
	readonly topicIds: readonly string[];
	readonly claimIds: readonly string[];
	readonly evidenceIds: readonly string[];
	readonly openQuestionIds: readonly string[];
	readonly mappingStatus: ResearchRadarMappingStatusValue;
	readonly mappingConfidence: number;
	readonly contentPlanningEligible: boolean;
	readonly groundingSummary: string;
	readonly warnings: readonly string[];
	readonly bestSimilarity: number;
}

interface ScoredMatch<T> {
	readonly item: T;
	readonly score: number;
}

export async function listResearchRadarItems(
	input: ResearchRadarListInput,
	deps: ResearchRadarReadDeps,
): Promise<ResearchRadarResult<PaginatedResult<ResearchRadarItem>>> {
	const pagination = validatePagination(input.limit, input.offset);
	if (isErr(pagination)) return pagination;
	const filters = validateResearchRadarFilters(input.filters ?? {});
	if (isErr(filters)) return filters;
	return deps.creatorRepo.findResearchRadarItems(pagination.value, filters.value);
}

export async function getResearchRadarItem(
	input: ResearchRadarItemGetInput,
	deps: ResearchRadarReadDeps,
): Promise<ResearchRadarResult<ResearchRadarItem>> {
	const itemId = validateId(input.itemId, "Research Radar item ID");
	if (isErr(itemId)) return itemId;
	const item = await deps.creatorRepo.findResearchRadarItemById(itemId.value);
	if (isErr(item)) return item;
	if (item.value === null) return err(notFound("Research Radar item was not found."));
	return ok(item.value);
}

export async function ingestResearchRadarItem(
	input: ResearchRadarItemInput,
	deps: ResearchRadarDeps,
): Promise<ResearchRadarResult<ResearchRadarItem>> {
	const normalized = validateResearchRadarItemInput(input);
	if (isErr(normalized)) return normalized;
	const mapping = await mapTrendToOwnedKnowledge(normalized.value, deps.synthesisRepo);
	if (isErr(mapping)) return mapping;
	return deps.creatorRepo.createResearchRadarItem(
		buildResearchRadarInsert(normalized.value, mapping.value),
	);
}

export async function importResearchRadarCsv(
	input: ResearchRadarCsvImportInput,
	deps: ResearchRadarDeps,
): Promise<ResearchRadarResult<ResearchRadarImportResult>> {
	const rows = parseResearchRadarCsv(input.csvText);
	if (isErr(rows)) return rows;
	const imported: ResearchRadarItem[] = [];
	const failures: ResearchRadarImportFailure[] = [];
	for (const row of rows.value) {
		const result = await ingestResearchRadarItem(
			{
				...row.input,
				source: ResearchRadarSource.csvImport,
				actorId: input.actorId ?? null,
			},
			deps,
		);
		if (isErr(result)) {
			failures.push({ row: row.row, message: result.error.message });
		} else {
			imported.push(result.value);
		}
	}
	return ok({ imported, failures });
}

export async function saveResearchRadarItem(
	input: ResearchRadarStatusInput,
	deps: ResearchRadarReadDeps,
): Promise<ResearchRadarResult<ResearchRadarItem>> {
	return updateResearchRadarStatus(input, ResearchRadarStatus.saved, deps.creatorRepo);
}

export async function dismissResearchRadarItem(
	input: ResearchRadarStatusInput,
	deps: ResearchRadarReadDeps,
): Promise<ResearchRadarResult<ResearchRadarItem>> {
	return updateResearchRadarStatus(input, ResearchRadarStatus.dismissed, deps.creatorRepo);
}

export async function mapResearchRadarItem(
	input: ResearchRadarManualMappingInput,
	deps: ResearchRadarDeps,
): Promise<ResearchRadarResult<ResearchRadarItem>> {
	const item = await getResearchRadarItem({ itemId: input.itemId }, deps);
	if (isErr(item)) return item;
	const validated = await validateManualMappingInput(input, deps.synthesisRepo);
	if (isErr(validated)) return validated;
	const merged = {
		topicIds: uniqueStrings([...item.value.topicIds, ...validated.value.topicIds]),
		claimIds: uniqueStrings([...item.value.claimIds, ...validated.value.claimIds]),
		evidenceIds: [...item.value.evidenceIds],
		openQuestionIds: uniqueStrings([
			...item.value.openQuestionIds,
			...validated.value.openQuestionIds,
		]),
	};
	const evaluation = evaluateResearchRadarMapping({
		topicMatches: merged.topicIds.length,
		claimMatches: merged.claimIds.length,
		evidenceMatches: merged.evidenceIds.length,
		openQuestionMatches: merged.openQuestionIds.length,
		bestSimilarity: Math.max(item.value.mappingConfidence, inferManualMappingSimilarity(merged)),
	});
	const updated = await deps.creatorRepo.updateResearchRadarItem(item.value.id, {
		...merged,
		mappingStatus: evaluation.mappingStatus,
		mappingConfidence: evaluation.mappingConfidence,
		contentPlanningEligible: evaluation.contentPlanningEligible,
		groundingSummary: evaluation.groundingSummary,
		ownerNote: normalizeOptionalText(input.ownerNote),
		metadata: {
			...item.value.metadata,
			researchRadarManualMapping: {
				actorId: input.actorId ?? null,
				warnings: evaluation.warnings,
				updatedAt: new Date().toISOString(),
			},
		},
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Research Radar item was not found."));
	return ok(updated.value);
}

export async function listResearchRadarTasks(
	input: ResearchRadarTaskListInput,
	deps: ResearchRadarReadDeps,
): Promise<ResearchRadarResult<PaginatedResult<ResearchRadarTask>>> {
	const pagination = validatePagination(input.limit, input.offset);
	if (isErr(pagination)) return pagination;
	return deps.creatorRepo.findResearchRadarTasks(pagination.value, input.filters ?? {});
}

export async function createResearchRadarTask(
	input: ResearchRadarTaskInput,
	deps: ResearchRadarDeps,
): Promise<ResearchRadarResult<ResearchRadarTaskConversionResult>> {
	const item = await getResearchRadarItem({ itemId: input.itemId }, deps);
	if (isErr(item)) return item;
	const researchOnly = ensureResearchOnlyTrend(item.value);
	if (isErr(researchOnly)) return researchOnly;
	const taskType = validateEnum(
		input.taskType,
		researchRadarTaskTypeValues,
		"Research Radar task type",
	);
	if (isErr(taskType)) return taskType;
	const title =
		input.title === undefined
			? ok(defaultTaskTitle(taskType.value, item.value.title))
			: validateText(input.title, "Task title", 3, 240);
	if (isErr(title)) return title;
	const instructions =
		input.instructions === undefined
			? ok(defaultTaskInstructions(taskType.value, item.value))
			: validateText(input.instructions, "Task instructions", 10, 4000);
	if (isErr(instructions)) return instructions;
	const topicId = normalizeOptionalText(input.topicId);
	if (topicId !== null) {
		const topicExists = await ensureTopicsExist([topicId], deps.synthesisRepo);
		if (isErr(topicExists)) return topicExists;
	}

	const task = await deps.creatorRepo.createResearchRadarTask({
		researchRadarItemId: item.value.id,
		taskType: taskType.value,
		title: title.value,
		instructions: instructions.value,
		topicId,
		metadata: {
			researchRadarSource: buildTrendSourceSnapshot(item.value),
			actorId: normalizeOptionalText(input.actorId),
		},
	});
	if (isErr(task)) return task;

	const updated = await updateResearchRadarWithConversion(
		item.value,
		buildConversionEvent({
			type: `${taskType.value}_task`,
			targetId: task.value.id,
			actorId: input.actorId,
			title: title.value,
			reason: instructions.value,
		}),
		deps.creatorRepo,
		optionalOwnerNoteUpdate(input.ownerNote),
	);
	if (isErr(updated)) return updated;
	return ok({ item: updated.value, task: task.value });
}

export async function createTopicFromResearchRadarItem(
	input: ResearchRadarTopicConversionInput,
	deps: ResearchRadarDeps,
): Promise<ResearchRadarResult<ResearchRadarTopicConversionResult>> {
	const item = await getResearchRadarItem({ itemId: input.itemId }, deps);
	if (isErr(item)) return item;
	const researchOnly = ensureResearchOnlyTrend(item.value);
	if (isErr(researchOnly)) return researchOnly;
	const title =
		input.title === undefined
			? ok(item.value.title)
			: validateText(input.title, "Topic title", 3, 240);
	if (isErr(title)) return title;
	const description =
		input.description === undefined
			? defaultTopicDescription(item.value)
			: normalizeOptionalText(input.description);
	const topic = await deps.synthesisRepo.upsertTopic({
		title: title.value,
		slug: slugify(title.value),
		description,
		userInterestScore: 0.45,
		creatorRelevanceScore: 0.45,
		highValueScore: 0.2,
		highValueSignals: {
			sourceDensity: 0,
			userInterest: 0.45,
			freshness: 0.8,
			creatorRelevance: 0.45,
			strategicPin: false,
		},
		isHighValue: false,
		freshnessStatus: "stale",
		staleSince: new Date(),
		staleReason: "Created from a Research Radar trend and needs owned source collection.",
	});
	if (isErr(topic)) return topic;

	const merged = {
		topicIds: uniqueStrings([...item.value.topicIds, topic.value.id]),
		claimIds: [...item.value.claimIds],
		evidenceIds: [...item.value.evidenceIds],
		openQuestionIds: [...item.value.openQuestionIds],
	};
	const evaluation = evaluateResearchRadarMapping({
		topicMatches: merged.topicIds.length,
		claimMatches: merged.claimIds.length,
		evidenceMatches: merged.evidenceIds.length,
		openQuestionMatches: merged.openQuestionIds.length,
		bestSimilarity: Math.max(item.value.mappingConfidence, inferManualMappingSimilarity(merged)),
	});
	const updated = await updateResearchRadarWithConversion(
		item.value,
		buildConversionEvent({
			type: "topic",
			targetId: topic.value.id,
			actorId: input.actorId,
			title: title.value,
			reason: description ?? "Topic candidate created from trend.",
		}),
		deps.creatorRepo,
		{
			...merged,
			mappingStatus: evaluation.mappingStatus,
			mappingConfidence: evaluation.mappingConfidence,
			contentPlanningEligible: evaluation.contentPlanningEligible,
			groundingSummary: evaluation.groundingSummary,
			...optionalOwnerNoteUpdate(input.ownerNote),
		},
	);
	if (isErr(updated)) return updated;
	return ok({ item: updated.value, topic: topic.value });
}

export async function createGapQueueItemFromResearchRadarItem(
	input: ResearchRadarGapQueueConversionInput,
	deps: ResearchRadarGapQueueDeps,
): Promise<ResearchRadarResult<ResearchRadarGapQueueConversionResult>> {
	const item = await getResearchRadarItem({ itemId: input.itemId }, deps);
	if (isErr(item)) return item;
	const researchOnly = ensureResearchOnlyTrend(item.value);
	if (isErr(researchOnly)) return researchOnly;
	const gapType = validateGapType(input.gapType ?? DEFAULT_TREND_GAP_TYPE);
	if (isErr(gapType)) return gapType;
	const missingMaterial = validateText(
		input.missingMaterial ?? DEFAULT_TREND_MISSING_MATERIAL,
		"Missing material",
		3,
		160,
	);
	if (isErr(missingMaterial)) return missingMaterial;
	const reason =
		input.reason === undefined
			? ok(defaultGapQueueReason(item.value, missingMaterial.value))
			: validateText(input.reason, "Gap Queue reason", 10, 1000);
	if (isErr(reason)) return reason;

	const document = await ensureResearchRadarDocument(item.value, deps.documentRepo);
	if (isErr(document)) return document;
	const sourceProfile = await deps.sourceProfileRepo.upsertForDocument(
		buildResearchRadarSourceProfile(
			item.value,
			document.value.id,
			gapType.value,
			missingMaterial.value,
		),
	);
	if (isErr(sourceProfile)) return sourceProfile;
	const gapDraft = buildResearchRadarGapQueueItem({
		item: item.value,
		sourceProfile: sourceProfile.value,
		gapType: gapType.value,
		missingMaterial: missingMaterial.value,
		reason: reason.value,
	});
	const upserted = await deps.gapQueueRepo.upsertManyForSourceProfile(sourceProfile.value.id, [
		gapDraft,
	]);
	if (isErr(upserted)) return upserted;
	const first = upserted.value[0];
	if (first === undefined) {
		return err(invalidData("Gap Queue conversion did not create a queue item."));
	}
	const event = await recordResearchRadarGapQueueEvent(
		first,
		item.value,
		input.actorId,
		deps.gapQueueRepo,
	);
	if (isErr(event)) return event;

	const updated = await updateResearchRadarWithConversion(
		item.value,
		buildConversionEvent({
			type: "gap_queue",
			targetId: first.item.id,
			actorId: input.actorId,
			title: first.item.gapType,
			reason: reason.value,
		}),
		deps.creatorRepo,
		optionalOwnerNoteUpdate(input.ownerNote),
	);
	if (isErr(updated)) return updated;
	return ok({
		item: updated.value,
		document: document.value,
		sourceProfile: sourceProfile.value,
		gapQueueItem: first.item,
	});
}

export async function overrideResearchRadarPlanningEligibility(
	input: ResearchRadarPlanningOverrideInput,
	deps: ResearchRadarReadDeps,
): Promise<ResearchRadarResult<ResearchRadarItem>> {
	const item = await getResearchRadarItem({ itemId: input.itemId }, deps);
	if (isErr(item)) return item;
	if (item.value.status === ResearchRadarStatus.dismissed) {
		return err(invalidData("Dismissed Research Radar items cannot be planning overrides."));
	}
	if (item.value.contentPlanningEligible) return item;
	const reason = validateText(input.reason, "Override reason", 20, 2000);
	if (isErr(reason)) return reason;
	const updated = await updateResearchRadarWithConversion(
		item.value,
		buildConversionEvent({
			type: "planning_override",
			targetId: item.value.id,
			actorId: input.actorId,
			title: "Planning override",
			reason: reason.value,
		}),
		deps.creatorRepo,
		{
			contentPlanningEligible: true,
			groundingSummary: `Owner override: ${reason.value}`,
		},
	);
	if (isErr(updated)) return updated;
	return ok(updated.value);
}

async function recordResearchRadarGapQueueEvent(
	result: { readonly item: GapQueueItem; readonly created: boolean },
	item: ResearchRadarItem,
	actorId: string | null | undefined,
	gapQueueRepo: IGapQueueRepository,
): Promise<ResearchRadarResult<void>> {
	if (!result.created) return ok(undefined);
	const event = await gapQueueRepo.createEvent({
		gapQueueItemId: result.item.id,
		eventType: GapQueueEventType.Created,
		fromStatus: null,
		toStatus: result.item.status,
		reason: "Gap Queue item created from Research Radar trend conversion.",
		metadata: {
			researchRadarItemId: item.id,
			trendTitle: item.title,
			trendUrl: item.url,
			gapType: result.item.gapType,
			actorId: normalizeOptionalText(actorId),
		},
	});
	if (isErr(event)) return event;
	return ok(undefined);
}

async function updateResearchRadarStatus(
	input: ResearchRadarStatusInput,
	status: ResearchRadarStatusValue,
	creatorRepo: ICreatorRepository,
): Promise<ResearchRadarResult<ResearchRadarItem>> {
	const itemId = validateId(input.itemId, "Research Radar item ID");
	if (isErr(itemId)) return itemId;
	const existing = await creatorRepo.findResearchRadarItemById(itemId.value);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Research Radar item was not found."));
	const updated = await creatorRepo.updateResearchRadarItem(existing.value.id, {
		status,
		ownerNote: normalizeOptionalText(input.ownerNote),
		metadata: {
			...existing.value.metadata,
			researchRadarStatus: {
				actorId: input.actorId ?? null,
				status,
				updatedAt: new Date().toISOString(),
			},
		},
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Research Radar item was not found."));
	return ok(updated.value);
}

function ensureResearchOnlyTrend(item: ResearchRadarItem): ResearchRadarResult<void> {
	if (item.contentPlanningEligible) {
		return err(invalidData("Research Radar item is already eligible for content planning."));
	}
	if (
		item.mappingStatus !== ResearchRadarMappingStatus.unmapped &&
		item.mappingStatus !== ResearchRadarMappingStatus.weak
	) {
		return err(
			invalidData("Only unmapped or weakly mapped Research Radar items can be converted."),
		);
	}
	return ok(undefined);
}

function optionalOwnerNoteUpdate(
	value: string | null | undefined,
): Pick<ResearchRadarItemUpdate, "ownerNote"> {
	return value === undefined ? {} : { ownerNote: normalizeOptionalText(value) };
}

async function updateResearchRadarWithConversion(
	item: ResearchRadarItem,
	conversion: Record<string, unknown>,
	creatorRepo: ICreatorRepository,
	update: Omit<ResearchRadarItemUpdate, "metadata"> = {},
): Promise<ResearchRadarResult<ResearchRadarItem>> {
	const updated = await creatorRepo.updateResearchRadarItem(item.id, {
		...update,
		metadata: appendConversionEvent(item.metadata, conversion),
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Research Radar item was not found."));
	return ok(updated.value);
}

function appendConversionEvent(
	metadata: Record<string, unknown>,
	conversion: Record<string, unknown>,
): Record<string, unknown> {
	const existing = metadata["researchRadarConversions"];
	const conversions = Array.isArray(existing)
		? existing.filter((value): value is Record<string, unknown> => isRecord(value))
		: [];
	return {
		...metadata,
		researchRadarConversions: [...conversions, conversion],
	};
}

function buildConversionEvent(input: {
	readonly type: string;
	readonly targetId: string;
	readonly actorId?: string | null | undefined;
	readonly title: string;
	readonly reason: string;
}): Record<string, unknown> {
	return {
		type: input.type,
		targetId: input.targetId,
		title: input.title,
		reason: input.reason,
		actorId: normalizeOptionalText(input.actorId),
		createdAt: new Date().toISOString(),
	};
}

function buildTrendSourceSnapshot(item: ResearchRadarItem): Record<string, unknown> {
	return {
		researchRadarItemId: item.id,
		source: item.source,
		status: item.status,
		domain: item.domain,
		title: item.title,
		summary: item.summary,
		url: item.url,
		observedAt: item.observedAt.toISOString(),
		mappingStatus: item.mappingStatus,
		mappingConfidence: item.mappingConfidence,
		contentPlanningEligible: item.contentPlanningEligible,
	};
}

function defaultTaskTitle(taskType: ResearchRadarTaskTypeValue, trendTitle: string): string {
	return `${taskType === ResearchRadarTaskType.learning ? "Learn" : "Research"}: ${trendTitle}`.slice(
		0,
		240,
	);
}

function defaultTaskInstructions(
	taskType: ResearchRadarTaskTypeValue,
	item: ResearchRadarItem,
): string {
	const action =
		taskType === ResearchRadarTaskType.learning
			? "Study the trend and create owned notes, claims, examples, or open questions before drafting from it."
			: "Collect source context and decide whether this trend should map to existing owned knowledge or become a new Topic.";
	return `${action}\n\nTrend: ${item.title}\nSummary: ${item.summary}`;
}

function defaultTopicDescription(item: ResearchRadarItem): string {
	return `Topic candidate created from Research Radar trend "${item.title}". ${item.summary}`;
}

function defaultGapQueueReason(item: ResearchRadarItem, missingMaterial: string): string {
	return `Collect ${missingMaterial.replace(/_/g, " ")} for Research Radar trend "${item.title}" before using it for content planning.`;
}

async function ensureResearchRadarDocument(
	item: ResearchRadarItem,
	documentRepo: IDocumentRepository,
): Promise<ResearchRadarResult<Document>> {
	const data = buildResearchRadarDocument(item);
	const existing = await documentRepo.findById(data.id);
	if (isErr(existing)) return existing;
	if (existing.value === null) return documentRepo.create(data);
	const updated = await documentRepo.update(data.id, {
		title: data.title,
		url: data.url,
		category: data.category,
		location: data.location,
		summary: data.summary,
		content: data.content,
		savedAt: data.savedAt,
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Research Radar document was not found."));
	return ok(updated.value);
}

function buildResearchRadarDocument(item: ResearchRadarItem) {
	return {
		id: researchRadarDocumentId(item.id),
		title: item.title,
		url: item.url ?? `internal://research-radar/${item.id}`,
		category: item.url === null ? ("note" as const) : ("article" as const),
		location: "new" as const,
		modality: "text" as const,
		summary: item.summary,
		content: [
			item.title,
			"",
			item.summary,
			"",
			`Research Radar ID: ${item.id}`,
			`Domain: ${item.domain}`,
			item.url === null ? null : `Trend URL: ${item.url}`,
		]
			.filter((line): line is string => line !== null)
			.join("\n"),
		savedAt: item.observedAt,
	};
}

function buildResearchRadarSourceProfile(
	item: ResearchRadarItem,
	documentId: string,
	gapType: string,
	missingMaterial: string,
): NewSourceProfile {
	return {
		documentId,
		origin: item.url === null ? "unknown" : "url",
		completeness: "metadata_only",
		trust: "limited",
		claimPolicy: "metadata_only",
		availableMaterial:
			item.url === null
				? ["trend_title", "trend_summary"]
				: ["trend_title", "trend_summary", "trend_url"],
		missingMaterial: [missingMaterial],
		highIntentSignal: true,
		privateSensitive: false,
		processingPolicy: {
			canUseForSynthesis: false,
			canUseForCreator: false,
			canUseForPublishing: false,
			autoRunnableGapTypes: [],
			manualGapReasons: [gapType],
		},
	};
}

function buildResearchRadarGapQueueItem(input: {
	readonly item: ResearchRadarItem;
	readonly sourceProfile: SourceProfile;
	readonly gapType: string;
	readonly missingMaterial: string;
	readonly reason: string;
}): NewGapQueueItem {
	return {
		sourceProfileId: input.sourceProfile.id,
		documentId: input.sourceProfile.documentId,
		gapType: input.gapType,
		reason: input.reason,
		automationSafety: GapQueueAutomationSafety.ManualRequired,
		priority: 70,
		priorityFactors: {
			sourceValue: 0.7,
			topicDensity: input.item.topicIds.length > 0 ? 0.5 : 0,
			freshness: 0.8,
			contentRelevance: input.item.mappingStatus === ResearchRadarMappingStatus.weak ? 0.5 : 0.3,
			automationSafety: 0.4,
		},
		automationMetadata: {
			canRunAutomatically: false,
			manualReason: input.gapType,
			missingMaterial: input.missingMaterial,
			resolvesMissingMaterial: [input.missingMaterial],
			researchRadarItemId: input.item.id,
			trendTitle: input.item.title,
			trendUrl: input.item.url,
			trendDomain: input.item.domain,
		},
	};
}

function researchRadarDocumentId(itemId: string): string {
	return `research-radar-${itemId}`;
}

async function mapTrendToOwnedKnowledge(
	input: NormalizedResearchRadarItemInput,
	synthesisRepo: ISynthesisRepository,
): Promise<ResearchRadarResult<OwnedKnowledgeMapping>> {
	const trendText = `${input.title} ${input.summary} ${input.domain}`;
	const topicMatches = await findTopicMatches(trendText, synthesisRepo);
	if (isErr(topicMatches)) return topicMatches;
	const claimMatches = await findClaimMatches(trendText, synthesisRepo);
	if (isErr(claimMatches)) return claimMatches;
	const openQuestionMatches = await findOpenQuestionMatches(trendText, synthesisRepo);
	if (isErr(openQuestionMatches)) return openQuestionMatches;
	const evidenceMatches = await findEvidenceMatches(trendText, claimMatches.value, synthesisRepo);
	if (isErr(evidenceMatches)) return evidenceMatches;
	const bestSimilarity = maxScore([
		...topicMatches.value,
		...claimMatches.value,
		...openQuestionMatches.value,
		...evidenceMatches.value,
	]);
	const evaluation = evaluateResearchRadarMapping({
		topicMatches: topicMatches.value.length,
		claimMatches: claimMatches.value.length,
		evidenceMatches: evidenceMatches.value.length,
		openQuestionMatches: openQuestionMatches.value.length,
		bestSimilarity,
	});
	return ok({
		topicIds: uniqueStrings(topicMatches.value.map((match) => match.item.topic.id)),
		claimIds: uniqueStrings(claimMatches.value.map((match) => match.item.id)),
		evidenceIds: uniqueStrings(evidenceMatches.value.map((match) => match.item.id)),
		openQuestionIds: uniqueStrings(openQuestionMatches.value.map((match) => match.item.id)),
		mappingStatus: evaluation.mappingStatus,
		mappingConfidence: evaluation.mappingConfidence,
		contentPlanningEligible: evaluation.contentPlanningEligible,
		groundingSummary: evaluation.groundingSummary,
		warnings: evaluation.warnings,
		bestSimilarity,
	});
}

async function findTopicMatches(
	trendText: string,
	synthesisRepo: ISynthesisRepository,
): Promise<ResearchRadarResult<readonly ScoredMatch<TopicPageListItem>[]>> {
	const topics = await synthesisRepo.findTopicPages({ limit: 100, offset: 0 });
	if (isErr(topics)) return topics;
	return ok(
		rankMatches(
			trendText,
			topics.value.items,
			(item) =>
				`${item.topic.title} ${item.topic.description ?? ""} ${item.page.title} ${item.page.summary}`,
			TOPIC_MATCH_THRESHOLD,
			8,
		),
	);
}

async function findClaimMatches(
	trendText: string,
	synthesisRepo: ISynthesisRepository,
): Promise<ResearchRadarResult<readonly ScoredMatch<Claim>[]>> {
	const claims = await synthesisRepo.findClaims({ limit: 150, offset: 0 });
	if (isErr(claims)) return claims;
	return ok(
		rankMatches(
			trendText,
			claims.value.items,
			(claim) => claim.statement,
			CLAIM_MATCH_THRESHOLD,
			10,
		),
	);
}

async function findOpenQuestionMatches(
	trendText: string,
	synthesisRepo: ISynthesisRepository,
): Promise<ResearchRadarResult<readonly ScoredMatch<SynthesisInsight>[]>> {
	const openQuestions = await synthesisRepo.findInsights(
		{ limit: 100, offset: 0 },
		{ insightType: "open_question" },
	);
	if (isErr(openQuestions)) return openQuestions;
	return ok(
		rankMatches(
			trendText,
			openQuestions.value.items,
			(openQuestion) => openQuestion.text,
			OPEN_QUESTION_MATCH_THRESHOLD,
			8,
		),
	);
}

async function findEvidenceMatches(
	trendText: string,
	claimMatches: readonly ScoredMatch<Claim>[],
	synthesisRepo: ISynthesisRepository,
): Promise<ResearchRadarResult<readonly ScoredMatch<EvidenceRecord>[]>> {
	const evidence: EvidenceRecord[] = [];
	for (const claim of claimMatches.slice(0, 8)) {
		const result = await synthesisRepo.findEvidenceByClaimId(claim.item.id);
		if (isErr(result)) return result;
		evidence.push(...result.value);
	}
	return ok(
		rankMatches(trendText, evidence, (record) => record.excerpt, EVIDENCE_MATCH_THRESHOLD, 10),
	);
}

function buildResearchRadarInsert(
	input: NormalizedResearchRadarItemInput,
	mapping: OwnedKnowledgeMapping,
): NewResearchRadarItem {
	return {
		source: input.source,
		status: ResearchRadarStatus.new,
		domain: input.domain,
		title: input.title,
		summary: input.summary,
		url: input.url,
		observedAt: input.observedAt,
		topicIds: mapping.topicIds,
		claimIds: mapping.claimIds,
		evidenceIds: mapping.evidenceIds,
		openQuestionIds: mapping.openQuestionIds,
		mappingStatus: mapping.mappingStatus,
		mappingConfidence: mapping.mappingConfidence,
		contentPlanningEligible: mapping.contentPlanningEligible,
		groundingSummary: mapping.groundingSummary,
		deduplicationKey: input.deduplicationKey,
		metadata: {
			...input.metadata,
			researchRadarMapping: {
				bestSimilarity: mapping.bestSimilarity,
				warnings: mapping.warnings,
				actorId: input.actorId,
			},
		},
	};
}

function rankMatches<T>(
	trendText: string,
	items: readonly T[],
	textForItem: (item: T) => string,
	threshold: number,
	limit: number,
): readonly ScoredMatch<T>[] {
	return items
		.map((item) => ({ item, score: textSimilarity(trendText, textForItem(item)) }))
		.filter((match) => match.score >= threshold)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit);
}

function textSimilarity(left: string, right: string): number {
	const leftTokens = tokenize(left);
	const rightTokens = tokenize(right);
	if (leftTokens.size === 0 || rightTokens.size === 0) return 0;
	const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length;
	const union = new Set([...leftTokens, ...rightTokens]).size;
	const jaccard = intersection / union;
	const containment = intersection / Math.min(leftTokens.size, rightTokens.size);
	return Math.max(jaccard, containment * 0.85);
}

function tokenize(text: string): Set<string> {
	return new Set(
		text
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, " ")
			.split(/\s+/)
			.filter((token) => token.length > 2 && !STOP_WORDS.has(token)),
	);
}

const STOP_WORDS = new Set([
	"and",
	"are",
	"but",
	"for",
	"from",
	"has",
	"have",
	"into",
	"not",
	"that",
	"the",
	"their",
	"this",
	"with",
	"will",
]);

function maxScore(matches: readonly ScoredMatch<unknown>[]): number {
	return matches.reduce((max, match) => Math.max(max, match.score), 0);
}

function validateResearchRadarItemInput(
	input: ResearchRadarItemInput,
): ResearchRadarResult<NormalizedResearchRadarItemInput> {
	const title = validateText(input.title, "Title", 3, 240);
	if (isErr(title)) return title;
	const summary = validateText(input.summary, "Summary", 10, 4000);
	if (isErr(summary)) return summary;
	const domain = validateEnum(input.domain, researchRadarDomainValues, "Research Radar domain");
	if (isErr(domain)) return domain;
	const source =
		input.source === undefined
			? ok(ResearchRadarSource.manual)
			: validateEnum(input.source, researchRadarSourceValues, "Research Radar source");
	if (isErr(source)) return source;
	const url = validateOptionalUrl(input.url);
	if (isErr(url)) return url;
	const observedAt = validateOptionalDate(input.observedAt, "Observed date");
	if (isErr(observedAt)) return observedAt;
	const deduplicationKey = normalizeOptionalText(input.deduplicationKey);
	if (deduplicationKey !== null && deduplicationKey.length > 512) {
		return err(invalidData("Research Radar deduplication key must be 512 characters or fewer."));
	}
	return ok({
		title: title.value,
		summary: summary.value,
		domain: domain.value,
		source: source.value,
		url: url.value,
		observedAt: observedAt.value,
		metadata: input.metadata ?? {},
		deduplicationKey,
		actorId: normalizeOptionalText(input.actorId),
	});
}

function validateResearchRadarFilters(
	filters: ResearchRadarFilters,
): ResearchRadarResult<ResearchRadarFilters> {
	const status = validateOptionalEnumFilter(
		filters.status,
		researchRadarStatusValues,
		"Research Radar status",
	);
	if (isErr(status)) return status;
	const domain = validateOptionalEnumFilter(
		filters.domain,
		researchRadarDomainValues,
		"Research Radar domain",
	);
	if (isErr(domain)) return domain;
	const source = validateOptionalEnumFilter(
		filters.source,
		researchRadarSourceValues,
		"Research Radar source",
	);
	if (isErr(source)) return source;
	const mappingStatus = validateOptionalEnumFilter(
		filters.mappingStatus,
		researchRadarMappingStatusValues,
		"Research Radar mapping status",
	);
	if (isErr(mappingStatus)) return mappingStatus;
	return ok({
		...filters,
		...(status.value !== undefined && { status: status.value }),
		...(domain.value !== undefined && { domain: domain.value }),
		...(source.value !== undefined && { source: source.value }),
		...(mappingStatus.value !== undefined && { mappingStatus: mappingStatus.value }),
	});
}

async function validateManualMappingInput(
	input: ResearchRadarManualMappingInput,
	synthesisRepo: ISynthesisRepository,
): Promise<
	ResearchRadarResult<{
		readonly topicIds: readonly string[];
		readonly claimIds: readonly string[];
		readonly openQuestionIds: readonly string[];
	}>
> {
	const topicIds = validateIdArray(input.topicIds ?? [], "Topic ID");
	if (isErr(topicIds)) return topicIds;
	const claimIds = validateIdArray(input.claimIds ?? [], "Claim ID");
	if (isErr(claimIds)) return claimIds;
	const openQuestionIds = validateIdArray(input.openQuestionIds ?? [], "Open Question ID");
	if (isErr(openQuestionIds)) return openQuestionIds;
	if (topicIds.value.length + claimIds.value.length + openQuestionIds.value.length === 0) {
		return err(invalidData("At least one owned-knowledge mapping is required."));
	}
	const topicsExist = await ensureTopicsExist(topicIds.value, synthesisRepo);
	if (isErr(topicsExist)) return topicsExist;
	const claimsExist = await ensureClaimsExist(claimIds.value, synthesisRepo);
	if (isErr(claimsExist)) return claimsExist;
	const openQuestionsExist = await ensureOpenQuestionsExist(openQuestionIds.value, synthesisRepo);
	if (isErr(openQuestionsExist)) return openQuestionsExist;
	return ok({
		topicIds: topicIds.value,
		claimIds: claimIds.value,
		openQuestionIds: openQuestionIds.value,
	});
}

async function ensureTopicsExist(
	topicIds: readonly string[],
	synthesisRepo: ISynthesisRepository,
): Promise<ResearchRadarResult<void>> {
	for (const topicId of topicIds) {
		const topic = await synthesisRepo.findTopicById(topicId);
		if (isErr(topic)) return topic;
		if (topic.value === null) return err(notFound(`Topic ${topicId} was not found.`));
	}
	return ok(undefined);
}

async function ensureClaimsExist(
	claimIds: readonly string[],
	synthesisRepo: ISynthesisRepository,
): Promise<ResearchRadarResult<void>> {
	for (const claimId of claimIds) {
		const claim = await synthesisRepo.findClaimById(claimId);
		if (isErr(claim)) return claim;
		if (claim.value === null) return err(notFound(`Claim ${claimId} was not found.`));
	}
	return ok(undefined);
}

async function ensureOpenQuestionsExist(
	openQuestionIds: readonly string[],
	synthesisRepo: ISynthesisRepository,
): Promise<ResearchRadarResult<void>> {
	if (openQuestionIds.length === 0) return ok(undefined);
	const openQuestions = await synthesisRepo.findInsights(
		{ limit: 200, offset: 0 },
		{ insightType: "open_question" },
	);
	if (isErr(openQuestions)) return openQuestions;
	const knownIds = new Set(openQuestions.value.items.map((openQuestion) => openQuestion.id));
	const missing = openQuestionIds.find((openQuestionId) => !knownIds.has(openQuestionId));
	if (missing !== undefined) return err(notFound(`Open Question ${missing} was not found.`));
	return ok(undefined);
}

function inferManualMappingSimilarity(input: {
	readonly topicIds: readonly string[];
	readonly claimIds: readonly string[];
	readonly evidenceIds: readonly string[];
	readonly openQuestionIds: readonly string[];
}): number {
	if (
		input.topicIds.length > 0 &&
		(input.claimIds.length > 0 || input.evidenceIds.length > 0 || input.openQuestionIds.length > 0)
	) {
		return 0.62;
	}
	return 0.34;
}

function validatePagination(
	limit: number | undefined,
	offset: number | undefined,
): ResearchRadarResult<PaginationParams> {
	const normalizedLimit = limit ?? DEFAULT_LIMIT;
	const normalizedOffset = offset ?? 0;
	if (!Number.isInteger(normalizedLimit) || normalizedLimit < 1 || normalizedLimit > MAX_LIMIT) {
		return err(invalidData(`Limit must be an integer between 1 and ${MAX_LIMIT}.`));
	}
	if (!Number.isInteger(normalizedOffset) || normalizedOffset < 0) {
		return err(invalidData("Offset must be a non-negative integer."));
	}
	return ok({ limit: normalizedLimit, offset: normalizedOffset });
}

function validateText(
	value: string,
	label: string,
	minLength: number,
	maxLength: number,
): ResearchRadarResult<string> {
	const normalized = value.trim().replace(/\s+/g, " ");
	if (normalized.length < minLength) {
		return err(invalidData(`${label} must be at least ${minLength} characters.`));
	}
	if (normalized.length > maxLength) {
		return err(invalidData(`${label} must be at most ${maxLength} characters.`));
	}
	return ok(normalized);
}

function validateId(value: string, label: string): ResearchRadarResult<string> {
	const normalized = value.trim();
	if (normalized.length === 0) return err(invalidData(`${label} is required.`));
	return ok(normalized);
}

function validateIdArray(
	values: readonly string[],
	label: string,
): ResearchRadarResult<readonly string[]> {
	const normalized = uniqueStrings(values);
	if (normalized.some((value) => value.length === 0)) {
		return err(invalidData(`${label} cannot be blank.`));
	}
	return ok(normalized);
}

function validateGapType(value: string): ResearchRadarResult<string> {
	const normalized = value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "");
	if (normalized.length < 3) {
		return err(invalidData("Gap type must be at least 3 characters."));
	}
	if (normalized.length > 160) {
		return err(invalidData("Gap type must be at most 160 characters."));
	}
	return ok(normalized);
}

function validateOptionalUrl(value: string | null | undefined): ResearchRadarResult<string | null> {
	const normalized = normalizeOptionalText(value);
	if (normalized === null) return ok(null);
	try {
		return ok(new URL(normalized).toString());
	} catch {
		return err(invalidData("Trend URL must be a valid absolute URL."));
	}
}

function validateOptionalDate(value: Date | undefined, label: string): ResearchRadarResult<Date> {
	if (value === undefined) return ok(new Date());
	if (Number.isNaN(value.getTime())) return err(invalidData(`${label} is invalid.`));
	return ok(value);
}

function validateEnum<T extends string>(
	value: string,
	values: readonly T[],
	label: string,
): ResearchRadarResult<T> {
	if (!isOneOf(values, value)) {
		return err(invalidData(`${label} is not supported.`));
	}
	return ok(value);
}

function validateOptionalEnumFilter<T extends string>(
	value: T | readonly T[] | undefined,
	values: readonly T[],
	label: string,
): ResearchRadarResult<T | readonly T[] | undefined> {
	if (value === undefined) return ok(undefined);
	const candidates = Array.isArray(value) ? value : [value];
	const invalid = candidates.find((candidate) => !isOneOf(values, candidate));
	if (invalid !== undefined) return err(invalidData(`${label} ${invalid} is not supported.`));
	return ok(value);
}

function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
	return values.includes(value as T);
}

function normalizeOptionalText(value: string | null | undefined): string | null {
	if (value === null || value === undefined) return null;
	const normalized = value.trim();
	return normalized.length === 0 ? null : normalized;
}

function uniqueStrings(values: readonly string[]): string[] {
	return [...new Set(values.map((value) => value.trim()).filter((value) => value.length > 0))];
}

function slugify(value: string): string {
	const slug = value
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 200);
	return slug.length === 0 ? "research-radar-topic" : slug;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseResearchRadarCsv(
	csvText: string,
): ResearchRadarResult<
	readonly { readonly row: number; readonly input: ResearchRadarItemInput }[]
> {
	const lines = csvText
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
	if (lines.length < 2)
		return err(invalidData("Research Radar CSV must include a header and rows."));
	const headerLine = lines[0];
	if (headerLine === undefined) return err(invalidData("Research Radar CSV header is missing."));
	const headers = parseCsvLine(headerLine).map(normalizeHeader);
	for (const required of ["title", "summary", "domain"]) {
		if (!headers.includes(required))
			return err(invalidData(`Research Radar CSV missing ${required}.`));
	}
	return ok(
		lines.slice(1).map((line, index) => ({
			row: index + 2,
			input: csvRecordToResearchRadarInput(headers, parseCsvLine(line)),
		})),
	);
}

function csvRecordToResearchRadarInput(
	headers: readonly string[],
	values: readonly string[],
): ResearchRadarItemInput {
	const record = new Map(headers.map((header, index) => [header, values[index]?.trim() ?? ""]));
	const observedAt = parseOptionalCsvDate(record.get("observedat") ?? "");
	return {
		title: record.get("title") ?? "",
		summary: record.get("summary") ?? "",
		domain: record.get("domain") as ResearchRadarDomainValue,
		url: normalizeOptionalText(record.get("url") ?? ""),
		metadata: readCsvMetadata(record),
		...(observedAt !== null && { observedAt }),
	};
}

function readCsvMetadata(record: ReadonlyMap<string, string>): Record<string, unknown> {
	const sourceName = normalizeOptionalText(record.get("sourcename") ?? "");
	const sourceNote = normalizeOptionalText(record.get("sourcenote") ?? "");
	return {
		...(sourceName !== null && { sourceName }),
		...(sourceNote !== null && { sourceNote }),
	};
}

function parseOptionalCsvDate(value: string): Date | null {
	const normalized = normalizeOptionalText(value);
	if (normalized === null) return null;
	const date = new Date(normalized);
	return Number.isNaN(date.getTime()) ? null : date;
}

function normalizeHeader(value: string): string {
	return value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "");
}

function parseCsvLine(line: string): readonly string[] {
	const values: string[] = [];
	let current = "";
	let inQuotes = false;
	for (let index = 0; index < line.length; index += 1) {
		const char = line[index];
		const next = line[index + 1];
		if (char === '"' && inQuotes && next === '"') {
			current += '"';
			index += 1;
			continue;
		}
		if (char === '"') {
			inQuotes = !inQuotes;
			continue;
		}
		if (char === "," && !inQuotes) {
			values.push(current);
			current = "";
			continue;
		}
		current += char;
	}
	values.push(current);
	return values;
}

function notFound(message: string): DatabaseError {
	return { code: "NOT_FOUND", message };
}

function invalidData(message: string): DatabaseError {
	return { code: "INVALID_DATA", message };
}
