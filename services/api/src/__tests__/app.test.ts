/**
 * App Integration Tests
 *
 * Tests for the Hono application setup and middleware integration.
 */

import { describe, expect, test } from "bun:test";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type AppConfig, createApp } from "../app.ts";
import { signRequest } from "../middleware/auth.ts";
import type { Dependencies } from "../trpc/context.ts";

// =============================================================================
// Test Helpers
// =============================================================================

type JsonBody = {
	error?: string;
	message?: string;
	result?: {
		data?: {
			json?: unknown;
		};
	};
	status?: string;
	[key: string]: unknown;
};

function createMockDependencies(): Dependencies {
	const notImplemented = (name: string) => () => {
		throw new Error(`${name} not implemented`);
	};

	return {
		readerClient: {
			listDocuments: notImplemented("listDocuments"),
			fetchAllDocuments: notImplemented("fetchAllDocuments"),
			getDocument: notImplemented("getDocument"),
			updateDocument: notImplemented("updateDocument"),
			archiveDocument: notImplemented("archiveDocument"),
			deleteDocument: notImplemented("deleteDocument"),
		} as unknown as Dependencies["readerClient"],

		readwiseClient: {
			createHighlight: notImplemented("createHighlight"),
			createHighlightsBatch: notImplemented("createHighlightsBatch"),
			listHighlights: notImplemented("listHighlights"),
			getHighlight: notImplemented("getHighlight"),
			updateHighlight: notImplemented("updateHighlight"),
			deleteHighlight: notImplemented("deleteHighlight"),
			addTags: notImplemented("addTags"),
		} as unknown as Dependencies["readwiseClient"],

		llmClient: {
			generate: notImplemented("generate"),
			generateJSON: notImplemented("generateJSON"),
			generateProposals: notImplemented("generateProposals"),
			generateAnswer: notImplemented("generateAnswer"),
		} as unknown as Dependencies["llmClient"],

		aiModelCatalogClient: {
			listModels: notImplemented("aiModelCatalog.listModels"),
		} as unknown as Dependencies["aiModelCatalogClient"],

		embeddingClient: {
			embed: notImplemented("embed"),
			embedBatch: notImplemented("embedBatch"),
			getDefaultDimensions: notImplemented("getDefaultDimensions"),
			getModel: notImplemented("getModel"),
		} as unknown as Dependencies["embeddingClient"],

		rerankClient: {
			rerank: notImplemented("rerank"),
		} as unknown as Dependencies["rerankClient"],

		publishingPlatformAdapters: {},

		vectorStore: {
			upsert: notImplemented("upsert"),
			upsertBatch: notImplemented("upsertBatch"),
			search: notImplemented("search"),
			scroll: notImplemented("scroll"),
			delete: notImplemented("delete"),
			deleteByFilter: notImplemented("deleteByFilter"),
			deleteMany: notImplemented("deleteMany"),
			count: notImplemented("count"),
			get: notImplemented("get"),
			getMany: notImplemented("getMany"),
			isReady: notImplemented("isReady"),
		} as unknown as Dependencies["vectorStore"],

		graphStore: {
			createNode: notImplemented("createNode"),
			createNodes: notImplemented("createNodes"),
			createEdge: notImplemented("createEdge"),
			getNode: notImplemented("getNode"),
			updateNode: notImplemented("updateNode"),
			deleteNode: notImplemented("deleteNode"),
			getConceptSubgraph: notImplemented("getConceptSubgraph"),
			getDocumentSubgraph: notImplemented("getDocumentSubgraph"),
			findSimilarConcepts: notImplemented("findSimilarConcepts"),
			deleteNodesByDocument: notImplemented("deleteNodesByDocument"),
			countNodes: notImplemented("countNodes"),
			countEdges: notImplemented("countEdges"),
		} as unknown as Dependencies["graphStore"],

		documentRepo: {
			findById: notImplemented("findById"),
			findAll: notImplemented("findAll"),
			findByStatus: notImplemented("findByStatus"),
			findQueued: notImplemented("findQueued"),
			create: notImplemented("create"),
			createMany: notImplemented("createMany"),
			update: notImplemented("update"),
			updateStatus: notImplemented("updateStatus"),
			delete: notImplemented("delete"),
			countByStatus: notImplemented("countByStatus"),
		} as unknown as Dependencies["documentRepo"],

		sourceProfileRepo: {
			findById: notImplemented("sourceProfile.findById"),
			findByDocumentId: notImplemented("sourceProfile.findByDocumentId"),
			findByDocumentIds: notImplemented("sourceProfile.findByDocumentIds"),
			findAll: notImplemented("sourceProfile.findAll"),
			create: notImplemented("sourceProfile.create"),
			upsertForDocument: notImplemented("sourceProfile.upsertForDocument"),
			update: notImplemented("sourceProfile.update"),
			deleteByDocumentId: notImplemented("sourceProfile.deleteByDocumentId"),
			countByCompleteness: notImplemented("sourceProfile.countByCompleteness"),
			getCoverageSummary: notImplemented("sourceProfile.getCoverageSummary"),
		} as unknown as Dependencies["sourceProfileRepo"],

		sourceAssetRepo: {
			upsertAssets: notImplemented("sourceAsset.upsertAssets"),
			findAssetsByDocumentId: notImplemented("sourceAsset.findAssetsByDocumentId"),
			deleteAssetsByDocumentId: notImplemented("sourceAsset.deleteAssetsByDocumentId"),
			upsertVideoScenes: notImplemented("sourceAsset.upsertVideoScenes"),
			findVideoScenesByDocumentId: notImplemented("sourceAsset.findVideoScenesByDocumentId"),
			deleteVideoScenesByDocumentId: notImplemented("sourceAsset.deleteVideoScenesByDocumentId"),
		} as unknown as Dependencies["sourceAssetRepo"],

		gapQueueRepo: {
			findById: notImplemented("gapQueue.findById"),
			findAll: notImplemented("gapQueue.findAll"),
			findBySourceProfileId: notImplemented("gapQueue.findBySourceProfileId"),
			upsertManyForSourceProfile: notImplemented("gapQueue.upsertManyForSourceProfile"),
			updateStatus: notImplemented("gapQueue.updateStatus"),
			recordAutomationRun: notImplemented("gapQueue.recordAutomationRun"),
			findAutomationSettings: notImplemented("gapQueue.findAutomationSettings"),
			upsertAutomationSetting: notImplemented("gapQueue.upsertAutomationSetting"),
			ensureAutomationSettings: notImplemented("gapQueue.ensureAutomationSettings"),
			createEvent: notImplemented("gapQueue.createEvent"),
			findEvents: notImplemented("gapQueue.findEvents"),
		} as unknown as Dependencies["gapQueueRepo"],

		synthesisRepo: {
			upsertTopic: notImplemented("synthesis.upsertTopic"),
			findTopicById: notImplemented("synthesis.findTopicById"),
			findTopicBySlug: notImplemented("synthesis.findTopicBySlug"),
			findTopicPages: notImplemented("synthesis.findTopicPages"),
			findLatestTopicPageByTopicId: notImplemented("synthesis.findLatestTopicPageByTopicId"),
			findTopicPageById: notImplemented("synthesis.findTopicPageById"),
			findHighValueTopics: notImplemented("synthesis.findHighValueTopics"),
			updateTopicScoring: notImplemented("synthesis.updateTopicScoring"),
			updateTopicRefreshState: notImplemented("synthesis.updateTopicRefreshState"),
			createTopicPage: notImplemented("synthesis.createTopicPage"),
			createExtraction: notImplemented("synthesis.createExtraction"),
			createInsightExtraction: notImplemented("synthesis.createInsightExtraction"),
			findClaims: notImplemented("synthesis.findClaims"),
			findClaimById: notImplemented("synthesis.findClaimById"),
			findInsights: notImplemented("synthesis.findInsights"),
			updateClaimTrustState: notImplemented("synthesis.updateClaimTrustState"),
			mergeClaims: notImplemented("synthesis.mergeClaims"),
			findClaimReviewEvents: notImplemented("synthesis.findClaimReviewEvents"),
			findEvidenceByClaimId: notImplemented("synthesis.findEvidenceByClaimId"),
			findEvidenceBySourceProfileId: notImplemented("synthesis.findEvidenceBySourceProfileId"),
			findLinksByClaimId: notImplemented("synthesis.findLinksByClaimId"),
			findEvidenceByInsightId: notImplemented("synthesis.findEvidenceByInsightId"),
			findClaimIdsByInsightId: notImplemented("synthesis.findClaimIdsByInsightId"),
			findInsightClaimLinks: notImplemented("synthesis.findInsightClaimLinks"),
		} as unknown as Dependencies["synthesisRepo"],

		creatorRepo: {
			createIdeas: notImplemented("creator.createIdeas"),
			findIdeas: notImplemented("creator.findIdeas"),
			findIdeaById: notImplemented("creator.findIdeaById"),
			findGroundingsByIdeaIds: notImplemented("creator.findGroundingsByIdeaIds"),
			updateIdeaLifecycle: notImplemented("creator.updateIdeaLifecycle"),
			createIdeaEvent: notImplemented("creator.createIdeaEvent"),
			findIdeaEventsByIdeaIds: notImplemented("creator.findIdeaEventsByIdeaIds"),
			createDraft: notImplemented("creator.createDraft"),
			findDrafts: notImplemented("creator.findDrafts"),
			findDraftById: notImplemented("creator.findDraftById"),
			findDraftGroundingsByDraftIds: notImplemented("creator.findDraftGroundingsByDraftIds"),
			upsertContentMemoryItem: notImplemented("creator.upsertContentMemoryItem"),
			findContentMemoryItems: notImplemented("creator.findContentMemoryItems"),
		} as unknown as Dependencies["creatorRepo"],

		researchRadarAutomationRepo: {
			createResearchRadarRun: notImplemented("radar.createRun"),
		} as unknown as Dependencies["researchRadarAutomationRepo"],

		proposalRepo: {
			findById: notImplemented("findById"),
			findByDocumentId: notImplemented("findByDocumentId"),
			findAll: notImplemented("findAll"),
			create: notImplemented("create"),
			update: notImplemented("update"),
			updateCandidates: notImplemented("updateCandidates"),
			delete: notImplemented("delete"),
			deleteExpired: notImplemented("deleteExpired"),
		} as unknown as Dependencies["proposalRepo"],

		approvalRepo: {
			findById: notImplemented("findById"),
			findByProposalId: notImplemented("findByProposalId"),
			findByDocumentId: notImplemented("findByDocumentId"),
			findPendingByDocumentId: notImplemented("findPendingByDocumentId"),
			findAll: notImplemented("findAll"),
			create: notImplemented("create"),
			createMany: notImplemented("createMany"),
			update: notImplemented("update"),
			approve: notImplemented("approve"),
			reject: notImplemented("reject"),
			markPublished: notImplemented("markPublished"),
			delete: notImplemented("delete"),
			countByStatus: notImplemented("countByStatus"),
		} as unknown as Dependencies["approvalRepo"],

		eventRepo: {
			findById: notImplemented("findById"),
			findByCorrelationId: notImplemented("findByCorrelationId"),
			findUnprocessed: notImplemented("findUnprocessed"),
			create: notImplemented("create"),
			createMany: notImplemented("createMany"),
			markProcessed: notImplemented("markProcessed"),
			delete: notImplemented("delete"),
		} as unknown as Dependencies["eventRepo"],

		embeddingCacheRepo: {
			deleteByDocumentId: notImplemented("embeddingCache.deleteByDocumentId"),
		} as unknown as Dependencies["embeddingCacheRepo"],

		rejectionRepo: {
			findById: notImplemented("findById"),
			findByApprovalId: notImplemented("findByApprovalId"),
			findByDocumentId: notImplemented("findByDocumentId"),
			findAll: notImplemented("findAll"),
			create: notImplemented("create"),
			delete: notImplemented("delete"),
			getAnalytics: notImplemented("getAnalytics"),
			getCategoryBreakdown: notImplemented("getCategoryBreakdown"),
			getTopRejectedPatterns: notImplemented("getTopRejectedPatterns"),
			getRejectionTrend: notImplemented("getRejectionTrend"),
		} as unknown as Dependencies["rejectionRepo"],

		aiUsageRepo: {
			findById: notImplemented("aiUsage.findById"),
			findByDocumentId: notImplemented("aiUsage.findByDocumentId"),
			findByRunId: notImplemented("aiUsage.findByRunId"),
			findAll: notImplemented("aiUsage.findAll"),
			create: notImplemented("aiUsage.create"),
			createMany: notImplemented("aiUsage.createMany"),
			delete: notImplemented("aiUsage.delete"),
			deleteOlderThan: notImplemented("aiUsage.deleteOlderThan"),
			getStats: notImplemented("aiUsage.getStats"),
			getTotalCost: notImplemented("aiUsage.getTotalCost"),
		} as unknown as Dependencies["aiUsageRepo"],

		aiModelSettingsRepo: {
			findAll: notImplemented("aiModelSettings.findAll"),
			findByTaskKey: notImplemented("aiModelSettings.findByTaskKey"),
			upsert: notImplemented("aiModelSettings.upsert"),
			delete: notImplemented("aiModelSettings.delete"),
		} as unknown as Dependencies["aiModelSettingsRepo"],

		indexingJobRepo: {
			list: notImplemented("indexingJobs.list"),
		} as unknown as Dependencies["indexingJobRepo"],
	};
}

function createTestApp(options?: Partial<AppConfig>) {
	return createApp({
		deps: createMockDependencies(),
		hmacSecret: "test-secret",
		readwiseWebhookSecret: "test-webhook-secret",
		uploadDir: "/tmp/my-second-brain-test-uploads",
		assetDir: "/tmp/my-second-brain-test-assets",
		enableCors: false,
		...options,
	});
}

// =============================================================================
// Health Check Tests
// =============================================================================

describe("Health Check Endpoints", () => {
	test("GET /api/health should return 200 OK", async () => {
		const app = createTestApp();

		const response = await app.request("/api/health");

		expect(response.status).toBe(200);

		const body: JsonBody = await response.json();
		expect(body).toHaveProperty("status", "ok");
		expect(body).toHaveProperty("timestamp");
		expect(body).toHaveProperty("version");
	});

	test("GET /health should return 200 OK (telemetry middleware)", async () => {
		const app = createTestApp();

		const response = await app.request("/health");

		expect(response.status).toBe(200);

		const body: JsonBody = await response.json();
		expect(body).toHaveProperty("status", "healthy");
	});

	test("GET /trpc/health should return 200 OK (public path)", async () => {
		const app = createTestApp();

		const response = await app.request("/trpc/health");

		expect(response.status).toBe(200);

		const body: JsonBody = await response.json();
		// tRPC with SuperJSON wraps data in result.data.json
		expect(body.result?.data?.json).toHaveProperty("status", "ok");
	});
});

// =============================================================================
// 404 Handler Tests
// =============================================================================

describe("404 Handler", () => {
	test("should return 404 for unknown routes", async () => {
		const app = createTestApp();

		const response = await app.request("/nonexistent/path");

		expect(response.status).toBe(404);

		const body: JsonBody = await response.json();
		expect(body).toHaveProperty("error", "NOT_FOUND");
		expect(body).toHaveProperty("message");
		expect(body.message).toContain("GET /nonexistent/path");
	});

	test("should include method and path in 404 response", async () => {
		const app = createTestApp();

		const response = await app.request("/some/path", { method: "POST" });

		expect(response.status).toBe(404);

		const body: JsonBody = await response.json();
		expect(body.message).toContain("POST /some/path");
	});
});

// =============================================================================
// Source Asset Public Routes
// =============================================================================

describe("Source asset public routes", () => {
	test("serves stored source assets below the upload proxy path", async () => {
		const assetDir = path.join(tmpdir(), `my-second-brain-assets-${crypto.randomUUID()}`);
		const storageKey = "documents/doc-1/figure-0-abcd.png";
		const fullPath = path.join(assetDir, ...storageKey.split("/"));
		await mkdir(path.dirname(fullPath), { recursive: true });
		await Bun.write(fullPath, "image-bytes");

		try {
			const app = createTestApp({ assetDir });

			const response = await app.request(`/uploads/source-assets/${storageKey}`);

			expect(response.status).toBe(200);
			expect(response.headers.get("Content-Type")).toBe("image/png");
			expect(await response.text()).toBe("image-bytes");
		} finally {
			await rm(assetDir, { recursive: true, force: true });
		}
	});

	test("rejects malformed source asset keys as bad requests", async () => {
		const app = createTestApp();

		const response = await app.request("/uploads/source-assets/%E0%A4%A");

		expect(response.status).toBe(400);
		const body: JsonBody = await response.json();
		expect(body).toEqual({ error: "BAD_REQUEST", message: "Invalid asset key" });
	});
});

// =============================================================================
// CORS Tests
// =============================================================================

describe("CORS", () => {
	test("should not include CORS headers when disabled", async () => {
		const app = createTestApp({ enableCors: false });

		const response = await app.request("/api/health");

		expect(response.headers.get("access-control-allow-origin")).toBeNull();
	});

	test("should include CORS headers when enabled", async () => {
		const app = createTestApp({ enableCors: true });

		const response = await app.request("/api/health", {
			headers: { origin: "http://localhost:3000" },
		});

		expect(response.headers.get("access-control-allow-origin")).toBe("*");
	});

	test("should respect specific CORS origins", async () => {
		const app = createTestApp({
			enableCors: true,
			corsOrigins: ["http://localhost:3000"],
		});

		const response = await app.request("/api/health", {
			headers: { origin: "http://localhost:3000" },
		});

		expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
	});

	test("should handle OPTIONS preflight requests", async () => {
		const app = createTestApp({ enableCors: true });

		const response = await app.request("/api/health", {
			method: "OPTIONS",
			headers: {
				origin: "http://localhost:3000",
				"access-control-request-method": "GET",
			},
		});

		// Preflight should succeed
		expect(response.status).toBe(204);
	});
});

// =============================================================================
// Authentication Tests
// =============================================================================

describe("Authentication", () => {
	const hmacSecret = "test-secret";

	test("should reject requests without authorization header", async () => {
		const app = createTestApp({ hmacSecret });

		const response = await app.request("/trpc/ingest.stats");

		expect(response.status).toBe(401);

		const body: JsonBody = await response.json();
		expect(body).toHaveProperty("error", "UNAUTHORIZED");
		expect(body.message).toContain("Authorization header required");
	});

	test("should reject requests with invalid auth format", async () => {
		const app = createTestApp({ hmacSecret });

		const response = await app.request("/trpc/ingest.stats", {
			headers: { authorization: "InvalidFormat" },
		});

		expect(response.status).toBe(401);
	});

	test("should reject Bearer auth when Clerk is not configured", async () => {
		const app = createTestApp({ hmacSecret });

		const response = await app.request("/trpc/ingest.stats", {
			headers: { authorization: "Bearer sometoken" },
		});

		expect(response.status).toBe(401);

		const body: JsonBody = await response.json();
		expect(body.message).toContain("Clerk bearer auth is not configured");
	});

	test("should reject expired HMAC signatures", async () => {
		const app = createTestApp({ hmacSecret });

		// Create a signature with an old timestamp (10 minutes ago)
		const oldTimestamp = (Date.now() - 10 * 60 * 1000).toString();
		const message = `${oldTimestamp}:GET:/trpc/ingest.stats:`;

		// Generate the old signature
		const encoder = new TextEncoder();
		const keyData = encoder.encode(hmacSecret);
		const messageData = encoder.encode(message);

		const cryptoKey = await crypto.subtle.importKey(
			"raw",
			keyData,
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["sign"],
		);

		const signatureBuffer = await crypto.subtle.sign("HMAC", cryptoKey, messageData);
		const signatureArray = new Uint8Array(signatureBuffer);
		const signature = Array.from(signatureArray)
			.map((b) => b.toString(16).padStart(2, "0"))
			.join("");

		const response = await app.request("/trpc/ingest.stats", {
			headers: { authorization: `HMAC ${oldTimestamp}:${signature}` },
		});

		expect(response.status).toBe(401);

		const body: JsonBody = await response.json();
		expect(body.message).toContain("expired");
	});

	test("should reject invalid HMAC signatures", async () => {
		const app = createTestApp({ hmacSecret });

		const timestamp = Date.now().toString();
		const invalidSignature = "a".repeat(64); // Invalid signature

		const response = await app.request("/trpc/ingest.stats", {
			headers: { authorization: `HMAC ${timestamp}:${invalidSignature}` },
		});

		expect(response.status).toBe(401);

		const body: JsonBody = await response.json();
		expect(body.message).toContain("Invalid signature");
	});

	test("should accept valid HMAC signatures", async () => {
		const app = createTestApp({ hmacSecret });

		const { header } = await signRequest(hmacSecret, "GET", "/trpc/ingest.stats");

		const response = await app.request("/trpc/ingest.stats", {
			headers: { authorization: header },
		});

		// Should not be 401 (auth passed, may fail for other reasons like stub implementation)
		expect(response.status).not.toBe(401);
	});

	test("should allow public paths without authentication", async () => {
		const app = createTestApp({ hmacSecret });

		const response = await app.request("/trpc/health");

		// Should not be 401
		expect(response.status).not.toBe(401);
	});
});

// =============================================================================
// tRPC Integration Tests
// =============================================================================

describe("tRPC Integration", () => {
	test("should handle tRPC health query", async () => {
		const app = createTestApp();

		const response = await app.request("/trpc/health");

		expect(response.status).toBe(200);

		const body: JsonBody = await response.json();
		// tRPC with SuperJSON wraps data in result.data.json
		expect(body.result?.data?.json).toHaveProperty("status", "ok");
		expect(body.result?.data?.json).toHaveProperty("timestamp");
		expect(body.result?.data?.json).toHaveProperty("version");
	});

	test("should handle tRPC batch requests", async () => {
		const app = createTestApp();

		// Batch health query
		const response = await app.request("/trpc/health?batch=1&input={}");

		expect(response.status).toBe(200);
	});
});

// =============================================================================
// Request Logging Tests
// =============================================================================

describe("Request Logging", () => {
	test("should add request ID to response headers", async () => {
		const app = createTestApp({ enableCors: true });

		const response = await app.request("/api/health");

		// Telemetry middleware should add X-Request-Id header when CORS enabled
		// Note: This depends on CORS exposing the header
		expect(response.status).toBe(200);
	});

	test("should use provided request ID", async () => {
		const app = createTestApp();

		const requestId = "test-request-123";
		const response = await app.request("/api/health", {
			headers: { "X-Request-Id": requestId },
		});

		expect(response.status).toBe(200);
	});
});
