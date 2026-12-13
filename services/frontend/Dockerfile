FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS builder

ENV HUSKY=0
ARG VITE_CLERK_PUBLISHABLE_KEY
ENV VITE_CLERK_PUBLISHABLE_KEY=${VITE_CLERK_PUBLISHABLE_KEY}

WORKDIR /app

COPY package.json bun.lock* ./
COPY packages/domain/package.json ./packages/domain/
COPY packages/app/package.json ./packages/app/
COPY packages/clients/package.json ./packages/clients/
COPY packages/shared/package.json ./packages/shared/
COPY services/api/package.json ./services/api/
COPY services/frontend/package.json ./services/frontend/
COPY services/worker/package.json ./services/worker/
COPY services/workflows/package.json ./services/workflows/
COPY turbo.json ./

RUN bun install --frozen-lockfile --ignore-scripts

COPY . .

RUN bun run --cwd services/frontend build

FROM nginx:1.30.9-alpine3.24@sha256:f4d899d80aace5e118306956588eb256be0a1bcac97058d98e4788cd1c9082d5 AS runtime

RUN apk upgrade --no-cache

ENV MSB_API_UPSTREAM=https://api.example.com

COPY services/frontend/nginx.conf.template /opt/msb/default.conf.template
COPY services/frontend/docker-entrypoint.sh /docker-entrypoint.d/30-msb-frontend-config.sh
COPY --from=builder /app/services/frontend/dist /usr/share/nginx/html

RUN chmod +x /docker-entrypoint.d/30-msb-frontend-config.sh

EXPOSE 80
