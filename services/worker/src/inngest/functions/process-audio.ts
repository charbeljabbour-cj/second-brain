/**
 * Process Audio Function
 *
 * Inngest function that processes audio documents through a multi-step pipeline:
 * 1. Transcribe with Deepgram Nova-3 (diarize + timestamps)
 * 2. Preserve imported source notes/highlights and append the full transcript
 * 3. Store document with modality='audio' and AudioMeta in Postgres
 * 4. Emit completion so Knowledge Assembly performs canonical token chunking,
 *    cleanup, Voyage embedding, graph extraction, and synthesis
 */

import { createRequire } from "node:module";
import type { TranscriptionResult } from "@my-second-brain/app/ports/transcription";
import type {
	AudioMeta,
	TranscriptSegment as DomainTranscriptSegment,
} from "@my-second-brain/domain";
import { chunkDocument, docId } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import { getWorkerDeps } from "../../context.ts";
import { createEventMetadata } from "../../events.ts";
import type { WorkerInngest } from "../client.ts";

const require = createRequire(import.meta.url);

function getInngest(): WorkerInngest {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

// =============================================================================
// Types
// =============================================================================

/**
 * Dependencies for audio processing with dependency injection
 */
export interface AudioProcessDeps {
	readonly transcriptionClient: {
		transcribeUrl(
			audioUrl: string,
			options?: { language?: string; diarize?: boolean },
		): Promise<Result<TranscriptionResult, { code: string; message: string }>>;
		getModel(): string;
	};
	readonly documentRepo: {
		findById(documentId: string): Promise<
			Result<
				{
					readonly content: string | null;
					readonly modalityMetadata: Record<string, unknown> | null;
				},
				{ code: string; message: string }
			>
		>;
		updateModalityMetadata(
			documentId: string,
			modality: "audio",
			modalityMetadata: Record<string, unknown>,
			transcript: string,
		): Promise<Result<void, { code: string; message: string }>>;
	};
}

/**
 * Result of audio processing
 */
export interface AudioProcessResult {
	readonly documentId: string;
	readonly durationSec: number;
	readonly speakerCount: number;
	readonly segmentCount: number;
	readonly chunkCount: number;
	readonly totalTokens: number;
	readonly language: string;
	readonly model: string;
	readonly durationMs: number;
}

// =============================================================================
// Constants
// =============================================================================

const FULL_EPISODE_TRANSCRIPT_HEADING = "## Full episode transcript";

// =============================================================================
// Inngest Function
// =============================================================================

/**
 * Process audio handler
 *
 * Triggered by pkm/audio.process_requested events.
 * Acquires and stores the full transcript before shared Knowledge Assembly.
 */
function createProcessAudioHandler() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "process-audio",
				name: "Process Audio Document",
				retries: 2,
				triggers: { event: "pkm/audio.process_requested" },
			},
			async ({ event, step }) => {
				const { documentId, audioUrl, contentType, language, metadata, readerFinalTag } =
					event.data;

				// Step 1: Transcribe audio and merge it into the stored source document.
				const audioResult = await step.run("transcribe-audio", async () => {
					const deps = getWorkerDeps();

					const result = await executeProcessAudioWithDeps(
						{
							documentId,
							audioUrl,
							contentType,
							...(language != null && { language }),
							force: false,
							correlationId: metadata.correlationId,
						},
						{
							transcriptionClient: deps.deepgramClient,
							documentRepo: {
								async findById(docId) {
									const r = await deps.documentRepo.findById(docId);
									if (!r.ok) return err({ code: r.error.code as string, message: r.error.message });
									if (r.value === null) {
										return err({ code: "NOT_FOUND", message: `Document not found: ${docId}` });
									}
									return ok({
										content: r.value.content,
										modalityMetadata: r.value.modalityMetadata,
									});
								},
								async updateModalityMetadata(docId, mod, meta, transcript) {
									const r = await deps.documentRepo.updateModalityMetadata(
										docId,
										mod,
										meta as unknown as Record<string, unknown>,
										transcript,
									);
									if (!r.ok) return err({ code: r.error.code as string, message: r.error.message });
									return ok(undefined);
								},
							},
						},
					);

					if (isErr(result)) {
						throw new Error(`Audio processing failed: ${result.error.message}`);
					}

					return result.value;
				});

				// Step 2: Emit completion event
				await step.run("emit-completion", async () => {
					await inngest.send({
						name: "pkm/audio.process_completed",
						data: {
							documentId,
							durationSec: audioResult.durationSec,
							speakerCount: audioResult.speakerCount,
							segmentCount: audioResult.segmentCount,
							chunkCount: audioResult.chunkCount,
							language: audioResult.language,
							...(readerFinalTag !== undefined && { readerFinalTag }),
							metadata: createEventMetadata("worker", metadata.correlationId),
						},
					});
				});

				return {
					documentId,
					status: "completed",
					language: audioResult.language,
					durationSec: audioResult.durationSec,
					chunkCount: audioResult.chunkCount,
				};
			},
		);
	} catch {
		return undefined;
	}
}

export const processAudioHandler = createProcessAudioHandler();

// =============================================================================
// Testable Function with Dependency Injection
// =============================================================================

/**
 * Execute audio processing with injected dependencies.
 *
 * This is the real implementation that performs the full pipeline:
 * transcribe -> preserve source material -> store. The completion bridge then
 * invokes the shared text Knowledge Assembly pipeline.
 */
export async function executeProcessAudioWithDeps(
	data: {
		documentId: string;
		audioUrl: string;
		contentType: string;
		language?: string;
		force?: boolean;
		correlationId: string;
	},
	deps: AudioProcessDeps,
): Promise<Result<AudioProcessResult, { code: string; message: string }>> {
	const startTime = Date.now();
	const { documentId, audioUrl, language } = data;

	const documentResult = await deps.documentRepo.findById(documentId);
	if (isErr(documentResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to load document ${documentId}: ${documentResult.error.message}`,
		});
	}

	if (data.force !== true && hasStoredFullTranscript(documentResult.value)) {
		const content = documentResult.value.content ?? "";
		const metadata = documentResult.value.modalityMetadata ?? {};
		const chunkResult = chunkDocument(docId(documentId), content, {
			preserveParagraphs: true,
			preserveSentences: true,
			includeSections: true,
		});
		const transcriptSegments = metadata["transcriptSegments"];
		return ok({
			documentId,
			durationSec: readFiniteNumber(metadata["durationSec"]),
			speakerCount: readFiniteNumber(metadata["speakerCount"]),
			segmentCount: Array.isArray(transcriptSegments) ? transcriptSegments.length : 0,
			chunkCount: chunkResult.ok ? chunkResult.value.chunks.length : 0,
			totalTokens: 0,
			language: readNonEmptyString(metadata["language"]) ?? "unknown",
			model: readNonEmptyString(metadata["transcriptProvider"]) ?? "stored_transcript",
			durationMs: Date.now() - startTime,
		});
	}

	// Stage 1: Transcribe with Deepgram Nova-3
	const transcribeOptions: { language?: string; diarize?: boolean } = { diarize: true };
	if (language !== undefined) {
		transcribeOptions.language = language;
	}
	const transcriptionResult = await deps.transcriptionClient.transcribeUrl(
		audioUrl,
		transcribeOptions,
	);

	if (isErr(transcriptionResult)) {
		return err({
			code: "TRANSCRIPTION_ERROR",
			message: `Transcription failed for ${documentId}: ${transcriptionResult.error.message}`,
		});
	}

	const transcription = transcriptionResult.value;

	if (transcription.transcript.trim().length === 0) {
		return err({
			code: "TRANSCRIPTION_ERROR",
			message: `No transcript content produced for ${documentId}`,
		});
	}

	// Stage 2: Preserve imported notes/highlights and append the full transcript.
	// The completion bridge sends this merged text through the standard token-based
	// chunking, cleanup, embedding, graph, and synthesis pipeline.
	const domainSegments: readonly DomainTranscriptSegment[] = transcription.segments.map((seg) => ({
		start: seg.start,
		end: seg.end,
		text: seg.text,
		...(seg.speaker !== undefined && { speaker: seg.speaker }),
	}));

	const audioMeta: AudioMeta & Record<string, unknown> = {
		...(documentResult.value.modalityMetadata ?? {}),
		modality: "audio",
		durationSec: transcription.durationSec,
		speakerCount: transcription.speakerCount,
		language: transcription.language,
		transcriptSegments: domainSegments,
		sourceAudioUrl: audioUrl,
		sourceCoverage: "full_transcript",
		transcriptCoverage: "full",
	};
	const mergedContent = appendFullEpisodeTranscript(
		documentResult.value.content,
		transcription.transcript,
	);

	const updateResult = await deps.documentRepo.updateModalityMetadata(
		documentId,
		"audio",
		audioMeta,
		mergedContent,
	);

	if (isErr(updateResult)) {
		return err({
			code: "INGEST_DB_ERROR",
			message: `Failed to update document metadata for ${documentId}: ${updateResult.error.message}`,
		});
	}

	const durationMs = Date.now() - startTime;
	const chunkResult = chunkDocument(docId(documentId), mergedContent, {
		preserveParagraphs: true,
		preserveSentences: true,
		includeSections: true,
	});

	return ok({
		documentId,
		durationSec: transcription.durationSec,
		speakerCount: transcription.speakerCount,
		segmentCount: transcription.segments.length,
		chunkCount: chunkResult.ok ? chunkResult.value.chunks.length : 0,
		totalTokens: 0,
		language: transcription.language,
		model: deps.transcriptionClient.getModel(),
		durationMs,
	});
}

function hasStoredFullTranscript(document: {
	readonly content: string | null;
	readonly modalityMetadata: Record<string, unknown> | null;
}): boolean {
	return (
		document.modalityMetadata?.["transcriptCoverage"] === "full" &&
		document.content?.includes(FULL_EPISODE_TRANSCRIPT_HEADING) === true
	);
}

function readFiniteNumber(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function readNonEmptyString(value: unknown): string | undefined {
	return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function appendFullEpisodeTranscript(existingContent: string | null, transcript: string): string {
	const content = existingContent?.trim() ?? "";
	const existingHeadingIndex = content.indexOf(FULL_EPISODE_TRANSCRIPT_HEADING);
	const baseContent =
		existingHeadingIndex < 0 ? content : content.slice(0, existingHeadingIndex).trim();
	return [baseContent, FULL_EPISODE_TRANSCRIPT_HEADING, transcript.trim()]
		.filter((part) => part.length > 0)
		.join("\n\n");
}
