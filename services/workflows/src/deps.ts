/**
 * Workflow Dependencies
 *
 * Factory functions for creating dependencies used by Inngest functions.
 * These are created at runtime to support testing with mocks.
 */

import { createRequire } from "node:module";
import type {
	DistillDeps,
	GapQueueAutomationDeps,
	IngestDeps,
	IngestHighlightsDeps,
	PublishingPlatformDeps,
	TopicPageGenerationDeps,
} from "@my-second-brain/app";
import type {
	IAiModelSettingsRepository,
	IAiUsageRepository,
	IApprovalRepository,
	ICreatorRepository,
	IDecisionRecordRepository,
	IDocumentRepository,
	IEmbeddingClient,
	IEventRepository,
	IGapQueueRepository,
	IGraphStore,
	ILLMClient,
	IProposalRepository,
	IRadarResearchClient,
	IReaderClient,
	IReadwiseClient,
	IRerankClient,
	IResearchRadarAutomationRepository,
	IRunRepository,
	ISnipdClient,
	ISourceProfileRepository,
	ISynthesisRepository,
	IVectorStore,
} from "@my-second-brain/app";
import type { PublishingPlatformAdapterRegistry } from "@my-second-brain/app/ports/publishing";
import { getMaybeEnv, getRequiredEnv } from "@my-second-brain/shared";
import type { ConceptResolverDeps } from "./concept-resolver/index.ts";
import { type RunLogger, createRunLogger } from "./run-logger.ts";

const require = createRequire(import.meta.url);
type EmbeddingCacheCleanupRepository = NonNullable<IngestDeps["embeddingCache"]>;

// =============================================================================
// Types
// =============================================================================

/**
 * All dependencies for workflow functions
 */
export interface WorkflowDeps {
	// Repository dependencies
	readonly documentRepo: IDocumentRepository;
	readonly sourceProfileRepo: ISourceProfileRepository;
	readonly gapQueueRepo: IGapQueueRepository;
	readonly proposalRepo: IProposalRepository;
	readonly approvalRepo: IApprovalRepository;
	readonly eventRepo: IEventRepository;
	readonly decisionRecordRepo: IDecisionRecordRepository;
	readonly runRepo: IRunRepository;
	readonly embeddingCacheRepo: EmbeddingCacheCleanupRepository;
	readonly synthesisRepo: ISynthesisRepository;
	readonly aiUsageRepo: IAiUsageRepository;
	readonly aiModelSettingsRepo: IAiModelSettingsRepository;
	readonly creatorRepo: ICreatorRepository;
	readonly researchRadarAutomationRepo: IResearchRadarAutomationRepository;

	// Client dependencies
	readonly readerClient: IReaderClient;
	readonly llmClient: ILLMClient;
	readonly radarResearchClient: IRadarResearchClient;
	readonly readwiseClient: IReadwiseClient;
	readonly snipdClient?: ISnipdClient;

	// Vector and graph store dependencies (for concept resolution)
	readonly vectorStore: IVectorStore;
	readonly graphStore: IGraphStore;
	readonly embeddingClient: IEmbeddingClient;
	readonly rerankClient: IRerankClient;
	readonly publishingPlatformAdapters: PublishingPlatformAdapterRegistry;
}

/**
 * Configuration for creating dependencies
 */
export interface DepsConfig {
	/** Database connection string (POSTGRES_URL) */
	readonly databaseUrl: string;
	/** Readwise Reader + Highlights API token */
	readonly readwiseToken: string;
	/** Snipd Obsidian export token. Podcast enrichment remains optional. */
	readonly snipdApiKey?: string;
	/** Firebase refresh token for Snipd's full-episode transcript GraphQL API. */
	readonly snipdFirebaseRefreshToken?: string;
	/** Public Firebase web/mobile API key paired with the Snipd refresh token. */
	readonly snipdFirebaseApiKey?: string;
	/** OpenRouter API key (for LLM calls) */
	readonly openRouterApiKey: string;
	/** Voyage AI API key (for text embeddings) */
	readonly voyageApiKey: string;
	/** Cohere API key (for reranking) */
	readonly cohereApiKey: string;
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
}

// =============================================================================
// Dependency Subsets
// =============================================================================

/**
 * Create ingest dependencies from full dependencies
 */
export function createIngestDeps(deps: WorkflowDeps): IngestDeps {
	return {
		readerClient: deps.readerClient,
		documentRepo: deps.documentRepo,
		eventRepo: deps.eventRepo,
		sourceProfileRepo: deps.sourceProfileRepo,
		gapQueueRepo: deps.gapQueueRepo,
		llmClient: deps.llmClient,
		aiModelSettingsRepo: deps.aiModelSettingsRepo,
		decisionRecordRepo: deps.decisionRecordRepo,
		vectorStore: deps.vectorStore,
		graphStore: deps.graphStore,
		approvalRepo: deps.approvalRepo,
		readwiseClient: deps.readwiseClient,
		embeddingCache: deps.embeddingCacheRepo,
	};
}

/**
 * Create highlight ingest dependencies from full dependencies
 */
export function createHighlightIngestDeps(deps: WorkflowDeps): IngestHighlightsDeps {
	return {
		readwiseClient: deps.readwiseClient,
		documentRepo: deps.documentRepo,
		eventRepo: deps.eventRepo,
		sourceProfileRepo: deps.sourceProfileRepo,
		gapQueueRepo: deps.gapQueueRepo,
		llmClient: deps.llmClient,
		aiModelSettingsRepo: deps.aiModelSettingsRepo,
		decisionRecordRepo: deps.decisionRecordRepo,
		...(deps.snipdClient !== undefined && { snipdClient: deps.snipdClient }),
	};
}

/**
 * Create distill dependencies from full dependencies
 */
export function createDistillDeps(deps: WorkflowDeps): DistillDeps {
	return {
		llmClient: deps.llmClient,
		aiModelSettingsRepo: deps.aiModelSettingsRepo,
		readwiseClient: deps.readwiseClient,
		readerClient: deps.readerClient,
		documentRepo: deps.documentRepo,
		proposalRepo: deps.proposalRepo,
		approvalRepo: deps.approvalRepo,
		eventRepo: deps.eventRepo,
		graphStore: deps.graphStore,
	};
}

/**
 * Create concept resolver dependencies from full dependencies
 */
export function createConceptResolverDeps(deps: WorkflowDeps): ConceptResolverDeps {
	return {
		vectorStore: deps.vectorStore,
		graphStore: deps.graphStore,
		embeddingClient: deps.embeddingClient,
		rerankClient: deps.rerankClient,
		llmClient: deps.llmClient,
		aiModelSettingsRepo: deps.aiModelSettingsRepo,
	};
}

/**
 * Create Gap Queue automation dependencies from full workflow dependencies.
 */
export function createGapQueueAutomationDeps(deps: WorkflowDeps): GapQueueAutomationDeps {
	return {
		sourceProfileRepo: deps.sourceProfileRepo,
		gapQueueRepo: deps.gapQueueRepo,
		documentRepo: deps.documentRepo,
		readerClient: deps.readerClient,
		llmClient: deps.llmClient,
		aiModelSettingsRepo: deps.aiModelSettingsRepo,
		decisionRecordRepo: deps.decisionRecordRepo,
	};
}

/**
 * Create Topic Page refresh dependencies from full workflow dependencies.
 */
export function createTopicPageGenerationDeps(deps: WorkflowDeps): TopicPageGenerationDeps {
	return {
		synthesisRepo: deps.synthesisRepo,
		aiUsageRepo: deps.aiUsageRepo,
		llmClient: deps.llmClient,
		aiModelSettingsRepo: deps.aiModelSettingsRepo,
		decisionRecordRepo: deps.decisionRecordRepo,
	};
}

export function createPublishingPlatformDeps(deps: WorkflowDeps): PublishingPlatformDeps {
	return {
		creatorRepo: deps.creatorRepo,
		publishingPlatformAdapters: deps.publishingPlatformAdapters,
	};
}

/**
 * Create a run logger instance from workflow dependencies
 */
export function createRunLoggerFromDeps(deps: WorkflowDeps): RunLogger {
	return createRunLogger(deps.runRepo);
}

// Re-export run logger types
export {
	createRunLogger,
	type RunLogger,
	type RunLogOptions,
	type RunContext,
	type RunLogResult,
} from "./run-logger.ts";

// =============================================================================
// Real Factory
// =============================================================================

/**
 * Create real workflow dependencies wired to production clients.
 *
 * Returns deps plus a `close()` function for graceful Neo4j driver shutdown.
 */
export function createWorkflowDeps(config: DepsConfig): {
	deps: WorkflowDeps;
	close: () => Promise<void>;
} {
	const {
		createApprovalRepository,
		createAiModelSettingsRepository,
		createAiUsageRepository,
		createDatabase,
		createDecisionRecordRepository,
		createDocumentRepository,
		createEmbeddingsCacheRepository,
		createEventRepository,
		createGapQueueRepository,
		createCreatorRepository,
		createLinkedInPublishingAdapter,
		createLLMClient,
		createNeo4jClient,
		createProposalRepository,
		createQdrantClient,
		createReaderClient,
		createResearchRadarAutomationRepository,
		createOpenRouterRadarResearchClient,
		createReadwiseClient,
		createSnipdClient,
		createRunRepository,
		createSourceProfileRepository,
		createSynthesisRepository,
		createVoyageEmbeddingClient,
		createXPublishingAdapter,
		createRerankClient,
	} = require("@my-second-brain/clients") as typeof import("@my-second-brain/clients");

	// --- Database ---
	const db = createDatabase({ url: config.databaseUrl });

	// Note: clients' repo interfaces diverge from app's port interfaces at the
	// DatabaseError level. The implementations satisfy all methods use-cases call — cast is safe.
	const documentRepo = createDocumentRepository(db) as unknown as IDocumentRepository;
	const sourceProfileRepo = createSourceProfileRepository(
		db,
	) as unknown as ISourceProfileRepository;
	const gapQueueRepo = createGapQueueRepository(db) as unknown as IGapQueueRepository;
	const proposalRepo = createProposalRepository(db) as unknown as IProposalRepository;
	const approvalRepo = createApprovalRepository(db) as unknown as IApprovalRepository;
	const eventRepo = createEventRepository(db) as unknown as IEventRepository;
	const decisionRecordRepo = createDecisionRecordRepository(
		db,
	) as unknown as IDecisionRecordRepository;
	const runRepo = createRunRepository(db) as unknown as IRunRepository;
	const embeddingCacheRepo = createEmbeddingsCacheRepository(
		db,
	) as unknown as EmbeddingCacheCleanupRepository;
	const synthesisRepo = createSynthesisRepository(db) as unknown as ISynthesisRepository;
	const aiUsageRepo = createAiUsageRepository(db) as unknown as IAiUsageRepository;
	const aiModelSettingsRepo = createAiModelSettingsRepository(
		db,
	) as unknown as IAiModelSettingsRepository;
	const creatorRepo = createCreatorRepository(db) as unknown as ICreatorRepository;
	const researchRadarAutomationRepo = createResearchRadarAutomationRepository(
		db,
	) as unknown as IResearchRadarAutomationRepository;

	// --- API clients ---
	const readerClient = createReaderClient(config.readwiseToken);
	const readwiseClient = createReadwiseClient(config.readwiseToken);
	const snipdClient =
		config.snipdApiKey === undefined
			? undefined
			: createSnipdClient(config.snipdApiKey, {
					...(config.snipdFirebaseRefreshToken !== undefined && {
						firebaseRefreshToken: config.snipdFirebaseRefreshToken,
					}),
					...(config.snipdFirebaseApiKey !== undefined && {
						firebaseApiKey: config.snipdFirebaseApiKey,
					}),
				});
	const llmClient = createLLMClient(config.openRouterApiKey);
	const radarResearchClient = createOpenRouterRadarResearchClient(config.openRouterApiKey);
	const embeddingClient = createVoyageEmbeddingClient(config.voyageApiKey, {
		openRouterFallbackApiKey: config.openRouterApiKey,
	});
	const rerankClient = createRerankClient(config.cohereApiKey);

	// --- Data stores ---
	const vectorStore = createQdrantClient(config.qdrantUrl, {
		...(config.qdrantApiKey !== undefined && { apiKey: config.qdrantApiKey }),
	}) as unknown as IVectorStore;

	const neo4jClient = createNeo4jClient(config.neo4jUri, config.neo4jUser, config.neo4jPassword);

	return {
		deps: {
			documentRepo,
			sourceProfileRepo,
			gapQueueRepo,
			proposalRepo,
			approvalRepo,
			eventRepo,
			decisionRecordRepo,
			runRepo,
			embeddingCacheRepo,
			synthesisRepo,
			aiUsageRepo,
			aiModelSettingsRepo,
			creatorRepo,
			researchRadarAutomationRepo,
			readerClient,
			llmClient,
			radarResearchClient,
			readwiseClient,
			...(snipdClient !== undefined && { snipdClient }),
			vectorStore,
			graphStore: neo4jClient,
			embeddingClient,
			rerankClient,
			publishingPlatformAdapters: {
				linkedin: createLinkedInPublishingAdapter(),
				x: createXPublishingAdapter(),
			},
		},
		close: () => neo4jClient.close(),
	};
}

// =============================================================================
// Environment Helpers
// =============================================================================

/**
 * Get required environment variable or throw
 */
/**
 * Get dependency configuration from environment
 */
export function getDepsConfigFromEnv(): DepsConfig {
	const config: DepsConfig = {
		databaseUrl: getRequiredEnv("POSTGRES_URL"),
		readwiseToken: getRequiredEnv("READWISE_TOKEN"),
		openRouterApiKey: getRequiredEnv("OPENROUTER_API_KEY"),
		voyageApiKey: getRequiredEnv("VOYAGE_API_KEY"),
		cohereApiKey: getRequiredEnv("COHERE_API_KEY"),
		qdrantUrl: getRequiredEnv("QDRANT_URL"),
		neo4jUri: getRequiredEnv("NEO4J_URI"),
		neo4jUser: getRequiredEnv("NEO4J_USER"),
		neo4jPassword: getRequiredEnv("NEO4J_PASSWORD"),
	};

	const qdrantApiKey = getMaybeEnv("QDRANT_API_KEY");
	const snipdApiKey = getMaybeEnv("SNIPD_API_KEY");
	const snipdFirebaseRefreshToken = getMaybeEnv("SNIPD_FIREBASE_REFRESH_TOKEN");
	const snipdFirebaseApiKey = getMaybeEnv("SNIPD_FIREBASE_API_KEY");
	return {
		...config,
		...(qdrantApiKey !== undefined && { qdrantApiKey }),
		...(snipdApiKey !== undefined && snipdApiKey.length > 0 && { snipdApiKey }),
		...(snipdFirebaseRefreshToken !== undefined &&
			snipdFirebaseRefreshToken.length > 0 && { snipdFirebaseRefreshToken }),
		...(snipdFirebaseApiKey !== undefined &&
			snipdFirebaseApiKey.length > 0 && { snipdFirebaseApiKey }),
	};
}
