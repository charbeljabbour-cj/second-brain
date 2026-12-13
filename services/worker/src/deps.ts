/**
 * Worker Dependencies
 *
 * Factory functions for creating dependencies used by worker functions.
 */

import type { IDocumentParserClient } from "@my-second-brain/app/ports/document-parser";
import type { ILLMClient } from "@my-second-brain/app/ports/llm";
import type {
	IAiModelSettingsRepository,
	IApprovalRepository,
	IDocumentRepository,
} from "@my-second-brain/app/ports/repositories";
import {
	type CohereEmbeddingClient,
	type DeepgramTranscriptionClient,
	type GeminiVisionClient,
	type IIndexingJobRepository,
	type ISourceAssetRepository,
	type ReductoClient,
	type TableVisionClient,
	type VoyageEmbeddingClient,
	type VoyageMultimodalEmbeddingClient,
	createAiModelSettingsRepository,
	createApprovalRepository,
	createBestEffortEmbeddingTokenCounter,
	createCohereEmbeddingClient,
	createCohereMonthlyRequestBudget,
	createDatabase,
	createDeepgramClient,
	createDoclingClient,
	createDocumentRepository,
	createEmbeddingsCacheRepository,
	createGeminiVisionClient,
	createIndexingJobRepository,
	createLLMClient,
	createNeo4jClient,
	createPaddleOcrClient,
	createQdrantClient,
	createReductoClient,
	createSourceAssetRepository,
	createTableVisionClient,
	createVoyageEmbeddingClient,
	createVoyageMultimodalEmbeddingClient,
} from "@my-second-brain/clients";
import { VoyageMultimodalClient } from "@my-second-brain/clients";
import type { TokenCounter } from "@my-second-brain/domain";
import type { IAssetStorage } from "./assets/local-asset-storage.ts";
import { createLocalAssetStorage } from "./assets/local-asset-storage.ts";
import { type WorkerInngest, inngest } from "./inngest/client.ts";
import {
	ChunkEnricherAdapter,
	DocumentFetcherAdapter,
	EmbedderAdapter,
	EmbeddingsCacheAdapter,
	GraphStorerAdapter,
	type IndexingPipeline,
	JobTrackerAdapter,
	VectorStorerAdapter,
	createIndexingPipeline,
} from "./pipeline/index.ts";
import { createLlmTranscriptChunkNormalizer } from "./transcript-normalization.ts";
import { VoyageVideoClient } from "./voyage-video-client.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * All dependencies for worker functions
 */
export interface WorkerDeps {
	/** Document repository (for reindex-all and modality-aware queries) */
	readonly documentRepo: IDocumentRepository;
	/** AI model settings repository for runtime OpenRouter model selection */
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
	/** OpenRouter-backed LLM client for worker-side structured decisions and cleanup */
	readonly llmClient?: ILLMClient;
	/** Approval repository (for curated highlight indexing) */
	readonly approvalRepo: IApprovalRepository;
	/** Indexing job repository */
	readonly indexingJobRepo: IIndexingJobRepository;
	/** Source asset repository for extracted visuals and video scenes */
	readonly sourceAssetRepo: ISourceAssetRepository;
	/** Durable source asset storage */
	readonly assetStorage: IAssetStorage;
	/** Document indexing pipeline */
	readonly pipeline: IndexingPipeline;
	/** Inngest client for sending events */
	readonly inngest: WorkerInngest;
	/** Deepgram transcription client (audio processing) */
	readonly deepgramClient: DeepgramTranscriptionClient;
	/** Gemini Vision client (image analysis) */
	readonly geminiVisionClient: GeminiVisionClient;
	/** Strict-schema OpenRouter vision client for grounded Docling table repair. */
	readonly tableVisionClient: TableVisionClient;
	/** Cohere multimodal embedding client (image embeddings) */
	readonly cohereEmbeddingClient: CohereEmbeddingClient;
	/** Primary OpenRouter Voyage Multimodal image/query embedding client */
	readonly voyageMultimodalEmbeddingClient: VoyageMultimodalEmbeddingClient;
	/** Reducto document parsing client (PDF/DOCX/PPTX) */
	readonly reductoClient: ReductoClient;
	/** Internal Docling parser used for shadow evaluation and optional primary parsing. */
	readonly doclingClient: IDocumentParserClient;
	/** Internal PaddleOCR parser used for shadow evaluation and optional PDF parsing. */
	readonly paddleOcrClient: IDocumentParserClient;
	/** Voyage sampled-frame video embedding client */
	readonly videoClient: VoyageVideoClient;
	/** Voyage AI text embedding client (also used directly for audio/document) */
	readonly voyageEmbeddingClient: VoyageEmbeddingClient;
	/** Qdrant vector store client (exposed for named-vector upserts) */
	readonly qdrantClient: ReturnType<typeof createQdrantClient>;
	/** Token counter calibrated to the text embedding model */
	readonly tokenCounter?: TokenCounter;
	/** Readwise API token used to fetch protected Reader raw source files */
	readonly readwiseToken?: string;
}

/**
 * Configuration for creating worker dependencies
 */
export interface WorkerDepsConfig {
	/** Database connection string (POSTGRES_URL) */
	readonly databaseUrl: string;
	/** Qdrant URL */
	readonly qdrantUrl: string;
	/** Qdrant API key (optional for local dev) */
	readonly qdrantApiKey?: string;
	/** Neo4j URI */
	readonly neo4jUri: string;
	/** Neo4j user */
	readonly neo4jUser: string;
	/** Neo4j password */
	readonly neo4jPassword: string;
	/** Voyage AI API key (for text embeddings) */
	readonly voyageApiKey: string;
	/** OpenRouter API key (for chunk enrichment LLM and Gemini vision analysis) */
	readonly openRouterApiKey?: string;
	/** Deepgram API key (for audio transcription) */
	readonly deepgramApiKey?: string;
	/** Cohere API key (for multimodal image embeddings) */
	readonly cohereApiKey?: string;
	/** Reducto API key (for PDF/DOCX/PPTX parsing) */
	readonly reductoApiKey?: string;
	/** Internal Docling service URL. */
	readonly doclingUrl: string;
	/** Internal Docling API key. */
	readonly doclingApiKey?: string;
	/** Internal PaddleOCR service URL. */
	readonly paddleOcrUrl: string;
	/** Readwise API token used to fetch protected Reader raw source files */
	readonly readwiseToken?: string;
	/** Directory for durable extracted source assets */
	readonly assetDir: string;
}

// =============================================================================
// Environment Helpers
// =============================================================================

/**
 * Get required environment variable or throw
 */
export function requireEnv(name: string): string {
	const value = process.env[name];
	if (value === undefined || value === "") {
		throw new Error(`Missing required environment variable: ${name}`);
	}
	return value;
}

/**
 * Get optional environment variable with default
 */
export function getEnv(name: string, defaultValue: string): string {
	return process.env[name] ?? defaultValue;
}

/**
 * Get worker dependency configuration from environment
 */
export function getWorkerDepsConfigFromEnv(): WorkerDepsConfig {
	const config: WorkerDepsConfig = {
		databaseUrl: requireEnv("POSTGRES_URL"),
		qdrantUrl: requireEnv("QDRANT_URL"),
		neo4jUri: requireEnv("NEO4J_URI"),
		neo4jUser: requireEnv("NEO4J_USER"),
		neo4jPassword: requireEnv("NEO4J_PASSWORD"),
		voyageApiKey: requireEnv("VOYAGE_API_KEY"),
		assetDir: getEnv("MSB_ASSET_DIR", `${process.cwd()}/data/assets`),
		doclingUrl: getEnv("DOCLING_URL", "http://msb-docling:5001"),
		paddleOcrUrl: getEnv("PADDLEOCR_URL", "http://msb-paddleocr:8080"),
	};

	const qdrantApiKey = process.env["QDRANT_API_KEY"];
	const openRouterApiKey = process.env["OPENROUTER_API_KEY"];
	const deepgramApiKey = process.env["DEEPGRAM_API_KEY"];
	const cohereApiKey = process.env["COHERE_API_KEY"];
	const reductoApiKey = process.env["REDUCTO_API_KEY"];
	const doclingApiKey = process.env["DOCLING_API_KEY"];
	const readwiseToken = process.env["READWISE_TOKEN"];

	return {
		...config,
		...(qdrantApiKey !== undefined && { qdrantApiKey }),
		...(openRouterApiKey !== undefined && { openRouterApiKey }),
		...(deepgramApiKey !== undefined && { deepgramApiKey }),
		...(cohereApiKey !== undefined && { cohereApiKey }),
		...(reductoApiKey !== undefined && { reductoApiKey }),
		...(doclingApiKey !== undefined && { doclingApiKey }),
		...(readwiseToken !== undefined && { readwiseToken }),
	};
}

// =============================================================================
// Real Factory
// =============================================================================

/**
 * Create real worker dependencies wired to production clients.
 *
 * Returns deps plus a `close()` function for graceful Neo4j driver shutdown.
 */
export async function createWorkerDeps(config: WorkerDepsConfig): Promise<{
	deps: WorkerDeps;
	close: () => Promise<void>;
}> {
	// --- Database ---
	const db = createDatabase({ url: config.databaseUrl });

	// Note: clients' repo interfaces diverge from app's port interfaces at the
	// DatabaseError level. The implementations satisfy all methods use-cases call — cast is safe.
	const documentRepo = createDocumentRepository(db) as unknown as IDocumentRepository;
	const approvalRepo = createApprovalRepository(db) as unknown as IApprovalRepository;
	const aiModelSettingsRepo = createAiModelSettingsRepository(
		db,
	) as unknown as IAiModelSettingsRepository;
	const embeddingsCacheRepo = createEmbeddingsCacheRepository(db);
	const indexingJobRepo = createIndexingJobRepository(db);
	const sourceAssetRepo = createSourceAssetRepository(db);
	const assetStorage = createLocalAssetStorage(config.assetDir);

	// --- Text Embedding Client ---
	const embeddingClient = createVoyageEmbeddingClient(config.voyageApiKey, {
		...(config.openRouterApiKey !== undefined && {
			openRouterFallbackApiKey: config.openRouterApiKey,
		}),
	});
	const tokenCounter = await createBestEffortEmbeddingTokenCounter(embeddingClient.getModel());
	if (tokenCounter.accuracy !== "exact") {
		console.warn(
			`Token counter for ${embeddingClient.getModel()} is using the estimated fallback; chunk sizes may drift from provider tokenization.`,
		);
	}

	// --- Vector Store ---
	const qdrantClient = createQdrantClient(config.qdrantUrl, {
		...(config.qdrantApiKey !== undefined && { apiKey: config.qdrantApiKey }),
		collection: process.env["QDRANT_COLLECTION"] ?? "my_second_brain",
	});

	// --- Graph Store ---
	const neo4jClient = createNeo4jClient(config.neo4jUri, config.neo4jUser, config.neo4jPassword);

	// --- Multimodal Clients ---
	// Empty-string fallback means the client is created but will return auth errors
	// if actually called without a real key — acceptable since these are only invoked
	// when the corresponding event is received.
	const deepgramClient = createDeepgramClient(config.deepgramApiKey ?? "");
	const geminiVisionClient = createGeminiVisionClient(config.openRouterApiKey ?? "");
	const tableVisionClient = createTableVisionClient({ apiKey: config.openRouterApiKey ?? "" });
	const cohereEmbeddingClient = createCohereEmbeddingClient(config.cohereApiKey ?? "", {
		requestBudget: createCohereMonthlyRequestBudget(
			db,
			Number.parseInt(process.env["COHERE_MONTHLY_API_CALL_LIMIT"] ?? "1000", 10),
		),
	});
	const voyageMultimodalEmbeddingClient = createVoyageMultimodalEmbeddingClient(
		config.openRouterApiKey ?? "",
	);
	const reductoClient = createReductoClient(config.reductoApiKey ?? "");
	const doclingClient = createDoclingClient({
		baseUrl: config.doclingUrl,
		...(config.doclingApiKey !== undefined && { apiKey: config.doclingApiKey }),
	});
	const paddleOcrClient = createPaddleOcrClient({ baseUrl: config.paddleOcrUrl });
	const videoClient = new VoyageVideoClient(
		new VoyageMultimodalClient({ apiKey: config.voyageApiKey }),
		undefined,
		35_000,
		`${config.assetDir}/.voyage-scene-checkpoints`,
	);

	// --- LLM Client (for chunk enrichment) ---
	// Empty-string fallback: enrichment calls will fail gracefully per-chunk
	// (reported in failedChunkIds) rather than crashing the pipeline.
	const llmClient = createLLMClient(config.openRouterApiKey ?? "");

	// --- Pipeline ---
	const pipeline = createIndexingPipeline(
		{
			documentRepo: new DocumentFetcherAdapter(documentRepo),
			embeddingClient: new EmbedderAdapter(embeddingClient),
			vectorStore: new VectorStorerAdapter(qdrantClient),
			graphStore: new GraphStorerAdapter(neo4jClient),
			embeddingsCache: new EmbeddingsCacheAdapter(embeddingsCacheRepo),
			jobRepo: new JobTrackerAdapter(indexingJobRepo),
			chunkEnricher: new ChunkEnricherAdapter(llmClient, aiModelSettingsRepo),
			transcriptNormalizer: createLlmTranscriptChunkNormalizer(llmClient, aiModelSettingsRepo),
		},
		{
			enrichChunks: true,
			embeddingModel: embeddingClient.getModel(),
			tokenCounter,
		},
	);

	return {
		deps: {
			documentRepo,
			aiModelSettingsRepo,
			llmClient,
			approvalRepo,
			indexingJobRepo,
			sourceAssetRepo,
			assetStorage,
			pipeline,
			inngest,
			deepgramClient,
			geminiVisionClient,
			tableVisionClient,
			cohereEmbeddingClient,
			voyageMultimodalEmbeddingClient,
			reductoClient,
			doclingClient,
			paddleOcrClient,
			videoClient,
			voyageEmbeddingClient: embeddingClient,
			qdrantClient,
			tokenCounter,
			...(config.readwiseToken !== undefined && { readwiseToken: config.readwiseToken }),
		},
		close: () => neo4jClient.close(),
	};
}
