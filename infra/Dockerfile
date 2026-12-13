# =============================================================================
# My Second Brain — Multi-stage Bun Monorepo Dockerfile
# Build context: project root (docker-compose uses context: ..)
# =============================================================================

# Stage 1: Install all workspace dependencies (cached layer)
FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS base
WORKDIR /app
ENV HUSKY=0
RUN apk upgrade --no-cache \
	&& apk add --no-cache ffmpeg py3-pip python3 \
	&& python3 -m pip install --break-system-packages --no-cache-dir "yt-dlp==2026.12.6"

# Copy only package manifests first for better layer caching
COPY package.json bun.lock* ./
COPY packages/domain/package.json ./packages/domain/
COPY packages/app/package.json ./packages/app/
COPY packages/clients/package.json ./packages/clients/
COPY packages/shared/package.json ./packages/shared/
COPY services/api/package.json ./services/api/
COPY services/frontend/package.json ./services/frontend/
COPY services/worker/package.json ./services/worker/
COPY services/workflows/package.json ./services/workflows/
RUN bun install --frozen-lockfile --ignore-scripts

# Stage 2: Copy all source code
FROM base AS source
COPY . .

# Service targets — each sets the correct entrypoint
FROM source AS api
EXPOSE 3000
CMD ["bun", "run", "services/api/src/index.ts"]

FROM source AS worker
EXPOSE 3003
CMD ["bun", "run", "services/worker/src/index.ts"]

FROM source AS workflows
EXPOSE 3002
CMD ["bun", "run", "services/workflows/src/index.ts"]
