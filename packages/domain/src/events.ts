/**
 * Domain Events
 *
 * Event types for the event-driven architecture.
 * These events represent significant state changes in the system.
 */

import type { ConceptId } from "./entities/concept.ts";
import type { DocId } from "./entities/doc.ts";
import type { ChunkId } from "./entities/edge.ts";
import type { HighlightId } from "./entities/highlight.ts";
import type { ProposalId } from "./entities/proposal.ts";
import type { Modality } from "./enums/index.ts";

// =============================================================================
// Event Base
// =============================================================================

/**
 * Base interface for all domain events
 */
export interface DomainEvent<T extends string, P> {
	/** Event type identifier */
	readonly type: T;
	/** Event version for schema evolution */
	readonly version: string;
	/** Event payload */
	readonly payload: P;
	/** Event metadata */
	readonly metadata: EventMetadata;
}

/**
 * Event metadata
 */
export interface EventMetadata {
	/** Unique event ID */
	readonly eventId: string;
	/** Correlation ID for tracing related events */
	readonly correlationId: string;
	/** Timestamp of event creation */
	readonly timestamp: Date;
	/** Source of the event (e.g., "api", "bot", "workflow") */
	readonly source: string;
}

// =============================================================================
// Document Events
// =============================================================================

/**
 * Document was ingested from Readwise Reader
 */
export interface DocumentIngestedPayload {
	readonly documentId: DocId;
	readonly title: string;
	readonly category: string;
	readonly location: string;
	readonly modality: Modality;
	readonly wordCount: number | undefined;
	readonly source: "reader" | "manual";
}

export type DocumentIngestedEvent = DomainEvent<"document.ingested", DocumentIngestedPayload>;

/**
 * Document processing status changed
 */
export interface DocumentStatusChangedPayload {
	readonly documentId: DocId;
	readonly previousStatus: string;
	readonly newStatus: string;
	readonly reason: string | undefined;
}

export type DocumentStatusChangedEvent = DomainEvent<
	"document.status_changed",
	DocumentStatusChangedPayload
>;

// =============================================================================
// Proposal Events
// =============================================================================

/**
 * Proposals were generated for a document
 */
export interface ProposalsGeneratedPayload {
	readonly documentId: DocId;
	readonly proposalId: ProposalId;
	readonly candidateCount: number;
	readonly modelId: string;
	readonly promptVersion: string;
}

export type ProposalsGeneratedEvent = DomainEvent<"proposals.generated", ProposalsGeneratedPayload>;

/**
 * A proposal candidate was approved
 */
export interface CandidateApprovedPayload {
	readonly proposalId: ProposalId;
	readonly documentId: DocId;
	readonly candidateIndex: number;
	readonly wasEdited: boolean;
}

export type CandidateApprovedEvent = DomainEvent<
	"proposals.candidate_approved",
	CandidateApprovedPayload
>;

/**
 * A proposal candidate was rejected
 */
export interface CandidateRejectedPayload {
	readonly proposalId: ProposalId;
	readonly documentId: DocId;
	readonly candidateIndex: number;
	readonly reason: string | undefined;
}

export type CandidateRejectedEvent = DomainEvent<
	"proposals.candidate_rejected",
	CandidateRejectedPayload
>;

// =============================================================================
// Highlight Events
// =============================================================================

/**
 * Highlights were published to Readwise
 */
export interface HighlightsPublishedPayload {
	readonly documentId: DocId;
	readonly highlightIds: readonly HighlightId[];
	readonly readwiseHighlightIds: readonly string[];
	readonly count: number;
}

export type HighlightsPublishedEvent = DomainEvent<
	"highlights.published",
	HighlightsPublishedPayload
>;

// =============================================================================
// Index Events
// =============================================================================

/**
 * Document/highlights were indexed
 */
export interface IndexUpsertedPayload {
	readonly documentId: DocId;
	readonly scope: "raw" | "curated";
	readonly chunkCount: number;
	readonly highlightCount: number;
	readonly conceptCount: number;
}

export type IndexUpsertedEvent = DomainEvent<"index.upserted", IndexUpsertedPayload>;

/**
 * Chunks were created for a document
 */
export interface ChunksCreatedPayload {
	readonly documentId: DocId;
	readonly chunkIds: readonly ChunkId[];
	readonly totalCharacters: number;
}

export type ChunksCreatedEvent = DomainEvent<"index.chunks_created", ChunksCreatedPayload>;

// =============================================================================
// Graph Events
// =============================================================================

/**
 * Graph canonicalization is needed for a concept
 */
export interface GraphCanonicalizationNeededPayload {
	readonly conceptId: ConceptId;
	readonly conceptName: string;
	readonly matchCandidates: readonly {
		readonly conceptId: ConceptId;
		readonly conceptName: string;
		readonly similarityScore: number;
	}[];
	readonly sourceDocumentId: DocId | undefined;
}

export type GraphCanonicalizationNeededEvent = DomainEvent<
	"graph.canonicalization_needed",
	GraphCanonicalizationNeededPayload
>;

/**
 * Graph canonicalization was resolved
 */
export interface GraphCanonicalizationResolvedPayload {
	readonly conceptId: ConceptId;
	readonly action: "merged" | "created" | "pending_review";
	readonly mergedIntoId: ConceptId | undefined;
	readonly confidence: number;
	readonly resolvedBy: "ai" | "human";
	readonly rationale: string;
}

export type GraphCanonicalizationResolvedEvent = DomainEvent<
	"graph.canonicalization_resolved",
	GraphCanonicalizationResolvedPayload
>;

// =============================================================================
// Query Events
// =============================================================================

/**
 * A question was asked
 */
export interface QuestionAskedPayload {
	readonly questionId: string;
	readonly questionText: string;
	readonly filters: Record<string, unknown>;
	readonly userId: string | undefined;
}

export type QuestionAskedEvent = DomainEvent<"query.question_asked", QuestionAskedPayload>;

/**
 * An answer was generated
 */
export interface AnswerGeneratedPayload {
	readonly questionId: string;
	readonly answerText: string;
	readonly citationCount: number;
	readonly modelId: string;
	readonly latencyMs: number;
}

export type AnswerGeneratedEvent = DomainEvent<"query.answer_generated", AnswerGeneratedPayload>;

// =============================================================================
// Union Types
// =============================================================================

/**
 * All document-related events
 */
export type DocumentEvent = DocumentIngestedEvent | DocumentStatusChangedEvent;

/**
 * All proposal-related events
 */
export type ProposalEvent =
	| ProposalsGeneratedEvent
	| CandidateApprovedEvent
	| CandidateRejectedEvent;

/**
 * All highlight-related events
 */
export type HighlightEvent = HighlightsPublishedEvent;

/**
 * All index-related events
 */
export type IndexEvent = IndexUpsertedEvent | ChunksCreatedEvent;

/**
 * All graph-related events
 */
export type GraphEvent = GraphCanonicalizationNeededEvent | GraphCanonicalizationResolvedEvent;

/**
 * All query-related events
 */
export type QueryEvent = QuestionAskedEvent | AnswerGeneratedEvent;

/**
 * All domain events
 */
export type AnyDomainEvent =
	| DocumentEvent
	| ProposalEvent
	| HighlightEvent
	| IndexEvent
	| GraphEvent
	| QueryEvent;

// =============================================================================
// Event Factory Functions
// =============================================================================

/**
 * Generate a unique event ID
 */
function generateEventId(): string {
	return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Create event metadata
 */
export function createEventMetadata(source: string, correlationId?: string): EventMetadata {
	return {
		eventId: generateEventId(),
		correlationId: correlationId ?? generateEventId(),
		timestamp: new Date(),
		source,
	};
}

/**
 * Create a document ingested event
 */
export function documentIngested(
	payload: DocumentIngestedPayload,
	source: string,
	correlationId?: string,
): DocumentIngestedEvent {
	return {
		type: "document.ingested",
		version: "1.0",
		payload,
		metadata: createEventMetadata(source, correlationId),
	};
}

/**
 * Create a proposals generated event
 */
export function proposalsGenerated(
	payload: ProposalsGeneratedPayload,
	source: string,
	correlationId?: string,
): ProposalsGeneratedEvent {
	return {
		type: "proposals.generated",
		version: "1.0",
		payload,
		metadata: createEventMetadata(source, correlationId),
	};
}

/**
 * Create a highlights published event
 */
export function highlightsPublished(
	payload: HighlightsPublishedPayload,
	source: string,
	correlationId?: string,
): HighlightsPublishedEvent {
	return {
		type: "highlights.published",
		version: "1.0",
		payload,
		metadata: createEventMetadata(source, correlationId),
	};
}

/**
 * Create an index upserted event
 */
export function indexUpserted(
	payload: IndexUpsertedPayload,
	source: string,
	correlationId?: string,
): IndexUpsertedEvent {
	return {
		type: "index.upserted",
		version: "1.0",
		payload,
		metadata: createEventMetadata(source, correlationId),
	};
}

/**
 * Create a graph canonicalization needed event
 */
export function graphCanonicalizationNeeded(
	payload: GraphCanonicalizationNeededPayload,
	source: string,
	correlationId?: string,
): GraphCanonicalizationNeededEvent {
	return {
		type: "graph.canonicalization_needed",
		version: "1.0",
		payload,
		metadata: createEventMetadata(source, correlationId),
	};
}

/**
 * Create a graph canonicalization resolved event
 */
export function graphCanonicalizationResolved(
	payload: GraphCanonicalizationResolvedPayload,
	source: string,
	correlationId?: string,
): GraphCanonicalizationResolvedEvent {
	return {
		type: "graph.canonicalization_resolved",
		version: "1.0",
		payload,
		metadata: createEventMetadata(source, correlationId),
	};
}
