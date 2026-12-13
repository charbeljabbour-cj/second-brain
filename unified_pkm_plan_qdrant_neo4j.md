# Unified Personal Knowledge Management System
## Readwise/Reader Human-in-the-Loop Distiller + “Ask My Brain” (Qdrant Hybrid Search + Neo4j Knowledge Graph)

> **One system, two engines**
> - **Curation engine (Distiller):** turns your Reader inbox into *approved* highlights + summaries (and optionally tags/metadata), then publishes to Readwise and archives the source.
> - **Retrieval engine (Ask My Brain):** hybrid search over **everything** (highlights + full text PDFs/articles + transcripts) plus a **knowledge graph** for connections, exploration, and graph-based expansion.

---

## 0) Goals, constraints, and success metrics

### Goals
1. **Nothing gets lost in Reader**: even unhighlighted items are indexed and searchable.
2. **Human-in-the-loop quality**: AI proposes, you approve → avoids hallucinated quotes, bad tags, noisy graph edges.
3. **Hybrid retrieval**: semantic recall (dense vectors) + keyword precision (sparse vectors / BM25-style).
4. **Knowledge graph + visualization**: see how ideas connect, explore hubs/bridges, and use graph expansion during Q&A.
5. **Work-friendly**: modular services, clear interfaces, auditable outputs (provenance + confidence).

### Non-goals (initial)
- Perfect “truth graph” with causal/contradiction edges everywhere (too noisy at the start).
- Full automated publishing of highlights without review for high-stakes sources.
- Trying to replace Readwise/Reader UI entirely.

### Success metrics
- **Inbox throughput**: docs processed/day; average time/doc to approve.
- **Acceptance rate**: % of AI-proposed highlights accepted (target 70%+ over time).
- **Search quality**: Top-5 answer hit rate, citation usefulness, time-to-answer.
- **Graph quality**: % of edges kept after pruning; community/topic coherence.

---

## 1) Core architecture (services + data stores)

### Stores (chosen)
- **Qdrant** = hybrid retrieval index (dense + sparse vectors; payload filters; optional full-text index).
- **Neo4j** = knowledge graph (nodes/edges, traversal, graph algorithms, visualization tooling).
- **Readwise + Reader** = upstream sources & publishing target.

### Services (recommended)
1. **Ingest Service**
   - Sync Reader documents and Readwise highlights incrementally.
   - Normalizes + stores raw snapshots + metadata.
2. **Distiller Service (Human-in-loop)**
   - Generates highlight proposals + summary + suggested tags/metadata/edges.
   - UI to approve/edit/reject; commits accepted content to Readwise; archives in Reader.
3. **Indexing Service**
   - Chunking, embeddings, sparse encoding; upserts to Qdrant.
   - Writes/updates Neo4j nodes/edges with provenance + confidence.
4. **Query Service (“Ask My Brain”)**
   - Hybrid retrieve from Qdrant → graph expand in Neo4j → rerank → answer with citations.
5. **Web App**
   - Distiller queue UI
   - Ask My Brain search/chat UI
   - Graph Explorer UI

### Event spine (how it stays decoupled)
Define internal events (JSON) so you can swap stores later without refactoring everything:
- `DocumentIngested`
- `ProposalsGenerated`
- `ProposalsApproved`
- `HighlightsPublished`
- `DocumentArchived`
- `IndexUpserted`
- `GraphUpserted`
- `QuestionAsked`
- `AnswerGenerated`

---

## 2) Source ingestion (Reader + Readwise)

### 2.1 Reader ingestion (documents, PDFs, videos, etc.)
Use Reader **Document LIST** for:
- Backfill (“burn-down mode”)
- Incremental sync via `updatedAfter` cursor
- Fetch full HTML via `withHtmlContent=true` when you intend to index full text

Key facts to model:
- Reader highlights and notes are also “Documents” with `parent_id` referencing the parent item.
- `category` can include: `pdf`, `video`, `article`, `rss`, etc.

**Backfill strategy**
- Pull `location=new|later|shortlist` first (your “inbox”).
- Then optionally backfill `archive` in a second pass for full history.

**Incremental strategy**
- Every N minutes, call `list` with `updatedAfter` and/or `pageCursor`.
- Also subscribe to webhooks (if enabled) for near-real-time ingestion.

### 2.2 Readwise ingestion (highlights)
Use Readwise highlights endpoint to fetch:
- New/updated highlights since last sync
- Highlight metadata, tags, notes, source URLs

**Why ingest Readwise if Reader already contains highlights?**
- Readwise is your “published, canonical highlights” layer.
- It’s the output of the Distiller and also includes highlights from books/Kindle/etc.

---

## 3) Human-in-the-loop distiller (the curation engine)

### 3.1 Distiller inputs
For a given Reader `Document`:
- `title`, `author`, `source_url`, `category`, `tags`, `notes`
- full text from `html_content` (or extracted text for PDFs/video transcripts when available)

### 3.2 Proposal generation outputs (per document)
Generate:
1. **3–7 verbatim highlight candidates** (strictly copied text, no invented quotes)
2. **1 summary highlight** (“why this matters” in your words)
3. **Suggested tags** (both “taxonomy tags” and “project tags”)
4. **Suggested concepts/entities**
5. **Suggested edges** (optional; store as *suggestions* with confidence)

> Guardrail: highlight candidates must be verbatim spans from the source text.  
> Use a “verbatim check”: ensure candidate text is a substring of the extracted document text.

### 3.3 Approval UX (fast review loop)
Core workflow:
- Show the document context + proposed highlights.
- Actions:
  - Approve all / Approve selected
  - Edit highlight text (should keep substring check)
  - Reject + optionally provide feedback (“too generic”, “wrong section”, etc.)
  - Skip (leave in Reader but still index full text)

Keyboard-first UI is a large productivity multiplier (approve, next, edit, skip).

### 3.4 Commit flow (publishing + state updates)
On commit:
1. **Publish** approved highlights to Readwise:
   - `text`, `title`, `author`, `source_url`
   - optional: `note`, `tags`
2. **Archive** the Reader document (and add tags like `distilled/approved`).

On skip:
- Optionally tag doc as `distilled/skipped` but still index full text.

---

## 4) Indexing design (Qdrant)

### 4.1 What gets indexed
Index both:
- **Curated**: approved highlights + summary highlight
- **Raw**: full document chunks (even if never highlighted)
- Optional: your own notes, Q&A answers you “save back”

### 4.2 Chunking strategy
- Convert HTML → text preserving paragraph boundaries.
- Chunk size: ~200–500 tokens (paragraph-aware).
- Store stable IDs:
  - `doc_id`, `chunk_id`, `highlight_id`
- Store offsets/hashes for traceability:
  - `text_hash`, `char_start`, `char_end`, `section_hint`

### 4.3 Qdrant collection schema (recommended)
One collection, multiple vector fields:
- Dense vector: `text-dense`
- Sparse vector: `text-sparse`

Payload fields (minimum):
- `point_type`: `chunk | highlight | summary | note`
- `doc_id`, `chunk_id` (nullable), `highlight_id` (nullable)
- `title`, `author`, `source_url`
- `category` (article/pdf/video/…)
- `location` (new/later/archive/…)
- `tags` (array)
- `created_at`, `updated_at`
- `provenance`: `{source: reader|readwise, pipeline_version, model, prompt_hash}`

Indexes:
- Payload indexes for frequent filters (doc_id, point_type, tags, category, location).

### 4.4 Hybrid retrieval approach (how search works)
When searching:
1. Run dense similarity (semantic)
2. Run sparse similarity (keyword precision)
3. Fuse scores (RRF or Qdrant’s hybrid patterns)
4. Optional: rerank using a late-interaction model for extra precision (phase 3+)

---

## 5) Knowledge graph design (Neo4j)

### 5.1 Node types (MVP)
- `Document`
- `Chunk`
- `Highlight`
- `Concept` (topics / key phrases)
- `Entity` (people/orgs/tools; optional in MVP)

### 5.2 Relationship types (MVP)
- `(Document)-[:HAS_CHUNK]->(Chunk)`
- `(Document)-[:HAS_HIGHLIGHT]->(Highlight)`
- `(Chunk)-[:MENTIONS {weight, provenance}]->(Concept)`
- `(Highlight)-[:ABOUT {weight, provenance}]->(Concept)`
- `(Concept)-[:RELATED_TO {weight, reason, provenance}]->(Concept)`

### 5.3 Provenance + confidence (non-negotiable)
Every AI-created concept/entity/edge should include:
- `confidence` (0–1)
- `method` (rules|llm|embedding|cooccur)
- `model`, `prompt_version`, `created_at`
- `source_doc_id` or `source_point_id`

This is what lets you:
- prune low-confidence edges
- re-run enrichment safely
- debug “why is this connected?”

### 5.4 Community detection & “topic maps” (upgrade)
Once you have enough nodes/edges, run community detection to:
- create `Community` nodes
- annotate concepts/documents with community IDs
- drive navigation (“show me clusters of thought”)

---

## 6) Ask My Brain (query pipeline: Qdrant + Neo4j together)

### 6.1 Query flow
1. **Hybrid retrieval (Qdrant)**:
   - get top-K points (chunks/highlights) with payload
2. **Graph grounding (Neo4j)**:
   - fetch the subgraph around retrieved points:
     - Concepts they mention
     - Documents they belong to
     - Neighbor Concepts within 1–2 hops
3. **Graph expansion**:
   - pull additional candidate points from Qdrant constrained by graph concepts (optional but powerful)
4. **Rerank** (optional):
   - rerank candidates for best final citations
5. **Answer generation**:
   - generate answer with explicit citations to source chunks/highlights
6. **(Optional) Write back**:
   - Save answer as a Reader document, or as a note/highlight for future reuse.

### 6.2 What “good answers” look like
- Short synthesis + bullet points
- 3–7 citations (each citation links to Reader/Readwise source_url)
- “Related concepts” suggestions (graph-driven)
- “Follow-up questions” suggestions (graph-driven)

---

## 7) External API surface (your app’s endpoints)

> Keep the endpoints from the original Distiller plan, and add a search/graph layer.

### Distiller endpoints (carry over)
- `POST /api/sync` — backfill + incremental sync from Reader/Readwise
- `POST /api/propose/:doc_id` — generate proposals for a doc
- `GET /api/next` — get next queued doc
- `POST /api/commit/:doc_id` — publish highlights + archive doc + enqueue indexing
- `POST /api/skip/:doc_id` — mark skipped (still index full text)

### Retrieval endpoints (new)
- `POST /api/search` — hybrid search (Qdrant), returns ranked point IDs + payload
- `POST /api/ask` — Ask My Brain: hybrid → graph expand → answer
- `GET /api/graph/subgraph?focus=concept:<name>&depth=2` — graph explorer
- `GET /api/graph/doc/:doc_id` — doc-centered subgraph

---

## 8) Deployment plan (work-ready)

### Local dev
- Docker Compose:
  - Qdrant
  - Neo4j
  - API service
  - Web app

### Staging/prod
- Either:
  - Kubernetes (recommended if this will grow)
  - or Docker on a VM (simplest)
- Secrets management for:
  - Readwise token
  - LLM API keys (if any)
  - Qdrant/Neo4j credentials

### Security notes
- Store Readwise/Reader tokens encrypted at rest.
- Keep full-text ingestion compliant (be mindful of sensitive docs).
- Add per-user or per-tenant isolation if multi-user is planned.

---

## 9) Phased roadmap (deliver value early)

### Phase 0 — Foundation (1–2 weeks)
- Backfill Reader inbox (list + pagination)
- Minimal Distiller UI
- Proposal generation + verbatim checks
- Commit to Readwise + archive in Reader

### Phase 1 — Retrieval MVP (2–4 weeks)
- Chunking + embeddings + sparse encoding
- Qdrant indexing for chunks + highlights
- `/api/search` hybrid retrieval
- Ask My Brain basic answers with citations

### Phase 2 — Knowledge Graph MVP (2–4 weeks)
- Neo4j schema + upserts (Document/Chunk/Highlight/Concept)
- Entity/topic extraction (simple)
- Graph Explorer UI (Bloom or Cytoscape.js)
- Graph expansion during Q&A (1 hop)

### Phase 3 — Quality upgrades (ongoing)
- Better concept canonicalization (aliases)
- Community detection (Leiden/Louvain)
- Reranking (late interaction)
- Feedback loop: “why rejected?” → improve distiller prompts
- Personal “memory” features: save Q&A as notes/highlights

---

## 10) Key implementation details (to avoid pain later)

### Stable IDs
- Use upstream IDs as primary keys:
  - Reader `document.id`
  - Readwise `highlight.id`
- Create your own `chunk_id` deterministically:
  - `chunk_id = sha1(doc_id + section_index + char_start + char_end)`

### Deletions & sync
- If a Reader doc is deleted, decide:
  - keep index entries (historical) vs delete from Qdrant/Neo4j
- If Readwise highlight is edited, propagate updates.

### Observability
- Log each run (sync, propose, commit, index) with:
  - counts, durations, errors
- Store a minimal `runs` table + `errors` table for auditing.

---

## References (docs you’ll use while implementing)
- Readwise Reader API (Document LIST, withHtmlContent, categories, etc.)
- Qdrant: sparse vectors & hybrid search
- Qdrant: reranking hybrid search workflows
- Neo4j: vector index querying (`db.index.vector.queryNodes`)
- Neo4j GDS: community detection algorithms (Leiden/Louvain)

(Include the official URLs in your internal engineering doc or README.)
