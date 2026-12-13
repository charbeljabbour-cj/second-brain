/**
 * Unit tests for modality-aware concept extraction and cross-modal linking.
 */

import { describe, expect, test } from "bun:test";
import type { TranscriptSegment } from "../../../packages/domain/src/entities/doc.ts";
import {
	type DocumentConceptAssociation,
	type ModalityConceptInput,
	buildModalityExtractionPrompt,
	findCrossModalLinks,
	gatherConceptSources,
	resolveSpeakerAttribution,
} from "../../../packages/domain/src/services/cross-modal.ts";

// =============================================================================
// gatherConceptSources
// =============================================================================

describe("gatherConceptSources", () => {
	test("should include primary text content for all modalities", () => {
		const input: ModalityConceptInput = {
			modality: "text",
			textContent: "Machine learning is transforming software engineering.",
		};

		const sources = gatherConceptSources(input);

		expect(sources).toHaveLength(1);
		expect(sources[0]).toBe("Machine learning is transforming software engineering.");
	});

	test("should skip empty text content", () => {
		const input: ModalityConceptInput = {
			modality: "text",
			textContent: "   ",
		};

		const sources = gatherConceptSources(input);

		expect(sources).toHaveLength(0);
	});

	describe("audio modality", () => {
		test("should include speaker-attributed transcript segments", () => {
			const segments: TranscriptSegment[] = [
				{ start: 0, end: 5, text: "Neural networks are fascinating.", speaker: "Alice" },
				{ start: 5, end: 10, text: "I agree, especially transformers.", speaker: "Bob" },
			];

			const input: ModalityConceptInput = {
				modality: "audio",
				textContent: "Full transcript here.",
				transcriptSegments: segments,
			};

			const sources = gatherConceptSources(input);

			expect(sources).toHaveLength(3); // primary + 2 segments
			expect(sources[1]).toBe("[Speaker: Alice] Neural networks are fascinating.");
			expect(sources[2]).toBe("[Speaker: Bob] I agree, especially transformers.");
		});

		test("should skip segments without speaker attribution", () => {
			const segments: TranscriptSegment[] = [
				{ start: 0, end: 5, text: "Some text without speaker." },
				{ start: 5, end: 10, text: "Attributed text.", speaker: "Alice" },
			];

			const input: ModalityConceptInput = {
				modality: "audio",
				textContent: "Transcript.",
				transcriptSegments: segments,
			};

			const sources = gatherConceptSources(input);

			// Primary + 1 attributed segment (unattributed skipped)
			expect(sources).toHaveLength(2);
			expect(sources[1]).toBe("[Speaker: Alice] Attributed text.");
		});

		test("should skip empty transcript segments", () => {
			const segments: TranscriptSegment[] = [{ start: 0, end: 5, text: "   ", speaker: "Alice" }];

			const input: ModalityConceptInput = {
				modality: "audio",
				textContent: "Transcript.",
				transcriptSegments: segments,
			};

			const sources = gatherConceptSources(input);

			expect(sources).toHaveLength(1); // Only primary
		});
	});

	describe("image modality", () => {
		test("should include image description and alt text", () => {
			const input: ModalityConceptInput = {
				modality: "image",
				textContent: "An image of a neural network diagram.",
				imageDescription: "A detailed diagram showing layers of a convolutional neural network.",
				imageAltText: "CNN architecture diagram",
			};

			const sources = gatherConceptSources(input);

			expect(sources).toHaveLength(3);
			expect(sources[1]).toContain("convolutional neural network");
			expect(sources[2]).toBe("CNN architecture diagram");
		});

		test("should skip empty image description", () => {
			const input: ModalityConceptInput = {
				modality: "image",
				textContent: "Image content.",
				imageDescription: "   ",
			};

			const sources = gatherConceptSources(input);

			expect(sources).toHaveLength(1);
		});
	});

	describe("video modality", () => {
		test("should include scene descriptions and transcript segments", () => {
			const input: ModalityConceptInput = {
				modality: "video",
				textContent: "Video transcript.",
				sceneDescriptions: ["A presenter discussing Kubernetes architecture."],
				transcriptSegments: [
					{ start: 0, end: 5, text: "Let me explain containers.", speaker: "Presenter" },
				],
			};

			const sources = gatherConceptSources(input);

			expect(sources).toHaveLength(3);
			expect(sources[1]).toContain("Kubernetes");
			expect(sources[2]).toContain("[Speaker: Presenter]");
		});

		test("should skip empty scene descriptions", () => {
			const input: ModalityConceptInput = {
				modality: "video",
				textContent: "Video content.",
				sceneDescriptions: ["", "   ", "Valid scene."],
			};

			const sources = gatherConceptSources(input);

			expect(sources).toHaveLength(2); // primary + 1 valid scene
		});
	});

	describe("document modality", () => {
		test("should include table headers and figure captions", () => {
			const input: ModalityConceptInput = {
				modality: "document",
				textContent: "Document text content.",
				tableHeaders: ["Model", "Accuracy", "F1 Score"],
				figureCaptions: ["Figure 1: Training loss curve for BERT."],
			};

			const sources = gatherConceptSources(input);

			expect(sources).toHaveLength(5); // primary + 3 headers + 1 caption
			expect(sources[1]).toBe("[Table Header] Model");
			expect(sources[4]).toContain("[Figure Caption]");
			expect(sources[4]).toContain("BERT");
		});

		test("should skip empty table headers and captions", () => {
			const input: ModalityConceptInput = {
				modality: "document",
				textContent: "Document text.",
				tableHeaders: ["", "Valid Header"],
				figureCaptions: ["   "],
			};

			const sources = gatherConceptSources(input);

			expect(sources).toHaveLength(2); // primary + 1 valid header
		});
	});
});

// =============================================================================
// buildModalityExtractionPrompt
// =============================================================================

describe("buildModalityExtractionPrompt", () => {
	test("should build a prompt for text modality", () => {
		const prompt = buildModalityExtractionPrompt("text", ["Some article text."]);

		expect(prompt).toContain("text content");
		expect(prompt).toContain("text-based");
		expect(prompt).toContain("Some article text.");
	});

	test("should build a prompt for audio modality with speaker guidance", () => {
		const prompt = buildModalityExtractionPrompt("audio", [
			"Full transcript.",
			"[Speaker: Alice] Neural networks are powerful.",
		]);

		expect(prompt).toContain("audio source");
		expect(prompt).toContain("speaker attributions");
		expect(prompt).toContain("[Speaker: Alice]");
	});

	test("should build a prompt for image modality", () => {
		const prompt = buildModalityExtractionPrompt("image", ["A photo of a data center."]);

		expect(prompt).toContain("image");
		expect(prompt).toContain("vision model");
		expect(prompt).toContain("visual elements");
	});

	test("should build a prompt for video modality", () => {
		const prompt = buildModalityExtractionPrompt("video", ["Scene: A classroom lecture."]);

		expect(prompt).toContain("video source");
		expect(prompt).toContain("visual scenes");
		expect(prompt).toContain("spoken content");
	});

	test("should build a prompt for document modality", () => {
		const prompt = buildModalityExtractionPrompt("document", [
			"Parsed PDF text.",
			"[Table Header] Revenue",
		]);

		expect(prompt).toContain("structured document");
		expect(prompt).toContain("table headers");
		expect(prompt).toContain("figure captions");
		expect(prompt).toContain("[Table Header] Revenue");
	});
});

// =============================================================================
// resolveSpeakerAttribution
// =============================================================================

describe("resolveSpeakerAttribution", () => {
	const segments: TranscriptSegment[] = [
		{ start: 0, end: 5, text: "I think machine learning is the future.", speaker: "Alice" },
		{ start: 5, end: 10, text: "Machine learning has many applications.", speaker: "Bob" },
		{ start: 10, end: 15, text: "Let me tell you about Kubernetes.", speaker: "Alice" },
		{ start: 15, end: 20, text: "No speaker here." },
	];

	test("should find speaker who mentioned a concept", () => {
		const speaker = resolveSpeakerAttribution("Kubernetes", segments);

		expect(speaker).toBe("Alice");
	});

	test("should find multiple speakers who mentioned the same concept", () => {
		const speaker = resolveSpeakerAttribution("machine learning", segments);

		expect(speaker).not.toBeUndefined();
		expect(speaker).toContain("Alice");
		expect(speaker).toContain("Bob");
	});

	test("should return undefined when concept is not mentioned", () => {
		const speaker = resolveSpeakerAttribution("quantum computing", segments);

		expect(speaker).toBeUndefined();
	});

	test("should return undefined when no segments have speakers", () => {
		const noSpeakerSegments: TranscriptSegment[] = [
			{ start: 0, end: 5, text: "Machine learning is great." },
		];

		const speaker = resolveSpeakerAttribution("machine learning", noSpeakerSegments);

		expect(speaker).toBeUndefined();
	});

	test("should be case-insensitive", () => {
		const speaker = resolveSpeakerAttribution("MACHINE LEARNING", segments);

		expect(speaker).not.toBeUndefined();
	});
});

// =============================================================================
// findCrossModalLinks
// =============================================================================

describe("findCrossModalLinks", () => {
	test("should find links between documents of different modalities sharing a concept", () => {
		const associations: DocumentConceptAssociation[] = [
			{
				documentId: "doc-article-1",
				modality: "text",
				conceptId: "c-ml",
				conceptName: "Machine Learning",
			},
			{
				documentId: "doc-podcast-1",
				modality: "audio",
				conceptId: "c-ml",
				conceptName: "Machine Learning",
			},
		];

		const links = findCrossModalLinks(associations);

		expect(links).toHaveLength(1);
		expect(links[0]?.sharedConceptName).toBe("Machine Learning");
		expect(links[0]?.sharedConceptId).toBe("c-ml");
		expect(links[0]?.confidence).toBe(1.0);

		// Should include both modalities
		const modalities = [links[0]?.sourceModality, links[0]?.targetModality].sort();
		expect(modalities).toContain("audio");
		expect(modalities).toContain("text");
	});

	test("should not create links for same-modality documents", () => {
		const associations: DocumentConceptAssociation[] = [
			{ documentId: "doc-1", modality: "text", conceptId: "c-ml", conceptName: "Machine Learning" },
			{ documentId: "doc-2", modality: "text", conceptId: "c-ml", conceptName: "Machine Learning" },
		];

		const links = findCrossModalLinks(associations);

		expect(links).toHaveLength(0);
	});

	test("should create links across three modalities", () => {
		const associations: DocumentConceptAssociation[] = [
			{ documentId: "doc-article", modality: "text", conceptId: "c-ai", conceptName: "AI" },
			{ documentId: "doc-podcast", modality: "audio", conceptId: "c-ai", conceptName: "AI" },
			{ documentId: "doc-video", modality: "video", conceptId: "c-ai", conceptName: "AI" },
		];

		const links = findCrossModalLinks(associations);

		// 3 modalities = 3 pairwise links (text-audio, text-video, audio-video)
		expect(links).toHaveLength(3);
	});

	test("should handle multiple concepts with cross-modal links", () => {
		const associations: DocumentConceptAssociation[] = [
			{
				documentId: "doc-article",
				modality: "text",
				conceptId: "c-ml",
				conceptName: "Machine Learning",
			},
			{
				documentId: "doc-podcast",
				modality: "audio",
				conceptId: "c-ml",
				conceptName: "Machine Learning",
			},
			{
				documentId: "doc-article",
				modality: "text",
				conceptId: "c-dl",
				conceptName: "Deep Learning",
			},
			{
				documentId: "doc-image",
				modality: "image",
				conceptId: "c-dl",
				conceptName: "Deep Learning",
			},
		];

		const links = findCrossModalLinks(associations);

		expect(links).toHaveLength(2);

		const conceptNames = links.map((l) => l.sharedConceptName).sort();
		expect(conceptNames).toEqual(["Deep Learning", "Machine Learning"]);
	});

	test("should return empty for no associations", () => {
		const links = findCrossModalLinks([]);

		expect(links).toHaveLength(0);
	});

	test("should return empty when no concepts span multiple modalities", () => {
		const associations: DocumentConceptAssociation[] = [
			{ documentId: "doc-1", modality: "text", conceptId: "c-1", conceptName: "Concept 1" },
			{ documentId: "doc-2", modality: "audio", conceptId: "c-2", conceptName: "Concept 2" },
		];

		const links = findCrossModalLinks(associations);

		expect(links).toHaveLength(0);
	});

	test("should deduplicate links between the same document pair", () => {
		const associations: DocumentConceptAssociation[] = [
			{ documentId: "doc-a", modality: "text", conceptId: "c-1", conceptName: "Concept A" },
			{ documentId: "doc-b", modality: "audio", conceptId: "c-1", conceptName: "Concept A" },
			// Same documents, same concept - should not duplicate
			{ documentId: "doc-a", modality: "text", conceptId: "c-1", conceptName: "Concept A" },
		];

		const links = findCrossModalLinks(associations);

		// Should still be just 1 link, not duplicated
		expect(links).toHaveLength(1);
	});

	test("should not link a document to itself even across concept entries", () => {
		const associations: DocumentConceptAssociation[] = [
			{ documentId: "doc-1", modality: "text", conceptId: "c-ml", conceptName: "ML" },
			{ documentId: "doc-1", modality: "audio", conceptId: "c-ml", conceptName: "ML" },
		];

		const links = findCrossModalLinks(associations);

		// Same document ID should not produce a link, even with different modalities.
		// Cross-modal links connect *different* documents that share concepts.
		expect(links).toHaveLength(0);
	});

	test("should handle multiple documents per modality for a concept", () => {
		const associations: DocumentConceptAssociation[] = [
			{ documentId: "article-1", modality: "text", conceptId: "c-ml", conceptName: "ML" },
			{ documentId: "article-2", modality: "text", conceptId: "c-ml", conceptName: "ML" },
			{ documentId: "podcast-1", modality: "audio", conceptId: "c-ml", conceptName: "ML" },
		];

		const links = findCrossModalLinks(associations);

		// Two text docs x 1 audio doc = 2 cross-modal links
		expect(links).toHaveLength(2);
	});
});

// =============================================================================
// Edge Type Integration
// =============================================================================

describe("CROSS_MODAL_LINK edge type", () => {
	test("should be a valid EdgeType value", () => {
		const { EdgeType } = require("../../../packages/domain/src/enums/index.ts");

		expect(EdgeType.CrossModalLink).toBe("CROSS_MODAL_LINK");
	});

	test("should be treated as bidirectional", () => {
		const {
			isBidirectional,
			createEdge,
			edgeId,
			docNode,
		} = require("../../../packages/domain/src/entities/edge.ts");
		const { docId } = require("../../../packages/domain/src/entities/doc.ts");

		const edge = createEdge({
			id: edgeId("test-edge"),
			from: docNode(docId("doc-1")),
			to: docNode(docId("doc-2")),
			type: "CROSS_MODAL_LINK",
			provenance: {
				modelId: undefined,
				method: "canonical_concept_match",
				confidence: 1.0,
				sourcePointIds: [],
				userId: undefined,
				timestamp: new Date(),
			},
			properties: { modalities: ["text", "audio"], sharedConceptId: "c-ml" },
		});

		expect(isBidirectional(edge)).toBe(true);
	});

	test("should generate consistent IDs regardless of direction", () => {
		const { generateEdgeId, docNode } = require("../../../packages/domain/src/entities/edge.ts");
		const { docId } = require("../../../packages/domain/src/entities/doc.ts");

		const fromA = docNode(docId("doc-a"));
		const fromB = docNode(docId("doc-b"));

		const id1 = generateEdgeId(fromA, fromB, "CROSS_MODAL_LINK");
		const id2 = generateEdgeId(fromB, fromA, "CROSS_MODAL_LINK");

		expect(id1).toBe(id2);
	});
});
