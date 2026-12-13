import { tryCatchAsync } from "@my-second-brain/shared";
import { and, asc, count, desc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import {
	type NewResearchRadarObservation,
	type NewResearchRadarProfile,
	type NewResearchRadarRun,
	type NewResearchRadarSchedule,
	type ResearchRadarObservation,
	type ResearchRadarProfile,
	type ResearchRadarRun,
	type ResearchRadarSchedule,
	researchRadarItemObservations,
	researchRadarItems,
	researchRadarObservations,
	researchRadarProfiles,
	researchRadarRunObservations,
	researchRadarRuns,
	researchRadarSchedules,
} from "../schema.ts";
import type { RepositoryResult } from "./types.ts";

export function createResearchRadarAutomationRepository(db: Database) {
	return {
		async createResearchRadarProfile(
			data: NewResearchRadarProfile,
		): RepositoryResult<ResearchRadarProfile> {
			return tryCatchAsync(
				async () => requiredRow(await db.insert(researchRadarProfiles).values(data).returning()),
				(error) => mapDatabaseError(error, "researchRadarAutomation.createProfile"),
			);
		},

		async findResearchRadarProfileById(id: string): RepositoryResult<ResearchRadarProfile | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(researchRadarProfiles)
						.where(eq(researchRadarProfiles.id, id))
						.limit(1);
					return rows[0] ?? null;
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.findProfile"),
			);
		},

		async createResearchRadarSchedule(
			data: NewResearchRadarSchedule,
		): RepositoryResult<ResearchRadarSchedule> {
			return tryCatchAsync(
				async () => requiredRow(await db.insert(researchRadarSchedules).values(data).returning()),
				(error) => mapDatabaseError(error, "researchRadarAutomation.createSchedule"),
			);
		},

		async findResearchRadarSchedules(): RepositoryResult<readonly ResearchRadarSchedule[]> {
			return tryCatchAsync(
				async () =>
					db.select().from(researchRadarSchedules).orderBy(desc(researchRadarSchedules.updatedAt)),
				(error) => mapDatabaseError(error, "researchRadarAutomation.findSchedules"),
			);
		},

		async findDueResearchRadarSchedules(
			now: Date,
			limit: number,
		): RepositoryResult<readonly ResearchRadarSchedule[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(researchRadarSchedules)
						.where(
							and(
								eq(researchRadarSchedules.enabled, true),
								lte(researchRadarSchedules.nextRunAt, now),
							),
						)
						.orderBy(researchRadarSchedules.nextRunAt)
						.limit(limit),
				(error) => mapDatabaseError(error, "researchRadarAutomation.findDueSchedules"),
			);
		},

		async updateResearchRadarSchedule(
			id: string,
			data: Partial<NewResearchRadarSchedule> & { readonly lastRunAt?: Date | null },
		): RepositoryResult<ResearchRadarSchedule | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.update(researchRadarSchedules)
						.set({ ...data, updatedAt: new Date() })
						.where(eq(researchRadarSchedules.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.updateSchedule"),
			);
		},

		async createResearchRadarRun(data: NewResearchRadarRun): RepositoryResult<ResearchRadarRun> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.insert(researchRadarRuns)
						.values(data)
						.onConflictDoNothing({ target: researchRadarRuns.deduplicationKey })
						.returning();
					if (rows[0] !== undefined) return rows[0];
					const existing = await db
						.select()
						.from(researchRadarRuns)
						.where(eq(researchRadarRuns.deduplicationKey, data.deduplicationKey))
						.limit(1);
					return requiredRow(existing);
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.createRun"),
			);
		},

		async findResearchRadarRunById(id: string): RepositoryResult<ResearchRadarRun | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(researchRadarRuns)
						.where(eq(researchRadarRuns.id, id))
						.limit(1);
					return rows[0] ?? null;
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.findRun"),
			);
		},

		async claimResearchRadarRun(
			id: string,
			startedAt: Date,
			staleBefore: Date,
		): RepositoryResult<ResearchRadarRun | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.update(researchRadarRuns)
						.set({ status: "running", startedAt, errorMessage: null, updatedAt: new Date() })
						.where(
							and(
								eq(researchRadarRuns.id, id),
								or(
									inArray(researchRadarRuns.status, ["queued", "failed"]),
									and(
										eq(researchRadarRuns.status, "running"),
										or(
											isNull(researchRadarRuns.startedAt),
											lte(researchRadarRuns.startedAt, staleBefore),
										),
									),
								),
							),
						)
						.returning();
					return rows[0] ?? null;
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.claimRun"),
			);
		},

		async findRecoverableResearchRadarRuns(
			staleBefore: Date,
			limit: number,
		): RepositoryResult<readonly ResearchRadarRun[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(researchRadarRuns)
						.where(
							or(
								eq(researchRadarRuns.status, "queued"),
								and(
									eq(researchRadarRuns.status, "running"),
									or(
										isNull(researchRadarRuns.startedAt),
										lte(researchRadarRuns.startedAt, staleBefore),
									),
								),
							),
						)
						.orderBy(asc(researchRadarRuns.createdAt))
						.limit(limit),
				(error) => mapDatabaseError(error, "researchRadarAutomation.findRecoverableRuns"),
			);
		},

		async findResearchRadarRuns(
			limit: number,
			offset: number,
		): RepositoryResult<{
			readonly items: readonly ResearchRadarRun[];
			readonly total: number;
		}> {
			return tryCatchAsync(
				async () => {
					const totals = await db.select({ count: count() }).from(researchRadarRuns);
					const items = await db
						.select()
						.from(researchRadarRuns)
						.orderBy(desc(researchRadarRuns.createdAt))
						.limit(limit)
						.offset(offset);
					return { items, total: totals[0]?.count ?? 0 };
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.findRuns"),
			);
		},

		async updateResearchRadarRun(
			id: string,
			data: Partial<NewResearchRadarRun> & {
				readonly status?: ResearchRadarRun["status"];
				readonly modelId?: string | null;
				readonly startedAt?: Date | null;
				readonly finishedAt?: Date | null;
				readonly candidateCount?: number;
				readonly createdItemCount?: number;
				readonly duplicateCount?: number;
				readonly observationCount?: number;
				readonly errorMessage?: string | null;
			},
		): RepositoryResult<ResearchRadarRun | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.update(researchRadarRuns)
						.set({ ...data, updatedAt: new Date() })
						.where(eq(researchRadarRuns.id, id))
						.returning();
					return rows[0] ?? null;
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.updateRun"),
			);
		},

		async findResearchRadarItemIdByDeduplicationKey(key: string): RepositoryResult<string | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select({ id: researchRadarItems.id })
						.from(researchRadarItems)
						.where(eq(researchRadarItems.deduplicationKey, key))
						.limit(1);
					return rows[0]?.id ?? null;
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.findItemByDeduplicationKey"),
			);
		},

		async upsertResearchRadarObservation(
			data: NewResearchRadarObservation,
		): RepositoryResult<ResearchRadarObservation> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.insert(researchRadarObservations)
						.values(data)
						.onConflictDoUpdate({
							target: [researchRadarObservations.platform, researchRadarObservations.externalId],
							set: {
								url: data.url,
								title: data.title,
								excerpt: data.excerpt,
								author: data.author ?? null,
								publishedAt: data.publishedAt ?? null,
								metrics: data.metrics ?? {},
								updatedAt: new Date(),
							},
						})
						.returning();
					return requiredRow(rows);
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.upsertObservation"),
			);
		},

		async findResearchRadarObservationsByItemId(
			itemId: string,
		): RepositoryResult<readonly ResearchRadarObservation[]> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select({ observation: researchRadarObservations })
						.from(researchRadarItemObservations)
						.innerJoin(
							researchRadarObservations,
							eq(researchRadarItemObservations.observationId, researchRadarObservations.id),
						)
						.where(eq(researchRadarItemObservations.itemId, itemId))
						.orderBy(
							desc(researchRadarObservations.publishedAt),
							desc(researchRadarObservations.createdAt),
						);
					return rows.map((row) => row.observation);
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.findItemObservations"),
			);
		},

		async findResearchRadarObservationsByItemIds(
			itemIds: readonly string[],
		): RepositoryResult<Readonly<Record<string, readonly ResearchRadarObservation[]>>> {
			return tryCatchAsync(
				async () => {
					if (itemIds.length === 0) return {};
					const rows = await db
						.select({
							itemId: researchRadarItemObservations.itemId,
							observation: researchRadarObservations,
						})
						.from(researchRadarItemObservations)
						.innerJoin(
							researchRadarObservations,
							eq(researchRadarItemObservations.observationId, researchRadarObservations.id),
						)
						.where(inArray(researchRadarItemObservations.itemId, [...itemIds]))
						.orderBy(
							desc(researchRadarObservations.publishedAt),
							desc(researchRadarObservations.createdAt),
						);
					const grouped: Record<string, ResearchRadarObservation[]> = {};
					for (const row of rows) {
						const existing = grouped[row.itemId];
						if (existing === undefined) {
							grouped[row.itemId] = [row.observation];
						} else {
							existing.push(row.observation);
						}
					}
					return grouped;
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.findItemObservationsBulk"),
			);
		},

		async linkResearchRadarRunObservation(
			runId: string,
			observationId: string,
		): RepositoryResult<boolean> {
			return tryCatchAsync(
				async () => {
					await db
						.insert(researchRadarRunObservations)
						.values({ runId, observationId })
						.onConflictDoNothing();
					return true;
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.linkRunObservation"),
			);
		},

		async linkResearchRadarItemObservation(
			itemId: string,
			observationId: string,
		): RepositoryResult<boolean> {
			return tryCatchAsync(
				async () => {
					await db
						.insert(researchRadarItemObservations)
						.values({ itemId, observationId })
						.onConflictDoNothing();
					return true;
				},
				(error) => mapDatabaseError(error, "researchRadarAutomation.linkItemObservation"),
			);
		},
	};
}

function requiredRow<T>(rows: readonly T[]): T {
	const row = rows[0];
	if (row === undefined) throw new Error("Database write returned no rows.");
	return row;
}
