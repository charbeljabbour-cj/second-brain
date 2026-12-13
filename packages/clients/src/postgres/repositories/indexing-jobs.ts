/**
 * Indexing Jobs Repository
 *
 * Repository for tracking document indexing operations.
 * Manages job lifecycle from pending through completion.
 */

import { tryCatchAsync } from "@my-second-brain/shared";
import { type SQL, and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import { type IndexingJob, type NewIndexingJob, indexingJobs } from "../schema.ts";
import type { RepositoryResult } from "./types.ts";

// =============================================================================
// Types
// =============================================================================

export type IndexingJobStatus =
	| "pending"
	| "chunking"
	| "embedding"
	| "storing"
	| "completed"
	| "failed";
export type IndexingScope = "raw" | "curated";

/**
 * Filter options for listing jobs
 */
export interface IndexingJobFilter {
	readonly status?: IndexingJobStatus | readonly IndexingJobStatus[];
	readonly scope?: IndexingScope;
	readonly documentId?: string;
	readonly correlationId?: string;
}

/**
 * Job progress update
 */
export interface JobProgressUpdate {
	readonly processedChunks?: number;
	readonly cachedChunks?: number;
	readonly totalChunks?: number;
}

/**
 * Pagination options
 */
export interface IndexingPaginationOptions {
	readonly limit?: number;
	readonly offset?: number;
}

/**
 * Paginated result
 */
export interface IndexingPaginatedResult<T> {
	readonly items: readonly T[];
	readonly total: number;
	readonly hasMore: boolean;
}

// =============================================================================
// Repository Interface
// =============================================================================

export interface IIndexingJobRepository {
	/**
	 * Create a new indexing job
	 */
	create(job: NewIndexingJob): RepositoryResult<IndexingJob>;

	/**
	 * Get a job by ID
	 */
	getById(id: string): RepositoryResult<IndexingJob | null>;

	/**
	 * Get jobs by document ID
	 */
	getByDocumentId(documentId: string): RepositoryResult<readonly IndexingJob[]>;

	/**
	 * Get the latest job for a document
	 */
	getLatestForDocument(
		documentId: string,
		scope?: IndexingScope,
	): RepositoryResult<IndexingJob | null>;

	/**
	 * List jobs with filters
	 */
	list(
		filter?: IndexingJobFilter,
		pagination?: IndexingPaginationOptions,
	): RepositoryResult<IndexingPaginatedResult<IndexingJob>>;

	/**
	 * Update job status
	 */
	updateStatus(
		id: string,
		status: IndexingJobStatus,
		error?: { message: string; stack?: string },
	): RepositoryResult<IndexingJob>;

	/**
	 * Update job progress
	 */
	updateProgress(id: string, progress: JobProgressUpdate): RepositoryResult<IndexingJob>;

	/**
	 * Mark job as started
	 */
	markStarted(id: string): RepositoryResult<IndexingJob>;

	/**
	 * Mark job as completed
	 */
	markCompleted(id: string): RepositoryResult<IndexingJob>;

	/**
	 * Mark job as failed
	 */
	markFailed(id: string, errorMessage: string, errorStack?: string): RepositoryResult<IndexingJob>;

	/**
	 * Increment retry count
	 */
	incrementRetry(id: string): RepositoryResult<IndexingJob>;

	/**
	 * Get next pending job to process
	 */
	getNextPending(): RepositoryResult<IndexingJob | null>;

	/**
	 * Get all jobs that can be retried
	 */
	getRetryableJobs(): RepositoryResult<readonly IndexingJob[]>;

	/**
	 * Delete a job
	 */
	delete(id: string): RepositoryResult<void>;

	/**
	 * Delete completed jobs older than a date
	 */
	deleteCompletedOlderThan(date: Date): RepositoryResult<number>;
}

// =============================================================================
// Factory Function
// =============================================================================

export function createIndexingJobRepository(db: Database): IIndexingJobRepository {
	return {
		async create(job: NewIndexingJob): RepositoryResult<IndexingJob> {
			return tryCatchAsync(
				async () => {
					const results = await db.insert(indexingJobs).values(job).returning();

					const created = results[0];
					if (created === undefined) {
						throw new Error("No result returned from insert");
					}

					return created;
				},
				(e) => mapDatabaseError(e, "create"),
			);
		},

		async getById(id: string): RepositoryResult<IndexingJob | null> {
			return tryCatchAsync(
				async () => {
					const results = await db
						.select()
						.from(indexingJobs)
						.where(eq(indexingJobs.id, id))
						.limit(1);

					return results[0] ?? null;
				},
				(e) => mapDatabaseError(e, "getById"),
			);
		},

		async getByDocumentId(documentId: string): RepositoryResult<readonly IndexingJob[]> {
			return tryCatchAsync(
				async () => {
					const results = await db
						.select()
						.from(indexingJobs)
						.where(eq(indexingJobs.documentId, documentId))
						.orderBy(desc(indexingJobs.createdAt));

					return results;
				},
				(e) => mapDatabaseError(e, "getByDocumentId"),
			);
		},

		async getLatestForDocument(
			documentId: string,
			scope?: IndexingScope,
		): RepositoryResult<IndexingJob | null> {
			return tryCatchAsync(
				async () => {
					const conditions = [eq(indexingJobs.documentId, documentId)];
					if (scope !== undefined) {
						conditions.push(eq(indexingJobs.scope, scope));
					}

					const results = await db
						.select()
						.from(indexingJobs)
						.where(and(...conditions))
						.orderBy(desc(indexingJobs.createdAt))
						.limit(1);

					return results[0] ?? null;
				},
				(e) => mapDatabaseError(e, "getLatestForDocument"),
			);
		},

		async list(
			filter?: IndexingJobFilter,
			pagination?: IndexingPaginationOptions,
		): RepositoryResult<IndexingPaginatedResult<IndexingJob>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filter);
					const limit = pagination?.limit ?? 50;
					const offset = pagination?.offset ?? 0;

					// Build where clause only if conditions exist
					const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

					// Get total count
					const countResult =
						whereClause !== undefined
							? await db
									.select({ count: sql<number>`count(*)::int` })
									.from(indexingJobs)
									.where(whereClause)
							: await db.select({ count: sql<number>`count(*)::int` }).from(indexingJobs);
					const total = countResult[0]?.count ?? 0;

					// Get paginated items
					const items =
						whereClause !== undefined
							? await db
									.select()
									.from(indexingJobs)
									.where(whereClause)
									.orderBy(desc(indexingJobs.createdAt))
									.limit(limit)
									.offset(offset)
							: await db
									.select()
									.from(indexingJobs)
									.orderBy(desc(indexingJobs.createdAt))
									.limit(limit)
									.offset(offset);

					return {
						items,
						total,
						hasMore: offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "list"),
			);
		},

		async updateStatus(
			id: string,
			status: IndexingJobStatus,
			error?: { message: string; stack?: string },
		): RepositoryResult<IndexingJob> {
			return tryCatchAsync(
				async () => {
					const updates: Record<string, unknown> = {
						status,
					};

					if (status === "completed") {
						updates["completedAt"] = new Date();
					}

					if (status === "failed" && error !== undefined) {
						updates["errorMessage"] = error.message;
						if (error.stack !== undefined) {
							updates["errorStack"] = error.stack;
						}
					}

					const results = await db
						.update(indexingJobs)
						.set(updates)
						.where(eq(indexingJobs.id, id))
						.returning();

					const updated = results[0];
					if (updated === undefined) {
						throw new Error(`Job not found: ${id}`);
					}

					return updated;
				},
				(e) => mapDatabaseError(e, "updateStatus"),
			);
		},

		async updateProgress(id: string, progress: JobProgressUpdate): RepositoryResult<IndexingJob> {
			return tryCatchAsync(
				async () => {
					const updates: Record<string, unknown> = {};

					if (progress.processedChunks !== undefined) {
						updates["processedChunks"] = progress.processedChunks;
					}
					if (progress.cachedChunks !== undefined) {
						updates["cachedChunks"] = progress.cachedChunks;
					}
					if (progress.totalChunks !== undefined) {
						updates["totalChunks"] = progress.totalChunks;
					}

					const results = await db
						.update(indexingJobs)
						.set(updates)
						.where(eq(indexingJobs.id, id))
						.returning();

					const updated = results[0];
					if (updated === undefined) {
						throw new Error(`Job not found: ${id}`);
					}

					return updated;
				},
				(e) => mapDatabaseError(e, "updateProgress"),
			);
		},

		async markStarted(id: string): RepositoryResult<IndexingJob> {
			return tryCatchAsync(
				async () => {
					const results = await db
						.update(indexingJobs)
						.set({
							status: "chunking",
							startedAt: new Date(),
						})
						.where(eq(indexingJobs.id, id))
						.returning();

					const updated = results[0];
					if (updated === undefined) {
						throw new Error(`Job not found: ${id}`);
					}

					return updated;
				},
				(e) => mapDatabaseError(e, "markStarted"),
			);
		},

		async markCompleted(id: string): RepositoryResult<IndexingJob> {
			return tryCatchAsync(
				async () => {
					const results = await db
						.update(indexingJobs)
						.set({
							status: "completed",
							completedAt: new Date(),
						})
						.where(eq(indexingJobs.id, id))
						.returning();

					const updated = results[0];
					if (updated === undefined) {
						throw new Error(`Job not found: ${id}`);
					}

					return updated;
				},
				(e) => mapDatabaseError(e, "markCompleted"),
			);
		},

		async markFailed(
			id: string,
			errorMessage: string,
			errorStack?: string,
		): RepositoryResult<IndexingJob> {
			return tryCatchAsync(
				async () => {
					const updates: Record<string, unknown> = {
						status: "failed",
						errorMessage,
						completedAt: new Date(),
					};

					if (errorStack !== undefined) {
						updates["errorStack"] = errorStack;
					}

					const results = await db
						.update(indexingJobs)
						.set(updates)
						.where(eq(indexingJobs.id, id))
						.returning();

					const updated = results[0];
					if (updated === undefined) {
						throw new Error(`Job not found: ${id}`);
					}

					return updated;
				},
				(e) => mapDatabaseError(e, "markFailed"),
			);
		},

		async incrementRetry(id: string): RepositoryResult<IndexingJob> {
			return tryCatchAsync(
				async () => {
					const results = await db
						.update(indexingJobs)
						.set({
							retryCount: sql`${indexingJobs.retryCount} + 1`,
							status: "pending",
							errorMessage: null,
							errorStack: null,
						})
						.where(eq(indexingJobs.id, id))
						.returning();

					const updated = results[0];
					if (updated === undefined) {
						throw new Error(`Job not found: ${id}`);
					}

					return updated;
				},
				(e) => mapDatabaseError(e, "incrementRetry"),
			);
		},

		async getNextPending(): RepositoryResult<IndexingJob | null> {
			return tryCatchAsync(
				async () => {
					const results = await db
						.select()
						.from(indexingJobs)
						.where(eq(indexingJobs.status, "pending"))
						.orderBy(desc(indexingJobs.priority), indexingJobs.createdAt)
						.limit(1);

					return results[0] ?? null;
				},
				(e) => mapDatabaseError(e, "getNextPending"),
			);
		},

		async getRetryableJobs(): RepositoryResult<readonly IndexingJob[]> {
			return tryCatchAsync(
				async () => {
					const results = await db
						.select()
						.from(indexingJobs)
						.where(
							and(
								eq(indexingJobs.status, "failed"),
								sql`${indexingJobs.retryCount} < ${indexingJobs.maxRetries}`,
							),
						)
						.orderBy(desc(indexingJobs.priority), indexingJobs.createdAt);

					return results;
				},
				(e) => mapDatabaseError(e, "getRetryableJobs"),
			);
		},

		async delete(id: string): RepositoryResult<void> {
			return tryCatchAsync(
				async () => {
					await db.delete(indexingJobs).where(eq(indexingJobs.id, id));
				},
				(e) => mapDatabaseError(e, "delete"),
			);
		},

		async deleteCompletedOlderThan(date: Date): RepositoryResult<number> {
			return tryCatchAsync(
				async () => {
					const result = await db
						.delete(indexingJobs)
						.where(and(eq(indexingJobs.status, "completed"), lt(indexingJobs.completedAt, date)))
						.returning({ id: indexingJobs.id });

					return result.length;
				},
				(e) => mapDatabaseError(e, "deleteCompletedOlderThan"),
			);
		},
	};
}

// =============================================================================
// Helper Functions
// =============================================================================

function buildFilterConditions(filter?: IndexingJobFilter): SQL[] {
	const conditions: SQL[] = [];

	if (filter === undefined) {
		return conditions;
	}

	if (filter.status !== undefined) {
		const statusFilter = filter.status;
		if (Array.isArray(statusFilter)) {
			// Need a mutable array for inArray
			const statuses = statusFilter as IndexingJobStatus[];
			if (statuses.length > 0) {
				conditions.push(inArray(indexingJobs.status, statuses));
			}
		} else if (typeof statusFilter === "string") {
			conditions.push(eq(indexingJobs.status, statusFilter as IndexingJobStatus));
		}
	}

	if (filter.scope !== undefined) {
		conditions.push(eq(indexingJobs.scope, filter.scope));
	}

	if (filter.documentId !== undefined) {
		conditions.push(eq(indexingJobs.documentId, filter.documentId));
	}

	if (filter.correlationId !== undefined) {
		conditions.push(eq(indexingJobs.correlationId, filter.correlationId));
	}

	return conditions;
}
