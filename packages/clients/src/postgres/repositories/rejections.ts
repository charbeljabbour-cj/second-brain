/**
 * Rejection Repository
 *
 * Handles CRUD operations and analytics queries for rejection feedback.
 */

import { tryCatchAsync } from "@my-second-brain/shared";
import { and, count, desc, eq, gte, lte, sql } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import {
	type NewRejection,
	type Rejection,
	type RejectionCategory,
	rejections,
} from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Filter parameters for rejection queries
 */
export interface RejectionFilters {
	readonly category?: RejectionCategory;
	readonly documentCategory?: string;
	readonly modelUsed?: string;
	readonly startDate?: Date;
	readonly endDate?: Date;
	readonly documentId?: string;
}

/**
 * Category statistics
 */
export interface CategoryStats {
	readonly category: RejectionCategory;
	readonly count: number;
	readonly percentage: number;
}

/**
 * Rejection analytics summary
 */
export interface RejectionAnalyticsSummary {
	readonly totalRejections: number;
	readonly byCategory: readonly CategoryStats[];
	readonly byDocumentCategory: Record<string, number>;
	readonly byModel: Record<string, number>;
	readonly timeRange: {
		readonly start: Date;
		readonly end: Date;
	};
}

/**
 * Rejection Repository Interface
 */
export interface IRejectionRepository {
	// CRUD operations
	findById(id: string): RepositoryResult<Rejection | null>;
	findByApprovalId(approvalId: string): RepositoryResult<Rejection | null>;
	findByDocumentId(documentId: string): RepositoryResult<readonly Rejection[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: RejectionFilters,
	): RepositoryResult<PaginatedResult<Rejection>>;
	create(data: NewRejection): RepositoryResult<Rejection>;
	delete(id: string): RepositoryResult<boolean>;

	// Analytics queries
	getAnalytics(filters?: RejectionFilters): RepositoryResult<RejectionAnalyticsSummary>;
	getCategoryBreakdown(filters?: RejectionFilters): RepositoryResult<readonly CategoryStats[]>;
	getTopRejectedPatterns(
		limit?: number,
	): RepositoryResult<readonly { pattern: string; count: number; examples: readonly string[] }[]>;
	getRejectionTrend(days?: number): RepositoryResult<readonly { date: string; count: number }[]>;
}

// =============================================================================
// Implementation
// =============================================================================

/**
 * Creates a rejection repository instance
 */
export function createRejectionRepository(db: Database): IRejectionRepository {
	return {
		async findById(id: string): RepositoryResult<Rejection | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.select().from(rejections).where(eq(rejections.id, id)).limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "findById"),
			);
			return result;
		},

		async findByApprovalId(approvalId: string): RepositoryResult<Rejection | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(rejections)
						.where(eq(rejections.approvalId, approvalId))
						.limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "findByApprovalId"),
			);
			return result;
		},

		async findByDocumentId(documentId: string): RepositoryResult<readonly Rejection[]> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(rejections)
						.where(eq(rejections.documentId, documentId))
						.orderBy(desc(rejections.createdAt));
					return rows;
				},
				(e) => mapDatabaseError(e, "findByDocumentId"),
			);
			return result;
		},

		async findAll(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: RejectionFilters,
		): RepositoryResult<PaginatedResult<Rejection>> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filters);

					// Get total count
					const countResult = await db
						.select({ count: count() })
						.from(rejections)
						.where(conditions.length > 0 ? and(...conditions) : undefined);
					const total = countResult[0]?.count ?? 0;

					// Get items
					const items = await db
						.select()
						.from(rejections)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.orderBy(desc(rejections.createdAt))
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

		async create(data: NewRejection): RepositoryResult<Rejection> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.insert(rejections).values(data).returning();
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

		async delete(id: string): RepositoryResult<boolean> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.delete(rejections).where(eq(rejections.id, id)).returning();
					return rows.length > 0;
				},
				(e) => mapDatabaseError(e, "delete"),
			);
			return result;
		},

		async getAnalytics(filters?: RejectionFilters): RepositoryResult<RejectionAnalyticsSummary> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filters);
					const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

					// Total count
					const totalResult = await db
						.select({ count: count() })
						.from(rejections)
						.where(whereClause);
					const totalRejections = totalResult[0]?.count ?? 0;

					// By category
					const categoryRows = await db
						.select({
							category: rejections.category,
							count: count(),
						})
						.from(rejections)
						.where(whereClause)
						.groupBy(rejections.category)
						.orderBy(desc(count()));

					const byCategory: CategoryStats[] = categoryRows.map((row) => ({
						category: row.category,
						count: row.count,
						percentage: totalRejections > 0 ? (row.count / totalRejections) * 100 : 0,
					}));

					// By document category
					const docCategoryRows = await db
						.select({
							documentCategory: rejections.documentCategory,
							count: count(),
						})
						.from(rejections)
						.where(whereClause)
						.groupBy(rejections.documentCategory);

					const byDocumentCategory: Record<string, number> = {};
					for (const row of docCategoryRows) {
						if (row.documentCategory) {
							byDocumentCategory[row.documentCategory] = row.count;
						}
					}

					// By model
					const modelRows = await db
						.select({
							modelUsed: rejections.modelUsed,
							count: count(),
						})
						.from(rejections)
						.where(whereClause)
						.groupBy(rejections.modelUsed);

					const byModel: Record<string, number> = {};
					for (const row of modelRows) {
						if (row.modelUsed) {
							byModel[row.modelUsed] = row.count;
						}
					}

					// Time range
					const dateRows = await db
						.select({
							minDate: sql<Date>`MIN(${rejections.createdAt})`,
							maxDate: sql<Date>`MAX(${rejections.createdAt})`,
						})
						.from(rejections)
						.where(whereClause);

					const now = new Date();
					const timeRange = {
						start: dateRows[0]?.minDate ?? now,
						end: dateRows[0]?.maxDate ?? now,
					};

					return {
						totalRejections,
						byCategory,
						byDocumentCategory,
						byModel,
						timeRange,
					};
				},
				(e) => mapDatabaseError(e, "getAnalytics"),
			);
			return result;
		},

		async getCategoryBreakdown(
			filters?: RejectionFilters,
		): RepositoryResult<readonly CategoryStats[]> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filters);
					const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

					// Total for percentage calculation
					const totalResult = await db
						.select({ count: count() })
						.from(rejections)
						.where(whereClause);
					const total = totalResult[0]?.count ?? 0;

					const rows = await db
						.select({
							category: rejections.category,
							count: count(),
						})
						.from(rejections)
						.where(whereClause)
						.groupBy(rejections.category)
						.orderBy(desc(count()));

					return rows.map((row) => ({
						category: row.category,
						count: row.count,
						percentage: total > 0 ? (row.count / total) * 100 : 0,
					}));
				},
				(e) => mapDatabaseError(e, "getCategoryBreakdown"),
			);
			return result;
		},

		async getTopRejectedPatterns(
			limit = 10,
		): RepositoryResult<
			readonly { pattern: string; count: number; examples: readonly string[] }[]
		> {
			const result = await tryCatchAsync(
				async () => {
					// Group by similar text patterns (first 100 chars)
					const rows = await db
						.select({
							pattern: sql<string>`LEFT(${rejections.rejectedText}, 100)`,
							count: count(),
							examples: sql<
								string[]
							>`ARRAY_AGG(${rejections.rejectedText} ORDER BY ${rejections.createdAt} DESC)`,
						})
						.from(rejections)
						.groupBy(sql`LEFT(${rejections.rejectedText}, 100)`)
						.orderBy(desc(count()))
						.limit(limit);

					return rows.map((row) => ({
						pattern: row.pattern,
						count: row.count,
						examples: (row.examples ?? []).slice(0, 3),
					}));
				},
				(e) => mapDatabaseError(e, "getTopRejectedPatterns"),
			);
			return result;
		},

		async getRejectionTrend(
			days = 30,
		): RepositoryResult<readonly { date: string; count: number }[]> {
			const result = await tryCatchAsync(
				async () => {
					const startDate = new Date();
					startDate.setDate(startDate.getDate() - days);

					const rows = await db
						.select({
							date: sql<string>`DATE(${rejections.createdAt})`,
							count: count(),
						})
						.from(rejections)
						.where(gte(rejections.createdAt, startDate))
						.groupBy(sql`DATE(${rejections.createdAt})`)
						.orderBy(sql`DATE(${rejections.createdAt})`);

					return rows.map((row) => ({
						date: row.date,
						count: row.count,
					}));
				},
				(e) => mapDatabaseError(e, "getRejectionTrend"),
			);
			return result;
		},
	};
}

/**
 * Build filter conditions from RejectionFilters
 */
function buildFilterConditions(filters?: RejectionFilters) {
	const conditions = [];

	if (filters?.category) {
		conditions.push(eq(rejections.category, filters.category));
	}

	if (filters?.documentCategory) {
		conditions.push(
			eq(
				rejections.documentCategory,
				filters.documentCategory as
					| "article"
					| "email"
					| "rss"
					| "highlight"
					| "note"
					| "pdf"
					| "epub"
					| "tweet"
					| "video",
			),
		);
	}

	if (filters?.modelUsed) {
		conditions.push(eq(rejections.modelUsed, filters.modelUsed));
	}

	if (filters?.startDate) {
		conditions.push(gte(rejections.createdAt, filters.startDate));
	}

	if (filters?.endDate) {
		conditions.push(lte(rejections.createdAt, filters.endDate));
	}

	if (filters?.documentId) {
		conditions.push(eq(rejections.documentId, filters.documentId));
	}

	return conditions;
}
