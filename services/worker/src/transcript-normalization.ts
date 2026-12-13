import {
	type NormalizeTranscriptChunkBatchResult,
	type TranscriptChunkNormalizationInput,
	normalizeTranscriptChunkBatch,
	resolveAiModelForTask,
} from "@my-second-brain/app";
import type { ILLMClient } from "@my-second-brain/app/ports/llm";
import type { IAiModelSettingsRepository } from "@my-second-brain/app/ports/repositories";
import type { TokenCounter } from "@my-second-brain/domain";

const MIN_NORMALIZATION_CONFIDENCE = 0.7;

export interface TranscriptChunkNormalizer {
	normalize(
		inputs: readonly TranscriptChunkNormalizationInput[],
	): Promise<NormalizeTranscriptChunkBatchResult>;
}

export interface TranscriptNormalizationDecision {
	readonly status: "applied" | "rejected";
	readonly model: string;
	readonly confidence: number;
	readonly removedNoise: readonly string[];
	readonly meaningChanged: boolean;
	readonly fallbackReason?: "meaning_changed" | "low_confidence";
}

export interface TranscriptNormalizationSummary {
	readonly status: "not_configured" | "completed" | "partial" | "skipped";
	readonly normalizedChunkCount: number;
	readonly failedChunkCount: number;
	readonly rejectedChunkCount: number;
	readonly model?: string;
	readonly totalTokensUsed: number;
}

interface NormalizableTranscriptChunk {
	readonly id: string;
	readonly text: string;
	readonly tokenCount?: number | undefined;
	readonly section?: string | undefined;
}

export type NormalizedTranscriptChunk<T extends NormalizableTranscriptChunk> = T & {
	readonly rawText?: string;
	readonly transcriptNormalization?: TranscriptNormalizationDecision;
};

export function createLlmTranscriptChunkNormalizer(
	llmClient: ILLMClient,
	aiModelSettingsRepo?: IAiModelSettingsRepository,
): TranscriptChunkNormalizer {
	return {
		async normalize(inputs) {
			const model = await resolveAiModelForTask("transcript_chunk_normalization", {
				...(aiModelSettingsRepo !== undefined && { aiModelSettingsRepo }),
			});
			return normalizeTranscriptChunkBatch(inputs, llmClient, { model });
		},
	};
}

export async function normalizeTranscriptChunksForEmbedding<T extends NormalizableTranscriptChunk>(
	chunks: readonly T[],
	deps: {
		readonly transcriptNormalizer?: TranscriptChunkNormalizer;
		readonly tokenCounter?: TokenCounter;
	},
	context: { readonly documentTitle?: string } = {},
): Promise<{
	readonly chunks: readonly NormalizedTranscriptChunk<T>[];
	readonly metadata: TranscriptNormalizationSummary;
}> {
	if (chunks.length === 0) {
		return {
			chunks,
			metadata: {
				status: "skipped",
				normalizedChunkCount: 0,
				failedChunkCount: 0,
				rejectedChunkCount: 0,
				totalTokensUsed: 0,
			},
		};
	}

	if (deps.transcriptNormalizer === undefined) {
		return {
			chunks,
			metadata: {
				status: "not_configured",
				normalizedChunkCount: 0,
				failedChunkCount: 0,
				rejectedChunkCount: 0,
				totalTokensUsed: 0,
			},
		};
	}

	const result = await deps.transcriptNormalizer.normalize(
		chunks.map((chunk) => ({
			chunkId: chunk.id,
			text: chunk.text,
			...(context.documentTitle !== undefined && {
				documentTitle: context.documentTitle,
			}),
			...(chunk.section !== undefined && { section: chunk.section }),
		})),
	);

	const normalizedByChunkId = new Map(result.chunks.map((chunk) => [chunk.chunkId, chunk]));
	let normalizedChunkCount = 0;
	let rejectedChunkCount = 0;
	const normalizedChunks: NormalizedTranscriptChunk<T>[] = chunks.map((chunk) => {
		const normalized = normalizedByChunkId.get(chunk.id);
		if (normalized === undefined) return chunk;

		const cleanedText = normalized.cleanedText.trim();
		const canApply =
			cleanedText.length > 0 &&
			normalized.confidence >= MIN_NORMALIZATION_CONFIDENCE &&
			!normalized.meaningChanged;

		if (!canApply) {
			rejectedChunkCount++;
			const fallbackReason: "meaning_changed" | "low_confidence" = normalized.meaningChanged
				? "meaning_changed"
				: "low_confidence";
			return {
				...chunk,
				transcriptNormalization: {
					status: "rejected",
					model: normalized.model,
					confidence: normalized.confidence,
					removedNoise: normalized.removedNoise,
					meaningChanged: normalized.meaningChanged,
					fallbackReason,
				},
			};
		}

		normalizedChunkCount++;
		const tokenCount = deps.tokenCounter?.count(cleanedText) ?? chunk.tokenCount;
		return {
			...chunk,
			text: cleanedText,
			...(cleanedText !== chunk.text && { rawText: chunk.text }),
			...(tokenCount !== undefined && { tokenCount }),
			transcriptNormalization: {
				status: "applied",
				model: normalized.model,
				confidence: normalized.confidence,
				removedNoise: normalized.removedNoise,
				meaningChanged: normalized.meaningChanged,
			},
		};
	});

	const model = result.chunks[0]?.model;
	const failedChunkCount = result.failedChunkIds.length;
	return {
		chunks: normalizedChunks,
		metadata: {
			status: failedChunkCount === 0 && rejectedChunkCount === 0 ? "completed" : "partial",
			normalizedChunkCount,
			failedChunkCount,
			rejectedChunkCount,
			...(model !== undefined && { model }),
			totalTokensUsed: result.totalTokensUsed,
		},
	};
}
