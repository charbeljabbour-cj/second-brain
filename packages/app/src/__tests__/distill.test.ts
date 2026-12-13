import { describe, expect, mock, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared";
import type { ILLMClient, ProposalGenerationInput } from "../ports/llm.ts";
import type { IReaderClient, ReaderDocument } from "../ports/reader.ts";
import type { IReadwiseClient } from "../ports/readwise.ts";
import type {
	Approval,
	Document,
	IApprovalRepository,
	IDocumentRepository,
	IEventRepository,
	IProposalRepository,
	Proposal,
	ProposalCandidate,
} from "../ports/repositories.ts";
import {
	type DistillDeps,
	commitHighlights,
	processApprovals,
	proposeHighlights,
	skipDocument,
} from "../use-cases/distill.ts";

// =============================================================================
// Mock Data
// =============================================================================

const mockDoc: Document = {
	id: "doc-1",
	url: "https://example.com/article",
	title: "Test Article",
	author: "Test Author",
	source: "example.com",
	category: "article",
	location: "new",
	modality: "text",
	modalityMetadata: null,
	tags: {},
	siteName: "Example",
	wordCount: 1000,
	status: "queued",
	summary: "A test summary",
	content: "This is the article content with some interesting insights about testing software.",
	htmlContent: null,
	imageUrl: null,
	readingProgress: 0,
	lastError: null,
	savedAt: new Date("2024-01-01"),
	publishedAt: new Date("2024-01-01"),
	firstOpenedAt: null,
	lastOpenedAt: null,
	processedAt: null,
	createdAt: new Date("2024-01-01"),
	updatedAt: new Date("2024-01-02"),
};

const mockCandidate: ProposalCandidate = {
	index: 0,
	text: "interesting insights about testing",
	charStart: 40,
	charEnd: 74,
	textHash: "abc123",
	rationale: "Good insight",
	confidence: 0.85,
	suggestedTags: ["testing"],
	suggestedConcepts: ["software testing"],
	isSummary: false,
	status: "pending",
};

const mockProposal: Proposal = {
	id: "prop-1",
	documentId: "doc-1",
	candidates: [mockCandidate],
	modelId: "gpt-4",
	promptVersion: "distiller_v1",
	expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
	createdAt: new Date(),
};

const mockApproval: Approval = {
	id: "appr-1",
	documentId: "doc-1",
	proposalId: "prop-1",
	candidateIndex: 0,
	originalText: "interesting insights about testing",
	editedText: null,
	status: "approved",
	annotatorNotes: null,
	readwiseHighlightId: null,
	decidedAt: new Date(),
	publishedAt: null,
	createdAt: new Date(),
};

const awaitingApprovalStatus = "awaiting_approval" as const;

// =============================================================================
// Mock Factories
// =============================================================================

function createMockLLMClient(): ILLMClient {
	return {
		generateProposals: mock((_input: ProposalGenerationInput) =>
			Promise.resolve(
				ok({
					candidates: [
						{
							text: "interesting insights about testing",
							rationale: "Good insight",
							confidence: 0.85,
							suggestedTags: ["testing"],
							suggestedConcepts: ["software testing"],
							isSummary: false,
						},
					],
					model: "gpt-4",
					suggestedTags: ["testing"],
					usage: { promptTokens: 50, completionTokens: 100, totalTokens: 150 },
				}),
			),
		),
		generateAnswer: mock(() =>
			Promise.resolve(
				ok({
					answer: "This is an answer",
					citations: [],
					followUpQuestions: [],
					confidence: 0.9,
					model: "gpt-4",
					usage: { promptTokens: 50, completionTokens: 100, totalTokens: 150 },
				}),
			),
		),
		generate: mock(() =>
			Promise.resolve(
				ok({
					content: "Generated content",
					model: "gpt-4",
					finishReason: "stop" as const,
					usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
				}),
			),
		),
		generateJSON: mock(() =>
			Promise.resolve(
				ok({
					data: {} as Record<string, unknown>,
					model: "gpt-4",
					finishReason: "stop" as const,
					usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
				}),
			),
		) as ILLMClient["generateJSON"],
	};
}

function createMockReadwiseClient(): IReadwiseClient {
	return {
		createHighlight: mock(() =>
			Promise.resolve(
				ok({
					id: "hl-1",
					text: "highlighted text",
					title: "Test",
					author: null,
					sourceUrl: null,
					sourceType: null,
					category: null,
					note: null,
					location: null,
					locationType: null,
					highlightUrl: null,
					highlightedAt: null,
					createdAt: new Date(),
					updatedAt: new Date(),
					tags: [],
					bookId: null,
				}),
			),
		),
		createHighlightsBatch: mock(() =>
			Promise.resolve(
				ok({
					highlightIds: ["hl-1"],
					errors: [],
				}),
			),
		),
		listHighlights: mock(() =>
			Promise.resolve(
				ok({
					highlights: [],
					count: 0,
					next: null,
					previous: null,
				}),
			),
		),
		getHighlight: mock(() => Promise.resolve(ok(null))),
		updateHighlight: mock(() =>
			Promise.resolve(
				ok({
					id: "hl-1",
					text: "updated",
					title: null,
					author: null,
					sourceUrl: null,
					sourceType: null,
					category: null,
					note: null,
					location: null,
					locationType: null,
					highlightUrl: null,
					highlightedAt: null,
					createdAt: new Date(),
					updatedAt: new Date(),
					tags: [],
					bookId: null,
				}),
			),
		),
		deleteHighlight: mock(() => Promise.resolve(ok(true))),
		addTags: mock(() =>
			Promise.resolve(
				ok({
					id: "hl-1",
					text: "text",
					title: null,
					author: null,
					sourceUrl: null,
					sourceType: null,
					category: null,
					note: null,
					location: null,
					locationType: null,
					highlightUrl: null,
					highlightedAt: null,
					createdAt: new Date(),
					updatedAt: new Date(),
					tags: [],
					bookId: null,
				}),
			),
		),
		fetchAllHighlights: mock(() => Promise.resolve(ok([]))),
	};
}

function createMockDocumentRepo(): IDocumentRepository {
	return {
		findById: mock(() => Promise.resolve(ok(mockDoc))),
		findAll: mock(() =>
			Promise.resolve(
				ok({
					items: [mockDoc],
					total: 1,
					limit: 10,
					offset: 0,
					hasMore: false,
				}),
			),
		),
		findByStatus: mock(() =>
			Promise.resolve(
				ok({
					items: [],
					total: 0,
					limit: 10,
					offset: 0,
					hasMore: false,
				}),
			),
		),
		findQueued: mock(() => Promise.resolve(ok([]))),
		create: mock(() => Promise.resolve(ok(mockDoc))),
		createMany: mock(() => Promise.resolve(ok([mockDoc]))),
		update: mock(() => Promise.resolve(ok(mockDoc))),
		updateStatus: mock(() => Promise.resolve(ok(mockDoc))),
		updateModalityMetadata: mock(() => Promise.resolve(ok(mockDoc))),
		delete: mock(() => Promise.resolve(ok(true))),
		countByStatus: mock(() =>
			Promise.resolve(
				ok({
					queued: 0,
					proposing: 0,
					[awaitingApprovalStatus]: 0,
					committed: 0,
					skipped: 0,
					error: 0,
				}),
			),
		),
	};
}

function createMockProposalRepo(): IProposalRepository {
	return {
		findById: mock(() => Promise.resolve(ok(mockProposal))),
		findByDocumentId: mock(() => Promise.resolve(ok(mockProposal))),
		findAll: mock(() =>
			Promise.resolve(
				ok({
					items: [mockProposal],
					total: 1,
					limit: 10,
					offset: 0,
					hasMore: false,
				}),
			),
		),
		create: mock(() => Promise.resolve(ok(mockProposal))),
		update: mock(() => Promise.resolve(ok(mockProposal))),
		updateCandidates: mock(() => Promise.resolve(ok(mockProposal))),
		delete: mock(() => Promise.resolve(ok(true))),
		deleteExpired: mock(() => Promise.resolve(ok(0))),
	};
}

function createMockApprovalRepo(): IApprovalRepository {
	return {
		findById: mock(() => Promise.resolve(ok(mockApproval))),
		findByProposalId: mock(() => Promise.resolve(ok([mockApproval]))),
		findByDocumentId: mock(() => Promise.resolve(ok([mockApproval]))),
		findPendingByDocumentId: mock(() => Promise.resolve(ok([]))),
		findAll: mock(() =>
			Promise.resolve(
				ok({
					items: [mockApproval],
					total: 1,
					limit: 10,
					offset: 0,
					hasMore: false,
				}),
			),
		),
		create: mock(() => Promise.resolve(ok(mockApproval))),
		createMany: mock(() => Promise.resolve(ok([mockApproval]))),
		update: mock(() => Promise.resolve(ok(mockApproval))),
		approve: mock(() => Promise.resolve(ok(mockApproval))),
		reject: mock(() => Promise.resolve(ok({ ...mockApproval, status: "rejected" as const }))),
		markPublished: mock(() =>
			Promise.resolve(ok({ ...mockApproval, readwiseHighlightId: "hl-1" })),
		),
		delete: mock(() => Promise.resolve(ok(true))),
		countByStatus: mock(() =>
			Promise.resolve(
				ok({
					pending: 0,
					approved: 1,
					rejected: 0,
					edited: 0,
				}),
			),
		),
	};
}

function createMockEventRepo(): IEventRepository {
	return {
		findById: mock(() => Promise.resolve(ok(null))),
		findByCorrelationId: mock(() => Promise.resolve(ok([]))),
		findUnprocessed: mock(() => Promise.resolve(ok([]))),
		create: mock(() =>
			Promise.resolve(
				ok({
					id: "event-1",
					type: "proposals_generated" as const,
					payload: {},
					correlationId: null,
					causationId: null,
					processedAt: null,
					createdAt: new Date(),
				}),
			),
		),
		createMany: mock(() => Promise.resolve(ok([]))),
		markProcessed: mock(() => Promise.resolve(ok(null))),
		delete: mock(() => Promise.resolve(ok(true))),
	};
}

function createMockReaderClient(): IReaderClient {
	return {
		listDocuments: mock(() => Promise.resolve(ok({ documents: [], nextCursor: null, count: 0 }))),
		fetchAllDocuments: mock(() => Promise.resolve(ok([]))),
		getDocument: mock(() => Promise.resolve(ok(null))),
		updateDocument: mock(() => Promise.resolve(ok({ ...mockDoc } as ReaderDocument))),
		archiveDocument: mock(() =>
			Promise.resolve(ok({ ...mockDoc, location: "archive" } as ReaderDocument)),
		),
		deleteDocument: mock(() => Promise.resolve(ok(true))),
	};
}

function createMockGraphStore() {
	return {
		createNodes: mock((inputs) => Promise.resolve(ok(inputs))),
		createEdges: mock((inputs) => Promise.resolve(ok(inputs))),
	};
}

function createDeps(): DistillDeps {
	return {
		llmClient: createMockLLMClient(),
		readwiseClient: createMockReadwiseClient(),
		readerClient: createMockReaderClient(),
		documentRepo: createMockDocumentRepo(),
		proposalRepo: createMockProposalRepo(),
		approvalRepo: createMockApprovalRepo(),
		eventRepo: createMockEventRepo(),
	};
}

// =============================================================================
// Tests
// =============================================================================

describe("proposeHighlights", () => {
	test("generates proposals for a document", async () => {
		const deps = createDeps();

		const result = await proposeHighlights("doc-1", deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.documentId).toBe("doc-1");
			expect(result.value.validCandidates).toBeGreaterThan(0);
		}

		expect(deps.documentRepo.findById).toHaveBeenCalledWith("doc-1");
		expect(deps.llmClient.generateProposals).toHaveBeenCalled();
		expect(deps.proposalRepo.create).toHaveBeenCalled();
	});

	test("creates a skipped zero-candidate proposal when generated highlights are not verbatim", async () => {
		const deps = createDeps();
		(deps.llmClient.generateProposals as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(
				ok({
					candidates: [
						{
							text: "This generated sentence does not exist in the source document.",
							rationale: "Looks useful but is not verbatim",
							confidence: 0.75,
							suggestedTags: ["testing"],
							suggestedConcepts: ["software testing"],
							isSummary: false,
						},
					],
					model: "gpt-4",
				}),
			),
		);

		const result = await proposeHighlights("doc-1", deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.candidates).toHaveLength(0);
			expect(result.value.validCandidates).toBe(0);
			expect(result.value.invalidCandidates).toBe(1);
		}

		expect(deps.proposalRepo.create).toHaveBeenCalledWith(
			expect.objectContaining({
				documentId: "doc-1",
				candidates: [],
			}),
		);
		expect(deps.documentRepo.updateStatus).toHaveBeenLastCalledWith("doc-1", "skipped");
		expect(deps.eventRepo.create).toHaveBeenCalledWith(
			expect.objectContaining({
				type: "proposals_generated",
				payload: expect.objectContaining({
					documentId: "doc-1",
					candidateCount: 0,
				}),
			}),
		);
	});

	test("accepts non-verbatim generated highlights for transcript-based documents", async () => {
		for (const modality of ["audio", "video"] as const) {
			const deps = createDeps();
			const transcriptDoc = {
				...mockDoc,
				id: `doc-${modality}`,
				modality,
				category: modality === "video" ? ("video" as const) : mockDoc.category,
				content: "Before the cloud, building was a lot morecapital-intensive.",
			};
			(deps.documentRepo.findById as ReturnType<typeof mock>).mockReturnValue(
				Promise.resolve(ok(transcriptDoc)),
			);
			(deps.llmClient.generateProposals as ReturnType<typeof mock>).mockReturnValue(
				Promise.resolve(
					ok({
						candidates: [
							{
								text: "Before the cloud, building was a lot more capital-intensive.",
								rationale: "Transcript spacing was normalized by the model",
								confidence: 0.82,
								suggestedTags: ["cloud"],
								suggestedConcepts: ["cloud computing"],
								isSummary: false,
							},
						],
						model: "gpt-4",
						suggestedTags: ["cloud"],
						usage: { promptTokens: 50, completionTokens: 100, totalTokens: 150 },
					}),
				),
			);

			const result = await proposeHighlights(transcriptDoc.id, deps);

			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.value.validCandidates).toBe(1);
				expect(result.value.invalidCandidates).toBe(0);
				expect(result.value.candidates[0]).toMatchObject({
					text: "Before the cloud, building was a lot more capital-intensive.",
					charStart: 0,
					charEnd: 0,
				});
			}
			expect(deps.documentRepo.updateStatus).toHaveBeenLastCalledWith(
				transcriptDoc.id,
				"awaiting_approval",
			);
		}
	});

	test("returns error when document not found", async () => {
		const deps = createDeps();
		(deps.documentRepo.findById as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok(null)),
		);

		const result = await proposeHighlights("nonexistent", deps);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("DOCUMENT_NOT_FOUND");
		}
	});

	test("returns error when document has no content", async () => {
		const deps = createDeps();
		const emptyDoc = { ...mockDoc, content: null, htmlContent: null };
		(deps.documentRepo.findById as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok(emptyDoc)),
		);

		const result = await proposeHighlights("doc-1", deps);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("DISTILL_VALIDATION_ERROR");
		}
	});
});

describe("processApprovals", () => {
	test("approves candidates", async () => {
		const deps = createDeps();

		const result = await processApprovals(
			"prop-1",
			[{ candidateIndex: 0, action: "approve" }],
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toHaveLength(1);
			expect(result.value[0]?.status).toBe("approved");
		}

		expect(deps.approvalRepo.approve).toHaveBeenCalled();
	});

	test("rejects candidates", async () => {
		const deps = createDeps();

		const result = await processApprovals(
			"prop-1",
			[{ candidateIndex: 0, action: "reject", notes: "Not relevant" }],
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value[0]?.status).toBe("rejected");
		}

		expect(deps.approvalRepo.reject).toHaveBeenCalled();
	});

	test("allows non-verbatim edited text for transcript-based documents", async () => {
		const deps = createDeps();
		(deps.documentRepo.findById as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(
				ok({
					...mockDoc,
					modality: "video" as const,
					category: "video" as const,
					content: "Before the cloud, building was a lot morecapital-intensive.",
				}),
			),
		);

		const result = await processApprovals(
			"prop-1",
			[
				{
					candidateIndex: 0,
					action: "edit",
					editedText: "Before the cloud, building was a lot more capital-intensive.",
				},
			],
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value[0]?.status).toBe("edited");
		}
		expect(deps.approvalRepo.approve).toHaveBeenCalledWith(
			"appr-1",
			"Before the cloud, building was a lot more capital-intensive.",
			undefined,
		);
	});

	test("returns error when proposal not found", async () => {
		const deps = createDeps();
		(deps.proposalRepo.findById as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok(null)),
		);

		const result = await processApprovals(
			"nonexistent",
			[{ candidateIndex: 0, action: "approve" }],
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("PROPOSAL_NOT_FOUND");
		}
	});

	test("returns error for invalid candidate index", async () => {
		const deps = createDeps();

		const result = await processApprovals(
			"prop-1",
			[{ candidateIndex: 999, action: "approve" }],
			deps,
		);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("DISTILL_VALIDATION_ERROR");
		}
	});

	test("reuses an approved highlight from an earlier proposal", async () => {
		const deps = createDeps();
		(deps.approvalRepo.findByProposalId as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok([])),
		);
		(deps.approvalRepo.findByDocumentId as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok([{ ...mockApproval, proposalId: "older-proposal" }])),
		);

		const result = await processApprovals(
			"prop-1",
			[{ candidateIndex: 0, action: "approve" }],
			deps,
		);

		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value[0]?.approvalId).toBe("appr-1");
		expect(deps.approvalRepo.create).not.toHaveBeenCalled();
	});
});

describe("commitHighlights", () => {
	test("commits approved highlights to Readwise and archives Reader document", async () => {
		const deps = createDeps();

		const result = await commitHighlights("doc-1", deps);

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.documentId).toBe("doc-1");
			expect(result.value.highlightsCreated).toBeGreaterThan(0);
			expect(result.value.archived).toBe(true);
		}

		expect(deps.readwiseClient.createHighlightsBatch).toHaveBeenCalled();
		const batchInput = (deps.readwiseClient.createHighlightsBatch as ReturnType<typeof mock>).mock
			.calls[0]?.[0] as Array<{ highlightUrl?: string; note?: string }>;
		expect(batchInput[0]?.note).toContain("[pkm-system-highlight]");
		expect(batchInput[0]?.highlightUrl).toBe("https://example.com/article#msb-highlight-appr-1");
		expect(deps.readwiseClient.addTags).toHaveBeenCalledWith("hl-1", ["pkm-system-highlight"]);
		expect(deps.approvalRepo.markPublished).toHaveBeenCalled();
		expect(deps.readerClient.archiveDocument).toHaveBeenCalledWith("doc-1");
	});

	test("publishes a non-blank fallback author when source metadata has no usable author", async () => {
		for (const author of [null, "   "] as const) {
			const deps = createDeps();
			(deps.documentRepo.findById as ReturnType<typeof mock>).mockReturnValue(
				Promise.resolve(ok({ ...mockDoc, author })),
			);

			const result = await commitHighlights("doc-1", deps);

			expect(result.ok).toBe(true);
			const batchInput = (deps.readwiseClient.createHighlightsBatch as ReturnType<typeof mock>).mock
				.calls[0]?.[0] as Array<{ author?: string }>;
			expect(batchInput[0]?.author).toBe("Unknown Author");
		}
	});

	test("does not republish approvals that already have a Readwise highlight ID", async () => {
		const deps = createDeps();
		(deps.approvalRepo.findByDocumentId as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok([{ ...mockApproval, readwiseHighlightId: "existing-highlight" }])),
		);

		const result = await commitHighlights("doc-1", deps);

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe("NO_APPROVED_HIGHLIGHTS");
		expect(deps.readwiseClient.createHighlightsBatch).not.toHaveBeenCalled();
		expect(deps.readwiseClient.addTags).not.toHaveBeenCalled();
	});

	test("does not republish an unpublished duplicate of already-published text", async () => {
		const deps = createDeps();
		(deps.approvalRepo.findByDocumentId as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(
				ok([
					{ ...mockApproval, id: "published", readwiseHighlightId: "existing-highlight" },
					{ ...mockApproval, id: "retry-copy", readwiseHighlightId: null },
				]),
			),
		);

		const result = await commitHighlights("doc-1", deps);

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe("NO_APPROVED_HIGHLIGHTS");
		expect(deps.readwiseClient.createHighlightsBatch).not.toHaveBeenCalled();
	});

	test("does not finalize publication when the system marker cannot be added", async () => {
		const deps = createDeps();
		(deps.readwiseClient.addTags as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(
				err({
					code: "READWISE_API_ERROR",
					message: "tag endpoint unavailable",
					statusCode: 503,
				}),
			),
		);

		const result = await commitHighlights("doc-1", deps);

		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe("READWISE_API_ERROR");
		expect(deps.approvalRepo.markPublished).not.toHaveBeenCalled();
		expect(deps.documentRepo.updateStatus).toHaveBeenCalledWith(
			"doc-1",
			"error",
			"Readwise system marker failed: tag endpoint unavailable",
		);
	});

	test("syncs committed highlights into the knowledge graph", async () => {
		const graphStore = createMockGraphStore();
		const deps = {
			...createDeps(),
			graphStore: graphStore as unknown as NonNullable<DistillDeps["graphStore"]>,
		};

		const result = await commitHighlights("doc-1", deps);

		expect(result.ok).toBe(true);
		expect(graphStore.createNodes).toHaveBeenCalledTimes(1);
		expect(graphStore.createEdges).toHaveBeenCalledTimes(1);

		const nodes = graphStore.createNodes.mock.calls[0]?.[0] ?? [];
		const edges = graphStore.createEdges.mock.calls[0]?.[0] ?? [];

		expect(nodes).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ id: "doc-1", type: "Document" }),
				expect.objectContaining({ id: "highlight_appr-1", type: "Highlight" }),
				expect.objectContaining({ normalizedName: "software testing", type: "Concept" }),
			]),
		);
		expect(edges).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					sourceId: "doc-1",
					targetId: "highlight_appr-1",
					type: "HAS_HIGHLIGHT",
				}),
				expect.objectContaining({
					sourceId: "highlight_appr-1",
					targetType: "Concept",
					type: "MENTIONS",
				}),
			]),
		);
		expect(deps.eventRepo.create).toHaveBeenCalledWith(
			expect.objectContaining({
				payload: expect.objectContaining({
					graphEdgesUpserted: 3,
					graphNodesUpserted: 3,
				}),
				type: "highlights_published",
			}),
		);
	});

	test("succeeds even when Reader archiving fails (non-fatal)", async () => {
		const deps = createDeps();
		(deps.readerClient.archiveDocument as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve({ ok: false, error: { code: "READER_API_ERROR", message: "Network error" } }),
		);

		const result = await commitHighlights("doc-1", deps);

		// Publish succeeded even though archive failed
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.highlightsCreated).toBeGreaterThan(0);
			expect(result.value.archived).toBe(false);
		}
	});

	test("returns error when no approved highlights", async () => {
		const deps = createDeps();
		(deps.approvalRepo.findByDocumentId as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok([])),
		);

		const result = await commitHighlights("doc-1", deps);

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("NO_APPROVED_HIGHLIGHTS");
		}
	});
});

describe("skipDocument", () => {
	test("marks document as skipped", async () => {
		const deps = createDeps();

		const result = await skipDocument("doc-1", "Not relevant", {
			documentRepo: deps.documentRepo,
			eventRepo: deps.eventRepo,
		});

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.status).toBe("skipped");
		}

		expect(deps.documentRepo.updateStatus).toHaveBeenCalledWith("doc-1", "skipped", "Not relevant");
	});

	test("returns error when document not found", async () => {
		const deps = createDeps();
		(deps.documentRepo.findById as ReturnType<typeof mock>).mockReturnValue(
			Promise.resolve(ok(null)),
		);

		const result = await skipDocument("nonexistent", undefined, {
			documentRepo: deps.documentRepo,
			eventRepo: deps.eventRepo,
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("DOCUMENT_NOT_FOUND");
		}
	});
});
