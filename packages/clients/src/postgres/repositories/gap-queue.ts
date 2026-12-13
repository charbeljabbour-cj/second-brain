/**
 * Gap Queue Repository
 *
 * Persists Source Profile completion backlog items and immutable audit events.
 */

import { ok, tryCatchAsync } from "@my-second-brain/shared";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import {
	type GapQueueAutomationSafety,
	type GapQueueAutomationSetting,
	type GapQueueEvent,
	type GapQueueItem,
	type GapQueueRunStatus,
	type GapQueueStatus,
	type NewGapQueueAutomationSetting,
	type NewGapQueueEvent,
	type NewGapQueueItem,
	gapQueueAutomationSettings,
	gapQueueEvents,
	gapQueueItems,
} from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

export interface GapQueueFilters {
	readonly status?: GapQueueStatus | readonly GapQueueStatus[];
	readonly automationSafety?: GapQueueAutomationSafety | readonly GapQueueAutomationSafety[];
	readonly sourceProfileId?: string;
	readonly documentId?: string;
}

export interface GapQueueStatusUpdate {
	readonly status: GapQueueStatus;
	readonly deferredUntil?: Date | null;
	readonly resolvedAt?: Date | null;
	readonly dismissedAt?: Date | null;
}

export interface GapQueueAutomationRunUpdate {
	readonly lastRunStatus: GapQueueRunStatus;
	readonly lastRunAt?: Date;
	readonly lastRunReason: string;
	readonly incrementAttempts?: boolean;
}

export interface GapQueueUpsertResult {
	readonly item: GapQueueItem;
	readonly created: boolean;
}

export interface IGapQueueRepository {
	findById(id: string): RepositoryResult<GapQueueItem | null>;
	findAll(
		pagination?: PaginationParams,
		filters?: GapQueueFilters,
	): RepositoryResult<PaginatedResult<GapQueueItem>>;
	findBySourceProfileId(sourceProfileId: string): RepositoryResult<readonly GapQueueItem[]>;
	upsertManyForSourceProfile(
		sourceProfileId: string,
		items: readonly NewGapQueueItem[],
	): RepositoryResult<readonly GapQueueUpsertResult[]>;
	updateStatus(id: string, data: GapQueueStatusUpdate): RepositoryResult<GapQueueItem | null>;
	recordAutomationRun(
		id: string,
		data: GapQueueAutomationRunUpdate,
	): RepositoryResult<GapQueueItem | null>;
	findAutomationSettings(): RepositoryResult<readonly GapQueueAutomationSetting[]>;
	upsertAutomationSetting(
		data: NewGapQueueAutomationSetting,
	): RepositoryResult<GapQueueAutomationSetting>;
	ensureAutomationSettings(
		settings: readonly NewGapQueueAutomationSetting[],
	): RepositoryResult<readonly GapQueueAutomationSetting[]>;
	createEvent(data: NewGapQueueEvent): RepositoryResult<GapQueueEvent>;
	findEvents(itemId: string): RepositoryResult<readonly GapQueueEvent[]>;
}

export function createGapQueueRepository(db: Database): IGapQueueRepository {
	return {
		async findById(id: string): RepositoryResult<GapQueueItem | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(gapQueueItems)
						.where(eq(gapQueueItems.id, id))
						.limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "gapQueue.findById"),
			);
		},

		async findAll(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: GapQueueFilters,
		): RepositoryResult<PaginatedResult<GapQueueItem>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db.select({ count: count() }).from(gapQueueItems).where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(gapQueueItems)
						.where(where)
						.orderBy(desc(gapQueueItems.priority), desc(gapQueueItems.updatedAt))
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
				(e) => mapDatabaseError(e, "gapQueue.findAll"),
			);
		},

		async findBySourceProfileId(
			sourceProfileId: string,
		): RepositoryResult<readonly GapQueueItem[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(gapQueueItems)
						.where(eq(gapQueueItems.sourceProfileId, sourceProfileId))
						.orderBy(desc(gapQueueItems.priority), desc(gapQueueItems.updatedAt)),
				(e) => mapDatabaseError(e, "gapQueue.findBySourceProfileId"),
			);
		},

		async upsertManyForSourceProfile(
			sourceProfileId: string,
			items: readonly NewGapQueueItem[],
		): RepositoryResult<readonly GapQueueUpsertResult[]> {
			if (items.length === 0) return ok([]);

			return tryCatchAsync(
				async () => {
					const existingRows = await db
						.select({
							gapType: gapQueueItems.gapType,
							reason: gapQueueItems.reason,
						})
						.from(gapQueueItems)
						.where(eq(gapQueueItems.sourceProfileId, sourceProfileId));
					const existingKeys = new Set(
						existingRows.map((row) => queueKey(row.gapType, row.reason)),
					);
					const rows: GapQueueItem[] = [];
					for (const item of items) {
						const [row] = await db
							.insert(gapQueueItems)
							.values(item)
							.onConflictDoUpdate({
								target: [
									gapQueueItems.sourceProfileId,
									gapQueueItems.gapType,
									gapQueueItems.reason,
								],
								set: {
									documentId: item.documentId,
									automationSafety: item.automationSafety,
									priority: item.priority,
									priorityFactors: item.priorityFactors,
									automationMetadata: item.automationMetadata,
									updatedAt: new Date(),
								},
							})
							.returning();
						if (row !== undefined) rows.push(row);
					}

					return rows.map((item) => ({
						item,
						created: !existingKeys.has(queueKey(item.gapType, item.reason)),
					}));
				},
				(e) => mapDatabaseError(e, "gapQueue.upsertManyForSourceProfile"),
			);
		},

		async updateStatus(
			id: string,
			data: GapQueueStatusUpdate,
		): RepositoryResult<GapQueueItem | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.update(gapQueueItems)
						.set({
							status: data.status,
							deferredUntil: data.deferredUntil ?? null,
							resolvedAt: data.resolvedAt ?? null,
							dismissedAt: data.dismissedAt ?? null,
							updatedAt: new Date(),
						})
						.where(eq(gapQueueItems.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "gapQueue.updateStatus"),
			);
		},

		async recordAutomationRun(
			id: string,
			data: GapQueueAutomationRunUpdate,
		): RepositoryResult<GapQueueItem | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.update(gapQueueItems)
						.set({
							lastRunStatus: data.lastRunStatus,
							lastRunAt: data.lastRunAt ?? new Date(),
							lastRunReason: data.lastRunReason,
							...(data.incrementAttempts === true
								? { runAttempts: sql`${gapQueueItems.runAttempts} + 1` }
								: {}),
							updatedAt: new Date(),
						})
						.where(eq(gapQueueItems.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "gapQueue.recordAutomationRun"),
			);
		},

		async findAutomationSettings(): RepositoryResult<readonly GapQueueAutomationSetting[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(gapQueueAutomationSettings)
						.orderBy(asc(gapQueueAutomationSettings.sourceOrigin)),
				(e) => mapDatabaseError(e, "gapQueue.findAutomationSettings"),
			);
		},

		async upsertAutomationSetting(
			data: NewGapQueueAutomationSetting,
		): RepositoryResult<GapQueueAutomationSetting> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.insert(gapQueueAutomationSettings)
						.values(data)
						.onConflictDoUpdate({
							target: [gapQueueAutomationSettings.sourceOrigin],
							set: {
								autoRunEnabled: data.autoRunEnabled ?? true,
								allowedGapTypes: data.allowedGapTypes ?? [],
								manualOnlyGapTypes: data.manualOnlyGapTypes ?? [],
								maxAttempts: data.maxAttempts ?? 3,
								updatedAt: new Date(),
							},
						})
						.returning();
					const setting = rows[0];
					if (!setting) throw new Error("Upsert returned no rows");
					return setting;
				},
				(e) => mapDatabaseError(e, "gapQueue.upsertAutomationSetting"),
			);
		},

		async ensureAutomationSettings(
			settings: readonly NewGapQueueAutomationSetting[],
		): RepositoryResult<readonly GapQueueAutomationSetting[]> {
			return tryCatchAsync(
				async () => {
					if (settings.length > 0) {
						await db
							.insert(gapQueueAutomationSettings)
							.values([...settings])
							.onConflictDoNothing({
								target: [gapQueueAutomationSettings.sourceOrigin],
							});
					}

					return db
						.select()
						.from(gapQueueAutomationSettings)
						.orderBy(asc(gapQueueAutomationSettings.sourceOrigin));
				},
				(e) => mapDatabaseError(e, "gapQueue.ensureAutomationSettings"),
			);
		},

		async createEvent(data: NewGapQueueEvent): RepositoryResult<GapQueueEvent> {
			return tryCatchAsync(
				async () => {
					const rows = await db.insert(gapQueueEvents).values(data).returning();
					const created = rows[0];
					if (!created) throw new Error("Insert returned no rows");
					return created;
				},
				(e) => mapDatabaseError(e, "gapQueue.createEvent"),
			);
		},

		async findEvents(itemId: string): RepositoryResult<readonly GapQueueEvent[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(gapQueueEvents)
						.where(eq(gapQueueEvents.gapQueueItemId, itemId))
						.orderBy(desc(gapQueueEvents.createdAt)),
				(e) => mapDatabaseError(e, "gapQueue.findEvents"),
			);
		},
	};
}

function buildFilterConditions(filters?: GapQueueFilters) {
	const conditions = [];

	if (filters?.status) {
		const status = filters.status;
		conditions.push(
			isReadonlyArray(status)
				? inArray(gapQueueItems.status, [...status])
				: eq(gapQueueItems.status, status),
		);
	}

	if (filters?.automationSafety) {
		const automationSafety = filters.automationSafety;
		conditions.push(
			isReadonlyArray(automationSafety)
				? inArray(gapQueueItems.automationSafety, [...automationSafety])
				: eq(gapQueueItems.automationSafety, automationSafety),
		);
	}

	if (filters?.sourceProfileId !== undefined) {
		conditions.push(eq(gapQueueItems.sourceProfileId, filters.sourceProfileId));
	}

	if (filters?.documentId !== undefined) {
		conditions.push(eq(gapQueueItems.documentId, filters.documentId));
	}

	return conditions;
}

function queueKey(gapType: string, reason: string): string {
	return `${gapType}\u0000${reason}`;
}

function isReadonlyArray<T>(value: T | readonly T[]): value is readonly T[] {
	return Array.isArray(value);
}
