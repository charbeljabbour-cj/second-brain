# Dokploy Deployment

This repo is set up to deploy directly from GitHub into Dokploy Compose apps.

Current production shape:

- Dokploy for deployment orchestration
- GitHub repo as the compose/build source
- A shared Docker network named `msb-shared` for app-to-data connectivity
- A dedicated migration runner in the app compose stack
- A separate frontend compose stack serving the SPA through Nginx
- Public edge health checks for `api`, `worker`, and `workflows`

## Services

Use two Dokploy Compose applications:

1. `my-second-brain-data`
   - `postgres`
   - `qdrant`
   - `neo4j`

2. `my-second-brain-app`
   - `api`
   - `worker`
   - `workflows`

3. `my-second-brain-frontend`
   - `frontend`

Compose files:

- [docker-compose.dokploy-data.yml](/mnt/sata/Workspace/my-second-brain/infra/docker-compose.dokploy-data.yml)
- [docker-compose.dokploy-app.yml](/mnt/sata/Workspace/my-second-brain/infra/docker-compose.dokploy-app.yml)
- [docker-compose.dokploy-frontend.yml](/mnt/sata/Workspace/my-second-brain/infra/docker-compose.dokploy-frontend.yml)

## Shared Network

Both Dokploy Compose apps must attach to the same external Docker network:

```bash
docker network create msb-shared
```

This network already exists on the current VPS Provider VPS.

## DNS

Recommended records:

- `A dokploy -> <server-ip>`
- `A api -> <server-ip>`
- `A worker -> <server-ip>`
- `A workflows -> <server-ip>`
- `A @ -> <server-ip>`
- optional `A www -> <server-ip>`

## Dokploy Setup

### 1. Bootstrap Dokploy

Open the Dokploy panel and complete first-run registration:

- `https://dokploy.<your-domain>`

### 2. Create the Data Stack

Create a Docker Compose app using [docker-compose.dokploy-data.yml](/mnt/sata/Workspace/my-second-brain/infra/docker-compose.dokploy-data.yml).

Required environment variables:

- `POSTGRES_USER`
- `POSTGRES_PASSWORD`
- `POSTGRES_DB`
- `NEO4J_USER`
- `NEO4J_PASSWORD`
- optional `QDRANT_API_KEY`

### 3. Create the App Stack

Create a Docker Compose app using [docker-compose.dokploy-app.yml](/mnt/sata/Workspace/my-second-brain/infra/docker-compose.dokploy-app.yml).

Required environment variables:

- `POSTGRES_USER`
- `POSTGRES_PASSWORD`
- `POSTGRES_DB`
- `QDRANT_API_KEY`
- `NEO4J_USER`
- `NEO4J_PASSWORD`
- `READWISE_TOKEN`
- `SNIPD_API_KEY` (optional; imports Snipd episode notes, AI summaries, saved-snip transcripts, and metadata)
- `SNIPD_FIREBASE_REFRESH_TOKEN` and `SNIPD_FIREBASE_API_KEY` (optional pair; enables authenticated full-episode transcripts from Snipd GraphQL; keep the refresh token secret)
- `READWISE_WEBHOOK_SECRET`
- `OPENROUTER_API_KEY`
- `VOYAGE_API_KEY`
- `COHERE_API_KEY`
- `ZEROENTROPY_API_KEY`
- `DEEPGRAM_API_KEY`
- `TWELVELABS_API_KEY`
- `REDUCTO_API_KEY`
- `INNGEST_EVENT_KEY`
- `HMAC_SHARED_SECRET`
- `CLERK_SECRET_KEY`

Optional ingestion mode:

- `MSB_READER_INGEST_MODE=manual_tag` keeps the scheduled Reader sync in the default manual tag mode.
- `MSB_READER_INGEST_MODE=automatic_tag` enables the non-default automatic Reader mode.

Recommended values:

- `API_BASE_URL=http://msb-api:3000` for internal service-to-service traffic
- `CLERK_AUTHORIZED_PARTIES=https://<your-domain>,https://www.<your-domain>`
- optional `CLERK_JWT_KEY` for networkless Clerk JWT verification

### 4. Attach Domains

Attach Dokploy domains to these services:

- `api` -> `api.<your-domain>` -> port `3000`
- `worker` -> `worker.<your-domain>` -> port `3003`
- `workflows` -> `workflows.<your-domain>` -> port `3002`

### 5. Create the Frontend Stack

Create a Docker Compose app using [docker-compose.dokploy-frontend.yml](/mnt/sata/Workspace/my-second-brain/infra/docker-compose.dokploy-frontend.yml).

Required environment variables:

- `MSB_API_UPSTREAM`
- `VITE_CLERK_PUBLISHABLE_KEY`

Recommended value:

- `MSB_API_UPSTREAM=https://api.<your-domain>`

Attach your public site domain to the `frontend` service on port `80`:

- `frontend` -> `<your-domain>` -> port `80`
- optional `frontend` -> `www.<your-domain>` -> port `80`

The frontend container serves the Vite SPA through Nginx, proxies `/trpc` to the API upstream, and falls back to `index.html` for client-side routes.

## GitHub Actions Deploy Hooks

The `Deploy` workflow in this repo builds images in GitHub Actions, then triggers Dokploy using deploy hook URLs stored as GitHub repository secrets.

Required GitHub repository secrets:

- `DOKPLOY_DEPLOY_HOOK_APP`
- optional `DOKPLOY_DEPLOY_HOOK_FRONTEND`

You can copy each hook URL from the Dokploy `Deployments` tab for the corresponding Compose app.

If `DOKPLOY_DEPLOY_HOOK_APP` is missing, the `Trigger Dokploy Deploy` job will fail after the image build phase. That does not affect the GHCR image push, but it does prevent Dokploy from starting the rollout.

After the Dokploy app deploy is triggered, the workflow waits for the `workflows` and `worker` health endpoints, then calls:

```bash
curl -fsSL -X PUT https://workflows.example.com/api/inngest
curl -fsSL -X PUT https://worker.example.com/api/inngest
```

Those calls register the current workflow and worker functions with the self-hosted Inngest server. Without this sync, Inngest can accept events while no matching function is registered to run them.

## Migrations

The app compose file includes a dedicated `migrate` service that runs:

```bash
bun run db:migrate
```

The long-running services depend on that service completing successfully before startup.

## Edge Hardening

The public edge health endpoints are:

- `https://api.example.com/health`
- `https://worker.example.com/health`
- `https://workflows.example.com/health`

Use [check-public-health.sh](/mnt/sata/Workspace/my-second-brain/scripts/check-public-health.sh) for a simple end-to-end smoke test:

```bash
./scripts/check-public-health.sh
```

Before the tunnel migration, a watchdog restarted Traefik after public routing
failures. That timer is now retired; the current public path uses Cloudflare
Tunnel and the localhost origins documented below.

## Important Runtime Notes

- The API service reads `PORT`, not `API_PORT`.
- The frontend service does not need `VITE_API_URL` in production when it is deployed through the Nginx proxy container.
- Browser auth now uses Clerk Bearer tokens on the API, while background workflows continue using HMAC.
- If you use Inngest Cloud instead of self-hosting Inngest, `worker` and `workflows` must be publicly reachable.

## VPS security migration (2026-10-20)

Private administration is available over Tailscale. The operator's local `second-brain-vps`
SSH alias connects to `100.64.0.10` using the existing project key and pinned
host identity. Dokploy can be reached at `http://100.64.0.10:3000` over Tailscale.
Public administration is blocked by the VPS Provider firewall described below.

DNSimple remains the registrar. Delegation has moved to Cloudflare nameservers
`ainsley.ns.cloudflare.com` and `peyton.ns.cloudflare.com`; application A records
were initially copied as DNS-only to preserve traffic during migration. The
`mybrain` and `api` records now use proxied CNAMEs to the tunnel. Legacy admin and
worker A records remain for rollback; they do not bypass the ingress firewall.
The Cloudflare tunnel `second-brain-vps` has ID `9f6b127e-c3b6-40d2-a2ca-3810daeb779d`.
Its host connector uses the unit in `infra/cloudflared/msb-cloudflared.service`.
The token belongs only in `/etc/cloudflared/msb-tunnel-token` (root-owned, mode
0600, parent directory 0700). Systemd supplies it through `LoadCredential` to a
`DynamicUser`; it must never be committed or placed in command-line arguments.
Readiness is available locally at `http://127.0.0.1:20241/ready`.

The initial test route is `tunnel-check.example.com`, matching only `^/health$`.
It connects to `http://127.0.0.1:18080`, with HTTP Host Header set to
`brain.example.com`. Production routes use the same localhost frontend origin
and `http://127.0.0.1:18081` for `api.example.com`. Cloudflare manages public
certificates; Always Use HTTPS is enabled and minimum TLS is 1.2. The tunnel is
encrypted to the host, with plaintext HTTP confined to localhost/Docker routing.
Production no longer depends on Traefik's HTTP-01 certificates. Nginx sends SNI
and verifies the API upstream certificate using the container's CA bundle.
The upstream uses Docker DNS with a 10-second cache so an old origin IP cannot
remain pinned for the container lifetime after DNS migration.

### Browser uploads through Cloudflare

All three browser upload screens use authenticated 8 MiB chunks. The API retains
the 250 MiB file limit and the frontend Nginx allows 9 MiB per request, including
multipart overhead. The REST protocol is:

1. `POST /api/uploads/sessions` with `{fileName, mimeType, size}` returns `uploadId`
   and `chunkSize`.
2. `POST /api/uploads/sessions/:id/chunks/:index` accepts multipart field `chunk`.
3. `POST /api/uploads/sessions/:id/complete` publishes the assembled file atomically
   and returns the existing upload metadata shape.
4. `DELETE /api/uploads/sessions/:id` cancels a private session; published files
   are not deleted by cancellation.

Sessions belong to the authenticated user (or the internal HMAC machine identity).
The API checks exact chunk sizes and hashes, rejects incomplete assembly, and
supports retries of identical chunks and completed requests. One hour after
creation, sessions expire; accessing an expired session or starting subsequent
uploads reclaims expired temporary storage. Limits are three incomplete sessions
per owner and sixteen per API instance. Temporary chunks are stored outside the
public upload directory; finalized files retain their existing public URL behavior.
The source-asset route also rejects hidden path segments so it cannot expose
temporary sessions from the shared asset volume.
The API runs as a single instance. Concurrent operations on a session are rejected
with retryable HTTP 409; multiple API replicas would require a shared session lock.

Compatible security patches include Hono 4.13.7. The OpenTelemetry automatic
instrumentation bundle is pinned to 0.79.0, within Inngest's supported range,
to include fixes that prevent database credentials from entering telemetry.
Knip, its configuration, and its informational CI step were removed at the
owner's request to eliminate the unfixed GHSA-vfj7-8cjw-p6xm advisory in its
`fast-glob > micromatch > braces` dependency chain. The pre-push hook continues
to run the full dependency audit without advisory exceptions.

### Private deployment network

The policy in `infra/tailscale/deploy-policy.json` replaces the initial unrestricted
tailnet policy. Administrators retain VPS access. Ephemeral `tag:msb-deploy`
runners may reach only TCP 3000 (Dokploy), 3002 (workflow sync), and 3003 (worker
sync) on `100.64.0.10`. Policy tests deny CI access to SSH, PostgreSQL, and the
operator workstation. Existing SSH keys remain required for operator SSH.

The OIDC trust credential accepts only subject
`repo:charbeljabbour-cj/my-second-brain:ref:refs/heads/main` and custom claim
`workflow_ref=charbeljabbour-cj/my-second-brain/.github/workflows/deploy.yml@refs/heads/main`.
Its only write scope is `auth_keys`, restricted to `tag:msb-deploy`. GitHub
variables `MSB_TS_CLIENT_ID` and `MSB_TS_AUDIENCE` are non-secret identifiers;
no long-lived Tailscale credential is stored in GitHub. Only the deployment job
has `id-token: write` permission. Existing Dokploy hook secrets retain their
paths and query parameters; `scripts/private-dokploy-url.py` changes their
destination to the private VPS endpoint without logging their values.

Compose publishes localhost-only HTTP origins: frontend 18080, API 18081,
workflows 18082, and worker 18083. Cloudflared can use these origins without
depending on the Traefik HTTP-01 certificate. Tailscale Serve exposes only the
two sync origins within the tailnet:

```bash
tailscale serve --bg --http=3002 http://127.0.0.1:18082
tailscale serve --bg --http=3003 http://127.0.0.1:18083
```

Use `http://second-brain-vps.tailnet.ts.net:3002` and port 3003 for sync; Serve routes
by hostname, so using the bare IP returns 404. Inngest's existing
`INNGEST_SERVE_ORIGIN` values remain Docker-internal addresses so the self-hosted
Inngest server invokes the functions over `msb-shared`, independent of public DNS.
Serve's background configuration survives restarts; confirm `tailscale serve status`
after recovery.

### Public ingress and recovery

VPS Provider firewall `msb-private-ingress` (ID `11843229`) is applied to server
`125828845`. It has no inbound or outbound rules: all unsolicited public IPv4
and IPv6 ingress is dropped, while outbound connections and their replies are
allowed. No public SSH, web, Dokploy, or Swarm port is required. Cloudflare
Tunnel and Tailscale establish outbound connections. Public IPv4 probes of
22, 80, 443, 3000, 2377, 7946, and 18080–18083 were filtered after cutover;
fresh private SSH, Dokploy, and public tunnel health/auth checks succeeded.

SSH is key-only using `infra/ssh/00-msb-key-only.conf`, installed in
`/etc/ssh/sshd_config.d/`. Validate with `sshd -t` before reloading `ssh`.
The old `msb-edge-watchdog.timer` is disabled: it monitored public worker routes
and restarted Traefik, which is no longer on the application's public path.
Container health checks, restart policies, and the cloudflared systemd service
remain active.

For normal administration, connect Tailscale first, then use `ssh second-brain-vps` or
`http://100.64.0.10:3000`. If Tailscale is unavailable, use the VPS Provider console
to add a temporary inbound TCP 22 rule limited to your current public IP only.
Connect with `ssh -o HostName=89.167.90.168 second-brain-vps` to retain the pinned host
identity and existing key. Repair Tailscale, verify a new private connection,
then remove that temporary rule. Do not replace the firewall with public
administrative allowances as a permanent workaround.

Recovery artifacts remain under `/root/msb-recovery-20261020T080002Z`, including
the database dump, original environment, pre-cutover Compose files, and the
protected Dokploy environment backup. Never commit or print those secret files.
Tunnel upload QA used a disposable 250 MiB file, checked stored/downloaded SHA-256
equality, and removed the dummy file and private session without creating an
ingestion record or triggering external providers.
Some recursive resolvers still held old origin addresses during migration.
The post-firewall 250 MiB check pinned only its temporary test process to the
verified Cloudflare edge, checked that every response traversed Cloudflare,
and restored the original container hosts file afterward. No hosts override
is part of the deployed configuration. Clients holding old DNS answers must
refresh their caches before using the tunnel path.
