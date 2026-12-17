#!/usr/bin/env bash
# Use only the locally built release image and a new disposable Compose project.
set -euo pipefail
cd "$(dirname "$0")/.."
docker image inspect fitfinity-runtime-preparation >/dev/null
scratch=$(mktemp -d)
project="fitfinity-runtime-$(basename "$scratch" | tr "[:upper:]." "[:lower:]-")"
compose=(docker compose --env-file /dev/null -p "$project" -f compose.yaml -f "$scratch/runtime.yaml")
cat > "$scratch/runtime.yaml" <<'YAML'
services:
  migrate:
    image: fitfinity-runtime-preparation
    pull_policy: never
  api:
    image: fitfinity-runtime-preparation
    pull_policy: never
    ports: !reset []
YAML
cleanup() {
  "${compose[@]}" down --volumes
  rm "$scratch/runtime.yaml"
  rmdir "$scratch"
}
trap cleanup EXIT
"${compose[@]}" up --no-build --wait api
"${compose[@]}" exec -T api python - < scripts/check_release_runtime.py
