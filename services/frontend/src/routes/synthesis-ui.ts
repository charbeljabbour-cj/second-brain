export type ClaimTrustStateFilter =
	| "all"
	| "draft"
	| "supported"
	| "reviewed"
	| "weak"
	| "conflicted"
	| "deprecated";

export type SynthesisInsightTypeFilter = "all" | "example" | "open_question" | "tension";

export const claimTrustStateFilters: readonly {
	readonly label: string;
	readonly value: ClaimTrustStateFilter;
}[] = [
	{ label: "All", value: "all" },
	{ label: "Supported", value: "supported" },
	{ label: "Weak", value: "weak" },
	{ label: "Draft", value: "draft" },
	{ label: "Conflicted", value: "conflicted" },
	{ label: "Reviewed", value: "reviewed" },
	{ label: "Deprecated", value: "deprecated" },
];

export const synthesisInsightTypeFilters: readonly {
	readonly label: string;
	readonly value: SynthesisInsightTypeFilter;
}[] = [
	{ label: "All", value: "all" },
	{ label: "Examples", value: "example" },
	{ label: "Open Questions", value: "open_question" },
	{ label: "Tensions", value: "tension" },
];

const trustStateLabels: Record<string, string> = {
	draft: "Draft",
	supported: "Supported",
	reviewed: "Reviewed",
	weak: "Weak",
	conflicted: "Conflicted",
	deprecated: "Deprecated",
};

const trustStateClasses: Record<string, string> = {
	draft: "border-sky-500/30 bg-sky-500/10 text-sky-300",
	supported: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
	reviewed: "border-primary/30 bg-primary/10 text-primary",
	weak: "border-amber-500/30 bg-amber-500/10 text-amber-300",
	conflicted: "border-red-500/30 bg-red-500/10 text-red-300",
	deprecated: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
};

const insightTypeLabels: Record<string, string> = {
	example: "Example",
	open_question: "Open Question",
	tension: "Tension",
};

const insightTypeClasses: Record<string, string> = {
	example: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
	open_question: "border-violet-500/30 bg-violet-500/10 text-violet-300",
	tension: "border-rose-500/30 bg-rose-500/10 text-rose-300",
};

const topicFreshnessLabels: Record<string, string> = {
	fresh: "Fresh",
	stale: "Stale",
	refreshing: "Refreshing",
	failed: "Refresh Failed",
};

const topicFreshnessClasses: Record<string, string> = {
	fresh: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
	stale: "border-amber-500/30 bg-amber-500/10 text-amber-300",
	refreshing: "border-sky-500/30 bg-sky-500/10 text-sky-300",
	failed: "border-red-500/30 bg-red-500/10 text-red-300",
};

const tensionKindLabels: Record<string, string> = {
	disagreement: "Disagreement",
	tradeoff: "Trade-off",
	contradiction: "Contradiction",
	competing_frame: "Competing Frame",
};

export function getClaimTrustStateLabel(state: string | undefined): string {
	if (state === undefined) return "Unknown";
	return trustStateLabels[state] ?? "Unknown";
}

export function getClaimTrustStateClass(state: string | undefined): string {
	if (state === undefined) return "border-border/40 bg-muted/40 text-muted-foreground";
	return trustStateClasses[state] ?? "border-border/40 bg-muted/40 text-muted-foreground";
}

export function getSynthesisInsightTypeLabel(type: string | undefined): string {
	if (type === undefined) return "Unknown";
	return insightTypeLabels[type] ?? "Unknown";
}

export function getSynthesisInsightTypeClass(type: string | undefined): string {
	if (type === undefined) return "border-border/40 bg-muted/40 text-muted-foreground";
	return insightTypeClasses[type] ?? "border-border/40 bg-muted/40 text-muted-foreground";
}

export function getTopicFreshnessLabel(status: string | undefined): string {
	if (status === undefined) return "Unknown";
	return topicFreshnessLabels[status] ?? "Unknown";
}

export function getTopicFreshnessClass(status: string | undefined): string {
	if (status === undefined) return "border-border/40 bg-muted/40 text-muted-foreground";
	return topicFreshnessClasses[status] ?? "border-border/40 bg-muted/40 text-muted-foreground";
}

export function getTensionKindLabel(kind: string | null | undefined): string {
	if (kind == null) return "Unclassified";
	return tensionKindLabels[kind] ?? "Unclassified";
}

export function formatConfidence(confidence: number | undefined): string {
	if (confidence === undefined || !Number.isFinite(confidence)) return "0%";
	const clamped = Math.min(1, Math.max(0, confidence));
	return `${Math.round(clamped * 100)}%`;
}

export function getCoverageLabel(coverage: {
	readonly completeness?: string;
	readonly claimPolicy?: string;
	readonly evidenceCount?: number;
	readonly weakened?: boolean;
}): string {
	const completeness = coverage.completeness?.replace(/_/g, " ") ?? "unknown";
	const claimPolicy = coverage.claimPolicy?.replace(/_/g, " ") ?? "unknown";
	const evidenceCount = coverage.evidenceCount ?? 0;
	const suffix = coverage.weakened === true ? "weak" : "source-backed";
	return `${completeness} / ${claimPolicy} / ${evidenceCount} evidence / ${suffix}`;
}

export function getTopicPageQualityLabel(quality: {
	readonly totalClaims?: number;
	readonly evidenceCount?: number;
	readonly weakClaims?: number;
	readonly conflictedClaims?: number;
	readonly limitedSourceCount?: number;
}): string {
	const totalClaims = quality.totalClaims ?? 0;
	const evidenceCount = quality.evidenceCount ?? 0;
	const weakClaims = quality.weakClaims ?? 0;
	const conflictedClaims = quality.conflictedClaims ?? 0;
	const limitedSourceCount = quality.limitedSourceCount ?? 0;
	const cautions = weakClaims + conflictedClaims + limitedSourceCount;
	const suffix = cautions > 0 ? `${cautions} caution` : "source-backed";
	return `${totalClaims} claims / ${evidenceCount} evidence / ${suffix}`;
}
