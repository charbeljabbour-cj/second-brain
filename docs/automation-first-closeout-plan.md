# Automation-First Closeout Plan

Status: Draft implementation closeout plan
Date: 2026-06-28
Related docs:

- [Full Vision Plan](full-vision-plan.md)
- [Automation-First Implementation Plan](automation-first-implementation-plan.md)
- [System Overview](system-overview.html)
- [ADR 0002: Gap Queue automation is permissioned by source type](adr/0002-gap-queue-automation-is-permissioned-by-source-type.md)
- [ADR 0010: Knowledge Synthesis policy defaults](adr/0010-knowledge-synthesis-policy-defaults.md)

## Goal

Close the remaining automation gaps so the system runs automatically from source ingestion to usable knowledge, without owner approval before knowledge enters the KB.

The owner should only make normal workflow decisions at three points:

1. What to save, tag, upload, or connect.
2. What to create in Creator.
3. Whether to approve final public publishing.

Everything between ingestion and Creator should be automated, observable, auditable, and recoverable.

## Product Stance

The system is not a review queue. It is an automated knowledge engine.

Reader, Readwise, uploads, URLs, audio, video, images, PDFs, documents, and future connectors should all converge into the same Knowledge Assembly pipeline. Review, Gap Queue, Atlas diagnostics, graph diagnostics, and Vector KB diagnostics are operational surfaces, not required user work.

## Findings To Close

### 1. Decision touchpoints must not rely on heuristics alone

Semantic workflow decisions need LLM-backed structured decisions, not only thresholds or deterministic string matching.

Closeout work:

- Wire the Decision Service into every semantic decision point.
- Keep deterministic code for hard policy, validation, idempotency, access checks, and safety boundaries.
- Persist every LLM decision with prompt key, prompt version, model, schema version, confidence, rationale, structured output, usage when available, and correlation ID.

Decision touchpoints:

| Decision type | Purpose | Required behavior |
| --- | --- | --- |
| `source_profile_classification` | Decide source completeness, usable material, limitations, and recovery gaps. | Source Profile creation should use LLM judgment when the source shape is semantically ambiguous. |
| `gap_queue_routing` | Decide whether a gap should auto-run, defer, or stay manual-only. | Gap Queue should only require owner action for true access, legal, credential, or identity blockers. |
| `concept_canonicalization` | Merge, alias, relate, contradict, or create graph concepts. | Graph concepts should not duplicate near-identical meanings or unsafe merges. |
| `topic_anchor_resolution` | Select or create stable superset topics. | Frozen or anchor topics should be system-selected from repeated evidence, not owner-maintained by default. |
| `topic_variant_resolution` | Attach observed topic variants to anchors. | Similar topics can remain distinct while rolling up to a durable superset topic. |
| `topic_page_refresh_materiality` | Decide whether new evidence warrants Topic Page regeneration. | Topic Pages should refresh when evidence materially changes, not just because a scheduled cap hit. |
| `creator_grounding_risk` | Decide whether generated content is grounded enough before publishing approval. | Weakly grounded drafts should require revision or explicit review before external publishing. |

### 2. Knowledge Assembly must be the shared pipeline for every source

No modality should end at parsing, transcription, vision analysis, or vector indexing.

Closeout work:

- Ensure every source type emits or delegates to `pkm/source.ready_for_synthesis`.
- Ensure Knowledge Assembly runs chunking, embeddings, optional highlights, claims, evidence, examples, open questions, tensions, graph sync, topic resolution, and Topic Page generation.
- Ensure zero-highlight documents continue through the full pipeline.

Source types that must converge:

- Reader automatic ingestion
- Reader manual tag ingestion
- Readwise highlights
- URL ingestion
- Uploads
- PDFs
- Documents
- Audio
- Video
- Images and embedded images

### 3. Gap Queue must become automated recovery

Gap Queue should show what the system is doing or cannot do, not ask the owner to operate the KB.

Closeout work:

- Auto-run all safe recovery, reprocessing, enrichment, embedding, graph, and topic jobs.
- Remove `owner_must_decide_if_partial_source_is_enough` as a normal blocker.
- Use `gap_queue_routing` for semantic safety decisions.
- Keep manual-only status for restricted material, missing credentials, legal/access blockers, and ambiguous source identity.

Safe gap executors:

- `fetch_reader_html`
- `fetch_public_transcript`
- `reprocess_uploaded_file`
- `parse_owned_document`
- `transcribe_uploaded_media`
- `rerun_enrichment`
- `rerun_embeddings`
- `rerun_graph_extraction`
- `rerun_topic_synthesis`

### 4. Topic anchors should be automatic

The system should automatically identify durable superset topics and attach observed topic variants to them.

Closeout work:

- Use exact alias lookup as a fast path.
- Use lexical/vector retrieval to find candidate anchors.
- Use LLM structured decisions to select an anchor, create a new anchor, or keep a variant unanchored.
- Persist topic relations with confidence, rationale, method, and evidence.
- Let observed topics remain distinct when they carry different meaning.

Example:

- Anchor topic: `Production`
- Observed variants: `shipping to production`, `production systems`, `productization`
- The variants remain searchable as their own labels while rolling up to the `Production` anchor when evidence supports that relation.

### 5. Graph knowledge must represent documents, chunks, highlights, topics, concepts, and claims

The graph should behave as a knowledge map, not just a concept search result.

Closeout work:

- Show all graph knowledge by default.
- Include document, chunk, highlight, topic, concept, claim, evidence, example, open question, and tension nodes where available.
- Create relationships between documents and highlights, documents and chunks, chunks and claims, claims and evidence, claims and topics, topics and anchors, concepts and related concepts.
- Support directional, bidirectional, and typed relationships such as `related_to`, `supports`, `contradicts`, `broader_than`, `narrower_than`, `mentions`, `has_chunk`, and `has_highlight`.
- Size nodes by connectivity or knowledge weight.
- Keep an Obsidian-like graph experience as the product benchmark.

### 6. Batch limits must create continuation work

Cost and latency caps are allowed, but they must not silently skip eligible work.

Closeout work:

- Persist remaining eligible Topic Page work after per-run caps.
- Resume pending topic generation and refresh work in later scheduled runs.
- Track pending, running, complete, failed, and deferred states.
- Make continuation visible in automation status surfaces.

### 7. Observability surfaces should prove the pipeline ran

The owner needs practical places to inspect generated knowledge without using search as the only verification path.

Closeout work:

- Vector KB should show all embeddings and allow filtering by chunks, highlights, summaries, concepts, figures, and other point types.
- Vector KB detail view should show full text, metadata, token count, character count, embedding identifiers, document links, and provenance.
- Document detail should show highlights, chunks, embeddings, token counts, character counts, and synthesis outputs together.
- Atlas should remain read-only by default and show generated Topic Pages, source profiles, evidence, claims, related topics, and related sources.
- Graph should default to all available graph knowledge.

## LLM Decision Contract

Every LLM-backed decision must follow this contract:

1. The prompt lives in the maintained Decision Service registry.
2. The prompt has an explicit version.
3. The model is selected deliberately for the decision type.
4. The model returns structured JSON only.
5. The output is validated against a schema.
6. The parsed decision controls workflow routing.
7. The decision record is persisted before the workflow continues.
8. Low-confidence, invalid, or missing outputs fail closed according to the decision type.

Required persisted fields:

- decision type
- prompt key
- prompt version
- schema version
- model
- input summary
- structured output
- confidence
- rationale
- token usage when available
- workflow run ID or correlation ID
- created timestamp

## Implementation Workstreams

### Workstream A: Finish Decision Service Wiring

1. Wire `source_profile_classification` into Reader, Readwise, upload, URL, and media source profile creation.
2. Wire `gap_queue_routing` into scheduled and manual Gap Queue automation.
3. Wire `topic_page_refresh_materiality` into Topic Page refresh scheduling.
4. Wire `creator_grounding_risk` into Creator draft generation before publish eligibility.
5. Verify `concept_canonicalization` and `topic_variant_resolution` are used in graph and topic workflows.
6. Add tests for valid output, invalid output, low confidence, fallback, and audit persistence.

Done when:

- Every listed decision type has at least one production call site.
- Invalid structured output fails closed.
- Decision records can be inspected for each workflow route.

### Workstream B: Finish Source-To-Knowledge Automation

1. Confirm all source types emit or delegate to `pkm/source.ready_for_synthesis`.
2. Confirm zero-highlight sources still produce chunks, embeddings, synthesis, graph, and Topic Pages.
3. Confirm modality completion events trigger Knowledge Assembly.
4. Confirm re-running the pipeline is idempotent.
5. Confirm remove-tag cleanup deletes document data, vectors, graph nodes, synthesis objects, highlights, chunks, and topic associations.

Done when:

- A representative Reader item, Readwise highlight source, PDF, audio, video, image, and upload can produce usable Atlas, Vector KB, and graph output with no owner approval.

### Workstream C: Finish Gap Queue Automation

1. Remove partial-source owner approval as a normal blocker.
2. Confirm every safe gap type has a concrete executor or workflow event route.
3. Use Decision Service routing for semantic gap decisions.
4. Keep manual-only only for true hard blockers.
5. Update Gap Queue UI copy to read as automation status.

Done when:

- Running eligible gaps completes safe recovery work automatically.
- Manual Gap Queue items are rare, explicit, and justified by hard blockers.

### Workstream D: Finish Topic Anchoring And Topic Pages

1. Auto-select frozen or anchor topics from repeated evidence.
2. Preserve observed topic labels as variants where useful.
3. Persist anchor/variant relations with confidence and rationale.
4. Add continuation for topic generation and refresh caps.
5. Use materiality decisions before regenerating Topic Pages.

Done when:

- Similar topic variants roll up to stable anchors without losing distinct labels.
- Topic generation eventually processes all eligible topics under budget controls.

### Workstream E: Finish Graph And KB Inspection

1. Make graph default to all available graph knowledge.
2. Add document-highlight and document-chunk relationships.
3. Add claim, evidence, topic, concept, example, open-question, and tension relationships.
4. Size nodes by connectivity or knowledge weight.
5. Keep graph controls close to an Obsidian-style knowledge graph.
6. Add full Vector KB point detail views.
7. Add token and character counts for chunks and highlights.
8. Add document detail filters for highlights, chunks, and embeddings.

Done when:

- The UI can prove what was extracted, embedded, synthesized, and linked for any source.

### Workstream F: Update Docs And Product Language

1. Update the system overview to describe automation-first ingestion and synthesis.
2. Update the full vision plan to limit owner decisions to ingestion choices, Creator choices, and final publishing approval.
3. Update ADRs where automation boundaries changed.
4. Update Review and Gap Queue UI copy so neither appears to be a required approval gate.
5. Document hard manual blockers explicitly.

Done when:

- Docs and UI language match runtime behavior.

## Verification Plan

Run automated checks:

- lint
- typecheck
- unit tests
- workflow tests
- database schema check
- service builds
- frontend build

Run representative pipeline checks:

- Reader automatic source ingestion
- Reader manual-tag source ingestion
- Readwise highlight ingestion
- Readwise book highlights-only ingestion followed by optional same-document full-source enrichment from Book Queue
- zero-highlight source ingestion
- PDF or document upload
- EPUB book attachment and PDF/DOCX/PPTX book attachment through the canonical text indexer
- audio or video transcript source
- remove-tag cleanup
- Gap Queue safe executor
- Topic Page continuation
- Creator grounding-risk draft generation

Run UI checks:

- Atlas generated Topic Page inspection
- Document detail highlights/chunks/embeddings inspection
- Vector KB all-points and point-detail inspection
- Graph default all-knowledge view
- Gap Queue automation status view

## Definition Of Done

The closeout is complete when a newly saved or uploaded source can automatically produce:

- Source Profile
- Gap Queue state
- chunks
- generated highlights when useful
- vector embeddings
- Claims
- Evidence
- Examples
- Open Questions
- Tensions
- graph nodes and relationships
- topic labels
- topic anchors and variants
- Topic Pages
- Vector KB inspection records
- Atlas inspection records

No owner approval is required before knowledge enters the KB.

The only normal owner decisions left are:

- what to save, tag, upload, or connect
- what to create in Creator
- whether to approve final public publishing

## Production Acceptance Results

Production qualification was run on 2026-07-26 against the Dokploy deployment.

| Acceptance area | Result | Evidence |
| --- | --- | --- |
| Automatic Reader mode | Passed | A genuinely new, untagged Reader source completed automatic ingestion and reached the committed state without owner approval. |
| Gap Queue automation | Passed | Reader HTML recovery, embedding, enrichment, graph extraction, and topic synthesis gaps dispatched through their production workflows. Only credential, access, legal, or destructive ambiguity blockers remain owner-facing. |
| Strict removal | Passed | The remove lifecycle deleted the test source from PostgreSQL document and synthesis state, Qdrant, Neo4j, search, Atlas, gap state, and source-derived records and assets. |
| Idempotent reingestion | Passed | Two full reruns preserved the same vector, claim, insight, graph-node, and graph-edge identifiers. Counts remained 5 vectors, 5 claims, 5 insights, 16 graph nodes, and 15 graph edges. |
| Cross-surface consistency | Passed | The same source and its derived knowledge were visible through Documents, Vector KB, Graph, Atlas, Search, and Ask My Brain. Ask returned three source-constrained citations with full confidence. |
| Creator grounding | Passed | Draft generation retained claim and evidence grounding, separated speculative commentary, classified grounding risk with the Decision Service, required review for high risk, and persisted the structured decision record. |
| Publishing approval and safety gates | Passed | Internal approval created an immutable snapshot and audit trail. LinkedIn validation and preview reported missing deployment credentials, scheduling was rejected, cancellation was audited, and the cancelled snapshot failed the external-post gate. No external post or publishing job was created. |
| Live publishing and metrics feedback | Blocked by external dependency | Complete qualification requires a connected LinkedIn or X account. LinkedIn currently reports missing `LINKEDIN_ACCESS_TOKEN` and `LINKEDIN_OWNER_URN`; therefore posting, platform metrics ingestion, and live Content Memory feedback were not exercised. |

The production exercise also exposed and closed two operational defects:

- unchanged Readwise highlights-only sources no longer requeue embedding work on every incremental sync
- indexing now applies controlled global concurrency and throttling, preserves priority only for Reader finalization, and filters the reindex-all workflow to its explicit corpus event

The Creator grounding exercise exposed and closed invalid correlation identifiers in decision-record persistence. Workflow correlations now use UUIDs and invalid opaque context identifiers are sanitized before database writes.
