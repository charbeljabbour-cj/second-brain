/**
 * AI Models Router
 *
 * Lists configurable LLM task locations and stores per-task OpenRouter model choices.
 */

import {
	type AiModelCatalogModel,
	type AiModelSettingsView,
	listAiModelTaskSettings,
	listOpenRouterModels,
	resetAiModelTaskSetting,
	updateAiModelTaskSetting,
} from "@my-second-brain/app";
import { isErr } from "@my-second-brain/shared";
import { z } from "zod";
import { toTRPCError } from "../trpc/error-handler.ts";
import { protectedProcedure, router } from "../trpc/trpc.ts";

const taskKeyInput = z.object({
	taskKey: z.string().min(1).max(120),
});

const updateTaskInput = taskKeyInput.extend({
	modelId: z.string().min(1).max(255),
});

export type AiModelsTasksOutput = AiModelSettingsView;
export type AiModelsModelsOutput = readonly AiModelCatalogModel[];

export const aiModelsRouter = router({
	tasks: protectedProcedure.query(async ({ ctx }) => {
		const result = await listAiModelTaskSettings({
			aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
		});
		if (isErr(result)) throw toTRPCError(result.error);
		return result.value;
	}),

	models: protectedProcedure.query(async ({ ctx }) => {
		const result = await listOpenRouterModels({
			aiModelCatalogClient: ctx.deps.aiModelCatalogClient,
		});
		if (isErr(result)) throw toTRPCError(result.error);
		return result.value;
	}),

	updateTask: protectedProcedure.input(updateTaskInput).mutation(async ({ input, ctx }) => {
		const result = await updateAiModelTaskSetting(input, {
			aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
		});
		if (isErr(result)) throw toTRPCError(result.error);
		return result.value;
	}),

	resetTask: protectedProcedure.input(taskKeyInput).mutation(async ({ input, ctx }) => {
		const result = await resetAiModelTaskSetting(input.taskKey, {
			aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
		});
		if (isErr(result)) throw toTRPCError(result.error);
		return result.value;
	}),
});
