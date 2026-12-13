import { type Result, err, ok } from "@my-second-brain/shared/result";
import type { GeminiError } from "./errors.ts";
import { geminiAuthError, geminiSafetyError, geminiVisionError } from "./errors.ts";
import {
	type OpenRouterResponse,
	OpenRouterResponseSchema,
	type TableRepairResponse,
	TableRepairResponseSchema,
} from "./schemas.ts";

const defaultBaseUrl = "https://openrouter.ai/api/v1/chat/completions";
const defaultRetries = 3;
const defaultDelayMs = 1_000;
const maxPageEvidenceChars = 30_000;
const imageUrlKey = "image_url" as const;
const maxTokensKey = "max_tokens" as const;
const responseFormatKey = "response_format" as const;
const jsonSchemaKey = "json_schema" as const;
const requireParametersKey = "require_parameters" as const;
const authorizationHeader = "Authorization";
const contentTypeHeader = "Content-Type";

const tableRepairJsonSchema = {
	type: "object",
	additionalProperties: false,
	required: ["tables", "abstentionReason"],
	properties: {
		tables: {
			type: "array",
			items: {
				type: "object",
				additionalProperties: false,
				required: ["title", "bbox", "rowCount", "columnCount", "cells", "confidence"],
				properties: {
					title: { type: "string" },
					bbox: {
						type: "object",
						additionalProperties: false,
						required: ["left", "top", "width", "height"],
						properties: {
							left: { type: "number" },
							top: { type: "number" },
							width: { type: "number" },
							height: { type: "number" },
						},
					},
					rowCount: { type: "integer" },
					columnCount: { type: "integer" },
					cells: {
						type: "array",
						items: {
							type: "object",
							additionalProperties: false,
							required: [
								"text",
								"rowStart",
								"rowEnd",
								"columnStart",
								"columnEnd",
								"columnHeader",
								"rowHeader",
							],
							properties: {
								text: { type: "string" },
								rowStart: { type: "integer" },
								rowEnd: { type: "integer" },
								columnStart: { type: "integer" },
								columnEnd: { type: "integer" },
								columnHeader: { type: "boolean" },
								rowHeader: { type: "boolean" },
							},
						},
					},
					confidence: { type: "number" },
				},
			},
		},
		abstentionReason: { type: "string" },
	},
} as const;

const systemPrompt =
	"You recover tables from document page images. Return only tables visibly supported by the page. Never infer missing values. Preserve exact cell text, merged-cell spans, and header roles. Bounding boxes use normalized top-left coordinates from 0 to 1. Use half-open zero-based row and column indexes. If evidence is insufficient, return an empty tables array and explain why in abstentionReason.";

export interface TableVisionResult {
	readonly response: TableRepairResponse;
	readonly model: string;
	readonly finishReason: string;
	readonly promptTokens: number;
	readonly completionTokens: number;
	readonly totalTokens: number;
}

export interface TableVisionClientConfig {
	readonly apiKey: string;
	readonly baseUrl?: string;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
	readonly fetchImpl?: typeof fetch;
}

function buildRequestBody(input: {
	readonly imageBase64: string;
	readonly mimeType: string;
	readonly pageText: string;
	readonly model: string;
}): Record<string, unknown> {
	const evidence = input.pageText.slice(0, maxPageEvidenceChars);
	return {
		model: input.model,
		messages: [
			{ role: "system", content: systemPrompt },
			{
				role: "user",
				content: [
					{
						type: "image_url",
						[imageUrlKey]: { url: `data:${input.mimeType};base64,${input.imageBase64}` },
					},
					{
						type: "text",
						text: `Extract every visible table. Parser/OCR evidence for grounding follows:\n${evidence}`,
					},
				],
			},
		],
		temperature: 0,
		provider: { [requireParametersKey]: true },
		[maxTokensKey]: 8_000,
		[responseFormatKey]: {
			type: "json_schema",
			[jsonSchemaKey]: {
				name: "document_table_repair",
				strict: true,
				schema: tableRepairJsonSchema,
			},
		},
	};
}

function parseContent(
	content: string,
	finishReason: string,
	model: string,
): Result<TableRepairResponse, GeminiError> {
	let decoded: unknown;
	try {
		decoded = JSON.parse(content);
	} catch (error) {
		return err(
			geminiVisionError(
				`Table vision returned invalid JSON (finish reason: ${finishReason})`,
				model,
				error,
			),
		);
	}
	const parsed = TableRepairResponseSchema.safeParse(decoded);
	return parsed.success
		? ok(parsed.data)
		: err(
				geminiVisionError(
					`Table vision schema mismatch (finish reason: ${finishReason}): ${parsed.error.message}`,
					model,
				),
			);
}

function parseEnvelope(
	data: OpenRouterResponse,
	model: string,
): Result<TableVisionResult, GeminiError> {
	const choice = data.choices[0];
	if (choice === undefined) return err(geminiVisionError("Table vision returned no choice", model));
	if (choice.finish_reason === "content_filter") return err(geminiSafetyError());
	const finishReason = choice.finish_reason ?? "unknown";
	if (choice.message.content === null || choice.message.content.length === 0) {
		return err(
			geminiVisionError(`Table vision returned no content (finish reason: ${finishReason})`, model),
		);
	}
	const parsed = parseContent(choice.message.content, finishReason, model);
	if (!parsed.ok) return parsed;
	return ok({
		response: parsed.value,
		model: data.model ?? model,
		finishReason,
		promptTokens: data.usage?.prompt_tokens ?? 0,
		completionTokens: data.usage?.completion_tokens ?? 0,
		totalTokens: data.usage?.total_tokens ?? 0,
	});
}

async function parseResponse(
	response: Response,
	model: string,
): Promise<Result<TableVisionResult, GeminiError>> {
	if (response.status === 401 || response.status === 403) return err(geminiAuthError());
	if (!response.ok) {
		const detail = (await response.text()).slice(0, 500);
		return err(
			geminiVisionError(`OpenRouter table vision failed (${response.status}): ${detail}`, model),
		);
	}
	const responseBody: unknown = await response.json();
	const envelope = OpenRouterResponseSchema.safeParse(responseBody);
	return envelope.success
		? parseEnvelope(envelope.data, model)
		: err(
				geminiVisionError(
					`Invalid table vision envelope: ${envelope.error.message}; body: ${JSON.stringify(responseBody).slice(0, 500)}`,
					model,
				),
			);
}

function httpRetryDelay(
	response: Response,
	attempt: number,
	maxRetries: number,
	baseDelayMs: number,
): number | undefined {
	if ((response.status !== 429 && response.status < 500) || attempt + 1 >= maxRetries) {
		return undefined;
	}
	const retryAfter = Number.parseInt(response.headers.get("Retry-After") ?? "", 10);
	return Number.isFinite(retryAfter) ? retryAfter * 1_000 : baseDelayMs * 2 ** attempt;
}

export class TableVisionClient {
	private readonly baseUrl: string;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;
	private readonly fetchImpl: typeof fetch;

	constructor(private readonly config: TableVisionClientConfig) {
		this.baseUrl = config.baseUrl ?? defaultBaseUrl;
		this.maxRetries = config.maxRetries ?? defaultRetries;
		this.baseDelayMs = config.baseDelayMs ?? defaultDelayMs;
		this.fetchImpl = config.fetchImpl ?? fetch;
	}

	async analyzePage(input: {
		readonly imageBase64: string;
		readonly mimeType: string;
		readonly pageText: string;
		readonly model: string;
	}): Promise<Result<TableVisionResult, GeminiError>> {
		const body = buildRequestBody(input);

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				const response = await this.fetchImpl(this.baseUrl, {
					method: "POST",
					headers: {
						[authorizationHeader]: `Bearer ${this.config.apiKey}`,
						[contentTypeHeader]: "application/json",
					},
					body: JSON.stringify(body),
				});
				const retryDelay = httpRetryDelay(response, attempt, this.maxRetries, this.baseDelayMs);
				if (retryDelay === undefined) {
					return parseResponse(response, input.model);
				}
				await Bun.sleep(retryDelay);
			} catch (error) {
				if (attempt + 1 < this.maxRetries) {
					await Bun.sleep(this.baseDelayMs * 2 ** attempt);
					continue;
				}
				return err(
					geminiVisionError(
						error instanceof Error ? error.message : "Table vision request failed",
						input.model,
						error,
					),
				);
			}
		}

		return err(geminiVisionError("Table vision exhausted its retry budget", input.model));
	}
}

export function createTableVisionClient(config: TableVisionClientConfig): TableVisionClient {
	return new TableVisionClient(config);
}
