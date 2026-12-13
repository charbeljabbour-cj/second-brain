/**
 * Common repository types and interfaces.
 */

import type { Result } from "@my-second-brain/shared";
import type { DatabaseError } from "../errors.ts";

/**
 * Pagination parameters for list queries
 */
export interface PaginationParams {
	readonly limit: number;
	readonly offset: number;
}

/**
 * Paginated result with metadata
 */
export interface PaginatedResult<T> {
	readonly items: readonly T[];
	readonly total: number;
	readonly limit: number;
	readonly offset: number;
	readonly hasMore: boolean;
}

/**
 * Sort direction for ordered queries
 */
export type SortDirection = "asc" | "desc";

/**
 * Base repository result type - all repository methods return this
 */
export type RepositoryResult<T> = Promise<Result<T, DatabaseError>>;

/**
 * Generic repository interface for CRUD operations
 */
export interface Repository<T, TNew, TId> {
	findById(id: TId): RepositoryResult<T | null>;
	findAll(pagination?: PaginationParams): RepositoryResult<PaginatedResult<T>>;
	create(data: TNew): RepositoryResult<T>;
	update(id: TId, data: Partial<TNew>): RepositoryResult<T | null>;
	delete(id: TId): RepositoryResult<boolean>;
}
