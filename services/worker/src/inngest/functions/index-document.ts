/**
 * Index Document Function
 *
 * Inngest function that processes index requests for documents.
 *
 * - scope: "raw"     → chunk + embed raw text, emit embedded-images event for
 *                       text-modality articles that contain extractable images
 * - scope: "curated" → embed approved/edited highlights and upsert them into
 *                       Qdrant as pointType: "highlight" (text_dense + sparse)
 */

import { createRequire } from "node:module";
import { getImportedUserHighlights } from "@my-second-brain/app";
import type { VectorPoint, VectorPointPayload } from "@my-second-brain/app/ports/vector-store";
import {
	PointType,
	estimateTokenCount,
	extractImagesFromHtml,
	generateSparseVector,
} from "@my-second-brain/domain";
import { isErr } from "@my-second-brain/shared";
import { getWorkerDeps } from "../../context.ts";
import type { WorkerDeps } from "../../deps.ts";
import { createEventMetadata } from "../../events.ts";
import { batchByTokenBudget } from "../../pipeline/utils.ts";
import { toUUID } from "../../utils/ids.ts";
import type { WorkerInngest } from "../client.ts";

const require = createRequire(import.meta.url);

function getInngest(): WorkerInngest {
	return (require("../client.ts") as typeof import("../client.ts")).inngest;
}

// =============================================================================
// Function Implementation
// =============================================================================

/**
 * Index document handler
 *
 * Triggered by pkm/index.requested events.
 * Processes a document through the indexing pipeline.
 */
function createIndexDocumentHandler() {
	try {
		const inngest = getInngest();
		return inngest.createFunction(
			{
				id: "index-document",
				name: "Index Document",
				idempotency:
					"event.data.documentId + ':' + event.data.scope + ':' + event.data.metadata.correlationId",
				// All text indexing shares one Voyage quota. Serial execution prevents
				// background highlight syncs from exhausting it in parallel.
				concurrency: { limit: 1 },
				priority: {
					run: "event.data.force == true && event.data.scope == 'curated' ? 900 : event.data.readerFinalTag != null ? 600 : event.data.scope == 'curated' ? 300 : 0",
				},
				throttle: {
					limit: 2,
					period: "1m",
				},
				retries: 3,
				triggers: { event: "pkm/index.requested" },
			},
			async ({ event, step }) => {
				const { documentId, scope, force, metadata, readerFinalTag } = event.data;

				// Run the indexing pipeline through the injectable function
				const result = await step.run("run-pipeline", async () => {
					const execution = await executeIndexDocumentWithDeps(
						{
							documentId,
							scope,
							force: force ?? false,
							correlationId: metadata.correlationId,
							...(readerFinalTag !== undefined && { readerFinalTag }),
						},
						getWorkerDeps(),
					);
					if (execution.status === "failed") {
						throw new Error(execution.error ?? `Indexing failed for ${documentId}`);
					}
					return execution;
				});

				return result;
			},
		);
	} catch {
		return undefined;
	}
}

export const indexDocumentHandler = createIndexDocumentHandler();

// =============================================================================
// Testable Function with Dependency Injection
// =============================================================================

/**
 * Execute index document with injected dependencies
 *
 * This function allows testing with mock dependencies.
 */
export async function executeIndexDocumentWithDeps(
	data: {
		documentId: string;
		scope: "raw" | "curated";
		force?: boolean;
		correlationId: string;
		readerFinalTag?: string;
		wait?: (milliseconds: number) => Promise<void>;
	},
	deps: WorkerDeps,
): Promise<{
	documentId: string;
	scope: "raw" | "curated";
	status: "completed" | "failed" | "skipped";
	highlightCount?: number;
	metrics?: {
		totalChunks: number;
		cachedChunks: number;
		totalTokens: number;
		durationMs: number;
	};
	error?: string;
}> {
	const { documentId, scope, force, correlationId, readerFinalTag, wait } = data;

	// Check if already indexed (unless force)
	if (!force) {
		const existingJob = await deps.indexingJobRepo.getLatestForDocument(documentId, scope);
		if (!isErr(existingJob) && existingJob.value?.status === "completed") {
			return {
				documentId,
				scope,
				status: "skipped",
			};
		}
	}

	// Create a job record
	const jobResult = await deps.indexingJobRepo.create({
		documentId,
		scope,
		status: "pending",
		priority: 0,
		...(isUuid(correlationId) && { correlationId }),
	});

	if (isErr(jobResult)) {
		return {
			documentId,
			scope,
			status: "failed",
			error: jobResult.error.message,
		};
	}

	const jobId = jobResult.value.id;

	// Mark job as started
	await deps.indexingJobRepo.markStarted(jobId);

	// -------------------------------------------------------------------------
	// Raw scope: chunk + embed document content
	// -------------------------------------------------------------------------
	if (scope === "raw") {
		const pipelineResult = await deps.pipeline.process(documentId, jobId);

		if (isErr(pipelineResult)) {
			await deps.indexingJobRepo.markFailed(
				jobId,
				pipelineResult.error.message,
				pipelineResult.error.cause instanceof Error ? pipelineResult.error.cause.stack : undefined,
			);

			return {
				documentId,
				scope,
				status: "failed",
				error: pipelineResult.error.message,
			};
		}

		await deps.indexingJobRepo.markCompleted(jobId);

		// Emit embedded-images event for text articles that contain images.
		// This fires for every raw (re)index so that image vectors are always
		// present even after a Qdrant reset or reindex-all operation.
		await emitEmbeddedImagesEventIfNeeded(documentId, correlationId, deps);

		// Emit completion event
		await deps.inngest.send({
			name: "pkm/index.completed",
			data: {
				documentId,
				scope,
				chunkCount: pipelineResult.value.metrics.totalChunks,
				highlightCount: 0,
				conceptCount: 0,
				...(readerFinalTag !== undefined && { readerFinalTag }),
				metadata: createEventMetadata("worker", correlationId),
			},
		});

		return {
			documentId,
			scope,
			status: "completed",
			metrics: pipelineResult.value.metrics,
		};
	}

	// -------------------------------------------------------------------------
	// Curated scope: embed approved/edited highlights
	// -------------------------------------------------------------------------
	let highlightCount: number;
	try {
		highlightCount = await indexCuratedHighlights(documentId, deps, wait);
	} catch (cause) {
		const message = cause instanceof Error ? cause.message : "Curated highlight indexing failed";
		await deps.indexingJobRepo.markFailed(jobId, message);
		return { documentId, scope, status: "failed", error: message };
	}

	await deps.indexingJobRepo.markCompleted(jobId);

	// Emit completion event
	await deps.inngest.send({
		name: "pkm/index.completed",
		data: {
			documentId,
			scope,
			chunkCount: 0,
			highlightCount,
			conceptCount: 0,
			...(readerFinalTag !== undefined && { readerFinalTag }),
			metadata: createEventMetadata("worker", correlationId),
		},
	});

	return {
		documentId,
		scope,
		status: "completed",
		highlightCount,
	};
}

// =============================================================================
// Helpers
// =============================================================================

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
	return UUID_PATTERN.test(value);
}

/**
 * Fetch generated and imported user highlights for a document, embed them, and upsert
 * into Qdrant as `pointType: "highlight"` in the `text_dense` and `sparse` vector slots.
 *
 * Returns the number of highlights successfully indexed.
 */
async function indexCuratedHighlights(
	documentId: string,
	deps: WorkerDeps,
	wait?: (milliseconds: number) => Promise<void>,
): Promise<number> {
	const approvalsResult = await deps.approvalRepo.findByDocumentId(documentId);
	if (isErr(approvalsResult)) {
		throw new Error(`Failed to load generated highlights: ${approvalsResult.error.message}`);
	}
	const activeApprovals = dedupeApprovalsByText(
		approvalsResult.value.filter((a) => a.status === "approved" || a.status === "edited"),
	);
	const documentResult = await deps.documentRepo.findById(documentId);
	if (isErr(documentResult)) {
		throw new Error(`Failed to load imported highlights: ${documentResult.error.message}`);
	}
	const importedHighlights =
		documentResult.value === null ? [] : getImportedUserHighlights(documentResult.value);

	const records: CuratedHighlightRecord[] = [
		...activeApprovals.map((approval) => ({
			pointKey: `system_highlight_${normalizeHighlightText(approval.editedText ?? approval.originalText)}`,
			highlightId: approval.id,
			text: approval.editedText ?? approval.originalText,
			tags: ["system_highlight"] as const,
			createdAt: approval.createdAt,
			metadata: {
				origin: "system_highlight",
				approvalId: approval.id,
				readwiseHighlightId: approval.readwiseHighlightId,
			},
		})),
		...importedHighlights.map((highlight) => ({
			pointKey: `user_highlight_${highlight.id}`,
			highlightId: highlight.id,
			text: highlight.text,
			tags: [...new Set(["user_highlight", "readwise", ...highlight.tags])],
			createdAt: parseHighlightDate(highlight.highlightedAt),
			metadata: {
				origin: "user_highlight",
				readwiseHighlightId: highlight.id,
				note: highlight.note,
				startSec: highlight.startSec,
				location: highlight.location,
				locationType: highlight.locationType,
				sourceUrl: highlight.url,
				rawText: highlight.rawText,
			},
		})),
	];

	if (records.length === 0) return 0;

	const embeddings = await embedCuratedHighlightRecords(records, deps, wait);

	const now = new Date();
	const points: VectorPoint[] = await Promise.all(
		records.map(async (record, i) => {
			const text = record.text;
			const sparseVector = generateSparseVector(text);
			const payload: VectorPointPayload = {
				pointType: PointType.Highlight,
				documentId,
				highlightId: record.highlightId,
				text,
				tokenCount: estimateTokenCount(text),
				tags: record.tags,
				createdAt: record.createdAt ?? now,
				metadata: record.metadata,
			};

			return {
				id: await toUUID(`${documentId}_${record.pointKey}`),
				vector: embeddings[i]?.vector ?? [],
				payload,
				...(sparseVector.indices.length > 0 && { sparseVector }),
			};
		}),
	);

	// Filter out any points that ended up with zero-length vectors (embed failure)
	const validPoints = points.filter((p) => p.vector.length > 0);
	if (validPoints.length !== records.length) {
		throw new Error(
			`Curated highlight embedding count mismatch: expected ${records.length}, received ${validPoints.length}`,
		);
	}

	const upsertResult = await deps.qdrantClient.upsertBatch(validPoints);
	if (isErr(upsertResult)) {
		throw new Error(`Failed to store curated highlights: ${upsertResult.error.message}`);
	}

	return validPoints.length;
}

type CuratedHighlightRecord = {
	readonly pointKey: string;
	readonly highlightId: string;
	readonly text: string;
	readonly tags: readonly string[];
	readonly createdAt: Date | null;
	readonly metadata: Record<string, unknown>;
};

async function embedCuratedHighlightRecords(
	records: readonly CuratedHighlightRecord[],
	deps: WorkerDeps,
	wait?: (milliseconds: number) => Promise<void>,
): Promise<readonly { readonly vector: readonly number[] }[]> {
	const embeddingBatches = batchByTokenBudget(
		records,
		(record) => estimateTokenCount(record.text),
		CURATED_EMBEDDING_BATCH_SIZE,
		CURATED_EMBEDDING_BATCH_TOKEN_LIMIT,
	);
	const embeddings: Array<{ readonly vector: readonly number[] }> = [];
	for (let batchIndex = 0; batchIndex < embeddingBatches.length; batchIndex++) {
		const batch = embeddingBatches[batchIndex];
		if (batch === undefined) continue;
		if (batchIndex > 0) {
			await (wait ?? delay)(CURATED_EMBEDDING_BATCH_DELAY_MS);
		}
		const embedResult = await deps.voyageEmbeddingClient.embedBatch(
			batch.map((record) => record.text),
		);
		if (isErr(embedResult)) {
			throw new Error(`Failed to embed curated highlights: ${embedResult.error.message}`);
		}
		if (embedResult.value.embeddings.length !== batch.length) {
			throw new Error(
				`Curated highlight embedding count mismatch: expected ${batch.length}, received ${embedResult.value.embeddings.length}`,
			);
		}
		embeddings.push(...embedResult.value.embeddings);
	}
	return embeddings;
}

const CURATED_EMBEDDING_BATCH_SIZE = 128;
const CURATED_EMBEDDING_BATCH_TOKEN_LIMIT = 6_000;
const CURATED_EMBEDDING_BATCH_DELAY_MS = 61_000;

function delay(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function parseHighlightDate(value: string | null): Date | null {
	if (value === null) return null;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

function dedupeApprovalsByText<
	T extends { readonly originalText: string; readonly editedText: string | null },
>(approvals: readonly T[]): readonly T[] {
	const unique = new Map<string, T>();
	for (const approval of approvals) {
		unique.set(normalizeHighlightText(approval.editedText ?? approval.originalText), approval);
	}
	return [...unique.values()];
}

function normalizeHighlightText(text: string): string {
	return text.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

/**
 * Emit `pkm/embedded_images.process_requested` for a text-modality document
 * that has extractable images in its HTML content.
 *
 * Best-effort: failures are silently swallowed — raw indexing already succeeded.
 */
async function emitEmbeddedImagesEventIfNeeded(
	documentId: string,
	correlationId: string,
	deps: WorkerDeps,
): Promise<void> {
	const docResult = await deps.documentRepo.findById(documentId);
	if (isErr(docResult) || docResult.value === null) return;

	const doc = docResult.value;
	if (doc.modality !== "text" || doc.htmlContent === null) return;

	const images = extractImagesFromHtml(doc.htmlContent);
	if (images.length === 0) return;

	await deps.inngest.send({
		name: "pkm/embedded_images.process_requested",
		data: {
			documentId,
			images,
			metadata: createEventMetadata("worker", correlationId),
		},
	});
}
