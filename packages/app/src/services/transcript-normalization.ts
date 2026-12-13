/**
 * Transcript Normalization Service
 *
 * Cleans transcript chunks after token-based chunking and before embedding.
 * The service is deliberately conservative: it preserves meaning, falls back
 * cleanly on errors, and returns structured output so callers can decide
 * whether the cleaned text is safe to embed.
 */

import { type Result, err, isErr, ok } from "@my-second-brain/shared/result";
import type { ILLMClient, LLMError } from "../ports/llm.ts";

export interface TranscriptChunkNormalizationInput {
	readonly chunkId: string;
	readonly text: string;
	readonly documentTitle?: string;
	readonly section?: string;
}

export interface TranscriptChunkNormalizationData {
	readonly cleanedText: string;
	readonly removedNoise: readonly string[];
	readonly meaningChanged: boolean;
	readonly confidence: number;
}

export interface NormalizeTranscriptChunkResult {
	readonly chunkId: string;
	readonly cleanedText: string;
	readonly removedNoise: readonly string[];
	readonly meaningChanged: boolean;
	readonly confidence: number;
	readonly model: string;
	readonly tokensUsed: number;
}

export interface NormalizeTranscriptChunkBatchResult {
	readonly chunks: readonly NormalizeTranscriptChunkResult[];
	readonly failedChunkIds: readonly string[];
	readonly totalTokensUsed: number;
}

export interface TranscriptNormalizationError {
	readonly code: "TRANSCRIPT_NORMALIZATION_LLM_ERROR" | "TRANSCRIPT_NORMALIZATION_PARSE_ERROR";
	readonly message: string;
	readonly chunkId?: string;
	readonly cause?: unknown;
}

export interface TranscriptChunkNormalizationOptions {
	readonly model?: string;
}

const TRANSCRIPT_NORMALIZATION_SYSTEM_PROMPT = `You normalize transcript chunks for embedding and retrieval.

Return valid JSON only with this schema:
{
  "cleanedText": "the cleaned transcript chunk",
  "removedNoise": ["short labels for removed non-content noise"],
  "meaningChanged": false,
  "confidence": 0.0
}

Rules:
- Preserve the speaker's meaning exactly. Do not summarize, add claims, remove claims, or rewrite style.
- Fix obvious transcript artifacts: missing spaces between words/sentences, punctuation, casing, repeated filler caused by captions, HTML tags/entities, navigation text, and broken line joins.
- Keep technical terms, names, numbers, URLs, and examples intact.
- Keep useful speaker labels and timestamps when they carry meaning.
- Set meaningChanged to true if you had to infer missing words or could not clean safely.
- Set confidence from 0 to 1 based on how safe the cleaned text is for embedding.
- If the raw text is already clean, return it unchanged with removedNoise as an empty array.`;

function buildUserPrompt(input: TranscriptChunkNormalizationInput): string {
	const parts: string[] = [];
	if (input.documentTitle !== undefined && input.documentTitle.trim().length > 0) {
		parts.push(`Document: "${input.documentTitle.trim()}"`);
	}
	if (input.section !== undefined && input.section.trim().length > 0) {
		parts.push(`Section: "${input.section.trim()}"`);
	}
	parts.push(`Transcript chunk:\n"""\n${input.text}\n"""`);
	return parts.join("\n");
}

export async function normalizeTranscriptChunk(
	input: TranscriptChunkNormalizationInput,
	llmClient: ILLMClient,
	options: TranscriptChunkNormalizationOptions = {},
): Promise<Result<NormalizeTranscriptChunkResult, TranscriptNormalizationError>> {
	const result = await llmClient.generateJSON<TranscriptChunkNormalizationData>(
		[
			{ role: "system", content: TRANSCRIPT_NORMALIZATION_SYSTEM_PROMPT },
			{ role: "user", content: buildUserPrompt(input) },
		],
		{
			model: options.model ?? "google/gemini-3-flash-preview",
			temperature: 0.1,
			maxTokens: Math.max(300, Math.min(1800, Math.ceil(input.text.length / 3) + 300)),
			schema: {
				type: "object",
				properties: {
					cleanedText: {
						type: "string",
						description: "Transcript chunk cleaned for embedding without changing meaning.",
					},
					removedNoise: {
						type: "array",
						items: { type: "string" },
						description: "Short labels for non-content noise removed from the chunk.",
					},
					meaningChanged: {
						type: "boolean",
						description: "True when the cleanup likely changed or inferred meaning.",
					},
					confidence: {
						type: "number",
						description: "Safety confidence from 0 to 1.",
					},
				},
				required: ["cleanedText", "removedNoise", "meaningChanged", "confidence"],
			},
		},
	);

	if (isErr(result)) {
		return err(llmErrorToTranscriptNormalizationError(result.error, input.chunkId));
	}

	const parsed = parseTranscriptNormalizationData(result.value.data, input.chunkId);
	if (isErr(parsed)) return err(parsed.error);

	return ok({
		chunkId: input.chunkId,
		...parsed.value,
		model: result.value.model,
		tokensUsed: result.value.usage.totalTokens,
	});
}

export async function normalizeTranscriptChunkBatch(
	inputs: readonly TranscriptChunkNormalizationInput[],
	llmClient: ILLMClient,
	options: TranscriptChunkNormalizationOptions = {},
): Promise<NormalizeTranscriptChunkBatchResult> {
	const chunks: NormalizeTranscriptChunkResult[] = [];
	const failedChunkIds: string[] = [];
	let totalTokensUsed = 0;

	for (const input of inputs) {
		const result = await normalizeTranscriptChunk(input, llmClient, options);
		if (isErr(result)) {
			failedChunkIds.push(input.chunkId);
			continue;
		}
		chunks.push(result.value);
		totalTokensUsed += result.value.tokensUsed;
	}

	return { chunks, failedChunkIds, totalTokensUsed };
}

function parseTranscriptNormalizationData(
	data: unknown,
	chunkId: string,
): Result<TranscriptChunkNormalizationData, TranscriptNormalizationError> {
	if (typeof data !== "object" || data === null) {
		return err(parseError("LLM returned a non-object transcript normalization payload.", chunkId));
	}

	const payload = data as Record<string, unknown>;
	const cleanedText = payload["cleanedText"];
	const removedNoise = payload["removedNoise"];
	const meaningChanged = payload["meaningChanged"];
	const confidence = payload["confidence"];

	if (typeof cleanedText !== "string" || cleanedText.trim().length === 0) {
		return err(parseError("LLM returned an empty cleaned transcript chunk.", chunkId));
	}
	if (!(Array.isArray(removedNoise) && removedNoise.every((item) => typeof item === "string"))) {
		return err(parseError("LLM returned invalid removedNoise data.", chunkId));
	}
	if (typeof meaningChanged !== "boolean") {
		return err(parseError("LLM returned invalid meaningChanged data.", chunkId));
	}
	if (typeof confidence !== "number" || !Number.isFinite(confidence)) {
		return err(parseError("LLM returned invalid confidence data.", chunkId));
	}

	return ok({
		cleanedText: cleanedText.trim(),
		removedNoise,
		meaningChanged,
		confidence,
	});
}

function llmErrorToTranscriptNormalizationError(
	error: LLMError,
	chunkId: string,
): TranscriptNormalizationError {
	return {
		code: "TRANSCRIPT_NORMALIZATION_LLM_ERROR",
		message: error.message,
		chunkId,
		cause: error,
	};
}

function parseError(message: string, chunkId: string): TranscriptNormalizationError {
	return {
		code: "TRANSCRIPT_NORMALIZATION_PARSE_ERROR",
		message,
		chunkId,
	};
}
