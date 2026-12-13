/** Durable, atomic Cohere trial-call budget backed by the existing ai_usage table. */

import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import type {
	CohereRequestBudget,
	CohereRequestBudgetReservation,
} from "../../cohere/embedding-client.ts";
import type { Database } from "../connection.ts";
import { aiUsage } from "../schema.ts";

const OPERATION = "cohere_free_tier_request_reserved";

export function createCohereMonthlyRequestBudget(
	db: Database,
	monthlyLimit = 1000,
): CohereRequestBudget {
	return {
		async reserve(): Promise<CohereRequestBudgetReservation> {
			const now = new Date();
			const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
			const resetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
			return db.transaction(async (tx) => {
				await tx.execute(
					sql`select pg_advisory_xact_lock(hashtext('cohere-free-tier-monthly-budget'))`,
				);
				const rows = await tx
					.select({ value: count() })
					.from(aiUsage)
					.where(
						and(
							eq(aiUsage.provider, "cohere"),
							eq(aiUsage.operation, OPERATION),
							gte(aiUsage.createdAt, periodStart),
							lt(aiUsage.createdAt, resetAt),
						),
					);
				const used = rows[0]?.value ?? 0;
				if (used >= monthlyLimit) {
					return { allowed: false, used, limit: monthlyLimit, resetAt };
				}
				await tx.insert(aiUsage).values({
					provider: "cohere",
					modelId: "embed-v4.0",
					operation: OPERATION,
					inputTokens: 0,
					outputTokens: 0,
					totalTokens: 0,
				});
				return { allowed: true, used: used + 1, limit: monthlyLimit, resetAt };
			});
		},
	};
}
