export type GapQueueStatusFilter = "all" | "open" | "deferred" | "resolved" | "dismissed";

export type GapQueueAutomationSafetyFilter =
	| "all"
	| "auto_runnable"
	| "manual_required"
	| "blocked";

export type GapQueueStatus = Exclude<GapQueueStatusFilter, "all">;
export type GapQueueAutomationSafety = Exclude<GapQueueAutomationSafetyFilter, "all">;
export type GapQueueRunStatus =
	| "not_run"
	| "running"
	| "succeeded"
	| "retryable_failed"
	| "terminal_failed"
	| "refused";

export interface GapQueueAutomationState {
	readonly status: string;
	readonly automationSafety: string;
	readonly lastRunStatus: string;
	readonly automationMetadata?: {
		readonly canRunAutomatically?: unknown;
	};
}

export const gapQueueStatusFilters: readonly {
	readonly label: string;
	readonly value: GapQueueStatusFilter;
}[] = [
	{ label: "All", value: "all" },
	{ label: "Open", value: "open" },
	{ label: "Deferred", value: "deferred" },
	{ label: "Resolved", value: "resolved" },
	{ label: "Dismissed", value: "dismissed" },
] as const;

export const gapQueueAutomationSafetyFilters: readonly {
	readonly label: string;
	readonly value: GapQueueAutomationSafetyFilter;
}[] = [
	{ label: "All", value: "all" },
	{ label: "Auto", value: "auto_runnable" },
	{ label: "Manual", value: "manual_required" },
	{ label: "Blocked", value: "blocked" },
] as const;

export function getGapQueueStatusLabel(value: string | null | undefined): string {
	switch (value) {
		case "open":
			return "Open";
		case "deferred":
			return "Deferred";
		case "resolved":
			return "Resolved";
		case "dismissed":
			return "Dismissed";
		default:
			return "Unknown";
	}
}

export function getGapQueueStatusClass(value: string | null | undefined): string {
	switch (value) {
		case "open":
			return "border-sky-500/30 bg-sky-500/10 text-sky-600";
		case "deferred":
			return "border-amber-500/30 bg-amber-500/10 text-amber-600";
		case "resolved":
			return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600";
		case "dismissed":
			return "border-zinc-500/30 bg-zinc-500/10 text-zinc-600";
		default:
			return "border-muted-foreground/30 bg-muted/30 text-muted-foreground";
	}
}

export function getGapQueueAutomationSafetyLabel(value: string | null | undefined): string {
	switch (value) {
		case "auto_runnable":
			return "Auto";
		case "manual_required":
			return "Manual";
		case "blocked":
			return "Blocked";
		default:
			return "Unknown";
	}
}

export function getGapQueueAutomationSafetyClass(value: string | null | undefined): string {
	switch (value) {
		case "auto_runnable":
			return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600";
		case "manual_required":
			return "border-amber-500/30 bg-amber-500/10 text-amber-600";
		case "blocked":
			return "border-red-500/30 bg-red-500/10 text-red-600";
		default:
			return "border-muted-foreground/30 bg-muted/30 text-muted-foreground";
	}
}

export function getGapQueueRunStatusLabel(value: string | null | undefined): string {
	switch (value) {
		case "not_run":
			return "Not run";
		case "running":
			return "Running";
		case "succeeded":
			return "Succeeded";
		case "retryable_failed":
			return "Retryable";
		case "terminal_failed":
			return "Failed";
		case "refused":
			return "Refused";
		default:
			return "Unknown";
	}
}

export function getGapQueueRunStatusClass(value: string | null | undefined): string {
	switch (value) {
		case "not_run":
			return "border-muted-foreground/30 bg-muted/30 text-muted-foreground";
		case "running":
			return "border-sky-500/30 bg-sky-500/10 text-sky-600";
		case "succeeded":
			return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600";
		case "retryable_failed":
			return "border-amber-500/30 bg-amber-500/10 text-amber-600";
		case "terminal_failed":
			return "border-red-500/30 bg-red-500/10 text-red-600";
		case "refused":
			return "border-zinc-500/30 bg-zinc-500/10 text-zinc-600";
		default:
			return "border-muted-foreground/30 bg-muted/30 text-muted-foreground";
	}
}

export function isGapQueueAutoEligible(item: GapQueueAutomationState): boolean {
	return (
		item.status === "open" &&
		item.automationSafety === "auto_runnable" &&
		item.lastRunStatus !== "running" &&
		item.lastRunStatus !== "terminal_failed" &&
		item.automationMetadata?.canRunAutomatically === true
	);
}

export function getGapQueueEligibilityLabel(item: GapQueueAutomationState): string {
	if (isGapQueueAutoEligible(item)) return "Eligible";
	if (item.lastRunStatus === "running") return "Running";
	if (item.lastRunStatus === "terminal_failed") return "Review";
	if (item.status !== "open") return "Closed";
	if (item.automationSafety === "blocked") return "Blocked";
	return "Manual";
}

export function getGapQueueEligibilityClass(item: GapQueueAutomationState): string {
	const label = getGapQueueEligibilityLabel(item);
	switch (label) {
		case "Eligible":
			return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600";
		case "Running":
			return "border-sky-500/30 bg-sky-500/10 text-sky-600";
		case "Review":
		case "Blocked":
			return "border-red-500/30 bg-red-500/10 text-red-600";
		case "Manual":
			return "border-amber-500/30 bg-amber-500/10 text-amber-600";
		default:
			return "border-zinc-500/30 bg-zinc-500/10 text-zinc-600";
	}
}

export function getGapQueueActionLabel(status: string | null | undefined): string {
	if (status === "resolved" || status === "dismissed" || status === "deferred") {
		return "Reopen";
	}
	return "Mark";
}
