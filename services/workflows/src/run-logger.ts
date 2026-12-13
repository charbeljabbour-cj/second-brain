/**
 * Run Logger Middleware
 *
 * Captures workflow execution start/end times, errors, and metrics.
 * Wraps use cases to automatically log runs to the database.
 */

import type { IRunRepository, NewRun } from "@my-second-brain/app";
import { type Result, isErr } from "@my-second-brain/shared";

// =============================================================================
// Types
// =============================================================================

/**
 * Options for creating a run log entry
 */
export interface RunLogOptions {
	/** Name of the workflow (e.g., "sync-reader", "propose-highlights") */
	readonly workflowName: string;
	/** Optional version string for the workflow */
	readonly workflowVersion?: string;
	/** What triggered this run (e.g., "cron", "manual", "event", user_id) */
	readonly triggeredBy?: string;
	/** Related document ID if applicable */
	readonly documentId?: string;
	/** Input data to store for debugging/auditing */
	readonly input?: Record<string, unknown>;
	/** Total number of steps in the workflow (for progress tracking) */
	readonly totalSteps?: number;
}

/**
 * Context passed to the wrapped function
 */
export interface RunContext {
	/** The run ID (UUID) */
	readonly runId: string;
	/** Update progress during execution */
	readonly updateProgress: (stepsCompleted: number, totalSteps?: number) => Promise<void>;
}

/**
 * Result from a logged run
 */
export interface RunLogResult<T, E> {
	/** The result from the wrapped function */
	readonly result: Result<T, E>;
	/** The run ID for reference */
	readonly runId: string;
	/** Duration in milliseconds */
	readonly durationMs: number;
}

// =============================================================================
// Run Logger
// =============================================================================

/**
 * Creates a run logger instance
 */
export function createRunLogger(runRepo: IRunRepository) {
	return {
		/**
		 * Execute a function with automatic run logging
		 *
		 * Creates a run record before execution, marks it as started,
		 * and updates with completion/failure status when done.
		 *
		 * @example
		 * ```ts
		 * const result = await runLogger.withRunLogging(
		 *   { workflowName: "sync-reader", triggeredBy: "cron" },
		 *   async (ctx) => {
		 *     // Your workflow logic here
		 *     await ctx.updateProgress(1, 3);
		 *     // ... more work
		 *     await ctx.updateProgress(2, 3);
		 *     // ... final work
		 *     return ok({ inserted: 5 });
		 *   }
		 * );
		 * ```
		 */
		async withRunLogging<T, E>(
			options: RunLogOptions,
			fn: (ctx: RunContext) => Promise<Result<T, E>>,
		): Promise<RunLogResult<T, E>> {
			const startTime = Date.now();

			// Create the run record
			const newRun: NewRun = {
				workflowName: options.workflowName,
				workflowVersion: options.workflowVersion ?? null,
				triggeredBy: options.triggeredBy ?? null,
				documentId: options.documentId ?? null,
				input: options.input ?? null,
				totalSteps: options.totalSteps ?? null,
			};

			const createResult = await runRepo.create(newRun);
			if (isErr(createResult)) {
				// If we can't create the run, still execute the function
				// but return with a placeholder run ID
				const result = await fn({
					runId: "unknown",
					updateProgress: async () => {
						/* no-op */
					},
				});
				return {
					result,
					runId: "unknown",
					durationMs: Date.now() - startTime,
				};
			}

			const run = createResult.value;
			const runId = run.id;

			// Start the run
			await runRepo.start(runId);

			// Create the context for the wrapped function
			const ctx: RunContext = {
				runId,
				updateProgress: async (stepsCompleted: number, totalSteps?: number) => {
					await runRepo.updateProgress(runId, stepsCompleted, totalSteps);
				},
			};

			// Execute the wrapped function
			let result: Result<T, E>;
			try {
				result = await fn(ctx);
			} catch (error) {
				// Handle unexpected errors (non-Result throws)
				const errorMessage = error instanceof Error ? error.message : String(error);
				const errorStack = error instanceof Error ? error.stack : undefined;
				await runRepo.fail(runId, errorMessage, errorStack);

				return {
					result: {
						ok: false,
						error: { message: errorMessage } as E,
					} as Result<T, E>,
					runId,
					durationMs: Date.now() - startTime,
				};
			}

			// Update the run with the result
			const durationMs = Date.now() - startTime;

			if (isErr(result)) {
				// Failed result - mark run as failed
				const errorMessage =
					typeof result.error === "object" && result.error !== null && "message" in result.error
						? String((result.error as { message: unknown }).message)
						: String(result.error);
				await runRepo.fail(runId, errorMessage);
			} else {
				// Success - mark run as completed with output
				const output =
					typeof result.value === "object" && result.value !== null
						? (result.value as Record<string, unknown>)
						: { value: result.value };
				await runRepo.complete(runId, output);
			}

			return {
				result,
				runId,
				durationMs,
			};
		},

		/**
		 * Log a simple run without wrapping (for external tracking)
		 *
		 * Useful when you need to create a run record but manage
		 * the lifecycle manually.
		 */
		async createRun(options: RunLogOptions): Promise<string | null> {
			const newRun: NewRun = {
				workflowName: options.workflowName,
				workflowVersion: options.workflowVersion ?? null,
				triggeredBy: options.triggeredBy ?? null,
				documentId: options.documentId ?? null,
				input: options.input ?? null,
				totalSteps: options.totalSteps ?? null,
			};

			const result = await runRepo.create(newRun);
			if (isErr(result)) {
				return null;
			}
			return result.value.id;
		},

		/**
		 * Mark a run as started
		 */
		async startRun(runId: string): Promise<void> {
			await runRepo.start(runId);
		},

		/**
		 * Mark a run as completed
		 */
		async completeRun(runId: string, output?: Record<string, unknown>): Promise<void> {
			await runRepo.complete(runId, output);
		},

		/**
		 * Mark a run as failed
		 */
		async failRun(runId: string, errorMessage: string, errorStack?: string): Promise<void> {
			await runRepo.fail(runId, errorMessage, errorStack);
		},

		/**
		 * Cancel a run
		 */
		async cancelRun(runId: string): Promise<void> {
			await runRepo.cancel(runId);
		},

		/**
		 * Update run progress
		 */
		async updateProgress(
			runId: string,
			stepsCompleted: number,
			totalSteps?: number,
		): Promise<void> {
			await runRepo.updateProgress(runId, stepsCompleted, totalSteps);
		},

		/**
		 * Get metrics for a workflow
		 */
		async getMetrics(workflowName?: string, startDate?: Date, endDate?: Date) {
			return runRepo.getMetrics(workflowName, startDate, endDate);
		},
	};
}

/**
 * Type for the run logger instance
 */
export type RunLogger = ReturnType<typeof createRunLogger>;
