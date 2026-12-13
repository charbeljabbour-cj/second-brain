/**
 * AI Arbitration Module
 *
 * Uses LLM to make decisions on ambiguous concept matching cases.
 */

import type { ILLMClient, LLMMessage } from "@my-second-brain/app/ports/llm";
import { type Result, err, ok } from "@my-second-brain/shared";
import {
	type AIArbitrationDecision,
	type AIArbitrationInput,
	type CandidateMatch,
	type ConceptResolverError,
	conceptResolverError,
} from "./types.ts";

// =============================================================================
// AI Arbitration
// =============================================================================

/**
 * Use LLM to arbitrate on ambiguous concept matching decisions
 */
export async function performAIArbitration(
	input: AIArbitrationInput,
	llmClient: ILLMClient,
	options: { readonly model?: string } = {},
): Promise<Result<AIArbitrationDecision, ConceptResolverError>> {
	const { concept, candidates, context } = input;

	// Build the prompt
	const systemPrompt = buildSystemPrompt();
	const userPrompt = buildUserPrompt(concept, candidates, context);

	const messages: LLMMessage[] = [
		{ role: "system", content: systemPrompt },
		{ role: "user", content: userPrompt },
	];

	// Call LLM with JSON schema
	const llmResult = await llmClient.generateJSON<ArbitrationResponse>(messages, {
		...(options.model !== undefined && { model: options.model }),
		schema: {
			type: "object",
			properties: {
				action: {
					type: "string",
					enum: ["merge", "create", "review"],
					description: "The recommended action to take",
				},
				confidence: {
					type: "number",
					description: "Confidence score between 0 and 1",
				},
				rationale: {
					type: "string",
					description: "Explanation for the decision",
				},
				mergeTargetId: {
					type: "string",
					description: "If action is merge, the ID of the concept to merge into",
				},
			},
			required: ["action", "confidence", "rationale"],
		},
		temperature: 0.3, // Lower temperature for more consistent decisions
		maxTokens: 500,
	});

	if (!llmResult.ok) {
		return err(
			conceptResolverError(
				"AI_ARBITRATION_FAILED",
				`LLM arbitration failed: ${llmResult.error.message}`,
				llmResult.error,
			),
		);
	}

	const response = llmResult.value;

	// Validate response
	if (!isValidAction(response.data.action)) {
		return err(
			conceptResolverError(
				"AI_ARBITRATION_FAILED",
				`Invalid action from LLM: ${response.data.action}`,
			),
		);
	}

	// Ensure confidence is in valid range
	const confidence = Math.max(0, Math.min(1, response.data.confidence));

	const decision: AIArbitrationDecision = {
		action: response.data.action,
		confidence,
		rationale: response.data.rationale,
		model: response.model,
		usage: {
			promptTokens: response.usage.promptTokens,
			completionTokens: response.usage.completionTokens,
			totalTokens: response.usage.totalTokens,
		},
		...(response.data.mergeTargetId !== undefined && {
			mergeTargetId: response.data.mergeTargetId,
		}),
	};

	return ok(decision);
}

// =============================================================================
// Prompt Building
// =============================================================================

interface ArbitrationResponse {
	action: "merge" | "create" | "review";
	confidence: number;
	rationale: string;
	mergeTargetId?: string;
}

function isValidAction(action: string): action is "merge" | "create" | "review" {
	return action === "merge" || action === "create" || action === "review";
}

function buildSystemPrompt(): string {
	return `You are a knowledge graph expert helping to maintain concept canonicalization across a multimodal knowledge base.

Your task is to determine whether a new concept should:
1. MERGE into an existing concept (they represent the same thing)
2. CREATE as a new distinct concept (they are different)
3. REVIEW by a human (the decision is too ambiguous)

Decision Guidelines:
- MERGE when concepts clearly refer to the same entity, idea, or topic
- MERGE when one is an alias, abbreviation, or variant spelling of the other
- MERGE when the same concept appears across different modalities (e.g., a concept mentioned in a podcast transcript that also appears in an article). Cross-modal concept identity is strong evidence for merging.
- CREATE when concepts are related but distinctly different
- CREATE when concepts have different scopes or meanings
- REVIEW when similarity is high but context suggests possible differences
- REVIEW when domain expertise would be needed to decide

Multimodal Considerations:
- A concept mentioned in an audio transcript is the SAME concept as one in a text article if they refer to the same entity/idea
- Concepts from image descriptions may use different terminology than text but can still be the same concept
- Speaker attribution (who said it) does not affect concept identity
- The source modality does not change what a concept IS, only how it was discovered

Confidence Guidelines:
- 0.9-1.0: Extremely confident, clear-cut decision
- 0.7-0.9: Confident, strong signals for the decision
- 0.5-0.7: Moderate confidence, some uncertainty
- 0.3-0.5: Low confidence, significant uncertainty
- 0.0-0.3: Very uncertain, requires human review

Always provide a clear rationale explaining your reasoning.`;
}

function buildUserPrompt(
	concept: AIArbitrationInput["concept"],
	candidates: readonly CandidateMatch[],
	context?: string,
): string {
	const lines: string[] = [];

	// New concept details
	lines.push("## New Concept");
	lines.push(`Name: ${concept.name}`);
	if (concept.description !== undefined) {
		lines.push(`Description: ${concept.description}`);
	}
	if (concept.aliases !== undefined && concept.aliases.length > 0) {
		lines.push(`Aliases: ${concept.aliases.join(", ")}`);
	}
	lines.push(`Source: ${concept.source}`);
	if (concept.sourceModality !== undefined) {
		lines.push(`Source Modality: ${concept.sourceModality}`);
	}
	if (concept.speakerAttribution !== undefined) {
		lines.push(`Speaker Attribution: ${concept.speakerAttribution}`);
	}
	lines.push("");

	// Candidate matches
	lines.push("## Potential Matches");
	if (candidates.length === 0) {
		lines.push("No similar concepts found in the knowledge graph.");
	} else {
		for (let i = 0; i < candidates.length; i++) {
			const candidate = candidates[i];
			if (candidate === undefined) continue;
			lines.push(`### Match ${i + 1}: ${candidate.conceptName}`);
			lines.push(`ID: ${candidate.conceptId}`);
			lines.push(`Similarity Score: ${(candidate.similarityScore * 100).toFixed(1)}%`);
			lines.push(`Match Reasons: ${candidate.matchReasons.join(", ")}`);
			lines.push("");
		}
	}

	// Additional context if provided
	if (context !== undefined) {
		lines.push("## Additional Context");
		lines.push(context);
		lines.push("");
	}

	// Request
	lines.push("## Task");
	lines.push(
		"Analyze the new concept and potential matches. Decide whether to MERGE, CREATE, or request REVIEW.",
	);
	lines.push("If recommending MERGE, specify which candidate to merge into using their ID.");

	return lines.join("\n");
}

// =============================================================================
// Quick Decision Helpers
// =============================================================================

/**
 * Check if we can make a quick decision without AI arbitration
 * Returns null if AI arbitration is needed
 */
export function tryQuickDecision(
	candidates: readonly CandidateMatch[],
	autoMergeThreshold: number,
	definitelyDifferentThreshold: number,
): AIArbitrationDecision | null {
	// No candidates - create new
	if (candidates.length === 0) {
		return {
			action: "create",
			confidence: 1.0,
			rationale: "No similar concepts found in the knowledge graph.",
			model: "threshold",
			usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
		};
	}

	const topCandidate = candidates[0];
	if (topCandidate === undefined) {
		return {
			action: "create",
			confidence: 1.0,
			rationale: "No valid candidates to compare against.",
			model: "threshold",
			usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
		};
	}

	// High similarity - auto merge
	if (topCandidate.similarityScore >= autoMergeThreshold) {
		return {
			action: "merge",
			confidence: topCandidate.similarityScore,
			rationale: `High similarity (${(topCandidate.similarityScore * 100).toFixed(1)}%) to existing concept "${topCandidate.conceptName}".`,
			mergeTargetId: topCandidate.conceptId,
			model: "threshold",
			usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
		};
	}

	// Low similarity - auto create
	if (topCandidate.similarityScore < definitelyDifferentThreshold) {
		return {
			action: "create",
			confidence: 1 - topCandidate.similarityScore,
			rationale: `Low similarity (${(topCandidate.similarityScore * 100).toFixed(1)}%) to closest match. Creating as distinct concept.`,
			model: "threshold",
			usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
		};
	}

	// Ambiguous - needs AI arbitration
	return null;
}
