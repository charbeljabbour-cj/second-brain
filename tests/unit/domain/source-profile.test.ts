import { describe, expect, test } from "bun:test";
import { classifySourceProfile } from "@my-second-brain/domain";

describe("Source Profile classification", () => {
	test("classifies complete Reader articles for full synthesis", () => {
		const profile = classifySourceProfile({
			documentId: "reader-1",
			title: "A Complete Article",
			category: "article",
			modality: "text",
			url: "https://example.com/article",
			source: "example.com",
			tags: {},
			content: "Full article text",
			htmlContent: "<article>Full article text</article>",
		});

		expect(profile.origin).toBe("reader");
		expect(profile.completeness).toBe("complete");
		expect(profile.claimPolicy).toBe("full_synthesis");
		expect(profile.processingPolicy.canUseForSynthesis).toBe(true);
		expect(profile.processingPolicy.canUseForCreator).toBe(true);
		expect(profile.processingPolicy.autoRunnableGapTypes).not.toContain("fetch_reader_html");
		expect(profile.processingPolicy.autoRunnableGapTypes).toEqual([
			"rerun_embeddings",
			"rerun_enrichment",
			"rerun_graph_extraction",
			"rerun_topic_synthesis",
		]);
	});

	test("classifies Readwise book highlights as partial high-intent signal", () => {
		const profile = classifySourceProfile({
			documentId: "readwise_book_123",
			title: "A Book",
			category: "highlight",
			modality: "text",
			url: "https://readwise.io/bookreview/123",
			source: "readwise",
			tags: {},
			content: '"Important selected passage"',
		});

		expect(profile.origin).toBe("book_highlights");
		expect(profile.completeness).toBe("partial");
		expect(profile.trust).toBe("high_intent");
		expect(profile.claimPolicy).toBe("limited_synthesis");
		expect(profile.highIntentSignal).toBe(true);
		expect(profile.missingMaterial).toContain("copyrighted_full_book_text");
	});

	test("classifies an attached and processed Readwise book as a complete source", () => {
		const profile = classifySourceProfile({
			documentId: "readwise_book_123",
			title: "A Complete Book",
			category: "epub",
			modality: "text",
			url: "https://readwise.io/bookreview/123",
			source: "readwise",
			tags: {},
			content: "# A Complete Book\n\n## Chapter 1\n\nFull owned source text.",
			modalityMetadata: {
				readwiseCategory: "books",
				sourceCoverage: "full_book_source",
				bookSource: {
					fileUrl: "https://brain.example.com/uploads/book.epub",
					fileName: "book.epub",
					mimeType: "application/epub+zip",
					sizeBytes: 1024,
					format: "epub",
					status: "completed",
					uploadedAt: "2026-07-01T00:00:00.000Z",
					updatedAt: "2026-07-01T00:00:00.000Z",
					processedAt: "2026-07-01T00:00:00.000Z",
					error: null,
					chapterCount: 1,
					wordCount: 1000,
				},
			},
		});

		expect(profile.origin).toBe("book_highlights");
		expect(profile.completeness).toBe("complete");
		expect(profile.claimPolicy).toBe("full_synthesis");
		expect(profile.availableMaterial).toContain("full_source_text");
		expect(profile.missingMaterial).not.toContain("copyrighted_full_book_text");
		expect(profile.processingPolicy.canUseForCreator).toBe(true);
	});

	test("classifies podcast transcripts as transcript-only", () => {
		const profile = classifySourceProfile({
			documentId: "podcast-1",
			title: "Architecture Podcast Episode",
			category: "article",
			modality: "audio",
			url: "https://example.com/podcast.mp3",
			tags: {},
			content: "Transcript text",
		});

		expect(profile.origin).toBe("podcast");
		expect(profile.completeness).toBe("transcript_only");
		expect(profile.claimPolicy).toBe("limited_synthesis");
		expect(profile.missingMaterial).toContain("full_podcast_context");
	});

	test("classifies URL-only records as metadata-only", () => {
		const profile = classifySourceProfile({
			documentId: "metadata-1",
			title: "Saved Link",
			category: "article",
			modality: "text",
			url: "https://example.com/saved",
			tags: {},
		});

		expect(profile.completeness).toBe("metadata_only");
		expect(profile.claimPolicy).toBe("metadata_only");
		expect(profile.processingPolicy.canUseForSynthesis).toBe(false);
		expect(profile.processingPolicy.autoRunnableGapTypes).toContain("fetch_reader_html");
	});

	test("excludes private sources from creator and publishing by default", () => {
		const profile = classifySourceProfile({
			documentId: "private-1",
			title: "Private Architecture Notes",
			category: "note",
			modality: "text",
			url: "https://example.com/private",
			tags: { private: "true" },
			content: "Internal notes",
		});

		expect(profile.privateSensitive).toBe(true);
		expect(profile.processingPolicy.canUseForSynthesis).toBe(true);
		expect(profile.processingPolicy.canUseForCreator).toBe(false);
		expect(profile.processingPolicy.canUseForPublishing).toBe(false);
	});
});
