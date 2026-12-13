import type { GetAuthToken } from "@/lib/auth-context";
import { signRequest } from "@/lib/trpc";

export function getApiBaseUrl() {
	return import.meta.env.VITE_API_URL ?? "";
}

export function resolveApiResourceUrl(pathOrUrl: string | null | undefined): string | null {
	if (pathOrUrl === null || pathOrUrl === undefined || pathOrUrl.length === 0) return null;
	if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;

	const baseUrl = getApiBaseUrl();
	const normalizedPath = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
	return `${baseUrl}${normalizedPath}`;
}

export async function buildAuthHeaders(
	getToken: GetAuthToken,
	method: string,
	path: string,
	body = "",
): Promise<Record<string, string>> {
	const token = await getToken();
	if (token) {
		return {
			Authorization: `Bearer ${token}`,
		};
	}

	const hmacSecret = import.meta.env.VITE_HMAC_SECRET as string | undefined;
	if (!hmacSecret) {
		return {};
	}

	const header = await signRequest(hmacSecret, method, path, body);
	return {
		Authorization: header,
	};
}
