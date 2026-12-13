# Local Testing Guide

This guide walks you through testing the PKM system locally before deploying to production.

## Prerequisites

- **Bun** (v1.0+): [Install Bun](https://bun.sh)
- **Docker Desktop**: [Install Docker](https://docker.com/products/docker-desktop)
- **API Keys** (for full functionality):
  - Readwise Reader API token
  - OpenRouter API key
  - Cohere API key (optional, for reranking)

## Quick Start

### 1. Clone and Install

```bash
git clone <repository-url>
cd my-second-brain
bun install
```

### 2. Environment Setup

Copy the example environment file:

```bash
cp infra/.env.example infra/.env
```

Edit `infra/.env` with your credentials:

```env
# Required for basic operation
POSTGRES_USER=pkm
POSTGRES_PASSWORD=<generate-secure-password>
POSTGRES_DB=pkm

# Required for AI features
OPENROUTER_API_KEY=sk-or-...

# Required for Readwise integration
READWISE_TOKEN=...

# Required for API authentication
HMAC_SHARED_SECRET=<generate-with-openssl-rand-base64-32>
```

Generate secure secrets:
```bash
openssl rand -base64 32  # Run this for each secret
```

### 3. Start Data Stores

`bun run dev` handles this automatically. If you want to start the data layer by itself:

```bash
bun run docker:start
```

### 4. Run Database Migrations

`bun run dev` also runs migrations automatically. To run them manually:

```bash
bun run db:migrate
```

### 5. Start the Full Local Stack

```bash
bun run dev
```

This single root command:

- starts Postgres, Qdrant, and Neo4j if they are not already running
- waits for them to report healthy
- runs database migrations
- launches the frontend, API, worker, workflows, and Inngest dev server
- automatically chooses free local ports if `3000` or `5173` are already occupied

Default local endpoints:

- Frontend: http://localhost:5173
- API: http://localhost:3000
- Workflows: http://localhost:3002
- Worker: http://localhost:3003
- Inngest dashboard: http://localhost:8288

## Testing Each Component

### API Health Check

```bash
curl http://localhost:3000/api/health
# Expected: {"status":"ok","timestamp":"...","version":"0.1.0"}
```

### Inngest Dashboard

1. Open http://localhost:8288
2. You should see registered functions:
   - `sync-reader-cron`
   - `sync-reader-manual`
   - `proposal-precompute`
   - `commit-pipeline`
   - etc.

Reader sync defaults to `manual_tag`: add `msb:manual-trigger` in Reader to ingest an item, or `msb:remove` to remove an already ingested item from the local knowledge base. Set `MSB_READER_INGEST_MODE=automatic_tag` before starting services to test automatic inbox processing.

### Database Inspection

```bash
# Open Drizzle Studio (database GUI)
bun run db:studio
# Opens at https://local.drizzle.studio
```

### Neo4j Browser

1. Open http://localhost:7474
2. Login with `neo4j` / `password` (default from .env.example)
3. Run: `MATCH (n) RETURN n LIMIT 10`

### Qdrant Dashboard

1. Open http://localhost:6333/dashboard
2. View collections and vectors

## Testing Workflows

### Manual Sync Test

Use the ingest page in the web UI to trigger a Reader sync.

This triggers the Reader sync workflow. Check:
1. Inngest dashboard shows the job running
2. API logs show requests
3. Database shows new documents (via Drizzle Studio)

### Curation Flow Test

1. Open the ingest page and sync documents from Reader
2. Open the review page
3. Approve, reject, edit, or bulk-approve candidates
4. Confirm approved highlights persist through the UI and backend state

### Search Test

After indexing some documents, use the search page to query for known concepts or titles.

### Q&A Test

Use the ask page and submit a query such as `What did I learn about <topic>?`

### Graph Visualization

Use the graph page to inspect a known concept or document neighborhood.

## Running Tests

```bash
# All tests
bun test

# Specific package
bun test packages/domain
bun test packages/app
bun test services/api

# Watch mode
bun test --watch
```

## Troubleshooting

### Docker Issues

```bash
# Reset everything
bun run docker:reset

# View logs
bun run docker:logs

# Restart specific service
docker compose -f infra/docker-compose.yml restart postgres
```

### Database Issues

```bash
# Check connection
docker exec -it pkm-postgres psql -U pkm -d pkm -c "SELECT 1"

# Reset database
bun run docker:reset
bun run db:migrate
```

### Neo4j Issues

```bash
# Check if running
docker exec -it pkm-neo4j cypher-shell -u neo4j -p password "RETURN 1"

# Check GDS plugin (for community detection)
docker exec -it pkm-neo4j cypher-shell -u neo4j -p password "CALL gds.version()"
```

### Qdrant Issues

```bash
# Check health
curl http://localhost:6333/health

# List collections
curl http://localhost:6333/collections
```

### API Authentication Errors

Ensure `HMAC_SHARED_SECRET` is the same in:
- `services/api` (server)
- `services/workflows` (client)

## Monitoring (Optional)

Start the monitoring stack:

```bash
bun run docker:monitoring
```

Access:
- **Grafana**: http://localhost:3001 (admin/admin)
- **Prometheus**: http://localhost:9090

## Stopping Everything

```bash
# Stop data stores
bun run docker:stop

# Stop monitoring
bun run docker:monitoring:stop

# Full cleanup (removes volumes)
bun run docker:reset
```

## Next Steps

Once local testing is complete:
1. Review logs for any errors
2. Test all primary web UI flows
3. Verify data flows through the system
4. When ready, proceed with VPS deployment

For VPS deployment instructions, see `docs/DEPLOYMENT.md` (to be created when ready for production).
