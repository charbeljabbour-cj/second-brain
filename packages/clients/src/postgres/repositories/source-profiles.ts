/**
 * Source Profile Repository
 *
 * Persists one synthesis policy record per Source document.
 */

import { type CorpusCoverageSummary, summarizeCorpusCoverageCounts } from "@my-second-brain/domain";
import { ok, tryCatchAsync } from "@my-second-brain/shared";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import {
	type NewSourceProfile,
	type SourceProfile,
	type SourceProfileCompleteness,
	type SourceProfileOrigin,
	type sourceProfileClaimPolicyEnum,
	type sourceProfileTrustEnum,
	sourceProfiles,
} from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

export type SourceProfileTrust = (typeof sourceProfileTrustEnum.enumValues)[number];
export type SourceProfileClaimPolicy = (typeof sourceProfileClaimPolicyEnum.enumValues)[number];

export interface SourceProfileFilters {
	readonly documentId?: string | readonly string[];
	readonly origin?: SourceProfileOrigin | readonly SourceProfileOrigin[];
	readonly completeness?: SourceProfileCompleteness | readonly SourceProfileCompleteness[];
	readonly privateSensitive?: boolean;
}

export interface ISourceProfileRepository {
	findById(id: string): RepositoryResult<SourceProfile | null>;
	findByDocumentId(documentId: string): RepositoryResult<SourceProfile | null>;
	findByDocumentIds(documentIds: readonly string[]): RepositoryResult<readonly SourceProfile[]>;
	findAll(
		pagination?: PaginationParams,
		filters?: SourceProfileFilters,
	): RepositoryResult<PaginatedResult<SourceProfile>>;
	create(data: NewSourceProfile): RepositoryResult<SourceProfile>;
	upsertForDocument(data: NewSourceProfile): RepositoryResult<SourceProfile>;
	update(
		documentId: string,
		data: Partial<Omit<NewSourceProfile, "documentId">>,
	): RepositoryResult<SourceProfile | null>;
	deleteByDocumentId(documentId: string): RepositoryResult<boolean>;
	countByCompleteness(): RepositoryResult<Record<SourceProfileCompleteness, number>>;
	getCoverageSummary(): RepositoryResult<CorpusCoverageSummary>;
}

const ALL_COMPLETENESS_VALUES: readonly SourceProfileCompleteness[] = [
	"complete",
	"partial",
	"transcript_only",
	"metadata_only",
	"missing_source",
	"unknown",
] as const;

export function createSourceProfileRepository(db: Database): ISourceProfileRepository {
	return {
		async findById(id: string): RepositoryResult<SourceProfile | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(sourceProfiles)
						.where(eq(sourceProfiles.id, id))
						.limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "sourceProfiles.findById"),
			);
		},

		async findByDocumentId(documentId: string): RepositoryResult<SourceProfile | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(sourceProfiles)
						.where(eq(sourceProfiles.documentId, documentId))
						.limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "sourceProfiles.findByDocumentId"),
			);
		},

		async findByDocumentIds(
			documentIds: readonly string[],
		): RepositoryResult<readonly SourceProfile[]> {
			if (documentIds.length === 0) return ok([]);

			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(sourceProfiles)
						.where(inArray(sourceProfiles.documentId, [...documentIds])),
				(e) => mapDatabaseError(e, "sourceProfiles.findByDocumentIds"),
			);
		},

		async findAll(
			pagination: PaginationParams = { limit: 20, offset: 0 },
			filters?: SourceProfileFilters,
		): RepositoryResult<PaginatedResult<SourceProfile>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db.select({ count: count() }).from(sourceProfiles).where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(sourceProfiles)
						.where(where)
						.orderBy(desc(sourceProfiles.updatedAt))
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
				(e) => mapDatabaseError(e, "sourceProfiles.findAll"),
			);
		},

		async create(data: NewSourceProfile): RepositoryResult<SourceProfile> {
			return tryCatchAsync(
				async () => {
					const rows = await db.insert(sourceProfiles).values(data).returning();
					const created = rows[0];
					if (!created) throw new Error("Insert returned no rows");
					return created;
				},
				(e) => mapDatabaseError(e, "sourceProfiles.create"),
			);
		},

		async upsertForDocument(data: NewSourceProfile): RepositoryResult<SourceProfile> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.insert(sourceProfiles)
						.values(data)
						.onConflictDoUpdate({
							target: sourceProfiles.documentId,
							set: {
								origin: data.origin,
								completeness: data.completeness,
								trust: data.trust,
								claimPolicy: data.claimPolicy,
								availableMaterial: data.availableMaterial,
								missingMaterial: data.missingMaterial,
								highIntentSignal: data.highIntentSignal,
								privateSensitive: data.privateSensitive,
								processingPolicy: data.processingPolicy,
								updatedAt: new Date(),
							},
						})
						.returning();
					const upserted = rows[0];
					if (!upserted) throw new Error("Upsert returned no rows");
					return upserted;
				},
				(e) => mapDatabaseError(e, "sourceProfiles.upsertForDocument"),
			);
		},

		async update(
			documentId: string,
			data: Partial<Omit<NewSourceProfile, "documentId">>,
		): RepositoryResult<SourceProfile | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.update(sourceProfiles)
						.set({ ...data, updatedAt: new Date() })
						.where(eq(sourceProfiles.documentId, documentId))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "sourceProfiles.update"),
			);
		},

		async deleteByDocumentId(documentId: string): RepositoryResult<boolean> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.delete(sourceProfiles)
						.where(eq(sourceProfiles.documentId, documentId))
						.returning();
					return rows.length > 0;
				},
				(e) => mapDatabaseError(e, "sourceProfiles.deleteByDocumentId"),
			);
		},

		async countByCompleteness(): RepositoryResult<Record<SourceProfileCompleteness, number>> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select({ completeness: sourceProfiles.completeness, count: count() })
						.from(sourceProfiles)
						.groupBy(sourceProfiles.completeness);
					const counts = Object.fromEntries(
						ALL_COMPLETENESS_VALUES.map((completeness) => [completeness, 0]),
					) as Record<SourceProfileCompleteness, number>;
					for (const row of rows) {
						counts[row.completeness] = row.count;
					}
					return counts;
				},
				(e) => mapDatabaseError(e, "sourceProfiles.countByCompleteness"),
			);
		},

		async getCoverageSummary(): RepositoryResult<CorpusCoverageSummary> {
			return tryCatchAsync(
				async () => {
					const [totalRows, completenessRows, originRows, trustRows, synthesisRows] =
						await Promise.all([
							db.select({ count: count() }).from(sourceProfiles),
							db
								.select({ value: sourceProfiles.completeness, count: count() })
								.from(sourceProfiles)
								.groupBy(sourceProfiles.completeness),
							db
								.select({ value: sourceProfiles.origin, count: count() })
								.from(sourceProfiles)
								.groupBy(sourceProfiles.origin),
							db
								.select({ value: sourceProfiles.trust, count: count() })
								.from(sourceProfiles)
								.groupBy(sourceProfiles.trust),
							db
								.select({ count: count() })
								.from(sourceProfiles)
								.where(sql`${sourceProfiles.processingPolicy}->>'canUseForSynthesis' = 'true'`),
						]);

					return summarizeCorpusCoverageCounts({
						totalSources: totalRows[0]?.count ?? 0,
						byCompleteness: rowsToCountRecord(completenessRows),
						byOrigin: rowsToCountRecord(originRows),
						byTrust: rowsToCountRecord(trustRows),
						synthesisAllowedSources: synthesisRows[0]?.count ?? 0,
					});
				},
				(e) => mapDatabaseError(e, "sourceProfiles.getCoverageSummary"),
			);
		},
	};
}

function rowsToCountRecord<TValue extends string>(
	rows: readonly { readonly value: TValue; readonly count: number }[],
): Partial<Record<TValue, number>> {
	const counts: Partial<Record<TValue, number>> = {};
	for (const row of rows) {
		counts[row.value] = row.count;
	}
	return counts;
}

function buildFilterConditions(filters?: SourceProfileFilters) {
	const conditions = [];

	if (filters?.documentId) {
		conditions.push(buildStringCondition(sourceProfiles.documentId, filters.documentId));
	}

	if (filters?.origin) {
		const origin = filters.origin;
		conditions.push(
			isReadonlyArray(origin)
				? inArray(sourceProfiles.origin, [...origin])
				: eq(sourceProfiles.origin, origin),
		);
	}

	if (filters?.completeness) {
		const completeness = filters.completeness;
		conditions.push(
			isReadonlyArray(completeness)
				? inArray(sourceProfiles.completeness, [...completeness])
				: eq(sourceProfiles.completeness, completeness),
		);
	}

	if (filters?.privateSensitive !== undefined) {
		conditions.push(eq(sourceProfiles.privateSensitive, filters.privateSensitive));
	}

	return conditions;
}

function buildStringCondition(
	column: typeof sourceProfiles.documentId,
	value: string | readonly string[],
) {
	return isReadonlyArray(value) ? inArray(column, [...value]) : eq(column, value);
}

function isReadonlyArray<T>(value: T | readonly T[]): value is readonly T[] {
	return Array.isArray(value);
}
