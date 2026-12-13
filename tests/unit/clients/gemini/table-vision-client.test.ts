import { describe, expect, mock, test } from "bun:test";
import { TableVisionClient } from "@my-second-brain/clients";

const finishReasonKey = "finish_reason" as const;
const promptTokensKey = "prompt_tokens" as const;
const completionTokensKey = "completion_tokens" as const;
const totalTokensKey = "total_tokens" as const;
const jsonSchemaKey = "json_schema" as const;
const requireParametersKey = "require_parameters" as const;

function response(content: unknown, finishReason = "stop"): Response {
	return Response.json({
		model: "google/gemini-test",
		choices: [
			{
				message: { role: "assistant", content: JSON.stringify(content) },
				[finishReasonKey]: finishReason,
			},
		],
		usage: {
			[promptTokensKey]: 10,
			[completionTokensKey]: 20,
			[totalTokensKey]: 30,
		},
	});
}

describe("TableVisionClient", () => {
	test("requests strict schema and exposes the completion reason", async () => {
		let requestBody: Record<string, unknown> | undefined;
		const fetchImpl = mock(async (_url: string | URL | Request, init?: RequestInit) => {
			requestBody = JSON.parse(String(init?.body));
			return response({
				tables: [
					{
						title: "Revenue",
						bbox: { left: 0.1, top: 0.2, width: 0.8, height: 0.4 },
						rowCount: 1,
						columnCount: 1,
						cells: [
							{
								text: "$10m",
								rowStart: 0,
								rowEnd: 1,
								columnStart: 0,
								columnEnd: 1,
								columnHeader: false,
								rowHeader: false,
							},
						],
						confidence: 0.95,
					},
				],
				abstentionReason: "",
			});
		}) as unknown as typeof fetch;
		const client = new TableVisionClient({ apiKey: "secret", fetchImpl });
		const result = await client.analyzePage({
			imageBase64: "AA==",
			mimeType: "image/png",
			pageText: "Revenue $10m",
			model: "google/gemini-test",
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.finishReason).toBe("stop");
		expect(result.value.response.tables[0]?.cells[0]?.text).toBe("$10m");
		expect(requestBody?.["response_format"]).toMatchObject({
			type: "json_schema",
			[jsonSchemaKey]: { strict: true },
		});
		expect(requestBody?.["provider"]).toEqual({ [requireParametersKey]: true });
	});

	test("reports the finish reason when structured output is truncated", async () => {
		const client = new TableVisionClient({
			apiKey: "secret",
			maxRetries: 1,
			fetchImpl: mock(async () => response({ tables: [] }, "length")) as unknown as typeof fetch,
		});
		const result = await client.analyzePage({
			imageBase64: "AA==",
			mimeType: "image/png",
			pageText: "",
			model: "google/gemini-test",
		});
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.message).toContain("finish reason: length");
	});
});
