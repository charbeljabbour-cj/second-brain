import { describe, expect, mock, test } from "bun:test";
import { authenticatedFetch } from "./trpc";

describe("authenticatedFetch", () => {
	test("refreshes the Clerk token and retries once after an unauthorized response", async () => {
		const getToken = mock(async (options?: { readonly skipCache?: boolean }) =>
			options?.skipCache ? "fresh-token" : "stale-token",
		);
		const authorizations: string[] = [];
		const fetchImpl = mock(async (_url: URL | RequestInfo, options?: RequestInit) => {
			authorizations.push(new Headers(options?.headers).get("Authorization") ?? "");
			return new Response(null, { status: authorizations.length === 1 ? 401 : 200 });
		});

		const response = await authenticatedFetch({
			url: "https://example.test/trpc/aiModels.tasks",
			getToken,
			fetchImpl,
		});

		expect(response.status).toBe(200);
		expect(authorizations).toEqual(["Bearer stale-token", "Bearer fresh-token"]);
		expect(getToken).toHaveBeenCalledTimes(2);
		expect(getToken).toHaveBeenLastCalledWith({ skipCache: true });
	});

	test("recovers when Clerk has not made the initial token available yet", async () => {
		const getToken = mock(async (options?: { readonly skipCache?: boolean }) =>
			options?.skipCache ? "fresh-token" : null,
		);
		const authorizations: Array<string | null> = [];
		const fetchImpl = mock(async (_url: URL | RequestInfo, options?: RequestInit) => {
			authorizations.push(new Headers(options?.headers).get("Authorization"));
			return new Response(null, { status: authorizations.length === 1 ? 401 : 200 });
		});

		const response = await authenticatedFetch({
			url: "https://example.test/trpc/aiModels.models",
			getToken,
			fetchImpl,
		});

		expect(response.status).toBe(200);
		expect(authorizations).toEqual([null, "Bearer fresh-token"]);
		expect(getToken).toHaveBeenLastCalledWith({ skipCache: true });
	});

	test("does not refresh a token after a successful response", async () => {
		const getToken = mock(async () => "current-token");
		const fetchImpl = mock(async () => new Response(null, { status: 200 }));

		const response = await authenticatedFetch({
			url: "https://example.test/trpc/aiModels.tasks",
			getToken,
			fetchImpl,
		});

		expect(response.status).toBe(200);
		expect(getToken).toHaveBeenCalledTimes(1);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});

	test("preserves HMAC authentication when no Clerk token is configured", async () => {
		const getToken = mock(async () => null);
		const fetchImpl = mock(async (_url: URL | RequestInfo, options?: RequestInit) => {
			expect(new Headers(options?.headers).get("Authorization")).toStartWith("HMAC ");
			return new Response(null, { status: 200 });
		});

		const response = await authenticatedFetch({
			url: "/trpc/aiModels.tasks",
			getToken,
			hmacSecret: "test-secret",
			fetchImpl,
		});

		expect(response.status).toBe(200);
		expect(getToken).toHaveBeenCalledTimes(1);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});
});
