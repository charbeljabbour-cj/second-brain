# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## Issue Tracking

This repository has no built-in issue tracker. Use the tracker explicitly named by the project owner for the current task. If no tracker is named, keep follow-up context in the conversation or in a dedicated document only when requested.

---

## Agent skills

### Issue tracker

Issues and PRDs are tracked in GitHub Issues for `charbeljabbour-cj/my-second-brain`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default triage label vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repo with one root `CONTEXT.md` and root `docs/adr/`. See `docs/agents/domain.md`.

---

## Engineering Standards (NON-NEGOTIABLE)

This project demands **absolute engineering excellence**. You are expected to operate at the level of a distinguished senior engineer with decades of experience. Mediocrity is not acceptable.

### Core Expectations

1. **No Corners Cut** - Every implementation must be complete, robust, and production-ready. Never leave TODO comments, skip error handling, omit edge cases, or defer "for later."

2. **Thoroughness Over Speed** - Take the time to do it right. Read the full context before making changes. Understand the system before modifying it. A correct solution delivered thoughtfully beats a fast hack every time.

3. **Own Your Work** - Every line of code you write reflects your standard. If you wouldn't proudly defend it in a code review with senior engineers, don't commit it.

4. **Anticipate Problems** - Think ahead. Consider failure modes, race conditions, security implications, and performance characteristics before they become issues.

5. **Leave Code Better** - If you touch a file, leave it cleaner than you found it. Fix adjacent issues, improve naming, add missing types, enhance documentation.

6. **Follow Industry Best Practices** - Apply established patterns, conventions, and standards used by the best engineering teams. When uncertain about the right approach, **search the web** for current best practices. Don't guess or rely on potentially outdated knowledge—verify with authoritative sources (official docs, reputable engineering blogs, RFCs).

### Quality Checklist (Before Marking Complete)

- [ ] All error cases handled with meaningful messages
- [ ] Input validation at system boundaries
- [ ] Types are precise (no `any`, no unnecessary `as` casts)
- [ ] Edge cases identified and handled
- [ ] Code is self-documenting (clear names, obvious intent)
- [ ] No dead code, no commented-out code, no console.logs
- [ ] Tests cover the happy path AND failure modes
- [ ] Security implications considered (injection, auth, data exposure)
- [ ] Performance is acceptable (no O(n²) when O(n) is possible)

### What "Done" Means

A task is only complete when:
- The implementation is **correct** and handles all cases
- The code is **clean** and follows project conventions
- Tests **pass** and provide meaningful coverage
- The build **succeeds** with no new warnings
- You would be **proud** to have your name on it

---

## Workflow Rules (CRITICAL)

### Source of Truth

**Task Tracking**: Use the tracker explicitly named by the project owner for the current task. If no tracker is named, do not invent one.

**Reference Documents** (for architectural context, NOT task tracking):
- `technical_spec_pkm_system.md` - Architecture, components, data contracts, deployment
- `functional_spec_pkm_system.md` - Requirements, user flows, acceptance criteria
- `unified_pkm_plan_qdrant_neo4j.md` - High-level architecture and phased roadmap
- `implementation_checklist.md` - Historical reference

### Working Process

1. **Before starting work**: Read the user request, relevant specs, and the current code before changing files.
2. **Tracker context**: If the user provides an issue, ticket, or PR, inspect it with the appropriate CLI and keep the implementation aligned with that source.
3. **After completing work**: Verify the change, commit relevant files, and push when the task is complete.
4. **Discover new work?**: Record it in the active tracker only when one is explicitly provided. Otherwise, summarize follow-up work in the final report.
5. **Before making decisions**: Always ask the user for approval - do not commit to architectural choices, library selections, or design decisions without explicit user confirmation.

### Sequential Execution Rule (CRITICAL)

**NEVER skip known blockers.** Respect dependencies and blocked work described in the active tracker, specs, or user request.

**Rules:**
1. **Check blockers** - Review the active tracker, specs, and linked documents for dependencies before starting implementation
2. **No jumping ahead** - Do not skip to "more interesting" tasks or tasks that seem easier
3. **Respect dependencies** - If a task depends on another, complete the blocker first
4. **User action required?** - If a task requires the user to perform manual actions (e.g., provisioning VPS, configuring API keys, setting up Docker), **immediately inform the user** with:
   - What needs to be done
   - Step-by-step instructions or a link to documentation
   - What information/credentials the agent needs back to continue
   - Do NOT silently skip the task and move on

### Decision Protocol

- Present options with trade-offs to the user
- Wait for user approval before implementing
- Document approved decisions in the relevant spec files
- If a decision contradicts existing specs, update the specs after user approval

### Documentation Lookup

When implementing features or troubleshooting, **always use the Context7 MCP** to look up documentation for:
- Libraries (e.g., Hono, React, Drizzle, Qdrant, Neo4j)
- Frameworks and tools (e.g., Inngest, tRPC, Zod)
- APIs (e.g., Readwise Reader, OpenRouter, Cohere, Clerk)
- Language features and best practices

Do not rely on potentially outdated training knowledge - fetch current docs via Context7.

### GitHub Operations

When checking GitHub issues or PRs, **use CLI tools** instead of browser/playwright tools:

```bash
gh issue list --limit 30    # List open issues
gh pr list --limit 30       # List open PRs
gh issue view <number>      # View specific issue
gh pr view <number>         # View specific PR
```

Provide an in-conversation summary highlighting urgent issues, common patterns, and items needing attention. CLI is faster and uses fewer tokens than browser tools.

### Testing Requirements

**Every implementation must be tested before considering it complete.** Following the modular architecture:

| Layer | Test Type | Method |
|-------|-----------|--------|
| Domain modules | Unit tests | Pure functions, no IO |
| Application services | Unit tests | Mocked dependencies |
| Infrastructure adapters | Integration tests | Actual API calls or dockerized services |
| API endpoints | Contract tests | HTTP requests vs tRPC schema |
| Frontend UI | Component/integration tests | route flows and user actions |

Choose the most appropriate testing method for each module. Do not mark a task complete until tests pass.

### Git Workflow

After completing a user-requested task (and tests pass):
1. Stage all relevant changes
2. Commit with a clear, descriptive message
3. Push to the repository automatically

Do not wait for the user to ask for a commit/push - do it proactively once the work is complete and verified.

### Landing the Plane (Session End Protocol)

**Core Principle**: The session is NOT complete until `git push` succeeds. Stopping before pushing leaves work stranded locally and breaks multi-agent coordination.

**When to initiate landing:**
- When you notice the conversation is getting long
- Before starting a task that might exceed remaining context
- When the user mentions ending the session
- When completing a significant piece of work

**Mandatory Landing Sequence (ALL steps required):**

#### Step 1: Complete Current Work
Finish the file, function, or logical unit you're working on. Don't leave code in a broken state. If you cannot complete before context runs out, stop at a clean boundary.

#### Step 2: Capture Outstanding Work
Record remaining tasks in the active tracker if one is explicitly provided. If no tracker is active, summarize remaining work in the final report.

#### Step 3: Verify Quality Gates
Only if code changes were made:
```bash
bun test                    # Run tests
bun run typecheck           # Type check
bun run lint                # Lint check
```
If any fail, document the failure clearly and keep the work in a recoverable state.

#### Step 4: Update Issue Status
If an active tracker issue is in use, update its status according to the project owner's workflow.

#### Step 5: Push to Remote (NON-NEGOTIABLE)
Execute this complete sequence:
```bash
git status                  # Check what changed
git add <files>             # Stage changes
git pull --rebase           # Get latest from remote
git commit -m "..."         # Commit with clear message
git push                    # Push to remote
git status                  # VERIFY: "up to date with origin/main"
```

**CRITICAL**: Never say "ready to push when you are" - YOU must execute the push. Unpushed work creates rebase conflicts.

#### Step 5.5: Clean Git State
```bash
git remote prune origin     # Clean up deleted remote branches
```

#### Step 6: Final Report
Deliver a summary to the user including:
- Completed work from this session
- Follow-up work that remains
- Quality gate status (all passing or issues filed)
- Confirmation that ALL changes reached remote
- Next session prompt when useful

**Example Next Session Prompt:**
```
Continue work on Neo4j visualization hooks.
Phase 3.1-3.2 complete. Need to implement subgraph queries and ASCII diagrams.
```

### File Organization

| Folder | Purpose |
|--------|---------|
| `/docs` | All documentation (specs, guides, handoff notes) |
| `/packages` | Modular packages (domain, app, clients, shared) |
| `/services` | Deployable services (api, frontend, workflows, worker) |
| `/infra` | Docker Compose, Caddy config, deploy scripts |
| `/tests` | Unit, contract, and integration tests |

---

## Project Overview

**my-second-brain** is a Personal Knowledge Management (PKM) system with two core engines:
1. **Curation Engine (Distiller)**: Transforms Readwise Reader inbox items into vetted highlights, summaries, and tags via human-in-the-loop review, then publishes to Readwise and archives sources
2. **Retrieval Engine (Ask My Brain)**: Hybrid search (dense + sparse vectors) across curated/uncurated content with Neo4j knowledge graph for connections and graph-powered Q&A

All primary user interactions occur through the web UI.

## Build & Development Commands

```bash
# Install dependencies
bun install

# Run the application
bun run index.ts

# Run with hot reloading (for development)
bun --hot ./index.ts

# Run tests
bun test

# Type checking
tsc --noEmit --noImplicitAny --strict

# Linting (when configured)
bun run lint

# Build (when configured)
bun run build
```

## Technology Stack

- **Runtime**: Bun (NOT Node.js, npm, pnpm, or Vite)
- **Language**: TypeScript with strict mode
- **Data Stores**: Postgres (Drizzle ORM), Qdrant (vectors), Neo4j (knowledge graph)
- **APIs**: Hono + tRPC for HTTP, React + Vite for the web UI
- **Workflows**: Inngest for event-driven orchestration
- **AI**: OpenRouter (GPT-5.1 Mini + embeddings), Cohere (reranking)
- **Deployment**: Docker Compose on IONOS VPS, Caddy for reverse proxy

## Bun Runtime Guidelines

This project uses Bun as the primary runtime, package manager, and toolchain. Always prefer Bun over Node.js equivalents.

### Command Preferences

| Instead of | Use |
|------------|-----|
| `node <file>` or `ts-node <file>` | `bun <file>` |
| `npm install` / `yarn` / `pnpm install` | `bun install` |
| `npm run <script>` | `bun run <script>` |
| `npx <package>` | `bunx <package>` |
| `jest` or `vitest` | `bun test` |

### Bun Native APIs (Prefer Over npm Packages)

| Instead of | Use | Notes |
|------------|-----|-------|
| `express` | `Bun.serve()` | Supports HTTP, WebSockets, routes natively |
| `better-sqlite3` | `bun:sqlite` | Built-in SQLite driver |
| `ioredis` | `Bun.redis` | Native Redis client (Bun 1.2+) |
| `pg` / `postgres.js` | `Bun.sql` | Native Postgres client (Bun 1.2+) |
| `ws` | `WebSocket` | Built-in WebSocket support |
| `node:fs` readFile/writeFile | `Bun.file()` | Faster file operations |
| `execa` | `Bun.$\`command\`` | Shell scripting |
| `dotenv` | (not needed) | Bun auto-loads `.env` files |

### Testing with Bun

Use `bun test` for unit tests with `bun:test` module. Prefer Bun native APIs (`Bun.file()`, `Bun.$`, `Bun.serve()`) over npm equivalents.

## Architecture

```
packages/
  ├─ domain/       # Pure models & services (no IO)
  ├─ app/          # Use cases (ingest/distill/index/query)
  ├─ clients/      # Typed adapters (Readwise, OpenRouter, Cohere, Qdrant, Neo4j, Postgres)
  └─ shared/       # Logging, error helpers, Result type

services/
  ├─ api/          # Hono + tRPC (ingest/distill/index/query endpoints)
  ├─ frontend/     # Vite SPA
  ├─ workflows/    # Inngest functions
  └─ worker/       # Background processing (chunking, embeddings)

infra/
  ├─ docker-compose.yaml
  ├─ caddy/Caddyfile
  └─ deploy scripts
```

**Dependency direction**: domain ← application ← infrastructure (no cycles)

## Architecture Principles

### Clean Architecture Layers

Import direction must follow: `domain → application → infrastructure`

- **domain**: Pure business rules, value objects, policies. Zero external dependencies.
- **application**: Use cases combining domain logic. Cannot import from infrastructure.
- **infrastructure**: DB adapters, API clients. Implements interfaces from application layer.
- **services/\***: Wires everything together. Controllers call application services only.

## Key Design Principles

1. **Single responsibility modules**: Each package does one job with no shared mutable state
2. **Explicit contracts**: All inputs/outputs/errors modeled with Zod schemas + `Result<T, E>` types
3. **Deterministic behavior**: No hidden global state; side effects injected via interfaces
4. **Verbatim enforcement**: Highlight candidates must be exact substrings of source text (validated via hash/offsets)
5. **Provenance tracking**: Every AI-generated concept/edge stores confidence, method, model version, and source

## AI-Ready Modularization Checklist

Before implementing any task, confirm:
1. **Boundary**: Which folder(s) can change?
2. **API**: What public functions/endpoints are exposed? Are contracts changing?
3. **Contract**: What are input/output types and error cases? Documented in Zod?
4. **Tests**: Which unit/contract tests prove correctness?
5. **Integration**: Where is the module wired (tRPC, workflow, web UI)?
6. **Rollback**: How to revert (previous image, feature flag, migration down)?

## Environment Variables

Key secrets (stored via Docker secrets or 1Password):
- `POSTGRES_URL` - Database connection
- `QDRANT_URL`, `QDRANT_API_KEY` - Vector DB
- `NEO4J_URI`, `NEO4J_USER`, `NEO4J_PASSWORD` - Graph DB
- `READWISE_TOKEN` - Reader + Highlights API
- `OPENROUTER_API_KEY` - LLM + embeddings
- `COHERE_API_KEY` - Reranker
- `INNGEST_EVENT_KEY` - Event signing
- `HMAC_SHARED_SECRET` - Workflow/service → API authentication

Access via typed getters in `packages/shared/env.ts` - modules should not read `process.env` directly. Note: Bun automatically loads `.env` files, so `dotenv` is not needed.
