/** Direct Voyage multimodal embeddings with required hybrid PQ transport. */
import type { EmbeddingResult, IQueryEmbeddingClient } from "@my-second-brain/app/ports/embedding";
import { type Result, err, ok } from "@my-second-brain/shared";
import { z } from "zod";
import {
	type VoyageError,
	voyageAuthError,
	voyageEmbeddingError,
	voyageRateLimitError,
} from "./errors.ts";

export const VOYAGE_MULTIMODAL_MODEL = "voyage-multimodal-3.5";
export const VOYAGE_MULTIMODAL_DIMENSIONS = 1024;
const responseSchema = z.object({
	data: z.array(
		z.object({
			index: z.number().int().nonnegative(),
			embedding: z.array(z.number().finite()).length(VOYAGE_MULTIMODAL_DIMENSIONS),
		}),
	),
});
const requiredTls = { minVersion: 0x0304, ecdhCurve: "X25519MLKEM768", rejectUnauthorized: true };

export interface VoyageFrame {
	readonly base64: string;
	readonly mimeType: "image/jpeg" | "image/png";
	readonly timestampSec: number;
}

type Content =
	| { readonly type: "text"; readonly text: string }
	| { readonly type: "image_base64"; readonly ["image_base64"]: string };

export class VoyageMultimodalClient implements IQueryEmbeddingClient {
	private readonly baseUrl: string;
	constructor(
		private readonly config: {
			readonly apiKey: string;
			readonly baseUrl?: string;
			readonly maxRetries?: number;
			readonly retryDelayMs?: number;
		},
	) {
		if (typeof Bun === "undefined" || !Bun.semver.satisfies(Bun.version, ">=1.4.5"))
			throw new Error("Voyage PQ enforcement requires Bun 1.4.5 or newer");
		const url = new URL(config.baseUrl ?? "https://api.voyageai.com/v1");
		if (url.protocol !== "https:") throw new Error("Voyage requires an HTTPS endpoint");
		if (
			!Number.isInteger(config.maxRetries ?? 3) ||
			(config.maxRetries ?? 3) < 1 ||
			(config.maxRetries ?? 3) > 5
		)
			throw new Error("Voyage maxRetries must be an integer between 1 and 5");
		if (!Number.isFinite(config.retryDelayMs ?? 22_000) || (config.retryDelayMs ?? 22_000) < 0)
			throw new Error("Voyage retryDelayMs must be nonnegative");
		this.baseUrl = url.href.replace(/\/$/, "");
	}

	getModel(): string {
		return VOYAGE_MULTIMODAL_MODEL;
	}
	getDefaultDimensions(): number {
		return VOYAGE_MULTIMODAL_DIMENSIONS;
	}

	async embedQuery(text: string): Promise<Result<EmbeddingResult, VoyageError>> {
		if (text.trim().length === 0)
			return err(voyageEmbeddingError("Voyage query must not be empty"));
		const result = await this.embed([[{ type: "text", text }]], "query");
		if (!result.ok) return result;
		const first = result.value[0];
		return first === undefined
			? err(voyageEmbeddingError("Voyage returned no query vector"))
			: ok(first);
	}

	/** One joint embedding per ordered sequence, preserving relative frame timestamps. */
	embedFrameSequences(
		sequences: readonly (readonly VoyageFrame[])[],
	): Promise<Result<readonly EmbeddingResult[], VoyageError>> {
		if (sequences.length === 0) return Promise.resolve(ok([]));
		if (
			sequences.some(
				(s) =>
					s.length === 0 ||
					s.some(
						(f) => !Number.isFinite(f.timestampSec) || f.timestampSec < 0 || f.base64.length === 0,
					),
			)
		) {
			return Promise.resolve(
				err(voyageEmbeddingError("Each scene needs valid timestamped frames")),
			);
		}
		return this.embed(
			sequences.map((frames) =>
				frames.flatMap((frame): Content[] => [
					{ type: "text", text: `Video frame at ${frame.timestampSec.toFixed(3)} seconds:` },
					{
						type: "image_base64",
						["image_base64"]: `data:${frame.mimeType};base64,${frame.base64}`,
					},
				]),
			),
			"document",
		);
	}

	private async embed(
		inputs: readonly (readonly Content[])[],
		inputType: "query" | "document",
	): Promise<Result<readonly EmbeddingResult[], VoyageError>> {
		const attempts = this.config.maxRetries ?? 3;
		let failure: VoyageError = voyageEmbeddingError("Voyage request failed");
		for (let attempt = 0; attempt < attempts; attempt++) {
			const result = await this.request(inputs, inputType);
			if (result.status === "done") return result.result;
			failure = result.error;
			const delayMs = Math.max(
				(this.config.retryDelayMs ?? 22_000) * 2 ** attempt,
				failure.code === "VOYAGE_RATE_LIMIT" ? (failure.retryAfterMs ?? 0) : 0,
			);
			if (delayMs > 120_000) return err(failure);
			if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, delayMs));
		}
		return err(failure);
	}

	private async request(
		inputs: readonly (readonly Content[])[],
		inputType: "query" | "document",
	): Promise<
		| { readonly status: "retry"; readonly error: VoyageError }
		| { readonly status: "done"; readonly result: Result<readonly EmbeddingResult[], VoyageError> }
	> {
		try {
			const response = await fetch(`${this.baseUrl}/multimodalembeddings`, {
				method: "POST",
				headers: {
					["Authorization"]: `Bearer ${this.config.apiKey}`,
					["Content-Type"]: "application/json",
				},
				body: JSON.stringify({
					model: VOYAGE_MULTIMODAL_MODEL,
					["input_type"]: inputType,
					["output_dimension"]: VOYAGE_MULTIMODAL_DIMENSIONS,
					truncation: false,
					inputs: inputs.map((content) => ({ content })),
				}),
				tls: requiredTls,
				keepalive: false,
				redirect: "error",
				signal: AbortSignal.timeout(30_000),
			});
			if (!response.ok) await response.body?.cancel();
			if (response.status === 401 || response.status === 403)
				return { status: "done", result: err(voyageAuthError()) };
			if (response.status === 429 || response.status >= 500)
				return {
					status: "retry",
					error:
						response.status === 429
							? voyageRateLimitError(retryAfterMs(response.headers.get("Retry-After")))
							: voyageEmbeddingError(`Voyage API unavailable (${response.status})`),
				};
			if (!response.ok)
				return {
					status: "done",
					result: err(
						voyageEmbeddingError(`Voyage rejected the embedding request (${response.status})`),
					),
				};
			return {
				status: "done",
				result: this.parseResponse(await response.json().catch(() => null), inputs.length),
			};
		} catch {
			return {
				status: "retry",
				error: voyageEmbeddingError(
					"Voyage transport failed; required hybrid PQ and certificate checks were not relaxed",
				),
			};
		}
	}

	private parseResponse(
		body: unknown,
		expectedCount: number,
	): Result<readonly EmbeddingResult[], VoyageError> {
		const parsed = responseSchema.safeParse(body);
		if (!parsed.success)
			return err(voyageEmbeddingError("Voyage returned invalid embedding dimensions or values"));
		const rows = [...parsed.data.data].sort((a, b) => a.index - b.index);
		if (rows.length !== expectedCount || rows.some((r, i) => r.index !== i))
			return err(voyageEmbeddingError("Voyage returned missing or duplicate embedding indexes"));
		return ok(
			rows.map((row) => ({
				vector: row.embedding,
				model: VOYAGE_MULTIMODAL_MODEL,
				dimensions: VOYAGE_MULTIMODAL_DIMENSIONS,
			})),
		);
	}
}

function retryAfterMs(value: string | null): number | undefined {
	if (value === null) return undefined;
	const seconds = Number(value);
	const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
	return Number.isFinite(delay) && delay >= 0 ? delay : undefined;
}
