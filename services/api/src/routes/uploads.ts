import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";

export interface UploadRouteConfig {
	readonly uploadDir: string;
	readonly publicBaseUrl?: string;
}

export interface AssetRouteConfig {
	readonly assetDir: string;
	readonly publicPathPrefix: string;
}

export const SOURCE_ASSET_PUBLIC_PREFIX = "/uploads/source-assets/";

const MAX_FILE_SIZE_BYTES = 250 * 1024 * 1024; // 250 MB

export function createUploadApiRoutes(config: UploadRouteConfig): Hono {
	const app = new Hono();

	app.post("/", async (c) => {
		const body = await c.req.parseBody();
		const file = body["file"];

		if (!(file instanceof File)) {
			return c.json(
				{
					error: "BAD_REQUEST",
					message: "Expected multipart form field `file`",
				},
				400,
			);
		}

		if (file.size <= 0) {
			return c.json(
				{
					error: "BAD_REQUEST",
					message: "Uploaded file is empty",
				},
				400,
			);
		}

		if (file.size > MAX_FILE_SIZE_BYTES) {
			return c.json(
				{
					error: "PAYLOAD_TOO_LARGE",
					message: `Uploaded file exceeds ${Math.round(MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB`,
				},
				413,
			);
		}

		await mkdir(config.uploadDir, { recursive: true });

		const originalName = sanitizeFileName(file.name || "upload.bin");
		const ext = path.extname(originalName).toLowerCase();
		const storedName = `${Date.now().toString(36)}-${crypto.randomUUID()}${ext}`;
		const fullPath = path.join(config.uploadDir, storedName);

		await Bun.write(fullPath, file);

		return c.json({
			fileName: originalName,
			storedName,
			mimeType: file.type || guessMimeTypeFromExtension(ext),
			size: file.size,
			fileUrl: buildPublicFileUrl(c.req.url, storedName, config.publicBaseUrl),
		});
	});
	return app;
}

export function createUploadPublicRoutes(config: UploadRouteConfig): Hono {
	const app = new Hono();

	app.get("/:name", async (c) => {
		const rawName = c.req.param("name");
		if (!rawName) {
			return c.json({ error: "NOT_FOUND", message: "File not found" }, 404);
		}

		const name = path.basename(rawName);
		if (name !== rawName) {
			return c.json({ error: "BAD_REQUEST", message: "Invalid file name" }, 400);
		}

		const fullPath = path.join(config.uploadDir, name);
		const file = Bun.file(fullPath);
		const exists = await file.exists();

		if (!exists) {
			return c.json({ error: "NOT_FOUND", message: "File not found" }, 404);
		}

		const ext = path.extname(name).toLowerCase();
		return new Response(file, {
			headers: {
				"Content-Type": file.type || guessMimeTypeFromExtension(ext),
				"Cache-Control": "public, max-age=31536000, immutable",
			},
		});
	});

	return app;
}

export function createAssetPublicRoutes(config: AssetRouteConfig): Hono {
	const app = new Hono();

	app.get("/*", async (c) => {
		const pathname = new URL(c.req.url).pathname;
		const rawKey = pathname.startsWith(config.publicPathPrefix)
			? pathname.slice(config.publicPathPrefix.length)
			: "";
		const key = decodeStorageKey(rawKey);

		if (key === null) {
			return c.json({ error: "BAD_REQUEST", message: "Invalid asset key" }, 400);
		}

		if (!isSafeStorageKey(key)) {
			return c.json({ error: "BAD_REQUEST", message: "Invalid asset key" }, 400);
		}

		const root = path.resolve(config.assetDir);
		const fullPath = path.resolve(root, ...key.split("/"));
		if (!(fullPath === root || fullPath.startsWith(`${root}${path.sep}`))) {
			return c.json({ error: "BAD_REQUEST", message: "Invalid asset key" }, 400);
		}

		const file = Bun.file(fullPath);
		if (!(await file.exists())) {
			return c.json({ error: "NOT_FOUND", message: "Asset not found" }, 404);
		}

		return new Response(file, {
			headers: {
				"Content-Type":
					file.type || guessMimeTypeFromExtension(path.extname(fullPath).toLowerCase()),
				"Cache-Control": "public, max-age=31536000, immutable",
			},
		});
	});

	return app;
}

function decodeStorageKey(rawKey: string): string | null {
	try {
		return decodeURIComponent(rawKey);
	} catch {
		return null;
	}
}

export function buildPublicFileUrl(
	requestUrl: string,
	storedName: string,
	publicBaseUrl?: string,
): string {
	const baseUrl = publicBaseUrl ?? new URL(requestUrl).origin;
	const base = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
	return `${base}/uploads/${storedName}`;
}

function isSafeStorageKey(key: string): boolean {
	if (key.length === 0 || key.startsWith("/") || key.includes("\\")) return false;
	const segments = key.split("/");
	// Private upload sessions share the persistent asset volume; hidden paths must never be served.
	return segments.every((segment) => segment.length > 0 && !segment.startsWith("."));
}

export function sanitizeFileName(fileName: string): string {
	const base = path.basename(fileName).trim();
	const collapsed = base.replace(/\s+/g, "-");
	const sanitized = collapsed.replace(/[^a-zA-Z0-9._-]/g, "");
	return sanitized.length > 0 ? sanitized : "upload.bin";
}

export function guessMimeTypeFromExtension(ext: string): string {
	switch (ext) {
		case ".jpg":
		case ".jpeg":
			return "image/jpeg";
		case ".png":
			return "image/png";
		case ".gif":
			return "image/gif";
		case ".webp":
			return "image/webp";
		case ".mp3":
			return "audio/mpeg";
		case ".wav":
			return "audio/wav";
		case ".ogg":
			return "audio/ogg";
		case ".mp4":
			return "video/mp4";
		case ".webm":
			return "video/webm";
		case ".pdf":
			return "application/pdf";
		case ".epub":
			return "application/epub+zip";
		case ".doc":
			return "application/msword";
		case ".docx":
			return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
		case ".ppt":
			return "application/vnd.ms-powerpoint";
		case ".pptx":
			return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
		default:
			return "application/octet-stream";
	}
}
