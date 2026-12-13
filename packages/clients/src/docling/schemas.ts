import { z } from "zod";

export const DoclingTaskSchema = z.object({
	task_id: z.string(),
	task_status: z.enum(["pending", "started", "success", "failure"]),
	position: z.number().nullable().optional(),
	error: z.string().nullable().optional(),
	failure: z.string().nullable().optional(),
});

export const DoclingProvenanceSchema = z.object({
	page_no: z.number().int().positive(),
	bbox: z
		.object({
			l: z.number(),
			t: z.number(),
			r: z.number(),
			b: z.number(),
			coord_origin: z.enum(["BOTTOMLEFT", "TOPLEFT"]).optional(),
		})
		.optional(),
});

export const DoclingImageSchema = z.object({
	mimetype: z.string(),
	uri: z.string(),
	size: z.object({ width: z.number(), height: z.number() }).optional(),
});

const DoclingRefSchema = z.object({ $ref: z.string() });

export const DoclingTableCellSchema = z
	.object({
		text: z.string().default(""),
		row_span: z.number().int().positive().default(1),
		col_span: z.number().int().positive().default(1),
		start_row_offset_idx: z.number().int().nonnegative(),
		end_row_offset_idx: z.number().int().positive(),
		start_col_offset_idx: z.number().int().nonnegative(),
		end_col_offset_idx: z.number().int().positive(),
		column_header: z.boolean().default(false),
		row_header: z.boolean().default(false),
		row_section: z.boolean().default(false),
	})
	.passthrough();

export const DoclingItemSchema = z
	.object({
		self_ref: z.string(),
		label: z.string(),
		text: z.string().optional(),
		prov: z.array(DoclingProvenanceSchema).optional(),
		captions: z.array(DoclingRefSchema).optional(),
		image: DoclingImageSchema.nullish(),
		data: z
			.object({
				num_rows: z.number().int().nonnegative().optional(),
				num_cols: z.number().int().nonnegative().optional(),
				table_cells: z.array(DoclingTableCellSchema).optional(),
				grid: z.array(z.array(DoclingTableCellSchema)).optional(),
			})
			.passthrough()
			.optional(),
	})
	.passthrough();

export const DoclingDocumentSchema = z
	.object({
		schema_name: z.literal("DoclingDocument"),
		texts: z.array(DoclingItemSchema).default([]),
		pictures: z.array(DoclingItemSchema).default([]),
		tables: z.array(DoclingItemSchema).default([]),
		pages: z
			.record(
				z.string(),
				z
					.object({
						size: z.object({ width: z.number(), height: z.number() }).optional(),
						image: DoclingImageSchema.nullish(),
					})
					.passthrough(),
			)
			.default({}),
	})
	.passthrough();

export const DoclingChunkSchema = z.object({
	filename: z.string(),
	chunk_index: z.number().int().nonnegative(),
	text: z.string(),
	raw_text: z.string().nullable().optional(),
	doc_items: z.array(z.string()).default([]),
	page_numbers: z.array(z.number().int().positive()).nullable().optional(),
});

export const DoclingChunkResultSchema = z.object({
	chunks: z.array(DoclingChunkSchema),
	documents: z.array(
		z.object({
			content: z.object({
				filename: z.string(),
				json_content: DoclingDocumentSchema.nullable(),
			}),
			status: z.string().optional(),
			confidence: z.number().nullable().optional(),
		}),
	),
	processing_time: z.number().nonnegative().optional(),
});

export type DoclingTask = z.infer<typeof DoclingTaskSchema>;
export type DoclingDocument = z.infer<typeof DoclingDocumentSchema>;
export type DoclingItem = z.infer<typeof DoclingItemSchema>;
export type DoclingTableCell = z.infer<typeof DoclingTableCellSchema>;
export type DoclingChunkResult = z.infer<typeof DoclingChunkResultSchema>;
