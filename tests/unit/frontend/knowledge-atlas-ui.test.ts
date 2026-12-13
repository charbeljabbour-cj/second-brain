import { describe, expect, test } from "bun:test";
import {
	atlasExportFormats,
	atlasFreshnessFilters,
	atlasQualityFilters,
	filterKnowledgeAtlasTopics,
	getAtlasExportFormatLabel,
	getAtlasExportSuccessMessage,
	getAtlasTopicQualityLabel,
	getTopicCanonicalStatusClass,
	getTopicCanonicalStatusLabel,
} from "../../../services/frontend/src/routes/knowledge-atlas-ui.ts";

const freshHighValue = {
	topic: {
		title: "Knowledge Atlas",
		isHighValue: true,
		freshnessStatus: "fresh",
		highValueScore: 0.91,
	},
	page: {
		summary: "Dense reading surface for synthesized knowledge.",
		sourceQualityStatus: {
			warnings: [],
		},
	},
};

const staleWarning = {
	topic: {
		title: "Source Pages",
		isHighValue: false,
		freshnessStatus: "stale",
		highValueScore: 0.42,
	},
	page: {
		summary: "Source context with a provenance warning.",
		sourceQualityStatus: {
			warnings: ["Limited source coverage."],
		},
	},
};

const refreshingStandard = {
	topic: {
		title: "Evidence Drawers",
		isHighValue: false,
		freshnessStatus: "refreshing",
		highValueScore: 0.67,
	},
	page: {
		summary: "Inspect source locations and extraction metadata.",
		sourceQualityStatus: {
			warnings: [],
		},
	},
};

describe("Knowledge Atlas UI helpers", () => {
	test("exposes stable freshness and quality filters", () => {
		expect(atlasFreshnessFilters.map((filter) => filter.value)).toEqual([
			"all",
			"fresh",
			"stale",
			"refreshing",
			"failed",
		]);
		expect(atlasQualityFilters.map((filter) => filter.value)).toEqual([
			"all",
			"high_value",
			"standard",
			"has_warnings",
		]);
		expect(atlasExportFormats.map((format) => format.value)).toEqual(["markdown", "html"]);
	});

	test("filters topics by search text, freshness, and quality", () => {
		const items = [freshHighValue, staleWarning, refreshingStandard];

		expect(
			filterKnowledgeAtlasTopics(items, {
				query: "source context",
				freshness: "stale",
				quality: "has_warnings",
			}),
		).toEqual([staleWarning]);
		expect(
			filterKnowledgeAtlasTopics(items, {
				query: "",
				freshness: "all",
				quality: "high_value",
			}),
		).toEqual([freshHighValue]);
	});

	test("sorts atlas topics by High-Value score and formats quality labels", () => {
		const result = filterKnowledgeAtlasTopics([staleWarning, freshHighValue, refreshingStandard], {
			query: "",
			freshness: "all",
			quality: "all",
		});

		expect(result.map((item) => item.topic.title)).toEqual([
			"Knowledge Atlas",
			"Evidence Drawers",
			"Source Pages",
		]);
		expect(getAtlasTopicQualityLabel(freshHighValue.topic)).toBe("High-Value / 91%");
		expect(getAtlasTopicQualityLabel(staleWarning.topic)).toBe("Standard / 42%");
	});

	test("formats export labels and success messages", () => {
		expect(getAtlasExportFormatLabel("markdown")).toBe("Markdown");
		expect(getAtlasExportFormatLabel("html")).toBe("HTML");
		expect(getAtlasExportSuccessMessage("knowledge-atlas-topic-page-v1.md")).toBe(
			"Exported knowledge-atlas-topic-page-v1.md",
		);
	});

	test("formats Topic Registry canonical status labels", () => {
		expect(getTopicCanonicalStatusLabel("frozen")).toBe("Frozen");
		expect(getTopicCanonicalStatusClass("frozen")).toContain("cyan");
		expect(getTopicCanonicalStatusLabel("candidate")).toBe("Candidate");
	});
});
