/**
 * Qdrant Vector Store Client
 *
 * Implements IVectorStore interface for vector operations via Qdrant.
 * Uses native fetch API for HTTP requests.
 */

import type { VectorStoreError as AppVectorStoreError } from "@my-second-brain/app/errors";
import type {
	IVectorStore,
	NamedVectorPoint,
	NamedVectorUpdatePoint,
	VectorFilter,
	VectorPoint,
	VectorPointPayload,
	VectorScrollOptions,
	VectorScrollResult,
	VectorSearchOptions,
	VectorSearchResult,
	VectorSnapshot,
} from "@my-second-brain/app/ports/vector-store";
import type { PointType, SparseVector } from "@my-second-brain/domain";
import { type Result, err, ok } from "@my-second-brain/shared";
import { vectorStoreError } from "./errors.ts";

// =============================================================================
// Configuration
// =============================================================================

const DEFAULT_COLLECTION = "my_second_brain";
const DEFAULT_VECTOR_SIZE = 1536;
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 500;
const textDenseVectorName = "text_dense" as const;
const imageDenseVectorName = "image_dense" as const;
const imageDenseVoyageVectorName = "image_dense_voyage_mm35" as const;
const videoSceneVectorName = "video_scene" as const;
const voyageVideoVectorName = "video_scene_voyage_mm35" as const;
const audioTextVectorName = "audio_text" as const;
const nextPageOffsetKey = "next_page_offset" as const;
const withPayloadKey = "with_payload" as const;
const withVectorKey = "with_vector" as const;
const scoreThresholdKey = "score_threshold" as const;
const sparseVectorsKey = "sparse_vectors" as const;
const apiKeyHeader = "api-key";
const contentTypeHeader = "Content-Type";

/**
 * Named vector configurations for multimodal content.
 * Each modality uses a separate named vector with its own dimensionality.
 */
export const NAMED_VECTOR_CONFIG = {
	/** Text embeddings via Voyage AI voyage-4-large (1024d native) */
	[textDenseVectorName]: { size: 1024, distance: "Cosine" as const },
	/** Image embeddings via Cohere Embed v4 embed-v4.0 (1536d native — no output_dimension sent) */
	[imageDenseVectorName]: { size: 1536, distance: "Cosine" as const },
	/** Primary image embeddings via OpenRouter Voyage Multimodal 3.5 (1024d) */
	[imageDenseVoyageVectorName]: { size: 1024, distance: "Cosine" as const },
	/** Video scene embeddings via TwelveLabs Marengo (512d) */
	[videoSceneVectorName]: { size: 512, distance: "Cosine" as const },
	/** Direct Voyage sampled-frame sequences; legacy Marengo vectors are preserved. */
	[voyageVideoVectorName]: { size: 1024, distance: "Cosine" as const },
	/** Audio transcript embeddings, same as text via Voyage AI (1024d) */
	[audioTextVectorName]: { size: 1024, distance: "Cosine" as const },
} as const;

export type NamedVectorName = keyof typeof NAMED_VECTOR_CONFIG;

interface QdrantClientConfig {
	readonly url: string;
	readonly apiKey?: string;
	readonly collection?: string;
	readonly vectorSize?: number;
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
}

// =============================================================================
// Qdrant Types
// =============================================================================

/**
 * Qdrant point with support for named dense and sparse vectors.
 * The vector field always uses named format (Record) since the collection
 * is created in multi-vector mode: text_dense, image_dense, etc. + "sparse".
 */
interface QdrantPoint {
	readonly id: string;
	readonly vector: Record<string, unknown> | readonly number[];
	readonly payload: Record<string, unknown>;
}

interface QdrantSearchResult {
	readonly id: string | number;
	readonly score: number;
	readonly payload?: Record<string, unknown>;
	readonly vector?: readonly number[] | Record<string, unknown>;
}

interface QdrantScrollResult {
	readonly points: QdrantSearchResult[];
	readonly [nextPageOffsetKey]: string | number | null;
}

// =============================================================================
// Client Implementation
// =============================================================================

export class QdrantClient implements IVectorStore {
	private readonly url: string;
	private readonly apiKey?: string;
	private readonly collection: string;
	private readonly vectorSize: number;
	private readonly maxRetries: number;
	private readonly baseDelayMs: number;

	constructor(config: QdrantClientConfig) {
		this.url = config.url.replace(/\/$/, ""); // Remove trailing slash
		if (config.apiKey !== undefined) {
			this.apiKey = config.apiKey;
		}
		this.collection = config.collection ?? DEFAULT_COLLECTION;
		this.vectorSize = config.vectorSize ?? DEFAULT_VECTOR_SIZE;
		this.maxRetries = config.maxRetries ?? MAX_RETRIES;
		this.baseDelayMs = config.baseDelayMs ?? BASE_DELAY_MS;
	}

	// ---------------------------------------------------------------------------
	// IVectorStore Implementation
	// ---------------------------------------------------------------------------

	async upsert(point: VectorPoint): Promise<Result<void, AppVectorStoreError>> {
		return this.upsertBatch([point]);
	}

	async upsertNamedVectors(
		points: readonly NamedVectorPoint[],
	): Promise<Result<void, AppVectorStoreError>> {
		if (points.length === 0) {
			return ok(undefined);
		}

		const qdrantPoints = points.map((p) => {
			const vector: Record<string, unknown> = Object.fromEntries(
				Object.entries(p.vectors).map(([name, vec]) => [name, [...vec]]),
			);
			if (p.sparseVector !== undefined && p.sparseVector.indices.length > 0) {
				vector["sparse"] = {
					indices: [...p.sparseVector.indices],
					values: [...p.sparseVector.values],
				};
			}
			return {
				id: p.id,
				vector,
				payload: p.payload,
			};
		});

		return this.upsertPoints(qdrantPoints, "upsertNamedVectors");
	}

	async updateNamedVectors(
		points: readonly NamedVectorUpdatePoint[],
	): Promise<Result<void, AppVectorStoreError>> {
		if (points.length === 0) {
			return ok(undefined);
		}

		const qdrantPoints = points.map((p) => ({
			id: p.id,
			vector: Object.fromEntries(Object.entries(p.vectors).map(([name, vec]) => [name, [...vec]])),
		}));
		const body = JSON.stringify({ points: qdrantPoints });
		const path = `/collections/${this.collection}/points/vectors?wait=true`;
		const result = await this.request<{ status: string }>(
			path,
			{ method: "PUT", body },
			"updateNamedVectors",
		);

		if (!result.ok) {
			if (result.error.message.toLowerCase().includes("not found")) {
				const ensureResult = await this.ensureCollection();
				if (!ensureResult.ok) return ensureResult;
				const retry = await this.request<{ status: string }>(
					path,
					{ method: "PUT", body },
					"updateNamedVectors",
				);
				if (!retry.ok) return retry;
				return ok(undefined);
			}
			return result;
		}

		return ok(undefined);
	}

	async upsertBatch(points: readonly VectorPoint[]): Promise<Result<void, AppVectorStoreError>> {
		if (points.length === 0) {
			return ok(undefined);
		}

		// Use named vector format — our collection uses named vectors exclusively.
		// Text chunks from the IndexingPipeline are stored in "text_dense" so they
		// are discoverable by both the legacy and multimodal search paths.
		const qdrantPoints: QdrantPoint[] = points.map((p) => {
			const payload = transformPayloadToQdrant(p.payload);
			const vector: Record<string, unknown> = {
				[textDenseVectorName]: [...p.vector],
			};
			if (p.sparseVector !== undefined && p.sparseVector.indices.length > 0) {
				vector["sparse"] = {
					indices: [...p.sparseVector.indices],
					values: [...p.sparseVector.values],
				};
			}
			return { id: p.id, vector, payload };
		});

		return this.upsertPoints(qdrantPoints, "upsert");
	}

	/**
	 * Send a batch of pre-formatted Qdrant points to the points endpoint.
	 *
	 * On 404 (collection deleted after startup), automatically recreates the
	 * collection via ensureCollection() and retries the upsert once.
	 */
	private async upsertPoints(
		qdrantPoints: readonly QdrantPoint[],
		operation: string,
	): Promise<Result<void, AppVectorStoreError>> {
		const body = JSON.stringify({ points: qdrantPoints });
		const path = `/collections/${this.collection}/points?wait=true`;

		const result = await this.request<{ status: string }>(path, { method: "PUT", body }, operation);

		if (!result.ok) {
			// If the collection was deleted after startup (e.g. by bun run reset),
			// recreate it and retry once — ensureCollection() is idempotent.
			if (result.error.message.toLowerCase().includes("not found")) {
				const ensureResult = await this.ensureCollection();
				if (!ensureResult.ok) return ensureResult;
				const retry = await this.request<{ status: string }>(
					path,
					{ method: "PUT", body },
					operation,
				);
				if (!retry.ok) return retry;
				return ok(undefined);
			}
			return result;
		}

		return ok(undefined);
	}

	async search(
		vector: readonly number[],
		options?: VectorSearchOptions,
	): Promise<Result<readonly VectorSearchResult[], AppVectorStoreError>> {
		// Delegate to searchNamedVector("text_dense") so the legacy search path
		// queries the same slot that upsertBatch writes to, making plain-text
		// article chunks visible to both legacy and multimodal search.
		return this.searchNamedVector(textDenseVectorName, vector, options);
	}

	async scroll(
		options?: VectorScrollOptions,
	): Promise<Result<VectorScrollResult, AppVectorStoreError>> {
		const limit = options?.limit ?? 100;
		const withPayload = options?.withPayload ?? true;
		const withVector = options?.withVector ?? false;

		const body: Record<string, unknown> = {
			limit,
			[withPayloadKey]: withPayload,
			[withVectorKey]: withVector,
		};

		if (options?.filter !== undefined) {
			body["filter"] = buildQdrantFilter(options.filter);
		}

		if (options?.offset !== undefined) {
			body["offset"] = options.offset;
		}

		const result = await this.request<QdrantScrollResult>(
			`/collections/${this.collection}/points/scroll`,
			{
				method: "POST",
				body: JSON.stringify(body),
			},
			"scroll",
		);

		if (!result.ok) {
			return result;
		}

		const points = result.value.points.map(transformSearchResult);
		const nextOffset = result.value[nextPageOffsetKey]?.toString() ?? null;

		return ok({
			points,
			nextOffset,
		});
	}

	async get(id: string): Promise<Result<VectorSearchResult | null, AppVectorStoreError>> {
		const result = await this.getMany([id]);

		if (!result.ok) {
			return result;
		}

		return ok(result.value[0] ?? null);
	}

	async getMany(
		ids: readonly string[],
		withVectors = false,
	): Promise<Result<readonly VectorSearchResult[], AppVectorStoreError>> {
		if (ids.length === 0) {
			return ok([]);
		}

		const result = await this.request<QdrantSearchResult[]>(
			`/collections/${this.collection}/points`,
			{
				method: "POST",
				body: JSON.stringify({
					ids: [...ids],
					[withPayloadKey]: true,
					[withVectorKey]: withVectors,
				}),
			},
			"get",
		);

		if (!result.ok) {
			return result;
		}

		const results = result.value.map(transformSearchResult);
		return ok(results);
	}

	async delete(id: string): Promise<Result<void, AppVectorStoreError>> {
		return this.deleteMany([id]);
	}

	async deleteMany(ids: readonly string[]): Promise<Result<void, AppVectorStoreError>> {
		if (ids.length === 0) {
			return ok(undefined);
		}

		const result = await this.request<{ status: string }>(
			`/collections/${this.collection}/points/delete?wait=true`,
			{
				method: "POST",
				body: JSON.stringify({
					points: [...ids],
				}),
			},
			"delete",
		);

		if (!result.ok) {
			return result;
		}

		return ok(undefined);
	}

	/** Merge payload fields into existing points without replacing their vectors. */
	async setPayload(
		ids: readonly string[],
		payload: Record<string, unknown>,
	): Promise<Result<void, AppVectorStoreError>> {
		if (ids.length === 0) return ok(undefined);

		const result = await this.request<{ status: string }>(
			`/collections/${this.collection}/points/payload?wait=true`,
			{
				method: "POST",
				body: JSON.stringify({ payload, points: [...ids] }),
			},
			"setPayload",
		);
		if (!result.ok) return result;
		return ok(undefined);
	}

	async deleteByFilter(filter: VectorFilter): Promise<Result<number, AppVectorStoreError>> {
		const qdrantFilter = buildQdrantFilter(filter);

		// First count matching points
		const countResult = await this.count(filter);
		if (!countResult.ok) {
			return countResult;
		}

		const countBefore = countResult.value;

		if (countBefore === 0) {
			return ok(0);
		}

		// Delete matching points
		const result = await this.request<{ status: string }>(
			`/collections/${this.collection}/points/delete?wait=true`,
			{
				method: "POST",
				body: JSON.stringify({
					filter: qdrantFilter,
				}),
			},
			"deleteByFilter",
		);

		if (!result.ok) {
			return result;
		}

		return ok(countBefore);
	}

	async count(filter?: VectorFilter): Promise<Result<number, AppVectorStoreError>> {
		const body: Record<string, unknown> = {
			exact: true,
		};

		if (filter !== undefined) {
			body["filter"] = buildQdrantFilter(filter);
		}

		const result = await this.request<{ count: number }>(
			`/collections/${this.collection}/points/count`,
			{
				method: "POST",
				body: JSON.stringify(body),
			},
			"count",
		);

		if (!result.ok) {
			return result;
		}

		return ok(result.value.count);
	}

	async searchNamedVector(
		vectorName: string,
		vector: readonly number[],
		options?: VectorSearchOptions,
	): Promise<Result<readonly VectorSearchResult[], AppVectorStoreError>> {
		const limit = options?.limit ?? 10;
		const scoreThreshold = options?.scoreThreshold ?? 0.0;
		const withPayload = options?.withPayload ?? true;

		const body: Record<string, unknown> = {
			vector: {
				name: vectorName,
				vector: [...vector],
			},
			limit,
			[scoreThresholdKey]: scoreThreshold,
			[withPayloadKey]: withPayload,
		};

		if (options?.filter !== undefined) {
			body["filter"] = buildQdrantFilter(options.filter);
		}

		const result = await this.request<QdrantSearchResult[]>(
			`/collections/${this.collection}/points/search`,
			{
				method: "POST",
				body: JSON.stringify(body),
			},
			"searchNamedVector",
		);

		if (!result.ok) {
			return result;
		}

		const results = result.value.map(transformSearchResult);
		return ok(results);
	}

	async searchSparse(
		sparseVector: SparseVector,
		options?: VectorSearchOptions,
	): Promise<Result<readonly VectorSearchResult[], AppVectorStoreError>> {
		if (sparseVector.indices.length === 0) {
			return ok([]);
		}

		const limit = options?.limit ?? 10;
		const scoreThreshold = options?.scoreThreshold ?? 0.0;
		const withPayload = options?.withPayload ?? true;

		const body: Record<string, unknown> = {
			vector: {
				name: "sparse",
				vector: {
					indices: [...sparseVector.indices],
					values: [...sparseVector.values],
				},
			},
			limit,
			[scoreThresholdKey]: scoreThreshold,
			[withPayloadKey]: withPayload,
		};

		if (options?.filter !== undefined) {
			body["filter"] = buildQdrantFilter(options.filter);
		}

		const result = await this.request<QdrantSearchResult[]>(
			`/collections/${this.collection}/points/search`,
			{
				method: "POST",
				body: JSON.stringify(body),
			},
			"searchSparse",
		);

		if (!result.ok) {
			return result;
		}

		const results = result.value.map(transformSearchResult);
		return ok(results);
	}

	async isReady(): Promise<Result<boolean, AppVectorStoreError>> {
		// Qdrant wraps collection info in { "result": { "status": "green", ... } }.
		// The request() helper already unwraps the outer "result" key, so result.value
		// IS the collection-info object — not { result: { ... } }.
		const result = await this.request<{ status: string }>(
			`/collections/${this.collection}`,
			{ method: "GET" },
			"isReady",
		);

		if (!result.ok) {
			// Collection not found → not ready (will be created by ensureCollection)
			if (result.error.message.includes("404") || result.error.message.includes("not found")) {
				return ok(false);
			}
			return result;
		}

		return ok(result.value.status === "green");
	}

	// ---------------------------------------------------------------------------
	// Collection Management (not part of interface but useful)
	// ---------------------------------------------------------------------------

	async createCollection(): Promise<Result<void, AppVectorStoreError>> {
		const body = {
			vectors: {
				size: this.vectorSize,
				distance: "Cosine",
			},
		};

		const result = await this.request<{ result: boolean }>(
			`/collections/${this.collection}`,
			{
				method: "PUT",
				body: JSON.stringify(body),
			},
			"createCollection",
		);

		if (!result.ok) {
			return result;
		}

		return ok(undefined);
	}

	async deleteCollection(): Promise<Result<void, AppVectorStoreError>> {
		const result = await this.request<{ result: boolean }>(
			`/collections/${this.collection}`,
			{ method: "DELETE" },
			"deleteCollection",
		);

		if (!result.ok) {
			return result;
		}

		return ok(undefined);
	}

	/**
	 * Ensure the collection exists, creating it if necessary.
	 *
	 * Creates a unified collection with named vectors for every modality:
	 *   text_dense  — plain-text articles + PDF text chunks (Voyage AI 1024d)
	 *   image_dense — image embeddings (Cohere embed-v4.0 1536d)
	 *   video_scene — video scene embeddings (TwelveLabs Marengo 3.0 512d)
	 *   audio_text  — audio transcript embeddings (Voyage AI 1024d)
	 *   sparse      — BM25 sparse vector for keyword search
	 *
	 * All pipelines (IndexingPipeline via upsertBatch, plus process-document /
	 * process-audio / process-image via upsertNamedVectors) write to the same
	 * named slots, so both legacy and multimodal search find all content.
	 *
	 * Safe to call on every startup — no-op if the collection is already healthy.
	 */
	async ensureCollection(): Promise<Result<void, AppVectorStoreError>> {
		const ready = await this.isReady();
		if (!ready.ok) return ready;
		if (ready.value === true) {
			const validation = await this.validateNamedVectors();
			if (!validation.ok) return validation;
			for (const name of validation.value) {
				const config = NAMED_VECTOR_CONFIG[name as NamedVectorName];
				if (config === undefined) continue;
				const addResult = await this.request<unknown>(
					`/collections/${this.collection}/vectors/${name}?wait=true`,
					{
						method: "PUT",
						body: JSON.stringify({ dense: { size: config.size, distance: config.distance } }),
					},
					"ensureNamedVector",
				);
				if (!addResult.ok) return addResult;
			}
			return ok(undefined);
		}

		// All modalities use named vectors — no unnamed default slot.
		const vectors: Record<string, { size: number; distance: string }> = {};
		for (const [name, cfg] of Object.entries(NAMED_VECTOR_CONFIG)) {
			vectors[name] = { size: cfg.size, distance: cfg.distance };
		}

		const body = {
			vectors,
			[sparseVectorsKey]: { sparse: {} },
		};

		const result = await this.request<{ result: boolean }>(
			`/collections/${this.collection}`,
			{
				method: "PUT",
				body: JSON.stringify(body),
			},
			"ensureCollection",
		);

		if (!result.ok) return result;
		return ok(undefined);
	}

	/**
	 * Validate that the collection has the expected named vectors configured.
	 * Returns the list of missing vector names, or empty array if all are present.
	 */
	async validateNamedVectors(): Promise<Result<readonly string[], AppVectorStoreError>> {
		// Same unwrapping note as isReady(): request() strips the outer "result" key,
		// so result.value is the collection-info object directly.
		const result = await this.request<{
			config: {
				params: {
					vectors?: Record<string, unknown>;
				};
			};
		}>(`/collections/${this.collection}`, { method: "GET" }, "validateNamedVectors");

		if (!result.ok) {
			return result;
		}

		const existingVectors = result.value.config.params.vectors ?? {};
		const expectedNames = Object.keys(NAMED_VECTOR_CONFIG);
		const missing = expectedNames.filter((name) => !(name in existingVectors));

		return ok(missing);
	}

	// ---------------------------------------------------------------------------
	// Private Helpers
	// ---------------------------------------------------------------------------

	private async request<T>(
		path: string,
		init: RequestInit,
		operation: string,
	): Promise<Result<T, AppVectorStoreError>> {
		let lastError: AppVectorStoreError | undefined;

		for (let attempt = 0; attempt < this.maxRetries; attempt++) {
			try {
				const headers: Record<string, string> = {
					[contentTypeHeader]: "application/json",
				};

				if (this.apiKey !== undefined) {
					headers[apiKeyHeader] = this.apiKey;
				}

				const response = await fetch(`${this.url}${path}`, {
					...init,
					headers: {
						...headers,
						...init.headers,
					},
				});

				// Handle rate limiting (Qdrant uses 429)
				if (response.status === 429) {
					if (attempt < this.maxRetries - 1) {
						await this.delay(this.baseDelayMs * 2 ** attempt);
						continue;
					}
				}

				// Handle not found
				if (response.status === 404) {
					return err({
						code: "VECTOR_STORE_ERROR",
						message: `Resource not found: ${path}`,
						operation,
					});
				}

				// Handle other HTTP errors
				if (!response.ok) {
					const errorText = await response.text().catch(() => "Unknown error");
					return err({
						code: "VECTOR_STORE_ERROR",
						message: `Qdrant error (${response.status}): ${errorText}`,
						operation,
					});
				}

				// Parse JSON response
				const data = (await response.json()) as { result?: T };

				// Qdrant wraps responses in { result: ... } for some endpoints
				const result = data.result !== undefined ? data.result : (data as unknown as T);

				return ok(result as T);
			} catch (error) {
				lastError = vectorStoreError(
					`Network error: ${error instanceof Error ? error.message : "Unknown error"}`,
					operation,
					error,
				);

				// Retry on network errors with exponential backoff
				if (attempt < this.maxRetries - 1) {
					await this.delay(this.baseDelayMs * 2 ** attempt);
				}
			}
		}

		return err(lastError ?? vectorStoreError("Max retries exceeded", operation));
	}

	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, ms));
	}
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Transform our payload to Qdrant format.
 * Exported for unit testing.
 */
export function transformPayloadToQdrant(payload: VectorPointPayload): Record<string, unknown> {
	return {
		pointType: payload.pointType,
		documentId: payload.documentId,
		text: payload.text,
		createdAt: payload.createdAt.toISOString(),
		...(payload.chunkId !== undefined && { chunkId: payload.chunkId }),
		...(payload.highlightId !== undefined && { highlightId: payload.highlightId }),
		...(payload.charStart !== undefined && { charStart: payload.charStart }),
		...(payload.charEnd !== undefined && { charEnd: payload.charEnd }),
		...(payload.section !== undefined && { section: payload.section }),
		...(payload.tags !== undefined && { tags: [...payload.tags] }),
		...(payload.concepts !== undefined && { concepts: [...payload.concepts] }),
		...(payload.updatedAt !== undefined && {
			updatedAt: Math.floor(payload.updatedAt.getTime() / 1000),
		}),
		...(payload.category !== undefined && { category: payload.category }),
		...(payload.location !== undefined && { location: payload.location }),
		...(payload.metadata !== undefined && { metadata: payload.metadata }),
		...(payload.summary !== undefined && { summary: payload.summary }),
		...(payload.keywords !== undefined && { keywords: [...payload.keywords] }),
		...(payload.hypotheticalQuestions !== undefined && {
			hypotheticalQuestions: [...payload.hypotheticalQuestions],
		}),
	};
}

/**
 * Transform Qdrant search result to our format.
 * Exported for unit testing.
 */
export function transformSearchResult(result: QdrantSearchResult): VectorSearchResult {
	const payload = result.payload ?? {};
	const metadata = extractPayloadMetadata(payload);
	const vector = result.vector !== undefined ? transformQdrantVector(result.vector) : undefined;

	return {
		id: result.id.toString(),
		score: result.score,
		...(vector !== undefined && { vector }),
		payload: {
			pointType: (payload["pointType"] as PointType) ?? "raw_chunk",
			documentId: (payload["documentId"] as string) ?? "",
			text: (payload["text"] as string) ?? "",
			createdAt: payload["createdAt"] ? new Date(payload["createdAt"] as string) : new Date(),
			...(payload["chunkId"] !== undefined && { chunkId: payload["chunkId"] as string }),
			...(payload["highlightId"] !== undefined && {
				highlightId: payload["highlightId"] as string,
			}),
			...(payload["charStart"] !== undefined && { charStart: payload["charStart"] as number }),
			...(payload["charEnd"] !== undefined && { charEnd: payload["charEnd"] as number }),
			...(payload["section"] !== undefined && { section: payload["section"] as string }),
			...(payload["tags"] !== undefined && { tags: payload["tags"] as readonly string[] }),
			...(payload["concepts"] !== undefined && {
				concepts: payload["concepts"] as readonly string[],
			}),
			...(payload["updatedAt"] !== undefined && {
				updatedAt: new Date((payload["updatedAt"] as number) * 1000),
			}),
			...(payload["category"] !== undefined && { category: payload["category"] as string }),
			...(payload["location"] !== undefined && { location: payload["location"] as string }),
			...(metadata !== undefined && { metadata }),
			...(payload["summary"] !== undefined && { summary: payload["summary"] as string }),
			...(payload["keywords"] !== undefined && {
				keywords: payload["keywords"] as readonly string[],
			}),
			...(payload["hypotheticalQuestions"] !== undefined && {
				hypotheticalQuestions: payload["hypotheticalQuestions"] as readonly string[],
			}),
		},
	};
}

function transformQdrantVector(
	vector: readonly number[] | Record<string, unknown>,
): VectorSnapshot | undefined {
	if (Array.isArray(vector)) return vector;

	const namedVectors = Object.entries(vector).reduce<
		Record<string, readonly number[] | SparseVector>
	>((acc, [name, value]) => {
		if (isNumberArray(value)) {
			acc[name] = value;
			return acc;
		}

		if (isSparseVector(value)) {
			acc[name] = {
				indices: value.indices,
				values: value.values,
			};
		}

		return acc;
	}, {});

	return Object.keys(namedVectors).length > 0 ? namedVectors : undefined;
}

function isNumberArray(value: unknown): value is readonly number[] {
	return Array.isArray(value) && value.every((item) => typeof item === "number");
}

function isSparseVector(value: unknown): value is SparseVector {
	if (!isRecord(value)) return false;
	return isNumberArray(value["indices"]) && isNumberArray(value["values"]);
}

const knownPayloadKeys = new Set([
	"pointType",
	"documentId",
	"text",
	"createdAt",
	"chunkId",
	"highlightId",
	"charStart",
	"charEnd",
	"section",
	"tags",
	"concepts",
	"updatedAt",
	"category",
	"location",
	"metadata",
	"summary",
	"keywords",
	"hypotheticalQuestions",
]);

function extractPayloadMetadata(
	payload: Record<string, unknown>,
): Record<string, unknown> | undefined {
	const metadata =
		isRecord(payload["metadata"]) && !Array.isArray(payload["metadata"])
			? { ...payload["metadata"] }
			: {};

	for (const [key, value] of Object.entries(payload)) {
		if (!knownPayloadKeys.has(key)) {
			metadata[key] = value;
		}
	}

	return Object.keys(metadata).length > 0 ? metadata : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Build Qdrant filter from our filter type.
 * Exported for unit testing.
 */
export function buildQdrantFilter(filter: VectorFilter): Record<string, unknown> {
	const must: Array<Record<string, unknown>> = [];

	if (filter.pointType !== undefined) {
		const types = Array.isArray(filter.pointType) ? filter.pointType : [filter.pointType];
		must.push({
			key: "pointType",
			match: types.length === 1 ? { value: types[0] } : { any: types },
		});
	}

	if (filter.documentId !== undefined) {
		const ids = Array.isArray(filter.documentId) ? filter.documentId : [filter.documentId];
		must.push({
			key: "documentId",
			match: ids.length === 1 ? { value: ids[0] } : { any: ids },
		});
	}

	if (filter.tags !== undefined && filter.tags.length > 0) {
		// Match any of the tags
		must.push({
			key: "tags",
			match: { any: [...filter.tags] },
		});
	}

	if (filter.concepts !== undefined && filter.concepts.length > 0) {
		// Match any of the concepts
		must.push({
			key: "concepts",
			match: { any: [...filter.concepts] },
		});
	}

	if (filter.dateRange !== undefined) {
		const range: Record<string, number> = {};
		if (filter.dateRange.from !== undefined) {
			range["gte"] = Math.floor(filter.dateRange.from.getTime() / 1000);
		}
		if (filter.dateRange.to !== undefined) {
			range["lte"] = Math.floor(filter.dateRange.to.getTime() / 1000);
		}
		if (Object.keys(range).length > 0) {
			must.push({
				key: "updatedAt",
				range,
			});
		}
	}

	if (filter.categories !== undefined && filter.categories.length > 0) {
		must.push({
			key: "category",
			match:
				filter.categories.length === 1
					? { value: filter.categories[0] }
					: { any: [...filter.categories] },
		});
	}

	if (filter.locations !== undefined && filter.locations.length > 0) {
		must.push({
			key: "location",
			match:
				filter.locations.length === 1
					? { value: filter.locations[0] }
					: { any: [...filter.locations] },
		});
	}

	return { must };
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a Qdrant client instance
 */
export function createQdrantClient(
	url: string,
	options?: {
		apiKey?: string;
		collection?: string;
		vectorSize?: number;
	},
): IVectorStore & {
	getMany: (
		ids: readonly string[],
		withVectors?: boolean,
	) => Promise<
		Result<
			readonly import("@my-second-brain/app/ports/vector-store").VectorSearchResult[],
			AppVectorStoreError
		>
	>;
	upsertNamedVectors: (
		points: readonly NamedVectorPoint[],
	) => Promise<Result<void, AppVectorStoreError>>;
	updateNamedVectors: (
		points: readonly import("@my-second-brain/app/ports/vector-store").NamedVectorUpdatePoint[],
	) => Promise<Result<void, AppVectorStoreError>>;
	setPayload: (
		ids: readonly string[],
		payload: Record<string, unknown>,
	) => Promise<Result<void, AppVectorStoreError>>;
	ensureCollection: () => Promise<Result<void, AppVectorStoreError>>;
	createCollection: () => Promise<Result<void, AppVectorStoreError>>;
	deleteCollection: () => Promise<Result<void, AppVectorStoreError>>;
	validateNamedVectors: () => Promise<Result<readonly string[], AppVectorStoreError>>;
	searchNamedVector: (
		vectorName: string,
		vector: readonly number[],
		options?: import("@my-second-brain/app/ports/vector-store").VectorSearchOptions,
	) => Promise<
		Result<
			readonly import("@my-second-brain/app/ports/vector-store").VectorSearchResult[],
			AppVectorStoreError
		>
	>;
	searchSparse: (
		sparseVector: SparseVector,
		options?: import("@my-second-brain/app/ports/vector-store").VectorSearchOptions,
	) => Promise<
		Result<
			readonly import("@my-second-brain/app/ports/vector-store").VectorSearchResult[],
			AppVectorStoreError
		>
	>;
} {
	return new QdrantClient({
		url,
		...(options?.apiKey !== undefined && { apiKey: options.apiKey }),
		...(options?.collection !== undefined && { collection: options.collection }),
		...(options?.vectorSize !== undefined && { vectorSize: options.vectorSize }),
	});
}
