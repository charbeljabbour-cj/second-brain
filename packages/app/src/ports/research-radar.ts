import type { Result } from "@my-second-brain/shared";
import type { DatabaseError, RepositoryResult, ResearchRadarDomain } from "./repositories.ts";

export type RadarResearchPlatform = "x" | "linkedin" | "web";
export type ResearchRadarRunTrigger = "manual" | "scheduled";
export type ResearchRadarScheduleCadence = "daily" | "weekly" | "interval";
export type ResearchRadarRunStatus =
	| "queued"
	| "running"
	| "completed"
	| "partial"
	| "failed"
	| "cancelled";

export interface RadarResearchScope {
	readonly domains: readonly ResearchRadarDomain[];
	readonly platforms: readonly RadarResearchPlatform[];
	readonly lookbackHours: number;
	readonly keywords: readonly string[];
	readonly excludedTerms: readonly string[];
	readonly watchedAccounts: readonly string[];
	readonly language: string;
	readonly region: string | null;
	readonly maxCandidates: number;
	readonly minConfidence: number;
}

export interface RadarResearchMetrics {
	readonly likes?: number;
	readonly replies?: number;
	readonly reposts?: number;
	readonly comments?: number;
	readonly views?: number;
}

export interface RadarResearchObservationInput {
	readonly platform: RadarResearchPlatform;
	readonly externalId: string;
	readonly url: string;
	readonly title: string;
	readonly excerpt: string;
	readonly author: string | null;
	readonly publishedAt: Date | null;
	readonly metrics: RadarResearchMetrics;
}

export interface RadarResearchCandidate {
	readonly title: string;
	readonly summary: string;
	readonly domain: ResearchRadarDomain;
	readonly observedAt: Date;
	readonly confidence: number;
	readonly momentumScore: number;
	readonly relevanceScore: number;
	readonly whyTrending: string;
	readonly observations: readonly RadarResearchObservationInput[];
}

export interface RadarResearchClientResult {
	readonly model: string;
	readonly usage: {
		readonly promptTokens: number;
		readonly completionTokens: number;
		readonly totalTokens: number;
		readonly cost?: number;
	};
	readonly searchedAt: Date;
	readonly candidates: readonly RadarResearchCandidate[];
}

export interface RadarResearchClientError {
	readonly code: "UNAVAILABLE" | "RATE_LIMITED" | "INVALID_RESPONSE" | "AUTHENTICATION";
	readonly message: string;
	readonly retryAfterMs?: number;
}

export interface IRadarResearchClient {
	research(
		scope: RadarResearchScope,
	): Promise<Result<RadarResearchClientResult, RadarResearchClientError>>;
}

export interface ResearchRadarRun {
	readonly id: string;
	readonly profileId: string | null;
	readonly scheduleId: string | null;
	readonly trigger: ResearchRadarRunTrigger;
	readonly status: ResearchRadarRunStatus;
	readonly scope: RadarResearchScope;
	readonly modelId: string | null;
	readonly startedAt: Date | null;
	readonly finishedAt: Date | null;
	readonly candidateCount: number;
	readonly createdItemCount: number;
	readonly duplicateCount: number;
	readonly observationCount: number;
	readonly errorMessage: string | null;
	readonly metadata: Record<string, unknown>;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface ResearchRadarProfile {
	readonly id: string;
	readonly name: string;
	readonly scope: RadarResearchScope;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewResearchRadarProfile {
	readonly name: string;
	readonly scope: RadarResearchScope;
}

export interface ResearchRadarSchedule {
	readonly id: string;
	readonly profileId: string;
	readonly name: string;
	readonly cadence: ResearchRadarScheduleCadence;
	readonly intervalDays: number | null;
	readonly weekdays: readonly number[];
	readonly localTime: string;
	readonly timezone: string;
	readonly enabled: boolean;
	readonly nextRunAt: Date;
	readonly lastRunAt: Date | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface NewResearchRadarSchedule {
	readonly profileId: string;
	readonly name: string;
	readonly cadence: ResearchRadarScheduleCadence;
	readonly intervalDays?: number | null;
	readonly weekdays?: readonly number[];
	readonly localTime: string;
	readonly timezone: string;
	readonly enabled?: boolean;
	readonly nextRunAt: Date;
}

export interface ResearchRadarScheduleUpdate {
	readonly name?: string;
	readonly cadence?: ResearchRadarScheduleCadence;
	readonly intervalDays?: number | null;
	readonly weekdays?: readonly number[];
	readonly localTime?: string;
	readonly timezone?: string;
	readonly enabled?: boolean;
	readonly nextRunAt?: Date;
	readonly lastRunAt?: Date | null;
}

export interface NewResearchRadarRun {
	readonly profileId?: string | null;
	readonly scheduleId?: string | null;
	readonly trigger: ResearchRadarRunTrigger;
	readonly scope: RadarResearchScope;
	readonly deduplicationKey: string;
	readonly metadata?: Record<string, unknown>;
}

export interface ResearchRadarRunUpdate {
	readonly status?: ResearchRadarRunStatus;
	readonly modelId?: string | null;
	readonly startedAt?: Date | null;
	readonly finishedAt?: Date | null;
	readonly candidateCount?: number;
	readonly createdItemCount?: number;
	readonly duplicateCount?: number;
	readonly observationCount?: number;
	readonly errorMessage?: string | null;
	readonly metadata?: Record<string, unknown>;
}

export interface ResearchRadarObservation {
	readonly id: string;
	readonly platform: RadarResearchPlatform;
	readonly externalId: string;
	readonly url: string;
	readonly title: string;
	readonly excerpt: string;
	readonly author: string | null;
	readonly publishedAt: Date | null;
	readonly metrics: RadarResearchMetrics;
	readonly createdAt: Date;
	readonly updatedAt: Date;
}

export interface IResearchRadarAutomationRepository {
	createResearchRadarProfile(data: NewResearchRadarProfile): RepositoryResult<ResearchRadarProfile>;
	findResearchRadarProfileById(id: string): RepositoryResult<ResearchRadarProfile | null>;
	createResearchRadarSchedule(
		data: NewResearchRadarSchedule,
	): RepositoryResult<ResearchRadarSchedule>;
	findResearchRadarSchedules(): RepositoryResult<readonly ResearchRadarSchedule[]>;
	findDueResearchRadarSchedules(
		now: Date,
		limit: number,
	): RepositoryResult<readonly ResearchRadarSchedule[]>;
	updateResearchRadarSchedule(
		id: string,
		data: ResearchRadarScheduleUpdate,
	): RepositoryResult<ResearchRadarSchedule | null>;
	createResearchRadarRun(data: NewResearchRadarRun): RepositoryResult<ResearchRadarRun>;
	findResearchRadarRunById(id: string): RepositoryResult<ResearchRadarRun | null>;
	claimResearchRadarRun(
		id: string,
		startedAt: Date,
		staleBefore: Date,
	): RepositoryResult<ResearchRadarRun | null>;
	findRecoverableResearchRadarRuns(
		staleBefore: Date,
		limit: number,
	): RepositoryResult<readonly ResearchRadarRun[]>;
	findResearchRadarRuns(
		limit: number,
		offset: number,
	): RepositoryResult<{ readonly items: readonly ResearchRadarRun[]; readonly total: number }>;
	updateResearchRadarRun(
		id: string,
		data: ResearchRadarRunUpdate,
	): RepositoryResult<ResearchRadarRun | null>;
	findResearchRadarItemIdByDeduplicationKey(key: string): RepositoryResult<string | null>;
	upsertResearchRadarObservation(
		observation: RadarResearchObservationInput,
	): RepositoryResult<ResearchRadarObservation>;
	findResearchRadarObservationsByItemId(
		itemId: string,
	): RepositoryResult<readonly ResearchRadarObservation[]>;
	findResearchRadarObservationsByItemIds(
		itemIds: readonly string[],
	): RepositoryResult<Readonly<Record<string, readonly ResearchRadarObservation[]>>>;
	linkResearchRadarRunObservation(runId: string, observationId: string): RepositoryResult<boolean>;
	linkResearchRadarItemObservation(
		itemId: string,
		observationId: string,
	): RepositoryResult<boolean>;
}

export type ResearchRadarAutomationError =
	| DatabaseError
	| RadarResearchClientError
	| {
			readonly code: "INVALID_STATE" | "NOT_FOUND" | "INVALID_INPUT";
			readonly message: string;
	  };
