/**
 * Batch Index Function
 *
 * Inngest function that processes multiple documents for indexing.
 * Handles bulk indexing requests efficiently.
 */

import { isErr } from "@my-second-brain/shared";
import { getWorkerDeps } from "../../context.ts";
import { createEventMetadata } from "../../events.ts";
import { inngest } from "../client.ts";

// =============================================================================
// Function Implementation
// =============================================================================

/**
 * Batch index handler
 *
 * Processes multiple documents for indexing by fanning out to individual index requests.
 * Useful for reindexing operations or initial bulk import.
 */
export const batchIndexHandler = inngest.createFunction(
	{
		id: "batch-index-documents",
		name: "Batch Index Documents",
		retries: 2,
		triggers: { event: "pkm/sync.completed" },
	},
	async ({ event, step }) => {
		const { insertedIds, metadata } = event.data;

		if (insertedIds.length === 0) {
			return {
				status: "skipped",
				reason: "No new documents to index",
			};
		}

		// Step 1: Send index requests for each new document
		await step.run("send-index-requests", async () => {
			const events = insertedIds.map((documentId: string) => ({
				name: "pkm/index.requested" as const,
				data: {
					documentId,
					scope: "raw" as const,
					force: false,
					metadata: createEventMetadata("worker", metadata.correlationId),
				},
			}));

			await inngest.send(events);

			return {
				sentCount: events.length,
			};
		});

		return {
			status: "completed",
			documentCount: insertedIds.length,
		};
	},
);

/**
 * Reindex all documents handler
 *
 * Triggered manually to reindex all documents.
 * Useful after model upgrades or collection recreation.
 */
export const reindexAllHandler = inngest.createFunction(
	{
		id: "reindex-all-documents",
		name: "Reindex All Documents",
		retries: 1,
		triggers: {
			event: "pkm/index.requested",
			if: "event.data.documentId == '__all__'",
		},
	},
	async ({ event, step }) => {
		const { scope, metadata } = event.data;

		// Step 1: Get all document IDs
		const documentIds = await step.run("get-all-documents", async () => {
			const result = await getWorkerDeps().documentRepo.findAll({ limit: 10000, offset: 0 });
			if (isErr(result)) {
				return [] as string[];
			}
			return result.value.items.map((doc) => String(doc.id));
		});

		if (documentIds.length === 0) {
			return {
				status: "skipped",
				reason: "No documents found",
			};
		}

		// Step 2: Send index requests in batches
		const batchSize = 50;
		const batches = Math.ceil(documentIds.length / batchSize);

		for (let i = 0; i < batches; i++) {
			const batchIds = documentIds.slice(i * batchSize, (i + 1) * batchSize);

			await step.run(`send-batch-${i}`, async () => {
				const events = batchIds.map((id) => ({
					name: "pkm/index.requested" as const,
					data: {
						documentId: id,
						scope,
						force: true, // Force reindex
						metadata: createEventMetadata("worker", metadata.correlationId),
					},
				}));

				await inngest.send(events);

				return {
					batch: i,
					count: events.length,
				};
			});
		}

		return {
			status: "completed",
			totalDocuments: documentIds.length,
			batches,
		};
	},
);
