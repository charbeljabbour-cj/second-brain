/**
 * tRPC Context
 *
 * Defines the context available to all tRPC procedures.
 * Context is created per-request and contains dependencies and request info.
 */

import type { Context as HonoContext } from "hono";

// =============================================================================
// Port Imports (Interfaces)
// =============================================================================

import type { IResearchRadarAutomationRepository } from "@my-second-brain/app";
import type { IAiModelCatalogClient } from "@my-second-brain/app/ports/ai-models";
import type { IEmbeddingClient } from "@my-second-brain/app/ports/embedding";
import type { IGraphStore } from "@my-second-brain/app/ports/graph-store";
import type { ILLMClient } from "@my-second-brain/app/ports/llm";
import type { PublishingPlatformAdapterRegistry } from "@my-second-brain/app/ports/publishing";
import type { IReaderClient } from "@my-second-brain/app/ports/reader";
import type { IReadwiseClient } from "@my-second-brain/app/ports/readwise";
import type {
	IAiModelSettingsRepository,
	IAiUsageRepository,
	IApprovalRepository,
	ICreatorRepository,
	IDecisionRecordRepository,
	IDocumentRepository,
	IEventRepository,
	IGapQueueRepository,
	IProposalRepository,
	IRejectionRepository,
	ISourceProfileRepository,
	ISynthesisRepository,
} from "@my-second-brain/app/ports/repositories";
import type { IRerankClient } from "@my-second-brain/app/ports/reranker";
import type { IVectorStore } from "@my-second-brain/app/ports/vector-store";
import type { IngestDeps } from "@my-second-brain/app/use-cases/ingest";
import type { QueryEmbeddingClientRegistry } from "@my-second-brain/app/use-cases/query";
import type { IIndexingJobRepository, ISourceAssetRepository } from "@my-second-brain/clients";

// =============================================================================
// Context Types
// =============================================================================

/**
 * All external dependencies required by use cases
 */
export interface Dependencies {
	readonly notebook?: ReturnType<
		typeof import("@my-second-brain/clients/postgres").createNotebookRepository
	>;
	// API Clients
	readonly readerClient: IReaderClient;
	readonly readwiseClient: IReadwiseClient;
	readonly llmClient: ILLMClient;
	readonly aiModelCatalogClient: IAiModelCatalogClient;
	readonly embeddingClient: IEmbeddingClient;
	readonly queryEmbeddingClients?: QueryEmbeddingClientRegistry;
	readonly rerankClient: IRerankClient;
	readonly publishingPlatformAdapters: PublishingPlatformAdapterRegistry;

	// Data Stores
	readonly vectorStore: IVectorStore;
	readonly graphStore: IGraphStore;

	// Repositories
	readonly documentRepo: IDocumentRepository;
	readonly sourceProfileRepo: ISourceProfileRepository;
	readonly sourceAssetRepo: ISourceAssetRepository;
	readonly gapQueueRepo: IGapQueueRepository;
	readonly synthesisRepo: ISynthesisRepository;
	readonly creatorRepo: ICreatorRepository;
	readonly researchRadarAutomationRepo: IResearchRadarAutomationRepository;
	readonly proposalRepo: IProposalRepository;
	readonly approvalRepo: IApprovalRepository;
	readonly eventRepo: IEventRepository;
	readonly embeddingCacheRepo: NonNullable<IngestDeps["embeddingCache"]>;
	readonly rejectionRepo: IRejectionRepository;
	readonly aiUsageRepo: IAiUsageRepository;
	readonly aiModelSettingsRepo: IAiModelSettingsRepository;
	readonly decisionRecordRepo?: IDecisionRecordRepository;
	readonly indexingJobRepo: IIndexingJobRepository;
}

/**
 * Request metadata extracted from HTTP context
 */
export interface RequestInfo {
	readonly requestId: string;
	readonly timestamp: Date;
	readonly ip: string | null;
	readonly userAgent: string | null;
}

/**
 * Authentication information
 */
export interface AuthInfo {
	readonly authenticated: boolean;
	readonly source: "hmac" | "bearer" | "none";
	readonly userId?: string;
	readonly sessionId?: string | null;
	readonly actor?: "machine" | "user";
}

/**
 * Full tRPC context available to all procedures
 */
export interface TRPCContext {
	readonly deps: Dependencies;
	readonly request: RequestInfo;
	readonly auth: AuthInfo;
}

// =============================================================================
// Context Factory
// =============================================================================

/**
 * Options for creating context
 */
export interface CreateContextOptions {
	readonly honoContext: HonoContext;
	readonly deps: Dependencies;
}

/**
 * Generate a unique request ID
 */
function generateRequestId(): string {
	return `req_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Create tRPC context from Hono request context
 */
export function createContext(opts: CreateContextOptions): TRPCContext {
	const { honoContext, deps } = opts;
	const req = honoContext.req;

	// Extract request metadata
	const requestInfo: RequestInfo = {
		requestId: generateRequestId(),
		timestamp: new Date(),
		ip: req.header("x-forwarded-for") ?? req.header("x-real-ip") ?? null,
		userAgent: req.header("user-agent") ?? null,
	};

	// Auth info is set by middleware - default to unauthenticated
	const authInfo: AuthInfo = honoContext.get("auth") ?? {
		authenticated: false,
		source: "none",
	};

	return {
		deps,
		request: requestInfo,
		auth: authInfo,
	};
}

// =============================================================================
// Context Type Export for Procedures
// =============================================================================

export type Context = TRPCContext;
