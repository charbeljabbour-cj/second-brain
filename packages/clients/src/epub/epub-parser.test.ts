import { describe, expect, test } from "bun:test";
import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js";
import { parseEpub } from "./epub-parser.ts";

describe("parseEpub", () => {
	test("renders EPUB spine entries as chapter-aware Markdown", async () => {
		const result = await parseEpub(await createEpub());

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.title).toBe("Systems Thinking");
		expect(result.value.author).toBe("A. Engineer");
		expect(result.value.chapters).toHaveLength(2);
		expect(result.value.chapters.map((chapter) => chapter.title)).toEqual([
			"Foundations",
			"Feedback Loops",
		]);
		expect(result.value.markdown).toContain("# Systems Thinking");
		expect(result.value.markdown).toContain("## Foundations");
		expect(result.value.markdown).toContain(
			"Structure-aware source material preserves the book hierarchy.",
		);
		expect(result.value.markdown).toContain("## Feedback Loops");
		expect(result.value.wordCount).toBeGreaterThan(10);
	});

	test("rejects an archive without an EPUB container", async () => {
		const writer = new ZipWriter(new BlobWriter("application/epub+zip"));
		await writer.add("chapter.xhtml", new TextReader("<p>Not a valid EPUB.</p>"));
		const result = await parseEpub(await writer.close());

		expect(result).toMatchObject({
			ok: false,
			error: { code: "EPUB_INVALID_CONTAINER" },
		});
	});
});

async function createEpub(): Promise<Blob> {
	const writer = new ZipWriter(new BlobWriter("application/epub+zip"));
	await writer.add(
		"META-INF/container.xml",
		new TextReader(`<?xml version="1.0"?>
			<container>
				<rootfiles>
					<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
				</rootfiles>
			</container>`),
	);
	await writer.add(
		"OEBPS/content.opf",
		new TextReader(`<?xml version="1.0"?>
			<package>
				<metadata>
					<dc:title>Systems Thinking</dc:title>
					<dc:creator>A. Engineer</dc:creator>
					<dc:language>en</dc:language>
				</metadata>
				<manifest>
					<item id="chapter-1" href="chapter-1.xhtml" media-type="application/xhtml+xml" />
					<item id="chapter-2" href="chapter-2.xhtml" media-type="application/xhtml+xml" />
				</manifest>
				<spine>
					<itemref idref="chapter-1" />
					<itemref idref="chapter-2" />
				</spine>
			</package>`),
	);
	await writer.add(
		"OEBPS/chapter-1.xhtml",
		new TextReader(
			"<html><body><h2>Foundations</h2><p>Structure-aware source material preserves the book hierarchy.</p></body></html>",
		),
	);
	await writer.add(
		"OEBPS/chapter-2.xhtml",
		new TextReader(
			"<html><body><h2>Feedback Loops</h2><p>Good systems connect evidence, concepts, and decisions over time.</p></body></html>",
		),
	);
	return writer.close();
}
