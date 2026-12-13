import { describe, expect, mock, test } from "bun:test";
import { ClaimTrustState } from "@my-second-brain/domain";
import { ok } from "@my-second-brain/shared";
import type { WorkflowDeps } from "../deps.ts";
import {
	buildSourceReadyEvent,
	executeDirectPipelineWithDeps,
	executeKnowledgeAssemblyWithDeps,
	executeTrackedKnowledgeAssemblyWithDeps,
	finalizeReaderIngestionTag,
	resolveOpenGapsForDocument,
} from "../inngest/functions/direct-pipeline.ts";

const now = new Date("2026-06-27T00:00:00Z");
const documentId = "doc-1";
const sourceProfileId = "550e8400-e29b-41d4-a716-446655440000";
const sourceText =
	"Taste is the ability to consistently make high-quality qualitative judgments where no objective metric exists.";

describe("direct document pipeline", () => {
	test("auto-approves generated highlights and continues through synthesis and topic generation", async () => {
		const deps = createWorkflowDeps();

		const result = await executeDirectPipelineWithDeps(
			{ documentId, force: true, correlationId: "corr-test" },
			deps,
		);

		expect(result.proposalId).not.toBeNull();
		expect(result.autoApproved).toBe(1);
		expect(result.highlightsCreated).toBe(1);
		expect(result.highlightStatus).toBe("created");
		expect(result.highlightError).toBeNull();
		expect(result.curatedIndexRequested).toBe(true);
		expect(result.claimsCreated).toBe(1);
		expect(result.evidenceCreated).toBe(1);
		expect(result.topicPagesCreated).toBe(1);
		expect(result.topicPagesQueued).toBe(0);
		expect(result.graphNodesUpserted).toBeGreaterThan(0);
		expect(result.graphEdgesUpserted).toBeGreaterThan(0);
		expect(result.gapsResolved).toEqual([
			"fetch_reader_html",
			"rerun_graph_extraction",
			"rerun_topic_synthesis",
		]);
		expect(deps.readwiseClient.createHighlightsBatch).toHaveBeenCalledTimes(1);
		expect(deps.readerClient.archiveDocument).toHaveBeenCalledWith(documentId);
		expect(deps.graphStore.createNodes).toHaveBeenCalledTimes(2);
		expect(deps.graphStore.createEdges).toHaveBeenCalledTimes(2);
	});

	test("continues through synthesis when generated highlights have no approvable candidates", async () => {
		const deps = createWorkflowDeps({ proposalCandidates: [] });

		const result = await executeDirectPipelineWithDeps(
			{ documentId, force: true, correlationId: "corr-test" },
			deps,
		);

		expect(result.proposalId).not.toBeNull();
		expect(result.autoApproved).toBe(0);
		expect(result.highlightsCreated).toBe(0);
		expect(result.highlightStatus).toBe("no_candidates");
		expect(result.highlightError).toBeNull();
		expect(result.curatedIndexRequested).toBe(false);
		expect(result.claimsCreated).toBe(1);
		expect(result.evidenceCreated).toBe(1);
		expect(result.topicPagesCreated).toBe(1);
		expect(result.topicPagesQueued).toBe(0);
		expect(result.graphNodesUpserted).toBeGreaterThan(0);
		expect(result.graphEdgesUpserted).toBeGreaterThan(0);
		expect(deps.readwiseClient.createHighlightsBatch).not.toHaveBeenCalled();
		expect(deps.readerClient.archiveDocument).not.toHaveBeenCalled();
	});

	test("does not regenerate published highlights or current Claims on rerun", async () => {
		const deps = createWorkflowDeps();

		const first = await executeDirectPipelineWithDeps(
			{ documentId, force: true, correlationId: "corr-first" },
			deps,
		);
		const rerun = await executeDirectPipelineWithDeps(
			{ documentId, force: true, correlationId: "corr-rerun" },
			deps,
		);

		expect(first.highlightsCreated).toBe(1);
		expect(first.claimsCreated).toBe(1);
		expect(rerun.highlightsCreated).toBe(0);
		expect(rerun.claimsCreated).toBe(0);
		expect(deps.llmClient.generateProposals).toHaveBeenCalledTimes(1);
		expect(deps.readwiseClient.createHighlightsBatch).toHaveBeenCalledTimes(1);
	});

	test("graphs imported user highlights and requests their curated index independently", async () => {
		const deps = createWorkflowDeps({ proposalCandidates: [], withImportedHighlight: true });

		const result = await executeDirectPipelineWithDeps(
			{ documentId, force: true, correlationId: "corr-imported-highlight" },
			deps,
		);

		expect(result.highlightsCreated).toBe(0);
		expect(result.userHighlightsImported).toBe(1);
		expect(result.curatedIndexRequested).toBe(true);
		expect(deps.readwiseClient.createHighlightsBatch).not.toHaveBeenCalled();

		const firstEdgeBatch = (deps.graphStore.createEdges as ReturnType<typeof mock>).mock
			.calls[0]?.[0] as Array<Record<string, unknown>>;
		expect(firstEdgeBatch).toEqual([
			expect.objectContaining({
				type: "HAS_HIGHLIGHT",
				sourceId: documentId,
				targetId: "highlight_readwise_rw-user-1",
			}),
		]);
	});

	test("does not generate system highlights from a highlights-only Readwise source", async () => {
		const deps = createWorkflowDeps({
			sourceCoverage: "highlights_only",
			withImportedHighlight: true,
		});

		const result = await executeKnowledgeAssemblyWithDeps(
			{ documentId, force: true, correlationId: "corr-highlights-only" },
			deps,
		);

		expect(result.proposalId).toBeNull();
		expect(result.highlightsCreated).toBe(0);
		expect(result.userHighlightsImported).toBe(1);
		expect(result.highlightStatus).toBe("no_candidates");
		expect(deps.documentRepo.updateStatus).toHaveBeenCalledWith(documentId, "skipped");
		expect(deps.proposalRepo.create).not.toHaveBeenCalled();
		expect(deps.readwiseClient.createHighlightsBatch).not.toHaveBeenCalled();
	});

	test("persists processing independently from curation", async () => {
		const deps = createWorkflowDeps({ sourceCoverage: "highlights_only" });

		await executeTrackedKnowledgeAssemblyWithDeps(
			{ documentId, force: true, correlationId: "corr-tracked" },
			deps,
		);

		expect(deps.documentRepo.updateProcessingStatus).toHaveBeenNthCalledWith(
			1,
			documentId,
			"processing",
		);
		expect(deps.documentRepo.updateProcessingStatus).toHaveBeenNthCalledWith(
			2,
			documentId,
			"completed",
		);
	});

	test("does not resolve graph gaps during a graph outage", async () => {
		const deps = createWorkflowDeps();
		const write = mock(async () => ({ ok: false, error: { message: "graph unavailable" } }));
		const broken = { ...deps, graphStore: { ...deps.graphStore, createNodes: write } };
		await expect(
			executeTrackedKnowledgeAssemblyWithDeps({ documentId }, broken as unknown as WorkflowDeps),
		).rejects.toThrow("graph unavailable");
		expect(deps.documentRepo.updateProcessingStatus).toHaveBeenLastCalledWith(
			documentId,
			"failed",
			expect.stringContaining("graph unavailable"),
		);
		expect(deps.gapQueueRepo.findById).not.toHaveBeenCalled();
	});
	test("resolves only matching open gaps for a document", async () => {
		const deps = createWorkflowDeps();

		const resolved = await resolveOpenGapsForDocument(
			documentId,
			new Set(["rerun_embeddings"]),
			"Raw indexing completed.",
			deps,
		);

		expect(resolved).toEqual(["rerun_embeddings"]);
		expect(deps.gapQueueRepo.updateStatus).toHaveBeenCalledTimes(1);
	});

	test("builds source-ready events for modality completion bridges", () => {
		const metadata = {
			correlationId: "corr-bridge",
			source: "workflow",
			timestamp: "2026-06-27T00:00:00.000Z",
		};

		expect(
			buildSourceReadyEvent({
				documentId,
				sourceMaterialKind: "transcript",
				modality: "audio",
				force: true,
				metadata,
			}),
		).toEqual({
			name: "pkm/source.ready_for_synthesis",
			data: {
				documentId,
				sourceMaterialKind: "transcript",
				modality: "audio",
				force: true,
				metadata,
			},
		});
	});

	test("requests canonical raw indexing for acquired audio transcripts", async () => {
		const deps = createWorkflowDeps({ proposalCandidates: [] });

		const result = await executeKnowledgeAssemblyWithDeps(
			{
				documentId,
				sourceMaterialKind: "transcript",
				modality: "audio",
				force: true,
				correlationId: "corr-audio-transcript",
			},
			deps,
		);

		expect(result.rawIndexRequested).toBe(true);
	});

	test("queues topic page continuation work beyond the direct pipeline batch cap", async () => {
		const topicLabels = Array.from({ length: 10 }, (_, index) => `Topic ${index + 1}`);
		const deps = createWorkflowDeps({ topicLabels });
		const sendTopicPageContinuationEvents = mock(async () => undefined);

		const result = await executeKnowledgeAssemblyWithDeps(
			{ documentId, force: true, correlationId: "corr-topic-continuation" },
			deps,
			{ sendTopicPageContinuationEvents },
		);

		expect(result.topicPagesCreated).toBe(8);
		expect(result.topicPagesQueued).toBe(2);
		expect(sendTopicPageContinuationEvents).toHaveBeenCalledWith([
			expect.objectContaining({
				name: "pkm/topic_page.generate_requested",
				data: expect.objectContaining({
					sourceDocumentId: documentId,
					triggeredBy: "knowledge_assembly",
					metadata: expect.objectContaining({
						correlationId: "corr-topic-continuation",
					}),
				}),
			}),
			expect.objectContaining({
				name: "pkm/topic_page.generate_requested",
				data: expect.objectContaining({
					sourceDocumentId: documentId,
					triggeredBy: "knowledge_assembly",
				}),
			}),
		]);
		expect(deps.synthesisRepo.updateTopicRefreshState).toHaveBeenCalledWith(
			expect.objectContaining({
				freshnessStatus: "stale",
				staleReason: expect.stringContaining("Queued for continuation"),
			}),
		);
	});

	test("recreates a missing Source Profile before Knowledge Assembly extraction", async () => {
		const deps = createWorkflowDeps({ missingSourceProfileInitially: true });

		const result = await executeKnowledgeAssemblyWithDeps(
			{ documentId, force: true, correlationId: "corr-source-profile-reset" },
			deps,
		);

		expect(result.claimsCreated).toBe(1);
		expect(result.evidenceCreated).toBe(1);
		expect(deps.sourceProfileRepo.upsertForDocument).toHaveBeenCalledWith(
			expect.objectContaining({ documentId }),
		);
		expect(deps.gapQueueRepo.upsertManyForSourceProfile).toHaveBeenCalledWith(
			sourceProfileId,
			expect.any(Array),
		);
	});

	test("finalizes Reader processing tags after downstream completion", async () => {
		const deps = createWorkflowDeps();

		const result = await finalizeReaderIngestionTag(documentId, "msb:manual-done", deps);

		expect(result).toEqual({
			status: "finalized",
			documentId,
			readerFinalTag: "msb:manual-done",
		});
		expect(deps.readerClient.updateDocument).toHaveBeenCalledWith(documentId, {
			tags: ["topic", "msb:manual-done"],
		});
		expect(deps.documentRepo.update).toHaveBeenCalledWith(documentId, {
			tags: { topic: "topic", "msb:manual-done": "msb:manual-done" },
		});
	});

	test("does not finalize Reader tags when a remove tag is present", async () => {
		const deps = createWorkflowDeps({ readerTags: ["topic", "msb:remove"] });

		const result = await finalizeReaderIngestionTag(documentId, "msb:manual-done", deps);

		expect(result).toEqual({
			status: "skipped",
			reason: "remove_tag_present",
			documentId,
			readerFinalTag: "msb:manual-done",
		});
		expect(deps.readerClient.updateDocument).not.toHaveBeenCalled();
	});
});

function createWorkflowDeps(
	options: {
		readonly proposalCandidates?: readonly {
			readonly text: string;
			readonly rationale: string;
			readonly confidence: number;
			readonly suggestedTags: readonly string[];
			readonly suggestedConcepts: readonly string[];
			readonly isSummary: boolean;
		}[];
		readonly topicLabels?: readonly string[];
		readonly readerTags?: readonly string[];
		readonly missingSourceProfileInitially?: boolean;
		readonly withImportedHighlight?: boolean;
		readonly sourceCoverage?: "highlights_only" | "full_book_source";
	} = {},
): WorkflowDeps {
	const document = {
		id: documentId,
		url: "https://example.com/taste",
		title: "Defining Taste",
		author: "Author",
		source: "reader",
		category: "article",
		location: "new",
		modality: "text",
		modalityMetadata: options.withImportedHighlight
			? {
					...(options.sourceCoverage !== undefined && {
						sourceCoverage: options.sourceCoverage,
					}),
					readwiseHighlights: [
						{
							id: "rw-user-1",
							text: sourceText,
							rawText: sourceText,
							note: "Remember this",
							startSec: 42,
							location: 42,
							locationType: "time_offset",
							url: "https://share.snipd.com/snip/rw-user-1",
							highlightedAt: now.toISOString(),
							tags: ["taste"],
							origin: "user_highlight",
						},
					],
				}
			: options.sourceCoverage === undefined
				? null
				: { sourceCoverage: options.sourceCoverage },
		tags: { "msb:manual-done": "msb:manual-done" },
		siteName: "Example",
		wordCount: 14,
		status: "queued",
		summary: "A source defining taste.",
		content: sourceText,
		htmlContent: `<p>${sourceText}</p>`,
		imageUrl: null,
		readingProgress: 0,
		lastError: null,
		savedAt: now,
		publishedAt: now,
		firstOpenedAt: null,
		lastOpenedAt: null,
		processedAt: null,
		createdAt: now,
		updatedAt: now,
	};

	const sourceProfile = {
		id: sourceProfileId,
		documentId,
		origin: "reader",
		completeness: "complete",
		trust: "standard",
		claimPolicy: "full_synthesis",
		availableMaterial: ["html_content", "metadata"],
		missingMaterial: [],
		highIntentSignal: false,
		privateSensitive: false,
		processingPolicy: {
			canUseForSynthesis: true,
			canUseForCreator: true,
			canUseForPublishing: true,
			autoRunnableGapTypes: [
				"fetch_reader_html",
				"rerun_embeddings",
				"rerun_enrichment",
				"rerun_graph_extraction",
				"rerun_topic_synthesis",
			],
			manualGapReasons: [],
		},
		createdAt: now,
		updatedAt: now,
	};

	const proposalStore = new Map<string, any>();
	const approvalStore = new Map<string, any>();
	const claims: any[] = [];
	const evidenceByClaimId = new Map<string, any[]>();
	const topics = new Map<string, any>();
	const gaps = [
		makeGap("gap-fetch", "fetch_reader_html"),
		makeGap("gap-enrichment", "rerun_enrichment"),
		makeGap("gap-embeddings", "rerun_embeddings"),
		makeGap("gap-graph", "rerun_graph_extraction"),
		makeGap("gap-topic", "rerun_topic_synthesis"),
	];
	let generateJsonCall = 0;
	const topicLabels = options.topicLabels ?? ["Taste"];
	const readerTags = options.readerTags ?? ["topic", "msb:processing"];
	const readerDocument = {
		...document,
		tags: Object.fromEntries(readerTags.map((tag) => [tag, tag])),
	};
	let currentSourceProfile = options.missingSourceProfileInitially ? null : sourceProfile;

	const deps = {
		documentRepo: {
			findById: mock(async () => ok(document)),
			updateStatus: mock(async () => ok(document)),
			updateProcessingStatus: mock(async () => ok(document)),
			update: mock(async () => ok(document)),
			delete: mock(async () => ok(true)),
		},
		sourceProfileRepo: {
			findById: mock(async () => ok(currentSourceProfile)),
			findByDocumentId: mock(async () => ok(currentSourceProfile)),
			upsertForDocument: mock(async (data: any) => {
				currentSourceProfile = {
					...sourceProfile,
					...data,
					id: sourceProfileId,
					createdAt: now,
					updatedAt: now,
				};
				return ok(currentSourceProfile);
			}),
			update: mock(async () => ok(currentSourceProfile ?? sourceProfile)),
		},
		gapQueueRepo: {
			findAll: mock(async (_pagination: unknown, filters?: { documentId?: string }) =>
				ok({
					items: filters?.documentId === documentId ? gaps : [],
					total: gaps.length,
					limit: 100,
					offset: 0,
					hasMore: false,
				}),
			),
			findById: mock(async (id: string) => ok(gaps.find((gap) => gap.id === id) ?? null)),
			upsertManyForSourceProfile: mock(async (profileId: string, drafts: readonly any[]) =>
				ok(
					drafts.map((draft, index) => ({
						item: {
							id: `gap-upsert-${index + 1}`,
							lastRunStatus: "not_run",
							lastRunAt: null,
							lastRunReason: null,
							runAttempts: 0,
							deferredUntil: null,
							resolvedAt: null,
							dismissedAt: null,
							createdAt: now,
							updatedAt: now,
							...draft,
							sourceProfileId: profileId,
						},
						created: true,
					})),
				),
			),
			updateStatus: mock(async (id: string, patch: { status: string }) =>
				ok({ ...gaps.find((gap) => gap.id === id), ...patch }),
			),
			createEvent: mock(async () => ok({ id: "event-1" })),
		},
		proposalRepo: {
			findById: mock(async (id: string) => ok(proposalStore.get(id) ?? null)),
			findByDocumentId: mock(async () => ok([...proposalStore.values()].at(-1) ?? null)),
			create: mock(async (data: any) => {
				proposalStore.set(data.id, data);
				return ok(data);
			}),
			updateCandidates: mock(async (id: string, candidates: readonly unknown[]) => {
				const proposal = proposalStore.get(id);
				const updated = { ...proposal, candidates };
				proposalStore.set(id, updated);
				return ok(updated);
			}),
		},
		approvalRepo: {
			findByProposalId: mock(async (proposalId: string) =>
				ok([...approvalStore.values()].filter((approval) => approval.proposalId === proposalId)),
			),
			findByDocumentId: mock(async () => ok([...approvalStore.values()])),
			create: mock(async (data: any) => {
				const approval = {
					...data,
					status: "pending",
					editedText: null,
					annotatorNotes: null,
					readwiseHighlightId: null,
					publishedAt: null,
				};
				approvalStore.set(data.id, approval);
				return ok(approval);
			}),
			approve: mock(async (id: string, editedText?: string, notes?: string) => {
				const approval = approvalStore.get(id);
				const updated = {
					...approval,
					status: editedText ? "edited" : "approved",
					editedText: editedText ?? null,
					annotatorNotes: notes ?? null,
				};
				approvalStore.set(id, updated);
				return ok(updated);
			}),
			markPublished: mock(async (id: string, readwiseHighlightId: string) => {
				const approval = approvalStore.get(id);
				const updated = { ...approval, readwiseHighlightId };
				approvalStore.set(id, updated);
				return ok(updated);
			}),
			countByStatus: mock(async () => ok({ approved: 1, edited: 0, rejected: 0, pending: 0 })),
		},
		eventRepo: {
			create: mock(async () => ok({ id: "event-1" })),
		},
		runRepo: {
			create: mock(async () => ok({ id: "run-1" })),
			start: mock(async () => ok({ id: "run-1" })),
			updateProgress: mock(async () => ok({ id: "run-1" })),
			complete: mock(async () => ok({ id: "run-1" })),
			fail: mock(async () => ok({ id: "run-1" })),
		},
		readerClient: {
			getDocument: mock(async () => ok(readerDocument)),
			updateDocument: mock(async (_id: string, input: { tags?: readonly string[] }) =>
				ok({
					...readerDocument,
					tags: Object.fromEntries((input.tags ?? []).map((tag) => [tag, tag])),
				}),
			),
			archiveDocument: mock(async () => ok(document)),
		},
		readwiseClient: {
			createHighlightsBatch: mock(async () => ok({ highlightIds: ["hl-1"], errors: [] })),
			addTags: mock(async () => ok(null)),
		},
		llmClient: {
			generateProposals: mock(async () =>
				ok({
					model: "test-model",
					candidates: options.proposalCandidates ?? [
						{
							text: sourceText,
							rationale: "Core definition.",
							confidence: 0.94,
							suggestedTags: ["taste"],
							suggestedConcepts: ["Taste"],
							isSummary: false,
						},
					],
				}),
			),
			generateJSON: mock(async (_messages: unknown, request: { readonly maxTokens?: number }) => {
				generateJsonCall++;
				if (request.maxTokens === 900) {
					return ok({
						model: "test-model",
						usage: { inputTokens: 10, outputTokens: 6, totalTokens: 16 },
						data: {
							shouldFreeze: true,
							canonicalLabel: "Taste",
							anchorRole: "superset_anchor",
							confidence: 0.9,
							rationale: "Taste is a stable broad subject for the extracted knowledge.",
							appliedRules: ["broad-scope", "evidence-backed"],
							suggestedAliases: [],
						},
					});
				}
				if (request.maxTokens === 2400) {
					return ok({
						model: "test-model",
						usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
						data: { examples: [], openQuestions: [], tensions: [] },
					});
				}
				if (request.maxTokens === 2200) {
					return ok({
						model: "test-model",
						usage: { inputTokens: 10, outputTokens: 8, totalTokens: 18 },
						data: {
							summary: "Taste is the practice of qualitative judgment.",
							keyPoints: [
								{
									text: "Taste concerns qualitative judgment.",
									claimIds: ["claim-1"],
									evidenceIds: ["evidence-1"],
								},
							],
							relatedTopics: [],
						},
					});
				}
				if (generateJsonCall === 1) {
					return ok({
						model: "test-model",
						usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 },
						data: {
							claims: [
								{
									statement: "Taste is qualitative judgment without objective metrics.",
									confidence: 0.9,
									topicLabels,
									evidence: [{ excerpt: sourceText, confidence: 0.9 }],
								},
							],
						},
					});
				}
				return ok({
					model: "test-model",
					usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
					data: { examples: [], openQuestions: [], tensions: [] },
				});
			}),
		},
		aiUsageRepo: {
			create: mock(async () => ok({ id: `usage-${generateJsonCall}` })),
		},
		synthesisRepo: {
			findTopicBySlug: mock(async (slug: string) =>
				ok([...topics.values()].find((topic) => topic.slug === slug) ?? null),
			),
			findTopicById: mock(async (id: string) => ok(topics.get(id) ?? null)),
			findTopics: mock(async () =>
				ok({
					items: [...topics.values()],
					total: topics.size,
					limit: 250,
					offset: 0,
					hasMore: false,
				}),
			),
			findTopicAliasByNormalizedLabel: mock(async () => ok(null)),
			upsertTopicAlias: mock(async (input: any) =>
				ok({
					id: "alias-1",
					confidence: 1,
					source: "owner",
					metadata: {},
					createdAt: now,
					updatedAt: now,
					...input,
				}),
			),
			upsertTopicRelation: mock(async (input: any) =>
				ok({
					id: "relation-1",
					confidence: 1,
					method: "topic_resolver_v1",
					evidence: {},
					createdAt: now,
					updatedAt: now,
					...input,
				}),
			),
			recordTopicMention: mock(async (input: any) =>
				ok({
					id: "mention-1",
					sourceProfileId: null,
					observedTopicId: null,
					confidence: 1,
					method: "topic_resolver_v1",
					metadata: {},
					createdAt: now,
					...input,
				}),
			),
			createExtraction: mock(async (items: readonly any[]) => {
				const created = items.map((item, index) => {
					const claim = {
						id: `claim-${index + 1}`,
						sourceProfileId,
						documentId,
						trustState: ClaimTrustState.Supported,
						sourceCoverage: "direct_source",
						modelId: "test-model",
						promptVersion: "claim-extraction-v1",
						metadata: {},
						createdAt: now,
						updatedAt: now,
						...item.claim,
					};
					const evidence = item.evidence.map((entry: any, evidenceIndex: number) => ({
						id: `evidence-${evidenceIndex + 1}`,
						sourceProfileId,
						documentId,
						modality: "text",
						extractionMethod: "ai_extracted",
						modelId: "test-model",
						promptVersion: "claim-extraction-v1",
						metadata: {},
						createdAt: now,
						...entry,
					}));
					claims.push(claim);
					evidenceByClaimId.set(claim.id, evidence);
					return { claim, evidence };
				});
				return ok(created);
			}),
			createInsightExtraction: mock(async () => ok([])),
			findClaims: mock(async () =>
				ok({ items: claims, total: claims.length, limit: 100, offset: 0, hasMore: false }),
			),
			findEvidenceByClaimId: mock(async (claimId: string) =>
				ok(evidenceByClaimId.get(claimId) ?? []),
			),
			findInsights: mock(async () =>
				ok({ items: [], total: 0, limit: 100, offset: 0, hasMore: false }),
			),
			findTopicResolutionLabels: mock(async (topicId: string) => {
				const topic = topics.get(topicId);
				return ok(topic === undefined ? [] : [topic.title]);
			}),
			upsertTopic: mock(async (input: any) => {
				const existing = [...topics.values()].find((topic) => topic.slug === input.slug);
				if (existing !== undefined) {
					const updated = { ...existing, ...input, updatedAt: now };
					topics.set(existing.id, updated);
					return ok(updated);
				}
				const topic = {
					id: `topic-${topics.size + 1}`,
					title: input.title,
					slug: input.slug,
					description: null,
					canonicalStatus: input.canonicalStatus ?? "candidate",
					strategicPinned: false,
					userInterestScore: 0,
					creatorRelevanceScore: 0,
					highValueScore: 0,
					highValueSignals: {},
					isHighValue: false,
					freshnessStatus: "fresh",
					staleSince: null,
					staleReason: null,
					lastRefreshAt: null,
					lastRefreshReason: null,
					nextRefreshAfter: null,
					createdAt: now,
					updatedAt: now,
				};
				topics.set(topic.id, topic);
				return ok(topic);
			}),
			updateTopicCanonicalStatus: mock(async (topicId: string, canonicalStatus: string) => {
				const topic = topics.get(topicId);
				if (topic === undefined) return ok(null);
				const updated = { ...topic, canonicalStatus, updatedAt: now };
				topics.set(topicId, updated);
				return ok(updated);
			}),
			updateTopicScoring: mock(async () => ok(null)),
			findLatestTopicPageByTopicId: mock(async () => ok(null)),
			createTopicPage: mock(async (input: any) =>
				ok({
					topic: { id: "topic-1", title: "Taste" },
					page: { id: "page-1", ...input.page },
					claims: [],
					insights: [],
				}),
			),
			updateTopicRefreshState: mock(async () => ok(null)),
		},
		vectorStore: {},
		graphStore: {
			createNodes: mock(async (inputs: readonly unknown[]) => ok(inputs)),
			createEdges: mock(async (inputs: readonly unknown[]) => ok(inputs)),
		},
		embeddingClient: {},
		rerankClient: {},
		creatorRepo: {},
		publishingPlatformAdapters: {},
		embeddingCacheRepo: { deleteByDocumentId: mock(async () => ok(0)) },
	} as unknown as WorkflowDeps;

	return deps;
}

function makeGap(id: string, gapType: string) {
	return {
		id,
		sourceProfileId,
		documentId,
		gapType,
		reason: `${gapType} can run automatically.`,
		automationSafety: "auto_runnable",
		status: "open",
		priority: 76,
		priorityFactors: {},
		automationMetadata: { resolvesMissingMaterial: [] },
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
