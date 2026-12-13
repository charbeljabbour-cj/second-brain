# Implementation Checklist

This checklist reflects the current web-first shape of `my-second-brain`.

## Current Product Shape

- Web UI is the primary and only user interface
- Readwise Reader and Readwise Highlights remain the upstream content sources
- API, worker, and workflows run as separate services
- Frontend is a Vite SPA served through Nginx in production
- PostgreSQL, Qdrant, and Neo4j remain the persistent data layer

## Completed Foundations

- Monorepo structure for `packages/*` and `services/*`
- Clean separation between domain, application, clients, and shared utilities
- Hono + tRPC API service
- Inngest-based workflow orchestration
- Worker pipeline for ingestion, distillation, indexing, and media processing
- Frontend dashboard, review, search, ask, graph, settings, and ingest routes
- Readwise Reader sync
- Readwise highlights sync
- Browser-authenticated upload flow for local files
- URL-based media ingest from the web UI
- Dokploy compose deployment layout for data, app, and frontend stacks

## Completed Web UI Parity Work

- Manual Reader sync from the web UI
- Manual highlights sync from the web UI
- Recent-window and full resync options for highlights
- File upload and direct media ingest from the web UI
- Review actions in the web UI, including approve-all and document context links
- Browser authentication support on the API via Clerk bearer tokens
- Public upload serving for browser-ingested files

## Completed Cleanup Work

- Removed the legacy chat service from runtime, dev scripts, and Dokploy compose
- Removed the legacy session repository and schema surface from active code
- Removed the legacy alert transport runtime from shared utilities
- Added a schema migration to drop the obsolete legacy session table
- Updated root typecheck to run workspace-aware checks through Turbo

## Active Deployment Expectations

- `my-second-brain-data` Dokploy compose app hosts `postgres`, `qdrant`, and `neo4j`
- `my-second-brain-app` Dokploy compose app hosts `migrate`, `api`, `worker`, `workflows`, and `inngest`
- `my-second-brain-frontend` Dokploy compose app hosts `frontend`
- App stack deployments run `bun run db:migrate` before long-running services start

## Immediate Follow-Up Checklist

- [x] Scrub stale legacy chat references from documentation and CI metadata
- [ ] Commit and push the web-only cleanup
- [ ] Trigger Dokploy deployments for app and frontend stacks
- [ ] Verify the migration runner applies `0003_rare_namor.sql`
- [ ] Confirm public health endpoints after deployment

## Optional Follow-Up

- [ ] Remove or archive historical migration snapshots from human-facing documentation references
- [ ] Rework GitHub deployment automation so it mirrors the Dokploy compose topology exactly
- [ ] Expand web UI coverage for multimodal ingest and retrieval polish
