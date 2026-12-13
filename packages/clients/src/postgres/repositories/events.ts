/**
 * Event Repository
 *
 * Handles CRUD operations for domain events (audit trail).
 */

import { ok, tryCatchAsync } from "@my-second-brain/shared";
import { and, count, desc, eq, gte, inArray, lte } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import { events, type eventTypeEnum } from "../schema.ts";
import type { Event, NewEvent } from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

/**
 * Event type values
 */
export type EventType = (typeof eventTypeEnum.enumValues)[number];

const ALL_EVENT_TYPES: readonly EventType[] = [
	"document_ingested",
	"proposals_generated",
	"proposals_approved",
	"highlights_published",
	"index_upserted",
	"graph_canonicalization_needed",
	"graph_canonicalization_resolved",
	"question_asked",
	"answer_generated",
] as const;

/**
 * Filter parameters for event queries
 */
export interface EventFilters {
	readonly type?: EventType | readonly EventType[];
	readonly documentId?: string;
	readonly runId?: string;
	readonly correlationId?: string;
	readonly source?: string;
	readonly startDate?: Date;
	readonly endDate?: Date;
}

/**
 * Event Repository Interface
 */
export interface IEventRepository {
	findById(id: string): RepositoryResult<Event | null>;
	findByDocumentId(
		documentId: string,
		pagination?: PaginationParams,
	): RepositoryResult<PaginatedResult<Event>>;
	findByRunId(runId: string): RepositoryResult<readonly Event[]>;
	findByCorrelationId(correlationId: string): RepositoryResult<readonly Event[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: EventFilters,
	): RepositoryResult<PaginatedResult<Event>>;
	create(data: NewEvent): RepositoryResult<Event>;
	createMany(data: readonly NewEvent[]): RepositoryResult<readonly Event[]>;
	delete(id: string): RepositoryResult<boolean>;
	deleteOlderThan(date: Date): RepositoryResult<number>;
	countByType(startDate?: Date, endDate?: Date): RepositoryResult<Record<EventType, number>>;
}

/**
 * Creates an event repository instance
 */
export function createEventRepository(db: Database): IEventRepository {
	return {
		async findById(id: string): RepositoryResult<Event | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.select().from(events).where(eq(events.id, id)).limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "findById"),
			);
			return result;
		},

		async findByDocumentId(
			documentId: string,
			pagination: PaginationParams = { limit: 50, offset: 0 },
		): RepositoryResult<PaginatedResult<Event>> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = [eq(events.documentId, documentId)];

					// Get total count
					const countResult = await db
						.select({ count: count() })
						.from(events)
						.where(and(...conditions));
					const total = countResult[0]?.count ?? 0;

					// Get items
					const items = await db
						.select()
						.from(events)
						.where(and(...conditions))
						.orderBy(desc(events.createdAt))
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
				(e) => mapDatabaseError(e, "findByDocumentId"),
			);
			return result;
		},

		async findByRunId(runId: string): RepositoryResult<readonly Event[]> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(events)
						.where(eq(events.runId, runId))
						.orderBy(events.createdAt);
					return rows;
				},
				(e) => mapDatabaseError(e, "findByRunId"),
			);
			return result;
		},

		async findByCorrelationId(correlationId: string): RepositoryResult<readonly Event[]> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(events)
						.where(eq(events.correlationId, correlationId))
						.orderBy(events.createdAt);
					return rows;
				},
				(e) => mapDatabaseError(e, "findByCorrelationId"),
			);
			return result;
		},

		async findAll(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: EventFilters,
		): RepositoryResult<PaginatedResult<Event>> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filters);

					// Get total count
					const countResult = await db
						.select({ count: count() })
						.from(events)
						.where(conditions.length > 0 ? and(...conditions) : undefined);
					const total = countResult[0]?.count ?? 0;

					// Get items
					const items = await db
						.select()
						.from(events)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.orderBy(desc(events.createdAt))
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
				(e) => mapDatabaseError(e, "findAll"),
			);
			return result;
		},

		async create(data: NewEvent): RepositoryResult<Event> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.insert(events).values(data).returning();
					const created = rows[0];
					if (!created) {
						throw new Error("Insert returned no rows");
					}
					return created;
				},
				(e) => mapDatabaseError(e, "create"),
			);
			return result;
		},

		async createMany(data: readonly NewEvent[]): RepositoryResult<readonly Event[]> {
			if (data.length === 0) {
				return ok([]);
			}

			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.insert(events)
						.values([...data])
						.returning();
					return rows;
				},
				(e) => mapDatabaseError(e, "createMany"),
			);
			return result;
		},

		async delete(id: string): RepositoryResult<boolean> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.delete(events).where(eq(events.id, id)).returning();
					return rows.length > 0;
				},
				(e) => mapDatabaseError(e, "delete"),
			);
			return result;
		},

		async deleteOlderThan(date: Date): RepositoryResult<number> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.delete(events).where(lte(events.createdAt, date)).returning();
					return rows.length;
				},
				(e) => mapDatabaseError(e, "deleteOlderThan"),
			);
			return result;
		},

		async countByType(
			startDate?: Date,
			endDate?: Date,
		): RepositoryResult<Record<EventType, number>> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = [];

					if (startDate) {
						conditions.push(gte(events.createdAt, startDate));
					}

					if (endDate) {
						conditions.push(lte(events.createdAt, endDate));
					}

					const rows = await db
						.select({
							type: events.type,
							count: count(),
						})
						.from(events)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.groupBy(events.type);

					// Initialize with zeros
					const counts = Object.fromEntries(ALL_EVENT_TYPES.map((type) => [type, 0])) as Record<
						EventType,
						number
					>;

					// Fill in actual counts
					for (const row of rows) {
						counts[row.type] = row.count;
					}

					return counts;
				},
				(e) => mapDatabaseError(e, "countByType"),
			);
			return result;
		},
	};
}

/**
 * Build filter conditions from EventFilters
 */
function buildFilterConditions(filters?: EventFilters) {
	const conditions = [];

	if (filters?.type) {
		const eventType = filters.type;
		if (Array.isArray(eventType)) {
			conditions.push(inArray(events.type, eventType as EventType[]));
		} else {
			conditions.push(eq(events.type, eventType as EventType));
		}
	}

	if (filters?.documentId) {
		conditions.push(eq(events.documentId, filters.documentId));
	}

	if (filters?.runId) {
		conditions.push(eq(events.runId, filters.runId));
	}

	if (filters?.correlationId) {
		conditions.push(eq(events.correlationId, filters.correlationId));
	}

	if (filters?.source) {
		conditions.push(eq(events.source, filters.source));
	}

	if (filters?.startDate) {
		conditions.push(gte(events.createdAt, filters.startDate));
	}

	if (filters?.endDate) {
		conditions.push(lte(events.createdAt, filters.endDate));
	}

	return conditions;
}
