/**
 * Modality Routing
 *
 * Pure domain functions for detecting content modality from Readwise Reader
 * document metadata (category + URL). Used during Reader sync to route documents
 * to the correct multimodal processing pipeline.
 *
 * Priority order:
 *   1. URL patterns (e.g. youtube.com URL overrides "article" category)
 *   2. DocCategory (e.g. "pdf" → document, "video" → video)
 *   3. URL file extension (e.g. .pdf in URL)
 *   4. Fallback → text
 */

import type { DocCategory } from "../enums/index.ts";
import type { Modality } from "../enums/index.ts";

// =============================================================================
// URL Pattern Detection
// =============================================================================

/** Video platform URL patterns — matches common video hosting domains */
const VIDEO_URL_PATTERNS: readonly RegExp[] = [
	/(?:youtube\.com\/(?:watch|embed|shorts)|youtu\.be\/)/i,
	/(?:vimeo\.com\/\d+)/i,
	/(?:dailymotion\.com\/video\/)/i,
	/(?:twitch\.tv\/videos\/)/i,
];

/** Audio platform URL patterns */
const AUDIO_URL_PATTERNS: readonly RegExp[] = [
	/(?:soundcloud\.com\/)/i,
	/(?:open\.spotify\.com\/episode\/)/i,
	/(?:podcasts\.apple\.com\/)/i,
	/(?:overcast\.fm\/)/i,
];

/** Document file extension patterns in URLs */
const DOCUMENT_EXTENSIONS = new Set(["pdf", "docx", "doc", "pptx", "ppt", "epub"]);

/**
 * Detect whether a URL points to a video platform or video file.
 */
function isVideoUrl(url: string): boolean {
	for (const pattern of VIDEO_URL_PATTERNS) {
		if (pattern.test(url)) return true;
	}
	const ext = extractUrlExtension(url);
	return ext !== null && ["mp4", "webm", "avi", "mov", "mkv", "m4v"].includes(ext);
}

/**
 * Detect whether a URL points to an audio platform or audio file.
 */
function isAudioUrl(url: string): boolean {
	for (const pattern of AUDIO_URL_PATTERNS) {
		if (pattern.test(url)) return true;
	}
	const ext = extractUrlExtension(url);
	return ext !== null && ["mp3", "wav", "ogg", "flac", "aac", "m4a", "opus"].includes(ext);
}

/**
 * Detect whether a URL points to a document file by extension.
 */
function isDocumentUrl(url: string): boolean {
	const ext = extractUrlExtension(url);
	return ext !== null && DOCUMENT_EXTENSIONS.has(ext);
}

/**
 * Extract the file extension from a URL path (lowercase, no dot).
 * Returns null if no extension is found or URL is invalid.
 */
function extractUrlExtension(url: string): string | null {
	try {
		const pathname = new URL(url).pathname;
		const lastSegment = pathname.split("/").pop() ?? "";
		const dotIndex = lastSegment.lastIndexOf(".");
		if (dotIndex > 0) {
			return lastSegment.slice(dotIndex + 1).toLowerCase();
		}
	} catch {
		// Invalid URL
	}
	return null;
}

// =============================================================================
// Category → Modality Mapping
// =============================================================================

/**
 * Direct category-to-modality mappings.
 * Categories not listed here fall through to URL-based detection, then default to text.
 */
const CATEGORY_MODALITY_MAP: Readonly<Partial<Record<DocCategory, Modality>>> = {
	video: "video",
	pdf: "document",
	epub: "document",
};

// =============================================================================
// Public API
// =============================================================================

/**
 * Detect the processing modality for a Readwise Reader document.
 *
 * Used during sync to route each document to the correct Inngest pipeline:
 * - text   → pkm/proposal.requested  (distiller: chunk → enrich → embed)
 * - video  → pkm/video.process_requested  (TwelveLabs + Deepgram)
 * - audio  → pkm/audio.process_requested  (Deepgram)
 * - image  → pkm/image.process_requested  (Gemini Vision + Cohere)
 * - document → pkm/document.process_requested  (Reducto)
 *
 * Priority:
 *   1. URL video/audio patterns (e.g. youtube.com overrides "article" category)
 *   2. Category map (e.g. "pdf" → document, "video" → video)
 *   3. URL extension (e.g. example.com/report.pdf → document)
 *   4. Fallback → "text"
 */
export function detectModalityFromReaderDoc(category: DocCategory, url: string): Modality {
	// 1. URL patterns take highest priority — a YouTube link tagged as "article" is still a video
	if (isVideoUrl(url)) return "video";
	if (isAudioUrl(url)) return "audio";

	// 2. Category-based mapping
	const categoryModality = CATEGORY_MODALITY_MAP[category];
	if (categoryModality !== undefined) return categoryModality;

	// 3. URL extension fallback
	if (isDocumentUrl(url)) return "document";

	// 4. Default: treat as text
	return "text";
}

/**
 * Detect the video source platform from a URL.
 * Returns "direct" if no known platform is detected.
 */
export function detectVideoPlatformFromUrl(url: string): string {
	if (/youtube\.com|youtu\.be/i.test(url)) return "youtube";
	if (/vimeo\.com/i.test(url)) return "vimeo";
	if (/dailymotion\.com/i.test(url)) return "dailymotion";
	if (/twitch\.tv/i.test(url)) return "twitch";
	return "direct";
}

/**
 * Detect the document format from a URL extension.
 * Returns null if the extension is not a recognized document format.
 */
export function detectDocumentFormatFromUrl(url: string): "pdf" | "docx" | "pptx" | null {
	const ext = extractUrlExtension(url);
	if (ext === "pdf") return "pdf";
	if (ext === "docx" || ext === "doc") return "docx";
	if (ext === "pptx" || ext === "ppt") return "pptx";
	// epub is handled as "document" modality but Reducto may not support it
	return null;
}
