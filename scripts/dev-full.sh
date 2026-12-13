#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

is_port_open() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -ltn "( sport = :${port} )" | tail -n +2 | grep -q .
    return
  fi

  timeout 1 bash -lc "</dev/tcp/127.0.0.1/${port}" >/dev/null 2>&1
}

pick_port() {
  local requested="$1"
  local fallback="$2"
  local port="$requested"

  if ! is_port_open "$port"; then
    echo "$port"
    return 0
  fi

  port="$fallback"
  while is_port_open "$port"; do
    port=$((port + 1))
  done

  echo "$port"
}

requested_api_port="${API_PORT:-3000}"
requested_frontend_port="${FRONTEND_PORT:-5173}"

export MSB_API_PORT
MSB_API_PORT="$(pick_port "$requested_api_port" 3100)"

export MSB_FRONTEND_PORT
MSB_FRONTEND_PORT="$(pick_port "$requested_frontend_port" 5173)"

export MSB_API_BASE_URL="${API_BASE_URL:-http://localhost:${MSB_API_PORT}}"
export VITE_HMAC_SECRET="${VITE_HMAC_SECRET:-${HMAC_SHARED_SECRET:-}}"

if [[ "$MSB_API_PORT" != "$requested_api_port" ]]; then
  echo "API port ${requested_api_port} is busy; using ${MSB_API_PORT}."
fi

if [[ "$MSB_FRONTEND_PORT" != "$requested_frontend_port" ]]; then
  echo "Frontend port ${requested_frontend_port} is busy; using ${MSB_FRONTEND_PORT}."
fi

echo "Starting local data services..."
bun run dev:data

echo "Waiting for Postgres, Qdrant, and Neo4j to become healthy..."
bun run dev:data:wait

echo "Running database migrations..."
bun run db:migrate

pids=()

cleanup() {
  trap - EXIT INT TERM

  for pid in "${pids[@]}"; do
    kill "$pid" 2>/dev/null || true
  done

  wait "${pids[@]}" 2>/dev/null || true
}

trap cleanup EXIT INT TERM

echo "Starting application services via Turborepo..."
bun run dev:services &
pids+=($!)

echo "Starting Inngest dev server..."
bun run dev:inngest &
pids+=($!)

set +e
wait -n
status=$?
set -e

cleanup
exit "$status"
