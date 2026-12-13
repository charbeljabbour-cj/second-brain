import { describe, expect, mock, test } from "bun:test";
import { DoclingClient } from "@my-second-brain/clients/docling";

const PNG_1X1 =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z8S8AAAAASUVORK5CYII=";

function jsonResponse(value: unknown, status = 200): Response {
	return new Response(JSON.stringify(value), {
		status,
		headers: { "content-type": "application/json" },
	});
}

describe("DoclingClient", () => {
	test("normalizes hybrid chunks and embedded figures", async () => {
		let submittedForm: FormData | undefined;
		const fetchImpl = mock((url: string | URL | Request, init?: RequestInit) => {
			const target = String(url);
			if (target.endsWith("/v1/chunk/hybrid/file/async")) {
				submittedForm = init?.body instanceof FormData ? init.body : undefined;
				return Promise.resolve(jsonResponse({ task_id: "task-1", task_status: "pending" }));
			}
			if (target.endsWith("/v1/status/poll/task-1")) {
				return Promise.resolve(jsonResponse({ task_id: "task-1", task_status: "success" }));
			}
			return Promise.resolve(
				jsonResponse({
					chunks: [
						{
							filename: "report.pdf",
							chunk_index: 0,
							text: "Quarterly results\nFigure 1",
							raw_text: "Quarterly results\nFigure 1",
							doc_items: ["#/texts/0", "#/pictures/0"],
							page_numbers: [1],
						},
					],
					documents: [
						{
							content: {
								filename: "report.pdf",
								json_content: {
									schema_name: "DoclingDocument",
									texts: [
										{
											self_ref: "#/texts/0",
											label: "text",
											text: "Quarterly results",
											image: null,
											prov: [{ page_no: 1, bbox: { l: 10, t: 40, r: 200, b: 20 } }],
										},
										{
											self_ref: "#/texts/1",
											label: "text",
											text: "This omitted paragraph proves converted document text is retained when hybrid chunks are incomplete.",
											prov: [{ page_no: 1, bbox: { l: 10, t: 80, r: 200, b: 50 } }],
										},
									],
									pictures: [
										{
											self_ref: "#/pictures/0",
											label: "picture",
											text: "Revenue chart",
											prov: [{ page_no: 1, bbox: { l: 10, t: 300, r: 400, b: 100 } }],
											image: {
												mimetype: "image/png",
												uri: `data:image/png;base64,${PNG_1X1}`,
											},
										},
									],
									tables: [
										{
											self_ref: "#/tables/0",
											label: "table",
											prov: [{ page_no: 1, bbox: { l: 10, t: 700, r: 400, b: 500 } }],
											image: {
												mimetype: "image/png",
												uri: `data:image/png;base64,${PNG_1X1}`,
											},
											data: {
												num_rows: 2,
												num_cols: 2,
												table_cells: [
													{
														text: "Revenue",
														row_span: 1,
														col_span: 2,
														start_row_offset_idx: 0,
														end_row_offset_idx: 1,
														start_col_offset_idx: 0,
														end_col_offset_idx: 2,
														column_header: true,
													},
													{
														text: "2026",
														start_row_offset_idx: 1,
														end_row_offset_idx: 2,
														start_col_offset_idx: 0,
														end_col_offset_idx: 1,
													},
													{
														text: "$10m",
														start_row_offset_idx: 1,
														end_row_offset_idx: 2,
														start_col_offset_idx: 1,
														end_col_offset_idx: 2,
													},
												],
											},
										},
									],
									pages: {
										"1": {
											size: { width: 612, height: 792 },
											image: {
												mimetype: "image/png",
												uri: `data:image/png;base64,${PNG_1X1}`,
											},
										},
									},
								},
							},
							status: "success",
						},
					],
					processing_time: 1.25,
				}),
			);
		}) as unknown as typeof fetch;

		const client = new DoclingClient({
			baseUrl: "http://docling:5001",
			apiKey: "secret",
			pollIntervalMs: 0,
			fetchImpl,
		});
		const result = await client.parse(
			{
				kind: "file",
				bytes: new Uint8Array([1, 2, 3]),
				filename: "report.pdf",
				contentType: "application/pdf",
			},
			{
				tableCellMatching: false,
				returnPageImages: true,
				layoutPreset: "layout_egret_large",
				tableStructurePreset: "tableformer_v2",
			},
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value).toMatchObject({
			provider: "docling",
			jobId: "task-1",
			pageCount: 1,
			durationSec: 1.25,
		});
		const figure = result.value.chunks
			.flatMap((chunk) => [...chunk.blocks])
			.find((block) => block.type === "Figure");
		expect(figure?.content).toBe("Revenue chart");
		expect(figure?.image?.kind).toBe("inline");
		expect(figure?.bbox?.page).toBe(1);
		const table = result.value.chunks
			.flatMap((chunk) => [...chunk.blocks])
			.find((block) => block.type === "Table");
		expect(table?.table).toMatchObject({ rowCount: 2, columnCount: 2 });
		expect(table?.table?.cells[0]).toMatchObject({ columnSpan: 2, columnHeader: true });
		expect(table?.table?.html).toContain('colspan="2"');
		expect(result.value.pages?.[0]).toMatchObject({ page: 1, width: 612, height: 792 });
		expect(submittedForm?.get("convert_table_cell_matching")).toBe("false");
		expect(submittedForm?.get("convert_include_page_images")).toBe("true");
		expect(submittedForm?.get("convert_layout_preset")).toBe("layout_egret_large");
		expect(submittedForm?.get("convert_table_structure_preset")).toBe("tableformer_v2");
		expect(
			result.value.chunks.some((chunk) => chunk.content.includes("This omitted paragraph")),
		).toBe(true);
		expect(fetchImpl).toHaveBeenCalledTimes(3);
	});

	test("classifies authentication failures as terminal", async () => {
		const client = new DoclingClient({
			baseUrl: "http://docling:5001",
			fetchImpl: mock(() =>
				Promise.resolve(jsonResponse({ detail: "invalid key" }, 401)),
			) as unknown as typeof fetch,
		});
		const result = await client.parse({
			kind: "file",
			bytes: new Uint8Array([1]),
			filename: "report.pdf",
			contentType: "application/pdf",
		});
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("DOCLING_AUTH_ERROR");
		expect(result.error.retryable).toBe(false);
	});
});
