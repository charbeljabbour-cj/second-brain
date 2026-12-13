/**
 * Proposal Repository
 *
 * Handles CRUD operations for AI-generated highlight proposals.
 */

import { tryCatchAsync } from "@my-second-brain/shared";
import { and, count, desc, eq, lt } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import { type NewProposal, type Proposal, type ProposalCandidate, proposals } from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

/**
 * Proposal Repository Interface
 */
export interface IProposalRepository {
	findById(id: string): RepositoryResult<Proposal | null>;
	findByDocumentId(documentId: string): RepositoryResult<Proposal | null>;
	findAll(pagination?: PaginationParams): RepositoryResult<PaginatedResult<Proposal>>;
	create(data: NewProposal): RepositoryResult<Proposal>;
	update(id: string, data: Partial<NewProposal>): RepositoryResult<Proposal | null>;
	updateCandidates(
		id: string,
		candidates: readonly ProposalCandidate[],
	): RepositoryResult<Proposal | null>;
	delete(id: string): RepositoryResult<boolean>;
	deleteExpired(): RepositoryResult<number>;
}

/**
 * Creates a proposal repository instance
 */
export function createProposalRepository(db: Database): IProposalRepository {
	return {
		async findById(id: string): RepositoryResult<Proposal | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.select().from(proposals).where(eq(proposals.id, id)).limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "findById"),
			);
			return result;
		},

		async findByDocumentId(documentId: string): RepositoryResult<Proposal | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(proposals)
						.where(eq(proposals.documentId, documentId))
						.orderBy(desc(proposals.createdAt))
						.limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "findByDocumentId"),
			);
			return result;
		},

		async findAll(
			pagination: PaginationParams = { limit: 20, offset: 0 },
		): RepositoryResult<PaginatedResult<Proposal>> {
			const result = await tryCatchAsync(
				async () => {
					// Get total count
					const countResult = await db.select({ count: count() }).from(proposals);
					const total = countResult[0]?.count ?? 0;

					// Get items
					const items = await db
						.select()
						.from(proposals)
						.orderBy(desc(proposals.createdAt))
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

		async create(data: NewProposal): RepositoryResult<Proposal> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.insert(proposals).values(data).returning();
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

		async update(id: string, data: Partial<NewProposal>): RepositoryResult<Proposal | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.update(proposals).set(data).where(eq(proposals.id, id)).returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "update"),
			);
			return result;
		},

		async updateCandidates(
			id: string,
			candidates: readonly ProposalCandidate[],
		): RepositoryResult<Proposal | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.update(proposals)
						.set({ candidates: [...candidates] })
						.where(eq(proposals.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "updateCandidates"),
			);
			return result;
		},

		async delete(id: string): RepositoryResult<boolean> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.delete(proposals).where(eq(proposals.id, id)).returning();
					return rows.length > 0;
				},
				(e) => mapDatabaseError(e, "delete"),
			);
			return result;
		},

		async deleteExpired(): RepositoryResult<number> {
			const result = await tryCatchAsync(
				async () => {
					const now = new Date();
					const rows = await db
						.delete(proposals)
						.where(and(lt(proposals.expiresAt, now)))
						.returning();
					return rows.length;
				},
				(e) => mapDatabaseError(e, "deleteExpired"),
			);
			return result;
		},
	};
}
