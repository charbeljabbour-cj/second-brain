# Full Vision Plan

This is the complete staged build plan for taking `my-second-brain` from the current personal knowledge system to the finished vision: a system that collects technical material, synthesizes it into durable knowledge, turns that knowledge into original content, and eventually manages publishing operations.

The plan uses horizons for sequencing. These horizons are not reduced-scope endpoints. The finish line is the complete Knowledge Synthesis Layer, Creator Engine, and Publishing System described here.

## Current State

The repository already provides a strong foundation:

- Web app with dashboard, ingest, review, search, Ask My Brain, graph, documents, settings, and statistics routes.
- Reader sync through `packages/app/src/use-cases/ingest.ts` and `services/workflows/src/inngest/functions/sync-reader.ts`.
- Reader EPUBs route through the shared local spine/chapter parser; Reader PDFs, DOCX files, and PPTX files route through Reducto.
- Readwise highlight sync through `packages/app/src/use-cases/ingest-highlights.ts` and `services/workflows/src/inngest/functions/sync-highlights.ts`.
- Automation-first Knowledge Assembly through `pkm/source.ready_for_synthesis`, with optional generated highlights, synthesis extraction, graph sync, topic resolution, and Topic Page generation.
- Review and Readwise commit flows still exist through `packages/app/src/use-cases/distill.ts` and `services/workflows/src/inngest/functions/autopublish.ts`, but they are diagnostics/legacy curated commit paths rather than the normal ingestion gate.
- Multimodal processing through worker functions for audio, image, video, embedded images, and documents.
- Decision Service support for semantic routing decisions with maintained prompts, explicit model choice, structured JSON outputs, confidence, rationale, and persisted audit records.
- Retrieval through Qdrant, Neo4j, Voyage embeddings, ZeroEntropy reranking, and OpenRouter LLM answer synthesis.
- Existing Postgres tables for documents, proposals, approvals, rejections, events, runs, AI usage, embeddings cache, and indexing jobs.

The current system is now moving from curation-first retrieval toward automation-first knowledge synthesis. The target system completes the Knowledge Synthesis Layer, Creator Engine, and publishing automation layer while preserving explicit owner approval only for final external publishing.

## Accepted Language

The canonical language for this plan lives in [CONTEXT.md](../CONTEXT.md). Key terms:

- Knowledge Synthesis Layer
- Knowledge Atlas
- Corpus Coverage
- Source Profile
- Gap Queue
- Topic Page
- Source Page
- Claim
- Evidence
- Topic
- Source
- Example
- Open Question
- Tension
- High-Value Topic
- Creator Engine
- Content Idea
- Content Draft
- Angle
- Content Memory
- Content Series
- Content Calendar
- Performance Feedback
- Trend Awareness
- Research Radar
- Publishing System
- Publishing Approval

## Accepted Architecture Decisions

The plan is constrained by these ADRs:

- [ADR 0001: Source Profiles control processing policy](adr/0001-source-profiles-control-processing-policy.md)
- [ADR 0002: Gap Queue automation is permissioned by source type](adr/0002-gap-queue-automation-is-permissioned-by-source-type.md)
- [ADR 0003: Claims are automatic with explicit trust state](adr/0003-claims-are-automatic-with-explicit-trust-state.md)
- [ADR 0004: Knowledge Synthesis model centers Topics, Claims, and Evidence](adr/0004-knowledge-synthesis-model-centers-topics-claims-and-evidence.md)
- [ADR 0005: Topic Pages use continuous and on-demand synthesis](adr/0005-topic-pages-use-continuous-and-on-demand-synthesis.md)
- [ADR 0006: Creator Engine consumes synthesized knowledge first](adr/0006-creator-engine-consumes-synthesized-knowledge-first.md)
- [ADR 0007: Content Memory constrains Creator planning](adr/0007-content-memory-constrains-creator-planning.md)
- [ADR 0008: Trend Awareness must map to owned knowledge](adr/0008-trend-awareness-must-map-to-owned-knowledge.md)
- [ADR 0009: External publishing requires approval](adr/0009-external-publishing-requires-approval.md)
- [ADR 0010: Knowledge Synthesis policy defaults](adr/0010-knowledge-synthesis-policy-defaults.md)
- [ADR 0011: Creator Engine policy defaults](adr/0011-creator-engine-policy-defaults.md)
- [ADR 0012: Publishing System policy defaults](adr/0012-publishing-system-policy-defaults.md)
- [ADR 0013: Research Radar automated discovery policy](adr/0013-research-radar-automated-discovery-policy.md)

## Build Horizons

The plan has three horizons, in this order:

1. Knowledge Synthesis Layer
2. Creator Engine
3. Publishing System

The Creator Engine depends on synthesized knowledge. The Publishing System depends on approved drafts, calendar state, and content memory from the Creator Engine.

## Automation-First Architecture Constraints

The finished system should not require owner approval before knowledge enters the KB. Reader, Readwise, uploads, URLs, audio, video, image, and parsed documents converge into Knowledge Assembly, which automatically handles chunking, embeddings, optional highlights, Claims, Evidence, Examples, Open Questions, Tensions, graph sync, topic resolution, and Topic Pages.

Decision touchpoints that require semantic judgment must use the Decision Service instead of threshold-only heuristics. Each Decision Service call must have a maintained prompt key and version, explicit model, JSON schema, confidence, rationale, usage metadata when available, and a persisted decision record.

Normal owner decisions are limited to:

- what to save, tag, or upload
- what to create in Creator
- whether to approve final public publishing

Review, Gap Queue, hardening dashboards, and graph diagnostics remain available as observability, audit, repair, and exception-handling surfaces.

## Horizon 1: Knowledge Synthesis Layer

Goal: make the owner's collected technical material complete enough, honest enough, and readable enough to become a durable personal knowledge base.

### Stage 1.1: Source Profiles and Corpus Coverage

Build first-class Source Profiles for every Source.

Required behavior:

- Classify each Source as complete, partial, transcript-only, metadata-only, missing-source, or unknown.
- Preserve where the Source came from: Reader, Readwise, upload, URL, podcast, video, book highlights, ChatGPT-to-Readwise, or future connectors.
- Distinguish Readwise highlights as high-intent curated signal.
- Distinguish Reader items as raw material to process automatically.
- Mark book highlights and podcast snippets as partial unless full source material is available.
- Keep Readwise book highlights useful immediately as separately typed user knowledge.
- Send highlights-only sources directly to curated vector indexing at sync completion; full Knowledge Assembly may continue independently and must not delay retrieval of the owner's highlights.
- Allow an owned EPUB, PDF, DOCX, or PPTX to enrich the same canonical Readwise book later without replacing the owner's imported highlights.
- Track what the system is allowed to claim from each Source Profile.
- Use Source Profiles to control processing policy, not just display labels.

Implementation areas:

- Add Source Profile schema and repository support.
- Backfill Source Profiles from existing `documents`.
- Update Reader and Readwise ingestion to produce Source Profiles.
- Update media ingest to produce Source Profiles for uploaded and URL-based material.
- Add a Book Queue for highlights-only Readwise books. This is an ownership boundary for lawful full-source upload, not an approval gate.
- Parse EPUB spine and chapter structure locally for both Reader EPUBs and Book Queue attachments. Use Reducto for PDF, DOCX, and PPTX extraction and visuals, then pass extracted text through the shared structure-aware token chunker and canonical indexer exactly once.
- Expose Source Profile details in the documents UI and later Source Pages.

Finish criteria:

- Every Source has a Source Profile.
- Partial sources are visible as partial.
- Synthesis and indexing jobs can read Source Profile policy.
- Existing documents can be migrated without losing current search/retrieval behavior.

### Stage 1.2: Gap Queue and Automated Source Completion

Build the Gap Queue as an automation-capable backlog.

Required behavior:

- Create Gap Queue items when Source Profiles detect missing context.
- Rank gap work by source value, topic density, recent interest, content relevance, and automation safety.
- Auto-run safe gap work.
- Require manual action only for restricted material, missing credentials, legal/access blockers, or source identity ambiguity that could corrupt the KB.
- Record why a gap can or cannot be resolved automatically.

Auto-run examples:

- Fetch Reader full HTML when available.
- Fetch public YouTube transcripts when available.
- Reprocess uploaded files.
- Parse already-owned PDFs, slides, and documents.
- Transcribe uploaded audio/video.
- Re-run enrichment, embeddings, graph extraction, and topic synthesis.

Manual-required examples:

- Attach an owned copy of full copyrighted book text to an existing highlights-only Readwise book.
- Add private course or training material.
- Resolve ambiguous duplicate sources.
- Provide credentials or access when the system cannot legally or technically retrieve material.

Implementation areas:

- Add Gap Queue tables, statuses, priority fields, and audit events.
- Add workflow functions for safe automated gap resolution.
- Add settings for automation policy by source type.
- Add UI for viewing automation status, filtering gaps, running safe repair tasks, and inspecting true manual blockers.

Finish criteria:

- The system can explain what important source context is missing.
- Safe gap tasks can run automatically.
- Manual-only tasks are clearly separated from runnable automation.
- Source Profiles update after gap resolution.

### Stage 1.3: Knowledge Synthesis Data Model

Add the core synthesis model:

- Topic
- Source
- Source Profile
- Claim
- Evidence
- Example
- Open Question
- Tension
- Gap Queue item

Required behavior:

- Claims are generated automatically with trust state.
- Evidence is reusable and can support multiple Claims.
- Claims link to Evidence, Source Profiles, and Topics.
- Examples illustrate Claims and can feed content creation.
- Open Questions represent conceptual uncertainty.
- Tensions preserve disagreement, trade-offs, and competing frames.
- All synthesized objects preserve provenance, confidence, model/prompt metadata, and source-coverage context.

Suggested Claim trust states:

- draft
- supported
- reviewed
- weak
- conflicted
- deprecated

Implementation areas:

- Add schema, repositories, and ports for synthesis objects.
- Extend graph model to represent Topic, Claim, Evidence, Example, Open Question, and Tension relationships.
- Add app use cases for extracting, updating, merging, and reviewing synthesis objects.
- Add evaluation tests for claim extraction, evidence linking, and conflict detection.

Finish criteria:

- The system can generate Claims and Evidence from existing indexed content.
- Claims are traceable back to source material.
- Weak or partial claims are not presented as fully reliable.
- Topic-level synthesis can be built from structured objects, not only ad hoc LLM summaries.

### Stage 1.4: Topic Page Synthesis

Build automatic and on-demand Topic Page generation.

Required behavior:

- Continuously synthesize High-Value Topics.
- Generate other Topic Pages on demand.
- Refresh Topic Pages when new Evidence materially changes them.
- Include synthesis summary, key Claims, Evidence, Examples, Open Questions, Tensions, related Topics, best Sources, and source-quality status.
- Make every important statement traceable to Evidence.

High-Value Topic signals:

- source density
- user interest
- freshness
- creator relevance
- strategic pinning

Implementation areas:

- Add topic scoring service.
- Add synthesis job orchestration through Inngest.
- Add prompt contracts for Topic Page generation and refresh.
- Add caching/versioning so Topic Pages are reproducible and reviewable.
- Track stale Topic Pages when new Evidence arrives.

Finish criteria:

- Topic Pages can be created automatically and on demand.
- Topic Pages update when the underlying corpus changes.
- Source coverage quality is visible on every Topic Page.
- The system avoids flattening meaningful Tensions into generic summaries.

### Stage 1.5: Knowledge Atlas Web Experience

Build the Knowledge Atlas as the primary reading and learning surface.

Required UI surfaces:

- Topic index with filters for domain, freshness, source density, automation state, and strategic pins.
- Topic Page reader with synthesis, Claims, Evidence, Examples, Open Questions, Tensions, related Topics, and source quality.
- Source Page with Source Profile, extracted material, gaps, related Topic Pages, and original source links.
- Evidence drawer showing exact excerpt, source location, modality, and extraction metadata.
- Claim diagnostics for editing trust state, merging duplicates, deprecating claims, or marking reviewed when the owner chooses to inspect synthesis output.
- Gap Queue automation view connected to Source Pages and Topic Pages.
- Export actions for Markdown and HTML.

Implementation areas:

- Add frontend routes under a new Knowledge Atlas section.
- Add tRPC routers for Topics, Claims, Evidence, Source Profiles, Gap Queue, and Topic Pages.
- Add dense but readable UI components for source-backed knowledge consumption.
- Connect existing Search, Ask, Graph, and Documents pages into the Atlas instead of replacing them.

Finish criteria:

- The owner can browse and read synthesized technical knowledge without starting from raw documents.
- The owner can move from Topic Page to Evidence to Source Page and back.
- The Atlas supports Obsidian-like navigation while remaining a web app.
- Markdown/HTML export works for Topic Pages and selected knowledge bundles.

### Stage 1.6: Knowledge Synthesis Hardening

Required behavior:

- Add evaluation suites for extraction quality, citation correctness, trust-state calibration, gap detection, and Topic Page freshness.
- Track AI cost by synthesis operation.
- Add replay/rebuild workflows for synthesis objects.
- Add deduplication and canonicalization for Topics, Claims, and Sources.
- Add observability dashboards for synthesis jobs, failures, stale pages, and unresolved gaps.

Finish criteria:

- The Knowledge Synthesis Layer can be rebuilt safely.
- Incorrect or low-confidence generated knowledge can be inspected and corrected.
- The system can explain why a Topic Page says what it says.

## Horizon 2: Creator Engine

Goal: turn synthesized knowledge into original, non-repetitive content ideas, drafts, series, articles, talks, trainings, and presentations.

Accepted Creator Engine policy defaults:

- Private and sensitive Sources are excluded from Creator Engine outputs unless explicitly marked usable for content generation.
- Content Ideas may be generated automatically from synthesized knowledge.
- Content Draft generation is owner-triggered from saved ideas, explicit requests, or explicit bulk drafting commands.
- Public-facing drafts must distinguish source-backed claims from speculative commentary.
- Drafts grounded in weak, partial, conflicted, or private-backed knowledge require owner review before export or Publishing Approval.
- Initial format priority is LinkedIn post, X/Twitter post, X/Twitter thread, long-form article outline, conference talk outline, internal training outline, presentation narrative, and slide-by-slide presentation outline.
- Actual deck file generation is deferred until presentation narratives and slide-by-slide outlines are stable.
- Content Ideas and Content Drafts store audience, tone, angle type, target format, target length, and grounding links.

### Stage 2.1: Creator Data Model

Add first-class Creator Engine objects:

- Content Idea
- Content Draft
- Angle
- Content Memory
- Content Series
- Content Calendar
- Performance Feedback

Required behavior:

- Content Ideas link to Topics, Claims, Evidence, Examples, Open Questions, and Tensions.
- Content Drafts are platform/format-specific outputs from Content Ideas.
- Angles distinguish repetition from continuation, adaptation, or reframing.
- Content Memory actively constrains planning and drafting.
- Content Series captures thesis, arc, sequence, covered Claims, upcoming Claims, platform mix, and performance.
- Content Calendar starts as editorial planning.
- Performance Feedback starts as manual or imported learning signals.

Implementation areas:

- Add schema and repositories for creator objects.
- Add app use cases for idea generation, draft generation, reuse checks, series planning, and calendar operations.
- Add similarity index for Content Ideas and Content Drafts.
- Add links from Content Ideas to source Claims and Evidence.

Finish criteria:

- The Creator Engine can represent ideas separately from platform-specific drafts.
- It can know what Claims and Evidence have already been used.
- It can distinguish duplicate content from intentional continuation.

### Stage 2.2: Idea Mining

Build idea discovery from synthesized knowledge.

Required behavior:

- Generate Content Ideas from High-Value Topics.
- Generate ideas from Open Questions, Tensions, Examples, and underused Claims.
- Suggest ideas for LinkedIn, X/Twitter, articles, talks, trainings, and presentations.
- Rank ideas by source strength, novelty, strategic relevance, series fit, and expected usefulness.
- Show the source knowledge behind every idea.

Implementation areas:

- Add idea-mining prompts and app services.
- Add idea inbox UI.
- Add filters by format, topic, audience, source strength, novelty, and series.
- Add ability to save, reject, merge, or regenerate ideas.

Finish criteria:

- The owner can browse generated Content Ideas and see why each exists.
- Rejected ideas can improve future generation.
- Saved ideas become part of Content Memory.

### Stage 2.3: Drafting and Format Adaptation

Build draft generation for multiple formats.

Required formats:

- LinkedIn post
- X/Twitter post
- X/Twitter thread
- long-form article
- internal training outline
- conference talk outline
- presentation narrative
- slide-by-slide outline

Required behavior:

- Drafts must cite their source Content Idea, Claims, Evidence, Examples, and Angle.
- Drafts must support different tones, formats, lengths, and target audiences.
- Drafts must store audience, tone, angle type, target format, target length, grounding links, and any review requirement.
- Drafts must preserve a clear distinction between source-backed claims and speculative commentary.
- Drafts must be editable and versioned.

Implementation areas:

- Add prompt contracts per output format.
- Add draft editor UI.
- Add version history.
- Add export to Markdown and HTML.
- Later add presentation export or slide-deck generation after the narrative model is stable.

Finish criteria:

- One Content Idea can produce multiple intentional Content Drafts.
- Drafts can be edited, regenerated, and compared.
- The system preserves grounding to synthesized knowledge.

### Stage 2.4: Content Memory and Non-Repetition

Build active reuse and repetition controls.

Required behavior:

- Check Content Ideas against prior Content Ideas, Angles, Drafts, published artifacts, Claims, and Evidence.
- Warn on accidental repetition.
- Suggest new Angles when reuse is possible but the current framing is too close.
- Track intentional continuations and series membership.
- Track which Claims and Evidence have been used where.

Implementation areas:

- Add similarity scoring for ideas and drafts.
- Index Content Memory in Qdrant.
- Add graph edges from Content Ideas to Claims, Evidence, Topics, and Series.
- Add warnings in idea mining, drafting, and calendar planning.

Finish criteria:

- The Creator Engine can answer, "Have I already said this?"
- It can answer, "How can I say this again from a different angle?"
- It can plan continuity without becoming repetitive.

### Stage 2.5: Content Series and Calendar

Build structured editorial planning.

Required behavior:

- Create Content Series with thesis, arc, audience, platform mix, and planned sequence.
- Place Content Ideas and Drafts on the Content Calendar.
- Track statuses such as idea, selected, drafting, ready for review, approved, scheduled, published, archived.
- Show Claim reuse across a calendar period.
- Suggest calendar slots based on series continuity and topic freshness.

Implementation areas:

- Add series and calendar routes.
- Add timeline, list, and board views.
- Add drag/drop planning only if it fits the UI; dense table-first planning may be better for this product.
- Add calendar filters by platform, series, topic, status, and approval state.

Finish criteria:

- The owner can plan content over time.
- The system can maintain continuity across a series.
- The calendar constrains draft generation and future idea suggestions.

### Stage 2.6: Performance Feedback and Learning

Build creator-side learning before full platform automation.

Required behavior:

- Capture manual or imported Performance Feedback.
- Link feedback to Content Drafts, Content Ideas, Angles, Topics, Claims, and Series.
- Record qualitative notes, not only metrics.
- Use feedback to improve future idea ranking and style suggestions.

Implementation areas:

- Add performance feedback schema and UI.
- Add manual entry and CSV/import path.
- Add feedback summaries by Topic, Angle, platform, format, and series.
- Add recommendation service for style and topic experiments.

Finish criteria:

- The Creator Engine learns from published content even before platform APIs are integrated.
- It can identify which Topics, Angles, and formats work best.

### Stage 2.7: Research Radar and Trend Awareness

Build trend discovery without trend chasing.

Required behavior:

- Monitor relevant domains: AI, software development, IT, cybersecurity, digital transformation, and related technology areas.
- Map trends to existing Topics, Claims, Evidence, and Open Questions before using them for content planning.
- If a trend does not map to owned knowledge, create learning or research work instead of drafting generic content.
- Surface cutting-edge topics as Research Radar items.
- Support manual intake, owner-triggered cited AI research, and recurring local-time research schedules.
- Search X, publicly indexed LinkedIn pages, and the open web using an owner-defined domain and relevance scope.
- Persist run state, cited observations, model/cost metadata, and deduplication links so every automated trend is inspectable and replay-safe.

Implementation areas:

- Add manual/CSV intake plus an OpenRouter-backed research adapter behind a replaceable client port.
- Add on-demand and scheduled run orchestration with daily, weekly, and every-N-days cadence.
- Add trend-to-topic matching.
- Add Research Radar UI.
- Add actions: save as Topic, create Gap Queue item, create reading task, map to existing Topic, dismiss.

Finish criteria:

- The system helps the owner stay current.
- Trends can create learning work.
- Trends can influence content only when grounded in owned knowledge.

## Horizon 3: Publishing System

Goal: turn approved Content Drafts into scheduled, posted, measured, and operationally managed external publications.

### Stage 3.1: Publishing Approval Boundary

Required behavior:

- External posting requires Publishing Approval.
- Approval is separate from drafting, scheduling assistance, and internal review.
- Approved drafts are immutable snapshots for publishing, even if the source draft later changes.
- The system records who approved, when, for which platform, and with what final text/media.

Implementation areas:

- Add publishing approval state and audit events.
- Add approval UI in draft and calendar views.
- Add immutable publish snapshot table.

Finish criteria:

- The system cannot post externally without explicit approval.
- Approved publish snapshots are auditable.

### Stage 3.2: Platform Adapters

Build integrations after the Creator Engine has stable approved drafts.

Target platforms:

- LinkedIn
- X/Twitter
- article publishing target to be chosen later
- presentation or file export targets to be chosen later

Required behavior:

- Store platform account connection status.
- Validate platform-specific length, media, and formatting constraints.
- Preview final platform-specific output.
- Handle failed auth, API limits, validation errors, and retryable failures.

Implementation areas:

- Add client ports and adapters per platform.
- Add secure credential storage strategy.
- Add platform capability model.
- Add platform preview components.

Finish criteria:

- The system can validate and prepare approved drafts for each connected platform.
- Platform-specific failures are surfaced clearly.

### Stage 3.3: Scheduling and Auto-Posting

Required behavior:

- Schedule approved publish snapshots.
- Post automatically at scheduled times.
- Support retry policy for transient platform failures.
- Prevent duplicate posts.
- Allow cancel/reschedule before posting.
- Store final platform IDs and URLs.

Implementation areas:

- Add publishing jobs and Inngest workflows.
- Add queue/retry handling.
- Add publishing event log.
- Add calendar status integration.

Finish criteria:

- Approved content can be scheduled and auto-posted.
- Publishing state is visible from the Content Calendar.
- Failures are recoverable and auditable.

### Stage 3.4: Metrics and Social Operations

Required behavior:

- Import platform metrics automatically when available.
- Attach metrics to published artifacts and Performance Feedback.
- Track comments, replies, saves, clicks, impressions, engagement, and qualitative notes where possible.
- Surface follow-up opportunities.
- Feed performance signals back to Content Memory, Topic scoring, and Creator Engine recommendations.

Implementation areas:

- Add analytics import workflows.
- Add metrics adapters per platform.
- Add performance dashboards.
- Add comment/reply triage only after basic metrics are reliable.

Finish criteria:

- Published content performance flows back into planning.
- The owner can see what worked, why it may have worked, and what to do next.

## Cross-Cutting Architecture

### Provenance

Every generated object must preserve:

- source IDs
- upstream source type
- Source Profile completeness
- Evidence links
- model ID
- prompt version
- confidence
- generation timestamp
- pipeline version

### Review and Trust

Automation is allowed for ingestion, synthesis, claim generation, idea generation, and owner-triggered draft generation. Public posting is not allowed without Publishing Approval.

Trust state must be visible for Claims, Topic Pages, Content Ideas, and Content Drafts where appropriate.

### Data Stores

Postgres remains the system of record for structured state, audit, and workflow progress. Qdrant remains the retrieval index for semantic similarity. Neo4j remains the graph for Topic, Claim, Evidence, Source, and content relationships.

### AI Evaluation

Add evaluation suites for:

- Source Profile classification
- Gap Queue generation
- Claim extraction
- Evidence linking
- Topic synthesis
- Tension detection
- Content Idea generation
- non-repetition detection
- draft grounding
- platform adaptation

### Cost and Observability

Extend AI usage tracking to new operations:

- source_profile_classification
- gap_detection
- claim_extraction
- evidence_linking
- topic_synthesis
- idea_generation
- draft_generation
- reuse_check
- trend_mapping

Add dashboards for:

- synthesis freshness
- unresolved gaps
- claim trust distribution
- Topic Page coverage
- AI cost by operation
- publishing queue health
- platform failures

## Sequencing Summary

1. Align docs and terminology.
2. Add Source Profiles.
3. Backfill Corpus Coverage state.
4. Add Gap Queue.
5. Add permissioned Gap Queue automation.
6. Add Topic, Claim, Evidence, Example, Open Question, and Tension model.
7. Add synthesis workflows.
8. Add Knowledge Atlas UI.
9. Add Topic Page export.
10. Add Creator Engine data model.
11. Add Content Idea mining.
12. Add Content Draft generation and editing.
13. Add Content Memory and non-repetition checks.
14. Add Content Series and Content Calendar.
15. Add manual/imported Performance Feedback.
16. Add Research Radar and grounded Trend Awareness.
17. Add Publishing Approval.
18. Add platform adapters.
19. Add scheduling and auto-posting.
20. Add metrics imports and social operations.

## Open Questions

These are still unresolved and should be grilled before implementation commits that depend on them:

Resolved implementation defaults for Source Profile completeness, Gap Queue auto-run permissions, Topic Page persistence, Knowledge Atlas export targets, Topic Page and Content Draft editing/versioning, and private-source exclusion are recorded in [ADR 0010: Knowledge Synthesis policy defaults](adr/0010-knowledge-synthesis-policy-defaults.md). Creator Engine format priority, tone/audience/style controls, draft automation boundaries, and presentation output depth are recorded in [ADR 0011: Creator Engine policy defaults](adr/0011-creator-engine-policy-defaults.md). Publishing System first platform, account connection, credential storage, approval, scheduling, export, and metrics defaults are recorded in [ADR 0012: Publishing System policy defaults](adr/0012-publishing-system-policy-defaults.md). Research Radar sources, automation modes, public LinkedIn boundary, evidence requirements, scheduling, and deduplication are recorded in [ADR 0013: Research Radar automated discovery policy](adr/0013-research-radar-automated-discovery-policy.md).

## Completion Definition

The full vision is complete when:

- All available personal knowledge sources are ingested or represented as explicit gaps.
- Source Profiles control synthesis and processing behavior.
- The Knowledge Atlas is the primary reading surface for synthesized knowledge.
- Topic Pages expose Claims, Evidence, Examples, Open Questions, Tensions, related Topics, and Source Pages.
- The Creator Engine generates grounded Content Ideas and Content Drafts from synthesized knowledge.
- Content Memory prevents accidental repetition and supports intentional series.
- The Content Calendar supports editorial planning before publishing automation.
- Research Radar surfaces relevant new trends as learning opportunities.
- The Publishing System schedules and posts only approved content.
- Platform metrics and qualitative Performance Feedback flow back into future planning.
