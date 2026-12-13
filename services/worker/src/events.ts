/**
 * Worker Event Utilities
 *
 * Helper functions for creating and handling events in the worker service.
 */

// =============================================================================
// Event Metadata
// =============================================================================

/**
 * Event metadata included in all events
 */
export interface EventMetadata {
	readonly correlationId: string;
	readonly source: string;
	readonly timestamp: string;
}

/**
 * Create event metadata
 */
export function createEventMetadata(source: string, correlationId?: string): EventMetadata {
	return {
		correlationId: correlationId ?? generateCorrelationId(),
		source,
		timestamp: new Date().toISOString(),
	};
}

/**
 * Generate a correlation ID (UUID v4)
 */
export function generateCorrelationId(): string {
	return crypto.randomUUID();
}

// =============================================================================
// Event Types
// =============================================================================

/**
 * Index requested event data
 */
export interface IndexRequestedData {
	readonly documentId: string;
	readonly scope: "raw" | "curated";
	readonly force?: boolean;
	readonly readerFinalTag?: string;
	readonly metadata: EventMetadata;
}

/**
 * Index completed event data
 */
export interface IndexCompletedData {
	readonly documentId: string;
	readonly scope: "raw" | "curated";
	readonly chunkCount: number;
	readonly highlightCount: number;
	readonly conceptCount: number;
	readonly readerFinalTag?: string;
	readonly metadata: EventMetadata;
}
