# Knowledge Synthesis policy defaults

Status: Accepted

Date: 2026-06-22

## Context

The Full Vision Build requires implementation-level policy decisions before Source Profiles, Gap Queue automation, Topic Pages, Knowledge Atlas export, Creator Engine drafting, and private-source handling can be implemented safely. These decisions were tracked in GitHub issue #2 and approved by the owner on 2026-06-22.

## Decision

Source Profile completeness states are:

- `complete`
- `partial`
- `transcript_only`
- `metadata_only`
- `missing_source`
- `unknown`

Gap Queue work may run automatically by default when the system already has access rights and the action is a retrieval, reprocessing, parsing, transcription, enrichment, embedding, graph extraction, or topic synthesis operation over owned or public material. The initial auto-runnable work types are:

- Reader full HTML fetches.
- Public transcript fetches.
- Uploaded-file reprocessing.
- Already-owned PDF, slide, and document parsing.
- Uploaded audio and video transcription.
- Re-running enrichment, embeddings, graph extraction, and topic synthesis.

Gap Queue work requires manual action by default only when the source is restricted, inaccessible, missing credentials, or ambiguous enough that automatic repair could corrupt the KB. Manual-only defaults are:

- Adding copyrighted full-book text.
- Adding private course or training material.
- Resolving ambiguous duplicate sources.
- Providing credentials or access when the system cannot retrieve material safely.

Whether selected highlights or partial material are sufficient for Topic Page generation is decided automatically by source policy and Decision Service outputs, with confidence, rationale, and limitations recorded for audit.

Topic Pages are persisted as both structured data and rendered, versioned snapshots. Structured data keeps pages queryable and reusable; rendered snapshots make pages reproducible, reviewable, and exportable.

Knowledge Atlas export starts with Markdown and HTML together.

Topic Pages are generated, reviewable, and versioned. Manual correction initially happens as review notes, trust-state changes, or regeneration inputs before introducing full freeform page editing.

Content Drafts support direct manual edits, version history, comparison, regeneration, Markdown export, and HTML export.

Private and sensitive Sources are excluded from Creator Engine and Publishing System outputs by default unless explicitly marked usable for content generation.

## Consequences

Source Profile enum values should match this ADR in schema, domain code, API contracts, UI filters, and migration/backfill code.

Gap Queue automation must default to conservative source-type and permission checks. Safe automation may be enabled without owner approval only for the allowed work types above. Manual-only work must stay visible and auditable rather than silently skipped.

Topic Page storage must support structured relationships and snapshot history from the first implementation, even if the initial rendered snapshot format is simple.

Creator and Publishing features must treat private-source exclusion as a hard default policy, not a UI-only preference.
