import { describe, expect, test } from "bun:test";
import {
	getCoverageHealthLabel,
	getSourceCompletenessClass,
	getSourceCompletenessLabel,
	getSourceOriginLabel,
	sourceCompletenessFilters,
	sourceOriginFilters,
} from "../../../services/frontend/src/routes/documents/source-profile-ui.ts";

describe("documents Source Profile UI helpers", () => {
	test("exposes completeness filters for every coverage quality state", () => {
		expect(sourceCompletenessFilters.map((filter) => filter.value)).toEqual([
			"all",
			"complete",
			"partial",
			"transcript_only",
			"metadata_only",
			"missing_source",
			"unknown",
		]);
	});

	test("exposes origin filters for supported Source Profile origins", () => {
		expect(sourceOriginFilters.map((filter) => filter.value)).toContain("reader");
		expect(sourceOriginFilters.map((filter) => filter.value)).toContain("book_highlights");
		expect(sourceOriginFilters.map((filter) => filter.value)).toContain("chatgpt_to_readwise");
	});

	test("labels partial useful sources differently from missing sources", () => {
		expect(getSourceCompletenessLabel("partial")).toBe("Partial");
		expect(getSourceCompletenessLabel("transcript_only")).toBe("Transcript");
		expect(getSourceCompletenessLabel("missing_source")).toBe("Missing");
		expect(getSourceCompletenessClass("missing_source")).toContain("red");
	});

	test("formats source origins and coverage health for dense table display", () => {
		expect(getSourceOriginLabel("book_highlights")).toBe("Book highlights");
		expect(getSourceOriginLabel("chatgpt_to_readwise")).toBe("ChatGPT to Readwise");
		expect(getCoverageHealthLabel("mixed")).toBe("Mixed");
	});
});
