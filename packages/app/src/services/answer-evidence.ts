import type { AnswerCitation, AnswerContext } from "../ports/llm.ts";
import type { Citation, SearchResultItem } from "../use-cases/query.ts";

export function toAnswerContexts(items: readonly SearchResultItem[]): AnswerContext[] {
	return items.map((item, index) => ({
		source: `S${index + 1}`,
		text: item.text,
		sourceUrl: null,
		relevanceScore: item.score,
	}));
}

function resolveSources(proposed: readonly AnswerCitation[], items: readonly SearchResultItem[]) {
	const sources = new Map<string, Citation>();
	for (const candidate of proposed) {
		if (!/^S[1-9]\d*$/.test(candidate.source) || sources.has(candidate.source)) continue;
		const item = items[Number(candidate.source.slice(1)) - 1];
		const text = candidate.text.trim();
		if (!(item?.documentId && text)) continue;
		const start = item.text.indexOf(text);
		if (start < 0) continue;
		const position =
			item.charStart === undefined
				? {}
				: { charStart: item.charStart + start, charEnd: item.charStart + start + text.length };
		sources.set(candidate.source, {
			text,
			documentId: item.documentId,
			...position,
			...(item.section && { section: item.section }),
			...(item.pageNumber !== undefined && { pageNumber: item.pageNumber }),
			...(item.startSec !== undefined && { startSec: item.startSec }),
		});
	}
	return sources;
}

/** Resolve model references exclusively against this request's retrieved passages. */
export function verifyAnswer(
	answer: string,
	proposed: readonly AnswerCitation[],
	items: readonly SearchResultItem[],
) {
	const sources = resolveSources(proposed, items);
	const paragraphs = answer.split(/\n+/).filter((line) => line.trim());
	const supported = paragraphs.filter((line) => {
		const refs = [...line.matchAll(/\[(S\d+)\]/g)];
		if (!(refs.length && refs.every(([, ref]) => ref && sources.has(ref)))) return false;
		// A real citation must not legitimize a fabricated quotation on the same line.
		return [...line.matchAll(/["“]([^"”]+)["”]/g)].every(
			([, quote]) =>
				quote &&
				refs.some(([, ref]) => ref && items[Number(ref.slice(1)) - 1]?.text.includes(quote)),
		);
	});
	const citations: Citation[] = [];
	const verified = supported.join("\n\n").replace(/\[(S\d+)\]/g, (_, ref: string) => {
		const citation = sources.get(ref);
		if (!citation) return "";
		if (!citations.includes(citation)) citations.push(citation);
		return `[${citations.indexOf(citation) + 1}]`;
	});
	const coverage = supported.length / Math.max(1, paragraphs.length);
	return {
		answer:
			verified ||
			"I couldn’t verify this answer against the retrieved passages. Try a narrower question or another source.",
		citations: verified ? citations : [],
		confidence: coverage,
		verified: !!verified,
		omitted: paragraphs.length - supported.length,
	};
}
