/**
 * Knowledge Atlas Use Cases
 *
 * Composes source-backed reading surfaces from the existing synthesis,
 * document, Source Profile, and Gap Queue repositories.
 */

import { err, isErr, ok } from "@my-second-brain/shared";
import type {
	ClaimWithEvidence,
	DatabaseError,
	Document,
	EvidenceRecord,
	GapQueueItem,
	IDocumentRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
	RepositoryResult,
	SourceProfile,
	SynthesisInsightWithEvidence,
	TopicPageListItem,
	TopicPageWithContent,
} from "../ports/repositories.ts";

export interface KnowledgeAtlasDeps {
	readonly documentRepo: IDocumentRepository;
	readonly sourceProfileRepo: ISourceProfileRepository;
	readonly gapQueueRepo: IGapQueueRepository;
	readonly synthesisRepo: ISynthesisRepository;
}

export interface KnowledgeAtlasSourcePage {
	readonly document: Document;
	readonly sourceProfile: SourceProfile | null;
	readonly gaps: readonly GapQueueItem[];
	readonly claims: readonly ClaimWithEvidence[];
	readonly insights: readonly SynthesisInsightWithEvidence[];
	readonly relatedTopicPages: readonly TopicPageListItem[];
}

export type KnowledgeAtlasExportFormat = "markdown" | "html";

export interface KnowledgeAtlasTopicPageExportInput {
	readonly topicPageId: string;
	readonly format: KnowledgeAtlasExportFormat;
	readonly baseUrl?: string;
}

export interface KnowledgeAtlasTopicPageExport {
	readonly topicPageId: string;
	readonly topicTitle: string;
	readonly format: KnowledgeAtlasExportFormat;
	readonly filename: string;
	readonly contentType: string;
	readonly content: string;
	readonly warnings: readonly string[];
	readonly generatedAt: Date;
}

export interface KnowledgeAtlasExportDeps {
	readonly synthesisRepo: ISynthesisRepository;
}

export async function getKnowledgeAtlasSourcePage(
	documentId: string,
	deps: KnowledgeAtlasDeps,
): RepositoryResult<KnowledgeAtlasSourcePage> {
	const id = documentId.trim();
	if (id.length === 0) return err(invalidData("Document ID is required."));

	const documentResult = await deps.documentRepo.findById(id);
	if (isErr(documentResult)) return documentResult;
	if (documentResult.value === null) return err(notFound("Document not found."));

	const profileResult = await deps.sourceProfileRepo.findByDocumentId(id);
	if (isErr(profileResult)) return profileResult;
	const gapsResult = await deps.gapQueueRepo.findAll(
		{ limit: 100, offset: 0 },
		{ documentId: id, status: ["open", "deferred"] },
	);
	if (isErr(gapsResult)) return gapsResult;

	if (profileResult.value === null) {
		return ok({
			document: documentResult.value,
			sourceProfile: null,
			gaps: gapsResult.value.items,
			claims: [],
			insights: [],
			relatedTopicPages: [],
		});
	}

	const synthesisResult = await collectSourceSynthesis(profileResult.value.id, deps.synthesisRepo);
	if (isErr(synthesisResult)) return synthesisResult;
	const relatedTopicPages = await findRelatedTopicPagesForSourceProfile(
		profileResult.value.id,
		deps.synthesisRepo,
	);
	if (isErr(relatedTopicPages)) return relatedTopicPages;

	return ok({
		document: documentResult.value,
		sourceProfile: profileResult.value,
		gaps: gapsResult.value.items,
		claims: synthesisResult.value.claims,
		insights: synthesisResult.value.insights,
		relatedTopicPages: relatedTopicPages.value,
	});
}

export async function exportKnowledgeAtlasTopicPage(
	input: KnowledgeAtlasTopicPageExportInput,
	deps: KnowledgeAtlasExportDeps,
): RepositoryResult<KnowledgeAtlasTopicPageExport> {
	const topicPageId = input.topicPageId.trim();
	if (topicPageId.length === 0) return err(invalidData("Topic Page ID is required."));
	if (input.format !== "markdown" && input.format !== "html") {
		return err(invalidData("Export format must be markdown or html."));
	}

	const topicPage = await deps.synthesisRepo.findTopicPageById(topicPageId);
	if (isErr(topicPage)) return topicPage;
	if (topicPage.value === null) return err(notFound("Topic Page not found."));

	const baseUrl = normalizeBaseUrl(input.baseUrl);
	const content =
		input.format === "markdown"
			? renderTopicPageMarkdown(topicPage.value, baseUrl)
			: renderTopicPageHtml(topicPage.value, baseUrl);

	return ok({
		topicPageId,
		topicTitle: topicPage.value.topic.title,
		format: input.format,
		filename: topicPageExportFilename(
			topicPage.value.topic.title,
			topicPage.value.page.version,
			input.format,
		),
		contentType:
			input.format === "markdown" ? "text/markdown; charset=utf-8" : "text/html; charset=utf-8",
		content,
		warnings: topicPage.value.page.sourceQualityStatus.warnings,
		generatedAt: new Date(),
	});
}

async function collectSourceSynthesis(
	sourceProfileId: string,
	repo: ISynthesisRepository,
): RepositoryResult<{
	readonly claims: readonly ClaimWithEvidence[];
	readonly insights: readonly SynthesisInsightWithEvidence[];
}> {
	const claimsResult = await repo.findClaims({ limit: 100, offset: 0 }, { sourceProfileId });
	if (isErr(claimsResult)) return claimsResult;
	const insightsResult = await repo.findInsights({ limit: 100, offset: 0 }, { sourceProfileId });
	if (isErr(insightsResult)) return insightsResult;

	const claims = await hydrateClaimsWithEvidence(claimsResult.value.items, repo);
	if (isErr(claims)) return claims;
	const insights = await hydrateInsightsWithEvidence(insightsResult.value.items, repo);
	if (isErr(insights)) return insights;

	return ok({ claims: claims.value, insights: insights.value });
}

async function hydrateClaimsWithEvidence(
	claims: readonly ClaimWithEvidence["claim"][],
	repo: ISynthesisRepository,
): RepositoryResult<readonly ClaimWithEvidence[]> {
	const hydrated: ClaimWithEvidence[] = [];
	for (const claim of claims) {
		const evidence = await repo.findEvidenceByClaimId(claim.id);
		if (isErr(evidence)) return evidence;
		hydrated.push({ claim, evidence: evidence.value });
	}
	return ok(hydrated);
}

async function hydrateInsightsWithEvidence(
	insights: readonly SynthesisInsightWithEvidence["insight"][],
	repo: ISynthesisRepository,
): RepositoryResult<readonly SynthesisInsightWithEvidence[]> {
	const hydrated: SynthesisInsightWithEvidence[] = [];
	for (const insight of insights) {
		const evidence = await repo.findEvidenceByInsightId(insight.id);
		if (isErr(evidence)) return evidence;
		const claimIds = await repo.findClaimIdsByInsightId(insight.id);
		if (isErr(claimIds)) return claimIds;
		hydrated.push({ insight, evidence: evidence.value, claimIds: claimIds.value });
	}
	return ok(hydrated);
}

async function findRelatedTopicPagesForSourceProfile(
	sourceProfileId: string,
	repo: ISynthesisRepository,
): RepositoryResult<readonly TopicPageListItem[]> {
	const pages = await repo.findTopicPages({ limit: 50, offset: 0 });
	if (isErr(pages)) return err(pages.error);

	const related: TopicPageListItem[] = [];
	for (const item of pages.value.items) {
		const page = await repo.findTopicPageById(item.page.id);
		if (isErr(page)) return page;
		if (page.value !== null && topicPageUsesSourceProfile(page.value, sourceProfileId)) {
			related.push(item);
		}
	}
	return ok(related.slice(0, 12));
}

function topicPageUsesSourceProfile(
	page: {
		readonly claims: readonly ClaimWithEvidence[];
		readonly insights: readonly SynthesisInsightWithEvidence[];
	},
	sourceProfileId: string,
): boolean {
	return [...page.claims, ...page.insights].some((item) =>
		"claim" in item
			? item.claim.sourceProfileId === sourceProfileId ||
				item.evidence.some((evidence) => evidence.sourceProfileId === sourceProfileId)
			: item.insight.sourceProfileId === sourceProfileId ||
				item.evidence.some((evidence) => evidence.sourceProfileId === sourceProfileId),
	);
}

function renderTopicPageMarkdown(page: TopicPageWithContent, baseUrl: string): string {
	const lines = [
		...renderMarkdownHeader(page, baseUrl),
		...renderMarkdownKeyClaims(page),
		...renderMarkdownClaims(page, baseUrl),
		...renderMarkdownInsightSection("Examples", page, page.page.structuredContent.exampleIds),
		...renderMarkdownInsightSection(
			"Open Questions",
			page,
			page.page.structuredContent.openQuestionIds,
		),
		...renderMarkdownInsightSection("Tensions", page, page.page.structuredContent.tensionIds),
		...renderMarkdownRelatedTopics(page.page.structuredContent.relatedTopics),
		...renderMarkdownEvidenceRecords(page, baseUrl),
		...renderMarkdownSourceQuality(page),
	];

	return lines.join("\n").trimEnd().concat("\n");
}

function renderMarkdownHeader(page: TopicPageWithContent, baseUrl: string): string[] {
	return [
		`# ${page.topic.title}`,
		"",
		page.page.summary,
		"",
		`- Topic Page: v${page.page.version}`,
		`- Generated: ${page.page.generatedAt.toISOString()}`,
		`- Model: ${page.page.modelId}`,
		`- Prompt: ${page.page.promptVersion}`,
		`- Atlas link: ${auditLink("/atlas", baseUrl)}`,
		"",
	];
}

function renderMarkdownKeyClaims(page: TopicPageWithContent): string[] {
	const evidenceById = mapEvidenceById(page);
	const lines = ["## Key Claims", ""];
	if (page.page.structuredContent.keyPoints.length === 0) {
		lines.push("No key Claims are recorded.", "");
		return lines;
	}
	page.page.structuredContent.keyPoints.forEach((point, index) => {
		lines.push(`${index + 1}. ${point.text}`);
		lines.push(`   - Claims: ${formatMarkdownClaimRefs(point.claimIds)}`);
		lines.push(`   - Evidence: ${formatMarkdownEvidenceRefs(point.evidenceIds, evidenceById)}`);
	});
	lines.push("");
	return lines;
}

function renderMarkdownClaims(page: TopicPageWithContent, baseUrl: string): string[] {
	const evidenceById = mapEvidenceById(page);
	const lines = ["## Claims", ""];
	if (page.claims.length === 0) {
		lines.push("No Claims are attached to this Topic Page.", "");
		return lines;
	}
	for (const item of page.claims) {
		lines.push(`### Claim ${shortId(item.claim.id)}`, "");
		lines.push(`<a id="${anchorId("claim", item.claim.id)}"></a>`);
		lines.push("");
		lines.push(item.claim.statement, "");
		lines.push(`- Trust state: ${item.claim.trustState}`);
		lines.push(`- Confidence: ${formatConfidence(item.claim.confidence)}`);
		lines.push(`- Source coverage: ${formatClaimCoverage(item.claim.sourceCoverage)}`);
		lines.push(`- Source Profile: ${item.claim.sourceProfileId}`);
		lines.push(`- Source document: ${auditLink(documentPath(item.claim.documentId), baseUrl)}`);
		lines.push(`- Evidence: ${formatMarkdownHydratedEvidenceRefs(item.evidence, evidenceById)}`);
		lines.push("");
	}
	return lines;
}

function renderMarkdownRelatedTopics(topics: readonly string[]): string[] {
	const lines = ["## Related Topics", ""];
	if (topics.length === 0) {
		lines.push("No related Topics are recorded.", "");
		return lines;
	}
	for (const topic of topics) lines.push(`- ${topic}`);
	lines.push("");
	return lines;
}

function renderMarkdownEvidenceRecords(page: TopicPageWithContent, baseUrl: string): string[] {
	const lines = ["## Evidence", ""];
	const evidenceRecords = collectEvidenceRecords(page);
	if (evidenceRecords.length === 0) {
		lines.push("No Evidence records are attached to this Topic Page.", "");
		return lines;
	}
	for (const evidence of evidenceRecords) {
		lines.push(`### Evidence ${shortId(evidence.id)}`, "");
		lines.push(`<a id="${anchorId("evidence", evidence.id)}"></a>`);
		lines.push("");
		lines.push(`> ${evidence.excerpt.replace(/\n/g, "\n> ")}`, "");
		lines.push(`- Modality: ${evidence.modality}`);
		lines.push(`- Location: ${formatEvidenceLocation(evidence.location)}`);
		lines.push(`- Extraction method: ${evidence.extractionMethod}`);
		lines.push(`- Confidence: ${formatConfidence(evidence.confidence)}`);
		lines.push(`- Model: ${evidence.modelId}`);
		lines.push(`- Prompt: ${evidence.promptVersion}`);
		lines.push(`- Source Profile: ${evidence.sourceProfileId}`);
		lines.push(`- Source document: ${auditLink(documentPath(evidence.documentId), baseUrl)}`);
		lines.push("");
	}
	return lines;
}

function renderMarkdownSourceQuality(page: TopicPageWithContent): string[] {
	const lines = [
		"## Source Quality",
		"",
		`- ${formatSourceQuality(page.page.sourceQualityStatus)}`,
	];
	if (page.page.sourceQualityStatus.warnings.length === 0) {
		lines.push("- Warnings: none", "");
		return lines;
	}
	lines.push("- Warnings:");
	for (const warning of page.page.sourceQualityStatus.warnings) lines.push(`  - ${warning}`);
	lines.push("");
	return lines;
}

function renderTopicPageHtml(page: TopicPageWithContent, baseUrl: string): string {
	const evidenceById = mapEvidenceById(page);
	const keyClaims =
		page.page.structuredContent.keyPoints.length === 0
			? "<p>No key Claims are recorded.</p>"
			: `<ol>${page.page.structuredContent.keyPoints
					.map(
						(point) => `<li>
<p>${escapeHtml(point.text)}</p>
<p><strong>Claims:</strong> ${formatHtmlClaimRefs(point.claimIds)}</p>
<p><strong>Evidence:</strong> ${formatHtmlEvidenceRefs(point.evidenceIds, evidenceById)}</p>
</li>`,
					)
					.join("")}</ol>`;
	const claims =
		page.claims.length === 0
			? "<p>No Claims are attached to this Topic Page.</p>"
			: page.claims
					.map(
						(item) => `<section id="${anchorId("claim", item.claim.id)}">
<h3>Claim ${escapeHtml(shortId(item.claim.id))}</h3>
<p>${escapeHtml(item.claim.statement)}</p>
<ul>
<li>Trust state: ${escapeHtml(item.claim.trustState)}</li>
<li>Confidence: ${formatConfidence(item.claim.confidence)}</li>
<li>Source coverage: ${escapeHtml(formatClaimCoverage(item.claim.sourceCoverage))}</li>
<li>Source Profile: ${escapeHtml(item.claim.sourceProfileId)}</li>
<li>Source document: <a href="${escapeAttribute(auditLink(documentPath(item.claim.documentId), baseUrl))}">${escapeHtml(item.claim.documentId)}</a></li>
<li>Evidence: ${
							item.evidence.length > 0
								? formatHtmlEvidenceRefs(
										item.evidence.map((evidence) => evidence.id),
										evidenceById,
									)
								: "No hydrated Evidence records."
						}</li>
</ul>
</section>`,
					)
					.join("");
	const evidenceRecords = collectEvidenceRecords(page);
	const evidence =
		evidenceRecords.length === 0
			? "<p>No Evidence records are attached to this Topic Page.</p>"
			: evidenceRecords
					.map(
						(record) => `<section id="${anchorId("evidence", record.id)}">
<h3>Evidence ${escapeHtml(shortId(record.id))}</h3>
<blockquote>${escapeHtml(record.excerpt)}</blockquote>
<ul>
<li>Modality: ${escapeHtml(record.modality)}</li>
<li>Location: ${escapeHtml(formatEvidenceLocation(record.location))}</li>
<li>Extraction method: ${escapeHtml(record.extractionMethod)}</li>
<li>Confidence: ${formatConfidence(record.confidence)}</li>
<li>Model: ${escapeHtml(record.modelId)}</li>
<li>Prompt: ${escapeHtml(record.promptVersion)}</li>
<li>Source Profile: ${escapeHtml(record.sourceProfileId)}</li>
<li>Source document: <a href="${escapeAttribute(auditLink(documentPath(record.documentId), baseUrl))}">${escapeHtml(record.documentId)}</a></li>
</ul>
</section>`,
					)
					.join("");

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(page.topic.title)} Topic Page</title>
<style>
body{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.55;max-width:880px;margin:40px auto;padding:0 24px;color:#111827;background:#ffffff}
h1,h2,h3{line-height:1.2} h2{border-top:1px solid #e5e7eb;padding-top:24px;margin-top:32px}
blockquote{border-left:3px solid #9ca3af;margin-left:0;padding-left:16px;color:#374151}
.meta{color:#4b5563;font-size:0.92rem}.warning{color:#991b1b}
a{color:#b91c1c}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(page.topic.title)}</h1>
<p>${escapeHtml(page.page.summary)}</p>
<ul class="meta">
<li>Topic Page: v${page.page.version}</li>
<li>Generated: ${page.page.generatedAt.toISOString()}</li>
<li>Model: ${escapeHtml(page.page.modelId)}</li>
<li>Prompt: ${escapeHtml(page.page.promptVersion)}</li>
<li>Atlas link: <a href="${escapeAttribute(auditLink("/atlas", baseUrl))}">${escapeHtml(auditLink("/atlas", baseUrl))}</a></li>
</ul>
<h2>Key Claims</h2>
${keyClaims}
<h2>Claims</h2>
${claims}
${renderHtmlInsightSection("Examples", page, page.page.structuredContent.exampleIds)}
${renderHtmlInsightSection("Open Questions", page, page.page.structuredContent.openQuestionIds)}
${renderHtmlInsightSection("Tensions", page, page.page.structuredContent.tensionIds)}
<h2>Related Topics</h2>
${renderHtmlRelatedTopics(page.page.structuredContent.relatedTopics)}
<h2>Evidence</h2>
${evidence}
<h2>Source Quality</h2>
<p>${escapeHtml(formatSourceQuality(page.page.sourceQualityStatus))}</p>
${renderHtmlWarnings(page.page.sourceQualityStatus.warnings)}
</main>
</body>
</html>
`;
}

function renderMarkdownInsightSection(
	title: string,
	page: TopicPageWithContent,
	ids: readonly string[],
): string[] {
	const lines = [`## ${title}`, ""];
	if (ids.length === 0) {
		lines.push(`No ${title.toLowerCase()} are recorded.`, "");
		return lines;
	}
	const insights = ids.map((id) => page.insights.find((item) => item.insight.id === id));
	insights.forEach((item, index) => {
		if (item === undefined) {
			lines.push(`${index + 1}. Missing insight ${shortId(ids[index] ?? "")}`);
			return;
		}
		lines.push(`${index + 1}. ${item.insight.text}`);
		lines.push(`   - Type: ${item.insight.insightType}`);
		lines.push(`   - Confidence: ${formatConfidence(item.insight.confidence)}`);
		lines.push(`   - Claims: ${formatMarkdownClaimRefs(item.claimIds)}`);
		lines.push(
			`   - Evidence: ${
				item.evidence.length > 0
					? formatMarkdownEvidenceRefs(
							item.evidence.map((evidence) => evidence.id),
							mapEvidenceById(page),
						)
					: "No hydrated Evidence records."
			}`,
		);
	});
	lines.push("");
	return lines;
}

function renderHtmlInsightSection(
	title: string,
	page: TopicPageWithContent,
	ids: readonly string[],
): string {
	if (ids.length === 0) {
		return `<h2>${escapeHtml(title)}</h2><p>No ${escapeHtml(title.toLowerCase())} are recorded.</p>`;
	}
	const evidenceById = mapEvidenceById(page);
	const items = ids
		.map((id) => page.insights.find((item) => item.insight.id === id))
		.map((item, index) => {
			if (item === undefined) {
				return `<li>Missing insight ${escapeHtml(shortId(ids[index] ?? ""))}</li>`;
			}
			return `<li>
<p>${escapeHtml(item.insight.text)}</p>
<p><strong>Type:</strong> ${escapeHtml(item.insight.insightType)}</p>
<p><strong>Confidence:</strong> ${formatConfidence(item.insight.confidence)}</p>
<p><strong>Claims:</strong> ${formatHtmlClaimRefs(item.claimIds)}</p>
<p><strong>Evidence:</strong> ${
				item.evidence.length > 0
					? formatHtmlEvidenceRefs(
							item.evidence.map((evidence) => evidence.id),
							evidenceById,
						)
					: "No hydrated Evidence records."
			}</p>
</li>`;
		})
		.join("");
	return `<h2>${escapeHtml(title)}</h2><ol>${items}</ol>`;
}

function renderHtmlRelatedTopics(topics: readonly string[]): string {
	if (topics.length === 0) return "<p>No related Topics are recorded.</p>";
	return `<ul>${topics.map((topic) => `<li>${escapeHtml(topic)}</li>`).join("")}</ul>`;
}

function renderHtmlWarnings(warnings: readonly string[]): string {
	if (warnings.length === 0) return "<p>Warnings: none</p>";
	return `<ul class="warning">${warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul>`;
}

function formatMarkdownClaimRefs(ids: readonly string[]): string {
	if (ids.length === 0) return "None";
	return ids.map((id) => `[Claim ${shortId(id)}](#${anchorId("claim", id)})`).join(", ");
}

function formatHtmlClaimRefs(ids: readonly string[]): string {
	if (ids.length === 0) return "None";
	return ids
		.map((id) => `<a href="#${anchorId("claim", id)}">Claim ${escapeHtml(shortId(id))}</a>`)
		.join(", ");
}

function formatMarkdownEvidenceRefs(
	ids: readonly string[],
	evidenceById: ReadonlyMap<string, EvidenceRecord>,
): string {
	if (ids.length === 0) return "None";
	return ids
		.map((id) => {
			const label = evidenceById.has(id)
				? `Evidence ${shortId(id)}`
				: `Evidence ${shortId(id)} (missing from hydrated export)`;
			return `[${label}](#${anchorId("evidence", id)})`;
		})
		.join(", ");
}

function formatMarkdownHydratedEvidenceRefs(
	evidence: readonly EvidenceRecord[],
	evidenceById: ReadonlyMap<string, EvidenceRecord>,
): string {
	if (evidence.length === 0) return "No hydrated Evidence records.";
	return formatMarkdownEvidenceRefs(
		evidence.map((item) => item.id),
		evidenceById,
	);
}

function formatHtmlEvidenceRefs(
	ids: readonly string[],
	evidenceById: ReadonlyMap<string, EvidenceRecord>,
): string {
	if (ids.length === 0) return "None";
	return ids
		.map((id) => {
			const label = evidenceById.has(id)
				? `Evidence ${shortId(id)}`
				: `Evidence ${shortId(id)} (missing from hydrated export)`;
			return `<a href="#${anchorId("evidence", id)}">${escapeHtml(label)}</a>`;
		})
		.join(", ");
}

function collectEvidenceRecords(page: TopicPageWithContent): readonly EvidenceRecord[] {
	const records = new Map<string, EvidenceRecord>();
	for (const item of page.claims) {
		for (const evidence of item.evidence) records.set(evidence.id, evidence);
	}
	for (const item of page.insights) {
		for (const evidence of item.evidence) records.set(evidence.id, evidence);
	}
	return [...records.values()];
}

function mapEvidenceById(page: TopicPageWithContent): ReadonlyMap<string, EvidenceRecord> {
	return new Map(collectEvidenceRecords(page).map((evidence) => [evidence.id, evidence]));
}

function formatClaimCoverage(coverage: ClaimWithEvidence["claim"]["sourceCoverage"]): string {
	const parts = [
		coverage.completeness,
		coverage.claimPolicy,
		coverage.trust,
		`${coverage.evidenceCount} evidence`,
	];
	if (coverage.weakened) parts.push("weakened");
	return parts.join(" / ").replace(/_/g, " ");
}

function formatSourceQuality(status: TopicPageWithContent["page"]["sourceQualityStatus"]): string {
	const caution =
		status.weakClaims +
		status.conflictedClaims +
		status.deprecatedClaims +
		status.incompleteSourceCount +
		status.limitedSourceCount;
	const suffix = caution > 0 ? `${caution} caution` : "source-backed";
	return `${status.totalClaims} Claims / ${status.evidenceCount} Evidence / ${suffix}`;
}

function formatEvidenceLocation(location: EvidenceRecord["location"]): string {
	if (location.kind === "text_offset") {
		return `${location.charStart ?? 0}-${location.charEnd ?? 0}`;
	}
	return location.locator ?? location.url ?? "Reference";
}

function formatConfidence(value: number): string {
	if (!Number.isFinite(value)) return "0%";
	return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

function topicPageExportFilename(
	title: string,
	version: number,
	format: KnowledgeAtlasExportFormat,
): string {
	const extension = format === "markdown" ? "md" : "html";
	return `${slugifyFilename(title)}-topic-page-v${version}.${extension}`;
}

function slugifyFilename(value: string): string {
	const slug = value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return slug.length > 0 ? slug : "topic-page";
}

function normalizeBaseUrl(value: string | undefined): string {
	if (value === undefined) return "";
	return value.trim().replace(/\/+$/g, "");
}

function auditLink(path: string, baseUrl: string): string {
	return `${baseUrl}${path}`;
}

function documentPath(documentId: string): string {
	return `/documents/${encodeURIComponent(documentId)}`;
}

function anchorId(prefix: string, id: string): string {
	return `${prefix}-${id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

function shortId(id: string): string {
	return id.slice(0, 8);
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function escapeAttribute(value: string): string {
	return escapeHtml(value);
}

function notFound(message: string): DatabaseError {
	return {
		code: "NOT_FOUND",
		message,
	};
}

function invalidData(message: string): DatabaseError {
	return {
		code: "INVALID_DATA",
		message,
	};
}
