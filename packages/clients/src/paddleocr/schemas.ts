import { z } from "zod";

const NullableStringSchema = z.string().nullable().optional();
const NumberArraySchema = z.array(z.number());

export const PaddleOcrParsingBlockSchema = z
	.object({
		block_bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
		block_label: z.string(),
		block_content: z.string().default(""),
		block_id: z.number().int().nonnegative(),
		block_order: z.number().int().nullable().optional(),
	})
	.passthrough();

export const PaddleOcrTableResultSchema = z
	.object({
		cell_box_list: z.array(NumberArraySchema).default([]),
		pred_html: z.string().default(""),
		table_ocr_pred: z
			.object({
				rec_texts: z.array(z.string()).default([]),
				rec_scores: z.array(z.number()).default([]),
				rec_boxes: z.array(NumberArraySchema).default([]),
			})
			.passthrough()
			.optional(),
	})
	.passthrough();

export const PaddleOcrPrunedResultSchema = z
	.object({
		page_index: z.number().int().nonnegative().nullable().optional(),
		page_count: z.number().int().positive().nullable().optional(),
		width: z.number().positive(),
		height: z.number().positive(),
		parsing_res_list: z.array(PaddleOcrParsingBlockSchema).default([]),
		table_res_list: z.array(PaddleOcrTableResultSchema).default([]),
	})
	.passthrough();

export const PaddleOcrMarkdownSchema = z
	.object({
		text: z.string().default(""),
		images: z.record(z.string(), z.string()).nullable().optional(),
		isStart: z.boolean().optional(),
		isEnd: z.boolean().optional(),
	})
	.passthrough();

export const PaddleOcrPageResultSchema = z
	.object({
		prunedResult: PaddleOcrPrunedResultSchema,
		markdown: PaddleOcrMarkdownSchema,
		outputImages: z.record(z.string(), z.string()).nullable().optional(),
		inputImage: NullableStringSchema,
	})
	.passthrough();

export const PaddleOcrResponseSchema = z
	.object({
		logId: z.string(),
		errorCode: z.number().int(),
		errorMsg: z.string(),
		result: z.object({
			layoutParsingResults: z.array(PaddleOcrPageResultSchema),
			dataInfo: z.unknown().optional(),
		}),
	})
	.passthrough();

export type PaddleOcrParsingBlock = z.infer<typeof PaddleOcrParsingBlockSchema>;
export type PaddleOcrPageResult = z.infer<typeof PaddleOcrPageResultSchema>;
export type PaddleOcrResponse = z.infer<typeof PaddleOcrResponseSchema>;
