#!/usr/bin/env bash
set -euo pipefail

hosts=(
  "https://brain.example.com/health"
  "https://api.example.com/health"
)

for url in "${hosts[@]}"; do
  status="$(curl --connect-timeout 10 --max-time 20 -fsS -o /dev/null -w '%{http_code}' "$url")"
  printf '%s %s\n' "$status" "$url"
done
