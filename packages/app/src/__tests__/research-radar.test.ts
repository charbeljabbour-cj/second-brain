import { describe, expect, mock, test } from "bun:test";
import { isErr, ok } from "@my-second-brain/shared";
import type {
	Claim,
	Document,
	EvidenceRecord,
	GapQueueEvent,
	GapQueueItem,
	ICreatorRepository,
	IDocumentRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
	NewDocument,
	NewGapQueueEvent,
	NewGapQueueItem,
	NewResearchRadarItem,
	NewResearchRadarTask,
	NewSourceProfile,
	NewTopic,
	ResearchRadarItem,
	ResearchRadarTask,
	SourceProfile,
	SynthesisInsight,
	Topic,
	TopicPageListItem,
} from "../ports/repositories.ts";
import {
	createGapQueueItemFromResearchRadarItem,
	createResearchRadarTask,
	createTopicFromResearchRadarItem,
	dismissResearchRadarItem,
	importResearchRadarCsv,
	ingestResearchRadarItem,
	listResearchRadarTasks,
	mapResearchRadarItem,
	saveResearchRadarItem,
} from "../use-cases/research-radar.ts";

const now = new Date("2026-06-23T00:00:00Z");
const topicId = "150e8400-e29b-41d4-a716-446655440000";
const claimId = "650e8400-e29b-41d4-a716-446655440000";
const evidenceId = "750e8400-e29b-41d4-a716-446655440000";
const openQuestionId = "950e8400-e29b-41d4-a716-446655440000";

describe("Research Radar use cases", () => {
	test("ingests mapped trends with owned Topic, Claim, and Evidence grounding", async () => {
		const deps = createDeps({
			topics: [
				makeTopicPage(
					"AI agent evaluation",
					"AI agent evaluation needs provenance and audit trails.",
				),
			],
			claims: [makeClaim("AI agent evaluation requires provenance and tool audit trails.")],
			evidenceByClaimId: new Map([
				[claimId, [makeEvidence("Agent evaluation reports include provenance and audit trails.")]],
			]),
			openQuestions: [],
		});

		const result = await ingestResearchRadarItem(
			{
				title: "AI agent evaluation benchmarks are becoming mainstream",
				summary:
					"Teams now ask for provenance, tool audit trails, and source-backed evaluation for AI agents.",
				domain: "ai",
			},
			deps,
		);

		expect(isErr(result)).toBe(false);
		if (isErr(result)) return;
		expect(result.value.mappingStatus).toBe("strong");
		expect(result.value.contentPlanningEligible).toBe(true);
		expect(result.value.topicIds).toContain(topicId);
		expect(result.value.claimIds).toContain(claimId);
		expect(result.value.evidenceIds).toContain(evidenceId);
	});

	test("keeps weakly mapped trends out of content planning", async () => {
		const deps = createDeps({
			topics: [makeTopicPage("AI forecast operations", "Model operations runbooks.")],
			claims: [],
			evidenceByClaimId: new Map(),
			openQuestions: [],
		});

		const result = await ingestResearchRadarItem(
			{
				title: "AI forecast",
				summary: "AI market updates are accelerating.",
				domain: "ai",
			},
			deps,
		);

		expect(isErr(result)).toBe(false);
		if (isErr(result)) return;
		expect(result.value.mappingStatus).toBe("weak");
		expect(result.value.contentPlanningEligible).toBe(false);
		expect(result.value.topicIds).toContain(topicId);
		expect(result.value.claimIds).toEqual([]);
	});

	test("keeps unmapped trends research-only", async () => {
		const deps = createDeps({
			topics: [],
			claims: [],
			evidenceByClaimId: new Map(),
			openQuestions: [],
		});

		const result = await ingestResearchRadarItem(
			{
				title: "Unrelated consumer hardware update",
				summary: "A device launch with no owned-knowledge overlap.",
				domain: "other_technology",
			},
			deps,
		);

		expect(isErr(result)).toBe(false);
		if (isErr(result)) return;
		expect(result.value.mappingStatus).toBe("unmapped");
		expect(result.value.contentPlanningEligible).toBe(false);
		expect(result.value.groundingSummary).toBe("No owned-knowledge grounding found.");
	});

	test("converts an unmapped trend into a learning task without enabling planning", async () => {
		const deps = createDeps({
			topics: [],
			claims: [],
			evidenceByClaimId: new Map(),
			openQuestions: [],
		});
		const created = await ingestResearchRadarItem(
			{
				title: "New AI operations pattern",
				summary: "Teams are discussing a pattern that needs owner learning first.",
				domain: "ai",
			},
			deps,
		);
		expect(isErr(created)).toBe(false);
		if (isErr(created)) return;

		const converted = await createResearchRadarTask(
			{
				itemId: created.value.id,
				taskType: "learning",
				instructions: "Study this trend and create owned claims before any draft.",
			},
			deps,
		);

		expect(isErr(converted)).toBe(false);
		if (isErr(converted)) return;
		expect(converted.value.task.taskType).toBe("learning");
		expect(converted.value.task.researchRadarItemId).toBe(created.value.id);
		expect(converted.value.item.contentPlanningEligible).toBe(false);
		expect(readConversionTypes(converted.value.item.metadata)).toContain("learning_task");

		const tasks = await listResearchRadarTasks(
			{ filters: { researchRadarItemId: created.value.id } },
			deps,
		);
		expect(isErr(tasks)).toBe(false);
		if (isErr(tasks)) return;
		expect(tasks.value.items).toHaveLength(1);
	});

	test("creates a Topic candidate from an unmapped trend but keeps planning blocked", async () => {
		const deps = createDeps({
			topics: [],
			claims: [],
			evidenceByClaimId: new Map(),
			openQuestions: [],
		});
		const created = await ingestResearchRadarItem(
			{
				title: "Agentic incident response",
				summary: "Security teams are trying agentic workflows for incident response.",
				domain: "cybersecurity",
			},
			deps,
		);
		expect(isErr(created)).toBe(false);
		if (isErr(created)) return;

		const converted = await createTopicFromResearchRadarItem(
			{
				itemId: created.value.id,
				title: "Agentic Incident Response",
				description: "Owner needs source-backed knowledge before writing about this trend.",
			},
			deps,
		);

		expect(isErr(converted)).toBe(false);
		if (isErr(converted)) return;
		expect(converted.value.topic.title).toBe("Agentic Incident Response");
		expect(converted.value.item.topicIds).toContain(converted.value.topic.id);
		expect(converted.value.item.contentPlanningEligible).toBe(false);
		expect(readConversionTypes(converted.value.item.metadata)).toContain("topic");
	});

	test("creates Gap Queue work from an unmapped trend source", async () => {
		const deps = createDeps({
			topics: [],
			claims: [],
			evidenceByClaimId: new Map(),
			openQuestions: [],
		});
		const created = await ingestResearchRadarItem(
			{
				title: "AI audit packets",
				summary: "External posts mention audit packets, but source context is missing.",
				domain: "ai",
				url: "https://example.com/audit-packets",
			},
			deps,
		);
		expect(isErr(created)).toBe(false);
		if (isErr(created)) return;

		const converted = await createGapQueueItemFromResearchRadarItem(
			{
				itemId: created.value.id,
				reason: "Collect source context for audit packets before using this trend.",
			},
			deps,
		);

		expect(isErr(converted)).toBe(false);
		if (isErr(converted)) return;
		expect(converted.value.document.id).toBe(`research-radar-${created.value.id}`);
		expect(converted.value.sourceProfile.processingPolicy.canUseForSynthesis).toBe(false);
		expect(converted.value.gapQueueItem.automationSafety).toBe("manual_required");
		expect(converted.value.gapQueueItem.automationMetadata.researchRadarItemId).toBe(
			created.value.id,
		);
		expect(converted.value.item.contentPlanningEligible).toBe(false);
		expect(readConversionTypes(converted.value.item.metadata)).toContain("gap_queue");
	});

	test("supports owner save, dismiss, and manual mapping actions", async () => {
		const deps = createDeps({
			topics: [makeTopicPage("AI agent evaluation", "AI agent evaluation provenance.")],
			claims: [makeClaim("AI agent evaluation requires provenance.")],
			evidenceByClaimId: new Map(),
			openQuestions: [makeOpenQuestion("How should teams audit AI agent tool use?")],
		});
		const created = await ingestResearchRadarItem(
			{
				title: "Low-context AI trend",
				summary: "AI updates.",
				domain: "ai",
			},
			deps,
		);
		expect(isErr(created)).toBe(false);
		if (isErr(created)) return;

		const saved = await saveResearchRadarItem({ itemId: created.value.id }, deps);
		expect(isErr(saved)).toBe(false);
		if (isErr(saved)) return;
		expect(saved.value.status).toBe("saved");

		const mapped = await mapResearchRadarItem(
			{
				itemId: saved.value.id,
				topicIds: [topicId],
				claimIds: [claimId],
				openQuestionIds: [openQuestionId],
			},
			deps,
		);
		expect(isErr(mapped)).toBe(false);
		if (isErr(mapped)) return;
		expect(mapped.value.contentPlanningEligible).toBe(true);

		const dismissed = await dismissResearchRadarItem({ itemId: mapped.value.id }, deps);
		expect(isErr(dismissed)).toBe(false);
		if (isErr(dismissed)) return;
		expect(dismissed.value.status).toBe("dismissed");
	});

	test("imports Research Radar CSV rows and reports invalid rows", async () => {
		const deps = createDeps({
			topics: [makeTopicPage("AI agent evaluation", "AI evaluation with provenance.")],
			claims: [makeClaim("AI evaluation requires provenance.")],
			evidenceByClaimId: new Map(),
			openQuestions: [],
		});

		const result = await importResearchRadarCsv(
			{
				csvText:
					"title,summary,domain\nAI evaluation,AI evaluation provenance is becoming a buyer requirement.,ai\nBad,This row has enough summary words.,finance",
			},
			deps,
		);

		expect(isErr(result)).toBe(false);
		if (isErr(result)) return;
		expect(result.value.imported).toHaveLength(1);
		expect(result.value.failures).toHaveLength(1);
		expect(result.value.failures[0]?.message).toContain("domain");
	});
});

function createDeps(input: {
	readonly topics: readonly TopicPageListItem[];
	readonly claims: readonly Claim[];
	readonly evidenceByClaimId: ReadonlyMap<string, readonly EvidenceRecord[]>;
	readonly openQuestions: readonly SynthesisInsight[];
}) {
	const items = new Map<string, ResearchRadarItem>();
	const tasks = new Map<string, ResearchRadarTask>();
	const createdTopics = new Map<string, Topic>();
	const documents = new Map<string, Document>();
	const sourceProfiles = new Map<string, SourceProfile>();
	const gapQueueItems = new Map<string, GapQueueItem>();
	const gapQueueEvents: GapQueueEvent[] = [];
	const creatorRepo = {
		createResearchRadarItem: mock(async (data: NewResearchRadarItem) => {
			const item = makeResearchRadarItem(data, `radar-${items.size + 1}`);
			items.set(item.id, item);
			return ok(item);
		}),
		findResearchRadarItemById: mock(async (id: string) => ok(items.get(id) ?? null)),
		findResearchRadarItems: mock(async () =>
			ok({
				items: [...items.values()],
				total: items.size,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
		updateResearchRadarItem: mock(async (id: string, data: Partial<ResearchRadarItem>) => {
			const existing = items.get(id);
			if (existing === undefined) return ok(null);
			const updated = { ...existing, ...data, updatedAt: now };
			items.set(id, updated);
			return ok(updated);
		}),
		createResearchRadarTask: mock(async (data: NewResearchRadarTask) => {
			const task = makeResearchRadarTask(data, `task-${tasks.size + 1}`);
			tasks.set(task.id, task);
			return ok(task);
		}),
		findResearchRadarTasks: mock(async () =>
			ok({
				items: [...tasks.values()],
				total: tasks.size,
				limit: 50,
				offset: 0,
				hasMore: false,
			}),
		),
	} as unknown as ICreatorRepository;
	const synthesisRepo = {
		upsertTopic: mock(async (data: NewTopic) => {
			const topic = makeTopicFromInput(data, `created-topic-${createdTopics.size + 1}`);
			createdTopics.set(topic.id, topic);
			return ok(topic);
		}),
		findTopicPages: mock(async () =>
			ok({
				items: input.topics,
				total: input.topics.length,
				limit: 100,
				offset: 0,
				hasMore: false,
			}),
		),
		findClaims: mock(async () =>
			ok({
				items: input.claims,
				total: input.claims.length,
				limit: 150,
				offset: 0,
				hasMore: false,
			}),
		),
		findInsights: mock(async () =>
			ok({
				items: input.openQuestions,
				total: input.openQuestions.length,
				limit: 100,
				offset: 0,
				hasMore: false,
			}),
		),
		findEvidenceByClaimId: mock(async (id: string) => ok(input.evidenceByClaimId.get(id) ?? [])),
		findTopicById: mock(async (id: string) =>
			ok(input.topics.find((item) => item.topic.id === id)?.topic ?? createdTopics.get(id) ?? null),
		),
		findClaimById: mock(async (id: string) =>
			ok(input.claims.find((claim) => claim.id === id) ?? null),
		),
	} as unknown as ISynthesisRepository;
	const documentRepo = {
		findById: mock(async (id: string) => ok(documents.get(id) ?? null)),
		create: mock(async (data: NewDocument) => {
			const document = makeDocument(data);
			documents.set(document.id, document);
			return ok(document);
		}),
		update: mock(async (id: string, data: Partial<NewDocument>) => {
			const existing = documents.get(id);
			if (existing === undefined) return ok(null);
			const updated = { ...existing, ...data, updatedAt: now };
			documents.set(id, updated);
			return ok(updated);
		}),
	} as unknown as IDocumentRepository;
	const sourceProfileRepo = {
		upsertForDocument: mock(async (data: NewSourceProfile) => {
			const profile = makeSourceProfile(
				data,
				sourceProfiles.get(data.documentId)?.id ?? `source-profile-${sourceProfiles.size + 1}`,
			);
			sourceProfiles.set(data.documentId, profile);
			return ok(profile);
		}),
	} as unknown as ISourceProfileRepository;
	const gapQueueRepo = {
		upsertManyForSourceProfile: mock(
			async (_sourceProfileId: string, drafts: readonly NewGapQueueItem[]) => {
				const results = drafts.map((draft) => {
					const existing = [...gapQueueItems.values()].find(
						(item) =>
							item.sourceProfileId === draft.sourceProfileId &&
							item.gapType === draft.gapType &&
							item.reason === draft.reason,
					);
					if (existing !== undefined) return { item: existing, created: false };
					const item = makeGapQueueItem(draft, `gap-${gapQueueItems.size + 1}`);
					gapQueueItems.set(item.id, item);
					return { item, created: true };
				});
				return ok(results);
			},
		),
		createEvent: mock(async (data: NewGapQueueEvent) => {
			const event = makeGapQueueEvent(data, `gap-event-${gapQueueEvents.length + 1}`);
			gapQueueEvents.push(event);
			return ok(event);
		}),
	} as unknown as IGapQueueRepository;
	return { creatorRepo, synthesisRepo, documentRepo, sourceProfileRepo, gapQueueRepo };
}

function makeResearchRadarItem(data: NewResearchRadarItem, id: string): ResearchRadarItem {
	return {
		id,
		source: data.source ?? "manual",
		status: data.status ?? "new",
		domain: data.domain,
		title: data.title,
		summary: data.summary,
		url: data.url ?? null,
		observedAt: data.observedAt ?? now,
		topicIds: data.topicIds ?? [],
		claimIds: data.claimIds ?? [],
		evidenceIds: data.evidenceIds ?? [],
		openQuestionIds: data.openQuestionIds ?? [],
		mappingStatus: data.mappingStatus ?? "unmapped",
		mappingConfidence: data.mappingConfidence ?? 0,
		contentPlanningEligible: data.contentPlanningEligible ?? false,
		groundingSummary: data.groundingSummary ?? "",
		ownerNote: data.ownerNote ?? null,
		metadata: data.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function makeResearchRadarTask(data: NewResearchRadarTask, id: string): ResearchRadarTask {
	return {
		id,
		researchRadarItemId: data.researchRadarItemId,
		taskType: data.taskType,
		status: data.status ?? "open",
		title: data.title,
		instructions: data.instructions,
		topicId: data.topicId ?? null,
		gapQueueItemId: data.gapQueueItemId ?? null,
		metadata: data.metadata ?? {},
		createdAt: now,
		updatedAt: now,
	};
}

function makeTopicFromInput(data: NewTopic, id: string): Topic {
	return {
		id,
		title: data.title,
		slug: data.slug,
		description: data.description ?? null,
		strategicPinned: data.strategicPinned ?? false,
		userInterestScore: data.userInterestScore ?? 0,
		creatorRelevanceScore: data.creatorRelevanceScore ?? 0,
		highValueScore: data.highValueScore ?? 0,
		highValueSignals: data.highValueSignals ?? {
			sourceDensity: 0,
			userInterest: 0,
			freshness: 0,
			creatorRelevance: 0,
			strategicPin: false,
		},
		isHighValue: data.isHighValue ?? false,
		freshnessStatus: data.freshnessStatus ?? "fresh",
		staleSince: data.staleSince ?? null,
		staleReason: data.staleReason ?? null,
		lastRefreshAt: data.lastRefreshAt ?? null,
		lastRefreshReason: data.lastRefreshReason ?? null,
		nextRefreshAfter: data.nextRefreshAfter ?? null,
		createdAt: now,
		updatedAt: now,
	};
}

function makeDocument(data: NewDocument): Document {
	return {
		id: data.id,
		url: data.url,
		title: data.title,
		author: data.author ?? null,
		source: data.source ?? null,
		category: data.category,
		location: data.location,
		modality: data.modality ?? "text",
		modalityMetadata: data.modalityMetadata ?? null,
		tags: data.tags ?? {},
		siteName: data.siteName ?? null,
		wordCount: data.wordCount ?? null,
		status: "queued",
		summary: data.summary ?? null,
		content: data.content ?? null,
		htmlContent: data.htmlContent ?? null,
		imageUrl: data.imageUrl ?? null,
		readingProgress: data.readingProgress ?? 0,
		lastError: null,
		savedAt: data.savedAt,
		publishedAt: data.publishedAt ?? null,
		firstOpenedAt: data.firstOpenedAt ?? null,
		lastOpenedAt: data.lastOpenedAt ?? null,
		processedAt: null,
		createdAt: now,
		updatedAt: now,
	};
}

function makeSourceProfile(data: NewSourceProfile, id: string): SourceProfile {
	return {
		id,
		documentId: data.documentId,
		origin: data.origin,
		completeness: data.completeness,
		trust: data.trust,
		claimPolicy: data.claimPolicy,
		availableMaterial: data.availableMaterial,
		missingMaterial: data.missingMaterial,
		highIntentSignal: data.highIntentSignal,
		privateSensitive: data.privateSensitive,
		processingPolicy: data.processingPolicy,
		createdAt: now,
		updatedAt: now,
	};
}

function makeGapQueueItem(data: NewGapQueueItem, id: string): GapQueueItem {
	return {
		id,
		sourceProfileId: data.sourceProfileId,
		documentId: data.documentId,
		gapType: data.gapType,
		reason: data.reason,
		automationSafety: data.automationSafety,
		status: "open",
		priority: data.priority,
		priorityFactors: data.priorityFactors,
		automationMetadata: data.automationMetadata,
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
}

function makeGapQueueEvent(data: NewGapQueueEvent, id: string): GapQueueEvent {
	return {
		id,
		gapQueueItemId: data.gapQueueItemId,
		eventType: data.eventType,
		fromStatus: data.fromStatus ?? null,
		toStatus: data.toStatus ?? null,
		reason: data.reason,
		metadata: data.metadata ?? {},
		createdAt: now,
	};
}

function readConversionTypes(metadata: Record<string, unknown>): readonly string[] {
	const conversions = metadata["researchRadarConversions"];
	if (!Array.isArray(conversions)) return [];
	return conversions
		.map((conversion) =>
			typeof conversion === "object" && conversion !== null && "type" in conversion
				? conversion.type
				: null,
		)
		.filter((type): type is string => typeof type === "string");
}

function makeTopicPage(title: string, summary: string): TopicPageListItem {
	return {
		topic: {
			id: topicId,
			title,
			slug: title.toLowerCase().replace(/\s+/g, "-"),
			description: summary,
			strategicPinned: false,
			userInterestScore: 0.7,
			creatorRelevanceScore: 0.7,
			highValueScore: 0.7,
			highValueSignals: {
				sourceDensity: 0.7,
				userInterest: 0.7,
				freshness: 0.7,
				creatorRelevance: 0.7,
				strategicPin: false,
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
		},
		page: {
			id: "250e8400-e29b-41d4-a716-446655440000",
			topicId,
			version: 1,
			title,
			summary,
			structuredContent: {
				summary,
				keyPoints: [],
				exampleIds: [],
				openQuestionIds: [],
				tensionIds: [],
			},
			renderedMarkdown: `# ${title}\n\n${summary}`,
			sourceQualityStatus: {
				status: "sufficient",
				reasons: [],
				claimCount: 1,
				evidenceCount: 1,
				openQuestionCount: 0,
			},
			modelId: "test-model",
			promptVersion: "topic-page-v1",
			generationTrigger: "on_demand",
			refreshReason: "Generated on demand.",
			previousPageId: null,
			generationInputHash: "hash",
			generatedAt: now,
			createdAt: now,
		},
	};
}

function makeClaim(statement: string): Claim {
	return {
		id: claimId,
		sourceProfileId: "source-1",
		documentId: "doc-1",
		statement,
		trustState: "supported",
		confidence: 0.8,
		sourceCoverage: makeSourceCoverage(1),
		modelId: "test-model",
		promptVersion: "claims-v1",
		metadata: {},
		createdAt: now,
		updatedAt: now,
	};
}

function makeEvidence(excerpt: string): EvidenceRecord {
	return {
		id: evidenceId,
		sourceProfileId: "source-1",
		documentId: "doc-1",
		modality: "text",
		excerpt,
		location: { kind: "text", startOffset: 0, endOffset: excerpt.length },
		extractionMethod: "ai_extracted",
		confidence: 0.8,
		modelId: "test-model",
		promptVersion: "evidence-v1",
		metadata: {},
		createdAt: now,
	};
}

function makeOpenQuestion(text: string): SynthesisInsight {
	return {
		id: openQuestionId,
		insightType: "open_question",
		sourceProfileId: "source-1",
		documentId: "doc-1",
		text,
		topicLabels: ["AI"],
		confidence: 0.8,
		sourceCoverage: makeSourceCoverage(1),
		modelId: "test-model",
		promptVersion: "insight-v1",
		tensionKind: null,
		frameA: null,
		frameB: null,
		openQuestionStatus: "open",
		metadata: {},
		createdAt: now,
		updatedAt: now,
	};
}

function makeSourceCoverage(evidenceCount: number) {
	return {
		sourceProfileId: "source-1",
		completeness: "complete" as const,
		claimPolicy: "full_synthesis" as const,
		trust: "standard" as const,
		availableMaterial: ["text_content"],
		missingMaterial: [],
		evidenceCount,
		weakened: false,
	};
}
