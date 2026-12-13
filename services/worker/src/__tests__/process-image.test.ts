/**
 * Image Processing Pipeline Tests
 *
 * Unit tests for the image processing Inngest function.
 * Tests executeImageProcessWithDeps with mocked dependencies.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type {
	CohereEmbeddingClient,
	CohereEmbeddingResult,
} from "@my-second-brain/clients/cohere/embedding-client";
import type {
	GeminiVisionClient,
	VisionAnalysisResult,
} from "@my-second-brain/clients/gemini/gemini-vision-client";
import type { VoyageMultimodalEmbeddingClient } from "@my-second-brain/clients/openrouter";
import type { VoyageEmbeddingClient } from "@my-second-brain/clients/voyage/voyage-embedding-client";
import { err, ok } from "@my-second-brain/shared/result";
import {
	type IImageDocumentRepo,
	type IImageVectorStore,
	type ImageProcessDeps,
	executeImageProcessWithDeps,
} from "../inngest/functions/process-image.ts";

// =============================================================================
// Test Fixtures
// =============================================================================

const TEST_IMAGE_URL = "https://example.com/test-image.jpg";
const TEST_DOC_ID = "doc_test_123";
const TEST_CORRELATION_ID = "corr_test_abc";

function makeVisionResult(overrides?: Partial<VisionAnalysisResult>): VisionAnalysisResult {
	return {
		description: {
			description: "A diagram showing system architecture with boxes and arrows",
			extractedText: "API Server → Database",
			objects: ["boxes", "arrows", "labels", "database icon"],
			layout: "Horizontal flow diagram with labeled connections",
			dominantColors: ["white", "blue", "gray"],
			imageType: "diagram",
		},
		model: "gemini-2.5-flash",
		promptTokens: 500,
		completionTokens: 200,
		totalTokens: 700,
		...overrides,
	};
}

function createMockDeps(): {
	deps: ImageProcessDeps;
	mocks: {
		analyzeImage: ReturnType<typeof mock>;
		embedWithInputType: ReturnType<typeof mock>;
		embedImage: ReturnType<typeof mock>;
		voyageEmbedImage: ReturnType<typeof mock>;
		updateModalityMetadata: ReturnType<typeof mock>;
		updateContent: ReturnType<typeof mock>;
		upsertNamedVector: ReturnType<typeof mock>;
	};
} {
	const analyzeImage = mock(() => Promise.resolve(ok(makeVisionResult())));
	const embedWithInputType = mock(() =>
		Promise.resolve(
			ok({
				vector: [0.1, 0.2, 0.3, 0.4],
				model: "voyage-4-large",
				dimensions: 4,
			}),
		),
	);
	const embedImage = mock(() =>
		Promise.resolve(
			ok({
				vector: [0.5, 0.6, 0.7, 0.8],
				model: "embed-v4.0",
				dimensions: 4,
			} satisfies CohereEmbeddingResult),
		),
	);
	const voyageEmbedImage = mock(() =>
		Promise.resolve(
			ok({
				vector: [0.9, 0.8, 0.7, 0.6],
				model: "voyageai/voyage-multimodal-3.5",
				dimensions: 4,
			}),
		),
	);
	const updateModalityMetadata = mock(() => Promise.resolve());
	const updateContent = mock(() => Promise.resolve());
	const upsertNamedVector = mock(() => Promise.resolve());

	const geminiVision = {
		analyzeImage,
		analyzeImageFromUrl: mock(),
		getModel: () => "gemini-2.5-flash",
	} as unknown as GeminiVisionClient;

	const voyageEmbedding = {
		embedWithInputType,
		embed: mock(),
		embedBatch: mock(),
		getModel: () => "voyage-4-large",
		getDefaultDimensions: () => 1024,
	} as unknown as VoyageEmbeddingClient;

	const cohereEmbedding = {
		embedImage,
		embedImageBatch: mock(),
		embedText: mock(),
		getModel: () => "embed-v4.0",
		getDefaultDimensions: () => 1024,
	} as unknown as CohereEmbeddingClient;

	const documentRepo: IImageDocumentRepo = {
		updateModalityMetadata,
		updateContent,
	};

	const vectorStore: IImageVectorStore = {
		upsertNamedVector,
	};

	return {
		deps: {
			geminiVision,
			voyageEmbedding,
			cohereEmbedding,
			voyageMultimodalEmbedding: {
				embedImage: voyageEmbedImage,
			} as unknown as VoyageMultimodalEmbeddingClient,
			documentRepo,
			vectorStore,
		},
		mocks: {
			analyzeImage,
			embedWithInputType,
			embedImage,
			voyageEmbedImage,
			updateModalityMetadata,
			updateContent,
			upsertNamedVector,
		},
	};
}

/**
 * Helper to safely mock globalThis.fetch in tests.
 * Bun canary adds a `preconnect` property to fetch, so we need `as unknown`.
 */
function setFetchMock(mockFn: ReturnType<typeof mock>): void {
	globalThis.fetch = mockFn as unknown as typeof globalThis.fetch;
}

// =============================================================================
// Tests
// =============================================================================

describe("executeImageProcessWithDeps", () => {
	let originalFetch: typeof globalThis.fetch;

	beforeEach(() => {
		originalFetch = globalThis.fetch;
		// Mock fetch for image download
		setFetchMock(
			mock(() =>
				Promise.resolve(
					new Response(
						new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), // JPEG magic bytes
						{
							status: 200,
							headers: { "Content-Type": "image/jpeg" },
						},
					),
				),
			),
		);
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	// -------------------------------------------------------------------------
	// Happy Path
	// -------------------------------------------------------------------------

	test("should process an image through the full pipeline", async () => {
		const { deps } = createMockDeps();

		const result = await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.documentId).toBe(TEST_DOC_ID);
		expect(result.description).toContain("diagram");
		expect(result.objectCount).toBe(4);
		expect(result.hasExtractedText).toBe(true);
		expect(result.hasTextEmbedding).toBe(true);
		expect(result.hasImageEmbedding).toBe(true);
		expect(result.metrics.visionTokens).toBe(700);
		expect(result.metrics.durationMs).toBeGreaterThanOrEqual(0);
	});

	test("should call Gemini vision with downloaded image data", async () => {
		const { deps, mocks } = createMockDeps();

		await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.analyzeImage).toHaveBeenCalledTimes(1);
		const args = mocks.analyzeImage.mock.calls[0]!;
		// First arg should be base64 string
		expect(typeof args[0]).toBe("string");
		// Second arg should be MIME type
		expect(args[1]).toBe("image/jpeg");
	});

	test("should generate text embedding from vision description", async () => {
		const { deps, mocks } = createMockDeps();

		await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.embedWithInputType).toHaveBeenCalledTimes(1);
		const args = mocks.embedWithInputType.mock.calls[0]!;
		const text = args[0] as string;
		const inputType = args[1] as string;

		// Should contain the description and extracted text
		expect(text).toContain("diagram");
		expect(text).toContain("API Server");
		expect(text).toContain("boxes");
		expect(inputType).toBe("document");
	});

	test("should store text embedding as text_dense vector", async () => {
		const { deps, mocks } = createMockDeps();

		await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		// Text plus independent Voyage-primary and Cohere-parallel image vectors.
		expect(mocks.upsertNamedVector).toHaveBeenCalledTimes(3);

		// First call: text_dense
		const textCall = mocks.upsertNamedVector.mock.calls[0]!;
		expect(textCall[0]).toBe(TEST_DOC_ID); // pointId
		expect(textCall[1]).toBe("text_dense"); // vectorName
		expect(textCall[2]).toEqual([0.1, 0.2, 0.3, 0.4]); // vector
		expect((textCall[3] as Record<string, unknown>)["modality"]).toBe("image");
		const sparseVector = textCall[4] as
			| { indices: readonly number[]; values: readonly number[] }
			| undefined;
		expect(sparseVector?.indices.length).toBeGreaterThan(0);
		expect(sparseVector?.values.length).toBe(sparseVector?.indices.length);
	});

	test("should generate and store image embedding as image_dense vector", async () => {
		const { deps, mocks } = createMockDeps();

		await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.embedImage).toHaveBeenCalledTimes(1);
		expect(mocks.voyageEmbedImage).toHaveBeenCalledTimes(1);

		const voyageImageCall = mocks.upsertNamedVector.mock.calls[1]!;
		expect(voyageImageCall[1]).toBe("image_dense_voyage_mm35");
		expect(voyageImageCall[2]).toEqual([0.9, 0.8, 0.7, 0.6]);

		// Third call to upsertNamedVector: Cohere parallel image_dense
		const imageCall = mocks.upsertNamedVector.mock.calls[2]!;
		expect(imageCall[0]).toBe(TEST_DOC_ID);
		expect(imageCall[1]).toBe("image_dense");
		expect(imageCall[2]).toEqual([0.5, 0.6, 0.7, 0.8]);
		const payload = imageCall[3] as Record<string, unknown>;
		expect(payload["modality"]).toBe("image");
		expect(payload["imageType"]).toBe("diagram");
		expect(imageCall[4]).toBeUndefined();
	});

	test("should update document modality metadata", async () => {
		const { deps, mocks } = createMockDeps();

		await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.updateModalityMetadata).toHaveBeenCalledTimes(1);
		const args = mocks.updateModalityMetadata.mock.calls[0]!;
		expect(args[0]).toBe(TEST_DOC_ID);
		const meta = args[1] as Record<string, unknown>;
		expect(meta["modality"]).toBe("image");
		expect(meta["format"]).toBe("jpeg");
		expect(meta["description"]).toContain("diagram");
	});

	test("should update document content with combined text", async () => {
		const { deps, mocks } = createMockDeps();

		await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(mocks.updateContent).toHaveBeenCalledTimes(1);
		const args = mocks.updateContent.mock.calls[0]!;
		expect(args[0]).toBe(TEST_DOC_ID);
		// Content should include description, extracted text, and objects
		const content = args[1] as string;
		expect(content).toContain("diagram");
		expect(content).toContain("API Server");
		expect(content).toContain("boxes");
		// Summary should be just the description
		const summary = args[2] as string;
		expect(summary).toContain("diagram");
	});

	// -------------------------------------------------------------------------
	// Custom MIME Type
	// -------------------------------------------------------------------------

	test("should use provided mimeType over content-type header", async () => {
		const { deps, mocks } = createMockDeps();

		await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				mimeType: "image/png",
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		const args = mocks.analyzeImage.mock.calls[0]!;
		expect(args[1]).toBe("image/png");
	});

	// -------------------------------------------------------------------------
	// Error Handling
	// -------------------------------------------------------------------------

	test("should throw when image download fails", async () => {
		setFetchMock(mock(() => Promise.resolve(new Response("Not Found", { status: 404 }))));

		const { deps } = createMockDeps();

		await expect(
			executeImageProcessWithDeps(
				{
					documentId: TEST_DOC_ID,
					imageUrl: TEST_IMAGE_URL,
					correlationId: TEST_CORRELATION_ID,
				},
				deps,
			),
		).rejects.toThrow("Failed to download image");
	});

	test("should throw when URL returns non-image content", async () => {
		setFetchMock(
			mock(() =>
				Promise.resolve(
					new Response("<html></html>", {
						status: 200,
						headers: { "Content-Type": "text/html" },
					}),
				),
			),
		);

		const { deps } = createMockDeps();

		await expect(
			executeImageProcessWithDeps(
				{
					documentId: TEST_DOC_ID,
					imageUrl: TEST_IMAGE_URL,
					correlationId: TEST_CORRELATION_ID,
				},
				deps,
			),
		).rejects.toThrow("did not return an image");
	});

	test("should throw when vision analysis fails", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.analyzeImage as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				err({
					code: "GEMINI_VISION_ERROR" as const,
					message: "Content was blocked",
				}),
			),
		);

		await expect(
			executeImageProcessWithDeps(
				{
					documentId: TEST_DOC_ID,
					imageUrl: TEST_IMAGE_URL,
					correlationId: TEST_CORRELATION_ID,
				},
				deps,
			),
		).rejects.toThrow("Vision analysis failed");
	});

	test("should still succeed when text embedding fails", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.embedWithInputType as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				err({
					code: "EMBEDDING_ERROR" as const,
					message: "Embedding service unavailable",
					model: "voyage-4-large",
				}),
			),
		);

		const result = await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.hasTextEmbedding).toBe(false);
		expect(result.hasImageEmbedding).toBe(true); // Image embedding still works
	});

	test("keeps Voyage primary available and queues Cohere when the parallel lane fails", async () => {
		const { deps, mocks } = createMockDeps();
		const enqueueImageEmbeddingBackfill = mock(async () => undefined);
		(mocks.embedImage as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				err({
					code: "COHERE_EMBEDDING_ERROR" as const,
					message: "Cohere service unavailable",
				}),
			),
		);

		const result = await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			{ ...deps, enqueueImageEmbeddingBackfill },
		);

		expect(result.hasTextEmbedding).toBe(true);
		expect(result.hasImageEmbedding).toBe(true);
		expect(enqueueImageEmbeddingBackfill).toHaveBeenCalledWith(
			expect.objectContaining({
				target: "cohere",
				documentId: TEST_DOC_ID,
				pointId: TEST_DOC_ID,
				source: { kind: "url", url: TEST_IMAGE_URL },
				contentType: "image/jpeg",
			}),
		);
	});

	// -------------------------------------------------------------------------
	// Edge Cases
	// -------------------------------------------------------------------------

	test("should handle description without extracted text", async () => {
		const { deps, mocks } = createMockDeps();
		(mocks.analyzeImage as ReturnType<typeof mock>).mockImplementation(() =>
			Promise.resolve(
				ok(
					makeVisionResult({
						description: {
							description: "A landscape photo of mountains at sunset",
							objects: ["mountains", "sunset", "sky"],
							imageType: "photo",
							extractedText: undefined,
							layout: undefined,
							dominantColors: ["orange", "purple", "dark blue"],
						},
					}),
				),
			),
		);

		const result = await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			deps,
		);

		expect(result.hasExtractedText).toBe(false);
		expect(result.description).toContain("landscape");

		// Text embedding should still be called with description + objects
		const embedArgs = mocks.embedWithInputType.mock.calls[0]!;
		const text = embedArgs[0] as string;
		expect(text).toContain("landscape");
		expect(text).toContain("mountains");
		expect(text).not.toContain("Extracted text");
	});

	test("should handle description with empty objects array", async () => {
		const { deps } = createMockDeps();

		// Need to create new deps with the overridden mock
		const analyzeOverride = mock(() =>
			Promise.resolve(
				ok(
					makeVisionResult({
						description: {
							description: "A blank white image",
							objects: [],
							imageType: "other",
							extractedText: undefined,
							layout: undefined,
							dominantColors: ["white"],
						},
					}),
				),
			),
		);

		const overriddenDeps: ImageProcessDeps = {
			...deps,
			geminiVision: {
				analyzeImage: analyzeOverride,
				analyzeImageFromUrl: mock(),
				getModel: () => "gemini-2.5-flash",
			} as unknown as GeminiVisionClient,
		};

		const result = await executeImageProcessWithDeps(
			{
				documentId: TEST_DOC_ID,
				imageUrl: TEST_IMAGE_URL,
				correlationId: TEST_CORRELATION_ID,
			},
			overriddenDeps,
		);

		expect(result.objectCount).toBe(0);
		expect(result.hasExtractedText).toBe(false);
	});
});
