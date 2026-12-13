/**
 * AI Model Settings Repository
 *
 * Persists task-specific OpenRouter model choices.
 */

import { tryCatchAsync } from "@my-second-brain/shared";
import { asc, eq } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import { type AiModelSetting, type NewAiModelSetting, aiModelSettings } from "../schema.ts";
import type { RepositoryResult } from "./types.ts";

export interface IAiModelSettingsRepository {
	findAll(): RepositoryResult<readonly AiModelSetting[]>;
	findByTaskKey(taskKey: string): RepositoryResult<AiModelSetting | null>;
	upsert(data: NewAiModelSetting): RepositoryResult<AiModelSetting>;
	delete(taskKey: string): RepositoryResult<boolean>;
}

export function createAiModelSettingsRepository(db: Database): IAiModelSettingsRepository {
	return {
		async findAll(): RepositoryResult<readonly AiModelSetting[]> {
			return tryCatchAsync(
				async () => db.select().from(aiModelSettings).orderBy(asc(aiModelSettings.taskKey)),
				(e) => mapDatabaseError(e, "aiModelSettings.findAll"),
			);
		},

		async findByTaskKey(taskKey: string): RepositoryResult<AiModelSetting | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select()
						.from(aiModelSettings)
						.where(eq(aiModelSettings.taskKey, taskKey))
						.limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "aiModelSettings.findByTaskKey"),
			);
		},

		async upsert(data: NewAiModelSetting): RepositoryResult<AiModelSetting> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.insert(aiModelSettings)
						.values(data)
						.onConflictDoUpdate({
							target: [aiModelSettings.taskKey],
							set: {
								modelId: data.modelId,
								updatedAt: new Date(),
							},
						})
						.returning();
					const setting = rows[0];
					if (setting === undefined) throw new Error("Upsert returned no rows");
					return setting;
				},
				(e) => mapDatabaseError(e, "aiModelSettings.upsert"),
			);
		},

		async delete(taskKey: string): RepositoryResult<boolean> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.delete(aiModelSettings)
						.where(eq(aiModelSettings.taskKey, taskKey))
						.returning({ id: aiModelSettings.id });
					return rows.length > 0;
				},
				(e) => mapDatabaseError(e, "aiModelSettings.delete"),
			);
		},
	};
}
