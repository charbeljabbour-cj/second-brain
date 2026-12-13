/**
 * Gap Queue Router
 *
 * Owner-facing access to Source Profile completion gaps and audit trail.
 */

import {
	deferGapQueueItem,
	dismissGapQueueItem,
	getGapQueueAutomationSettings,
	listGapQueueEvents,
	listGapQueueItems,
	rebuildGapQueueFromSourceProfiles,
	reopenGapQueueItem,
	resolveGapQueueItem,
	syncGapQueueForSourceProfileId,
	updateGapQueueAutomationSetting,
} from "@my-second-brain/app";
import { z } from "zod";
import { inngest } from "../inngest.ts";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { protectedProcedure, router } from "../trpc/trpc.ts";

const gapQueueStatusValues = ["open", "deferred", "resolved", "dismissed"] as const;

const automationSafetyValues = ["auto_runnable", "manual_required", "blocked"] as const;

const sourceOriginValues = [
	"reader",
	"readwise",
	"upload",
	"url",
	"podcast",
	"video",
	"book_highlights",
	"chatgpt_to_readwise",
	"future_connector",
	"unknown",
] as const;

const listInput = z
	.object({
		limit: z.number().int().min(1).max(200).default(50),
		offset: z.number().int().min(0).default(0),
		status: z
			.union([z.enum(gapQueueStatusValues), z.array(z.enum(gapQueueStatusValues))])
			.optional(),
		automationSafety: z
			.union([z.enum(automationSafetyValues), z.array(z.enum(automationSafetyValues))])
			.optional(),
		sourceProfileId: z.string().uuid().optional(),
		documentId: z.string().min(1).optional(),
	})
	.prefault({});

const sourceProfileInput = z.object({
	sourceProfileId: z.string().uuid(),
});

const rebuildInput = z
	.object({
		limit: z.number().int().min(1).max(500).default(100),
		offset: z.number().int().min(0).default(0),
	})
	.prefault({});

const transitionInput = z.object({
	id: z.string().uuid(),
	reason: z.string().trim().min(1).max(1000),
});

const deferInput = transitionInput.extend({
	deferredUntil: z.date().nullable().optional(),
});

const eventsInput = z.object({
	id: z.string().uuid(),
});

const updateSettingInput = z.object({
	sourceOrigin: z.enum(sourceOriginValues),
	autoRunEnabled: z.boolean(),
	allowedGapTypes: z.array(z.string().trim().min(1).max(160)).max(50),
	manualOnlyGapTypes: z.array(z.string().trim().min(1).max(160)).max(50),
	maxAttempts: z.number().int().min(1).max(10),
});

const runEligibleInput = z
	.object({
		limit: z.number().int().min(1).max(200).default(25),
		sourceOrigin: z.enum(sourceOriginValues).optional(),
		gapType: z.string().trim().min(1).max(160).optional(),
	})
	.prefault({});

const runItemInput = z.object({
	id: z.string().uuid(),
});

function generateCorrelationId(): string {
	return `gap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export const gapQueueRouter = router({
	settings: protectedProcedure.query(async ({ ctx }) => {
		const result = await getGapQueueAutomationSettings({
			gapQueueRepo: ctx.deps.gapQueueRepo,
		});
		return unwrapOrThrow(result);
	}),

	updateSetting: protectedProcedure.input(updateSettingInput).mutation(async ({ ctx, input }) => {
		const result = await updateGapQueueAutomationSetting(input, {
			gapQueueRepo: ctx.deps.gapQueueRepo,
		});
		return unwrapOrThrow(result);
	}),

	list: protectedProcedure.input(listInput).query(async ({ ctx, input }) => {
		const filters = {
			...(input.status ? { status: input.status } : {}),
			...(input.automationSafety ? { automationSafety: input.automationSafety } : {}),
			...(input.sourceProfileId ? { sourceProfileId: input.sourceProfileId } : {}),
			...(input.documentId ? { documentId: input.documentId } : {}),
		};
		const result = await listGapQueueItems(
			{ gapQueueRepo: ctx.deps.gapQueueRepo },
			{ limit: input.limit, offset: input.offset },
			filters,
		);
		return unwrapOrThrow(result);
	}),

	createForSourceProfile: protectedProcedure
		.input(sourceProfileInput)
		.mutation(async ({ ctx, input }) => {
			const result = await syncGapQueueForSourceProfileId(input.sourceProfileId, {
				sourceProfileRepo: ctx.deps.sourceProfileRepo,
				gapQueueRepo: ctx.deps.gapQueueRepo,
			});
			return unwrapOrThrow(result);
		}),

	rebuild: protectedProcedure.input(rebuildInput).mutation(async ({ ctx, input }) => {
		const result = await rebuildGapQueueFromSourceProfiles(
			{
				sourceProfileRepo: ctx.deps.sourceProfileRepo,
				gapQueueRepo: ctx.deps.gapQueueRepo,
			},
			{ limit: input.limit, offset: input.offset },
		);
		return unwrapOrThrow(result);
	}),

	resolve: protectedProcedure.input(transitionInput).mutation(async ({ ctx, input }) => {
		const result = await resolveGapQueueItem(input.id, input.reason, {
			sourceProfileRepo: ctx.deps.sourceProfileRepo,
			gapQueueRepo: ctx.deps.gapQueueRepo,
		});
		return unwrapOrThrow(result);
	}),

	dismiss: protectedProcedure.input(transitionInput).mutation(async ({ ctx, input }) => {
		const result = await dismissGapQueueItem(input.id, input.reason, {
			sourceProfileRepo: ctx.deps.sourceProfileRepo,
			gapQueueRepo: ctx.deps.gapQueueRepo,
		});
		return unwrapOrThrow(result);
	}),

	defer: protectedProcedure.input(deferInput).mutation(async ({ ctx, input }) => {
		const result = await deferGapQueueItem(input.id, input.reason, input.deferredUntil ?? null, {
			sourceProfileRepo: ctx.deps.sourceProfileRepo,
			gapQueueRepo: ctx.deps.gapQueueRepo,
		});
		return unwrapOrThrow(result);
	}),

	reopen: protectedProcedure.input(transitionInput).mutation(async ({ ctx, input }) => {
		const result = await reopenGapQueueItem(input.id, input.reason, {
			sourceProfileRepo: ctx.deps.sourceProfileRepo,
			gapQueueRepo: ctx.deps.gapQueueRepo,
		});
		return unwrapOrThrow(result);
	}),

	events: protectedProcedure.input(eventsInput).query(async ({ ctx, input }) => {
		const result = await listGapQueueEvents(input.id, {
			gapQueueRepo: ctx.deps.gapQueueRepo,
		});
		return unwrapOrThrow(result);
	}),

	runEligible: protectedProcedure.input(runEligibleInput).mutation(async ({ input }) => {
		const correlationId = generateCorrelationId();
		await inngest.send({
			name: "pkm/gap_queue.run_requested",
			data: {
				limit: input.limit,
				...(input.sourceOrigin !== undefined && { sourceOrigin: input.sourceOrigin }),
				...(input.gapType !== undefined && { gapType: input.gapType }),
				triggeredBy: "api",
				metadata: {
					source: "api",
					correlationId,
					timestamp: new Date().toISOString(),
				},
			},
		});
		return { started: true, correlationId };
	}),

	runItem: protectedProcedure.input(runItemInput).mutation(async ({ input }) => {
		const correlationId = generateCorrelationId();
		await inngest.send({
			name: "pkm/gap_queue.run_requested",
			data: {
				itemId: input.id,
				triggeredBy: "api",
				metadata: {
					source: "api",
					correlationId,
					timestamp: new Date().toISOString(),
				},
			},
		});
		return { started: true, correlationId };
	}),
});

export type GapQueueRouter = typeof gapQueueRouter;
