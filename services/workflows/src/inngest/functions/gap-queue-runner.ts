/**
 * Gap Queue Automation Workflow
 *
 * Runs safe, permissioned Gap Queue items through the shared application use case.
 */

import { createRequire } from "node:module";
import {
	type GapQueueAutomationExecutionResult,
	type GapQueueAutomationExecutorInput,
	type GapQueueAutomationInput,
	type GapQueueAutomationRunResult,
	type IGapQueueAutomationExecutor,
	READER_INGESTION_TAGS,
	runEligibleGapQueueItems,
	runGapQueueAutomationItem,
} from "@my-second-brain/app";
import { detectDocumentFormatFromUrl, detectVideoPlatformFromUrl } from "@my-second-brain/domain";
import { isErr } from "@my-second-brain/shared";
import { getWorkflowDeps } from "../../context.ts";
import { type WorkflowDeps, createGapQueueAutomationDeps } from "../../deps.ts";
import type { InngestClient } from "../client.ts";
import { createEventMetadata } from "../events.ts";
import { inngestLogger as logger } from "../logger.ts";

const require = createRequire(import.meta.url);

const GAP_QUEUE_AUTOMATION_CRON = "15 * * * *";

function getInngest(): InngestClient {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

export async function executeGapQueueAutomationWithDeps(
	input: GapQueueAutomationInput,
	deps: WorkflowDeps,
): Promise<GapQueueAutomationRunResult> {
	const result = await runEligibleGapQueueItems(input, {
		...createGapQueueAutomationDeps(deps),
		executor: createWorkflowGapQueueExecutor(deps, getInngest()),
	});
	if (isErr(result)) {
		throw new Error(result.error.message);
	}
	return result.value;
}

export async function executeGapQueueAutomationItemWithDeps(
	itemId: string,
	deps: WorkflowDeps,
): Promise<GapQueueAutomationRunResult> {
	const result = await runGapQueueAutomationItem(
		{ id: itemId },
		{
			...createGapQueueAutomationDeps(deps),
			executor: createWorkflowGapQueueExecutor(deps, getInngest()),
		},
	);
	if (isErr(result)) {
		throw new Error(result.error.message);
	}

	const item = result.value;
	return {
		scanned: 1,
		succeeded: item.runStatus === "succeeded" ? 1 : 0,
		retryableFailed: item.runStatus === "retryable_failed" ? 1 : 0,
		terminalFailed: item.runStatus === "terminal_failed" ? 1 : 0,
		refused: item.runStatus === "refused" ? 1 : 0,
		skippedBySourceOrigin: 0,
		results: [item],
	};
}

export function createWorkflowGapQueueExecutor(
	deps: WorkflowDeps,
	inngest: InngestClient,
): IGapQueueAutomationExecutor {
	return {
		async run(input): Promise<GapQueueAutomationExecutionResult> {
			switch (input.item.gapType) {
				case "fetch_reader_html":
					return fetchReaderHtmlGap(input, deps);
				case "rerun_embeddings":
					return emitIndexRequested(input, inngest);
				case "rerun_enrichment":
				case "rerun_graph_extraction":
				case "rerun_topic_synthesis":
					return emitSourceReady(input, deps, inngest);
				case "fetch_public_transcript":
				case "transcribe_uploaded_media":
					return emitMediaProcessingRequested(input, deps, inngest);
				case "reprocess_uploaded_file":
				case "parse_owned_document":
					return emitUploadedSourceProcessingRequested(input, deps, inngest);
				default:
					return {
						ok: false,
						retryable: false,
						reason: `No workflow executor is configured for gap type ${input.item.gapType}.`,
						metadata: { gapType: input.item.gapType },
					};
			}
		},
	};
}

async function fetchReaderHtmlGap(
	input: GapQueueAutomationExecutorInput,
	deps: WorkflowDeps,
): Promise<GapQueueAutomationExecutionResult> {
	if (input.sourceProfile.origin !== "reader") {
		return {
			ok: false,
			retryable: false,
			reason: `Reader HTML fetch can only run for reader sources, not ${input.sourceProfile.origin}.`,
			metadata: { sourceOrigin: input.sourceProfile.origin },
		};
	}

	const readerDocument = await deps.readerClient.getDocument(input.item.documentId);
	if (isErr(readerDocument)) {
		return retryableFailure(
			`Reader document fetch failed: ${formatPortError(readerDocument.error)}.`,
		);
	}
	if (readerDocument.value === null) {
		return terminalFailure("Reader document no longer exists upstream.");
	}

	const content = normalizeOptionalContent(readerDocument.value.content);
	const htmlContent = normalizeOptionalContent(readerDocument.value.htmlContent);
	if (content === null && htmlContent === null) {
		return retryableFailure("Reader document returned no text or HTML content.");
	}

	const update = await deps.documentRepo.update(input.item.documentId, {
		...(content !== null && { content }),
		...(htmlContent !== null && { htmlContent }),
		summary: readerDocument.value.summary,
		wordCount: readerDocument.value.wordCount,
	});
	if (isErr(update)) {
		return retryableFailure(`Local document update failed: ${update.error.message}.`);
	}
	if (update.value === null) {
		return terminalFailure("Local document record not found for Reader HTML update.");
	}

	return {
		ok: true,
		reason: "Fetched Reader HTML and updated the local source document.",
		metadata: {
			documentId: input.item.documentId,
			contentLength: content?.length ?? 0,
			htmlContentLength: htmlContent?.length ?? 0,
		},
	};
}

async function emitIndexRequested(
	input: GapQueueAutomationExecutorInput,
	inngest: InngestClient,
): Promise<GapQueueAutomationExecutionResult> {
	await inngest.send({
		name: "pkm/index.requested",
		data: {
			documentId: input.item.documentId,
			scope: "raw",
			force: true,
			metadata: createEventMetadata("workflow"),
		},
	});
	return {
		ok: true,
		reason: "Queued raw vector re-indexing for the source document.",
		metadata: { emittedEvent: "pkm/index.requested", scope: "raw" },
	};
}

async function emitSourceReady(
	input: GapQueueAutomationExecutorInput,
	deps: WorkflowDeps,
	inngest: InngestClient,
): Promise<GapQueueAutomationExecutionResult> {
	const document = await deps.documentRepo.findById(input.item.documentId);
	if (isErr(document))
		return retryableFailure(`Document lookup failed: ${document.error.message}.`);
	if (document.value === null) return terminalFailure("Local document record not found.");

	await inngest.send({
		name: "pkm/source.ready_for_synthesis",
		data: {
			documentId: input.item.documentId,
			sourceMaterialKind: inferSourceMaterialKind(
				document.value.modality,
				document.value.htmlContent,
			),
			modality: document.value.modality,
			force: true,
			metadata: createEventMetadata("workflow"),
		},
	});
	return {
		ok: true,
		reason: "Queued Knowledge Assembly to rerun enrichment, graph, and topic synthesis.",
		metadata: { emittedEvent: "pkm/source.ready_for_synthesis", modality: document.value.modality },
	};
}

async function emitMediaProcessingRequested(
	input: GapQueueAutomationExecutorInput,
	deps: WorkflowDeps,
	inngest: InngestClient,
): Promise<GapQueueAutomationExecutionResult> {
	const document = await deps.documentRepo.findById(input.item.documentId);
	if (isErr(document))
		return retryableFailure(`Document lookup failed: ${document.error.message}.`);
	if (document.value === null) return terminalFailure("Local document record not found.");

	if (document.value.modality === "video") {
		if (hasReaderIngestionTag(document.value.tags)) {
			return terminalFailure(
				"Reader videos are deferred to Video Queue and require an explicit manual processing request.",
			);
		}

		await inngest.send({
			name: "pkm/video.process_requested",
			data: {
				documentId: document.value.id,
				videoUrl: document.value.url,
				sourcePlatform: detectVideoPlatformFromUrl(document.value.url),
				force: true,
				metadata: createEventMetadata("workflow"),
			},
		});
		return eventQueued("pkm/video.process_requested", "Queued video transcript processing.");
	}

	if (document.value.modality === "audio") {
		await inngest.send({
			name: "pkm/audio.process_requested",
			data: {
				documentId: document.value.id,
				audioUrl: document.value.url,
				contentType: "audio/mpeg",
				force: true,
				metadata: createEventMetadata("workflow"),
			},
		});
		return eventQueued("pkm/audio.process_requested", "Queued audio transcription.");
	}

	return terminalFailure(
		`Transcript automation requires an audio or video document, not ${document.value.modality}.`,
	);
}

function hasReaderIngestionTag(tags: Readonly<Record<string, string>>): boolean {
	const tagNames = new Set(Object.keys(tags));
	return Object.values(READER_INGESTION_TAGS).some((tag) => tagNames.has(tag));
}

async function emitUploadedSourceProcessingRequested(
	input: GapQueueAutomationExecutorInput,
	deps: WorkflowDeps,
	inngest: InngestClient,
): Promise<GapQueueAutomationExecutionResult> {
	const document = await deps.documentRepo.findById(input.item.documentId);
	if (isErr(document))
		return retryableFailure(`Document lookup failed: ${document.error.message}.`);
	if (document.value === null) return terminalFailure("Local document record not found.");

	switch (document.value.modality) {
		case "document":
			await inngest.send({
				name: "pkm/document.process_requested",
				data: {
					documentId: document.value.id,
					documentUrl: document.value.url,
					...(detectDocumentFormatFromUrl(document.value.url) !== null && {
						format: detectDocumentFormatFromUrl(document.value.url) ?? undefined,
					}),
					force: true,
					metadata: createEventMetadata("workflow"),
				},
			});
			return eventQueued("pkm/document.process_requested", "Queued structured document parsing.");
		case "image":
			await inngest.send({
				name: "pkm/image.process_requested",
				data: {
					documentId: document.value.id,
					imageUrl: document.value.url,
					force: true,
					metadata: createEventMetadata("workflow"),
				},
			});
			return eventQueued("pkm/image.process_requested", "Queued image/OCR processing.");
		case "video":
		case "audio":
			return emitMediaProcessingRequested(input, deps, inngest);
		default:
			return terminalFailure(
				`Uploaded source reprocessing is not configured for ${document.value.modality} documents.`,
			);
	}
}

function inferSourceMaterialKind(
	modality: "text" | "audio" | "image" | "video" | "document",
	htmlContent: string | null,
) {
	switch (modality) {
		case "audio":
		case "video":
			return "transcript" as const;
		case "image":
			return "vision_description" as const;
		case "document":
			return "parsed_document" as const;
		case "text":
			return htmlContent ? ("html" as const) : ("text" as const);
	}
}

function eventQueued(eventName: string, reason: string): GapQueueAutomationExecutionResult {
	return {
		ok: true,
		reason,
		metadata: { emittedEvent: eventName },
	};
}

function terminalFailure(reason: string): GapQueueAutomationExecutionResult {
	return { ok: false, retryable: false, reason };
}

function retryableFailure(reason: string): GapQueueAutomationExecutionResult {
	return { ok: false, retryable: true, reason };
}

function normalizeOptionalContent(value: string | null | undefined): string | null {
	if (value === undefined || value === null) return null;
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : null;
}

function formatPortError(error: unknown): string {
	if (typeof error === "object" && error !== null && "message" in error) {
		const message = (error as { readonly message?: unknown }).message;
		if (typeof message === "string" && message.trim().length > 0) return message;
	}
	if (error instanceof Error && error.message.trim().length > 0) return error.message;
	if (typeof error === "string" && error.trim().length > 0) return error;
	return "Unknown error";
}

function createGapQueueAutomationScheduled() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "gap-queue-automation-scheduled",
				name: "Gap Queue Automation (Scheduled)",
				concurrency: { limit: 1 },
				retries: 2,
				triggers: { cron: GAP_QUEUE_AUTOMATION_CRON },
			},
			async ({ step }) => {
				logger.info("Starting scheduled Gap Queue automation");

				const result = await step.run("run-eligible-gap-queue-items", async () =>
					executeGapQueueAutomationWithDeps({ limit: 50 }, getWorkflowDeps()),
				);

				logger.info("Scheduled Gap Queue automation completed", result);
				return {
					status: "completed",
					...result,
				};
			},
		);
	} catch {
		return undefined;
	}
}

function createGapQueueAutomationManual() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "gap-queue-automation-manual",
				name: "Gap Queue Automation (Manual)",
				concurrency: { limit: 1 },
				retries: 2,
				triggers: { event: "pkm/gap_queue.run_requested" },
			},
			async ({ event, step }) => {
				const { limit, itemId, sourceOrigin, gapType, metadata } = event.data;
				logger.info("Starting manual Gap Queue automation", {
					limit,
					itemId,
					sourceOrigin,
					gapType,
					correlationId: metadata.correlationId,
				});

				const result = await step.run("run-gap-queue-items", async () =>
					itemId !== undefined
						? executeGapQueueAutomationItemWithDeps(itemId, getWorkflowDeps())
						: executeGapQueueAutomationWithDeps(
								{
									...(limit !== undefined && { limit }),
									...(sourceOrigin !== undefined && { sourceOrigin }),
									...(gapType !== undefined && { gapType }),
								},
								getWorkflowDeps(),
							),
				);

				await step.run("emit-completion-event", async () => {
					await inngest.send({
						name: "pkm/gap_queue.run_completed",
						data: {
							scanned: result.scanned,
							succeeded: result.succeeded,
							retryableFailed: result.retryableFailed,
							terminalFailed: result.terminalFailed,
							refused: result.refused,
							skippedBySourceOrigin: result.skippedBySourceOrigin,
							metadata: createEventMetadata("workflow", metadata.correlationId),
						},
					});
				});

				logger.info("Manual Gap Queue automation completed", {
					...result,
					correlationId: metadata.correlationId,
				});

				return {
					status: "completed",
					correlationId: metadata.correlationId,
					...result,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const gapQueueAutomationScheduled = createGapQueueAutomationScheduled();
export const gapQueueAutomationManual = createGapQueueAutomationManual();
