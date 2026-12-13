/**
 * Concept Resolver Module
 *
 * Provides concept resolution for the knowledge graph canonicalization flow.
 *
 * Architecture:
 * 1. Candidate Search - Uses Qdrant (vector) and Neo4j (graph) to find matches
 * 2. Reranking - Uses Cohere to rerank candidates by relevance
 * 3. AI Arbitration - Uses LLM to decide ambiguous cases
 * 4. Resolution - Returns merge/create/review decision
 */

// Types
export * from "./types.ts";

// Main resolver
export { ConceptResolver, createConceptResolver, type ConceptResolverDeps } from "./resolver.ts";

// Sub-modules (for testing and advanced use)
export { searchCandidates, type CandidateSearchDeps } from "./candidate-search.ts";
export { performAIArbitration, tryQuickDecision } from "./ai-arbitration.ts";
