import { Effect, Schema } from "effect"
import type { SqlClient, SqlError } from "effect/sql"
import { RefundRequestStatus, type RefundRequest } from "../domain/commerce.ts"
import {
  SettlementStatus,
  WithdrawalStatus,
  type MerchantBalance,
  type SettlementStatement,
  type Withdrawal
} from "../domain/finance.ts"
import { PersistenceError } from "../domain/errors.ts"

export const refundRequestColumns = `
  id, tenant_id, order_id, customer_id, amount_cents, reason, status,
  decision_note, decided_by,
  decided_at_ms::double precision AS decided_at_ms,
  refund_id, idempotency_key,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

const refundRequestRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  customer_id: Schema.String,
  amount_cents: Schema.Int,
  reason: Schema.String,
  status: RefundRequestStatus,
  decision_note: Schema.NullOr(Schema.String),
  decided_by: Schema.NullOr(Schema.String),
  decided_at_ms: Schema.NullOr(Schema.Number),
  refund_id: Schema.NullOr(Schema.String),
  idempotency_key: Schema.String,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

export const decodeRefundRequestRow = (row: unknown): RefundRequest => {
  const decoded = Schema.decodeUnknownSync(refundRequestRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    customerId: decoded.customer_id,
    amountCents: decoded.amount_cents,
    reason: decoded.reason,
    status: decoded.status,
    decisionNote: decoded.decision_note,
    decidedBy: decoded.decided_by,
    decidedAtMs: decoded.decided_at_ms,
    refundId: decoded.refund_id,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

export const settlementStatementColumns = `
  id, tenant_id, reconciliation_run_id, business_date, amount_cents, status,
  confirmed_by,
  confirmed_at_ms::double precision AS confirmed_at_ms,
  ledger_transaction_id,
  created_at_ms::double precision AS created_at_ms
`

const settlementStatementRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  reconciliation_run_id: Schema.String,
  business_date: Schema.String,
  amount_cents: Schema.Int,
  status: SettlementStatus,
  confirmed_by: Schema.NullOr(Schema.String),
  confirmed_at_ms: Schema.NullOr(Schema.Number),
  ledger_transaction_id: Schema.NullOr(Schema.String),
  created_at_ms: Schema.Number
})

export const decodeSettlementStatementRow = (row: unknown): SettlementStatement => {
  const decoded = Schema.decodeUnknownSync(settlementStatementRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    reconciliationRunId: decoded.reconciliation_run_id,
    businessDate: decoded.business_date,
    amountCents: decoded.amount_cents,
    status: decoded.status,
    confirmedBy: decoded.confirmed_by,
    confirmedAtMs: decoded.confirmed_at_ms,
    ledgerTransactionId: decoded.ledger_transaction_id,
    createdAtMs: decoded.created_at_ms
  }
}

export const withdrawalColumns = `
  id, tenant_id, amount_cents, status, payout_ref, decision_note, decided_by,
  decided_at_ms::double precision AS decided_at_ms,
  ledger_transaction_id, idempotency_key, requested_by,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

const withdrawalRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  amount_cents: Schema.Int,
  status: WithdrawalStatus,
  payout_ref: Schema.NullOr(Schema.String),
  decision_note: Schema.NullOr(Schema.String),
  decided_by: Schema.NullOr(Schema.String),
  decided_at_ms: Schema.NullOr(Schema.Number),
  ledger_transaction_id: Schema.NullOr(Schema.String),
  idempotency_key: Schema.String,
  requested_by: Schema.String,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

export const decodeWithdrawalRow = (row: unknown): Withdrawal => {
  const decoded = Schema.decodeUnknownSync(withdrawalRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    amountCents: decoded.amount_cents,
    status: decoded.status,
    payoutRef: decoded.payout_ref,
    decisionNote: decoded.decision_note,
    decidedBy: decoded.decided_by,
    decidedAtMs: decoded.decided_at_ms,
    ledgerTransactionId: decoded.ledger_transaction_id,
    idempotencyKey: decoded.idempotency_key,
    requestedBy: decoded.requested_by,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const intFromSql = (field: string, value: number): Effect.Effect<number, PersistenceError> =>
  Number.isSafeInteger(value)
    ? Effect.succeed(value)
    : Effect.fail(new PersistenceError({ message: `${field} must be an integer` }))

const sumQuery = (
  sql: SqlClient.SqlClient,
  query: string,
  tenantId: string
): Effect.Effect<number, SqlError.SqlError | PersistenceError> =>
  sql.unsafe<{ readonly total: number }>(query, [tenantId]).pipe(
    Effect.flatMap((rows) => intFromSql("amount", rows[0]?.total ?? 0))
  )

export const sumMerchantReceivableCents = (
  sql: SqlClient.SqlClient,
  tenantId: string
): Effect.Effect<number, SqlError.SqlError | PersistenceError> =>
  sumQuery(
    sql,
    `SELECT COALESCE(SUM(CASE WHEN account = 'merchant_receivable'
       THEN (CASE direction WHEN 'credit' THEN amount_cents ELSE -amount_cents END)
       ELSE 0 END), 0)::double precision AS total
     FROM ledger_entries WHERE tenant_id = $1`,
    tenantId
  )

export const sumMerchantBalanceCents = (
  sql: SqlClient.SqlClient,
  tenantId: string
): Effect.Effect<number, SqlError.SqlError | PersistenceError> =>
  sumQuery(
    sql,
    `SELECT COALESCE(SUM(CASE WHEN account = 'merchant_balance'
       THEN (CASE direction WHEN 'credit' THEN amount_cents ELSE -amount_cents END)
       ELSE 0 END), 0)::double precision AS total
     FROM ledger_entries WHERE tenant_id = $1`,
    tenantId
  )

export const sumPendingSettlementCents = (
  sql: SqlClient.SqlClient,
  tenantId: string
): Effect.Effect<number, SqlError.SqlError | PersistenceError> =>
  sumQuery(
    sql,
    `SELECT COALESCE(SUM(amount_cents), 0)::double precision AS total
     FROM settlement_statements WHERE tenant_id = $1 AND status = 'pending'`,
    tenantId
  )

export const sumPendingWithdrawalCents = (
  sql: SqlClient.SqlClient,
  tenantId: string
): Effect.Effect<number, SqlError.SqlError | PersistenceError> =>
  sumQuery(
    sql,
    `SELECT COALESCE(SUM(amount_cents), 0)::double precision AS total
     FROM withdrawals WHERE tenant_id = $1 AND status = 'requested'`,
    tenantId
  )

export const computeMerchantBalance = (
  sql: SqlClient.SqlClient,
  tenantId: string
): Effect.Effect<MerchantBalance, SqlError.SqlError | PersistenceError> =>
  Effect.gen(function*() {
    const receivableCents = yield* sumMerchantReceivableCents(sql, tenantId)
    const balanceCents = yield* sumMerchantBalanceCents(sql, tenantId)
    const pendingSettlementCents = yield* sumPendingSettlementCents(sql, tenantId)
    const pendingWithdrawalCents = yield* sumPendingWithdrawalCents(sql, tenantId)
    return {
      tenantId,
      receivableCents,
      balanceCents,
      pendingSettlementCents,
      pendingWithdrawalCents,
      availableCents: balanceCents - pendingWithdrawalCents
    }
  })
