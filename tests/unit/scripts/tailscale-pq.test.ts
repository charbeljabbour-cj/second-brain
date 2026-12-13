import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../../scripts/verify-tailscale-pq.py", import.meta.url));
const peerIp = "100.64.0.10";
const pqProtocol = "wg-v1-ts-pqh-v1";

function status(protocol: string | undefined, online = true) {
	return {
		["BackendState"]: "Running",
		["Peer"]: {
			deployment: { ["TailscaleIPs"]: [peerIp], ["Online"]: online, ["Protocol"]: protocol },
			another: { ["TailscaleIPs"]: ["100.64.0.2"], ["Online"]: true, ["Protocol"]: pqProtocol },
		},
	};
}

const scenarios = [
	{ name: "accepts the intended online hybrid peer", input: status(pqProtocol), accepted: true },
	{
		name: "rejects classical fallback despite another PQ peer",
		input: status("wg-v1"),
		accepted: false,
	},
	{
		name: "rejects older clients without protocol evidence",
		input: status(undefined),
		accepted: false,
	},
	{
		name: "rejects an offline peer with cached PQ evidence",
		input: status(pqProtocol, false),
		accepted: false,
	},
	{
		name: "rejects a stopped backend",
		input: { ...status(pqProtocol), ["BackendState"]: "Stopped" },
		accepted: false,
	},
	{
		name: "rejects missing target peers",
		input: { ["BackendState"]: "Running", ["Peer"]: {} },
		accepted: false,
	},
	{
		name: "rejects malformed peer metadata",
		input: { ["BackendState"]: "Running", ["Peer"]: [] },
		accepted: false,
	},
	{ name: "rejects malformed JSON", input: "not JSON", accepted: false },
];

for (const scenario of scenarios) {
	test(`private deployment PQ gate ${scenario.name}`, async () => {
		const child = Bun.spawn(["python3", script, peerIp], {
			stdin: new Blob([
				typeof scenario.input === "string" ? scenario.input : JSON.stringify(scenario.input),
			]),
			stdout: "pipe",
			stderr: "pipe",
		});
		const [code, output, error] = await Promise.all([
			child.exited,
			new Response(child.stdout).text(),
			new Response(child.stderr).text(),
		]);
		expect(code === 0).toBe(scenario.accepted);
		if (scenario.accepted) {
			expect(output).toContain("hybrid PQ");
			expect(error).toBe("");
		} else {
			expect(output).toBe("");
			expect(error.length).toBeGreaterThan(0);
		}
	});
}
