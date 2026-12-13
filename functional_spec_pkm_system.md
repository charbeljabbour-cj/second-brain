# Functional Spec: my-second-brain

## Product Goal

Provide a single web application for collecting, curating, indexing, and retrieving knowledge from Readwise and user-supplied media.

## Primary User Journeys

### 1. Sync Reader Content

- User opens the ingest page
- User triggers a Reader sync
- Newly fetched documents appear in the library and review flows

### 2. Sync Existing Readwise Highlights

- User triggers a recent or full highlights sync from the ingest page
- System pulls highlights into the knowledge base without duplicating existing records
- Synced highlights become searchable and available to downstream indexing

### 3. Review Proposed Highlights

- User opens the review queue
- System shows document context and candidate highlights
- User can approve, reject, edit, or approve all
- Approved content flows into the curated knowledge set

### 4. Upload Files or Ingest URLs

- User uploads a local file or submits a media/document URL
- System stores the asset reference
- Worker and workflow services process the content by modality
- Resulting content becomes available in search, ask, and graph flows

### 5. Search and Ask

- User searches the library for documents, chunks, or concepts
- User asks a question against indexed knowledge
- System returns ranked results, citations, and connected graph context

### 6. Explore Graph Context

- User opens the graph view for related concepts/documents
- System renders graph relationships derived from Neo4j-backed knowledge links

## Functional Requirements

- FR-1: Web UI is the only supported end-user interface
- FR-2: Reader sync must be user-triggerable from the web UI
- FR-3: Highlight sync must support both incremental and full pulls
- FR-4: Sync operations must be idempotent with respect to existing records
- FR-5: Review UI must expose document context and candidate actions
- FR-6: File uploads must support authenticated browser flows
- FR-7: URL/media ingest must support modality-aware processing
- FR-8: Search and ask flows must work over the current indexed corpus
- FR-9: Deployment must run database migrations before app services start

## Deprecated Behaviors

The following are intentionally out of scope:

- chat-command UX
- inline button workflows in messaging clients
- webhook-based user interaction
- session state for a legacy chat interface
