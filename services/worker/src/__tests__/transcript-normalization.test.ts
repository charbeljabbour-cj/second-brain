import { describe, expect, mock, test } from "bun:test";
import { normalizeTranscriptChunksForEmbedding } from "../transcript-normalization.ts";

describe("normalizeTranscriptChunksForEmbedding", () => {
	test("preserves raw text when the structured decision is low confidence", async () => {
		const normalize = mock(async () => ({
			chunks: [
				{
					chunkId: "chunk-1",
					cleanedText: "An inferred rewrite.",
					removedNoise: ["unclear caption"],
					meaningChanged: false,
					confidence: 0.4,
					model: "google/gemini-3-flash-preview",
					tokensUsed: 12,
				},
			],
			failedChunkIds: [],
			totalTokensUsed: 12,
		}));

		const result = await normalizeTranscriptChunksForEmbedding(
			[{ id: "chunk-1", text: "Original uncertain transcript.", tokenCount: 5 }],
			{ transcriptNormalizer: { normalize } },
		);

		expect(result.chunks[0]?.text).toBe("Original uncertain transcript.");
		expect(result.chunks[0]?.rawText).toBeUndefined();
		expect(result.chunks[0]?.transcriptNormalization).toMatchObject({
			status: "rejected",
			fallbackReason: "low_confidence",
			confidence: 0.4,
		});
		expect(result.metadata).toMatchObject({
			status: "partial",
			normalizedChunkCount: 0,
			rejectedChunkCount: 1,
		});
	});

	test("preserves raw text when cleanup reports a meaning change", async () => {
		const normalize = mock(async () => ({
			chunks: [
				{
					chunkId: "chunk-1",
					cleanedText: "A plausible but inferred sentence.",
					removedNoise: [],
					meaningChanged: true,
					confidence: 0.95,
					model: "google/gemini-3-flash-preview",
					tokensUsed: 14,
				},
			],
			failedChunkIds: [],
			totalTokensUsed: 14,
		}));

		const result = await normalizeTranscriptChunksForEmbedding(
			[{ id: "chunk-1", text: "Broken [inaudible] sentence.", tokenCount: 5 }],
			{ transcriptNormalizer: { normalize } },
		);

		expect(result.chunks[0]?.text).toBe("Broken [inaudible] sentence.");
		expect(result.chunks[0]?.transcriptNormalization).toMatchObject({
			status: "rejected",
			fallbackReason: "meaning_changed",
			meaningChanged: true,
		});
	});
});
