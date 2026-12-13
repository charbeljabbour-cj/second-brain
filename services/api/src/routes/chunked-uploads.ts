import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AuthInfo } from "../trpc/context.ts";
import { buildPublicFileUrl, guessMimeTypeFromExtension, sanitizeFileName } from "./uploads.ts";

export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_FILE_BYTES = 250 * 1024 * 1024;
const SESSION_TTL_MS = 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const inputSchema = z.object({
	fileName: z.string().min(1).max(255),
	mimeType: z.string().max(255).optional(),
	size: z.number().int().positive().max(MAX_FILE_BYTES),
});
const manifestSchema = inputSchema.extend({
	owner: z.string(),
	expiresAt: z.number(),
	storedName: z.string(),
	chunks: z.record(z.string(), z.string()),
	completed: z.boolean(),
});
type Manifest = z.infer<typeof manifestSchema>;
export interface UploadEnv {
	// biome-ignore lint/style/useNamingConvention: Hono requires this environment key.
	Variables: { auth: AuthInfo };
}
interface ChunkUploadConfig {
	readonly uploadDir: string;
	readonly publicBaseUrl?: string;
	readonly now?: () => number;
}

/** Private temporary files are siblings of the public upload directory. One API instance serializes each session. */
export function createChunkedUploadRoutes(config: ChunkUploadConfig) {
	const app = new Hono<UploadEnv>();
	const now = config.now ?? Date.now;
	const privateDir = path.join(path.dirname(config.uploadDir), ".browser-upload-sessions");
	const busy = new Set<string>();
	let lastSweep = 0;

	async function save(dir: string, manifest: Manifest) {
		const temporary = path.join(dir, `manifest-${randomUUID()}.tmp`);
		await Bun.write(temporary, JSON.stringify(manifest));
		await rename(temporary, path.join(dir, "manifest.json"));
	}
	async function manifests() {
		await mkdir(privateDir, { recursive: true, mode: 0o700 });
		const entries: { id: string; manifest: Manifest }[] = [];
		for (const id of await readdir(privateDir)) {
			if (!UUID.test(id)) continue;
			const file = Bun.file(path.join(privateDir, id, "manifest.json"));
			if (!(await file.exists())) continue;
			entries.push({ id, manifest: manifestSchema.parse(await file.json()) });
		}
		return entries;
	}
	async function sweep() {
		if (lastSweep && now() - lastSweep < 60_000) return;
		lastSweep = now();
		for (const entry of await manifests()) {
			if (entry.manifest.expiresAt > now() || busy.has(entry.id)) continue;
			busy.add(entry.id);
			try {
				await rm(path.join(privateDir, entry.id), { recursive: true, force: true });
			} finally {
				busy.delete(entry.id);
			}
		}
	}
	async function enforceQuota(actor: string) {
		const active = (await manifests()).filter(
			({ manifest }) => !manifest.completed && manifest.expiresAt > now(),
		);
		if (active.length < 16 && active.filter(({ manifest }) => manifest.owner === actor).length < 3)
			return;
		throw new HTTPException(429, {
			message: "Too many active uploads; finish or cancel an existing upload",
		});
	}
	async function withCreation<T>(run: () => Promise<T>) {
		if (busy.has("create"))
			throw new HTTPException(429, { message: "Another upload is starting; retry shortly" });
		busy.add("create");
		try {
			return await run();
		} finally {
			busy.delete("create");
		}
	}

	function owner(auth: AuthInfo | undefined) {
		if (!auth?.authenticated) throw new HTTPException(401, { message: "Authentication required" });
		if (auth.source === "bearer" && auth.userId) return `user:${auth.userId}`;
		if (auth.source === "hmac") return "machine";
		throw new HTTPException(401, { message: "Authenticated upload owner required" });
	}
	async function withSession<T>(
		id: string,
		actor: string,
		run: (dir: string, manifest: Manifest) => Promise<T>,
	) {
		if (!UUID.test(id)) throw new HTTPException(404, { message: "Upload session not found" });
		if (busy.has(id))
			throw new HTTPException(409, { message: "Upload session is busy; retry the request" });
		busy.add(id);
		try {
			const dir = path.join(privateDir, id);
			const file = Bun.file(path.join(dir, "manifest.json"));
			if (!(await file.exists()))
				throw new HTTPException(404, { message: "Upload session not found" });
			const manifest = manifestSchema.parse(await file.json());
			if (manifest.owner !== actor)
				throw new HTTPException(404, { message: "Upload session not found" });
			if (manifest.expiresAt <= now()) {
				await rm(dir, { recursive: true, force: true });
				throw new HTTPException(404, { message: "Upload session expired; start the upload again" });
			}
			return await run(dir, manifest);
		} finally {
			busy.delete(id);
		}
	}
	function result(manifest: Manifest, requestUrl: string) {
		return {
			fileName: manifest.fileName,
			storedName: manifest.storedName,
			mimeType: manifest.mimeType || guessMimeTypeFromExtension(path.extname(manifest.fileName)),
			size: manifest.size,
			fileUrl: buildPublicFileUrl(requestUrl, manifest.storedName, config.publicBaseUrl),
		};
	}
	app.use("*", async (c, next) => {
		owner(c.get("auth"));
		await next();
	});
	app.onError((error, c) => {
		if (error instanceof HTTPException) return c.json({ message: error.message }, error.status);
		if (error instanceof SyntaxError) return c.json({ message: "Invalid upload request" }, 400);
		if (error instanceof Error && "code" in error && error.code === "ENOSPC")
			return c.json({ message: "Insufficient upload storage" }, 507);
		throw error;
	});
	app.post("/sessions", bodyLimit({ maxSize: 4096 }), async (c) =>
		withCreation(async () => {
			const actor = owner(c.get("auth"));
			const parsed = inputSchema.safeParse(await c.req.json());
			if (!parsed.success)
				throw new HTTPException(400, {
					message: "Expected a file name and a file size between 1 byte and 250 MB",
				});
			await sweep();
			await enforceQuota(actor);
			const id = randomUUID();
			const dir = path.join(privateDir, id);
			const fileName = sanitizeFileName(parsed.data.fileName);
			await mkdir(config.uploadDir, { recursive: true });
			await mkdir(dir, { mode: 0o700 });
			await save(dir, {
				...parsed.data,
				fileName,
				owner: actor,
				storedName: `${id}${path.extname(fileName).toLowerCase()}`,
				expiresAt: now() + SESSION_TTL_MS,
				chunks: {},
				completed: false,
			});
			return c.json({ uploadId: id, chunkSize: UPLOAD_CHUNK_BYTES }, 201);
		}),
	);
	app.post(
		"/sessions/:id/chunks/:index",
		bodyLimit({ maxSize: UPLOAD_CHUNK_BYTES + 64 * 1024 }),
		async (c) =>
			withSession(c.req.param("id"), owner(c.get("auth")), async (dir, manifest) => {
				if (manifest.completed)
					throw new HTTPException(409, { message: "Upload is already complete" });
				const { index, bytes, hash } = await readChunk(
					c.req.param("index"),
					await c.req.parseBody(),
					manifest.size,
				);
				const key = String(index);
				if (manifest.chunks[key]) {
					if (manifest.chunks[key] !== hash)
						throw new HTTPException(409, { message: "Chunk retry contains different bytes" });
					return c.json({ received: true, index });
				}
				const temporary = path.join(dir, `chunk-${index}-${randomUUID()}.tmp`);
				await Bun.write(temporary, bytes);
				await rename(temporary, path.join(dir, `chunk-${index}`));
				manifest.chunks[key] = hash;
				await save(dir, manifest);
				return c.json({ received: true, index });
			}),
	);
	app.post("/sessions/:id/complete", async (c) =>
		withSession(c.req.param("id"), owner(c.get("auth")), async (dir, manifest) => {
			if (manifest.completed) return c.json(result(manifest, c.req.url));
			const count = Math.ceil(manifest.size / UPLOAD_CHUNK_BYTES);
			if (Object.keys(manifest.chunks).length !== count)
				throw new HTTPException(409, { message: "Upload is incomplete" });
			const assembled = await assemble(dir, manifest, count);
			await rename(assembled, path.join(config.uploadDir, manifest.storedName));
			manifest.completed = true;
			await save(dir, manifest);
			for (let index = 0; index < count; index++)
				await rm(path.join(dir, `chunk-${index}`), { force: true });
			return c.json(result(manifest, c.req.url));
		}),
	);
	app.delete("/sessions/:id", async (c) =>
		withSession(c.req.param("id"), owner(c.get("auth")), async (dir) => {
			await rm(dir, { recursive: true, force: true });
			return c.body(null, 204);
		}),
	);
	return app;
}

function digest(bytes: ArrayBuffer) {
	return createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
}
async function readChunk(
	indexText: string,
	form: Record<string, string | File | (string | File)[]>,
	size: number,
) {
	const index = Number(indexText);
	if (
		!(/^\d+$/.test(indexText) && Number.isSafeInteger(index)) ||
		index < 0 ||
		index >= Math.ceil(size / UPLOAD_CHUNK_BYTES)
	)
		throw new HTTPException(400, { message: "Invalid chunk index" });
	const chunk = form["chunk"];
	if (!(chunk instanceof File))
		throw new HTTPException(400, { message: "Expected multipart field chunk" });
	if (chunk.size > UPLOAD_CHUNK_BYTES)
		throw new HTTPException(413, { message: "Upload chunk exceeds 8 MB" });
	if (chunk.size !== Math.min(UPLOAD_CHUNK_BYTES, size - index * UPLOAD_CHUNK_BYTES))
		throw new HTTPException(400, { message: "Chunk size does not match the declared file size" });
	const bytes = await chunk.arrayBuffer();
	return { index, bytes, hash: digest(bytes) };
}
async function assemble(dir: string, manifest: Manifest, count: number) {
	const assembled = path.join(dir, "assembled");
	// Remove a partial assembly left by an interrupted completion before opening a new writer.
	await rm(assembled, { force: true });
	const writer = Bun.file(assembled).writer();
	try {
		for (let index = 0; index < count; index++) {
			const bytes = await Bun.file(path.join(dir, `chunk-${index}`)).arrayBuffer();
			const expected = Math.min(UPLOAD_CHUNK_BYTES, manifest.size - index * UPLOAD_CHUNK_BYTES);
			if (bytes.byteLength !== expected || digest(bytes) !== manifest.chunks[String(index)])
				throw new HTTPException(409, {
					message: "Stored chunk is incomplete; upload the file again",
				});
			writer.write(bytes);
			await writer.flush();
		}
	} finally {
		await writer.end();
	}
	return assembled;
}
