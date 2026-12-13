/**
 * Concept Entity
 *
 * Represents a concept or entity in the knowledge graph.
 * Concepts are canonical nodes that can be linked to documents, highlights, and other concepts.
 */

import type { ConceptSource, ConfidenceLevel } from "../enums/index.ts";

/**
 * Unique identifier for a concept
 */
export type ConceptId = string & { readonly __brand: "ConceptId" };

/**
 * Create a ConceptId from a string
 */
export function conceptId(id: string): ConceptId {
	return id as ConceptId;
}

/**
 * Normalized form of a concept name for matching
 * Format: lowercase, trimmed, single spaces
 */
export type NormalizedName = string & { readonly __brand: "NormalizedName" };

/**
 * Normalize a concept name for matching
 */
export function normalizeName(name: string): NormalizedName {
	return name.toLowerCase().trim().replace(/\s+/g, " ") as NormalizedName;
}

/**
 * Provenance information for concept creation
 */
export interface ConceptProvenance {
	/** How this concept was created */
	readonly source: ConceptSource;
	/** AI model (if AI-extracted) */
	readonly modelId: string | undefined;
	/** Confidence score (0-1) */
	readonly confidence: number;
	/** Method used for extraction/merging */
	readonly method: string | undefined;
	/** Source point IDs (chunks/highlights) that mentioned this concept */
	readonly sourcePointIds: readonly string[];
	/** IDs of concepts that were merged into this one */
	readonly mergedFromIds: readonly ConceptId[];
	/** User who created/approved (if applicable) */
	readonly userId: string | undefined;
	/** Timestamp */
	readonly timestamp: Date;
}

/**
 * Embedding vector for a concept (for canonicalization)
 */
export interface ConceptEmbedding {
	/** Vector values */
	readonly vector: readonly number[];
	/** Embedding model used */
	readonly modelId: string;
	/** Timestamp of embedding generation */
	readonly generatedAt: Date;
}

/**
 * Concept entity - a canonical node in the knowledge graph
 */
export interface Concept {
	/** Unique identifier */
	readonly id: ConceptId;

	/** Canonical display name */
	readonly name: string;

	/** Normalized form for matching */
	readonly normalizedName: NormalizedName;

	/** Alternative names/aliases */
	readonly aliases: readonly string[];

	/** Description of the concept */
	readonly description: string | undefined;

	/** Concept type/category (e.g., "person", "technology", "theory") */
	readonly type: string | undefined;

	/** Embedding vector for similarity matching */
	readonly embedding: ConceptEmbedding | undefined;

	/** Provenance information */
	readonly provenance: ConceptProvenance;

	/** Whether this is a confirmed canonical concept */
	readonly isCanonical: boolean;

	/** Number of documents mentioning this concept */
	readonly mentionCount: number;

	/** Timestamps */
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

/**
 * Input for creating a new concept
 */
export interface CreateConceptInput {
	readonly id: ConceptId;
	readonly name: string;
	readonly aliases?: readonly string[];
	readonly description?: string;
	readonly type?: string;
	readonly provenance: ConceptProvenance;
}

/**
 * Create a new concept entity
 */
export function createConcept(input: CreateConceptInput): Concept {
	const now = new Date();

	return {
		id: input.id,
		name: input.name,
		normalizedName: normalizeName(input.name),
		aliases: input.aliases ?? [],
		description: input.description,
		type: input.type,
		embedding: undefined,
		provenance: input.provenance,
		isCanonical: input.provenance.source === "user_created",
		mentionCount: 1,
		createdAt: now,
		updatedAt: now,
	};
}

/**
 * Add an alias to a concept
 */
export function addAlias(concept: Concept, alias: string): Concept {
	const normalizedAlias = normalizeName(alias);
	const existingNormalized = [concept.normalizedName, ...concept.aliases.map(normalizeName)];

	// Don't add duplicate aliases
	if (existingNormalized.includes(normalizedAlias)) {
		return concept;
	}

	return {
		...concept,
		aliases: [...concept.aliases, alias],
		updatedAt: new Date(),
	};
}

/**
 * Set the embedding for a concept
 */
export function setEmbedding(concept: Concept, embedding: ConceptEmbedding): Concept {
	return {
		...concept,
		embedding,
		updatedAt: new Date(),
	};
}

/**
 * Mark concept as canonical (confirmed)
 */
export function markCanonical(concept: Concept): Concept {
	return {
		...concept,
		isCanonical: true,
		updatedAt: new Date(),
	};
}

/**
 * Increment mention count
 */
export function incrementMentionCount(concept: Concept): Concept {
	return {
		...concept,
		mentionCount: concept.mentionCount + 1,
		updatedAt: new Date(),
	};
}

/**
 * Get confidence level for the concept
 */
export function getConceptConfidenceLevel(concept: Concept): ConfidenceLevel {
	const score = concept.provenance.confidence;
	if (score >= 0.9) return "high";
	if (score >= 0.75) return "medium";
	if (score >= 0.5) return "low";
	return "very_low";
}

/**
 * Check if concept needs human review
 */
export function needsHumanReview(concept: Concept): boolean {
	return !concept.isCanonical && concept.provenance.confidence < 0.75;
}

/**
 * Candidate match result during canonicalization
 */
export interface ConceptMatchCandidate {
	/** Existing concept that might match */
	readonly concept: Concept;
	/** Similarity score (0-1) */
	readonly similarityScore: number;
	/** Match reasons */
	readonly matchReasons: readonly string[];
}

/**
 * Result of concept canonicalization
 */
export interface CanonalizationResult {
	/** Action taken: "merged", "created", "pending_review" */
	readonly action: "merged" | "created" | "pending_review";
	/** The canonical concept (existing or new) */
	readonly concept: Concept;
	/** Confidence in the decision */
	readonly confidence: number;
	/** Rationale for the decision */
	readonly rationale: string;
}
