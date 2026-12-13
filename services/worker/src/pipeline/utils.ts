/**
 * Pipeline Utilities
 *
 * Helper functions for the indexing pipeline.
 */

// =============================================================================
// Hashing
// =============================================================================

/**
 * Generate a SHA-256 hash of text content
 */
export async function hashContent(text: string): Promise<string> {
	const encoder = new TextEncoder();
	const data = encoder.encode(text);
	const hashBuffer = await crypto.subtle.digest("SHA-256", data);
	const hashArray = Array.from(new Uint8Array(hashBuffer));
	return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Generate a hash synchronously using Bun's built-in hasher
 */
export function hashContentSync(text: string): string {
	const hasher = new Bun.CryptoHasher("sha256");
	hasher.update(text);
	return hasher.digest("hex");
}

// =============================================================================
// Text Processing
// =============================================================================

/**
 * Create a text preview (first N characters)
 */
export function createTextPreview(text: string, maxLength = 200): string {
	if (text.length <= maxLength) {
		return text;
	}
	return `${text.slice(0, maxLength - 3)}...`;
}

/**
 * Estimate token count for text
 * Uses a rough approximation of ~4 characters per token
 */
export function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

/**
 * Calculate total tokens for multiple texts
 */
export function estimateTotalTokens(texts: readonly string[]): number {
	return texts.reduce((sum, text) => sum + estimateTokens(text), 0);
}

// =============================================================================
// Batching
// =============================================================================

/**
 * Split an array into batches of a given size
 */
export function batch<T>(items: readonly T[], batchSize: number): readonly (readonly T[])[] {
	const batches: T[][] = [];
	for (let i = 0; i < items.length; i += batchSize) {
		batches.push(items.slice(i, i + batchSize));
	}
	return batches;
}

/**
 * Split items by both count and estimated-token ceilings.
 * An individual oversized item is emitted alone so callers can surface the
 * provider's per-input validation error without losing or reordering data.
 */
export function batchByTokenBudget<T>(
	items: readonly T[],
	estimateItemTokens: (item: T) => number,
	maxBatchSize: number,
	maxBatchTokens: number,
): readonly (readonly T[])[] {
	const batches: T[][] = [];
	let currentBatch: T[] = [];
	let currentTokens = 0;

	for (const item of items) {
		const itemTokens = Math.max(1, estimateItemTokens(item));
		const exceedsSize = currentBatch.length >= maxBatchSize;
		const exceedsTokens = currentTokens + itemTokens > maxBatchTokens;

		if (currentBatch.length > 0 && (exceedsSize || exceedsTokens)) {
			batches.push(currentBatch);
			currentBatch = [];
			currentTokens = 0;
		}

		currentBatch.push(item);
		currentTokens += itemTokens;
	}

	if (currentBatch.length > 0) {
		batches.push(currentBatch);
	}

	return batches;
}

/**
 * Process items in batches with a given handler
 */
export async function processBatches<T, R>(
	items: readonly T[],
	batchSize: number,
	handler: (batch: readonly T[], batchIndex: number) => Promise<R>,
): Promise<readonly R[]> {
	const batches = batch(items, batchSize);
	const results: R[] = [];

	for (let i = 0; i < batches.length; i++) {
		const batchItems = batches[i];
		if (batchItems !== undefined) {
			const result = await handler(batchItems, i);
			results.push(result);
		}
	}

	return results;
}

// =============================================================================
// ID Generation
// =============================================================================

/**
 * Generate a unique vector point ID
 */
export function generateVectorId(documentId: string, chunkIndex: number): string {
	return `${documentId}_chunk_${chunkIndex}`;
}

/**
 * Parse a vector point ID to extract components
 */
export function parseVectorId(vectorId: string): { documentId: string; chunkIndex: number } | null {
	const match = vectorId.match(/^(.+)_chunk_(\d+)$/);
	if (match === null) {
		return null;
	}

	const [, documentId, chunkIndexStr] = match;
	if (documentId === undefined || chunkIndexStr === undefined) {
		return null;
	}

	return {
		documentId,
		chunkIndex: Number.parseInt(chunkIndexStr, 10),
	};
}

// =============================================================================
// Timing
// =============================================================================

/**
 * Measure execution time of an async function
 */
export async function withTiming<T>(
	fn: () => Promise<T>,
): Promise<{ result: T; durationMs: number }> {
	const start = Date.now();
	const result = await fn();
	const durationMs = Date.now() - start;
	return { result, durationMs };
}

/**
 * Create a timer for manual duration tracking
 */
export function createTimer(): { elapsed: () => number; reset: () => void } {
	let start = Date.now();
	return {
		elapsed: () => Date.now() - start,
		reset: () => {
			start = Date.now();
		},
	};
}

// =============================================================================
// Retry Logic
// =============================================================================

/**
 * Options for retry logic
 */
export interface RetryOptions {
	readonly maxRetries?: number;
	readonly baseDelayMs?: number;
	readonly maxDelayMs?: number;
	readonly shouldRetry?: (error: unknown) => boolean;
}

/**
 * Default retry options
 */
const DEFAULT_RETRY_OPTIONS: Required<RetryOptions> = {
	maxRetries: 3,
	baseDelayMs: 1000,
	maxDelayMs: 30000,
	shouldRetry: () => true,
};

/**
 * Execute a function with retry logic
 */
export async function withRetry<T>(fn: () => Promise<T>, options?: RetryOptions): Promise<T> {
	const opts = { ...DEFAULT_RETRY_OPTIONS, ...options };
	let lastError: unknown;

	for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
		try {
			return await fn();
		} catch (error) {
			lastError = error;

			if (attempt === opts.maxRetries || !opts.shouldRetry(error)) {
				throw error;
			}

			// Exponential backoff with jitter
			const delay = Math.min(
				opts.baseDelayMs * 2 ** attempt + Math.random() * 1000,
				opts.maxDelayMs,
			);

			await sleep(delay);
		}
	}

	throw lastError;
}

/**
 * Sleep for a given number of milliseconds
 */
export function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

// =============================================================================
// Progress Tracking
// =============================================================================

/**
 * Progress tracker for pipeline operations
 */
export interface ProgressTracker {
	readonly total: number;
	processed: number;
	readonly onProgress?: (current: number, total: number) => void;
}

/**
 * Create a progress tracker
 */
export function createProgressTracker(
	total: number,
	onProgress?: (current: number, total: number) => void,
): ProgressTracker {
	const tracker: ProgressTracker = {
		total,
		processed: 0,
	};
	if (onProgress !== undefined) {
		return { ...tracker, onProgress };
	}
	return tracker;
}

/**
 * Update progress tracker
 */
export function updateProgress(tracker: ProgressTracker, count: number): void {
	tracker.processed += count;
	if (tracker.onProgress !== undefined) {
		tracker.onProgress(tracker.processed, tracker.total);
	}
}
