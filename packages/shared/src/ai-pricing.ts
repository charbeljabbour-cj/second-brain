/**
 * AI Model Pricing Configuration
 *
 * Pricing for various AI models used via OpenRouter, Voyage AI, Cohere, and ZeroEntropy.
 * Prices are in USD per 1M tokens unless otherwise noted.
 */

// =============================================================================
// Types
// =============================================================================

export interface ModelPricing {
	readonly inputPer1M: number;
	readonly outputPer1M: number;
	readonly provider:
		| "openrouter"
		| "voyage"
		| "cohere"
		| "zeroentropy"
		| "deepgram"
		| "gemini"
		| "twelvelabs"
		| "reducto";
}

export interface AiUsageCost {
	readonly inputCostUsd: number;
	readonly outputCostUsd: number;
	readonly totalCostUsd: number;
}

// =============================================================================
// Pricing Tables (as of December 2024)
// =============================================================================

/**
 * OpenRouter model pricing
 * Source: https://openrouter.ai/docs#models
 */
const OPENROUTER_PRICING: Record<string, ModelPricing> = {
	// GPT-4.1 series
	"openai/gpt-4.1-mini": { inputPer1M: 0.15, outputPer1M: 0.6, provider: "openrouter" },
	"openai/gpt-4.1": { inputPer1M: 2.5, outputPer1M: 10.0, provider: "openrouter" },
	"openai/gpt-4o": { inputPer1M: 2.5, outputPer1M: 10.0, provider: "openrouter" },
	"openai/gpt-4o-mini": { inputPer1M: 0.15, outputPer1M: 0.6, provider: "openrouter" },

	// Claude series
	"anthropic/claude-3.5-sonnet": { inputPer1M: 3.0, outputPer1M: 15.0, provider: "openrouter" },
	"anthropic/claude-3-opus": { inputPer1M: 15.0, outputPer1M: 75.0, provider: "openrouter" },
	"anthropic/claude-3-haiku": { inputPer1M: 0.25, outputPer1M: 1.25, provider: "openrouter" },

	// Embedding models
	"openai/text-embedding-3-large": { inputPer1M: 0.13, outputPer1M: 0, provider: "openrouter" },
	"openai/text-embedding-3-small": { inputPer1M: 0.02, outputPer1M: 0, provider: "openrouter" },
	"openai/text-embedding-ada-002": { inputPer1M: 0.1, outputPer1M: 0, provider: "openrouter" },
};

/**
 * Voyage AI model pricing
 * Source: https://docs.voyageai.com/pricing/
 */
const VOYAGE_PRICING: Record<string, ModelPricing> = {
	"voyage-4-large": { inputPer1M: 0.18, outputPer1M: 0, provider: "voyage" },
	"voyage-3.5": { inputPer1M: 0.06, outputPer1M: 0, provider: "voyage" },
	"voyage-3": { inputPer1M: 0.06, outputPer1M: 0, provider: "voyage" },
	"voyage-3-lite": { inputPer1M: 0.02, outputPer1M: 0, provider: "voyage" },
};

/**
 * Cohere model pricing
 * Source: https://cohere.com/pricing
 */
const COHERE_PRICING: Record<string, ModelPricing> = {
	// Rerank models (priced per 1000 searches, not tokens)
	// These are approximations based on typical query sizes
	"rerank-english-v3.0": { inputPer1M: 2.0, outputPer1M: 0, provider: "cohere" },
	"rerank-multilingual-v3.0": { inputPer1M: 2.0, outputPer1M: 0, provider: "cohere" },
	"rerank-english-v2.0": { inputPer1M: 1.0, outputPer1M: 0, provider: "cohere" },
	// Embed v4 - priced per image ($0.0001/image, approx. via token equivalents)
	// Using ~1000 tokens/image as rough equivalent: $0.0001 / 1000 * 1M = $0.10/1M
	"embed-v4.0": { inputPer1M: 0.1, outputPer1M: 0, provider: "cohere" },
};

/**
 * ZeroEntropy model pricing
 * Source: https://docs.zeroentropy.dev/models
 */
const ZEROENTROPY_PRICING: Record<string, ModelPricing> = {
	"zerank-2": { inputPer1M: 0.025, outputPer1M: 0, provider: "zeroentropy" },
	"zerank-1": { inputPer1M: 0.025, outputPer1M: 0, provider: "zeroentropy" },
	"zerank-1-small": { inputPer1M: 0.025, outputPer1M: 0, provider: "zeroentropy" },
};

/**
 * Deepgram model pricing
 * Source: https://deepgram.com/pricing
 * Prices are per audio minute, converted to approximate per-1M-token equivalents.
 * Nova-3 pre-recorded: $0.0043/min (English), $0.0052/min (multilingual).
 * Using 150 words/min average and ~0.75 tokens/word => ~112 tokens/min.
 * $0.0043/min / 112 tokens * 1M = ~$38.39/1M tokens (English)
 */
const DEEPGRAM_PRICING: Record<string, ModelPricing> = {
	"nova-3": { inputPer1M: 38.39, outputPer1M: 0, provider: "deepgram" },
	"nova-2": { inputPer1M: 30.36, outputPer1M: 0, provider: "deepgram" },
};

/**
 * Gemini model pricing (via OpenRouter)
 * Source: https://openrouter.ai/google/gemini-3-flash-preview
 */
const GEMINI_PRICING: Record<string, ModelPricing> = {
	"google/gemini-3-flash-preview": { inputPer1M: 0.15, outputPer1M: 0.6, provider: "gemini" },
};

/**
 * TwelveLabs model pricing
 * Source: https://twelvelabs.io/pricing
 * Marengo 3.0 Embed API: $0.0002 per second of video.
 * Using ~25 fps and ~1 embedding per 6s clip => ~167 clips/1000s.
 * Approximated as per-second cost converted to token equivalents:
 * $0.0002/sec => for a 1-min video ($0.012), ~10 clips of 6s each.
 * Token-equivalent: very roughly $0.20/1M "token-equivalent units" for budgeting.
 */
const TWELVELABS_PRICING: Record<string, ModelPricing> = {
	"marengo3.0": { inputPer1M: 0.2, outputPer1M: 0, provider: "twelvelabs" },
	"marengo2.7": { inputPer1M: 0.2, outputPer1M: 0, provider: "twelvelabs" },
};

/**
 * Reducto model pricing
 * Source: https://reducto.ai/pricing
 * Parse API: $0.01 per page for standard parsing.
 * Using ~500 tokens/page estimate: $0.01 / 500 * 1M = $20/1M tokens.
 */
const REDUCTO_PRICING: Record<string, ModelPricing> = {
	"reducto-parse": { inputPer1M: 20.0, outputPer1M: 0, provider: "reducto" },
};

/**
 * Combined pricing lookup
 */
const ALL_PRICING: Record<string, ModelPricing> = {
	...OPENROUTER_PRICING,
	...VOYAGE_PRICING,
	...COHERE_PRICING,
	...ZEROENTROPY_PRICING,
	...DEEPGRAM_PRICING,
	...GEMINI_PRICING,
	...TWELVELABS_PRICING,
	...REDUCTO_PRICING,
};

// =============================================================================
// Cost Calculation
// =============================================================================

/**
 * Calculate cost for AI usage
 *
 * @param modelId - The model identifier (e.g., "openai/gpt-4.1-mini")
 * @param inputTokens - Number of input/prompt tokens
 * @param outputTokens - Number of output/completion tokens
 * @returns Cost breakdown in USD
 */
export function calculateAiCost(
	modelId: string,
	inputTokens: number,
	outputTokens: number,
): AiUsageCost {
	const pricing = ALL_PRICING[modelId];

	if (!pricing) {
		// Unknown model - return zero cost with warning
		console.warn(`Unknown model for pricing: ${modelId}`);
		return {
			inputCostUsd: 0,
			outputCostUsd: 0,
			totalCostUsd: 0,
		};
	}

	const inputCostUsd = (inputTokens / 1_000_000) * pricing.inputPer1M;
	const outputCostUsd = (outputTokens / 1_000_000) * pricing.outputPer1M;
	const totalCostUsd = inputCostUsd + outputCostUsd;

	return {
		inputCostUsd: Math.round(inputCostUsd * 1_000_000) / 1_000_000, // Round to 6 decimal places
		outputCostUsd: Math.round(outputCostUsd * 1_000_000) / 1_000_000,
		totalCostUsd: Math.round(totalCostUsd * 1_000_000) / 1_000_000,
	};
}

/**
 * Get pricing info for a model
 *
 * @param modelId - The model identifier
 * @returns Pricing info or undefined if unknown
 */
export function getModelPricing(modelId: string): ModelPricing | undefined {
	return ALL_PRICING[modelId];
}

/**
 * Get provider for a model
 *
 * @param modelId - The model identifier
 * @returns Provider name or "unknown"
 */
export function getModelProvider(modelId: string): string {
	const pricing = ALL_PRICING[modelId];
	return pricing?.provider ?? "unknown";
}

/**
 * List all known models
 */
export function listKnownModels(): readonly string[] {
	return Object.keys(ALL_PRICING);
}
