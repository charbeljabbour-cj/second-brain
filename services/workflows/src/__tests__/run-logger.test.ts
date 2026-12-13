/**
 * Run Logger Tests
 *
 * Tests for the run logging middleware that captures workflow execution.
 */

import { beforeEach, describe, expect, it } from "bun:test";
import type { IRunRepository, NewRun, Run, RunMetrics } from "@my-second-brain/app";
import { type Result, err, ok } from "@my-second-brain/shared";
import { type RunLogOptions, createRunLogger } from "../run-logger.ts";

// =============================================================================
// Mock Run Repository
// =============================================================================

function createMockRunRepository(): IRunRepository & {
	mockRuns: Map<string, Run>;
	lastCreated: NewRun | null;
} {
	const mockRuns = new Map<string, Run>();
	let runIdCounter = 0;
	let lastCreated: NewRun | null = null;

	return {
		mockRuns,
		get lastCreated() {
			return lastCreated;
		},

		async findById(id: string) {
			const run = mockRuns.get(id);
			return ok(run ?? null);
		},

		async findByDocumentId(documentId: string) {
			const runs = Array.from(mockRuns.values()).filter((r) => r.documentId === documentId);
			return ok(runs);
		},

		async findAll() {
			return ok({
				items: Array.from(mockRuns.values()),
				total: mockRuns.size,
				limit: 20,
				offset: 0,
				hasMore: false,
			});
		},

		async create(data: NewRun) {
			runIdCounter++;
			lastCreated = data;
			const run: Run = {
				id: `run-${runIdCounter}`,
				workflowName: data.workflowName,
				workflowVersion: data.workflowVersion ?? null,
				triggeredBy: data.triggeredBy ?? null,
				documentId: data.documentId ?? null,
				status: "pending",
				errorMessage: null,
				errorStack: null,
				durationMs: null,
				stepsCompleted: null,
				totalSteps: data.totalSteps ?? null,
				input: data.input ?? null,
				output: null,
				createdAt: new Date(),
				startedAt: null,
				completedAt: null,
			};
			mockRuns.set(run.id, run);
			return ok(run);
		},

		async update(id: string, data: Partial<NewRun>) {
			const run = mockRuns.get(id);
			if (!run) return ok(null);
			const updated = { ...run, ...data };
			mockRuns.set(id, updated);
			return ok(updated);
		},

		async start(id: string) {
			const run = mockRuns.get(id);
			if (!run) return ok(null);
			const updated: Run = { ...run, status: "running", startedAt: new Date() };
			mockRuns.set(id, updated);
			return ok(updated);
		},

		async complete(id: string, output?: Record<string, unknown>) {
			const run = mockRuns.get(id);
			if (!run) return ok(null);
			const completedAt = new Date();
			const durationMs = run.startedAt ? completedAt.getTime() - run.startedAt.getTime() : null;
			const updated: Run = {
				...run,
				status: "completed",
				completedAt,
				durationMs,
				output: output ?? null,
			};
			mockRuns.set(id, updated);
			return ok(updated);
		},

		async fail(id: string, errorMessage: string, errorStack?: string) {
			const run = mockRuns.get(id);
			if (!run) return ok(null);
			const completedAt = new Date();
			const durationMs = run.startedAt ? completedAt.getTime() - run.startedAt.getTime() : null;
			const updated: Run = {
				...run,
				status: "failed",
				completedAt,
				durationMs,
				errorMessage,
				errorStack: errorStack ?? null,
			};
			mockRuns.set(id, updated);
			return ok(updated);
		},

		async cancel(id: string) {
			const run = mockRuns.get(id);
			if (!run) return ok(null);
			const updated: Run = { ...run, status: "cancelled", completedAt: new Date() };
			mockRuns.set(id, updated);
			return ok(updated);
		},

		async updateProgress(id: string, stepsCompleted: number, totalSteps?: number) {
			const run = mockRuns.get(id);
			if (!run) return ok(null);
			const updated: Run = {
				...run,
				stepsCompleted,
				totalSteps: totalSteps ?? run.totalSteps,
			};
			mockRuns.set(id, updated);
			return ok(updated);
		},

		async delete(id: string) {
			const existed = mockRuns.has(id);
			mockRuns.delete(id);
			return ok(existed);
		},

		async getMetrics(
			_workflowName?: string,
			_startDate?: Date,
			_endDate?: Date,
		): Promise<Result<RunMetrics, never>> {
			const runs = Array.from(mockRuns.values());
			const byStatus: Record<string, number> = {
				pending: 0,
				running: 0,
				completed: 0,
				failed: 0,
				cancelled: 0,
			};
			for (const run of runs) {
				const status = run.status as keyof typeof byStatus;
				byStatus[status] = (byStatus[status] ?? 0) + 1;
			}
			const completedCount = byStatus["completed"] ?? 0;
			return ok({
				total: runs.length,
				byStatus: byStatus as Record<
					"pending" | "running" | "completed" | "failed" | "cancelled",
					number
				>,
				averageDurationMs: null,
				successRate: runs.length > 0 ? completedCount / runs.length : 0,
			});
		},
	};
}

// =============================================================================
// Tests
// =============================================================================

describe("createRunLogger", () => {
	let mockRepo: ReturnType<typeof createMockRunRepository>;
	let runLogger: ReturnType<typeof createRunLogger>;

	beforeEach(() => {
		mockRepo = createMockRunRepository();
		runLogger = createRunLogger(mockRepo);
	});

	describe("withRunLogging", () => {
		it("should create and complete a successful run", async () => {
			const options: RunLogOptions = {
				workflowName: "test-workflow",
				workflowVersion: "1.0.0",
				triggeredBy: "test",
			};

			const { result, runId, durationMs } = await runLogger.withRunLogging(options, async () => {
				return ok({ success: true });
			});

			expect(result.ok).toBe(true);
			expect(runId).toBe("run-1");
			expect(durationMs).toBeGreaterThanOrEqual(0);

			// Verify run was recorded
			const run = mockRepo.mockRuns.get("run-1");
			expect(run).toBeDefined();
			expect(run?.status).toBe("completed");
			expect(run?.workflowName).toBe("test-workflow");
			expect(run?.workflowVersion).toBe("1.0.0");
			expect(run?.triggeredBy).toBe("test");
			expect(run?.output).toEqual({ success: true });
		});

		it("should handle failed results", async () => {
			const options: RunLogOptions = {
				workflowName: "failing-workflow",
			};

			const { result, runId } = await runLogger.withRunLogging(options, async () => {
				return err({ message: "Something went wrong" });
			});

			expect(result.ok).toBe(false);
			expect(runId).toBe("run-1");

			// Verify run was marked as failed
			const run = mockRepo.mockRuns.get("run-1");
			expect(run?.status).toBe("failed");
			expect(run?.errorMessage).toBe("Something went wrong");
		});

		it("should handle thrown errors", async () => {
			const options: RunLogOptions = {
				workflowName: "throwing-workflow",
			};

			const { result, runId } = await runLogger.withRunLogging(options, async () => {
				throw new Error("Unexpected error");
			});

			expect(result.ok).toBe(false);
			expect(runId).toBe("run-1");

			// Verify run was marked as failed with error details
			const run = mockRepo.mockRuns.get("run-1");
			expect(run?.status).toBe("failed");
			expect(run?.errorMessage).toBe("Unexpected error");
			expect(run?.errorStack).toBeDefined();
		});

		it("should track progress updates", async () => {
			const options: RunLogOptions = {
				workflowName: "progress-workflow",
				totalSteps: 3,
			};

			const progressUpdates: number[] = [];

			await runLogger.withRunLogging(options, async (ctx) => {
				await ctx.updateProgress(1, 3);
				progressUpdates.push(1);

				await ctx.updateProgress(2, 3);
				progressUpdates.push(2);

				await ctx.updateProgress(3, 3);
				progressUpdates.push(3);

				return ok({ done: true });
			});

			expect(progressUpdates).toEqual([1, 2, 3]);

			// Verify final progress was recorded
			const run = mockRepo.mockRuns.get("run-1");
			expect(run?.stepsCompleted).toBe(3);
			expect(run?.totalSteps).toBe(3);
		});

		it("should store input data", async () => {
			const options: RunLogOptions = {
				workflowName: "input-workflow",
				input: { documentId: "doc-123", locations: ["new", "later"] },
			};

			await runLogger.withRunLogging(options, async () => ok({}));

			expect(mockRepo.lastCreated?.input).toEqual({
				documentId: "doc-123",
				locations: ["new", "later"],
			});
		});

		it("should include documentId when provided", async () => {
			const options: RunLogOptions = {
				workflowName: "doc-workflow",
				documentId: "doc-456",
			};

			await runLogger.withRunLogging(options, async () => ok({}));

			const run = mockRepo.mockRuns.get("run-1");
			expect(run?.documentId).toBe("doc-456");
		});

		it("should provide runId in context", async () => {
			let capturedRunId = "";

			await runLogger.withRunLogging({ workflowName: "context-test" }, async (ctx) => {
				capturedRunId = ctx.runId;
				return ok({});
			});

			expect(capturedRunId).toBe("run-1");
		});
	});

	describe("createRun", () => {
		it("should create a run and return the ID", async () => {
			const runId = await runLogger.createRun({
				workflowName: "manual-workflow",
				triggeredBy: "manual",
			});

			expect(runId).toBe("run-1");
			expect(mockRepo.mockRuns.has("run-1")).toBe(true);
		});
	});

	describe("lifecycle methods", () => {
		it("should start a run", async () => {
			const runId = await runLogger.createRun({ workflowName: "lifecycle-test" });
			expect(runId).not.toBeNull();

			await runLogger.startRun(runId!);

			const run = mockRepo.mockRuns.get(runId!);
			expect(run?.status).toBe("running");
			expect(run?.startedAt).toBeDefined();
		});

		it("should complete a run with output", async () => {
			const runId = await runLogger.createRun({ workflowName: "lifecycle-test" });
			await runLogger.startRun(runId!);
			await runLogger.completeRun(runId!, { result: "success" });

			const run = mockRepo.mockRuns.get(runId!);
			expect(run?.status).toBe("completed");
			expect(run?.output).toEqual({ result: "success" });
		});

		it("should fail a run with error info", async () => {
			const runId = await runLogger.createRun({ workflowName: "lifecycle-test" });
			await runLogger.startRun(runId!);
			await runLogger.failRun(runId!, "Test failure", "Stack trace here");

			const run = mockRepo.mockRuns.get(runId!);
			expect(run?.status).toBe("failed");
			expect(run?.errorMessage).toBe("Test failure");
			expect(run?.errorStack).toBe("Stack trace here");
		});

		it("should cancel a run", async () => {
			const runId = await runLogger.createRun({ workflowName: "lifecycle-test" });
			await runLogger.startRun(runId!);
			await runLogger.cancelRun(runId!);

			const run = mockRepo.mockRuns.get(runId!);
			expect(run?.status).toBe("cancelled");
		});

		it("should update progress", async () => {
			const runId = await runLogger.createRun({
				workflowName: "lifecycle-test",
				totalSteps: 5,
			});
			await runLogger.startRun(runId!);
			await runLogger.updateProgress(runId!, 3, 5);

			const run = mockRepo.mockRuns.get(runId!);
			expect(run?.stepsCompleted).toBe(3);
			expect(run?.totalSteps).toBe(5);
		});
	});

	describe("getMetrics", () => {
		it("should return workflow metrics", async () => {
			// Create some runs
			await runLogger.createRun({ workflowName: "metrics-test" });
			const runId1 = await runLogger.createRun({ workflowName: "metrics-test" });
			await runLogger.startRun(runId1!);
			await runLogger.completeRun(runId1!);

			const runId2 = await runLogger.createRun({ workflowName: "metrics-test" });
			await runLogger.startRun(runId2!);
			await runLogger.failRun(runId2!, "error");

			const metricsResult = await runLogger.getMetrics();

			expect(metricsResult.ok).toBe(true);
			if (metricsResult.ok) {
				expect(metricsResult.value.total).toBe(3);
				expect(metricsResult.value.byStatus.pending).toBe(1);
				expect(metricsResult.value.byStatus.completed).toBe(1);
				expect(metricsResult.value.byStatus.failed).toBe(1);
			}
		});
	});
});
