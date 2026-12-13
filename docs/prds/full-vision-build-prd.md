# PRD: Full Vision Build for my-second-brain

## Problem Statement

The current system is a strong personal knowledge foundation: it can ingest Reader and Readwise material, process multimodal sources, support review flows, index content for retrieval, and answer questions across the corpus. It is still primarily a curation and retrieval system.

The full product vision is broader. The owner collects technical material from Reader, Readwise highlights, books, podcasts, ChatGPT exports, videos, articles, and uploaded documents. Some sources are complete, while others are only selected highlights, snippets, transcripts, or metadata. The system must turn this uneven corpus into a trusted personal knowledge base, expose it as readable synthesized knowledge, and then use that knowledge to create original content, talks, trainings, articles, and presentations.

The system must also become operational. It should support content planning, non-repetition, series continuity, performance learning, trend awareness, scheduling, platform integrations, auto-posting for approved content, and social operations. This is not an MVP plan; it is the product definition for building from the current state to the finished vision.

## Solution

Build the complete system in three ordered horizons:

1. Knowledge Synthesis Layer: represent every source with a Source Profile, identify corpus gaps, automatically resolve safe gaps, extract Claims and Evidence, preserve Open Questions and Tensions, and present the result through the Knowledge Atlas.
2. Creator Engine: mine Content Ideas from synthesized knowledge, generate grounded Content Drafts for multiple formats, maintain Content Memory to avoid repetition, plan Content Series and calendars, learn from Performance Feedback, and use Research Radar to surface new learning opportunities.
3. Publishing System: approve immutable publish snapshots, connect platform adapters, schedule approved content, auto-post only approved content, import metrics, and feed publishing performance back into the Creator Engine.

The system should automate ingestion, gap resolution, synthesis, idea generation, draft generation, trend detection, and queue processing where policy allows. External publishing remains approval-gated.

## User Stories

1. As the owner, I want every Reader, Readwise, upload, URL, podcast, video, book highlight collection, and ChatGPT-to-Readwise source to have a Source Profile so the system knows what it has and what is missing.
2. As the owner, I want Readwise highlights to be treated as high-intent curated signal so my manual selections influence synthesis and creation.
3. As the owner, I want Reader items to be processed automatically because they are usually raw material I saved for later rather than manually highlighted knowledge.
4. As the owner, I want book highlights and podcast snippets marked as partial unless full source material is available so the system does not overclaim.
5. As the owner, I want Source Profiles to control what the system may claim, synthesize, defer, or flag as a gap.
6. As the owner, I want a Corpus Coverage view so I can see which knowledge areas are well covered, partial, stale, or missing important source context.
7. As the owner, I want a Gap Queue that explains missing source context and ranks the work by value, topic density, freshness, content relevance, and automation safety.
8. As the owner, I want safe Gap Queue items to run automatically when enabled, instead of always waiting for manual approval.
9. As the owner, I want manual-only Gap Queue items separated clearly when legal, technical, or ambiguity constraints require me to act.
10. As the owner, I want the system to extract Claims, Evidence, Examples, Open Questions, and Tensions from my corpus so knowledge becomes structured and reusable.
11. As the owner, I want every Claim to preserve provenance, confidence, trust state, source coverage, model version, and prompt version so I can audit generated knowledge.
12. As the owner, I want Evidence to be reusable across multiple Claims and content artifacts so the system can ground synthesis and drafting without duplication.
13. As the owner, I want Tensions preserved instead of flattened so competing ideas, trade-offs, and disagreements remain visible.
14. As the owner, I want High-Value Topics synthesized continuously and other Topic Pages generated on demand.
15. As the owner, I want Topic Pages to refresh when new Evidence materially changes what I know.
16. As the owner, I want the Knowledge Atlas to be the primary place to read and consume distilled knowledge, with Topic Pages, Source Pages, Evidence drawers, related Topics, and backlinks.
17. As the owner, I want Knowledge Atlas pages exported to Markdown and HTML so I can consume or reuse synthesized knowledge outside the web app.
18. As the owner, I want to review, merge, deprecate, and change trust state on Claims so automatic synthesis remains correctable.
19. As the owner, I want Ask My Brain, Search, Graph, Documents, and the Knowledge Atlas to reinforce each other instead of becoming separate silos.
20. As the owner, I want Content Ideas generated from High-Value Topics, Open Questions, Tensions, Examples, underused Claims, and strong Evidence.
21. As the owner, I want every Content Idea to show the source knowledge behind it so I know why it exists.
22. As the owner, I want Content Ideas for LinkedIn, X/Twitter, articles, talks, trainings, conference presentations, and slide narratives.
23. As the owner, I want Content Drafts to be generated for platform and format needs while remaining linked to their Content Idea, Angle, Claims, Evidence, and Examples.
24. As the owner, I want drafts to support tones, audience targets, lengths, and format variants without losing source grounding.
25. As the owner, I want drafts to be editable, versioned, comparable, regenerated, and exportable.
26. As the owner, I want Content Memory to answer whether I have already said something, where I said it, and which Claims or Evidence I used.
27. As the owner, I want the system to warn me about accidental repetition and suggest different Angles when reuse is useful.
28. As the owner, I want intentional continuations and Content Series to be planned as coherent arcs rather than treated as duplicates.
29. As the owner, I want a Content Calendar that tracks ideas, drafts, platforms, dates, series, statuses, approval state, and Claim reuse.
30. As the owner, I want Performance Feedback captured manually at first and imported automatically later so the system learns what topics, angles, styles, and formats work.
31. As the owner, I want Research Radar to monitor AI, software development, IT, cybersecurity, digital transformation, and related technology domains.
31a. As the owner, I want to launch cited AI trend research on demand while retaining manual and CSV intake.
31b. As the owner, I want to schedule daily, weekly, or every-N-days research in my timezone and pause or resume each schedule.
31c. As the owner, I want automated trends to show their run, source observations, platforms, confidence, momentum, relevance, and why-trending rationale.
32. As the owner, I want trends mapped to my existing Topics, Claims, Evidence, and Open Questions before they influence content planning.
33. As the owner, I want relevant trends that do not map to my knowledge yet surfaced as learning opportunities, research tasks, or Gap Queue work.
34. As the owner, I want the system to help me stay current and collect more knowledge on cutting-edge topics without drafting generic trend content.
35. As the owner, I want external publishing to require explicit Publishing Approval so automation cannot post publicly without my approval.
36. As the owner, I want approved publish snapshots to be immutable and auditable, even if the working draft later changes.
37. As the owner, I want platform adapters for LinkedIn, X/Twitter, and later article or presentation targets so approved content can be validated, previewed, scheduled, and posted.
38. As the owner, I want automatic scheduling and posting for approved content, including retries, duplicate prevention, cancellation, rescheduling, and final platform URLs.
39. As the owner, I want metrics and qualitative social feedback imported where possible and attached back to drafts, ideas, topics, angles, claims, and series.
40. As the owner, I want the complete feedback loop from source collection to synthesized knowledge to content creation to publishing results to future planning.

## Implementation Decisions

Source Profiles are first-class processing policy, not passive metadata. They classify completeness, origin, trust, available material, missing material, and allowed synthesis behavior.

The Gap Queue is automation-capable. Safe tasks may run automatically based on source type and policy, while restricted or ambiguous tasks require manual action. Every gap must explain why it can or cannot be resolved automatically.

Claims are generated automatically but must carry explicit trust state. Suggested trust states are draft, supported, reviewed, weak, conflicted, and deprecated.

The Knowledge Synthesis model centers Topics, Claims, Evidence, Examples, Open Questions, and Tensions. Topic Pages are built from these structured objects rather than one-off summaries.

Topic Pages support both continuous synthesis for High-Value Topics and on-demand synthesis for other Topics. Refreshes are triggered when new Evidence materially changes a Topic.

The Knowledge Atlas is the primary reading surface for synthesized knowledge. It includes Topic Pages, Source Pages, Evidence drawers, Claim review tools, Gap Queue context, and Markdown/HTML export.

The Creator Engine consumes synthesized knowledge first. Raw retrieval is a fallback, not the main path, because content creation must reuse structured Claims, Evidence, Examples, Open Questions, and Tensions.

Content Ideas are separate from Content Drafts. A Content Idea is a reusable editorial unit; a Content Draft is a platform, format, audience, or occasion-specific artifact.

Angles are first-class so the system can distinguish accidental repetition from deliberate continuation, reframing, adaptation, or series progression.

Content Memory actively constrains idea generation, drafting, calendar planning, and performance learning. It links ideas, drafts, published artifacts, reused Claims, reused Evidence, platform variants, series relationships, and feedback history.

Research Radar monitors external trends in relevant technology domains through manual/CSV intake, owner-triggered cited AI research, and recurring local-time schedules. Initial automated discovery searches X, publicly indexed LinkedIn pages, and the open web through an OpenRouter-backed adapter. Each automated observation must match a provider-returned URL citation; uncited observations are discarded. Qualified candidates enter as `new`, repeat runs deduplicate them while retaining fresh observations, and run failures remain visible. Trend Awareness may affect content planning only when mapped to owned knowledge. Unmapped trends become learning, research, or gap work.

Publishing Approval is a hard boundary. The Publishing System may automate scheduling, platform validation, platform posting, retries, and metrics imports, but it may not post externally without approval.

Approved publish snapshots are immutable, platform-specific, and auditable. They record final text, media, platform target, approval event, and publishing results.

Postgres remains the system of record for structured state, audit events, workflow progress, approvals, content objects, and publishing state. Qdrant remains the semantic similarity index. Neo4j remains the graph for source, knowledge, and creator relationships.

Every generated object stores provenance, source IDs, Source Profile completeness, Evidence links where applicable, model ID, prompt version, confidence, generation timestamp, and pipeline version.

AI usage tracking must cover source profiling, gap detection, claim extraction, evidence linking, topic synthesis, idea generation, draft generation, reuse checking, trend mapping, and publishing assistance.

## Testing Decisions

Domain tests cover pure logic for Source Profile classification, Corpus Coverage state transitions, Gap Queue eligibility, Claim trust states, Evidence linkage rules, Content Memory reuse classification, Content Calendar status transitions, and Publishing Approval state transitions.

Application tests cover Source Profile creation during ingestion, Gap Queue generation and ranking, safe gap automation policy, Topic Page synthesis orchestration, Claim and Evidence extraction, Content Idea generation, Content Draft generation, non-repetition checks, Research Radar trend mapping, cited automated intake, run idempotency, schedule calculation, deduplication, and Publishing Approval gating.

Workflow tests cover scheduled Reader sync, Readwise highlight sync, gap automation, synthesis refreshes, idea mining jobs, calendar jobs, Research Radar on-demand and scheduled execution, publishing queue behavior, retries, duplicate prevention, cancellation, rescheduling, metric imports, and failure audit events.

API contract tests cover Source Profiles, Gap Queue, Topics, Claims, Evidence, Topic Pages, Content Ideas, Content Drafts, Content Memory, Content Series, Content Calendar, Research Radar intake, runs and schedules, Publishing Approval, platform validation, scheduling, and metrics endpoints.

Frontend integration tests cover the Knowledge Atlas Topic Page, Source Page, Evidence drawer, Claim review tools, Gap Queue controls, idea inbox, draft editor, non-repetition warnings, calendar views, approval UI, scheduling UI, and publishing status surfaces.

Evaluation harnesses cover extraction quality, citation correctness, trust calibration, gap detection, Topic Page correctness, Tension preservation, idea quality, draft grounding, non-repetition detection, platform adaptation, and trend-to-owned-knowledge mapping.

Security and privacy tests cover credential isolation, platform token handling, private source exclusion, approval enforcement, prompt-injection resistance from source content, and prevention of unintended public posting.

Observability tests cover operation-level AI cost attribution, job failure visibility, stale Topic Pages, unresolved gaps, publishing queue health, platform failures, and rebuild/replay correctness.

## Out of Scope

Replacing Readwise or Reader as upstream tools is out of scope. The system should integrate with them and enrich what they provide.

Team collaboration, multi-tenant workspaces, and shared editorial workflows are out of scope unless the owner explicitly expands the product beyond a personal knowledge system.

Generic content generation from trends without owned knowledge grounding is out of scope.

External posting without Publishing Approval is out of scope.

Real-time social inbox management is out of scope until the basic publishing metrics loop is reliable.

Native mobile applications are out of scope; the primary interaction surface remains the web app.

## Further Notes

The sequencing is intentional: Knowledge Synthesis Layer first, Creator Engine second, Publishing System third. The Creator Engine depends on synthesized knowledge, and the Publishing System depends on approved drafts, calendar state, Content Memory, and platform-specific publish snapshots.

The plan should be implemented as the full product vision, not as a reduced MVP. Each stage may be delivered incrementally, but the target system is the complete knowledge, creator, and publishing loop.

Resolved Research Radar source and automation defaults are recorded in [ADR 0013: Research Radar automated discovery policy](../adr/0013-research-radar-automated-discovery-policy.md). Remaining decisions should be resolved before implementation work depends on them.
