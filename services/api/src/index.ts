import { createNotebookRepository } from "@my-second-brain/clients/postgres";
/**
 * API Service Entry Point
 *
 * Initializes dependencies and starts the HTTP server.
 */

import { mkdir } from "node:fs/promises";
import path from "node:path";
import {
	VoyageMultimodalClient,
	createAiModelSettingsRepository,
	createAiUsageRepository,
	createApprovalRepository,
	createCohereEmbeddingClient,
	createCohereMonthlyRequestBudget,
	createCreatorRepository,
	createDatabaseFromEnv,
	createDecisionRecordRepository,
	createDocumentRepository,
	createEmbeddingsCacheRepository,
	createEventRepository,
	createGapQueueRepository,
	createIndexingJobRepository,
	createLLMClient,
	createLinkedInPublishingAdapter,
	createNeo4jClient,
	createOpenRouterModelCatalogClient,
	createProposalRepository,
	createQdrantClient,
	createReaderClient,
	createReadwiseClient,
	createRerankClient,
	createResearchRadarAutomationRepository,
	createSourceAssetRepository,
	createSourceProfileRepository,
	createSynthesisRepository,
	createVoyageEmbeddingClient,
	createVoyageMultimodalEmbeddingClient,
	createXPublishingAdapter,
} from "@my-second-brain/clients";
import { createRejectionRepository } from "@my-second-brain/clients/postgres/repositories";
import { initTelemetry, shutdownTelemetry } from "@my-second-brain/shared";
import { createApp } from "./app.ts";
import type { ClerkAuthConfig } from "./auth/clerk.ts";
import type { Dependencies } from "./trpc/context.ts";

// =============================================================================
// Environment Configuration
// =============================================================================

function getEnv(key: string, defaultValue?: string): string {
	const value = process.env[key] ?? defaultValue;
	if (value === undefined) {
		throw new Error(`Missing required environment variable: ${key}`);
	}
	return value;
}

function getEnvNumber(key: string, defaultValue?: number): number {
	const value = process.env[key];
	if (value === undefined) {
		if (defaultValue === undefined) {
			throw new Error(`Missing required environment variable: ${key}`);
		}
		return defaultValue;
	}
	const parsed = Number.parseInt(value, 10);
	if (Number.isNaN(parsed)) {
		throw new Error(`Invalid number for environment variable ${key}: ${value}`);
	}
	return parsed;
}

function getEnvList(key: string): string[] | undefined {
	const value = process.env[key];
	if (!value) return undefined;
	const items = value
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);
	return items.length > 0 ? items : undefined;
}

function getClerkConfig(): ClerkAuthConfig | undefined {
	const secretKey = process.env["CLERK_SECRET_KEY"];
	const jwtKey = process.env["CLERK_JWT_KEY"];
	const authorizedParties = getEnvList("CLERK_AUTHORIZED_PARTIES");
	const audience = getEnvList("CLERK_AUDIENCE");
	const allowedUserIds = getEnvList("CLERK_ALLOWED_USER_IDS");

	if (!(secretKey || jwtKey || authorizedParties || audience || allowedUserIds)) {
		return undefined;
	}

	return {
		...(secretKey ? { secretKey } : {}),
		...(jwtKey ? { jwtKey } : {}),
		...(authorizedParties ? { authorizedParties } : {}),
		...(audience ? { audience } : {}),
		...(allowedUserIds ? { allowedUserIds } : {}),
	};
}

// =============================================================================
// Real Dependencies
// =============================================================================

/**
 * Create and return real production dependencies.
 *
 * Reads config from environment variables. All required vars are validated
 * eagerly on startup so misconfiguration fails fast.
 *
 * Returns the dependency graph plus a `close()` function for graceful shutdown
 * of resources that require explicit cleanup (Neo4j driver).
 */
export function createRealDependencies(): { deps: Dependencies; close: () => Promise<void> } {
	// --- External API clients ---
	const readerClient = createReaderClient(getEnv("READWISE_TOKEN"));
	const readwiseClient = createReadwiseClient(getEnv("READWISE_TOKEN"));
	const openRouterApiKey = getEnv("OPENROUTER_API_KEY");
	const llmClient = createLLMClient(openRouterApiKey);
	const aiModelCatalogClient = createOpenRouterModelCatalogClient(openRouterApiKey);
	const embeddingClient = createVoyageEmbeddingClient(getEnv("VOYAGE_API_KEY"), {
		openRouterFallbackApiKey: openRouterApiKey,
	});
	const voyageMultimodalEmbeddingClient = createVoyageMultimodalEmbeddingClient(openRouterApiKey);
	const videoFrameQueryClient = new VoyageMultimodalClient({
		apiKey: getEnv("VOYAGE_API_KEY"),
		maxRetries: 1,
	});
	const rerankClient = createRerankClient(getEnv("COHERE_API_KEY"));

	// --- Data stores ---
	const qdrantApiKey = process.env["QDRANT_API_KEY"];
	const vectorStore = createQdrantClient(getEnv("QDRANT_URL"), {
		...(qdrantApiKey !== undefined && { apiKey: qdrantApiKey }),
		collection: getEnv("QDRANT_COLLECTION", "my_second_brain"),
	});

	const neo4jClient = createNeo4jClient(
		getEnv("NEO4J_URI"),
		getEnv("NEO4J_USER"),
		getEnv("NEO4J_PASSWORD"),
	);

	// --- Postgres repositories ---
	// Note: the clients package defines its own narrower interface types that diverge from the
	// app's port interfaces (different DatabaseError codes, missing processedAt on Event).
	// The implementations satisfy all methods that use-cases actually call — the cast is safe.
	const db = createDatabaseFromEnv();
	const cohereEmbeddingClient = createCohereEmbeddingClient(getEnv("COHERE_API_KEY"), {
		requestBudget: createCohereMonthlyRequestBudget(
			db,
			getEnvNumber("COHERE_MONTHLY_API_CALL_LIMIT", 1000),
		),
	});

	const deps: Dependencies = {
		notebook: createNotebookRepository(db),
		readerClient,
		readwiseClient,
		llmClient,
		aiModelCatalogClient,
		embeddingClient,
		queryEmbeddingClients: {
			text_dense: embeddingClient,
			audio_text: embeddingClient,
			image_dense: cohereEmbeddingClient,
			image_dense_voyage_mm35: voyageMultimodalEmbeddingClient,
			["video_scene_voyage_mm35"]: videoFrameQueryClient,
		},
		rerankClient,
		publishingPlatformAdapters: {
			linkedin: createLinkedInPublishingAdapter(),
			x: createXPublishingAdapter(),
		},
		vectorStore,
		graphStore: neo4jClient,
		documentRepo: createDocumentRepository(db) as unknown as Dependencies["documentRepo"],
		sourceProfileRepo: createSourceProfileRepository(
			db,
		) as unknown as Dependencies["sourceProfileRepo"],
		sourceAssetRepo: createSourceAssetRepository(db) as unknown as Dependencies["sourceAssetRepo"],
		gapQueueRepo: createGapQueueRepository(db) as unknown as Dependencies["gapQueueRepo"],
		synthesisRepo: createSynthesisRepository(db) as unknown as Dependencies["synthesisRepo"],
		creatorRepo: createCreatorRepository(db) as unknown as Dependencies["creatorRepo"],
		researchRadarAutomationRepo: createResearchRadarAutomationRepository(
			db,
		) as unknown as Dependencies["researchRadarAutomationRepo"],
		proposalRepo: createProposalRepository(db) as unknown as Dependencies["proposalRepo"],
		approvalRepo: createApprovalRepository(db) as unknown as Dependencies["approvalRepo"],
		eventRepo: createEventRepository(db) as unknown as Dependencies["eventRepo"],
		embeddingCacheRepo: createEmbeddingsCacheRepository(
			db,
		) as unknown as Dependencies["embeddingCacheRepo"],
		rejectionRepo: createRejectionRepository(db) as unknown as Dependencies["rejectionRepo"],
		aiUsageRepo: createAiUsageRepository(db) as unknown as Dependencies["aiUsageRepo"],
		aiModelSettingsRepo: createAiModelSettingsRepository(
			db,
		) as unknown as Dependencies["aiModelSettingsRepo"],
		decisionRecordRepo: createDecisionRecordRepository(db) as unknown as NonNullable<
			Dependencies["decisionRecordRepo"]
		>,
		indexingJobRepo: createIndexingJobRepository(db),
	};

	return {
		deps,
		close: () => neo4jClient.close(),
	};
}

// =============================================================================
// Server Startup
// =============================================================================

async function main() {
	const port = getEnvNumber("MSB_API_PORT", getEnvNumber("API_PORT", getEnvNumber("PORT", 3000)));
	const hmacSecret = getEnv("HMAC_SHARED_SECRET", "development-secret-change-me");
	const readwiseWebhookSecret = getEnv("READWISE_WEBHOOK_SECRET", "development-webhook-secret");
	const uploadDir = getEnv("MSB_UPLOAD_DIR", path.join(process.cwd(), "data", "uploads"));
	const assetDir = getEnv("MSB_ASSET_DIR", path.join(process.cwd(), "data", "assets"));
	const publicBaseUrl = process.env["MSB_PUBLIC_BASE_URL"];
	const enableCors = process.env["ENABLE_CORS"] === "true";
	const corsOrigins = getEnvList("CORS_ORIGINS");
	const enablePrometheus = process.env["ENABLE_PROMETHEUS"] !== "false";
	const prometheusPort = getEnvNumber("PROMETHEUS_PORT", 9464);
	const clerk = getClerkConfig();

	// Initialize OpenTelemetry
	initTelemetry({
		serviceName: "my-second-brain-api",
		serviceVersion: "0.1.0",
		environment: process.env["NODE_ENV"] ?? "development",
		enablePrometheus,
		prometheusPort,
		enableConsoleSpans: process.env["NODE_ENV"] === "development",
	});

	// Create dependencies
	const { deps, close: closeDeps } = createRealDependencies();
	await mkdir(uploadDir, { recursive: true });
	await mkdir(assetDir, { recursive: true });

	// Create app
	const app = createApp({
		deps,
		hmacSecret,
		readwiseWebhookSecret,
		uploadDir,
		assetDir,
		...(publicBaseUrl ? { publicBaseUrl } : {}),
		enableCors,
		...(clerk ? { clerk } : {}),
		...(corsOrigins ? { corsOrigins } : {}),
	});

	console.log(
		JSON.stringify({
			level: "info",
			type: "server_start",
			message: `Starting API server on port ${port}`,
			timestamp: new Date().toISOString(),
		}),
	);

	// Start server using Bun.serve
	const server = Bun.serve({
		port,
		fetch: app.fetch,
	});

	console.log(
		JSON.stringify({
			level: "info",
			type: "server_ready",
			message: `API server listening on http://localhost:${server.port}`,
			port: server.port,
			prometheusPort: enablePrometheus ? prometheusPort : null,
			timestamp: new Date().toISOString(),
		}),
	);

	// Graceful shutdown
	const shutdown = async () => {
		console.log(
			JSON.stringify({
				level: "info",
				type: "server_shutdown",
				message: "Shutting down API server",
				timestamp: new Date().toISOString(),
			}),
		);
		server.stop();
		await closeDeps();
		await shutdownTelemetry();
		process.exit(0);
	};

	process.on("SIGINT", shutdown);
	process.on("SIGTERM", shutdown);
}

// Run if this is the main module
if (import.meta.main)
	main().catch((err: unknown) => {
		const error = err instanceof Error ? err : new Error(String(err));
		console.error(
			JSON.stringify({
				level: "error",
				type: "startup_error",
				error: error.message,
				stack: error.stack,
				timestamp: new Date().toISOString(),
			}),
		);
		process.exit(1);
	});
