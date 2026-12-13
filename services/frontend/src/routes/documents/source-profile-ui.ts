export type SourceProfileCompletenessFilter =
	| "all"
	| "complete"
	| "partial"
	| "transcript_only"
	| "metadata_only"
	| "missing_source"
	| "unknown";

export type SourceProfileOriginFilter =
	| "all"
	| "reader"
	| "readwise"
	| "upload"
	| "url"
	| "podcast"
	| "video"
	| "book_highlights"
	| "chatgpt_to_readwise"
	| "future_connector"
	| "unknown";

export type SourceProfileCompleteness = Exclude<SourceProfileCompletenessFilter, "all">;
export type SourceProfileOrigin = Exclude<SourceProfileOriginFilter, "all">;

export const sourceCompletenessFilters: readonly {
	readonly label: string;
	readonly value: SourceProfileCompletenessFilter;
}[] = [
	{ label: "All", value: "all" },
	{ label: "Complete", value: "complete" },
	{ label: "Partial", value: "partial" },
	{ label: "Transcript", value: "transcript_only" },
	{ label: "Metadata", value: "metadata_only" },
	{ label: "Missing", value: "missing_source" },
	{ label: "Unknown", value: "unknown" },
] as const;

export const sourceOriginFilters: readonly {
	readonly label: string;
	readonly value: SourceProfileOriginFilter;
}[] = [
	{ label: "All", value: "all" },
	{ label: "Reader", value: "reader" },
	{ label: "Readwise", value: "readwise" },
	{ label: "Upload", value: "upload" },
	{ label: "URL", value: "url" },
	{ label: "Podcast", value: "podcast" },
	{ label: "Video", value: "video" },
	{ label: "Book", value: "book_highlights" },
	{ label: "ChatGPT", value: "chatgpt_to_readwise" },
	{ label: "Future", value: "future_connector" },
	{ label: "Unknown", value: "unknown" },
] as const;

export function getSourceCompletenessLabel(value: string | null | undefined): string {
	switch (value) {
		case "complete":
			return "Complete";
		case "partial":
			return "Partial";
		case "transcript_only":
			return "Transcript";
		case "metadata_only":
			return "Metadata";
		case "missing_source":
			return "Missing";
		default:
			return "Unknown";
	}
}

export function getSourceCompletenessClass(value: string | null | undefined): string {
	switch (value) {
		case "complete":
			return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600";
		case "partial":
			return "border-amber-500/30 bg-amber-500/10 text-amber-600";
		case "transcript_only":
			return "border-sky-500/30 bg-sky-500/10 text-sky-600";
		case "metadata_only":
			return "border-zinc-500/30 bg-zinc-500/10 text-zinc-600";
		case "missing_source":
			return "border-red-500/30 bg-red-500/10 text-red-600";
		default:
			return "border-muted-foreground/30 bg-muted/30 text-muted-foreground";
	}
}

export function getSourceOriginLabel(value: string | null | undefined): string {
	switch (value) {
		case "reader":
			return "Reader";
		case "readwise":
			return "Readwise";
		case "upload":
			return "Upload";
		case "url":
			return "URL";
		case "podcast":
			return "Podcast";
		case "video":
			return "Video";
		case "book_highlights":
			return "Book highlights";
		case "chatgpt_to_readwise":
			return "ChatGPT to Readwise";
		case "future_connector":
			return "Future connector";
		default:
			return "Unknown";
	}
}

export function getCoverageHealthLabel(value: string | null | undefined): string {
	switch (value) {
		case "strong":
			return "Strong";
		case "mixed":
			return "Mixed";
		case "thin":
			return "Thin";
		default:
			return "Empty";
	}
}
