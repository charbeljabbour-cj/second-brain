# Technical Spec: my-second-brain

## 1. Scope

`my-second-brain` is a web-first personal knowledge system built around:

- ingestion from Readwise Reader and Readwise Highlights
- human review of generated highlight proposals
- indexing into vector and graph stores
- retrieval through search, ask, and graph exploration
- multimodal ingest for files and URLs from the web UI

The legacy chat interface is deprecated and removed from the active runtime architecture.

## 2. Architecture

### Services

- `services/frontend`
  - Vite SPA
  - production served by Nginx
  - talks to the API through `/trpc` and upload endpoints

- `services/api`
  - Hono + tRPC API
  - Clerk bearer auth for browser requests
  - HMAC auth for machine-to-machine calls

- `services/worker`
  - background processing for media/document pipelines
  - health endpoint and Inngest-facing functionality

- `services/workflows`
  - Inngest functions and orchestration endpoints
  - scheduled and event-driven sync/index tasks

### Packages

- `packages/domain`
  - pure entities, enums, and domain services

- `packages/app`
  - use cases and repository/client ports

- `packages/clients`
  - Postgres, Readwise, OpenRouter, Voyage, ZeroEntropy, Neo4j, Qdrant, and other adapters

- `packages/shared`
  - Result helpers, errors, logging, telemetry, env access, AI pricing

## 3. Data Stores

- PostgreSQL
  - documents
  - proposals
  - approvals
  - rejections
  - runs
  - events
  - ai_usage
  - embeddings_cache
  - indexing_jobs

- Qdrant
  - vector retrieval and chunk storage

- Neo4j
  - concept/entity graph and graph traversal support

## 4. Core Flows

### Reader Sync

1. Frontend calls API mutation for Reader sync
2. API invokes application use case through typed dependencies
3. Documents are stored in Postgres
4. Worker/workflows can generate proposals and indexing jobs

### Highlights Sync

1. Frontend triggers recent or full highlights sync
2. API fetches Readwise highlights and upserts them idempotently
3. Existing highlights are not duplicated

### Review Flow

1. User opens review queue in the web UI
2. API serves documents and proposal candidates
3. User approves, rejects, edits, or bulk-approves candidates
4. Approved results are committed back into downstream storage and publishing flows

### File / Media Ingest

1. Browser uploads file to `/api/uploads`
2. API stores the file and returns a public URL
3. Frontend submits ingest metadata through tRPC
4. Worker/workflows process the asset by modality

### Text Embedding Routing

1. Text and transcript vectors use Voyage `voyage-4-large` directly at 1,024 dimensions
2. Direct Voyage remains the primary route for normal indexing and retrieval
3. Capacity, rate-limit, network, and provider-outage failures can fall back to the exact same
   `voyageai/voyage-4-large` model through OpenRouter
4. Authentication and invalid-request failures do not fall back, because changing routes would not
   correct those failures
5. Both routes must keep the same model, input type, and vector dimensions so existing Qdrant
   collections remain semantically compatible

### Multimodal Embedding Routing

1. Each Qdrant named vector is a model-specific compatibility boundary:
   - `text_dense` and `audio_text`: Voyage `voyage-4-large`, 1,024 dimensions
   - `image_dense`: Cohere `embed-v4.0`, explicitly pinned to 1,536 dimensions
   - `video_scene_voyage_mm35`: direct Voyage `voyage-multimodal-3.5`, 1,024 dimensions;
     new video ingestion samples three chronological frames per ten-second scene. Historical
     scenes were re-embedded from their stored keyframes. Matching text-query embeddings use
     the same model over required hybrid PQ TLS.
   - `video_scene`: legacy TwelveLabs `marengo3.0`, 512 dimensions; retained only for rollback,
     excluded from active default retrieval. No active TwelveLabs credential or client wiring.
2. Retrieval must embed the query independently with the model that produced each active named
   vector. A vector from one model must never be queried against or written into another model's
   named-vector slot, even when dimensions happen to match.
3. Per-modality embedding and vector-search failures are returned and recorded as degraded-search
   diagnostics. Successful modalities may still return results, but failures must not be silently
   converted into empty result sets.
4. When Cohere image embedding is temporarily unavailable, ingestion keeps the asset and its
   Voyage description vector, then emits a dedicated durable backfill event. The backfill retries
   only `image_dense`, preserving existing vectors and payloads.
5. Any future alternate multimodal model must use a separate named vector and model-specific query
   embedder. Results from separate spaces are combined by rank fusion, never by comparing or mixing
   their raw vector coordinates or cosine scores.

## 5. Authentication

- Browser:
  - Clerk bearer token

- Internal services:
  - HMAC shared secret

- Publicly readable uploads:
  - served by the API under `/uploads/:name`

## 6. Deployment

### Dokploy

Production uses three Dokploy compose apps:

- `my-second-brain-data`
- `my-second-brain-app`
- `my-second-brain-frontend`

The app stack includes a dedicated `migrate` service that runs `bun run db:migrate` before `api`, `worker`, and `workflows` start.

### Public Edge

- `api.<domain>`
- `worker.<domain>`
- `workflows.<domain>`
- `<domain>` and optionally `www.<domain>` for frontend

## 7. Operational Notes

- Root `bun run typecheck` runs Turbo workspace checks
- The legacy chat service is intentionally absent from deploy, dev, and CI paths
- Migration `0003_rare_namor.sql` drops the obsolete legacy session table

## 8. Non-Goals

- chat-based UI runtime
- legacy chat webhook handling
- legacy chat session persistence
- legacy chat alert transport
