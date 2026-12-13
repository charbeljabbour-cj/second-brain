import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const scenarios: Array<{
	name: string;
	group: string;
	trusted: boolean;
	redirect: boolean;
	accepted: boolean;
	legacy?: boolean;
}> = [
	{
		name: "rejects classical TLS after a trusted classical connection",
		group: "X25519",
		trusted: true,
		redirect: false,
		accepted: false,
	},
	{
		name: "accepts trusted PQ TLS",
		group: "X25519MLKEM768",
		trusted: true,
		redirect: false,
		accepted: true,
	},
	{
		name: "rejects an untrusted certificate despite PQ support",
		group: "X25519MLKEM768",
		trusted: false,
		redirect: false,
		accepted: false,
	},
	{
		name: "refuses a redirect from PQ HTTPS to plaintext HTTP",
		group: "X25519MLKEM768",
		trusted: true,
		redirect: true,
		accepted: false,
	},
	{
		name: "rejects a TLS 1.2-only endpoint",
		group: "X25519",
		trusted: true,
		redirect: false,
		accepted: false,
		legacy: true,
	},
];

for (const scenario of scenarios) {
	test(`Deepgram transport ${scenario.name}`, async () => {
		const directory = await mkdtemp(join(tmpdir(), "deepgram-pq-"));
		const certPath = join(directory, "cert.pem");
		const keyPath = join(directory, "key.pem");
		const generate = Bun.spawn(
			[
				"openssl",
				"req",
				"-x509",
				"-newkey",
				"rsa:2048",
				"-nodes",
				"-days",
				"1",
				"-subj",
				"/CN=localhost",
				"-addext",
				"subjectAltName=DNS:localhost,IP:127.0.0.1",
				"-keyout",
				keyPath,
				"-out",
				certPath,
			],
			{ stdout: "ignore", stderr: "pipe" },
		);
		try {
			expect(await generate.exited).toBe(0);
			let requests = 0;
			let audioBytes = 0;
			let plaintextRequests = 0;
			const plaintext = createHttpServer((_request, response) => {
				plaintextRequests++;
				response.end("{}");
			});
			await new Promise<void>((resolve) => plaintext.listen(0, "127.0.0.1", resolve));
			const plainAddress = plaintext.address();
			if (plainAddress === null || typeof plainAddress === "string")
				throw new Error("Missing test port");
			const server = createServer(
				{
					key: await readFile(keyPath),
					cert: await readFile(certPath),
					minVersion: scenario.legacy ? "TLSv1.2" : "TLSv1.3",
					maxVersion: scenario.legacy ? "TLSv1.2" : "TLSv1.3",
					ecdhCurve: scenario.group,
				},
				(request, response) => {
					requests++;
					request.on("data", (chunk: Buffer) => {
						audioBytes += chunk.length;
					});
					request.on("end", () => {
						if (scenario.redirect && request.method === "POST") {
							response.writeHead(307, { location: `http://127.0.0.1:${plainAddress.port}/listen` });
							response.end();
							return;
						}
						response.writeHead(200, { "Content-Type": "application/json" });
						response.end(
							JSON.stringify({
								metadata: { duration: 1, channels: 1, ["request_id"]: "synthetic" },
								results: {
									channels: [
										{ alternatives: [{ transcript: "synthetic", confidence: 1, words: [] }] },
									],
								},
							}),
						);
					});
				},
			);
			try {
				await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
				const address = server.address();
				if (address === null || typeof address === "string") throw new Error("Missing TLS port");
				const url = `https://127.0.0.1:${address.port}`;
				const clientPath = fileURLToPath(
					new URL("../../../packages/clients/src/deepgram/deepgram-client.ts", import.meta.url),
				);
				const script = join(directory, "probe.ts");
				await writeFile(
					script,
					`
import { DeepgramTranscriptionClient } from ${JSON.stringify(clientPath)};
const response = await fetch(${JSON.stringify(url)}, {
 signal: AbortSignal.timeout(3000),
 ${scenario.trusted ? "" : `tls: {ca: await Bun.file(${JSON.stringify(certPath)}).text()},`}
});
await response.text();
if (!response.ok) throw new Error("TLS control request failed");
const client = new DeepgramTranscriptionClient({apiKey:"synthetic",baseUrl:${JSON.stringify(url)},maxRetries:2,baseDelayMs:1});
const result = await client.transcribeBuffer(new Uint8Array([1,2,3,4]).buffer,"audio/wav");
console.log(JSON.stringify({controlPassed:true,accepted:result.ok}));
process.exitCode = result.ok === ${scenario.accepted} ? 0 : 1;
`,
				);
				const env = { ...process.env };
				if (scenario.trusted) env["NODE_EXTRA_CA_CERTS"] = certPath;
				const child = Bun.spawn([process.execPath, script], {
					env,
					stdout: "pipe",
					stderr: "pipe",
				});
				const [output, error, code] = await Promise.all([
					new Response(child.stdout).text(),
					new Response(child.stderr).text(),
					child.exited,
				]);
				expect(error).toBe("");
				expect(code).toBe(0);
				expect(JSON.parse(output)).toEqual({ controlPassed: true, accepted: scenario.accepted });
				expect(plaintextRequests).toBe(0);
				if (scenario.accepted) {
					expect(requests).toBe(2);
					expect(audioBytes).toBe(4);
				} else if (!scenario.redirect) {
					expect(requests).toBe(1);
					expect(audioBytes).toBe(0);
				}
			} finally {
				server.closeAllConnections();
				plaintext.closeAllConnections();
				await Promise.all([
					new Promise<void>((resolve) => server.close(() => resolve())),
					new Promise<void>((resolve) => plaintext.close(() => resolve())),
				]);
			}
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	}, 15_000);
}
