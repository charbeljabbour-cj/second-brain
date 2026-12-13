/**
 * Vector index repair/backfill use case.
 *
 * Repairs derived Qdrant point fields in place without re-embedding source
 * documents or rebuilding graph state.
 */

import { type PointType, type SparseVector, generateSparseVector } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import { type IndexError, indexValidationError, vectorStoreError } from "../errors.ts";
import type {
	IVectorStore,
	NamedVectorPoint,
	VectorFilter,
	VectorPointPayload,
	VectorScrollOptions,
	VectorScrollResult,
	VectorSearchResult,
	VectorSnapshot,
} from "../ports/vector-store.ts";

export type VectorRepairKind = "sparse" | "payload_text";

export interface RepairVectorIndexInput {
	readonly repairs?: readonly VectorRepairKind[];
	readonly dryRun?: boolean;
	readonly batchSize?: number;
	readonly limit?: number;
	readonly pointTypes?: readonly PointType[];
	readonly documentIds?: readonly string[];
}

export interface VectorRepairResult {
	readonly dryRun: boolean;
	readonly repairs: readonly VectorRepairKind[];
	readonly scanned: number;
	readonly eligible: number;
	readonly repaired: number;
	readonly wouldRepair: number;
	readonly skipped: number;
	readonly failed: number;
	readonly repairCounts: Record<VectorRepairKind, number>;
	readonly skipReasons: Record<VectorRepairSkipReason, number>;
	readonly completed: boolean;
	readonly nextOffset: string | null;
}

export interface VectorRepairDeps {
	readonly vectorStore: Pick<IVectorStore, "scroll" | "upsertNamedVectors">;
}

type VectorRepairSkipReason =
	| "already_complete"
	| "missing_vector"
	| "missing_text"
	| "non_text_vector"
	| "empty_sparse";

interface RepairCandidate {
	readonly point: NamedVectorPoint;
	readonly repairs: readonly VectorRepairKind[];
}

interface NamedVectorParts {
	readonly denseVectors: Record<string, readonly number[]>;
	readonly sparseVector?: SparseVector;
}

interface NormalizedRepairInput {
	readonly repairs: readonly VectorRepairKind[];
	readonly dryRun: boolean;
	readonly batchSize: number;
	readonly limit?: number;
}

interface RepairScanState {
	offset?: string;
	remaining?: number;
	hasMore: boolean;
	completed: boolean;
	nextOffset: string | null;
}

type RepairAccumulator = ReturnType<typeof createEmptyRepairResult>;
type UpsertNamedVectors = NonNullable<IVectorStore["upsertNamedVectors"]>;

const sparseRepairKind = "sparse";
const payloadTextRepairKind = "payload_text";
const alreadyCompleteReason = "already_complete";
const missingVectorReason = "missing_vector";
const missingTextReason = "missing_text";
const nonTextVectorReason = "non_text_vector";
const emptySparseReason = "empty_sparse";
const textDenseVectorName = "text_dense";
const audioTextVectorName = "audio_text";
const sparseVectorName = "sparse";

const defaultRepairs: readonly VectorRepairKind[] = [payloadTextRepairKind, sparseRepairKind];
const defaultBatchSize = 100;
const maxBatchSize = 500;
const textVectorNames = new Set([textDenseVectorName, audioTextVectorName]);
const validRepairKinds = new Set<VectorRepairKind>([sparseRepairKind, payloadTextRepairKind]);

/**
 * Repair vector points missing derived fields such as sparse vectors.
 */
export async function repairVectorIndex(
	input: RepairVectorIndexInput,
	deps: VectorRepairDeps,
): Promise<Result<VectorRepairResult, IndexError>> {
	const normalized = normalizeRepairInput(input);
	if (isErr(normalized)) return normalized;

	const upsertNamedVectors = deps.vectorStore.upsertNamedVectors?.bind(deps.vectorStore);
	if (!normalized.value.dryRun && upsertNamedVectors === undefined) {
		return err(vectorStoreError("Vector store does not support named-vector upserts", "repair"));
	}

	const result = createEmptyRepairResult(normalized.value.dryRun, normalized.value.repairs);
	const scanResult = await scanRepairPages({
		normalized: normalized.value,
		vectorStore: deps.vectorStore,
		filter: buildRepairFilter(input),
		upsertNamedVectors,
		result,
	});
	if (isErr(scanResult)) return scanResult;

	return ok({
		...result,
		completed: scanResult.value.completed,
		nextOffset: scanResult.value.nextOffset,
	});
}

async function scanRepairPages(input: {
	readonly normalized: NormalizedRepairInput;
	readonly vectorStore: Pick<IVectorStore, "scroll">;
	readonly filter: VectorFilter | undefined;
	readonly upsertNamedVectors: UpsertNamedVectors | undefined;
	readonly result: RepairAccumulator;
}): Promise<
	Result<{ readonly completed: boolean; readonly nextOffset: string | null }, IndexError>
> {
	const state: RepairScanState = {
		hasMore: true,
		completed: true,
		nextOffset: null,
		...(input.normalized.limit !== undefined && { remaining: input.normalized.limit }),
	};

	while (shouldContinueScan(state)) {
		const scrollResult = await scrollRepairPage(input.vectorStore, {
			limit: getPageLimit(input.normalized.batchSize, state.remaining),
			withPayload: true,
			withVector: true,
			...(input.filter !== undefined && { filter: input.filter }),
			...(state.offset !== undefined && { offset: state.offset }),
		});
		if (isErr(scrollResult)) return scrollResult;

		const candidates = collectRepairCandidates(
			scrollResult.value.points,
			input.normalized.repairs,
			input.result,
			state,
		);

		const applyResult = await applyRepairCandidates({
			candidates,
			dryRun: input.normalized.dryRun,
			result: input.result,
			upsertNamedVectors: input.upsertNamedVectors,
		});
		if (isErr(applyResult)) return applyResult;

		advanceRepairScanState(state, scrollResult.value.nextOffset);
	}

	return ok({
		completed: state.completed,
		nextOffset: state.completed ? null : state.nextOffset,
	});
}

async function scrollRepairPage(
	vectorStore: Pick<IVectorStore, "scroll">,
	options: VectorScrollOptions,
): Promise<Result<VectorScrollResult, IndexError>> {
	const scrollResult = await vectorStore.scroll(options);
	if (!isErr(scrollResult)) return scrollResult;

	return err(
		vectorStoreError(
			`Failed to scroll vector points: ${scrollResult.error.message}`,
			"scroll",
			scrollResult.error.cause,
		),
	);
}

function collectRepairCandidates(
	points: readonly VectorSearchResult[],
	repairs: readonly VectorRepairKind[],
	result: RepairAccumulator,
	state: RepairScanState,
): readonly RepairCandidate[] {
	const candidates: RepairCandidate[] = [];
	for (const point of points) {
		result.scanned++;
		if (state.remaining !== undefined) state.remaining--;

		const candidate = buildRepairCandidate(point, repairs);
		recordCandidate(candidate, result, candidates);
	}
	return candidates;
}

function recordCandidate(
	candidate: Result<RepairCandidate, VectorRepairSkipReason>,
	result: RepairAccumulator,
	candidates: RepairCandidate[],
): void {
	if (candidate.ok) {
		result.eligible++;
		for (const repair of candidate.value.repairs) {
			result.repairCounts[repair]++;
		}
		candidates.push(candidate.value);
		return;
	}

	result.skipped++;
	result.skipReasons[candidate.error]++;
}

async function applyRepairCandidates(input: {
	readonly candidates: readonly RepairCandidate[];
	readonly dryRun: boolean;
	readonly result: RepairAccumulator;
	readonly upsertNamedVectors: UpsertNamedVectors | undefined;
}): Promise<Result<void, IndexError>> {
	if (input.dryRun) {
		input.result.wouldRepair += input.candidates.length;
		return ok(undefined);
	}

	if (input.candidates.length === 0 || input.upsertNamedVectors === undefined) {
		return ok(undefined);
	}

	const upsertResult = await input.upsertNamedVectors(
		input.candidates.map((candidate) => candidate.point),
	);
	if (isErr(upsertResult)) {
		return err(
			vectorStoreError(
				`Failed to upsert repaired vector points: ${upsertResult.error.message}`,
				"upsertNamedVectors",
				upsertResult.error.cause,
			),
		);
	}

	input.result.repaired += input.candidates.length;
	return ok(undefined);
}

function shouldContinueScan(state: RepairScanState): boolean {
	return state.hasMore && (state.remaining === undefined || state.remaining > 0);
}

function getPageLimit(batchSize: number, remaining: number | undefined): number {
	return remaining === undefined ? batchSize : Math.min(batchSize, remaining);
}

function advanceRepairScanState(state: RepairScanState, nextOffset: string | null): void {
	state.nextOffset = nextOffset;
	if (nextOffset === null) {
		state.hasMore = false;
		return;
	}
	if (state.remaining !== undefined && state.remaining <= 0) {
		state.hasMore = false;
		state.completed = false;
		return;
	}
	state.offset = nextOffset;
}

function normalizeRepairInput(input: RepairVectorIndexInput): Result<
	{
		readonly repairs: readonly VectorRepairKind[];
		readonly dryRun: boolean;
		readonly batchSize: number;
		readonly limit?: number;
	},
	IndexError
> {
	const requestedRepairs =
		input.repairs !== undefined && input.repairs.length > 0 ? input.repairs : defaultRepairs;
	const repairs: VectorRepairKind[] = [];
	for (const repair of requestedRepairs) {
		if (!validRepairKinds.has(repair)) {
			return err(indexValidationError(`Unknown vector repair kind: ${repair}`, "repairs"));
		}
		if (!repairs.includes(repair)) repairs.push(repair);
	}

	const batchSize = input.batchSize ?? defaultBatchSize;
	if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > maxBatchSize) {
		return err(
			indexValidationError(`batchSize must be between 1 and ${maxBatchSize}`, "batchSize"),
		);
	}
	if (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1)) {
		return err(indexValidationError("limit must be a positive integer when provided", "limit"));
	}

	return ok({
		repairs,
		dryRun: input.dryRun ?? true,
		batchSize,
		...(input.limit !== undefined && { limit: input.limit }),
	});
}

function buildRepairFilter(input: RepairVectorIndexInput): VectorFilter | undefined {
	const filter: VectorFilter = {
		...(input.pointTypes !== undefined &&
			input.pointTypes.length > 0 && {
				pointType: input.pointTypes,
			}),
		...(input.documentIds !== undefined &&
			input.documentIds.length > 0 && {
				documentId: input.documentIds,
			}),
	};

	return Object.keys(filter).length > 0 ? filter : undefined;
}

function createEmptyRepairResult(
	dryRun: boolean,
	repairs: readonly VectorRepairKind[],
): {
	dryRun: boolean;
	repairs: readonly VectorRepairKind[];
	scanned: number;
	eligible: number;
	repaired: number;
	wouldRepair: number;
	skipped: number;
	failed: number;
	repairCounts: Record<VectorRepairKind, number>;
	skipReasons: Record<VectorRepairSkipReason, number>;
} {
	return {
		dryRun,
		repairs,
		scanned: 0,
		eligible: 0,
		repaired: 0,
		wouldRepair: 0,
		skipped: 0,
		failed: 0,
		repairCounts: {
			[sparseRepairKind]: 0,
			[payloadTextRepairKind]: 0,
		},
		skipReasons: {
			[alreadyCompleteReason]: 0,
			[missingVectorReason]: 0,
			[missingTextReason]: 0,
			[nonTextVectorReason]: 0,
			[emptySparseReason]: 0,
		},
	};
}

function buildRepairCandidate(
	point: VectorSearchResult,
	repairs: readonly VectorRepairKind[],
): Result<RepairCandidate, VectorRepairSkipReason> {
	const vectorParts = getNamedVectorParts(point.vector);
	if (vectorParts === null) return err(missingVectorReason);
	if (!hasTextVector(vectorParts.denseVectors)) return err(nonTextVectorReason);

	const searchText = deriveSearchText(point.payload);
	if (searchText === null) return err(missingTextReason);

	const neededRepairs: VectorRepairKind[] = [];
	const payloadTextMissing = point.payload.text.trim().length === 0;
	if (repairs.includes(payloadTextRepairKind) && payloadTextMissing) {
		neededRepairs.push(payloadTextRepairKind);
	}

	let sparseVector = vectorParts.sparseVector;
	if (repairs.includes(sparseRepairKind) && sparseVector === undefined) {
		const generatedSparse = generateSparseVector(searchText);
		if (generatedSparse.indices.length === 0) {
			return neededRepairs.length > 0
				? ok(buildCandidate(point, vectorParts.denseVectors, undefined, searchText, neededRepairs))
				: err(emptySparseReason);
		}
		sparseVector = generatedSparse;
		neededRepairs.push(sparseRepairKind);
	}

	if (neededRepairs.length === 0) return err(alreadyCompleteReason);
	return ok(
		buildCandidate(point, vectorParts.denseVectors, sparseVector, searchText, neededRepairs),
	);
}

function buildCandidate(
	point: VectorSearchResult,
	denseVectors: Record<string, readonly number[]>,
	sparseVector: SparseVector | undefined,
	searchText: string,
	repairs: readonly VectorRepairKind[],
): RepairCandidate {
	return {
		point: {
			id: point.id,
			vectors: denseVectors,
			payload: vectorPayloadToRecord(point.payload, searchText),
			...(sparseVector !== undefined && { sparseVector }),
		},
		repairs,
	};
}

function getNamedVectorParts(vector: VectorSnapshot | undefined): NamedVectorParts | null {
	if (vector === undefined) return null;
	if (Array.isArray(vector)) {
		return { denseVectors: { [textDenseVectorName]: vector } };
	}

	const denseVectors: Record<string, readonly number[]> = {};
	let sparseVector: SparseVector | undefined;

	for (const [name, value] of Object.entries(vector)) {
		if (Array.isArray(value)) {
			denseVectors[name] = value;
		} else if (name === sparseVectorName && value.indices.length > 0) {
			sparseVector = value;
		}
	}

	return Object.keys(denseVectors).length > 0
		? {
				denseVectors,
				...(sparseVector !== undefined && { sparseVector }),
			}
		: null;
}

function hasTextVector(vectors: Record<string, readonly number[]>): boolean {
	return Object.keys(vectors).some((name) => textVectorNames.has(name));
}

function deriveSearchText(payload: VectorPointPayload): string | null {
	const existingText = payload.text.trim();
	if (existingText.length > 0) return existingText;

	const parts = [
		payload.summary,
		readMetadataString(payload.metadata, "description"),
		readMetadataString(payload.metadata, "figureContent"),
		readMetadataString(payload.metadata, "altText"),
		readMetadataString(payload.metadata, "nearbyText"),
		readMetadataString(payload.metadata, "extractedText"),
		readMetadataString(payload.metadata, "contentSummary"),
		readMetadataString(payload.metadata, "text"),
	].filter((part): part is string => part !== undefined && part.trim().length > 0);

	if (parts.length === 0) return null;
	return parts.join("\n\n");
}

function readMetadataString(
	metadata: Record<string, unknown> | undefined,
	key: string,
): string | undefined {
	const value = metadata?.[key];
	return typeof value === "string" ? value : undefined;
}

function vectorPayloadToRecord(payload: VectorPointPayload, text: string): Record<string, unknown> {
	return {
		pointType: payload.pointType,
		documentId: payload.documentId,
		text,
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
