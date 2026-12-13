export type AtlasFreshnessFilter = "all" | "fresh" | "stale" | "refreshing" | "failed";
export type AtlasQualityFilter = "all" | "high_value" | "standard" | "has_warnings";
export type AtlasExportFormat = "markdown" | "html";
export type TopicCanonicalStatus = "candidate" | "canonical" | "frozen" | "merged";

export const atlasFreshnessFilters: readonly {
	readonly label: string;
	readonly value: AtlasFreshnessFilter;
}[] = [
	{ label: "All", value: "all" },
	{ label: "Fresh", value: "fresh" },
	{ label: "Stale", value: "stale" },
	{ label: "Refreshing", value: "refreshing" },
	{ label: "Failed", value: "failed" },
];

export const atlasQualityFilters: readonly {
	readonly label: string;
	readonly value: AtlasQualityFilter;
}[] = [
	{ label: "All", value: "all" },
	{ label: "High-Value", value: "high_value" },
	{ label: "Standard", value: "standard" },
	{ label: "Warnings", value: "has_warnings" },
];

export const atlasExportFormats: readonly {
	readonly label: string;
	readonly value: AtlasExportFormat;
}[] = [
	{ label: "Markdown", value: "markdown" },
	{ label: "HTML", value: "html" },
];

export interface AtlasTopicListItemLike {
	readonly topic: {
		readonly title: string;
		readonly isHighValue: boolean;
		readonly freshnessStatus: string;
		readonly highValueScore: number;
	};
	readonly page: {
		readonly summary: string;
		readonly sourceQualityStatus: {
			readonly warnings: readonly string[];
		};
	};
}

export interface AtlasTopicFilters {
	readonly query: string;
	readonly freshness: AtlasFreshnessFilter;
	readonly quality: AtlasQualityFilter;
}

export function filterKnowledgeAtlasTopics<T extends AtlasTopicListItemLike>(
	items: readonly T[],
	filters: AtlasTopicFilters,
): readonly T[] {
	const query = filters.query.trim().toLowerCase();
	return items
		.filter((item) => matchesAtlasQuery(item, query))
		.filter(
			(item) => filters.freshness === "all" || item.topic.freshnessStatus === filters.freshness,
		)
		.filter((item) => matchesAtlasQuality(item, filters.quality))
		.sort((a, b) => b.topic.highValueScore - a.topic.highValueScore);
}

export function getAtlasTopicQualityLabel(topic: {
	readonly isHighValue: boolean;
	readonly highValueScore: number;
}): string {
	const label = topic.isHighValue ? "High-Value" : "Standard";
	return `${label} / ${Math.round(topic.highValueScore * 100)}%`;
}

export function getAtlasExportFormatLabel(format: AtlasExportFormat): string {
	return atlasExportFormats.find((item) => item.value === format)?.label ?? "Export";
}

export function getAtlasExportSuccessMessage(filename: string): string {
	return `Exported ${filename}`;
}

export function getTopicCanonicalStatusLabel(status: TopicCanonicalStatus): string {
	switch (status) {
		case "candidate":
			return "Candidate";
		case "canonical":
			return "Canonical";
		case "frozen":
			return "Frozen";
		case "merged":
			return "Merged";
	}
}

export function getTopicCanonicalStatusClass(status: TopicCanonicalStatus): string {
	switch (status) {
		case "frozen":
			return "border-cyan-500/40 bg-cyan-500/10 text-cyan-300";
		case "canonical":
			return "border-emerald-500/40 bg-emerald-500/10 text-emerald-300";
		case "merged":
			return "border-amber-500/40 bg-amber-500/10 text-amber-300";
		case "candidate":
			return "border-border/40 bg-muted/20 text-muted-foreground";
	}
}

function matchesAtlasQuery(item: AtlasTopicListItemLike, query: string): boolean {
	if (query.length === 0) return true;
	return (
		item.topic.title.toLowerCase().includes(query) ||
		item.page.summary.toLowerCase().includes(query)
	);
}

function matchesAtlasQuality(item: AtlasTopicListItemLike, quality: AtlasQualityFilter): boolean {
	switch (quality) {
		case "all":
			return true;
		case "high_value":
			return item.topic.isHighValue;
		case "standard":
			return !item.topic.isHighValue;
		case "has_warnings":
			return item.page.sourceQualityStatus.warnings.length > 0;
	}
}
