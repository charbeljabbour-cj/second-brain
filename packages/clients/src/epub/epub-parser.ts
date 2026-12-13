import { type Result, err, ok } from "@my-second-brain/shared";
import { BlobReader, type Entry, type FileEntry, TextWriter, ZipReader } from "@zip.js/zip.js";
import { XMLParser } from "fast-xml-parser";

const MAX_EPUB_ENTRIES = 20_000;
const MAX_EPUB_UNCOMPRESSED_BYTES = 1_000_000_000;

export interface EpubChapter {
	readonly index: number;
	readonly title: string;
	readonly path: string;
	readonly markdown: string;
	readonly characterCount: number;
}

export interface ParsedEpub {
	readonly title: string | null;
	readonly author: string | null;
	readonly language: string | null;
	readonly publisher: string | null;
	readonly chapters: readonly EpubChapter[];
	readonly markdown: string;
	readonly wordCount: number;
}

export interface EpubParseError {
	readonly code:
		| "EPUB_INVALID_ARCHIVE"
		| "EPUB_INVALID_CONTAINER"
		| "EPUB_INVALID_PACKAGE"
		| "EPUB_EMPTY";
	readonly message: string;
	readonly cause?: unknown;
}

/**
 * Parse an owned EPUB into chapter-aware Markdown. The Markdown headers are
 * consumed by the canonical structure-aware token chunker.
 */
export async function parseEpub(blob: Blob): Promise<Result<ParsedEpub, EpubParseError>> {
	const reader = new ZipReader(new BlobReader(blob));
	try {
		const entries = await reader.getEntries();
		const safetyError = validateArchive(entries);
		if (safetyError !== null) return err(safetyError);

		const entriesByPath = new Map(
			entries.filter(isFileEntry).map((entry) => [normalizeArchivePath(entry.filename), entry]),
		);

		const containerEntry = entriesByPath.get("META-INF/container.xml");
		if (containerEntry?.getData === undefined) {
			return err({
				code: "EPUB_INVALID_CONTAINER",
				message: "EPUB is missing META-INF/container.xml",
			});
		}

		const container = parseXml(await containerEntry.getData(new TextWriter()));
		const packagePath = readPackagePath(container);
		if (packagePath === null) {
			return err({
				code: "EPUB_INVALID_CONTAINER",
				message: "EPUB container does not identify a package document",
			});
		}

		const packageEntry = entriesByPath.get(packagePath);
		if (packageEntry?.getData === undefined) {
			return err({
				code: "EPUB_INVALID_PACKAGE",
				message: `EPUB package document was not found: ${packagePath}`,
			});
		}

		const packageDocument = parseXml(await packageEntry.getData(new TextWriter()));
		const packageData = readPackageDocument(packageDocument, packagePath);
		if (packageData === null) {
			return err({
				code: "EPUB_INVALID_PACKAGE",
				message: "EPUB package has no readable spine",
			});
		}

		const chapters: EpubChapter[] = [];
		for (const item of packageData.spine) {
			const entry = entriesByPath.get(item.path);
			if (entry?.getData === undefined) continue;

			const html = await entry.getData(new TextWriter());
			const rendered = renderXhtmlToMarkdown(html);
			if (rendered.markdown.length === 0) continue;
			const title = rendered.title ?? item.title ?? `Chapter ${chapters.length + 1}`;
			const markdown = ensureChapterHeading(rendered.markdown, title);
			chapters.push({
				index: chapters.length,
				title,
				path: item.path,
				markdown,
				characterCount: markdown.length,
			});
		}

		if (chapters.length === 0) {
			return err({
				code: "EPUB_EMPTY",
				message: "EPUB contains no readable spine content",
			});
		}

		const documentTitle = packageData.title ?? "Untitled book";
		const frontMatter = [
			`# ${documentTitle}`,
			packageData.author === null ? null : `Author: ${packageData.author}`,
			packageData.publisher === null ? null : `Publisher: ${packageData.publisher}`,
			packageData.language === null ? null : `Language: ${packageData.language}`,
		].filter((line): line is string => line !== null);
		const markdown = [...frontMatter, "", ...chapters.flatMap((chapter) => [chapter.markdown, ""])]
			.join("\n")
			.trim();

		return ok({
			title: packageData.title,
			author: packageData.author,
			language: packageData.language,
			publisher: packageData.publisher,
			chapters,
			markdown,
			wordCount: markdown.split(/\s+/).filter(Boolean).length,
		});
	} catch (cause) {
		return err({
			code: "EPUB_INVALID_ARCHIVE",
			message: `Failed to parse EPUB archive: ${cause instanceof Error ? cause.message : "unknown error"}`,
			cause,
		});
	} finally {
		await reader.close();
	}
}

function validateArchive(entries: readonly Entry[]): EpubParseError | null {
	if (entries.length > MAX_EPUB_ENTRIES) {
		return {
			code: "EPUB_INVALID_ARCHIVE",
			message: `EPUB contains ${entries.length} entries, exceeding the ${MAX_EPUB_ENTRIES} entry limit`,
		};
	}

	const totalSize = entries.reduce((sum, entry) => sum + Math.max(0, entry.uncompressedSize), 0);
	if (totalSize > MAX_EPUB_UNCOMPRESSED_BYTES) {
		return {
			code: "EPUB_INVALID_ARCHIVE",
			message: "EPUB expands beyond the 1 GB safety limit",
		};
	}
	return null;
}

function parseXml(xml: string): unknown {
	return new XMLParser({
		ignoreAttributes: false,
		attributeNamePrefix: "@_",
		removeNSPrefix: true,
		parseTagValue: false,
		trimValues: true,
	}).parse(xml);
}

function readPackagePath(value: unknown): string | null {
	const rootfiles = readRecord(readRecord(value)?.["container"])?.["rootfiles"];
	const rootfileValue = readRecord(rootfiles)?.["rootfile"];
	const rootfile = Array.isArray(rootfileValue) ? rootfileValue[0] : rootfileValue;
	const path = readString(readRecord(rootfile)?.["@_full-path"]);
	return path === null ? null : normalizeArchivePath(path);
}

function readPackageDocument(
	value: unknown,
	packagePath: string,
): {
	readonly title: string | null;
	readonly author: string | null;
	readonly language: string | null;
	readonly publisher: string | null;
	readonly spine: readonly { readonly path: string; readonly title: string | null }[];
} | null {
	const packageNode = readRecord(readRecord(value)?.["package"]);
	if (packageNode === null) return null;

	const metadata = readRecord(packageNode["metadata"]);
	const manifest = toArray(readRecord(packageNode["manifest"])?.["item"])
		.map(readRecord)
		.filter((item): item is Record<string, unknown> => item !== null);
	const itemsById = new Map(
		manifest.flatMap((item) => {
			const id = readString(item["@_id"]);
			const href = readString(item["@_href"]);
			if (id === null || href === null) return [];
			return [
				[
					id,
					{
						path: resolveArchivePath(packagePath, href),
						title: readString(item["@_title"]),
					},
				] as const,
			];
		}),
	);

	const spine = toArray(readRecord(packageNode["spine"])?.["itemref"]).flatMap((item) => {
		const idref = readString(readRecord(item)?.["@_idref"]);
		const manifestItem = idref === null ? undefined : itemsById.get(idref);
		return manifestItem === undefined ? [] : [manifestItem];
	});
	if (spine.length === 0) return null;

	return {
		title: readMetadataText(metadata?.["title"]),
		author: readMetadataText(metadata?.["creator"]),
		language: readMetadataText(metadata?.["language"]),
		publisher: readMetadataText(metadata?.["publisher"]),
		spine,
	};
}

function renderXhtmlToMarkdown(html: string): {
	readonly title: string | null;
	readonly markdown: string;
} {
	const withoutNoise = html
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/<(script|style|svg|math)\b[\s\S]*?<\/\1>/gi, "");
	const titleMatch = withoutNoise.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i);
	const title = titleMatch === null ? null : cleanInlineHtml(titleMatch[1] ?? "");

	const markdown = decodeEntities(
		withoutNoise
			.replace(/<br\s*\/?>/gi, "\n")
			.replace(/<hr\s*\/?>/gi, "\n\n---\n\n")
			.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_match, level, body) => {
				return `\n\n${"#".repeat(Number(level))} ${cleanInlineHtml(String(body))}\n\n`;
			})
			.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_match, body) => {
				return `\n- ${cleanInlineHtml(String(body))}`;
			})
			.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_match, body) => {
				return `\n\n${cleanInlineHtml(String(body))
					.split("\n")
					.map((line) => `> ${line}`)
					.join("\n")}\n\n`;
			})
			.replace(
				/<\/?(p|div|section|article|main|aside|header|footer|nav|ul|ol|table|tr)\b[^>]*>/gi,
				"\n",
			)
			.replace(/<[^>]+>/g, " "),
	)
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n[ \t]+/g, "\n")
		.replace(/[ \t]{2,}/g, " ")
		.replace(/\n{3,}/g, "\n\n")
		.trim();

	return { title: title !== null && title.length > 0 ? title : null, markdown };
}

function cleanInlineHtml(value: string): string {
	return decodeEntities(value.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " "))
		.replace(/\s+/g, " ")
		.trim();
}

function decodeEntities(value: string): string {
	return value
		.replace(/&#x([0-9a-f]+);/gi, (_match, hex) => safeCodePoint(Number.parseInt(String(hex), 16)))
		.replace(/&#(\d+);/g, (_match, decimal) => safeCodePoint(Number.parseInt(String(decimal), 10)))
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&apos;/gi, "'");
}

function safeCodePoint(value: number): string {
	try {
		return Number.isFinite(value) ? String.fromCodePoint(value) : "";
	} catch {
		return "";
	}
}

function ensureChapterHeading(markdown: string, title: string): string {
	const firstLine = markdown.split("\n", 1)[0]?.trim() ?? "";
	if (/^#{1,6}\s+/.test(firstLine)) return markdown;
	return `## ${title}\n\n${markdown}`;
}

function readMetadataText(value: unknown): string | null {
	const first = Array.isArray(value) ? value[0] : value;
	if (typeof first === "string") return first.trim() || null;
	const record = readRecord(first);
	return readString(record?.["#text"]);
}

function resolveArchivePath(packagePath: string, href: string): string {
	const baseParts = normalizeArchivePath(packagePath).split("/");
	baseParts.pop();
	const decodedHref = decodeURIComponent(href.split("#", 1)[0] ?? href);
	for (const part of decodedHref.split("/")) {
		if (part === "" || part === ".") continue;
		if (part === "..") baseParts.pop();
		else baseParts.push(part);
	}
	return normalizeArchivePath(baseParts.join("/"));
}

function normalizeArchivePath(value: string): string {
	return value.replaceAll("\\", "/").replace(/^\/+/, "");
}

function toArray(value: unknown): readonly unknown[] {
	if (value === undefined || value === null) return [];
	return Array.isArray(value) ? value : [value];
}

function readRecord(value: unknown): Record<string, unknown> | null {
	return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function readString(value: unknown): string | null {
	return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function isFileEntry(entry: Entry): entry is FileEntry {
	return !entry.directory && "getData" in entry && typeof entry.getData === "function";
}
