import { Effect } from "effect"
import { SqlClient } from "effect/sql"

export const resetSchema = Effect.fn("resetSchema")(function*() {
  const sql = yield* SqlClient.SqlClient
  yield* sql`DROP TABLE IF EXISTS outbox_attempts, outbox, provider_calls, provider_effects, orders CASCADE`

  yield* sql`
    CREATE TABLE orders (
      order_id text PRIMARY KEY,
      amount_cents integer NOT NULL,
      status text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    )
  `

  yield* sql`
    CREATE TABLE outbox (
      id serial PRIMARY KEY,
      event_id text NOT NULL UNIQUE,
      order_id text NOT NULL REFERENCES orders(order_id),
      event_type text NOT NULL,
      amount_cents integer NOT NULL,
      status text NOT NULL DEFAULT 'pending',
      attempt integer NOT NULL DEFAULT 0,
      max_attempts integer NOT NULL,
      next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      locked_at timestamptz,
      last_error text,
      replay_count integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      delivered_at timestamptz
    )
  `

  yield* sql`CREATE INDEX outbox_dispatch_idx ON outbox (status, next_attempt_at, id)`

  yield* sql`
    CREATE TABLE outbox_attempts (
      id serial PRIMARY KEY,
      event_id text NOT NULL,
      attempt integer NOT NULL,
      worker text NOT NULL,
      outcome text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    )
  `

  yield* sql`
    CREATE TABLE provider_effects (
      id serial PRIMARY KEY,
      event_id text NOT NULL,
      order_id text NOT NULL,
      amount_cents integer NOT NULL,
      idempotency_key text,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    )
  `

  yield* sql`
    CREATE UNIQUE INDEX provider_effects_idem_key
    ON provider_effects (idempotency_key)
    WHERE idempotency_key IS NOT NULL
  `
  yield* sql`CREATE INDEX provider_effects_event_idx ON provider_effects (event_id)`
  yield* sql`CREATE INDEX provider_effects_order_idx ON provider_effects (order_id)`

  yield* sql`
    CREATE TABLE provider_calls (
      id serial PRIMARY KEY,
      event_id text NOT NULL,
      order_id text NOT NULL,
      amount_cents integer NOT NULL,
      call_attempt integer NOT NULL,
      idempotency_key text,
      outcome text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    )
  `
})
