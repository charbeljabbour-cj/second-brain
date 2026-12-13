/**
 * Approval Repository
 *
 * Handles CRUD operations for user approval decisions on proposals.
 */

import { ok, tryCatchAsync } from "@my-second-brain/shared";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import { approvals, type proposalStatusEnum } from "../schema.ts";
import type { Approval, NewApproval } from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

/**
 * Proposal status values
 */
export type ApprovalStatus = (typeof proposalStatusEnum.enumValues)[number];

/**
 * Filter parameters for approval queries
 */
export interface ApprovalFilters {
	readonly documentId?: string;
	readonly proposalId?: string;
	readonly status?: ApprovalStatus | readonly ApprovalStatus[];
	readonly pendingOnly?: boolean;
}

/**
 * Approval Repository Interface
 */
export interface IApprovalRepository {
	findById(id: string): RepositoryResult<Approval | null>;
	findByProposalId(proposalId: string): RepositoryResult<readonly Approval[]>;
	findByDocumentId(documentId: string): RepositoryResult<readonly Approval[]>;
	findPendingByDocumentId(documentId: string): RepositoryResult<readonly Approval[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: ApprovalFilters,
	): RepositoryResult<PaginatedResult<Approval>>;
	create(data: NewApproval): RepositoryResult<Approval>;
	createMany(data: readonly NewApproval[]): RepositoryResult<readonly Approval[]>;
	update(id: string, data: Partial<NewApproval>): RepositoryResult<Approval | null>;
	approve(id: string, editedText?: string, notes?: string): RepositoryResult<Approval | null>;
	reject(id: string, notes?: string): RepositoryResult<Approval | null>;
	markPublished(id: string, readwiseHighlightId: string): RepositoryResult<Approval | null>;
	delete(id: string): RepositoryResult<boolean>;
	countByStatus(documentId?: string): RepositoryResult<Record<ApprovalStatus, number>>;
}

/**
 * Creates an approval repository instance
 */
export function createApprovalRepository(db: Database): IApprovalRepository {
	return {
		async findById(id: string): RepositoryResult<Approval | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.select().from(approvals).where(eq(approvals.id, id)).limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "findById"),
			);
			return result;
		},

		async findByProposalId(proposalId: string): RepositoryResult<readonly Approval[]> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(approvals)
						.where(eq(approvals.proposalId, proposalId))
						.orderBy(approvals.candidateIndex);
					return rows;
				},
				(e) => mapDatabaseError(e, "findByProposalId"),
			);
			return result;
		},

		async findByDocumentId(documentId: string): RepositoryResult<readonly Approval[]> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(approvals)
						.where(eq(approvals.documentId, documentId))
						.orderBy(desc(approvals.createdAt));
					return rows;
				},
				(e) => mapDatabaseError(e, "findByDocumentId"),
			);
			return result;
		},

		async findPendingByDocumentId(documentId: string): RepositoryResult<readonly Approval[]> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(approvals)
						.where(and(eq(approvals.documentId, documentId), eq(approvals.status, "pending")))
						.orderBy(approvals.candidateIndex);
					return rows;
				},
				(e) => mapDatabaseError(e, "findPendingByDocumentId"),
			);
			return result;
		},

		async findAll(
			pagination: PaginationParams = { limit: 20, offset: 0 },
			filters?: ApprovalFilters,
		): RepositoryResult<PaginatedResult<Approval>> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filters);

					// Get total count
					const countResult = await db
						.select({ count: count() })
						.from(approvals)
						.where(conditions.length > 0 ? and(...conditions) : undefined);
					const total = countResult[0]?.count ?? 0;

					// Get items
					const items = await db
						.select()
						.from(approvals)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.orderBy(desc(approvals.createdAt))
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

		async create(data: NewApproval): RepositoryResult<Approval> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.insert(approvals).values(data).returning();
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

		async createMany(data: readonly NewApproval[]): RepositoryResult<readonly Approval[]> {
			if (data.length === 0) {
				return ok([]);
			}

			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.insert(approvals)
						.values([...data])
						.returning();
					return rows;
				},
				(e) => mapDatabaseError(e, "createMany"),
			);
			return result;
		},

		async update(id: string, data: Partial<NewApproval>): RepositoryResult<Approval | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.update(approvals).set(data).where(eq(approvals.id, id)).returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "update"),
			);
			return result;
		},

		async approve(
			id: string,
			editedText?: string,
			notes?: string,
		): RepositoryResult<Approval | null> {
			const result = await tryCatchAsync(
				async () => {
					const updateData: Partial<Approval> = {
						status: editedText ? "edited" : "approved",
						decidedAt: new Date(),
					};

					if (editedText) {
						updateData.editedText = editedText;
					}

					if (notes) {
						updateData.annotatorNotes = notes;
					}

					const rows = await db
						.update(approvals)
						.set(updateData)
						.where(eq(approvals.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "approve"),
			);
			return result;
		},

		async reject(id: string, notes?: string): RepositoryResult<Approval | null> {
			const result = await tryCatchAsync(
				async () => {
					const updateData: Partial<Approval> = {
						status: "rejected",
						decidedAt: new Date(),
					};

					if (notes) {
						updateData.annotatorNotes = notes;
					}

					const rows = await db
						.update(approvals)
						.set(updateData)
						.where(eq(approvals.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "reject"),
			);
			return result;
		},

		async markPublished(
			id: string,
			readwiseHighlightId: string,
		): RepositoryResult<Approval | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.update(approvals)
						.set({
							readwiseHighlightId,
							publishedAt: new Date(),
						})
						.where(eq(approvals.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "markPublished"),
			);
			return result;
		},

		async delete(id: string): RepositoryResult<boolean> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.delete(approvals).where(eq(approvals.id, id)).returning();
					return rows.length > 0;
				},
				(e) => mapDatabaseError(e, "delete"),
			);
			return result;
		},

		async countByStatus(documentId?: string): RepositoryResult<Record<ApprovalStatus, number>> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = documentId ? [eq(approvals.documentId, documentId)] : [];

					const rows = await db
						.select({
							status: approvals.status,
							count: count(),
						})
						.from(approvals)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.groupBy(approvals.status);

					// Initialize with zeros
					const counts: Record<ApprovalStatus, number> = {
						pending: 0,
						approved: 0,
						rejected: 0,
						edited: 0,
					};

					// Fill in actual counts
					for (const row of rows) {
						counts[row.status] = row.count;
					}

					return counts;
				},
				(e) => mapDatabaseError(e, "countByStatus"),
			);
			return result;
		},
	};
}

/**
 * Build filter conditions from ApprovalFilters
 */
function buildFilterConditions(filters?: ApprovalFilters) {
	const conditions = [];

	if (filters?.documentId) {
		conditions.push(eq(approvals.documentId, filters.documentId));
	}

	if (filters?.proposalId) {
		conditions.push(eq(approvals.proposalId, filters.proposalId));
	}

	if (filters?.status) {
		const status = filters.status;
		if (Array.isArray(status)) {
			conditions.push(inArray(approvals.status, status as ApprovalStatus[]));
		} else {
			conditions.push(eq(approvals.status, status as ApprovalStatus));
		}
	}

	if (filters?.pendingOnly) {
		conditions.push(eq(approvals.status, "pending"));
		conditions.push(isNull(approvals.decidedAt));
	}

	return conditions;
}
