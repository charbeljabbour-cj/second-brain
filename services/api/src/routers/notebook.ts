import { phraseOverlap, recallPrompt, scheduleRecall, terms } from "@my-second-brain/app";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { TRPCContext } from "../trpc/context.ts";
import { protectedProcedure, router } from "../trpc/trpc.ts";
export function notebook(ctx: TRPCContext) {
	const repo = ctx.deps.notebook;
	if (!repo) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Notebook unavailable" });
	const owner = ctx.auth.userId ?? (ctx.auth.source === "hmac" ? "local-owner" : undefined);
	if (!owner)
		throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in to sync your notebook" });
	return { repo, owner };
}
const ref = z.string().trim().min(1).max(255);
const title = z.string().trim().min(1).max(500);
export const notebookRouter = router({
	list: protectedProcedure
		.input(
			z.object({
				kind: z.enum(["project", "note", "turn", "application", "reading", "recall"]).optional(),
				reference: ref.optional(),
				search: z.string().trim().max(200).optional(),
				limit: z.number().int().min(1).max(100).default(30),
				offset: z.number().int().min(0).default(0),
			}),
		)
		.query(({ ctx, input }) => {
			const { repo, owner } = notebook(ctx);
			return repo.list(owner, input);
		}),
	write: protectedProcedure
		.input(
			z.object({
				kind: z.enum(["project", "note", "reading", "application"]),
				reference: ref,
				title,
				body: z.string().trim().min(1).max(16000),
			}),
		)
		.mutation(({ ctx, input }) => {
			const { repo, owner } = notebook(ctx);
			return repo.append(owner, { ...input, detail: {} });
		}),
	remove: protectedProcedure
		.input(z.object({ id: z.string().uuid() }))
		.mutation(({ ctx, input }) => {
			const { repo, owner } = notebook(ctx);
			return repo.remove(owner, input.id);
		}),
	deck: protectedProcedure.query(async ({ ctx }) => {
		const { repo, owner } = notebook(ctx);
		const projects = await repo.list(owner, { kind: "project", limit: 10, offset: 0 });
		const cards = await repo.due(owner, terms(projects.map((p) => p.body).join(" ")));
		return cards.map((c) => ({ ...c, prompt: recallPrompt(c.statement) }));
	}),
	rate: protectedProcedure
		.input(
			z.object({ claimId: z.string().uuid(), rating: z.enum(["again", "hard", "good", "easy"]) }),
		)
		.mutation(async ({ ctx, input }) => {
			const { repo, owner } = notebook(ctx);
			const [last] = await repo.list(owner, {
				reference: input.claimId,
				kind: "recall",
				limit: 1,
				offset: 0,
			});
			const previous = Number(last?.detail["days"] ?? 0);
			const next = scheduleRecall(previous, input.rating, new Date());
			const claim = await ctx.deps.synthesisRepo.findClaimById(input.claimId);
			if (!(claim.ok && claim.value))
				throw new TRPCError({ code: "NOT_FOUND", message: "Claim unavailable" });
			return repo.append(owner, {
				reference: input.claimId,
				kind: "recall",
				title: claim.value.statement,
				body: input.rating,
				detail: next,
			});
		}),
	originality: protectedProcedure
		.input(z.object({ draftId: z.string().uuid().optional(), text: z.string().max(60000) }))
		.mutation(async ({ ctx, input }) => {
			const { repo } = notebook(ctx);
			const { recent, signals } = await repo.writingContext(input.draftId);
			return { matches: phraseOverlap(input.text, recent), compared: recent.length, signals };
		}),
});
