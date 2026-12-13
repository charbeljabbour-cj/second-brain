export type RecallRating = "again" | "hard" | "good" | "easy";
export function scheduleRecall(previous: number, rating: RecallRating, now: Date) {
	const days =
		rating === "again"
			? 0
			: Math.min(
					180,
					Math.max(
						1,
						Math.round(previous * (rating === "easy" ? 3 : rating === "good" ? 2 : 1.2)),
						rating === "easy" ? 4 : rating === "good" ? 2 : 1,
					),
				);
	return {
		days,
		rating,
		due: new Date(now.getTime() + (days ? days * 86400000 : 600000)).toISOString(),
	};
}
export function recallPrompt(statement: string) {
	const key = statement.match(/[\p{L}\p{N}-]{5,}/gu)?.sort((a, b) => b.length - a.length)[0];
	return key
		? statement.replaceAll(key, "________")
		: "Recall the claim supported by this passage.";
}

export function terms(text: string) {
	return [...new Set(text.toLowerCase().match(/[\p{L}\p{N}+#-]{3,}/gu) ?? [])].filter(
		(word) =>
			![
				"this",
				"that",
				"and",
				"the",
				"for",
				"from",
				"with",
				"are",
				"into",
				"how",
				"use",
				"what",
				"about",
				"have",
				"their",
				"using",
				"can",
			].includes(word),
	);
}

/** Rank by phrase overlap, separately from the Creator's source/angle reuse policy. */
export function phraseOverlap(
	text: string,
	others: readonly { id: string; body: string; title: string }[],
) {
	function phrases(s: string) {
		const words = s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
		return new Set(words.slice(3).map((_, i) => words.slice(i, i + 4).join(" ")));
	}
	const target = phrases(text);
	return others
		.map((item) => {
			const prior = phrases(item.body);
			const shared = [...target].filter((p) => prior.has(p));
			return {
				id: item.id,
				title: item.title,
				ratio: shared.length / Math.max(1, target.size),
				examples: shared.slice(0, 3),
			};
		})
		.filter((r) => r.ratio > 0)
		.sort((a, b) => b.ratio - a.ratio)
		.slice(0, 5);
}
