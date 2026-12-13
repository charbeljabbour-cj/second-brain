/**
 * Event Schema Tests
 *
 * Tests for event creation and metadata generation.
 */

import { describe, expect, test } from "bun:test";
import { createEventMetadata } from "../inngest/events.ts";

// =============================================================================
// Event Metadata Tests
// =============================================================================

describe("createEventMetadata", () => {
	test("creates metadata with source", () => {
		const metadata = createEventMetadata("api");

		expect(metadata.source).toBe("api");
		expect(metadata.correlationId).toBeDefined();
		expect(metadata.correlationId).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
		);
		expect(metadata.timestamp).toBeDefined();
	});

	test("creates metadata with provided correlationId", () => {
		const correlationId = "corr_test_123";
		const metadata = createEventMetadata("workflow", correlationId);

		expect(metadata.correlationId).toBe(correlationId);
		expect(metadata.source).toBe("workflow");
	});

	test("generates unique correlationIds", () => {
		const metadata1 = createEventMetadata("bot");
		const metadata2 = createEventMetadata("bot");

		expect(metadata1.correlationId).not.toBe(metadata2.correlationId);
	});

	test("includes valid ISO timestamp", () => {
		const metadata = createEventMetadata("api");

		// Should be a valid ISO date string
		const parsed = new Date(metadata.timestamp);
		expect(parsed.toString()).not.toBe("Invalid Date");

		// Should be recent (within last minute)
		const now = Date.now();
		const metadataTime = parsed.getTime();
		expect(now - metadataTime).toBeLessThan(60000);
	});

	test("correlationId format is consistent", () => {
		const metadata = createEventMetadata("test");

		expect(metadata.correlationId).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
		);
	});
});

// =============================================================================
// Event Type Validation Tests
// =============================================================================

describe("Event types", () => {
	test("SyncTriggeredData structure is valid", () => {
		const data = {
			locations: ["new", "later"] as const,
			updatedAfter: new Date().toISOString(),
			triggeredBy: "user_123",
			metadata: createEventMetadata("bot"),
		};

		expect(data.locations).toHaveLength(2);
		expect(data.metadata.source).toBe("bot");
	});

	test("DocumentIngestedData structure is valid", () => {
		const data = {
			documentId: "doc_123",
			title: "Test Document",
			category: "article" as const,
			location: "new" as const,
			wordCount: 1500,
			source: "reader" as const,
			metadata: createEventMetadata("workflow"),
		};

		expect(data.documentId).toBe("doc_123");
		expect(data.source).toBe("reader");
	});

	test("ProposalRequestedData structure is valid", () => {
		const data = {
			documentId: "doc_123",
			force: true,
			metadata: createEventMetadata("api"),
		};

		expect(data.documentId).toBe("doc_123");
		expect(data.force).toBe(true);
	});

	test("CanonicalizationNeededData structure is valid", () => {
		const data = {
			conceptId: "concept_123",
			conceptName: "Machine Learning",
			conceptSource: "llm_extracted" as const,
			matchCandidates: [
				{
					conceptId: "concept_456",
					conceptName: "ML",
					similarityScore: 0.85,
				},
				{
					conceptId: "concept_789",
					conceptName: "Deep Learning",
					similarityScore: 0.65,
				},
			],
			sourceDocumentId: "doc_123",
			metadata: createEventMetadata("workflow"),
		};

		expect(data.matchCandidates).toHaveLength(2);
		expect(data.matchCandidates[0]?.similarityScore).toBe(0.85);
	});

	test("ReminderData structure is valid", () => {
		const data = {
			userId: "user_123",
			reminderType: "pending_reviews" as const,
			itemCount: 5,
			metadata: createEventMetadata("workflow"),
		};

		expect(data.reminderType).toBe("pending_reviews");
		expect(data.itemCount).toBe(5);
	});
});
