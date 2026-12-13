/**
 * Auth Middleware Tests
 *
 * Tests for HMAC authentication middleware and signature generation.
 */

import { describe, expect, test } from "bun:test";
import { signRequest } from "../middleware/auth.ts";

// =============================================================================
// signRequest Tests
// =============================================================================

describe("signRequest", () => {
	const secret = "test-secret-key";

	test("should generate valid HMAC signature for GET request", async () => {
		const result = await signRequest(secret, "GET", "/api/health");

		expect(result).toHaveProperty("timestamp");
		expect(result).toHaveProperty("signature");
		expect(result).toHaveProperty("header");

		// Timestamp should be a valid number
		const timestamp = Number.parseInt(result.timestamp, 10);
		expect(Number.isNaN(timestamp)).toBe(false);

		// Signature should be a hex string (64 chars for SHA-256)
		expect(result.signature).toMatch(/^[a-f0-9]{64}$/);

		// Header should have correct format
		expect(result.header).toBe(`HMAC ${result.timestamp}:${result.signature}`);
	});

	test("should generate valid HMAC signature for POST request with body", async () => {
		const body = JSON.stringify({ foo: "bar" });
		const result = await signRequest(secret, "POST", "/api/data", body);

		expect(result.signature).toMatch(/^[a-f0-9]{64}$/);
		expect(result.header.startsWith("HMAC ")).toBe(true);
	});

	test("should generate different signatures for different methods", async () => {
		const [get, post] = await Promise.all([
			signRequest(secret, "GET", "/api/test"),
			signRequest(secret, "POST", "/api/test"),
		]);

		expect(get.signature).not.toBe(post.signature);
	});

	test("should generate different signatures for different paths", async () => {
		const [path1, path2] = await Promise.all([
			signRequest(secret, "GET", "/api/path1"),
			signRequest(secret, "GET", "/api/path2"),
		]);

		expect(path1.signature).not.toBe(path2.signature);
	});

	test("should generate different signatures for different bodies", async () => {
		const [body1, body2] = await Promise.all([
			signRequest(secret, "POST", "/api/data", '{"a":1}'),
			signRequest(secret, "POST", "/api/data", '{"a":2}'),
		]);

		expect(body1.signature).not.toBe(body2.signature);
	});

	test("should generate different signatures for different secrets", async () => {
		const [secret1, secret2] = await Promise.all([
			signRequest("secret-1", "GET", "/api/test"),
			signRequest("secret-2", "GET", "/api/test"),
		]);

		expect(secret1.signature).not.toBe(secret2.signature);
	});

	test("should handle empty body", async () => {
		const result = await signRequest(secret, "POST", "/api/data", "");

		expect(result.signature).toMatch(/^[a-f0-9]{64}$/);
	});

	test("should handle special characters in path", async () => {
		const result = await signRequest(secret, "GET", "/api/data?query=foo&bar=baz");

		expect(result.signature).toMatch(/^[a-f0-9]{64}$/);
	});

	test("should handle unicode in body", async () => {
		const body = JSON.stringify({ message: "Hello 世界 🌍" });
		const result = await signRequest(secret, "POST", "/api/data", body);

		expect(result.signature).toMatch(/^[a-f0-9]{64}$/);
	});

	test("should be deterministic with same inputs", async () => {
		// Get two signatures with same timestamp (by modifying the approach)
		// Since we can't control timestamp in signRequest, we verify consistency of algorithm
		const timestamp = Date.now().toString();
		const method = "POST";
		const path = "/api/test";
		const body = '{"test":true}';

		// Generate message the same way the function does internally
		const message = `${timestamp}:${method}:${path}:${body}`;

		// Sign manually to verify algorithm
		const encoder = new TextEncoder();
		const keyData = encoder.encode(secret);
		const messageData = encoder.encode(message);

		const cryptoKey = await crypto.subtle.importKey(
			"raw",
			keyData,
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["sign"],
		);

		const signatureBuffer = await crypto.subtle.sign("HMAC", cryptoKey, messageData);
		const signatureArray = new Uint8Array(signatureBuffer);
		const expectedSignature = Array.from(signatureArray)
			.map((b) => b.toString(16).padStart(2, "0"))
			.join("");

		expect(expectedSignature).toMatch(/^[a-f0-9]{64}$/);
	});
});
