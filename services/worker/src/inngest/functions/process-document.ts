/**
 * Process Document Function
 *
 * Inngest function that processes structured documents (PDF, DOCX, PPTX)
 * through a multi-step pipeline:
 * 1. Reducto parse → structured output (text blocks, tables, figures, headers)
 * 2. Build embedding-ready chunks preserving context (tables/figures near text)
 * 3. Voyage AI embed text chunks → Qdrant text_dense named vector
 * 4. For pages with figures/charts — Cohere Embed v4 page images → Qdrant image_dense
 * 5. Store document with modality='document' and DocumentMeta in Postgres
 */

import { createRequire } from "node:module";
import {
	appendImportedHighlightsAppendix,
	getImportedUserHighlights,
	resolveAiModelForTask,
} from "@my-second-brain/app";
import type {
	DocumentChunk,
	DocumentImageSource,
	DocumentParseResult,
	IDocumentParserClient,
} from "@my-second-brain/app/ports/document-parser";
import type { NamedVectorPoint } from "@my-second-brain/app/ports/vector-store";
import { type NewSourceAsset, createReductoDocumentParser } from "@my-second-brain/clients";
import { ReaderListResponseSchema } from "@my-second-brain/clients/readwise";
import type { ParseChunk } from "@my-second-brain/clients/reducto";
import {
	DEFAULT_CHUNK_SIZE,
	type DocumentMeta,
	type TokenCounter,
	estimateTokenCount,
	generateSparseVector,
	updateBookSourceAttachment,
} from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared/result";
import { NonRetriableError } from "inngest";
import type { IAssetStorage } from "../../assets/local-asset-storage.ts";
import { getWorkerDeps } from "../../context.ts";
import {
	type TableRepairAnalyzer,
	repairDocumentTables,
} from "../../document-parsing/table-repair.ts";
import { createEventMetadata } from "../../events.ts";
import { toUUID } from "../../utils/ids.ts";
import type { WorkerInngest } from "../client.ts";
import type { ImageEmbeddingBackfillRequest } from "./backfill-image-embedding.ts";

const require = createRequire(import.meta.url);

function getInngest(): WorkerInngest {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

export function toDocumentProcessWorkflowError(error: {
	readonly code: string;
	readonly message: string;
}): Error {
	const message = `Document processing failed: ${error.message}`;
	return error.code === "REDUCTO_AUTH_ERROR" ? new NonRetriableError(message) : new Error(message);
}

export function toDocumentProcessBookSourceFailure(error: {
	readonly code: string;
	readonly message: string;
}): Parameters<typeof updateBookSourceAttachment>[1] {
	return {
		status: "failed",
		error: error.message,
		retryable: error.code !== "REDUCTO_AUTH_ERROR",
	};
}

interface ProcessingStatusRepository {
	updateProcessingStatus(
		documentId: string,
		status: "failed",
		error: string,
	): Promise<Result<unknown, { readonly message: string }>>;
}

/**
 * Persist terminal provider failures before Inngest stops retrying them.
 *
 * Retriable failures stay owned by Inngest. Persisting them as failed inside a
 * retryable step would let the reconciler race the still-active run and create
 * duplicate provider work.
 */
export async function persistTerminalDocumentProcessFailure(
	documentId: string,
	error: { readonly code: string; readonly message: string },
	documentRepo: ProcessingStatusRepository,
): Promise<void> {
	if (error.code !== "REDUCTO_AUTH_ERROR") return;

	const workflowError = toDocumentProcessWorkflowError(error);
	const persistedError = `${error.code}: ${workflowError.message}`;
	const updated = await documentRepo.updateProcessingStatus(documentId, "failed", persistedError);
	if (isErr(updated)) {
		throw new Error(
			`Failed to persist terminal document-processing failure for ${documentId}: ${updated.error.message}`,
			{ cause: workflowError },
		);
	}
}

// =============================================================================
// Types
// =============================================================================

type CompatibleParserResult = {
	readonly provider?: "reducto" | "docling" | "paddleocr";
	readonly providerVersion?: string;
	readonly jobId: string;
	readonly durationSec: number;
	readonly pageCount: number;
	readonly chunks: readonly (DocumentChunk | ParseChunk)[];
};

export type DocumentParserKind = "reducto" | "docling" | "paddleocr";

/** Select a parser without routing formats to providers that cannot accept them. */
export function selectDocumentParserKind(
	requested: string | undefined,
	format: "pdf" | "docx" | "pptx",
): DocumentParserKind {
	if (requested === "docling") return "docling";
	if (requested === "paddleocr" && format === "pdf") return "paddleocr";
	return "reducto";
}

type CompatibleParseUrl = (
	url: string,
	options?: Parameters<IDocumentParserClient["parse"]>[1],
) => Promise<
	Result<
		CompatibleParserResult,
		{ readonly code: string; readonly message: string; readonly retryable?: boolean }
	>
>;

/**
 * Dependencies for document processing with dependency injection
 */
export interface DocumentProcessDeps {
	readonly documentParser: {
		readonly parse?: IDocumentParserClient["parse"];
		readonly parseUrl: CompatibleParseUrl;
		readonly parseUrlAsync?: CompatibleParseUrl;
	};
	readonly parserInput?: Parameters<IDocumentParserClient["parse"]>[0];
	readonly visionAnalyzer?: {
		analyzeImage(
			imageBase64: string,
			mimeType: string,
			options?: { readonly model?: string },
		): Promise<
			Result<
				{
					readonly description: {
						readonly description: string;
						readonly extractedText?: string | undefined;
						readonly objects: readonly string[];
						readonly layout?: string | undefined;
						readonly imageType: string;
					};
				},
				{ readonly code: string; readonly message: string }
			>
		>;
	};
	readonly visionModel?: string;
	readonly tableVisionAnalyzer?: TableRepairAnalyzer;
	readonly repairDoclingTables?: boolean;
	readonly embeddingClient: {
		embedBatch(
			texts: readonly string[],
			options?: { dimensions?: number },
		): Promise<
			Result<
				{
					embeddings: readonly { vector: readonly number[] }[];
					model: string;
					totalTokens: number;
				},
				{ code: string; message: string }
			>
		>;
		getDefaultDimensions(): number;
		getModel(): string;
	};
	readonly cohereEmbedding: {
		embedImage(
			imageBase64: string,
			mimeType: string,
		): Promise<
			Result<
				{
					vector: readonly number[];
					model: string;
					dimensions: number;
				},
				{ code: string; message: string }
			>
		>;
	};
	readonly voyageMultimodalEmbedding?: DocumentProcessDeps["cohereEmbedding"];
	readonly vectorStore: {
		upsertNamedVectors(
			points: readonly NamedVectorPoint[],
		): Promise<Result<void, { code: string; message: string }>>;
		deleteByFilter?(filter: {
			readonly documentId: string;
			readonly pointType: readonly ("raw_chunk" | "figure" | "table")[];
		}): Promise<Result<number, { code: string; message: string }>>;
	};
	readonly documentRepo: {
		findById?(documentId: string): Promise<
			Result<
				{
					readonly modalityMetadata: Record<string, unknown> | null;
					readonly content: string | null;
				} | null,
				{ code: string; message: string }
			>
		>;
		updateModalityMetadata(
			documentId: string,
			modality: "document",
			modalityMetadata: Record<string, unknown>,
			content: string,
		): Promise<Result<void, { code: string; message: string }>>;
	};
	readonly assetStorage?: IAssetStorage;
	readonly sourceAssetRepo?: {
		upsertAssets(
			data: readonly NewSourceAsset[],
		): Promise<Result<readonly unknown[], { code: string; message: string }>>;
	};
	readonly enqueueImageEmbeddingBackfill?: (
		request: ImageEmbeddingBackfillRequest,
	) => Promise<void>;
	readonly tokenCounter?: TokenCounter;
}

/**
 * Result of document processing
 */
export interface DocumentProcessResult {
	readonly documentId: string;
	readonly pageCount: number;
	readonly chunkCount: number;
	readonly hasTables: boolean;
	readonly hasCharts: boolean;
	readonly hasTextEmbedding: boolean;
	readonly hasImageEmbeddings: boolean;
	readonly format: "pdf" | "pptx" | "docx";
	readonly totalEmbeddingTokens: number;
	readonly figureImageCount: number;
	readonly durationMs: number;
}

// =============================================================================
// Constants
// =============================================================================

/**
 * Maximum number of texts to embed in a single batch
 */
const EMBEDDING_BATCH_SIZE = 20;

// =============================================================================
// Inngest Handler
// =============================================================================

/**
 * Process document handler
 *
 * Triggered by pkm/document.process_requested events.
 * Parses structured documents, embeds content, and stores results.
 */
function createProcessDocumentHandler() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "process-document",
				name: "Process Document",
				retries: 2,
				triggers: { event: "pkm/document.process_requested" },
			},
			async ({ event, step }) => {
				const { documentId, documentUrl, format, metadata, readerFinalTag } = event.data;
				const canonicalTextIndex =
					(event.data as { readonly canonicalTextIndex?: boolean }).canonicalTextIndex === true;

				// Step 1: Parse, enrich visuals, embed, and store the document.
				const docResult = await step.run("parse-document", async () => {
					const deps = getWorkerDeps();
					await updateAttachedBookSourceState(deps.documentRepo, documentId, {
						status: "processing",
						error: null,
						processedAt: null,
					});

					const requestedParser = process.env["DOCUMENT_PARSER_PRIMARY"];
					const documentFormat =
						(format as "pdf" | "docx" | "pptx" | undefined) ?? detectDocumentFormat(documentUrl);
					// PaddleOCR's basic service accepts PDFs and images. Keep Office
					// documents on Reducto until a local, fidelity-tested converter exists.
					const parserKind = selectDocumentParserKind(requestedParser, documentFormat);
					const parser =
						parserKind === "docling"
							? deps.doclingClient
							: parserKind === "paddleocr"
								? deps.paddleOcrClient
								: createReductoDocumentParser(deps.reductoClient);
					let parserInputResult: Result<
						Parameters<IDocumentParserClient["parse"]>[0],
						{ readonly code: string; readonly message: string }
					>;
					if (parserKind === "docling" || parserKind === "paddleocr") {
						parserInputResult = await resolveDocumentInputForDocling({
							documentId,
							documentUrl,
							format: documentFormat,
							...(deps.readwiseToken !== undefined && { readwiseToken: deps.readwiseToken }),
						});
					} else {
						const reductoInput = await resolveDocumentInputForReducto({
							documentId,
							documentUrl,
							format: documentFormat,
							reductoClient: deps.reductoClient,
							...(deps.readwiseToken !== undefined && { readwiseToken: deps.readwiseToken }),
						});
						parserInputResult = isErr(reductoInput)
							? reductoInput
							: ok({ kind: "url" as const, url: reductoInput.value });
					}
					if (isErr(parserInputResult))
						throw toDocumentProcessWorkflowError(parserInputResult.error);
					const parserInput = parserInputResult.value;
					const visionModel = await resolveAiModelForTask("image_vision_analysis", {
						...(deps.aiModelSettingsRepo !== undefined && {
							aiModelSettingsRepo: deps.aiModelSettingsRepo,
						}),
					});

					const result = await executeDocumentProcessWithDeps(
						{
							documentId,
							documentUrl,
							...(format != null && { format: format as "pdf" | "docx" | "pptx" }),
							canonicalTextIndex,
							force: false,
							correlationId: metadata.correlationId,
						},
						{
							documentParser: {
								parse: (input, options) => parser.parse(input, options),
								parseUrl: (url, options) => parser.parse({ kind: "url", url }, options),
							},
							parserInput,
							visionAnalyzer: deps.geminiVisionClient,
							visionModel,
							...(parserKind === "docling" &&
								process.env["DOCLING_TABLE_REPAIR_ENABLED"] === "true" && {
									tableVisionAnalyzer: deps.tableVisionClient,
									repairDoclingTables: true,
								}),
							embeddingClient: deps.voyageEmbeddingClient,
							cohereEmbedding: {
								embedImage: (imageBase64, imgMimeType) =>
									deps.cohereEmbeddingClient.embedImage(imageBase64, imgMimeType),
							},
							voyageMultimodalEmbedding: {
								embedImage: (imageBase64, imgMimeType) =>
									deps.voyageMultimodalEmbeddingClient.embedImage(imageBase64, imgMimeType),
							},
							vectorStore: {
								upsertNamedVectors: (points) => deps.qdrantClient.upsertNamedVectors(points),
								deleteByFilter: (filter) => deps.qdrantClient.deleteByFilter(filter),
							},
							documentRepo: {
								async findById(docId) {
									const r = await deps.documentRepo.findById(docId);
									if (!r.ok) {
										return err({ code: r.error.code as string, message: r.error.message });
									}
									return ok(
										r.value === null
											? null
											: {
													modalityMetadata: r.value.modalityMetadata,
													content: r.value.content,
												},
									);
								},
								async updateModalityMetadata(docId, mod, meta, content) {
									const r = await deps.documentRepo.updateModalityMetadata(
										docId,
										mod,
										meta as unknown as Record<string, unknown>,
										content,
									);
									if (!r.ok) return err({ code: r.error.code as string, message: r.error.message });
									return ok(undefined);
								},
							},
							assetStorage: deps.assetStorage,
							sourceAssetRepo: deps.sourceAssetRepo,
							enqueueImageEmbeddingBackfill: async (request) => {
								await inngest.send({
									name: "pkm/image_embedding.backfill_requested",
									data: request,
								});
							},
							...(deps.tokenCounter !== undefined && { tokenCounter: deps.tokenCounter }),
						},
					);

					if (isErr(result)) {
						await updateAttachedBookSourceState(
							deps.documentRepo,
							documentId,
							toDocumentProcessBookSourceFailure(result.error),
						);
						await persistTerminalDocumentProcessFailure(
							documentId,
							result.error,
							deps.documentRepo,
						);
						throw toDocumentProcessWorkflowError(result.error);
					}

					return result.value;
				});

				// Step 2: Emit completion event
				await step.run("emit-completion", async () => {
					await inngest.send({
						name: "pkm/document.process_completed",
						data: {
							documentId,
							pageCount: docResult.pageCount,
							chunkCount: docResult.chunkCount,
							hasTables: docResult.hasTables,
							hasCharts: docResult.hasCharts,
							hasTextEmbedding: docResult.hasTextEmbedding,
							hasImageEmbeddings: docResult.hasImageEmbeddings,
							format: docResult.format,
							canonicalTextIndex,
							...(readerFinalTag !== undefined && { readerFinalTag }),
							metadata: createEventMetadata("worker", metadata.correlationId),
						},
					});
				});

				return {
					documentId,
					status: "completed",
					format: docResult.format,
					pageCount: docResult.pageCount,
					chunkCount: docResult.chunkCount,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const processDocumentHandler = createProcessDocumentHandler();

// =============================================================================
// Protected Source Resolution
// =============================================================================

interface ReductoUploadClient {
	upload(input: {
		readonly data: BlobPart;
		readonly fileName: string;
		readonly contentType?: string;
	}): Promise<
		Result<{ readonly fileId: string }, { readonly code: string; readonly message: string }>
	>;
}

export async function resolveDocumentInputForReducto(input: {
	readonly documentId: string;
	readonly documentUrl: string;
	readonly format: "pdf" | "docx" | "pptx";
	readonly readwiseToken?: string;
	readonly reductoClient: ReductoUploadClient;
}): Promise<Result<string, { code: string; message: string }>> {
	if (!isReadwiseRawContentUrl(input.documentUrl)) {
		return ok(input.documentUrl);
	}

	if (input.readwiseToken === undefined || input.readwiseToken.trim().length === 0) {
		return err({
			code: "DOCUMENT_SOURCE_AUTH_ERROR",
			message: `Readwise token is required to fetch protected Reader source ${input.documentUrl}`,
		});
	}

	const readerRawSourceUrl = await fetchReaderRawSourceUrl({
		documentId: input.documentId,
		readwiseToken: input.readwiseToken,
	});
	if (isErr(readerRawSourceUrl)) return readerRawSourceUrl;
	if (readerRawSourceUrl.value !== undefined) return ok(readerRawSourceUrl.value);

	const download = await downloadReadwiseRawContent({
		documentId: input.documentId,
		documentUrl: input.documentUrl,
		format: input.format,
		readwiseToken: input.readwiseToken,
	});
	if (isErr(download)) return download;

	const upload = await input.reductoClient.upload({
		data: download.value.data,
		fileName: download.value.fileName,
		contentType: download.value.contentType,
	});
	if (isErr(upload)) {
		return err({
			code: upload.error.code,
			message: `Failed to upload protected Reader source to Reducto: ${upload.error.message}`,
		});
	}

	return ok(upload.value.fileId);
}

/** Resolve protected Reader files before sending them to the internal parser. */
export async function resolveDocumentInputForDocling(input: {
	readonly documentId: string;
	readonly documentUrl: string;
	readonly format: "pdf" | "docx" | "pptx";
	readonly readwiseToken?: string;
}): Promise<
	Result<
		Parameters<IDocumentParserClient["parse"]>[0],
		{ readonly code: string; readonly message: string }
	>
> {
	if (!isReadwiseRawContentUrl(input.documentUrl)) {
		const downloaded = await downloadPublicDocumentSource({
			documentId: input.documentId,
			documentUrl: input.documentUrl,
			format: input.format,
		});
		if (isErr(downloaded)) return downloaded;
		return ok({
			kind: "file",
			bytes: new Uint8Array(downloaded.value.data),
			filename: downloaded.value.fileName,
			contentType: downloaded.value.contentType,
		});
	}
	if (input.readwiseToken === undefined || input.readwiseToken.trim().length === 0) {
		return err({
			code: "DOCUMENT_SOURCE_AUTH_ERROR",
			message: `Readwise token is required to fetch protected Reader source ${input.documentUrl}`,
		});
	}

	const rawSourceUrl = await fetchReaderRawSourceUrl({
		documentId: input.documentId,
		readwiseToken: input.readwiseToken,
	});
	if (isErr(rawSourceUrl)) return rawSourceUrl;
	if (rawSourceUrl.value !== undefined) {
		const downloaded = await downloadPublicDocumentSource({
			documentId: input.documentId,
			documentUrl: rawSourceUrl.value,
			format: input.format,
		});
		if (downloaded.ok) {
			return ok({
				kind: "file",
				bytes: new Uint8Array(downloaded.value.data),
				filename: downloaded.value.fileName,
				contentType: downloaded.value.contentType,
			});
		}
	}

	const downloaded = await downloadReadwiseRawContent({
		documentId: input.documentId,
		documentUrl: input.documentUrl,
		format: input.format,
		readwiseToken: input.readwiseToken,
	});
	if (isErr(downloaded)) return downloaded;
	return ok({
		kind: "file",
		bytes: new Uint8Array(downloaded.value.data),
		filename: downloaded.value.fileName,
		contentType: downloaded.value.contentType,
	});
}

async function downloadPublicDocumentSource(input: {
	readonly documentId: string;
	readonly documentUrl: string;
	readonly format: "pdf" | "docx" | "pptx";
}): Promise<
	Result<
		{ readonly data: ArrayBuffer; readonly fileName: string; readonly contentType: string },
		{ code: string; message: string }
	>
> {
	try {
		const response = await fetch(input.documentUrl, { signal: AbortSignal.timeout(60_000) });
		if (!response.ok) {
			return err({
				code: "DOCUMENT_SOURCE_DOWNLOAD_ERROR",
				message: `Failed to download temporary Reader source for ${input.documentId}: HTTP ${response.status}`,
			});
		}
		return ok({
			data: await response.arrayBuffer(),
			fileName:
				readFileNameFromContentDisposition(response.headers.get("content-disposition")) ??
				`reader-${input.documentId}.${input.format}`,
			contentType: response.headers.get("content-type") ?? contentTypeForFormat(input.format),
		});
	} catch (error) {
		return err({
			code: "DOCUMENT_SOURCE_DOWNLOAD_ERROR",
			message: `Failed to download temporary Reader source for ${input.documentId}: ${error instanceof Error ? error.message : "unknown error"}`,
		});
	}
}

export async function fetchReaderRawSourceUrl(input: {
	readonly documentId: string;
	readonly readwiseToken: string;
}): Promise<
	Result<
		string | undefined,
		{ readonly code: string; readonly message: string; readonly retryable: boolean }
	>
> {
	const params = new URLSearchParams({
		id: input.documentId,
		withRawSourceUrl: "true",
		pageSize: "1",
	});

	try {
		const response = await fetch(`https://readwise.io/api/v3/list/?${params.toString()}`, {
			headers: { Authorization: `Token ${input.readwiseToken}` },
			signal: AbortSignal.timeout(30_000),
		});

		if (!response.ok) {
			return err({
				code: "DOCUMENT_SOURCE_AUTH_ERROR",
				message: `Failed to fetch Reader raw source URL for ${input.documentId}: HTTP ${response.status}`,
				retryable: response.status === 408 || response.status === 429 || response.status >= 500,
			});
		}

		const json = await response.json();
		const parsed = ReaderListResponseSchema.safeParse(json);
		if (!parsed.success) {
			return err({
				code: "DOCUMENT_SOURCE_METADATA_ERROR",
				message: `Invalid Reader raw source URL response for ${input.documentId}: ${parsed.error.message}`,
				retryable: false,
			});
		}

		const document = parsed.data.results[0];
		if (document === undefined) {
			return err({
				code: "DOCUMENT_SOURCE_METADATA_ERROR",
				message: `Reader document not found while resolving raw source URL: ${input.documentId}`,
				retryable: false,
			});
		}

		const rawSourceUrl = document.raw_source_url?.trim();
		return ok(rawSourceUrl !== undefined && rawSourceUrl.length > 0 ? rawSourceUrl : undefined);
	} catch (error) {
		return err({
			code: "DOCUMENT_SOURCE_METADATA_ERROR",
			message: `Failed to fetch Reader raw source URL for ${input.documentId}: ${error instanceof Error ? error.message : "unknown error"}`,
			retryable: true,
		});
	}
}

function isReadwiseRawContentUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		return (
			parsed.hostname === "readwise.io" &&
			parsed.pathname.startsWith("/reader/document_raw_content/")
		);
	} catch {
		return false;
	}
}

async function downloadReadwiseRawContent(input: {
	readonly documentId: string;
	readonly documentUrl: string;
	readonly format: "pdf" | "docx" | "pptx";
	readonly readwiseToken: string;
}): Promise<
	Result<
		{ readonly data: ArrayBuffer; readonly fileName: string; readonly contentType: string },
		{ code: string; message: string }
	>
> {
	try {
		const response = await fetch(input.documentUrl, {
			headers: { Authorization: `Token ${input.readwiseToken}` },
			signal: AbortSignal.timeout(60_000),
		});

		if (!response.ok) {
			return err({
				code: "DOCUMENT_SOURCE_DOWNLOAD_ERROR",
				message: `Failed to download Reader raw source for ${input.documentId}: HTTP ${response.status}`,
			});
		}

		return ok({
			data: await response.arrayBuffer(),
			fileName:
				readFileNameFromContentDisposition(response.headers.get("content-disposition")) ??
				`reader-${input.documentId}.${input.format}`,
			contentType: response.headers.get("content-type") ?? contentTypeForFormat(input.format),
		});
	} catch (error) {
		return err({
			code: "DOCUMENT_SOURCE_DOWNLOAD_ERROR",
			message: `Failed to download Reader raw source for ${input.documentId}: ${error instanceof Error ? error.message : "unknown error"}`,
		});
	}
}

function readFileNameFromContentDisposition(header: string | null): string | undefined {
	if (header === null) return undefined;

	const encodedMatch = header.match(/filename\*=UTF-8''([^;]+)/i);
	if (encodedMatch?.[1] !== undefined) {
		try {
			return decodeURIComponent(encodedMatch[1].trim());
		} catch {
			return encodedMatch[1].trim();
		}
	}

	const quotedMatch = header.match(/filename="([^"]+)"/i);
	if (quotedMatch?.[1] !== undefined) return quotedMatch[1].trim();

	const bareMatch = header.match(/filename=([^;]+)/i);
	return bareMatch?.[1]?.trim();
}

function contentTypeForFormat(format: "pdf" | "docx" | "pptx"): string {
	switch (format) {
		case "docx":
			return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
		case "pptx":
			return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
		case "pdf":
			return "application/pdf";
	}
}

// =============================================================================
// Testable Function with Dependency Injection
// =============================================================================

/**
 * Execute document processing with injected dependencies.
 *
 * This is the real implementation that performs the full pipeline:
 * parse -> chunk -> embed text -> embed figure images -> store.
 */
export async function executeDocumentProcessWithDeps(
	data: {
		readonly documentId: string;
		readonly documentUrl: string;
		readonly format?: "pdf" | "docx" | "pptx";
		readonly canonicalTextIndex?: boolean;
		readonly force?: boolean;
		readonly correlationId: string;
	},
	deps: DocumentProcessDeps,
): Promise<Result<DocumentProcessResult, { code: string; message: string }>> {
	const startTime = Date.now();
	const { documentId, documentUrl } = data;
	const format = data.format ?? detectDocumentFormat(documentUrl);
	const canonicalTextIndex = data.canonicalTextIndex === true;

	const sourceDocumentResult = await deps.documentRepo.findById?.(documentId);
	if (sourceDocumentResult !== undefined && isErr(sourceDocumentResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to load source metadata for ${documentId}: ${sourceDocumentResult.error.message}`,
		});
	}
	const sourceDocument = sourceDocumentResult?.ok === true ? sourceDocumentResult.value : null;

	// Stage 1: Parse through the selected provider-neutral parser.
	const parseOptions = {
		chunkMode: "variable" as const,
		chunkSize: DEFAULT_CHUNK_SIZE,
		embeddingOptimized: !canonicalTextIndex,
		summarizeFigures: true,
		tableFormat: "md" as const,
		returnImages: ["figure", "table"] as const,
		returnPageImages: deps.repairDoclingTables === true,
	};

	const parseResult =
		deps.documentParser.parse === undefined
			? await deps.documentParser.parseUrl(documentUrl, parseOptions)
			: await deps.documentParser.parse(
					deps.parserInput ?? { kind: "url", url: documentUrl },
					parseOptions,
				);

	if (isErr(parseResult)) {
		return err({
			code: parseResult.error.code.endsWith("_AUTH_ERROR")
				? parseResult.error.code
				: "DOCUMENT_PARSING_ERROR",
			message: `Document parsing failed for ${documentId}: ${parseResult.error.message}`,
		});
	}

	let parsed: DocumentParseResult = {
		...parseResult.value,
		provider: parseResult.value.provider ?? ("reducto" as const),
		providerVersion: parseResult.value.providerVersion ?? "parse-v2",
		chunks: normalizeDocumentChunks(parseResult.value.chunks),
	};

	if (parsed.chunks.length === 0) {
		return err({
			code: "DOCUMENT_PARSING_ERROR",
			message: `No content extracted from document ${documentId}`,
		});
	}

	let tableRepairMetadata:
		| {
				readonly acceptedTables: number;
				readonly totalTokens: number;
				readonly diagnostics: readonly unknown[];
		  }
		| undefined;
	if (
		parsed.provider === "docling" &&
		deps.repairDoclingTables === true &&
		deps.tableVisionAnalyzer !== undefined &&
		deps.visionModel !== undefined
	) {
		const repaired = await repairDocumentTables({
			result: parsed,
			analyzer: deps.tableVisionAnalyzer,
			model: deps.visionModel,
		});
		parsed = repaired.result;
		tableRepairMetadata = {
			acceptedTables: repaired.acceptedTables,
			totalTokens: repaired.totalTokens,
			diagnostics: repaired.diagnostics,
		};
	}

	// Stage 2: Run extracted figures/charts through the same vision pipeline as
	// ordinary image ingestion. Failures degrade to the parser caption so one
	// external vision outage cannot discard an otherwise valid document parse.
	const enrichedChunks = await enrichFigureDescriptions(
		parsed.chunks,
		deps.visionAnalyzer,
		deps.visionModel,
	);
	const { hasTables, hasCharts, visualBlocks } = analyzeBlocks(enrichedChunks);

	// Stage 3: Build embedding-ready text chunks
	const textChunks = await buildTextChunks(enrichedChunks, documentId, deps.tokenCounter);

	// Stage 3.5: Replace document-process vectors so reruns cannot leave stale
	// raw chunks or old visual crops from a previous Reducto parse shape.
	const replaceVectorsResult = await deps.vectorStore.deleteByFilter?.({
		documentId,
		pointType: ["raw_chunk", "figure", "table"],
	});
	if (replaceVectorsResult !== undefined && isErr(replaceVectorsResult)) {
		return err({
			code: "VECTOR_STORE_ERROR",
			message: `Failed to replace existing document vectors for ${documentId}: ${replaceVectorsResult.error.message}`,
		});
	}

	// Stage 4: Embed text chunks with Voyage AI → text_dense. Book attachments
	// use the canonical article indexer after Reducto extraction, so this stage
	// is deliberately skipped to avoid duplicate embeddings and token spend.
	let hasTextEmbedding = false;
	let totalEmbeddingTokens = 0;
	const textChunkTexts = textChunks.map((c) => c.text);

	for (let i = 0; !canonicalTextIndex && i < textChunkTexts.length; i += EMBEDDING_BATCH_SIZE) {
		const batchTexts = textChunkTexts.slice(i, i + EMBEDDING_BATCH_SIZE);
		const batchChunks = textChunks.slice(i, i + EMBEDDING_BATCH_SIZE);

		const embedResult = await deps.embeddingClient.embedBatch(batchTexts);

		if (isErr(embedResult)) {
			return err({
				code: "EMBEDDING_ERROR",
				message: `Text embedding failed for ${documentId}: ${embedResult.error.message}`,
			});
		}

		const vectorPoints: NamedVectorPoint[] = batchChunks.map((chunk, j) => {
			const embedding = embedResult.value.embeddings[j];
			const sparseVector = generateSparseVector(chunk.text);
			return {
				id: chunk.id,
				vectors: { text_dense: embedding?.vector ?? [] },
				payload: {
					documentId,
					chunkId: chunk.id,
					text: chunk.text,
					chunkIndex: chunk.index,
					tokenCount: chunk.tokenCount,
					pageNumber: chunk.pageNumber,
					blockTypes: chunk.blockTypes,
					pointType: "raw_chunk" as const,
					modality: "document" as const,
					createdAt: new Date().toISOString(),
				},
				...(sparseVector.indices.length > 0 && { sparseVector }),
			};
		});

		if (vectorPoints.length > 0) {
			const storeResult = await deps.vectorStore.upsertNamedVectors(vectorPoints);
			if (isErr(storeResult)) {
				return err({
					code: "VECTOR_STORE_ERROR",
					message: `Vector store failed for ${documentId}: ${storeResult.error.message}`,
				});
			}
		}

		totalEmbeddingTokens += embedResult.value.totalTokens;
		hasTextEmbedding = true;
	}

	// Stage 5: Preserve and embed visual assets with Cohere Embed v4 → image_dense
	let hasImageEmbeddings = false;
	let figureImageCount = 0;
	let visualAssetIndex = 0;
	const imageEmbeddingBackfills: ImageEmbeddingBackfillRequest[] = [];

	for (const visualBlock of visualBlocks) {
		if (visualBlock.image === undefined) continue;

		const imageResponse = await fetchImageAsset(visualBlock.image);
		if (imageResponse === undefined) continue;

		const assetId = await toUUID(
			`${documentId}_asset_${visualBlock.assetType}_${visualAssetIndex}`,
		);
		const storedAsset =
			deps.assetStorage !== undefined
				? await deps.assetStorage.put({
						documentId,
						assetKind: visualBlock.assetType,
						index: visualAssetIndex,
						bytes: imageResponse.bytes,
						contentType: imageResponse.mimeType,
					})
				: undefined;

		if (storedAsset !== undefined && isErr(storedAsset)) {
			return err({
				code: "ASSET_STORAGE_ERROR",
				message: `Failed to store source asset for ${documentId}: ${storedAsset.error.message}`,
			});
		}

		if (storedAsset?.ok === true && deps.sourceAssetRepo !== undefined) {
			const assetRecord: NewSourceAsset = {
				id: assetId,
				documentId,
				assetType: visualBlock.assetType,
				storageKey: storedAsset.value.storageKey,
				contentType: storedAsset.value.contentType,
				sizeBytes: storedAsset.value.sizeBytes,
				checksum: storedAsset.value.checksum,
				bbox: visualBlock.bbox === undefined ? null : { ...visualBlock.bbox },
				caption: visualBlock.content,
				textContent: visualBlock.content,
				provider: parsed.provider,
				providerAssetUrl: visualBlock.image.kind === "url" ? visualBlock.image.url : null,
				metadata: {
					blockType: visualBlock.blockType,
					parserVersion: parsed.providerVersion,
					...(visualBlock.table !== undefined && { table: visualBlock.table }),
				},
				...(visualBlock.pageNumber !== undefined && { pageNumber: visualBlock.pageNumber }),
			};
			const saveResult = await deps.sourceAssetRepo.upsertAssets([assetRecord]);
			if (isErr(saveResult)) {
				return err({
					code: "INGEST_DB_ERROR",
					message: `Failed to persist source asset for ${documentId}: ${saveResult.error.message}`,
				});
			}
		}

		const pointPayload: Record<string, unknown> = {
			documentId,
			assetId,
			pointType: visualBlock.assetType,
			modality: "document" as const,
			text: visualBlock.content,
			assetIndex: visualAssetIndex,
			pageNumber: visualBlock.pageNumber,
			assetContent: visualBlock.content,
			assetType: visualBlock.assetType,
			blockType: visualBlock.blockType,
			hasImageEmbedding: false,
			...(storedAsset?.ok === true && { storageKey: storedAsset.value.storageKey }),
			createdAt: new Date().toISOString(),
		};
		const backfillSource =
			storedAsset?.ok === true
				? ({ kind: "storage", storageKey: storedAsset.value.storageKey } as const)
				: visualBlock.image.kind === "url"
					? ({ kind: "url", url: visualBlock.image.url } as const)
					: undefined;
		const backfillRequest: ImageEmbeddingBackfillRequest | undefined =
			backfillSource === undefined
				? undefined
				: {
						documentId,
						pointId: assetId,
						source: backfillSource,
						contentType: imageResponse.mimeType,
						pointPayload,
						correlationId: data.correlationId,
					};
		const queueBackfill = (target: "cohere" | "voyage") => {
			if (backfillRequest !== undefined) {
				imageEmbeddingBackfills.push({ ...backfillRequest, target });
			}
		};

		const voyageEmbedResult = await (
			deps.voyageMultimodalEmbedding ?? deps.cohereEmbedding
		).embedImage(imageResponse.base64, imageResponse.mimeType);
		const cohereEmbedResult = await deps.cohereEmbedding.embedImage(
			imageResponse.base64,
			imageResponse.mimeType,
		);

		if (voyageEmbedResult.ok || cohereEmbedResult.ok) {
			const pointId = assetId;
			const vectors: Record<string, readonly number[]> = {};
			if (voyageEmbedResult.ok) {
				vectors["image_dense_voyage_mm35"] = voyageEmbedResult.value.vector;
			}
			if (cohereEmbedResult.ok) vectors["image_dense"] = cohereEmbedResult.value.vector;
			const storeResult = await deps.vectorStore.upsertNamedVectors([
				{
					id: pointId,
					vectors,
					payload: {
						...pointPayload,
						hasVoyageImageEmbedding: voyageEmbedResult.ok,
						...(voyageEmbedResult.ok && {
							voyageImageEmbeddingModel: voyageEmbedResult.value.model,
							voyageImageEmbeddingDimensions: voyageEmbedResult.value.dimensions,
						}),
						hasImageEmbedding: cohereEmbedResult.ok,
						...(cohereEmbedResult.ok && {
							imageEmbeddingModel: cohereEmbedResult.value.model,
							imageEmbeddingDimensions: cohereEmbedResult.value.dimensions,
							imageEmbeddingInputType: "image",
						}),
					},
				},
			]);

			if (storeResult.ok) {
				hasImageEmbeddings ||= voyageEmbedResult.ok;
				if (visualBlock.assetType === "figure") {
					figureImageCount++;
				}
				if (!voyageEmbedResult.ok) {
					queueBackfill("voyage");
				}
				if (!cohereEmbedResult.ok) {
					queueBackfill("cohere");
				}
			} else {
				if (!voyageEmbedResult.ok) {
					queueBackfill("voyage");
				}
				if (!cohereEmbedResult.ok) {
					queueBackfill("cohere");
				}
			}
		} else {
			queueBackfill("voyage");
			queueBackfill("cohere");
		}

		visualAssetIndex++;
	}

	// Stage 6: Store document metadata in Postgres
	const parsedContent = canonicalTextIndex
		? enrichedChunks
				.map((chunk) => chunk.content.trim())
				.filter((content) => content.length > 0)
				.join("\n\n")
		: textChunks.map((chunk) => chunk.text).join("\n\n");
	const importedHighlights =
		sourceDocument === null
			? []
			: getImportedUserHighlights({ modalityMetadata: sourceDocument.modalityMetadata });
	const combinedContent =
		importedHighlights.length > 0
			? appendImportedHighlightsAppendix(parsedContent, importedHighlights)
			: parsedContent;

	const documentMeta: DocumentMeta = {
		modality: "document",
		pageCount: parsed.pageCount,
		hasTables,
		hasCharts,
		format,
	};
	const mergedMetadata: Record<string, unknown> = {
		...(sourceDocument?.modalityMetadata ?? {}),
		...documentMeta,
		documentParser: {
			provider: parsed.provider,
			version: parsed.providerVersion,
			jobId: parsed.jobId,
			durationSec: parsed.durationSec,
			...(tableRepairMetadata !== undefined && { tableRepair: tableRepairMetadata }),
		},
	};
	const completedBookMetadata =
		updateBookSourceAttachment(mergedMetadata, {
			status: "completed",
			processedAt: new Date().toISOString(),
			error: null,
			wordCount: combinedContent.split(/\s+/).filter(Boolean).length,
		}) ?? mergedMetadata;

	const updateResult = await deps.documentRepo.updateModalityMetadata(
		documentId,
		"document",
		completedBookMetadata,
		combinedContent,
	);

	if (isErr(updateResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to update document metadata for ${documentId}: ${updateResult.error.message}`,
		});
	}

	if (imageEmbeddingBackfills.length > 0 && deps.enqueueImageEmbeddingBackfill !== undefined) {
		const enqueueImageEmbeddingBackfill = deps.enqueueImageEmbeddingBackfill;
		await Promise.all(
			imageEmbeddingBackfills.map((request) => enqueueImageEmbeddingBackfill(request)),
		);
	}

	const durationMs = Date.now() - startTime;

	return ok({
		documentId,
		pageCount: parsed.pageCount,
		chunkCount: textChunks.length,
		hasTables,
		hasCharts,
		hasTextEmbedding,
		hasImageEmbeddings,
		format,
		totalEmbeddingTokens,
		figureImageCount,
		durationMs,
	});
}

async function updateAttachedBookSourceState(
	documentRepo: {
		findById(id: string): ReturnType<ReturnType<typeof getWorkerDeps>["documentRepo"]["findById"]>;
		update(
			id: string,
			data: { readonly modalityMetadata: Record<string, unknown> },
		): ReturnType<ReturnType<typeof getWorkerDeps>["documentRepo"]["update"]>;
	},
	documentId: string,
	update: Parameters<typeof updateBookSourceAttachment>[1],
): Promise<void> {
	const document = await documentRepo.findById(documentId);
	if (!document.ok || document.value === null) return;
	const metadata = updateBookSourceAttachment(document.value.modalityMetadata, update);
	if (metadata === null) return;
	await documentRepo.update(documentId, { modalityMetadata: metadata });
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Structured text chunk for embedding
 */
interface TextChunk {
	readonly id: string;
	readonly text: string;
	readonly index: number;
	readonly pageNumber: number | undefined;
	readonly blockTypes: readonly string[];
	readonly tokenCount: number;
}

/**
 * Figure block info for image embedding
 */
interface VisualBlockInfo {
	readonly assetType: "figure" | "table";
	readonly blockType: "Figure" | "Table";
	readonly content: string;
	readonly image: DocumentImageSource | undefined;
	readonly pageNumber: number | undefined;
	readonly bbox: DocumentChunk["blocks"][number]["bbox"];
	readonly table: DocumentChunk["blocks"][number]["table"];
	/** Transitional convenience for older callers/tests. */
	readonly imageUrl: string | undefined;
}

function normalizeDocumentChunks(
	chunks: readonly (DocumentChunk | ParseChunk)[],
): readonly DocumentChunk[] {
	return chunks.map((chunk) => ({
		content: chunk.content,
		...(chunk.embed !== undefined && { embed: chunk.embed }),
		blocks: chunk.blocks.map((block) => {
			const normalized = block as DocumentChunk["blocks"][number];
			const legacyImageUrl = (block as { readonly image_url?: string }).image_url;
			const image =
				normalized.image ??
				(legacyImageUrl === undefined
					? undefined
					: ({ kind: "url", url: legacyImageUrl } as const));
			return {
				type: block.type,
				content: block.content,
				...(block.bbox !== undefined && { bbox: block.bbox }),
				...(image !== undefined && { image }),
				...(block.confidence !== undefined && { confidence: block.confidence }),
				...(normalized.providerItemRef !== undefined && {
					providerItemRef: normalized.providerItemRef,
				}),
				...(normalized.table !== undefined && { table: normalized.table }),
			};
		}),
	}));
}

export async function enrichFigureDescriptions(
	chunks: readonly DocumentChunk[],
	visionAnalyzer: DocumentProcessDeps["visionAnalyzer"],
	visionModel: string | undefined,
): Promise<readonly DocumentChunk[]> {
	if (visionAnalyzer === undefined) return chunks;

	return Promise.all(
		chunks.map(async (chunk) => {
			const blocks = await Promise.all(
				chunk.blocks.map(async (block) => {
					if (block.type !== "Figure" || block.image === undefined) return block;
					const image = await fetchImageAsset(block.image);
					if (image === undefined) return block;
					const analyzed = await visionAnalyzer.analyzeImage(image.base64, image.mimeType, {
						...(visionModel !== undefined && { model: visionModel }),
					});
					if (!analyzed.ok) return block;
					const description = analyzed.value.description;
					const parts = [description.description];
					if (block.content.trim().length > 0)
						parts.push(`Parser caption: ${block.content.trim()}`);
					if (
						description.extractedText !== undefined &&
						description.extractedText.trim().length > 0
					) {
						parts.push(`Extracted text: ${description.extractedText.trim()}`);
					}
					if (description.objects.length > 0)
						parts.push(`Objects: ${description.objects.join(", ")}`);
					if (description.layout !== undefined && description.layout.trim().length > 0) {
						parts.push(`Layout: ${description.layout.trim()}`);
					}
					parts.push(`Image type: ${description.imageType}`);
					return { ...block, content: parts.join(". ") };
				}),
			);
			const addedDescriptions = blocks
				.map((block, index) =>
					block.type === "Figure" && block.content !== chunk.blocks[index]?.content
						? block.content
						: undefined,
				)
				.filter((value): value is string => value !== undefined);
			if (addedDescriptions.length === 0) return { ...chunk, blocks };
			const suffix = addedDescriptions.join("\n\n");
			return {
				...chunk,
				content: `${chunk.content}\n\n${suffix}`,
				embed: `${chunk.embed ?? chunk.content}\n\n${suffix}`,
				blocks,
			};
		}),
	);
}

/**
 * Analyze parsed blocks for content types
 */
export function analyzeBlocks(chunks: readonly (DocumentChunk | ParseChunk)[]): {
	hasTables: boolean;
	hasCharts: boolean;
	figureBlocks: readonly VisualBlockInfo[];
	tableBlocks: readonly VisualBlockInfo[];
	visualBlocks: readonly VisualBlockInfo[];
} {
	let hasTables = false;
	let hasCharts = false;
	const figureBlocks: VisualBlockInfo[] = [];
	const tableBlocks: VisualBlockInfo[] = [];
	const visualBlocks: VisualBlockInfo[] = [];

	for (const chunk of normalizeDocumentChunks(chunks)) {
		for (const block of chunk.blocks) {
			if (block.type === "Table") {
				hasTables = true;
				const tableBlock: VisualBlockInfo = {
					assetType: "table",
					blockType: "Table",
					content: block.content,
					image: block.image,
					imageUrl: block.image?.kind === "url" ? block.image.url : undefined,
					pageNumber: block.bbox?.page,
					bbox: block.bbox,
					table: block.table,
				};
				tableBlocks.push(tableBlock);
				visualBlocks.push(tableBlock);
			}
			if (block.type === "Figure") {
				hasCharts = true;
				const figureBlock: VisualBlockInfo = {
					assetType: "figure",
					blockType: "Figure",
					content: block.content,
					image: block.image,
					imageUrl: block.image?.kind === "url" ? block.image.url : undefined,
					pageNumber: block.bbox?.page,
					bbox: block.bbox,
					table: undefined,
				};
				figureBlocks.push(figureBlock);
				visualBlocks.push(figureBlock);
			}
		}
	}

	return {
		hasTables,
		hasCharts,
		figureBlocks,
		tableBlocks,
		visualBlocks,
	};
}

/**
 * Build embedding-ready text chunks from parsed document chunks.
 *
 * Uses the Reducto chunk structure directly, combining block content
 * within each chunk and preserving context (tables near surrounding text).
 */
export async function buildTextChunks(
	chunks: readonly (DocumentChunk | ParseChunk)[],
	documentId: string,
	tokenCounter?: TokenCounter,
): Promise<readonly TextChunk[]> {
	const result: TextChunk[] = [];

	const normalizedChunks = normalizeDocumentChunks(chunks);
	for (let i = 0; i < normalizedChunks.length; i++) {
		const chunk = normalizedChunks[i];
		if (chunk === undefined) continue;

		// Use the embed text if available (optimized for embedding), otherwise content
		const text = (chunk.embed ?? chunk.content).trim();
		if (text.length === 0) continue;

		// Collect block types and page number from this chunk's blocks
		const blockTypes: string[] = [];
		let pageNumber: number | undefined;

		for (const block of chunk.blocks) {
			if (!blockTypes.includes(block.type)) {
				blockTypes.push(block.type);
			}
			if (pageNumber === undefined && block.bbox?.page !== undefined) {
				pageNumber = block.bbox.page;
			}
		}

		result.push({
			id: await toUUID(`${documentId}_doc_${i}`),
			text,
			index: i,
			pageNumber,
			blockTypes,
			tokenCount: tokenCounter?.count(text) ?? estimateTokenCount(text),
		});
	}

	return result;
}

/**
 * Detect document format from URL
 */
export function detectDocumentFormat(url: string): "pdf" | "docx" | "pptx" {
	const lowerUrl = url.toLowerCase();
	if (lowerUrl.endsWith(".docx") || lowerUrl.includes(".docx?")) return "docx";
	if (lowerUrl.endsWith(".pptx") || lowerUrl.includes(".pptx?")) return "pptx";
	return "pdf";
}

/**
 * Fetch an image URL and return bytes plus a base64 representation.
 */
async function fetchImageAsset(
	source: DocumentImageSource,
): Promise<{ bytes: Uint8Array; base64: string; mimeType: string } | undefined> {
	if (source.kind === "inline") {
		const mimeType = readImageMimeType(source.contentType, source.bytes);
		if (mimeType === undefined) return undefined;
		return {
			bytes: source.bytes,
			base64: Buffer.from(source.bytes).toString("base64"),
			mimeType,
		};
	}
	try {
		const response = await fetch(source.url);
		if (!response.ok) return undefined;

		const contentType = response.headers.get("content-type");
		const arrayBuffer = await response.arrayBuffer();
		const bytes = new Uint8Array(arrayBuffer);
		const mimeType = readImageMimeType(contentType, bytes);
		if (mimeType === undefined) return undefined;

		const base64 = Buffer.from(bytes).toString("base64");

		return { bytes, base64, mimeType };
	} catch {
		return undefined;
	}
}

function readImageMimeType(contentType: string | null, bytes: Uint8Array): string | undefined {
	const normalized = contentType?.split(";")[0]?.trim().toLowerCase();
	if (normalized?.startsWith("image/") === true) return normalized;

	return inferImageMimeType(bytes);
}

function inferImageMimeType(bytes: Uint8Array): string | undefined {
	if (
		bytes.length >= 4 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47
	) {
		return "image/png";
	}

	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return "image/jpeg";
	}

	if (
		bytes.length >= 4 &&
		bytes[0] === 0x47 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x38
	) {
		return "image/gif";
	}

	if (
		bytes.length >= 12 &&
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return "image/webp";
	}

	const prefix = new TextDecoder()
		.decode(bytes.slice(0, Math.min(bytes.length, 256)))
		.trimStart()
		.toLowerCase();
	if (prefix.startsWith("<svg")) return "image/svg+xml";

	return undefined;
}
