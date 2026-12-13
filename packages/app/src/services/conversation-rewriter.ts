/**
 * Conversation Rewriter: Context-Aware Query Resolution
 *
 * Resolves coreferences and expands ambiguous queries using conversation history.
 * Runs BEFORE the query planner in the pipeline: raw query -> rewrite -> plan -> search.
 *
 * When users say "tell me more about that" or "how does it work?", this service
 * rewrites the query into a self-contained form by resolving pronouns and references
 * against the conversation context.
 *
 * Uses a lightweight LLM call (~$0.001 per query) for rewriting.
 * Falls back to the original query on failure (no degradation).
 */

import { isErr } from "@my-second-brain/shared/result";
import { z } from "zod";
import type { ILLMClient } from "../ports/llm.ts";

// =============================================================================
// Schemas
// =============================================================================

/**
 * A single turn in the conversation history.
 */
export const ConversationTurnSchema = z.object({
	role: z.enum(["user", "assistant"]),
	content: z.string().min(1),
});

export type ConversationTurn = z.infer<typeof ConversationTurnSchema>;

/**
 * Input for the conversation rewriter.
 */
export const RewriterInputSchema = z.object({
	query: z.string().min(1),
	conversationHistory: z.array(ConversationTurnSchema).min(1),
});

export type RewriterInput = z.infer<typeof RewriterInputSchema>;

/**
 * Output from the conversation rewriter.
 */
export const RewriterOutputSchema = z.object({
	rewrittenQuery: z.string().min(1),
	wasRewritten: z.boolean(),
});

export type RewriterOutput = z.infer<typeof RewriterOutputSchema>;

// =============================================================================
// Result Types
// =============================================================================

/**
 * Full result of conversation rewriting, including metadata.
 */
export interface RewriteResult {
	/** The rewritten (or original) query */
	readonly rewrittenQuery: string;
	/** Whether the query was actually rewritten */
	readonly wasRewritten: boolean;
	/** How the result was produced */
	readonly source: "llm" | "passthrough";
}

export interface RewriteOptions {
	readonly enabled?: boolean;
	readonly model?: string;
}

// =============================================================================
// LLM Rewriting
// =============================================================================

const REWRITER_SYSTEM_PROMPT = `You are a query rewriter for a personal knowledge management system. Given a user's latest query and the conversation history, rewrite the query to be self-contained.

Your job:
1. RESOLVE coreferences: Replace pronouns (it, that, those, this) and vague references with their concrete referents from the conversation
2. EXPAND context: If the query is a follow-up, incorporate enough context so the rewritten query makes sense on its own
3. PRESERVE intent: Keep the user's original intent intact — do not add information they didn't ask about

Rules:
- If the query is already self-contained and has no coreferences, return it unchanged
- Do NOT add extra topics or expand the scope beyond what the user asked
- Do NOT answer the question — only rewrite it
- Keep the rewritten query concise (under 200 characters when possible)
- Return ONLY valid JSON, no markdown, no explanation

Respond with ONLY valid JSON:
{"rewrittenQuery": "the self-contained rewritten query", "wasRewritten": true/false}`;

/**
 * Build the user message for the rewriter LLM call.
 * Includes the last few turns of conversation (max 6 turns to limit tokens).
 */
function buildRewriterUserMessage(
	query: string,
	conversationHistory: readonly ConversationTurn[],
): string {
	// Keep only the last 6 turns to limit token usage
	const recentHistory = conversationHistory.slice(-6);

	const historyText = recentHistory.map((turn) => `${turn.role}: ${turn.content}`).join("\n");

	return `Conversation history:
${historyText}

Latest query: ${query}`;
}

/**
 * Attempt to rewrite a query using a lightweight LLM call.
 *
 * @param query - The user's raw query
 * @param conversationHistory - Prior conversation turns
 * @param llmClient - LLM client for rewriting
 * @returns The rewriter output, or null if rewriting fails
 */
async function rewriteWithLLM(
	query: string,
	conversationHistory: readonly ConversationTurn[],
	llmClient: ILLMClient,
	options: RewriteOptions,
): Promise<RewriterOutput | null> {
	const userMessage = buildRewriterUserMessage(query, conversationHistory);

	const result = await llmClient.generate(
		[
			{ role: "system", content: REWRITER_SYSTEM_PROMPT },
			{ role: "user", content: userMessage },
		],
		{
			model: options.model ?? "gemini-3-flash-preview",
			temperature: 0,
			maxTokens: 200,
		},
	);

	if (isErr(result)) {
		return null;
	}

	const content = result.value.content.trim();

	// Try to parse the JSON response
	let parsed: unknown;
	try {
		parsed = JSON.parse(content);
	} catch {
		// The LLM may have returned markdown-wrapped JSON
		const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
		if (jsonMatch?.[1]) {
			try {
				parsed = JSON.parse(jsonMatch[1].trim());
			} catch {
				return null;
			}
		} else {
			return null;
		}
	}

	// Validate against the Zod schema
	const parseResult = RewriterOutputSchema.safeParse(parsed);
	if (!parseResult.success) {
		return null;
	}

	return parseResult.data;
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Rewrite a query to resolve coreferences using conversation history.
 *
 * If conversation history is empty or rewriting is disabled, returns the
 * original query unchanged. If the LLM call fails, falls back to the
 * original query (no degradation).
 *
 * @param query - The user's raw query
 * @param conversationHistory - Prior conversation turns (may be empty)
 * @param llmClient - LLM client for rewriting
 * @param enabled - Whether rewriting is enabled (default: true)
 * @returns RewriteResult with the rewritten query and metadata
 */
export async function rewriteQuery(
	query: string,
	conversationHistory: readonly ConversationTurn[] | undefined,
	llmClient: ILLMClient,
	optionsOrEnabled: RewriteOptions | boolean = true,
): Promise<RewriteResult> {
	const options =
		typeof optionsOrEnabled === "boolean" ? { enabled: optionsOrEnabled } : optionsOrEnabled;
	const enabled = options.enabled ?? true;

	// Short-circuit: no history or disabled
	if (!(enabled && conversationHistory) || conversationHistory.length === 0) {
		return {
			rewrittenQuery: query,
			wasRewritten: false,
			source: "passthrough",
		};
	}

	// Attempt LLM rewriting
	const llmResult = await rewriteWithLLM(query, conversationHistory, llmClient, options);

	if (llmResult !== null) {
		return {
			rewrittenQuery: llmResult.rewrittenQuery,
			wasRewritten: llmResult.wasRewritten,
			source: "llm",
		};
	}

	// Fallback: return original query unchanged
	return {
		rewrittenQuery: query,
		wasRewritten: false,
		source: "passthrough",
	};
}
