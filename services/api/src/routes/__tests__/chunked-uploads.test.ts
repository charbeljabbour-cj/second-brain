import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";

import { type UploadEnv, createChunkedUploadRoutes } from "../chunked-uploads.ts";
import { createAssetPublicRoutes } from "../uploads.ts";

let root: string;
let app: Hono<UploadEnv>;
let now: number;
const chunkBytes = 8 * 1024 * 1024;
beforeEach(async () => {
	root = await mkdtemp(path.join(tmpdir(), "msb-chunks-"));
	now = Date.now();
	app = new Hono<UploadEnv>();
	app.use("*", async (c, next) => {
		const owner = c.req.header("x-test-user");
		if (owner) c.set("auth", { authenticated: true, source: "bearer", userId: owner });
		await next();
	});
	app.route(
		"/api/uploads",
		createChunkedUploadRoutes({
			uploadDir: path.join(root, "public"),
			publicBaseUrl: "https://mybrain.example",
			now: () => now,
		}),
	);
	app.route(
		"/uploads/source-assets",
		createAssetPublicRoutes({ assetDir: root, publicPathPrefix: "/uploads/source-assets/" }),
	);
});
afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});
async function start(size = 3, owner = "alice") {
	const r = await app.request("/api/uploads/sessions", {
		method: "POST",
		headers: { "content-type": "application/json", "x-test-user": owner },
		body: JSON.stringify({ fileName: "book.pdf", mimeType: "application/pdf", size }),
	});
	expect(r.status).toBe(201);
	const body = await r.json();
	return String(body.uploadId);
}
async function send(id: string, index: number, data: Uint8Array, owner = "alice") {
	const form = new FormData();
	form.set("chunk", new File([new Uint8Array(data).buffer], "chunk"));
	return app.request(`/api/uploads/sessions/${id}/chunks/${index}`, {
		method: "POST",
		headers: { "x-test-user": owner },
		body: form,
	});
}
function finish(id: string, owner = "alice") {
	return app.request(`/api/uploads/sessions/${id}/complete`, {
		method: "POST",
		headers: { "x-test-user": owner },
	});
}
describe("chunked browser uploads", () => {
	test("never exposes temporary chunks or manifests through the shared asset route", async () => {
		const id = await start();
		await send(id, 0, new Uint8Array([1, 2, 3]));
		for (const file of ["manifest.json", "chunk-0"]) {
			const response = await app.request(
				`/uploads/source-assets/.browser-upload-sessions/${id}/${file}`,
			);
			expect(response.status).toBe(400);
		}
	});
	test("requires authenticated ownership for every endpoint", async () => {
		expect((await app.request("/api/uploads/sessions", { method: "POST" })).status).toBe(401);
		const id = await start();
		expect((await send(id, 0, new Uint8Array([1, 2, 3]), "bob")).status).toBe(404);
		expect((await finish(id, "bob")).status).toBe(404);
		expect(
			(
				await app.request(`/api/uploads/sessions/${id}`, {
					method: "DELETE",
					headers: { "x-test-user": "bob" },
				})
			).status,
		).toBe(404);
	});
	test("assembles exact bytes, tolerates retries, and returns the original URL on repeated completion", async () => {
		const id = await start(chunkBytes + 3);
		expect((await finish(id)).status).toBe(409);
		const first = new Uint8Array(chunkBytes).fill(17);
		expect((await send(id, 0, first)).status).toBe(200);
		expect((await send(id, 0, first)).status).toBe(200);
		expect((await send(id, 0, new Uint8Array(chunkBytes).fill(18))).status).toBe(409);
		expect((await send(id, 1, new Uint8Array([19, 20, 21]))).status).toBe(200);
		const r = await finish(id);
		expect(r.status).toBe(200);
		const result = await r.json();
		expect(result.size).toBe(chunkBytes + 3);
		expect(result.fileName).toBe("book.pdf");
		expect(result.fileUrl).toStartWith("https://mybrain.example/uploads/");
		const stored = Bun.file(path.join(root, "public", result.storedName));
		expect(stored.size).toBe(chunkBytes + 3);
		expect(new Uint8Array(await stored.slice(-3).arrayBuffer())).toEqual(
			new Uint8Array([19, 20, 21]),
		);
		expect(await (await finish(id)).json()).toEqual(result);
	});
	test("rejects invalid totals, chunk sizes, indexes and traversal", async () => {
		for (const size of [0, -1, 250 * 1024 * 1024 + 1, 1.5]) {
			const r = await app.request("/api/uploads/sessions", {
				method: "POST",
				headers: { "content-type": "application/json", "x-test-user": "alice" },
				body: JSON.stringify({ fileName: "x.pdf", size }),
			});
			expect(r.status).toBe(400);
		}
		const id = await start();
		expect((await send(id, 0, new Uint8Array([1]))).status).toBe(400);
		expect((await send(id, 1, new Uint8Array([1, 2, 3]))).status).toBe(400);
		expect((await send("not-a-uuid", 0, new Uint8Array([1]))).status).toBe(404);
		expect((await send(id, 0, new Uint8Array(chunkBytes + 1))).status).toBe(413);
	});
	test("expires incomplete uploads, cleans private chunks, and never publishes incomplete bytes", async () => {
		const id = await start();
		expect(await readdir(path.join(root, "public"))).toEqual([]);
		now += 61 * 60 * 1000;
		expect((await finish(id)).status).toBe(404);
		expect(await readdir(path.join(root, "public"))).toEqual([]);
	});
	test("cancels an upload without publishing a file", async () => {
		const id = await start();
		await send(id, 0, new Uint8Array([1, 2, 3]));
		const r = await app.request(`/api/uploads/sessions/${id}`, {
			method: "DELETE",
			headers: { "x-test-user": "alice" },
		});
		expect(r.status).toBe(204);
		expect((await finish(id)).status).toBe(404);
		expect(await readdir(path.join(root, "public"))).toEqual([]);
	});
});

test("limits active sessions per owner and frees quota on cancellation", async () => {
	const ids = [await start(), await start(), await start()];
	const response = await app.request("/api/uploads/sessions", {
		method: "POST",
		headers: { "content-type": "application/json", "x-test-user": "alice" },
		body: JSON.stringify({ fileName: "x.txt", size: 3 }),
	});
	expect(response.status).toBe(429);
	await app.request(`/api/uploads/sessions/${ids[0]}`, {
		method: "DELETE",
		headers: { "x-test-user": "alice" },
	});
	expect(await start()).toBeString();
});

test("retains completed upload receipts across API restarts", async () => {
	const id = await start();
	await send(id, 0, new Uint8Array([1, 2, 3]));
	const before = await (await finish(id)).json();
	const restarted = new Hono<UploadEnv>();
	restarted.use("*", async (c, next) => {
		c.set("auth", { authenticated: true, source: "bearer", userId: "alice" });
		await next();
	});
	restarted.route(
		"/api/uploads",
		createChunkedUploadRoutes({
			uploadDir: path.join(root, "public"),
			publicBaseUrl: "https://mybrain.example",
			now: () => now,
		}),
	);
	const after = await restarted.request(`/api/uploads/sessions/${id}/complete`, { method: "POST" });
	expect(after.status).toBe(200);
	expect(await after.json()).toEqual(before);
});
