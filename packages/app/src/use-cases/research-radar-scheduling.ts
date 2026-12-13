import { type Result, err, isErr, ok } from "@my-second-brain/shared";
import type { ResearchRadarDomain } from "../ports/repositories.ts";
import type {
	IResearchRadarAutomationRepository,
	RadarResearchPlatform,
	RadarResearchScope,
	ResearchRadarAutomationError,
	ResearchRadarProfile,
	ResearchRadarRun,
	ResearchRadarRunTrigger,
	ResearchRadarSchedule,
	ResearchRadarScheduleCadence,
} from "../ports/research-radar.ts";

const domainValues: readonly ResearchRadarDomain[] = [
	"ai",
	"software_development",
	"it",
	"cybersecurity",
	"digital_transformation",
	"other_technology",
];
const platformValues: readonly RadarResearchPlatform[] = ["x", "linkedin", "web"];

export interface QueueResearchRadarRunInput {
	readonly scope: RadarResearchScope;
	readonly trigger: ResearchRadarRunTrigger;
	readonly profileId?: string | null;
	readonly scheduleId?: string | null;
	readonly deduplicationKey?: string;
}

export interface ResearchRadarSchedulingDeps {
	readonly automationRepo: IResearchRadarAutomationRepository;
	readonly now?: () => Date;
	readonly createId?: () => string;
}

export interface CreateResearchRadarScheduleInput {
	readonly name: string;
	readonly scope: RadarResearchScope;
	readonly cadence: ResearchRadarScheduleCadence;
	readonly intervalDays?: number | null;
	readonly weekdays?: readonly number[];
	readonly localTime: string;
	readonly timezone: string;
}

export interface CreateResearchRadarScheduleResult {
	readonly profile: ResearchRadarProfile;
	readonly schedule: ResearchRadarSchedule;
}

export interface QueueDueResearchRadarRunsInput {
	readonly now?: Date;
	readonly limit?: number;
}

export interface QueueDueResearchRadarRunsResult {
	readonly runs: readonly ResearchRadarRun[];
}

export async function queueResearchRadarRun(
	input: QueueResearchRadarRunInput,
	deps: ResearchRadarSchedulingDeps,
): Promise<Result<ResearchRadarRun, ResearchRadarAutomationError>> {
	const scope = validateRadarResearchScope(input.scope);
	if (isErr(scope)) return scope;
	const createId = deps.createId ?? (() => crypto.randomUUID());
	const deduplicationKey = input.deduplicationKey ?? `manual:${createId()}`;
	if (deduplicationKey.length > 255) {
		return err({ code: "INVALID_INPUT", message: "Research run key is too long." });
	}
	return deps.automationRepo.createResearchRadarRun({
		profileId: input.profileId ?? null,
		scheduleId: input.scheduleId ?? null,
		trigger: input.trigger,
		scope: scope.value,
		deduplicationKey,
	});
}

export async function createResearchRadarSchedule(
	input: CreateResearchRadarScheduleInput,
	deps: ResearchRadarSchedulingDeps,
): Promise<Result<CreateResearchRadarScheduleResult, ResearchRadarAutomationError>> {
	const name = validateName(input.name);
	if (isErr(name)) return name;
	const scope = validateRadarResearchScope(input.scope);
	if (isErr(scope)) return scope;
	const schedule = validateScheduleFields(input);
	if (isErr(schedule)) return schedule;
	const nextRunAt = nextOccurrenceAfter(
		{
			cadence: input.cadence,
			intervalDays: schedule.value.intervalDays,
			weekdays: schedule.value.weekdays,
			localTime: schedule.value.localTime,
			timezone: schedule.value.timezone,
		},
		(deps.now ?? (() => new Date()))(),
	);
	if (isErr(nextRunAt)) return nextRunAt;
	const profile = await deps.automationRepo.createResearchRadarProfile({
		name: name.value,
		scope: scope.value,
	});
	if (isErr(profile)) return profile;
	const created = await deps.automationRepo.createResearchRadarSchedule({
		profileId: profile.value.id,
		name: name.value,
		cadence: input.cadence,
		intervalDays: schedule.value.intervalDays,
		weekdays: schedule.value.weekdays,
		localTime: schedule.value.localTime,
		timezone: schedule.value.timezone,
		enabled: true,
		nextRunAt: nextRunAt.value,
	});
	if (isErr(created)) return created;
	return ok({ profile: profile.value, schedule: created.value });
}

export async function queueDueResearchRadarRuns(
	input: QueueDueResearchRadarRunsInput,
	deps: ResearchRadarSchedulingDeps,
): Promise<Result<QueueDueResearchRadarRunsResult, ResearchRadarAutomationError>> {
	const now = input.now ?? (deps.now ?? (() => new Date()))();
	const limit = input.limit ?? 20;
	if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
		return err({ code: "INVALID_INPUT", message: "Due schedule limit must be from 1 to 100." });
	}
	const due = await deps.automationRepo.findDueResearchRadarSchedules(now, limit);
	if (isErr(due)) return due;
	const runs: ResearchRadarRun[] = [];
	for (const schedule of due.value) {
		const run = await queueDueResearchRadarSchedule(schedule, now, deps);
		if (isErr(run)) return run;
		runs.push(run.value);
	}
	return ok({ runs });
}

async function queueDueResearchRadarSchedule(
	schedule: ResearchRadarSchedule,
	now: Date,
	deps: ResearchRadarSchedulingDeps,
): Promise<Result<ResearchRadarRun, ResearchRadarAutomationError>> {
	const profile = await deps.automationRepo.findResearchRadarProfileById(schedule.profileId);
	if (isErr(profile)) return profile;
	if (profile.value === null) {
		return err({
			code: "NOT_FOUND",
			message: `Radar profile ${schedule.profileId} was not found.`,
		});
	}
	const occurrence = schedule.nextRunAt;
	const run = await queueResearchRadarRun(
		{
			scope: profile.value.scope,
			trigger: "scheduled",
			profileId: profile.value.id,
			scheduleId: schedule.id,
			deduplicationKey: `schedule:${schedule.id}:${occurrence.toISOString()}`,
		},
		deps,
	);
	if (isErr(run)) return run;
	const advanced = await advanceResearchRadarSchedule(schedule, occurrence, now, deps);
	if (isErr(advanced)) return advanced;
	return run;
}

async function advanceResearchRadarSchedule(
	schedule: ResearchRadarSchedule,
	occurrence: Date,
	now: Date,
	deps: ResearchRadarSchedulingDeps,
): Promise<Result<ResearchRadarSchedule, ResearchRadarAutomationError>> {
	const nextRunAt = nextOccurrenceAfter(schedule, now, occurrence);
	if (isErr(nextRunAt)) return nextRunAt;
	const advanced = await deps.automationRepo.updateResearchRadarSchedule(schedule.id, {
		lastRunAt: occurrence,
		nextRunAt: nextRunAt.value,
	});
	if (isErr(advanced)) return advanced;
	if (advanced.value === null) {
		return err({ code: "NOT_FOUND", message: `Radar schedule ${schedule.id} was not found.` });
	}
	return ok(advanced.value);
}

export async function listResearchRadarRuns(
	input: { readonly limit?: number; readonly offset?: number },
	deps: Pick<ResearchRadarSchedulingDeps, "automationRepo">,
) {
	const limit = input.limit ?? 20;
	const offset = input.offset ?? 0;
	if (
		!Number.isInteger(limit) ||
		limit < 1 ||
		limit > 100 ||
		!Number.isInteger(offset) ||
		offset < 0
	) {
		return err<ResearchRadarAutomationError>({
			code: "INVALID_INPUT",
			message: "Invalid Radar run pagination.",
		});
	}
	return deps.automationRepo.findResearchRadarRuns(limit, offset);
}

export async function listResearchRadarSchedules(
	deps: Pick<ResearchRadarSchedulingDeps, "automationRepo">,
): Promise<
	Result<
		readonly { readonly schedule: ResearchRadarSchedule; readonly profile: ResearchRadarProfile }[],
		ResearchRadarAutomationError
	>
> {
	const schedules = await deps.automationRepo.findResearchRadarSchedules();
	if (isErr(schedules)) return schedules;
	const result: { schedule: ResearchRadarSchedule; profile: ResearchRadarProfile }[] = [];
	for (const schedule of schedules.value) {
		const profile = await deps.automationRepo.findResearchRadarProfileById(schedule.profileId);
		if (isErr(profile)) return profile;
		if (profile.value !== null) result.push({ schedule, profile: profile.value });
	}
	return ok(result);
}

export async function setResearchRadarScheduleEnabled(
	input: { readonly scheduleId: string; readonly enabled: boolean },
	deps: Pick<ResearchRadarSchedulingDeps, "automationRepo">,
): Promise<Result<ResearchRadarSchedule, ResearchRadarAutomationError>> {
	const schedules = await deps.automationRepo.findResearchRadarSchedules();
	if (isErr(schedules)) return schedules;
	const schedule = schedules.value.find((item) => item.id === input.scheduleId);
	if (schedule === undefined) {
		return err({ code: "NOT_FOUND", message: "Research Radar schedule was not found." });
	}
	const updated = await deps.automationRepo.updateResearchRadarSchedule(input.scheduleId, {
		enabled: input.enabled,
	});
	if (isErr(updated)) return updated;
	if (updated.value === null) {
		return err({ code: "NOT_FOUND", message: "Research Radar schedule was not found." });
	}
	return ok(updated.value);
}

export function validateRadarResearchScope(
	input: RadarResearchScope,
): Result<RadarResearchScope, ResearchRadarAutomationError> {
	const domains = unique(input.domains);
	const platforms = unique(input.platforms);
	const basics = validateRadarResearchScopeBasics(input, domains, platforms);
	if (isErr(basics)) return basics;
	const keywords = normalizeList(input.keywords, 25, 120);
	if (isErr(keywords)) return keywords;
	const excludedTerms = normalizeList(input.excludedTerms, 25, 120);
	if (isErr(excludedTerms)) return excludedTerms;
	const watchedAccounts = normalizeList(input.watchedAccounts, 25, 120);
	if (isErr(watchedAccounts)) return watchedAccounts;
	const language = input.language.trim().toLowerCase();
	if (!/^[a-z]{2,3}(?:-[a-z]{2})?$/.test(language)) {
		return err({ code: "INVALID_INPUT", message: "Research language must be a language code." });
	}
	const region = input.region?.trim() || null;
	if (region !== null && region.length > 80) {
		return err({ code: "INVALID_INPUT", message: "Research region is too long." });
	}
	return ok({
		domains,
		platforms,
		lookbackHours: input.lookbackHours,
		keywords: keywords.value,
		excludedTerms: excludedTerms.value,
		watchedAccounts: watchedAccounts.value,
		language,
		region,
		maxCandidates: input.maxCandidates,
		minConfidence: input.minConfidence,
	});
}

function validateRadarResearchScopeBasics(
	input: RadarResearchScope,
	domains: readonly ResearchRadarDomain[],
	platforms: readonly RadarResearchPlatform[],
): Result<true, ResearchRadarAutomationError> {
	if (domains.length === 0 || domains.some((value) => !domainValues.includes(value))) {
		return err({ code: "INVALID_INPUT", message: "Choose at least one supported Radar domain." });
	}
	if (platforms.length === 0 || platforms.some((value) => !platformValues.includes(value))) {
		return err({
			code: "INVALID_INPUT",
			message: "Choose at least one supported research platform.",
		});
	}
	if (!isIntegerInRange(input.lookbackHours, 1, 168)) {
		return err({
			code: "INVALID_INPUT",
			message: "Research lookback must be from 1 to 168 hours.",
		});
	}
	if (!isIntegerInRange(input.maxCandidates, 1, 30)) {
		return err({ code: "INVALID_INPUT", message: "Maximum candidates must be from 1 to 30." });
	}
	if (!isNumberInRange(input.minConfidence, 0, 1)) {
		return err({ code: "INVALID_INPUT", message: "Minimum confidence must be from 0 to 1." });
	}
	return ok(true);
}

function isIntegerInRange(value: number, minimum: number, maximum: number): boolean {
	return Number.isInteger(value) && value >= minimum && value <= maximum;
}

function isNumberInRange(value: number, minimum: number, maximum: number): boolean {
	return Number.isFinite(value) && value >= minimum && value <= maximum;
}

function validateScheduleFields(input: CreateResearchRadarScheduleInput) {
	if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.localTime)) {
		return err<ResearchRadarAutomationError>({
			code: "INVALID_INPUT",
			message: "Schedule time must use 24-hour HH:mm format.",
		});
	}
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: input.timezone }).format(new Date());
	} catch {
		return err<ResearchRadarAutomationError>({
			code: "INVALID_INPUT",
			message: "Schedule timezone is not recognized.",
		});
	}
	const weekdays = unique(input.weekdays ?? []).sort((left, right) => left - right);
	if (weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
		return err<ResearchRadarAutomationError>({
			code: "INVALID_INPUT",
			message: "Schedule weekdays must be numbers from 0 to 6.",
		});
	}
	if (input.cadence === "weekly" && weekdays.length === 0) {
		return err<ResearchRadarAutomationError>({
			code: "INVALID_INPUT",
			message: "Weekly Radar schedules need at least one weekday.",
		});
	}
	const intervalDays = input.cadence === "interval" ? (input.intervalDays ?? null) : null;
	if (
		input.cadence === "interval" &&
		(!Number.isInteger(intervalDays) ||
			intervalDays === null ||
			intervalDays < 2 ||
			intervalDays > 30)
	) {
		return err<ResearchRadarAutomationError>({
			code: "INVALID_INPUT",
			message: "Interval Radar schedules must run every 2 to 30 days.",
		});
	}
	return ok({
		intervalDays,
		weekdays: input.cadence === "weekly" ? weekdays : [],
		localTime: input.localTime,
		timezone: input.timezone,
	});
}

function nextOccurrenceAfter(
	schedule: Pick<
		ResearchRadarSchedule,
		"cadence" | "intervalDays" | "weekdays" | "localTime" | "timezone"
	>,
	after: Date,
	previousOccurrence?: Date,
): Result<Date, ResearchRadarAutomationError> {
	const [hourText, minuteText] = schedule.localTime.split(":");
	const hour = Number(hourText);
	const minute = Number(minuteText);
	const afterLocal = localParts(after, schedule.timezone);
	if (afterLocal === null) {
		return err({ code: "INVALID_INPUT", message: "Could not resolve the schedule timezone." });
	}
	if (schedule.cadence === "interval" && previousOccurrence !== undefined) {
		return nextIntervalOccurrence(schedule, after, previousOccurrence, hour, minute);
	}
	return nextCalendarOccurrence(schedule, after, afterLocal, hour, minute);
}

function nextIntervalOccurrence(
	schedule: Pick<ResearchRadarSchedule, "intervalDays" | "timezone">,
	after: Date,
	previousOccurrence: Date,
	hour: number,
	minute: number,
): Result<Date, ResearchRadarAutomationError> {
	const previousLocal = localParts(previousOccurrence, schedule.timezone);
	if (previousLocal === null || schedule.intervalDays === null) {
		return err({ code: "INVALID_INPUT", message: "Interval schedule is incomplete." });
	}
	let plain = addPlainDays(previousLocal, schedule.intervalDays);
	for (let attempt = 0; attempt < 400; attempt += 1) {
		const candidate = localDateTimeToUtc(plain, hour, minute, schedule.timezone);
		if (candidate !== null && candidate > after) return ok(candidate);
		plain = addPlainDays(plain, schedule.intervalDays);
	}
	return err({ code: "INVALID_INPUT", message: "Could not calculate the next interval run." });
}

function nextCalendarOccurrence(
	schedule: Pick<ResearchRadarSchedule, "cadence" | "intervalDays" | "weekdays" | "timezone">,
	after: Date,
	afterLocal: PlainDate,
	hour: number,
	minute: number,
): Result<Date, ResearchRadarAutomationError> {
	let plain = afterLocal;
	for (let dayOffset = 0; dayOffset < 400; dayOffset += 1) {
		if (dayOffset > 0) plain = addPlainDays(plain, 1);
		const weekday = plainWeekday(plain);
		const matches =
			schedule.cadence === "daily" ||
			schedule.cadence === "interval" ||
			schedule.weekdays.includes(weekday);
		if (!matches) continue;
		const candidate = localDateTimeToUtc(plain, hour, minute, schedule.timezone);
		if (candidate !== null && candidate > after) return ok(candidate);
		if (schedule.cadence === "interval" && schedule.intervalDays !== null) {
			plain = addPlainDays(plain, schedule.intervalDays - 1);
		}
	}
	return err({ code: "INVALID_INPUT", message: "Could not calculate the next scheduled run." });
}

interface PlainDate {
	readonly year: number;
	readonly month: number;
	readonly day: number;
}

function localParts(date: Date, timezone: string): PlainDate | null {
	try {
		const parts = new Intl.DateTimeFormat("en-CA", {
			timeZone: timezone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hourCycle: "h23",
		}).formatToParts(date);
		return {
			year: Number(parts.find((part) => part.type === "year")?.value),
			month: Number(parts.find((part) => part.type === "month")?.value),
			day: Number(parts.find((part) => part.type === "day")?.value),
		};
	} catch {
		return null;
	}
}

function addPlainDays(date: PlainDate, days: number): PlainDate {
	const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
	return {
		year: shifted.getUTCFullYear(),
		month: shifted.getUTCMonth() + 1,
		day: shifted.getUTCDate(),
	};
}

function plainWeekday(date: PlainDate): number {
	return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
}

function localDateTimeToUtc(
	date: PlainDate,
	hour: number,
	minute: number,
	timezone: string,
): Date | null {
	const desired = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
	let candidate = desired;
	for (let pass = 0; pass < 3; pass += 1) {
		const actual = zonedDateTimeAsUtc(new Date(candidate), timezone);
		if (actual === null) return null;
		candidate += desired - actual;
	}
	const result = new Date(candidate);
	const actual = zonedDateTimeAsUtc(result, timezone);
	return actual === desired ? result : null;
}

function zonedDateTimeAsUtc(date: Date, timezone: string): number | null {
	try {
		const parts = new Intl.DateTimeFormat("en-CA", {
			timeZone: timezone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
			hourCycle: "h23",
		}).formatToParts(date);
		const value = (type: Intl.DateTimeFormatPartTypes) =>
			Number(parts.find((part) => part.type === type)?.value);
		return Date.UTC(
			value("year"),
			value("month") - 1,
			value("day"),
			value("hour"),
			value("minute"),
			value("second"),
		);
	} catch {
		return null;
	}
}

function validateName(value: string): Result<string, ResearchRadarAutomationError> {
	const normalized = value.trim();
	if (normalized.length < 3 || normalized.length > 120) {
		return err({
			code: "INVALID_INPUT",
			message: "Radar schedule name must be 3 to 120 characters.",
		});
	}
	return ok(normalized);
}

function normalizeList(
	values: readonly string[],
	maxItems: number,
	maxLength: number,
): Result<readonly string[], ResearchRadarAutomationError> {
	const normalized = unique(values.map((value) => value.trim()).filter(Boolean));
	if (normalized.length > maxItems || normalized.some((value) => value.length > maxLength)) {
		return err({ code: "INVALID_INPUT", message: "A Radar research list exceeds its limit." });
	}
	return ok(normalized);
}

function unique<T>(values: readonly T[]): T[] {
	return [...new Set(values)];
}
