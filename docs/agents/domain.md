# Domain Docs

This is a single-context repo. Engineering skills should use the root `CONTEXT.md` and root `docs/adr/` directory for domain language and architectural decisions.

## Before exploring, read these

- `CONTEXT.md` at the repo root.
- Relevant ADRs in `docs/adr/`.
- The current plan in `docs/full-vision-plan.md` when work relates to the Knowledge Synthesis Layer, Creator Engine, Publishing System, Knowledge Atlas, or Research Radar.

If any of these files do not exist, proceed silently. The producer skill `grill-with-docs` creates them lazily when terms or decisions are resolved.

## Use the glossary's vocabulary

When output names a domain concept in issue titles, PRDs, test names, implementation notes, or refactor proposals, use the term as defined in `CONTEXT.md`. Do not drift to synonyms the glossary explicitly avoids.

## Flag ADR conflicts

If output contradicts an existing ADR, surface it explicitly rather than silently overriding it.
