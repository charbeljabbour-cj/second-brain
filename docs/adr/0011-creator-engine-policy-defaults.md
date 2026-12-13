# Creator Engine policy defaults

Status: Accepted

Date: 2026-06-23

## Context

The Creator Engine depends on explicit product decisions before Content Idea mining, Content Draft generation, Content Memory, series planning, calendar planning, and later Publishing System integrations can be implemented safely. These decisions were tracked in GitHub issue #15 and approved for implementation on 2026-06-23.

The main risk is allowing the system to turn private, weakly supported, or repetitive knowledge into public-facing content without enough control. The first implementation should favor grounded creator workflows, clear owner review boundaries, and format support that can be validated before platform automation begins.

## Decision

Content Ideas may be generated automatically from synthesized knowledge, including High-Value Topics, Claims, Evidence, Examples, Open Questions, Tensions, and underused Claims. Content Ideas may use private or sensitive Sources only as internal grounding when the Source Profile explicitly allows Creator Engine use. Private and sensitive Sources are excluded by default.

Content Drafts may not quote, paraphrase closely, or reveal private or sensitive source material unless the source is explicitly marked usable for content generation and the draft is reviewed by the owner. Public-facing drafts must distinguish source-backed claims from speculative commentary. Drafts grounded in weak, partial, conflicted, or private-backed knowledge must carry a review requirement before export or Publishing Approval.

The initial Creator Engine format priority is:

1. LinkedIn post.
2. X/Twitter post.
3. X/Twitter thread.
4. Long-form article outline.
5. Conference talk outline.
6. Internal training outline.
7. Presentation narrative.
8. Slide-by-slide presentation outline.

Actual deck file generation is deferred until presentation narratives and slide-by-slide outlines are stable. The first presentation implementation produces structured narrative and slide plans, not `.pptx` or other deck files.

Every Content Idea and Content Draft must store product-level controls:

- Target audience, initially `technical_builder`, `technical_leader`, `executive_operator`, `founder_owner`, or `general_technical`.
- Tone, initially `practical`, `analytical`, `contrarian`, `teaching`, `case_study`, or `strategic`.
- Angle type, initially `teach`, `argue`, `compare`, `story`, `framework`, `checklist`, or `trend_response`.
- Target format and length.
- Source grounding links to Topics, Claims, Evidence, Examples, Open Questions, Tensions, and the originating Content Idea where applicable.

Content Idea generation may run automatically or on demand. Content Draft generation is owner-triggered from a saved Content Idea, explicit request, or explicit bulk drafting command. The system must not create public-ready drafts silently in the background. External posting still requires Publishing Approval, as defined in ADR 0009.

## Consequences

Creator Engine schema, repositories, API contracts, prompts, and UI filters must include the audience, tone, angle type, target format, target length, grounding links, and review requirement fields from the first implementation.

Draft generation services must enforce private-source and weak-grounding policies at the application boundary, not only in UI copy. Export and later Publishing Approval flows must preserve review requirements and grounding metadata.

Presentation work should start with inspectable narrative structures. Deck export may be added later only after the system can generate, review, version, and evaluate presentation narratives reliably.
