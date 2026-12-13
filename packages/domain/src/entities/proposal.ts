/**
 * Proposal Entity
 *
 * Represents an AI-generated proposal batch for a document,
 * containing highlight candidates for user review.
 */

import type { ProposalStatus } from "../enums/index.ts";
import type { DocId } from "./doc.ts";
import type { TextHash, TextPosition } from "./highlight.ts";

/**
 * Unique identifier for a proposal batch
 */
export type ProposalId = string & { readonly __brand: "ProposalId" };

/**
 * Create a ProposalId from a string
 */
export function proposalId(id: string): ProposalId {
	return id as ProposalId;
}

/**
 * A single highlight candidate within a proposal
 */
export interface ProposalCandidate {
	/** Index within the proposal (0-based) */
	readonly index: number;

	/** The verbatim text of the candidate */
	readonly text: string;

	/** Position within the document */
	readonly position: TextPosition;

	/** Hash for verbatim validation */
	readonly textHash: TextHash;

	/** AI confidence score (0-1) */
	readonly confidence: number | undefined;

	/** AI rationale for this extraction */
	readonly rationale: string | undefined;

	/** Suggested tags for this highlight */
	readonly suggestedTags: readonly string[];

	/** Suggested concepts/entities mentioned */
	readonly concepts: readonly string[];

	/** Current review status */
	readonly status: ProposalStatus;

	/** Edited text (if user edited) */
	readonly editedText: string | undefined;

	/** User notes/feedback */
	readonly annotatorNotes: string | undefined;
}

/**
 * Proposal batch - contains all candidates for a document
 */
export interface Proposal {
	/** Unique identifier */
	readonly id: ProposalId;

	/** Parent document ID */
	readonly documentId: DocId;

	/** AI model used for generation */
	readonly modelId: string;

	/** Prompt version used */
	readonly promptVersion: string;

	/** All highlight candidates */
	readonly candidates: readonly ProposalCandidate[];

	/** Generated document summary */
	readonly summary: string | undefined;

	/** Suggested tags for the document */
	readonly suggestedTags: readonly string[];

	/** Timestamps */
	readonly createdAt: Date;
	readonly expiresAt: Date | undefined;
}

/**
 * Input for creating a proposal candidate
 */
export interface CreateCandidateInput {
	readonly text: string;
	readonly position: TextPosition;
	readonly textHash: TextHash;
	readonly confidence?: number;
	readonly rationale?: string;
	readonly suggestedTags?: readonly string[];
	readonly concepts?: readonly string[];
}

/**
 * Input for creating a new proposal
 */
export interface CreateProposalInput {
	readonly id: ProposalId;
	readonly documentId: DocId;
	readonly modelId: string;
	readonly promptVersion: string;
	readonly candidates: readonly CreateCandidateInput[];
	readonly summary?: string;
	readonly suggestedTags?: readonly string[];
	readonly expiresAt?: Date;
}

/**
 * Create a new proposal entity
 */
export function createProposal(input: CreateProposalInput): Proposal {
	const candidates: ProposalCandidate[] = input.candidates.map((c, index) => ({
		index,
		text: c.text,
		position: c.position,
		textHash: c.textHash,
		confidence: c.confidence,
		rationale: c.rationale,
		suggestedTags: c.suggestedTags ?? [],
		concepts: c.concepts ?? [],
		status: "pending",
		editedText: undefined,
		annotatorNotes: undefined,
	}));

	return {
		id: input.id,
		documentId: input.documentId,
		modelId: input.modelId,
		promptVersion: input.promptVersion,
		candidates,
		summary: input.summary,
		suggestedTags: input.suggestedTags ?? [],
		createdAt: new Date(),
		expiresAt: input.expiresAt,
	};
}

/**
 * Update a candidate's status
 */
export function updateCandidateStatus(
	proposal: Proposal,
	candidateIndex: number,
	status: ProposalStatus,
	editedText?: string,
	notes?: string,
): Proposal {
	const candidates = proposal.candidates.map((c) => {
		if (c.index !== candidateIndex) {
			return c;
		}
		return {
			...c,
			status,
			editedText: editedText ?? c.editedText,
			annotatorNotes: notes ?? c.annotatorNotes,
		};
	});

	return {
		...proposal,
		candidates,
	};
}

/**
 * Approve a candidate
 */
export function approveCandidate(
	proposal: Proposal,
	candidateIndex: number,
	notes?: string,
): Proposal {
	return updateCandidateStatus(proposal, candidateIndex, "approved", undefined, notes);
}

/**
 * Edit a candidate (implies approval)
 */
export function editCandidate(
	proposal: Proposal,
	candidateIndex: number,
	editedText: string,
	notes?: string,
): Proposal {
	return updateCandidateStatus(proposal, candidateIndex, "edited", editedText, notes);
}

/**
 * Reject a candidate
 */
export function rejectCandidate(
	proposal: Proposal,
	candidateIndex: number,
	notes?: string,
): Proposal {
	return updateCandidateStatus(proposal, candidateIndex, "rejected", undefined, notes);
}

/**
 * Get all approved candidates (status = approved or edited)
 */
export function getApprovedCandidates(proposal: Proposal): readonly ProposalCandidate[] {
	return proposal.candidates.filter((c) => c.status === "approved" || c.status === "edited");
}

/**
 * Get all pending candidates
 */
export function getPendingCandidates(proposal: Proposal): readonly ProposalCandidate[] {
	return proposal.candidates.filter((c) => c.status === "pending");
}

/**
 * Get all rejected candidates
 */
export function getRejectedCandidates(proposal: Proposal): readonly ProposalCandidate[] {
	return proposal.candidates.filter((c) => c.status === "rejected");
}

/**
 * Check if proposal has any approved candidates
 */
export function hasApprovedCandidates(proposal: Proposal): boolean {
	return getApprovedCandidates(proposal).length > 0;
}

/**
 * Check if all candidates have been reviewed
 */
export function isFullyReviewed(proposal: Proposal): boolean {
	return proposal.candidates.every((c) => c.status !== "pending");
}

/**
 * Get the final text for a candidate (edited text if available, otherwise original)
 */
export function getCandidateFinalText(candidate: ProposalCandidate): string {
	return candidate.editedText ?? candidate.text;
}

/**
 * Check if proposal has expired
 */
export function isExpired(proposal: Proposal): boolean {
	if (proposal.expiresAt === undefined) {
		return false;
	}
	return new Date() > proposal.expiresAt;
}
