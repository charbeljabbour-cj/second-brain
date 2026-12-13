/**
 * Deterministic ID utilities for Qdrant point IDs.
 *
 * Qdrant requires point IDs to be either unsigned integers or UUIDs.
 * This module provides a helper to convert any string key into a
 * deterministic UUID v5-style identifier using SHA-1 via the Web Crypto API
 * (available natively in Bun via `crypto.subtle`).
 *
 * The same input string always produces the same UUID, which preserves
 * idempotency for upsert operations — critical for retry-safe Inngest
 * functions that may re-run on failure.
 */

/**
 * Convert an arbitrary string into a deterministic UUID.
 *
 * Uses SHA-1 (via Web Crypto `crypto.subtle.digest`) over the first 16 bytes,
 * then stamps version=5 (0x50) and variant=RFC-4122 (0x80) bits so the result
 * is a well-formed UUID that Qdrant accepts.
 *
 * @param input - Any string, e.g. `"${documentId}_doc_${i}"`.
 * @returns A lowercase UUID string, e.g. `"550e8400-e29b-51d4-a716-446655440000"`.
 *
 * @example
 * const id = await toUUID("doc_abc123_doc_0");
 * // → "a3f1e2d4-..." (deterministic, same every time)
 */
export async function toUUID(input: string): Promise<string> {
	const encoder = new TextEncoder();
	const data = encoder.encode(input);
	const hashBuffer = await crypto.subtle.digest("SHA-1", data);
	const view = new DataView(hashBuffer);
	const h = new Uint8Array(hashBuffer);
	// SHA-1 always produces exactly 20 bytes, so offsets 6 and 8 always exist.
	// Stamp version 5 and RFC-4122 variant bits into the first 16 bytes.
	view.setUint8(6, (view.getUint8(6) & 0x0f) | 0x50); // version 5
	view.setUint8(8, (view.getUint8(8) & 0x3f) | 0x80); // variant (RFC 4122)
	const hex = Array.from(h.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
