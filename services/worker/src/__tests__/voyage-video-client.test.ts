import { afterEach, expect, mock, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VoyageFrame } from "@my-second-brain/clients";
import { err, ok } from "@my-second-brain/shared";
import { VoyageVideoClient, sceneRanges } from "../voyage-video-client.ts";
const folders: string[] = [];
afterEach(async () => {
	for (const f of folders.splice(0)) await rm(f, { recursive: true, force: true });
});
async function source() {
	const f = await mkdtemp(join(tmpdir(), "voyage-scenes-"));
	folders.push(f);
	const p = join(f, "synthetic.mp4");
	await Bun.write(p, "synthetic");
	return p;
}
function embedder() {
	return {
		getModel: () => "voyage-multimodal-3.5",
		getDefaultDimensions: () => 1024,
		embedFrameSequences: mock(async (rows: readonly (readonly VoyageFrame[])[]) =>
			ok(
				rows.map(() => ({
					vector: Array.from({ length: 1024 }, () => 0.5),
					dimensions: 1024,
					model: "voyage-multimodal-3.5",
				})),
			),
		),
	};
}

test("samples ordered frames in bounded scenes and keeps exact timestamp ranges", async () => {
	const e = embedder();
	const sample = mock(async (_source: string, _time: number) => new Uint8Array([1, 2]));
	const c = new VoyageVideoClient(e, { duration: async () => 23, frame: sample }, 0);
	const result = await c.embedVideoFile(await source());
	expect(result.ok).toBe(true);
	if (result.ok)
		expect(result.value.segments.map(({ startSec, endSec }) => [startSec, endSec])).toEqual([
			[0, 10],
			[10, 20],
			[20, 23],
		]);
	expect(sample.mock.calls.map(([, time]) => time)).toEqual([
		2, 5, 8, 12, 15, 18, 20.6, 21.5, 22.4,
	]);
	expect(e.embedFrameSequences).toHaveBeenCalledTimes(2);
	expect(e.embedFrameSequences.mock.calls[0]?.[0][0]?.map((f) => f.timestampSec)).toEqual([
		2, 5, 8,
	]);
	expect(c.getVectorName()).toBe("video_scene_voyage_mm35");
	expect(c.getProviderName()).toBe("voyage");
});

test("invalid durations and failed frame extraction never produce partial success", async () => {
	const e = embedder();
	const c = new VoyageVideoClient(
		e,
		{
			duration: async () => 5,
			frame: async () => {
				throw Error("bad media");
			},
		},
		0,
	);
	expect((await c.embedVideoFile(await source())).ok).toBe(false);
	expect(e.embedFrameSequences).not.toHaveBeenCalled();
	expect(() => sceneRanges(Number.NaN)).toThrow();
	expect(() => sceneRanges(0)).toThrow();
	expect(() => sceneRanges(36001)).toThrow();
});

test("free quota exhaustion is surfaced and never falls back to TwelveLabs", async () => {
	const c = new VoyageVideoClient(
		{
			getModel: () => "voyage-multimodal-3.5",
			getDefaultDimensions: () => 1024,
			embedFrameSequences: async () => err({ code: "VOYAGE_RATE_LIMIT", message: "free quota" }),
		},
		{ duration: async () => 1, frame: async () => new Uint8Array([1]) },
		0,
	);
	const result = await c.embedVideoFile(await source());
	expect(result.ok).toBe(false);
	if (!result.ok) expect(result.error.message).toBe("free quota");
	expect((await c.getEmbeddingResult("legacy-task")).ok).toBe(false);
	expect((await c.embedVideoUrl("http://public.example/video.mp4")).ok).toBe(false);
});

test("durable scene checkpoints survive a late quota failure and client restart", async () => {
	const input = await source();
	const checkpoint = join(folders[folders.length - 1] ?? "", "checkpoints");
	const sampler = {
		duration: async () => 30,
		frame: async (_source: string, time: number) => new Uint8Array([time]),
	};
	const e = embedder();
	const original = e.embedFrameSequences;
	let calls = 0;
	const first = new VoyageVideoClient(
		{
			...e,
			embedFrameSequences: async (frames) => {
				if (++calls === 2) return err({ code: "VOYAGE_RATE_LIMIT", message: "quota" });
				return original(frames);
			},
		},
		sampler,
		0,
		checkpoint,
	);
	expect((await first.embedVideoFile(input)).ok).toBe(false);
	const resumed = embedder();
	const second = new VoyageVideoClient(resumed, sampler, 0, checkpoint);
	const result = await second.embedVideoFile(input);
	expect(result.ok).toBe(true);
	expect(resumed.embedFrameSequences).toHaveBeenCalledTimes(1);
	expect(resumed.embedFrameSequences.mock.calls[0]?.[0].length).toBe(1);
	const third = new VoyageVideoClient(embedder(), sampler, 0, checkpoint);
	expect((await third.embedVideoFile(input)).ok).toBe(true);
});
