/**
 * Gemini Clients
 *
 * Exports for the Gemini Vision client (routed via OpenRouter).
 */

// Vision Client
export {
	GeminiVisionClient,
	createGeminiVisionClient,
	type VisionAnalysisOptions,
	type VisionAnalysisResult,
} from "./gemini-vision-client.ts";
export {
	TableVisionClient,
	createTableVisionClient,
	type TableVisionClientConfig,
	type TableVisionResult,
} from "./table-vision-client.ts";

// Errors
export {
	type GeminiError,
	type GeminiVisionError,
	type GeminiRateLimitError,
	type GeminiAuthError,
	type GeminiSafetyError,
	geminiVisionError,
	geminiRateLimitError,
	geminiAuthError,
	geminiSafetyError,
} from "./errors.ts";

// Schemas (for testing and validation)
export {
	OpenRouterResponseSchema,
	OpenRouterChoiceSchema,
	OpenRouterUsageSchema,
	OpenRouterErrorResponseSchema,
	ImageUrlPartSchema,
	TextPartSchema,
	ContentPartSchema,
	ImageDescriptionSchema,
	type OpenRouterResponse,
	type OpenRouterChoice,
	type OpenRouterUsage,
	type OpenRouterErrorResponse,
	type ImageUrlPart,
	type TextPart,
	type ContentPart,
	type ImageDescription,
	TableRepairCellSchema,
	TableRepairTableSchema,
	TableRepairResponseSchema,
	type TableRepairCell,
	type TableRepairTable,
	type TableRepairResponse,
} from "./schemas.ts";
