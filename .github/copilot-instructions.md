# GitHub Copilot Instructions for my-second-brain

## Issue Tracking with bd (beads)

**CRITICAL**: This project uses **bd (beads)** for ALL task tracking. Do NOT create markdown TODO lists.

### Essential Commands

```bash
# Find work
bd ready --json                    # Unblocked issues
bd list --status open --json       # All open issues

# Create and manage
bd create "Title" -t bug|feature|task -p 0-4 --json
bd create "Subtask" --parent <epic-id> --json  # Hierarchical subtask
bd update <id> --status in_progress --json
bd close <id> --reason "Done" --json

# Sync (CRITICAL at end of session!)
bd sync  # Force immediate export/commit/push
```

### Workflow

1. **Check ready work**: `bd ready --json`
2. **Claim task**: `bd update <id> --status in_progress`
3. **Work on it**: Implement, test, document
4. **Discover new work?** `bd create "Found bug" -p 1 --deps discovered-from:<parent-id> --json`
5. **Complete**: `bd close <id> --reason "Done" --json`
6. **Sync**: `bd sync`

### Priorities

- `0` - Critical (security, data loss, broken builds)
- `1` - High (major features, important bugs)
- `2` - Medium (default, nice-to-have)
- `3` - Low (polish, optimization)
- `4` - Backlog (future ideas)

## Project Structure

```
my-second-brain/
├── packages/
│   ├── domain/       # Pure models & services (no IO)
│   ├── app/          # Use cases (ingest/distill/index/query)
│   ├── clients/      # Typed adapters (APIs, databases)
│   └── shared/       # Logging, error helpers, Result type
├── services/
│   ├── api/          # Hono + tRPC
│   ├── frontend/     # Vite SPA
│   ├── workflows/    # Inngest functions
│   └── worker/       # Background processing
├── infra/            # Docker, Caddy, deploy scripts
├── tests/            # Unit, contract, integration tests
└── .beads/           # Issue database (DO NOT EDIT MANUALLY)
```

## Tech Stack

- **Runtime**: Bun (NOT Node.js)
- **Language**: TypeScript (strict mode)
- **Data Stores**: Postgres (Drizzle), Qdrant (vectors), Neo4j (graph)
- **APIs**: Hono + tRPC, React + Vite frontend
- **Workflows**: Inngest
- **AI**: OpenRouter, Cohere

## Coding Guidelines

### Testing
- Write tests for new features
- Run `bun test` before committing
- Layer-appropriate testing (unit, contract, integration)

### Code Style
- Use `bun run lint` and `bun run typecheck` before committing
- Follow existing patterns in each package
- No `any` types, no unnecessary `as` casts
- Use Result<T, E> for error handling

### Git Workflow
- Always commit `.beads/` files with code changes
- Run `bd sync` at end of work sessions
- Push after completing tasks

## CLI Help

Run `bd <command> --help` to see all available flags.

## Important Rules

- Use bd for ALL task tracking
- Always use `--json` flag for programmatic use
- Run `bd sync` at end of sessions
- Do NOT create markdown TODO lists
- Do NOT commit `.beads/beads.db` (JSONL only)

---

**For detailed workflows, see [AGENTS.md](../AGENTS.md)**
