/**
 * Document Repository
 *
 * Handles CRUD operations for documents from Readwise Reader.
 */

import { ok, tryCatchAsync } from "@my-second-brain/shared";
import { type SQL, and, count, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import {
	type ModalityMetadata,
	type SourceProfileCompleteness,
	type SourceProfileOrigin,
	type documentCategoryEnum,
	type documentLocationEnum,
	type documentProcessingStatusEnum,
	type documentStatusEnum,
	documents,
	type modalityEnum,
	sourceProfiles,
} from "../schema.ts";
import type { Document, NewDocument } from "../schema.ts";
import type {
	PaginatedResult,
	PaginationParams,
	RepositoryResult,
	SortDirection,
} from "./types.ts";

/**
 * Document status values
 */
export type DocumentStatus = (typeof documentStatusEnum.enumValues)[number];
export type DocumentProcessingStatus = (typeof documentProcessingStatusEnum.enumValues)[number];

/**
 * Document category values
 */
export type DocumentCategory = (typeof documentCategoryEnum.enumValues)[number];

/**
 * Document location values
 */
export type DocumentLocation = (typeof documentLocationEnum.enumValues)[number];

/**
 * Document modality values
 */
export type DocumentModality = (typeof modalityEnum.enumValues)[number];

const ALL_DOCUMENT_STATUSES: readonly DocumentStatus[] = [
	"queued",
	"proposing",
	"awaiting_approval",
	"committed",
	"skipped",
	"error",
] as const;

const ALL_DOCUMENT_PROCESSING_STATUSES: readonly DocumentProcessingStatus[] = [
	"queued",
	"processing",
	"completed",
	"failed",
] as const;

/**
 * Filter parameters for document queries
 */
export interface DocumentFilters {
	readonly status?: DocumentStatus | readonly DocumentStatus[];
	readonly processingStatus?: DocumentProcessingStatus | readonly DocumentProcessingStatus[];
	readonly processingUpdatedBefore?: Date;
	readonly processingAttemptsLessThan?: number;
	readonly automaticRepair?: boolean;
	readonly search?: string;
	readonly category?: DocumentCategory | readonly DocumentCategory[];
	readonly location?: DocumentLocation | readonly DocumentLocation[];
	readonly modality?: DocumentModality | readonly DocumentModality[];
	readonly sourceCompleteness?: SourceProfileCompleteness | readonly SourceProfileCompleteness[];
	readonly sourceOrigin?: SourceProfileOrigin | readonly SourceProfileOrigin[];
}

/**
 * Sort options for document queries
 */
export interface DocumentSortOptions {
	readonly field: "createdAt" | "updatedAt" | "savedAt" | "publishedAt" | "title";
	readonly direction: SortDirection;
}

/**
 * Document Repository Interface
 */
export interface IDocumentRepository {
	findById(id: string): RepositoryResult<Document | null>;
	findAll(
		pagination?: PaginationParams,
		filters?: DocumentFilters,
		sort?: DocumentSortOptions,
	): RepositoryResult<PaginatedResult<Document>>;
	findByStatus(
		status: DocumentStatus,
		pagination?: PaginationParams,
	): RepositoryResult<PaginatedResult<Document>>;
	findQueued(limit?: number): RepositoryResult<readonly Document[]>;
	create(data: NewDocument): RepositoryResult<Document>;
	createMany(data: readonly NewDocument[]): RepositoryResult<readonly Document[]>;
	update(id: string, data: Partial<NewDocument>): RepositoryResult<Document | null>;
	updateStatus(
		id: string,
		status: DocumentStatus,
		error?: string,
	): RepositoryResult<Document | null>;
	updateProcessingStatus(
		id: string,
		status: DocumentProcessingStatus,
		error?: string,
	): RepositoryResult<Document | null>;
	updateModalityMetadata(
		id: string,
		modality: DocumentModality,
		modalityMetadata: Record<string, unknown>,
		content?: string,
	): RepositoryResult<Document | null>;
	delete(id: string): RepositoryResult<boolean>;
	countByStatus(): RepositoryResult<Record<DocumentStatus, number>>;
	countByProcessingStatus(): RepositoryResult<Record<DocumentProcessingStatus, number>>;
}

/**
 * Creates a document repository instance
 */
export function createDocumentRepository(db: Database): IDocumentRepository {
	return {
		async findById(id: string): RepositoryResult<Document | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "findById"),
			);
			return result;
		},

		async findAll(
			pagination: PaginationParams = { limit: 20, offset: 0 },
			filters?: DocumentFilters,
			sort: DocumentSortOptions = { field: "createdAt", direction: "desc" },
		): RepositoryResult<PaginatedResult<Document>> {
			const result = await tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(db, filters);

					// Get total count
					const countResult = await db
						.select({ count: count() })
						.from(documents)
						.where(conditions.length > 0 ? and(...conditions) : undefined);
					const total = countResult[0]?.count ?? 0;

					// Get items with sorting
					const sortColumn = getSortColumn(sort.field);
					const orderFn = sort.direction === "asc" ? sql`${sortColumn} ASC` : desc(sortColumn);

					const items = await db
						.select()
						.from(documents)
						.where(conditions.length > 0 ? and(...conditions) : undefined)
						.orderBy(
							...(filters?.automaticRepair
								? [documents.processingUpdatedAt, documents.id]
								: [orderFn, documents.id]),
						)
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

		async findByStatus(
			status: DocumentStatus,
			pagination: PaginationParams = { limit: 20, offset: 0 },
		): RepositoryResult<PaginatedResult<Document>> {
			return this.findAll(pagination, { status });
		},

		async findQueued(limit = 10): RepositoryResult<readonly Document[]> {
			const result = await tryCatchAsync(
				async () => {
					const items = await db
						.select()
						.from(documents)
						.where(eq(documents.status, "queued"))
						.orderBy(documents.createdAt)
						.limit(limit);
					return items;
				},
				(e) => mapDatabaseError(e, "findQueued"),
			);
			return result;
		},

		async create(data: NewDocument): RepositoryResult<Document> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.insert(documents).values(data).returning();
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

		async createMany(data: readonly NewDocument[]): RepositoryResult<readonly Document[]> {
			if (data.length === 0) {
				return ok([]);
			}

			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.insert(documents)
						.values([...data])
						.returning();
					return rows;
				},
				(e) => mapDatabaseError(e, "createMany"),
			);
			return result;
		},

		async update(id: string, data: Partial<NewDocument>): RepositoryResult<Document | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.update(documents)
						.set({ ...data, updatedAt: new Date() })
						.where(eq(documents.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "update"),
			);
			return result;
		},

		async updateStatus(
			id: string,
			status: DocumentStatus,
			error?: string,
		): RepositoryResult<Document | null> {
			const result = await tryCatchAsync(
				async () => {
					const updateData: Partial<Document> = {
						status,
						lastError: status === "error" ? (error ?? null) : null,
						updatedAt: new Date(),
					};

					if (status === "committed") {
						updateData.processedAt = new Date();
					}

					const rows = await db
						.update(documents)
						.set(updateData)
						.where(eq(documents.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "updateStatus"),
			);
			return result;
		},

		async updateProcessingStatus(
			id: string,
			status: DocumentProcessingStatus,
			error?: string,
		): RepositoryResult<Document | null> {
			const result = await tryCatchAsync(
				async () => {
					const now = new Date();
					const updateData: Partial<Document> = {
						processingStatus: status,
						processingError: status === "failed" ? (error ?? "Processing failed") : null,
						processingUpdatedAt: now,
						updatedAt: now,
					};

					if (status === "queued") {
						updateData.processingStartedAt = null;
						updateData.processingCompletedAt = null;
						updateData.processingAttempts = 0;
					} else if (status === "processing") {
						updateData.processingStartedAt = now;
						updateData.processingCompletedAt = null;
					} else if (status === "completed") {
						updateData.processingCompletedAt = now;
					}

					const rows = await db
						.update(documents)
						.set({
							...updateData,
							...(status === "processing" && {
								processingAttempts: sql`${documents.processingAttempts} + 1`,
							}),
						})
						.where(eq(documents.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "updateProcessingStatus"),
			);
			return result;
		},

		async updateModalityMetadata(
			id: string,
			modality: DocumentModality,
			modalityMetadata: Record<string, unknown>,
			content?: string,
		): RepositoryResult<Document | null> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.update(documents)
						.set({
							modality,
							modalityMetadata: modalityMetadata as ModalityMetadata,
							updatedAt: new Date(),
							...(content !== undefined && { content }),
						})
						.where(eq(documents.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "updateModalityMetadata"),
			);
			return result;
		},

		async delete(id: string): RepositoryResult<boolean> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db.delete(documents).where(eq(documents.id, id)).returning();
					return rows.length > 0;
				},
				(e) => mapDatabaseError(e, "delete"),
			);
			return result;
		},

		async countByStatus(): RepositoryResult<Record<DocumentStatus, number>> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select({
							status: documents.status,
							count: count(),
						})
						.from(documents)
						.groupBy(documents.status);

					// Initialize with zeros
					const counts = Object.fromEntries(
						ALL_DOCUMENT_STATUSES.map((status) => [status, 0]),
					) as Record<DocumentStatus, number>;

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

		async countByProcessingStatus(): RepositoryResult<Record<DocumentProcessingStatus, number>> {
			const result = await tryCatchAsync(
				async () => {
					const rows = await db
						.select({ status: documents.processingStatus, count: count() })
						.from(documents)
						.groupBy(documents.processingStatus);
					const counts = Object.fromEntries(
						ALL_DOCUMENT_PROCESSING_STATUSES.map((status) => [status, 0]),
					) as Record<DocumentProcessingStatus, number>;
					for (const row of rows) counts[row.status] = row.count;
					return counts;
				},
				(e) => mapDatabaseError(e, "countByProcessingStatus"),
			);
			return result;
		},
	};
}

/**
 * Build filter conditions from DocumentFilters
 */
function buildFilterConditions(db: Database, filters?: DocumentFilters) {
	return [
		...buildDocumentFilterConditions(filters),
		...buildSourceProfileDocumentIdConditions(db, filters),
	];
}

function buildDocumentFilterConditions(filters?: DocumentFilters) {
	const conditions: SQL[] = [];
	addStatusCondition(conditions, filters?.status);
	addProcessingStatusCondition(conditions, filters?.processingStatus);
	if (filters?.processingUpdatedBefore !== undefined) {
		conditions.push(lt(documents.processingUpdatedAt, filters.processingUpdatedBefore));
	}
	if (filters?.processingAttemptsLessThan !== undefined) {
		conditions.push(lt(documents.processingAttempts, filters.processingAttemptsLessThan));
	}
	// Filter terminal failures before LIMIT so they cannot permanently occupy the queue.
	if (filters?.automaticRepair) {
		conditions.push(
			sql`not starts_with(coalesce(${documents.processingError}, ''), 'REDUCTO_AUTH_ERROR:')`,
			sql`not (coalesce(${documents.modalityMetadata}, '{}'::jsonb) @> '{"bookSource":{"status":"failed","retryable":false}}'::jsonb)`,
		);
	}
	if (filters?.search)
		conditions.push(
			sql`strpos(lower(concat_ws(' ',${documents.title},${documents.author},${documents.summary})),lower(${filters.search}))>0`,
		);
	addCategoryCondition(conditions, filters?.category);
	addLocationCondition(conditions, filters?.location);
	addModalityCondition(conditions, filters?.modality);

	return conditions;
}

function addProcessingStatusCondition(
	conditions: SQL[],
	value: DocumentProcessingStatus | readonly DocumentProcessingStatus[] | undefined,
): void {
	if (value === undefined) return;
	conditions.push(
		isReadonlyArray(value)
			? inArray(documents.processingStatus, [...value])
			: eq(documents.processingStatus, value),
	);
}

function buildSourceProfileDocumentIdConditions(db: Database, filters?: DocumentFilters) {
	const conditions: SQL[] = [];
	const sourceProfileConditions = buildSourceProfileFilterConditions(filters);

	if (sourceProfileConditions.length > 0) {
		const matchingSourceProfiles = db
			.select({ documentId: sourceProfiles.documentId })
			.from(sourceProfiles)
			.where(and(...sourceProfileConditions));
		conditions.push(inArray(documents.id, matchingSourceProfiles));
	}

	return conditions;
}

function addStatusCondition(
	conditions: SQL[],
	value: DocumentStatus | readonly DocumentStatus[] | undefined,
): void {
	if (value === undefined) return;
	conditions.push(
		isReadonlyArray(value) ? inArray(documents.status, [...value]) : eq(documents.status, value),
	);
}

function addCategoryCondition(
	conditions: SQL[],
	value: DocumentCategory | readonly DocumentCategory[] | undefined,
): void {
	if (value === undefined) return;
	conditions.push(
		isReadonlyArray(value)
			? inArray(documents.category, [...value])
			: eq(documents.category, value),
	);
}

function addLocationCondition(
	conditions: SQL[],
	value: DocumentLocation | readonly DocumentLocation[] | undefined,
): void {
	if (value === undefined) return;
	conditions.push(
		isReadonlyArray(value)
			? inArray(documents.location, [...value])
			: eq(documents.location, value),
	);
}

function addModalityCondition(
	conditions: SQL[],
	value: DocumentModality | readonly DocumentModality[] | undefined,
): void {
	if (value === undefined) return;
	conditions.push(
		isReadonlyArray(value)
			? inArray(documents.modality, [...value])
			: eq(documents.modality, value),
	);
}

function buildSourceProfileFilterConditions(filters?: DocumentFilters) {
	const conditions: SQL[] = [];

	if (filters?.sourceCompleteness) {
		const completeness = filters.sourceCompleteness;
		conditions.push(
			isReadonlyArray(completeness)
				? inArray(sourceProfiles.completeness, [...completeness])
				: eq(sourceProfiles.completeness, completeness),
		);
	}

	if (filters?.sourceOrigin) {
		const origin = filters.sourceOrigin;
		conditions.push(
			isReadonlyArray(origin)
				? inArray(sourceProfiles.origin, [...origin])
				: eq(sourceProfiles.origin, origin),
		);
	}

	return conditions;
}

function isReadonlyArray<TValue>(value: TValue | readonly TValue[]): value is readonly TValue[] {
	return Array.isArray(value);
}

/**
 * Get the column reference for sorting
 */
function getSortColumn(field: DocumentSortOptions["field"]) {
	switch (field) {
		case "createdAt":
			return documents.createdAt;
		case "updatedAt":
			return documents.updatedAt;
		case "savedAt":
			return documents.savedAt;
		case "publishedAt":
			return documents.publishedAt;
		case "title":
			return documents.title;
		default:
			return documents.createdAt;
	}
}
