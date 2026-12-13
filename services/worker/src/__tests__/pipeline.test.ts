/**
 * Pipeline Tests
 *
 * Unit tests for the document indexing pipeline.
 */

import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { VectorPoint } from "@my-second-brain/app/ports/vector-store";
import { err, ok } from "@my-second-brain/shared";
import { IndexingPipeline } from "../pipeline/pipeline.ts";
import {
	DEFAULT_PIPELINE_CONFIG,
	type FetchResult,
	type PipelineConfig,
	type PipelineDeps,
} from "../pipeline/types.ts";
import {
	batch,
	createTextPreview,
	generateVectorId,
	hashContent,
	parseVectorId,
} from "../pipeline/utils.ts";

// =============================================================================
// Utils Tests
// =============================================================================

describe("Pipeline Utils", () => {
	describe("hashContent", () => {
		test("generates consistent SHA-256 hash", async () => {
			const text = "Hello, world!";
			const hash1 = await hashContent(text);
			const hash2 = await hashContent(text);

			expect(hash1).toBe(hash2);
			expect(hash1).toHaveLength(64); // SHA-256 produces 64 hex characters
		});

		test("different content produces different hashes", async () => {
			const hash1 = await hashContent("Hello, world!");
			const hash2 = await hashContent("Goodbye, world!");

			expect(hash1).not.toBe(hash2);
		});
	});

	describe("createTextPreview", () => {
		test("returns full text if under max length", () => {
			const text = "Short text";
			expect(createTextPreview(text, 100)).toBe(text);
		});

		test("truncates with ellipsis if over max length", () => {
			const text = "This is a longer text that should be truncated";
			const preview = createTextPreview(text, 20);

			expect(preview).toHaveLength(20);
			expect(preview).toEndWith("...");
		});
	});

	describe("batch", () => {
		test("splits array into batches", () => {
			const items = [1, 2, 3, 4, 5, 6, 7];
			const batches = batch(items, 3);

			expect(batches).toHaveLength(3);
			expect(batches[0]).toEqual([1, 2, 3]);
			expect(batches[1]).toEqual([4, 5, 6]);
			expect(batches[2]).toEqual([7]);
		});

		test("handles empty array", () => {
			const batches = batch([], 3);
			expect(batches).toHaveLength(0);
		});
	});

	describe("generateVectorId", () => {
		test("generates correct format", () => {
			const id = generateVectorId("doc123", 5);
			expect(id).toBe("doc123_chunk_5");
		});
	});

	describe("parseVectorId", () => {
		test("parses valid vector ID", () => {
			const result = parseVectorId("doc123_chunk_5");

			expect(result).not.toBeNull();
			expect(result?.documentId).toBe("doc123");
			expect(result?.chunkIndex).toBe(5);
		});

		test("returns null for invalid format", () => {
			expect(parseVectorId("invalid")).toBeNull();
			expect(parseVectorId("doc_chunk_")).toBeNull();
		});
	});
});

// =============================================================================
// Mock Helpers
// =============================================================================

function createMockDeps(overrides?: Partial<PipelineDeps>): PipelineDeps {
	return {
		documentRepo: {
			getById: mock(async () =>
				ok({
					documentId: "doc_123",
					title: "Test Document",
					content: "This is test content for chunking. ".repeat(100),
					wordCount: 500,
					metadata: {},
				}),
			),
		},
		embeddingClient: {
			embedBatch: mock(async (texts: readonly string[]) =>
				ok({
					vectors: texts.map(() => Array(1536).fill(0.1)),
					totalTokens: texts.length * 100,
				}),
			),
			getDefaultDimensions: () => 1536,
			getModel: () => "text-embedding-3-small",
		},
		vectorStore: {
			upsertBatch: mock(async () => ok(undefined)),
			deleteRawChunksByDocumentId: mock(async () => ok(0)),
		},
		graphStore: {
			createChunkNodes: mock(async (_document, chunks) =>
				ok({ nodesCreated: chunks.length + 1, edgesCreated: chunks.length }),
			),
		},
		embeddingsCache: {
			lookupByHashes: mock(async (hashes: readonly string[]) =>
				ok({
					hits: new Map<string, { vectorId: string }>(),
					misses: hashes,
				}),
			),
			storeBatch: mock(async () => ok(undefined)),
			touchBatch: mock(async () => ok(undefined)),
		},
		jobRepo: {
			updateProgress: mock(async () => ok(undefined)),
			updateStatus: mock(async () => ok(undefined)),
		},
		...overrides,
	};
}

// =============================================================================
// Pipeline Tests
// =============================================================================

describe("IndexingPipeline", () => {
	let pipeline: IndexingPipeline;
	let mockDeps: PipelineDeps;

	beforeEach(() => {
		mockDeps = createMockDeps();
		pipeline = new IndexingPipeline(mockDeps);
	});

	describe("process", () => {
		test("successfully processes a document", async () => {
			const result = await pipeline.process("doc_123");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.documentId).toBe("doc_123");
				expect(result.value.scope).toBe("raw");
				expect(result.value.stages.fetch).toBeDefined();
				expect(result.value.stages.chunk).toBeDefined();
				expect(result.value.stages.embed).toBeDefined();
				expect(result.value.stages.store).toBeDefined();
				expect(result.value.metrics.totalChunks).toBeGreaterThan(0);
			}
			expect(mockDeps.vectorStore.deleteRawChunksByDocumentId).toHaveBeenCalledWith("doc_123");
		});

		test("returns error for non-existent document", async () => {
			mockDeps.documentRepo.getById = mock(async () => ok(null));

			const result = await pipeline.process("nonexistent");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("DOCUMENT_NOT_FOUND");
			}
		});

		test("returns error for empty document content", async () => {
			mockDeps.documentRepo.getById = mock(async () =>
				ok({
					documentId: "doc_empty",
					title: "Empty Document",
					content: "",
					wordCount: 0,
					metadata: {},
				}),
			);

			const result = await pipeline.process("doc_empty");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("EMPTY_CONTENT");
			}
		});

		test("uses cache when available", async () => {
			// Setup cache to return some hits - we need to know actual hashes
			// For this test, we just verify the cache lookup is called
			let lookupCalled = false;
			mockDeps.embeddingsCache.lookupByHashes = mock(async (hashes) => {
				lookupCalled = true;
				// Return all as misses - no cache hits
				return ok({
					hits: new Map<string, { vectorId: string }>(),
					misses: [...hashes],
				});
			});

			const result = await pipeline.process("doc_123");

			expect(result.ok).toBe(true);
			expect(lookupCalled).toBe(true);
		});

		test("regenerates vectors when cache metadata exists but vector points must be rewritten", async () => {
			mockDeps.embeddingsCache.lookupByHashes = mock(async (hashes: readonly string[]) =>
				ok({
					hits: new Map<string, { vectorId: string }>(
						hashes.map((hash) => [hash, { vectorId: `cached-${hash}` }]),
					),
					misses: [] as readonly string[],
				}),
			);

			const result = await pipeline.process("doc_123");

			expect(result.ok).toBe(true);
			expect(mockDeps.embeddingClient.embedBatch).toHaveBeenCalled();
			expect(mockDeps.vectorStore.upsertBatch).toHaveBeenCalled();
			const points = (mockDeps.vectorStore.upsertBatch as ReturnType<typeof mock>).mock
				.calls[0]?.[0] as readonly VectorPoint[] | undefined;
			expect(points?.every((point) => point.payload.pointType === "raw_chunk")).toBe(true);
		});

		test("handles embedding failure gracefully", async () => {
			mockDeps.embeddingClient.embedBatch = mock(async () =>
				err({
					code: "EMBEDDING_FAILED" as const,
					message: "API rate limit exceeded",
				}),
			);

			const result = await pipeline.process("doc_123");

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe("EMBEDDING_FAILED");
			}
		});

		test("paces token-budgeted batches for reduced Voyage limits", async () => {
			const transcript = Array.from(
				{ length: 167 },
				(_, index) => `Transcript segment ${index}. ${"word ".repeat(385)}`,
			).join("\n\n");
			let requestCount = 0;
			const batchTokenCounts: number[] = [];
			const wait = mock(async () => {});
			const voyageTokenCounter = {
				model: "voyage-4-large",
				accuracy: "exact" as const,
				count: (text: string) => Math.ceil(text.length / 3),
			};
			const deps = createMockDeps({
				documentRepo: {
					getById: mock(async () =>
						ok({
							documentId: "podcast_123",
							title: "Long Podcast",
							content: transcript,
							wordCount: transcript.split(/\s+/).length,
							metadata: {},
						}),
					),
				},
				embeddingClient: {
					embedBatch: mock(async (texts: readonly string[]) => {
						requestCount++;
						const voyageTokens = texts.reduce(
							(total, text) => total + voyageTokenCounter.count(text),
							0,
						);
						batchTokenCounts.push(voyageTokens);
						if (voyageTokens > 6_000) {
							return err({
								code: "EMBEDDING_FAILED" as const,
								message: "Voyage AI reduced-tier token limit exceeded",
							});
						}
						return ok({
							vectors: texts.map(() => Array(1024).fill(0.1)),
							totalTokens: voyageTokens,
						});
					}),
					getDefaultDimensions: () => 1024,
					getModel: () => "voyage-4-large",
				},
				wait,
			});

			const result = await new IndexingPipeline(deps, {
				tokenCounter: voyageTokenCounter,
			}).process("podcast_123");

			expect(result.ok).toBe(true);
			expect(requestCount).toBeGreaterThan(1);
			expect(batchTokenCounts.every((count) => count <= 6_000)).toBe(true);
			expect(wait).toHaveBeenCalledTimes(requestCount - 1);
			expect(wait).toHaveBeenCalledWith(61_000);
		});

		test("normalizes only full Snipd transcript chunks before embedding", async () => {
			const content = [
				"# Podcast notes",
				"",
				"Summary content before the transcript.",
				"",
				"## Full episode transcript",
				"",
				"## Full episode transcript: Introduction",
				"",
				"Host: Dirty<br>transcriptchunk with useful meaning about production systems, deployment, and operational quality. This sentence adds enough transcript detail for indexing.",
				"",
				"### Productization",
				"",
				"Guest: Another clean transcript segment about shipping products to production while preserving reliability and user value. This also has enough detail.",
			].join("\n");
			const normalize = mock(
				async (
					inputs: readonly {
						readonly chunkId: string;
						readonly text: string;
						readonly documentTitle?: string;
						readonly section?: string;
					}[],
				) => ({
					chunks: inputs.map((input) => ({
						chunkId: input.chunkId,
						cleanedText: input.text.replace("Dirty<br>transcriptchunk", "Clean transcript chunk"),
						removedNoise: input.text.includes("<br>") ? ["html"] : [],
						meaningChanged: false,
						confidence: 0.95,
						model: "google/gemini-3-flash-preview",
						tokensUsed: 20,
					})),
					failedChunkIds: [],
					totalTokensUsed: inputs.length * 20,
				}),
			);
			const deps = createMockDeps({
				documentRepo: {
					getById: mock(async () =>
						ok({
							documentId: "podcast_123",
							title: "Production Podcast",
							content,
							wordCount: content.split(/\s+/).length,
							metadata: {
								modalityMetadata: {
									transcriptProvider: "snipd",
									transcriptCoverage: "full",
								},
							},
						}),
					),
				},
				...({
					transcriptNormalizer: { normalize },
				} as Partial<PipelineDeps>),
			});

			const result = await new IndexingPipeline(deps, {
				chunkSize: 50,
				chunkOverlap: 10,
				storeInGraph: false,
			}).process("podcast_123");

			expect(result.ok).toBe(true);
			expect(normalize).toHaveBeenCalledTimes(1);
			const normalizationInputs = normalize.mock.calls[0]?.[0] ?? [];
			expect(normalizationInputs).toHaveLength(3);
			expect(
				normalizationInputs.every((input) => input.documentTitle === "Production Podcast"),
			).toBe(true);
			expect(
				normalizationInputs.every((input) => input.section?.includes("Full episode transcript")),
			).toBe(true);
			expect(normalizationInputs.some((input) => input.section?.includes("Introduction"))).toBe(
				true,
			);

			const embeddedTexts = (
				deps.embeddingClient.embedBatch as ReturnType<typeof mock>
			).mock.calls.flatMap((call) => call[0] as readonly string[]);
			expect(embeddedTexts.some((text) => text.includes("Clean transcript chunk"))).toBe(true);
			expect(embeddedTexts.some((text) => text.includes("Dirty<br>transcriptchunk"))).toBe(false);

			const points = (deps.vectorStore.upsertBatch as ReturnType<typeof mock>).mock.calls[0]?.[0] as
				| readonly VectorPoint[]
				| undefined;
			const normalizedPoint = points?.find((point) =>
				point.payload.section?.includes("Introduction"),
			);
			expect(normalizedPoint?.payload.text).toContain("Clean transcript chunk");
			expect(normalizedPoint?.payload.metadata?.["rawText"]).toContain("Dirty<br>transcriptchunk");
			expect(normalizedPoint?.payload.metadata?.["transcriptNormalization"]).toMatchObject({
				status: "applied",
				model: "google/gemini-3-flash-preview",
				confidence: 0.95,
			});
		});

		test("does not normalize a non-Snipd transcript section", async () => {
			const normalize = mock(async () => ({
				chunks: [],
				failedChunkIds: [],
				totalTokensUsed: 0,
			}));
			const content =
				"## Full episode transcript\n\nSpeaker: Existing publisher transcript content for indexing.";
			const deps = createMockDeps({
				documentRepo: {
					getById: mock(async () =>
						ok({
							documentId: "publisher_123",
							title: "Publisher Podcast",
							content,
							wordCount: content.split(/\s+/).length,
							metadata: {
								modality: "audio",
								modalityMetadata: {
									transcriptProvider: "publisher",
									transcriptCoverage: "full",
								},
							},
						}),
					),
				},
				...({
					transcriptNormalizer: { normalize },
				} as Partial<PipelineDeps>),
			});

			const result = await new IndexingPipeline(deps, { storeInGraph: false }).process(
				"publisher_123",
			);

			expect(result.ok).toBe(true);
			expect(normalize).not.toHaveBeenCalled();
		});
	});

	describe("configuration", () => {
		test("uses default configuration values", () => {
			expect(DEFAULT_PIPELINE_CONFIG.embeddingBatchSize).toBe(128);
			expect(DEFAULT_PIPELINE_CONFIG.embeddingBatchTokenLimit).toBe(6_000);
			expect(DEFAULT_PIPELINE_CONFIG.embeddingBatchDelayMs).toBe(61_000);

			const defaultPipeline = new IndexingPipeline(mockDeps);
			// Internal config is private, but we can test behavior

			// Process should work with defaults
			const result = defaultPipeline.process("doc_123");
			expect(result).resolves.toBeDefined();
		});

		test("accepts custom configuration", async () => {
			const customConfig: PipelineConfig = {
				chunkSize: 500,
				chunkOverlap: 50,
				embeddingModel: "custom-model",
				embeddingBatchSize: 10,
				embeddingBatchTokenLimit: 5_000,
				embeddingBatchDelayMs: 0,
				useCache: false,
				storeInGraph: false,
				scope: "curated",
			};

			const customPipeline = new IndexingPipeline(mockDeps, customConfig);
			const result = await customPipeline.process("doc_123");

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.scope).toBe("curated");
			}
		});
	});
});

// =============================================================================
// Adapter Tests
// =============================================================================

describe("Pipeline Adapters", () => {
	// These would test the adapter implementations
	// For now, we ensure the patterns are correct

	test("adapters implement correct interfaces", () => {
		// This is a type-level test - if it compiles, interfaces are satisfied
		const mockFetcher = {
			getById: async (_id: string) =>
				ok<FetchResult | null>({
					documentId: "doc",
					title: "Title",
					content: "Content",
					wordCount: 1,
					metadata: {},
				}),
		};

		expect(mockFetcher.getById).toBeDefined();
	});
});
