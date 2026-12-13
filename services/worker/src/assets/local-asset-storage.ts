import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { type Result, err, ok } from "@my-second-brain/shared";

export type StoredAssetKind = "figure" | "chart" | "table" | "page_image" | "video_keyframe";

export interface PutAssetInput {
	readonly documentId: string;
	readonly assetKind: StoredAssetKind;
	readonly index: number;
	readonly bytes: Uint8Array;
	readonly contentType: string;
}

export interface StoredAsset {
	readonly storageKey: string;
	readonly contentType: string;
	readonly sizeBytes: number;
	readonly checksum: string;
}

export interface LoadedAsset {
	readonly bytes: Uint8Array;
}

export interface AssetStorageError {
	readonly code: "ASSET_STORAGE_ERROR";
	readonly message: string;
	readonly cause?: unknown;
}

export interface IAssetStorage {
	put(input: PutAssetInput): Promise<Result<StoredAsset, AssetStorageError>>;
	get(storageKey: string): Promise<Result<LoadedAsset, AssetStorageError>>;
}

export class LocalAssetStorage implements IAssetStorage {
	constructor(private readonly rootDir: string) {}

	async put(input: PutAssetInput): Promise<Result<StoredAsset, AssetStorageError>> {
		try {
			const checksum = createHash("sha256").update(input.bytes).digest("hex");
			const ext = extensionFromContentType(input.contentType);
			const safeDocumentId = sanitizePathSegment(input.documentId);
			const storageKey = [
				"documents",
				safeDocumentId,
				`${input.assetKind}-${input.index}-${checksum.slice(0, 16)}${ext}`,
			].join("/");
			const fullPath = path.join(this.rootDir, ...storageKey.split("/"));

			await mkdir(path.dirname(fullPath), { recursive: true });
			await Bun.write(fullPath, input.bytes);

			return ok({
				storageKey,
				contentType: input.contentType,
				sizeBytes: input.bytes.byteLength,
				checksum,
			});
		} catch (cause) {
			return err({
				code: "ASSET_STORAGE_ERROR",
				message: cause instanceof Error ? cause.message : String(cause),
				cause,
			});
		}
	}

	async get(storageKey: string): Promise<Result<LoadedAsset, AssetStorageError>> {
		try {
			if (!isSafeStorageKey(storageKey)) {
				return err({
					code: "ASSET_STORAGE_ERROR",
					message: `Invalid asset storage key: ${storageKey}`,
				});
			}

			const root = path.resolve(this.rootDir);
			const fullPath = path.resolve(root, ...storageKey.split("/"));
			if (!(fullPath === root || fullPath.startsWith(`${root}${path.sep}`))) {
				return err({
					code: "ASSET_STORAGE_ERROR",
					message: `Invalid asset storage key: ${storageKey}`,
				});
			}

			const bytes = await readFile(fullPath);
			return ok({ bytes: new Uint8Array(bytes) });
		} catch (cause) {
			return err({
				code: "ASSET_STORAGE_ERROR",
				message: cause instanceof Error ? cause.message : String(cause),
				cause,
			});
		}
	}
}

export function createLocalAssetStorage(rootDir: string): IAssetStorage {
	return new LocalAssetStorage(rootDir);
}

function sanitizePathSegment(value: string): string {
	const sanitized = value.replace(/[^a-zA-Z0-9._-]/g, "-");
	return sanitized.length > 0 ? sanitized : "unknown";
}

function extensionFromContentType(contentType: string): string {
	const normalized = contentType.toLowerCase().split(";")[0]?.trim();
	switch (normalized) {
		case "image/jpeg":
			return ".jpg";
		case "image/png":
			return ".png";
		case "image/gif":
			return ".gif";
		case "image/webp":
			return ".webp";
		case "image/svg+xml":
			return ".svg";
		default:
			return ".bin";
	}
}

function isSafeStorageKey(key: string): boolean {
	if (key.length === 0 || key.startsWith("/") || key.includes("\\")) return false;
	const segments = key.split("/");
	return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}
