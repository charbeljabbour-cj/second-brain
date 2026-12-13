/**
 * @my-second-brain/clients
 *
 * External service clients and database adapters.
 */

// PostgreSQL client with Drizzle ORM
export * from "./postgres/index.ts";

// Readwise Reader and Highlights clients
export * from "./readwise/index.ts";

// Snipd podcast export client
export * from "./snipd/index.ts";

// OpenRouter LLM and Embedding clients
export * from "./openrouter/index.ts";

// Voyage AI Embedding client
export * from "./voyage/index.ts";

// Cohere Reranker + Embedding clients
export * from "./cohere/index.ts";

// ZeroEntropy Reranker client
export * from "./zeroentropy/index.ts";

// Deepgram Transcription client
export * from "./deepgram/index.ts";

// Gemini Vision client
export * from "./gemini/index.ts";

// TwelveLabs Video Embedding client
export * from "./twelvelabs/index.ts";

// Reducto Document Parsing client
export * from "./reducto/index.ts";

// Self-hosted Docling document parser
export * from "./docling/index.ts";

// Self-hosted PaddleOCR PP-StructureV3 document parser
export * from "./paddleocr/index.ts";

// EPUB chapter-aware parsing
export * from "./epub/index.ts";

// Embedding token counting adapters
export * from "./token-counting/index.ts";

// Publishing platform adapters
export * from "./publishing/index.ts";

// Qdrant vector store client
export * from "./qdrant/index.ts";

// Neo4j graph store client
export * from "./neo4j/index.ts";
