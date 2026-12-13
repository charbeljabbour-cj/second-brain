/**
 * Distill Router
 *
 * tRPC procedures for the distillation workflow:
 * - Generate highlight proposals
 * - Process approvals
 * - Commit highlights to Readwise
 * - Skip documents
 */

import {
	commitHighlights,
	processApprovals,
	proposeHighlights,
	skipDocument,
} from "@my-second-brain/app/use-cases/distill";
import { z } from "zod";
import { inngest } from "../inngest.ts";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { loggedProcedure, router } from "../trpc/trpc.ts";

// =============================================================================
// Input Schemas
// =============================================================================

const proposeInputSchema = z.object({
	documentId: z.string().min(1, "Document ID required"),
});

const approvalInputSchema = z.object({
	candidateIndex: z.number().int().min(0),
	action: z.enum(["approve", "reject", "edit"]),
	editedText: z.string().optional(),
	notes: z.string().optional(),
});

const processApprovalsInputSchema = z.object({
	proposalId: z.string().min(1, "Proposal ID required"),
	approvals: z.array(approvalInputSchema).min(1, "At least one approval required"),
});

const commitInputSchema = z.object({
	documentId: z.string().min(1, "Document ID required"),
});

const skipInputSchema = z.object({
	documentId: z.string().min(1, "Document ID required"),
	reason: z.string().optional(),
});

// =============================================================================
// Router
// =============================================================================

export const distillRouter = router({
	/**
	 * Generate highlight proposals for a document
	 *
	 * Uses LLM to generate candidate highlights, validates each is verbatim,
	 * and stores the proposal for user review.
	 */
	propose: loggedProcedure.input(proposeInputSchema).mutation(async ({ ctx, input }) => {
		const result = await proposeHighlights(input.documentId, {
			llmClient: ctx.deps.llmClient,
			readwiseClient: ctx.deps.readwiseClient,
			readerClient: ctx.deps.readerClient,
			documentRepo: ctx.deps.documentRepo,
			proposalRepo: ctx.deps.proposalRepo,
			approvalRepo: ctx.deps.approvalRepo,
			eventRepo: ctx.deps.eventRepo,
			graphStore: ctx.deps.graphStore,
			aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
		});

		return unwrapOrThrow(result);
	}),

	/**
	 * Process approval actions on proposal candidates
	 *
	 * Approve, reject, or edit individual candidates.
	 */
	processApprovals: loggedProcedure
		.input(processApprovalsInputSchema)
		.mutation(async ({ ctx, input }) => {
			// Map approvals to use spread pattern for optional properties
			const approvals = input.approvals.map((a) => ({
				candidateIndex: a.candidateIndex,
				action: a.action,
				...(a.editedText !== undefined && { editedText: a.editedText }),
				...(a.notes !== undefined && { notes: a.notes }),
			}));
			const result = await processApprovals(input.proposalId, approvals, {
				llmClient: ctx.deps.llmClient,
				readwiseClient: ctx.deps.readwiseClient,
				readerClient: ctx.deps.readerClient,
				documentRepo: ctx.deps.documentRepo,
				proposalRepo: ctx.deps.proposalRepo,
				approvalRepo: ctx.deps.approvalRepo,
				eventRepo: ctx.deps.eventRepo,
				graphStore: ctx.deps.graphStore,
				aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
			});

			return unwrapOrThrow(result);
		}),

	/**
	 * Commit approved highlights to Readwise
	 *
	 * Creates highlights in Readwise for all approved candidates, then queues
	 * an indexing job so the committed highlights are stored in Qdrant.
	 */
	commit: loggedProcedure.input(commitInputSchema).mutation(async ({ ctx, input }) => {
		const result = await commitHighlights(input.documentId, {
			llmClient: ctx.deps.llmClient,
			readwiseClient: ctx.deps.readwiseClient,
			readerClient: ctx.deps.readerClient,
			documentRepo: ctx.deps.documentRepo,
			proposalRepo: ctx.deps.proposalRepo,
			approvalRepo: ctx.deps.approvalRepo,
			eventRepo: ctx.deps.eventRepo,
			graphStore: ctx.deps.graphStore,
			aiModelSettingsRepo: ctx.deps.aiModelSettingsRepo,
		});

		const committed = unwrapOrThrow(result);

		// Queue indexing as a fire-and-forget side effect. The commit already
		// succeeded at this point — a failure to queue must not roll it back.
		void inngest
			.send({
				name: "pkm/index.requested",
				data: {
					documentId: input.documentId,
					scope: "curated",
					force: true,
					metadata: {
						correlationId: crypto.randomUUID(),
						source: "api",
						timestamp: new Date().toISOString(),
					},
				},
			})
			.catch((e: unknown) => {
				console.warn(
					"Failed to queue index event after commit:",
					e instanceof Error ? e.message : String(e),
				);
			});

		return committed;
	}),

	/**
	 * Skip a document (mark as skipped without processing)
	 */
	skip: loggedProcedure.input(skipInputSchema).mutation(async ({ ctx, input }) => {
		const result = await skipDocument(input.documentId, input.reason, {
			documentRepo: ctx.deps.documentRepo,
			eventRepo: ctx.deps.eventRepo,
		});

		return unwrapOrThrow(result);
	}),

	/**
	 * Get the next document awaiting review
	 *
	 * Returns the oldest document with status "awaiting_approval" along with
	 * its proposal candidates, or null if nothing is ready to review.
	 */
	getNextForReview: loggedProcedure.query(async ({ ctx }) => {
		// Find the oldest document awaiting approval
		const docsResult = await ctx.deps.documentRepo.findByStatus("awaiting_approval", {
			limit: 1,
			offset: 0,
		});
		const docs = unwrapOrThrow(docsResult);

		if (docs.items.length === 0) {
			return null;
		}

		const [document] = docs.items;
		if (document === undefined) {
			return null;
		}

		// Get the proposal for this document
		const proposalResult = await ctx.deps.proposalRepo.findByDocumentId(document.id);
		const proposal = unwrapOrThrow(proposalResult);

		if (proposal === null) {
			// Document is awaiting_approval but no proposal exists — nothing to show
			return null;
		}

		// Extract summary candidate (marked with isSummary = true)
		const summaryCandidate = proposal.candidates.find((c) => c.isSummary);
		const generatedSummary = summaryCandidate?.text ?? null;

		// Non-summary candidates are the highlights for user review
		const reviewCandidates = proposal.candidates.filter((c) => !c.isSummary);

		// Collect all suggested tags (deduped across all candidates)
		const allTags = [...new Set(proposal.candidates.flatMap((c) => [...c.suggestedTags]))];

		return {
			proposalId: proposal.id,
			documentId: document.id,
			document: {
				id: document.id,
				title: document.title,
				author: document.author,
				sourceUrl: document.url,
				siteName: document.siteName,
				wordCount: document.wordCount,
				category: document.category,
				excerpt: document.summary,
			},
			candidates: reviewCandidates.map((c) => ({
				index: c.index,
				text: c.text,
				confidence: c.confidence,
				rationale: c.rationale,
				suggestedTags: [...c.suggestedTags],
			})),
			generatedSummary,
			suggestedTags: allTags,
		};
	}),
});

export type DistillRouter = typeof distillRouter;
