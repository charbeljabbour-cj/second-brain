import {
	ContentDraftPlatform,
	PublishSnapshotStatus,
	PublishingAdapterErrorKind,
	type PublishingAdapterErrorKind as PublishingAdapterErrorKindValue,
	PublishingJobStatus,
	type PublishingJobStatus as PublishingJobStatusValue,
	PublishingMediaType,
	type PublishingMediaType as PublishingMediaTypeValue,
	PublishingPlatformConnectionStatus,
	type PublishingPlatformConnectionStatus as PublishingPlatformConnectionStatusValue,
	PublishingValidationSeverity,
	type PublishingValidationSeverity as PublishingValidationSeverityValue,
} from "../enums/index.ts";

export interface PublishingPlatformCapabilities {
	readonly platform: ContentDraftPlatform;
	readonly displayName: string;
	readonly maxTextLength: number;
	readonly allowedMediaTypes: readonly PublishingMediaTypeValue[];
	readonly maxImages: number;
	readonly maxVideos: number;
	readonly maxArticles: number;
	readonly maxDocuments: number;
	readonly supportsPreview: boolean;
	readonly supportsScheduling: boolean;
	readonly requiresConnectedAccount: boolean;
	readonly sourceUrls: readonly string[];
	readonly notes: readonly string[];
}

export interface PublishingPlatformAccountPolicyInput {
	readonly platform: ContentDraftPlatform;
	readonly connectionStatus: PublishingPlatformConnectionStatusValue;
	readonly canPost: boolean;
	readonly missingCredentialKeys?: readonly string[];
}

export interface PublishingPlatformAccountPolicy {
	readonly connected: boolean;
	readonly reason: string | null;
}

export interface PublishingMediaReference {
	readonly rawRef: string;
	readonly mediaType: PublishingMediaTypeValue;
}

export interface PublishingValidationIssue {
	readonly severity: PublishingValidationSeverityValue;
	readonly code: string;
	readonly field: string;
	readonly message: string;
	readonly action: string;
}

export interface PublishSnapshotPlatformValidationInput {
	readonly snapshotStatus: PublishSnapshotStatus;
	readonly cancelledAt?: Date | null;
	readonly snapshotPlatform: ContentDraftPlatform;
	readonly requestedPlatform?: ContentDraftPlatform | null;
	readonly finalText: string;
	readonly mediaRefs: readonly string[];
	readonly account: PublishingPlatformAccountPolicyInput | null;
	readonly capabilities: PublishingPlatformCapabilities;
}

export interface PublishSnapshotPlatformValidation {
	readonly valid: boolean;
	readonly textLength: number;
	readonly remainingCharacters: number;
	readonly media: readonly PublishingMediaReference[];
	readonly issues: readonly PublishingValidationIssue[];
	readonly capabilities: PublishingPlatformCapabilities;
}

export interface PublishSnapshotPlatformPreviewInput {
	readonly snapshotId: string;
	readonly finalTitle: string;
	readonly finalText: string;
	readonly mediaRefs: readonly string[];
	readonly capabilities: PublishingPlatformCapabilities;
}

export interface PublishSnapshotPlatformPreview {
	readonly snapshotId: string;
	readonly platform: ContentDraftPlatform;
	readonly displayName: string;
	readonly title: string;
	readonly text: string;
	readonly textLength: number;
	readonly media: readonly PublishingMediaReference[];
	readonly payload: Record<string, unknown>;
}

export interface PublishingCredentialIsolationInput {
	readonly metadata?: Record<string, unknown> | null;
	readonly missingCredentialKeys?: readonly string[];
}

export interface PublishingCredentialIsolationResult {
	readonly allowed: boolean;
	readonly reason: string | null;
}

export interface PublishingSchedulePolicyInput {
	readonly snapshotStatus: PublishSnapshotStatus;
	readonly cancelledAt?: Date | null;
	readonly targetPlatform: ContentDraftPlatform;
	readonly scheduledFor: Date;
	readonly now: Date;
	readonly capabilities: PublishingPlatformCapabilities;
}

export interface PublishingSchedulePolicy {
	readonly allowed: boolean;
	readonly reason: string | null;
}

export interface PublishingJobRetryInput {
	readonly attemptCount: number;
	readonly maxAttempts: number;
	readonly errorKind: PublishingAdapterErrorKindValue;
	readonly retryable: boolean;
	readonly now: Date;
}

export interface PublishingJobRetryDecision {
	readonly shouldRetry: boolean;
	readonly nextAttemptAt: Date | null;
	readonly terminalStatus: PublishingJobStatusValue;
	readonly reason: string;
}

export interface PublishingJobTransitionInput {
	readonly status: PublishingJobStatusValue;
}

export const LINKEDIN_PUBLISHING_CAPABILITIES: PublishingPlatformCapabilities = {
	platform: ContentDraftPlatform.LinkedIn,
	displayName: "LinkedIn",
	maxTextLength: 3000,
	allowedMediaTypes: [
		PublishingMediaType.image,
		PublishingMediaType.video,
		PublishingMediaType.article,
		PublishingMediaType.document,
	],
	maxImages: 20,
	maxVideos: 1,
	maxArticles: 1,
	maxDocuments: 1,
	supportsPreview: true,
	supportsScheduling: true,
	requiresConnectedAccount: true,
	sourceUrls: [
		"https://learn.microsoft.com/en-us/linkedin/compliance/integrations/shares/ugc-post-api",
		"https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api",
		"https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api",
	],
	notes: [
		"UGC post text is limited to 3000 characters.",
		"LinkedIn Images API supports JPG, GIF, and PNG images below 36152320 pixels.",
		"LinkedIn Videos API allows videos up to 5GB.",
	],
};

export const X_STANDARD_PUBLISHING_CAPABILITIES: PublishingPlatformCapabilities = {
	platform: ContentDraftPlatform.X,
	displayName: "X",
	maxTextLength: 280,
	allowedMediaTypes: [PublishingMediaType.image, PublishingMediaType.video],
	maxImages: 4,
	maxVideos: 1,
	maxArticles: 0,
	maxDocuments: 0,
	supportsPreview: true,
	supportsScheduling: false,
	requiresConnectedAccount: true,
	sourceUrls: ["https://docs.x.com/x-api/fundamentals/data-dictionary"],
	notes: [
		"Initial X adapter models standard posts only; long-form posts require a future explicit capability.",
	],
};

export const DEFAULT_PUBLISHING_PLATFORM_CAPABILITIES = {
	[ContentDraftPlatform.LinkedIn]: LINKEDIN_PUBLISHING_CAPABILITIES,
	[ContentDraftPlatform.X]: X_STANDARD_PUBLISHING_CAPABILITIES,
} as const;

const SECRET_KEY_PATTERN = /(token|secret|password|credential|api[_-]?key|client[_-]?secret)/i;

export function evaluatePublishingPlatformAccount(
	input: PublishingPlatformAccountPolicyInput,
): PublishingPlatformAccountPolicy {
	if (input.platform === ContentDraftPlatform.Internal) {
		return { connected: false, reason: "Internal is not an external publishing platform." };
	}
	if (input.connectionStatus === PublishingPlatformConnectionStatus.connected && input.canPost) {
		return { connected: true, reason: null };
	}
	if (input.connectionStatus === PublishingPlatformConnectionStatus.missingCredentials) {
		const missing = input.missingCredentialKeys?.join(", ") ?? "deployment secrets";
		return { connected: false, reason: `Missing publishing credentials: ${missing}.` };
	}
	if (input.connectionStatus === PublishingPlatformConnectionStatus.authFailed) {
		return { connected: false, reason: "Publishing account authentication failed." };
	}
	if (input.connectionStatus === PublishingPlatformConnectionStatus.disabled) {
		return { connected: false, reason: "Publishing account is disabled." };
	}
	return { connected: false, reason: "Publishing account cannot post." };
}

export function validatePublishSnapshotForPlatform(
	input: PublishSnapshotPlatformValidationInput,
): PublishSnapshotPlatformValidation {
	const media = input.mediaRefs.map(parsePublishingMediaRef);
	const issues = [
		...validateSnapshotState(input),
		...validatePublishingAccount(input),
		...validateText(input.finalText, input.capabilities),
		...validateMedia(media, input.capabilities),
	];
	return {
		valid: !issues.some((issue) => issue.severity === PublishingValidationSeverity.error),
		textLength: countCharacters(input.finalText),
		remainingCharacters: input.capabilities.maxTextLength - countCharacters(input.finalText),
		media,
		issues,
		capabilities: input.capabilities,
	};
}

export function buildPublishSnapshotPlatformPreview(
	input: PublishSnapshotPlatformPreviewInput,
): PublishSnapshotPlatformPreview {
	const text = normalizePreviewText(input.finalText);
	const media = input.mediaRefs.map(parsePublishingMediaRef);
	return {
		snapshotId: input.snapshotId,
		platform: input.capabilities.platform,
		displayName: input.capabilities.displayName,
		title: input.finalTitle.trim(),
		text,
		textLength: countCharacters(text),
		media,
		payload: {
			platform: input.capabilities.platform,
			text,
			media: media.map((item) => ({ ref: item.rawRef, type: item.mediaType })),
		},
	};
}

export function parsePublishingMediaRef(rawRef: string): PublishingMediaReference {
	const ref = rawRef.trim();
	const explicitType = ref.match(/^([a-z]+):/i)?.[1]?.toLowerCase();
	if (explicitType === PublishingMediaType.image) return { rawRef: ref, mediaType: "image" };
	if (explicitType === PublishingMediaType.video) return { rawRef: ref, mediaType: "video" };
	if (explicitType === PublishingMediaType.article) return { rawRef: ref, mediaType: "article" };
	if (explicitType === PublishingMediaType.document) return { rawRef: ref, mediaType: "document" };
	if (ref.includes("urn:li:image")) return { rawRef: ref, mediaType: "image" };
	if (ref.includes("urn:li:video")) return { rawRef: ref, mediaType: "video" };
	return { rawRef: ref, mediaType: "unknown" };
}

export function validatePublishingCredentialIsolation(
	input: PublishingCredentialIsolationInput,
): PublishingCredentialIsolationResult {
	const metadata = input.metadata ?? {};
	const forbiddenMetadataKey = findSecretLikeKey(metadata);
	if (forbiddenMetadataKey !== null) {
		return {
			allowed: false,
			reason: `Publishing platform metadata must not contain secret-like key "${forbiddenMetadataKey}".`,
		};
	}
	const forbiddenMissingKey = input.missingCredentialKeys?.find((key) => key.trim().length === 0);
	if (forbiddenMissingKey !== undefined) {
		return {
			allowed: false,
			reason: "Missing credential key names must be non-empty labels, not credential values.",
		};
	}
	return { allowed: true, reason: null };
}

export function evaluatePublishingSchedulePolicy(
	input: PublishingSchedulePolicyInput,
): PublishingSchedulePolicy {
	if (input.targetPlatform === ContentDraftPlatform.Internal) {
		return { allowed: false, reason: "Internal drafts cannot be scheduled for external posting." };
	}
	if (
		input.snapshotStatus !== PublishSnapshotStatus.Approved ||
		(input.cancelledAt !== null && input.cancelledAt !== undefined)
	) {
		return {
			allowed: false,
			reason: "Only active approved publish snapshots can be scheduled.",
		};
	}
	if (input.capabilities.platform !== input.targetPlatform) {
		return {
			allowed: false,
			reason: "Publishing capabilities do not match the snapshot target platform.",
		};
	}
	if (!input.capabilities.supportsScheduling) {
		return {
			allowed: false,
			reason: `${input.capabilities.displayName} scheduling is not enabled for this adapter.`,
		};
	}
	if (input.scheduledFor.getTime() <= input.now.getTime()) {
		return { allowed: false, reason: "Scheduled publishing time must be in the future." };
	}
	return { allowed: true, reason: null };
}

export function buildPublishingJobIdempotencyKey(input: {
	readonly snapshotId: string;
	readonly jobId: string;
}): string {
	return `publish:${input.snapshotId}:${input.jobId}`;
}

export function canCancelPublishingJob(input: PublishingJobTransitionInput): boolean {
	return (
		input.status === PublishingJobStatus.Scheduled ||
		input.status === PublishingJobStatus.Retrying ||
		input.status === PublishingJobStatus.Failed
	);
}

export function canReschedulePublishingJob(input: PublishingJobTransitionInput): boolean {
	return canCancelPublishingJob(input);
}

export function isTerminalPublishingJobStatus(status: PublishingJobStatusValue): boolean {
	return (
		status === PublishingJobStatus.Posted ||
		status === PublishingJobStatus.Failed ||
		status === PublishingJobStatus.Cancelled
	);
}

export function evaluatePublishingJobRetry(
	input: PublishingJobRetryInput,
): PublishingJobRetryDecision {
	if (!input.retryable || input.errorKind === PublishingAdapterErrorKind.validationFailed) {
		return {
			shouldRetry: false,
			nextAttemptAt: null,
			terminalStatus: PublishingJobStatus.Failed,
			reason: "Publishing failure is terminal until owner action.",
		};
	}
	if (input.attemptCount >= input.maxAttempts) {
		return {
			shouldRetry: false,
			nextAttemptAt: null,
			terminalStatus: PublishingJobStatus.Failed,
			reason: "Publishing retry limit reached.",
		};
	}
	return {
		shouldRetry: true,
		nextAttemptAt: new Date(input.now.getTime() + retryDelayMs(input.attemptCount)),
		terminalStatus: PublishingJobStatus.Retrying,
		reason: "Publishing failure is retryable.",
	};
}

function retryDelayMs(attemptCount: number): number {
	const clampedAttempt = Math.max(1, Math.min(attemptCount, 6));
	return 5 * 60 * 1000 * 2 ** (clampedAttempt - 1);
}

function validateSnapshotState(
	input: PublishSnapshotPlatformValidationInput,
): readonly PublishingValidationIssue[] {
	const issues: PublishingValidationIssue[] = [];
	if (input.snapshotPlatform === ContentDraftPlatform.Internal) {
		issues.push(
			errorIssue(
				"unsupported_platform",
				"targetPlatform",
				"Internal drafts cannot be posted externally.",
				"Create a platform-specific Content Draft first.",
			),
		);
	}
	if (
		input.requestedPlatform !== null &&
		input.requestedPlatform !== undefined &&
		input.requestedPlatform !== input.snapshotPlatform
	) {
		issues.push(
			errorIssue(
				"platform_mismatch",
				"targetPlatform",
				"Publish snapshot platform does not match the requested platform.",
				"Validate against the snapshot target platform or create a new approval.",
			),
		);
	}
	if (
		input.snapshotStatus !== PublishSnapshotStatus.Approved ||
		(input.cancelledAt !== null && input.cancelledAt !== undefined)
	) {
		issues.push(
			errorIssue(
				"snapshot_not_approved",
				"snapshot",
				"External publishing requires an active approved publish snapshot.",
				"Create a fresh Publishing Approval before scheduling or posting.",
			),
		);
	}
	if (input.snapshotPlatform !== input.capabilities.platform) {
		issues.push(
			errorIssue(
				"capability_mismatch",
				"capabilities",
				"Platform capabilities do not match the snapshot target platform.",
				"Use the adapter for the snapshot target platform.",
			),
		);
	}
	return issues;
}

function validatePublishingAccount(
	input: PublishSnapshotPlatformValidationInput,
): readonly PublishingValidationIssue[] {
	if (!input.capabilities.requiresConnectedAccount) return [];
	if (input.account === null) {
		return [
			errorIssue(
				"platform_account_missing",
				"account",
				"No publishing account status is available for this platform.",
				"Refresh platform connection status before validation.",
			),
		];
	}
	const policy = evaluatePublishingPlatformAccount(input.account);
	return policy.connected
		? []
		: [
				errorIssue(
					"platform_not_connected",
					"account",
					policy.reason ?? "Publishing account is not connected.",
					"Configure deployment-managed platform credentials and refresh the account status.",
				),
			];
}

function validateText(
	text: string,
	capabilities: PublishingPlatformCapabilities,
): readonly PublishingValidationIssue[] {
	const textLength = countCharacters(text);
	const issues: PublishingValidationIssue[] = [];
	if (text.trim().length === 0) {
		issues.push(
			errorIssue(
				"empty_text",
				"finalText",
				"Platform preview text cannot be empty.",
				"Approve a non-empty Content Draft before publishing.",
			),
		);
	}
	if (textLength > capabilities.maxTextLength) {
		issues.push(
			errorIssue(
				"text_too_long",
				"finalText",
				`${capabilities.displayName} text is ${textLength} characters; limit is ${capabilities.maxTextLength}.`,
				"Shorten the approved snapshot text or create a platform-specific draft.",
			),
		);
	}
	return issues;
}

function validateMedia(
	media: readonly PublishingMediaReference[],
	capabilities: PublishingPlatformCapabilities,
): readonly PublishingValidationIssue[] {
	const issues: PublishingValidationIssue[] = [];
	const unsupported = media.find(
		(item) => !capabilities.allowedMediaTypes.includes(item.mediaType),
	);
	if (unsupported !== undefined) {
		issues.push(
			errorIssue(
				"unsupported_media_type",
				"mediaRefs",
				`${capabilities.displayName} adapter cannot validate media ref "${unsupported.rawRef}" as ${unsupported.mediaType}.`,
				"Use media refs with image:, video:, article:, or document: prefixes that match platform support.",
			),
		);
	}
	pushCountIssue(issues, media, PublishingMediaType.image, capabilities.maxImages, capabilities);
	pushCountIssue(issues, media, PublishingMediaType.video, capabilities.maxVideos, capabilities);
	pushCountIssue(
		issues,
		media,
		PublishingMediaType.article,
		capabilities.maxArticles,
		capabilities,
	);
	pushCountIssue(
		issues,
		media,
		PublishingMediaType.document,
		capabilities.maxDocuments,
		capabilities,
	);
	return issues;
}

function pushCountIssue(
	issues: PublishingValidationIssue[],
	media: readonly PublishingMediaReference[],
	mediaType: PublishingMediaTypeValue,
	limit: number,
	capabilities: PublishingPlatformCapabilities,
): void {
	const count = media.filter((item) => item.mediaType === mediaType).length;
	if (count <= limit) return;
	issues.push(
		errorIssue(
			`too_many_${mediaType}s`,
			"mediaRefs",
			`${capabilities.displayName} snapshot has ${count} ${mediaType} refs; limit is ${limit}.`,
			`Remove ${mediaType} refs or create a platform-specific asset set.`,
		),
	);
}

function errorIssue(
	code: string,
	field: string,
	message: string,
	action: string,
): PublishingValidationIssue {
	return {
		severity: PublishingValidationSeverity.error,
		code,
		field,
		message,
		action,
	};
}

function countCharacters(text: string): number {
	return [...text].length;
}

function normalizePreviewText(text: string): string {
	return text.replace(/\r\n?/g, "\n");
}

function findSecretLikeKey(value: Record<string, unknown>): string | null {
	for (const [key, nestedValue] of Object.entries(value)) {
		if (SECRET_KEY_PATTERN.test(key)) return key;
		if (isRecord(nestedValue)) {
			const nestedKey = findSecretLikeKey(nestedValue);
			if (nestedKey !== null) return `${key}.${nestedKey}`;
		}
	}
	return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
