/**
 * Unit tests for the chunkDocument service.
 */

import { describe, expect, test } from "bun:test";
import {
	DEFAULT_CHUNK_OVERLAP,
	DEFAULT_CHUNK_SIZE,
	MAX_CHUNK_SIZE,
	MIN_CHUNK_SIZE,
	type TokenCounter,
	chunkDocument,
	docId,
	estimateChunkCount,
	estimateTokenCount,
	findChunkAtPosition,
	getChunksInRange,
} from "@my-second-brain/domain";
import { isErr, isOk } from "@my-second-brain/shared";

describe("Chunking Service", () => {
	const testDocId = docId("doc_123");

	describe("chunkDocument", () => {
		test("should return error for empty content", () => {
			const result = chunkDocument(testDocId, "");

			expect(isErr(result)).toBe(true);
			if (isErr(result)) {
				expect(result.error.code).toBe("EMPTY_CONTENT");
			}
		});

		test("should create single chunk for short text", () => {
			const text = "This is a short document that fits in one chunk.";
			const result = chunkDocument(testDocId, text);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.chunks).toHaveLength(1);
				expect(result.value.chunks[0]?.text).toBe(text);
				expect(result.value.chunks[0]?.index).toBe(0);
				expect(result.value.totalCharacters).toBe(text.length);
			}
		});

		test("should create multiple chunks for long text", () => {
			const paragraph = "This is a sample paragraph. ".repeat(100);
			const result = chunkDocument(testDocId, paragraph, { chunkSize: 500, overlap: 50 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.chunks.length).toBeGreaterThan(1);

				// Verify chunk indices are sequential
				for (let i = 0; i < result.value.chunks.length; i++) {
					expect(result.value.chunks[i]?.index).toBe(i);
				}

				// Verify chunks cover the text
				const firstChunk = result.value.chunks[0];
				const lastChunk = result.value.chunks[result.value.chunks.length - 1];
				expect(firstChunk?.charStart).toBe(0);
				expect(lastChunk?.charEnd).toBe(paragraph.length);
			}
		});

		test("should respect custom chunk size", () => {
			const text = "a".repeat(1000);
			const result = chunkDocument(testDocId, text, { chunkSize: 200, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				// Each chunk should stay within the token budget
				for (const chunk of result.value.chunks) {
					expect(chunk.tokenCount).toBeLessThanOrEqual(200);
					expect(estimateTokenCount(chunk.text)).toBe(chunk.tokenCount);
				}
			}
		});

		test("should use an injected token counter for chunk budgets and metadata", () => {
			const counter: TokenCounter = {
				model: "word-count-test",
				accuracy: "exact",
				count: (text) => text.trim().split(/\s+/).filter(Boolean).length,
			};
			const text = Array.from({ length: 120 }, (_, i) => `word${i}`).join(" ");
			const result = chunkDocument(testDocId, text, {
				chunkSize: 50,
				overlap: 0,
				tokenCounter: counter,
			});

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.chunks.length).toBeGreaterThan(1);
				expect(result.value.totalTokens).toBe(120);
				for (const chunk of result.value.chunks) {
					expect(chunk.tokenCount).toBeLessThanOrEqual(50);
					expect(chunk.tokenCount).toBe(counter.count(chunk.text));
				}
			}
		});

		test("should validate chunk size bounds", () => {
			// Too small
			const tooSmall = chunkDocument(testDocId, "test text", { chunkSize: 25 });
			expect(isErr(tooSmall)).toBe(true);
			if (isErr(tooSmall)) {
				expect(tooSmall.error.code).toBe("INVALID_CHUNK_OPTIONS");
			}

			// Too large
			const tooLarge = chunkDocument(testDocId, "test text", { chunkSize: 10000 });
			expect(isErr(tooLarge)).toBe(true);
			if (isErr(tooLarge)) {
				expect(tooLarge.error.code).toBe("INVALID_CHUNK_OPTIONS");
			}
		});

		test("should validate overlap bounds", () => {
			// Negative overlap
			const negative = chunkDocument(testDocId, "test text", { overlap: -1 });
			expect(isErr(negative)).toBe(true);

			// Overlap >= chunk size
			const tooLarge = chunkDocument(testDocId, "test text", { chunkSize: 200, overlap: 200 });
			expect(isErr(tooLarge)).toBe(true);
		});

		test("should preserve sentence boundaries when enabled", () => {
			// Create text long enough to be chunked with MIN_CHUNK_SIZE
			const text =
				"First sentence here with more content to extend it significantly. Second sentence follows with additional words to make it longer. Third sentence continues with even more content. Fourth sentence ends with plenty of extra text to exceed minimum chunk size.";
			const result = chunkDocument(testDocId, text, {
				chunkSize: 150,
				overlap: 20,
				preserveSentences: true,
			});

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				// Chunks should end at sentence boundaries where possible
				for (const chunk of result.value.chunks) {
					// Each chunk should contain complete sentences (ends with period)
					const trimmed = chunk.text.trim();
					if (trimmed.length > 10) {
						// Not too short
						expect(trimmed.endsWith(".") || trimmed.endsWith("!") || trimmed.endsWith("?")).toBe(
							true,
						);
					}
				}
			}
		});

		test("should preserve paragraph boundaries when enabled", () => {
			// Create paragraphs long enough to be chunked with MIN_CHUNK_SIZE
			const text = `First paragraph with plenty of content to make it substantial enough for chunking. This paragraph discusses important topics and continues for a while.

Second paragraph follows with its own significant content. This one also contains multiple sentences to ensure proper length requirements are met.

Third paragraph continues the theme with even more content. We need enough text here to ensure the chunking algorithm has something to work with.`;
			const result = chunkDocument(testDocId, text, {
				chunkSize: 50,
				overlap: 10,
				preserveParagraphs: true,
			});

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				// Should have multiple chunks
				expect(result.value.chunks.length).toBeGreaterThan(1);
			}
		});

		test("should detect section headers", () => {
			const text = `# Introduction

This is the introduction with plenty of content to make it substantial enough for proper chunking. We need enough text here to exceed the minimum chunk size requirements and ensure the algorithm works correctly.

## Methods

Here are the methods section with detailed explanations. This section also needs to be long enough to form proper chunks. We discuss various methodological approaches and implementation details that are relevant to the project.

## Results

Here are the results with comprehensive data and analysis. This final section wraps up the document with findings and conclusions that span multiple sentences to ensure adequate length for chunking purposes.`;

			const result = chunkDocument(testDocId, text, {
				chunkSize: 200,
				overlap: 30,
				includeSections: true,
			});

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.sectionsDetected).toBeGreaterThan(0);

				// Some chunks should have section context
				const chunksWithSections = result.value.chunks.filter((c) => c.section !== undefined);
				expect(chunksWithSections.length).toBeGreaterThan(0);
			}
		});

		test("should generate deterministic chunk IDs", () => {
			const text = "Test content for chunking";

			const result1 = chunkDocument(testDocId, text);
			const result2 = chunkDocument(testDocId, text);

			expect(isOk(result1)).toBe(true);
			expect(isOk(result2)).toBe(true);

			if (isOk(result1) && isOk(result2)) {
				expect(result1.value.chunks[0]?.id).toBe(result2.value.chunks[0]?.id);
			}
		});

		test("should handle overlapping chunks", () => {
			const text = "Word ".repeat(200);
			const result = chunkDocument(testDocId, text, {
				chunkSize: 200,
				overlap: 50,
			});

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				for (let i = 1; i < result.value.chunks.length; i++) {
					const prevChunk = result.value.chunks[i - 1];
					const currChunk = result.value.chunks[i];

					if (prevChunk !== undefined && currChunk !== undefined) {
						// Current chunk should start before previous ends (overlap)
						expect(currChunk.charStart).toBeLessThan(prevChunk.charEnd);
					}
				}
			}
		});
	});

	describe("estimateChunkCount", () => {
		test("should return 1 for short text", () => {
			expect(estimateChunkCount(100)).toBe(1);
			expect(estimateChunkCount(DEFAULT_CHUNK_SIZE)).toBe(1);
		});

		test("should estimate correctly for long text", () => {
			// With default chunk size 1500 and overlap 200, effective size is 1300
			// 5000 chars should need about 4 chunks
			const estimate = estimateChunkCount(5000);
			expect(estimate).toBeGreaterThanOrEqual(3);
			expect(estimate).toBeLessThanOrEqual(5);
		});

		test("should respect custom options", () => {
			const estimate = estimateChunkCount(1000, { chunkSize: 200, overlap: 0 });
			expect(estimate).toBe(2);
		});
	});

	describe("getChunksInRange", () => {
		test("should return chunks overlapping with range", () => {
			const text = "Word ".repeat(100);
			const result = chunkDocument(testDocId, text, { chunkSize: 100, overlap: 20 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				const chunks = result.value.chunks;
				const inRange = getChunksInRange(chunks, 50, 150);

				expect(inRange.length).toBeGreaterThan(0);

				// All returned chunks should overlap with the range
				for (const chunk of inRange) {
					expect(chunk.charStart < 150 && chunk.charEnd > 50).toBe(true);
				}
			}
		});

		test("should return empty for non-overlapping range", () => {
			const text = "Test";
			const result = chunkDocument(testDocId, text);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				const inRange = getChunksInRange(result.value.chunks, 1000, 2000);
				expect(inRange).toHaveLength(0);
			}
		});
	});

	describe("findChunkAtPosition", () => {
		test("should find chunk containing position", () => {
			const text = "Word ".repeat(100);
			const result = chunkDocument(testDocId, text, { chunkSize: 100, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				const chunk = findChunkAtPosition(result.value.chunks, 50);

				expect(chunk).toBeDefined();
				if (chunk !== undefined) {
					expect(chunk.charStart).toBeLessThanOrEqual(50);
					expect(chunk.charEnd).toBeGreaterThan(50);
				}
			}
		});

		test("should return undefined for position outside chunks", () => {
			const text = "Test";
			const result = chunkDocument(testDocId, text);

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				const chunk = findChunkAtPosition(result.value.chunks, 1000);
				expect(chunk).toBeUndefined();
			}
		});
	});

	describe("Constants", () => {
		test("should have reasonable defaults", () => {
			expect(DEFAULT_CHUNK_SIZE).toBe(400);
			expect(DEFAULT_CHUNK_OVERLAP).toBe(60);
			expect(MAX_CHUNK_SIZE).toBe(2000);
			expect(MIN_CHUNK_SIZE).toBe(50);
		});
	});

	// =========================================================================
	// Structure-Aware Chunking Tests
	// =========================================================================

	describe("Structure-aware chunking: tables", () => {
		test("should keep a small table as a single atomic chunk", () => {
			const table = ["| Name | Age |", "| --- | --- |", "| Alice | 30 |", "| Bob | 25 |"].join(
				"\n",
			);

			const text = `Some intro text.\n\n${table}\n\nSome outro text.`;
			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				// The table should appear fully within a single chunk
				const tableChunk = result.value.chunks.find(
					(c) => c.text.includes("| Name | Age |") && c.text.includes("| Bob | 25 |"),
				);
				expect(tableChunk).toBeDefined();
			}
		});

		test("should never split a table mid-row", () => {
			// Build a large table that exceeds chunk size
			const headerRow = "| Column A | Column B | Column C |";
			const sepRow = "| --- | --- | --- |";
			const dataRows = Array.from(
				{ length: 50 },
				(_, i) => `| value_${i}_a | value_${i}_b | value_${i}_c |`,
			);
			const table = [headerRow, sepRow, ...dataRows].join("\n");
			const text = `Intro.\n\n${table}\n\nOutro.`;

			const result = chunkDocument(testDocId, text, { chunkSize: 300, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				for (const chunk of result.value.chunks) {
					// If the chunk contains table rows, none should be cut in the middle
					const lines = chunk.text.split("\n");
					for (const line of lines) {
						if (line.includes("|") && !line.startsWith("| ---")) {
							// Each table line should have matching pipes
							const pipeCount = (line.match(/\|/g) ?? []).length;
							// A valid row has at least 2 pipes (| col |) or is a header/separator
							if (pipeCount > 1) {
								expect(line.trim().startsWith("|")).toBe(true);
								expect(line.trim().endsWith("|")).toBe(true);
							}
						}
					}
				}
			}
		});

		test("should repeat header row when splitting oversized tables", () => {
			const headerRow = "| ID | Name |";
			const sepRow = "| --- | --- |";
			const dataRows = Array.from({ length: 30 }, (_, i) => `| ${i} | Item ${i} |`);
			const table = [headerRow, sepRow, ...dataRows].join("\n");

			const result = chunkDocument(testDocId, table, { chunkSize: 50, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				// Filter to chunks that contain a separator row (actual table chunks)
				const tableChunks = result.value.chunks.filter((c) => c.text.includes("| --- | --- |"));
				expect(tableChunks.length).toBeGreaterThan(1);
				for (const chunk of tableChunks) {
					expect(chunk.text).toContain("| ID | Name |");
				}
			}
		});
	});

	describe("Structure-aware chunking: code blocks", () => {
		test("should keep a small code block as a single atomic chunk", () => {
			const code = [
				"```typescript",
				"function hello() {",
				'  console.log("hello");',
				"}",
				"```",
			].join("\n");

			const text = `Some text before.\n\n${code}\n\nSome text after.`;
			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				// The code block should appear in a single chunk
				const codeChunk = result.value.chunks.find(
					(c) => c.text.includes("function hello()") && c.text.includes("```"),
				);
				expect(codeChunk).toBeDefined();
			}
		});

		test("should preserve fence markers when splitting oversized code blocks", () => {
			const codeLines = Array.from(
				{ length: 50 },
				(_, i) => `  const var${i} = "value_${i}"; // line ${i}`,
			);
			const code = ["```javascript", ...codeLines, "```"].join("\n");

			const result = chunkDocument(testDocId, code, { chunkSize: 300, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.chunks.length).toBeGreaterThan(1);

				// Each chunk should start with the opening fence and end with closing
				for (const chunk of result.value.chunks) {
					if (chunk.text.includes("const var")) {
						expect(chunk.text).toContain("```javascript");
						expect(chunk.text.trimEnd().endsWith("```")).toBe(true);
					}
				}
			}
		});

		test("should never split code blocks mid-line", () => {
			const longLine = `  const x = "${"a".repeat(100)}";`;
			const code = ["```", longLine, "  const y = 42;", "```"].join("\n");

			const result = chunkDocument(testDocId, code, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				for (const chunk of result.value.chunks) {
					const lines = chunk.text.split("\n");
					for (const line of lines) {
						// No line should be a partial variable declaration
						if (line.includes("const x") || line.includes("const y")) {
							expect(line).toContain(";");
						}
					}
				}
			}
		});

		test("should detect tilde-fenced code blocks", () => {
			const code = ["~~~python", "def greet():", '    print("hello")', "~~~"].join("\n");

			const text = `Before.\n\n${code}\n\nAfter.`;
			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				const codeChunk = result.value.chunks.find(
					(c) => c.text.includes("def greet():") && c.text.includes("~~~"),
				);
				expect(codeChunk).toBeDefined();
			}
		});
	});

	describe("Structure-aware chunking: lists", () => {
		test("should keep a small list as a single atomic chunk", () => {
			const list = ["- Item one", "- Item two", "- Item three"].join("\n");

			const text = `Intro paragraph.\n\n${list}\n\nOutro paragraph.`;
			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				const listChunk = result.value.chunks.find(
					(c) =>
						c.text.includes("- Item one") &&
						c.text.includes("- Item two") &&
						c.text.includes("- Item three"),
				);
				expect(listChunk).toBeDefined();
			}
		});

		test("should keep nested lists with their parent item", () => {
			const list = [
				"- Parent item 1",
				"  - Child 1a",
				"  - Child 1b",
				"- Parent item 2",
				"  - Child 2a",
				"    - Grandchild 2a1",
			].join("\n");

			const text = `Intro.\n\n${list}\n\nOutro.`;
			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				// All list items should be in a single chunk
				const listChunk = result.value.chunks.find(
					(c) => c.text.includes("Parent item 1") && c.text.includes("Grandchild 2a1"),
				);
				expect(listChunk).toBeDefined();
			}
		});

		test("should detect ordered lists", () => {
			const list = ["1. First item", "2. Second item", "3. Third item"].join("\n");

			const text = `Before.\n\n${list}\n\nAfter.`;
			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				const listChunk = result.value.chunks.find(
					(c) => c.text.includes("1. First item") && c.text.includes("3. Third item"),
				);
				expect(listChunk).toBeDefined();
			}
		});

		test("should split oversized lists at top-level item boundaries", () => {
			const items = Array.from(
				{ length: 30 },
				(_, i) =>
					`- Item ${i}: This is a description that makes the item fairly long to force splitting.`,
			);
			const list = items.join("\n");

			const result = chunkDocument(testDocId, list, { chunkSize: 50, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.chunks.length).toBeGreaterThan(1);

				// Each chunk should only have complete items (start with "- ")
				for (const chunk of result.value.chunks) {
					const lines = chunk.text.split("\n").filter((l) => l.trim().length > 0);
					for (const line of lines) {
						expect(line.startsWith("- ")).toBe(true);
					}
				}
			}
		});

		test("should keep nested items with parent when splitting", () => {
			const items = Array.from({ length: 20 }, (_, i) => [
				`- Parent ${i}`,
				`  - Child ${i}a`,
				`  - Child ${i}b`,
			]).flat();
			const list = items.join("\n");

			const result = chunkDocument(testDocId, list, { chunkSize: 50, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.chunks.length).toBeGreaterThan(1);

				// No chunk should have a child without its parent
				for (const chunk of result.value.chunks) {
					const lines = chunk.text.split("\n").filter((l) => l.trim().length > 0);
					for (let i = 0; i < lines.length; i++) {
						const line = lines[i] as string;
						if (line.startsWith("  - Child")) {
							// Either it's the first child after its parent, or there must
							// be a parent line before it
							if (i > 0) {
								const prevLine = lines[i - 1] as string;
								const hasParent =
									prevLine.startsWith("- Parent") || prevLine.startsWith("  - Child");
								expect(hasParent).toBe(true);
							}
						}
					}
				}
			}
		});

		test("should handle asterisk-style lists", () => {
			const list = "* Alpha\n* Beta\n* Gamma";
			const text = `Text.\n\n${list}\n\nMore text.`;
			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				const listChunk = result.value.chunks.find(
					(c) => c.text.includes("* Alpha") && c.text.includes("* Gamma"),
				);
				expect(listChunk).toBeDefined();
			}
		});
	});

	describe("Structure-aware chunking: mixed content", () => {
		test("should handle text with tables, code, and lists together", () => {
			const text = [
				"# Introduction",
				"",
				"This is an introduction paragraph with enough text to matter.",
				"",
				"| Col A | Col B |",
				"| --- | --- |",
				"| 1 | 2 |",
				"| 3 | 4 |",
				"",
				"Some text between structures.",
				"",
				"```python",
				"x = 42",
				"```",
				"",
				"And a list:",
				"",
				"- First item",
				"- Second item",
				"- Third item",
				"",
				"Final paragraph.",
			].join("\n");

			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				// All content should be represented across chunks
				const allText = result.value.chunks.map((c) => c.text).join("\n");
				expect(allText).toContain("| Col A | Col B |");
				expect(allText).toContain("x = 42");
				expect(allText).toContain("- First item");
				expect(allText).toContain("Final paragraph.");
			}
		});

		test("should handle document with only a code block", () => {
			const code = "```\nline 1\nline 2\n```";
			const result = chunkDocument(testDocId, code, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.chunks).toHaveLength(1);
				expect(result.value.chunks[0]?.text).toContain("line 1");
			}
		});

		test("should handle document with only a list", () => {
			const list = "- A\n- B\n- C";
			const result = chunkDocument(testDocId, list, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.chunks).toHaveLength(1);
				expect(result.value.chunks[0]?.text).toContain("- A");
				expect(result.value.chunks[0]?.text).toContain("- C");
			}
		});

		test("should handle plain text without any structures", () => {
			const text =
				"Just a plain paragraph with no special formatting. Another sentence here. And one more.";
			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.chunks).toHaveLength(1);
				expect(result.value.chunks[0]?.text).toBe(text);
			}
		});

		test("should preserve sequential chunk indices across mixed content", () => {
			const text = [
				"Paragraph one.",
				"",
				"```",
				"code",
				"```",
				"",
				"Paragraph two.",
				"",
				"- list item",
				"",
				"Paragraph three.",
			].join("\n");

			const result = chunkDocument(testDocId, text, { chunkSize: 200, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				for (let i = 0; i < result.value.chunks.length; i++) {
					expect(result.value.chunks[i]?.index).toBe(i);
				}
			}
		});
	});

	describe("Structure-aware chunking: edge cases", () => {
		test("should handle a table with no data rows", () => {
			const table = "| Header |\n| --- |";
			const result = chunkDocument(testDocId, table, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.chunks.length).toBeGreaterThanOrEqual(1);
			}
		});

		test("should handle empty code block", () => {
			const code = "```\n```";
			const text = `Text.\n\n${code}\n\nMore.`;
			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
		});

		test("should handle adjacent structures with no text between", () => {
			const text = ["```", "code block", "```", "- list item 1", "- list item 2"].join("\n");

			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				const allText = result.value.chunks.map((c) => c.text).join("\n");
				expect(allText).toContain("code block");
				expect(allText).toContain("- list item 1");
			}
		});

		test("should generate deterministic IDs for structure-aware chunks", () => {
			const text = "```\ncode\n```\n\n- item\n\nParagraph.";
			const result1 = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });
			const result2 = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result1)).toBe(true);
			expect(isOk(result2)).toBe(true);
			if (isOk(result1) && isOk(result2)) {
				expect(result1.value.chunks.length).toBe(result2.value.chunks.length);
				for (let i = 0; i < result1.value.chunks.length; i++) {
					expect(result1.value.chunks[i]?.id).toBe(result2.value.chunks[i]?.id);
				}
			}
		});

		test("should report correct totalCharacters for structured content", () => {
			const text = "Hello.\n\n```\ncode\n```\n\n- item\n\nBye.";
			const result = chunkDocument(testDocId, text, { chunkSize: 500, overlap: 0 });

			expect(isOk(result)).toBe(true);
			if (isOk(result)) {
				expect(result.value.totalCharacters).toBe(text.length);
			}
		});
	});
});
