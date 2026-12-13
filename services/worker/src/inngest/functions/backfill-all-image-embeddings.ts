/** Reconcile every stored visual point into both independent image vector spaces. */

import { isErr } from "@my-second-brain/shared";
import { getWorkerDeps } from "../../context.ts";
import { createEventMetadata, generateCorrelationId } from "../../events.ts";
import { inngest } from "../client.ts";
import type { ImageEmbeddingBackfillRequest } from "./backfill-image-embedding.ts";

const VOYAGE_VECTOR = "image_dense_voyage_mm35";
const COHERE_VECTOR = "image_dense";
const VISUAL_POINT_TYPES = ["figure", "table", "scene_embedding", "embedded_image"] as const;

export const allImageEmbeddingsBackfillHandler = inngest.createFunction(
	{
		id: "backfill-all-image-embeddings",
		name: "Backfill All Image Embeddings",
		concurrency: { limit: 1 },
		retries: 3,
		triggers: [{ event: "pkm/image_embeddings.backfill_all_requested" }, { cron: "15 0 1 * *" }],
	},
	async ({ event, step }) => {
		const correlationId =
			(event.data as { correlationId?: string }).correlationId ?? generateCorrelationId();
		let offset: string | undefined;
		let page = 0;
		let scanned = 0;
		let queuedVoyage = 0;
		let queuedCohere = 0;
		do {
			const result = await step.run(`scan-and-queue-visual-page-${page}`, async () => {
				const deps = getWorkerDeps();
				const scroll = await deps.qdrantClient.scroll({
					limit: 100,
					filter: { pointType: VISUAL_POINT_TYPES },
					withPayload: true,
					withVector: true,
					...(offset !== undefined && { offset }),
				});
				if (isErr(scroll)) throw new Error(scroll.error.message);

				const requests: ImageEmbeddingBackfillRequest[] = [];
				let voyageCount = 0;
				let cohereCount = 0;
				for (const point of scroll.value.points) {
					const payload = point.payload as unknown as Record<string, unknown>;
					const request = buildImageEmbeddingBackfillRequest(point.id, payload, correlationId);
					if (request === undefined) continue;
					const vectors =
						point.vector !== undefined && !Array.isArray(point.vector)
							? (point.vector as Record<string, unknown>)
							: {};
					if (!hasVector(vectors, VOYAGE_VECTOR)) {
						requests.push({ ...request, target: "voyage" });
						voyageCount++;
					}
					if (!hasVector(vectors, COHERE_VECTOR)) {
						requests.push({ ...request, target: "cohere" });
						cohereCount++;
					}
				}
				for (const request of requests) {
					await inngest.send({ name: "pkm/image_embedding.backfill_requested", data: request });
				}
				return {
					nextOffset: scroll.value.nextOffset,
					scanned: scroll.value.points.length,
					voyageCount,
					cohereCount,
				};
			});
			offset = result.nextOffset ?? undefined;
			scanned += result.scanned;
			queuedVoyage += result.voyageCount;
			queuedCohere += result.cohereCount;
			page++;
		} while (offset !== undefined);

		return {
			status: "queued",
			scanned,
			queuedVoyage,
			queuedCohere,
			metadata: createEventMetadata("worker", correlationId),
		};
	},
);

export function buildImageEmbeddingBackfillRequest(
	pointId: string,
	payload: Record<string, unknown>,
	correlationId: string,
): Omit<ImageEmbeddingBackfillRequest, "target"> | undefined {
	const documentId = readString(payload, "documentId");
	if (documentId === undefined) return undefined;
	const storageKey = readString(payload, "keyframeStorageKey") ?? readString(payload, "storageKey");
	const imageUrl = readString(payload, "imageUrl");
	const source =
		storageKey !== undefined
			? ({ kind: "storage", storageKey } as const)
			: imageUrl !== undefined
				? ({ kind: "url", url: imageUrl } as const)
				: undefined;
	if (source === undefined) return undefined;
	return {
		documentId,
		pointId,
		source,
		contentType: readString(payload, "contentType") ?? "image/jpeg",
		pointPayload: payload,
		correlationId,
	};
}

function readString(payload: Record<string, unknown>, key: string): string | undefined {
	const value = payload[key];
	if (typeof value === "string" && value.length > 0) return value;

	const metadata = payload["metadata"];
	if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) {
		return undefined;
	}
	const metadataValue = (metadata as Record<string, unknown>)[key];
	return typeof metadataValue === "string" && metadataValue.length > 0 ? metadataValue : undefined;
}

function hasVector(vectors: Record<string, unknown>, name: string): boolean {
	const value = vectors[name];
	return Array.isArray(value) && value.length > 0;
}
