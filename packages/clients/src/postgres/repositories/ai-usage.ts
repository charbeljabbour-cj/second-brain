/**
 * AI Usage Repository
 *
 * Handles CRUD operations for AI token and cost tracking.
 */

import { ok, tryCatchAsync } from "@my-second-brain/shared";
import { and, avg, count, desc, eq, gte, lte, sum } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import { type AiUsage, type NewAiUsage, aiUsage } from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

/**
 * Filter parameters for AI usage queries
 */
export interface AiUsageFilters {
	readonly provider?: string;
	readonly modelId?: string;
	readonly operation?: string;
	readonly documentId?: string;
	readonly runId?: string;
	readonly startDate?: Date;
	readonly endDate?: Date;
}

/**
 * AI usage statistics summary
 */
export interface AiUsageStats {
	readonly totalRequests: number;
	readonly totalInputTokens: number;
	readonly totalOutputTokens: number;
	readonly totalTokens: number;
	readonly totalCostUsd: number;
	readonly averageLatencyMs: number | null;
	readonly cacheHitRate: number;
	readonly byOperation: Record<string, OperationStats>;
	readonly byModel: Record<string, ModelStats>;
}

/**
 * Per-operation statistics
 */
export interface OperationStats {
	readonly count: number;
	readonly totalTokens: number;
	readonly totalCostUsd: number;
	readonly averageLatencyMs: number | null;
}

/**
 * Per-model statistics
 */
export interface ModelStats {
	readonly count: number;
	readonly totalInputTokens: number;
	readonly totalOutputTokens: number;
	readonly totalCostUsd: number;
}

/**
 * AI Usage Repository Interface
 */
export interface IAiUsageRepository {
	findById(id: string): RepositoryResult<AiUsage | null>;
	findByDocumentId(documentId: string): RepositoryResult<readonly AiUsage[]>;
	findByRunId(runId: string): RepositoryResult<readonly AiUsage[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: AiUsageFilters,
	): RepositoryResult<PaginatedResult<AiUsage>>;
	create(data: NewAiUsage): RepositoryResult<AiUsage>;
	createMany(data: readonly NewAiUsage[]): RepositoryResult<readonly AiUsage[]>;
	delete(id: string): RepositoryResult<boolean>;
	deleteOlderThan(date: Date): RepositoryResult<number>;
	getStats(startDate?: Date, endDate?: Date): RepositoryResult<AiUsageStats>;
	getTotalCost(startDate?: Date, endDate?: Date): RepositoryResult<number>;
}

/**
 * Creates an AI usage repository instance
 */
export function createAiUsageRepository(db: Database): IAiUsageRepository {
	return {
		async findById(id: string): RepositoryResult<AiUsage | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.select().from(aiUsage).where(eq(aiUsage.id, id)).limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "findById"),
			);
			return result;
		},

		async findByDocumentId(documentId: string): RepositoryResult<readonly AiUsage[]> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(aiUsage)
						.where(eq(aiUsage.documentId, documentId))
						.orderBy(desc(aiUsage.createdAt));
					return rows;
				},
				(e) => mapDatabaseError(e, "findByDocumentId"),
			);
			return result;
		},

		async findByRunId(runId: string): RepositoryResult<readonly AiUsage[]> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(aiUsage)
						.where(eq(aiUsage.runId, runId))
						.orderBy(aiUsage.createdAt);
					return rows;
				},
				(e) => mapDatabaseError(e, "findByRunId"),
			);
			return result;
		},

		async findAll(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: AiUsageFilters,
		): RepositoryResult<PaginatedResult<AiUsage>> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filters);

					// Get total count
					const countResult = await db
						.select({ count: count() })
						.from(aiUsage)
						.where(conditions.length > 0 ? and(...conditions) : undefined);
					const total = countResult[0]?.count ?? 0;

					// Get items
					const items = await db
						.select()
						.from(aiUsage)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.orderBy(desc(aiUsage.createdAt))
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

		async create(data: NewAiUsage): RepositoryResult<AiUsage> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.insert(aiUsage).values(data).returning();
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

		async createMany(data: readonly NewAiUsage[]): RepositoryResult<readonly AiUsage[]> {
			if (data.length === 0) {
				return ok([]);
			}

			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.insert(aiUsage)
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
					const rows = await db.delete(aiUsage).where(eq(aiUsage.id, id)).returning();
					return rows.length > 0;
				},
				(e) => mapDatabaseError(e, "delete"),
			);
			return result;
		},

		async deleteOlderThan(date: Date): RepositoryResult<number> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.delete(aiUsage).where(lte(aiUsage.createdAt, date)).returning();
					return rows.length;
				},
				(e) => mapDatabaseError(e, "deleteOlderThan"),
			);
			return result;
		},

		async getStats(startDate?: Date, endDate?: Date): RepositoryResult<AiUsageStats> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = [];
					if (startDate) {
						conditions.push(gte(aiUsage.createdAt, startDate));
					}
					if (endDate) {
						conditions.push(lte(aiUsage.createdAt, endDate));
					}

					// Get aggregate totals
					const totalsResult = await db
						.select({
							totalRequests: count(),
							totalInputTokens: sum(aiUsage.inputTokens),
							totalOutputTokens: sum(aiUsage.outputTokens),
							totalTokens: sum(aiUsage.totalTokens),
							totalCostUsd: sum(aiUsage.totalCostUsd),
							avgLatencyMs: avg(aiUsage.latencyMs),
						})
						.from(aiUsage)
						.where(conditions.length > 0 ? and(...conditions) : undefined);

					const totals = totalsResult[0];

					// Get cache hit count
					const cacheResult = await db
						.select({ count: count() })
						.from(aiUsage)
						.where(and(...(conditions.length > 0 ? conditions : []), eq(aiUsage.cached, true)));
					const cachedCount = cacheResult[0]?.count ?? 0;
					const totalRequests = totals?.totalRequests ?? 0;
					const cacheHitRate = totalRequests > 0 ? cachedCount / totalRequests : 0;

					// Get by operation
					const operationRows = await db
						.select({
							operation: aiUsage.operation,
							count: count(),
							totalTokens: sum(aiUsage.totalTokens),
							totalCostUsd: sum(aiUsage.totalCostUsd),
							avgLatencyMs: avg(aiUsage.latencyMs),
						})
						.from(aiUsage)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.groupBy(aiUsage.operation);

					const byOperation: Record<string, OperationStats> = {};
					for (const row of operationRows) {
						byOperation[row.operation] = {
							count: row.count,
							totalTokens: Number(row.totalTokens) || 0,
							totalCostUsd: Number(row.totalCostUsd) || 0,
							averageLatencyMs: row.avgLatencyMs ? Number(row.avgLatencyMs) : null,
						};
					}

					// Get by model
					const modelRows = await db
						.select({
							modelId: aiUsage.modelId,
							count: count(),
							totalInputTokens: sum(aiUsage.inputTokens),
							totalOutputTokens: sum(aiUsage.outputTokens),
							totalCostUsd: sum(aiUsage.totalCostUsd),
						})
						.from(aiUsage)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.groupBy(aiUsage.modelId);

					const byModel: Record<string, ModelStats> = {};
					for (const row of modelRows) {
						byModel[row.modelId] = {
							count: row.count,
							totalInputTokens: Number(row.totalInputTokens) || 0,
							totalOutputTokens: Number(row.totalOutputTokens) || 0,
							totalCostUsd: Number(row.totalCostUsd) || 0,
						};
					}

					return {
						totalRequests,
						totalInputTokens: Number(totals?.totalInputTokens) || 0,
						totalOutputTokens: Number(totals?.totalOutputTokens) || 0,
						totalTokens: Number(totals?.totalTokens) || 0,
						totalCostUsd: Number(totals?.totalCostUsd) || 0,
						averageLatencyMs: totals?.avgLatencyMs ? Number(totals.avgLatencyMs) : null,
						cacheHitRate,
						byOperation,
						byModel,
					};
				},
				(e) => mapDatabaseError(e, "getStats"),
			);
			return result;
		},

		async getTotalCost(startDate?: Date, endDate?: Date): RepositoryResult<number> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = [];
					if (startDate) {
						conditions.push(gte(aiUsage.createdAt, startDate));
					}
					if (endDate) {
						conditions.push(lte(aiUsage.createdAt, endDate));
					}

					const rows = await db
						.select({ total: sum(aiUsage.totalCostUsd) })
						.from(aiUsage)
						.where(conditions.length > 0 ? and(...conditions) : undefined);

					return Number(rows[0]?.total) || 0;
				},
				(e) => mapDatabaseError(e, "getTotalCost"),
			);
			return result;
		},
	};
}

/**
 * Build filter conditions from AiUsageFilters
 */
function buildFilterConditions(filters?: AiUsageFilters) {
	const conditions = [];

	if (filters?.provider) {
		conditions.push(eq(aiUsage.provider, filters.provider));
	}

	if (filters?.modelId) {
		conditions.push(eq(aiUsage.modelId, filters.modelId));
	}

	if (filters?.operation) {
		conditions.push(eq(aiUsage.operation, filters.operation));
	}

	if (filters?.documentId) {
		conditions.push(eq(aiUsage.documentId, filters.documentId));
	}

	if (filters?.runId) {
		conditions.push(eq(aiUsage.runId, filters.runId));
	}

	if (filters?.startDate) {
		conditions.push(gte(aiUsage.createdAt, filters.startDate));
	}

	if (filters?.endDate) {
		conditions.push(lte(aiUsage.createdAt, filters.endDate));
	}

	return conditions;
}
