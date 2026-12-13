import { ResearchRadarSource } from "@my-second-brain/domain";
import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import type { ICreatorRepository, ISynthesisRepository } from "../ports/repositories.ts";
import type {
	IRadarResearchClient,
	IResearchRadarAutomationRepository,
	RadarResearchCandidate,
	RadarResearchObservationInput,
	ResearchRadarAutomationError,
	ResearchRadarRunStatus,
} from "../ports/research-radar.ts";
import { ingestResearchRadarItem } from "./research-radar.ts";

const RADAR_PROMPT_VERSION = "research-radar-v1";
const RADAR_PIPELINE_VERSION = "1";
const RADAR_RUN_LEASE_MS = 30 * 60 * 1000;

export interface ExecuteResearchRadarRunInput {
	readonly runId: string;
}

export interface ExecuteResearchRadarRunDeps {
	readonly automationRepo: IResearchRadarAutomationRepository;
	readonly creatorRepo: ICreatorRepository;
	readonly synthesisRepo: ISynthesisRepository;
	readonly researchClient: IRadarResearchClient;
	readonly now?: () => Date;
}

export interface ExecuteResearchRadarRunResult {
	readonly runId: string;
	readonly status: Extract<ResearchRadarRunStatus, "completed" | "partial">;
	readonly candidates: number;
	readonly createdItems: number;
	readonly duplicates: number;
	readonly observations: number;
}

export async function executeResearchRadarRun(
	input: ExecuteResearchRadarRunInput,
	deps: ExecuteResearchRadarRunDeps,
): Promise<Result<ExecuteResearchRadarRunResult, ResearchRadarAutomationError>> {
	const now = deps.now ?? (() => new Date());
	const runResult = await deps.automationRepo.findResearchRadarRunById(input.runId);
	if (isErr(runResult)) return runResult;
	if (runResult.value === null) {
		return err({ code: "NOT_FOUND", message: "Research Radar run was not found." });
	}
	if (runResult.value.status === "completed" || runResult.value.status === "partial") {
		return ok({
			runId: runResult.value.id,
			status: runResult.value.status,
			candidates: runResult.value.candidateCount,
			createdItems: runResult.value.createdItemCount,
			duplicates: runResult.value.duplicateCount,
			observations: runResult.value.observationCount,
		});
	}
	const startedAt = now();
	const staleBefore = new Date(startedAt.getTime() - RADAR_RUN_LEASE_MS);
	if (!isClaimableRun(runResult.value, staleBefore)) {
		return err({
			code: "INVALID_STATE",
			message: `Research Radar run is ${runResult.value.status}, not claimable.`,
		});
	}
	const run = runResult.value;

	const started = await deps.automationRepo.claimResearchRadarRun(
		input.runId,
		startedAt,
		staleBefore,
	);
	if (isErr(started)) return started;
	if (started.value === null) {
		return err({
			code: "INVALID_STATE",
			message: "Research Radar run was already claimed by another worker.",
		});
	}

	const researched = await deps.researchClient.research(run.scope);
	if (isErr(researched)) {
		await deps.automationRepo.updateResearchRadarRun(input.runId, {
			status: "failed",
			finishedAt: now(),
			errorMessage: researched.error.message,
		});
		return researched;
	}

	const candidates = researched.value.candidates
		.filter((candidate) => isEligibleCandidate(candidate, run.scope, researched.value.searchedAt))
		.slice(0, run.scope.maxCandidates);
	let createdItems = 0;
	let duplicates = 0;
	let observations = 0;
	const failures: string[] = [];

	for (const candidate of candidates) {
		const outcome = await processResearchCandidate(input.runId, candidate, deps, {
			modelId: researched.value.model,
			searchedAt: researched.value.searchedAt,
		});
		createdItems += outcome.createdItems;
		duplicates += outcome.duplicates;
		observations += outcome.observations;
		failures.push(...outcome.failures);
	}

	const status: "completed" | "partial" = failures.length === 0 ? "completed" : "partial";
	const updated = await deps.automationRepo.updateResearchRadarRun(input.runId, {
		status,
		modelId: researched.value.model,
		finishedAt: now(),
		candidateCount: candidates.length,
		createdItemCount: createdItems,
		duplicateCount: duplicates,
		observationCount: observations,
		errorMessage: failures.length > 0 ? failures.join("\n") : null,
		metadata: {
			usage: researched.value.usage,
			searchedAt: researched.value.searchedAt.toISOString(),
			failures,
		},
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) {
		return err({ code: "NOT_FOUND", message: "Research Radar run disappeared after execution." });
	}
	return ok({
		runId: input.runId,
		status,
		candidates: candidates.length,
		createdItems,
		duplicates,
		observations,
	});
}

function isClaimableRun(
	run: { readonly status: ResearchRadarRunStatus; readonly startedAt: Date | null },
	staleBefore: Date,
): boolean {
	return (
		run.status === "queued" ||
		run.status === "failed" ||
		(run.status === "running" &&
			(run.startedAt === null || run.startedAt.getTime() <= staleBefore.getTime()))
	);
}

interface ResearchCandidateOutcome {
	readonly createdItems: number;
	readonly duplicates: number;
	readonly observations: number;
	readonly failures: readonly string[];
}

interface ResearchGenerationContext {
	readonly modelId: string;
	readonly searchedAt: Date;
}

async function processResearchCandidate(
	runId: string,
	candidate: RadarResearchCandidate,
	deps: ExecuteResearchRadarRunDeps,
	generation: ResearchGenerationContext,
): Promise<ResearchCandidateOutcome> {
	const failures: string[] = [];
	const persisted = await persistObservations(runId, candidate.observations, deps.automationRepo);
	if (isErr(persisted)) return failedCandidate(persisted.error.message);

	const deduplicationKey = buildResearchRadarDeduplicationKey(candidate);
	const existing =
		await deps.automationRepo.findResearchRadarItemIdByDeduplicationKey(deduplicationKey);
	if (isErr(existing)) {
		return failedCandidate(existing.error.message, persisted.value.length);
	}
	if (existing.value !== null) {
		await linkItemObservations(existing.value, persisted.value, deps.automationRepo, failures);
		return {
			createdItems: 0,
			duplicates: 1,
			observations: persisted.value.length,
			failures,
		};
	}

	const created = await ingestResearchCandidate(
		runId,
		candidate,
		deduplicationKey,
		deps,
		generation,
	);
	if (isErr(created)) {
		return failedCandidate(created.error.message, persisted.value.length);
	}
	await linkItemObservations(created.value.id, persisted.value, deps.automationRepo, failures);
	return {
		createdItems: 1,
		duplicates: 0,
		observations: persisted.value.length,
		failures,
	};
}

function ingestResearchCandidate(
	runId: string,
	candidate: RadarResearchCandidate,
	deduplicationKey: string,
	deps: ExecuteResearchRadarRunDeps,
	generation: ResearchGenerationContext,
) {
	const platforms = unique(candidate.observations.map((observation) => observation.platform));
	return ingestResearchRadarItem(
		{
			title: candidate.title,
			summary: candidate.summary,
			domain: candidate.domain,
			source: ResearchRadarSource.aiResearch,
			url: candidate.observations[0]?.url ?? null,
			observedAt: candidate.observedAt,
			deduplicationKey,
			metadata: {
				researchRadarRunId: runId,
				modelId: generation.modelId,
				promptVersion: RADAR_PROMPT_VERSION,
				pipelineVersion: RADAR_PIPELINE_VERSION,
				generatedAt: generation.searchedAt.toISOString(),
				confidence: candidate.confidence,
				momentumScore: candidate.momentumScore,
				relevanceScore: candidate.relevanceScore,
				whyTrending: candidate.whyTrending,
				platforms,
				evidenceCount: candidate.observations.length,
			},
		},
		{ creatorRepo: deps.creatorRepo, synthesisRepo: deps.synthesisRepo },
	);
}

function failedCandidate(message: string, observations = 0): ResearchCandidateOutcome {
	return { createdItems: 0, duplicates: 0, observations, failures: [message] };
}

function isEligibleCandidate(
	candidate: RadarResearchCandidate,
	scope: {
		readonly domains: readonly string[];
		readonly platforms: readonly string[];
		readonly minConfidence: number;
		readonly lookbackHours: number;
	},
	searchedAt: Date,
): boolean {
	const lowerBound = searchedAt.getTime() - scope.lookbackHours * 60 * 60 * 1000;
	const upperBound = searchedAt.getTime() + 5 * 60 * 1000;
	const observedTime = candidate.observedAt.getTime();
	const knownPublicationTimes = candidate.observations
		.map((observation) => observation.publishedAt?.getTime())
		.filter((value): value is number => value !== undefined);
	return (
		candidate.confidence >= scope.minConfidence &&
		scope.domains.includes(candidate.domain) &&
		observedTime >= lowerBound &&
		observedTime <= upperBound &&
		knownPublicationTimes.every((value) => value >= lowerBound && value <= upperBound) &&
		candidate.observations.length > 0 &&
		candidate.observations.every((observation) => scope.platforms.includes(observation.platform))
	);
}

async function persistObservations(
	runId: string,
	inputs: readonly RadarResearchObservationInput[],
	repo: IResearchRadarAutomationRepository,
): Promise<Result<readonly string[], ResearchRadarAutomationError>> {
	const ids: string[] = [];
	for (const input of inputs) {
		const observation = await repo.upsertResearchRadarObservation(input);
		if (isErr(observation)) return observation;
		const linked = await repo.linkResearchRadarRunObservation(runId, observation.value.id);
		if (isErr(linked)) return linked;
		ids.push(observation.value.id);
	}
	return ok(ids);
}

async function linkItemObservations(
	itemId: string,
	observationIds: readonly string[],
	repo: IResearchRadarAutomationRepository,
	failures: string[],
): Promise<void> {
	for (const observationId of observationIds) {
		const linked = await repo.linkResearchRadarItemObservation(itemId, observationId);
		if (isErr(linked)) failures.push(linked.error.message);
	}
}

function buildResearchRadarDeduplicationKey(candidate: RadarResearchCandidate): string {
	const normalizedTitle = candidate.title
		.normalize("NFKC")
		.toLocaleLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim()
		.replace(/\s+/g, "-");
	return `${candidate.domain}:${normalizedTitle}`.slice(0, 512);
}

function unique(values: readonly string[]): readonly string[] {
	return [...new Set(values)];
}
