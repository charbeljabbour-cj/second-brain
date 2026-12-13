import type { DocumentParseResult } from "@my-second-brain/app/ports/document-parser";

export interface ParserBenchmarkBaseline {
	readonly content: string;
	readonly pageCount: number;
	readonly figureCount: number;
	readonly tableCount: number;
}

export interface ParserBenchmarkMetrics {
	readonly baselineWordCount: number;
	readonly candidateWordCount: number;
	readonly textPrecision: number;
	readonly textRecall: number;
	readonly textF1: number;
	readonly wordCountRatio: number;
	readonly pageCount: number;
	readonly pageCountDelta: number;
	readonly figureCount: number;
	readonly figureRecall: number;
	readonly tableCount: number;
	readonly tableRecall: number;
	readonly chunkCount: number;
	readonly durationSec: number;
	readonly passed: boolean;
	readonly failures: readonly string[];
}

function words(text: string): readonly string[] {
	return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function multisetOverlap(left: readonly string[], right: readonly string[]): number {
	const counts = new Map<string, number>();
	for (const token of right) counts.set(token, (counts.get(token) ?? 0) + 1);
	let overlap = 0;
	for (const token of left) {
		const remaining = counts.get(token) ?? 0;
		if (remaining <= 0) continue;
		overlap++;
		counts.set(token, remaining - 1);
	}
	return overlap;
}

function recall(actual: number, expected: number): number {
	return expected === 0 ? 1 : Math.min(1, actual / expected);
}

export function benchmarkDocumentParser(
	baseline: ParserBenchmarkBaseline,
	candidate: DocumentParseResult,
): ParserBenchmarkMetrics {
	const baselineWords = words(baseline.content);
	const candidateText = candidate.chunks.map((chunk) => chunk.content).join("\n\n");
	const candidateWords = words(candidateText);
	const overlap = multisetOverlap(candidateWords, baselineWords);
	const textPrecision = candidateWords.length === 0 ? 0 : overlap / candidateWords.length;
	const textRecall = baselineWords.length === 0 ? 1 : overlap / baselineWords.length;
	const textF1 =
		textPrecision + textRecall === 0
			? 0
			: (2 * textPrecision * textRecall) / (textPrecision + textRecall);
	const wordCountRatio =
		baselineWords.length === 0 ? 1 : candidateWords.length / baselineWords.length;
	const blocks = candidate.chunks.flatMap((chunk) => [...chunk.blocks]);
	const figureCount = blocks.filter((block) => block.type === "Figure").length;
	const tableCount = blocks.filter((block) => block.type === "Table").length;
	const figureRecall = recall(figureCount, baseline.figureCount);
	const tableRecall = recall(tableCount, baseline.tableCount);
	const failures: string[] = [];
	if (textRecall < 0.8) failures.push(`text recall ${textRecall.toFixed(3)} < 0.800`);
	if (wordCountRatio < 0.7 || wordCountRatio > 1.5) {
		failures.push(`word-count ratio ${wordCountRatio.toFixed(3)} outside 0.700-1.500`);
	}
	if (candidate.pageCount !== baseline.pageCount) {
		failures.push(`page count ${candidate.pageCount} != ${baseline.pageCount}`);
	}
	if (figureRecall < 0.8) failures.push(`figure recall ${figureRecall.toFixed(3)} < 0.800`);
	if (tableRecall < 0.8) failures.push(`table recall ${tableRecall.toFixed(3)} < 0.800`);

	return {
		baselineWordCount: baselineWords.length,
		candidateWordCount: candidateWords.length,
		textPrecision,
		textRecall,
		textF1,
		wordCountRatio,
		pageCount: candidate.pageCount,
		pageCountDelta: candidate.pageCount - baseline.pageCount,
		figureCount,
		figureRecall,
		tableCount,
		tableRecall,
		chunkCount: candidate.chunks.length,
		durationSec: candidate.durationSec,
		passed: failures.length === 0,
		failures,
	};
}
