import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createUploadHarness } from "../../services/api/src/routes/__tests__/upload-harness.ts";
import { uploadFile } from "../../services/frontend/src/lib/uploads.ts";

let root: string;
let app: ReturnType<typeof createUploadHarness>;
async function sha256(file: Blob) {
	const hash = new Bun.CryptoHasher("sha256");
	for await (const chunk of file.stream()) hash.update(chunk);
	return hash.digest("hex");
}
beforeEach(async () => {
	root = await mkdtemp(path.join(tmpdir(), "msb-browser-upload-"));
	app = createUploadHarness(path.join(root, "public"));
});
afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

test("browser uploads the full 250 MB limit in sub-9 MB requests and safely retries a lost response", async () => {
	const size = 250 * 1024 * 1024;
	const file = new File([new Uint8Array(size).fill(29)], "large-book.pdf", {
		type: "application/pdf",
	});
	let lost = false;
	let chunkCalls = 0;
	const result = await uploadFile(file, async () => "alice", {
		baseUrl: "https://api.example",
		delay: async () => {},
		fetchImpl: async (input, init) => {
			const req = new Request(String(input), init);
			if (req.url.includes("/chunks/")) {
				chunkCalls++;
				expect(
					Number(req.headers.get("Content-Length") ?? (await req.clone().arrayBuffer()).byteLength),
				).toBeLessThan(9 * 1024 * 1024);
			}
			const response = await app.fetch(req);
			if (req.url.endsWith("/chunks/0") && !lost) {
				lost = true;
				throw new Error("Connection lost after server accepted chunk");
			}
			return response;
		},
	});
	expect(chunkCalls).toBe(33);
	expect(result.size).toBe(size);
	const stored = Bun.file(path.join(root, "public", result.storedName));
	expect(stored.size).toBe(size);
	expect(await sha256(stored)).toBe(await sha256(file));
}, 30_000);

test("browser cancels the private session after an unrecoverable chunk failure", async () => {
	const paths: string[] = [];
	await expect(
		uploadFile(new File(["abc"], "x.txt"), async () => "alice", {
			baseUrl: "https://api.example",
			delay: async () => {},
			fetchImpl: async (input, init) => {
				const req = new Request(String(input), init);
				paths.push(`${req.method} ${new URL(req.url).pathname}`);
				if (req.url.includes("/chunks/"))
					return Response.json({ message: "Storage unavailable" }, { status: 507 });
				return app.fetch(req);
			},
		}),
	).rejects.toThrow("Storage unavailable");
	expect(paths.at(-1)).toStartWith("DELETE /api/uploads/sessions/");
});
