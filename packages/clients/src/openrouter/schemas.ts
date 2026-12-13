/**
 * OpenRouter API Zod Schemas
 *
 * Validation schemas for OpenRouter Chat and Embedding API responses.
 */

import { z } from "zod";

const promptTokensKey = "prompt_tokens" as const;
const completionTokensKey = "completion_tokens" as const;
const totalTokensKey = "total_tokens" as const;
const finishReasonKey = "finish_reason" as const;
const maxTokensKey = "max_tokens" as const;
const topPKey = "top_p" as const;
const frequencyPenaltyKey = "frequency_penalty" as const;
const presencePenaltyKey = "presence_penalty" as const;
const responseFormatKey = "response_format" as const;
const jsonSchemaKey = "json_schema" as const;

// =============================================================================
// Chat Completion Schemas
// =============================================================================

/**
 * Usage statistics from chat completion
 */
export const ChatUsageSchema = z.object({
	[promptTokensKey]: z.number(),
	[completionTokensKey]: z.number(),
	[totalTokensKey]: z.number(),
});

export type ChatUsage = z.infer<typeof ChatUsageSchema>;

/**
 * Choice from chat completion
 */
export const ChatChoiceSchema = z.object({
	index: z.number(),
	message: z.object({
		role: z.enum(["assistant"]),
		content: z.string().nullable(),
	}),
	[finishReasonKey]: z.enum(["stop", "length", "content_filter", "tool_calls", "error"]).nullable(),
});

export type ChatChoice = z.infer<typeof ChatChoiceSchema>;

/**
 * Chat completion response
 */
export const ChatCompletionResponseSchema = z.object({
	id: z.string(),
	object: z.literal("chat.completion"),
	created: z.number(),
	model: z.string(),
	choices: z.array(ChatChoiceSchema),
	usage: ChatUsageSchema.optional(),
});

export type ChatCompletionResponse = z.infer<typeof ChatCompletionResponseSchema>;

/**
 * Chat message for requests
 */
export const ChatMessageSchema = z.object({
	role: z.enum(["system", "user", "assistant"]),
	content: z.string(),
});

export type ChatMessage = z.infer<typeof ChatMessageSchema>;

/**
 * Chat completion request body
 */
export const ChatCompletionRequestSchema = z.object({
	model: z.string(),
	messages: z.array(ChatMessageSchema),
	temperature: z.number().min(0).max(2).optional(),
	[maxTokensKey]: z.number().optional(),
	[topPKey]: z.number().min(0).max(1).optional(),
	[frequencyPenaltyKey]: z.number().min(-2).max(2).optional(),
	[presencePenaltyKey]: z.number().min(-2).max(2).optional(),
	stop: z.array(z.string()).optional(),
	[responseFormatKey]: z
		.union([
			z.object({ type: z.enum(["json_object", "text"]) }),
			z.object({
				type: z.literal("json_schema"),
				[jsonSchemaKey]: z.object({
					name: z.string(),
					strict: z.boolean(),
					schema: z.record(z.string(), z.unknown()),
				}),
			}),
		])
		.optional(),
});

export type ChatCompletionRequest = z.infer<typeof ChatCompletionRequestSchema>;

// =============================================================================
// Embedding Schemas
// =============================================================================

/**
 * Single embedding from response
 */
export const EmbeddingDataSchema = z.object({
	object: z.literal("embedding"),
	embedding: z.array(z.number()),
	index: z.number(),
});

export type EmbeddingData = z.infer<typeof EmbeddingDataSchema>;

/**
 * Embedding usage statistics
 */
export const EmbeddingUsageSchema = z.object({
	[promptTokensKey]: z.number(),
	[totalTokensKey]: z.number(),
});

export type EmbeddingUsage = z.infer<typeof EmbeddingUsageSchema>;

/**
 * Embedding response
 */
export const EmbeddingResponseSchema = z.object({
	object: z.literal("list"),
	data: z.array(EmbeddingDataSchema),
	model: z.string(),
	usage: EmbeddingUsageSchema,
});

export type EmbeddingResponse = z.infer<typeof EmbeddingResponseSchema>;

/**
 * Embedding request body
 */
export const EmbeddingRequestSchema = z.object({
	model: z.string(),
	input: z.union([z.string(), z.array(z.string())]),
	dimensions: z.number().optional(),
});

export type EmbeddingRequest = z.infer<typeof EmbeddingRequestSchema>;

// =============================================================================
// Error Schemas
// =============================================================================

/**
 * OpenRouter error response
 */
export const OpenRouterErrorSchema = z.object({
	error: z.object({
		message: z.string(),
		type: z.string().optional(),
		code: z.string().optional(),
	}),
});

export type OpenRouterError = z.infer<typeof OpenRouterErrorSchema>;

// =============================================================================
// Proposal Generation Schema
// =============================================================================

/**
 * Schema for generated highlight candidate from LLM
 */
export const GeneratedCandidateSchema = z.object({
	text: z.string(),
	rationale: z.string(),
	confidence: z.number().min(0).max(1),
	suggestedTags: z.array(z.string()).default([]),
	suggestedConcepts: z.array(z.string()).default([]),
	isSummary: z.boolean().default(false),
});

/**
 * Schema for proposal generation response
 */
export const ProposalGenerationResponseSchema = z.object({
	candidates: z.array(GeneratedCandidateSchema),
	suggestedTags: z.array(z.string()).default([]),
});

export type ProposalGenerationResponse = z.infer<typeof ProposalGenerationResponseSchema>;

// =============================================================================
// Answer Generation Schema
// =============================================================================

/**
 * Schema for answer citation
 */
export const AnswerCitationSchema = z.object({
	text: z.string(),
	source: z.string(),
	sourceUrl: z.string().nullable().default(null),
});

/**
 * Schema for answer generation response
 */
export const AnswerGenerationResponseSchema = z.object({
	answer: z.string(),
	citations: z.array(AnswerCitationSchema).default([]),
	followUpQuestions: z.array(z.string()).default([]),
	confidence: z.number().min(0).max(1).default(0.5),
});

export type AnswerGenerationResponse = z.infer<typeof AnswerGenerationResponseSchema>;
