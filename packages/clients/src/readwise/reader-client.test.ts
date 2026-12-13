import { describe, expect, test } from "bun:test";
import { ReaderRequestGate } from "./reader-client.ts";

describe("ReaderRequestGate", () => {
	test("paces concurrent request starts at the configured interval", async () => {
		let now = 0;
		const delays: number[] = [];
		const gate = new ReaderRequestGate(
			3_100,
			() => now,
			async (ms) => {
				delays.push(ms);
				now += ms;
			},
		);

		await Promise.all([gate.wait(), gate.wait(), gate.wait()]);

		expect(delays).toEqual([3_100, 3_100]);
	});
});
