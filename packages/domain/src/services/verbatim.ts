/**
 * Verbatim Validation Service
 *
 * Pure functions for validating that highlight proposals are exact substrings
 * of the source document text. This is crucial for ensuring provenance and
 * preventing AI hallucinations.
 */

import { type Result, err, ok } from "@my-second-brain/shared";
import type { TextHash, TextPosition } from "../entities/highlight.ts";
import { textHash } from "../entities/highlight.ts";
import type { ProposalCandidate } from "../entities/proposal.ts";
import {
	type VerbatimError,
	invalidVerbatimTextError,
	verbatimHashMismatchError,
	verbatimNotFoundError,
	verbatimPositionMismatchError,
} from "../errors.ts";

// =============================================================================
// Configuration
// =============================================================================

/**
 * Minimum highlight length (to avoid trivial matches)
 */
export const MIN_HIGHLIGHT_LENGTH = 10;

/**
 * Maximum highlight length
 */
export const MAX_HIGHLIGHT_LENGTH = 5000;

// =============================================================================
// Hash Computation
// =============================================================================

/**
 * Compute a hash for text validation
 * Uses a simple but deterministic hash for pure TS (no crypto dependency)
 */
export function computeTextHash(text: string): TextHash {
	let hash = 0;
	for (let i = 0; i < text.length; i++) {
		const char = text.charCodeAt(i);
		hash = (hash << 5) - hash + char;
		hash = hash & hash; // Convert to 32-bit integer
	}
	return textHash(`h_${Math.abs(hash).toString(16).padStart(8, "0")}`);
}

/**
 * Verify that a hash matches the expected hash for a text
 */
export function verifyHash(text: string, expectedHash: TextHash): boolean {
	return computeTextHash(text) === expectedHash;
}

// =============================================================================
// Text Normalization
// =============================================================================

/**
 * Normalize text for comparison (preserve original for storage)
 * - Collapse multiple whitespace to single space
 * - Trim leading/trailing whitespace
 */
export function normalizeForComparison(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/**
 * Normalize text more aggressively for fuzzy matching
 * - Lowercase
 * - Remove punctuation
 * - Collapse whitespace
 */
export function normalizeForFuzzyMatch(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^\w\s]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

// =============================================================================
// Validation Result Types
// =============================================================================

/**
 * Result of validating a verbatim text
 */
export interface VerbatimValidationResult {
	/** Whether the text is verbatim (exact match) */
	readonly isVerbatim: boolean;
	/** Position in the source text */
	readonly position: TextPosition;
	/** Hash of the matched text */
	readonly textHash: TextHash;
	/** The exact text from the source (may differ in whitespace) */
	readonly matchedText: string;
	/** Confidence score (1.0 for exact, lower for normalized) */
	readonly confidence: number;
	/** Type of match found */
	readonly matchType: "exact" | "normalized" | "fuzzy";
}

/**
 * Result of validating a proposal candidate
 */
export interface CandidateValidationResult {
	/** Whether the candidate is valid */
	readonly isValid: boolean;
	/** Validation result (if valid) */
	readonly validation: VerbatimValidationResult | undefined;
	/** Error (if invalid) */
	readonly error: VerbatimError | undefined;
}

// =============================================================================
// Core Validation Functions
// =============================================================================

/**
 * Validate that a candidate text is a verbatim substring of the source
 *
 * @param candidateText - The proposed highlight text
 * @param sourceText - The original document text
 * @returns Result containing validation info or error
 */
export function validateVerbatim(
	candidateText: string,
	sourceText: string,
): Result<VerbatimValidationResult, VerbatimError> {
	// Basic validation
	if (candidateText.length === 0) {
		return err(invalidVerbatimTextError("empty text"));
	}

	if (candidateText.length < MIN_HIGHLIGHT_LENGTH) {
		return err(
			invalidVerbatimTextError(`text must be at least ${MIN_HIGHLIGHT_LENGTH} characters`),
		);
	}

	if (candidateText.length > MAX_HIGHLIGHT_LENGTH) {
		return err(invalidVerbatimTextError(`text must be at most ${MAX_HIGHLIGHT_LENGTH} characters`));
	}

	// Try exact match first
	const exactIndex = sourceText.indexOf(candidateText);
	if (exactIndex !== -1) {
		return ok({
			isVerbatim: true,
			position: {
				charStart: exactIndex,
				charEnd: exactIndex + candidateText.length,
			},
			textHash: computeTextHash(candidateText),
			matchedText: candidateText,
			confidence: 1.0,
			matchType: "exact",
		});
	}

	// Try normalized match (whitespace differences)
	const normalizedCandidate = normalizeForComparison(candidateText);
	const normalizedSource = normalizeForComparison(sourceText);
	const normalizedIndex = normalizedSource.indexOf(normalizedCandidate);

	if (normalizedIndex !== -1) {
		// Find the actual position in the original text
		const actualPosition = findActualPosition(sourceText, candidateText, normalizedIndex);

		if (actualPosition !== undefined) {
			const matchedText = sourceText.slice(actualPosition.charStart, actualPosition.charEnd);
			return ok({
				isVerbatim: true,
				position: actualPosition,
				textHash: computeTextHash(matchedText),
				matchedText,
				confidence: 0.95,
				matchType: "normalized",
			});
		}
	}

	// Text not found
	return err(verbatimNotFoundError(candidateText, sourceText.length));
}

/**
 * Find the actual character position in original text given a position in normalized text
 */
function findActualPosition(
	originalText: string,
	searchText: string,
	normalizedIndex: number,
): TextPosition | undefined {
	// This is a simplified implementation
	// For more robust matching, consider using a sliding window approach

	const normalizedSearch = normalizeForComparison(searchText);
	const searchLen = normalizedSearch.length;

	// Scan through original text to find matching normalized substring
	let normalizedPos = 0;
	let windowStart: number | undefined;

	for (let i = 0; i < originalText.length; i++) {
		const char = originalText[i];

		// Skip multiple whitespace (count as single space in normalized)
		if (char !== undefined && /\s/.test(char)) {
			const nextChar = originalText[i + 1];
			if (nextChar !== undefined && /\s/.test(nextChar)) {
				continue;
			}
		}

		// Track when we reach the normalized index
		if (normalizedPos === normalizedIndex && windowStart === undefined) {
			windowStart = i;
		}

		// Check if we've matched the full search length
		if (windowStart !== undefined && normalizedPos >= normalizedIndex + searchLen) {
			return {
				charStart: windowStart,
				charEnd: i,
			};
		}

		// Advance normalized position (collapse whitespace)
		const normalizedChar = char !== undefined && /\s/.test(char) ? " " : char;
		if (normalizedChar !== undefined) {
			normalizedPos++;
		}
	}

	// Check if match extends to end of text
	if (windowStart !== undefined) {
		return {
			charStart: windowStart,
			charEnd: originalText.length,
		};
	}

	return undefined;
}

/**
 * Validate that a text matches its claimed position and hash
 *
 * @param text - The highlight text
 * @param position - The claimed position
 * @param expectedHash - The claimed hash
 * @param sourceText - The source document text
 * @returns Result indicating if the claim is valid
 */
export function validatePositionAndHash(
	text: string,
	position: TextPosition,
	expectedHash: TextHash,
	sourceText: string,
): Result<VerbatimValidationResult, VerbatimError> {
	// Extract text at claimed position
	const extractedText = sourceText.slice(position.charStart, position.charEnd);

	// Verify the text matches
	if (normalizeForComparison(extractedText) !== normalizeForComparison(text)) {
		// Find actual position
		const actualValidation = validateVerbatim(text, sourceText);
		if (actualValidation.ok) {
			const actual = actualValidation.value;
			return err(
				verbatimPositionMismatchError(
					position.charStart,
					position.charEnd,
					actual.position.charStart,
					actual.position.charEnd,
				),
			);
		}
		return actualValidation;
	}

	// Verify hash
	const actualHash = computeTextHash(extractedText);
	if (actualHash !== expectedHash) {
		return err(verbatimHashMismatchError(expectedHash, actualHash));
	}

	return ok({
		isVerbatim: true,
		position,
		textHash: actualHash,
		matchedText: extractedText,
		confidence: 1.0,
		matchType: "exact",
	});
}

// =============================================================================
// Proposal Validation
// =============================================================================

/**
 * Validate a proposal candidate against the source text
 *
 * @param candidate - The proposal candidate
 * @param sourceText - The source document text
 * @returns Validation result
 */
export function validateCandidate(
	candidate: ProposalCandidate,
	sourceText: string,
): CandidateValidationResult {
	// If position and hash are provided, validate them
	if (candidate.position.charStart >= 0 && candidate.position.charEnd > 0) {
		const result = validatePositionAndHash(
			candidate.text,
			candidate.position,
			candidate.textHash,
			sourceText,
		);

		if (result.ok) {
			return {
				isValid: true,
				validation: result.value,
				error: undefined,
			};
		}

		return {
			isValid: false,
			validation: undefined,
			error: result.error,
		};
	}

	// Otherwise, just validate the text is verbatim
	const result = validateVerbatim(candidate.text, sourceText);

	if (result.ok) {
		return {
			isValid: true,
			validation: result.value,
			error: undefined,
		};
	}

	return {
		isValid: false,
		validation: undefined,
		error: result.error,
	};
}

/**
 * Validate all candidates in a proposal batch
 *
 * @param candidates - The candidates to validate
 * @param sourceText - The source document text
 * @returns Array of validation results
 */
export function validateAllCandidates(
	candidates: readonly ProposalCandidate[],
	sourceText: string,
): readonly CandidateValidationResult[] {
	return candidates.map((candidate) => validateCandidate(candidate, sourceText));
}

/**
 * Check if all candidates in a batch are valid
 */
export function areAllCandidatesValid(results: readonly CandidateValidationResult[]): boolean {
	return results.every((r) => r.isValid);
}

/**
 * Get only valid candidates from a batch
 */
export function getValidCandidates(
	candidates: readonly ProposalCandidate[],
	results: readonly CandidateValidationResult[],
): readonly ProposalCandidate[] {
	return candidates.filter((_, index) => {
		const result = results[index];
		return result?.isValid;
	});
}

/**
 * Get only invalid candidates with their errors
 */
export function getInvalidCandidates(
	candidates: readonly ProposalCandidate[],
	results: readonly CandidateValidationResult[],
): readonly { candidate: ProposalCandidate; error: VerbatimError }[] {
	return candidates
		.map((candidate, index) => {
			const result = results[index];
			if (result !== undefined && !result.isValid && result.error !== undefined) {
				return { candidate, error: result.error };
			}
			return undefined;
		})
		.filter(
			(item): item is { candidate: ProposalCandidate; error: VerbatimError } => item !== undefined,
		);
}
