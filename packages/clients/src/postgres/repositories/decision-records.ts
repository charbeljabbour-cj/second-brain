/**
 * Decision Records Repository
 *
 * Persists structured LLM workflow decisions for audit and debugging.
 */

import { tryCatchAsync } from "@my-second-brain/shared";
import { type SQL, and, count, desc, eq, inArray } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import { type DecisionRecord, type NewDecisionRecord, decisionRecords } from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

export type DecisionType = DecisionRecord["decisionType"];
export type DecisionStatus = DecisionRecord["status"];

export interface DecisionRecordFilters {
	readonly decisionType?: DecisionType | readonly DecisionType[];
	readonly status?: DecisionStatus | readonly DecisionStatus[];
	readonly documentId?: string;
	readonly runId?: string;
	readonly correlationId?: string;
}

export interface IDecisionRecordRepository {
	findById(id: string): RepositoryResult<DecisionRecord | null>;
	findAll(
		pagination?: PaginationParams,
		filters?: DecisionRecordFilters,
	): RepositoryResult<PaginatedResult<DecisionRecord>>;
	create(data: NewDecisionRecord): RepositoryResult<DecisionRecord>;
}

export function createDecisionRecordRepository(db: Database): IDecisionRecordRepository {
	return {
		async findById(id: string): RepositoryResult<DecisionRecord | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(decisionRecords)
						.where(eq(decisionRecords.id, id))
						.limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "findById"),
			);
			return result;
		},

		async findAll(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters: DecisionRecordFilters = {},
		): RepositoryResult<PaginatedResult<DecisionRecord>> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = buildConditions(filters);
					const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

					const countRows = await db
						.select({ count: count() })
						.from(decisionRecords)
						.where(whereClause);
					const total = countRows[0]?.count ?? 0;

					const items = await db
						.select()
						.from(decisionRecords)
						.where(whereClause)
						.orderBy(desc(decisionRecords.createdAt))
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

		async create(data: NewDecisionRecord): RepositoryResult<DecisionRecord> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.insert(decisionRecords).values(data).returning();
					return rows[0] as DecisionRecord;
				},
				(e) => mapDatabaseError(e, "create"),
			);
			return result;
		},
	};
}

function buildConditions(filters: DecisionRecordFilters): SQL[] {
	const conditions: SQL[] = [];

	if (filters.decisionType !== undefined) {
		const decisionType = filters.decisionType;
		conditions.push(
			typeof decisionType === "string"
				? eq(decisionRecords.decisionType, decisionType)
				: inArray(decisionRecords.decisionType, [...decisionType]),
		);
	}

	if (filters.status !== undefined) {
		const status = filters.status;
		conditions.push(
			typeof status === "string"
				? eq(decisionRecords.status, status)
				: inArray(decisionRecords.status, [...status]),
		);
	}

	if (filters.documentId !== undefined) {
		conditions.push(eq(decisionRecords.documentId, filters.documentId));
	}

	if (filters.runId !== undefined) {
		conditions.push(eq(decisionRecords.runId, filters.runId));
	}

	if (filters.correlationId !== undefined) {
		conditions.push(eq(decisionRecords.correlationId, filters.correlationId));
	}

	return conditions;
}
