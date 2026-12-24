import { Effect, Layer, Schema } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import { CurrentSql } from "../db/Database.ts"
import { parseJson, toJsonText } from "./util.ts"
import { PersistenceError } from "../../domain/errors.ts"
import type { AppError } from "../../domain/errors.ts"
import { OutboxStatus } from "../../domain/outbox.ts"
import type { OutboxEvent } from "../../domain/outbox.ts"
import type {
  AuditEntry
} from "../../domain/identity.ts"
import type { LedgerEntry, LedgerTransaction } from "../../domain/ledger.ts"
import type { ChannelTransaction } from "../../domain/payments.ts"
import {
  AuditRepo,
  ChannelRepo,
  LedgerRepo,
  OutboxRepo,
  SettingsRepo,
  type SettingRow
} from "../../application/ports.ts"

const withSql = <A>(
  fn: (sql: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError | AppError>
): Effect.Effect<A, AppError> =>
  Effect.gen(function*() {
    const sql = yield* CurrentSql
    if (sql === undefined) {
      return yield* Effect.die("no active database transaction")
    }
    return yield* fn(sql)
  }).pipe(
    Effect.mapError((error) =>
      error instanceof SqlError.SqlError
        ? new PersistenceError({ message: error.message })
        : error
    )
  )

export const SettingsRepoLive = Layer.effect(
  SettingsRepo,
  Effect.gen(function*() {
    const listPlatform: SettingsRepo["Service"]["listPlatform"] = () =>
      withSql((sql) =>
        sql<{ readonly key: string; readonly value: string }>`
          SELECT key, value::text AS value FROM platform_settings ORDER BY key
        `.pipe(
          Effect.map((rows): ReadonlyArray<SettingRow> =>
            rows.map((row) => ({ key: row.key, value: parseJson(row.value) }))
          )
        )
      )
    const upsertPlatform: SettingsRepo["Service"]["upsertPlatform"] = (key, value, updatedAtMs, updatedBy) =>
      withSql((sql) =>
        sql`
          INSERT INTO platform_settings (key, value, updated_at_ms, updated_by)
          VALUES (${key}, ${toJsonText(value)}::jsonb, ${updatedAtMs}, ${updatedBy})
          ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at_ms = EXCLUDED.updated_at_ms, updated_by = EXCLUDED.updated_by
        `.pipe(Effect.asVoid)
      )
    const listTenant: SettingsRepo["Service"]["listTenant"] = (tenantId) =>
      withSql((sql) =>
        sql<{ readonly key: string; readonly value: string }>`
          SELECT key, value::text AS value FROM tenant_settings WHERE tenant_id = ${tenantId} ORDER BY key
        `.pipe(
          Effect.map((rows): ReadonlyArray<SettingRow> =>
            rows.map((row) => ({ key: row.key, value: parseJson(row.value) }))
          )
        )
      )
    const upsertTenant: SettingsRepo["Service"]["upsertTenant"] = (
      tenantId,
      key,
      value,
      updatedAtMs,
      updatedBy
    ) =>
      withSql((sql) =>
        sql`
          INSERT INTO tenant_settings (tenant_id, key, value, updated_at_ms, updated_by)
          VALUES (${tenantId}, ${key}, ${toJsonText(value)}::jsonb, ${updatedAtMs}, ${updatedBy})
          ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at_ms = EXCLUDED.updated_at_ms, updated_by = EXCLUDED.updated_by
        `.pipe(Effect.asVoid)
      )
    const deleteTenant: SettingsRepo["Service"]["deleteTenant"] = (tenantId, key) =>
      withSql((sql) =>
        sql`DELETE FROM tenant_settings WHERE tenant_id = ${tenantId} AND key = ${key}`.pipe(Effect.asVoid)
      )
    return SettingsRepo.of({ listPlatform, upsertPlatform, listTenant, upsertTenant, deleteTenant })
  })
)

export const AuditRepoLive = Layer.effect(
  AuditRepo,
  Effect.gen(function*() {
    const insert: AuditRepo["Service"]["insert"] = (entry) =>
      withSql((sql) =>
        sql`
          INSERT INTO audit_logs (
            id, tenant_id, actor_id, actor_tenant_id, action, object_type, object_id,
            result, request_id, details, created_at_ms
          ) VALUES (
            ${entry.id}, ${entry.tenantId}, ${entry.actorId}, ${entry.actorTenantId}, ${entry.action},
            ${entry.objectType}, ${entry.objectId}, ${entry.result}, ${entry.requestId},
            ${toJsonText(entry.details)}::jsonb, ${entry.createdAtMs}
          )
        `.pipe(Effect.asVoid)
      )
    const list: AuditRepo["Service"]["list"] = (filter) =>
      withSql((sql) => {
        const limit = Math.min(Math.max(filter.limit, 1), 500)
        if (filter.tenantId !== undefined && filter.action !== undefined) {
          return sql<{
            readonly id: string
            readonly tenant_id: string
            readonly actor_id: string
            readonly actor_tenant_id: string
            readonly action: string
            readonly object_type: string
            readonly object_id: string
            readonly result: string
            readonly request_id: string
            readonly details: string
            readonly created_at_ms: number
          }>`
            SELECT id, tenant_id, actor_id, actor_tenant_id, action, object_type, object_id,
              result, request_id, details::text AS details, created_at_ms::double precision AS created_at_ms
            FROM audit_logs WHERE tenant_id = ${filter.tenantId} AND action = ${filter.action}
            ORDER BY created_at_ms DESC, id DESC LIMIT ${limit}
          `.pipe(Effect.map((rows) => rows.map(decodeAuditRow)))
        }
        if (filter.tenantId !== undefined) {
          return sql<{
            readonly id: string
            readonly tenant_id: string
            readonly actor_id: string
            readonly actor_tenant_id: string
            readonly action: string
            readonly object_type: string
            readonly object_id: string
            readonly result: string
            readonly request_id: string
            readonly details: string
            readonly created_at_ms: number
          }>`
            SELECT id, tenant_id, actor_id, actor_tenant_id, action, object_type, object_id,
              result, request_id, details::text AS details, created_at_ms::double precision AS created_at_ms
            FROM audit_logs WHERE tenant_id = ${filter.tenantId}
            ORDER BY created_at_ms DESC, id DESC LIMIT ${limit}
          `.pipe(Effect.map((rows) => rows.map(decodeAuditRow)))
        }
        if (filter.action !== undefined) {
          return sql<{
            readonly id: string
            readonly tenant_id: string
            readonly actor_id: string
            readonly actor_tenant_id: string
            readonly action: string
            readonly object_type: string
            readonly object_id: string
            readonly result: string
            readonly request_id: string
            readonly details: string
            readonly created_at_ms: number
          }>`
            SELECT id, tenant_id, actor_id, actor_tenant_id, action, object_type, object_id,
              result, request_id, details::text AS details, created_at_ms::double precision AS created_at_ms
            FROM audit_logs WHERE action = ${filter.action}
            ORDER BY created_at_ms DESC, id DESC LIMIT ${limit}
          `.pipe(Effect.map((rows) => rows.map(decodeAuditRow)))
        }
        return sql<{
          readonly id: string
          readonly tenant_id: string
          readonly actor_id: string
          readonly actor_tenant_id: string
          readonly action: string
          readonly object_type: string
          readonly object_id: string
          readonly result: string
          readonly request_id: string
          readonly details: string
          readonly created_at_ms: number
        }>`
          SELECT id, tenant_id, actor_id, actor_tenant_id, action, object_type, object_id,
            result, request_id, details::text AS details, created_at_ms::double precision AS created_at_ms
          FROM audit_logs ORDER BY created_at_ms DESC, id DESC LIMIT ${limit}
        `.pipe(Effect.map((rows) => rows.map(decodeAuditRow)))
      })
    return AuditRepo.of({ insert, list })
  })
)

const auditSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  actor_id: Schema.String,
  actor_tenant_id: Schema.String,
  action: Schema.String,
  object_type: Schema.String,
  object_id: Schema.String,
  result: Schema.Literals(["success", "failure"]),
  request_id: Schema.String,
  details: Schema.String,
  created_at_ms: Schema.Number
})

const decodeAuditRow = (row: unknown): AuditEntry => {
  const decoded = Schema.decodeUnknownSync(auditSchema)(row)
  const details = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown))(
    parseJson(decoded.details)
  )
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    actorId: decoded.actor_id,
    actorTenantId: decoded.actor_tenant_id,
    action: decoded.action,
    objectType: decoded.object_type,
    objectId: decoded.object_id,
    result: decoded.result,
    requestId: decoded.request_id,
    details,
    createdAtMs: decoded.created_at_ms
  }
}

interface OutboxRow {
  readonly id: string
  readonly tenant_id: string
  readonly event_id: string
  readonly event_type: string
  readonly aggregate_type: string
  readonly aggregate_id: string
  readonly payload: string
  readonly status: string
  readonly attempts: number
  readonly max_attempts: number
  readonly next_attempt_at_ms: number
  readonly locked_at_ms: number | null
  readonly last_error: string | null
  readonly created_at_ms: number
  readonly delivered_at_ms: number | null
}

const outboxRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  event_id: Schema.String,
  event_type: Schema.String,
  aggregate_type: Schema.String,
  aggregate_id: Schema.String,
  payload: Schema.String,
  status: OutboxStatus,
  attempts: Schema.Number,
  max_attempts: Schema.Number,
  next_attempt_at_ms: Schema.Number,
  locked_at_ms: Schema.NullOr(Schema.Number),
  last_error: Schema.NullOr(Schema.String),
  created_at_ms: Schema.Number,
  delivered_at_ms: Schema.NullOr(Schema.Number)
})

const outboxColumns = `
  id, tenant_id, event_id, event_type, aggregate_type, aggregate_id, payload::text AS payload,
  status, attempts, max_attempts, next_attempt_at_ms::double precision AS next_attempt_at_ms,
  locked_at_ms::double precision AS locked_at_ms, last_error,
  created_at_ms::double precision AS created_at_ms,
  delivered_at_ms::double precision AS delivered_at_ms
`

const decodeOutboxRow = (row: unknown): OutboxEvent => {
  const decoded = Schema.decodeUnknownSync(outboxRowSchema)(row)
  const payload = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown))(
    parseJson(decoded.payload)
  )
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    eventId: decoded.event_id,
    eventType: decoded.event_type,
    aggregateType: decoded.aggregate_type,
    aggregateId: decoded.aggregate_id,
    payload,
    status: decoded.status,
    attempts: decoded.attempts,
    maxAttempts: decoded.max_attempts,
    nextAttemptAtMs: decoded.next_attempt_at_ms,
    lockedAtMs: decoded.locked_at_ms,
    lastError: decoded.last_error,
    createdAtMs: decoded.created_at_ms,
    deliveredAtMs: decoded.delivered_at_ms
  }
}

export const OutboxRepoLive = Layer.effect(
  OutboxRepo,
  Effect.gen(function*() {
    const append: OutboxRepo["Service"]["append"] = (event) =>
      withSql((sql) =>
        sql<{ readonly id: string }>`
          INSERT INTO outbox_events (
            id, tenant_id, event_id, event_type, aggregate_type, aggregate_id, payload, status,
            attempts, max_attempts, next_attempt_at_ms, locked_at_ms, last_error, created_at_ms, delivered_at_ms
          ) VALUES (
            ${event.id}, ${event.tenantId}, ${event.eventId}, ${event.eventType}, ${event.aggregateType},
            ${event.aggregateId}, ${toJsonText(event.payload)}::jsonb, ${event.status},
            ${event.attempts}, ${event.maxAttempts}, ${event.nextAttemptAtMs}, ${event.lockedAtMs},
            ${event.lastError}, ${event.createdAtMs}, ${event.deliveredAtMs}
          )
          ON CONFLICT (tenant_id, event_id) DO NOTHING
          RETURNING id
        `.pipe(Effect.map((rows) => rows.length > 0))
      )

    const findByEventId: OutboxRepo["Service"]["findByEventId"] = (tenantId, eventId) =>
      withSql((sql) =>
        sql.unsafe<OutboxRow>(
          `SELECT ${outboxColumns} FROM outbox_events WHERE tenant_id = $1 AND event_id = $2`,
          [tenantId, eventId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeOutboxRow(rows[0]))))
      )

    const findById: OutboxRepo["Service"]["findById"] = (id) =>
      withSql((sql) =>
        sql.unsafe<OutboxRow>(`SELECT ${outboxColumns} FROM outbox_events WHERE id = $1`, [id]).pipe(
          Effect.map((rows) => (rows[0] === undefined ? undefined : decodeOutboxRow(rows[0])))
        )
      )

    const list: OutboxRepo["Service"]["list"] = (tenantId, filter) =>
      withSql((sql) => {
        const limit = Math.min(Math.max(filter.limit, 1), 500)
        const status = filter.status ?? null
        return sql.unsafe<OutboxRow>(
          `SELECT ${outboxColumns} FROM outbox_events
           WHERE ($1::text IS NULL OR tenant_id = $1)
             AND ($2::text IS NULL OR status = $2)
           ORDER BY created_at_ms DESC, id DESC LIMIT $3`,
          [tenantId ?? null, status, limit]
        ).pipe(Effect.map((rows) => rows.map(decodeOutboxRow)))
      })

    const claimDue: OutboxRepo["Service"]["claimDue"] = (tenantId, nowMs, limit, leaseMs) =>
      withSql((sql) =>
        Effect.gen(function*() {
          yield* sql`
            UPDATE outbox_events
            SET status = 'pending', locked_at_ms = NULL
            WHERE tenant_id = ${tenantId} AND status = 'processing' AND locked_at_ms IS NOT NULL AND locked_at_ms < ${nowMs - leaseMs}
          `
          const rows = yield* sql<OutboxRow>`
            WITH candidates AS (
              SELECT id FROM outbox_events
              WHERE tenant_id = ${tenantId} AND status = 'pending' AND next_attempt_at_ms <= ${nowMs}
              ORDER BY next_attempt_at_ms ASC, created_at_ms ASC, id ASC
              FOR UPDATE SKIP LOCKED
              LIMIT ${limit}
            )
            UPDATE outbox_events o
            SET status = 'processing', attempts = o.attempts + 1, locked_at_ms = ${nowMs}
            FROM candidates c
            WHERE o.id = c.id
            RETURNING o.id, o.tenant_id, o.event_id, o.event_type, o.aggregate_type, o.aggregate_id,
              o.payload::text AS payload, o.status, o.attempts, o.max_attempts,
              o.next_attempt_at_ms::double precision AS next_attempt_at_ms,
              o.locked_at_ms::double precision AS locked_at_ms, o.last_error,
              o.created_at_ms::double precision AS created_at_ms,
              o.delivered_at_ms::double precision AS delivered_at_ms
          `
          return rows.map(decodeOutboxRow)
        })
      )

    const markDelivered: OutboxRepo["Service"]["markDelivered"] = (tenantId, id, deliveredAtMs) =>
      withSql((sql) =>
        sql`
          UPDATE outbox_events
          SET status = 'delivered', delivered_at_ms = ${deliveredAtMs}, locked_at_ms = NULL, last_error = NULL
          WHERE tenant_id = ${tenantId} AND id = ${id}
        `.pipe(Effect.asVoid)
      )

    const markRetry: OutboxRepo["Service"]["markRetry"] = (tenantId, id, nextAttemptAtMs, lastError) =>
      withSql((sql) =>
        sql`
          UPDATE outbox_events
          SET status = 'pending', next_attempt_at_ms = ${nextAttemptAtMs}, locked_at_ms = NULL, last_error = ${lastError}
          WHERE tenant_id = ${tenantId} AND id = ${id}
        `.pipe(Effect.asVoid)
      )

    const markDeadLetter: OutboxRepo["Service"]["markDeadLetter"] = (tenantId, id, lastError) =>
      withSql((sql) =>
        sql`
          UPDATE outbox_events
          SET status = 'dead_letter', locked_at_ms = NULL, last_error = ${lastError}
          WHERE tenant_id = ${tenantId} AND id = ${id}
        `.pipe(Effect.asVoid)
      )

    const redrive: OutboxRepo["Service"]["redrive"] = (id, nowMs) =>
      withSql((sql) =>
        sql<OutboxRow>`
          UPDATE outbox_events
          SET status = 'pending', attempts = 0, next_attempt_at_ms = ${nowMs}, locked_at_ms = NULL, last_error = NULL
          WHERE id = ${id} AND status = 'dead_letter'
          RETURNING id, tenant_id, event_id, event_type, aggregate_type, aggregate_id, payload::text AS payload,
            status, attempts, max_attempts, next_attempt_at_ms::double precision AS next_attempt_at_ms,
            locked_at_ms::double precision AS locked_at_ms, last_error,
            created_at_ms::double precision AS created_at_ms,
            delivered_at_ms::double precision AS delivered_at_ms
        `.pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeOutboxRow(rows[0]))))
      )

    const markProcessed: OutboxRepo["Service"]["markProcessed"] = (tenantId, consumer, eventId, processedAtMs) =>
      withSql((sql) =>
        sql<{ readonly event_id: string }>`
          INSERT INTO processed_events (tenant_id, consumer, event_id, processed_at_ms)
          VALUES (${tenantId}, ${consumer}, ${eventId}, ${processedAtMs})
          ON CONFLICT (tenant_id, consumer, event_id) DO NOTHING
          RETURNING event_id
        `.pipe(Effect.map((rows) => rows.length > 0))
      )

    return OutboxRepo.of({
      append,
      findByEventId,
      findById,
      list,
      claimDue,
      markDelivered,
      markRetry,
      markDeadLetter,
      redrive,
      markProcessed
    })
  })
)

const decodeLedgerTransaction = (row: {
  readonly id: string
  readonly tenant_id: string
  readonly kind: string
  readonly order_id: string
  readonly payment_id: string
  readonly refund_id: string | null
  readonly amount_cents: number
  readonly idempotency_key: string
  readonly created_at_ms: number
}): LedgerTransaction =>
  Schema.decodeUnknownSync(Schema.Struct({
    id: Schema.String,
    tenantId: Schema.String,
    kind: Schema.Literals(["payment", "refund"]),
    orderId: Schema.String,
    paymentId: Schema.String,
    refundId: Schema.NullOr(Schema.String),
    amountCents: Schema.Number,
    idempotencyKey: Schema.String,
    createdAtMs: Schema.Number
  }))({
    id: row.id,
    tenantId: row.tenant_id,
    kind: row.kind,
    orderId: row.order_id,
    paymentId: row.payment_id,
    refundId: row.refund_id,
    amountCents: row.amount_cents,
    idempotencyKey: row.idempotency_key,
    createdAtMs: row.created_at_ms
  })

const ledgerTxColumns = `
  id, tenant_id, kind, order_id, payment_id, refund_id, amount_cents, idempotency_key,
  created_at_ms::double precision AS created_at_ms
`

export const LedgerRepoLive = Layer.effect(
  LedgerRepo,
  Effect.gen(function*() {
    const insertTransaction: LedgerRepo["Service"]["insertTransaction"] = (transaction) =>
      withSql((sql) =>
        sql`
          INSERT INTO ledger_transactions (
            id, tenant_id, kind, order_id, payment_id, refund_id, amount_cents, idempotency_key, created_at_ms
          ) VALUES (
            ${transaction.id}, ${transaction.tenantId}, ${transaction.kind}, ${transaction.orderId},
            ${transaction.paymentId}, ${transaction.refundId}, ${transaction.amountCents},
            ${transaction.idempotencyKey}, ${transaction.createdAtMs}
          )
        `.pipe(Effect.asVoid)
      )
    const findTransactionByIdempotency: LedgerRepo["Service"]["findTransactionByIdempotency"] = (tenantId, key) =>
      withSql((sql) =>
        sql.unsafe<Parameters<typeof decodeLedgerTransaction>[0]>(
          `SELECT ${ledgerTxColumns} FROM ledger_transactions WHERE tenant_id = $1 AND idempotency_key = $2`,
          [tenantId, key]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeLedgerTransaction(rows[0]))))
      )
    const insertEntries: LedgerRepo["Service"]["insertEntries"] = (entries) =>
      withSql((sql) =>
        Effect.forEach(entries, (entry) =>
          sql`
            INSERT INTO ledger_entries (
              id, tenant_id, transaction_id, account, direction, amount_cents, created_at_ms
            ) VALUES (
              ${entry.id}, ${entry.tenantId}, ${entry.transactionId}, ${entry.account},
              ${entry.direction}, ${entry.amountCents}, ${entry.createdAtMs}
            )
          `
        ).pipe(Effect.asVoid)
      )
    const listTransactions: LedgerRepo["Service"]["listTransactions"] = (tenantId, filter) =>
      withSql((sql) =>
        sql.unsafe<Parameters<typeof decodeLedgerTransaction>[0]>(
          `SELECT ${ledgerTxColumns} FROM ledger_transactions
           WHERE tenant_id = $1
             AND ($2::text IS NULL OR order_id = $2)
             AND ($3::double precision IS NULL OR created_at_ms >= $3)
             AND ($4::double precision IS NULL OR created_at_ms < $4)
           ORDER BY created_at_ms ASC, id ASC`,
          [tenantId, filter.orderId ?? null, filter.fromMs ?? null, filter.toMs ?? null]
        ).pipe(Effect.map((rows) => rows.map(decodeLedgerTransaction)))
      )
    const entrySchema = Schema.Struct({
      id: Schema.String,
      tenant_id: Schema.String,
      transaction_id: Schema.String,
      account: Schema.Literals([
        "user_payment",
        "platform_commission",
        "merchant_receivable",
        "merchant_balance",
        "merchant_payout",
        "refund"
      ]),
      direction: Schema.Literals(["debit", "credit"]),
      amount_cents: Schema.Number,
      created_at_ms: Schema.Number
    })
    const listEntries: LedgerRepo["Service"]["listEntries"] = (tenantId, transactionId) =>
      withSql((sql) =>
        sql<{
          readonly id: string
          readonly tenant_id: string
          readonly transaction_id: string
          readonly account: string
          readonly direction: string
          readonly amount_cents: number
          readonly created_at_ms: number
        }>`
          SELECT id, tenant_id, transaction_id, account, direction, amount_cents,
            created_at_ms::double precision AS created_at_ms
          FROM ledger_entries
          WHERE tenant_id = ${tenantId} AND (${transactionId}::text IS NULL OR transaction_id = ${transactionId})
          ORDER BY created_at_ms ASC, id ASC
        `.pipe(
          Effect.map((rows): ReadonlyArray<LedgerEntry> =>
            rows.map((row) => {
              const decoded = Schema.decodeUnknownSync(entrySchema)(row)
              return {
                id: decoded.id,
                tenantId: decoded.tenant_id,
                transactionId: decoded.transaction_id,
                account: decoded.account,
                direction: decoded.direction,
                amountCents: decoded.amount_cents,
                createdAtMs: decoded.created_at_ms
              }
            })
          )
        )
      )
    return LedgerRepo.of({ insertTransaction, findTransactionByIdempotency, insertEntries, listTransactions, listEntries })
  })
)

const channelRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  provider: Schema.String,
  provider_txn_id: Schema.String,
  kind: Schema.Literals(["payment", "refund"]),
  order_id: Schema.String,
  payment_id: Schema.String,
  refund_id: Schema.NullOr(Schema.String),
  amount_cents: Schema.Number,
  created_at_ms: Schema.Number
})

export const ChannelRepoLive = Layer.effect(
  ChannelRepo,
  Effect.gen(function*() {
    const insertIfAbsent: ChannelRepo["Service"]["insertIfAbsent"] = (txn) =>
      withSql((sql) =>
        sql<{ readonly id: string }>`
          INSERT INTO channel_transactions (
            id, tenant_id, provider, provider_txn_id, kind, order_id, payment_id, refund_id, amount_cents, created_at_ms
          ) VALUES (
            ${txn.id}, ${txn.tenantId}, ${txn.provider}, ${txn.providerTxnId}, ${txn.kind},
            ${txn.orderId}, ${txn.paymentId}, ${txn.refundId}, ${txn.amountCents}, ${txn.createdAtMs}
          )
          ON CONFLICT (tenant_id, provider, provider_txn_id) DO NOTHING
          RETURNING id
        `.pipe(Effect.map((rows) => rows.length > 0))
      )
    const list: ChannelRepo["Service"]["list"] = (tenantId, filter) =>
      withSql((sql) =>
        sql<{
          readonly id: string
          readonly tenant_id: string
          readonly provider: string
          readonly provider_txn_id: string
          readonly kind: string
          readonly order_id: string
          readonly payment_id: string
          readonly refund_id: string | null
          readonly amount_cents: number
          readonly created_at_ms: number
        }>`
          SELECT id, tenant_id, provider, provider_txn_id, kind, order_id, payment_id, refund_id, amount_cents,
            created_at_ms::double precision AS created_at_ms
          FROM channel_transactions
          WHERE tenant_id = ${tenantId}
            AND (${filter.orderId ?? null}::text IS NULL OR order_id = ${filter.orderId ?? null})
            AND (${filter.fromMs ?? null}::double precision IS NULL OR created_at_ms >= ${filter.fromMs ?? null})
            AND (${filter.toMs ?? null}::double precision IS NULL OR created_at_ms < ${filter.toMs ?? null})
          ORDER BY created_at_ms ASC, id ASC
        `.pipe(
          Effect.map((rows): ReadonlyArray<ChannelTransaction> =>
            rows.map((row) => {
              const decoded = Schema.decodeUnknownSync(channelRowSchema)(row)
              return {
                id: decoded.id,
                tenantId: decoded.tenant_id,
                provider: decoded.provider,
                providerTxnId: decoded.provider_txn_id,
                kind: decoded.kind,
                orderId: decoded.order_id,
                paymentId: decoded.payment_id,
                refundId: decoded.refund_id,
                amountCents: decoded.amount_cents,
                createdAtMs: decoded.created_at_ms
              }
            })
          )
        )
      )
    return ChannelRepo.of({ insertIfAbsent, list })
  })
)
