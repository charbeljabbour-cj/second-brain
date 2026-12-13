import { describe, expect, test } from "bun:test";
import type { ImportedUserHighlight } from "../use-cases/imported-highlights.ts";
import {
	appendImportedHighlightsAppendix,
	stripImportedHighlightsAppendix,
} from "../use-cases/imported-highlights.ts";

const highlight: ImportedUserHighlight = {
	id: "highlight-1",
	text: "A deliberate practice loop compounds learning.",
	rawText: null,
	note: "Use this in the learning topic.",
	startSec: null,
	location: 42,
	locationType: "page",
	url: "https://readwise.io/open/highlight-1",
	highlightedAt: "2026-07-01T12:00:00.000Z",
	tags: ["learning"],
	origin: "user_highlight",
};

describe("imported Readwise highlight appendix", () => {
	test("appends user highlights with stable source metadata", () => {
		const content = appendImportedHighlightsAppendix("# Book\n\nFull source.", [highlight]);

		expect(content).toContain("<!-- msb:imported-readwise-highlights:start -->");
		expect(content).toContain("## Imported Readwise highlights");
		expect(content).toContain("> A deliberate practice loop compounds learning.");
		expect(content).toContain("Note: Use this in the learning topic.");
		expect(content).toContain("Page: 42");
		expect(content).toContain("Highlighted: 2026-07-01");
	});

	test("replaces the previous appendix instead of duplicating it", () => {
		const first = appendImportedHighlightsAppendix("# Book\n\nFull source.", [highlight]);
		const second = appendImportedHighlightsAppendix(first, [
			{ ...highlight, id: "highlight-2", text: "A newly synced highlight." },
		]);

		expect(second.match(/msb:imported-readwise-highlights:start/g)).toHaveLength(1);
		expect(second).not.toContain("A deliberate practice loop compounds learning.");
		expect(second).toContain("A newly synced highlight.");
		expect(stripImportedHighlightsAppendix(second)).toBe("# Book\n\nFull source.");
	});
});
