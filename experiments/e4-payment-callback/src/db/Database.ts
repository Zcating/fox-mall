import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { PgliteClient } from "@effect/sql-pglite"

export const SchemaLive = Layer.effectDiscard(
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    yield* sql`
      CREATE TABLE IF NOT EXISTS payments (
        payment_id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        merchant_id TEXT NOT NULL,
        amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
        commission_minor BIGINT NOT NULL CHECK (commission_minor >= 0 AND commission_minor <= amount_minor),
        currency TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      )
    `
    yield* sql`
      CREATE TABLE IF NOT EXISTS payment_callbacks (
        event_id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        payment_id TEXT NOT NULL REFERENCES payments(payment_id),
        event_type TEXT NOT NULL,
        amount_minor BIGINT NOT NULL,
        payload_hash TEXT NOT NULL,
        apply_state TEXT NOT NULL,
        received_at BIGINT NOT NULL,
        settled_at BIGINT,
        seq BIGSERIAL NOT NULL
      )
    `
    yield* sql`
      CREATE TABLE IF NOT EXISTS payment_state_transitions (
        id BIGSERIAL PRIMARY KEY,
        payment_id TEXT NOT NULL REFERENCES payments(payment_id),
        from_status TEXT NOT NULL,
        to_status TEXT NOT NULL,
        trigger_event_id TEXT NOT NULL,
        applied_at BIGINT NOT NULL
      )
    `
    yield* sql`
      CREATE TABLE IF NOT EXISTS ledger_transactions (
        id BIGSERIAL PRIMARY KEY,
        payment_id TEXT NOT NULL REFERENCES payments(payment_id),
        kind TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        amount_minor BIGINT NOT NULL,
        occurred_at BIGINT NOT NULL,
        UNIQUE (payment_id, kind)
      )
    `
    yield* sql`
      CREATE TABLE IF NOT EXISTS ledger_entries (
        id BIGSERIAL PRIMARY KEY,
        transaction_id BIGINT NOT NULL REFERENCES ledger_transactions(id),
        account TEXT NOT NULL,
        direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
        amount_minor BIGINT NOT NULL CHECK (amount_minor > 0)
      )
    `
    yield* sql`
      CREATE TABLE IF NOT EXISTS outbox_events (
        id BIGSERIAL PRIMARY KEY,
        event_key TEXT NOT NULL UNIQUE,
        topic TEXT NOT NULL,
        aggregate_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        available_at BIGINT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        delivered_at BIGINT,
        last_error TEXT
      )
    `
    yield* sql`
      CREATE TABLE IF NOT EXISTS outbox_delivery_attempts (
        id BIGSERIAL PRIMARY KEY,
        outbox_id BIGINT NOT NULL REFERENCES outbox_events(id),
        attempt_no INTEGER NOT NULL,
        attempted_at BIGINT NOT NULL,
        result TEXT NOT NULL,
        error TEXT
      )
    `
    yield* sql`
      CREATE TABLE IF NOT EXISTS shipments (
        shipment_id TEXT PRIMARY KEY,
        payment_id TEXT NOT NULL UNIQUE REFERENCES payments(payment_id),
        order_id TEXT NOT NULL,
        outbox_id BIGINT NOT NULL,
        created_at BIGINT NOT NULL
      )
    `
  })
)

export const PgliteLive = PgliteClient.layer()

export const DatabaseLive = SchemaLive.pipe(Layer.provideMerge(PgliteLive))
