import type {
	IPublishingPlatformAdapter,
	PublishingPlatformAccountProbe,
	PublishingPlatformAdapterError,
	PublishingPlatformMetricsResult,
	PublishingPlatformPostResult,
} from "@my-second-brain/app/ports/publishing";
import type { PublishSnapshot } from "@my-second-brain/app/ports/repositories";
import {
	ContentDraftPlatform,
	LINKEDIN_PUBLISHING_CAPABILITIES,
	PublishingAdapterErrorKind,
	type PublishingPlatformCapabilities,
	PublishingPlatformConnectionStatus,
	X_STANDARD_PUBLISHING_CAPABILITIES,
	buildPublishSnapshotPlatformPreview,
	validatePublishSnapshotForPlatform,
} from "@my-second-brain/domain";
import { type Result, err, ok, publishing as publishingEnv } from "@my-second-brain/shared";

interface SecretRequirement {
	readonly key: string;
	readonly value: string | undefined;
}

interface DeploymentPublishingAdapterConfig {
	readonly platform: ContentDraftPlatform;
	readonly adapterName: string;
	readonly accountKey: string;
	readonly displayName: string;
	readonly externalAccountId: string | null;
	readonly enabled: boolean;
	readonly requiredSecrets: readonly SecretRequirement[];
	readonly capabilities: PublishingPlatformCapabilities;
	readonly publish: (
		snapshot: PublishSnapshot,
		idempotencyKey: string,
	) => Promise<Result<PublishingPlatformPostResult, PublishingPlatformAdapterError>>;
	readonly fetchMetrics: (
		snapshot: PublishSnapshot,
		post: {
			readonly externalPostId: string;
			readonly platformUrl: string | null;
		},
	) => Promise<Result<PublishingPlatformMetricsResult, PublishingPlatformAdapterError>>;
}

export interface LinkedInPublishingAdapterConfig {
	readonly accessToken?: string;
	readonly ownerUrn?: string;
	readonly analyticsVersion?: string;
	readonly accountKey?: string;
	readonly displayName?: string;
	readonly enabled?: boolean;
}

export interface XPublishingAdapterConfig {
	readonly accessToken?: string;
	readonly ownerId?: string;
	readonly accountKey?: string;
	readonly displayName?: string;
	readonly enabled?: boolean;
}

class DeploymentPublishingAdapter implements IPublishingPlatformAdapter {
	readonly platform: ContentDraftPlatform;
	private readonly config: DeploymentPublishingAdapterConfig;

	constructor(config: DeploymentPublishingAdapterConfig) {
		this.platform = config.platform;
		this.config = config;
	}

	getCapabilities(): PublishingPlatformCapabilities {
		return this.config.capabilities;
	}

	async getConnectionStatus(): Promise<
		Result<PublishingPlatformAccountProbe, PublishingPlatformAdapterError>
	> {
		const missingCredentialKeys = this.config.enabled
			? this.config.requiredSecrets
					.filter((requirement) => !hasValue(requirement.value))
					.map((requirement) => requirement.key)
			: [];
		const connectionStatus = this.config.enabled
			? missingCredentialKeys.length === 0
				? PublishingPlatformConnectionStatus.connected
				: PublishingPlatformConnectionStatus.missingCredentials
			: PublishingPlatformConnectionStatus.disabled;
		const connected = connectionStatus === PublishingPlatformConnectionStatus.connected;
		return ok({
			platform: this.config.platform,
			accountKey: this.config.accountKey,
			displayName: this.config.displayName,
			externalAccountId: this.config.externalAccountId,
			connectionStatus,
			canPost: connected,
			credentialSource: "deployment_secret",
			missingCredentialKeys,
			capabilities: this.config.capabilities,
			lastCheckedAt: new Date(),
			lastErrorKind:
				missingCredentialKeys.length > 0 ? PublishingAdapterErrorKind.missingCredentials : null,
			lastErrorMessage:
				missingCredentialKeys.length > 0
					? `Missing deployment secret labels: ${missingCredentialKeys.join(", ")}.`
					: null,
			metadata: {
				adapterName: this.config.adapterName,
				provisionedFrom: "deployment_env",
				sourceDocs: [...this.config.capabilities.sourceUrls],
			},
		});
	}

	async validateSnapshot(
		snapshot: PublishSnapshot,
		account: PublishingPlatformAccountProbe | null,
	): Promise<
		Result<ReturnType<typeof validatePublishSnapshotForPlatform>, PublishingPlatformAdapterError>
	> {
		return ok(
			validatePublishSnapshotForPlatform({
				snapshotStatus: snapshot.status,
				cancelledAt: snapshot.cancelledAt,
				snapshotPlatform: snapshot.targetPlatform,
				requestedPlatform: this.config.platform,
				finalText: snapshot.finalText,
				mediaRefs: snapshot.mediaRefs,
				account:
					account === null
						? null
						: {
								platform: account.platform,
								connectionStatus: account.connectionStatus,
								canPost: account.canPost,
								missingCredentialKeys: account.missingCredentialKeys,
							},
				capabilities: this.config.capabilities,
			}),
		);
	}

	async previewSnapshot(
		snapshot: PublishSnapshot,
		_account: PublishingPlatformAccountProbe | null,
	): Promise<
		Result<ReturnType<typeof buildPublishSnapshotPlatformPreview>, PublishingPlatformAdapterError>
	> {
		return ok(
			buildPublishSnapshotPlatformPreview({
				snapshotId: snapshot.id,
				finalTitle: snapshot.finalTitle,
				finalText: snapshot.finalText,
				mediaRefs: snapshot.mediaRefs,
				capabilities: this.config.capabilities,
			}),
		);
	}

	async publishSnapshot(
		snapshot: PublishSnapshot,
		account: PublishingPlatformAccountProbe,
		idempotencyKey: string,
	): Promise<Result<PublishingPlatformPostResult, PublishingPlatformAdapterError>> {
		const validation = await this.validateSnapshot(snapshot, account);
		if (validation.ok === false) return validation;
		if (!validation.value.valid) {
			return err({
				kind: PublishingAdapterErrorKind.validationFailed,
				message: validation.value.issues.map((issue) => issue.message).join(" "),
				retryable: false,
				metadata: { issueCodes: validation.value.issues.map((issue) => issue.code) },
			});
		}
		return this.config.publish(snapshot, idempotencyKey);
	}

	async fetchPostMetrics(
		snapshot: PublishSnapshot,
		account: PublishingPlatformAccountProbe,
		post: {
			readonly externalPostId: string;
			readonly platformUrl: string | null;
		},
	): Promise<Result<PublishingPlatformMetricsResult, PublishingPlatformAdapterError>> {
		const validation = await this.validateSnapshot(snapshot, account);
		if (validation.ok === false) return validation;
		if (
			account.connectionStatus !== PublishingPlatformConnectionStatus.connected ||
			!account.canPost
		) {
			return err({
				kind: PublishingAdapterErrorKind.missingCredentials,
				message: `${this.config.displayName} is not connected for platform metrics import.`,
				retryable: false,
				metadata: {
					connectionStatus: account.connectionStatus,
					missingCredentialKeys: account.missingCredentialKeys,
				},
			});
		}
		return this.config.fetchMetrics(snapshot, post);
	}
}

export function createLinkedInPublishingAdapter(
	config: LinkedInPublishingAdapterConfig = {},
): IPublishingPlatformAdapter {
	const ownerUrn = normalizeOptional(config.ownerUrn ?? publishingEnv.linkedinOwnerUrn());
	const accessToken = normalizeOptional(config.accessToken ?? publishingEnv.linkedinAccessToken());
	const analyticsVersion = normalizeOptional(config.analyticsVersion) ?? "202606";
	return new DeploymentPublishingAdapter({
		platform: ContentDraftPlatform.LinkedIn,
		adapterName: "linkedin_ugc",
		accountKey: normalizeOptional(config.accountKey) ?? "owner-linkedin",
		displayName: normalizeOptional(config.displayName) ?? "LinkedIn owner account",
		externalAccountId: ownerUrn ?? null,
		enabled: config.enabled ?? true,
		requiredSecrets: [
			{
				key: "LINKEDIN_ACCESS_TOKEN",
				value: accessToken,
			},
			{ key: "LINKEDIN_OWNER_URN", value: ownerUrn },
		],
		capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
		publish: (snapshot, idempotencyKey) =>
			publishLinkedInSnapshot(snapshot, {
				accessToken,
				ownerUrn,
				idempotencyKey,
			}),
		fetchMetrics: (_snapshot, post) =>
			fetchLinkedInPostMetrics(post, {
				accessToken,
				analyticsVersion,
			}),
	});
}

export function createXPublishingAdapter(
	config: XPublishingAdapterConfig = {},
): IPublishingPlatformAdapter {
	const ownerId = normalizeOptional(config.ownerId ?? publishingEnv.xOwnerId());
	const accessToken = normalizeOptional(config.accessToken ?? publishingEnv.xAccessToken());
	return new DeploymentPublishingAdapter({
		platform: ContentDraftPlatform.X,
		adapterName: "x_standard_post",
		accountKey: normalizeOptional(config.accountKey) ?? "owner-x",
		displayName: normalizeOptional(config.displayName) ?? "X owner account",
		externalAccountId: ownerId ?? null,
		enabled: config.enabled ?? true,
		requiredSecrets: [
			{ key: "X_ACCESS_TOKEN", value: accessToken },
			{ key: "X_OWNER_ID", value: ownerId },
		],
		capabilities: X_STANDARD_PUBLISHING_CAPABILITIES,
		publish: (snapshot, idempotencyKey) =>
			publishXSnapshot(snapshot, {
				accessToken,
				idempotencyKey,
			}),
		fetchMetrics: async () =>
			err({
				kind: PublishingAdapterErrorKind.unsupportedPlatform,
				message: "X platform metrics import is not configured for this deployment adapter.",
				retryable: false,
			}),
	});
}

async function publishLinkedInSnapshot(
	snapshot: PublishSnapshot,
	config: {
		readonly accessToken: string | undefined;
		readonly ownerUrn: string | undefined;
		readonly idempotencyKey: string;
	},
): Promise<Result<PublishingPlatformPostResult, PublishingPlatformAdapterError>> {
	if (!(hasValue(config.accessToken) && hasValue(config.ownerUrn))) {
		return err(missingCredentialError("LinkedIn deployment credentials are missing."));
	}
	if (snapshot.mediaRefs.length > 0) {
		return err({
			kind: PublishingAdapterErrorKind.validationFailed,
			message: "LinkedIn auto-posting currently supports text-only approved snapshots.",
			retryable: false,
			metadata: { mediaRefCount: snapshot.mediaRefs.length },
		});
	}
	const response = await fetch("https://api.linkedin.com/v2/ugcPosts", {
		method: "POST",
		headers: buildPostHeaders(config.accessToken, {
			"X-Restli-Protocol-Version": "2.0.0",
			"Idempotency-Key": config.idempotencyKey,
		}),
		body: JSON.stringify({
			author: config.ownerUrn,
			lifecycleState: "PUBLISHED",
			specificContent: {
				"com.linkedin.ugc.ShareContent": {
					shareCommentary: { text: snapshot.finalText },
					shareMediaCategory: "NONE",
				},
			},
			visibility: {
				"com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC",
			},
		}),
	});
	return parseLinkedInPostResponse(response);
}

async function publishXSnapshot(
	snapshot: PublishSnapshot,
	config: {
		readonly accessToken: string | undefined;
		readonly idempotencyKey: string;
	},
): Promise<Result<PublishingPlatformPostResult, PublishingPlatformAdapterError>> {
	if (!hasValue(config.accessToken)) {
		return err(missingCredentialError("X deployment credentials are missing."));
	}
	if (snapshot.mediaRefs.length > 0) {
		return err({
			kind: PublishingAdapterErrorKind.validationFailed,
			message: "X auto-posting currently supports text-only approved snapshots.",
			retryable: false,
			metadata: { mediaRefCount: snapshot.mediaRefs.length },
		});
	}
	const response = await fetch("https://api.x.com/2/tweets", {
		method: "POST",
		headers: buildPostHeaders(config.accessToken, {
			"Idempotency-Key": config.idempotencyKey,
		}),
		body: JSON.stringify({ text: snapshot.finalText }),
	});
	return parseXPostResponse(response);
}

const LINKEDIN_ANALYTICS_QUERY_TYPES = [
	"IMPRESSION",
	"REACTION",
	"COMMENT",
	"RESHARE",
	"POST_SAVE",
	"POST_SEND",
	"LINK_CLICKS",
] as const;

type LinkedInAnalyticsQueryType = (typeof LINKEDIN_ANALYTICS_QUERY_TYPES)[number];

async function fetchLinkedInPostMetrics(
	post: {
		readonly externalPostId: string;
		readonly platformUrl: string | null;
	},
	config: {
		readonly accessToken: string | undefined;
		readonly analyticsVersion: string;
	},
): Promise<Result<PublishingPlatformMetricsResult, PublishingPlatformAdapterError>> {
	if (!hasValue(config.accessToken)) {
		return err(missingCredentialError("LinkedIn deployment credentials are missing."));
	}
	const entity = buildLinkedInAnalyticsEntity(post.externalPostId);
	if (entity === null) {
		return err({
			kind: PublishingAdapterErrorKind.validationFailed,
			message: "LinkedIn metrics import requires a ugcPost or share URN.",
			retryable: false,
			metadata: { externalPostId: post.externalPostId },
		});
	}
	const counts = emptyLinkedInAnalyticsCounts();
	const rawResponses = emptyLinkedInAnalyticsResponses();
	for (const queryType of LINKEDIN_ANALYTICS_QUERY_TYPES) {
		const response = await fetch(buildLinkedInAnalyticsUrl(entity, queryType), {
			method: "GET",
			headers: buildPostHeaders(config.accessToken, {
				"X-Restli-Protocol-Version": "2.0.0",
				"Linkedin-Version": config.analyticsVersion,
			}),
		});
		const body = await readResponseJson(response);
		rawResponses[queryType] = body;
		if (!response.ok) {
			return err(mapHttpAdapterError(response, body, "LinkedIn metrics import failed."));
		}
		counts[queryType] = sumLinkedInMetricCount(body);
	}
	const engagements =
		counts.REACTION +
		counts.COMMENT +
		counts.RESHARE +
		counts.POST_SAVE +
		counts.POST_SEND +
		counts.LINK_CLICKS;
	return ok({
		impressions: counts.IMPRESSION,
		engagements,
		saves: counts.POST_SAVE,
		comments: counts.COMMENT,
		replies: null,
		clicks: counts.LINK_CLICKS,
		platformUrl: post.platformUrl,
		measuredAt: new Date(),
		rawMetrics: {
			source: "linkedin_member_creator_post_analytics",
			analyticsVersion: config.analyticsVersion,
			entity,
			counts,
			rawResponses,
			sourceDocs: [
				"https://learn.microsoft.com/en-us/linkedin/marketing/community-management/members/post-statistics?view=li-lms-2026-06",
			],
		},
	});
}

function emptyLinkedInAnalyticsCounts(): Record<LinkedInAnalyticsQueryType, number> {
	return {
		IMPRESSION: 0,
		REACTION: 0,
		COMMENT: 0,
		RESHARE: 0,
		POST_SAVE: 0,
		POST_SEND: 0,
		LINK_CLICKS: 0,
	};
}

function emptyLinkedInAnalyticsResponses(): Record<
	LinkedInAnalyticsQueryType,
	Record<string, unknown>
> {
	return {
		IMPRESSION: {},
		REACTION: {},
		COMMENT: {},
		RESHARE: {},
		POST_SAVE: {},
		POST_SEND: {},
		LINK_CLICKS: {},
	};
}

function buildLinkedInAnalyticsUrl(entity: string, queryType: LinkedInAnalyticsQueryType): string {
	return `https://api.linkedin.com/rest/memberCreatorPostAnalytics?q=entity&entity=${entity}&queryType=${queryType}&aggregation=TOTAL`;
}

function buildLinkedInAnalyticsEntity(externalPostId: string): string | null {
	const raw = externalPostId.trim();
	if (raw.length === 0) return null;
	const urn = decodeUriComponentIfPossible(raw);
	if (urn.startsWith("urn:li:ugcPost:")) return `(ugc:${encodeURIComponent(urn)})`;
	if (urn.startsWith("urn:li:share:")) return `(share:${encodeURIComponent(urn)})`;
	if (/^\d+$/.test(urn)) return `(ugc:${encodeURIComponent(`urn:li:ugcPost:${urn}`)})`;
	return null;
}

function sumLinkedInMetricCount(body: Record<string, unknown>): number {
	const elements = body["elements"];
	if (!Array.isArray(elements)) return 0;
	return elements
		.filter(isRecord)
		.reduce((sum, element) => sum + readNonNegativeInteger(element, "count"), 0);
}

function buildPostHeaders(
	accessToken: string,
	extraHeaders: Readonly<Record<string, string>>,
): Headers {
	const headers = new Headers();
	headers.set("Authorization", `Bearer ${accessToken}`);
	headers.set("Content-Type", "application/json");
	for (const [key, value] of Object.entries(extraHeaders)) {
		headers.set(key, value);
	}
	return headers;
}

async function parseLinkedInPostResponse(
	response: Response,
): Promise<Result<PublishingPlatformPostResult, PublishingPlatformAdapterError>> {
	const body = await readResponseJson(response);
	if (!response.ok) return err(mapHttpAdapterError(response, body, "LinkedIn post failed."));
	const externalPostId =
		readString(body, "id") ??
		response.headers.get("x-restli-id") ??
		response.headers.get("location")?.split("/").at(-1);
	if (!externalPostId) {
		return err({
			kind: PublishingAdapterErrorKind.retryableFailure,
			message: "LinkedIn post response did not include a post id.",
			retryable: true,
			statusCode: response.status,
		});
	}
	return ok({
		externalPostId,
		platformUrl: `https://www.linkedin.com/feed/update/${encodeURIComponent(externalPostId)}`,
		postedAt: new Date(),
		responseMetadata: {
			statusCode: response.status,
			source: "linkedin_ugc",
		},
	});
}

async function parseXPostResponse(
	response: Response,
): Promise<Result<PublishingPlatformPostResult, PublishingPlatformAdapterError>> {
	const body = await readResponseJson(response);
	if (!response.ok) return err(mapHttpAdapterError(response, body, "X post failed."));
	const data = isRecord(body["data"]) ? body["data"] : {};
	const externalPostId = readString(data, "id");
	if (!externalPostId) {
		return err({
			kind: PublishingAdapterErrorKind.retryableFailure,
			message: "X post response did not include a post id.",
			retryable: true,
			statusCode: response.status,
		});
	}
	return ok({
		externalPostId,
		platformUrl: `https://x.com/i/web/status/${externalPostId}`,
		postedAt: new Date(),
		responseMetadata: {
			statusCode: response.status,
			source: "x_api_v2",
		},
	});
}

function mapHttpAdapterError(
	response: Response,
	body: Record<string, unknown>,
	fallbackMessage: string,
): PublishingPlatformAdapterError {
	const message = extractErrorMessage(body) ?? `${fallbackMessage} HTTP ${response.status}.`;
	if (response.status === 401 || response.status === 403) {
		return {
			kind: PublishingAdapterErrorKind.authFailed,
			message,
			retryable: false,
			statusCode: response.status,
		};
	}
	if (response.status === 429) {
		return {
			kind: PublishingAdapterErrorKind.rateLimited,
			message,
			retryable: true,
			statusCode: response.status,
		};
	}
	if (response.status === 400 || response.status === 422) {
		return {
			kind: PublishingAdapterErrorKind.validationFailed,
			message,
			retryable: false,
			statusCode: response.status,
		};
	}
	return {
		kind:
			response.status >= 500
				? PublishingAdapterErrorKind.retryableFailure
				: PublishingAdapterErrorKind.validationFailed,
		message,
		retryable: response.status >= 500 || response.status === 409,
		statusCode: response.status,
	};
}

async function readResponseJson(response: Response): Promise<Record<string, unknown>> {
	try {
		const value = await response.json();
		return isRecord(value) ? value : {};
	} catch {
		return {};
	}
}

function extractErrorMessage(body: Record<string, unknown>): string | null {
	const message =
		readString(body, "message") ?? readString(body, "detail") ?? readString(body, "title");
	if (message !== null) return message;
	const errors = body["errors"];
	if (Array.isArray(errors)) {
		const first = errors.find(isRecord);
		if (first !== undefined) {
			return (
				readString(first, "message") ?? readString(first, "detail") ?? readString(first, "title")
			);
		}
	}
	return null;
}

function missingCredentialError(message: string): PublishingPlatformAdapterError {
	return {
		kind: PublishingAdapterErrorKind.missingCredentials,
		message,
		retryable: false,
	};
}

function hasValue(value: string | undefined): value is string {
	return value !== undefined && value.trim().length > 0;
}

function normalizeOptional(value: string | undefined): string | undefined {
	const normalized = value?.trim();
	return normalized === undefined || normalized.length === 0 ? undefined : normalized;
}

function decodeUriComponentIfPossible(value: string): string {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

function readString(value: Record<string, unknown>, key: string): string | null {
	const field = value[key];
	return typeof field === "string" && field.trim().length > 0 ? field : null;
}

function readNonNegativeInteger(value: Record<string, unknown>, key: string): number {
	const field = value[key];
	return typeof field === "number" && Number.isInteger(field) && field >= 0 ? field : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
