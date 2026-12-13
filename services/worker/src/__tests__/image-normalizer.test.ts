import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import { normalizeImageForEmbedding } from "../assets/image-normalizer.ts";

describe("normalizeImageForEmbedding", () => {
	test("bounds and square-pads extreme images without cropping", async () => {
		const input = await sharp({
			create: {
				width: 40,
				height: 5_000,
				channels: 3,
				background: { r: 20, g: 40, b: 60 },
			},
		})
			.png()
			.toBuffer();

		const result = await normalizeImageForEmbedding({
			base64: input.toString("base64"),
			pointId: "extreme-chart",
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const metadata = await sharp(Buffer.from(result.value.base64, "base64")).metadata();
		expect(result.value.mimeType).toBe("image/jpeg");
		expect(metadata.width).toBe(2_048);
		expect(metadata.height).toBe(2_048);
	});

	test("returns a typed decode error for corrupt bytes", async () => {
		const result = await normalizeImageForEmbedding({
			base64: Buffer.from([1, 2, 3]).toString("base64"),
			pointId: "corrupt-figure",
		});

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("IMAGE_DECODE_ERROR");
	});
});
