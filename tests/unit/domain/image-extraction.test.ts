import { describe, expect, it } from "bun:test";
import { extractImagesFromHtml } from "../../../packages/domain/src/services/image-extraction.ts";

// =============================================================================
// Empty / null input
// =============================================================================

describe("extractImagesFromHtml — empty input", () => {
	it("returns empty array for empty string", () => {
		expect(extractImagesFromHtml("")).toEqual([]);
	});

	it("returns empty array for whitespace-only string", () => {
		expect(extractImagesFromHtml("   \n\t  ")).toEqual([]);
	});

	it("returns empty array for HTML with no images", () => {
		expect(extractImagesFromHtml("<p>Hello world</p>")).toEqual([]);
	});
});

// =============================================================================
// Basic extraction
// =============================================================================

describe("extractImagesFromHtml — basic extraction", () => {
	it("extracts a simple image with src and alt", () => {
		const html = `<p>Context paragraph here.</p><img src="https://example.com/photo.jpg" alt="A nice photo">`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.url).toBe("https://example.com/photo.jpg");
		expect(result[0]?.altText).toBe("A nice photo");
	});

	it("extracts a self-closing img tag", () => {
		const html = `<p>Some context here.</p><img src="https://example.com/image.png" alt="Image" />`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.url).toBe("https://example.com/image.png");
	});

	it("extracts multiple images", () => {
		const html = `
			<p>First image context.</p>
			<img src="https://example.com/a.jpg" alt="Image A">
			<p>Second image context.</p>
			<img src="https://example.com/b.jpg" alt="Image B">
		`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(2);
		expect(result[0]?.url).toBe("https://example.com/a.jpg");
		expect(result[1]?.url).toBe("https://example.com/b.jpg");
	});

	it("sets altText to null when alt attribute is absent", () => {
		const html = `<p>Context paragraph here.</p><img src="https://example.com/noalt.jpg">`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.altText).toBeNull();
	});

	it("sets altText to null when alt is empty string", () => {
		const html = `<p>Context paragraph here.</p><img src="https://example.com/emptyalt.jpg" alt="">`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.altText).toBeNull();
	});

	it("handles single-quoted attribute values", () => {
		const html = `<p>Context here.</p><img src='https://example.com/single.jpg' alt='Single quotes'>`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.url).toBe("https://example.com/single.jpg");
		expect(result[0]?.altText).toBe("Single quotes");
	});
});

// =============================================================================
// Filtering — tracking pixels and data URIs
// =============================================================================

describe("extractImagesFromHtml — filtering", () => {
	it("skips data URI images", () => {
		const html = `<p>Context.</p><img src="data:image/png;base64,iVBORw0KGgoAAAANS" alt="Inline">`;
		expect(extractImagesFromHtml(html)).toHaveLength(0);
	});

	it("skips URLs with tracking pixel patterns", () => {
		const trackingUrls = [
			"https://example.com/tracking.gif",
			"https://example.com/pixel.gif",
			"https://example.com/beacon.png",
			"https://example.com/1x1.gif",
			"https://example.com/spacer.gif",
		];
		for (const url of trackingUrls) {
			const html = `<img src="${url}" alt="tracking">`;
			expect(extractImagesFromHtml(html)).toHaveLength(0);
		}
	});

	it("skips .ico files", () => {
		const html = `<p>Context.</p><img src="https://example.com/favicon.ico" alt="favicon">`;
		expect(extractImagesFromHtml(html)).toHaveLength(0);
	});

	it("skips .svg files", () => {
		const html = `<p>Context.</p><img src="https://example.com/icon.svg" alt="icon">`;
		expect(extractImagesFromHtml(html)).toHaveLength(0);
	});

	it("skips known CDN tracking domains", () => {
		const html = `<img src="https://pixel.quantserve.com/pixel.gif" alt="">`;
		expect(extractImagesFromHtml(html)).toHaveLength(0);
	});

	it("skips URLs that are too short", () => {
		const html = `<p>Context.</p><img src="x.jpg" alt="Short URL">`;
		expect(extractImagesFromHtml(html)).toHaveLength(0);
	});

	it("skips images with no src", () => {
		const html = `<p>Context.</p><img alt="No source">`;
		expect(extractImagesFromHtml(html)).toHaveLength(0);
	});

	it("skips images without alt AND without nearby context", () => {
		// No surrounding paragraph, no alt → skip as likely decorative
		const html = `<img src="https://example.com/isolated.jpg">`;
		expect(extractImagesFromHtml(html)).toHaveLength(0);
	});

	it("keeps images with alt text even if no nearby context", () => {
		const html = `<img src="https://example.com/image.jpg" alt="Meaningful alt text">`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.altText).toBe("Meaningful alt text");
	});
});

// =============================================================================
// Decorative alt text patterns
// =============================================================================

describe("extractImagesFromHtml — decorative alt text", () => {
	it("nullifies decorative alt text: 'decorative'", () => {
		const html = `<p>Context paragraph here.</p><img src="https://example.com/img.jpg" alt="decorative">`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.altText).toBeNull();
	});

	it("nullifies decorative alt text: 'spacer'", () => {
		const html = `<p>Context here.</p><img src="https://example.com/img.jpg" alt="spacer">`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.altText).toBeNull();
	});

	it("nullifies decorative alt text: 'logo' (case-insensitive)", () => {
		const html = `<p>Context here.</p><img src="https://example.com/img.jpg" alt="Logo">`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.altText).toBeNull();
	});

	it("preserves meaningful alt text that happens to contain 'logo'", () => {
		const html = `<p>Context here.</p><img src="https://example.com/img.jpg" alt="Company logo redesign 2024">`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		// "Company logo redesign 2024" doesn't match the exact pattern /^logo$/i so it's kept
		expect(result[0]?.altText).toBe("Company logo redesign 2024");
	});
});

// =============================================================================
// Deduplication
// =============================================================================

describe("extractImagesFromHtml — deduplication", () => {
	it("deduplicates images with the same URL", () => {
		const html = `
			<p>Context A.</p>
			<img src="https://example.com/same.jpg" alt="First mention">
			<p>Context B.</p>
			<img src="https://example.com/same.jpg" alt="Second mention">
		`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		// First occurrence is kept
		expect(result[0]?.altText).toBe("First mention");
	});

	it("keeps images with distinct URLs", () => {
		const html = `
			<p>Context A.</p>
			<img src="https://example.com/a.jpg" alt="Image A">
			<p>Context B.</p>
			<img src="https://example.com/b.jpg" alt="Image B">
		`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(2);
	});
});

// =============================================================================
// Nearby text context — figcaption
// =============================================================================

describe("extractImagesFromHtml — figcaption context", () => {
	it("extracts figcaption as nearbyText", () => {
		const html = `
			<figure>
				<img src="https://example.com/chart.png" alt="Chart">
				<figcaption>Figure 1: Revenue growth over 5 years</figcaption>
			</figure>
		`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.nearbyText).toBe("Figure 1: Revenue growth over 5 years");
	});

	it("strips HTML tags from figcaption", () => {
		const html = `
			<figure>
				<img src="https://example.com/photo.jpg" alt="Photo">
				<figcaption><strong>Bold caption</strong> with <em>emphasis</em></figcaption>
			</figure>
		`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.nearbyText).toBe("Bold caption with emphasis");
	});
});

// =============================================================================
// Nearby text context — paragraph
// =============================================================================

describe("extractImagesFromHtml — paragraph context", () => {
	it("extracts nearby paragraph text as context", () => {
		const html = `
			<p>This paragraph describes the diagram below showing system architecture.</p>
			<img src="https://example.com/diagram.png" alt="Architecture diagram">
		`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.nearbyText).toContain("system architecture");
	});

	it("sets nearbyText to null if no context is within 500 chars", () => {
		// Image with alt (so it won't be skipped) but no nearby context
		const longGap = "x".repeat(1000);
		const html = `<p>Far away paragraph.</p>${longGap}<img src="https://example.com/img.jpg" alt="Isolated image">`;
		const result = extractImagesFromHtml(html);
		// Image has alt so it won't be filtered out, but nearbyText may be null if
		// no context is within the 500-char search radius
		expect(result).toHaveLength(1);
		// The paragraph is more than 500 chars away, so nearbyText should be null
		expect(result[0]?.nearbyText).toBeNull();
	});

	it("strips HTML tags from paragraph context", () => {
		const html = `
			<p>This is a <strong>bold</strong> and <a href="#">linked</a> paragraph.</p>
			<img src="https://example.com/img.jpg" alt="Image with HTML context">
		`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.nearbyText).toBe("This is a bold and linked paragraph.");
	});
});

// =============================================================================
// Malformed HTML
// =============================================================================

describe("extractImagesFromHtml — malformed HTML", () => {
	it("handles unclosed img tags", () => {
		const html = `<p>Context.</p><img src="https://example.com/unclosed.jpg" alt="Unclosed"`;
		// Should not throw; returns empty since the tag isn't properly formed
		expect(() => extractImagesFromHtml(html)).not.toThrow();
	});

	it("handles img tags with extra whitespace in attributes", () => {
		const html = `<p>Context.</p><img  src = "https://example.com/spaced.jpg"  alt = "Spaced attrs"  >`;
		// The regex requires src=["'] so this may not match — that's acceptable
		expect(() => extractImagesFromHtml(html)).not.toThrow();
	});

	it("handles deeply nested HTML without crashing", () => {
		const html = `
			<article>
				<section>
					<div class="content">
						<p>Deep paragraph context here.</p>
						<img src="https://example.com/deep.jpg" alt="Deep image">
					</div>
				</section>
			</article>
		`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.url).toBe("https://example.com/deep.jpg");
	});
});

// =============================================================================
// Real-world-ish article HTML
// =============================================================================

describe("extractImagesFromHtml — realistic article HTML", () => {
	it("extracts content images and skips tracking pixels from a realistic article", () => {
		const html = `
			<article>
				<h1>Understanding Neural Networks</h1>
				<p>Neural networks are computational models inspired by the human brain.</p>

				<figure>
					<img src="https://cdn.example.com/neural-net-diagram.png" alt="Neural network architecture">
					<figcaption>Figure 1: A simple feedforward neural network with 3 layers</figcaption>
				</figure>

				<p>The above diagram illustrates how neurons connect across layers.</p>

				<img src="https://example.com/backprop.jpg" alt="Backpropagation algorithm">

				<p>Backpropagation is the key algorithm for training neural networks.</p>

				<!-- Tracking pixel -->
				<img src="https://analytics.example.com/pixel.gif" alt="" width="1" height="1">

				<!-- Data URI icon -->
				<img src="data:image/png;base64,ABC123" alt="icon">
			</article>
		`;

		const result = extractImagesFromHtml(html);

		// Should get the diagram and backprop image, not the tracking pixel or data URI
		const urls = result.map((img) => img.url);
		expect(urls).toContain("https://cdn.example.com/neural-net-diagram.png");
		expect(urls).toContain("https://example.com/backprop.jpg");
		expect(urls).not.toContain("https://analytics.example.com/pixel.gif");

		// Neural network diagram should have some nearbyText (nearest paragraph or figcaption)
		const diagram = result.find((img) => img.url.includes("neural-net-diagram"));
		expect(diagram?.nearbyText).not.toBeNull();
	});

	it("uses figcaption when it is the only context near the image", () => {
		// No paragraphs near the image — only a figcaption
		const html = `
			<figure>
				<img src="https://cdn.example.com/chart.png" alt="Revenue chart">
				<figcaption>Figure 2: Annual revenue growth 2020-2024</figcaption>
			</figure>
		`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(1);
		expect(result[0]?.nearbyText).toContain("Annual revenue growth");
	});

	it("preserves document order of extracted images", () => {
		const html = `
			<p>First context.</p>
			<img src="https://example.com/first.jpg" alt="First">
			<p>Second context.</p>
			<img src="https://example.com/second.jpg" alt="Second">
			<p>Third context.</p>
			<img src="https://example.com/third.jpg" alt="Third">
		`;
		const result = extractImagesFromHtml(html);
		expect(result).toHaveLength(3);
		expect(result[0]?.url).toContain("first");
		expect(result[1]?.url).toContain("second");
		expect(result[2]?.url).toContain("third");
	});
});
