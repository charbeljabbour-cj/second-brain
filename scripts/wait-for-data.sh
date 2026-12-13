#!/usr/bin/env bash

set -euo pipefail

containers=(
  "msb-postgres"
  "msb-qdrant"
  "msb-neo4j"
)

timeout_seconds="${MSB_DATA_WAIT_TIMEOUT:-120}"
deadline=$((SECONDS + timeout_seconds))

get_status() {
  docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$1" 2>/dev/null || echo "missing"
}

while true; do
  pending=()

  for container in "${containers[@]}"; do
    status="$(get_status "$container")"
    if [[ "$status" != "healthy" ]]; then
      pending+=("${container}:${status}")
    fi
  done

  if [[ "${#pending[@]}" -eq 0 ]]; then
    echo "Data services are healthy."
    exit 0
  fi

  if (( SECONDS >= deadline )); then
    echo "Timed out waiting for data services: ${pending[*]}" >&2
    exit 1
  fi

  echo "Waiting for data services: ${pending[*]}"
  sleep 2
done
