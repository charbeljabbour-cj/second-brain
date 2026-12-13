import { getApiBaseUrl } from "./api";
import type { GetAuthToken } from "./auth-context";
import { authenticatedFetch } from "./trpc";

export interface UploadedFile {
	readonly fileName: string;
	readonly mimeType: string;
	readonly size: number;
	readonly storedName: string;
	readonly fileUrl: string;
}
interface UploadOptions {
	readonly baseUrl?: string;
	readonly fetchImpl?: (input: URL | RequestInfo, init?: RequestInit) => Promise<Response>;
	readonly delay?: (ms: number) => Promise<void>;
}
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/** Every request stays below the proxy limit. Chunks and completion can safely retry after a lost response. */
export async function uploadFile(
	file: File,
	getToken: GetAuthToken,
	options: UploadOptions = {},
): Promise<UploadedFile> {
	if (file.size <= 0 || file.size > 250 * 1024 * 1024)
		throw new Error("Choose a file between 1 byte and 250 MB");
	const baseUrl = options.baseUrl ?? getApiBaseUrl();
	const secret = import.meta.env?.["VITE_HMAC_SECRET"];
	const hmacSecret = typeof secret === "string" ? secret : undefined;
	const delay = options.delay ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	async function request(path: string, init: RequestInit, retry: boolean): Promise<unknown> {
		const response = await fetchWithRetry(
			() =>
				authenticatedFetch({
					url: `${baseUrl}${path}`,
					options: init,
					getToken,
					...(hmacSecret ? { hmacSecret } : {}),
					...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
				}),
			delay,
			retry ? 2 : 0,
		);
		const payload: unknown = await response.json().catch(() => null);
		if (!response.ok) throw new Error(uploadError(payload, response.status));
		return payload;
	}

	const session = await request(
		"/api/uploads/sessions",
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ fileName: file.name, mimeType: file.type, size: file.size }),
		},
		false,
	);
	if (
		!isRecord(session) ||
		typeof session["uploadId"] !== "string" ||
		!/^[0-9a-f-]{36}$/.test(session["uploadId"]) ||
		typeof session["chunkSize"] !== "number" ||
		!Number.isSafeInteger(session["chunkSize"]) ||
		session["chunkSize"] < 1 ||
		session["chunkSize"] > 8 * 1024 * 1024
	)
		throw new Error("Invalid upload session response");
	const uploadId = session["uploadId"];
	const chunkSize = session["chunkSize"];
	const sessionPath = `/api/uploads/sessions/${uploadId}`;
	try {
		for (let offset = 0, index = 0; offset < file.size; offset += chunkSize, index++) {
			const body = new FormData();
			body.set("chunk", file.slice(offset, Math.min(offset + chunkSize, file.size)), "chunk");
			await request(`${sessionPath}/chunks/${index}`, { method: "POST", body }, true);
		}
		const result = await request(`${sessionPath}/complete`, { method: "POST" }, true);
		if (
			!isRecord(result) ||
			typeof result["fileName"] !== "string" ||
			typeof result["mimeType"] !== "string" ||
			result["size"] !== file.size ||
			typeof result["storedName"] !== "string" ||
			typeof result["fileUrl"] !== "string"
		)
			throw new Error("Invalid completed upload response");
		return {
			fileName: result["fileName"],
			mimeType: result["mimeType"],
			size: file.size,
			storedName: result["storedName"],
			fileUrl: result["fileUrl"],
		};
	} catch (error) {
		// Best-effort cancellation; server expiry also reclaims abandoned private chunks.
		await authenticatedFetch({
			url: `${baseUrl}${sessionPath}`,
			options: { method: "DELETE" },
			getToken,
			...(hmacSecret ? { hmacSecret } : {}),
			...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
		}).catch(() => undefined);
		throw error;
	}
}

function uploadError(payload: unknown, status: number) {
	return isRecord(payload) && typeof payload["message"] === "string"
		? payload["message"]
		: `Upload failed with HTTP ${status}`;
}
async function fetchWithRetry(
	run: () => Promise<Response>,
	delay: (ms: number) => Promise<void>,
	remaining: number,
	attempt = 0,
): Promise<Response> {
	let response: Response;
	try {
		response = await run();
	} catch (error) {
		if (remaining === 0) throw error;
		await delay(500 * 2 ** attempt);
		return fetchWithRetry(run, delay, remaining - 1, attempt + 1);
	}
	const retryable = response.status === 409 || response.status === 429 || response.status >= 500;
	if (!(remaining && retryable)) return response;
	await response.body?.cancel();
	await delay(500 * 2 ** attempt);
	return fetchWithRetry(run, delay, remaining - 1, attempt + 1);
}
