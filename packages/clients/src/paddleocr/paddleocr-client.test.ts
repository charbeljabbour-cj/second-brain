import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import { PaddleOcrClient, parsePaddleOcrTable } from "./paddleocr-client.ts";

const onePixelPng =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

async function createPdf(pageCount: number): Promise<Uint8Array> {
	const pdf = await PDFDocument.create();
	for (let index = 0; index < pageCount; index++) pdf.addPage([200, 300]);
	return pdf.save();
}

function successfulResponse() {
	return {
		logId: "paddle-job-1",
		errorCode: 0,
		errorMsg: "Success",
		result: {
			layoutParsingResults: [
				{
					prunedResult: {
						page_index: 0,
						page_count: 1,
						width: 1,
						height: 1,
						parsing_res_list: [
							{
								block_bbox: [0, 0, 1, 1],
								block_label: "doc_title",
								block_content: "Quarterly results",
								block_id: 0,
								block_order: 0,
							},
							{
								block_bbox: [0, 0, 1, 1],
								block_label: "table",
								block_content:
									'<table><thead><tr><th rowspan="2">Metric</th><th>2026</th></tr><tr><th>USD</th></tr></thead><tbody><tr><th>Revenue</th><td>10</td></tr></tbody></table>',
								block_id: 1,
								block_order: 1,
							},
						],
						table_res_list: [],
					},
					markdown: { text: "Quarterly results", images: {} },
					outputImages: {},
					inputImage: onePixelPng,
				},
			],
		},
	};
}

describe("parsePaddleOcrTable", () => {
	test("reconstructs merged cells and headers", () => {
		const table = parsePaddleOcrTable(
			'<table><thead><tr><th rowspan="2">Metric</th><th colspan="2">Year</th></tr><tr><th>2025</th><th>2026</th></tr></thead><tbody><tr><th>Revenue</th><td>9</td><td>10</td></tr></tbody></table>',
		);
		expect(table?.rowCount).toBe(3);
		expect(table?.columnCount).toBe(3);
		expect(table?.cells[0]).toMatchObject({ rowSpan: 2, columnSpan: 1, columnHeader: true });
		expect(table?.cells[1]).toMatchObject({ rowSpan: 1, columnSpan: 2, columnHeader: true });
		expect(table?.cells.at(-3)).toMatchObject({ text: "Revenue", rowHeader: true });
	});

	test("rejects output without a table", () => {
		expect(parsePaddleOcrTable("<div>not a table</div>")).toBeUndefined();
	});
});

describe("PaddleOcrClient", () => {
	test("normalizes page blocks, tables, crops, and provenance", async () => {
		let requestBody: Record<string, unknown> | undefined;
		const client = new PaddleOcrClient({
			baseUrl: "http://paddleocr:8080/",
			fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
				requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
				return new Response(JSON.stringify(successfulResponse()), {
					status: 200,
					headers: { "Content-Type": "application/json" },
				});
			}) as typeof fetch,
		});
		const result = await client.parse(
			{
				kind: "file",
				bytes: await createPdf(1),
				filename: "report.pdf",
				contentType: "application/pdf",
			},
			{ returnImages: ["figure", "table"], returnPageImages: true },
		);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(requestBody).toMatchObject({ fileType: 0, useTableRecognition: true, visualize: true });
		expect(result.value.provider).toBe("paddleocr");
		expect(result.value.pageCount).toBe(1);
		expect(result.value.pages?.[0]?.page).toBe(1);
		const table = result.value.chunks
			.flatMap((chunk) => chunk.blocks)
			.find((block) => block.type === "Table");
		expect(table?.table).toMatchObject({ rowCount: 3, columnCount: 2 });
		expect(table?.image?.kind).toBe("inline");
		expect(table?.providerItemRef).toBe("paddleocr:1:1");
	});

	test("parses PDF pages sequentially and preserves document page numbers", async () => {
		const requestBodies: Record<string, unknown>[] = [];
		let requestNumber = 0;
		const client = new PaddleOcrClient({
			baseUrl: "http://paddleocr:8080",
			fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
				requestBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
				requestNumber++;
				const response = successfulResponse();
				response.logId = `paddle-job-${requestNumber}`;
				return new Response(JSON.stringify(response), {
					status: 200,
					headers: { "Content-Type": "application/json" },
				});
			}) as typeof fetch,
		});
		const result = await client.parse({
			kind: "file",
			bytes: await createPdf(2),
			filename: "two-pages.pdf",
			contentType: "application/pdf",
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(requestBodies).toHaveLength(2);
		expect(requestBodies.every((body) => body["fileType"] === 0)).toBe(true);
		expect(result.value.pageCount).toBe(2);
		expect(result.value.pages?.map((page) => page.page)).toEqual([1, 2]);
		expect(
			result.value.chunks.flatMap((chunk) => chunk.blocks).map((block) => block.bbox?.page),
		).toContain(2);
		expect(result.value.jobId).toBe("paddle-job-1+1-pages");
	});

	test("classifies transient HTTP errors as retryable", async () => {
		const client = new PaddleOcrClient({
			baseUrl: "http://paddleocr:8080",
			fetchImpl: (async () => new Response("busy", { status: 503 })) as typeof fetch,
		});
		const result = await client.parse({ kind: "url", url: "https://example.com/report.pdf" });
		expect(result).toEqual({
			ok: false,
			error: {
				code: "PADDLEOCR_HTTP_ERROR",
				message: "PaddleOCR returned HTTP 503 for page 1/1: busy",
				retryable: true,
			},
		});
	});

	test("rejects Office input until local conversion is available", async () => {
		const client = new PaddleOcrClient({ baseUrl: "http://paddleocr:8080" });
		const result = await client.parse({
			kind: "file",
			bytes: new Uint8Array([1]),
			filename: "report.docx",
			contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		});
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("PADDLEOCR_UNSUPPORTED_FORMAT");
		expect(result.error.retryable).toBe(false);
	});
});
