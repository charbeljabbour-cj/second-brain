/**
 * ModaRoute: Intelligent Query Router
 *
 * Classifies user queries to determine which content modalities are relevant,
 * then returns appropriate WRRF weights for selective retrieval.
 *
 * Instead of searching all named vectors for every query (expensive),
 * ModaRoute routes queries to only the relevant modalities, reducing
 * compute by ~41% with no measurable quality loss.
 *
 * Uses a lightweight LLM call for classification, with fallback to
 * keyword-based heuristics if the LLM is unavailable.
 */

import {
	type ModalityWeights,
	type QueryType,
	getWeightPreset,
} from "@my-second-brain/domain/services/wrrf";
import { isErr } from "@my-second-brain/shared/result";
import type { ILLMClient } from "../ports/llm.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * Result of query classification.
 */
export interface QueryClassification {
	/** Classified query type */
	readonly queryType: QueryType;
	/** Modality weights to use for WRRF fusion */
	readonly weights: ModalityWeights;
	/** Whether the classification came from the LLM or fallback heuristic */
	readonly source: "llm" | "heuristic";
}

/**
 * Optional user-provided modality hints to override or influence routing.
 */
export type ModalityHint = "text" | "visual" | "audio" | "video" | "document";

export interface QueryClassificationOptions {
	readonly model?: string;
}

// =============================================================================
// LLM Classification
// =============================================================================

const CLASSIFICATION_SYSTEM_PROMPT = `You are a query classifier for a multimodal knowledge base. Given a user query, classify it into exactly one of these types:

- "general": General knowledge questions, factual queries, conceptual questions (default)
- "visual": Questions about images, diagrams, screenshots, charts, visual content
- "audio": Questions about podcasts, audio recordings, voice notes, conversations, interviews
- "video": Questions about video content, YouTube videos, lectures, tutorials, scenes
- "document": Questions about PDFs, reports, tables, slides, specific documents

Respond with ONLY the query type as a single word, nothing else.`;

/**
 * Classify a query using a lightweight LLM call.
 *
 * @param query - The user's search query
 * @param llmClient - LLM client for classification
 * @returns Classified query type, or null if classification fails
 */
async function classifyWithLLM(
	query: string,
	llmClient: ILLMClient,
	options: QueryClassificationOptions,
): Promise<QueryType | null> {
	const result = await llmClient.generate(
		[
			{ role: "system", content: CLASSIFICATION_SYSTEM_PROMPT },
			{ role: "user", content: query },
		],
		{
			model: options.model ?? "gemini-3-flash-preview",
			temperature: 0,
			maxTokens: 10,
		},
	);

	if (isErr(result)) {
		return null;
	}

	const response = result.value.content.trim().toLowerCase();
	const validTypes: QueryType[] = ["general", "visual", "audio", "video", "document"];

	if (validTypes.includes(response as QueryType)) {
		return response as QueryType;
	}

	return null;
}

// =============================================================================
// Keyword Heuristic Fallback
// =============================================================================

const VISUAL_KEYWORDS = [
	"image",
	"images",
	"picture",
	"pictures",
	"photo",
	"photos",
	"photograph",
	"diagram",
	"diagrams",
	"chart",
	"charts",
	"graph",
	"graphs",
	"screenshot",
	"screenshots",
	"infographic",
	"infographics",
	"visual",
	"visually",
	"illustration",
	"drawing",
	"figure",
	"what does it look like",
	"show me",
	"look like",
];

const AUDIO_KEYWORDS = [
	"podcast",
	"podcasts",
	"audio",
	"recording",
	"recordings",
	"voice",
	"interview",
	"interviews",
	"conversation",
	"conversations",
	"listen",
	"heard",
	"speaker",
	"speakers",
	"episode",
	"episodes",
	"said",
	"mentioned in the podcast",
	"discussed in",
	"meeting",
	"meetings",
	"call",
	"calls",
	"talk",
	"talks",
];

const VIDEO_KEYWORDS = [
	"video",
	"videos",
	"youtube",
	"lecture",
	"lectures",
	"tutorial",
	"tutorials",
	"scene",
	"scenes",
	"clip",
	"clips",
	"watch",
	"watched",
	"film",
	"movie",
	"presentation",
	"presentations",
	"webinar",
	"webinars",
	"screencast",
	"screencasts",
];

const DOCUMENT_KEYWORDS = [
	"pdf",
	"pdfs",
	"report",
	"reports",
	"paper",
	"papers",
	"slide",
	"slides",
	"table",
	"tables",
	"spreadsheet",
	"spreadsheets",
	"document",
	"documents",
	"page",
	"pages",
	"section",
	"chapter",
	"handwritten",
	"scanned",
];

/**
 * Classify a query using keyword matching as a fallback.
 *
 * @param query - The user's search query
 * @returns Classified query type
 */
function classifyWithHeuristic(query: string): QueryType {
	const lowerQuery = query.toLowerCase();

	const scores: Record<QueryType, number> = {
		general: 0,
		visual: 0,
		audio: 0,
		video: 0,
		document: 0,
	};

	for (const keyword of VISUAL_KEYWORDS) {
		if (lowerQuery.includes(keyword)) {
			scores.visual++;
		}
	}

	for (const keyword of AUDIO_KEYWORDS) {
		if (lowerQuery.includes(keyword)) {
			scores.audio++;
		}
	}

	for (const keyword of VIDEO_KEYWORDS) {
		if (lowerQuery.includes(keyword)) {
			scores.video++;
		}
	}

	for (const keyword of DOCUMENT_KEYWORDS) {
		if (lowerQuery.includes(keyword)) {
			scores.document++;
		}
	}

	// Find the type with the highest score
	let bestType: QueryType = "general";
	let bestScore = 0;

	for (const [type, score] of Object.entries(scores)) {
		if (score > bestScore) {
			bestScore = score;
			bestType = type as QueryType;
		}
	}

	return bestType;
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Classify a query and return appropriate modality weights for WRRF fusion.
 *
 * Attempts LLM classification first, falls back to keyword heuristics on failure.
 * If a modality hint is provided, it overrides the classification.
 *
 * @param query - The user's search query
 * @param llmClient - LLM client for classification
 * @param hint - Optional user-provided modality hint
 * @returns Query classification with weights
 */
export async function classifyQuery(
	query: string,
	llmClient: ILLMClient,
	hint?: ModalityHint,
	options: QueryClassificationOptions = {},
): Promise<QueryClassification> {
	// If user provided a hint, map it directly to a query type
	if (hint !== undefined) {
		const hintToQueryType: Record<ModalityHint, QueryType> = {
			text: "general",
			visual: "visual",
			audio: "audio",
			video: "video",
			document: "document",
		};
		const queryType = hintToQueryType[hint];
		return {
			queryType,
			weights: getWeightPreset(queryType),
			source: "heuristic",
		};
	}

	// Try LLM classification
	const llmType = await classifyWithLLM(query, llmClient, options);
	if (llmType !== null) {
		return {
			queryType: llmType,
			weights: getWeightPreset(llmType),
			source: "llm",
		};
	}

	// Fallback to keyword heuristic
	const heuristicType = classifyWithHeuristic(query);
	return {
		queryType: heuristicType,
		weights: getWeightPreset(heuristicType),
		source: "heuristic",
	};
}

/**
 * Get default weights for a known query type.
 *
 * @param queryType - The query type
 * @returns Modality weights
 */
export function getDefaultWeights(queryType: QueryType): ModalityWeights {
	return getWeightPreset(queryType);
}

/**
 * Merge user-provided weight overrides with a base weight preset.
 *
 * @param base - Base weights from classification
 * @param overrides - User-provided weight overrides
 * @returns Merged weights
 */
export function mergeWeights(base: ModalityWeights, overrides: ModalityWeights): ModalityWeights {
	return { ...base, ...overrides };
}
