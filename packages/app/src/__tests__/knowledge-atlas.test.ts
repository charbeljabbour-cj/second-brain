import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import type {
	Claim,
	Document,
	EvidenceRecord,
	GapQueueItem,
	IDocumentRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
	SourceProfile,
	SynthesisInsight,
	Topic,
	TopicPage,
} from "../ports/repositories.ts";
import {
	type KnowledgeAtlasDeps,
	exportKnowledgeAtlasTopicPage,
	getKnowledgeAtlasSourcePage,
} from "../use-cases/knowledge-atlas.ts";

const now = new Date("2026-06-22T00:00:00Z");

const document: Document = {
	id: "doc-1",
	url: "https://example.com/source",
	title: "Atlas Source",
	author: "Author",
	source: "example.com",
	category: "article",
	location: "new",
	modality: "text",
	modalityMetadata: null,
	tags: {},
	siteName: "Example",
	wordCount: 900,
	status: "queued",
	summary: "A source about synthesis navigation.",
	content: "Evidence-backed synthesis needs readable navigation.",
	htmlContent: null,
	imageUrl: null,
	readingProgress: 0,
	lastError: null,
	savedAt: now,
	publishedAt: null,
	firstOpenedAt: null,
	lastOpenedAt: null,
	processedAt: null,
	createdAt: now,
	updatedAt: now,
};

const sourceProfile: SourceProfile = {
	id: "source-profile-1",
	documentId: document.id,
	origin: "reader",
	completeness: "complete",
	trust: "standard",
	claimPolicy: "full_synthesis",
	availableMaterial: ["metadata", "text_content"],
	missingMaterial: [],
	highIntentSignal: false,
	privateSensitive: false,
	processingPolicy: {
		canUseForSynthesis: true,
		canUseForCreator: true,
		canUseForPublishing: true,
		autoRunnableGapTypes: [],
		manualGapReasons: [],
	},
	createdAt: now,
	updatedAt: now,
};

const claim: Claim = {
	id: "claim-1",
	sourceProfileId: sourceProfile.id,
	documentId: document.id,
	statement: "Evidence-backed synthesis needs readable navigation.",
	trustState: "supported",
	confidence: 0.93,
	sourceCoverage: {
		sourceProfileId: sourceProfile.id,
		completeness: "complete",
		claimPolicy: "full_synthesis",
		trust: "standard",
		availableMaterial: ["metadata", "text_content"],
		missingMaterial: [],
		evidenceCount: 1,
		weakened: false,
	},
	modelId: "test-model",
	promptVersion: "claim-extraction-v1",
	metadata: {},
	createdAt: now,
	updatedAt: now,
};

const evidence: EvidenceRecord = {
	id: "evidence-1",
	sourceProfileId: sourceProfile.id,
	documentId: document.id,
	modality: "text",
	excerpt: "Evidence-backed synthesis needs readable navigation.",
	location: {
		kind: "text_offset",
		charStart: 0,
		charEnd: 52,
	},
	extractionMethod: "ai_extracted",
	confidence: 0.95,
	modelId: "test-model",
	promptVersion: "claim-extraction-v1",
	metadata: {},
	createdAt: now,
};

const insight: SynthesisInsight = {
	id: "insight-1",
	sourceProfileId: sourceProfile.id,
	documentId: document.id,
	insightType: "example",
	text: "An atlas reader is an example of dense synthesis navigation.",
	topicLabels: ["knowledge atlas"],
	confidence: 0.87,
	sourceCoverage: claim.sourceCoverage,
	modelId: "test-model",
	promptVersion: "synthesis-insight-extraction-v1",
	tensionKind: null,
	frameA: null,
	frameB: null,
	openQuestionStatus: null,
	metadata: {},
	createdAt: now,
	updatedAt: now,
};

const topic: Topic = {
	id: "topic-1",
	title: "Knowledge Atlas",
	slug: "knowledge-atlas",
	description: null,
	strategicPinned: true,
	userInterestScore: 0.8,
	creatorRelevanceScore: 0.7,
	highValueScore: 0.83,
	highValueSignals: {
		sourceDensity: 0.6,
		userInterest: 0.8,
		freshness: 1,
		creatorRelevance: 0.7,
		strategicPin: true,
	},
	isHighValue: true,
	freshnessStatus: "fresh",
	staleSince: null,
	staleReason: null,
	lastRefreshAt: now,
	lastRefreshReason: "Generated on demand.",
	nextRefreshAfter: null,
	createdAt: now,
	updatedAt: now,
};

const topicPage: TopicPage = {
	id: "topic-page-1",
	topicId: topic.id,
	version: 1,
	title: topic.title,
	summary: "The atlas is a reading surface for evidence-backed synthesis.",
	structuredContent: {
		summary: "The atlas is a reading surface for evidence-backed synthesis.",
		keyPoints: [
			{
				text: claim.statement,
				claimIds: [claim.id],
				evidenceIds: [evidence.id],
			},
		],
		exampleIds: [insight.id],
		openQuestionIds: [],
		tensionIds: [],
		relatedTopics: [],
		sourceQuality: {
			totalClaims: 1,
			supportedClaims: 1,
			reviewedClaims: 0,
			weakClaims: 0,
			conflictedClaims: 0,
			deprecatedClaims: 0,
			evidenceCount: 1,
			incompleteSourceCount: 0,
			limitedSourceCount: 0,
			sourceProfileIds: [sourceProfile.id],
			warnings: [],
		},
	},
	renderedMarkdown: "# Knowledge Atlas\n",
	sourceQualityStatus: {
		totalClaims: 1,
		supportedClaims: 1,
		reviewedClaims: 0,
		weakClaims: 0,
		conflictedClaims: 0,
		deprecatedClaims: 0,
		evidenceCount: 1,
		incompleteSourceCount: 0,
		limitedSourceCount: 0,
		sourceProfileIds: [sourceProfile.id],
		warnings: [],
	},
	modelId: "test-model",
	promptVersion: "topic-page-generation-v1",
	generationTrigger: "on_demand",
	refreshReason: "Generated on demand.",
	previousPageId: null,
	generationInputHash: "hash",
	generatedAt: now,
	createdAt: now,
};

const gap: GapQueueItem = {
	id: "gap-1",
	sourceProfileId: sourceProfile.id,
	documentId: document.id,
	gapType: "fetch_reader_html",
	reason: "Fetch original source HTML for stronger source context.",
	automationSafety: "auto_runnable",
	status: "open",
	priority: 72,
	priorityFactors: {
		sourceValue: 24,
		topicDensity: 12,
		freshness: 12,
		contentRelevance: 10,
		automationSafety: 14,
	},
	automationMetadata: {
		canRunAutomatically: true,
		autoRunnableGapType: "fetch_reader_html",
		missingMaterial: "source_content",
		resolvesMissingMaterial: ["source_content"],
	},
	lastRunStatus: "not_run",
	lastRunAt: null,
	lastRunReason: null,
	runAttempts: 0,
	deferredUntil: null,
	resolvedAt: null,
	dismissedAt: null,
	createdAt: now,
	updatedAt: now,
};

function createDeps(profile: SourceProfile | null = sourceProfile) {
	const findById = mock(async (id: string) => ok(id === document.id ? document : null));
	const findByDocumentId = mock(async () => ok(profile));
	const gapFindAll = mock(async () =>
		ok({
			items: [gap],
			total: 1,
			limit: 100,
			offset: 0,
			hasMore: false,
		}),
	);
	const findClaims = mock(async () =>
		ok({
			items: [claim],
			total: 1,
			limit: 100,
			offset: 0,
			hasMore: false,
		}),
	);
	const findInsights = mock(async () =>
		ok({
			items: [insight],
			total: 1,
			limit: 100,
			offset: 0,
			hasMore: false,
		}),
	);
	const findEvidenceByClaimId = mock(async () => ok([evidence]));
	const findEvidenceByInsightId = mock(async () => ok([evidence]));
	const findClaimIdsByInsightId = mock(async () => ok([claim.id]));
	const findTopicPages = mock(async () =>
		ok({
			items: [{ topic, page: topicPage }],
			total: 1,
			limit: 50,
			offset: 0,
			hasMore: false,
		}),
	);
	const findTopicPageById = mock(async () =>
		ok({
			topic,
			page: topicPage,
			claims: [{ claim, evidence: [evidence] }],
			insights: [{ insight, evidence: [evidence], claimIds: [claim.id] }],
		}),
	);
	const deps: KnowledgeAtlasDeps = {
		documentRepo: { findById } as unknown as IDocumentRepository,
		sourceProfileRepo: { findByDocumentId } as unknown as ISourceProfileRepository,
		gapQueueRepo: { findAll: gapFindAll } as unknown as IGapQueueRepository,
		synthesisRepo: {
			findClaims,
			findInsights,
			findEvidenceByClaimId,
			findEvidenceByInsightId,
			findClaimIdsByInsightId,
			findTopicPages,
			findTopicPageById,
		} as unknown as ISynthesisRepository,
	};
	return {
		deps,
		findById,
		gapFindAll,
		findClaims,
		findEvidenceByClaimId,
		findInsights,
		findTopicPages,
	};
}

describe("Knowledge Atlas use cases", () => {
	test("composes a Source Page from document, Source Profile, gaps, synthesis, and Topic Pages", async () => {
		const { deps, findById, gapFindAll, findEvidenceByClaimId, findTopicPages } = createDeps();

		const result = await getKnowledgeAtlasSourcePage(" doc-1 ", deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.document.id).toBe("doc-1");
		expect(result.value.sourceProfile?.id).toBe(sourceProfile.id);
		expect(result.value.gaps).toHaveLength(1);
		expect(result.value.claims[0]?.evidence[0]?.id).toBe(evidence.id);
		expect(result.value.insights[0]?.claimIds).toEqual([claim.id]);
		expect(result.value.relatedTopicPages[0]?.page.id).toBe(topicPage.id);
		expect(findById).toHaveBeenCalledWith("doc-1");
		expect(gapFindAll).toHaveBeenCalledWith(
			{ limit: 100, offset: 0 },
			{ documentId: "doc-1", status: ["open", "deferred"] },
		);
		expect(findEvidenceByClaimId).toHaveBeenCalledWith(claim.id);
		expect(findTopicPages).toHaveBeenCalledWith({ limit: 50, offset: 0 });
	});

	test("returns a Source Page without synthesis lookups when no Source Profile exists", async () => {
		const { deps, findClaims, findInsights, findTopicPages } = createDeps(null);

		const result = await getKnowledgeAtlasSourcePage("doc-1", deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.sourceProfile).toBeNull();
		expect(result.value.claims).toEqual([]);
		expect(result.value.insights).toEqual([]);
		expect(result.value.relatedTopicPages).toEqual([]);
		expect(findClaims).not.toHaveBeenCalled();
		expect(findInsights).not.toHaveBeenCalled();
		expect(findTopicPages).not.toHaveBeenCalled();
	});

	test("returns a not found error for unknown documents", async () => {
		const { deps } = createDeps();

		const result = await getKnowledgeAtlasSourcePage("missing-doc", deps);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("NOT_FOUND");
	});

	test("exports a Topic Page to Markdown with audit links and source-backed sections", async () => {
		const { deps } = createDeps();

		const result = await exportKnowledgeAtlasTopicPage(
			{
				topicPageId: topicPage.id,
				format: "markdown",
				baseUrl: "https://brain.example",
			},
			{ synthesisRepo: deps.synthesisRepo },
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.filename).toBe("knowledge-atlas-topic-page-v1.md");
		expect(result.value.contentType).toBe("text/markdown; charset=utf-8");
		expect(result.value.content).toContain("# Knowledge Atlas");
		expect(result.value.content).toContain("## Claims");
		expect(result.value.content).toContain("[Evidence evidence](#evidence-evidence-1)");
		expect(result.value.content).toContain("https://brain.example/documents/doc-1");
		expect(result.value.content).toContain("## Source Quality");
	});

	test("exports a Topic Page to HTML with Evidence anchors", async () => {
		const { deps } = createDeps();

		const result = await exportKnowledgeAtlasTopicPage(
			{ topicPageId: topicPage.id, format: "html" },
			{ synthesisRepo: deps.synthesisRepo },
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.filename).toBe("knowledge-atlas-topic-page-v1.html");
		expect(result.value.contentType).toBe("text/html; charset=utf-8");
		expect(result.value.content).toContain("<h1>Knowledge Atlas</h1>");
		expect(result.value.content).toContain('id="evidence-evidence-1"');
		expect(result.value.content).toContain("/documents/doc-1");
	});

	test("exports partial Topic Pages with warnings and missing Evidence references", async () => {
		const partialPage = {
			...topicPage,
			structuredContent: {
				...topicPage.structuredContent,
				keyPoints: [
					{
						text: "Partial sources need visible export warnings.",
						claimIds: [claim.id],
						evidenceIds: ["missing-evidence"],
					},
				],
				relatedTopics: ["Partial source policy"],
			},
			sourceQualityStatus: {
				...topicPage.sourceQualityStatus,
				evidenceCount: 0,
				weakClaims: 1,
				limitedSourceCount: 1,
				warnings: ["Limited source coverage."],
			},
		};
		const partialClaim = {
			...claim,
			trustState: "weak" as const,
			sourceCoverage: {
				...claim.sourceCoverage,
				completeness: "partial" as const,
				claimPolicy: "limited_synthesis" as const,
				evidenceCount: 0,
				weakened: true,
			},
		};
		const synthesisRepo = {
			findTopicPageById: mock(async () =>
				ok({
					topic,
					page: partialPage,
					claims: [{ claim: partialClaim, evidence: [] }],
					insights: [],
				}),
			),
		} as unknown as ISynthesisRepository;

		const result = await exportKnowledgeAtlasTopicPage(
			{ topicPageId: partialPage.id, format: "markdown" },
			{ synthesisRepo },
		);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value.warnings).toEqual(["Limited source coverage."]);
		expect(result.value.content).toContain("missing from hydrated export");
		expect(result.value.content).toContain("Limited source coverage.");
		expect(result.value.content).toContain("No Evidence records are attached to this Topic Page.");
	});

	test("returns a not found error for missing Topic Page exports", async () => {
		const synthesisRepo = {
			findTopicPageById: mock(async () => ok(null)),
		} as unknown as ISynthesisRepository;

		const result = await exportKnowledgeAtlasTopicPage(
			{ topicPageId: "missing-topic-page", format: "markdown" },
			{ synthesisRepo },
		);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe("NOT_FOUND");
	});
});
