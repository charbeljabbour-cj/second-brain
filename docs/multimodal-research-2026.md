# Multimodal Knowledge Base Research — February 2026

> **Purpose**: Deep research into the best-in-class cloud AI APIs and self-hosted infrastructure for extending my-second-brain into a full multimodal PKM system.
>
> **Philosophy**: Best cloud APIs for AI/embeddings (quality over cost). Self-hosted infrastructure for databases, orchestration, and storage (control + predictability).
>
> **Research Date**: 2026-02-15
> **Status**: Research Complete — Ready for Implementation Planning

---

## Table of Contents

1. [Executive Summary](#executive-summary)
2. [Best Cloud AI APIs by Modality](#best-cloud-ai-apis-by-modality)
   - [Text Embeddings](#1-text-embeddings)
   - [Vision / Image Understanding](#2-vision--image-understanding)
   - [Video Understanding](#3-video-understanding)
   - [Audio Transcription](#4-audio-transcription)
   - [Document Understanding](#5-document-understanding-pdfs-slides-charts)
   - [Reranking](#6-reranking)
   - [Multimodal Embeddings](#7-multimodal-embeddings)
3. [Self-Hosted Infrastructure Evaluation](#self-hosted-infrastructure-evaluation)
   - [Vector Database: Qdrant vs Alternatives](#vector-database-qdrant-vs-alternatives)
   - [Graph Database: Neo4j vs Alternatives](#graph-database-neo4j-vs-alternatives)
   - [Relational Database: PostgreSQL vs Alternatives](#relational-database-postgresql-vs-alternatives)
   - [Unified/Converged Databases](#unifiedconverged-databases)
   - [Workflow Orchestration: Inngest vs Alternatives](#workflow-orchestration-inngest-vs-alternatives)
   - [Search Infrastructure](#search-infrastructure)
4. [Convex.dev Evaluation](#convexdev-evaluation)
5. [Architecture: The Winning Pattern](#architecture-the-winning-pattern)
6. [Retrieval & Fusion Strategy](#retrieval--fusion-strategy)
7. [Cost Projections](#cost-projections)
8. [Final Recommendations](#final-recommendations)

---

## Executive Summary

### Cloud AI: What Changed Since Jan 2025

| Category | Jan 2025 Plan | Feb 2026 Best-in-Class | Impact |
|----------|---------------|------------------------|--------|
| Text Embedding | OpenRouter text-embedding-3-large | **Voyage AI voyage-3.5** | 8.26% better retrieval, 54% cheaper |
| Image Understanding | GPT-4V | **Gemini 3 Pro** | 81% MMMU-Pro, 50% cheaper |
| Video Understanding | TwelveLabs (early) | **TwelveLabs Marengo 3.0** (GA) | Native video embeddings, 4hr support |
| Audio Transcription | Whisper API | **Deepgram Nova-3** | 36% lower WER, built-in diarization |
| Document Parsing | Not planned | **Reducto** | 20% better than AWS/Google/Azure on tables |
| Reranking | Cohere Rerank 3.5 | **ZeroEntropy zerank-2** | #1 ELO, 2x cheaper, 2.3x faster |
| Multimodal Embedding | Cohere Embed v4 (early) | **Cohere Embed v4** (mature) | Unified text+image embedding, 128K context |

### Infrastructure: Current Stack Validated

| Component | Current | Verdict | Confidence |
|-----------|---------|---------|------------|
| Vector DB | Qdrant | **Keep** — best named vectors + multi-vector + sparse | Very High |
| Graph DB | Neo4j | **Keep** — irreplaceable GDS algorithms | High |
| Relational DB | PostgreSQL + Drizzle | **Keep** — gold standard | Very High |
| Orchestration | Inngest | **Keep** — best fit for workflow complexity | High |
| Search | None (separate) | **Use Qdrant BM25** — no separate engine needed | High |
| Convex.dev | N/A | **Not a fit** — can't replace any component | Very High |

### Bottom Line

The current infrastructure stack is correct. The upgrades are all on the **API/model side**: better embeddings (Voyage), better transcription (Deepgram), better reranking (ZeroEntropy), and adding new modalities (TwelveLabs for video, Reducto for documents, Gemini 3 for vision).

---

## Best Cloud AI APIs by Modality

### 1. Text Embeddings

| Model | MTEB Score | Dimensions | Context | Price/1M tokens |
|-------|-----------|------------|---------|-----------------|
| **Voyage AI voyage-3.5** | **~67+** (#1) | 256–2048 (Matryoshka) | 32K | **$0.06** |
| Cohere Embed v4 | 65.2 | 256–1536 (Matryoshka) | 128K | $0.12 |
| OpenAI text-embedding-3-large | 64.6 | up to 3072 | 8K | $0.13 |
| Google Gemini Embedding | Not ranked | 768–3072 | 2K | Free |

**Winner: Voyage AI voyage-3.5**

- Outperforms OpenAI by 8.26% and Cohere v4 by 1.63% on 93 retrieval datasets
- Matryoshka dimensions (256–2048): store smaller vectors for cost savings, larger for quality
- Quantization-aware training (float, int8, binary) for massive storage savings
- 32K token context handles long documents
- At $0.06/M tokens, it's the cheapest AND the best

**Action**: Replace OpenRouter text-embedding-3-large with Voyage AI voyage-3.5

---

### 2. Vision / Image Understanding

| Model | MMMU-Pro | Price (input/1M tokens) | Best For |
|-------|---------|------------------------|----------|
| **Gemini 3 Pro** | **81.0%** | $2.00 | Charts, OCR, spatial reasoning, UI screenshots |
| GPT-5.1 | 76.0% | ~$10.00 | Visual math, counting |
| Claude 4.5 Sonnet | 77.8% (MMMU) | $3.00 | Code from screenshots |
| Gemini 2.5 Pro | ~76% | $1.25 | Budget option, proven stability |

**Winner: Gemini 3 Pro**

- 81% MMMU-Pro — 5 points ahead of GPT-5.1
- ScreenSpot-Pro: 72.7% vs Gemini 2.5 Pro's 11.4% — generational leap for screen/UI understanding
- Excellent at chart analysis, diagram interpretation, OCR
- Competitive price at $2/M input tokens
- If still in preview, fall back to Gemini 2.5 Pro ($1.25/M)

**Action**: Add Gemini 3 Pro as image understanding API for ingestion pipeline

---

### 3. Video Understanding

| Platform | Max Length | Embedding Dims | Price | Key Strength |
|----------|-----------|---------------|-------|-------------|
| **TwelveLabs Marengo 3.0** | **4 hours** | 512 | **$0.0015/min** | Native video understanding (not frame-by-frame) |
| Google Gemini 2.5 Pro | ~2 hours | N/A (text output) | $1.25/M tokens | Long-form text generation about videos |

**Winner: TwelveLabs Marengo 3.0** (GA December 2025)

- Natively processes video as a continuous stream — understands scene rhythm, tracks objects through time, connects dialogue to gestures minutes later
- Not frame-by-frame analysis like competitors
- 512-dim embeddings (6x more storage-efficient than Amazon Nova's 3072d)
- Provides both Search API (natural language video search) and Embed API (embeddings for your own vector store)
- 36 languages supported
- A 1-hour YouTube video costs **$0.09** to index

**Action**: Add TwelveLabs Marengo 3.0 as video processing API. Store 512-dim embeddings in Qdrant `video_scene` named vector.

---

### 4. Audio Transcription

| Model | WER (production) | Diarization | Price/min | Key Strength |
|-------|-----------------|-------------|-----------|-------------|
| **Deepgram Nova-3** | **5.26–6.84%** | Built-in | **$0.0043** (batch) | Best production accuracy, 40x faster |
| GPT-4o-transcribe | 8.9% (benchmark) | None | $0.006 | Broadest language support (99+) |
| AssemblyAI Universal-2 | ~14.5% (streaming) | Up to 50 speakers | $0.0025 (base) | Most intelligence features |

**Winner: Deepgram Nova-3**

- 36% lower WER than Whisper on select datasets
- Built-in speaker diarization — critical for podcasts and meetings
- 40x faster inference than standard cloud ASR
- Batch mode at $0.0043/min: a 1-hour podcast costs **$0.26**
- Domain-tuned engines (Nova-3 Medical: ~1% WER)
- Streaming available at $0.0077/min if needed

**Runner-up for edge cases**: AssemblyAI for 50-speaker diarization + sentiment analysis + entity detection + PII redaction

**Action**: Replace Whisper API with Deepgram Nova-3 for all audio transcription

---

### 5. Document Understanding (PDFs, Slides, Charts)

| Platform | Table Accuracy | Price | Key Strength |
|----------|---------------|-------|-------------|
| **Reducto** | Best (+20% vs AWS/Google/Azure) | Credit-based | Agentic OCR, near-human accuracy |
| LlamaParse v2 | Good | 0.3¢/page (budget tier) | 90+ formats, LlamaIndex integration |
| Azure Document Intelligence v4 | Strong | ~$0.0125/page | Enterprise-grade, SOC2/HIPAA |
| Google Document AI | Standard | $0.0015/page (OCR) | Cheapest for bulk OCR |

**Winner: Reducto**

- "Agentic OCR" — reviews and corrects outputs in real-time
- Outperforms AWS Textract, Google Document AI, and Azure by up to 20 percentage points on complex tables (RD-TableBench)
- 99.24% extraction accuracy in healthcare use cases
- SOC 2 and HIPAA compliant
- Handles mixed-layout documents (charts + tables + text + figures)

**Budget alternative**: LlamaParse v2 at 0.3¢/page for simple text-heavy PDFs

**Action**: Add Reducto for PDF/document ingestion pipeline

---

### 6. Reranking

| Model | ELO (Agentset) | Latency | Price/1M tokens |
|-------|----------------|---------|-----------------|
| **ZeroEntropy zerank-2** | **1638** (#1) | 265ms | **$0.025** |
| Cohere Rerank 4 Pro | 1629 (#2) | 614ms | $0.050 |
| Voyage Rerank 2.5 | 1544 (#4) | 613ms | $0.050 |
| Cohere Rerank 3.5 (current) | 1451 (#10) | 392ms | $0.050 |

**Winner: ZeroEntropy zerank-2**

- #1 on Agentset leaderboard (ELO 1638, Feb 2026)
- Fastest among top performers (265ms)
- Cheapest — literally half the price of Cohere/Voyage ($0.025 vs $0.050/M tokens)
- Up to 18% higher NDCG@10 than Cohere 3.5 on finance/STEM domains
- Supports instruction-following and multilingual reranking
- License: CC-BY-NC-4.0 (free for non-commercial; check if commercializing)

**Action**: Replace Cohere Rerank 3.5 with ZeroEntropy zerank-2 (better quality, 2x cheaper, 2.3x faster)

---

### 7. Multimodal Embeddings

| Model | Modalities | Dimensions | Context | Price |
|-------|-----------|------------|---------|-------|
| **Cohere Embed v4** | Text + Images (interleaved) | 256–1536 | 128K | $0.12/M text, $0.47/M image |
| Jina Embeddings v4 | Text + Images + PDFs | Flexible | 32K | Free (non-commercial, throttled) |
| TwelveLabs Marengo 3.0 | Video + Audio + Text | 512 | 4hr video | $0.0015/min |

**Winner: Cohere Embed v4** (for text+image unified space)

- Only production-grade API for **single unified embedding** from interleaved text and images
- Critical for documents mixing text, graphs, and tables (PDF pages, articles with diagrams)
- 128K context window — enormous
- Available on Cohere Platform, AWS SageMaker, Azure AI Foundry

**Strategy**: Use Cohere Embed v4 for **multimodal content** (pages with images + text). Use Voyage AI voyage-3.5 for **pure text** (highest retrieval quality). Use TwelveLabs Marengo 3.0 for **video** content.

---

## Self-Hosted Infrastructure Evaluation

### Vector Database: Qdrant vs Alternatives

| Database | Named Vectors | Multi-Vector (ColBERT) | Sparse (BM25) | Self-Host Docker | License |
|----------|:---:|:---:|:---:|:---:|---------|
| **Qdrant** | Yes | Yes | Yes (native) | Single binary | Apache 2.0 |
| Weaviate | Yes | Yes | BM25 hybrid | Docker Compose (heavier) | BSD-3 |
| Milvus | Yes | Yes | BM25 + SPLADE | Docker (needs etcd + MinIO) | Apache 2.0 |
| LanceDB | No | No | Full-text | Embedded (no server) | Apache 2.0 |
| pgvector | No | No | Via tsvector | Inside PostgreSQL | PostgreSQL |
| Chroma | No | No | Basic | Docker | Apache 2.0 |
| Pinecone | No | No | Hybrid | Cloud-only | Proprietary |

**Verdict: Stay with Qdrant**

Qdrant is the clear winner for a multimodal PKM. No other vector DB matches its combination of:
- **Named vectors** with independent dimensionality per point — text (1024d), image (512d), video (512d), document multi-vector all on the same point
- **Native sparse/BM25 support** (since v1.15.2) — no separate search engine needed
- **Payload filtering** with arbitrary JSON — metadata-rich documents map directly
- **Low resource usage** — Rust, on-disk mode, runs on a VPS easily
- **Clean TypeScript client**

At your scale (<1M vectors), performance differences between vector DBs are negligible. The differentiator is **feature fit**, and Qdrant's named vectors are purpose-built for multimodal.

---

### Graph Database: Neo4j vs Alternatives

| Database | Cypher | Community Detection | PageRank | Centrality | Docker | RAM |
|----------|:---:|:---:|:---:|:---:|:---:|-----|
| **Neo4j + GDS** | Native | Louvain, Leiden, WCC | Yes | Yes | Yes | 2–4GB (JVM) |
| Memgraph + MAGE | Yes (Bolt) | Louvain, LPA | Yes | Yes | Yes | 2–4GB |
| FalkorDB | Yes | Label Prop only | No | Basic | Yes | 4GB+ |
| Kuzu | Near-full | Via external libs | Via external | Via external | Embedded | Minimal |

**Verdict: Stay with Neo4j**

Neo4j's GDS library is irreplaceable for your concept canonicalization and community detection workflow:
- Full GDS: 40+ algorithms including Louvain, Leiden, WCC, PageRank, betweenness centrality
- GDS Community Edition: free with 4-core limit (fine for your scale)
- Your codebase is built around Cypher queries

**Watch**: Memgraph + MAGE as a future alternative — Bolt-compatible, Cypher-compatible, faster, similar algorithm coverage. Migration would require minimal query changes. FalkorDB is interesting but lacks critical algorithms.

**Note**: Apple acquired Kuzu in October 2025 — creates uncertainty for its open-source future.

---

### Relational Database: PostgreSQL vs Alternatives

| Database | Joins | Transactions | Migrations | TypeScript/Bun | Maturity |
|----------|:---:|:---:|:---:|:---:|---------|
| **PostgreSQL** | Full SQL | ACID | Drizzle | Drizzle + Bun.sql | 30+ years |
| SurrealDB | Manual | ACID | Manual | SDK exists | Young |
| SQLite (Bun) | Full SQL | Basic | Manual | bun:sqlite (native) | Decades |
| Turso/libSQL | Full SQL | ACID | Manual | libsql-js | Production |

**Verdict: Stay with PostgreSQL**

No reason to change. PostgreSQL is the most mature, best-supported RDBMS with:
- Excellent Drizzle ORM integration
- Native Bun support (Bun.sql)
- 30+ years of production hardening
- Extensions ecosystem (pgvector, AGE, etc.)

---

### Unified/Converged Databases

**Should we consolidate PostgreSQL + Qdrant + Neo4j into one database?**

| Option | Vector Quality | Graph Quality | Relational Quality | Verdict |
|--------|:---:|:---:|:---:|---------|
| SurrealDB | Basic | No GDS algos | Good | Not ready |
| ArangoDB | FAISS-based | AQL traversals | Document-oriented | Possible but thin TS ecosystem |
| PostgreSQL + pgvector + AGE | Adequate | No GDS algos | Native | Loses named vectors + GDS |

**Verdict: Do NOT consolidate**

The three-database architecture exists because each database excels at its specific job. The operational cost of running 3 Docker containers in a compose file is ~15 lines of YAML. The engineering cost of migrating to a converged database that cannot match the specialized capabilities would far exceed this.

---

### Workflow Orchestration: Inngest vs Alternatives

| Platform | Step Functions | Fan-out | Event Routing | Self-Host | Resource Usage |
|----------|:---:|:---:|:---:|:---:|---------|
| **Inngest** | Yes (`step.run`) | Event fan-out | Yes | Single binary | Very low (~100MB) |
| Temporal | Workflows + Activities | Child workflows | N/A | Docker Compose (heavy) | 2–4GB |
| Hatchet | DAG orchestration | Concurrent tasks | Yes | Docker (Lite) | 1–2GB |
| BullMQ | Manual | Fan-out queues | N/A | Library (needs Redis) | Redis overhead |
| pg-boss | Manual | Pub/sub | N/A | Library (uses PG) | Negligible |

**Verdict: Stay with Inngest**

Inngest's step-function model maps cleanly to your pipelines:
- Ingest → chunk → embed → index → propose concepts → canonicalize → build graph
- Event-driven triggers from Readwise sync
- Fan-out for batch indexing
- Retry with backoff per step
- Dev server UI for observability
- Very low resource footprint

**Watch**: Hatchet as MIT-licensed alternative if Inngest's SSPL license becomes a concern.

---

### Search Infrastructure

**Do we need Elasticsearch, Meilisearch, or Typesense?**

**No.** Qdrant's native BM25 (since v1.15.2) covers our needs:
- Server-side BM25 sparse vector generation — no external tokenizer
- Customizable stopwords, stemming, tokenization
- Hybrid search combining dense + sparse vectors with reciprocal rank fusion
- All within the same Qdrant query API

Adding a separate search engine would add infrastructure complexity and data synchronization burden for marginal benefit. If search-as-you-type becomes a dominant requirement, reconsider Meilisearch (Rust, MIT, ~200MB RAM).

---

## Convex.dev Evaluation

### What is Convex?

Convex is a reactive backend-as-a-service: document database + serverless functions + file storage + real-time sync in one product. ~$29M funded (a16z), ~9.9K GitHub stars, open-sourced 2024.

### Why It's NOT a Fit for This System

| Requirement | Convex Capability | Gap |
|-------------|-------------------|-----|
| **Named/multi-vectors** | Not supported | **Dealbreaker** — can't store text + image + video embeddings per document |
| **Sparse vectors (BM25)** | Not supported | **Dealbreaker** — critical for hybrid search quality |
| **Knowledge graph** | Zero graph features | **Dealbreaker** — no traversals, no community detection, no PageRank |
| **Complex SQL** | No JOINs, no aggregations | Significant downgrade from PostgreSQL + Drizzle |
| **Workflow orchestration** | Basic via components | No fan-out, no `waitForEvent()`, no event replay |
| **Bun runtime** | Client only | Server functions run in Convex sandbox, not Bun |
| **Self-hosting** | Single-node only, "roll your own" scaling | Immature compared to Docker Compose stack |
| **Vendor lock-in** | Very high | Proprietary query model, runtime, sync engine |

### The Core Problem

Even if you adopted Convex, you'd **still need**:
- Neo4j (graph — non-negotiable)
- Qdrant (advanced vector search — Convex's is insufficient)
- Possibly Inngest (complex workflows)

So Convex would **add a 4th service**, not simplify anything. It replaces nothing.

### Where Convex Shines (Not Here)

Convex is excellent for real-time collaborative web apps, simple CRUD with live updates, AI chatbots with conversation history, and prototypes. Its reactive query model and end-to-end TypeScript types are genuinely impressive. But a multimodal PKM with knowledge graph + hybrid vector search + complex orchestration is not its target use case.

### Stability Concern

The [T3 Chat outage (June 2025)](https://news.convex.dev/how-convex-took-down-t3-chat-june-1-2025-postmortem/) revealed issues with search indexing compaction, client backoff logic, and operational tooling. The platform is still maturing.

**Verdict: Do not use Convex for this system.**

---

## Architecture: The Winning Pattern

### Modality-Specific Cloud APIs + Self-Hosted Infrastructure

```
                     CLOUD APIs (Best-in-Class)
┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐
│  Voyage   │  │ Gemini 3 │  │ Deepgram │  │TwelveLabs│  │ Reducto  │
│voyage-3.5 │  │   Pro    │  │  Nova-3  │  │Marengo3.0│  │          │
│(text emb) │  │ (vision) │  │ (audio)  │  │ (video)  │  │  (docs)  │
└─────┬─────┘  └─────┬────┘  └─────┬────┘  └─────┬────┘  └─────┬────┘
      │              │             │              │              │
      │   ┌──────────┘    ┌───────┘     ┌────────┘    ┌─────────┘
      │   │               │             │             │
      ▼   ▼               ▼             ▼             ▼
┌──────────────────────────────────────────────────────────────────┐
│                    SELF-HOSTED (Docker Compose)                   │
│                                                                  │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │                   Inngest (Orchestration)                    │ │
│  │  ingest → chunk → embed → index → concepts → canonicalize  │ │
│  └──────────────────────────┬──────────────────────────────────┘ │
│                             │                                    │
│  ┌──────────┐  ┌───────────┴───────────┐  ┌──────────────────┐  │
│  │PostgreSQL│  │       Qdrant          │  │     Neo4j        │  │
│  │(Drizzle) │  │ Named Vectors:        │  │  Knowledge Graph │  │
│  │          │  │  text_dense (1024d)   │  │  GDS Algorithms  │  │
│  │ Users    │  │  image_dense (512d)   │  │  Community Det.  │  │
│  │ Docs     │  │  video_scene (512d)   │  │  PageRank        │  │
│  │ Highlights│ │  audio_text (1024d)   │  │  Canonicalization│  │
│  │ Concepts │  │  doc_multi (multi-vec)│  │                  │  │
│  │ Edges    │  │  sparse (BM25)        │  │                  │  │
│  │ Runs     │  │                       │  │                  │  │
│  └──────────┘  └───────────────────────┘  └──────────────────┘  │
│                                                                  │
│  ┌─────────────────────────┐  ┌──────────────────────────────┐  │
│  │   Hono + tRPC (API)     │  │   Vite SPA + Nginx Frontend  │  │
│  └─────────────────────────┘  └──────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘
```

### Modality Processing Pipelines

#### Text (Articles, Books, Web Pages)
```
Readwise sync → Extract text → Chunk → Voyage AI voyage-3.5 embed → Qdrant text_dense
                                     → Qdrant sparse (BM25)
```

#### Images (Screenshots, Diagrams, Infographics)
```
Detect image → Gemini 3 Pro (describe/analyze) → Voyage embed description → Qdrant text_dense
             → Cohere Embed v4 (image embed) → Qdrant image_dense
```

#### Audio (Podcasts, Voice Notes, Meetings)
```
Detect audio → Deepgram Nova-3 (transcript + diarization + timestamps)
             → Chunk transcript by speaker/topic → Voyage embed → Qdrant audio_text
```

#### Video (YouTube, Lectures, Tutorials)
```
yt-dlp download → TwelveLabs Marengo 3.0 (embed + search index)
               → Deepgram Nova-3 (transcript if no subtitles)
               → Store: Marengo 512d → Qdrant video_scene
                        Transcript → Voyage embed → Qdrant audio_text
```

#### Documents (PDFs, Slides, Reports)
```
Detect PDF → Reducto (parse tables/charts/text with Agentic OCR)
           → Chunk structured output → Voyage embed → Qdrant text_dense
           → Cohere Embed v4 (page images) → Qdrant image_dense
```

---

## Retrieval & Fusion Strategy

### Query Pipeline

```
User Query
    │
    ▼
┌──────────────────┐
│  ModaRoute        │  Classify query → route to relevant modalities
│  (Query Router)   │  "Find video clips about X" → video_scene + audio_text
└────────┬─────────┘  "What articles discuss Y?" → text_dense + sparse
         │
         ▼
┌──────────────────┐
│  Per-Modality     │  Search only relevant named vectors in Qdrant
│  Retrieval        │  Up to 5 parallel searches
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│  WRRF Fusion      │  Weighted Reciprocal Rank Fusion
│                   │  Score(doc) = Σ (weight_m / (k + rank_m(doc)))
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│  ZeroEntropy      │  Rerank top-K fused results
│  zerank-2         │  265ms latency, $0.025/M tokens
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│  Context Assembly │  Build multimodal prompt for LLM generation
│  + LLM Answer     │  Include text, transcripts, image descriptions, timestamps
└──────────────────┘
```

### Default Modality Weights for WRRF

| Query Type | text_dense | sparse | image_dense | audio_text | video_scene | doc_multi |
|-----------|:---:|:---:|:---:|:---:|:---:|:---:|
| General knowledge | 1.0 | 0.8 | 0.3 | 0.5 | 0.3 | 0.5 |
| Visual/diagram | 0.3 | 0.3 | 1.0 | 0.0 | 0.5 | 0.8 |
| Audio/podcast | 0.5 | 0.5 | 0.0 | 1.0 | 0.3 | 0.0 |
| Video content | 0.3 | 0.3 | 0.3 | 0.5 | 1.0 | 0.0 |
| Document/PDF | 0.5 | 0.5 | 0.3 | 0.0 | 0.0 | 1.0 |

### ModaRoute: Intelligent Query Routing

Instead of searching all 6 named vectors for every query, classify the query and route to relevant modalities only. This reduces compute by ~41% with no measurable quality loss.

---

## Cost Projections

### Monthly API Costs (Typical PKM Load)

For ~200 articles, ~20 PDFs, ~10 YouTube videos (avg 30 min), ~10 podcasts (avg 60 min):

| Operation | API | Volume | Cost |
|-----------|-----|--------|------|
| Text embedding | Voyage AI voyage-3.5 | ~5M tokens | **$0.30** |
| Audio transcription | Deepgram Nova-3 | 600 min | **$2.58** |
| Video understanding | TwelveLabs Marengo 3.0 | 300 min | **$0.45** |
| Document parsing | Reducto | ~400 pages | **$2–5** |
| Image descriptions | Gemini 3 Pro | ~100 images | **$0.50–1.00** |
| Multimodal embedding | Cohere Embed v4 | ~1M tokens + ~200 images | **$0.50–1.00** |
| Reranking | ZeroEntropy zerank-2 | ~1000 searches | **$0.50–1.00** |
| **Total API costs** | | | **~$7–12/month** |

### Infrastructure Costs

| Component | Self-Hosted Cost |
|-----------|-----------------|
| VPS (4 vCPU, 8GB RAM, 200GB SSD) | ~$15–25/month |
| Domain + SSL (Caddy) | ~$1/month |
| **Total infrastructure** | **~$16–26/month** |

### Total Monthly Cost: **~$23–38/month**

Compare with the current text-only system (~$15/month for API calls + VPS). Adding full multimodal support costs roughly **$8–23/month extra** — entirely from cloud API costs.

---

## Final Recommendations

### Immediate Actions (Phase 1)

1. **Replace text embeddings**: OpenRouter text-embedding-3-large → **Voyage AI voyage-3.5**
   - Better retrieval (+8.26%), cheaper ($0.06 vs $0.13/M tokens)
   - New client: `packages/clients/src/voyage/`

2. **Replace reranker**: Cohere Rerank 3.5 → **ZeroEntropy zerank-2**
   - #1 quality, 2x cheaper, 2.3x faster
   - Update client: `packages/clients/src/cohere/` → `packages/clients/src/zeroentropy/`

3. **Add audio pipeline**: **Deepgram Nova-3**
   - New client + Inngest function for podcast/audio processing
   - Transcripts → Voyage embed → Qdrant `audio_text` named vector

### Phase 2: Image + Video

4. **Add image understanding**: **Gemini 3 Pro** for descriptions + **Cohere Embed v4** for image embeddings
   - New Qdrant named vector: `image_dense`
   - Inngest function: detect image URLs → download → describe → embed

5. **Add video pipeline**: **TwelveLabs Marengo 3.0**
   - New Qdrant named vector: `video_scene` (512d)
   - Inngest function: yt-dlp → Marengo embed + Deepgram transcript → Qdrant

### Phase 3: Documents + Fusion

6. **Add document parsing**: **Reducto** for PDFs with tables/charts
   - Structured extraction → chunk → Voyage embed → Qdrant `text_dense`
   - Page images → Cohere Embed v4 → Qdrant `image_dense`

7. **Add WRRF fusion**: Weighted Reciprocal Rank Fusion at query layer
   - ModaRoute query classification → selective retrieval → WRRF → ZeroEntropy rerank

8. **Add cross-modal concepts**: Extract concepts from all modalities → Neo4j
   - Link related content across modalities in the knowledge graph

### What NOT to Change

| Keep | Why |
|------|-----|
| PostgreSQL + Drizzle | Gold standard, no better alternative |
| Qdrant | Best named vectors + multi-vector + sparse for multimodal |
| Neo4j + GDS | Irreplaceable for graph algorithms |
| Inngest | Best fit for pipeline complexity |
| Bun + TypeScript | Correct runtime choice |
| Hono + tRPC | Correct API framework |
| React + Vite | Correct web UI framework |

### Stack Summary

```
CLOUD APIs                          SELF-HOSTED INFRASTRUCTURE
─────────                           ──────────────────────────
Voyage AI voyage-3.5  (text embed)  PostgreSQL + Drizzle  (relational)
Gemini 3 Pro          (vision)      Qdrant                (vectors)
TwelveLabs Marengo 3.0 (video)     Neo4j + GDS           (graph)
Deepgram Nova-3       (audio)       Inngest               (orchestration)
Reducto               (documents)   Hono + tRPC           (API)
ZeroEntropy zerank-2  (reranking)   React + Vite          (web UI)
Cohere Embed v4       (multimodal)  Bun                   (runtime)
OpenRouter GPT-5.1 Mini (LLM)      Docker Compose        (deployment)
```

---

## Sources

### Text Embeddings
- [Voyage AI voyage-3.5 announcement](https://blog.voyageai.com/2025/05/20/voyage-3-5/)
- [Voyage AI voyage-3-large benchmarks](https://blog.voyageai.com/2025/01/07/voyage-3-large/)
- [Embedding Models: OpenAI vs Gemini vs Cohere 2026](https://research.aimultiple.com/embedding-models/)
- [Best Embedding Models 2025: MTEB Scores](https://app.ailog.fr/en/blog/guides/choosing-embedding-models)
- [Cohere Embed v4 announcement](https://cohere.com/blog/embed-4)

### Vision
- [Google Gemini 3 Benchmarks](https://www.vellum.ai/blog/google-gemini-3-benchmarks)
- [Gemini 3 Pro Pricing](https://pricepertoken.com/pricing-page/model/google-gemini-3-pro-preview)
- [Top Vision Language Models 2026](https://www.datacamp.com/blog/top-vision-language-models)
- [2025 LLM Review](https://atoms.dev/blog/2025-llm-review-gpt-5-2-gemini-3-pro-claude-4-5)

### Video
- [TwelveLabs Marengo 3.0](https://www.twelvelabs.io/blog/marengo-3-0)
- [TwelveLabs pricing](https://www.twelvelabs.io/pricing)
- [Marengo 3.0 on Amazon Bedrock](https://press.aboutamazon.com/aws/2025/12/twelvelabs-launches-its-most-powerful-video-understanding-model-marengo-3-0-on-twelvelabs-and-amazon-bedrock)

### Audio
- [Deepgram Nova-3 introduction](https://deepgram.com/learn/introducing-nova-3-speech-to-text-api)
- [Deepgram pricing](https://deepgram.com/pricing)
- [Speech-to-Text API pricing comparison](https://deepgram.com/learn/speech-to-text-api-pricing-breakdown-2025)
- [Best STT APIs 2026](https://deepgram.com/learn/best-speech-to-text-apis-2026)

### Documents
- [Reducto](https://reducto.ai/)
- [Reducto vs LlamaParse](https://llms.reducto.ai/reducto-vs-llamaparse)
- [Best Document Parsers 2025](https://llms.reducto.ai/best-llm-ready-document-parsers-2025)
- [LlamaParse V2](https://www.llamaindex.ai/blog/introducing-llamaparse-v2-simpler-better-cheaper)

### Reranking
- [Agentset Reranker Leaderboard](https://agentset.ai/rerankers)
- [ZeroEntropy zerank-2](https://www.zeroentropy.dev/articles/zerank-2-advanced-instruction-following-multilingual-reranker)
- [Cohere Rerank 4](https://cohere.com/blog/rerank-4)
- [Voyage Rerank 2.5](https://blog.voyageai.com/2025/08/11/rerank-2-5/)

### Vector Databases
- [Top Open Source Vector Databases 2025](https://medium.com/@fendylike/top-5-open-source-vector-search-engines-a-comprehensive-comparison-guide-for-2025-e10110b47aa3)
- [Qdrant vs pgvector](https://medium.com/@TheWake/qdrant-vs-pgvector-theyre-the-same-speed-5ac6b7361d9d)
- [Qdrant Memory Consumption](https://qdrant.tech/articles/memory-consumption/)
- [Qdrant Text Search / BM25](https://qdrant.tech/documentation/guides/text-search/)
- [LanceDB for Multimodal AI](https://decodefirst.com/2025/10/27/lancedb-the-trending-vector-database-for-multimodal-ai/)

### Graph Databases
- [Neo4j vs Memgraph](https://memgraph.com/blog/neo4j-vs-memgraph)
- [FalkorDB vs Neo4j](https://www.falkordb.com/blog/graph-database-performance-benchmarks-falkordb-vs-neo4j/)
- [Memgraph MAGE Library](https://github.com/memgraph/mage)
- [Apple acquires Kuzu](https://www.macrumors.com/2026/02/11/apple-acquires-new-database-app/)
- [Neo4j GDS Community Detection](https://neo4j.com/docs/graph-data-science/current/algorithms/community/)

### Orchestration
- [TypeScript Orchestration Guide](https://medium.com/@matthieumordrel/the-ultimate-guide-to-typescript-orchestration-temporal-vs-trigger-dev-vs-inngest-and-beyond-29e1147c8f2d)
- [Inngest vs Temporal](https://www.inngest.com/compare-to-temporal)
- [Inngest Self-Hosting](https://www.inngest.com/docs/self-hosting)
- [Hatchet Documentation](https://docs.hatchet.run/home)

### Convex.dev
- [Convex Overview](https://docs.convex.dev/understanding/)
- [Convex Vector Search](https://docs.convex.dev/search/vector-search)
- [Convex Limits](https://docs.convex.dev/production/state/limits)
- [Convex Self-Hosting](https://docs.convex.dev/self-hosting)
- [T3 Chat Postmortem](https://news.convex.dev/how-convex-took-down-t3-chat-june-1-2025-postmortem/)
- [Migration Away from Convex](https://stack.convex.dev/how-hard-is-it-to-migrate-away-from-convex)
- [Convex Runtimes](https://docs.convex.dev/functions/runtimes)
- [Convex Pricing](https://www.convex.dev/pricing)
