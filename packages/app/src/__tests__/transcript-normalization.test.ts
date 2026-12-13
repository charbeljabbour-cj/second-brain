import { describe, expect, mock, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared/result";
import type { Result } from "@my-second-brain/shared/result";
import {
	normalizeTranscriptChunk,
	normalizeTranscriptChunkBatch,
} from "../services/transcript-normalization.ts";

interface LLMError {
	readonly code: string;
	readonly message: string;
}

interface ILLMClient {
	generate: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
	generateJSON: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
	generateProposals: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
	generateAnswer: (...args: unknown[]) => Promise<Result<unknown, LLMError>>;
}

function createMockLLMClient(overrides?: Partial<ILLMClient>): ILLMClient {
	return {
		generate: mock(async () => ok({})),
		generateJSON: mock(async () =>
			ok({
				data: {
					cleanedText: "This transcript chunk has normalized spacing.",
					removedNoise: ["html"],
					meaningChanged: false,
					confidence: 0.94,
				},
				model: "google/gemini-3-flash-preview",
				usage: { promptTokens: 80, completionTokens: 30, totalTokens: 110 },
			}),
		),
		generateProposals: mock(async () => ok({})),
		generateAnswer: mock(async () => ok({})),
		...overrides,
	};
}

describe("transcript normalization", () => {
	test("normalizes a transcript chunk with structured output", async () => {
		const llmClient = createMockLLMClient();

		const result = await normalizeTranscriptChunk(
			{
				chunkId: "chunk-1",
				documentTitle: "Video",
				section: "Transcript",
				text: "This transcript chunk<br>has normalizedspacing.",
			},
			llmClient as unknown as Parameters<typeof normalizeTranscriptChunk>[1],
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.chunkId).toBe("chunk-1");
		expect(result.value.cleanedText).toBe("This transcript chunk has normalized spacing.");
		expect(result.value.removedNoise).toEqual(["html"]);
		expect(result.value.meaningChanged).toBe(false);
		expect(result.value.confidence).toBe(0.94);
		expect(result.value.tokensUsed).toBe(110);
	});

	test("passes the configured model into the LLM call", async () => {
		let capturedOptions: Record<string, unknown> | undefined;
		const llmClient = createMockLLMClient({
			generateJSON: mock(async (...args: unknown[]) => {
				capturedOptions = args[1] as Record<string, unknown>;
				return ok({
					data: {
						cleanedText: "Already clean.",
						removedNoise: [],
						meaningChanged: false,
						confidence: 1,
					},
					model: "anthropic/claude-haiku-4.5",
					usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
				});
			}),
		});

		await normalizeTranscriptChunk(
			{ chunkId: "chunk-1", text: "Already clean." },
			llmClient as unknown as Parameters<typeof normalizeTranscriptChunk>[1],
			{ model: "anthropic/claude-haiku-4.5" },
		);

		expect(capturedOptions?.["model"]).toBe("anthropic/claude-haiku-4.5");
	});

	test("rejects unsafe or malformed structured output", async () => {
		const llmClient = createMockLLMClient({
			generateJSON: mock(async () =>
				ok({
					data: {
						cleanedText: "",
						removedNoise: [],
						meaningChanged: false,
						confidence: 0.5,
					},
					model: "google/gemini-3-flash-preview",
					usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
				}),
			),
		});

		const result = await normalizeTranscriptChunk(
			{ chunkId: "chunk-1", text: "Raw transcript." },
			llmClient as unknown as Parameters<typeof normalizeTranscriptChunk>[1],
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("TRANSCRIPT_NORMALIZATION_PARSE_ERROR");
			expect(result.error.chunkId).toBe("chunk-1");
		}
	});

	test("continues batch processing when one chunk fails", async () => {
		let call = 0;
		const llmClient = createMockLLMClient({
			generateJSON: mock(async () => {
				call++;
				if (call === 2) {
					return err({ code: "LLM_FAILURE", message: "rate limited" });
				}
				return ok({
					data: {
						cleanedText: `Clean chunk ${call}.`,
						removedNoise: [],
						meaningChanged: false,
						confidence: 0.9,
					},
					model: "google/gemini-3-flash-preview",
					usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
				});
			}),
		});

		const result = await normalizeTranscriptChunkBatch(
			[
				{ chunkId: "chunk-1", text: "one" },
				{ chunkId: "chunk-2", text: "two" },
				{ chunkId: "chunk-3", text: "three" },
			],
			llmClient as unknown as Parameters<typeof normalizeTranscriptChunkBatch>[1],
		);

		expect(result.chunks.map((chunk) => chunk.chunkId)).toEqual(["chunk-1", "chunk-3"]);
		expect(result.failedChunkIds).toEqual(["chunk-2"]);
		expect(result.totalTokensUsed).toBe(30);
	});
});
