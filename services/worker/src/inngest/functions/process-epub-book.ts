import { createRequire } from "node:module";
import { appendImportedHighlightsAppendix, getImportedUserHighlights } from "@my-second-brain/app";
import type { IDocumentRepository } from "@my-second-brain/app/ports/repositories";
import { parseEpub } from "@my-second-brain/clients/epub";
import { updateBookSourceAttachment } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import {
	type EpubProcessRequestedData,
	EpubProcessRequestedDataSchema,
} from "@my-second-brain/workflows/events";
import { NonRetriableError, eventType } from "inngest";
import { getWorkerDeps } from "../../context.ts";
import { createEventMetadata } from "../../events.ts";
import type { WorkerInngest } from "../client.ts";
import { fetchReaderRawSourceUrl } from "./process-document.ts";

const require = createRequire(import.meta.url);
const MAX_EPUB_BYTES = 250 * 1024 * 1024;

export interface EpubProcessError {
	readonly code: string;
	readonly message: string;
	readonly retryable: boolean;
}

function getInngest(): WorkerInngest {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

export interface EpubBookProcessDeps {
	readonly documentRepo: Pick<IDocumentRepository, "findById" | "update">;
	readonly fetchSource: (
		url: string,
		options?: { readonly authorization?: string },
	) => Promise<Result<Blob, EpubProcessError>>;
	readonly resolveReaderSourceUrl?: (
		documentId: string,
		readwiseToken: string,
	) => Promise<
		Result<
			string | undefined,
			{ readonly code: string; readonly message: string; readonly retryable: boolean }
		>
	>;
}

export interface EpubBookProcessResult {
	readonly documentId: string;
	readonly chapterCount: number;
	readonly wordCount: number;
	readonly characterCount: number;
}

function createProcessEpubBookHandler() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "process-epub-book-source",
				name: "Process EPUB Source",
				retries: 2,
				triggers: eventType("pkm/book.epub_process_requested", {
					schema: EpubProcessRequestedDataSchema,
				}),
			},
			async ({ event, step }) => {
				const epubEvent = event.data;
				const { documentId, documentUrl } = epubEvent;
				const deps = getWorkerDeps();

				await step.run("mark-book-source-processing", async () => {
					await updateAttachedBookSourceState(deps.documentRepo, documentId, {
						status: "processing",
						error: null,
						processedAt: null,
					});
				});

				let processed: EpubBookProcessResult;
				try {
					processed = await step.run("parse-epub-book", async () => {
						const result = await executeEpubBookProcessWithDeps(
							{
								documentId,
								documentUrl,
								origin: epubEvent.origin,
								...(deps.readwiseToken !== undefined && { readwiseToken: deps.readwiseToken }),
							},
							{
								documentRepo: deps.documentRepo,
								fetchSource: fetchEpubSource,
								resolveReaderSourceUrl: (id, token) =>
									fetchReaderRawSourceUrl({ documentId: id, readwiseToken: token }),
							},
						);
						if (isErr(result)) {
							throw createEpubProcessException(result.error);
						}
						return result.value;
					});
				} catch (cause) {
					await step.run("mark-book-source-failed", async () => {
						await updateAttachedBookSourceState(deps.documentRepo, documentId, {
							status: "failed",
							error: cause instanceof Error ? cause.message : "EPUB processing failed",
						});
					});
					throw cause;
				}

				await step.run("emit-book-source-ready", async () => {
					await inngest.send({
						name: "pkm/source.ready_for_synthesis",
						data: buildEpubSourceReadyEventData(epubEvent),
					});
				});

				return {
					status: "completed",
					...processed,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const processEpubBookHandler = createProcessEpubBookHandler();

export async function executeEpubBookProcessWithDeps(
	input: {
		readonly documentId: string;
		readonly documentUrl: string;
		readonly origin: EpubProcessRequestedData["origin"];
		readonly readwiseToken?: string;
	},
	deps: EpubBookProcessDeps,
): Promise<Result<EpubBookProcessResult, EpubProcessError>> {
	const documentResult = await deps.documentRepo.findById(input.documentId);
	if (isErr(documentResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to load EPUB book document: ${documentResult.error.message}`,
			retryable: true,
		});
	}
	const document = documentResult.value;
	if (document === null) {
		return err({
			code: "DOCUMENT_NOT_FOUND",
			message: `EPUB book document not found: ${input.documentId}`,
			retryable: false,
		});
	}

	let sourceUrl = input.documentUrl;
	if (
		input.origin === "reader" &&
		input.readwiseToken !== undefined &&
		deps.resolveReaderSourceUrl !== undefined
	) {
		const refreshedSource = await deps.resolveReaderSourceUrl(document.id, input.readwiseToken);
		if (isErr(refreshedSource)) {
			return err({
				code: refreshedSource.error.code,
				message: `Failed to refresh Reader EPUB source for ${document.id}: ${refreshedSource.error.message}`,
				retryable: refreshedSource.error.retryable,
			});
		}
		sourceUrl = refreshedSource.value ?? sourceUrl;
	}

	const authorization = resolveReadwiseSourceAuthorization(
		sourceUrl,
		input.readwiseToken,
		document.id,
	);
	if (isErr(authorization)) return authorization;
	const sourceResult = await deps.fetchSource(
		sourceUrl,
		authorization.value === undefined ? undefined : { authorization: authorization.value },
	);
	if (isErr(sourceResult)) return sourceResult;
	const parsedResult = await parseEpub(sourceResult.value);
	if (isErr(parsedResult)) {
		return err({
			code: parsedResult.error.code,
			message: parsedResult.error.message,
			retryable: false,
		});
	}

	const parsed = parsedResult.value;
	const importedHighlights = getImportedUserHighlights(document);
	const content = appendImportedHighlightsAppendix(parsed.markdown, importedHighlights);
	const completedAt = new Date();
	const metadata =
		updateBookSourceAttachment(
			document.modalityMetadata,
			{
				status: "completed",
				processedAt: completedAt.toISOString(),
				error: null,
				chapterCount: parsed.chapters.length,
				wordCount: parsed.wordCount,
			},
			completedAt,
		) ?? document.modalityMetadata;

	const updateResult = await deps.documentRepo.update(document.id, {
		category: "epub",
		modality: "text",
		modalityMetadata: metadata,
		content,
		htmlContent: null,
		wordCount: parsed.wordCount,
		author: document.author ?? parsed.author,
	});
	if (isErr(updateResult) || updateResult.value === null) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to store parsed EPUB: ${
				isErr(updateResult) ? updateResult.error.message : "document disappeared"
			}`,
			retryable: true,
		});
	}

	return ok({
		documentId: document.id,
		chapterCount: parsed.chapters.length,
		wordCount: parsed.wordCount,
		characterCount: content.length,
	});
}

async function fetchEpubSource(
	url: string,
	options?: { readonly authorization?: string },
): Promise<Result<Blob, EpubProcessError>> {
	try {
		const response = await fetch(url, {
			...(options?.authorization !== undefined && {
				headers: { Authorization: options.authorization },
			}),
		});
		if (!response.ok) {
			return err({
				code: "EPUB_DOWNLOAD_ERROR",
				message: `Failed to download EPUB: HTTP ${response.status}`,
				retryable: response.status === 408 || response.status === 429 || response.status >= 500,
			});
		}
		const length = Number(response.headers.get("content-length") ?? "0");
		if (Number.isFinite(length) && length > MAX_EPUB_BYTES) {
			return err({
				code: "EPUB_DOWNLOAD_ERROR",
				message: "EPUB exceeds the 250 MB processing limit",
				retryable: false,
			});
		}
		const blob = await response.blob();
		if (blob.size <= 0 || blob.size > MAX_EPUB_BYTES) {
			return err({
				code: "EPUB_DOWNLOAD_ERROR",
				message: blob.size <= 0 ? "EPUB download was empty" : "EPUB exceeds the 250 MB limit",
				retryable: false,
			});
		}
		return ok(blob);
	} catch (cause) {
		return err({
			code: "EPUB_DOWNLOAD_ERROR",
			message: `Failed to download EPUB: ${cause instanceof Error ? cause.message : "unknown error"}`,
			retryable: true,
		});
	}
}

function resolveReadwiseSourceAuthorization(
	url: string,
	readwiseToken: string | undefined,
	documentId: string,
): Result<string | undefined, EpubProcessError> {
	if (!isProtectedReadwiseSourceUrl(url)) return ok(undefined);
	if (readwiseToken === undefined || readwiseToken.trim().length === 0) {
		return err({
			code: "EPUB_SOURCE_AUTH_ERROR",
			message: `Readwise token is required to fetch protected Reader EPUB source for ${documentId}`,
			retryable: false,
		});
	}
	return ok(`Token ${readwiseToken}`);
}

export function buildEpubSourceReadyEventData(event: EpubProcessRequestedData): {
	readonly documentId: string;
	readonly sourceMaterialKind: "text";
	readonly modality: "text";
	readonly force: boolean;
	readonly readerFinalTag?: string;
	readonly metadata: ReturnType<typeof createEventMetadata>;
} {
	return {
		documentId: event.documentId,
		sourceMaterialKind: "text",
		modality: "text",
		force: event.force ?? true,
		...(event.readerFinalTag !== undefined && { readerFinalTag: event.readerFinalTag }),
		metadata: createEventMetadata("worker", event.metadata.correlationId),
	};
}

export function createEpubProcessException(error: EpubProcessError): Error {
	return error.retryable ? new Error(error.message) : new NonRetriableError(error.message);
}

function isProtectedReadwiseSourceUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		return (
			parsed.protocol === "https:" &&
			parsed.hostname === "readwise.io" &&
			parsed.pathname.startsWith("/reader/document_raw_content/")
		);
	} catch {
		return false;
	}
}

async function updateAttachedBookSourceState(
	documentRepo: Pick<IDocumentRepository, "findById" | "update">,
	documentId: string,
	update: Parameters<typeof updateBookSourceAttachment>[1],
): Promise<void> {
	const document = await documentRepo.findById(documentId);
	if (!document.ok || document.value === null) return;
	const metadata = updateBookSourceAttachment(document.value.modalityMetadata, update);
	if (metadata === null) return;
	await documentRepo.update(documentId, { modalityMetadata: metadata });
}
