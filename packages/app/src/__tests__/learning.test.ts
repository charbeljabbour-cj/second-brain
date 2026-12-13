import { expect, test } from "bun:test";
import { phraseOverlap, recallPrompt, scheduleRecall, terms } from "../use-cases/learning.ts";

test("recall resets forgotten material, extends remembered intervals and caps at 180 days", () => {
	const now = new Date("2026-03-01T15:00:00Z");
	expect(scheduleRecall(120, "again", now)).toEqual({
		days: 0,
		rating: "again",
		due: "2026-03-01T15:10:00.000Z",
	});
	expect(scheduleRecall(0, "hard", now).days).toBe(1);
	expect(scheduleRecall(0, "good", now).days).toBe(2);
	expect(scheduleRecall(0, "easy", now).days).toBe(4);
	expect(scheduleRecall(5, "good", now).days).toBe(10);
	expect(scheduleRecall(90, "easy", now).days).toBe(180);
});
test("recall prompts hide repeated keywords, and project matches use unique keywords", () => {
	expect(recallPrompt("Retrieval and Retrieval")).toBe("________ and ________");
	expect(terms("The brain, BRAIN, and mémoire")).toEqual(["brain", "mémoire"]);
});
test("creator ranks distinct four-word phrases independently of punctuation", () => {
	const matches = phraseOverlap("Build a habit of daily recall.", [
		{ id: "1", title: "partial", body: "a habit of daily study" },
		{
			id: "2",
			title: "full",
			body: "Build a habit of daily recall! Build a habit of daily recall.",
		},
		{ id: "3", title: "short", body: "habit of daily" },
	]);
	expect(matches.map((m) => m.id)).toEqual(["2", "1"]);
	expect(matches[0]?.ratio).toBe(1);
	expect(matches[1]?.ratio).toBeCloseTo(1 / 3);
	expect(phraseOverlap("too short", [{ id: "one", title: "match", body: "too short" }])).toEqual(
		[],
	);
});
