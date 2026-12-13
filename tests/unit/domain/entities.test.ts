/**
 * Unit tests for domain entities.
 */

import { describe, expect, test } from "bun:test";
import {
	// Modality types
	type AudioMeta,
	type DocumentMeta,
	EdgeType,
	type ImageMeta,
	Modality,
	type ModalityMeta,
	type VideoMeta,
	addAlias,
	approveCandidate,
	canProcess,
	chunkId,
	chunkNode,
	// Concept
	conceptId,
	conceptNode,
	createChunk,
	createConcept,
	createDoc,
	createEdge,
	createHighlight,
	createProposal,
	// Doc
	docId,
	docNode,
	// Edge/Chunk
	edgeId,
	editCandidate,
	generateEdgeId,
	getApprovedCandidates,
	getCandidateFinalText,
	getHighlightLength,
	getPendingCandidates,
	getPlainText,
	hasApprovedCandidates,
	hasContent,
	// Highlight
	highlightId,
	highlightNode,
	isFullyReviewed,
	isPublished,
	markCanonical,
	markPublished,
	needsHumanReview,
	normalizeName,
	// Proposal
	proposalId,
	rejectCandidate,
	textHash,
	updateDocStatus,
} from "@my-second-brain/domain";

describe("Domain Entities", () => {
	describe("Doc Entity", () => {
		const testDocId = docId("reader_doc_123");

		test("docId should create branded type", () => {
			expect(testDocId).toBe(docId("reader_doc_123"));
		});

		test("createDoc should create document with defaults", () => {
			const doc = createDoc({
				id: testDocId,
				title: "Test Article",
				category: "article",
				location: "new",
			});

			expect(doc.id).toBe(testDocId);
			expect(doc.title).toBe("Test Article");
			expect(doc.category).toBe("article");
			expect(doc.location).toBe("new");
			expect(doc.status).toBe("queued");
			expect(doc.modality).toBe("text");
			expect(doc.modalityMetadata).toBeUndefined();
			expect(doc.tags).toEqual([]);
			expect(doc.content).toBeUndefined();
		});

		test("createDoc should accept optional fields", () => {
			const doc = createDoc({
				id: testDocId,
				title: "Test Article",
				category: "pdf",
				location: "later",
				tags: ["tech", "ai"],
				content: "<p>Test content</p>",
				summary: "A test summary",
				metadata: {
					author: "John Doe",
					wordCount: 1000,
				},
			});

			expect(doc.tags).toEqual(["tech", "ai"]);
			expect(doc.content).toBe("<p>Test content</p>");
			expect(doc.summary).toBe("A test summary");
			expect(doc.metadata.author).toBe("John Doe");
			expect(doc.metadata.wordCount).toBe(1000);
		});

		test("updateDocStatus should update status and timestamps", () => {
			const doc = createDoc({
				id: testDocId,
				title: "Test",
				category: "article",
				location: "new",
			});

			const updated = updateDocStatus(doc, "committed");

			expect(updated.status).toBe("committed");
			expect(updated.timestamps.processedAt).toBeDefined();
		});

		test("updateDocStatus should record error", () => {
			const doc = createDoc({
				id: testDocId,
				title: "Test",
				category: "article",
				location: "new",
			});

			const updated = updateDocStatus(doc, "error", "API timeout");

			expect(updated.status).toBe("error");
			expect(updated.lastError).toBe("API timeout");
		});

		test("canProcess should return true for queued/error docs", () => {
			const queued = createDoc({
				id: testDocId,
				title: "Test",
				category: "article",
				location: "new",
			});

			expect(canProcess(queued)).toBe(true);

			const error = updateDocStatus(queued, "error");
			expect(canProcess(error)).toBe(true);

			const committed = updateDocStatus(queued, "committed");
			expect(canProcess(committed)).toBe(false);
		});

		test("hasContent should check for content", () => {
			const withContent = createDoc({
				id: testDocId,
				title: "Test",
				category: "article",
				location: "new",
				content: "Some text",
			});

			expect(hasContent(withContent)).toBe(true);

			const withoutContent = createDoc({
				id: testDocId,
				title: "Test",
				category: "article",
				location: "new",
			});

			expect(hasContent(withoutContent)).toBe(false);
		});

		test("getPlainText should strip HTML", () => {
			const doc = createDoc({
				id: testDocId,
				title: "Test",
				category: "article",
				location: "new",
				content: "<p>Hello <strong>world</strong></p>",
			});

			expect(getPlainText(doc)).toBe("Hello world");
		});

		test("createDoc should accept explicit modality", () => {
			const doc = createDoc({
				id: testDocId,
				title: "Podcast Episode",
				category: "article",
				location: "new",
				modality: "audio",
			});

			expect(doc.modality).toBe("audio");
		});

		test("createDoc should accept audio modality metadata", () => {
			const audioMeta: AudioMeta = {
				modality: "audio",
				durationSec: 3600,
				speakerCount: 2,
				language: "en",
				transcriptSegments: [
					{ start: 0, end: 5.5, text: "Hello and welcome", speaker: "Host" },
					{ start: 5.5, end: 12.0, text: "Thanks for having me", speaker: "Guest" },
				],
			};

			const doc = createDoc({
				id: testDocId,
				title: "Podcast Episode",
				category: "article",
				location: "new",
				modality: "audio",
				modalityMetadata: audioMeta,
			});

			expect(doc.modality).toBe("audio");
			expect(doc.modalityMetadata).toBeDefined();
			expect(doc.modalityMetadata?.modality).toBe("audio");

			const meta = doc.modalityMetadata as AudioMeta;
			expect(meta.durationSec).toBe(3600);
			expect(meta.speakerCount).toBe(2);
			expect(meta.language).toBe("en");
			expect(meta.transcriptSegments).toHaveLength(2);
			expect(meta.transcriptSegments[0]?.speaker).toBe("Host");
		});

		test("createDoc should accept image modality metadata", () => {
			const imageMeta: ImageMeta = {
				modality: "image",
				width: 1920,
				height: 1080,
				format: "png",
				description: "Architecture diagram",
				altText: "System architecture overview",
			};

			const doc = createDoc({
				id: testDocId,
				title: "Architecture Diagram",
				category: "article",
				location: "new",
				modality: "image",
				modalityMetadata: imageMeta,
			});

			expect(doc.modality).toBe("image");
			const meta = doc.modalityMetadata as ImageMeta;
			expect(meta.width).toBe(1920);
			expect(meta.height).toBe(1080);
			expect(meta.format).toBe("png");
			expect(meta.description).toBe("Architecture diagram");
			expect(meta.altText).toBe("System architecture overview");
		});

		test("createDoc should accept image metadata with optional fields omitted", () => {
			const imageMeta: ImageMeta = {
				modality: "image",
				width: 800,
				height: 600,
				format: "jpeg",
			};

			const doc = createDoc({
				id: testDocId,
				title: "Photo",
				category: "article",
				location: "new",
				modality: "image",
				modalityMetadata: imageMeta,
			});

			const meta = doc.modalityMetadata as ImageMeta;
			expect(meta.description).toBeUndefined();
			expect(meta.altText).toBeUndefined();
		});

		test("createDoc should accept video modality metadata", () => {
			const videoMeta: VideoMeta = {
				modality: "video",
				durationSec: 1200,
				sceneCount: 15,
				hasSubtitles: true,
				sourcePlatform: "youtube",
			};

			const doc = createDoc({
				id: testDocId,
				title: "Tutorial Video",
				category: "video",
				location: "new",
				modality: "video",
				modalityMetadata: videoMeta,
			});

			expect(doc.modality).toBe("video");
			const meta = doc.modalityMetadata as VideoMeta;
			expect(meta.durationSec).toBe(1200);
			expect(meta.sceneCount).toBe(15);
			expect(meta.hasSubtitles).toBe(true);
			expect(meta.sourcePlatform).toBe("youtube");
		});

		test("createDoc should accept video metadata without optional sourcePlatform", () => {
			const videoMeta: VideoMeta = {
				modality: "video",
				durationSec: 600,
				sceneCount: 5,
				hasSubtitles: false,
			};

			const doc = createDoc({
				id: testDocId,
				title: "Local Video",
				category: "video",
				location: "new",
				modality: "video",
				modalityMetadata: videoMeta,
			});

			const meta = doc.modalityMetadata as VideoMeta;
			expect(meta.sourcePlatform).toBeUndefined();
		});

		test("createDoc should accept document modality metadata", () => {
			const docMeta: DocumentMeta = {
				modality: "document",
				pageCount: 42,
				hasTables: true,
				hasCharts: true,
				format: "pdf",
			};

			const doc = createDoc({
				id: testDocId,
				title: "Research Paper",
				category: "pdf",
				location: "new",
				modality: "document",
				modalityMetadata: docMeta,
			});

			expect(doc.modality).toBe("document");
			const meta = doc.modalityMetadata as DocumentMeta;
			expect(meta.pageCount).toBe(42);
			expect(meta.hasTables).toBe(true);
			expect(meta.hasCharts).toBe(true);
			expect(meta.format).toBe("pdf");
		});

		test("createDoc should accept pptx document format", () => {
			const docMeta: DocumentMeta = {
				modality: "document",
				pageCount: 20,
				hasTables: false,
				hasCharts: true,
				format: "pptx",
			};

			const doc = createDoc({
				id: testDocId,
				title: "Slide Deck",
				category: "pdf",
				location: "new",
				modality: "document",
				modalityMetadata: docMeta,
			});

			const meta = doc.modalityMetadata as DocumentMeta;
			expect(meta.format).toBe("pptx");
		});

		test("updateDocStatus should preserve modality fields", () => {
			const audioMeta: AudioMeta = {
				modality: "audio",
				durationSec: 600,
				speakerCount: 1,
				language: "en",
				transcriptSegments: [],
			};

			const doc = createDoc({
				id: testDocId,
				title: "Voice Note",
				category: "article",
				location: "new",
				modality: "audio",
				modalityMetadata: audioMeta,
			});

			const updated = updateDocStatus(doc, "committed");

			expect(updated.modality).toBe("audio");
			expect(updated.modalityMetadata).toBeDefined();
			expect(updated.modalityMetadata?.modality).toBe("audio");
		});
	});

	describe("Modality Enum", () => {
		test("should have all expected modality values", () => {
			expect(Modality.Text).toBe("text");
			expect(Modality.Audio).toBe("audio");
			expect(Modality.Image).toBe("image");
			expect(Modality.Video).toBe("video");
			expect(Modality.Document).toBe("document");
		});

		test("modality values should be usable as discriminators", () => {
			const audioMeta: ModalityMeta = {
				modality: "audio",
				durationSec: 100,
				speakerCount: 1,
				language: "en",
				transcriptSegments: [],
			};

			// Discriminated union allows narrowing on the modality field
			if (audioMeta.modality === "audio") {
				expect(audioMeta.durationSec).toBe(100);
				expect(audioMeta.speakerCount).toBe(1);
			} else {
				throw new Error("Should have matched audio modality");
			}

			const imageMeta: ModalityMeta = {
				modality: "image",
				width: 1920,
				height: 1080,
				format: "png",
			};

			if (imageMeta.modality === "image") {
				expect(imageMeta.width).toBe(1920);
			} else {
				throw new Error("Should have matched image modality");
			}
		});
	});

	describe("Highlight Entity", () => {
		const testHighlightId = highlightId("hl_123");
		const testDocId = docId("doc_123");
		const testTextHash = textHash("h_12345678");

		test("highlightId should create branded type", () => {
			expect(testHighlightId).toBe(highlightId("hl_123"));
		});

		test("textHash should create branded type", () => {
			expect(testTextHash).toBe(textHash("h_12345678"));
		});

		test("createHighlight should create highlight", () => {
			const highlight = createHighlight({
				id: testHighlightId,
				documentId: testDocId,
				text: "This is an important quote.",
				position: { charStart: 100, charEnd: 128 },
				textHash: testTextHash,
				tags: ["important"],
			});

			expect(highlight.id).toBe(testHighlightId);
			expect(highlight.documentId).toBe(testDocId);
			expect(highlight.text).toBe("This is an important quote.");
			expect(highlight.position.charStart).toBe(100);
			expect(highlight.tags).toEqual(["important"]);
			expect(highlight.readwiseId).toBeUndefined();
		});

		test("markPublished should set readwiseId", () => {
			const highlight = createHighlight({
				id: testHighlightId,
				documentId: testDocId,
				text: "Quote text",
				position: { charStart: 0, charEnd: 10 },
				textHash: testTextHash,
			});

			const published = markPublished(highlight, "rw_hl_456");

			expect(published.readwiseId).toBe("rw_hl_456");
			expect(published.publishedAt).toBeDefined();
		});

		test("getHighlightLength should return text length", () => {
			const highlight = createHighlight({
				id: testHighlightId,
				documentId: testDocId,
				text: "Hello",
				position: { charStart: 0, charEnd: 5 },
				textHash: testTextHash,
			});

			expect(getHighlightLength(highlight)).toBe(5);
		});

		test("isPublished should check readwiseId", () => {
			const highlight = createHighlight({
				id: testHighlightId,
				documentId: testDocId,
				text: "Text",
				position: { charStart: 0, charEnd: 4 },
				textHash: testTextHash,
			});

			expect(isPublished(highlight)).toBe(false);
			expect(isPublished(markPublished(highlight, "rw_123"))).toBe(true);
		});
	});

	describe("Proposal Entity", () => {
		const testProposalId = proposalId("prop_123");
		const testDocId = docId("doc_123");

		const createTestProposal = () =>
			createProposal({
				id: testProposalId,
				documentId: testDocId,
				modelId: "gpt-4",
				promptVersion: "v1",
				candidates: [
					{
						text: "First candidate",
						position: { charStart: 0, charEnd: 15 },
						textHash: textHash("h_1"),
						confidence: 0.9,
					},
					{
						text: "Second candidate",
						position: { charStart: 20, charEnd: 36 },
						textHash: textHash("h_2"),
						confidence: 0.7,
					},
				],
			});

		test("createProposal should create proposal with candidates", () => {
			const proposal = createTestProposal();

			expect(proposal.id).toBe(testProposalId);
			expect(proposal.candidates).toHaveLength(2);
			expect(proposal.candidates[0]?.status).toBe("pending");
			expect(proposal.candidates[0]?.index).toBe(0);
			expect(proposal.candidates[1]?.index).toBe(1);
		});

		test("approveCandidate should update status", () => {
			const proposal = createTestProposal();
			const approved = approveCandidate(proposal, 0);

			expect(approved.candidates[0]?.status).toBe("approved");
			expect(approved.candidates[1]?.status).toBe("pending");
		});

		test("editCandidate should update status and text", () => {
			const proposal = createTestProposal();
			const edited = editCandidate(proposal, 0, "Edited text");

			expect(edited.candidates[0]?.status).toBe("edited");
			expect(edited.candidates[0]?.editedText).toBe("Edited text");
		});

		test("rejectCandidate should update status", () => {
			const proposal = createTestProposal();
			const rejected = rejectCandidate(proposal, 0, "Not relevant");

			expect(rejected.candidates[0]?.status).toBe("rejected");
			expect(rejected.candidates[0]?.annotatorNotes).toBe("Not relevant");
		});

		test("getApprovedCandidates should return approved/edited", () => {
			let proposal = createTestProposal();
			proposal = approveCandidate(proposal, 0);
			proposal = editCandidate(proposal, 1, "New text");

			const approved = getApprovedCandidates(proposal);
			expect(approved).toHaveLength(2);
		});

		test("getPendingCandidates should return pending only", () => {
			let proposal = createTestProposal();
			proposal = approveCandidate(proposal, 0);

			const pending = getPendingCandidates(proposal);
			expect(pending).toHaveLength(1);
		});

		test("hasApprovedCandidates should check for approvals", () => {
			const proposal = createTestProposal();
			expect(hasApprovedCandidates(proposal)).toBe(false);

			const approved = approveCandidate(proposal, 0);
			expect(hasApprovedCandidates(approved)).toBe(true);
		});

		test("isFullyReviewed should check all candidates reviewed", () => {
			let proposal = createTestProposal();
			expect(isFullyReviewed(proposal)).toBe(false);

			proposal = approveCandidate(proposal, 0);
			expect(isFullyReviewed(proposal)).toBe(false);

			proposal = rejectCandidate(proposal, 1);
			expect(isFullyReviewed(proposal)).toBe(true);
		});

		test("getCandidateFinalText should return edited or original", () => {
			const proposal = createTestProposal();
			const candidate = proposal.candidates[0];

			if (candidate === undefined) {
				throw new Error("Candidate should exist");
			}

			expect(getCandidateFinalText(candidate)).toBe("First candidate");

			const edited = editCandidate(proposal, 0, "Edited");
			const editedCandidate = edited.candidates[0];
			if (editedCandidate === undefined) {
				throw new Error("Candidate should exist");
			}
			expect(getCandidateFinalText(editedCandidate)).toBe("Edited");
		});
	});

	describe("Concept Entity", () => {
		const testConceptId = conceptId("concept_123");

		test("conceptId should create branded type", () => {
			expect(testConceptId).toBe(conceptId("concept_123"));
		});

		test("normalizeName should normalize for matching", () => {
			expect(normalizeName("Machine Learning")).toBe(normalizeName("machine learning"));
			expect(normalizeName("  AI  ")).toBe(normalizeName("ai"));
			expect(normalizeName("Deep   Learning")).toBe(normalizeName("deep learning"));
		});

		test("createConcept should create concept", () => {
			const concept = createConcept({
				id: testConceptId,
				name: "Machine Learning",
				provenance: {
					source: "ai_extracted",
					modelId: "gpt-4",
					confidence: 0.9,
					method: "ner",
					sourcePointIds: ["chunk_1"],
					mergedFromIds: [],
					userId: undefined,
					timestamp: new Date(),
				},
			});

			expect(concept.id).toBe(testConceptId);
			expect(concept.name).toBe("Machine Learning");
			expect(concept.normalizedName).toBe(normalizeName("machine learning"));
			expect(concept.isCanonical).toBe(false);
		});

		test("createConcept should mark user-created as canonical", () => {
			const concept = createConcept({
				id: testConceptId,
				name: "AI",
				provenance: {
					source: "user_created",
					modelId: undefined,
					confidence: 1.0,
					method: undefined,
					sourcePointIds: [],
					mergedFromIds: [],
					userId: "user_1",
					timestamp: new Date(),
				},
			});

			expect(concept.isCanonical).toBe(true);
		});

		test("addAlias should add new aliases", () => {
			const concept = createConcept({
				id: testConceptId,
				name: "Machine Learning",
				provenance: {
					source: "ai_extracted",
					modelId: "gpt-4",
					confidence: 0.9,
					method: "ner",
					sourcePointIds: [],
					mergedFromIds: [],
					userId: undefined,
					timestamp: new Date(),
				},
			});

			const withAlias = addAlias(concept, "ML");
			expect(withAlias.aliases).toContain("ML");

			// Should not add duplicate
			const again = addAlias(withAlias, "ml");
			expect(again.aliases).toHaveLength(1);
		});

		test("markCanonical should set isCanonical", () => {
			const concept = createConcept({
				id: testConceptId,
				name: "Test",
				provenance: {
					source: "ai_extracted",
					modelId: "gpt-4",
					confidence: 0.9,
					method: "ner",
					sourcePointIds: [],
					mergedFromIds: [],
					userId: undefined,
					timestamp: new Date(),
				},
			});

			expect(concept.isCanonical).toBe(false);
			expect(markCanonical(concept).isCanonical).toBe(true);
		});

		test("needsHumanReview should check conditions", () => {
			const lowConfidence = createConcept({
				id: testConceptId,
				name: "Test",
				provenance: {
					source: "ai_extracted",
					modelId: "gpt-4",
					confidence: 0.5,
					method: "ner",
					sourcePointIds: [],
					mergedFromIds: [],
					userId: undefined,
					timestamp: new Date(),
				},
			});

			expect(needsHumanReview(lowConfidence)).toBe(true);

			const canonical = markCanonical(lowConfidence);
			expect(needsHumanReview(canonical)).toBe(false);
		});
	});

	describe("Edge Entity", () => {
		const testEdgeId = edgeId("edge_123");
		const testDocId = docId("doc_123");
		const testChunkId = chunkId("chunk_123");

		test("edgeId and chunkId should create branded types", () => {
			expect(testEdgeId).toBe(edgeId("edge_123"));
			expect(testChunkId).toBe(chunkId("chunk_123"));
		});

		test("node reference helpers should create correct refs", () => {
			expect(docNode(testDocId)).toEqual({ type: "document", id: testDocId });
			expect(chunkNode(testChunkId)).toEqual({ type: "chunk", id: testChunkId });
			expect(highlightNode(highlightId("hl_1"))).toEqual({
				type: "highlight",
				id: highlightId("hl_1"),
			});
			expect(conceptNode(conceptId("c_1"))).toEqual({ type: "concept", id: conceptId("c_1") });
		});

		test("createEdge should create edge", () => {
			const edge = createEdge({
				id: testEdgeId,
				from: docNode(testDocId),
				to: chunkNode(testChunkId),
				type: EdgeType.HasChunk,
				provenance: {
					modelId: undefined,
					method: "chunking",
					confidence: 1.0,
					sourcePointIds: [],
					userId: undefined,
					timestamp: new Date(),
				},
			});

			expect(edge.id).toBe(testEdgeId);
			expect(edge.from.type).toBe("document");
			expect(edge.to.type).toBe("chunk");
			expect(edge.type).toBe("HAS_CHUNK");
			expect(edge.weight).toBe(1.0);
		});

		test("generateEdgeId should create deterministic IDs", () => {
			const id1 = generateEdgeId(docNode(testDocId), chunkNode(testChunkId), EdgeType.HasChunk);

			const id2 = generateEdgeId(docNode(testDocId), chunkNode(testChunkId), EdgeType.HasChunk);

			expect(id1).toBe(id2);
		});

		test("generateEdgeId should sort for bidirectional edges", () => {
			const id1 = generateEdgeId(
				conceptNode(conceptId("a")),
				conceptNode(conceptId("b")),
				EdgeType.RelatedTo,
			);

			const id2 = generateEdgeId(
				conceptNode(conceptId("b")),
				conceptNode(conceptId("a")),
				EdgeType.RelatedTo,
			);

			expect(id1).toBe(id2);
		});
	});

	describe("Chunk Entity", () => {
		test("createChunk should create chunk", () => {
			const chunk = createChunk({
				id: chunkId("chunk_1"),
				documentId: docId("doc_1"),
				text: "Chunk content here",
				index: 0,
				charStart: 0,
				charEnd: 18,
				section: "Introduction",
			});

			expect(chunk.id).toBe(chunkId("chunk_1"));
			expect(chunk.text).toBe("Chunk content here");
			expect(chunk.index).toBe(0);
			expect(chunk.section).toBe("Introduction");
		});
	});
});
