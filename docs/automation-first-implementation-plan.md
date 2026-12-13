# Automation-First Implementation Plan

Status: Accepted implementation plan
Date: 2026-06-28
Scope: Close the automation, decision, Gap Queue, graph/topic, and documentation findings from the end-to-end system review.
Source: End-to-end review of the full vision plan, system overview, ingestion workflow, synthesis pipeline, Gap Queue, graph/topic resolution, Atlas, Vector KB, and Creator decision points.

## Goal

Make the system automation-first from ingestion to usable knowledge.

When a source enters through Readwise Reader, Readwise highlights, uploads, URL ingestion, audio, video, image, or structured documents, the system should automatically:

1. Classify the source and its usable material.
2. Process modality-specific content into source material.
3. Chunk and embed the source.
4. Extract highlights where useful.
5. Extract Claims, Evidence, Examples, Open Questions, and Tensions.
6. Resolve topics and graph concepts.
7. Sync vector knowledge and graph knowledge.
8. Generate or refresh Topic Pages in Atlas.
9. Resolve safe Gap Queue work automatically.
10. Leave the user with Creator work and explicit Publishing Approval only.

The user should not approve ingestion, highlights, claims, topics, graph relationships, or safe recovery work before knowledge enters the KB.

## Product Stance

The normal user workflow should be:

1. Save or create knowledge in Reader, Readwise, uploads, URLs, audio, video, or documents.
2. Read the Atlas, graph, documents, and Vector KB as observability and knowledge surfaces.
3. Use Creator to produce posts, training material, drafts, or other content.
4. Approve final public publishing when publishing is enabled.

Review screens, Gap Queue, graph diagnostics, and synthesis hardening should remain available as observability/admin tooling, not as required daily workflow.

## Architectural Principles

- Use deterministic code for hard policy, validation, idempotency, retries, schema enforcement, permission checks, and safety guardrails.
- Use LLM decisions for semantic or judgment-heavy workflow decisions.
- Every LLM decision must use a maintained system prompt, prompt version, explicit model choice, structured JSON output, confidence, rationale, and persisted audit metadata.
- No modality should have a private dead-end pipeline. All source types must converge into the same Knowledge Assembly pipeline.
- Highlights are useful artifacts, not a prerequisite for knowledge extraction.
- Batch limits are allowed for cost control, but they must create continuation work instead of silently dropping remaining work.

## Findings To Close

### Closure Matrix

| Finding | Primary fix | Supporting fix | Done when |
| --- | --- | --- | --- |
| Non-text modalities stop before synthesis | Phase 2 Knowledge Assembly workflow | Phase 4 modality completion bridges | Audio, video, image, and parsed documents produce synthesis, graph, vector, and Atlas output without manual action. |
| Direct pipeline depends on highlights | Phase 3 optional highlight stage | Phase 2 shared source-ready workflow | Zero-highlight documents still produce chunks, embeddings, claims, graph nodes, and topic pages. |
| Judgment routing uses heuristics | Phase 1 Decision Service | Phase 6 graph/topic integration | Semantic decisions are LLM-backed, schema-validated, prompt-versioned, and auditable. |
| Gap Queue has policy but limited execution | Phase 5 safe gap executors | Phase 1 gap routing decisions | Safe gaps run automatically; only real access, legal, credential, or corruption-risk blockers require owner action. |
| Topic work has hard caps | Phase 7 topic backlog continuation | Phase 6 topic anchor decisions | Batch limits create resumable work instead of permanently skipping eligible topics. |
| Docs still imply review-first workflow | Phase 8 docs and UI language | All runtime changes above | System overview and full vision describe automation-first behavior with Review and Gap Queue as observability/admin surfaces. |

### Finding 1: Non-text modalities stop before knowledge synthesis

Current risk:

- Audio, video, image, and structured document processors parse, transcribe, analyze, and embed.
- Their completion events do not automatically trigger the same Claims, Evidence, graph, topic, and Atlas pipeline as Reader text.

Target:

- Every modality emits a shared source-ready event once usable source material exists.
- A single Knowledge Assembly workflow consumes that event.

### Finding 2: Direct pipeline depends on highlight candidates

Current risk:

- Direct Reader ingestion throws when zero highlight candidates are auto-approved.
- Synthesis, graph sync, and Topic Page generation can be skipped even when source material exists.

Target:

- Highlight generation may produce zero highlights without failing the pipeline.
- Claims, Insights, graph sync, topic resolution, and Topic Pages still run from source material or chunks.

### Finding 3: Judgment routing still uses deterministic heuristics

Current risk:

- Source Profile classification, Gap Queue priority, some graph canonicalization, and frozen-topic matching use deterministic heuristics.
- Some graph canonicalization code still contains a placeholder human-review path.

Target:

- Semantic decisions use the Decision Service with structured LLM output.
- Deterministic heuristics can stay only as fast prefilters or hard validation guardrails.

### Finding 4: Gap Queue has broad policy but narrow execution

Current risk:

- The default Gap Queue executor only locally handles Reader HTML fetches.
- Other safe gap types can remain visible but not automatically resolved.

Target:

- Every safe gap type maps to a concrete executor or workflow event.
- Gap Queue becomes an automated recovery/backfill queue with a read-only operational UI.

### Finding 5: Topic generation and refresh have hard caps

Current risk:

- Direct pipeline creates at most 8 Topic Pages.
- Scheduled refresh processes at most 5 high-value topics per run.
- Remaining eligible work can be skipped unless another path picks it up.

Target:

- Batch limits create continuation work.
- Eligible topics are processed eventually under budget controls.

### Finding 6: System overview still frames review as normal workflow

Current risk:

- The system overview still presents human review and claim review as normal flow steps.
- That conflicts with the current automation-first product stance.

Target:

- Docs describe review as diagnostics, audit, and exception handling.
- The main workflow is automatic until Creator or final Publishing Approval.

## Phase 1: Add A Shared Decision Service

Create a reusable application-layer Decision Service.

### Required capabilities

- Prompt registry keyed by decision type.
- Prompt versions stored with each decision.
- Model choice stored with each decision.
- JSON schema per decision type.
- Structured output validation.
- Confidence and rationale in every result.
- Audit persistence for input summary, output, model, prompt version, usage, and correlation ID.
- Retry and fallback policy.

### Initial decision types

- `source_profile_classification`
- `gap_queue_routing`
- `concept_canonicalization`
- `topic_anchor_resolution`
- `topic_variant_resolution`
- `topic_page_refresh_materiality`
- `creator_grounding_risk`

### Decision touchpoints

| Decision type | Used for | Model class | Structured output must include | Fallback policy |
| --- | --- | --- | --- | --- |
| `source_profile_classification` | Decide source modality, completeness, usable material, and missing context. | Fast reasoning model | source profile fields, confidence, limitations, missing material, runnable gaps | Proceed with conservative profile when enough source text exists; otherwise create safe recovery gap. |
| `gap_queue_routing` | Decide whether a gap is safe to auto-run, defer, or manual-only. | Fast reasoning model | route, safety reason, required credentials, confidence | Fail closed to deferred/manual-only for permission, legal, credential, or identity ambiguity. |
| `concept_canonicalization` | Merge, alias, relate, or create graph concepts. | Strong reasoning model | action, target concept when relevant, relation type, confidence, rationale | Create distinct concept rather than unsafe merge when confidence is low. |
| `topic_anchor_resolution` | Select or create stable superset frozen topics. | Strong reasoning model | selected anchor or new anchor, relation, confidence, rationale | Create candidate anchor only when evidence supports it; otherwise keep observed topic unanchored temporarily. |
| `topic_variant_resolution` | Attach semantically similar observed topics to frozen anchors while preserving distinct labels. | Strong reasoning model | anchor, observed topic relation, confidence, evidence | Preserve observed topic as distinct and record low-confidence relation instead of overwriting meaning. |
| `topic_page_refresh_materiality` | Decide whether a topic page needs regeneration after new evidence arrives. | Fast reasoning model | refresh decision, reason, urgency, confidence | Queue refresh only when materiality is clear or evidence changed substantially. |
| `creator_grounding_risk` | Decide if generated content is sufficiently grounded before final publish approval. | Strong reasoning model | risk level, unsupported claims, missing citations, confidence | Block or require revision before publishing when grounding is weak. |

Every touchpoint must persist:

- prompt key and prompt version
- model name
- schema version
- input summary
- structured output
- confidence
- rationale
- token usage when available
- correlation ID or workflow run ID

### Acceptance criteria

- Each decision type has a typed input, schema, output type, and tests.
- Invalid LLM output fails closed with a clear error.
- Decision records are queryable for debugging and audit.
- Existing hard safety policies remain enforced outside the LLM.

## Phase 2: Add The Knowledge Assembly Workflow

Add a shared event and workflow:

```text
pkm/source.ready_for_synthesis
```

Event payload:

```ts
{
  documentId: string;
  sourceMaterialKind: "text" | "html" | "transcript" | "vision_description" | "parsed_document";
  modality: "text" | "audio" | "video" | "image" | "document";
  force?: boolean;
  metadata: EventMetadata;
}
```

The workflow should run:

1. Ensure source material exists.
2. Ensure raw chunks and vector embeddings exist.
3. Generate highlights when applicable.
4. Commit generated highlights without approval when valid.
5. Index curated highlights when created.
6. Extract Claims and Evidence.
7. Extract Examples, Open Questions, and Tensions.
8. Resolve topic labels.
9. Resolve topic variants and frozen anchors.
10. Sync synthesis to graph.
11. Generate or enqueue Topic Page generation.
12. Resolve safe source-ready gaps.

### Acceptance criteria

- Reader text, manual-tag Reader, automatic Reader, audio, video, image, PDF/DOCX/PPTX, and uploads all converge into this workflow.
- Existing `pkm/direct_pipeline.requested` either delegates to this workflow or is replaced.
- The workflow is idempotent.
- Re-running the workflow does not duplicate claims, vectors, graph nodes, highlights, or Topic Pages.

## Phase 3: Remove Highlights As A Blocking Gate

Refactor direct ingestion so highlights are optional.

### Required changes

- Do not throw when proposal generation returns zero usable highlight candidates.
- Treat highlight generation, Readwise commit, and curated highlight indexing as optional substeps.
- Always continue to synthesis when source material is available.
- Record zero-highlight outcomes as normal pipeline metadata.

### Acceptance criteria

- A document with no generated highlights can still produce chunks, embeddings, claims, evidence, graph nodes, topic relations, and Topic Pages.
- Pipeline status distinguishes `no_highlights_found` from failure.
- Tests cover zero-highlights, proposal failure, and partial highlight commit failure.

## Phase 4: Wire Every Modality Into Knowledge Assembly

After each modality processor completes, emit `pkm/source.ready_for_synthesis`.

Events to bridge:

- `pkm/audio.process_completed`
- `pkm/video.process_completed`
- `pkm/document.process_completed`
- `pkm/image.process_completed`
- `pkm/embedded_images.process_completed`
- Reader text direct ingestion
- Readwise highlights sync where source material can support synthesis

### Acceptance criteria

- Audio transcripts produce Claims, Evidence, graph relationships, and Atlas Topic Pages.
- Video transcripts and scene metadata produce searchable vector points and source-backed knowledge where text evidence exists.
- Parsed documents produce chunks, embeddings, Claims, Evidence, and Topic Pages.
- Image descriptions and OCR text produce image/text embeddings and source-backed knowledge when evidence can be traced to the generated description or OCR text.
- No modality ends at vector indexing only.

## Phase 5: Turn Gap Queue Into Automated Recovery

Keep Gap Queue as an auditable operational surface, but remove it from normal user work.

### Safe gap executors

Implement concrete executors or event-routing handlers for:

- `fetch_reader_html`
- `fetch_public_transcript`
- `reprocess_uploaded_file`
- `parse_owned_document`
- `transcribe_uploaded_media`
- `rerun_enrichment`
- `rerun_embeddings`
- `rerun_graph_extraction`
- `rerun_topic_synthesis`

### Manual-only gap types

Manual-only should be limited to blockers the system cannot safely resolve:

- missing copyrighted full-book text
- private or restricted material without access
- ambiguous source identity where automatic action could corrupt the KB
- credential or permission failure requiring owner action

Remove `owner_must_decide_if_partial_source_is_enough` as a normal blocker. The system should decide if partial material is sufficient, record confidence and limitations, then proceed or create an automated recovery task.

### Acceptance criteria

- Scheduled Gap Queue automation can run all safe gap types.
- Manual Gap Queue items represent true access, legal, credential, or ambiguity blockers.
- The UI shows Gap Queue as automation status, not an approval queue.

## Phase 6: Replace Heuristic Graph And Topic Decisions

Use the Decision Service for semantic graph and topic decisions.

### Graph canonicalization

Replace threshold-only and placeholder paths with structured LLM decisions.

Decision output should support:

- `merge`
- `create`
- `alias`
- `related_to`
- `broader_than`
- `narrower_than`
- `contradicts`
- `defer`

Human review should not be the ordinary fallback. Use `defer` only when the system lacks enough evidence or the decision would violate a hard safety policy.

### Topic anchoring

Keep the existing LLM-backed topic anchor decision.

Replace frozen-anchor token/bigram matching with:

1. Exact alias lookup.
2. Vector/lexical candidate prefilter.
3. LLM structured decision for semantic relation to frozen anchors.
4. Persisted topic relation and mention resolution.

### Acceptance criteria

- Similar topics such as `production`, `shipping to production`, and `productization` can remain distinct observed topics while rolling up to a stable frozen anchor.
- Relations are persisted with confidence, rationale, method, and source evidence.
- Ambiguous cases are deferred with reason, not pushed to normal user approval.

## Phase 7: Add Backlog Continuation For Topic Work

Replace hard-stop topic caps with budget-aware continuation.

### Required changes

- Keep per-run caps for cost and latency.
- Persist remaining eligible Topic Page work.
- Resume pending work in later scheduled runs.
- Mark a topic generation batch complete only when all eligible topics are processed or intentionally deferred.

### Acceptance criteria

- Direct ingestion does not permanently skip topic pages after the first 8.
- Scheduled refresh does not permanently skip topics after the first 5.
- The UI can show pending, running, complete, failed, and deferred topic automation states.

## Phase 8: Update Docs And UI Language

Update:

- `docs/full-vision-plan.md`
- `docs/system-overview.html`
- ADRs where automation boundaries changed
- any UI copy that frames Gap Queue or Review as required user work

### Required documentation changes

- Describe the Knowledge Assembly workflow.
- Describe the Decision Service and semantic decision touchpoints.
- Reframe Gap Queue as automated recovery and observability.
- Reframe Review as diagnostics/admin tooling.
- State that Creator and Publishing Approval are the main user decision surfaces.
- Document the remaining hard manual blockers.

### Acceptance criteria

- The system overview matches runtime behavior.
- The full vision no longer implies owner approval for safe ingestion or synthesis.
- Decision touchpoints are explicitly listed with model, prompt, schema, and audit expectations.

## Testing Plan

### Unit tests

- Decision Service schema validation.
- Source classification decisions.
- Gap routing decisions.
- Topic variant decisions.
- Graph canonicalization decisions.
- Zero-highlight direct pipeline continuation.

### Workflow tests

- Reader text source reaches Knowledge Assembly.
- Manual-tag Reader source reaches Knowledge Assembly.
- Automatic Reader source reaches Knowledge Assembly.
- Audio completion triggers Knowledge Assembly.
- Video completion triggers Knowledge Assembly.
- Document completion triggers Knowledge Assembly.
- Image completion triggers Knowledge Assembly.
- Safe Gap Queue items route to the correct executor.
- Topic backlog continuation resumes pending work.

### Integration tests

- End-to-end Reader document ingestion through Atlas.
- End-to-end uploaded PDF through Atlas.
- End-to-end audio/video transcript through Atlas.
- Remove tag deletes Postgres document data, Qdrant vectors, graph nodes, and associated synthesis data.

### UI verification

- Atlas shows generated Topic Pages without manual review.
- Graph shows generated document, claim, topic, concept, highlight, and chunk relationships.
- Vector KB shows all embeddings.
- Gap Queue reads as automation status.
- Creator can use generated knowledge without requiring prior review.

## Implementation Order

1. Add Decision Service types, prompt registry, schemas, and audit persistence.
2. Add `pkm/source.ready_for_synthesis` event and Knowledge Assembly workflow.
3. Refactor direct Reader pipeline to delegate to Knowledge Assembly.
4. Remove the zero-highlight failure gate.
5. Emit source-ready events from audio, video, document, image, and embedded-image processors.
6. Expand Gap Queue executors for every safe gap type.
7. Replace graph canonicalization placeholder and threshold-only decisions.
8. Replace frozen-anchor heuristic matching with LLM-backed topic variant decisions.
9. Add Topic Page backlog continuation.
10. Update docs and UI language.
11. Run end-to-end tests against representative text, PDF, audio, video, and image sources.

## Definition Of Done

A newly saved Reader item, manual-tagged item, Readwise highlight source, PDF, video, audio, image, upload, or URL can enter the system and automatically produce:

- document record
- source profile
- gap state
- chunks
- generated highlights where applicable
- vector embeddings
- Claims and Evidence
- Examples, Open Questions, and Tensions
- graph nodes and relationships
- topic resolutions
- frozen topic anchors where appropriate
- Topic Pages in Atlas
- resolved safe gaps

No user approval is required before knowledge enters the KB.

The only normal user decision points are:

- what to save or upload
- what to create in Creator
- whether to approve final public publishing
