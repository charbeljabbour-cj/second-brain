import { describe, expect, mock, test } from "bun:test";
import { ok } from "@my-second-brain/shared";
import { appRouter } from "../routers/app.ts";
import type { Dependencies, TRPCContext } from "../trpc/context.ts";
import { createCallerFactory } from "../trpc/trpc.ts";

const now = new Date("2026-06-22T00:00:00Z");

const sourceProfile = {
	id: "source-profile-1",
	documentId: "doc-1",
	origin: "reader" as const,
	completeness: "complete" as const,
	trust: "standard" as const,
	claimPolicy: "full_synthesis" as const,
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

const document = {
	id: "doc-1",
	url: "https://example.com/source",
	title: "Atlas Source",
	author: null,
	source: "example.com",
	category: "article" as const,
	location: "new" as const,
	modality: "text" as const,
	modalityMetadata: null,
	tags: {},
	siteName: "Example",
	wordCount: 900,
	status: "queued" as const,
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

const claim = {
	id: "claim-1",
	sourceProfileId: sourceProfile.id,
	documentId: document.id,
	statement: "Evidence-backed synthesis needs readable navigation.",
	trustState: "supported" as const,
	confidence: 0.93,
	sourceCoverage: {
		sourceProfileId: sourceProfile.id,
		completeness: "complete" as const,
		claimPolicy: "full_synthesis" as const,
		trust: "standard" as const,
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

const evidence = {
	id: "evidence-1",
	sourceProfileId: sourceProfile.id,
	documentId: document.id,
	modality: "text" as const,
	excerpt: "Evidence-backed synthesis needs readable navigation.",
	location: {
		kind: "text_offset" as const,
		charStart: 0,
		charEnd: 52,
	},
	extractionMethod: "ai_extracted" as const,
	confidence: 0.95,
	modelId: "test-model",
	promptVersion: "claim-extraction-v1",
	metadata: {},
	createdAt: now,
};

const topic = {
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
	freshnessStatus: "fresh" as const,
	staleSince: null,
	staleReason: null,
	lastRefreshAt: now,
	lastRefreshReason: "Generated on demand.",
	nextRefreshAfter: null,
	createdAt: now,
	updatedAt: now,
};

const topicPage = {
	id: "250e8400-e29b-41d4-a716-446655440013",
	topicId: topic.id,
	version: 1,
	title: topic.title,
	summary: "The atlas is a reading surface for evidence-backed synthesis.",
	structuredContent: {
		summary: "The atlas is a reading surface for evidence-backed synthesis.",
		keyPoints: [{ text: claim.statement, claimIds: [claim.id], evidenceIds: [evidence.id] }],
		exampleIds: [],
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
	generationTrigger: "on_demand" as const,
	refreshReason: "Generated on demand.",
	previousPageId: null,
	generationInputHash: "hash",
	generatedAt: now,
	createdAt: now,
};

const gap = {
	id: "gap-1",
	sourceProfileId: sourceProfile.id,
	documentId: document.id,
	gapType: "fetch_reader_html",
	reason: "Fetch original source HTML for stronger source context.",
	automationSafety: "auto_runnable" as const,
	status: "open" as const,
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
	lastRunStatus: "not_run" as const,
	lastRunAt: null,
	lastRunReason: null,
	runAttempts: 0,
	deferredUntil: null,
	resolvedAt: null,
	dismissedAt: null,
	createdAt: now,
	updatedAt: now,
};

interface CreateCallerOptions {
	readonly topicPageFound?: boolean;
}

function createCaller(options: CreateCallerOptions = {}) {
	const findById = mock(async () => ok(document));
	const findByDocumentId = mock(async () => ok(sourceProfile));
	const findAll = mock(async () =>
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
			items: [],
			total: 0,
			limit: 100,
			offset: 0,
			hasMore: false,
		}),
	);
	const findEvidenceByClaimId = mock(async () => ok([evidence]));
	const findEvidenceByInsightId = mock(async () => ok([]));
	const findClaimIdsByInsightId = mock(async () => ok([]));
	const findTopicPages = mock(async () =>
		ok({
			items: [{ topic, page: topicPage }],
			total: 1,
			limit: 50,
			offset: 0,
			hasMore: false,
		}),
	);
	const findTopicPageById = mock(async () => {
		if (options.topicPageFound === false) return ok(null);
		return ok({ topic, page: topicPage, claims: [{ claim, evidence: [evidence] }], insights: [] });
	});
	const deps = {
		documentRepo: { findById },
		sourceProfileRepo: { findByDocumentId },
		gapQueueRepo: { findAll },
		synthesisRepo: {
			findClaims,
			findInsights,
			findEvidenceByClaimId,
			findEvidenceByInsightId,
			findClaimIdsByInsightId,
			findTopicPages,
			findTopicPageById,
		},
	} as unknown as Dependencies;
	const ctx: TRPCContext = {
		deps,
		request: {
			requestId: "test-request",
			timestamp: now,
			ip: null,
			userAgent: null,
		},
		auth: {
			authenticated: true,
			source: "hmac",
		},
	};
	return { caller: createCallerFactory(appRouter)(ctx), findById, findAll, findTopicPageById };
}

describe("knowledgeAtlas router", () => {
	test("returns a composed Source Page for the atlas reader", async () => {
		const { caller, findById, findAll } = createCaller();

		const result = await caller.knowledgeAtlas.sourcePage({ documentId: " doc-1 " });

		expect(result.document.id).toBe("doc-1");
		expect(result.sourceProfile?.claimPolicy).toBe("full_synthesis");
		expect(result.gaps).toHaveLength(1);
		expect(result.claims[0]?.evidence[0]?.excerpt).toContain("readable navigation");
		expect(result.relatedTopicPages[0]?.topic.title).toBe("Knowledge Atlas");
		expect(findById).toHaveBeenCalledWith("doc-1");
		expect(findAll).toHaveBeenCalledWith(
			{ limit: 100, offset: 0 },
			{ documentId: "doc-1", status: ["open", "deferred"] },
		);
	});

	test("exports a Topic Page through the atlas router", async () => {
		const { caller, findTopicPageById } = createCaller();

		const result = await caller.knowledgeAtlas.exportTopicPage({
			topicPageId: topicPage.id,
			format: "html",
			baseUrl: "https://brain.example",
		});

		expect(result.filename).toBe("knowledge-atlas-topic-page-v1.html");
		expect(result.contentType).toBe("text/html; charset=utf-8");
		expect(result.content).toContain("<h1>Knowledge Atlas</h1>");
		expect(result.content).toContain("https://brain.example/documents/doc-1");
		expect(findTopicPageById).toHaveBeenCalledWith(topicPage.id);
	});

	test("surfaces missing Topic Page export failures", async () => {
		const { caller } = createCaller({ topicPageFound: false });

		let message = "";
		try {
			await caller.knowledgeAtlas.exportTopicPage({
				topicPageId: topicPage.id,
				format: "markdown",
			});
		} catch (error) {
			message = error instanceof Error ? error.message : String(error);
		}

		expect(message).toContain("Topic Page not found.");
	});
});
