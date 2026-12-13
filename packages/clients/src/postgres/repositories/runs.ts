/**
 * Run Repository
 *
 * Handles CRUD operations for workflow execution logs.
 */

import { tryCatchAsync } from "@my-second-brain/shared";
import { and, count, desc, eq, gte, inArray, lte } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import { type runStatusEnum, runs } from "../schema.ts";
import type { NewRun, Run } from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

/**
 * Run status values
 */
export type RunStatus = (typeof runStatusEnum.enumValues)[number];

const ALL_RUN_STATUSES: readonly RunStatus[] = [
	"pending",
	"running",
	"completed",
	"failed",
	"cancelled",
] as const;

/**
 * Filter parameters for run queries
 */
export interface RunFilters {
	readonly workflowName?: string;
	readonly status?: RunStatus | readonly RunStatus[];
	readonly documentId?: string;
	readonly startDate?: Date;
	readonly endDate?: Date;
}

/**
 * Run metrics summary
 */
export interface RunMetrics {
	readonly total: number;
	readonly byStatus: Record<RunStatus, number>;
	readonly averageDurationMs: number | null;
	readonly successRate: number;
}

/**
 * Run Repository Interface
 */
export interface IRunRepository {
	findById(id: string): RepositoryResult<Run | null>;
	findByDocumentId(documentId: string): RepositoryResult<readonly Run[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: RunFilters,
	): RepositoryResult<PaginatedResult<Run>>;
	create(data: NewRun): RepositoryResult<Run>;
	update(id: string, data: Partial<NewRun>): RepositoryResult<Run | null>;
	start(id: string): RepositoryResult<Run | null>;
	complete(id: string, output?: Record<string, unknown>): RepositoryResult<Run | null>;
	fail(id: string, errorMessage: string, errorStack?: string): RepositoryResult<Run | null>;
	cancel(id: string): RepositoryResult<Run | null>;
	updateProgress(
		id: string,
		stepsCompleted: number,
		totalSteps?: number,
	): RepositoryResult<Run | null>;
	delete(id: string): RepositoryResult<boolean>;
	getMetrics(workflowName?: string, startDate?: Date, endDate?: Date): RepositoryResult<RunMetrics>;
}

/**
 * Creates a run repository instance
 */
export function createRunRepository(db: Database): IRunRepository {
	return {
		async findById(id: string): RepositoryResult<Run | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.select().from(runs).where(eq(runs.id, id)).limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "findById"),
			);
			return result;
		},

		async findByDocumentId(documentId: string): RepositoryResult<readonly Run[]> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(runs)
						.where(eq(runs.documentId, documentId))
						.orderBy(desc(runs.createdAt));
					return rows;
				},
				(e) => mapDatabaseError(e, "findByDocumentId"),
			);
			return result;
		},

		async findAll(
			pagination: PaginationParams = { limit: 20, offset: 0 },
			filters?: RunFilters,
		): RepositoryResult<PaginatedResult<Run>> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filters);

					// Get total count
					const countResult = await db
						.select({ count: count() })
						.from(runs)
						.where(conditions.length > 0 ? and(...conditions) : undefined);
					const total = countResult[0]?.count ?? 0;

					// Get items
					const items = await db
						.select()
						.from(runs)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.orderBy(desc(runs.createdAt))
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

		async create(data: NewRun): RepositoryResult<Run> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.insert(runs).values(data).returning();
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

		async update(id: string, data: Partial<NewRun>): RepositoryResult<Run | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.update(runs).set(data).where(eq(runs.id, id)).returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "update"),
			);
			return result;
		},

		async start(id: string): RepositoryResult<Run | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.update(runs)
						.set({
							status: "running",
							startedAt: new Date(),
						})
						.where(eq(runs.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "start"),
			);
			return result;
		},

		async complete(id: string, output?: Record<string, unknown>): RepositoryResult<Run | null> {
			const result = await tryCatchAsync(
				async () => {
					// First get the run to calculate duration
					const existing = await db.select().from(runs).where(eq(runs.id, id)).limit(1);
					const run = existing[0];

					const completedAt = new Date();
					const durationMs = run?.startedAt
						? completedAt.getTime() - run.startedAt.getTime()
						: null;

					const rows = await db
						.update(runs)
						.set({
							status: "completed",
							completedAt,
							durationMs,
							output,
						})
						.where(eq(runs.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "complete"),
			);
			return result;
		},

		async fail(
			id: string,
			errorMessage: string,
			errorStack?: string,
		): RepositoryResult<Run | null> {
			const result = await tryCatchAsync(
				async () => {
					// First get the run to calculate duration
					const existing = await db.select().from(runs).where(eq(runs.id, id)).limit(1);
					const run = existing[0];

					const completedAt = new Date();
					const durationMs = run?.startedAt
						? completedAt.getTime() - run.startedAt.getTime()
						: null;

					const rows = await db
						.update(runs)
						.set({
							status: "failed",
							completedAt,
							durationMs,
							errorMessage,
							errorStack,
						})
						.where(eq(runs.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "fail"),
			);
			return result;
		},

		async cancel(id: string): RepositoryResult<Run | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.update(runs)
						.set({
							status: "cancelled",
							completedAt: new Date(),
						})
						.where(eq(runs.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "cancel"),
			);
			return result;
		},

		async updateProgress(
			id: string,
			stepsCompleted: number,
			totalSteps?: number,
		): RepositoryResult<Run | null> {
			const result = await tryCatchAsync(
				async () => {
					const updateData: Partial<Run> = { stepsCompleted };
					if (totalSteps !== undefined) {
						updateData.totalSteps = totalSteps;
					}

					const rows = await db.update(runs).set(updateData).where(eq(runs.id, id)).returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "updateProgress"),
			);
			return result;
		},

		async delete(id: string): RepositoryResult<boolean> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.delete(runs).where(eq(runs.id, id)).returning();
					return rows.length > 0;
				},
				(e) => mapDatabaseError(e, "delete"),
			);
			return result;
		},

		async getMetrics(
			workflowName?: string,
			startDate?: Date,
			endDate?: Date,
		): RepositoryResult<RunMetrics> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = [];

					if (workflowName) {
						conditions.push(eq(runs.workflowName, workflowName));
					}

					if (startDate) {
						conditions.push(gte(runs.createdAt, startDate));
					}

					if (endDate) {
						conditions.push(lte(runs.createdAt, endDate));
					}

					// Get count by status
					const statusRows = await db
						.select({
							status: runs.status,
							count: count(),
						})
						.from(runs)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.groupBy(runs.status);

					// Initialize counts
					const byStatus = Object.fromEntries(
						ALL_RUN_STATUSES.map((status) => [status, 0]),
					) as Record<RunStatus, number>;

					let total = 0;
					for (const row of statusRows) {
						byStatus[row.status] = row.count;
						total += row.count;
					}

					// Calculate success rate
					const successRate =
						total > 0 ? byStatus.completed / (byStatus.completed + byStatus.failed) : 0;

					// Get average duration for completed runs
					const completedRuns = await db
						.select({ durationMs: runs.durationMs })
						.from(runs)
						.where(and(...(conditions.length > 0 ? conditions : []), eq(runs.status, "completed")));

					let averageDurationMs: number | null = null;
					const durationsArray = completedRuns
						.map((r) => r.durationMs)
						.filter((d): d is number => d !== null);

					if (durationsArray.length > 0) {
						const sum = durationsArray.reduce((a, b) => a + b, 0);
						averageDurationMs = Math.round(sum / durationsArray.length);
					}

					return {
						total,
						byStatus,
						averageDurationMs,
						successRate,
					};
				},
				(e) => mapDatabaseError(e, "getMetrics"),
			);
			return result;
		},
	};
}

/**
 * Build filter conditions from RunFilters
 */
function buildFilterConditions(filters?: RunFilters) {
	const conditions = [];

	if (filters?.workflowName) {
		conditions.push(eq(runs.workflowName, filters.workflowName));
	}

	if (filters?.status) {
		const status = filters.status;
		if (Array.isArray(status)) {
			conditions.push(inArray(runs.status, status as RunStatus[]));
		} else {
			conditions.push(eq(runs.status, status as RunStatus));
		}
	}

	if (filters?.documentId) {
		conditions.push(eq(runs.documentId, filters.documentId));
	}

	if (filters?.startDate) {
		conditions.push(gte(runs.createdAt, filters.startDate));
	}

	if (filters?.endDate) {
		conditions.push(lte(runs.createdAt, filters.endDate));
	}

	return conditions;
}
