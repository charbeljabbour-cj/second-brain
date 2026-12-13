/**
 * Creator Repository
 *
 * Persists Content Ideas and their source grounding links.
 */

import { ok, tryCatchAsync } from "@my-second-brain/shared";
import { and, asc, count, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import {
	type ContentAngleType,
	type ContentAudience,
	type ContentCalendarApprovalState,
	type ContentCalendarItem,
	type ContentCalendarStatus,
	type ContentDraft,
	type ContentDraftGrounding,
	type ContentDraftPlatform,
	type ContentDraftRefinementMessage,
	type ContentDraftRefinementRole,
	type ContentDraftStatus,
	type ContentDraftVersion,
	type ContentIdea,
	type ContentIdeaEvent,
	type ContentIdeaFormat,
	type ContentIdeaGrounding,
	type ContentIdeaStatus,
	type ContentMemoryItem,
	type ContentMemorySourceType,
	type ContentPerformanceFeedback,
	type ContentSeries,
	type ContentSeriesItem,
	type ContentSeriesStatus,
	type ContentSourceStrength,
	type NewContentCalendarItem,
	type NewContentDraft,
	type NewContentDraftGrounding,
	type NewContentDraftRefinementMessage,
	type NewContentIdea,
	type NewContentIdeaEvent,
	type NewContentIdeaGrounding,
	type NewContentMemoryItem,
	type NewContentPerformanceFeedback,
	type NewContentSeries,
	type NewContentSeriesItem,
	type NewPublishSnapshot,
	type NewPublishingAuditEvent,
	type NewPublishingJob,
	type NewPublishingJobEvent,
	type NewPublishingPlatformAccount,
	type NewResearchRadarItem,
	type NewResearchRadarTask,
	type PerformanceFeedbackSource,
	type PerformanceFeedbackTargetType,
	type PublishSnapshot,
	type PublishSnapshotStatus,
	type PublishingAuditEvent,
	type PublishingAuditEventType,
	type PublishingJob,
	type PublishingJobEvent,
	type PublishingJobEventType,
	type PublishingJobStatus,
	type PublishingPlatformAccount,
	type PublishingPlatformConnectionStatus,
	type ResearchRadarDomain,
	type ResearchRadarItem,
	type ResearchRadarMappingStatus,
	type ResearchRadarSource,
	type ResearchRadarStatus,
	type ResearchRadarTask,
	type ResearchRadarTaskStatus,
	type ResearchRadarTaskType,
	contentCalendarItems,
	contentDraftGroundings,
	contentDraftRefinementMessages,
	contentDraftVersions,
	contentDrafts,
	contentIdeaEvents,
	contentIdeaGroundings,
	contentIdeas,
	contentMemoryItems,
	contentPerformanceFeedback,
	contentSeries,
	contentSeriesItems,
	publishSnapshots,
	publishingAuditEvents,
	publishingJobEvents,
	publishingJobs,
	publishingPlatformAccounts,
	researchRadarItems,
	researchRadarTasks,
} from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

type DatabaseTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface ContentIdeaWithGrounding {
	readonly idea: ContentIdea;
	readonly groundings: readonly ContentIdeaGrounding[];
	readonly events: readonly ContentIdeaEvent[];
}

export interface NewContentIdeaWithGrounding {
	readonly idea: NewContentIdea;
	readonly groundings: readonly NewContentIdeaGrounding[];
}

export interface ContentDraftWithGrounding {
	readonly draft: ContentDraft;
	readonly groundings: readonly ContentDraftGrounding[];
}

export interface NewContentDraftWithGrounding {
	readonly draft: NewContentDraft;
	readonly groundings: readonly NewContentDraftGrounding[];
}

export interface ContentIdeaFilters {
	readonly status?: ContentIdeaStatus | readonly ContentIdeaStatus[];
	readonly targetFormat?: ContentIdeaFormat | readonly ContentIdeaFormat[];
	readonly audience?: ContentAudience | readonly ContentAudience[];
	readonly sourceStrength?: ContentSourceStrength | readonly ContentSourceStrength[];
	readonly topicId?: string;
	readonly minNovelty?: number;
}

export interface ContentIdeaLifecycleUpdate {
	readonly status?: ContentIdeaStatus;
	readonly annotation?: string | null;
	readonly mergedIntoIdeaId?: string | null;
	readonly lastActionAt?: Date | null;
	readonly savedAt?: Date | null;
	readonly rejectedAt?: Date | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentMemoryFilters {
	readonly sourceType?: ContentMemorySourceType | readonly ContentMemorySourceType[];
	readonly status?: string | readonly string[];
}

export interface ContentDraftFilters {
	readonly contentIdeaId?: string;
	readonly targetFormat?: ContentIdeaFormat | readonly ContentIdeaFormat[];
	readonly targetPlatform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly status?: ContentDraftStatus | readonly ContentDraftStatus[];
}

export interface ContentDraftRevisionUpdate {
	readonly title?: string;
	readonly body?: string;
	readonly status?: ContentDraftStatus;
	readonly actorId?: string | null;
	readonly changeSummary?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ContentDraftPlanningUpdate {
	readonly metadata: Record<string, unknown>;
}

export interface ContentSeriesWithItems {
	readonly series: ContentSeries;
	readonly items: readonly ContentSeriesItem[];
}

export interface ContentSeriesFilters {
	readonly status?: ContentSeriesStatus | readonly ContentSeriesStatus[];
	readonly audience?: ContentAudience | readonly ContentAudience[];
}

export interface ContentSeriesUpdate {
	readonly title?: string;
	readonly thesis?: string;
	readonly arc?: string;
	readonly audience?: ContentAudience;
	readonly platformMix?: readonly string[];
	readonly status?: ContentSeriesStatus;
	readonly metadata?: Record<string, unknown>;
}

export type ContentSeriesItemInput = Omit<
	NewContentSeriesItem,
	"contentSeriesId" | "createdAt" | "updatedAt"
>;

export interface ContentCalendarFilters {
	readonly itemType?:
		| ContentSeriesItemInput["itemType"]
		| readonly ContentSeriesItemInput["itemType"][];
	readonly targetPlatform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly contentSeriesId?: string;
	readonly topicId?: string;
	readonly status?: ContentCalendarStatus | readonly ContentCalendarStatus[];
	readonly approvalState?: ContentCalendarApprovalState | readonly ContentCalendarApprovalState[];
	readonly plannedFrom?: Date;
	readonly plannedTo?: Date;
}

export interface ContentCalendarItemUpdate {
	readonly status?: ContentCalendarStatus;
	readonly targetPlatform?: ContentDraftPlatform;
	readonly plannedDate?: Date;
	readonly contentSeriesId?: string | null;
	readonly angleType?: ContentAngleType;
	readonly approvalState?: ContentCalendarApprovalState;
	readonly note?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishingPlatformAccountFilters {
	readonly platform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly connectionStatus?:
		| PublishingPlatformConnectionStatus
		| readonly PublishingPlatformConnectionStatus[];
}

export interface PublishSnapshotCancellationUpdate {
	readonly cancelledBy: string;
	readonly cancelledAt: Date;
	readonly cancellationReason: string;
	readonly metadata?: Record<string, unknown>;
}

export interface NewPublishingAuditEventInput {
	readonly eventType: PublishingAuditEventType;
	readonly actorId?: string | null;
	readonly previousStatus?: PublishSnapshotStatus | null;
	readonly newStatus?: PublishSnapshotStatus | null;
	readonly note?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishSnapshotWithAudit {
	readonly snapshot: PublishSnapshot;
	readonly auditEvents: readonly PublishingAuditEvent[];
}

export interface PublishSnapshotFilters {
	readonly contentDraftId?: string;
	readonly targetPlatform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly status?: PublishSnapshotStatus | readonly PublishSnapshotStatus[];
}

export interface PublishingJobUpdate {
	readonly status?: PublishingJobStatus;
	readonly scheduledFor?: Date;
	readonly nextAttemptAt?: Date;
	readonly claimedAt?: Date | null;
	readonly postedAt?: Date | null;
	readonly cancelledAt?: Date | null;
	readonly cancelledBy?: string | null;
	readonly cancellationReason?: string | null;
	readonly attemptCount?: number;
	readonly maxAttempts?: number;
	readonly idempotencyKey?: string;
	readonly platformPostId?: string | null;
	readonly platformUrl?: string | null;
	readonly lastErrorKind?: string | null;
	readonly lastErrorMessage?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface NewPublishingJobEventInput {
	readonly eventType: PublishingJobEventType;
	readonly actorId?: string | null;
	readonly previousStatus?: PublishingJobStatus | null;
	readonly newStatus?: PublishingJobStatus | null;
	readonly note?: string | null;
	readonly errorKind?: string | null;
	readonly errorMessage?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishingJobWithEvents {
	readonly job: PublishingJob;
	readonly events: readonly PublishingJobEvent[];
}

export interface PublishingJobFilters {
	readonly publishSnapshotId?: string;
	readonly contentDraftId?: string;
	readonly targetPlatform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly status?: PublishingJobStatus | readonly PublishingJobStatus[];
	readonly dueBefore?: Date;
}

export interface PublishingJobClaimConditions {
	readonly statuses: readonly PublishingJobStatus[];
	readonly dueBefore: Date;
}

export interface ContentPerformanceFeedbackFilters {
	readonly targetType?: PerformanceFeedbackTargetType | readonly PerformanceFeedbackTargetType[];
	readonly targetId?: string;
	readonly publishSnapshotId?: string;
	readonly contentIdeaId?: string;
	readonly contentDraftId?: string;
	readonly contentSeriesId?: string;
	readonly topicId?: string;
	readonly claimId?: string;
	readonly evidenceId?: string;
	readonly angleType?: ContentAngleType | readonly ContentAngleType[];
	readonly platform?: ContentDraftPlatform | readonly ContentDraftPlatform[];
	readonly format?: ContentIdeaFormat | readonly ContentIdeaFormat[];
	readonly source?: PerformanceFeedbackSource | readonly PerformanceFeedbackSource[];
	readonly occurredFrom?: Date;
	readonly occurredTo?: Date;
}

export interface ResearchRadarFilters {
	readonly status?: ResearchRadarStatus | readonly ResearchRadarStatus[];
	readonly domain?: ResearchRadarDomain | readonly ResearchRadarDomain[];
	readonly source?: ResearchRadarSource | readonly ResearchRadarSource[];
	readonly mappingStatus?: ResearchRadarMappingStatus | readonly ResearchRadarMappingStatus[];
	readonly contentPlanningEligible?: boolean;
	readonly topicId?: string;
	readonly claimId?: string;
	readonly evidenceId?: string;
	readonly openQuestionId?: string;
	readonly observedFrom?: Date;
	readonly observedTo?: Date;
}

export interface ResearchRadarTaskFilters {
	readonly researchRadarItemId?: string;
	readonly taskType?: ResearchRadarTaskType | readonly ResearchRadarTaskType[];
	readonly status?: ResearchRadarTaskStatus | readonly ResearchRadarTaskStatus[];
	readonly topicId?: string;
	readonly gapQueueItemId?: string;
}

export interface ResearchRadarItemUpdate {
	readonly source?: ResearchRadarSource;
	readonly status?: ResearchRadarStatus;
	readonly domain?: ResearchRadarDomain;
	readonly title?: string;
	readonly summary?: string;
	readonly url?: string | null;
	readonly observedAt?: Date;
	readonly topicIds?: readonly string[];
	readonly claimIds?: readonly string[];
	readonly evidenceIds?: readonly string[];
	readonly openQuestionIds?: readonly string[];
	readonly mappingStatus?: ResearchRadarMappingStatus;
	readonly mappingConfidence?: number;
	readonly contentPlanningEligible?: boolean;
	readonly groundingSummary?: string;
	readonly ownerNote?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ICreatorRepository {
	createIdeas(
		items: readonly NewContentIdeaWithGrounding[],
	): RepositoryResult<readonly ContentIdeaWithGrounding[]>;
	findIdeas(
		pagination?: PaginationParams,
		filters?: ContentIdeaFilters,
	): RepositoryResult<PaginatedResult<ContentIdeaWithGrounding>>;
	findIdeaById(id: string): RepositoryResult<ContentIdeaWithGrounding | null>;
	findGroundingsByIdeaIds(
		ideaIds: readonly string[],
	): RepositoryResult<readonly ContentIdeaGrounding[]>;
	updateIdeaLifecycle(
		id: string,
		data: ContentIdeaLifecycleUpdate,
	): RepositoryResult<ContentIdeaWithGrounding | null>;
	createIdeaEvent(data: NewContentIdeaEvent): RepositoryResult<ContentIdeaEvent>;
	findIdeaEventsByIdeaIds(
		ideaIds: readonly string[],
	): RepositoryResult<readonly ContentIdeaEvent[]>;
	createDraft(item: NewContentDraftWithGrounding): RepositoryResult<ContentDraftWithGrounding>;
	findDrafts(
		pagination?: PaginationParams,
		filters?: ContentDraftFilters,
	): RepositoryResult<PaginatedResult<ContentDraftWithGrounding>>;
	findDraftById(id: string): RepositoryResult<ContentDraftWithGrounding | null>;
	findDraftGroundingsByDraftIds(
		draftIds: readonly string[],
	): RepositoryResult<readonly ContentDraftGrounding[]>;
	findDraftVersionsByDraftId(draftId: string): RepositoryResult<readonly ContentDraftVersion[]>;
	updateDraftRevision(
		id: string,
		data: ContentDraftRevisionUpdate,
	): RepositoryResult<{
		readonly draft: ContentDraftWithGrounding;
		readonly version: ContentDraftVersion;
	} | null>;
	updateDraftPlanning(
		id: string,
		data: ContentDraftPlanningUpdate,
	): RepositoryResult<ContentDraftWithGrounding | null>;
	deleteDraft(id: string): RepositoryResult<boolean>;
	findDraftRefinementMessages(
		draftId: string,
	): RepositoryResult<readonly ContentDraftRefinementMessage[]>;
	appendDraftRefinementMessages(
		messages: readonly NewContentDraftRefinementMessage[],
	): RepositoryResult<readonly ContentDraftRefinementMessage[]>;
	createContentSeries(data: NewContentSeries): RepositoryResult<ContentSeriesWithItems>;
	updateContentSeries(
		id: string,
		data: ContentSeriesUpdate,
	): RepositoryResult<ContentSeriesWithItems | null>;
	findContentSeries(
		pagination?: PaginationParams,
		filters?: ContentSeriesFilters,
	): RepositoryResult<PaginatedResult<ContentSeriesWithItems>>;
	findContentSeriesById(id: string): RepositoryResult<ContentSeriesWithItems | null>;
	upsertContentSeriesItem(
		seriesId: string,
		item: ContentSeriesItemInput,
	): RepositoryResult<ContentSeriesWithItems | null>;
	upsertContentCalendarItem(data: NewContentCalendarItem): RepositoryResult<ContentCalendarItem>;
	updateContentCalendarItem(
		id: string,
		data: ContentCalendarItemUpdate,
	): RepositoryResult<ContentCalendarItem | null>;
	findContentCalendarItems(
		pagination?: PaginationParams,
		filters?: ContentCalendarFilters,
	): RepositoryResult<PaginatedResult<ContentCalendarItem>>;
	findContentCalendarItemById(id: string): RepositoryResult<ContentCalendarItem | null>;
	upsertPublishingPlatformAccount(
		data: NewPublishingPlatformAccount,
	): RepositoryResult<PublishingPlatformAccount>;
	findPublishingPlatformAccounts(
		pagination?: PaginationParams,
		filters?: PublishingPlatformAccountFilters,
	): RepositoryResult<PaginatedResult<PublishingPlatformAccount>>;
	findPublishingPlatformAccount(
		platform: ContentDraftPlatform,
		accountKey: string,
	): RepositoryResult<PublishingPlatformAccount | null>;
	createPublishSnapshot(
		data: NewPublishSnapshot,
		auditEvents: readonly NewPublishingAuditEventInput[],
	): RepositoryResult<PublishSnapshotWithAudit>;
	cancelPublishSnapshot(
		id: string,
		data: PublishSnapshotCancellationUpdate,
		auditEvent: NewPublishingAuditEventInput,
	): RepositoryResult<PublishSnapshotWithAudit | null>;
	findPublishSnapshots(
		pagination?: PaginationParams,
		filters?: PublishSnapshotFilters,
	): RepositoryResult<PaginatedResult<PublishSnapshot>>;
	findPublishSnapshotById(id: string): RepositoryResult<PublishSnapshot | null>;
	findPublishingAuditEventsBySnapshotId(
		snapshotId: string,
	): RepositoryResult<readonly PublishingAuditEvent[]>;
	createPublishingJob(
		data: NewPublishingJob,
		events: readonly NewPublishingJobEventInput[],
	): RepositoryResult<PublishingJobWithEvents>;
	updatePublishingJob(
		id: string,
		data: PublishingJobUpdate,
		events?: readonly NewPublishingJobEventInput[],
		expectedStatus?: PublishingJobStatus,
	): RepositoryResult<PublishingJobWithEvents | null>;
	claimPublishingJob(
		id: string,
		data: PublishingJobUpdate,
		events: readonly NewPublishingJobEventInput[],
		conditions: PublishingJobClaimConditions,
	): RepositoryResult<PublishingJobWithEvents | null>;
	findPublishingJobs(
		pagination?: PaginationParams,
		filters?: PublishingJobFilters,
	): RepositoryResult<PaginatedResult<PublishingJob>>;
	findPublishingJobById(id: string): RepositoryResult<PublishingJob | null>;
	findPublishingJobBySnapshotId(snapshotId: string): RepositoryResult<PublishingJob | null>;
	findPublishingJobEventsByJobId(jobId: string): RepositoryResult<readonly PublishingJobEvent[]>;
	upsertContentMemoryItem(data: NewContentMemoryItem): RepositoryResult<ContentMemoryItem>;
	findContentMemoryItems(
		pagination?: PaginationParams,
		filters?: ContentMemoryFilters,
	): RepositoryResult<PaginatedResult<ContentMemoryItem>>;
	createPerformanceFeedback(
		data: NewContentPerformanceFeedback,
	): RepositoryResult<ContentPerformanceFeedback>;
	findPerformanceFeedback(
		pagination?: PaginationParams,
		filters?: ContentPerformanceFeedbackFilters,
	): RepositoryResult<PaginatedResult<ContentPerformanceFeedback>>;
	createResearchRadarItem(data: NewResearchRadarItem): RepositoryResult<ResearchRadarItem>;
	findResearchRadarItemById(id: string): RepositoryResult<ResearchRadarItem | null>;
	findResearchRadarItems(
		pagination?: PaginationParams,
		filters?: ResearchRadarFilters,
	): RepositoryResult<PaginatedResult<ResearchRadarItem>>;
	updateResearchRadarItem(
		id: string,
		data: ResearchRadarItemUpdate,
	): RepositoryResult<ResearchRadarItem | null>;
	createResearchRadarTask(data: NewResearchRadarTask): RepositoryResult<ResearchRadarTask>;
	findResearchRadarTasks(
		pagination?: PaginationParams,
		filters?: ResearchRadarTaskFilters,
	): RepositoryResult<PaginatedResult<ResearchRadarTask>>;
}

export function createCreatorRepository(db: Database): ICreatorRepository {
	return {
		async createIdeas(
			items: readonly NewContentIdeaWithGrounding[],
		): RepositoryResult<readonly ContentIdeaWithGrounding[]> {
			if (items.length === 0) return ok([]);
			return tryCatchAsync(
				async () => db.transaction((tx) => createIdeaRows(tx, items)),
				(e) => mapDatabaseError(e, "creator.createIdeas"),
			);
		},

		async findIdeas(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: ContentIdeaFilters,
		): RepositoryResult<PaginatedResult<ContentIdeaWithGrounding>> {
			return tryCatchAsync(
				async () => {
					const topicIdeaIds = await findTopicIdeaIds(db, filters?.topicId);
					if (topicIdeaIds !== undefined && topicIdeaIds.length === 0) {
						return emptyPaginatedResult(pagination);
					}

					const conditions = buildFilterConditions(filters, topicIdeaIds);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db.select({ count: count() }).from(contentIdeas).where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(contentIdeas)
						.where(where)
						.orderBy(desc(contentIdeas.rankScore), desc(contentIdeas.createdAt))
						.limit(pagination.limit)
						.offset(pagination.offset);

					const hydrated = await hydrateIdeas(db, items);

					return {
						items: hydrated,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findIdeas"),
			);
		},

		async findIdeaById(id: string): RepositoryResult<ContentIdeaWithGrounding | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db.select().from(contentIdeas).where(eq(contentIdeas.id, id)).limit(1);
					const idea = rows[0];
					if (idea === undefined) return null;
					return (await hydrateIdeas(db, [idea]))[0] ?? null;
				},
				(e) => mapDatabaseError(e, "creator.findIdeaById"),
			);
		},

		async findGroundingsByIdeaIds(
			ideaIds: readonly string[],
		): RepositoryResult<readonly ContentIdeaGrounding[]> {
			if (ideaIds.length === 0) return ok([]);
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(contentIdeaGroundings)
						.where(inArray(contentIdeaGroundings.contentIdeaId, [...ideaIds])),
				(e) => mapDatabaseError(e, "creator.findGroundingsByIdeaIds"),
			);
		},

		async updateIdeaLifecycle(
			id: string,
			data: ContentIdeaLifecycleUpdate,
		): RepositoryResult<ContentIdeaWithGrounding | null> {
			return tryCatchAsync(
				async () => {
					const update = buildLifecycleUpdate(data);
					const updated = (
						await db.update(contentIdeas).set(update).where(eq(contentIdeas.id, id)).returning()
					)[0];
					if (updated === undefined) return null;
					return (await hydrateIdeas(db, [updated]))[0] ?? null;
				},
				(e) => mapDatabaseError(e, "creator.updateIdeaLifecycle"),
			);
		},

		async createIdeaEvent(data: NewContentIdeaEvent): RepositoryResult<ContentIdeaEvent> {
			return tryCatchAsync(
				async () => {
					const created = (await db.insert(contentIdeaEvents).values(data).returning())[0];
					if (created === undefined) throw new Error("Content Idea event insert returned no rows.");
					return created;
				},
				(e) => mapDatabaseError(e, "creator.createIdeaEvent"),
			);
		},

		async findIdeaEventsByIdeaIds(
			ideaIds: readonly string[],
		): RepositoryResult<readonly ContentIdeaEvent[]> {
			if (ideaIds.length === 0) return ok([]);
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(contentIdeaEvents)
						.where(inArray(contentIdeaEvents.contentIdeaId, [...ideaIds]))
						.orderBy(desc(contentIdeaEvents.createdAt)),
				(e) => mapDatabaseError(e, "creator.findIdeaEventsByIdeaIds"),
			);
		},

		async createDraft(
			item: NewContentDraftWithGrounding,
		): RepositoryResult<ContentDraftWithGrounding> {
			return tryCatchAsync(
				async () => db.transaction((tx) => createDraftRow(tx, item)),
				(e) => mapDatabaseError(e, "creator.createDraft"),
			);
		},

		async findDrafts(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: ContentDraftFilters,
		): RepositoryResult<PaginatedResult<ContentDraftWithGrounding>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildDraftFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db.select({ count: count() }).from(contentDrafts).where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(contentDrafts)
						.where(where)
						.orderBy(desc(contentDrafts.createdAt))
						.limit(pagination.limit)
						.offset(pagination.offset);
					const hydrated = await hydrateDrafts(db, items);
					return {
						items: hydrated,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findDrafts"),
			);
		},

		async findDraftById(id: string): RepositoryResult<ContentDraftWithGrounding | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(contentDrafts)
						.where(eq(contentDrafts.id, id))
						.limit(1);
					const draft = rows[0];
					if (draft === undefined) return null;
					return (await hydrateDrafts(db, [draft]))[0] ?? null;
				},
				(e) => mapDatabaseError(e, "creator.findDraftById"),
			);
		},

		async findDraftGroundingsByDraftIds(
			draftIds: readonly string[],
		): RepositoryResult<readonly ContentDraftGrounding[]> {
			if (draftIds.length === 0) return ok([]);
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(contentDraftGroundings)
						.where(inArray(contentDraftGroundings.contentDraftId, [...draftIds])),
				(e) => mapDatabaseError(e, "creator.findDraftGroundingsByDraftIds"),
			);
		},

		async findDraftVersionsByDraftId(
			draftId: string,
		): RepositoryResult<readonly ContentDraftVersion[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(contentDraftVersions)
						.where(eq(contentDraftVersions.contentDraftId, draftId))
						.orderBy(desc(contentDraftVersions.version)),
				(e) => mapDatabaseError(e, "creator.findDraftVersionsByDraftId"),
			);
		},

		async updateDraftRevision(
			id: string,
			data: ContentDraftRevisionUpdate,
		): RepositoryResult<{
			readonly draft: ContentDraftWithGrounding;
			readonly version: ContentDraftVersion;
		} | null> {
			return tryCatchAsync(
				async () => db.transaction((tx) => updateDraftRevisionRow(tx, id, data)),
				(e) => mapDatabaseError(e, "creator.updateDraftRevision"),
			);
		},

		async updateDraftPlanning(
			id: string,
			data: ContentDraftPlanningUpdate,
		): RepositoryResult<ContentDraftWithGrounding | null> {
			return tryCatchAsync(
				async () => {
					const current = (
						await db.select().from(contentDrafts).where(eq(contentDrafts.id, id)).limit(1)
					)[0];
					if (current === undefined) return null;
					const updated = (
						await db
							.update(contentDrafts)
							.set({
								metadata: {
									...current.metadata,
									...data.metadata,
								},
								updatedAt: new Date(),
							})
							.where(eq(contentDrafts.id, id))
							.returning()
					)[0];
					if (updated === undefined) return null;
					return (await hydrateDrafts(db, [updated]))[0] ?? null;
				},
				(e) => mapDatabaseError(e, "creator.updateDraftPlanning"),
			);
		},

		async deleteDraft(id: string): RepositoryResult<boolean> {
			return tryCatchAsync(
				async () => db.transaction((tx) => deleteDraftRow(tx, id)),
				(e) => mapDatabaseError(e, "creator.deleteDraft"),
			);
		},

		async findDraftRefinementMessages(
			draftId: string,
		): RepositoryResult<readonly ContentDraftRefinementMessage[]> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(contentDraftRefinementMessages)
						.where(eq(contentDraftRefinementMessages.contentDraftId, draftId))
						.orderBy(
							asc(contentDraftRefinementMessages.createdAt),
							asc(contentDraftRefinementMessages.id),
						);
					return rows.map(mapDraftRefinementMessage);
				},
				(e) => mapDatabaseError(e, "creator.findDraftRefinementMessages"),
			);
		},

		async appendDraftRefinementMessages(
			messages: readonly NewContentDraftRefinementMessage[],
		): RepositoryResult<readonly ContentDraftRefinementMessage[]> {
			return tryCatchAsync(
				async () => {
					if (messages.length === 0) return [];
					const rows = await db
						.insert(contentDraftRefinementMessages)
						.values(
							messages.map((message) => ({
								contentDraftId: message.contentDraftId,
								role: message.role,
								content: message.content,
								proposedTitle: message.proposedTitle ?? null,
								proposedBody: message.proposedBody ?? null,
								modelId: message.modelId ?? null,
								metadata: message.metadata ?? {},
							})),
						)
						.returning();
					return rows.map(mapDraftRefinementMessage);
				},
				(e) => mapDatabaseError(e, "creator.appendDraftRefinementMessages"),
			);
		},

		async createContentSeries(data: NewContentSeries): RepositoryResult<ContentSeriesWithItems> {
			return tryCatchAsync(
				async () => {
					const created = (
						await db.insert(contentSeries).values(normalizeContentSeries(data)).returning()
					)[0];
					if (created === undefined) throw new Error("Content Series insert returned no rows.");
					return { series: created, items: [] };
				},
				(e) => mapDatabaseError(e, "creator.createContentSeries"),
			);
		},

		async updateContentSeries(
			id: string,
			data: ContentSeriesUpdate,
		): RepositoryResult<ContentSeriesWithItems | null> {
			return tryCatchAsync(
				async () => {
					const updated = (
						await db
							.update(contentSeries)
							.set(buildContentSeriesUpdate(data))
							.where(eq(contentSeries.id, id))
							.returning()
					)[0];
					if (updated === undefined) return null;
					return (await hydrateContentSeries(db, [updated]))[0] ?? null;
				},
				(e) => mapDatabaseError(e, "creator.updateContentSeries"),
			);
		},

		async findContentSeries(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: ContentSeriesFilters,
		): RepositoryResult<PaginatedResult<ContentSeriesWithItems>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildSeriesFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db.select({ count: count() }).from(contentSeries).where(where);
					const total = countRows[0]?.count ?? 0;
					const rows = await db
						.select()
						.from(contentSeries)
						.where(where)
						.orderBy(desc(contentSeries.updatedAt))
						.limit(pagination.limit)
						.offset(pagination.offset);
					const items = await hydrateContentSeries(db, rows);
					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + rows.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findContentSeries"),
			);
		},

		async findContentSeriesById(id: string): RepositoryResult<ContentSeriesWithItems | null> {
			return tryCatchAsync(
				async () => {
					const row = (
						await db.select().from(contentSeries).where(eq(contentSeries.id, id)).limit(1)
					)[0];
					if (row === undefined) return null;
					return (await hydrateContentSeries(db, [row]))[0] ?? null;
				},
				(e) => mapDatabaseError(e, "creator.findContentSeriesById"),
			);
		},

		async upsertContentSeriesItem(
			seriesId: string,
			item: ContentSeriesItemInput,
		): RepositoryResult<ContentSeriesWithItems | null> {
			return tryCatchAsync(
				async () => db.transaction((tx) => upsertContentSeriesItemRow(tx, seriesId, item)),
				(e) => mapDatabaseError(e, "creator.upsertContentSeriesItem"),
			);
		},

		async upsertContentCalendarItem(
			data: NewContentCalendarItem,
		): RepositoryResult<ContentCalendarItem> {
			return tryCatchAsync(
				async () => {
					const values = normalizeContentCalendarItem(data);
					const created = (
						await db
							.insert(contentCalendarItems)
							.values(values)
							.onConflictDoUpdate({
								target: [contentCalendarItems.itemType, contentCalendarItems.itemId],
								set: {
									status: values.status,
									targetPlatform: values.targetPlatform,
									plannedDate: values.plannedDate,
									contentSeriesId: values.contentSeriesId,
									angleType: values.angleType,
									approvalState: values.approvalState,
									note: values.note,
									metadata: values.metadata,
									updatedAt: values.updatedAt,
								},
							})
							.returning()
					)[0];
					if (created === undefined) throw new Error("Content Calendar upsert returned no rows.");
					return created;
				},
				(e) => mapDatabaseError(e, "creator.upsertContentCalendarItem"),
			);
		},

		async updateContentCalendarItem(
			id: string,
			data: ContentCalendarItemUpdate,
		): RepositoryResult<ContentCalendarItem | null> {
			return tryCatchAsync(
				async () => {
					const updated = (
						await db
							.update(contentCalendarItems)
							.set(buildContentCalendarItemUpdate(data))
							.where(eq(contentCalendarItems.id, id))
							.returning()
					)[0];
					return updated ?? null;
				},
				(e) => mapDatabaseError(e, "creator.updateContentCalendarItem"),
			);
		},

		async findContentCalendarItems(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: ContentCalendarFilters,
		): RepositoryResult<PaginatedResult<ContentCalendarItem>> {
			return tryCatchAsync(
				async () => {
					const conditions = await buildCalendarFilterConditions(db, filters);
					if (conditions === null) return emptyPaginatedResult(pagination);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db
						.select({ count: count() })
						.from(contentCalendarItems)
						.where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(contentCalendarItems)
						.where(where)
						.orderBy(asc(contentCalendarItems.plannedDate), asc(contentCalendarItems.createdAt))
						.limit(pagination.limit)
						.offset(pagination.offset);
					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findContentCalendarItems"),
			);
		},

		async findContentCalendarItemById(id: string): RepositoryResult<ContentCalendarItem | null> {
			return tryCatchAsync(
				async () => {
					const row = (
						await db
							.select()
							.from(contentCalendarItems)
							.where(eq(contentCalendarItems.id, id))
							.limit(1)
					)[0];
					return row ?? null;
				},
				(e) => mapDatabaseError(e, "creator.findContentCalendarItemById"),
			);
		},

		async upsertPublishingPlatformAccount(
			data: NewPublishingPlatformAccount,
		): RepositoryResult<PublishingPlatformAccount> {
			return tryCatchAsync(
				async () => {
					const values = normalizePublishingPlatformAccount(data);
					const created = (
						await db
							.insert(publishingPlatformAccounts)
							.values(values)
							.onConflictDoUpdate({
								target: [
									publishingPlatformAccounts.platform,
									publishingPlatformAccounts.accountKey,
								],
								set: {
									displayName: values.displayName,
									externalAccountId: values.externalAccountId,
									connectionStatus: values.connectionStatus,
									canPost: values.canPost,
									credentialSource: values.credentialSource,
									missingCredentialKeys: values.missingCredentialKeys,
									capabilities: values.capabilities,
									lastCheckedAt: values.lastCheckedAt,
									lastErrorKind: values.lastErrorKind,
									lastErrorMessage: values.lastErrorMessage,
									metadata: values.metadata,
									updatedAt: values.updatedAt,
								},
							})
							.returning()
					)[0];
					if (created === undefined) {
						throw new Error("Publishing platform account upsert returned no rows.");
					}
					return created;
				},
				(e) => mapDatabaseError(e, "creator.upsertPublishingPlatformAccount"),
			);
		},

		async findPublishingPlatformAccounts(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: PublishingPlatformAccountFilters,
		): RepositoryResult<PaginatedResult<PublishingPlatformAccount>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildPublishingPlatformAccountFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db
						.select({ count: count() })
						.from(publishingPlatformAccounts)
						.where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(publishingPlatformAccounts)
						.where(where)
						.orderBy(
							asc(publishingPlatformAccounts.platform),
							asc(publishingPlatformAccounts.accountKey),
						)
						.limit(pagination.limit)
						.offset(pagination.offset);
					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findPublishingPlatformAccounts"),
			);
		},

		async findPublishingPlatformAccount(
			platform: ContentDraftPlatform,
			accountKey: string,
		): RepositoryResult<PublishingPlatformAccount | null> {
			return tryCatchAsync(
				async () => {
					const row = (
						await db
							.select()
							.from(publishingPlatformAccounts)
							.where(
								and(
									eq(publishingPlatformAccounts.platform, platform),
									eq(publishingPlatformAccounts.accountKey, accountKey),
								),
							)
							.limit(1)
					)[0];
					return row ?? null;
				},
				(e) => mapDatabaseError(e, "creator.findPublishingPlatformAccount"),
			);
		},

		async createPublishSnapshot(
			data: NewPublishSnapshot,
			auditEvents: readonly NewPublishingAuditEventInput[],
		): RepositoryResult<PublishSnapshotWithAudit> {
			return tryCatchAsync(
				async () => db.transaction((tx) => createPublishSnapshotRow(tx, data, auditEvents)),
				(e) => mapDatabaseError(e, "creator.createPublishSnapshot"),
			);
		},

		async cancelPublishSnapshot(
			id: string,
			data: PublishSnapshotCancellationUpdate,
			auditEvent: NewPublishingAuditEventInput,
		): RepositoryResult<PublishSnapshotWithAudit | null> {
			return tryCatchAsync(
				async () => db.transaction((tx) => cancelPublishSnapshotRow(tx, id, data, auditEvent)),
				(e) => mapDatabaseError(e, "creator.cancelPublishSnapshot"),
			);
		},

		async findPublishSnapshots(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: PublishSnapshotFilters,
		): RepositoryResult<PaginatedResult<PublishSnapshot>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildPublishSnapshotFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db.select({ count: count() }).from(publishSnapshots).where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(publishSnapshots)
						.where(where)
						.orderBy(desc(publishSnapshots.approvedAt), desc(publishSnapshots.createdAt))
						.limit(pagination.limit)
						.offset(pagination.offset);
					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findPublishSnapshots"),
			);
		},

		async findPublishSnapshotById(id: string): RepositoryResult<PublishSnapshot | null> {
			return tryCatchAsync(
				async () => {
					const row = (
						await db.select().from(publishSnapshots).where(eq(publishSnapshots.id, id)).limit(1)
					)[0];
					return row ?? null;
				},
				(e) => mapDatabaseError(e, "creator.findPublishSnapshotById"),
			);
		},

		async findPublishingAuditEventsBySnapshotId(
			snapshotId: string,
		): RepositoryResult<readonly PublishingAuditEvent[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(publishingAuditEvents)
						.where(eq(publishingAuditEvents.publishSnapshotId, snapshotId))
						.orderBy(asc(publishingAuditEvents.createdAt)),
				(e) => mapDatabaseError(e, "creator.findPublishingAuditEventsBySnapshotId"),
			);
		},

		async createPublishingJob(
			data: NewPublishingJob,
			events: readonly NewPublishingJobEventInput[],
		): RepositoryResult<PublishingJobWithEvents> {
			return tryCatchAsync(
				async () => db.transaction((tx) => createPublishingJobRow(tx, data, events)),
				(e) => mapDatabaseError(e, "creator.createPublishingJob"),
			);
		},

		async updatePublishingJob(
			id: string,
			data: PublishingJobUpdate,
			events: readonly NewPublishingJobEventInput[] = [],
			expectedStatus?: PublishingJobStatus,
		): RepositoryResult<PublishingJobWithEvents | null> {
			return tryCatchAsync(
				async () =>
					db.transaction((tx) => updatePublishingJobRow(tx, id, data, events, expectedStatus)),
				(e) => mapDatabaseError(e, "creator.updatePublishingJob"),
			);
		},

		async claimPublishingJob(
			id: string,
			data: PublishingJobUpdate,
			events: readonly NewPublishingJobEventInput[],
			conditions: PublishingJobClaimConditions,
		): RepositoryResult<PublishingJobWithEvents | null> {
			return tryCatchAsync(
				async () => db.transaction((tx) => claimPublishingJobRow(tx, id, data, events, conditions)),
				(e) => mapDatabaseError(e, "creator.claimPublishingJob"),
			);
		},

		async findPublishingJobs(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: PublishingJobFilters,
		): RepositoryResult<PaginatedResult<PublishingJob>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildPublishingJobFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db.select({ count: count() }).from(publishingJobs).where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(publishingJobs)
						.where(where)
						.orderBy(asc(publishingJobs.nextAttemptAt), desc(publishingJobs.createdAt))
						.limit(pagination.limit)
						.offset(pagination.offset);
					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findPublishingJobs"),
			);
		},

		async findPublishingJobById(id: string): RepositoryResult<PublishingJob | null> {
			return tryCatchAsync(
				async () => {
					const row = (
						await db.select().from(publishingJobs).where(eq(publishingJobs.id, id)).limit(1)
					)[0];
					return row ?? null;
				},
				(e) => mapDatabaseError(e, "creator.findPublishingJobById"),
			);
		},

		async findPublishingJobBySnapshotId(
			snapshotId: string,
		): RepositoryResult<PublishingJob | null> {
			return tryCatchAsync(
				async () => {
					const row = (
						await db
							.select()
							.from(publishingJobs)
							.where(eq(publishingJobs.publishSnapshotId, snapshotId))
							.orderBy(desc(publishingJobs.createdAt))
							.limit(1)
					)[0];
					return row ?? null;
				},
				(e) => mapDatabaseError(e, "creator.findPublishingJobBySnapshotId"),
			);
		},

		async findPublishingJobEventsByJobId(
			jobId: string,
		): RepositoryResult<readonly PublishingJobEvent[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(publishingJobEvents)
						.where(eq(publishingJobEvents.publishingJobId, jobId))
						.orderBy(asc(publishingJobEvents.createdAt)),
				(e) => mapDatabaseError(e, "creator.findPublishingJobEventsByJobId"),
			);
		},

		async upsertContentMemoryItem(data: NewContentMemoryItem): RepositoryResult<ContentMemoryItem> {
			return tryCatchAsync(
				async () => {
					const values = normalizeContentMemoryItem(data);
					const created = (
						await db
							.insert(contentMemoryItems)
							.values(values)
							.onConflictDoUpdate({
								target: [contentMemoryItems.sourceType, contentMemoryItems.sourceId],
								set: {
									title: values.title,
									summary: values.summary,
									targetFormat: values.targetFormat,
									audience: values.audience,
									angleType: values.angleType,
									topicIds: values.topicIds,
									claimIds: values.claimIds,
									evidenceIds: values.evidenceIds,
									status: values.status,
									metadata: values.metadata,
									lastUsedAt: values.lastUsedAt,
									updatedAt: values.updatedAt,
								},
							})
							.returning()
					)[0];
					if (created === undefined) throw new Error("Content Memory upsert returned no rows.");
					return created;
				},
				(e) => mapDatabaseError(e, "creator.upsertContentMemoryItem"),
			);
		},

		async findContentMemoryItems(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: ContentMemoryFilters,
		): RepositoryResult<PaginatedResult<ContentMemoryItem>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildMemoryFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db
						.select({ count: count() })
						.from(contentMemoryItems)
						.where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(contentMemoryItems)
						.where(where)
						.orderBy(desc(contentMemoryItems.updatedAt))
						.limit(pagination.limit)
						.offset(pagination.offset);
					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findContentMemoryItems"),
			);
		},

		async createPerformanceFeedback(
			data: NewContentPerformanceFeedback,
		): RepositoryResult<ContentPerformanceFeedback> {
			return tryCatchAsync(
				async () => {
					const created = (
						await db
							.insert(contentPerformanceFeedback)
							.values(normalizePerformanceFeedback(data))
							.returning()
					)[0];
					if (created === undefined) {
						throw new Error("Performance Feedback insert returned no rows.");
					}
					return created;
				},
				(e) => mapDatabaseError(e, "creator.createPerformanceFeedback"),
			);
		},

		async findPerformanceFeedback(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: ContentPerformanceFeedbackFilters,
		): RepositoryResult<PaginatedResult<ContentPerformanceFeedback>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildPerformanceFeedbackFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db
						.select({ count: count() })
						.from(contentPerformanceFeedback)
						.where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(contentPerformanceFeedback)
						.where(where)
						.orderBy(
							desc(contentPerformanceFeedback.occurredAt),
							desc(contentPerformanceFeedback.createdAt),
						)
						.limit(pagination.limit)
						.offset(pagination.offset);
					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findPerformanceFeedback"),
			);
		},

		async createResearchRadarItem(data: NewResearchRadarItem): RepositoryResult<ResearchRadarItem> {
			return tryCatchAsync(
				async () => {
					const created = (
						await db.insert(researchRadarItems).values(normalizeResearchRadarItem(data)).returning()
					)[0];
					if (created === undefined) {
						throw new Error("Research Radar insert returned no rows.");
					}
					return created;
				},
				(e) => mapDatabaseError(e, "creator.createResearchRadarItem"),
			);
		},

		async findResearchRadarItemById(id: string): RepositoryResult<ResearchRadarItem | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(researchRadarItems)
						.where(eq(researchRadarItems.id, id))
						.limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "creator.findResearchRadarItemById"),
			);
		},

		async findResearchRadarItems(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: ResearchRadarFilters,
		): RepositoryResult<PaginatedResult<ResearchRadarItem>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildResearchRadarFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db
						.select({ count: count() })
						.from(researchRadarItems)
						.where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(researchRadarItems)
						.where(where)
						.orderBy(desc(researchRadarItems.observedAt), desc(researchRadarItems.createdAt))
						.limit(pagination.limit)
						.offset(pagination.offset);
					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findResearchRadarItems"),
			);
		},

		async updateResearchRadarItem(
			id: string,
			data: ResearchRadarItemUpdate,
		): RepositoryResult<ResearchRadarItem | null> {
			return tryCatchAsync(
				async () => {
					const updated = (
						await db
							.update(researchRadarItems)
							.set(normalizeResearchRadarItemUpdate(data))
							.where(eq(researchRadarItems.id, id))
							.returning()
					)[0];
					return updated ?? null;
				},
				(e) => mapDatabaseError(e, "creator.updateResearchRadarItem"),
			);
		},

		async createResearchRadarTask(data: NewResearchRadarTask): RepositoryResult<ResearchRadarTask> {
			return tryCatchAsync(
				async () => {
					const created = (
						await db
							.insert(researchRadarTasks)
							.values({
								...data,
								status: data.status ?? "open",
								topicId: data.topicId ?? null,
								gapQueueItemId: data.gapQueueItemId ?? null,
								metadata: data.metadata ?? {},
							})
							.returning()
					)[0];
					if (created === undefined) {
						throw new Error("Research Radar task insert returned no rows.");
					}
					return created;
				},
				(e) => mapDatabaseError(e, "creator.createResearchRadarTask"),
			);
		},

		async findResearchRadarTasks(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: ResearchRadarTaskFilters,
		): RepositoryResult<PaginatedResult<ResearchRadarTask>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildResearchRadarTaskFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db
						.select({ count: count() })
						.from(researchRadarTasks)
						.where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(researchRadarTasks)
						.where(where)
						.orderBy(desc(researchRadarTasks.updatedAt), desc(researchRadarTasks.createdAt))
						.limit(pagination.limit)
						.offset(pagination.offset);
					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "creator.findResearchRadarTasks"),
			);
		},
	};
}

async function createIdeaRows(
	tx: DatabaseTransaction,
	items: readonly NewContentIdeaWithGrounding[],
): Promise<readonly ContentIdeaWithGrounding[]> {
	const output: ContentIdeaWithGrounding[] = [];
	for (const item of items) {
		const created = (await tx.insert(contentIdeas).values(item.idea).returning())[0];
		if (created === undefined) throw new Error("Content Idea insert returned no rows.");
		const groundings =
			item.groundings.length === 0
				? []
				: await tx
						.insert(contentIdeaGroundings)
						.values(
							item.groundings.map((grounding) => ({
								contentIdeaId: created.id,
								groundingType: grounding.groundingType,
								groundingId: grounding.groundingId,
								role: grounding.role ?? "supports",
								strength: grounding.strength ?? 1,
							})),
						)
						.returning();
		output.push({ idea: created, groundings, events: [] });
	}
	return output;
}

async function createDraftRow(
	tx: DatabaseTransaction,
	item: NewContentDraftWithGrounding,
): Promise<ContentDraftWithGrounding> {
	const created = (
		await tx.insert(contentDrafts).values(normalizeContentDraft(item.draft)).returning()
	)[0];
	if (created === undefined) throw new Error("Content Draft insert returned no rows.");
	await tx.insert(contentDraftVersions).values({
		contentDraftId: created.id,
		version: 1,
		title: created.title,
		body: created.body,
		status: created.status,
		source: getInitialDraftVersionSource(created.metadata),
		actorId: readActorId(created.metadata),
		changeSummary: getInitialDraftVersionSummary(created.metadata),
		metadata: {
			generationBatchId: created.generationBatchId,
			modelId: created.modelId,
			promptVersion: created.promptVersion,
			...(readRegeneratedFromDraftId(created.metadata) !== null && {
				regeneratedFromDraftId: readRegeneratedFromDraftId(created.metadata),
			}),
		},
	});
	const groundings =
		item.groundings.length === 0
			? []
			: await tx
					.insert(contentDraftGroundings)
					.values(
						item.groundings.map((grounding) => ({
							contentDraftId: created.id,
							groundingType: grounding.groundingType,
							groundingId: grounding.groundingId,
							role: grounding.role ?? "supports",
							strength: grounding.strength ?? 1,
						})),
					)
					.returning();
	return { draft: created, groundings };
}

/**
 * Delete a draft together with the records that only exist to describe it.
 *
 * Versions, groundings, refinement messages, publish snapshots, publishing jobs
 * and publishing audit events are removed by database cascades. Three things
 * are not, and are cleared here:
 *
 * - the Content Memory entry, which is keyed by a plain source id rather than a
 *   foreign key, and would otherwise keep raising reuse warnings against a
 *   draft that no longer exists;
 * - series and calendar placements, which identify their target by an untyped
 *   item id and would otherwise dangle in the planner.
 *
 * Recorded performance feedback is deliberately left alone: its draft link is
 * nulled by the database, so what a piece achieved outlives the piece.
 */
async function deleteDraftRow(tx: DatabaseTransaction, id: string): Promise<boolean> {
	const existing = (
		await tx
			.select({ id: contentDrafts.id })
			.from(contentDrafts)
			.where(eq(contentDrafts.id, id))
			.limit(1)
	)[0];
	if (existing === undefined) return false;

	await tx
		.delete(contentMemoryItems)
		.where(
			and(eq(contentMemoryItems.sourceType, "content_draft"), eq(contentMemoryItems.sourceId, id)),
		);
	await tx
		.delete(contentSeriesItems)
		.where(
			and(eq(contentSeriesItems.itemType, "content_draft"), eq(contentSeriesItems.itemId, id)),
		);
	await tx
		.delete(contentCalendarItems)
		.where(
			and(eq(contentCalendarItems.itemType, "content_draft"), eq(contentCalendarItems.itemId, id)),
		);
	await tx.delete(contentDrafts).where(eq(contentDrafts.id, id));
	return true;
}

function mapDraftRefinementMessage(row: {
	readonly id: string;
	readonly contentDraftId: string;
	readonly role: ContentDraftRefinementRole;
	readonly content: string;
	readonly proposedTitle: string | null;
	readonly proposedBody: string | null;
	readonly modelId: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
}): ContentDraftRefinementMessage {
	return {
		id: row.id,
		contentDraftId: row.contentDraftId,
		role: row.role,
		content: row.content,
		proposedTitle: row.proposedTitle,
		proposedBody: row.proposedBody,
		modelId: row.modelId,
		metadata: row.metadata,
		createdAt: row.createdAt,
	};
}

async function updateDraftRevisionRow(
	tx: DatabaseTransaction,
	id: string,
	data: ContentDraftRevisionUpdate,
): Promise<{
	readonly draft: ContentDraftWithGrounding;
	readonly version: ContentDraftVersion;
} | null> {
	const current = (
		await tx.select().from(contentDrafts).where(eq(contentDrafts.id, id)).limit(1)
	)[0];
	if (current === undefined) return null;
	const metadata = {
		...current.metadata,
		...(data.metadata ?? {}),
		lastEditedAt: new Date().toISOString(),
	};
	const updated = (
		await tx
			.update(contentDrafts)
			.set({
				...(data.title !== undefined && { title: data.title }),
				...(data.body !== undefined && { body: data.body }),
				...(data.status !== undefined && { status: data.status }),
				metadata,
				updatedAt: new Date(),
			})
			.where(eq(contentDrafts.id, id))
			.returning()
	)[0];
	if (updated === undefined) return null;
	const latestVersion = (
		await tx
			.select({ version: contentDraftVersions.version })
			.from(contentDraftVersions)
			.where(eq(contentDraftVersions.contentDraftId, id))
			.orderBy(desc(contentDraftVersions.version))
			.limit(1)
	)[0]?.version;
	const version = (
		await tx
			.insert(contentDraftVersions)
			.values({
				contentDraftId: id,
				version: (latestVersion ?? 0) + 1,
				title: updated.title,
				body: updated.body,
				status: updated.status,
				source: "edited",
				actorId: data.actorId ?? null,
				changeSummary: data.changeSummary ?? null,
				metadata: data.metadata ?? {},
			})
			.returning()
	)[0];
	if (version === undefined) throw new Error("Content Draft version insert returned no rows.");
	const groundings = await tx
		.select()
		.from(contentDraftGroundings)
		.where(eq(contentDraftGroundings.contentDraftId, id));
	return { draft: { draft: updated, groundings }, version };
}

async function createPublishSnapshotRow(
	tx: DatabaseTransaction,
	data: NewPublishSnapshot,
	auditEvents: readonly NewPublishingAuditEventInput[],
): Promise<PublishSnapshotWithAudit> {
	const created = (
		await tx.insert(publishSnapshots).values(normalizePublishSnapshot(data)).returning()
	)[0];
	if (created === undefined) throw new Error("Publish snapshot insert returned no rows.");
	const events = await createPublishingAuditEventRows(tx, created, auditEvents);
	return { snapshot: created, auditEvents: events };
}

async function cancelPublishSnapshotRow(
	tx: DatabaseTransaction,
	id: string,
	data: PublishSnapshotCancellationUpdate,
	auditEvent: NewPublishingAuditEventInput,
): Promise<PublishSnapshotWithAudit | null> {
	const current = (
		await tx.select().from(publishSnapshots).where(eq(publishSnapshots.id, id)).limit(1)
	)[0];
	if (current === undefined) return null;
	const updated = (
		await tx
			.update(publishSnapshots)
			.set({
				status: "cancelled",
				cancelledBy: data.cancelledBy,
				cancelledAt: data.cancelledAt,
				cancellationReason: data.cancellationReason,
				metadata: {
					...current.metadata,
					...(data.metadata ?? {}),
				},
				updatedAt: new Date(),
			})
			.where(eq(publishSnapshots.id, id))
			.returning()
	)[0];
	if (updated === undefined) return null;
	const events = await createPublishingAuditEventRows(tx, updated, [
		{
			...auditEvent,
			previousStatus: current.status,
			newStatus: updated.status,
		},
	]);
	return { snapshot: updated, auditEvents: events };
}

async function createPublishingAuditEventRows(
	tx: DatabaseTransaction,
	snapshot: PublishSnapshot,
	events: readonly NewPublishingAuditEventInput[],
): Promise<readonly PublishingAuditEvent[]> {
	if (events.length === 0) return [];
	return tx
		.insert(publishingAuditEvents)
		.values(
			events.map(
				(event): NewPublishingAuditEvent => ({
					publishSnapshotId: snapshot.id,
					contentDraftId: snapshot.contentDraftId,
					contentDraftVersionId: snapshot.contentDraftVersionId,
					eventType: event.eventType,
					actorId: event.actorId ?? null,
					previousStatus: event.previousStatus ?? null,
					newStatus: event.newStatus ?? null,
					note: event.note ?? null,
					metadata: event.metadata ?? {},
				}),
			),
		)
		.returning();
}

async function createPublishingJobRow(
	tx: DatabaseTransaction,
	data: NewPublishingJob,
	events: readonly NewPublishingJobEventInput[],
): Promise<PublishingJobWithEvents> {
	const created = (
		await tx.insert(publishingJobs).values(normalizePublishingJob(data)).returning()
	)[0];
	if (created === undefined) throw new Error("Publishing job insert returned no rows.");
	const createdEvents = await createPublishingJobEventRows(tx, created, events);
	return { job: created, events: createdEvents };
}

async function updatePublishingJobRow(
	tx: DatabaseTransaction,
	id: string,
	data: PublishingJobUpdate,
	events: readonly NewPublishingJobEventInput[],
	expectedStatus?: PublishingJobStatus,
): Promise<PublishingJobWithEvents | null> {
	const current = (
		await tx.select().from(publishingJobs).where(eq(publishingJobs.id, id)).limit(1)
	)[0];
	if (current === undefined) return null;
	const updated = (
		await tx
			.update(publishingJobs)
			.set(normalizePublishingJobUpdate(data, current))
			.where(
				and(
					eq(publishingJobs.id, id),
					expectedStatus === undefined ? undefined : eq(publishingJobs.status, expectedStatus),
				),
			)
			.returning()
	)[0];
	if (updated === undefined) return null;
	const createdEvents = await createPublishingJobEventRows(tx, updated, events);
	return { job: updated, events: createdEvents };
}

async function claimPublishingJobRow(
	tx: DatabaseTransaction,
	id: string,
	data: PublishingJobUpdate,
	events: readonly NewPublishingJobEventInput[],
	conditions: PublishingJobClaimConditions,
): Promise<PublishingJobWithEvents | null> {
	if (conditions.statuses.length === 0) return null;
	const claimCondition = and(
		eq(publishingJobs.id, id),
		inArray(publishingJobs.status, conditions.statuses),
		lte(publishingJobs.nextAttemptAt, conditions.dueBefore),
	);
	const current = (await tx.select().from(publishingJobs).where(claimCondition).limit(1))[0];
	if (current === undefined) return null;
	const updated = (
		await tx
			.update(publishingJobs)
			.set(normalizePublishingJobUpdate(data, current))
			.where(claimCondition)
			.returning()
	)[0];
	if (updated === undefined) return null;
	const createdEvents = await createPublishingJobEventRows(tx, updated, events);
	return { job: updated, events: createdEvents };
}

async function createPublishingJobEventRows(
	tx: DatabaseTransaction,
	job: PublishingJob,
	events: readonly NewPublishingJobEventInput[],
): Promise<readonly PublishingJobEvent[]> {
	if (events.length === 0) return [];
	return tx
		.insert(publishingJobEvents)
		.values(
			events.map(
				(event): NewPublishingJobEvent => ({
					publishingJobId: job.id,
					publishSnapshotId: job.publishSnapshotId,
					eventType: event.eventType,
					actorId: event.actorId ?? null,
					previousStatus: event.previousStatus ?? null,
					newStatus: event.newStatus ?? null,
					note: event.note ?? null,
					errorKind: event.errorKind ?? null,
					errorMessage: event.errorMessage ?? null,
					metadata: event.metadata ?? {},
				}),
			),
		)
		.returning();
}

async function upsertContentSeriesItemRow(
	tx: DatabaseTransaction,
	seriesId: string,
	item: ContentSeriesItemInput,
): Promise<ContentSeriesWithItems | null> {
	const series = (
		await tx.select().from(contentSeries).where(eq(contentSeries.id, seriesId)).limit(1)
	)[0];
	if (series === undefined) return null;
	const existingItems = await tx
		.select()
		.from(contentSeriesItems)
		.where(eq(contentSeriesItems.contentSeriesId, seriesId))
		.orderBy(asc(contentSeriesItems.position), asc(contentSeriesItems.createdAt));
	const existingWithoutSource = existingItems.filter(
		(row) => row.itemType !== item.itemType || row.itemId !== item.itemId,
	);
	const requestedPosition = normalizeSeriesPosition(
		item.position,
		existingWithoutSource.length + 1,
	);
	const nextItems = [...existingWithoutSource];
	nextItems.splice(requestedPosition - 1, 0, {
		id: item.id ?? "",
		contentSeriesId: seriesId,
		itemType: item.itemType,
		itemId: item.itemId,
		position: requestedPosition,
		plannedAngle: item.plannedAngle ?? null,
		note: item.note ?? null,
		metadata: item.metadata ?? {},
		createdAt: new Date(),
		updatedAt: new Date(),
	});
	await tx
		.delete(contentSeriesItems)
		.where(
			or(
				eq(contentSeriesItems.contentSeriesId, seriesId),
				and(
					eq(contentSeriesItems.itemType, item.itemType),
					eq(contentSeriesItems.itemId, item.itemId),
				),
			),
		);
	const now = new Date();
	const items =
		nextItems.length === 0
			? []
			: await tx
					.insert(contentSeriesItems)
					.values(
						nextItems.map((row, index) => ({
							contentSeriesId: seriesId,
							itemType: row.itemType,
							itemId: row.itemId,
							position: index + 1,
							plannedAngle: row.plannedAngle,
							note: row.note,
							metadata: row.metadata,
							updatedAt: now,
						})),
					)
					.returning();
	const updatedSeries =
		(
			await tx
				.update(contentSeries)
				.set({ updatedAt: now })
				.where(eq(contentSeries.id, seriesId))
				.returning()
		)[0] ?? series;
	return {
		series: updatedSeries,
		items: [...items].sort((a, b) => a.position - b.position),
	};
}

async function hydrateIdeas(
	db: Database,
	ideas: readonly ContentIdea[],
): Promise<readonly ContentIdeaWithGrounding[]> {
	if (ideas.length === 0) return [];
	const ideaIds = ideas.map((idea) => idea.id);
	const groundings = await db
		.select()
		.from(contentIdeaGroundings)
		.where(inArray(contentIdeaGroundings.contentIdeaId, ideaIds));
	const events = await db
		.select()
		.from(contentIdeaEvents)
		.where(inArray(contentIdeaEvents.contentIdeaId, ideaIds))
		.orderBy(desc(contentIdeaEvents.createdAt));
	return ideas.map((idea) => ({
		idea,
		groundings: groundings.filter((grounding) => grounding.contentIdeaId === idea.id),
		events: events.filter((event) => event.contentIdeaId === idea.id),
	}));
}

async function hydrateDrafts(
	db: Database,
	drafts: readonly ContentDraft[],
): Promise<readonly ContentDraftWithGrounding[]> {
	if (drafts.length === 0) return [];
	const draftIds = drafts.map((draft) => draft.id);
	const groundings = await db
		.select()
		.from(contentDraftGroundings)
		.where(inArray(contentDraftGroundings.contentDraftId, draftIds));
	return drafts.map((draft) => ({
		draft,
		groundings: groundings.filter((grounding) => grounding.contentDraftId === draft.id),
	}));
}

async function hydrateContentSeries(
	db: Database,
	seriesRows: readonly ContentSeries[],
): Promise<readonly ContentSeriesWithItems[]> {
	if (seriesRows.length === 0) return [];
	const seriesIds = seriesRows.map((series) => series.id);
	const items = await db
		.select()
		.from(contentSeriesItems)
		.where(inArray(contentSeriesItems.contentSeriesId, seriesIds))
		.orderBy(asc(contentSeriesItems.position), asc(contentSeriesItems.createdAt));
	return seriesRows.map((series) => ({
		series,
		items: items.filter((item) => item.contentSeriesId === series.id),
	}));
}

async function findTopicIdeaIds(
	db: Database,
	topicId?: string,
): Promise<readonly string[] | undefined> {
	if (topicId === undefined) return undefined;
	const rows = await db
		.select({ contentIdeaId: contentIdeaGroundings.contentIdeaId })
		.from(contentIdeaGroundings)
		.where(
			and(
				eq(contentIdeaGroundings.groundingType, "topic"),
				eq(contentIdeaGroundings.groundingId, topicId),
			),
		);
	return [...new Set(rows.map((row) => row.contentIdeaId))];
}

function normalizeContentSeries(data: NewContentSeries): NewContentSeries {
	return {
		title: data.title,
		thesis: data.thesis,
		arc: data.arc,
		audience: data.audience,
		platformMix: [...(data.platformMix ?? [])],
		status: data.status ?? "active",
		metadata: data.metadata ?? {},
		updatedAt: new Date(),
	};
}

function buildContentSeriesUpdate(data: ContentSeriesUpdate): Partial<NewContentSeries> {
	return {
		...(data.title !== undefined && { title: data.title }),
		...(data.thesis !== undefined && { thesis: data.thesis }),
		...(data.arc !== undefined && { arc: data.arc }),
		...(data.audience !== undefined && { audience: data.audience }),
		...(data.platformMix !== undefined && { platformMix: [...data.platformMix] }),
		...(data.status !== undefined && { status: data.status }),
		...(data.metadata !== undefined && { metadata: data.metadata }),
		updatedAt: new Date(),
	};
}

function normalizeContentCalendarItem(data: NewContentCalendarItem): NewContentCalendarItem {
	return {
		itemType: data.itemType,
		itemId: data.itemId,
		status: data.status ?? "selected",
		targetPlatform: data.targetPlatform,
		plannedDate: data.plannedDate,
		contentSeriesId: data.contentSeriesId ?? null,
		angleType: data.angleType,
		approvalState: data.approvalState ?? "not_reviewed",
		note: data.note ?? null,
		metadata: data.metadata ?? {},
		updatedAt: new Date(),
	};
}

function normalizePublishingPlatformAccount(
	data: NewPublishingPlatformAccount,
): NewPublishingPlatformAccount {
	return {
		platform: data.platform,
		accountKey: data.accountKey,
		displayName: data.displayName,
		externalAccountId: data.externalAccountId ?? null,
		connectionStatus: data.connectionStatus,
		canPost: data.canPost,
		credentialSource: data.credentialSource ?? "deployment_secret",
		missingCredentialKeys: [...(data.missingCredentialKeys ?? [])],
		capabilities: data.capabilities ?? {},
		lastCheckedAt: data.lastCheckedAt ?? new Date(),
		lastErrorKind: data.lastErrorKind ?? null,
		lastErrorMessage: data.lastErrorMessage ?? null,
		metadata: data.metadata ?? {},
		updatedAt: new Date(),
	};
}

function normalizePublishSnapshot(data: NewPublishSnapshot): NewPublishSnapshot {
	return {
		contentDraftId: data.contentDraftId,
		contentDraftVersionId: data.contentDraftVersionId,
		contentIdeaId: data.contentIdeaId,
		sourceDraftVersion: data.sourceDraftVersion,
		finalTitle: data.finalTitle,
		finalText: data.finalText,
		mediaRefs: [...(data.mediaRefs ?? [])],
		targetPlatform: data.targetPlatform,
		status: data.status ?? "approved",
		approvedBy: data.approvedBy,
		approvedAt: data.approvedAt ?? new Date(),
		approvalNote: data.approvalNote ?? null,
		sourceDraftUpdatedAt: data.sourceDraftUpdatedAt,
		metadata: data.metadata ?? {},
		updatedAt: new Date(),
	};
}

function normalizePublishingJob(data: NewPublishingJob): NewPublishingJob {
	if (data.idempotencyKey === undefined) {
		throw new Error("Publishing job idempotency key is required.");
	}
	return {
		...(data.id !== undefined && { id: data.id }),
		publishSnapshotId: data.publishSnapshotId,
		contentDraftId: data.contentDraftId,
		targetPlatform: data.targetPlatform,
		status: data.status ?? "scheduled",
		scheduledFor: data.scheduledFor,
		nextAttemptAt: data.nextAttemptAt ?? data.scheduledFor,
		maxAttempts: data.maxAttempts ?? 3,
		idempotencyKey: data.idempotencyKey,
		metadata: data.metadata ?? {},
		updatedAt: new Date(),
	};
}

function normalizePublishingJobUpdate(
	data: PublishingJobUpdate,
	current: PublishingJob,
): Partial<NewPublishingJob> {
	return {
		...data,
		...(data.metadata !== undefined && { metadata: { ...current.metadata, ...data.metadata } }),
		updatedAt: new Date(),
	};
}

function buildContentCalendarItemUpdate(
	data: ContentCalendarItemUpdate,
): Partial<NewContentCalendarItem> {
	return {
		...(data.status !== undefined && { status: data.status }),
		...(data.targetPlatform !== undefined && { targetPlatform: data.targetPlatform }),
		...(data.plannedDate !== undefined && { plannedDate: data.plannedDate }),
		...(data.contentSeriesId !== undefined && { contentSeriesId: data.contentSeriesId }),
		...(data.angleType !== undefined && { angleType: data.angleType }),
		...(data.approvalState !== undefined && { approvalState: data.approvalState }),
		...(data.note !== undefined && { note: data.note }),
		...(data.metadata !== undefined && { metadata: data.metadata }),
		updatedAt: new Date(),
	};
}

function normalizeSeriesPosition(position: number, maxPosition: number): number {
	if (!Number.isFinite(position)) return maxPosition;
	if (position < 1) return 1;
	return Math.min(Math.trunc(position), maxPosition);
}

function emptyPaginatedResult<T>(pagination: PaginationParams): PaginatedResult<T> {
	return {
		items: [],
		total: 0,
		limit: pagination.limit,
		offset: pagination.offset,
		hasMore: false,
	};
}

function buildFilterConditions(filters?: ContentIdeaFilters, topicIdeaIds?: readonly string[]) {
	const conditions = [];
	if (topicIdeaIds !== undefined) {
		conditions.push(inArray(contentIdeas.id, [...topicIdeaIds]));
	}
	if (filters?.status !== undefined) {
		const status = filters.status;
		conditions.push(
			isReadonlyArray(status)
				? inArray(contentIdeas.status, [...status])
				: eq(contentIdeas.status, status),
		);
	}
	if (filters?.targetFormat !== undefined) {
		const targetFormat = filters.targetFormat;
		conditions.push(
			isReadonlyArray(targetFormat)
				? inArray(contentIdeas.targetFormat, [...targetFormat])
				: eq(contentIdeas.targetFormat, targetFormat),
		);
	}
	if (filters?.audience !== undefined) {
		const audience = filters.audience;
		conditions.push(
			isReadonlyArray(audience)
				? inArray(contentIdeas.audience, [...audience])
				: eq(contentIdeas.audience, audience),
		);
	}
	if (filters?.sourceStrength !== undefined) {
		const sourceStrength = filters.sourceStrength;
		conditions.push(
			isReadonlyArray(sourceStrength)
				? inArray(contentIdeas.sourceStrengthBucket, [...sourceStrength])
				: eq(contentIdeas.sourceStrengthBucket, sourceStrength),
		);
	}
	if (filters?.minNovelty !== undefined) {
		conditions.push(gte(contentIdeas.novelty, filters.minNovelty));
	}
	return conditions.filter(
		(condition): condition is NonNullable<typeof condition> => condition !== undefined,
	);
}

function buildSeriesFilterConditions(filters?: ContentSeriesFilters) {
	const conditions = [];
	if (filters?.status !== undefined) {
		const status = filters.status;
		conditions.push(
			isReadonlyArray(status)
				? inArray(contentSeries.status, [...status])
				: eq(contentSeries.status, status),
		);
	}
	if (filters?.audience !== undefined) {
		const audience = filters.audience;
		conditions.push(
			isReadonlyArray(audience)
				? inArray(contentSeries.audience, [...audience])
				: eq(contentSeries.audience, audience),
		);
	}
	return conditions.filter(
		(condition): condition is NonNullable<typeof condition> => condition !== undefined,
	);
}

async function buildCalendarFilterConditions(db: Database, filters?: ContentCalendarFilters) {
	const topicCondition = await buildCalendarTopicFilterCondition(db, filters?.topicId);
	if (topicCondition === null) return null;
	const conditions = [
		topicCondition,
		...buildCalendarScalarFilterConditions(filters),
		...buildCalendarDateFilterConditions(filters),
	];
	return conditions.filter(
		(condition): condition is NonNullable<typeof condition> => condition !== undefined,
	);
}

async function buildCalendarTopicFilterCondition(db: Database, topicId?: string) {
	if (topicId === undefined) return undefined;
	const sourceIds = await findCalendarSourceIdsForTopic(db, topicId);
	if (sourceIds.ideaIds.length === 0 && sourceIds.draftIds.length === 0) return null;
	const sourceConditions = [
		sourceIds.ideaIds.length === 0
			? undefined
			: and(
					eq(contentCalendarItems.itemType, "content_idea"),
					inArray(contentCalendarItems.itemId, sourceIds.ideaIds),
				),
		sourceIds.draftIds.length === 0
			? undefined
			: and(
					eq(contentCalendarItems.itemType, "content_draft"),
					inArray(contentCalendarItems.itemId, sourceIds.draftIds),
				),
	].filter((condition): condition is NonNullable<typeof condition> => condition !== undefined);
	return or(...sourceConditions);
}

function buildCalendarScalarFilterConditions(filters?: ContentCalendarFilters) {
	const conditions = [];
	if (filters?.itemType !== undefined) {
		const itemType = filters.itemType;
		conditions.push(
			isReadonlyArray(itemType)
				? inArray(contentCalendarItems.itemType, [...itemType])
				: eq(contentCalendarItems.itemType, itemType),
		);
	}
	if (filters?.targetPlatform !== undefined) {
		const targetPlatform = filters.targetPlatform;
		conditions.push(
			isReadonlyArray(targetPlatform)
				? inArray(contentCalendarItems.targetPlatform, [...targetPlatform])
				: eq(contentCalendarItems.targetPlatform, targetPlatform),
		);
	}
	if (filters?.contentSeriesId !== undefined) {
		conditions.push(eq(contentCalendarItems.contentSeriesId, filters.contentSeriesId));
	}
	if (filters?.status !== undefined) {
		const status = filters.status;
		conditions.push(
			isReadonlyArray(status)
				? inArray(contentCalendarItems.status, [...status])
				: eq(contentCalendarItems.status, status),
		);
	}
	if (filters?.approvalState !== undefined) {
		const approvalState = filters.approvalState;
		conditions.push(
			isReadonlyArray(approvalState)
				? inArray(contentCalendarItems.approvalState, [...approvalState])
				: eq(contentCalendarItems.approvalState, approvalState),
		);
	}
	return conditions;
}

function buildCalendarDateFilterConditions(filters?: ContentCalendarFilters) {
	const conditions = [];
	if (filters?.plannedFrom !== undefined) {
		conditions.push(gte(contentCalendarItems.plannedDate, filters.plannedFrom));
	}
	if (filters?.plannedTo !== undefined) {
		conditions.push(lte(contentCalendarItems.plannedDate, filters.plannedTo));
	}
	return conditions;
}

function buildPublishingPlatformAccountFilterConditions(
	filters?: PublishingPlatformAccountFilters,
) {
	const conditions = [];
	if (filters?.platform !== undefined) {
		const platform = filters.platform;
		conditions.push(
			isReadonlyArray(platform)
				? inArray(publishingPlatformAccounts.platform, [...platform])
				: eq(publishingPlatformAccounts.platform, platform),
		);
	}
	if (filters?.connectionStatus !== undefined) {
		const connectionStatus = filters.connectionStatus;
		conditions.push(
			isReadonlyArray(connectionStatus)
				? inArray(publishingPlatformAccounts.connectionStatus, [...connectionStatus])
				: eq(publishingPlatformAccounts.connectionStatus, connectionStatus),
		);
	}
	return conditions;
}

function buildPublishSnapshotFilterConditions(filters?: PublishSnapshotFilters) {
	const conditions = [];
	if (filters?.contentDraftId !== undefined) {
		conditions.push(eq(publishSnapshots.contentDraftId, filters.contentDraftId));
	}
	if (filters?.targetPlatform !== undefined) {
		const targetPlatform = filters.targetPlatform;
		conditions.push(
			isReadonlyArray(targetPlatform)
				? inArray(publishSnapshots.targetPlatform, [...targetPlatform])
				: eq(publishSnapshots.targetPlatform, targetPlatform),
		);
	}
	if (filters?.status !== undefined) {
		const status = filters.status;
		conditions.push(
			isReadonlyArray(status)
				? inArray(publishSnapshots.status, [...status])
				: eq(publishSnapshots.status, status),
		);
	}
	return conditions;
}

function buildPublishingJobFilterConditions(filters?: PublishingJobFilters) {
	const conditions = [];
	if (filters?.publishSnapshotId !== undefined) {
		conditions.push(eq(publishingJobs.publishSnapshotId, filters.publishSnapshotId));
	}
	if (filters?.contentDraftId !== undefined) {
		conditions.push(eq(publishingJobs.contentDraftId, filters.contentDraftId));
	}
	if (filters?.targetPlatform !== undefined) {
		const targetPlatform = filters.targetPlatform;
		conditions.push(
			isReadonlyArray(targetPlatform)
				? inArray(publishingJobs.targetPlatform, [...targetPlatform])
				: eq(publishingJobs.targetPlatform, targetPlatform),
		);
	}
	if (filters?.status !== undefined) {
		const status = filters.status;
		conditions.push(
			isReadonlyArray(status)
				? inArray(publishingJobs.status, [...status])
				: eq(publishingJobs.status, status),
		);
	}
	if (filters?.dueBefore !== undefined) {
		conditions.push(lte(publishingJobs.nextAttemptAt, filters.dueBefore));
	}
	return conditions;
}

async function findCalendarSourceIdsForTopic(
	db: Database,
	topicId: string,
): Promise<{
	readonly ideaIds: readonly string[];
	readonly draftIds: readonly string[];
}> {
	const ideaRows = await db
		.select({ id: contentIdeaGroundings.contentIdeaId })
		.from(contentIdeaGroundings)
		.where(
			and(
				eq(contentIdeaGroundings.groundingType, "topic"),
				eq(contentIdeaGroundings.groundingId, topicId),
			),
		);
	const draftRows = await db
		.select({ id: contentDraftGroundings.contentDraftId })
		.from(contentDraftGroundings)
		.where(
			and(
				eq(contentDraftGroundings.groundingType, "topic"),
				eq(contentDraftGroundings.groundingId, topicId),
			),
		);
	return {
		ideaIds: [...new Set(ideaRows.map((row) => row.id))],
		draftIds: [...new Set(draftRows.map((row) => row.id))],
	};
}

function buildDraftFilterConditions(filters?: ContentDraftFilters) {
	const conditions = [];
	if (filters?.contentIdeaId !== undefined) {
		conditions.push(eq(contentDrafts.contentIdeaId, filters.contentIdeaId));
	}
	if (filters?.targetFormat !== undefined) {
		const targetFormat = filters.targetFormat;
		conditions.push(
			isReadonlyArray(targetFormat)
				? inArray(contentDrafts.targetFormat, [...targetFormat])
				: eq(contentDrafts.targetFormat, targetFormat),
		);
	}
	if (filters?.targetPlatform !== undefined) {
		const targetPlatform = filters.targetPlatform;
		conditions.push(
			isReadonlyArray(targetPlatform)
				? inArray(contentDrafts.targetPlatform, [...targetPlatform])
				: eq(contentDrafts.targetPlatform, targetPlatform),
		);
	}
	if (filters?.status !== undefined) {
		const status = filters.status;
		conditions.push(
			isReadonlyArray(status)
				? inArray(contentDrafts.status, [...status])
				: eq(contentDrafts.status, status),
		);
	}
	return conditions.filter(
		(condition): condition is NonNullable<typeof condition> => condition !== undefined,
	);
}

function buildLifecycleUpdate(data: ContentIdeaLifecycleUpdate): Partial<NewContentIdea> {
	return {
		...(data.status !== undefined && { status: data.status }),
		...(data.annotation !== undefined && { annotation: data.annotation }),
		...(data.mergedIntoIdeaId !== undefined && { mergedIntoIdeaId: data.mergedIntoIdeaId }),
		...(data.lastActionAt !== undefined && { lastActionAt: data.lastActionAt }),
		...(data.savedAt !== undefined && { savedAt: data.savedAt }),
		...(data.rejectedAt !== undefined && { rejectedAt: data.rejectedAt }),
		...(data.metadata !== undefined && { metadata: data.metadata }),
		updatedAt: new Date(),
	};
}

function normalizeContentDraft(data: NewContentDraft): NewContentDraft {
	return {
		contentIdeaId: data.contentIdeaId,
		title: data.title,
		body: data.body,
		status: data.status ?? "draft",
		targetFormat: data.targetFormat,
		targetPlatform: data.targetPlatform,
		audience: data.audience,
		tone: data.tone,
		angleType: data.angleType,
		angleSummary: data.angleSummary,
		targetLength: data.targetLength ?? "medium",
		sourceBackedClaims: [...(data.sourceBackedClaims ?? [])],
		speculativeCommentary: [...(data.speculativeCommentary ?? [])],
		groundingSummary: data.groundingSummary,
		reviewRequired: data.reviewRequired,
		reviewReason: data.reviewReason ?? null,
		warnings: [...(data.warnings ?? [])],
		modelId: data.modelId,
		promptVersion: data.promptVersion,
		generationBatchId: data.generationBatchId,
		metadata: data.metadata ?? {},
		updatedAt: new Date(),
	};
}

function getInitialDraftVersionSource(
	metadata: Record<string, unknown>,
): ContentDraftVersion["source"] {
	return readRegeneratedFromDraftId(metadata) === null ? "generated" : "regenerated";
}

function getInitialDraftVersionSummary(metadata: Record<string, unknown>): string {
	const regeneratedFromDraftId = readRegeneratedFromDraftId(metadata);
	return regeneratedFromDraftId === null
		? "Initial generated draft."
		: `Regenerated from draft ${regeneratedFromDraftId}.`;
}

function readActorId(metadata: Record<string, unknown>): string | null {
	const actorId = metadata["actorId"];
	return typeof actorId === "string" && actorId.trim().length > 0 ? actorId : null;
}

function readRegeneratedFromDraftId(metadata: Record<string, unknown>): string | null {
	const draftId = metadata["regeneratedFromDraftId"];
	return typeof draftId === "string" && draftId.trim().length > 0 ? draftId : null;
}

function normalizeContentMemoryItem(data: NewContentMemoryItem): NewContentMemoryItem {
	return {
		sourceType: data.sourceType,
		sourceId: data.sourceId,
		title: data.title,
		summary: data.summary,
		targetFormat: data.targetFormat ?? null,
		audience: data.audience ?? null,
		angleType: data.angleType ?? null,
		topicIds: [...(data.topicIds ?? [])],
		claimIds: [...(data.claimIds ?? [])],
		evidenceIds: [...(data.evidenceIds ?? [])],
		status: data.status ?? "active",
		metadata: data.metadata ?? {},
		lastUsedAt: data.lastUsedAt ?? null,
		updatedAt: new Date(),
	};
}

function normalizePerformanceFeedback(
	data: NewContentPerformanceFeedback,
): NewContentPerformanceFeedback {
	const source = data.source ?? "manual";
	return {
		source,
		targetType: data.targetType,
		targetId: data.targetId,
		...normalizePerformanceFeedbackTargets(data),
		...normalizePerformanceFeedbackDimensions(data),
		...normalizePerformanceFeedbackMetrics(data),
		platformUrl: data.platformUrl ?? null,
		qualitativeNote: data.qualitativeNote ?? null,
		outcomeScore: data.outcomeScore ?? 0.5,
		metadata: data.metadata ?? {},
		...normalizePerformanceFeedbackDates(data, source),
	};
}

function normalizePerformanceFeedbackTargets(data: NewContentPerformanceFeedback) {
	return {
		publishSnapshotId: data.publishSnapshotId ?? null,
		contentIdeaId: data.contentIdeaId ?? null,
		contentDraftId: data.contentDraftId ?? null,
		contentSeriesId: data.contentSeriesId ?? null,
	};
}

function normalizePerformanceFeedbackDimensions(data: NewContentPerformanceFeedback) {
	return {
		topicIds: uniqueStrings(data.topicIds ?? []),
		claimIds: uniqueStrings(data.claimIds ?? []),
		evidenceIds: uniqueStrings(data.evidenceIds ?? []),
		angleType: data.angleType ?? null,
		platform: data.platform ?? null,
		format: data.format ?? null,
	};
}

function normalizePerformanceFeedbackMetrics(data: NewContentPerformanceFeedback) {
	return {
		impressions: normalizeOptionalCount(data.impressions),
		engagements: normalizeOptionalCount(data.engagements),
		saves: normalizeOptionalCount(data.saves),
		comments: normalizeOptionalCount(data.comments),
		replies: normalizeOptionalCount(data.replies),
		clicks: normalizeOptionalCount(data.clicks),
	};
}

function normalizePerformanceFeedbackDates(
	data: NewContentPerformanceFeedback,
	source: NonNullable<NewContentPerformanceFeedback["source"]>,
) {
	return {
		occurredAt: data.occurredAt ?? new Date(),
		importedAt: data.importedAt ?? (source === "manual" ? null : new Date()),
		updatedAt: new Date(),
	};
}

function normalizeResearchRadarItem(data: NewResearchRadarItem): NewResearchRadarItem {
	return {
		source: data.source ?? "manual",
		status: data.status ?? "new",
		domain: data.domain,
		title: data.title,
		summary: data.summary,
		url: data.url ?? null,
		observedAt: data.observedAt ?? new Date(),
		...normalizeResearchRadarGrounding(data),
		mappingStatus: data.mappingStatus ?? "unmapped",
		mappingConfidence: normalizeConfidence(data.mappingConfidence),
		contentPlanningEligible: data.contentPlanningEligible ?? false,
		groundingSummary: data.groundingSummary ?? "",
		ownerNote: data.ownerNote ?? null,
		deduplicationKey: data.deduplicationKey ?? null,
		metadata: data.metadata ?? {},
		updatedAt: new Date(),
	};
}

function normalizeResearchRadarItemUpdate(
	data: ResearchRadarItemUpdate,
): Partial<NewResearchRadarItem> {
	return {
		updatedAt: new Date(),
		...normalizeResearchRadarScalarUpdate(data),
		...normalizeResearchRadarGroundingUpdate(data),
		...normalizeResearchRadarMappingUpdate(data),
	};
}

function normalizeResearchRadarScalarUpdate(
	data: ResearchRadarItemUpdate,
): Partial<NewResearchRadarItem> {
	return {
		...(data.source !== undefined && { source: data.source }),
		...(data.status !== undefined && { status: data.status }),
		...(data.domain !== undefined && { domain: data.domain }),
		...(data.title !== undefined && { title: data.title }),
		...(data.summary !== undefined && { summary: data.summary }),
		...(data.url !== undefined && { url: data.url }),
		...(data.observedAt !== undefined && { observedAt: data.observedAt }),
		...(data.ownerNote !== undefined && { ownerNote: data.ownerNote }),
		...(data.metadata !== undefined && { metadata: data.metadata }),
	};
}

function normalizeResearchRadarGroundingUpdate(
	data: ResearchRadarItemUpdate,
): Partial<NewResearchRadarItem> {
	return {
		...(data.topicIds !== undefined && { topicIds: uniqueStrings(data.topicIds) }),
		...(data.claimIds !== undefined && { claimIds: uniqueStrings(data.claimIds) }),
		...(data.evidenceIds !== undefined && { evidenceIds: uniqueStrings(data.evidenceIds) }),
		...(data.openQuestionIds !== undefined && {
			openQuestionIds: uniqueStrings(data.openQuestionIds),
		}),
	};
}

function normalizeResearchRadarMappingUpdate(
	data: ResearchRadarItemUpdate,
): Partial<NewResearchRadarItem> {
	return {
		...(data.mappingStatus !== undefined && { mappingStatus: data.mappingStatus }),
		...(data.mappingConfidence !== undefined && {
			mappingConfidence: normalizeConfidence(data.mappingConfidence),
		}),
		...(data.contentPlanningEligible !== undefined && {
			contentPlanningEligible: data.contentPlanningEligible,
		}),
		...(data.groundingSummary !== undefined && { groundingSummary: data.groundingSummary }),
	};
}

function normalizeResearchRadarGrounding(data: NewResearchRadarItem) {
	return {
		topicIds: uniqueStrings(data.topicIds ?? []),
		claimIds: uniqueStrings(data.claimIds ?? []),
		evidenceIds: uniqueStrings(data.evidenceIds ?? []),
		openQuestionIds: uniqueStrings(data.openQuestionIds ?? []),
	};
}

function normalizeOptionalCount(value: number | null | undefined): number | null {
	if (value === null || value === undefined) return null;
	if (!Number.isFinite(value) || value < 0) return null;
	return Math.trunc(value);
}

function normalizeConfidence(value: number | null | undefined): number {
	if (value === null || value === undefined || !Number.isFinite(value)) return 0;
	return Math.min(1, Math.max(0, value));
}

function buildMemoryFilterConditions(filters?: ContentMemoryFilters) {
	const conditions = [];
	if (filters?.sourceType !== undefined) {
		const sourceType = filters.sourceType;
		conditions.push(
			isReadonlyArray(sourceType)
				? inArray(contentMemoryItems.sourceType, [...sourceType])
				: eq(contentMemoryItems.sourceType, sourceType),
		);
	}
	if (filters?.status !== undefined) {
		const status = filters.status;
		conditions.push(
			isReadonlyArray(status)
				? inArray(contentMemoryItems.status, [...status])
				: eq(contentMemoryItems.status, status),
		);
	}
	return conditions.filter(
		(condition): condition is NonNullable<typeof condition> => condition !== undefined,
	);
}

function buildPerformanceFeedbackFilterConditions(filters?: ContentPerformanceFeedbackFilters) {
	return [
		...buildPerformanceFeedbackScalarFilterConditions(filters),
		...buildPerformanceFeedbackJsonFilterConditions(filters),
		...buildPerformanceFeedbackDateFilterConditions(filters),
	].filter((condition): condition is NonNullable<typeof condition> => condition !== undefined);
}

function buildPerformanceFeedbackScalarFilterConditions(
	filters?: ContentPerformanceFeedbackFilters,
) {
	return [
		...buildPerformanceFeedbackTargetFilterConditions(filters),
		...buildPerformanceFeedbackDimensionFilterConditions(filters),
		...buildPerformanceFeedbackSourceFilterConditions(filters),
	];
}

function buildPerformanceFeedbackTargetFilterConditions(
	filters?: ContentPerformanceFeedbackFilters,
) {
	const conditions = [];
	if (filters?.targetType !== undefined) {
		const targetType = filters.targetType;
		conditions.push(
			isReadonlyArray(targetType)
				? inArray(contentPerformanceFeedback.targetType, [...targetType])
				: eq(contentPerformanceFeedback.targetType, targetType),
		);
	}
	if (filters?.targetId !== undefined) {
		conditions.push(eq(contentPerformanceFeedback.targetId, filters.targetId));
	}
	if (filters?.publishSnapshotId !== undefined) {
		conditions.push(eq(contentPerformanceFeedback.publishSnapshotId, filters.publishSnapshotId));
	}
	if (filters?.contentIdeaId !== undefined) {
		conditions.push(eq(contentPerformanceFeedback.contentIdeaId, filters.contentIdeaId));
	}
	if (filters?.contentDraftId !== undefined) {
		conditions.push(eq(contentPerformanceFeedback.contentDraftId, filters.contentDraftId));
	}
	if (filters?.contentSeriesId !== undefined) {
		conditions.push(eq(contentPerformanceFeedback.contentSeriesId, filters.contentSeriesId));
	}
	return conditions;
}

function buildPerformanceFeedbackDimensionFilterConditions(
	filters?: ContentPerformanceFeedbackFilters,
) {
	const conditions = [];
	if (filters?.angleType !== undefined) {
		const angleType = filters.angleType;
		conditions.push(
			isReadonlyArray(angleType)
				? inArray(contentPerformanceFeedback.angleType, [...angleType])
				: eq(contentPerformanceFeedback.angleType, angleType),
		);
	}
	if (filters?.platform !== undefined) {
		const platform = filters.platform;
		conditions.push(
			isReadonlyArray(platform)
				? inArray(contentPerformanceFeedback.platform, [...platform])
				: eq(contentPerformanceFeedback.platform, platform),
		);
	}
	if (filters?.format !== undefined) {
		const format = filters.format;
		conditions.push(
			isReadonlyArray(format)
				? inArray(contentPerformanceFeedback.format, [...format])
				: eq(contentPerformanceFeedback.format, format),
		);
	}
	return conditions;
}

function buildPerformanceFeedbackSourceFilterConditions(
	filters?: ContentPerformanceFeedbackFilters,
) {
	const conditions = [];
	if (filters?.source !== undefined) {
		const source = filters.source;
		conditions.push(
			isReadonlyArray(source)
				? inArray(contentPerformanceFeedback.source, [...source])
				: eq(contentPerformanceFeedback.source, source),
		);
	}
	return conditions;
}

function buildPerformanceFeedbackJsonFilterConditions(filters?: ContentPerformanceFeedbackFilters) {
	return [
		jsonStringArrayContains(contentPerformanceFeedback.topicIds, filters?.topicId),
		jsonStringArrayContains(contentPerformanceFeedback.claimIds, filters?.claimId),
		jsonStringArrayContains(contentPerformanceFeedback.evidenceIds, filters?.evidenceId),
	];
}

function buildPerformanceFeedbackDateFilterConditions(filters?: ContentPerformanceFeedbackFilters) {
	const conditions = [];
	if (filters?.occurredFrom !== undefined) {
		conditions.push(gte(contentPerformanceFeedback.occurredAt, filters.occurredFrom));
	}
	if (filters?.occurredTo !== undefined) {
		conditions.push(lte(contentPerformanceFeedback.occurredAt, filters.occurredTo));
	}
	return conditions;
}

function buildResearchRadarFilterConditions(filters?: ResearchRadarFilters) {
	return [
		...buildResearchRadarScalarFilterConditions(filters),
		...buildResearchRadarJsonFilterConditions(filters),
		...buildResearchRadarDateFilterConditions(filters),
	].filter((condition): condition is NonNullable<typeof condition> => condition !== undefined);
}

function buildResearchRadarScalarFilterConditions(filters?: ResearchRadarFilters) {
	const conditions = [];
	if (filters?.status !== undefined) {
		const status = filters.status;
		conditions.push(
			isReadonlyArray(status)
				? inArray(researchRadarItems.status, [...status])
				: eq(researchRadarItems.status, status),
		);
	}
	if (filters?.domain !== undefined) {
		const domain = filters.domain;
		conditions.push(
			isReadonlyArray(domain)
				? inArray(researchRadarItems.domain, [...domain])
				: eq(researchRadarItems.domain, domain),
		);
	}
	if (filters?.source !== undefined) {
		const source = filters.source;
		conditions.push(
			isReadonlyArray(source)
				? inArray(researchRadarItems.source, [...source])
				: eq(researchRadarItems.source, source),
		);
	}
	if (filters?.mappingStatus !== undefined) {
		const mappingStatus = filters.mappingStatus;
		conditions.push(
			isReadonlyArray(mappingStatus)
				? inArray(researchRadarItems.mappingStatus, [...mappingStatus])
				: eq(researchRadarItems.mappingStatus, mappingStatus),
		);
	}
	if (filters?.contentPlanningEligible !== undefined) {
		conditions.push(
			eq(researchRadarItems.contentPlanningEligible, filters.contentPlanningEligible),
		);
	}
	return conditions;
}

function buildResearchRadarJsonFilterConditions(filters?: ResearchRadarFilters) {
	return [
		jsonStringArrayContains(researchRadarItems.topicIds, filters?.topicId),
		jsonStringArrayContains(researchRadarItems.claimIds, filters?.claimId),
		jsonStringArrayContains(researchRadarItems.evidenceIds, filters?.evidenceId),
		jsonStringArrayContains(researchRadarItems.openQuestionIds, filters?.openQuestionId),
	];
}

function buildResearchRadarDateFilterConditions(filters?: ResearchRadarFilters) {
	const conditions = [];
	if (filters?.observedFrom !== undefined) {
		conditions.push(gte(researchRadarItems.observedAt, filters.observedFrom));
	}
	if (filters?.observedTo !== undefined) {
		conditions.push(lte(researchRadarItems.observedAt, filters.observedTo));
	}
	return conditions;
}

function buildResearchRadarTaskFilterConditions(filters?: ResearchRadarTaskFilters) {
	const conditions = [];
	if (filters?.researchRadarItemId !== undefined) {
		conditions.push(eq(researchRadarTasks.researchRadarItemId, filters.researchRadarItemId));
	}
	if (filters?.taskType !== undefined) {
		const taskType = filters.taskType;
		conditions.push(
			isReadonlyArray(taskType)
				? inArray(researchRadarTasks.taskType, [...taskType])
				: eq(researchRadarTasks.taskType, taskType),
		);
	}
	if (filters?.status !== undefined) {
		const status = filters.status;
		conditions.push(
			isReadonlyArray(status)
				? inArray(researchRadarTasks.status, [...status])
				: eq(researchRadarTasks.status, status),
		);
	}
	if (filters?.topicId !== undefined) {
		conditions.push(eq(researchRadarTasks.topicId, filters.topicId));
	}
	if (filters?.gapQueueItemId !== undefined) {
		conditions.push(eq(researchRadarTasks.gapQueueItemId, filters.gapQueueItemId));
	}
	return conditions;
}

function jsonStringArrayContains(column: unknown, value?: string) {
	if (value === undefined) return undefined;
	return sql`${column} ? ${value}`;
}

function uniqueStrings(values: readonly string[]): string[] {
	return [...new Set(values.map((value) => value.trim()).filter((value) => value.length > 0))];
}

function isReadonlyArray<T>(value: T | readonly T[]): value is readonly T[] {
	return Array.isArray(value);
}
