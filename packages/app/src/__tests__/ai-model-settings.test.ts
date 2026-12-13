import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import type {
	AiModelSetting,
	IAiModelSettingsRepository,
	NewAiModelSetting,
} from "../ports/repositories.ts";
import {
	listAiModelTaskSettings,
	resetAiModelTaskSetting,
	resolveAiModelForTask,
	updateAiModelTaskSetting,
} from "../use-cases/ai-model-settings.ts";

describe("AI Model Settings", () => {
	test("lists all task defaults when no overrides exist", async () => {
		const repo = createRepo();

		const result = await listAiModelTaskSettings({ aiModelSettingsRepo: repo });

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.tasks.length).toBeGreaterThan(20);
		expect(result.value.tasks.some((task) => task.taskKey === "image_vision_analysis")).toBe(true);
		expect(
			result.value.tasks.some((task) => task.taskKey === "transcript_chunk_normalization"),
		).toBe(true);
		expect(result.value.tasks.every((task) => task.isDefault)).toBe(true);
	});

	test("updates and resolves a task-specific model override", async () => {
		const repo = createRepo();

		const updated = await updateAiModelTaskSetting(
			{ taskKey: "answer_generation", modelId: "anthropic/claude-sonnet-4.5" },
			{ aiModelSettingsRepo: repo },
		);
		const resolved = await resolveAiModelForTask("answer_generation", {
			aiModelSettingsRepo: repo,
		});

		expect(updated.ok).toBe(true);
		if (updated.ok) {
			expect(updated.value.selectedModelId).toBe("anthropic/claude-sonnet-4.5");
			expect(updated.value.isDefault).toBe(false);
		}
		expect(resolved).toBe("anthropic/claude-sonnet-4.5");
		expect(repo.upsert).toHaveBeenCalledWith({
			taskKey: "answer_generation",
			modelId: "anthropic/claude-sonnet-4.5",
		});
	});

	test("resets a task back to its default model", async () => {
		const repo = createRepo([makeSetting("query_planner", "openai/gpt-4.1-mini")]);

		const reset = await resetAiModelTaskSetting("query_planner", { aiModelSettingsRepo: repo });
		const resolved = await resolveAiModelForTask("query_planner", { aiModelSettingsRepo: repo });

		expect(reset.ok).toBe(true);
		if (reset.ok) {
			expect(reset.value.isDefault).toBe(true);
			expect(reset.value.selectedModelId).toBe("google/gemini-3-flash-preview");
		}
		expect(resolved).toBe("google/gemini-3-flash-preview");
		expect(repo.delete).toHaveBeenCalledWith("query_planner");
	});

	test("rejects unknown task keys and empty model IDs", async () => {
		const repo = createRepo();

		const unknown = await updateAiModelTaskSetting(
			{ taskKey: "not_registered", modelId: "openai/gpt-4.1" },
			{ aiModelSettingsRepo: repo },
		);
		const empty = await updateAiModelTaskSetting(
			{ taskKey: "answer_generation", modelId: "   " },
			{ aiModelSettingsRepo: repo },
		);

		expect(unknown.ok).toBe(false);
		if (!unknown.ok) expect(unknown.error.code).toBe("INVALID_DATA");
		expect(empty.ok).toBe(false);
		if (!empty.ok) expect(empty.error.message).toContain("Model ID is required");
	});
});

function createRepo(initial: readonly AiModelSetting[] = []): IAiModelSettingsRepository {
	const rows = new Map(initial.map((setting) => [setting.taskKey, setting]));

	return {
		findAll: mock(async () => ok([...rows.values()])),
		findByTaskKey: mock(async (taskKey: string) => ok(rows.get(taskKey) ?? null)),
		upsert: mock(async (data: NewAiModelSetting) => {
			const setting = makeSetting(data.taskKey, data.modelId);
			rows.set(data.taskKey, setting);
			return ok(setting);
		}),
		delete: mock(async (taskKey: string) => ok(rows.delete(taskKey))),
	};
}

function makeSetting(taskKey: string, modelId: string): AiModelSetting {
	const now = new Date("2026-06-28T00:00:00Z");
	return {
		id: `setting-${taskKey}`,
		taskKey,
		modelId,
		createdAt: now,
		updatedAt: now,
	};
}
