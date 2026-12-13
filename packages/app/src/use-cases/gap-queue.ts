/**
 * Gap Queue Use Cases
 *
 * Coordinates Source Profile gap detection, owner-visible queue items,
 * manual status transitions, and Source Profile state updates.
 */

import {
	GapQueueEventType,
	GapQueueRunStatus,
	GapQueueStatus,
	createGapQueueItemsFromSourceProfile,
	evaluateGapQueueAutomationEligibility,
	getDefaultGapQueueAutomationSettings,
	resolveSourceProfileGap,
	transitionGapQueueStatus,
} from "@my-second-brain/domain";
import type { GapQueueAutomationEligibility } from "@my-second-brain/domain";
import { err, isErr, ok } from "@my-second-brain/shared";
import type { ILLMClient } from "../ports/llm.ts";
import type { IReaderClient } from "../ports/reader.ts";
import type {
	DatabaseError,
	GapQueueAutomationSetting,
	GapQueueEvent,
	GapQueueFilters,
	GapQueueItem,
	GapQueueStatus as GapQueueStatusValue,
	IAiModelSettingsRepository,
	IDecisionRecordRepository,
	IDocumentRepository,
	IGapQueueRepository,
	ISourceProfileRepository,
	NewGapQueueAutomationSetting,
	NewGapQueueEvent,
	NewGapQueueItem,
	PaginatedResult,
	PaginationParams,
	RepositoryResult,
	SourceProfile,
} from "../ports/repositories.ts";
import { runDecision } from "./decision-service.ts";

export interface GapQueueSyncDeps {
	readonly sourceProfileRepo: ISourceProfileRepository;
	readonly gapQueueRepo: IGapQueueRepository;
}

export interface GapQueueTransitionDeps {
	readonly sourceProfileRepo: ISourceProfileRepository;
	readonly gapQueueRepo: IGapQueueRepository;
}

export interface GapQueueAutomationDeps extends GapQueueTransitionDeps {
	readonly documentRepo?: IDocumentRepository;
	readonly readerClient?: IReaderClient;
	readonly executor?: IGapQueueAutomationExecutor;
	readonly llmClient?: ILLMClient;
	readonly decisionRecordRepo?: IDecisionRecordRepository;
	readonly aiModelSettingsRepo?: IAiModelSettingsRepository;
}

export interface GapQueueSyncResult {
	readonly items: readonly GapQueueItem[];
	readonly created: number;
	readonly refreshed: number;
}

export interface GapQueueRebuildResult {
	readonly sourceProfilesScanned: number;
	readonly itemsCreated: number;
	readonly itemsRefreshed: number;
}

export interface GapQueueTransitionCommand {
	readonly id: string;
	readonly status: GapQueueStatusValue;
	readonly reason: string;
	readonly deferredUntil?: Date | null;
	readonly metadata?: Record<string, unknown>;
	readonly now?: Date;
}

export interface GapQueueAutomationSettingsUpdate {
	readonly sourceOrigin: NewGapQueueAutomationSetting["sourceOrigin"];
	readonly autoRunEnabled: boolean;
	readonly allowedGapTypes: readonly string[];
	readonly manualOnlyGapTypes: readonly string[];
	readonly maxAttempts: number;
}

export interface GapQueueAutomationInput {
	readonly limit?: number;
	readonly sourceOrigin?: NewGapQueueAutomationSetting["sourceOrigin"];
	readonly gapType?: string;
}

export interface GapQueueAutomationItemCommand {
	readonly id: string;
}

export type GapQueueAutomationExecutionResult =
	| {
			readonly ok: true;
			readonly reason: string;
			readonly metadata?: Record<string, unknown>;
	  }
	| {
			readonly ok: false;
			readonly retryable: boolean;
			readonly reason: string;
			readonly metadata?: Record<string, unknown>;
	  };

export interface GapQueueAutomationExecutorInput {
	readonly item: GapQueueItem;
	readonly sourceProfile: SourceProfile;
}

export interface IGapQueueAutomationExecutor {
	run(input: GapQueueAutomationExecutorInput): Promise<GapQueueAutomationExecutionResult>;
}

export interface GapQueueAutomationItemResult {
	readonly id: string;
	readonly runStatus: "succeeded" | "retryable_failed" | "terminal_failed" | "refused";
	readonly item: GapQueueItem;
	readonly reason: string;
	readonly eligibility: GapQueueAutomationEligibility | null;
}

export interface GapQueueAutomationRunResult {
	readonly scanned: number;
	readonly succeeded: number;
	readonly retryableFailed: number;
	readonly terminalFailed: number;
	readonly refused: number;
	readonly skippedBySourceOrigin: number;
	readonly results: readonly GapQueueAutomationItemResult[];
}

interface GapQueueCandidateRunResult {
	readonly skippedBySourceOrigin: boolean;
	readonly result?: GapQueueAutomationItemResult;
}

export async function listGapQueueItems(
	deps: Pick<GapQueueSyncDeps, "gapQueueRepo">,
	pagination: PaginationParams,
	filters?: GapQueueFilters,
): RepositoryResult<PaginatedResult<GapQueueItem>> {
	return deps.gapQueueRepo.findAll(pagination, filters);
}

export async function syncGapQueueForSourceProfile(
	profile: SourceProfile,
	deps: Pick<GapQueueSyncDeps, "gapQueueRepo">,
): RepositoryResult<GapQueueSyncResult> {
	const drafts = createGapQueueItemsFromSourceProfile(profile).map(toNewGapQueueItem);
	const upserted = await deps.gapQueueRepo.upsertManyForSourceProfile(profile.id, drafts);
	if (isErr(upserted)) return upserted;

	for (const result of upserted.value) {
		if (!result.created) continue;
		const event = await deps.gapQueueRepo.createEvent({
			gapQueueItemId: result.item.id,
			eventType: GapQueueEventType.Created,
			fromStatus: null,
			toStatus: result.item.status,
			reason: "Gap Queue item created from Source Profile policy.",
			metadata: {
				sourceProfileId: result.item.sourceProfileId,
				documentId: result.item.documentId,
				gapType: result.item.gapType,
				automationSafety: result.item.automationSafety,
			},
		});
		if (isErr(event)) return event;
	}

	return ok({
		items: upserted.value.map((result) => result.item),
		created: upserted.value.filter((result) => result.created).length,
		refreshed: upserted.value.filter((result) => !result.created).length,
	});
}

export async function syncGapQueueForSourceProfileId(
	sourceProfileId: string,
	deps: GapQueueSyncDeps,
): RepositoryResult<GapQueueSyncResult> {
	const profile = await deps.sourceProfileRepo.findById(sourceProfileId);
	if (isErr(profile)) return profile;
	if (profile.value === null) return err(notFound("Source Profile not found."));
	return syncGapQueueForSourceProfile(profile.value, deps);
}

export async function rebuildGapQueueFromSourceProfiles(
	deps: GapQueueSyncDeps,
	pagination: PaginationParams = { limit: 100, offset: 0 },
): RepositoryResult<GapQueueRebuildResult> {
	const profiles = await deps.sourceProfileRepo.findAll(pagination);
	if (isErr(profiles)) return profiles;

	let itemsCreated = 0;
	let itemsRefreshed = 0;
	for (const profile of profiles.value.items) {
		const result = await syncGapQueueForSourceProfile(profile, deps);
		if (isErr(result)) return result;
		itemsCreated += result.value.created;
		itemsRefreshed += result.value.refreshed;
	}

	return ok({
		sourceProfilesScanned: profiles.value.items.length,
		itemsCreated,
		itemsRefreshed,
	});
}

export async function transitionGapQueueItem(
	command: GapQueueTransitionCommand,
	deps: GapQueueTransitionDeps,
): RepositoryResult<GapQueueItem> {
	const reason = command.reason.trim();
	if (reason.length === 0) return err(invalidData("A status change reason is required."));

	const existing = await deps.gapQueueRepo.findById(command.id);
	if (isErr(existing)) return existing;
	if (existing.value === null) return err(notFound("Gap Queue item not found."));

	const transitioned = transitionGapQueueStatus(existing.value, {
		status: command.status,
		reason,
		...(command.deferredUntil !== undefined && { deferredUntil: command.deferredUntil }),
		...(command.metadata !== undefined && { metadata: command.metadata }),
		...(command.now !== undefined && { now: command.now }),
	});

	const updated = await deps.gapQueueRepo.updateStatus(command.id, {
		status: transitioned.item.status,
		deferredUntil: transitioned.item.deferredUntil,
		resolvedAt: transitioned.item.resolvedAt,
		dismissedAt: transitioned.item.dismissedAt,
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) return err(notFound("Gap Queue item not found."));

	const event = await deps.gapQueueRepo.createEvent(toNewGapQueueEvent(transitioned.event));
	if (isErr(event)) return event;

	if (command.status === GapQueueStatus.Resolved) {
		const sourceUpdate = await updateSourceProfileForResolvedGap(updated.value, deps);
		if (isErr(sourceUpdate)) return sourceUpdate;
	}

	return ok(updated.value);
}

export async function resolveGapQueueItem(
	id: string,
	reason: string,
	deps: GapQueueTransitionDeps,
): RepositoryResult<GapQueueItem> {
	return transitionGapQueueItem({ id, status: GapQueueStatus.Resolved, reason }, deps);
}

export async function dismissGapQueueItem(
	id: string,
	reason: string,
	deps: GapQueueTransitionDeps,
): RepositoryResult<GapQueueItem> {
	return transitionGapQueueItem({ id, status: GapQueueStatus.Dismissed, reason }, deps);
}

export async function deferGapQueueItem(
	id: string,
	reason: string,
	deferredUntil: Date | null,
	deps: GapQueueTransitionDeps,
): RepositoryResult<GapQueueItem> {
	return transitionGapQueueItem(
		{ id, status: GapQueueStatus.Deferred, reason, deferredUntil },
		deps,
	);
}

export async function reopenGapQueueItem(
	id: string,
	reason: string,
	deps: GapQueueTransitionDeps,
): RepositoryResult<GapQueueItem> {
	return transitionGapQueueItem({ id, status: GapQueueStatus.Open, reason }, deps);
}

export async function listGapQueueEvents(
	id: string,
	deps: Pick<GapQueueTransitionDeps, "gapQueueRepo">,
): RepositoryResult<readonly GapQueueEvent[]> {
	return deps.gapQueueRepo.findEvents(id);
}

export async function getGapQueueAutomationSettings(
	deps: Pick<GapQueueAutomationDeps, "gapQueueRepo">,
): RepositoryResult<readonly GapQueueAutomationSetting[]> {
	return deps.gapQueueRepo.ensureAutomationSettings(
		getDefaultGapQueueAutomationSettings().map(toNewGapQueueAutomationSetting),
	);
}

export async function updateGapQueueAutomationSetting(
	input: GapQueueAutomationSettingsUpdate,
	deps: Pick<GapQueueAutomationDeps, "gapQueueRepo">,
): RepositoryResult<GapQueueAutomationSetting> {
	if (input.maxAttempts < 1) {
		return err(invalidData("Automation max attempts must be at least 1."));
	}
	if (input.allowedGapTypes.some((gapType) => gapType.trim().length === 0)) {
		return err(invalidData("Allowed gap types cannot contain empty values."));
	}
	if (input.manualOnlyGapTypes.some((gapType) => gapType.trim().length === 0)) {
		return err(invalidData("Manual-only gap types cannot contain empty values."));
	}

	return deps.gapQueueRepo.upsertAutomationSetting({
		sourceOrigin: input.sourceOrigin,
		autoRunEnabled: input.autoRunEnabled,
		allowedGapTypes: uniqueStrings(input.allowedGapTypes),
		manualOnlyGapTypes: uniqueStrings(input.manualOnlyGapTypes),
		maxAttempts: input.maxAttempts,
	});
}

export async function runEligibleGapQueueItems(
	input: GapQueueAutomationInput,
	deps: GapQueueAutomationDeps,
): RepositoryResult<GapQueueAutomationRunResult> {
	const limit = input.limit ?? 25;
	if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
		return err(invalidData("Automation limit must be an integer from 1 to 200."));
	}

	const settings = await getGapQueueAutomationSettings(deps);
	if (isErr(settings)) return settings;

	const candidates = await findEligibleAutomationCandidates(input, limit, settings.value, deps);
	if (isErr(candidates)) return candidates;

	const run = await runAutomationCandidates(candidates.value, input, settings.value, deps);
	if (isErr(run)) return run;

	return ok({
		scanned: candidates.value.length,
		...summarizeAutomationResults(run.value.results, run.value.skippedBySourceOrigin),
	});
}

async function findEligibleAutomationCandidates(
	input: GapQueueAutomationInput,
	limit: number,
	settings: readonly GapQueueAutomationSetting[],
	deps: GapQueueAutomationDeps,
): RepositoryResult<readonly GapQueueItem[]> {
	const candidates: GapQueueItem[] = [];
	const pageSize = Math.max(100, limit);
	let offset = 0;

	while (candidates.length < limit) {
		const page = await deps.gapQueueRepo.findAll(
			{ limit: pageSize, offset },
			{
				status: GapQueueStatus.Open,
				automationSafety: "auto_runnable",
			},
		);
		if (isErr(page)) return page;
		if (page.value.items.length === 0) break;

		const profiles = await deps.sourceProfileRepo.findByDocumentIds(
			uniqueStrings(page.value.items.map((item) => item.documentId)),
		);
		if (isErr(profiles)) return profiles;
		candidates.push(
			...selectPermittedCandidates(
				page.value.items,
				profiles.value,
				settings,
				input.sourceOrigin,
				input.gapType,
				limit - candidates.length,
			),
		);

		offset += page.value.items.length;
		if (!page.value.hasMore) break;
	}

	return ok(candidates);
}

function selectPermittedCandidates(
	items: readonly GapQueueItem[],
	profiles: readonly SourceProfile[],
	settings: readonly GapQueueAutomationSetting[],
	sourceOrigin: GapQueueAutomationInput["sourceOrigin"],
	gapType: GapQueueAutomationInput["gapType"],
	limit: number,
): readonly GapQueueItem[] {
	const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
	const settingByOrigin = new Map(settings.map((setting) => [setting.sourceOrigin, setting]));

	return items
		.filter((item) => {
			if (gapType !== undefined && item.gapType !== gapType) return false;
			const profile = profileById.get(item.sourceProfileId);
			if (
				profile === undefined ||
				(sourceOrigin !== undefined && profile.origin !== sourceOrigin)
			) {
				return false;
			}
			const setting = settingByOrigin.get(profile.origin);
			return (
				setting?.autoRunEnabled &&
				setting.allowedGapTypes.includes(item.gapType) &&
				!setting.manualOnlyGapTypes.includes(item.gapType)
			);
		})
		.slice(0, limit);
}

export async function runGapQueueAutomationItem(
	command: GapQueueAutomationItemCommand,
	deps: GapQueueAutomationDeps,
): RepositoryResult<GapQueueAutomationItemResult> {
	const item = await deps.gapQueueRepo.findById(command.id);
	if (isErr(item)) return item;
	if (item.value === null) return err(notFound("Gap Queue item not found."));

	const profile = await deps.sourceProfileRepo.findById(item.value.sourceProfileId);
	if (isErr(profile)) return profile;
	if (profile.value === null) {
		return recordAutomationTerminalFailure(
			item.value,
			"Source Profile not found for Gap Queue item.",
			deps,
		);
	}

	const settings = await getGapQueueAutomationSettings(deps);
	if (isErr(settings)) return settings;

	return runGapQueueAutomationItemWithState(item.value, profile.value, settings.value, deps);
}

function toNewGapQueueItem(
	draft: ReturnType<typeof createGapQueueItemsFromSourceProfile>[number],
): NewGapQueueItem {
	return {
		sourceProfileId: String(draft.sourceProfileId),
		documentId: draft.documentId,
		gapType: draft.gapType,
		reason: draft.reason,
		automationSafety: draft.automationSafety,
		priority: draft.priority,
		priorityFactors: draft.priorityFactors,
		automationMetadata: { ...draft.automationMetadata },
	};
}

function toNewGapQueueAutomationSetting(
	setting: ReturnType<typeof getDefaultGapQueueAutomationSettings>[number],
): NewGapQueueAutomationSetting {
	return {
		sourceOrigin: setting.sourceOrigin,
		autoRunEnabled: setting.autoRunEnabled,
		allowedGapTypes: setting.allowedGapTypes,
		manualOnlyGapTypes: setting.manualOnlyGapTypes,
		maxAttempts: setting.maxAttempts,
	};
}

async function runAutomationCandidates(
	items: readonly GapQueueItem[],
	input: GapQueueAutomationInput,
	settings: readonly GapQueueAutomationSetting[],
	deps: GapQueueAutomationDeps,
): RepositoryResult<{
	readonly results: readonly GapQueueAutomationItemResult[];
	readonly skippedBySourceOrigin: number;
}> {
	const results: GapQueueAutomationItemResult[] = [];
	let skippedBySourceOrigin = 0;

	for (const item of items) {
		const candidate = await runAutomationCandidate(item, input, settings, deps);
		if (isErr(candidate)) return candidate;
		if (candidate.value.skippedBySourceOrigin) {
			skippedBySourceOrigin += 1;
		} else if (candidate.value.result !== undefined) {
			results.push(candidate.value.result);
		}
	}

	return ok({ results, skippedBySourceOrigin });
}

async function runAutomationCandidate(
	item: GapQueueItem,
	input: GapQueueAutomationInput,
	settings: readonly GapQueueAutomationSetting[],
	deps: GapQueueAutomationDeps,
): RepositoryResult<GapQueueCandidateRunResult> {
	const profile = await deps.sourceProfileRepo.findById(item.sourceProfileId);
	if (isErr(profile)) return profile;
	if (profile.value === null) {
		const failed = await recordAutomationTerminalFailure(
			item,
			"Source Profile not found for Gap Queue item.",
			deps,
		);
		if (isErr(failed)) return failed;
		return ok({ skippedBySourceOrigin: false, result: failed.value });
	}

	if (input.sourceOrigin !== undefined && profile.value.origin !== input.sourceOrigin) {
		return ok({ skippedBySourceOrigin: true });
	}

	const result = await runGapQueueAutomationItemWithState(item, profile.value, settings, deps);
	if (isErr(result)) return result;
	return ok({ skippedBySourceOrigin: false, result: result.value });
}

function summarizeAutomationResults(
	results: readonly GapQueueAutomationItemResult[],
	skippedBySourceOrigin: number,
): Omit<GapQueueAutomationRunResult, "scanned"> {
	return {
		succeeded: countRunStatus(results, "succeeded"),
		retryableFailed: countRunStatus(results, "retryable_failed"),
		terminalFailed: countRunStatus(results, "terminal_failed"),
		refused: countRunStatus(results, "refused"),
		skippedBySourceOrigin,
		results,
	};
}

function countRunStatus(
	results: readonly GapQueueAutomationItemResult[],
	status: GapQueueAutomationItemResult["runStatus"],
): number {
	return results.filter((result) => result.runStatus === status).length;
}

async function runGapQueueAutomationItemWithState(
	item: GapQueueItem,
	sourceProfile: SourceProfile,
	settings: readonly GapQueueAutomationSetting[],
	deps: GapQueueAutomationDeps,
): RepositoryResult<GapQueueAutomationItemResult> {
	const eligibility = evaluateGapQueueAutomationEligibility(item, sourceProfile, settings);
	if (!eligibility.canRun) {
		return recordAutomationRefusal(item, eligibility, deps);
	}

	const routedEligibility = await applyGapQueueRoutingDecision(
		item,
		sourceProfile,
		eligibility,
		deps,
	);
	if (isErr(routedEligibility)) return routedEligibility;
	if (!routedEligibility.value.canRun) {
		return recordAutomationRefusal(item, routedEligibility.value, deps);
	}

	const started = await recordAutomationStart(item, routedEligibility.value, deps);
	if (isErr(started)) return started;
	const execution = await executeAutomation({ item: started.value, sourceProfile }, deps);
	return execution.ok
		? recordAutomationSuccess(item, execution, routedEligibility.value, deps)
		: recordAutomationFailure(item, execution, routedEligibility.value, deps);
}

async function applyGapQueueRoutingDecision(
	item: GapQueueItem,
	sourceProfile: SourceProfile,
	eligibility: GapQueueAutomationEligibility,
	deps: GapQueueAutomationDeps,
): RepositoryResult<GapQueueAutomationEligibility> {
	if (!hasGapQueueDecisionDeps(deps)) return ok(eligibility);

	const decision = await runDecision(
		{
			decisionType: "gap_queue_routing",
			documentId: item.documentId,
			correlationId: String(item.id),
			input: {
				gapType: item.gapType,
				reason: item.reason,
				sourceOrigin: sourceProfile.origin,
				sourceCompleteness: sourceProfile.completeness,
				missingMaterial: sourceProfile.missingMaterial,
				runAttempts: item.runAttempts,
				accessSignals: buildGapQueueAccessSignals(item, sourceProfile),
			},
		},
		{
			llmClient: deps.llmClient,
			decisionRecordRepo: deps.decisionRecordRepo,
			...(deps.aiModelSettingsRepo !== undefined && {
				aiModelSettingsRepo: deps.aiModelSettingsRepo,
			}),
		},
	);
	if (isErr(decision)) {
		return ok({
			...eligibility,
			canRun: false,
			reason: `Decision Service failed closed for ${item.gapType}: ${decision.error.message}`,
		});
	}

	const output = decision.value.output;
	const runnableAction =
		output.action === "run_executor" || output.action === "emit_workflow_event";
	if (!runnableAction || output.automationSafety !== "auto_runnable" || output.confidence < 0.55) {
		return ok({
			...eligibility,
			canRun: false,
			reason: formatGapQueueDecisionRefusal(output),
			decisionRecordId: decision.value.record.id,
			decision: output,
		} as GapQueueAutomationEligibility);
	}

	return ok({
		...eligibility,
		reason: `${eligibility.reason} Decision Service routed ${output.action}: ${output.rationale}`,
		decisionRecordId: decision.value.record.id,
		decision: output,
	} as GapQueueAutomationEligibility);
}

function hasGapQueueDecisionDeps(deps: GapQueueAutomationDeps): deps is GapQueueAutomationDeps & {
	readonly llmClient: ILLMClient;
	readonly decisionRecordRepo: IDecisionRecordRepository;
} {
	return deps.llmClient !== undefined && deps.decisionRecordRepo !== undefined;
}

function buildGapQueueAccessSignals(
	item: GapQueueItem,
	sourceProfile: SourceProfile,
): readonly string[] {
	const metadata = item.automationMetadata as Record<string, unknown>;
	return uniqueStrings([
		`item_automation_safety:${item.automationSafety}`,
		`metadata_can_run:${String(metadata["canRunAutomatically"])}`,
		`source_private_sensitive:${String(sourceProfile.privateSensitive)}`,
		...sourceProfile.processingPolicy.manualGapReasons.map((reason) => `manual_reason:${reason}`),
	]);
}

function formatGapQueueDecisionRefusal(output: {
	readonly action: string;
	readonly automationSafety: string;
	readonly manualBlockerReason: string;
	readonly confidence: number;
	readonly rationale: string;
}): string {
	const reason =
		output.manualBlockerReason.trim().length > 0 ? output.manualBlockerReason : output.rationale;
	return `Decision Service refused automation (${output.action}/${output.automationSafety}, confidence ${output.confidence}): ${reason}`;
}

async function recordAutomationRefusal(
	item: GapQueueItem,
	eligibility: GapQueueAutomationEligibility,
	deps: Pick<GapQueueAutomationDeps, "gapQueueRepo">,
): RepositoryResult<GapQueueAutomationItemResult> {
	const refused = await deps.gapQueueRepo.recordAutomationRun(item.id, {
		lastRunStatus: GapQueueRunStatus.Refused,
		lastRunReason: eligibility.reason,
	});
	if (isErr(refused)) return refused;
	if (refused.value === null) return err(notFound("Gap Queue item not found."));

	const event = await createAutomationEvent(
		item,
		GapQueueEventType.AutomationRefused,
		eligibility.reason,
		{ eligibility },
		deps,
	);
	if (isErr(event)) return event;

	return ok({
		id: item.id,
		runStatus: "refused",
		item: refused.value,
		reason: eligibility.reason,
		eligibility,
	});
}

async function recordAutomationStart(
	item: GapQueueItem,
	eligibility: GapQueueAutomationEligibility,
	deps: Pick<GapQueueAutomationDeps, "gapQueueRepo">,
): RepositoryResult<GapQueueItem> {
	const started = await deps.gapQueueRepo.recordAutomationRun(item.id, {
		lastRunStatus: GapQueueRunStatus.Running,
		lastRunReason: eligibility.reason,
		incrementAttempts: true,
	});
	if (isErr(started)) return started;
	if (started.value === null) return err(notFound("Gap Queue item not found."));

	const event = await createAutomationEvent(
		item,
		GapQueueEventType.AutomationStarted,
		eligibility.reason,
		{ eligibility },
		deps,
	);
	if (isErr(event)) return event;
	return ok(started.value);
}

async function recordAutomationSuccess(
	item: GapQueueItem,
	execution: Extract<GapQueueAutomationExecutionResult, { readonly ok: true }>,
	eligibility: GapQueueAutomationEligibility,
	deps: GapQueueAutomationDeps,
): RepositoryResult<GapQueueAutomationItemResult> {
	const resolved = await transitionGapQueueItem(
		{
			id: item.id,
			status: GapQueueStatus.Resolved,
			reason: execution.reason,
			metadata: {
				automation: true,
				...(execution.metadata ?? {}),
			},
		},
		deps,
	);
	if (isErr(resolved)) return resolved;

	const succeeded = await deps.gapQueueRepo.recordAutomationRun(item.id, {
		lastRunStatus: GapQueueRunStatus.Succeeded,
		lastRunReason: execution.reason,
	});
	if (isErr(succeeded)) return succeeded;
	if (succeeded.value === null) return err(notFound("Gap Queue item not found."));

	const event = await createAutomationEvent(
		resolved.value,
		GapQueueEventType.AutomationSucceeded,
		execution.reason,
		{ eligibility, ...(execution.metadata ?? {}) },
		deps,
	);
	if (isErr(event)) return event;

	return ok({
		id: item.id,
		runStatus: "succeeded",
		item: succeeded.value,
		reason: execution.reason,
		eligibility,
	});
}

async function recordAutomationFailure(
	item: GapQueueItem,
	execution: Extract<GapQueueAutomationExecutionResult, { readonly ok: false }>,
	eligibility: GapQueueAutomationEligibility,
	deps: Pick<GapQueueAutomationDeps, "gapQueueRepo">,
): RepositoryResult<GapQueueAutomationItemResult> {
	const failed = await deps.gapQueueRepo.recordAutomationRun(item.id, {
		lastRunStatus: execution.retryable
			? GapQueueRunStatus.RetryableFailed
			: GapQueueRunStatus.TerminalFailed,
		lastRunReason: execution.reason,
	});
	if (isErr(failed)) return failed;
	if (failed.value === null) return err(notFound("Gap Queue item not found."));

	const event = await createAutomationEvent(
		item,
		GapQueueEventType.AutomationFailed,
		execution.reason,
		{
			eligibility,
			retryable: execution.retryable,
			...(execution.metadata ?? {}),
		},
		deps,
	);
	if (isErr(event)) return event;

	return ok({
		id: item.id,
		runStatus: execution.retryable ? "retryable_failed" : "terminal_failed",
		item: failed.value,
		reason: execution.reason,
		eligibility,
	});
}

function createAutomationEvent(
	item: Pick<GapQueueItem, "id" | "status">,
	eventType: GapQueueEventType,
	reason: string,
	metadata: Record<string, unknown>,
	deps: Pick<GapQueueAutomationDeps, "gapQueueRepo">,
): RepositoryResult<GapQueueEvent> {
	return deps.gapQueueRepo.createEvent({
		gapQueueItemId: item.id,
		eventType,
		fromStatus: item.status,
		toStatus: item.status,
		reason,
		metadata,
	});
}

async function recordAutomationTerminalFailure(
	item: GapQueueItem,
	reason: string,
	deps: Pick<GapQueueAutomationDeps, "gapQueueRepo">,
): RepositoryResult<GapQueueAutomationItemResult> {
	const failed = await deps.gapQueueRepo.recordAutomationRun(item.id, {
		lastRunStatus: GapQueueRunStatus.TerminalFailed,
		lastRunReason: reason,
	});
	if (isErr(failed)) return failed;
	if (failed.value === null) return err(notFound("Gap Queue item not found."));

	const event = await deps.gapQueueRepo.createEvent({
		gapQueueItemId: item.id,
		eventType: GapQueueEventType.AutomationFailed,
		fromStatus: item.status,
		toStatus: item.status,
		reason,
		metadata: { retryable: false },
	});
	if (isErr(event)) return event;

	return ok({
		id: item.id,
		runStatus: "terminal_failed",
		item: failed.value,
		reason,
		eligibility: null,
	});
}

async function executeAutomation(
	input: GapQueueAutomationExecutorInput,
	deps: GapQueueAutomationDeps,
): Promise<GapQueueAutomationExecutionResult> {
	const executor = deps.executor ?? createDefaultGapQueueAutomationExecutor(deps);
	try {
		return await executor.run(input);
	} catch (error) {
		return {
			ok: false,
			retryable: true,
			reason: `Automation runner threw an error: ${formatUnknownError(error)}`,
			metadata: { error: formatUnknownError(error) },
		};
	}
}

function createDefaultGapQueueAutomationExecutor(
	deps: Pick<GapQueueAutomationDeps, "documentRepo" | "readerClient">,
): IGapQueueAutomationExecutor {
	return {
		async run({ item, sourceProfile }): Promise<GapQueueAutomationExecutionResult> {
			const preflight = validateReaderHtmlExecutorInput(item, sourceProfile, deps);
			if (!preflight.ok) return preflight.result;
			return fetchReaderHtmlGap(item, preflight.readerClient, preflight.documentRepo);
		},
	};
}

type ReaderHtmlExecutorPreflight =
	| {
			readonly ok: true;
			readonly readerClient: IReaderClient;
			readonly documentRepo: IDocumentRepository;
	  }
	| {
			readonly ok: false;
			readonly result: GapQueueAutomationExecutionResult;
	  };

function validateReaderHtmlExecutorInput(
	item: GapQueueItem,
	sourceProfile: SourceProfile,
	deps: Pick<GapQueueAutomationDeps, "documentRepo" | "readerClient">,
): ReaderHtmlExecutorPreflight {
	if (item.gapType !== "fetch_reader_html") {
		return executorRefusal(
			`No local automation executor is configured for gap type ${item.gapType}.`,
			{ gapType: item.gapType },
		);
	}
	if (sourceProfile.origin !== "reader") {
		return executorRefusal(
			`Reader HTML fetch can only run for reader sources, not ${sourceProfile.origin}.`,
			{ sourceOrigin: sourceProfile.origin },
		);
	}
	if (deps.readerClient === undefined || deps.documentRepo === undefined) {
		return executorRefusal(
			"Reader client and document repository are required to fetch Reader HTML.",
		);
	}
	return {
		ok: true,
		readerClient: deps.readerClient,
		documentRepo: deps.documentRepo,
	};
}

async function fetchReaderHtmlGap(
	item: GapQueueItem,
	readerClient: IReaderClient,
	documentRepo: IDocumentRepository,
): Promise<GapQueueAutomationExecutionResult> {
	const readerDocument = await readerClient.getDocument(item.documentId);
	if (isErr(readerDocument)) {
		return retryableExecutorFailure(
			`Reader document fetch failed: ${formatPortError(readerDocument.error)}.`,
			{ error: formatPortError(readerDocument.error) },
		);
	}
	if (readerDocument.value === null) {
		return terminalExecutorFailure("Reader document no longer exists upstream.");
	}

	const content = normalizeOptionalContent(readerDocument.value.content);
	const htmlContent = normalizeOptionalContent(readerDocument.value.htmlContent);
	if (content === null && htmlContent === null) {
		return retryableExecutorFailure("Reader document returned no text or HTML content.");
	}

	const update = await documentRepo.update(item.documentId, {
		...(content !== null && { content }),
		...(htmlContent !== null && { htmlContent }),
		summary: readerDocument.value.summary,
		wordCount: readerDocument.value.wordCount,
	});
	if (isErr(update)) {
		return retryableExecutorFailure(`Local document update failed: ${update.error.message}.`, {
			error: update.error.message,
		});
	}
	if (update.value === null) {
		return terminalExecutorFailure("Local document record not found for Reader HTML update.");
	}

	return {
		ok: true,
		reason: "Fetched Reader HTML and updated the local source document.",
		metadata: {
			documentId: item.documentId,
			contentLength: content?.length ?? 0,
			htmlContentLength: htmlContent?.length ?? 0,
		},
	};
}

function executorRefusal(
	reason: string,
	metadata?: Record<string, unknown>,
): ReaderHtmlExecutorPreflight {
	return {
		ok: false,
		result: terminalExecutorFailure(reason, metadata),
	};
}

function terminalExecutorFailure(
	reason: string,
	metadata?: Record<string, unknown>,
): GapQueueAutomationExecutionResult {
	return {
		ok: false,
		retryable: false,
		reason,
		...(metadata !== undefined && { metadata }),
	};
}

function retryableExecutorFailure(
	reason: string,
	metadata?: Record<string, unknown>,
): GapQueueAutomationExecutionResult {
	return {
		ok: false,
		retryable: true,
		reason,
		...(metadata !== undefined && { metadata }),
	};
}

async function updateSourceProfileForResolvedGap(
	item: GapQueueItem,
	deps: Pick<GapQueueTransitionDeps, "sourceProfileRepo">,
): RepositoryResult<SourceProfile | null> {
	const sourceProfile = await deps.sourceProfileRepo.findById(item.sourceProfileId);
	if (isErr(sourceProfile)) return sourceProfile;
	if (sourceProfile.value === null) return err(notFound("Source Profile not found."));

	const patch = resolveSourceProfileGap(sourceProfile.value, item);
	return deps.sourceProfileRepo.update(sourceProfile.value.documentId, patch);
}

function toNewGapQueueEvent(event: {
	readonly gapQueueItemId: string;
	readonly eventType: string;
	readonly fromStatus: string | null;
	readonly toStatus: string | null;
	readonly reason: string;
	readonly metadata: Record<string, unknown>;
}): NewGapQueueEvent {
	return {
		gapQueueItemId: String(event.gapQueueItemId),
		eventType: event.eventType as NewGapQueueEvent["eventType"],
		fromStatus: event.fromStatus as Exclude<NewGapQueueEvent["fromStatus"], undefined>,
		toStatus: event.toStatus as Exclude<NewGapQueueEvent["toStatus"], undefined>,
		reason: event.reason,
		metadata: event.metadata,
	};
}

function uniqueStrings(values: readonly string[]): readonly string[] {
	return [...new Set(values.map((value) => value.trim()).filter((value) => value.length > 0))];
}

function normalizeOptionalContent(value: string | null): string | null {
	if (value === null) return null;
	const trimmed = value.trim();
	return trimmed.length > 0 ? value : null;
}

function formatPortError(error: unknown): string {
	if (typeof error === "object" && error !== null && "message" in error) {
		const message = (error as { readonly message?: unknown }).message;
		if (typeof message === "string" && message.trim().length > 0) return message;
	}
	return formatUnknownError(error);
}

function formatUnknownError(error: unknown): string {
	if (error instanceof Error && error.message.trim().length > 0) return error.message;
	if (typeof error === "string" && error.trim().length > 0) return error;
	return "Unknown error";
}

function notFound(message: string): DatabaseError {
	return {
		code: "NOT_FOUND",
		message,
	};
}

function invalidData(message: string): DatabaseError {
	return {
		code: "INVALID_DATA",
		message,
	};
}
