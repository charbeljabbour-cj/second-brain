/**
 * LLM Client Port
 *
 * Interface for LLM operations (proposal generation, answer synthesis).
 * Infrastructure layer implements this interface using OpenRouter.
 */

import type { Result } from "@my-second-brain/shared";
import type { LLMFailureError, LLMParseError, LLMRateLimitError } from "../errors.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * OpenRouter model identifier.
 *
 * The app historically used short aliases such as `gpt-4.1-mini`; the
 * OpenRouter client still resolves those aliases, but persisted settings use
 * provider-qualified OpenRouter IDs such as `openai/gpt-4.1-mini`.
 */
export type LLMModel = string;

/**
 * Message in a conversation
 */
export interface LLMMessage {
	readonly role: "system" | "user" | "assistant";
	readonly content: string;
}

/**
 * Options for LLM generation
 */
export interface LLMGenerateOptions {
	readonly model?: LLMModel;
	readonly temperature?: number;
	readonly maxTokens?: number;
	readonly topP?: number;
	readonly frequencyPenalty?: number;
	readonly presencePenalty?: number;
	readonly stop?: readonly string[];
}

/**
 * Structured output schema definition
 */
export interface JSONSchema {
	readonly type: "object" | "array" | "string" | "number" | "boolean";
	readonly properties?: Record<string, JSONSchema>;
	readonly items?: JSONSchema;
	readonly required?: readonly string[];
	readonly additionalProperties?: boolean;
	readonly description?: string;
	readonly enum?: readonly string[];
}

/**
 * Options for JSON generation
 */
export interface LLMGenerateJSONOptions extends LLMGenerateOptions {
	readonly schema: JSONSchema;
}

/**
 * Usage statistics from LLM call
 */
export interface LLMUsage {
	readonly promptTokens: number;
	readonly completionTokens: number;
	readonly totalTokens: number;
	readonly cost?: number;
}

/**
 * Response from LLM generation
 */
export interface LLMResponse {
	readonly content: string;
	readonly model: string;
	readonly usage: LLMUsage;
	readonly finishReason: "stop" | "length" | "content_filter" | "tool_calls" | "error";
}

/**
 * Response from JSON generation
 */
export interface LLMJSONResponse<T> {
	readonly data: T;
	readonly model: string;
	readonly usage: LLMUsage;
	readonly finishReason?: LLMResponse["finishReason"];
	readonly generationId?: string;
}

export type LLMError = LLMFailureError | LLMRateLimitError | LLMParseError;

// =============================================================================
// Proposal Generation Types
// =============================================================================

/**
 * Input for generating highlight proposals
 */
export interface ProposalGenerationInput {
	readonly documentId: string;
	readonly title: string;
	readonly author: string | null;
	readonly content: string;
	readonly wordCount: number;
	readonly category: string;
	readonly existingTags: readonly string[];
}

/**
 * Generated highlight candidate from LLM
 */
export interface GeneratedCandidate {
	readonly text: string;
	readonly rationale: string;
	readonly confidence: number;
	readonly suggestedTags: readonly string[];
	readonly suggestedConcepts: readonly string[];
	readonly isSummary: boolean;
}

/**
 * Full proposal generation result
 */
export interface ProposalGenerationResult {
	readonly candidates: readonly GeneratedCandidate[];
	readonly suggestedTags: readonly string[];
	readonly model: string;
	readonly usage: LLMUsage;
}

// =============================================================================
// Answer Generation Types
// =============================================================================

/**
 * Context chunk for answer generation
 */
export interface AnswerContext {
	readonly text: string;
	readonly source: string;
	readonly sourceUrl: string | null;
	readonly relevanceScore: number;
}

/**
 * Input for answer generation
 */
export interface AnswerGenerationInput {
	readonly mode?: "quick" | "research" | "compare" | "explore";
	readonly relatedConcepts?: readonly string[];
	readonly question: string;
	readonly contexts: readonly AnswerContext[];
	readonly conversationHistory?: readonly LLMMessage[];
}

/**
 * Citation in generated answer
 */
export interface AnswerCitation {
	readonly text: string;
	readonly source: string;
	readonly sourceUrl: string | null;
}

/**
 * Generated answer result
 */
export interface AnswerGenerationResult {
	readonly answer: string;
	readonly citations: readonly AnswerCitation[];
	readonly followUpQuestions: readonly string[];
	readonly confidence: number;
	readonly model: string;
	readonly usage: LLMUsage;
}

// =============================================================================
// Port Interface
// =============================================================================

/**
 * LLM Client Port Interface
 *
 * Defines the contract for LLM operations.
 * Infrastructure layer provides the concrete implementation via OpenRouter.
 */
export interface ILLMClient {
	/**
	 * Generate text completion
	 */
	generate(
		messages: readonly LLMMessage[],
		options?: LLMGenerateOptions,
	): Promise<Result<LLMResponse, LLMError>>;

	/**
	 * Generate structured JSON output
	 */
	generateJSON<T>(
		messages: readonly LLMMessage[],
		options: LLMGenerateJSONOptions,
	): Promise<Result<LLMJSONResponse<T>, LLMError>>;

	/**
	 * Generate highlight proposals for a document
	 */
	generateProposals(
		input: ProposalGenerationInput,
		options?: Pick<LLMGenerateOptions, "model">,
	): Promise<Result<ProposalGenerationResult, LLMError>>;

	/**
	 * Generate an answer to a question given context
	 */
	generateAnswer(
		input: AnswerGenerationInput,
		options?: Pick<LLMGenerateOptions, "model">,
	): Promise<Result<AnswerGenerationResult, LLMError>>;
}
