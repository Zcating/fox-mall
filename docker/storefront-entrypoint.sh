#!/bin/sh
set -eu

cd /app/apps/storefront

if [ -z "${MEDUSA_PUBLISHABLE_KEY:-}" ]; then
  key="$(bun /usr/local/bin/db-state.mjs key)"
  export MEDUSA_PUBLISHABLE_KEY="$key"
  if [ -z "${NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY:-}" ]; then
    export NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY="$key"
  fi
fi

if [ -z "${NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY:-}" ]; then
  export NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY="$MEDUSA_PUBLISHABLE_KEY"
fi

exec node .output/server/index.mjs
