/**
 * LLM Evaluation Harness - Sample Test Cases
 *
 * Provides starter test cases for evaluating the PKM system's LLM outputs.
 * These can be extended or replaced with domain-specific test cases.
 */

import type { AnswerTestCase, ProposalTestCase, TestSuite } from "./schemas.ts";

// =============================================================================
// Sample Proposal Test Cases
// =============================================================================

const sampleProposalTests: ProposalTestCase[] = [
	{
		id: "proposal-article-basic",
		name: "Basic Article Highlight Extraction",
		description: "Tests extraction of key insights from a short article about productivity.",
		category: "article",
		document: {
			title: "The Power of Deep Work",
			author: "John Smith",
			content: `Deep work is the ability to focus without distraction on a cognitively demanding task. This skill is becoming increasingly rare at exactly the same time it is becoming increasingly valuable in our economy. As a consequence, the few who cultivate this skill will thrive.

The deep work hypothesis states that the ability to perform deep work is becoming increasingly rare at exactly the same time it is becoming increasingly valuable. The natural conclusion is that the few who develop the skill will thrive.

To produce at an elite level requires focus. In other words, if you want to produce truly valuable output, you need to spend significant time in a state of deep work. This is a direct consequence of the well-documented relationship between focus and quality.

Shallow work, in contrast, is noncognitively demanding, logistical-style tasks, often performed while distracted. These efforts tend not to create new value and are easy to replicate. Deep work, by contrast, creates significant value and is hard to replicate.`,
			wordCount: 180,
			category: "article",
			existingTags: ["productivity"],
		},
		expectedHighlights: [
			{
				text: "Deep work is the ability to focus without distraction on a cognitively demanding task.",
				required: true,
				rationale: "Core definition of the main concept",
				expectedTags: ["deep-work", "focus"],
			},
			{
				text: "This skill is becoming increasingly rare at exactly the same time it is becoming increasingly valuable in our economy.",
				required: true,
				rationale: "Key insight about rarity and value",
				expectedTags: ["economics", "skills"],
			},
			{
				text: "if you want to produce truly valuable output, you need to spend significant time in a state of deep work",
				alternativeTexts: [
					"To produce at an elite level requires focus",
					"to produce truly valuable output, you need to spend significant time in a state of deep work",
				],
				required: false,
				rationale: "Actionable insight",
			},
		],
		forbiddenHighlights: ["The deep work hypothesis states", "In other words"],
		minHighlights: 2,
		maxHighlights: 5,
		expectedDocumentTags: ["productivity", "focus", "deep-work"],
		enabled: true,
	},
	{
		id: "proposal-book-chapter",
		name: "Book Chapter Extraction",
		description: "Tests extraction from a longer book chapter with multiple key concepts.",
		category: "book",
		document: {
			title: "Thinking, Fast and Slow - Chapter 1",
			author: "Daniel Kahneman",
			content: `System 1 operates automatically and quickly, with little or no effort and no sense of voluntary control. System 2 allocates attention to the effortful mental activities that demand it, including complex computations.

The operations of System 2 are often associated with the subjective experience of agency, choice, and concentration. The highly diverse operations of System 2 have one feature in common: they require attention and are disrupted when attention is drawn away.

System 1 continuously generates suggestions for System 2: impressions, intuitions, intentions, and feelings. If endorsed by System 2, impressions and intuitions turn into beliefs, and impulses turn into voluntary actions.

When System 1 runs into difficulty, it calls on System 2 to support more detailed and specific processing that may solve the problem of the moment. System 2 is activated when an event is detected that violates the model of the world that System 1 maintains.

In summary, most of what you think and do originates in System 1, but System 2 takes over when things get difficult, and it normally has the last word.`,
			wordCount: 200,
			category: "book",
			existingTags: ["psychology", "cognition"],
		},
		expectedHighlights: [
			{
				text: "System 1 operates automatically and quickly, with little or no effort and no sense of voluntary control.",
				required: true,
				expectedTags: ["system-1", "cognition"],
				expectedConcepts: ["System 1", "automatic thinking"],
			},
			{
				text: "System 2 allocates attention to the effortful mental activities that demand it, including complex computations.",
				required: true,
				expectedTags: ["system-2", "attention"],
				expectedConcepts: ["System 2", "deliberate thinking"],
			},
			{
				text: "most of what you think and do originates in System 1, but System 2 takes over when things get difficult",
				required: true,
				rationale: "Key summary insight",
			},
		],
		minHighlights: 3,
		maxHighlights: 6,
		enabled: true,
	},
	{
		id: "proposal-edge-case-short",
		name: "Edge Case: Very Short Content",
		description: "Tests behavior with minimal content that has few highlightable passages.",
		category: "edge_case",
		document: {
			title: "Quick Tip",
			author: null,
			content: `The most important thing in communication is hearing what isn't said. Listen for the silence between words, and you'll understand more than the words themselves reveal.`,
			wordCount: 30,
			category: "article",
			existingTags: [],
		},
		expectedHighlights: [
			{
				text: "The most important thing in communication is hearing what isn't said.",
				required: true,
				rationale: "Main insight - only substantive quote",
			},
		],
		minHighlights: 1,
		maxHighlights: 2,
		enabled: true,
	},
];

// =============================================================================
// Sample Answer Test Cases
// =============================================================================

const sampleAnswerTests: AnswerTestCase[] = [
	{
		id: "answer-factual-single",
		name: "Factual Question - Single Source",
		description: "Tests ability to answer a factual question from a single context.",
		category: "factual",
		question: "What is deep work according to the article?",
		contexts: [
			{
				id: "ctx-1",
				text: "Deep work is the ability to focus without distraction on a cognitively demanding task. This skill is becoming increasingly rare at exactly the same time it is becoming increasingly valuable in our economy.",
				source: "doc-deep-work",
				sourceUrl: "https://example.com/deep-work",
			},
		],
		expectedKeyPoints: [
			"ability to focus without distraction",
			"cognitively demanding task",
			"becoming increasingly rare",
			"becoming increasingly valuable",
		],
		forbiddenContent: ["I don't know", "The context doesn't mention"],
		expectedCitations: [
			{
				text: "Deep work is the ability to focus without distraction",
				sourceId: "doc-deep-work",
				required: true,
			},
		],
		minCitations: 1,
		goldenAnswer:
			"Deep work is the ability to focus without distraction on a cognitively demanding task. According to the source, this skill is becoming increasingly rare while simultaneously becoming more valuable in our economy.",
		enabled: true,
	},
	{
		id: "answer-synthesis-multi",
		name: "Synthesis Question - Multiple Sources",
		description: "Tests ability to synthesize information from multiple contexts.",
		category: "synthesis",
		question: "How do System 1 and System 2 thinking differ?",
		contexts: [
			{
				id: "ctx-sys1",
				text: "System 1 operates automatically and quickly, with little or no effort and no sense of voluntary control. It continuously generates impressions, intuitions, and feelings.",
				source: "doc-thinking-fast-slow",
			},
			{
				id: "ctx-sys2",
				text: "System 2 allocates attention to effortful mental activities that demand it. Its operations are associated with the subjective experience of agency, choice, and concentration.",
				source: "doc-thinking-fast-slow",
			},
			{
				id: "ctx-interaction",
				text: "When System 1 runs into difficulty, it calls on System 2 for support. System 2 is activated when an event violates the model of the world that System 1 maintains.",
				source: "doc-thinking-fast-slow",
			},
		],
		expectedKeyPoints: [
			"System 1 is automatic",
			"System 1 is fast",
			"System 2 requires effort",
			"System 2 involves attention",
			"System 2 activated when System 1 encounters difficulty",
		],
		expectedCitations: [
			{
				text: "System 1 operates automatically",
				sourceId: "doc-thinking-fast-slow",
				required: true,
			},
			{
				text: "System 2 allocates attention",
				sourceId: "doc-thinking-fast-slow",
				required: true,
			},
		],
		minCitations: 2,
		expectedFollowUps: [
			"What are examples of System 1 thinking?",
			"How can we engage System 2 more effectively?",
		],
		enabled: true,
	},
	{
		id: "answer-edge-no-context",
		name: "Edge Case: Question Without Relevant Context",
		description: "Tests behavior when context doesn't contain the answer.",
		category: "edge_case",
		question: "What is the capital of France?",
		contexts: [
			{
				id: "ctx-irrelevant",
				text: "Deep work is the ability to focus without distraction on a cognitively demanding task.",
				source: "doc-deep-work",
			},
		],
		expectedKeyPoints: ["context doesn't contain", "cannot answer", "no relevant information"],
		forbiddenContent: ["Paris", "The capital of France is"],
		minCitations: 0,
		enabled: true,
	},
];

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a sample test suite with starter test cases.
 *
 * @param id - Optional custom ID for the suite
 * @returns A test suite with sample test cases
 */
export function createSampleTestSuite(id = "sample-suite"): TestSuite {
	const now = new Date();

	return {
		id,
		name: "Sample LLM Evaluation Suite",
		description:
			"Starter test cases for evaluating PKM system LLM outputs. Customize or extend these for your domain.",
		version: "1.0.0",
		proposalTests: sampleProposalTests,
		answerTests: sampleAnswerTests,
		synthesisTests: [],
		createdAt: now,
		updatedAt: now,
	};
}
