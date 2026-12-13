import { describe, expect, mock, test } from "bun:test";
import { inngest } from "../inngest.ts";
import { appRouter } from "../routers/app.ts";
import type { Dependencies, TRPCContext } from "../trpc/context.ts";
import { createCallerFactory } from "../trpc/trpc.ts";

function createCaller(deps: Partial<Dependencies> = {}) {
	const context: TRPCContext = {
		deps: deps as Dependencies,
		request: {
			requestId: "indexing-test",
			timestamp: new Date("2026-08-14T00:00:00Z"),
			ip: null,
			userAgent: null,
		},
		auth: { authenticated: true, source: "hmac" },
	};
	return createCallerFactory(appRouter)(context);
}

describe("index router", () => {
	test("queues a deduplicated batch through the worker indexing pipeline", async () => {
		const originalSend = inngest.send;
		const send = mock(async () => undefined);
		inngest.send = send;

		try {
			const caller = createCaller();
			const enqueueDocuments = Reflect.get(caller.index, "enqueueDocuments");
			expect(typeof enqueueDocuments).toBe("function");
			if (typeof enqueueDocuments !== "function") return;

			const result = await enqueueDocuments({
				documentIds: ["doc-1", "doc-1", "doc-2"],
				scope: "curated",
				force: true,
			});

			expect(result).toEqual({
				queued: 2,
				scope: "curated",
				force: true,
				correlationId: expect.any(String),
			});
			expect(send).toHaveBeenCalledWith([
				expect.objectContaining({
					name: "pkm/index.requested",
					data: expect.objectContaining({
						documentId: "doc-1",
						scope: "curated",
						force: true,
					}),
				}),
				expect.objectContaining({
					name: "pkm/index.requested",
					data: expect.objectContaining({
						documentId: "doc-2",
						scope: "curated",
						force: true,
					}),
				}),
			]);
		} finally {
			inngest.send = originalSend;
		}
	});

	test("reports worker indexing status and failure reasons by correlation", async () => {
		const createdAt = new Date("2026-08-14T17:20:00Z");
		const list = mock(async () => ({
			ok: true as const,
			value: {
				items: [
					{
						id: "job-1",
						documentId: "doc-1",
						scope: "curated" as const,
						status: "completed" as const,
						priority: 0,
						totalChunks: null,
						processedChunks: 0,
						cachedChunks: 0,
						errorMessage: null,
						errorStack: null,
						retryCount: 0,
						maxRetries: 3,
						correlationId: "1d6b7ee8-83f0-42d0-a8b3-f854d41ae753",
						createdAt,
						startedAt: createdAt,
						completedAt: createdAt,
					},
					{
						id: "job-2",
						documentId: "doc-2",
						scope: "curated" as const,
						status: "failed" as const,
						priority: 0,
						totalChunks: null,
						processedChunks: 0,
						cachedChunks: 0,
						errorMessage: "Voyage rate limit",
						errorStack: "private stack",
						retryCount: 3,
						maxRetries: 3,
						correlationId: "1d6b7ee8-83f0-42d0-a8b3-f854d41ae753",
						createdAt,
						startedAt: createdAt,
						completedAt: createdAt,
					},
				],
				total: 2,
				hasMore: false,
			},
		}));
		const caller = createCaller({ indexingJobRepo: { list } } as unknown as Partial<Dependencies>);
		const batchStatus = Reflect.get(caller.index, "batchStatus");
		expect(typeof batchStatus).toBe("function");
		if (typeof batchStatus !== "function") return;

		const result = await batchStatus({
			correlationId: "1d6b7ee8-83f0-42d0-a8b3-f854d41ae753",
		});

		expect(result.summary).toEqual({ completed: 1, failed: 1 });
		expect(result.jobs).toEqual([
			expect.objectContaining({ documentId: "doc-1", status: "completed", error: null }),
			expect.objectContaining({
				documentId: "doc-2",
				status: "failed",
				error: "Voyage rate limit",
			}),
		]);
		expect(result.jobs[1]).not.toHaveProperty("errorStack");
		expect(list).toHaveBeenCalledWith(
			{ correlationId: "1d6b7ee8-83f0-42d0-a8b3-f854d41ae753" },
			{ limit: 50, offset: 0 },
		);
	});

	test("reports the latest worker status for explicit documents", async () => {
		const createdAt = new Date("2026-08-14T17:20:00Z");
		const getLatestForDocument = mock(async (documentId: string) => ({
			ok: true as const,
			value: {
				id: `job-${documentId}`,
				documentId,
				scope: "curated" as const,
				status: "failed" as const,
				priority: 0,
				totalChunks: null,
				processedChunks: 0,
				cachedChunks: 0,
				errorMessage: "Embedding provider rejected the batch",
				errorStack: "private stack",
				retryCount: 3,
				maxRetries: 3,
				correlationId: null,
				createdAt,
				startedAt: createdAt,
				completedAt: createdAt,
			},
		}));
		const caller = createCaller({
			indexingJobRepo: { getLatestForDocument },
		} as unknown as Partial<Dependencies>);

		const result = await caller.index.batchStatus({
			documentIds: ["doc-1", "doc-1"],
			scope: "curated",
		});

		expect(result.total).toBe(1);
		expect(result.summary).toEqual({ failed: 1 });
		expect(result.jobs[0]).toEqual(
			expect.objectContaining({
				documentId: "doc-1",
				status: "failed",
				error: "Embedding provider rejected the batch",
			}),
		);
		expect(getLatestForDocument).toHaveBeenCalledTimes(1);
		expect(getLatestForDocument).toHaveBeenCalledWith("doc-1", "curated");
	});
});
