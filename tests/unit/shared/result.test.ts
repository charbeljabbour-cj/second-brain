import { describe, expect, test } from "bun:test";
import {
	type Result,
	all,
	err,
	flatMap,
	isErr,
	isOk,
	map,
	mapErr,
	match,
	ok,
	tryCatch,
	tryCatchAsync,
	unwrap,
	unwrapErr,
	unwrapOr,
} from "@my-second-brain/shared";

describe("Result type", () => {
	describe("ok and err constructors", () => {
		test("ok creates a successful result", () => {
			const result = ok(42);
			expect(result.ok).toBe(true);
			expect(result.value).toBe(42);
		});

		test("err creates a failed result", () => {
			const result = err("error message");
			expect(result.ok).toBe(false);
			expect(result.error).toBe("error message");
		});
	});

	describe("type guards", () => {
		test("isOk returns true for Ok results", () => {
			const result = ok(42);
			expect(isOk(result)).toBe(true);
			expect(isErr(result)).toBe(false);
		});

		test("isErr returns true for Err results", () => {
			const result = err("error");
			expect(isErr(result)).toBe(true);
			expect(isOk(result)).toBe(false);
		});
	});

	describe("unwrap functions", () => {
		test("unwrap returns value for Ok", () => {
			const result = ok(42);
			expect(unwrap(result)).toBe(42);
		});

		test("unwrap throws for Err", () => {
			const result = err("error");
			expect(() => unwrap(result)).toThrow();
		});

		test("unwrapOr returns value for Ok", () => {
			const result = ok(42);
			expect(unwrapOr(result, 0)).toBe(42);
		});

		test("unwrapOr returns default for Err", () => {
			const result: Result<number, string> = err("error");
			expect(unwrapOr(result, 0)).toBe(0);
		});

		test("unwrapErr returns error for Err", () => {
			const result = err("error");
			expect(unwrapErr(result)).toBe("error");
		});

		test("unwrapErr throws for Ok", () => {
			const result = ok(42);
			expect(() => unwrapErr(result)).toThrow();
		});
	});

	describe("map functions", () => {
		test("map transforms Ok value", () => {
			const result = ok(42);
			const mapped = map(result, (x) => x * 2);
			expect(isOk(mapped) && mapped.value).toBe(84);
		});

		test("map passes through Err unchanged", () => {
			const result: Result<number, string> = err("error");
			const mapped = map(result, (x: number) => x * 2);
			expect(isErr(mapped) && mapped.error).toBe("error");
		});

		test("mapErr transforms Err value", () => {
			const result: Result<number, string> = err("error");
			const mapped = mapErr(result, (e) => e.toUpperCase());
			expect(isErr(mapped) && mapped.error).toBe("ERROR");
		});

		test("mapErr passes through Ok unchanged", () => {
			const result: Result<number, string> = ok(42);
			const mapped = mapErr(result, (e: string) => e.toUpperCase());
			expect(isOk(mapped) && mapped.value).toBe(42);
		});
	});

	describe("flatMap", () => {
		test("flatMap chains successful operations", () => {
			const result = ok(42);
			const chained = flatMap(result, (x) => ok(x * 2));
			expect(isOk(chained) && chained.value).toBe(84);
		});

		test("flatMap short-circuits on Err", () => {
			const result: Result<number, string> = err("error");
			const chained = flatMap(result, (x: number) => ok(x * 2));
			expect(isErr(chained) && chained.error).toBe("error");
		});

		test("flatMap propagates errors from function", () => {
			const result = ok(42);
			const chained = flatMap(result, () => err("new error"));
			expect(isErr(chained) && chained.error).toBe("new error");
		});
	});

	describe("tryCatch", () => {
		test("tryCatch returns Ok for successful function", () => {
			const result = tryCatch(() => 42);
			expect(isOk(result) && result.value).toBe(42);
		});

		test("tryCatch returns Err for throwing function", () => {
			const result = tryCatch(() => {
				throw new Error("oops");
			});
			expect(isErr(result)).toBe(true);
		});

		test("tryCatch uses error mapper", () => {
			const result = tryCatch<string, string>(
				(): string => {
					throw new Error("oops");
				},
				(e: unknown) => `Mapped: ${(e as Error).message}`,
			);
			expect(isErr(result) && result.error).toBe("Mapped: oops");
		});
	});

	describe("tryCatchAsync", () => {
		test("tryCatchAsync returns Ok for successful async function", async () => {
			const result = await tryCatchAsync(async () => 42);
			expect(isOk(result) && result.value).toBe(42);
		});

		test("tryCatchAsync returns Err for rejecting async function", async () => {
			const result = await tryCatchAsync(async () => {
				throw new Error("oops");
			});
			expect(isErr(result)).toBe(true);
		});
	});

	describe("all", () => {
		test("all combines successful results", () => {
			const results = [ok(1), ok(2), ok(3)];
			const combined = all(results);
			expect(isOk(combined) && combined.value).toEqual([1, 2, 3]);
		});

		test("all returns first error", () => {
			const results: Result<number, string>[] = [ok(1), err("error"), ok(3)];
			const combined = all(results);
			expect(isErr(combined) && combined.error).toBe("error");
		});
	});

	describe("match", () => {
		test("match calls ok handler for Ok result", () => {
			const result = ok(42);
			const output = match(result, {
				ok: (v) => `Value: ${v}`,
				err: (e) => `Error: ${e}`,
			});
			expect(output).toBe("Value: 42");
		});

		test("match calls err handler for Err result", () => {
			const result = err("oops");
			const output = match(result, {
				ok: (v) => `Value: ${v}`,
				err: (e) => `Error: ${e}`,
			});
			expect(output).toBe("Error: oops");
		});
	});
});
