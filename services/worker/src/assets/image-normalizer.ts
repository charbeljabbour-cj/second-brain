import { type Result, err, ok } from "@my-second-brain/shared";
import sharp from "sharp";

const MAX_EDGE_PX = 2048;
const MAX_INPUT_PIXELS = 100_000_000;

export interface NormalizedImage {
	readonly base64: string;
	readonly mimeType: "image/jpeg";
	readonly inputType: "image";
}

export interface ImageNormalizationError {
	readonly code: "IMAGE_DECODE_ERROR";
	readonly message: string;
}

/**
 * Produce a bounded square JPEG accepted by both Voyage Multimodal and Cohere.
 * Square padding removes extreme aspect ratios without cropping source content.
 */
export async function normalizeImageForEmbedding(input: {
	readonly base64: string;
	readonly pointId: string;
}): Promise<Result<NormalizedImage, ImageNormalizationError>> {
	try {
		const bytes = Buffer.from(input.base64, "base64");
		const metadata = await sharp(bytes, {
			failOn: "error",
			limitInputPixels: MAX_INPUT_PIXELS,
		}).metadata();
		if (metadata.width === undefined || metadata.height === undefined) {
			return err({
				code: "IMAGE_DECODE_ERROR",
				message: `Image dimensions are unavailable for ${input.pointId}`,
			});
		}

		const canvasSize = Math.min(MAX_EDGE_PX, Math.max(metadata.width, metadata.height));
		const normalized = await sharp(bytes, {
			failOn: "error",
			limitInputPixels: MAX_INPUT_PIXELS,
		})
			.autoOrient()
			.resize({
				width: canvasSize,
				height: canvasSize,
				fit: "contain",
				background: { r: 255, g: 255, b: 255, alpha: 1 },
				withoutEnlargement: true,
			})
			.flatten({ background: "#ffffff" })
			.jpeg({ quality: 86, progressive: true })
			.toBuffer();

		return ok({
			base64: normalized.toString("base64"),
			mimeType: "image/jpeg",
			inputType: "image",
		});
	} catch (cause) {
		return err({
			code: "IMAGE_DECODE_ERROR",
			message: `Image decode failed for ${input.pointId}: ${cause instanceof Error ? cause.message : String(cause)}`,
		});
	}
}
