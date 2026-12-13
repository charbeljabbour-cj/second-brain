/**
 * AI Usage Tracker
 *
 * Utility for tracking AI token usage and costs across LLM, embedding,
 * and reranking operations. Integrates with IAiUsageRepository.
 */

import { type Result, calculateAiCost, getModelProvider, isErr } from "@my-second-brain/shared";
import type { IAiUsageRepository, NewAiUsage } from "../ports/repositories.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Context for AI usage tracking
 */
export interface AiUsageContext {
	/** Operation being performed (e.g., "propose", "embed", "rerank", "ask") */
	readonly operation: string;
	/** Associated document ID (if applicable) */
	readonly documentId?: string;
	/** Associated run ID (if applicable) */
	readonly runId?: string;
}

/**
 * AI operation result with usage info
 */
export interface AiOperationUsage {
	readonly modelId: string;
	readonly inputTokens: number;
	readonly outputTokens: number;
	readonly totalTokens: number;
	readonly latencyMs: number;
	readonly cached?: boolean;
}

/**
 * AI Usage Tracker interface
 */
export interface IAiUsageTracker {
	/**
	 * Record AI usage after an operation completes
	 */
	record(usage: AiOperationUsage, context: AiUsageContext): Promise<void>;

	/**
	 * Record batch embedding usage
	 */
	recordEmbedding(
		modelId: string,
		totalTokens: number,
		latencyMs: number,
		context: AiUsageContext,
	): Promise<void>;

	/**
	 * Record rerank usage (Cohere doesn't provide token counts)
	 */
	recordRerank(
		modelId: string,
		documentCount: number,
		latencyMs: number,
		context: AiUsageContext,
	): Promise<void>;
}

// =============================================================================
// Implementation
// =============================================================================

/**
 * Create an AI usage tracker
 *
 * @param aiUsageRepo - Repository for persisting usage records
 * @returns AI usage tracker instance
 */
export function createAiUsageTracker(aiUsageRepo: IAiUsageRepository): IAiUsageTracker {
	return {
		async record(usage: AiOperationUsage, context: AiUsageContext): Promise<void> {
			const provider = getModelProvider(usage.modelId);
			const cost = calculateAiCost(usage.modelId, usage.inputTokens, usage.outputTokens);

			const record: NewAiUsage = {
				provider,
				modelId: usage.modelId,
				inputTokens: usage.inputTokens,
				outputTokens: usage.outputTokens,
				totalTokens: usage.totalTokens,
				inputCostUsd: cost.inputCostUsd,
				outputCostUsd: cost.outputCostUsd,
				totalCostUsd: cost.totalCostUsd,
				operation: context.operation,
				latencyMs: usage.latencyMs,
				cached: usage.cached ?? false,
			};

			// Add optional context
			if (context.documentId !== undefined) {
				(record as { documentId: string }).documentId = context.documentId;
			}
			if (context.runId !== undefined) {
				(record as { runId: string }).runId = context.runId;
			}

			const result = await aiUsageRepo.create(record);

			if (isErr(result)) {
				// Log but don't fail the operation
				console.error("Failed to record AI usage:", result.error.message);
			}
		},

		async recordEmbedding(
			modelId: string,
			totalTokens: number,
			latencyMs: number,
			context: AiUsageContext,
		): Promise<void> {
			const provider = getModelProvider(modelId);
			const cost = calculateAiCost(modelId, totalTokens, 0);

			const record: NewAiUsage = {
				provider,
				modelId,
				inputTokens: totalTokens,
				outputTokens: 0,
				totalTokens,
				inputCostUsd: cost.inputCostUsd,
				outputCostUsd: 0,
				totalCostUsd: cost.totalCostUsd,
				operation: context.operation,
				latencyMs,
				cached: false,
			};

			if (context.documentId !== undefined) {
				(record as { documentId: string }).documentId = context.documentId;
			}
			if (context.runId !== undefined) {
				(record as { runId: string }).runId = context.runId;
			}

			const result = await aiUsageRepo.create(record);

			if (isErr(result)) {
				console.error("Failed to record embedding usage:", result.error.message);
			}
		},

		async recordRerank(
			modelId: string,
			documentCount: number,
			latencyMs: number,
			context: AiUsageContext,
		): Promise<void> {
			const provider = getModelProvider(modelId);
			// Cohere charges per search, estimate ~100 tokens per document
			const estimatedTokens = documentCount * 100;
			const cost = calculateAiCost(modelId, estimatedTokens, 0);

			const record: NewAiUsage = {
				provider,
				modelId,
				inputTokens: estimatedTokens,
				outputTokens: 0,
				totalTokens: estimatedTokens,
				inputCostUsd: cost.inputCostUsd,
				outputCostUsd: 0,
				totalCostUsd: cost.totalCostUsd,
				operation: context.operation,
				latencyMs,
				cached: false,
			};

			if (context.documentId !== undefined) {
				(record as { documentId: string }).documentId = context.documentId;
			}
			if (context.runId !== undefined) {
				(record as { runId: string }).runId = context.runId;
			}

			const result = await aiUsageRepo.create(record);

			if (isErr(result)) {
				console.error("Failed to record rerank usage:", result.error.message);
			}
		},
	};
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Wrap an async operation to track latency
 *
 * @param fn - Async function to wrap
 * @returns Result with latency information
 */
export async function withLatencyTracking<T, E>(
	fn: () => Promise<Result<T, E>>,
): Promise<{ result: Result<T, E>; latencyMs: number }> {
	const start = Date.now();
	const result = await fn();
	const latencyMs = Date.now() - start;
	return { result, latencyMs };
}
