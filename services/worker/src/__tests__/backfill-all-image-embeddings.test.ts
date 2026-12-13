import { describe, expect, test } from "bun:test";
import { buildImageEmbeddingBackfillRequest } from "../inngest/functions/backfill-all-image-embeddings.ts";

describe("image embedding reconciliation", () => {
	test("reads source asset references preserved in Qdrant result metadata", () => {
		const request = buildImageEmbeddingBackfillRequest(
			"scene-1",
			{
				pointType: "scene_embedding",
				documentId: "doc-1",
				text: "",
				createdAt: new Date(),
				metadata: {
					keyframeStorageKey: "documents/doc-1/keyframe.jpg",
					contentType: "image/jpeg",
				},
			},
			"corr-1",
		);

		expect(request).toEqual(
			expect.objectContaining({
				documentId: "doc-1",
				pointId: "scene-1",
				source: { kind: "storage", storageKey: "documents/doc-1/keyframe.jpg" },
				contentType: "image/jpeg",
			}),
		);
	});
});
