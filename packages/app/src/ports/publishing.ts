import type {
	PublishSnapshotPlatformPreview,
	PublishSnapshotPlatformValidation,
	PublishingAdapterErrorKind,
	PublishingPlatformCapabilities,
	PublishingPlatformConnectionStatus,
} from "@my-second-brain/domain";
import type { Result } from "@my-second-brain/shared";
import type { ContentDraftPlatform, PublishSnapshot } from "./repositories.ts";

export type PublishingCredentialSource = "deployment_secret";

export interface PublishingPlatformAccountProbe {
	readonly platform: ContentDraftPlatform;
	readonly accountKey: string;
	readonly displayName: string;
	readonly externalAccountId: string | null;
	readonly connectionStatus: PublishingPlatformConnectionStatus;
	readonly canPost: boolean;
	readonly credentialSource: PublishingCredentialSource;
	readonly missingCredentialKeys: readonly string[];
	readonly capabilities: PublishingPlatformCapabilities;
	readonly lastCheckedAt: Date;
	readonly lastErrorKind: PublishingAdapterErrorKind | null;
	readonly lastErrorMessage: string | null;
	readonly metadata: Record<string, unknown>;
}

export interface PublishingPlatformAdapterError {
	readonly kind: PublishingAdapterErrorKind;
	readonly message: string;
	readonly retryable: boolean;
	readonly statusCode?: number;
	readonly metadata?: Record<string, unknown>;
}

export interface PublishingPlatformPostResult {
	readonly externalPostId: string;
	readonly platformUrl: string | null;
	readonly postedAt: Date;
	readonly responseMetadata: Record<string, unknown>;
}

export interface PublishingPlatformMetricsResult {
	readonly impressions: number | null;
	readonly engagements: number | null;
	readonly saves: number | null;
	readonly comments: number | null;
	readonly replies: number | null;
	readonly clicks: number | null;
	readonly platformUrl: string | null;
	readonly measuredAt: Date;
	readonly rawMetrics: Record<string, unknown>;
}

export interface IPublishingPlatformAdapter {
	readonly platform: ContentDraftPlatform;
	getCapabilities(): PublishingPlatformCapabilities;
	getConnectionStatus(): Promise<
		Result<PublishingPlatformAccountProbe, PublishingPlatformAdapterError>
	>;
	validateSnapshot(
		snapshot: PublishSnapshot,
		account: PublishingPlatformAccountProbe | null,
	): Promise<Result<PublishSnapshotPlatformValidation, PublishingPlatformAdapterError>>;
	previewSnapshot(
		snapshot: PublishSnapshot,
		account: PublishingPlatformAccountProbe | null,
	): Promise<Result<PublishSnapshotPlatformPreview, PublishingPlatformAdapterError>>;
	publishSnapshot(
		snapshot: PublishSnapshot,
		account: PublishingPlatformAccountProbe,
		idempotencyKey: string,
	): Promise<Result<PublishingPlatformPostResult, PublishingPlatformAdapterError>>;
	fetchPostMetrics(
		snapshot: PublishSnapshot,
		account: PublishingPlatformAccountProbe,
		post: {
			readonly externalPostId: string;
			readonly platformUrl: string | null;
		},
	): Promise<Result<PublishingPlatformMetricsResult, PublishingPlatformAdapterError>>;
}

export type PublishingPlatformAdapterRegistry = Partial<
	Record<ContentDraftPlatform, IPublishingPlatformAdapter>
>;
