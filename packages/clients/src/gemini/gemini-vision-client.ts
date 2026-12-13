/**
 * Gemini Vision Client (via OpenRouter)
 *
 * Analyzes images using Google's Gemini model routed through OpenRouter's
 * OpenAI-compatible API. Extracts structured descriptions, OCR text, objects,
 * and layout information.
 * Includes rate limiting, Zod validation, and exponential backoff.
 */

import { type Result, err, ok } from "@my-second-brain/shared/result";
import { geminiAuthError, geminiSafetyError, geminiVisionError } from "./errors.ts";
import type { GeminiError } from "./errors.ts";
import {
	type ImageDescription,
	ImageDescriptionSchema,
	OpenRouterResponseSchema,
} from "./schemas.ts";

// =============================================================================
// Configuration
// =============================================================================

const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "google/gemini-3-flash-preview";
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const DEFAULT_TEMPERATURE = 0.2;
const DEFAULT_MAX_TOKENS = 2048;
const imageUrlKey = "image_url" as const;
const maxTokensKey = "max_tokens" as const;
const responseFormatKey = "response_format" as const;
const authorizationHeader = "Authorization";
const contentTypeHeader = "Content-Type";

/**
 * System prompt for image analysis
 */
const IMAGE_ANALYSIS_SYSTEM_PROMPT = `You are an expert image analysis assistant. Analyze the provided image and return a structured JSON response with the following fields:

- "description": A detailed description of the image content (2-5 sentences)
- "extractedText": Any text visible in the image (OCR). If no text is visible, omit this field
- "objects": An array of key objects, concepts, or subjects identified in the image
- "layout": A brief description of the image layout/composition (e.g., "centered diagram with labels", "screenshot of a web page with sidebar navigation"). Omit if not meaningful
- "dominantColors": An array of dominant colors (e.g., ["blue", "white", "gray"]). Omit if not meaningful
- "imageType": One of: "photo", "screenshot", "diagram", "chart", "infographic", "illustration", "handwritten", "other"

Respond ONLY with valid JSON. Do not include markdown fences or any other text.`;

interface GeminiVisionClientConfig {
	readonly apiKey: string;
	readonly model?: string;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
	readonly temperature?: number;
	readonly maxOutputTokens?: number;
}

export interface VisionAnalysisOptions {
	readonly model?: string;
}

// =============================================================================
// Vision Result Type
// =============================================================================

/**
 * Result of a vision analysis
 */
export interface VisionAnalysisResult {
	readonly description: ImageDescription;
	readonly model: string;
	readonly promptTokens: number;
	readonly completionTokens: number;
	readonly totalTokens: number;
}

// =============================================================================
// Client Implementation
// =============================================================================

export class GeminiVisionClient {
	private readonly apiKey: string;
	private readonly model: string;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;
	private readonly temperature: number;
	private readonly maxOutputTokens: number;

	constructor(config: GeminiVisionClientConfig) {
		this.apiKey = config.apiKey;
		this.model = config.model ?? DEFAULT_MODEL;
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
		this.temperature = config.temperature ?? DEFAULT_TEMPERATURE;
		this.maxOutputTokens = config.maxOutputTokens ?? DEFAULT_MAX_TOKENS;
	}

	// ---------------------------------------------------------------------------
	// Public API
	// ---------------------------------------------------------------------------

	/**
	 * Analyze an image from base64-encoded data.
	 *
	 * @param imageBase64 - Base64-encoded image data (without data URI prefix)
	 * @param mimeType - MIME type of the image (e.g., "image/jpeg", "image/png")
	 * @returns Structured image description or error
	 */
	async analyzeImage(
		imageBase64: string,
		mimeType: string,
		options: VisionAnalysisOptions = {},
	): Promise<Result<VisionAnalysisResult, GeminiError>> {
		const dataUri = `data:${mimeType};base64,${imageBase64}`;
		const model = options.model ?? this.model;

		const requestBody = {
			model,
			messages: [
				{
					role: "system",
					content: IMAGE_ANALYSIS_SYSTEM_PROMPT,
				},
				{
					role: "user",
					content: [
						{
							type: "image_url",
							[imageUrlKey]: { url: dataUri },
						},
						{
							type: "text",
							text: "Analyze this image and provide a structured description.",
						},
					],
				},
			],
			temperature: this.temperature,
			[maxTokensKey]: this.maxOutputTokens,
			[responseFormatKey]: { type: "json_object" },
		};

		return this.sendRequest(requestBody, model);
	}

	/**
	 * Analyze an image from a URL.
	 * Downloads the image first, then sends to OpenRouter.
	 *
	 * @param imageUrl - URL of the image to analyze
	 * @returns Structured image description or error
	 */
	async analyzeImageFromUrl(
		imageUrl: string,
		options: VisionAnalysisOptions = {},
	): Promise<Result<VisionAnalysisResult, GeminiError>> {
		const downloadResult = await this.downloadImage(imageUrl);
		if (!downloadResult.ok) {
			return downloadResult;
		}

		const { base64, mimeType } = downloadResult.value;
		return this.analyzeImage(base64, mimeType, options);
	}

	/**
	 * Get the model being used
	 */
	getModel(): string {
		return this.model;
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private async downloadImage(
		url: string,
	): Promise<Result<{ base64: string; mimeType: string }, GeminiError>> {
		try {
			const response = await fetch(url);

			if (!response.ok) {
				return err(
					geminiVisionError(
						`Failed to download image from URL (${response.status}): ${response.statusText}`,
						this.model,
					),
				);
			}

			const contentType = response.headers.get("content-type");
			if (contentType === null || !contentType.startsWith("image/")) {
				return err(
					geminiVisionError(
						`URL did not return an image. Content-Type: ${contentType ?? "unknown"}`,
						this.model,
					),
				);
			}

			const arrayBuffer = await response.arrayBuffer();
			const base64 = Buffer.from(arrayBuffer).toString("base64");
			const mimeType = contentType.split(";")[0] ?? "image/jpeg";

			return ok({ base64, mimeType });
		} catch (error) {
			return err(
				geminiVisionError(
					`Failed to download image: ${error instanceof Error ? error.message : "Unknown error"}`,
					this.model,
					error,
				),
			);
		}
	}

	private async sendRequest(
		body: Record<string, unknown>,
		model: string,
	): Promise<Result<VisionAnalysisResult, GeminiError>> {
		let lastError: GeminiError | undefined;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				const response = await fetch(OPENROUTER_API_URL, {
					method: "POST",
					headers: {
						[contentTypeHeader]: "application/json",
						[authorizationHeader]: `Bearer ${this.apiKey}`,
					},
					body: JSON.stringify(body),
				});

				// Handle rate limiting
				if (response.status === 429) {
					const retryAfter = response.headers.get("Retry-After");
					const retryAfterMs = retryAfter
						? Number.parseInt(retryAfter, 10) * 1000
						: this.baseDelayMs * 2 ** attempt;

					if (attempt < this.maxRetries - 1) {
						await this.delay(retryAfterMs);
						continue;
					}

					return err(
						geminiVisionError(
							`OpenRouter API rate limit exceeded, retry after ${retryAfterMs}ms`,
							model,
						),
					);
				}

				// Handle authentication errors
				if (response.status === 401 || response.status === 403) {
					return err(geminiAuthError());
				}

				// Handle other HTTP errors
				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err(
						geminiVisionError(`OpenRouter API error (${response.status}): ${errorText}`, model),
					);
				}

				// Parse JSON response
				const data = await response.json();

				// Validate response structure
				const parseResult = OpenRouterResponseSchema.safeParse(data);
				if (!parseResult.success) {
					return err(
						geminiVisionError(
							`Invalid OpenRouter API response structure: ${parseResult.error.message}`,
							model,
							parseResult.error,
						),
					);
				}

				const openRouterResponse = parseResult.data;

				// Extract content from first choice
				const choice = openRouterResponse.choices[0];
				if (choice === undefined) {
					return err(geminiVisionError("No content returned from OpenRouter API", model));
				}

				// Check if response was blocked by content filter
				if (choice.finish_reason === "content_filter") {
					return err(geminiSafetyError());
				}

				const textContent = choice.message.content;
				if (textContent === null || textContent === "") {
					return err(geminiVisionError("No text content in OpenRouter response", model));
				}

				// Parse the JSON response from the model
				let descriptionJson: unknown;
				try {
					descriptionJson = JSON.parse(textContent);
				} catch {
					return err(
						geminiVisionError(
							`Failed to parse Gemini vision response as JSON: ${textContent.slice(0, 200)}`,
							model,
						),
					);
				}

				// Validate against our description schema
				const descriptionResult = ImageDescriptionSchema.safeParse(descriptionJson);
				if (!descriptionResult.success) {
					return err(
						geminiVisionError(
							`Invalid image description structure: ${descriptionResult.error.message}`,
							model,
							descriptionResult.error,
						),
					);
				}

				const usage = openRouterResponse.usage;

				return ok({
					description: descriptionResult.data,
					model,
					promptTokens: usage?.prompt_tokens ?? 0,
					completionTokens: usage?.completion_tokens ?? 0,
					totalTokens: usage?.total_tokens ?? 0,
				});
			} catch (error) {
				lastError = geminiVisionError(
					`Network error: ${error instanceof Error ? error.message : "Unknown error"}`,
					model,
					error,
				);

				// Retry on network errors with exponential backoff
				if (attempt < this.maxRetries - 1) {
					await this.delay(this.baseDelayMs * 2 ** attempt);
				}
			}
		}

		return err(lastError ?? geminiVisionError("Max retries exceeded", model));
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a Gemini Vision client instance using OpenRouter.
 *
 * @param apiKey - OpenRouter API key
 * @param options - Optional configuration
 * @returns GeminiVisionClient instance
 */
export function createGeminiVisionClient(
	apiKey: string,
	options?: {
		model?: string;
	},
): GeminiVisionClient {
	return new GeminiVisionClient({
		apiKey,
		...(options?.model !== undefined && { model: options.model }),
	});
}
