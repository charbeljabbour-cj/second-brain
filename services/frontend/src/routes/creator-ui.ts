export type ContentIdeaStatusFilter =
	| "all"
	| "generated"
	| "saved"
	| "rejected"
	| "merged"
	| "archived";
export type ContentIdeaFormatFilter =
	| "all"
	| "linkedin_post"
	| "x_post"
	| "x_thread"
	| "long_form_article_outline"
	| "conference_talk_outline"
	| "internal_training_outline"
	| "presentation_narrative"
	| "slide_by_slide_outline";
export type ContentIdeaAudienceFilter =
	| "all"
	| "technical_builder"
	| "technical_leader"
	| "executive_operator"
	| "founder_owner"
	| "general_technical";
export type ContentSourceStrengthFilter = "all" | "weak" | "moderate" | "strong";
export type NoveltyFilter = "all" | "fresh" | "very_fresh";
export type ContentDraftStatus =
	| "draft"
	| "needs_review"
	| "ready_for_review"
	| "approved"
	| "archived";
export type ContentDraftPlatform = "linkedin" | "x" | "internal";
export type ContentSeriesStatus = "planned" | "active" | "paused" | "completed" | "archived";
export type ContentCalendarStatus =
	| "idea"
	| "selected"
	| "drafting"
	| "ready_for_review"
	| "approved"
	| "scheduled"
	| "published"
	| "archived";
export type ContentCalendarApprovalState =
	| "not_reviewed"
	| "needs_review"
	| "internally_approved"
	| "publishing_approval_required"
	| "publishing_approved"
	| "blocked";
export type PublishingPlatformConnectionStatus =
	| "connected"
	| "missing_credentials"
	| "disabled"
	| "auth_failed";
export type PublishingJobStatus =
	| "scheduled"
	| "posting"
	| "retrying"
	| "posted"
	| "failed"
	| "cancelled";
export type PerformanceFeedbackSource = "manual" | "csv_import" | "platform_import";
export type PerformanceFeedbackTargetType =
	| "publish_snapshot"
	| "content_idea"
	| "content_draft"
	| "angle"
	| "topic"
	| "claim"
	| "content_series";
export type PerformanceFeedbackSignalStrength = "unknown" | "weak" | "promising" | "strong";
export type ResearchRadarSource = "manual" | "csv_import" | "feed_import" | "ai_research";
export type ResearchRadarStatus = "new" | "saved" | "dismissed";
export type ResearchRadarDomain =
	| "ai"
	| "software_development"
	| "it"
	| "cybersecurity"
	| "digital_transformation"
	| "other_technology";
export type ResearchRadarMappingStatus = "unmapped" | "weak" | "mapped" | "strong";
export type ResearchRadarConversionKind =
	| "learning_task"
	| "research_task"
	| "topic"
	| "gap_queue"
	| "planning_override";

export interface ContentSeriesAssignmentView {
	readonly seriesId: string;
	readonly title: string;
	readonly itemType: string;
	readonly position: number;
	readonly plannedAngle: string | null;
}

export interface ContentCalendarAssignmentView {
	readonly calendarItemId: string;
	readonly plannedDate: string;
	readonly targetPlatform: string;
	readonly status: string;
	readonly approvalState: string;
	readonly planningOnly: boolean;
}

export interface PublishingApprovalView {
	readonly latestSnapshotId: string;
	readonly targetPlatform: string;
	readonly status: "approved" | "cancelled";
	readonly sourceDraftVersion: number;
	readonly approvedAt: string;
	readonly approvedBy: string;
	readonly staleAfterDraftEdit: boolean;
	readonly cancelledAt: string | null;
	readonly cancellationReason: string | null;
}

export interface PublishingPlatformAccountView {
	readonly id: string;
	readonly platform: ContentDraftPlatform;
	readonly accountKey: string;
	readonly displayName: string;
	readonly externalAccountId: string | null;
	readonly connectionStatus: PublishingPlatformConnectionStatus;
	readonly canPost: boolean;
	readonly credentialSource: "deployment_secret";
	readonly missingCredentialKeys: readonly string[];
	readonly lastCheckedAt: string | Date | null;
	readonly lastErrorKind: string | null;
	readonly lastErrorMessage: string | null;
}

export interface PublishingValidationIssueView {
	readonly severity: "error" | "warning";
	readonly code: string;
	readonly field: string;
	readonly message: string;
	readonly action: string;
}

export interface PublishingPlatformValidationView {
	readonly valid: boolean;
	readonly textLength: number;
	readonly remainingCharacters: number;
	readonly issues: readonly PublishingValidationIssueView[];
}

export interface PublishingPlatformPreviewView {
	readonly snapshotId: string;
	readonly platform: ContentDraftPlatform;
	readonly displayName: string;
	readonly title: string;
	readonly text: string;
	readonly textLength: number;
	readonly media: readonly { readonly rawRef: string; readonly mediaType: string }[];
}

export interface PublishingJobView {
	readonly id: string;
	readonly publishSnapshotId: string;
	readonly contentDraftId: string;
	readonly targetPlatform: ContentDraftPlatform;
	readonly status: PublishingJobStatus;
	readonly scheduledFor: string | Date;
	readonly nextAttemptAt: string | Date;
	readonly postedAt: string | Date | null;
	readonly cancelledAt: string | Date | null;
	readonly attemptCount: number;
	readonly maxAttempts: number;
	readonly platformPostId: string | null;
	readonly platformUrl: string | null;
	readonly lastErrorKind: string | null;
	readonly lastErrorMessage: string | null;
}

export interface ContentCalendarUsageView {
	readonly id: string;
	readonly count: number;
	readonly calendarItemIds: readonly string[];
}

export interface ContentSeriesOrderedItemView {
	readonly id: string;
	readonly position: number;
}

export interface ContentMemoryReuseCheckView {
	readonly status: "clear" | "warn" | "intentional_continuation";
	readonly highestSimilarity: number;
	readonly warnings: readonly string[];
	readonly suggestedAngles: readonly string[];
	readonly matches: readonly ContentMemoryReuseMatchView[];
}

export interface ContentMemoryReuseMatchView {
	readonly memoryId: string;
	readonly sourceType: string;
	readonly sourceId: string;
	readonly title: string;
	readonly status: string | null;
	readonly similarityScore: number;
	readonly kind: string;
	readonly reasons: readonly string[];
	readonly sharedClaimIds: readonly string[];
	readonly sharedEvidenceIds: readonly string[];
}

export interface PerformanceFeedbackSignalView {
	readonly signalStrength: PerformanceFeedbackSignalStrength;
	readonly recommendationWeight: -1 | 0 | 1;
	readonly warnings: readonly string[];
}

export const contentIdeaStatusFilters: readonly {
	readonly value: ContentIdeaStatusFilter;
	readonly label: string;
}[] = [
	{ value: "all", label: "All" },
	{ value: "generated", label: "Generated" },
	{ value: "saved", label: "Saved" },
	{ value: "rejected", label: "Rejected" },
	{ value: "merged", label: "Merged" },
	{ value: "archived", label: "Archived" },
];

export const contentIdeaFormatFilters: readonly {
	readonly value: ContentIdeaFormatFilter;
	readonly label: string;
}[] = [
	{ value: "all", label: "All formats" },
	{ value: "linkedin_post", label: "LinkedIn" },
	{ value: "x_post", label: "X post" },
	{ value: "x_thread", label: "X thread" },
	{ value: "long_form_article_outline", label: "Article" },
	{ value: "conference_talk_outline", label: "Talk" },
	{ value: "internal_training_outline", label: "Training" },
	{ value: "presentation_narrative", label: "Narrative" },
	{ value: "slide_by_slide_outline", label: "Slides" },
];

export const contentIdeaAudienceFilters: readonly {
	readonly value: ContentIdeaAudienceFilter;
	readonly label: string;
}[] = [
	{ value: "all", label: "All audiences" },
	{ value: "technical_builder", label: "Builder" },
	{ value: "technical_leader", label: "Leader" },
	{ value: "executive_operator", label: "Operator" },
	{ value: "founder_owner", label: "Founder" },
	{ value: "general_technical", label: "General" },
];

export const sourceStrengthFilters: readonly {
	readonly value: ContentSourceStrengthFilter;
	readonly label: string;
}[] = [
	{ value: "all", label: "All strength" },
	{ value: "strong", label: "Strong" },
	{ value: "moderate", label: "Moderate" },
	{ value: "weak", label: "Weak" },
];

export const noveltyFilters: readonly {
	readonly value: NoveltyFilter;
	readonly label: string;
	readonly minNovelty?: number;
}[] = [
	{ value: "all", label: "All novelty" },
	{ value: "fresh", label: "Novel", minNovelty: 0.65 },
	{ value: "very_fresh", label: "Very novel", minNovelty: 0.85 },
];

export const researchRadarDomainOptions: readonly {
	readonly value: ResearchRadarDomain;
	readonly label: string;
}[] = [
	{ value: "ai", label: "AI" },
	{ value: "software_development", label: "Software Dev" },
	{ value: "it", label: "IT" },
	{ value: "cybersecurity", label: "Cybersecurity" },
	{ value: "digital_transformation", label: "Digital Transformation" },
	{ value: "other_technology", label: "Other Tech" },
];

const contentDraftStatusLabels = new Map<string, string>([
	["draft", "Draft"],
	["needs_review", "Needs Review"],
	["ready_for_review", "Ready"],
	["approved", "Approved"],
	["archived", "Archived"],
]);

const contentSeriesStatusLabels = new Map<string, string>([
	["planned", "Planned"],
	["active", "Active"],
	["paused", "Paused"],
	["completed", "Completed"],
	["archived", "Archived"],
]);

const contentCalendarStatusLabels = new Map<string, string>([
	["idea", "Idea"],
	["selected", "Selected"],
	["drafting", "Drafting"],
	["ready_for_review", "Ready"],
	["approved", "Approved"],
	["scheduled", "Scheduled"],
	["published", "Published"],
	["archived", "Archived"],
]);

const contentCalendarApprovalLabels = new Map<string, string>([
	["not_reviewed", "Not Reviewed"],
	["needs_review", "Needs Review"],
	["internally_approved", "Internally Approved"],
	["publishing_approval_required", "Publishing Approval Required"],
	["publishing_approved", "Publishing Approved"],
	["blocked", "Blocked"],
]);

const publishingPlatformConnectionLabels = new Map<string, string>([
	["connected", "Connected"],
	["missing_credentials", "Missing Credentials"],
	["disabled", "Disabled"],
	["auth_failed", "Auth Failed"],
]);

const publishingJobStatusLabels = new Map<string, string>([
	["scheduled", "Scheduled"],
	["posting", "Posting"],
	["retrying", "Retrying"],
	["posted", "Posted"],
	["failed", "Failed"],
	["cancelled", "Cancelled"],
]);

const performanceFeedbackSourceLabels = new Map<string, string>([
	["manual", "Manual"],
	["csv_import", "CSV"],
	["platform_import", "Platform"],
]);

const performanceFeedbackTargetLabels = new Map<string, string>([
	["publish_snapshot", "Snapshot"],
	["content_idea", "Idea"],
	["content_draft", "Draft"],
	["angle", "Angle"],
	["topic", "Topic"],
	["claim", "Claim"],
	["content_series", "Series"],
]);

const researchRadarSourceLabels = new Map<string, string>([
	["manual", "Manual"],
	["csv_import", "CSV"],
	["feed_import", "Feed"],
	["ai_research", "AI research"],
]);

const researchRadarStatusLabels = new Map<string, string>([
	["new", "New"],
	["saved", "Saved"],
	["dismissed", "Dismissed"],
]);

const researchRadarMappingLabels = new Map<string, string>([
	["unmapped", "Unmapped"],
	["weak", "Weak"],
	["mapped", "Mapped"],
	["strong", "Strong"],
]);

const researchRadarConversionLabels = new Map<string, string>([
	["learning_task", "Learning Task"],
	["research_task", "Research Task"],
	["topic", "Topic"],
	["gap_queue", "Gap Queue"],
	["planning_override", "Override"],
]);

const contentIdeaToneLabels = new Map<string, string>([
	["practical", "Practical"],
	["analytical", "Analytical"],
	["contrarian", "Contrarian"],
	["teaching", "Teaching"],
	["case_study", "Case Study"],
	["strategic", "Strategic"],
]);

const contentIdeaAngleLabels = new Map<string, string>([
	["teach", "Teach"],
	["argue", "Argue"],
	["compare", "Compare"],
	["story", "Story"],
	["framework", "Framework"],
	["checklist", "Checklist"],
	["trend_response", "Trend Response"],
]);

const groundingTypeLabels = new Map<string, string>([
	["topic", "Topic"],
	["topic_page", "Topic Page"],
	["claim", "Claim"],
	["evidence", "Evidence"],
	["example", "Example"],
	["open_question", "Open Question"],
	["tension", "Tension"],
]);

export function getContentIdeaStatusLabel(value: string): string {
	return contentIdeaStatusFilters.find((filter) => filter.value === value)?.label ?? "Unknown";
}

export function getContentIdeaEventLabel(value: string): string {
	const labels: Record<string, string> = {
		saved: "Saved",
		rejected: "Rejected",
		merged: "Merged",
		regenerated: "Regenerated",
		annotated: "Annotated",
	};
	return labels[value] ?? "Updated";
}

export function getContentIdeaFormatLabel(value: string): string {
	return contentIdeaFormatFilters.find((filter) => filter.value === value)?.label ?? "Unknown";
}

export function getContentDraftStatusLabel(value: string): string {
	return contentDraftStatusLabels.get(value) ?? "Unknown";
}

export function getContentSeriesStatusLabel(value: string): string {
	return contentSeriesStatusLabels.get(value) ?? "Unknown";
}

export function getContentCalendarStatusLabel(value: string): string {
	return contentCalendarStatusLabels.get(value) ?? "Unknown";
}

export function getContentCalendarApprovalLabel(value: string): string {
	return contentCalendarApprovalLabels.get(value) ?? "Unknown";
}

export function getPublishingPlatformConnectionLabel(value: string): string {
	return publishingPlatformConnectionLabels.get(value) ?? "Unknown";
}

export function getPublishingJobStatusLabel(value: string): string {
	return publishingJobStatusLabels.get(value) ?? "Unknown";
}

export function getPerformanceFeedbackSourceLabel(value: string): string {
	return performanceFeedbackSourceLabels.get(value) ?? "Unknown";
}

export function getPerformanceFeedbackTargetLabel(value: string): string {
	return performanceFeedbackTargetLabels.get(value) ?? "Unknown";
}

export function getResearchRadarSourceLabel(value: string): string {
	return researchRadarSourceLabels.get(value) ?? "Unknown";
}

export function getResearchRadarStatusLabel(value: string): string {
	return researchRadarStatusLabels.get(value) ?? "Unknown";
}

export function getResearchRadarDomainLabel(value: string): string {
	return researchRadarDomainOptions.find((option) => option.value === value)?.label ?? "Unknown";
}

export function getResearchRadarMappingLabel(value: string): string {
	return researchRadarMappingLabels.get(value) ?? "Unknown";
}

export function getResearchRadarConversionLabel(value: string): string {
	return researchRadarConversionLabels.get(value) ?? "Unknown";
}

export function getResearchRadarConversionActionLabel(value: string): string {
	if (value === "learning_task") return "Task";
	if (value === "research_task") return "Research";
	return getResearchRadarConversionLabel(value);
}

export function getContentDraftPlatformLabel(value: string): string {
	if (value === "linkedin") return "LinkedIn";
	if (value === "x") return "X/Twitter";
	if (value === "internal") return "Internal";
	return "Unknown";
}

export function getContentIdeaAudienceLabel(value: string): string {
	return contentIdeaAudienceFilters.find((filter) => filter.value === value)?.label ?? "Unknown";
}

export function getContentIdeaToneLabel(value: string): string {
	return contentIdeaToneLabels.get(value) ?? "Unknown";
}

export function getContentIdeaAngleLabel(value: string): string {
	return contentIdeaAngleLabels.get(value) ?? "Unknown";
}

export function getSourceStrengthLabel(value: string): string {
	return sourceStrengthFilters.find((filter) => filter.value === value)?.label ?? "Unknown";
}

export function getContentIdeaStatusClass(value: string): string {
	if (value === "saved") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "rejected") return "border-red-500/30 bg-red-500/10 text-red-300";
	if (value === "merged") return "border-violet-500/30 bg-violet-500/10 text-violet-300";
	if (value === "archived") return "border-muted-foreground/20 bg-muted/20 text-muted-foreground";
	return "border-sky-500/30 bg-sky-500/10 text-sky-300";
}

export function getContentDraftStatusClass(value: string): string {
	if (value === "approved") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "needs_review") return "border-amber-500/30 bg-amber-500/10 text-amber-300";
	if (value === "ready_for_review") return "border-sky-500/30 bg-sky-500/10 text-sky-300";
	if (value === "archived") return "border-muted-foreground/20 bg-muted/20 text-muted-foreground";
	return "border-border/40 bg-muted/20 text-muted-foreground";
}

export function getContentSeriesStatusClass(value: string): string {
	if (value === "active") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "planned") return "border-sky-500/30 bg-sky-500/10 text-sky-300";
	if (value === "paused") return "border-amber-500/30 bg-amber-500/10 text-amber-300";
	if (value === "completed") return "border-violet-500/30 bg-violet-500/10 text-violet-300";
	if (value === "archived") return "border-muted-foreground/20 bg-muted/20 text-muted-foreground";
	return "border-border/40 bg-muted/20 text-muted-foreground";
}

export function getContentCalendarStatusClass(value: string): string {
	if (value === "approved") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "scheduled") return "border-sky-500/30 bg-sky-500/10 text-sky-300";
	if (value === "ready_for_review") return "border-amber-500/30 bg-amber-500/10 text-amber-300";
	if (value === "published") return "border-violet-500/30 bg-violet-500/10 text-violet-300";
	if (value === "archived") return "border-muted-foreground/20 bg-muted/20 text-muted-foreground";
	return "border-border/40 bg-muted/20 text-muted-foreground";
}

export function getContentCalendarApprovalClass(value: string): string {
	if (value === "publishing_approved")
		return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "internally_approved")
		return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "publishing_approval_required")
		return "border-sky-500/30 bg-sky-500/10 text-sky-300";
	if (value === "needs_review") return "border-amber-500/30 bg-amber-500/10 text-amber-300";
	if (value === "blocked") return "border-red-500/30 bg-red-500/10 text-red-300";
	return "border-border/40 bg-muted/20 text-muted-foreground";
}

export function getPublishingPlatformConnectionClass(value: string): string {
	if (value === "connected") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "missing_credentials") return "border-amber-500/30 bg-amber-500/10 text-amber-300";
	if (value === "auth_failed") return "border-red-500/30 bg-red-500/10 text-red-300";
	return "border-muted-foreground/20 bg-muted/20 text-muted-foreground";
}

export function getPublishingJobStatusClass(value: string): string {
	if (value === "posted") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "scheduled") return "border-sky-500/30 bg-sky-500/10 text-sky-300";
	if (value === "retrying") return "border-amber-500/30 bg-amber-500/10 text-amber-300";
	if (value === "failed") return "border-red-500/30 bg-red-500/10 text-red-300";
	if (value === "posting") return "border-primary/40 bg-primary/10 text-primary";
	return "border-muted-foreground/20 bg-muted/20 text-muted-foreground";
}

export function getPerformanceFeedbackSignalClass(value: string): string {
	if (value === "strong") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "promising") return "border-sky-500/30 bg-sky-500/10 text-sky-300";
	if (value === "weak") return "border-amber-500/30 bg-amber-500/10 text-amber-300";
	return "border-border/40 bg-muted/20 text-muted-foreground";
}

export function getResearchRadarStatusClass(value: string): string {
	if (value === "saved") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "dismissed") return "border-muted-foreground/20 bg-muted/20 text-muted-foreground";
	return "border-sky-500/30 bg-sky-500/10 text-sky-300";
}

export function getResearchRadarMappingClass(value: string): string {
	if (value === "strong") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "mapped") return "border-sky-500/30 bg-sky-500/10 text-sky-300";
	if (value === "weak") return "border-amber-500/30 bg-amber-500/10 text-amber-300";
	return "border-red-500/30 bg-red-500/10 text-red-300";
}

export function parseContentSeriesPlatformMixInput(value: string): string[] {
	return [
		...new Set(
			value
				.split(",")
				.map((item) => item.trim())
				.filter(Boolean),
		),
	];
}

export function isContentSeriesStatus(value: string): value is ContentSeriesStatus {
	return contentSeriesStatusLabels.has(value);
}

export function isContentCalendarStatus(value: string): value is ContentCalendarStatus {
	return contentCalendarStatusLabels.has(value);
}

export function isContentCalendarApprovalState(
	value: string,
): value is ContentCalendarApprovalState {
	return contentCalendarApprovalLabels.has(value);
}

export function isResearchRadarDomain(value: string): value is ResearchRadarDomain {
	return researchRadarDomainOptions.some((option) => option.value === value);
}

export function formatContentCalendarDate(value: string | Date): string {
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return "Unscheduled";
	return new Intl.DateTimeFormat("en", {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	}).format(date);
}

export function orderContentSeriesItems<T extends ContentSeriesOrderedItemView>(
	items: readonly T[],
): readonly T[] {
	return [...items].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

export function getSourceStrengthClass(value: string): string {
	if (value === "strong") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
	if (value === "moderate") return "border-amber-500/30 bg-amber-500/10 text-amber-300";
	if (value === "weak") return "border-red-500/30 bg-red-500/10 text-red-300";
	return "border-border/40 bg-muted/20 text-muted-foreground";
}

export function getGroundingTypeLabel(value: string): string {
	return groundingTypeLabels.get(value) ?? "Grounding";
}

export function formatScore(value: number): string {
	if (!Number.isFinite(value)) return "0";
	return Math.round(Math.max(0, Math.min(1, value)) * 100).toString();
}

export function formatPerformanceScore(value: number): string {
	return `${formatScore(value)}%`;
}

export function minNoveltyForFilter(value: NoveltyFilter): number | undefined {
	return noveltyFilters.find((filter) => filter.value === value)?.minNovelty;
}

export function readContentMemoryReuseCheck(metadata: unknown): ContentMemoryReuseCheckView | null {
	const record = readRecord(metadata);
	const rawCheck = readRecord(record["contentMemoryReuse"]);
	const status = rawCheck["status"];
	if (status !== "clear" && status !== "warn" && status !== "intentional_continuation") {
		return null;
	}
	const matches = readArray(rawCheck["matches"])
		.map(readReuseMatch)
		.filter((match): match is ContentMemoryReuseMatchView => match !== null);
	return {
		status,
		highestSimilarity: readNumber(rawCheck["highestSimilarity"]),
		warnings: readStringArray(rawCheck["warnings"]),
		suggestedAngles: readStringArray(rawCheck["suggestedAngles"]),
		matches,
	};
}

export function readContentSeriesAssignment(metadata: unknown): ContentSeriesAssignmentView | null {
	const record = readRecord(metadata);
	const rawSeries = readRecord(record["contentSeries"]);
	const seriesId = readString(rawSeries["seriesId"]);
	const title = readString(rawSeries["title"]);
	const itemType = readString(rawSeries["itemType"]);
	const position = readNumber(rawSeries["position"]);
	if (seriesId === null || title === null || itemType === null || position < 1) return null;
	return {
		seriesId,
		title,
		itemType,
		position,
		plannedAngle: readString(rawSeries["plannedAngle"]),
	};
}

export function readContentCalendarAssignment(
	metadata: unknown,
): ContentCalendarAssignmentView | null {
	const record = readRecord(metadata);
	const rawCalendar = readRecord(record["contentCalendar"]);
	const calendarItemId = readString(rawCalendar["calendarItemId"]);
	const plannedDate = readString(rawCalendar["plannedDate"]);
	const targetPlatform = readString(rawCalendar["targetPlatform"]);
	const status = readString(rawCalendar["status"]);
	const approvalState = readString(rawCalendar["approvalState"]);
	if (
		calendarItemId === null ||
		plannedDate === null ||
		targetPlatform === null ||
		status === null ||
		approvalState === null
	) {
		return null;
	}
	return {
		calendarItemId,
		plannedDate,
		targetPlatform,
		status,
		approvalState,
		planningOnly: rawCalendar["planningOnly"] === true,
	};
}

export function readPublishingApproval(metadata: unknown): PublishingApprovalView | null {
	const record = readRecord(metadata);
	const rawApproval = readRecord(record["publishingApproval"]);
	const latestSnapshotId = readString(rawApproval["latestSnapshotId"]);
	const targetPlatform = readString(rawApproval["targetPlatform"]);
	const status = readString(rawApproval["status"]);
	const sourceDraftVersion = readNumber(rawApproval["sourceDraftVersion"]);
	const approvedAt = readString(rawApproval["approvedAt"]);
	const approvedBy = readString(rawApproval["approvedBy"]);
	if (
		latestSnapshotId === null ||
		targetPlatform === null ||
		(status !== "approved" && status !== "cancelled") ||
		sourceDraftVersion < 1 ||
		approvedAt === null ||
		approvedBy === null
	) {
		return null;
	}
	return {
		latestSnapshotId,
		targetPlatform,
		status,
		sourceDraftVersion,
		approvedAt,
		approvedBy,
		staleAfterDraftEdit: rawApproval["staleAfterDraftEdit"] === true,
		cancelledAt: readString(rawApproval["cancelledAt"]),
		cancellationReason: readString(rawApproval["cancellationReason"]),
	};
}

export function readPerformanceFeedbackSignal(
	metadata: unknown,
): PerformanceFeedbackSignalView | null {
	const record = readRecord(metadata);
	const signalStrength = readString(record["signalStrength"]);
	if (
		signalStrength !== "unknown" &&
		signalStrength !== "weak" &&
		signalStrength !== "promising" &&
		signalStrength !== "strong"
	) {
		return null;
	}
	const recommendationWeight = readNumber(record["recommendationWeight"]);
	if (recommendationWeight !== -1 && recommendationWeight !== 0 && recommendationWeight !== 1) {
		return null;
	}
	return {
		signalStrength,
		recommendationWeight,
		warnings: readStringArray(record["warnings"]),
	};
}

function readReuseMatch(value: unknown): ContentMemoryReuseMatchView | null {
	const record = readRecord(value);
	const memoryId = readString(record["memoryId"]);
	const sourceType = readString(record["sourceType"]);
	const sourceId = readString(record["sourceId"]);
	const title = readString(record["title"]);
	const kind = readString(record["kind"]);
	if (
		memoryId === null ||
		sourceType === null ||
		sourceId === null ||
		title === null ||
		kind === null
	) {
		return null;
	}
	return {
		memoryId,
		sourceType,
		sourceId,
		title,
		status: readString(record["status"]),
		similarityScore: readNumber(record["similarityScore"]),
		kind,
		reasons: readStringArray(record["reasons"]),
		sharedClaimIds: readStringArray(record["sharedClaimIds"]),
		sharedEvidenceIds: readStringArray(record["sharedEvidenceIds"]),
	};
}

function readRecord(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function readArray(value: unknown): readonly unknown[] {
	return Array.isArray(value) ? value : [];
}

function readStringArray(value: unknown): readonly string[] {
	return readArray(value).filter((item): item is string => typeof item === "string");
}

function readString(value: unknown): string | null {
	return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function readNumber(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
