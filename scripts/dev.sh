#!/usr/bin/env bash
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# api=8010, admin=8011, vendor=8012
PORTS=(8010 8011 8012)

echo "→ Killing previous dev processes"
for port in "${PORTS[@]}"; do
  pids=$(lsof -ti tcp:"$port" 2>/dev/null || true)
  if [ -n "$pids" ]; then
    echo "  • Port $port busy (pids: $pids) — killing"
    kill $pids 2>/dev/null || true
    sleep 1
    pids=$(lsof -ti tcp:"$port" 2>/dev/null || true)
    if [ -n "$pids" ]; then
      echo "  • Port $port still busy — force killing"
      kill -9 $pids 2>/dev/null || true
    fi
  fi
done

cd "$REPO_ROOT"

pids=()
cleanup() {
  echo
  echo "→ Stopping dev processes"
  for pid in "${pids[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "→ Starting apps/api       (http://localhost:8010)"
(cd "$REPO_ROOT/apps/api" && bun run dev) &
pids+=($!)

echo "→ Starting apps/admin (http://localhost:8011)"
(cd "$REPO_ROOT/apps/admin" && bun run dev) &
pids+=($!)

echo "→ Starting apps/vendor    (http://localhost:8012)"
(cd "$REPO_ROOT/apps/vendor" && bun run dev) &
pids+=($!)

wait
