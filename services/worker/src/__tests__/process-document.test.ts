/**
 * Process Document Pipeline Tests
 *
 * Unit tests for the document processing pipeline with dependency injection.
 * Tests the executeDocumentProcessWithDeps function and helper functions.
 */

import { describe, expect, mock, test } from "bun:test";
import type { BlockType, ParseChunk } from "@my-second-brain/clients/reducto";
import { DEFAULT_CHUNK_SIZE, estimateTokenCount } from "@my-second-brain/domain";
import { err, ok } from "@my-second-brain/shared/result";
import {
	analyzeBlocks,
	buildTextChunks,
	detectDocumentFormat,
	executeDocumentProcessWithDeps,
	fetchReaderRawSourceUrl,
	persistTerminalDocumentProcessFailure,
	resolveDocumentInputForDocling,
	resolveDocumentInputForReducto,
	selectDocumentParserKind,
	toDocumentProcessBookSourceFailure,
	toDocumentProcessWorkflowError,
} from "../inngest/functions/process-document.ts";
import type { DocumentProcessDeps } from "../inngest/functions/process-document.ts";
import { toUUID } from "../utils/ids.ts";

// =============================================================================
// Test Fixtures
// =============================================================================

function makeBlock(
	overrides?: Partial<{
		type: BlockType;
		content: string;
		image_url: string;
		bbox: { left: number; top: number; width: number; height: number; page: number };
	}>,
) {
	return {
		type: (overrides?.type ?? "Text") as BlockType,
		content: overrides?.content ?? "Sample paragraph text.",
		...(overrides?.image_url !== undefined && { image_url: overrides.image_url }),
		...(overrides?.bbox !== undefined && { bbox: overrides.bbox }),
	};
}

function makeChunk(
	overrides?: Partial<{
		content: string;
		embed: string;
		blocks: ReturnType<typeof makeBlock>[];
	}>,
): ParseChunk {
	return {
		content: overrides?.content ?? "Sample paragraph text.",
		...(overrides?.embed !== undefined && { embed: overrides.embed }),
		blocks: overrides?.blocks ?? [makeBlock()],
	};
}

function makeReaderListResponse(rawSourceUrl: string | null) {
	const now = "2026-01-01T00:00:00Z";
	return {
		count: 1,
		nextPageCursor: null,
		results: [
			{
				id: "doc_reader_pdf",
				url: "https://read.readwise.io/read/doc_reader_pdf",
				title: "Reader PDF",
				author: null,
				source: null,
				category: "pdf",
				location: "new",
				tags: {},
				site_name: null,
				word_count: null,
				created_at: now,
				updated_at: now,
				published_date: null,
				summary: null,
				image_url: null,
				source_url: null,
				raw_source_url: rawSourceUrl,
				content: null,
				html_content: null,
				reading_progress: 0,
				first_opened_at: null,
				last_opened_at: null,
				saved_at: now,
				last_moved_at: now,
				notes: null,
				parent_id: null,
			},
		],
	};
}

function createMockDeps(overrides?: Partial<DocumentProcessDeps>): DocumentProcessDeps {
	return {
		documentParser: overrides?.documentParser ?? {
			parseUrl: mock(() =>
				Promise.resolve(
					ok({
						jobId: "job_test",
						durationSec: 1.5,
						pageCount: 3,
						chunks: [
							makeChunk({
								content: "Introduction paragraph.",
								blocks: [
									makeBlock({
										content: "Introduction paragraph.",
										bbox: { left: 0, top: 0, width: 400, height: 50, page: 1 },
									}),
								],
							}),
							makeChunk({
								content: "| A | B |\n|---|---|\n| 1 | 2 |",
								blocks: [
									makeBlock({
										type: "Table",
										content: "| A | B |\n|---|---|\n| 1 | 2 |",
										bbox: { left: 0, top: 100, width: 400, height: 200, page: 1 },
									}),
								],
							}),
							makeChunk({
								content: "Figure 1: System architecture",
								blocks: [
									makeBlock({
										type: "Figure",
										content: "Figure 1: System architecture",
										image_url: "https://images.reducto.ai/fig1.png",
										bbox: { left: 50, top: 300, width: 500, height: 400, page: 2 },
									}),
								],
							}),
						],
					}),
				),
			),
			parseUrlAsync: mock(() =>
				Promise.resolve(
					ok({
						jobId: "job_async",
						durationSec: 5.0,
						pageCount: 100,
						chunks: [makeChunk()],
					}),
				),
			),
		},
		embeddingClient: overrides?.embeddingClient ?? {
			embedBatch: mock(() =>
				Promise.resolve(
					ok({
						embeddings: [
							{ vector: new Array(1024).fill(0.1) },
							{ vector: new Array(1024).fill(0.2) },
							{ vector: new Array(1024).fill(0.3) },
						],
						model: "voyage-4-large",
						totalTokens: 150,
					}),
				),
			),
			getDefaultDimensions: () => 1024,
			getModel: () => "voyage-4-large",
		},
		cohereEmbedding: overrides?.cohereEmbedding ?? {
			embedImage: mock(() =>
				Promise.resolve(
					ok({
						vector: new Array(1536).fill(0.5),
						model: "embed-v4.0",
						dimensions: 1536,
					}),
				),
			),
		},
		vectorStore: overrides?.vectorStore ?? {
			upsertNamedVectors: mock(() => Promise.resolve(ok(undefined))),
		},
		documentRepo: overrides?.documentRepo ?? {
			updateModalityMetadata: mock(() => Promise.resolve(ok(undefined))),
		},
		...(overrides?.assetStorage !== undefined && { assetStorage: overrides.assetStorage }),
		...(overrides?.sourceAssetRepo !== undefined && { sourceAssetRepo: overrides.sourceAssetRepo }),
		...(overrides?.enqueueImageEmbeddingBackfill !== undefined && {
			enqueueImageEmbeddingBackfill: overrides.enqueueImageEmbeddingBackfill,
		}),
		...(overrides?.visionAnalyzer !== undefined && { visionAnalyzer: overrides.visionAnalyzer }),
		...(overrides?.visionModel !== undefined && { visionModel: overrides.visionModel }),
		...(overrides?.tableVisionAnalyzer !== undefined && {
			tableVisionAnalyzer: overrides.tableVisionAnalyzer,
		}),
		...(overrides?.repairDoclingTables !== undefined && {
			repairDoclingTables: overrides.repairDoclingTables,
		}),
	};
}

// =============================================================================
// Helper Function Tests
// =============================================================================

describe("toDocumentProcessWorkflowError", () => {
	test("marks Reducto authentication failures as non-retriable", () => {
		const error = toDocumentProcessWorkflowError({
			code: "REDUCTO_AUTH_ERROR",
			message: "Reducto API authentication failed. Check your REDUCTO_API_KEY.",
		});

		expect(error.name).toBe("NonRetriableError");
		expect(error.message).toBe(
			"Document processing failed: Reducto API authentication failed. Check your REDUCTO_API_KEY.",
		);
	});

	test("keeps transient provider failures retriable", () => {
		for (const code of ["REDUCTO_RATE_LIMIT", "REDUCTO_TIMEOUT", "NETWORK_ERROR"]) {
			const error = toDocumentProcessWorkflowError({ code, message: `${code} failure` });

			expect(error.name).toBe("Error");
			expect(error.message).toBe(`Document processing failed: ${code} failure`);
		}
	});
});

describe("toDocumentProcessBookSourceFailure", () => {
	test("persists Reducto authentication failures as terminal", () => {
		expect(
			toDocumentProcessBookSourceFailure({
				code: "REDUCTO_AUTH_ERROR",
				message: "Authentication failed.",
			}),
		).toEqual({ status: "failed", error: "Authentication failed.", retryable: false });
	});

	test("persists transient processing failures as retryable", () => {
		expect(
			toDocumentProcessBookSourceFailure({
				code: "REDUCTO_TIMEOUT",
				message: "Timed out.",
			}),
		).toEqual({ status: "failed", error: "Timed out.", retryable: true });
	});
});

describe("persistTerminalDocumentProcessFailure", () => {
	test("persists Reducto authentication failures in the document lifecycle", async () => {
		const updateProcessingStatus = mock(async () => ok({ id: "doc-1" }));

		await persistTerminalDocumentProcessFailure(
			"doc-1",
			{ code: "REDUCTO_AUTH_ERROR", message: "Authentication failed." },
			{ updateProcessingStatus },
		);

		expect(updateProcessingStatus).toHaveBeenCalledWith(
			"doc-1",
			"failed",
			"REDUCTO_AUTH_ERROR: Document processing failed: Authentication failed.",
		);
	});

	test("leaves retriable failures under Inngest retry ownership", async () => {
		const updateProcessingStatus = mock(async () => ok({ id: "doc-1" }));

		await persistTerminalDocumentProcessFailure(
			"doc-1",
			{ code: "REDUCTO_TIMEOUT", message: "Timed out." },
			{ updateProcessingStatus },
		);

		expect(updateProcessingStatus).not.toHaveBeenCalled();
	});

	test("keeps the workflow retriable when failure persistence fails", async () => {
		const updateProcessingStatus = mock(async () =>
			err({ code: "DB_ERROR", message: "database unavailable" }),
		);

		await expect(
			persistTerminalDocumentProcessFailure(
				"doc-1",
				{ code: "REDUCTO_AUTH_ERROR", message: "Authentication failed." },
				{ updateProcessingStatus },
			),
		).rejects.toThrow(
			"Failed to persist terminal document-processing failure for doc-1: database unavailable",
		);
	});
});

describe("detectDocumentFormat", () => {
	test("should detect PDF format", () => {
		expect(detectDocumentFormat("https://example.com/doc.pdf")).toBe("pdf");
	});

	test("should detect DOCX format", () => {
		expect(detectDocumentFormat("https://example.com/doc.docx")).toBe("docx");
	});

	test("should detect PPTX format", () => {
		expect(detectDocumentFormat("https://example.com/slides.pptx")).toBe("pptx");
	});

	test("should detect format with query parameters", () => {
		expect(detectDocumentFormat("https://example.com/doc.docx?token=abc")).toBe("docx");
	});

	test("should default to PDF for unknown extensions", () => {
		expect(detectDocumentFormat("https://example.com/document")).toBe("pdf");
	});

	test("should be case-insensitive", () => {
		expect(detectDocumentFormat("https://example.com/DOC.PPTX")).toBe("pptx");
	});
});

describe("selectDocumentParserKind", () => {
	test("keeps Reducto as the safe default", () => {
		expect(selectDocumentParserKind(undefined, "pdf")).toBe("reducto");
		expect(selectDocumentParserKind("unknown", "pdf")).toBe("reducto");
	});

	test("routes only PDFs to PaddleOCR", () => {
		expect(selectDocumentParserKind("paddleocr", "pdf")).toBe("paddleocr");
		expect(selectDocumentParserKind("paddleocr", "docx")).toBe("reducto");
		expect(selectDocumentParserKind("paddleocr", "pptx")).toBe("reducto");
	});

	test("retains Docling's existing Office support", () => {
		expect(selectDocumentParserKind("docling", "docx")).toBe("docling");
		expect(selectDocumentParserKind("docling", "pptx")).toBe("docling");
	});
});

describe("resolveDocumentInputForReducto", () => {
	test("uses temporary Reader raw_source_url when available", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = mock((url: string | URL | Request) => {
			const urlStr = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
			expect(urlStr).toBe(
				"https://readwise.io/api/v3/list/?id=doc_reader_pdf&withRawSourceUrl=true&pageSize=1",
			);
			return Promise.resolve(
				Response.json(
					makeReaderListResponse("https://s3.amazonaws.com/readwise-reader/source.pdf?sig=1"),
				),
			);
		}) as unknown as typeof globalThis.fetch;
		const upload = mock(() => Promise.resolve(ok({ fileId: "reducto://unused.pdf" })));

		try {
			const result = await resolveDocumentInputForReducto({
				documentId: "doc_reader_pdf",
				documentUrl: "https://readwise.io/reader/document_raw_content/123",
				format: "pdf",
				readwiseToken: "reader-token",
				reductoClient: { upload },
			});

			expect(result).toEqual(ok("https://s3.amazonaws.com/readwise-reader/source.pdf?sig=1"));
			expect(upload).not.toHaveBeenCalled();
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test("downloads protected Reader raw content and uploads it to Reducto", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = mock((url: string | URL | Request) => {
			const urlStr = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
			if (urlStr.startsWith("https://readwise.io/api/v3/list/")) {
				return Promise.resolve(Response.json(makeReaderListResponse(null)));
			}
			expect(urlStr).toBe("https://readwise.io/reader/document_raw_content/123");
			return Promise.resolve(
				new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
					status: 200,
					headers: {
						"Content-Type": "application/pdf",
						"Content-Disposition": 'attachment; filename="source.pdf"',
					},
				}),
			);
		}) as unknown as typeof globalThis.fetch;
		const upload = mock(() => Promise.resolve(ok({ fileId: "reducto://source.pdf" })));

		try {
			const result = await resolveDocumentInputForReducto({
				documentId: "doc_reader_pdf",
				documentUrl: "https://readwise.io/reader/document_raw_content/123",
				format: "pdf",
				readwiseToken: "reader-token",
				reductoClient: { upload },
			});

			expect(result).toEqual(ok("reducto://source.pdf"));
			expect(upload).toHaveBeenCalledTimes(1);
			const uploadArgs = upload.mock.calls[0] as unknown as [
				{ fileName: string; contentType: string; data: ArrayBuffer },
			];
			expect(uploadArgs[0].fileName).toBe("source.pdf");
			expect(uploadArgs[0].contentType).toBe("application/pdf");
			expect(uploadArgs[0].data.byteLength).toBe(4);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test("returns public document URLs unchanged", async () => {
		const upload = mock(() => Promise.resolve(ok({ fileId: "reducto://unused.pdf" })));

		const result = await resolveDocumentInputForReducto({
			documentId: "doc_public_pdf",
			documentUrl: "https://example.com/source.pdf",
			format: "pdf",
			reductoClient: { upload },
		});

		expect(result).toEqual(ok("https://example.com/source.pdf"));
		expect(upload).not.toHaveBeenCalled();
	});
});

describe("resolveDocumentInputForDocling", () => {
	test("downloads public document URLs into the internal parser boundary", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = mock((url: string | URL | Request) => {
			const urlStr = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
			expect(urlStr).toBe("https://example.com/source.pdf");
			return Promise.resolve(
				new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
					status: 200,
					headers: {
						"Content-Type": "application/pdf",
						"Content-Disposition": 'attachment; filename="source.pdf"',
					},
				}),
			);
		}) as unknown as typeof globalThis.fetch;

		try {
			const result = await resolveDocumentInputForDocling({
				documentId: "doc_public_pdf",
				documentUrl: "https://example.com/source.pdf",
				format: "pdf",
			});

			expect(result.ok).toBe(true);
			if (!result.ok || result.value.kind !== "file") return;
			expect(result.value).toMatchObject({
				filename: "source.pdf",
				contentType: "application/pdf",
			});
			expect(result.value.bytes).toEqual(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test("downloads the temporary Reader raw source into the internal parser boundary", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = mock((url: string | URL | Request) => {
			const urlStr = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
			if (urlStr.startsWith("https://readwise.io/api/v3/list/")) {
				return Promise.resolve(
					Response.json(
						makeReaderListResponse("https://s3.amazonaws.com/readwise-reader/source.pdf?sig=1"),
					),
				);
			}
			expect(urlStr).toBe("https://s3.amazonaws.com/readwise-reader/source.pdf?sig=1");
			return Promise.resolve(
				new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
					status: 200,
					headers: {
						"Content-Type": "application/pdf",
						"Content-Disposition": 'attachment; filename="source.pdf"',
					},
				}),
			);
		}) as unknown as typeof globalThis.fetch;

		try {
			const result = await resolveDocumentInputForDocling({
				documentId: "doc_reader_pdf",
				documentUrl: "https://readwise.io/reader/document_raw_content/123",
				format: "pdf",
				readwiseToken: "reader-token",
			});

			expect(result.ok).toBe(true);
			if (!result.ok) return;
			expect(result.value).toMatchObject({
				kind: "file",
				filename: "source.pdf",
				contentType: "application/pdf",
			});
			if (result.value.kind === "file") expect(result.value.bytes.byteLength).toBe(4);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test("falls back to the authenticated Reader endpoint when the temporary URL fails", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = mock((url: string | URL | Request) => {
			const urlStr = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
			if (urlStr.startsWith("https://readwise.io/api/v3/list/")) {
				return Promise.resolve(
					Response.json(
						makeReaderListResponse("https://s3.amazonaws.com/readwise-reader/source.pdf?sig=1"),
					),
				);
			}
			if (urlStr.startsWith("https://s3.amazonaws.com/")) {
				return Promise.resolve(new Response(null, { status: 503 }));
			}
			expect(urlStr).toBe("https://readwise.io/reader/document_raw_content/123");
			return Promise.resolve(
				new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
					status: 200,
					headers: { "Content-Type": "application/pdf" },
				}),
			);
		}) as unknown as typeof globalThis.fetch;

		try {
			const result = await resolveDocumentInputForDocling({
				documentId: "doc_reader_pdf",
				documentUrl: "https://readwise.io/reader/document_raw_content/123",
				format: "pdf",
				readwiseToken: "reader-token",
			});

			expect(result.ok).toBe(true);
			if (!result.ok || result.value.kind !== "file") return;
			expect(result.value.bytes.byteLength).toBe(4);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});
});

describe("fetchReaderRawSourceUrl", () => {
	for (const [status, retryable] of [
		[401, false],
		[429, true],
		[500, true],
	] as const) {
		test(`classifies HTTP ${status} as ${retryable ? "retriable" : "permanent"}`, async () => {
			const originalFetch = globalThis.fetch;
			globalThis.fetch = mock(() =>
				Promise.resolve(new Response(null, { status })),
			) as unknown as typeof globalThis.fetch;

			try {
				const result = await fetchReaderRawSourceUrl({
					documentId: "reader-epub-status-test",
					readwiseToken: "reader-token",
				});

				expect(result).toMatchObject({
					ok: false,
					error: {
						code: "DOCUMENT_SOURCE_AUTH_ERROR",
						retryable,
					},
				});
			} finally {
				globalThis.fetch = originalFetch;
			}
		});
	}
});

describe("analyzeBlocks", () => {
	test("should detect tables in chunks", () => {
		const chunks: ParseChunk[] = [
			makeChunk({
				blocks: [makeBlock({ type: "Table", content: "| A | B |" })],
			}),
		];

		const result = analyzeBlocks(chunks);

		expect(result.hasTables).toBe(true);
		expect(result.hasCharts).toBe(false);
		expect(result.figureBlocks).toHaveLength(0);
		expect(result.tableBlocks).toHaveLength(1);
		expect(result.visualBlocks).toHaveLength(1);
	});

	test("should detect figures in chunks", () => {
		const chunks: ParseChunk[] = [
			makeChunk({
				blocks: [
					makeBlock({
						type: "Figure",
						content: "Architecture diagram",
						image_url: "https://example.com/fig.png",
						bbox: { left: 0, top: 0, width: 100, height: 100, page: 1 },
					}),
				],
			}),
		];

		const result = analyzeBlocks(chunks);

		expect(result.hasTables).toBe(false);
		expect(result.hasCharts).toBe(true);
		expect(result.figureBlocks).toHaveLength(1);
		expect(result.figureBlocks[0]?.imageUrl).toBe("https://example.com/fig.png");
		expect(result.figureBlocks[0]?.pageNumber).toBe(1);
		expect(result.visualBlocks[0]?.assetType).toBe("figure");
	});

	test("should detect both tables and figures", () => {
		const chunks: ParseChunk[] = [
			makeChunk({
				blocks: [
					makeBlock({ type: "Table", content: "| A | B |" }),
					makeBlock({
						type: "Figure",
						content: "Chart",
						image_url: "https://example.com/chart.png",
					}),
				],
			}),
		];

		const result = analyzeBlocks(chunks);

		expect(result.hasTables).toBe(true);
		expect(result.hasCharts).toBe(true);
		expect(result.visualBlocks.map((block) => block.assetType)).toEqual(["table", "figure"]);
	});

	test("should handle empty chunks", () => {
		const result = analyzeBlocks([]);

		expect(result.hasTables).toBe(false);
		expect(result.hasCharts).toBe(false);
		expect(result.figureBlocks).toHaveLength(0);
	});
});

describe("buildTextChunks", () => {
	test("should build chunks from parsed document", async () => {
		const chunks: ParseChunk[] = [
			makeChunk({ content: "First paragraph." }),
			makeChunk({ content: "Second paragraph." }),
		];

		const result = await buildTextChunks(chunks, "doc_123");

		expect(result).toHaveLength(2);
		expect(result[0]?.id).toBe(await toUUID("doc_123_doc_0"));
		expect(result[0]?.text).toBe("First paragraph.");
		expect(result[0]?.index).toBe(0);
		expect(result[0]?.tokenCount).toBe(estimateTokenCount("First paragraph."));
		expect(result[1]?.id).toBe(await toUUID("doc_123_doc_1"));
		expect(result[1]?.text).toBe("Second paragraph.");
		expect(result[1]?.index).toBe(1);
	});

	test("should prefer embed text over content when available", async () => {
		const chunks: ParseChunk[] = [
			makeChunk({
				content: "Full content with tables and headers",
				embed: "Optimized embedding text",
			}),
		];

		const result = await buildTextChunks(chunks, "doc_123");

		expect(result).toHaveLength(1);
		expect(result[0]?.text).toBe("Optimized embedding text");
	});

	test("should skip empty chunks", async () => {
		const chunks: ParseChunk[] = [
			makeChunk({ content: "Non-empty content." }),
			makeChunk({ content: "   " }),
			makeChunk({ content: "" }),
		];

		const result = await buildTextChunks(chunks, "doc_123");

		expect(result).toHaveLength(1);
		expect(result[0]?.text).toBe("Non-empty content.");
	});

	test("should extract page numbers from blocks", async () => {
		const chunks: ParseChunk[] = [
			makeChunk({
				content: "Content on page 3.",
				blocks: [
					makeBlock({
						bbox: { left: 0, top: 0, width: 100, height: 50, page: 3 },
					}),
				],
			}),
		];

		const result = await buildTextChunks(chunks, "doc_123");

		expect(result).toHaveLength(1);
		expect(result[0]?.pageNumber).toBe(3);
	});

	test("should collect unique block types", async () => {
		const chunks: ParseChunk[] = [
			makeChunk({
				content: "Mixed content.",
				blocks: [
					makeBlock({ type: "Text" }),
					makeBlock({ type: "Table" }),
					makeBlock({ type: "Text" }),
				],
			}),
		];

		const result = await buildTextChunks(chunks, "doc_123");

		expect(result).toHaveLength(1);
		expect(result[0]?.blockTypes).toEqual(["Text", "Table"]);
	});

	test("should handle empty input", async () => {
		const result = await buildTextChunks([], "doc_123");
		expect(result).toHaveLength(0);
	});
});

// =============================================================================
// Pipeline Tests
// =============================================================================

describe("executeDocumentProcessWithDeps", () => {
	test("persists grounded Docling table-repair diagnostics", async () => {
		const updateModalityMetadata = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			documentParser: {
				parse: mock(() =>
					Promise.resolve(
						ok({
							provider: "docling" as const,
							providerVersion: "docling-test",
							jobId: "docling-table-task",
							durationSec: 1,
							pageCount: 1,
							chunks: [
								{
									content: "Revenue 2026 $10m\nEBITDA 2026 $4m\nGrowth 2026 25%",
									blocks: [],
								},
							],
							pages: [
								{
									page: 1,
									width: 1_000,
									height: 1_000,
									text: "Revenue 2026 $10m\nEBITDA 2026 $4m\nGrowth 2026 25%",
									image: {
										kind: "inline" as const,
										bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
										contentType: "image/png",
									},
								},
							],
						}),
					),
				),
				parseUrl: mock(() => Promise.resolve(err({ code: "UNEXPECTED", message: "legacy" }))),
			},
			tableVisionAnalyzer: {
				analyzePage: mock(() =>
					Promise.resolve(
						ok({
							model: "vision-test",
							finishReason: "stop",
							promptTokens: 10,
							completionTokens: 20,
							totalTokens: 30,
							response: {
								tables: [
									{
										title: "Revenue",
										bbox: { left: 0.1, top: 0.1, width: 0.8, height: 0.3 },
										rowCount: 1,
										columnCount: 3,
										cells: ["Revenue", "2026", "$10m"].map((text, column) => ({
											text,
											rowStart: 0,
											rowEnd: 1,
											columnStart: column,
											columnEnd: column + 1,
											columnHeader: true,
											rowHeader: false,
										})),
										confidence: 0.95,
									},
								],
								abstentionReason: "",
							},
						}),
					),
				),
			},
			repairDoclingTables: true,
			visionModel: "vision-test",
			documentRepo: { updateModalityMetadata },
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_table_repair",
				documentUrl: "https://example.com/report.pdf",
				correlationId: "corr_table_repair",
			},
			deps,
		);
		expect(result.ok).toBe(true);
		expect(result.ok && result.value.hasTables).toBe(true);
		const updateArgs = updateModalityMetadata.mock.calls[0] as unknown as [
			unknown,
			unknown,
			Record<string, unknown>,
		];
		const metadata = updateArgs[2];
		expect(metadata["documentParser"]).toMatchObject({
			tableRepair: { acceptedTables: 1, totalTokens: 30 },
		});
	});

	test("adds existing vision-pipeline descriptions to Docling figure retrieval text", async () => {
		const embedBatch = mock((texts: readonly string[]) =>
			Promise.resolve(
				ok({
					embeddings: texts.map(() => ({ vector: new Array(1024).fill(0.1) })),
					model: "voyage-4-large",
					totalTokens: 20,
				}),
			),
		);
		const parse = mock(() =>
			Promise.resolve(
				ok({
					provider: "docling" as const,
					providerVersion: "docling-serve-v1.30.0",
					jobId: "docling-task",
					durationSec: 2,
					pageCount: 1,
					chunks: [
						{
							content: "Figure 1",
							blocks: [
								{
									type: "Figure" as const,
									content: "Figure 1",
									image: {
										kind: "inline" as const,
										bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
										contentType: "image/png",
									},
								},
							],
						},
					],
				}),
			),
		);
		const deps = createMockDeps({
			documentParser: {
				parse,
				parseUrl: mock(() => Promise.resolve(err({ code: "UNEXPECTED", message: "legacy path" }))),
			},
			visionAnalyzer: {
				analyzeImage: mock(() =>
					Promise.resolve(
						ok({
							description: {
								description: "A rising revenue line chart.",
								extractedText: "Revenue 2026",
								objects: ["line chart", "revenue"],
								layout: "chart with labeled axes",
								imageType: "chart",
							},
						}),
					),
				),
			},
			visionModel: "google/gemini-test",
			embeddingClient: {
				embedBatch,
				getDefaultDimensions: () => 1024,
				getModel: () => "voyage-4-large",
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_docling_vision",
				documentUrl: "https://example.com/report.pdf",
				correlationId: "corr_docling_vision",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		const embeddedTexts = embedBatch.mock.calls.flatMap((call) => call[0]);
		expect(embeddedTexts.join("\n")).toContain("A rising revenue line chart.");
		expect(embeddedTexts.join("\n")).toContain("Revenue 2026");
	});

	test("should process document through full pipeline", async () => {
		// Mock fetch for image download (figure embedding)
		const originalFetch = globalThis.fetch;
		globalThis.fetch = mock((url: string | URL | Request) => {
			const urlStr = typeof url === "string" ? url : url instanceof URL ? url.toString() : url.url;
			if (urlStr.includes("images.reducto.ai")) {
				const imageData = new Uint8Array([0x89, 0x50, 0x4e, 0x47]); // PNG header
				return Promise.resolve(
					new Response(imageData, {
						status: 200,
						headers: { "Content-Type": "image/png" },
					}),
				);
			}
			return Promise.resolve(new Response("Not Found", { status: 404 }));
		}) as unknown as typeof globalThis.fetch;

		try {
			const deps = createMockDeps();
			const result = await executeDocumentProcessWithDeps(
				{
					documentId: "doc_abc",
					documentUrl: "https://example.com/report.pdf",
					correlationId: "corr_test",
				},
				deps,
			);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.documentId).toBe("doc_abc");
				expect(result.value.pageCount).toBe(3);
				expect(result.value.chunkCount).toBe(3); // 3 non-empty chunks
				expect(result.value.hasTables).toBe(true);
				expect(result.value.hasCharts).toBe(true);
				expect(result.value.hasTextEmbedding).toBe(true);
				expect(result.value.format).toBe("pdf");
				expect(result.value.durationMs).toBeGreaterThanOrEqual(0);
			}

			const parseMock = deps.documentParser.parseUrl as ReturnType<typeof mock>;
			expect(parseMock).toHaveBeenCalledWith(
				"https://example.com/report.pdf",
				expect.objectContaining({
					chunkMode: "variable",
					chunkSize: DEFAULT_CHUNK_SIZE,
					embeddingOptimized: true,
					summarizeFigures: true,
					tableFormat: "md",
					returnImages: ["figure", "table"],
				}),
			);

			// Verify embedding client was called
			const embedMock = deps.embeddingClient.embedBatch as ReturnType<typeof mock>;
			expect(embedMock).toHaveBeenCalled();

			// Verify vector store was called for text chunks
			const vectorMock = deps.vectorStore.upsertNamedVectors as ReturnType<typeof mock>;
			expect(vectorMock).toHaveBeenCalled();
			const textCall = vectorMock.mock.calls[0] as unknown as [
				Array<{
					vectors: Record<string, readonly number[]>;
					sparseVector?: { indices: readonly number[]; values: readonly number[] };
				}>,
			];
			expect(textCall[0][0]?.vectors).toHaveProperty("text_dense");
			expect(textCall[0][0]?.sparseVector?.indices.length).toBeGreaterThan(0);
			expect(textCall[0][0]?.sparseVector?.values.length).toBe(
				textCall[0][0]?.sparseVector?.indices.length,
			);

			// Verify document repo was updated
			const repoMock = deps.documentRepo.updateModalityMetadata as ReturnType<typeof mock>;
			expect(repoMock).toHaveBeenCalledTimes(1);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test("hands attached book text to canonical indexing while preserving imported highlights", async () => {
		const embedBatch = mock(() =>
			Promise.resolve(
				ok({
					embeddings: [{ vector: new Array(1024).fill(0.1) }],
					model: "voyage-4-large",
					totalTokens: 20,
				}),
			),
		);
		const updateModalityMetadata = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			documentParser: {
				parseUrl: mock(() =>
					Promise.resolve(
						ok({
							jobId: "job_book",
							durationSec: 1,
							pageCount: 200,
							chunks: [
								makeChunk({
									content: "# Part One\n\nComplete owned book text.",
									embed: "Embedding-optimized prose without its section heading.",
									blocks: [makeBlock({ content: "Complete owned book text." })],
								}),
							],
						}),
					),
				),
				parseUrlAsync: mock(() =>
					Promise.resolve(
						ok({
							jobId: "job_book_async",
							durationSec: 1,
							pageCount: 200,
							chunks: [],
						}),
					),
				),
			},
			embeddingClient: {
				embedBatch,
				getDefaultDimensions: () => 1024,
				getModel: () => "voyage-4-large",
			},
			documentRepo: {
				findById: mock(() =>
					Promise.resolve(
						ok({
							content: '"A user-selected passage."',
							modalityMetadata: {
								readwiseCategory: "books",
								readwiseHighlights: [
									{
										id: "highlight-1",
										text: "A user-selected passage.",
										rawText: null,
										note: null,
										startSec: null,
										location: 8,
										locationType: "page",
										url: null,
										highlightedAt: null,
										tags: [],
										origin: "user_highlight",
									},
								],
								bookSource: {
									fileUrl: "https://brain.example.com/uploads/book.pdf",
									fileName: "book.pdf",
									mimeType: "application/pdf",
									sizeBytes: 1024,
									format: "pdf",
									status: "processing",
									uploadedAt: "2026-07-01T00:00:00.000Z",
									updatedAt: "2026-07-01T00:00:00.000Z",
									processedAt: null,
									error: null,
									chapterCount: null,
									wordCount: null,
								},
							},
						}),
					),
				),
				updateModalityMetadata,
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "readwise_book_123",
				documentUrl: "https://brain.example.com/uploads/book.pdf",
				format: "pdf",
				canonicalTextIndex: true,
				correlationId: "corr_book",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.hasTextEmbedding).toBe(false);
		expect(result.value.totalEmbeddingTokens).toBe(0);
		expect(embedBatch).not.toHaveBeenCalled();

		const update = updateModalityMetadata.mock.calls[0] as unknown as [
			string,
			string,
			Record<string, unknown>,
			string,
		];
		expect(update[0]).toBe("readwise_book_123");
		expect(update[2]).toMatchObject({
			sourceCoverage: "full_book_source",
			bookSource: { status: "completed", error: null },
		});
		expect(update[3]).toContain("Complete owned book text.");
		expect(update[3]).toContain("# Part One");
		expect(update[3]).not.toContain("Embedding-optimized prose without its section heading.");
		expect(update[3]).toContain("> A user-selected passage.");
		expect(deps.documentParser.parseUrl).toHaveBeenCalledWith(
			"https://brain.example.com/uploads/book.pdf",
			expect.objectContaining({ embeddingOptimized: false }),
		);
	});

	test("should persist fetched Reducto visual assets before embedding them", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = mock(() =>
			Promise.resolve(
				new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
					status: 200,
					headers: { "Content-Type": "binary/octet-stream" },
				}),
			),
		) as unknown as typeof globalThis.fetch;

		const put = mock(() =>
			Promise.resolve(
				ok({
					storageKey: "documents/doc_visual/figure-0-abcd.png",
					contentType: "image/png",
					sizeBytes: 4,
					checksum: "abcd",
				}),
			),
		);
		const get = mock(() =>
			Promise.resolve(
				ok({
					bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
				}),
			),
		);
		const upsertAssets = mock(() => Promise.resolve(ok([])));

		try {
			const deps = createMockDeps({
				assetStorage: { put, get },
				sourceAssetRepo: { upsertAssets },
			});

			const result = await executeDocumentProcessWithDeps(
				{
					documentId: "doc_visual",
					documentUrl: "https://example.com/report.pdf",
					correlationId: "corr_visual",
				},
				deps,
			);

			expect(result.ok).toBe(true);
			expect(put).toHaveBeenCalledTimes(1);
			const putCalls = put.mock.calls as unknown as Array<[Record<string, unknown>]>;
			expect(putCalls[0]?.[0]).toMatchObject({
				documentId: "doc_visual",
				assetKind: "figure",
				index: 0,
				contentType: "image/png",
			});

			expect(upsertAssets).toHaveBeenCalledTimes(1);
			const upsertAssetCalls = upsertAssets.mock.calls as unknown as Array<
				[Array<Record<string, unknown>>]
			>;
			const assetRows = upsertAssetCalls[0]?.[0];
			expect(assetRows?.[0]).toMatchObject({
				id: await toUUID("doc_visual_asset_figure_0"),
				documentId: "doc_visual",
				assetType: "figure",
				storageKey: "documents/doc_visual/figure-0-abcd.png",
				contentType: "image/png",
				sizeBytes: 4,
				checksum: "abcd",
				provider: "reducto",
				providerAssetUrl: "https://images.reducto.ai/fig1.png",
			});

			const vectorMock = deps.vectorStore.upsertNamedVectors as ReturnType<typeof mock>;
			const imageCall = vectorMock.mock.calls.find((call) => {
				const points = call[0] as Array<{ vectors: Record<string, readonly number[]> }>;
				return points.some((point) => point.vectors["image_dense"] !== undefined);
			}) as
				| [
						Array<{
							id: string;
							vectors: Record<string, readonly number[]>;
							payload: Record<string, unknown>;
						}>,
				  ]
				| undefined;

			expect(imageCall).toBeDefined();
			expect(imageCall?.[0][0]?.id).toBe(await toUUID("doc_visual_asset_figure_0"));
			expect(imageCall?.[0][0]?.payload).toMatchObject({
				documentId: "doc_visual",
				assetId: await toUUID("doc_visual_asset_figure_0"),
				pointType: "figure",
				storageKey: "documents/doc_visual/figure-0-abcd.png",
			});
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test("should replace existing document-process vectors before upserting rerun output", async () => {
		const deleteByFilter = mock(() => Promise.resolve(ok(12)));
		const upsertNamedVectors = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			vectorStore: {
				deleteByFilter,
				upsertNamedVectors,
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_rerun",
				documentUrl: "https://example.com/report.pdf",
				correlationId: "corr_rerun",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		expect(deleteByFilter).toHaveBeenCalledTimes(1);
		expect(deleteByFilter).toHaveBeenCalledWith({
			documentId: "doc_rerun",
			pointType: ["raw_chunk", "figure", "table"],
		});
		expect(upsertNamedVectors).toHaveBeenCalled();
	});

	test("should fail rerun when replacing existing document-process vectors fails", async () => {
		const deleteByFilter = mock(() =>
			Promise.resolve(err({ code: "VECTOR_STORE_ERROR", message: "delete failed" })),
		);
		const upsertNamedVectors = mock(() => Promise.resolve(ok(undefined)));
		const deps = createMockDeps({
			vectorStore: {
				deleteByFilter,
				upsertNamedVectors,
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_rerun",
				documentUrl: "https://example.com/report.pdf",
				correlationId: "corr_rerun",
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("VECTOR_STORE_ERROR");
			expect(result.error.message).toContain("delete failed");
		}
		expect(upsertNamedVectors).not.toHaveBeenCalled();
	});

	test("should detect format from URL when not specified", async () => {
		const deps = createMockDeps({
			documentParser: {
				parseUrl: mock(() =>
					Promise.resolve(
						ok({
							jobId: "job_1",
							durationSec: 1.0,
							pageCount: 5,
							chunks: [makeChunk()],
						}),
					),
				),
				parseUrlAsync: mock(() =>
					Promise.resolve(
						ok({
							jobId: "job_async",
							durationSec: 1.0,
							pageCount: 5,
							chunks: [makeChunk()],
						}),
					),
				),
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_1",
				documentUrl: "https://example.com/slides.pptx",
				correlationId: "corr_1",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.format).toBe("pptx");
		}
	});

	test("should return error when parsing fails", async () => {
		const deps = createMockDeps({
			documentParser: {
				parseUrl: mock(() =>
					Promise.resolve(
						err({
							code: "REDUCTO_PARSE_ERROR",
							message: "Document is password-protected",
						}),
					),
				),
				parseUrlAsync: mock(() =>
					Promise.resolve(
						err({
							code: "REDUCTO_PARSE_ERROR",
							message: "Document is password-protected",
						}),
					),
				),
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_1",
				documentUrl: "https://example.com/locked.pdf",
				correlationId: "corr_1",
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("DOCUMENT_PARSING_ERROR");
			expect(result.error.message).toContain("password-protected");
		}
	});

	test("preserves Reducto authentication failures for workflow retry classification", async () => {
		const authFailure = err({
			code: "REDUCTO_AUTH_ERROR",
			message: "Reducto API authentication failed. Check your REDUCTO_API_KEY.",
		});
		const deps = createMockDeps({
			documentParser: {
				parseUrl: mock(() => Promise.resolve(authFailure)),
				parseUrlAsync: mock(() => Promise.resolve(authFailure)),
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_1",
				documentUrl: "https://example.com/document.pdf",
				correlationId: "corr_1",
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("REDUCTO_AUTH_ERROR");
			expect(toDocumentProcessWorkflowError(result.error).name).toBe("NonRetriableError");
		}
	});

	test("should return error when no content is extracted", async () => {
		const deps = createMockDeps({
			documentParser: {
				parseUrl: mock(() =>
					Promise.resolve(
						ok({
							jobId: "job_empty",
							durationSec: 0.5,
							pageCount: 1,
							chunks: [],
						}),
					),
				),
				parseUrlAsync: mock(() =>
					Promise.resolve(
						ok({
							jobId: "job_empty",
							durationSec: 0.5,
							pageCount: 1,
							chunks: [],
						}),
					),
				),
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_1",
				documentUrl: "https://example.com/empty.pdf",
				correlationId: "corr_1",
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("DOCUMENT_PARSING_ERROR");
			expect(result.error.message).toContain("No content extracted");
		}
	});

	test("should return error when embedding fails", async () => {
		const deps = createMockDeps({
			embeddingClient: {
				embedBatch: mock(() =>
					Promise.resolve(
						err({
							code: "EMBEDDING_ERROR",
							message: "Voyage API rate limit exceeded",
						}),
					),
				),
				getDefaultDimensions: () => 1024,
				getModel: () => "voyage-4-large",
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_1",
				documentUrl: "https://example.com/doc.pdf",
				correlationId: "corr_1",
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("EMBEDDING_ERROR");
		}
	});

	test("should return error when vector store fails", async () => {
		const deps = createMockDeps({
			vectorStore: {
				upsertNamedVectors: mock(() =>
					Promise.resolve(
						err({
							code: "VECTOR_STORE_ERROR",
							message: "Qdrant connection failed",
						}),
					),
				),
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_1",
				documentUrl: "https://example.com/doc.pdf",
				correlationId: "corr_1",
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("VECTOR_STORE_ERROR");
		}
	});

	test("should return error when document repo fails", async () => {
		const deps = createMockDeps({
			documentRepo: {
				updateModalityMetadata: mock(() =>
					Promise.resolve(
						err({
							code: "INGEST_DB_ERROR",
							message: "Postgres connection failed",
						}),
					),
				),
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_1",
				documentUrl: "https://example.com/doc.pdf",
				correlationId: "corr_1",
			},
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("INGEST_DB_ERROR");
		}
	});

	test("queues a durable backfill when a figure image embedding fails", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = mock(() =>
			Promise.resolve(
				new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
					status: 200,
					headers: { "Content-Type": "image/png" },
				}),
			),
		) as unknown as typeof globalThis.fetch;
		const enqueueImageEmbeddingBackfill = mock(async () => undefined);

		try {
			const deps = createMockDeps({
				cohereEmbedding: {
					embedImage: mock(async () =>
						err({ code: "COHERE_EMBEDDING_ERROR", message: "rate limited" }),
					),
				},
				enqueueImageEmbeddingBackfill,
			});
			const result = await executeDocumentProcessWithDeps(
				{
					documentId: "doc_1",
					documentUrl: "https://example.com/doc.pdf",
					correlationId: "corr_1",
				},
				deps,
			);

			expect(result.ok).toBe(true);
			expect(enqueueImageEmbeddingBackfill).toHaveBeenCalledWith(
				expect.objectContaining({
					documentId: "doc_1",
					pointPayload: expect.objectContaining({ pointType: "figure" }),
					contentType: "image/png",
				}),
			);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test("should continue processing if figure image download fails", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = mock(() => {
			return Promise.resolve(new Response("Not Found", { status: 404 }));
		}) as unknown as typeof globalThis.fetch;

		try {
			const deps = createMockDeps();
			const result = await executeDocumentProcessWithDeps(
				{
					documentId: "doc_1",
					documentUrl: "https://example.com/doc.pdf",
					correlationId: "corr_1",
				},
				deps,
			);

			expect(result.ok).toBe(true);
			if (result.ok) {
				// Should succeed but with no image embeddings
				expect(result.value.hasImageEmbeddings).toBe(false);
				expect(result.value.figureImageCount).toBe(0);
			}
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test("should handle document with only text blocks", async () => {
		const deps = createMockDeps({
			documentParser: {
				parseUrl: mock(() =>
					Promise.resolve(
						ok({
							jobId: "job_text_only",
							durationSec: 1.0,
							pageCount: 2,
							chunks: [
								makeChunk({ content: "Page 1 text." }),
								makeChunk({ content: "Page 2 text." }),
							],
						}),
					),
				),
				parseUrlAsync: mock(() =>
					Promise.resolve(
						ok({
							jobId: "job_async",
							durationSec: 1.0,
							pageCount: 2,
							chunks: [makeChunk()],
						}),
					),
				),
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_1",
				documentUrl: "https://example.com/text-only.pdf",
				correlationId: "corr_1",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.hasTables).toBe(false);
			expect(result.value.hasCharts).toBe(false);
			expect(result.value.hasImageEmbeddings).toBe(false);
			expect(result.value.chunkCount).toBe(2);
		}
	});

	test("should use explicit format when provided", async () => {
		const deps = createMockDeps({
			documentParser: {
				parseUrl: mock(() =>
					Promise.resolve(
						ok({
							jobId: "job_1",
							durationSec: 1.0,
							pageCount: 5,
							chunks: [makeChunk()],
						}),
					),
				),
				parseUrlAsync: mock(() =>
					Promise.resolve(
						ok({
							jobId: "job_async",
							durationSec: 1.0,
							pageCount: 5,
							chunks: [makeChunk()],
						}),
					),
				),
			},
		});

		const result = await executeDocumentProcessWithDeps(
			{
				documentId: "doc_1",
				documentUrl: "https://example.com/unknown-ext",
				format: "docx",
				correlationId: "corr_1",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.format).toBe("docx");
		}
	});
});
