/**
 * Embedded Image Extraction
 *
 * Pure domain functions for extracting embedded images from HTML content.
 * Used during Reader sync to find images within articles/emails so they
 * can be processed through the Gemini Vision + Cohere Embed pipeline.
 *
 * Intentionally dependency-free (no cheerio, no DOM parser) to keep
 * the domain layer pure. Uses regex-based extraction which is sufficient
 * for the structured HTML that Readwise Reader provides.
 */

// =============================================================================
// Types
// =============================================================================

/**
 * An image embedded within an HTML document
 */
export interface EmbeddedImage {
	/** Absolute URL of the image */
	readonly url: string;
	/** Alt text attribute, if present */
	readonly altText: string | null;
	/** Nearby text context (figure caption or enclosing paragraph) */
	readonly nearbyText: string | null;
}

// =============================================================================
// Filters
// =============================================================================

/** Minimum meaningful image URL length */
const MIN_URL_LENGTH = 10;

/** Data URI prefix — skip inline base64 images */
const DATA_URI_PREFIX = "data:";

/**
 * Common tracking pixel / icon URL patterns to skip.
 * These are typically 1x1 pixels, favicons, or tiny UI icons.
 */
const SKIP_URL_PATTERNS: readonly RegExp[] = [
	/\/(tracking|pixel|beacon|1x1|spacer)\./i,
	/\.(ico|svg)(\?|$)/i,
	/width=["']?1["']?/i,
	/height=["']?1["']?/i,
	// Common CDN tracking patterns
	/pixel\.quantserve\.com/i,
	/bat\.bing\.com/i,
	/analytics\./i,
];

/**
 * Common decorative image alt text patterns — skip these as they add no value.
 */
const DECORATIVE_ALT_PATTERNS: readonly RegExp[] = [
	/^(decorative|spacer|divider|separator|banner|logo|icon|avatar|profile|photo)$/i,
];

// =============================================================================
// Regex Patterns
// =============================================================================

/**
 * Match <img ...> tags (including self-closing).
 * Group 1: all attributes inside the tag.
 */
const IMG_TAG_PATTERN = /<img\b([^>]*?)(?:\/>|>)/gi;

/**
 * Extract src attribute value from img attributes string.
 * Handles both single and double quotes.
 */
const SRC_PATTERN = /\bsrc=["']([^"']+)["']/i;

/**
 * Extract alt attribute value from img attributes string.
 */
const ALT_PATTERN = /\balt=["']([^"']*?)["']/i;

/**
 * Match <figcaption>...</figcaption> blocks.
 * Group 1: caption text content.
 */
const FIGCAPTION_PATTERN = /<figcaption[^>]*>([\s\S]*?)<\/figcaption>/gi;

/**
 * Match <p>...</p> paragraphs (non-greedy).
 * Group 1: paragraph HTML content.
 */
const PARAGRAPH_PATTERN = /<p[^>]*>([\s\S]*?)<\/p>/gi;

/**
 * Strip all HTML tags from a string.
 */
function stripTags(html: string): string {
	return html
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

// =============================================================================
// Context Extraction
// =============================================================================

/**
 * Build a map from approximate position in HTML to nearby text context.
 * Extracts figcaptions (highest priority) and paragraph text as fallback.
 */
function buildContextMap(html: string): Map<number, string> {
	const map = new Map<number, string>();

	// Figcaptions: tied to images they immediately follow
	let match: RegExpExecArray | null;
	const figcaptionRe = new RegExp(FIGCAPTION_PATTERN.source, "gi");
	match = figcaptionRe.exec(html);
	while (match !== null) {
		const text = stripTags(match[1] ?? "");
		if (text.length > 0) {
			map.set(match.index, text);
		}
		match = figcaptionRe.exec(html);
	}

	// Paragraphs: used when no figcaption is adjacent
	const paragraphRe = new RegExp(PARAGRAPH_PATTERN.source, "gi");
	match = paragraphRe.exec(html);
	while (match !== null) {
		const text = stripTags(match[1] ?? "");
		if (text.length > 5) {
			map.set(match.index, text);
		}
		match = paragraphRe.exec(html);
	}

	return map;
}

/**
 * Find the nearest context text to a given position in the HTML.
 * Looks within ±500 chars of the image position for the closest context entry.
 */
function findNearbyText(position: number, contextMap: Map<number, string>): string | null {
	const SEARCH_RADIUS = 500;
	let bestText: string | null = null;
	let bestDistance = SEARCH_RADIUS + 1;

	for (const [pos, text] of contextMap) {
		const distance = Math.abs(pos - position);
		if (distance < bestDistance) {
			bestDistance = distance;
			bestText = text;
		}
	}

	return bestText;
}

// =============================================================================
// Main Extraction Function
// =============================================================================

/**
 * Extract embedded images from HTML content.
 *
 * Returns a deduplicated list of meaningful images found in the HTML, with
 * their URLs, alt text, and nearby context text. Tracking pixels, data URIs,
 * and decorative images are filtered out.
 *
 * @param html - Raw HTML content from Readwise Reader
 * @returns Array of embedded images, in document order
 */
export function extractImagesFromHtml(html: string): readonly EmbeddedImage[] {
	if (!html || html.trim().length === 0) return [];

	const contextMap = buildContextMap(html);
	const seen = new Set<string>();
	const images: EmbeddedImage[] = [];

	for (const match of html.matchAll(IMG_TAG_PATTERN)) {
		const attrs = match[1] ?? "";
		const position = match.index;

		// Extract src
		const srcMatch = SRC_PATTERN.exec(attrs);
		if (srcMatch === null) continue;
		const url = (srcMatch[1] ?? "").trim();

		// Basic validity checks
		if (url.length < MIN_URL_LENGTH) continue;
		if (url.startsWith(DATA_URI_PREFIX)) continue;

		// Skip tracking / icon patterns
		let skip = false;
		for (const pattern of SKIP_URL_PATTERNS) {
			if (pattern.test(url)) {
				skip = true;
				break;
			}
		}
		if (skip) continue;

		// Deduplicate by URL
		if (seen.has(url)) continue;
		seen.add(url);

		// Extract alt text
		const altMatch = ALT_PATTERN.exec(attrs);
		let altText: string | null = altMatch ? (altMatch[1] ?? "").trim() : null;

		// Skip purely decorative images with no meaningful alt
		if (altText !== null && altText.length > 0) {
			let isDecorative = false;
			for (const pattern of DECORATIVE_ALT_PATTERNS) {
				if (pattern.test(altText)) {
					isDecorative = true;
					break;
				}
			}
			if (isDecorative) altText = null;
		}

		// An image with no src, no alt, and no context is likely decorative — skip
		const nearbyText = findNearbyText(position, contextMap);
		if ((altText === null || altText.length === 0) && nearbyText === null) {
			continue;
		}

		images.push({
			url,
			altText: altText && altText.length > 0 ? altText : null,
			nearbyText,
		});
	}

	return images;
}
