/**
 * Events Router
 *
 * Exposes domain events for the frontend activity feed and charts.
 */

import { z } from "zod";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { protectedProcedure, router } from "../trpc/trpc.ts";

// =============================================================================
// Input Schemas
// =============================================================================

const eventTypeValues = [
	"document_ingested",
	"proposals_generated",
	"candidate_approved",
	"candidate_rejected",
	"highlights_published",
	"index_upserted",
	"graph_canonicalization_needed",
	"graph_canonicalization_resolved",
	"question_asked",
	"answer_generated",
] as const;

const recentActivityInput = z
	.object({
		limit: z.number().int().min(1).max(100).default(20),
		offset: z.number().int().min(0).default(0),
		types: z.array(z.enum(eventTypeValues)).optional(),
		startDate: z.date().optional(),
		endDate: z.date().optional(),
	})
	.prefault({});

const dailyCountsInput = z.object({
	days: z.number().int().min(1).max(365).default(7),
	types: z.array(z.enum(eventTypeValues)).optional(),
});

// =============================================================================
// Router
// =============================================================================

export const eventsRouter = router({
	/**
	 * Get recent activity feed — paginated, filterable events.
	 *
	 * Returns events with human-readable titles derived from type + payload.
	 */
	recent: protectedProcedure.input(recentActivityInput).query(async ({ ctx, input }) => {
		const { eventRepo } = ctx.deps;
		const filters = {
			...(input.types ? { type: input.types } : {}),
			...(input.startDate ? { startDate: input.startDate } : {}),
			...(input.endDate ? { endDate: input.endDate } : {}),
		};

		const result = unwrapOrThrow(
			await eventRepo.findAll({ limit: input.limit, offset: input.offset }, filters),
		);

		return {
			items: result.items.map((event) => {
				const payload = event.payload as Record<string, unknown>;
				return {
					id: event.id,
					type: event.type,
					title: getEventTitle(event.type),
					description: getEventDescription(event.type, payload),
					documentId: typeof payload["documentId"] === "string" ? payload["documentId"] : null,
					payload,
					createdAt: event.createdAt,
				};
			}),
			total: result.total,
			hasMore: result.hasMore,
		};
	}),

	/**
	 * Get event counts grouped by day, for charting.
	 *
	 * Returns an array of { date, count } for the last N days.
	 */
	dailyCounts: protectedProcedure.input(dailyCountsInput).query(async ({ ctx, input }) => {
		const { eventRepo } = ctx.deps;
		const now = new Date();
		const startDate = new Date(now);
		startDate.setDate(startDate.getDate() - input.days);
		startDate.setHours(0, 0, 0, 0);
		const filters = {
			...(input.types ? { type: input.types } : {}),
			startDate,
			endDate: now,
		};

		const result = unwrapOrThrow(
			await eventRepo.findAll({ limit: input.days * 200, offset: 0 }, filters),
		);

		// Seed every day in the range with 0
		const counts = new Map<string, number>();
		for (let d = 0; d < input.days; d++) {
			const date = new Date(startDate);
			date.setDate(date.getDate() + d);
			counts.set(date.toISOString().slice(0, 10), 0);
		}

		for (const event of result.items) {
			const dateKey = event.createdAt.toISOString().slice(0, 10);
			counts.set(dateKey, (counts.get(dateKey) ?? 0) + 1);
		}

		return [...counts.entries()].map(([date, count]) => ({
			date,
			count,
		}));
	}),

	/**
	 * Get event counts grouped by type, for summary stats.
	 */
	countByType: protectedProcedure
		.input(
			z
				.object({
					startDate: z.date().optional(),
					endDate: z.date().optional(),
				})
				.prefault({}),
		)
		.query(async ({ ctx, input }) => {
			const { eventRepo } = ctx.deps;

			return unwrapOrThrow(await eventRepo.countByType(input.startDate, input.endDate));
		}),
});

export type EventsRouter = typeof eventsRouter;

// =============================================================================
// Helpers
// =============================================================================

function getEventTitle(type: string): string {
	const titles: Record<string, string> = {
		document_ingested: "Document Ingested",
		proposals_generated: "Proposals Generated",
		candidate_approved: "Candidate Approved",
		candidate_rejected: "Candidate Rejected",
		highlights_published: "Highlights Published",
		index_upserted: "Document Indexed",
		graph_canonicalization_needed: "Canonicalization Needed",
		graph_canonicalization_resolved: "Canonicalization Resolved",
		question_asked: "Question Asked",
		answer_generated: "Answer Generated",
	};
	return titles[type] ?? type;
}

function getEventDescription(type: string, payload: Record<string, unknown>): string {
	switch (type) {
		case "document_ingested": {
			const title = payload["title"] ?? payload["documentId"] ?? "unknown";
			return `Ingested "${title}"`;
		}
		case "proposals_generated": {
			const count = payload["candidateCount"] ?? "?";
			const title = payload["title"] ?? payload["documentId"] ?? "document";
			return `Generated ${count} candidates for "${title}"`;
		}
		case "candidate_approved": {
			const idx = payload["candidateIndex"] ?? "?";
			return `Approved candidate #${idx}`;
		}
		case "candidate_rejected": {
			const idx = payload["candidateIndex"] ?? "?";
			const reason = payload["reason"] ?? "";
			return `Rejected candidate #${idx}${reason ? `: ${reason}` : ""}`;
		}
		case "highlights_published": {
			const count = Array.isArray(payload["highlightIds"])
				? payload["highlightIds"].length
				: (payload["count"] ?? "?");
			return `Published ${count} highlights`;
		}
		case "index_upserted": {
			const scope = payload["scope"] ?? "both";
			const chunks = payload["chunkCount"] ?? 0;
			return `Indexed (${scope}): ${chunks} chunks`;
		}
		case "question_asked": {
			const q = payload["questionText"] ?? payload["question"] ?? "";
			const truncated = typeof q === "string" && q.length > 60 ? `${q.slice(0, 60)}\u2026` : q;
			return `"${truncated}"`;
		}
		case "answer_generated": {
			const citations = payload["citationCount"] ?? 0;
			return `Answer generated with ${citations} citations`;
		}
		default:
			return JSON.stringify(payload).slice(0, 80);
	}
}
