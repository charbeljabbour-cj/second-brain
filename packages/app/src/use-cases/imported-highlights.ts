import { z } from "zod";
import type { Document } from "../ports/repositories.ts";

export const ImportedUserHighlightSchema = z.object({
	id: z.string().trim().min(1),
	text: z.string().trim().min(1),
	rawText: z.string().nullable(),
	note: z.string().nullable(),
	startSec: z.number().finite().nullable(),
	location: z.number().finite().nullable(),
	locationType: z.string().nullable(),
	url: z.string().nullable(),
	highlightedAt: z.string().nullable(),
	tags: z.array(z.string()).readonly(),
	origin: z.literal("user_highlight"),
});

export type ImportedUserHighlight = z.infer<typeof ImportedUserHighlightSchema>;

const IMPORTED_HIGHLIGHTS_START = "<!-- msb:imported-readwise-highlights:start -->";
const IMPORTED_HIGHLIGHTS_END = "<!-- msb:imported-readwise-highlights:end -->";

/** Parse imported Readwise highlights without trusting arbitrary stored JSON. */
export function getImportedUserHighlights(
	document: Pick<Document, "modalityMetadata">,
): readonly ImportedUserHighlight[] {
	const value = document.modalityMetadata?.["readwiseHighlights"];
	if (!Array.isArray(value)) return [];

	const highlights: ImportedUserHighlight[] = [];
	for (const item of value) {
		const parsed = parseImportedUserHighlight(item);
		if (parsed !== null) highlights.push(parsed);
	}
	return highlights;
}

/**
 * Keep user-created Readwise highlights in a stable appendix when a complete
 * source is attached. This gives graph extraction validated source spans while
 * retaining the highlights as separately typed metadata and vector points.
 */
export function appendImportedHighlightsAppendix(
	sourceText: string,
	highlights: readonly ImportedUserHighlight[],
): string {
	const source = stripImportedHighlightsAppendix(sourceText).trim();
	if (highlights.length === 0) return source;

	const entries = highlights.map((highlight, index) => {
		const metadata = [
			highlight.note === null ? null : `Note: ${highlight.note}`,
			highlight.location === null
				? null
				: `${formatLocationLabel(highlight.locationType)}: ${highlight.location}`,
			highlight.highlightedAt === null
				? null
				: `Highlighted: ${formatStoredDate(highlight.highlightedAt)}`,
		].filter((line): line is string => line !== null);

		return [
			`### User highlight ${index + 1}`,
			"",
			...highlight.text.split("\n").map((line) => `> ${line}`),
			...(metadata.length > 0 ? ["", ...metadata] : []),
		].join("\n");
	});

	return [
		source,
		"",
		IMPORTED_HIGHLIGHTS_START,
		"## Imported Readwise highlights",
		"",
		...entries.flatMap((entry, index) => (index === 0 ? [entry] : ["", entry])),
		IMPORTED_HIGHLIGHTS_END,
	]
		.join("\n")
		.trim();
}

/** Remove a previously rendered appendix before replacing it on Readwise resync. */
export function stripImportedHighlightsAppendix(content: string): string {
	const start = content.indexOf(IMPORTED_HIGHLIGHTS_START);
	if (start < 0) return content;

	const end = content.indexOf(IMPORTED_HIGHLIGHTS_END, start);
	if (end < 0) return content.slice(0, start).trimEnd();
	return `${content.slice(0, start)}${content.slice(end + IMPORTED_HIGHLIGHTS_END.length)}`.trim();
}

function parseImportedUserHighlight(value: unknown): ImportedUserHighlight | null {
	const parsed = ImportedUserHighlightSchema.safeParse(value);
	return parsed.success ? parsed.data : null;
}

function formatLocationLabel(locationType: string | null): string {
	switch (locationType) {
		case "page":
			return "Page";
		case "time_offset":
			return "Timestamp";
		default:
			return "Location";
	}
}

function formatStoredDate(value: string): string {
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString().slice(0, 10);
}
