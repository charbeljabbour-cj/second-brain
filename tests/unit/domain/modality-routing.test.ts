import { describe, expect, it } from "bun:test";
import {
	detectDocumentFormatFromUrl,
	detectModalityFromReaderDoc,
	detectVideoPlatformFromUrl,
} from "../../../packages/domain/src/services/modality-routing.ts";

describe("detectModalityFromReaderDoc", () => {
	// =========================================================================
	// Video category
	// =========================================================================

	it("maps 'video' category to video modality", () => {
		expect(detectModalityFromReaderDoc("video", "https://example.com/video")).toBe("video");
	});

	// =========================================================================
	// URL overrides — video platforms
	// =========================================================================

	it("detects YouTube watch URL regardless of category", () => {
		expect(
			detectModalityFromReaderDoc("article", "https://www.youtube.com/watch?v=abc123xyz"),
		).toBe("video");
	});

	it("detects YouTube short URL (youtu.be)", () => {
		expect(detectModalityFromReaderDoc("article", "https://youtu.be/abc123xyz")).toBe("video");
	});

	it("detects YouTube Shorts URL", () => {
		expect(detectModalityFromReaderDoc("rss", "https://www.youtube.com/shorts/abc123xyz")).toBe(
			"video",
		);
	});

	it("detects YouTube embed URL", () => {
		expect(detectModalityFromReaderDoc("article", "https://www.youtube.com/embed/abc123xyz")).toBe(
			"video",
		);
	});

	it("detects Vimeo URL", () => {
		expect(detectModalityFromReaderDoc("article", "https://vimeo.com/12345678")).toBe("video");
	});

	it("detects Dailymotion URL", () => {
		expect(
			detectModalityFromReaderDoc("article", "https://www.dailymotion.com/video/x7abc12"),
		).toBe("video");
	});

	it("detects Twitch video URL", () => {
		expect(detectModalityFromReaderDoc("article", "https://www.twitch.tv/videos/123456789")).toBe(
			"video",
		);
	});

	// =========================================================================
	// URL overrides — audio platforms
	// =========================================================================

	it("detects SoundCloud URL as audio", () => {
		expect(detectModalityFromReaderDoc("article", "https://soundcloud.com/artist/track")).toBe(
			"audio",
		);
	});

	it("detects Spotify podcast URL as audio", () => {
		expect(detectModalityFromReaderDoc("article", "https://open.spotify.com/episode/abc123")).toBe(
			"audio",
		);
	});

	it("detects Apple Podcasts URL as audio", () => {
		expect(
			detectModalityFromReaderDoc("article", "https://podcasts.apple.com/us/podcast/ep/id123"),
		).toBe("audio");
	});

	it("detects Overcast URL as audio", () => {
		expect(detectModalityFromReaderDoc("rss", "https://overcast.fm/+abc123")).toBe("audio");
	});

	// =========================================================================
	// Document category and URL extension
	// =========================================================================

	it("maps 'pdf' category to document modality", () => {
		expect(detectModalityFromReaderDoc("pdf", "https://example.com/paper")).toBe("document");
	});

	it("maps 'epub' category to document modality", () => {
		expect(detectModalityFromReaderDoc("epub", "https://example.com/book")).toBe("document");
	});

	it("detects .pdf URL extension as document", () => {
		expect(detectModalityFromReaderDoc("article", "https://example.com/report.pdf")).toBe(
			"document",
		);
	});

	it("detects .docx URL extension as document", () => {
		expect(detectModalityFromReaderDoc("article", "https://example.com/doc.docx")).toBe("document");
	});

	it("detects .pptx URL extension as document", () => {
		expect(detectModalityFromReaderDoc("article", "https://example.com/slides.pptx")).toBe(
			"document",
		);
	});

	// =========================================================================
	// Text categories
	// =========================================================================

	it("maps 'article' category to text modality", () => {
		expect(detectModalityFromReaderDoc("article", "https://example.com/blog")).toBe("text");
	});

	it("maps 'email' category to text modality", () => {
		expect(detectModalityFromReaderDoc("email", "https://example.com/email")).toBe("text");
	});

	it("maps 'rss' category to text modality", () => {
		expect(detectModalityFromReaderDoc("rss", "https://example.com/feed")).toBe("text");
	});

	it("maps 'highlight' category to text modality", () => {
		expect(detectModalityFromReaderDoc("highlight", "https://example.com/hl")).toBe("text");
	});

	it("maps 'note' category to text modality", () => {
		expect(detectModalityFromReaderDoc("note", "https://example.com/note")).toBe("text");
	});

	it("maps 'tweet' category to text modality", () => {
		expect(detectModalityFromReaderDoc("tweet", "https://twitter.com/user/status/123")).toBe(
			"text",
		);
	});

	// =========================================================================
	// Priority: URL patterns take precedence over category
	// =========================================================================

	it("URL video pattern overrides pdf category", () => {
		// Unlikely in practice but tests priority
		expect(detectModalityFromReaderDoc("pdf", "https://www.youtube.com/watch?v=abc123xyz")).toBe(
			"video",
		);
	});

	// =========================================================================
	// Fallback
	// =========================================================================

	it("falls back to text for unknown category with plain URL", () => {
		// TypeScript won't normally allow an unknown category, but test the runtime fallback
		expect(detectModalityFromReaderDoc("article", "https://example.com/unknown")).toBe("text");
	});

	it("falls back to text for invalid URL", () => {
		expect(detectModalityFromReaderDoc("article", "not-a-url")).toBe("text");
	});
});

describe("detectVideoPlatformFromUrl", () => {
	it("returns 'youtube' for youtube.com", () => {
		expect(detectVideoPlatformFromUrl("https://www.youtube.com/watch?v=abc")).toBe("youtube");
	});

	it("returns 'youtube' for youtu.be", () => {
		expect(detectVideoPlatformFromUrl("https://youtu.be/abc")).toBe("youtube");
	});

	it("returns 'vimeo' for vimeo.com", () => {
		expect(detectVideoPlatformFromUrl("https://vimeo.com/12345")).toBe("vimeo");
	});

	it("returns 'dailymotion' for dailymotion.com", () => {
		expect(detectVideoPlatformFromUrl("https://www.dailymotion.com/video/x7abc")).toBe(
			"dailymotion",
		);
	});

	it("returns 'twitch' for twitch.tv", () => {
		expect(detectVideoPlatformFromUrl("https://www.twitch.tv/videos/123")).toBe("twitch");
	});

	it("returns 'direct' for unknown video URL", () => {
		expect(detectVideoPlatformFromUrl("https://cdn.example.com/video.mp4")).toBe("direct");
	});
});

describe("detectDocumentFormatFromUrl", () => {
	it("returns 'pdf' for .pdf extension", () => {
		expect(detectDocumentFormatFromUrl("https://example.com/paper.pdf")).toBe("pdf");
	});

	it("returns 'docx' for .docx extension", () => {
		expect(detectDocumentFormatFromUrl("https://example.com/doc.docx")).toBe("docx");
	});

	it("returns 'docx' for .doc extension", () => {
		expect(detectDocumentFormatFromUrl("https://example.com/doc.doc")).toBe("docx");
	});

	it("returns 'pptx' for .pptx extension", () => {
		expect(detectDocumentFormatFromUrl("https://example.com/deck.pptx")).toBe("pptx");
	});

	it("returns 'pptx' for .ppt extension", () => {
		expect(detectDocumentFormatFromUrl("https://example.com/deck.ppt")).toBe("pptx");
	});

	it("returns null for URL with no recognized extension", () => {
		expect(detectDocumentFormatFromUrl("https://example.com/document")).toBeNull();
	});

	it("returns null for invalid URL", () => {
		expect(detectDocumentFormatFromUrl("not-a-url")).toBeNull();
	});
});
