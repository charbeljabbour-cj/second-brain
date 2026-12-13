/** Sample local video frames and embed each bounded scene directly with Voyage. */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EmbeddingResult } from "@my-second-brain/app/ports/embedding";
import type { VideoUnderstandingResult } from "@my-second-brain/app/ports/video-understanding";
import type { VoyageFrame, VoyageMultimodalClient } from "@my-second-brain/clients";
import { type Result, err, ok } from "@my-second-brain/shared";
import { z } from "zod";

export const VOYAGE_VIDEO_VECTOR = "video_scene_voyage_mm35";
const failure = (message: string) => err({ code: "VIDEO_UNDERSTANDING_ERROR", message });
const scaleFilter =
	"scale=w='min(640,iw)':h='min(640,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2";

export interface SceneFrameSampler {
	duration(source: string): Promise<number>;
	frame(source: string, timestampSec: number): Promise<Uint8Array>;
}

export const ffmpegSceneFrameSampler: SceneFrameSampler = {
	async duration(source) {
		const proc = Bun.spawn(
			[
				"ffprobe",
				"-v",
				"error",
				"-protocol_whitelist",
				"file,pipe",
				"-show_entries",
				"format=duration",
				"-of",
				"default=nw=1:nk=1",
				source,
			],
			{ stdout: "pipe", stderr: "ignore", signal: AbortSignal.timeout(30_000) },
		);
		const [text, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
		const duration = Number(text.trim());
		if (code !== 0 || !Number.isFinite(duration) || duration <= 0)
			throw new Error("Could not determine video duration");
		return duration;
	},
	async frame(source, timestampSec) {
		const proc = Bun.spawn(
			[
				"ffmpeg",
				"-nostdin",
				"-v",
				"error",
				"-protocol_whitelist",
				"file,pipe",
				"-ss",
				String(timestampSec),
				"-i",
				source,
				"-frames:v",
				"1",
				"-vf",
				scaleFilter,
				"-f",
				"image2pipe",
				"-vcodec",
				"mjpeg",
				"pipe:1",
			],
			{ stdout: "pipe", stderr: "ignore", signal: AbortSignal.timeout(30_000) },
		);
		const [bytes, code] = await Promise.all([new Response(proc.stdout).arrayBuffer(), proc.exited]);
		if (code !== 0 || bytes.byteLength === 0) throw new Error("Could not extract a scene frame");
		return new Uint8Array(bytes);
	},
};

const checkpointSchema = z.object({
	model: z.literal("voyage-multimodal-3.5"),
	dimensions: z.literal(1024),
	vector: z.array(z.number().finite()).length(1024),
});

export class VoyageVideoClient {
	private nextRequestAt = 0;
	constructor(
		private readonly embeddings: Pick<
			VoyageMultimodalClient,
			"embedFrameSequences" | "getModel" | "getDefaultDimensions"
		>,
		private readonly sampler: SceneFrameSampler = ffmpegSceneFrameSampler,
		private readonly intervalMs = 35_000,
		private readonly checkpointDir?: string,
	) {}
	getModel(): string {
		return this.embeddings.getModel();
	}
	getEmbeddingDimensions(): number {
		return this.embeddings.getDefaultDimensions();
	}
	getVectorName(): string {
		return VOYAGE_VIDEO_VECTOR;
	}
	getProviderName(): string {
		return "voyage";
	}
	async embedSceneFrames(
		sequences: readonly (readonly VoyageFrame[])[],
	): Promise<Result<readonly EmbeddingResult[], { code: string; message: string }>> {
		const output: EmbeddingResult[] = [];
		try {
			for (let start = 0; start < sequences.length; start += 2) {
				const result = await this.embedBatch(sequences.slice(start, start + 2));
				if (!result.ok) return result;
				output.push(...result.value);
			}
			return ok(output);
		} catch {
			return failure("Could not read or persist Voyage scene checkpoints");
		}
	}
	private async embedBatch(
		batch: readonly (readonly VoyageFrame[])[],
	): Promise<Result<readonly EmbeddingResult[], { code: string; message: string }>> {
		const keys = batch.map((frames) =>
			createHash("sha256")
				.update(
					JSON.stringify({
						representation: "timestamped_frames_v1",
						model: this.getModel(),
						dimensions: this.getEmbeddingDimensions(),
						inputType: "document",
						frames,
					}),
				)
				.digest("hex"),
		);
		const cached = await Promise.all(keys.map((key) => this.readCheckpoint(key)));
		const missing = batch.filter((_, index) => cached[index] === undefined);
		if (missing.length > 0) {
			await Bun.sleep(Math.max(0, this.nextRequestAt - Date.now()));
			this.nextRequestAt = Date.now() + this.intervalMs;
			const result = await this.embeddings.embedFrameSequences(missing);
			if (!result.ok) return result;
			if (result.value.length !== missing.length)
				return failure("Voyage returned incomplete scene embeddings");
			let next = 0;
			for (let i = 0; i < batch.length; i++) {
				if (cached[i] !== undefined) continue;
				const value = result.value[next++];
				const key = keys[i];
				if (value === undefined || key === undefined)
					return failure("Voyage returned incomplete scene embeddings");
				cached[i] = value;
				await this.writeCheckpoint(key, value);
			}
		}
		const values = cached.filter((value): value is EmbeddingResult => value !== undefined);
		return values.length === batch.length ? ok(values) : failure("Incomplete scene checkpoint");
	}

	private async readCheckpoint(key: string): Promise<EmbeddingResult | undefined> {
		if (this.checkpointDir === undefined) return undefined;
		const file = Bun.file(join(this.checkpointDir, `${key}.json`));
		if (!(await file.exists())) return undefined;
		const value = checkpointSchema.safeParse(await file.json().catch(() => null));
		return value.success ? value.data : undefined;
	}
	private async writeCheckpoint(key: string, value: EmbeddingResult): Promise<void> {
		if (this.checkpointDir === undefined) return;
		if (!checkpointSchema.safeParse(value).success) throw Error("Invalid scene embedding");
		await mkdir(this.checkpointDir, { recursive: true, mode: 0o700 });
		const path = join(this.checkpointDir, `${key}.json`);
		const temporary = `${path}.${crypto.randomUUID()}`;
		try {
			await Bun.write(temporary, JSON.stringify(value), { mode: 0o600 });
			await rename(temporary, path);
		} finally {
			await rm(temporary, { force: true });
		}
	}
	async getEmbeddingResult(
		_taskId: string,
	): Promise<Result<VideoUnderstandingResult, { code: string; message: string }>> {
		return failure("Voyage scenes are recovered from stored frames, not remote provider tasks");
	}
	async embedVideoUrl(source: string) {
		const directory = await mkdtemp(join(tmpdir(), "voyage-video-"));
		try {
			const url = new URL(source);
			const internal = ["localhost", "127.0.0.1", "msb-api", "msb-worker"].includes(url.hostname);
			if (url.protocol !== "https:" && !(url.protocol === "http:" && internal))
				return failure("Video sources require HTTPS or a local application origin");
			const response = await fetch(url, {
				redirect: "error",
				signal: AbortSignal.timeout(120_000),
				...(url.protocol === "https:"
					? {
							tls: { minVersion: 0x0304, ecdhCurve: "X25519MLKEM768", rejectUnauthorized: true },
							keepalive: false,
						}
					: {}),
			});
			if (!response.ok || response.body === null)
				return failure("Could not download the video source");
			const path = join(directory, "source.mp4");
			await downloadBounded(response.body, path);
			return await this.embedVideoFile(path);
		} catch {
			return failure("Video source download failed");
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	}
	async embedVideoFile(
		source: string,
	): Promise<Result<VideoUnderstandingResult, { code: string; message: string }>> {
		try {
			if (!(await stat(source)).isFile()) return failure("Video source must be a local file");
			const durationSec = await this.sampler.duration(source);
			const ranges = sceneRanges(durationSec);
			const segments: VideoUnderstandingResult["segments"][number][] = [];
			for (let start = 0; start < ranges.length; start += 2) {
				const batch = ranges.slice(start, start + 2);
				const sequences: VoyageFrame[][] = [];
				for (const range of batch) sequences.push(await sampleFrames(source, range, this.sampler));
				const result = await this.embedSceneFrames(sequences);
				if (!result.ok) return failure(result.error.message);
				for (let i = 0; i < batch.length; i++) {
					const range = batch[i];
					const embedding = result.value[i];
					if (range === undefined || embedding === undefined)
						return failure("Voyage returned incomplete scene embeddings");
					segments.push({ ...range, vector: embedding.vector, embeddingType: "visual" });
				}
			}
			return ok({
				taskId: `voyage-frames-${crypto.randomUUID()}`,
				model: this.getModel(),
				durationSec,
				segments,
			});
		} catch {
			return failure("Local video frame sampling failed");
		}
	}
}

export function sceneRanges(durationSec: number): readonly { startSec: number; endSec: number }[] {
	if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > 36_000)
		throw new Error("Unsupported video duration");
	return Array.from({ length: Math.ceil(durationSec / 10) }, (_, index) => ({
		startSec: index * 10,
		endSec: Math.min(durationSec, (index + 1) * 10),
	}));
}

async function sampleFrames(
	source: string,
	range: { startSec: number; endSec: number },
	sampler: SceneFrameSampler,
): Promise<VoyageFrame[]> {
	const frames: VoyageFrame[] = [];
	for (const fraction of [0.2, 0.5, 0.8]) {
		const offset = (range.endSec - range.startSec) * fraction;
		frames.push({
			base64: Buffer.from(await sampler.frame(source, range.startSec + offset)).toString("base64"),
			mimeType: "image/jpeg",
			timestampSec: offset,
		});
	}
	return frames;
}

async function downloadBounded(body: ReadableStream<Uint8Array>, path: string): Promise<void> {
	const reader = body.getReader();
	const writer = Bun.file(path).writer();
	let length = 0;
	try {
		while (true) {
			const item = await reader.read();
			if (item.done) break;
			length += item.value.byteLength;
			if (length > 1024 * 1024 * 1024) throw new Error("Video exceeds the local processing limit");
			writer.write(item.value);
		}
	} finally {
		await reader.cancel().catch(() => undefined);
		await writer.end();
	}
}
