/**
 * Unit tests for the validateVerbatim service.
 */

import { describe, expect, test } from "bun:test";
import {
	MAX_HIGHLIGHT_LENGTH,
	MIN_HIGHLIGHT_LENGTH,
	type ProposalCandidate,
	areAllCandidatesValid,
	computeTextHash,
	getInvalidCandidates,
	getValidCandidates,
	normalizeForComparison,
	normalizeForFuzzyMatch,
	textHash,
	validateAllCandidates,
	validateCandidate,
	validatePositionAndHash,
	validateVerbatim,
	verifyHash,
} from "@my-second-brain/domain";
import { isErr, isOk } from "@my-second-brain/shared";

describe("Verbatim Validation Service", () => {
	describe("computeTextHash", () => {
		test("should generate consistent hash for same text", () => {
			const hash1 = computeTextHash("test text");
			const hash2 = computeTextHash("test text");

			expect(hash1).toBe(hash2);
		});

		test("should generate different hash for different text", () => {
			const hash1 = computeTextHash("test text");
			const hash2 = computeTextHash("different text");

			expect(hash1).not.toBe(hash2);
		});

		test("should start with h_ prefix", () => {
			const hash = computeTextHash("test");
			expect(hash.startsWith("h_")).toBe(true);
		});
	});

	describe("verifyHash", () => {
		test("should return true for matching hash", () => {
			const text = "sample text for hashing";
			const hash = computeTextHash(text);

			expect(verifyHash(text, hash)).toBe(true);
		});

		test("should return false for non-matching hash", () => {
			const text = "sample text";
			const wrongHash = textHash("h_wrong");

			expect(verifyHash(text, wrongHash)).toBe(false);
		});
	});

	describe("normalizeForComparison", () => {
		test("should collapse whitespace", () => {
			expect(normalizeForComparison("hello   world")).toBe("hello world");
			expect(normalizeForComparison("  spaced  out  ")).toBe("spaced out");
		});

		test("should trim leading/trailing whitespace", () => {
			expect(normalizeForComparison("  hello  ")).toBe("hello");
		});

		test("should preserve case", () => {
			expect(normalizeForComparison("Hello World")).toBe("Hello World");
		});
	});

	describe("normalizeForFuzzyMatch", () => {
		test("should lowercase text", () => {
			expect(normalizeForFuzzyMatch("Hello World")).toBe("hello world");
		});

		test("should remove punctuation", () => {
			expect(normalizeForFuzzyMatch("Hello, World!")).toBe("hello world");
		});

		test("should collapse whitespace", () => {
			expect(normalizeForFuzzyMatch("hello   world")).toBe("hello world");
		});
	});

	describe("validateVerbatim", () => {
		const sourceText =
			"This is the source document text. It contains several sentences that we can use for testing. Each sentence is important.";

		test("should validate exact match", () => {
			const candidate = "It contains several sentences";
			const result = validateVerbatim(candidate, sourceText);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.isVerbatim).toBe(true);
				expect(result.value.matchType).toBe("exact");
				expect(result.value.confidence).toBe(1.0);
				expect(result.value.matchedText).toBe(candidate);
			}
		});

		test("should find correct position", () => {
			const candidate = "source document text";
			const result = validateVerbatim(candidate, sourceText);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				const extracted = sourceText.slice(
					result.value.position.charStart,
					result.value.position.charEnd,
				);
				expect(extracted).toBe(candidate);
			}
		});

		test("should handle normalized match (whitespace differences)", () => {
			const sourceWithExtraSpace = "This is  a test.  It has extra spaces.";
			const candidate = "It has extra spaces";
			const result = validateVerbatim(candidate, sourceWithExtraSpace);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.isVerbatim).toBe(true);
			}
		});

		test("should return error for empty text", () => {
			const result = validateVerbatim("", sourceText);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("INVALID_VERBATIM_TEXT");
			}
		});

		test("should return error for text too short", () => {
			const result = validateVerbatim("short", sourceText);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("INVALID_VERBATIM_TEXT");
			}
		});

		test("should return error for text too long", () => {
			const veryLongText = "a".repeat(MAX_HIGHLIGHT_LENGTH + 1);
			const result = validateVerbatim(veryLongText, sourceText);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("INVALID_VERBATIM_TEXT");
			}
		});

		test("should return error for text not found", () => {
			const result = validateVerbatim("this text is not in the source document at all", sourceText);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("VERBATIM_NOT_FOUND");
			}
		});
	});

	describe("validatePositionAndHash", () => {
		const sourceText = "The quick brown fox jumps over the lazy dog.";

		test("should validate correct position and hash", () => {
			const text = "quick brown fox";
			const position = { charStart: 4, charEnd: 19 };
			const hash = computeTextHash(text);

			const result = validatePositionAndHash(text, position, hash, sourceText);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.isVerbatim).toBe(true);
			}
		});

		test("should return error for hash mismatch", () => {
			const text = "quick brown fox";
			const position = { charStart: 4, charEnd: 19 };
			const wrongHash = textHash("h_wrong");

			const result = validatePositionAndHash(text, position, wrongHash, sourceText);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("VERBATIM_HASH_MISMATCH");
			}
		});

		test("should return error for position mismatch", () => {
			const text = "quick brown fox";
			const wrongPosition = { charStart: 0, charEnd: 15 };
			const hash = computeTextHash(text);

			const result = validatePositionAndHash(text, wrongPosition, hash, sourceText);

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("VERBATIM_POSITION_MISMATCH");
			}
		});
	});

	describe("validateCandidate", () => {
		const sourceText = "This is a sample document with several sentences for testing purposes.";

		const createCandidate = (
			text: string,
			charStart: number,
			charEnd: number,
		): ProposalCandidate => ({
			index: 0,
			text,
			position: { charStart, charEnd },
			textHash: computeTextHash(text),
			confidence: 0.9,
			rationale: undefined,
			suggestedTags: [],
			concepts: [],
			status: "pending",
			editedText: undefined,
			annotatorNotes: undefined,
		});

		test("should validate valid candidate", () => {
			const candidate = createCandidate("sample document with several", 10, 38);
			const result = validateCandidate(candidate, sourceText);

			expect(result.isValid).toBe(true);
			expect(result.validation).toBeDefined();
			expect(result.error).toBeUndefined();
		});

		test("should invalidate candidate with wrong position", () => {
			const candidate = createCandidate("sample document with several", 0, 28);
			const result = validateCandidate(candidate, sourceText);

			expect(result.isValid).toBe(false);
			expect(result.error).toBeDefined();
		});

		test("should validate candidate without position (text-only validation)", () => {
			const candidate: ProposalCandidate = {
				index: 0,
				text: "sample document with several",
				position: { charStart: -1, charEnd: -1 },
				textHash: textHash(""),
				confidence: 0.9,
				rationale: undefined,
				suggestedTags: [],
				concepts: [],
				status: "pending",
				editedText: undefined,
				annotatorNotes: undefined,
			};

			const result = validateCandidate(candidate, sourceText);

			expect(result.isValid).toBe(true);
		});
	});

	describe("validateAllCandidates", () => {
		const sourceText = "First sentence here. Second sentence follows.";

		const createCandidate = (text: string): ProposalCandidate => ({
			index: 0,
			text,
			position: { charStart: -1, charEnd: -1 },
			textHash: textHash(""),
			confidence: 0.9,
			rationale: undefined,
			suggestedTags: [],
			concepts: [],
			status: "pending",
			editedText: undefined,
			annotatorNotes: undefined,
		});

		test("should validate all candidates", () => {
			const candidates = [
				createCandidate("First sentence here"),
				createCandidate("Second sentence follows"),
			];

			const results = validateAllCandidates(candidates, sourceText);

			expect(results).toHaveLength(2);
			expect(results[0]?.isValid).toBe(true);
			expect(results[1]?.isValid).toBe(true);
		});

		test("should report invalid candidates", () => {
			const candidates = [
				createCandidate("First sentence here"),
				createCandidate("This is not in the source"),
			];

			const results = validateAllCandidates(candidates, sourceText);

			expect(results[0]?.isValid).toBe(true);
			expect(results[1]?.isValid).toBe(false);
		});
	});

	describe("areAllCandidatesValid", () => {
		test("should return true when all valid", () => {
			const results = [{ isValid: true, validation: undefined, error: undefined }];
			expect(areAllCandidatesValid(results)).toBe(true);
		});

		test("should return false when any invalid", () => {
			const results = [
				{ isValid: true, validation: undefined, error: undefined },
				{ isValid: false, validation: undefined, error: undefined },
			];
			expect(areAllCandidatesValid(results)).toBe(false);
		});
	});

	describe("getValidCandidates / getInvalidCandidates", () => {
		const createCandidate = (index: number, text: string): ProposalCandidate => ({
			index,
			text,
			position: { charStart: -1, charEnd: -1 },
			textHash: textHash(""),
			confidence: 0.9,
			rationale: undefined,
			suggestedTags: [],
			concepts: [],
			status: "pending",
			editedText: undefined,
			annotatorNotes: undefined,
		});

		test("should separate valid and invalid candidates", () => {
			const sourceText = "Valid text here. More valid text.";
			const candidates = [
				createCandidate(0, "Valid text here"),
				createCandidate(1, "Not in source at all really"),
				createCandidate(2, "More valid text"),
			];

			const results = validateAllCandidates(candidates, sourceText);

			const valid = getValidCandidates(candidates, results);
			const invalid = getInvalidCandidates(candidates, results);

			expect(valid).toHaveLength(2);
			expect(invalid).toHaveLength(1);
			expect(invalid[0]?.candidate.index).toBe(1);
		});
	});

	describe("Constants", () => {
		test("should have reasonable defaults", () => {
			expect(MIN_HIGHLIGHT_LENGTH).toBe(10);
			expect(MAX_HIGHLIGHT_LENGTH).toBe(5000);
		});
	});
});
