#!/bin/sh
set -eu

cd /app/apps/api

echo "[api] running database migrations"
node ./node_modules/.bin/medusa db:migrate

if [ "$(bun /usr/local/bin/db-state.mjs seeded)" = "1" ]; then
  echo "[api] database already seeded, skipping seed"
else
  echo "[api] empty database detected, seeding demo data"
  bun run seed
fi

echo "[api] starting Medusa on port ${PORT:-8010}"
exec node ./node_modules/.bin/medusa start
