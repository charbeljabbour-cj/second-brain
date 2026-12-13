/**
 * Cross-Modal Concept Extraction & Linking Service
 *
 * Pure functions for modality-aware concept extraction and cross-modal linking.
 * These functions handle the multimodal-specific aspects of concept management:
 *
 * 1. Gathering concept sources from different modalities
 * 2. Building modality-aware extraction prompts
 * 3. Resolving speaker attribution from transcripts
 * 4. Finding cross-modal links between documents sharing concepts
 */

import type { TranscriptSegment } from "../entities/doc.ts";
import type { Modality } from "../enums/index.ts";

// =============================================================================
// Modality-Aware Concept Extraction Types
// =============================================================================

/**
 * A concept extracted from content with its source modality and metadata
 */
export interface ExtractedConcept {
	/** Concept name */
	readonly name: string;
	/** Concept type/category (e.g., "person", "technology") */
	readonly type: string | undefined;
	/** Description of the concept */
	readonly description: string | undefined;
	/** The modality this concept was extracted from */
	readonly sourceModality: Modality;
	/** Speaker who mentioned this concept (audio/video only) */
	readonly speakerAttribution: string | undefined;
	/** Confidence score (0-1) */
	readonly confidence: number;
	/** The text passage from which this concept was extracted */
	readonly sourcePassage: string | undefined;
}

/**
 * Input for modality-aware concept extraction
 */
export interface ModalityConceptInput {
	/** The modality of the source document */
	readonly modality: Modality;
	/** Raw text content to extract from (transcript, description, parsed text, etc.) */
	readonly textContent: string;
	/** Transcript segments (audio/video) for speaker attribution */
	readonly transcriptSegments?: readonly TranscriptSegment[];
	/** Image description from vision model */
	readonly imageDescription?: string;
	/** Image alt text */
	readonly imageAltText?: string;
	/** Scene descriptions from video analysis */
	readonly sceneDescriptions?: readonly string[];
	/** Table headers from document parsing */
	readonly tableHeaders?: readonly string[];
	/** Figure captions from document parsing */
	readonly figureCaptions?: readonly string[];
}

// =============================================================================
// Cross-Modal Linking Types
// =============================================================================

/**
 * A cross-modal link between two documents that share a concept
 */
export interface CrossModalLink {
	/** ID of the first document */
	readonly sourceDocId: string;
	/** Modality of the first document */
	readonly sourceModality: Modality;
	/** ID of the second document */
	readonly targetDocId: string;
	/** Modality of the second document */
	readonly targetModality: Modality;
	/** The shared concept name */
	readonly sharedConceptName: string;
	/** The shared concept's canonical ID */
	readonly sharedConceptId: string;
	/** Confidence score (0-1) */
	readonly confidence: number;
	/** Method used to determine the link */
	readonly method: string;
}

/**
 * A document's concept association for cross-modal matching
 */
export interface DocumentConceptAssociation {
	readonly documentId: string;
	readonly modality: Modality;
	readonly conceptId: string;
	readonly conceptName: string;
}

// =============================================================================
// Concept Source Gathering
// =============================================================================

/**
 * Gather textual sources from multimodal content for concept extraction.
 *
 * This is a deterministic preprocessing step that identifies candidate concept
 * text sources from structured content. Actual NER/entity extraction happens
 * downstream via the LLM pipeline; this function gathers modality-specific
 * textual sources that should be fed into that pipeline.
 */
export function gatherConceptSources(input: ModalityConceptInput): readonly string[] {
	const sources: string[] = [];

	// Primary text content is always a source
	if (input.textContent.trim().length > 0) {
		sources.push(input.textContent);
	}

	switch (input.modality) {
		case "audio":
			// Include speaker-attributed segments as distinct sources
			if (input.transcriptSegments !== undefined) {
				for (const segment of input.transcriptSegments) {
					if (segment.speaker !== undefined && segment.text.trim().length > 0) {
						sources.push(`[Speaker: ${segment.speaker}] ${segment.text}`);
					}
				}
			}
			break;

		case "image":
			// Include vision model description and alt text
			if (input.imageDescription !== undefined && input.imageDescription.trim().length > 0) {
				sources.push(input.imageDescription);
			}
			if (input.imageAltText !== undefined && input.imageAltText.trim().length > 0) {
				sources.push(input.imageAltText);
			}
			break;

		case "video":
			// Include scene descriptions and transcript segments
			if (input.sceneDescriptions !== undefined) {
				for (const desc of input.sceneDescriptions) {
					if (desc.trim().length > 0) {
						sources.push(desc);
					}
				}
			}
			if (input.transcriptSegments !== undefined) {
				for (const segment of input.transcriptSegments) {
					if (segment.speaker !== undefined && segment.text.trim().length > 0) {
						sources.push(`[Speaker: ${segment.speaker}] ${segment.text}`);
					}
				}
			}
			break;

		case "document":
			// Include table headers and figure captions as additional sources
			if (input.tableHeaders !== undefined) {
				for (const header of input.tableHeaders) {
					if (header.trim().length > 0) {
						sources.push(`[Table Header] ${header}`);
					}
				}
			}
			if (input.figureCaptions !== undefined) {
				for (const caption of input.figureCaptions) {
					if (caption.trim().length > 0) {
						sources.push(`[Figure Caption] ${caption}`);
					}
				}
			}
			break;

		case "text":
			// Text modality uses the primary text content only
			break;
	}

	return sources;
}

// =============================================================================
// LLM Prompt Building
// =============================================================================

/**
 * Build a modality-aware concept extraction prompt for the LLM.
 *
 * This generates the system/user prompt that tells the LLM how to extract
 * concepts from content of a specific modality.
 */
export function buildModalityExtractionPrompt(
	modality: Modality,
	sources: readonly string[],
): string {
	const lines: string[] = [];

	lines.push(`Extract key concepts, entities, and topics from the following ${modality} content.`);
	lines.push("");

	switch (modality) {
		case "audio":
			lines.push(
				"This content comes from an audio source (podcast, voice note, or meeting recording).",
			);
			lines.push("Pay attention to speaker attributions marked with [Speaker: name].");
			lines.push("Attribute concepts to their speakers when possible.");
			break;
		case "image":
			lines.push("This content comes from an image analyzed by a vision model.");
			lines.push("Focus on visual elements, objects, text in the image, and semantic themes.");
			break;
		case "video":
			lines.push("This content comes from a video source with scene descriptions and transcripts.");
			lines.push("Extract concepts from both visual scenes and spoken content.");
			lines.push("Note speaker attributions when available.");
			break;
		case "document":
			lines.push("This content comes from a structured document (PDF, slides, or similar).");
			lines.push(
				"Pay special attention to table headers and figure captions as they often contain key concepts.",
			);
			break;
		case "text":
			lines.push("This content is text-based (article, note, email, or similar).");
			break;
	}

	lines.push("");
	lines.push("Content:");
	lines.push("---");
	for (const source of sources) {
		lines.push(source);
		lines.push("");
	}
	lines.push("---");

	return lines.join("\n");
}

// =============================================================================
// Speaker Attribution
// =============================================================================

/**
 * Resolve speaker attribution for a concept from transcript segments.
 *
 * Given a concept name and transcript segments, determines which speaker(s)
 * mentioned this concept.
 */
export function resolveSpeakerAttribution(
	conceptName: string,
	segments: readonly TranscriptSegment[],
): string | undefined {
	const normalized = conceptName.toLowerCase();
	const speakers = new Set<string>();

	for (const segment of segments) {
		if (segment.speaker !== undefined && segment.text.toLowerCase().includes(normalized)) {
			speakers.add(segment.speaker);
		}
	}

	if (speakers.size === 0) {
		return undefined;
	}

	return Array.from(speakers).join(", ");
}

// =============================================================================
// Cross-Modal Link Discovery
// =============================================================================

/**
 * Find cross-modal links by identifying concepts shared across documents of
 * different modalities.
 *
 * @param associations - All document-concept associations to search through
 * @returns Cross-modal links between documents sharing concepts
 */
export function findCrossModalLinks(
	associations: readonly DocumentConceptAssociation[],
): readonly CrossModalLink[] {
	// Group associations by concept ID
	const conceptToDocuments = new Map<string, DocumentConceptAssociation[]>();

	for (const assoc of associations) {
		const existing = conceptToDocuments.get(assoc.conceptId);
		if (existing !== undefined) {
			existing.push(assoc);
		} else {
			conceptToDocuments.set(assoc.conceptId, [assoc]);
		}
	}

	const links: CrossModalLink[] = [];

	for (const [conceptId, docs] of conceptToDocuments) {
		// Only consider concepts present in multiple modalities
		const modalityGroups = new Map<Modality, DocumentConceptAssociation[]>();

		for (const doc of docs) {
			const group = modalityGroups.get(doc.modality);
			if (group !== undefined) {
				group.push(doc);
			} else {
				modalityGroups.set(doc.modality, [doc]);
			}
		}

		// Need at least 2 different modalities for a cross-modal link
		if (modalityGroups.size < 2) {
			continue;
		}

		// Create links between documents of different modalities
		const modalities = Array.from(modalityGroups.keys());
		for (let i = 0; i < modalities.length; i++) {
			for (let j = i + 1; j < modalities.length; j++) {
				const modA = modalities[i];
				const modB = modalities[j];
				if (modA === undefined || modB === undefined) continue;

				const docsA = modalityGroups.get(modA) ?? [];
				const docsB = modalityGroups.get(modB) ?? [];

				for (const docA of docsA) {
					for (const docB of docsB) {
						// Avoid duplicate links (same pair of documents)
						if (docA.documentId === docB.documentId) continue;

						links.push({
							sourceDocId: docA.documentId,
							sourceModality: docA.modality,
							targetDocId: docB.documentId,
							targetModality: docB.modality,
							sharedConceptName: docA.conceptName,
							sharedConceptId: conceptId,
							confidence: 1.0, // Canonical concept match = high confidence
							method: "canonical_concept_match",
						});
					}
				}
			}
		}
	}

	return deduplicateCrossModalLinks(links);
}

/**
 * Deduplicate cross-modal links, keeping the highest confidence for each
 * unique (sourceDoc, targetDoc, concept) triple.
 */
function deduplicateCrossModalLinks(links: readonly CrossModalLink[]): readonly CrossModalLink[] {
	const seen = new Map<string, CrossModalLink>();

	for (const link of links) {
		// Normalize direction for bidirectional deduplication
		const ids = [link.sourceDocId, link.targetDocId].sort();
		const key = `${ids[0]}:${ids[1]}:${link.sharedConceptId}`;

		const existing = seen.get(key);
		if (existing === undefined || link.confidence > existing.confidence) {
			seen.set(key, link);
		}
	}

	return Array.from(seen.values());
}
