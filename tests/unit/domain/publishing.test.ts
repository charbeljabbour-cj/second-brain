import { describe, expect, test } from "bun:test";
import {
	ContentDraftPlatform,
	LINKEDIN_PUBLISHING_CAPABILITIES,
	PublishSnapshotStatus,
	PublishingAdapterErrorKind,
	PublishingJobStatus,
	PublishingPlatformConnectionStatus,
	X_STANDARD_PUBLISHING_CAPABILITIES,
	buildPublishSnapshotPlatformPreview,
	buildPublishingJobIdempotencyKey,
	canCancelPublishingJob,
	canReschedulePublishingJob,
	evaluatePublishingJobRetry,
	evaluatePublishingPlatformAccount,
	evaluatePublishingSchedulePolicy,
	parsePublishingMediaRef,
	validatePublishSnapshotForPlatform,
	validatePublishingCredentialIsolation,
} from "@my-second-brain/domain";

describe("Publishing platform domain", () => {
	test("evaluates account connection status without exposing credentials", () => {
		expect(
			evaluatePublishingPlatformAccount({
				platform: ContentDraftPlatform.LinkedIn,
				connectionStatus: PublishingPlatformConnectionStatus.connected,
				canPost: true,
			}).connected,
		).toBe(true);
		const missing = evaluatePublishingPlatformAccount({
			platform: ContentDraftPlatform.LinkedIn,
			connectionStatus: PublishingPlatformConnectionStatus.missingCredentials,
			canPost: false,
			missingCredentialKeys: ["LINKEDIN_ACCESS_TOKEN", "LINKEDIN_OWNER_URN"],
		});
		expect(missing.connected).toBe(false);
		expect(missing.reason).toContain("LINKEDIN_ACCESS_TOKEN");
	});

	test("validates approved snapshots against LinkedIn capabilities", () => {
		const result = validatePublishSnapshotForPlatform({
			snapshotStatus: PublishSnapshotStatus.Approved,
			snapshotPlatform: ContentDraftPlatform.LinkedIn,
			finalText: "A source-backed LinkedIn post.",
			mediaRefs: ["image:hero"],
			account: {
				platform: ContentDraftPlatform.LinkedIn,
				connectionStatus: PublishingPlatformConnectionStatus.connected,
				canPost: true,
			},
			capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
		});

		expect(result.valid).toBe(true);
		expect(result.remainingCharacters).toBeGreaterThan(0);
		expect(result.media[0]).toEqual({ rawRef: "image:hero", mediaType: "image" });
	});

	test("returns actionable validation failures for platform and media constraints", () => {
		const tooLong = "x".repeat(LINKEDIN_PUBLISHING_CAPABILITIES.maxTextLength + 1);
		const result = validatePublishSnapshotForPlatform({
			snapshotStatus: PublishSnapshotStatus.Approved,
			snapshotPlatform: ContentDraftPlatform.LinkedIn,
			requestedPlatform: ContentDraftPlatform.X,
			finalText: tooLong,
			mediaRefs: ["asset-without-type"],
			account: {
				platform: ContentDraftPlatform.LinkedIn,
				connectionStatus: PublishingPlatformConnectionStatus.missingCredentials,
				canPost: false,
				missingCredentialKeys: ["LINKEDIN_ACCESS_TOKEN"],
			},
			capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
		});

		expect(result.valid).toBe(false);
		expect(result.issues.map((issue) => issue.code)).toEqual(
			expect.arrayContaining([
				"platform_mismatch",
				"platform_not_connected",
				"text_too_long",
				"unsupported_media_type",
			]),
		);
		expect(result.issues.every((issue) => issue.action.length > 0)).toBe(true);
	});

	test("previews platform-specific payloads without credential material", () => {
		const preview = buildPublishSnapshotPlatformPreview({
			snapshotId: "snapshot-1",
			finalTitle: "Preview title",
			finalText: "Line 1\r\nLine 2",
			mediaRefs: ["urn:li:image:123"],
			capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
		});

		expect(preview.text).toBe("Line 1\nLine 2");
		expect(preview.payload["platform"]).toBe("linkedin");
		expect(JSON.stringify(preview.payload)).not.toMatch(/token|secret|password/i);
		expect(parsePublishingMediaRef("video:clip").mediaType).toBe("video");
	});

	test("models X as a conservative standard-post adapter", () => {
		const result = validatePublishSnapshotForPlatform({
			snapshotStatus: PublishSnapshotStatus.Approved,
			snapshotPlatform: ContentDraftPlatform.X,
			finalText: "x".repeat(281),
			mediaRefs: ["document:file"],
			account: {
				platform: ContentDraftPlatform.X,
				connectionStatus: PublishingPlatformConnectionStatus.connected,
				canPost: true,
			},
			capabilities: X_STANDARD_PUBLISHING_CAPABILITIES,
		});

		expect(result.valid).toBe(false);
		expect(result.issues.map((issue) => issue.code)).toEqual(
			expect.arrayContaining(["text_too_long", "unsupported_media_type"]),
		);
	});

	test("rejects secret-like keys in persisted platform metadata", () => {
		expect(
			validatePublishingCredentialIsolation({
				metadata: { accessToken: "secret-value" },
			}).allowed,
		).toBe(false);
		expect(
			validatePublishingCredentialIsolation({
				metadata: { docsUrl: "https://learn.microsoft.com/linkedin" },
				missingCredentialKeys: ["LINKEDIN_ACCESS_TOKEN"],
			}).allowed,
		).toBe(true);
	});

	test("allows scheduling only for active approved external snapshots in the future", () => {
		const now = new Date("2026-06-23T00:00:00Z");
		expect(
			evaluatePublishingSchedulePolicy({
				snapshotStatus: PublishSnapshotStatus.Approved,
				targetPlatform: ContentDraftPlatform.LinkedIn,
				scheduledFor: new Date("2026-06-23T00:01:00Z"),
				now,
				capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
			}).allowed,
		).toBe(true);
		expect(
			evaluatePublishingSchedulePolicy({
				snapshotStatus: PublishSnapshotStatus.Cancelled,
				cancelledAt: now,
				targetPlatform: ContentDraftPlatform.LinkedIn,
				scheduledFor: new Date("2026-06-23T00:01:00Z"),
				now,
				capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
			}).reason,
		).toContain("approved");
		expect(
			evaluatePublishingSchedulePolicy({
				snapshotStatus: PublishSnapshotStatus.Approved,
				targetPlatform: ContentDraftPlatform.X,
				scheduledFor: new Date("2026-06-23T00:01:00Z"),
				now,
				capabilities: X_STANDARD_PUBLISHING_CAPABILITIES,
			}).reason,
		).toContain("scheduling is not enabled");
		expect(
			evaluatePublishingSchedulePolicy({
				snapshotStatus: PublishSnapshotStatus.Approved,
				targetPlatform: ContentDraftPlatform.LinkedIn,
				scheduledFor: now,
				now,
				capabilities: LINKEDIN_PUBLISHING_CAPABILITIES,
			}).reason,
		).toContain("future");
	});

	test("derives stable publishing job keys and retry transitions", () => {
		expect(
			buildPublishingJobIdempotencyKey({
				snapshotId: "snapshot-1",
				jobId: "job-1",
			}),
		).toBe("publish:snapshot-1:job-1");
		expect(canCancelPublishingJob({ status: PublishingJobStatus.Scheduled })).toBe(true);
		expect(canReschedulePublishingJob({ status: PublishingJobStatus.Retrying })).toBe(true);
		expect(canCancelPublishingJob({ status: PublishingJobStatus.Posted })).toBe(false);

		const retry = evaluatePublishingJobRetry({
			attemptCount: 1,
			maxAttempts: 3,
			errorKind: PublishingAdapterErrorKind.rateLimited,
			retryable: true,
			now: new Date("2026-06-23T00:00:00Z"),
		});
		expect(retry.shouldRetry).toBe(true);
		expect(retry.terminalStatus).toBe(PublishingJobStatus.Retrying);
		expect(retry.nextAttemptAt?.toISOString()).toBe("2026-06-23T00:05:00.000Z");

		const terminal = evaluatePublishingJobRetry({
			attemptCount: 3,
			maxAttempts: 3,
			errorKind: PublishingAdapterErrorKind.validationFailed,
			retryable: false,
			now: new Date("2026-06-23T00:00:00Z"),
		});
		expect(terminal.shouldRetry).toBe(false);
		expect(terminal.terminalStatus).toBe(PublishingJobStatus.Failed);
	});
});
