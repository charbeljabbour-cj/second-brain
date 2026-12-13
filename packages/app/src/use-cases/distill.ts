/**
 * Distill Use Case
 *
 * Transforms documents into highlight proposals via LLM, manages approval workflow,
 * and commits approved highlights to Readwise.
 */

import { computeTextHash, validateVerbatim } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import {
	type DistillError,
	distillDbError,
	distillValidationError,
	documentNotFoundError,
	llmFailureError,
	llmParseError,
	llmRateLimitError,
	noApprovedHighlightsError,
	proposalNotFoundError,
	readwiseApiError,
	verbatimMismatchError,
} from "../errors.ts";
import type { IGraphStore } from "../ports/graph-store.ts";
import type { GeneratedCandidate, ILLMClient, ProposalGenerationInput } from "../ports/llm.ts";
import type { IReaderClient } from "../ports/reader.ts";
import {
	type CreateHighlightInput,
	type IReadwiseClient,
	READWISE_SYSTEM_HIGHLIGHT_NOTE_MARKER,
	READWISE_SYSTEM_HIGHLIGHT_TAG,
} from "../ports/readwise.ts";
import type {
	Approval,
	Document,
	IAiModelSettingsRepository,
	IApprovalRepository,
	IDocumentRepository,
	IEventRepository,
	IProposalRepository,
	NewApproval,
	NewProposal,
	Proposal,
	ProposalCandidate,
} from "../ports/repositories.ts";
import { resolveAiModelForTask } from "./ai-model-settings.ts";
import { type GraphSyncResult, syncCommittedHighlightsToGraph } from "./graph-knowledge.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Dependencies for the distill use case
 */
export interface DistillDeps {
	readonly llmClient: ILLMClient;
	readonly readwiseClient: IReadwiseClient;
	readonly readerClient: IReaderClient;
	readonly documentRepo: IDocumentRepository;
	readonly proposalRepo: IProposalRepository;
	readonly approvalRepo: IApprovalRepository;
	readonly eventRepo: IEventRepository;
	readonly graphStore?: IGraphStore;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
}

/**
 * Result from proposal generation
 */
export interface ProposeResult {
	readonly proposalId: string;
	readonly documentId: string;
	readonly candidates: readonly ProposalCandidate[];
	readonly modelId: string;
	readonly validCandidates: number;
	readonly invalidCandidates: number;
}

/**
 * Input for candidate approval
 */
export interface ApprovalInput {
	readonly candidateIndex: number;
	readonly action: "approve" | "reject" | "edit";
	readonly editedText?: string;
	readonly notes?: string;
}

/**
 * Result from approval action
 */
export interface ApprovalResult {
	readonly approvalId: string;
	readonly candidateIndex: number;
	readonly status: "approved" | "rejected" | "edited";
	readonly text: string;
}

/**
 * Result from commit operation
 */
export interface CommitResult {
	readonly documentId: string;
	readonly highlightsCreated: number;
	readonly highlightIds: readonly string[];
	readonly archived: boolean;
}

// =============================================================================
// Propose Highlights
// =============================================================================

/**
 * Generate highlight proposals for a document
 *
 * Uses LLM to generate candidate highlights, validates each is verbatim,
 * and stores the proposal for user review.
 *
 * @param documentId - Document to generate proposals for
 * @param deps - External dependencies
 * @returns Proposal result or error
 */
export async function proposeHighlights(
	documentId: string,
	deps: DistillDeps,
): Promise<Result<ProposeResult, DistillError>> {
	const { llmClient, documentRepo, proposalRepo, eventRepo } = deps;

	// Fetch document
	const docResult = await documentRepo.findById(documentId);
	if (isErr(docResult)) {
		return err(
			distillDbError(`Failed to fetch document: ${docResult.error.message}`, docResult.error),
		);
	}

	const document = docResult.value;
	if (document === null) {
		return err(documentNotFoundError(documentId));
	}

	// Get plain text content
	const sourceText = getSourceText(document);
	if (sourceText === null || sourceText.trim().length === 0) {
		return err(distillValidationError("Document has no content to process", "content"));
	}

	// Update document status to proposing
	const statusResult = await documentRepo.updateStatus(documentId, "proposing");
	if (isErr(statusResult)) {
		return err(
			distillDbError(
				`Failed to update document status: ${statusResult.error.message}`,
				statusResult.error,
			),
		);
	}

	// Generate proposals via LLM
	const llmInput: ProposalGenerationInput = {
		documentId,
		title: document.title,
		author: document.author,
		content: sourceText,
		wordCount: document.wordCount ?? sourceText.split(/\s+/).length,
		category: document.category,
		existingTags: Object.keys(document.tags ?? {}),
	};

	const selectedModel = await resolveAiModelForTask("highlight_proposal_generation", deps);
	const llmResult = await llmClient.generateProposals(llmInput, { model: selectedModel });

	if (isErr(llmResult)) {
		// Revert status on failure
		await documentRepo.updateStatus(documentId, "error", `LLM error: ${llmResult.error.message}`);

		const llmError = llmResult.error;
		switch (llmError.code) {
			case "LLM_FAILURE":
				return err(llmFailureError(llmError.message, llmError.model, llmError.cause));
			case "LLM_RATE_LIMIT":
				return err(llmRateLimitError(llmError.retryAfterMs, llmError.cause));
			case "LLM_PARSE_ERROR":
				return err(
					llmParseError(llmError.message, llmError.rawResponse, llmError.cause, {
						...(llmError.finishReason !== undefined && {
							finishReason: llmError.finishReason,
						}),
						...(llmError.generationId !== undefined && {
							generationId: llmError.generationId,
						}),
					}),
				);
		}
	}

	const { candidates: generatedCandidates, model } = llmResult.value;

	// Validate and convert candidates
	const { validCandidates, invalidCandidates } = await validateAndConvertCandidates(
		generatedCandidates,
		sourceText,
		{ allowTranscriptNonVerbatim: isTranscriptBasedDocument(document) },
	);

	// Create proposal
	const proposalId = generateProposalId(documentId);
	const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

	const proposalData: NewProposal = {
		id: proposalId,
		documentId,
		candidates: validCandidates,
		modelId: model,
		promptVersion: "distiller_v1",
		expiresAt,
	};

	const createResult = await proposalRepo.create(proposalData);
	if (isErr(createResult)) {
		await documentRepo.updateStatus(
			documentId,
			"error",
			`Failed to create proposal: ${createResult.error.message}`,
		);
		return err(
			distillDbError(
				`Failed to create proposal: ${createResult.error.message}`,
				createResult.error,
			),
		);
	}

	// A document can still be useful to synthesis even when it yields no
	// curation-worthy verbatim highlights.
	await documentRepo.updateStatus(
		documentId,
		validCandidates.length === 0 ? "skipped" : "awaiting_approval",
	);

	// Emit event
	await eventRepo.create({
		type: "proposals_generated",
		payload: {
			documentId,
			proposalId,
			candidateCount: validCandidates.length,
			modelId: model,
		},
	});

	return ok({
		proposalId,
		documentId,
		candidates: validCandidates,
		modelId: model,
		validCandidates: validCandidates.length,
		invalidCandidates: invalidCandidates.length,
	});
}

// =============================================================================
// Process Approvals
// =============================================================================

/**
 * Process approval actions on proposal candidates
 *
 * @param proposalId - Proposal to process
 * @param approvals - Approval actions for candidates
 * @param deps - External dependencies
 * @returns Approval results
 */
export async function processApprovals(
	proposalId: string,
	approvals: readonly ApprovalInput[],
	deps: DistillDeps,
): Promise<Result<readonly ApprovalResult[], DistillError>> {
	const { documentRepo, proposalRepo, approvalRepo, eventRepo } = deps;

	// Fetch proposal
	const proposalResult = await proposalRepo.findById(proposalId);
	if (isErr(proposalResult)) {
		return err(
			distillDbError(
				`Failed to fetch proposal: ${proposalResult.error.message}`,
				proposalResult.error,
			),
		);
	}

	const proposal = proposalResult.value;
	if (proposal === null) {
		return err(proposalNotFoundError({ proposalId }));
	}

	// Fetch document for verbatim validation
	const docResult = await documentRepo.findById(proposal.documentId);
	if (isErr(docResult)) {
		return err(
			distillDbError(`Failed to fetch document: ${docResult.error.message}`, docResult.error),
		);
	}

	const document = docResult.value;
	if (document === null) {
		return err(documentNotFoundError(proposal.documentId));
	}

	const sourceText = getSourceText(document);

	// Pre-fetch existing approvals for this proposal to enable idempotent upsert.
	// Pressing "Approve All" twice must not create duplicate rows.
	const existingResult = await approvalRepo.findByProposalId(proposalId);
	if (isErr(existingResult)) {
		return err(
			distillDbError(
				`Failed to fetch existing approvals: ${existingResult.error.message}`,
				existingResult.error,
			),
		);
	}
	// Map candidateIndex → existing approval (most-recent wins when duplicates exist)
	const existingByIndex = new Map(existingResult.value.map((a) => [a.candidateIndex, a]));
	const documentApprovalsResult = await approvalRepo.findByDocumentId(proposal.documentId);
	if (isErr(documentApprovalsResult)) {
		return err(
			distillDbError(
				`Failed to fetch document approvals: ${documentApprovalsResult.error.message}`,
				documentApprovalsResult.error,
			),
		);
	}
	const existingByText = new Map(
		documentApprovalsResult.value
			.filter((approval) => approval.status === "approved" || approval.status === "edited")
			.map((approval) => [
				normalizeHighlightText(approval.editedText ?? approval.originalText),
				approval,
			]),
	);

	// Process each approval
	const results: ApprovalResult[] = [];
	const updatedCandidates = [...proposal.candidates];

	for (const input of approvals) {
		const { candidateIndex, action, editedText, notes } = input;

		// Validate candidate index
		if (candidateIndex < 0 || candidateIndex >= proposal.candidates.length) {
			return err(
				distillValidationError(`Invalid candidate index: ${candidateIndex}`, "candidateIndex"),
			);
		}

		const candidate = proposal.candidates[candidateIndex];
		if (candidate === undefined) {
			return err(
				distillValidationError(`Candidate not found at index: ${candidateIndex}`, "candidateIndex"),
			);
		}

		// Validate edited text is verbatim if provided. Transcript-derived
		// sources can have broken caption spacing, so edits are not exact-source
		// gated for audio/video documents.
		if (action === "edit" && editedText) {
			if (sourceText && !isTranscriptBasedDocument(document)) {
				const verbatimResult = validateVerbatim(editedText, sourceText);
				if (isErr(verbatimResult)) {
					return err(
						verbatimMismatchError(
							candidateIndex,
							editedText,
							"Edited text must be a verbatim substring of the source",
						),
					);
				}
			}
		}

		// Determine final text
		const finalText = action === "edit" && editedText ? editedText : candidate.text;
		const status = action === "reject" ? "rejected" : action === "edit" ? "edited" : "approved";

		// Upsert: update existing approval if present, otherwise create
		const existing =
			existingByIndex.get(candidateIndex) ?? existingByText.get(normalizeHighlightText(finalText));
		let approvalId: string;

		if (existing) {
			approvalId = existing.id;
		} else {
			// Create new approval record
			approvalId = generateApprovalId(proposal.documentId, candidateIndex);
			const approvalData: NewApproval = {
				id: approvalId,
				documentId: proposal.documentId,
				proposalId,
				candidateIndex,
				originalText: candidate.text,
			};
			const createResult = await approvalRepo.create(approvalData);
			if (isErr(createResult)) {
				return err(
					distillDbError(
						`Failed to create approval: ${createResult.error.message}`,
						createResult.error,
					),
				);
			}
		}

		// Apply the decision (approve/reject/edit)
		if (action === "reject") {
			await approvalRepo.reject(approvalId, notes);
		} else {
			await approvalRepo.approve(approvalId, action === "edit" ? editedText : undefined, notes);
		}

		// Update candidate status
		updatedCandidates[candidateIndex] = {
			...candidate,
			status,
		};

		// Emit event
		await eventRepo.create({
			type: action === "reject" ? "candidate_rejected" : "candidate_approved",
			payload: {
				documentId: proposal.documentId,
				proposalId,
				candidateIndex,
				status,
				hasEdit: action === "edit",
			},
		});

		results.push({
			approvalId,
			candidateIndex,
			status,
			text: finalText,
		});
	}

	// Update proposal candidates
	await proposalRepo.updateCandidates(proposalId, updatedCandidates);

	return ok(results);
}

// =============================================================================
// Commit Highlights
// =============================================================================

/**
 * Commit approved highlights to Readwise
 *
 * Creates highlights in Readwise for all approved candidates,
 * then archives the Reader document.
 *
 * @param documentId - Document to commit
 * @param deps - External dependencies
 * @returns Commit result
 */
export async function commitHighlights(
	documentId: string,
	deps: DistillDeps,
): Promise<Result<CommitResult, DistillError>> {
	const { readwiseClient, readerClient, documentRepo, proposalRepo, approvalRepo, eventRepo } =
		deps;

	// Fetch document
	const docResult = await documentRepo.findById(documentId);
	if (isErr(docResult)) {
		return err(
			distillDbError(`Failed to fetch document: ${docResult.error.message}`, docResult.error),
		);
	}

	const document = docResult.value;
	if (document === null) {
		return err(documentNotFoundError(documentId));
	}

	// Fetch proposal
	const proposalResult = await proposalRepo.findByDocumentId(documentId);
	if (isErr(proposalResult)) {
		return err(
			distillDbError(
				`Failed to fetch proposal: ${proposalResult.error.message}`,
				proposalResult.error,
			),
		);
	}

	const proposal = proposalResult.value;
	if (proposal === null) {
		return err(proposalNotFoundError({ docId: documentId }));
	}

	// Fetch approved approvals
	const approvalsResult = await approvalRepo.findByDocumentId(documentId);
	if (isErr(approvalsResult)) {
		return err(
			distillDbError(
				`Failed to fetch approvals: ${approvalsResult.error.message}`,
				approvalsResult.error,
			),
		);
	}

	const activeApprovals = approvalsResult.value.filter(
		(approval) => approval.status === "approved" || approval.status === "edited",
	);
	const publishedText = new Set(
		activeApprovals
			.filter((approval) => approval.readwiseHighlightId !== null)
			.map((approval) => normalizeHighlightText(approval.editedText ?? approval.originalText)),
	);
	const approvedApprovals = dedupeApprovalsByText(
		activeApprovals.filter(
			(approval) =>
				approval.readwiseHighlightId === null &&
				!publishedText.has(normalizeHighlightText(approval.editedText ?? approval.originalText)),
		),
	);

	if (approvedApprovals.length === 0) {
		return err(noApprovedHighlightsError(documentId));
	}

	// Build highlight inputs
	const highlightAuthor = document.author?.trim() || "Unknown Author";
	const highlightInputs: CreateHighlightInput[] = approvedApprovals.map((approval) => ({
		text: approval.editedText ?? approval.originalText,
		title: document.title,
		author: highlightAuthor,
		sourceUrl: document.url,
		sourceType: document.category,
		note: [READWISE_SYSTEM_HIGHLIGHT_NOTE_MARKER, approval.annotatorNotes]
			.filter((value): value is string => value !== null && value.trim().length > 0)
			.join("\n"),
		highlightUrl: `${document.url}#msb-highlight-${approval.id}`,
	}));

	// Create highlights in Readwise
	const batchResult = await readwiseClient.createHighlightsBatch(highlightInputs);
	if (isErr(batchResult)) {
		await documentRepo.updateStatus(
			documentId,
			"error",
			`Readwise error: ${batchResult.error.message}`,
		);
		return err(
			readwiseApiError(
				batchResult.error.message,
				batchResult.error.statusCode,
				batchResult.error.cause,
			),
		);
	}

	const { highlightIds: createdIds, errors } = batchResult.value;

	// Check for errors
	if (errors.length > 0) {
		const errorMessages = errors.map((e) => `Index ${e.index}: ${e.error}`).join("; ");
		await documentRepo.updateStatus(
			documentId,
			"error",
			`Some highlights failed: ${errorMessages}`,
		);
		return err(readwiseApiError(`Some highlights failed to create: ${errorMessages}`));
	}

	for (const highlightId of createdIds) {
		const tagResult = await readwiseClient.addTags(highlightId, [READWISE_SYSTEM_HIGHLIGHT_TAG]);
		if (isErr(tagResult)) {
			await documentRepo.updateStatus(
				documentId,
				"error",
				`Readwise system marker failed: ${tagResult.error.message}`,
			);
			return err(
				readwiseApiError(
					`Failed to mark generated highlight ${highlightId}: ${tagResult.error.message}`,
					tagResult.error.statusCode,
					tagResult.error.cause,
				),
			);
		}
	}

	// Mark approvals as published with the Readwise highlight IDs.
	// createdIds are ordered to match approvedApprovals (same submission order).
	const highlightIds: string[] = [];
	const publishedHighlights: PublishedHighlight[] = [];

	for (let i = 0; i < approvedApprovals.length; i++) {
		const approval = approvedApprovals[i];
		const highlightId = createdIds[i];
		if (approval && highlightId) {
			await approvalRepo.markPublished(approval.id, highlightId);
			highlightIds.push(highlightId);
			publishedHighlights.push({ approval, readwiseHighlightId: highlightId });
		}
	}

	const graphSync = await syncPublishedHighlightsGraph(
		{ document, proposal, publishedHighlights },
		deps,
	);

	// Update document status
	await documentRepo.updateStatus(documentId, "committed");

	// Emit event
	await eventRepo.create({
		type: "highlights_published",
		payload: {
			documentId,
			proposalId: proposal.id,
			highlightCount: highlightIds.length,
			highlightIds,
			graphNodesUpserted: graphSync.nodesUpserted,
			graphEdgesUpserted: graphSync.edgesUpserted,
		},
	});

	// Archive the source document in Reader so the inbox clears.
	// A failed archive must not roll back a successful publish — log and continue.
	let archived = false;
	const archiveResult = await readerClient.archiveDocument(document.id);
	if (isErr(archiveResult)) {
		// Non-fatal: highlights are published, archiving is best-effort
		console.warn(
			`Failed to archive Reader document ${document.id}: ${archiveResult.error.message}`,
		);
	} else {
		archived = true;
	}

	return ok({
		documentId,
		highlightsCreated: highlightIds.length,
		highlightIds,
		archived,
	});
}

type PublishedHighlight = {
	readonly approval: Approval;
	readonly readwiseHighlightId: string;
};

async function syncPublishedHighlightsGraph(
	input: {
		readonly document: Document;
		readonly proposal: Proposal;
		readonly publishedHighlights: readonly PublishedHighlight[];
	},
	deps: DistillDeps,
): Promise<GraphSyncResult> {
	const emptyResult = { nodesUpserted: 0, edgesUpserted: 0 } satisfies GraphSyncResult;
	if (deps.graphStore === undefined || input.publishedHighlights.length === 0) {
		return emptyResult;
	}

	const syncResult = await syncCommittedHighlightsToGraph(
		{
			document: input.document,
			highlights: input.publishedHighlights.map(({ approval, readwiseHighlightId }) =>
				buildHighlightGraphRecord(approval, readwiseHighlightId, input.proposal),
			),
		},
		{ graphStore: deps.graphStore },
	);

	if (isErr(syncResult)) {
		console.warn(`Failed to sync committed highlights to graph: ${syncResult.error.message}`);
		return emptyResult;
	}

	return syncResult.value;
}

function buildHighlightGraphRecord(
	approval: Approval,
	readwiseHighlightId: string,
	proposal: Proposal,
) {
	const candidate = proposal.candidates.find((c) => c.index === approval.candidateIndex);
	const text = approval.editedText ?? approval.originalText;
	return {
		id: `highlight_${approval.id}`,
		text,
		charStart: candidate?.charStart ?? 0,
		charEnd: candidate?.charEnd ?? text.length,
		readwiseId: readwiseHighlightId,
		origin: "system_highlight" as const,
		confidence: candidate?.confidence ?? 1,
		suggestedConcepts: candidate?.suggestedConcepts ?? [],
	};
}

// =============================================================================
// Skip Document
// =============================================================================

/**
 * Skip a document (mark as skipped without processing)
 *
 * @param documentId - Document to skip
 * @param reason - Optional reason for skipping
 * @param deps - External dependencies
 * @returns Success or error
 */
export async function skipDocument(
	documentId: string,
	reason: string | undefined,
	deps: Pick<DistillDeps, "documentRepo" | "eventRepo">,
): Promise<Result<{ documentId: string; status: "skipped" }, DistillError>> {
	const { documentRepo, eventRepo } = deps;

	// Fetch document
	const docResult = await documentRepo.findById(documentId);
	if (isErr(docResult)) {
		return err(
			distillDbError(`Failed to fetch document: ${docResult.error.message}`, docResult.error),
		);
	}

	if (docResult.value === null) {
		return err(documentNotFoundError(documentId));
	}

	// Update status
	const updateResult = await documentRepo.updateStatus(documentId, "skipped", reason);
	if (isErr(updateResult)) {
		return err(
			distillDbError(
				`Failed to update document status: ${updateResult.error.message}`,
				updateResult.error,
			),
		);
	}

	// Emit event (skipped documents can still be indexed)
	await eventRepo.create({
		type: "document_ingested", // Use same event for indexing trigger
		payload: {
			documentId,
			action: "skipped",
			reason,
		},
	});

	return ok({ documentId, status: "skipped" });
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Get source text from document
 */
function getSourceText(document: Document): string | null {
	// Prefer plain text content
	if (document.content) {
		return document.content;
	}

	// Fall back to HTML content (strip tags)
	if (document.htmlContent) {
		return stripHtmlTags(document.htmlContent);
	}

	return null;
}

/**
 * Strip HTML tags from content
 */
function stripHtmlTags(html: string): string {
	return html
		.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
		.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * Validate and convert generated candidates
 */
async function validateAndConvertCandidates(
	candidates: readonly GeneratedCandidate[],
	sourceText: string,
	options: { readonly allowTranscriptNonVerbatim: boolean } = {
		allowTranscriptNonVerbatim: false,
	},
): Promise<{
	validCandidates: ProposalCandidate[];
	invalidCandidates: { index: number; text: string; reason: string }[];
}> {
	const validCandidates: ProposalCandidate[] = [];
	const invalidCandidates: { index: number; text: string; reason: string }[] = [];

	for (let i = 0; i < candidates.length; i++) {
		const candidate = candidates[i];
		if (!candidate) continue;

		// Validate verbatim
		const verbatimResult = validateVerbatim(candidate.text, sourceText);

		if (isErr(verbatimResult)) {
			if (
				options.allowTranscriptNonVerbatim &&
				verbatimResult.error.code === "VERBATIM_NOT_FOUND"
			) {
				validCandidates.push(buildTranscriptCandidate(candidate, validCandidates.length));
				continue;
			}

			invalidCandidates.push({
				index: i,
				text: candidate.text,
				reason: verbatimResult.error.message,
			});
			continue;
		}

		const { position } = verbatimResult.value;

		validCandidates.push({
			index: validCandidates.length,
			text: candidate.text,
			charStart: position.charStart,
			charEnd: position.charEnd,
			textHash: computeTextHash(candidate.text),
			rationale: candidate.rationale,
			confidence: candidate.confidence,
			suggestedTags: candidate.suggestedTags,
			suggestedConcepts: candidate.suggestedConcepts,
			isSummary: candidate.isSummary,
			status: "pending",
		});
	}

	return { validCandidates, invalidCandidates };
}

function buildTranscriptCandidate(candidate: GeneratedCandidate, index: number): ProposalCandidate {
	return {
		index,
		text: candidate.text,
		charStart: 0,
		charEnd: 0,
		textHash: computeTextHash(candidate.text),
		rationale: candidate.rationale,
		confidence: candidate.confidence,
		suggestedTags: candidate.suggestedTags,
		suggestedConcepts: candidate.suggestedConcepts,
		isSummary: candidate.isSummary,
		status: "pending",
	};
}

function isTranscriptBasedDocument(document: Document): boolean {
	return document.modality === "audio" || document.modality === "video";
}

function normalizeHighlightText(text: string): string {
	return text.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function dedupeApprovalsByText<T extends Approval>(approvals: readonly T[]): readonly T[] {
	const unique = new Map<string, T>();
	for (const approval of approvals) {
		unique.set(normalizeHighlightText(approval.editedText ?? approval.originalText), approval);
	}
	return [...unique.values()];
}

/**
 * Generate a UUID for a proposal
 */
function generateProposalId(_documentId: string): string {
	return crypto.randomUUID();
}

/**
 * Generate a UUID for an approval
 */
function generateApprovalId(_documentId: string, _candidateIndex: number): string {
	return crypto.randomUUID();
}
