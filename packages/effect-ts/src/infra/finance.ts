import { randomUUID } from "node:crypto"
import { Clock, Effect, Layer } from "effect"
import { SqlError } from "effect/sql"
import type { SqlClient } from "effect/sql"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import { FinanceService, RefundRequestService } from "../application/finance.ts"
import { LedgerService } from "../application/ledgerService.ts"
import { RefundService } from "../application/orders.ts"
import { OrdersRepo, OutboxRepo, PlatformTx, TenantTx } from "../application/ports.ts"
import {
  ConflictError,
  ForbiddenError,
  IdempotencyConflictError,
  NotFoundError,
  PersistenceError,
  PolicyRejectedError,
  ValidationError,
  type AppError
} from "../domain/errors.ts"
import { isPlatformActor, type RequestContext } from "../domain/identity.ts"
import { settlementPosting, withdrawalPosting } from "../domain/ledger.ts"
import { OUTBOX_MAX_ATTEMPTS, type OutboxEvent } from "../domain/outbox.ts"
import { requireSql } from "./db/Database.ts"
import {
  computeMerchantBalance,
  decodeRefundRequestRow,
  decodeSettlementStatementRow,
  decodeWithdrawalRow,
  refundRequestColumns,
  settlementStatementColumns,
  sumMerchantBalanceCents,
  sumMerchantReceivableCents,
  sumPendingSettlementCents,
  withdrawalColumns
} from "./financeSql.ts"

const withSql = <A>(
  fn: (sql: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError | AppError>
): Effect.Effect<A, AppError> =>
  Effect.gen(function*() {
    const sql = yield* requireSql
    return yield* fn(sql)
  }).pipe(
    Effect.mapError((error) =>
      error instanceof SqlError.SqlError ? new PersistenceError({ message: error.message }) : error
    )
  )

const assertMerchantEndpoint = (ctx: RequestContext): Effect.Effect<void, ForbiddenError> =>
  ctx.actor.tenantId === ctx.tenant.id && !isPlatformActor(ctx.actor.roles)
    ? Effect.void
    : Effect.fail(new ForbiddenError({ message: "cross_tenant_forbidden" }))

interface OutboxEventInput {
  readonly tenantId: string
  readonly eventId: string
  readonly eventType: string
  readonly aggregateType: string
  readonly aggregateId: string
  readonly payload: Record<string, unknown>
  readonly nowMs: number
}

const makeOutboxEvent = (input: OutboxEventInput): OutboxEvent => ({
  id: randomUUID(),
  tenantId: input.tenantId,
  eventId: input.eventId,
  eventType: input.eventType,
  aggregateType: input.aggregateType,
  aggregateId: input.aggregateId,
  payload: input.payload,
  status: "pending",
  attempts: 0,
  maxAttempts: OUTBOX_MAX_ATTEMPTS,
  nextAttemptAtMs: input.nowMs,
  lockedAtMs: null,
  lastError: null,
  createdAtMs: input.nowMs,
  deliveredAtMs: null
})

const findRefundRequest = (sql: SqlClient.SqlClient, tenantId: string, id: string) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${refundRequestColumns} FROM refund_requests WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id]
  ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeRefundRequestRow(rows[0]))))

const lockRefundRequest = (sql: SqlClient.SqlClient, tenantId: string, id: string) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${refundRequestColumns} FROM refund_requests WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
    [tenantId, id]
  ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeRefundRequestRow(rows[0]))))

const findSettlementStatementById = (sql: SqlClient.SqlClient, id: string) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${settlementStatementColumns} FROM settlement_statements WHERE id = $1`,
    [id]
  ).pipe(
    Effect.map((rows) => (rows[0] === undefined ? undefined : decodeSettlementStatementRow(rows[0])))
  )

const findSettlementStatement = (sql: SqlClient.SqlClient, tenantId: string, id: string) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${settlementStatementColumns} FROM settlement_statements WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id]
  ).pipe(
    Effect.map((rows) => (rows[0] === undefined ? undefined : decodeSettlementStatementRow(rows[0])))
  )

const lockSettlementStatement = (sql: SqlClient.SqlClient, tenantId: string, id: string) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${settlementStatementColumns} FROM settlement_statements
     WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
    [tenantId, id]
  ).pipe(
    Effect.map((rows) => (rows[0] === undefined ? undefined : decodeSettlementStatementRow(rows[0])))
  )

const findSettlementByRun = (sql: SqlClient.SqlClient, tenantId: string, runId: string) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${settlementStatementColumns} FROM settlement_statements
     WHERE tenant_id = $1 AND reconciliation_run_id = $2`,
    [tenantId, runId]
  ).pipe(
    Effect.map((rows) => (rows[0] === undefined ? undefined : decodeSettlementStatementRow(rows[0])))
  )

const findSettlementByDate = (sql: SqlClient.SqlClient, tenantId: string, businessDate: string) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${settlementStatementColumns} FROM settlement_statements
     WHERE tenant_id = $1 AND business_date = $2`,
    [tenantId, businessDate]
  ).pipe(
    Effect.map((rows) => (rows[0] === undefined ? undefined : decodeSettlementStatementRow(rows[0])))
  )

const findWithdrawalById = (sql: SqlClient.SqlClient, id: string) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${withdrawalColumns} FROM withdrawals WHERE id = $1`,
    [id]
  ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeWithdrawalRow(rows[0]))))

const findWithdrawal = (sql: SqlClient.SqlClient, tenantId: string, id: string) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${withdrawalColumns} FROM withdrawals WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id]
  ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeWithdrawalRow(rows[0]))))

const lockWithdrawal = (sql: SqlClient.SqlClient, tenantId: string, id: string) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${withdrawalColumns} FROM withdrawals WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
    [tenantId, id]
  ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeWithdrawalRow(rows[0]))))

const findWithdrawalByIdempotencyKey = (
  sql: SqlClient.SqlClient,
  tenantId: string,
  idempotencyKey: string
) =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${withdrawalColumns} FROM withdrawals WHERE tenant_id = $1 AND idempotency_key = $2`,
    [tenantId, idempotencyKey]
  ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeWithdrawalRow(rows[0]))))

export const RefundRequestLive = Layer.effect(
  RefundRequestService,
  Effect.gen(function*() {
    const tenantTx = yield* TenantTx
    yield* PlatformTx
    const audit = yield* AuditService
    const refundService = yield* RefundService
    const ordersRepo = yield* OrdersRepo
    const outboxRepo = yield* OutboxRepo

    const listMerchant: RefundRequestService["Service"]["listMerchant"] = Effect.fn(
      "RefundRequest.listMerchant"
    )(function*(ctx, filter) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "order.read.tenant", {
        action: "refund_request.list",
        objectType: "refund_request",
        objectId: ctx.tenant.id
      })
      const limit = Math.min(Math.max(Math.trunc(filter.limit), 1), 100)
      return yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          sql.unsafe<Record<string, unknown>>(
            `SELECT ${refundRequestColumns} FROM refund_requests
             WHERE tenant_id = $1 AND ($2::text IS NULL OR status = $2)
             ORDER BY created_at_ms DESC, id DESC LIMIT $3`,
            [ctx.tenant.id, filter.status ?? null, limit]
          ).pipe(Effect.map((rows) => rows.map(decodeRefundRequestRow)))
        )
      )
    })

    const getMerchant: RefundRequestService["Service"]["getMerchant"] = Effect.fn("RefundRequest.getMerchant")(
      function*(ctx, id) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "order.read.tenant", {
          action: "refund_request.get",
          objectType: "refund_request",
          objectId: id
        })
        const tenantId = ctx.tenant.id
        return yield* tenantTx.run(
          tenantId,
          withSql((sql) =>
            Effect.gen(function*() {
              const request = yield* findRefundRequest(sql, tenantId, id)
              if (request === undefined) {
                return yield* new NotFoundError({ resource: "refund_request", id })
              }
              return request
            })
          )
        )
      }
    )

    const approve: RefundRequestService["Service"]["approve"] = Effect.fn("RefundRequest.approve")(function*(
      ctx,
      id,
      input
    ) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "refund.decide", {
        action: "refund_request.approve",
        objectType: "refund_request",
        objectId: id
      })
      const tenantId = ctx.tenant.id
      const prepared = yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const request = yield* lockRefundRequest(sql, tenantId, id)
            if (request === undefined) {
              return yield* new NotFoundError({ resource: "refund_request", id })
            }
            if (request.status === "approved") {
              return { kind: "approved" as const, request }
            }
            if (request.status === "rejected") {
              return yield* new PolicyRejectedError({
                code: "refund_request_rejected",
                message: "rejected request cannot be approved"
              })
            }
            const order = yield* ordersRepo.findOrder(tenantId, request.orderId)
            if (order === undefined) {
              return yield* new NotFoundError({ resource: "order", id: request.orderId })
            }
            const remaining = order.paidCents - order.refundedCents
            const reason: "full" | "partial" = request.amountCents === remaining ? "full" : "partial"
            return {
              kind: "pending" as const,
              request,
              orderId: request.orderId,
              amountCents: request.amountCents,
              reason
            }
          })
        )
      )
      if (prepared.kind === "approved") return prepared.request
      const result = yield* refundService.requestRefund(ctx, prepared.orderId, {
        reason: prepared.reason,
        amountCents: prepared.amountCents,
        idempotencyKey: `refund_request:${prepared.request.id}`
      })
      return yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const current = yield* lockRefundRequest(sql, tenantId, id)
            if (current === undefined) {
              return yield* new NotFoundError({ resource: "refund_request", id })
            }
            if (current.status === "approved") return current
            if (current.status === "rejected") {
              return yield* new PolicyRejectedError({
                code: "refund_request_rejected",
                message: "rejected request cannot be approved"
              })
            }
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE refund_requests
              SET status = 'approved',
                  decision_note = ${input.note},
                  decided_by = ${ctx.actor.userId},
                  decided_at_ms = ${nowMs},
                  refund_id = ${result.refund.id},
                  updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id} AND status = 'pending'
            `
            const updated = yield* findRefundRequest(sql, tenantId, id)
            if (updated === undefined) {
              return yield* new NotFoundError({ resource: "refund_request", id })
            }
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "refund_request.approve",
              objectType: "refund_request",
              objectId: id,
              result: "success",
              details: {
                orderId: prepared.orderId,
                amountCents: prepared.amountCents,
                refundId: result.refund.id,
                note: input.note
              }
            })
            yield* outboxRepo.append(
              makeOutboxEvent({
                tenantId,
                eventId: `refund_request.approved:${id}`,
                eventType: "refund_request.approved",
                aggregateType: "refund_request",
                aggregateId: id,
                payload: {
                  orderId: prepared.orderId,
                  requestId: id,
                  refundId: result.refund.id,
                  amountCents: prepared.amountCents
                },
                nowMs
              })
            )
            return updated
          })
        )
      )
    })

    const reject: RefundRequestService["Service"]["reject"] = Effect.fn("RefundRequest.reject")(function*(
      ctx,
      id,
      input
    ) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "refund.decide", {
        action: "refund_request.reject",
        objectType: "refund_request",
        objectId: id
      })
      const note = input.note.trim()
      if (note.length === 0) {
        return yield* new ValidationError({ message: "note is required" })
      }
      const tenantId = ctx.tenant.id
      return yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const request = yield* lockRefundRequest(sql, tenantId, id)
            if (request === undefined) {
              return yield* new NotFoundError({ resource: "refund_request", id })
            }
            if (request.status === "rejected") return request
            if (request.status === "approved") {
              return yield* new PolicyRejectedError({
                code: "refund_request_approved",
                message: "approved request cannot be rejected"
              })
            }
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE refund_requests
              SET status = 'rejected',
                  decision_note = ${note},
                  decided_by = ${ctx.actor.userId},
                  decided_at_ms = ${nowMs},
                  updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id} AND status = 'pending'
            `
            const updated = yield* findRefundRequest(sql, tenantId, id)
            if (updated === undefined) {
              return yield* new NotFoundError({ resource: "refund_request", id })
            }
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "refund_request.reject",
              objectType: "refund_request",
              objectId: id,
              result: "success",
              details: { orderId: request.orderId, note }
            })
            yield* outboxRepo.append(
              makeOutboxEvent({
                tenantId,
                eventId: `refund_request.rejected:${id}`,
                eventType: "refund_request.rejected",
                aggregateType: "refund_request",
                aggregateId: id,
                payload: { orderId: request.orderId, requestId: id, note },
                nowMs
              })
            )
            return updated
          })
        )
      )
    })

    return RefundRequestService.of({ listMerchant, getMerchant, approve, reject })
  })
)

export const FinanceLive = Layer.effect(
  FinanceService,
  Effect.gen(function*() {
    const tenantTx = yield* TenantTx
    const platformTx = yield* PlatformTx
    const audit = yield* AuditService
    const ledger = yield* LedgerService
    const outboxRepo = yield* OutboxRepo

    const merchantBalance: FinanceService["Service"]["merchantBalance"] = Effect.fn("Finance.merchantBalance")(
      function*(ctx) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "finance.read", {
          action: "finance.balance",
          objectType: "merchant_balance",
          objectId: ctx.tenant.id
        })
        return yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) => computeMerchantBalance(sql, ctx.tenant.id))
        )
      }
    )

    const listMerchantSettlements: FinanceService["Service"]["listMerchantSettlements"] = Effect.fn(
      "Finance.listMerchantSettlements"
    )(function*(ctx, filter) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "finance.read", {
        action: "finance.settlement_list",
        objectType: "settlement_statement",
        objectId: ctx.tenant.id
      })
      return yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          sql.unsafe<Record<string, unknown>>(
            `SELECT ${settlementStatementColumns} FROM settlement_statements
             WHERE tenant_id = $1 AND ($2::text IS NULL OR status = $2)
             ORDER BY created_at_ms DESC, id DESC LIMIT 200`,
            [ctx.tenant.id, filter.status ?? null]
          ).pipe(Effect.map((rows) => rows.map(decodeSettlementStatementRow)))
        )
      )
    })

    const listMerchantWithdrawals: FinanceService["Service"]["listMerchantWithdrawals"] = Effect.fn(
      "Finance.listMerchantWithdrawals"
    )(function*(ctx, filter) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "finance.read", {
        action: "finance.withdrawal_list",
        objectType: "withdrawal",
        objectId: ctx.tenant.id
      })
      return yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          sql.unsafe<Record<string, unknown>>(
            `SELECT ${withdrawalColumns} FROM withdrawals
             WHERE tenant_id = $1 AND ($2::text IS NULL OR status = $2)
             ORDER BY created_at_ms DESC, id DESC LIMIT 200`,
            [ctx.tenant.id, filter.status ?? null]
          ).pipe(Effect.map((rows) => rows.map(decodeWithdrawalRow)))
        )
      )
    })

    const requestWithdrawal: FinanceService["Service"]["requestWithdrawal"] = Effect.fn(
      "Finance.requestWithdrawal"
    )(function*(ctx, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "finance.manage", {
        action: "finance.withdrawal_request",
        objectType: "withdrawal",
        objectId: ctx.tenant.id
      })
      if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
        return yield* new ValidationError({ message: "amountCents must be a positive integer" })
      }
      if (input.idempotencyKey.trim().length === 0) {
        return yield* new ValidationError({ message: "idempotencyKey is required" })
      }
      const tenantId = ctx.tenant.id
      return yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              INSERT INTO shop_profiles (
                tenant_id, display_name, logo_url, announcement, updated_by, created_at_ms, updated_at_ms
              ) VALUES (
                ${tenantId}, ${ctx.tenant.name}, NULL, NULL, ${ctx.actor.userId}, ${nowMs}, ${nowMs}
              )
              ON CONFLICT (tenant_id) DO NOTHING
            `
            yield* sql`SELECT tenant_id FROM shop_profiles WHERE tenant_id = ${tenantId} FOR UPDATE`
            const existing = yield* findWithdrawalByIdempotencyKey(sql, tenantId, input.idempotencyKey)
            if (existing !== undefined) {
              if (existing.amountCents === input.amountCents) return existing
              return yield* new IdempotencyConflictError({ key: input.idempotencyKey })
            }
            const balance = yield* computeMerchantBalance(sql, tenantId)
            if (input.amountCents > balance.availableCents) {
              return yield* new PolicyRejectedError({
                code: "insufficient_balance",
                message: `available ${balance.availableCents}, requested ${input.amountCents}`
              })
            }
            const id = randomUUID()
            yield* sql`
              INSERT INTO withdrawals (
                id, tenant_id, amount_cents, status, payout_ref, decision_note, decided_by,
                decided_at_ms, ledger_transaction_id, idempotency_key, requested_by,
                created_at_ms, updated_at_ms
              ) VALUES (
                ${id}, ${tenantId}, ${input.amountCents}, 'requested', NULL, NULL, NULL,
                NULL, NULL, ${input.idempotencyKey}, ${ctx.actor.userId}, ${nowMs}, ${nowMs}
              )
            `
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "finance.withdrawal_request",
              objectType: "withdrawal",
              objectId: id,
              result: "success",
              details: { amountCents: input.amountCents }
            })
            yield* outboxRepo.append(
              makeOutboxEvent({
                tenantId,
                eventId: `withdrawal.requested:${id}`,
                eventType: "withdrawal.requested",
                aggregateType: "withdrawal",
                aggregateId: id,
                payload: { withdrawalId: id, amountCents: input.amountCents },
                nowMs
              })
            )
            const created = yield* findWithdrawal(sql, tenantId, id)
            if (created === undefined) {
              return yield* new PersistenceError({ message: "withdrawal insert did not persist" })
            }
            return created
          })
        )
      )
    })

    const listPlatformSettlements: FinanceService["Service"]["listPlatformSettlements"] = Effect.fn(
      "Finance.listPlatformSettlements"
    )(function*(ctx, filter) {
      yield* authorize(audit, ctx, "finance.read", {
        action: "finance.settlement_list",
        objectType: "settlement_statement",
        objectId: filter.tenantId ?? "platform",
        platformOnly: true
      })
      return yield* platformTx.run(
        withSql((sql) =>
          sql.unsafe<Record<string, unknown>>(
            `SELECT ${settlementStatementColumns} FROM settlement_statements
             WHERE ($1::text IS NULL OR tenant_id = $1) AND ($2::text IS NULL OR status = $2)
             ORDER BY created_at_ms DESC, id DESC LIMIT 500`,
            [filter.tenantId ?? null, filter.status ?? null]
          ).pipe(Effect.map((rows) => rows.map(decodeSettlementStatementRow)))
        )
      )
    })

    const confirmSettlement: FinanceService["Service"]["confirmSettlement"] = Effect.fn(
      "Finance.confirmSettlement"
    )(function*(ctx, id) {
      yield* authorize(audit, ctx, "finance.manage", {
        action: "finance.settlement_confirm",
        objectType: "settlement_statement",
        objectId: id,
        platformOnly: true
      })
      const found = yield* platformTx.run(
        withSql((sql) => findSettlementStatementById(sql, id))
      )
      if (found === undefined) {
        return yield* new NotFoundError({ resource: "settlement_statement", id })
      }
      const tenantId = found.tenantId
      return yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const statement = yield* lockSettlementStatement(sql, tenantId, id)
            if (statement === undefined) {
              return yield* new NotFoundError({ resource: "settlement_statement", id })
            }
            if (statement.status === "confirmed") return statement
            const entries = settlementPosting(statement.amountCents)
            if (entries === undefined) {
              return yield* new ValidationError({ message: "invalid settlement amount" })
            }
            const posted = yield* ledger.post({
              tenantId,
              kind: "settlement",
              orderId: "",
              paymentId: "",
              refundId: null,
              amountCents: statement.amountCents,
              idempotencyKey: `settlement:${statement.id}`,
              entries
            })
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE settlement_statements
              SET status = 'confirmed',
                  confirmed_by = ${ctx.actor.userId},
                  confirmed_at_ms = ${nowMs},
                  ledger_transaction_id = ${posted.transaction.id}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
            const updated = yield* findSettlementStatement(sql, tenantId, id)
            if (updated === undefined) {
              return yield* new NotFoundError({ resource: "settlement_statement", id })
            }
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "finance.settlement_confirm",
              objectType: "settlement_statement",
              objectId: id,
              result: "success",
              details: {
                amountCents: statement.amountCents,
                ledgerTransactionId: posted.transaction.id
              }
            })
            yield* outboxRepo.append(
              makeOutboxEvent({
                tenantId,
                eventId: `settlement.confirmed:${id}`,
                eventType: "settlement.confirmed",
                aggregateType: "settlement_statement",
                aggregateId: id,
                payload: {
                  statementId: id,
                  tenantId,
                  amountCents: statement.amountCents,
                  ledgerTransactionId: posted.transaction.id
                },
                nowMs
              })
            )
            return updated
          })
        )
      )
    })

    const listPlatformWithdrawals: FinanceService["Service"]["listPlatformWithdrawals"] = Effect.fn(
      "Finance.listPlatformWithdrawals"
    )(function*(ctx, filter) {
      yield* authorize(audit, ctx, "finance.read", {
        action: "finance.withdrawal_list",
        objectType: "withdrawal",
        objectId: filter.tenantId ?? "platform",
        platformOnly: true
      })
      return yield* platformTx.run(
        withSql((sql) =>
          sql.unsafe<Record<string, unknown>>(
            `SELECT ${withdrawalColumns} FROM withdrawals
             WHERE ($1::text IS NULL OR tenant_id = $1) AND ($2::text IS NULL OR status = $2)
             ORDER BY created_at_ms DESC, id DESC LIMIT 500`,
            [filter.tenantId ?? null, filter.status ?? null]
          ).pipe(Effect.map((rows) => rows.map(decodeWithdrawalRow)))
        )
      )
    })

    const approveWithdrawal: FinanceService["Service"]["approveWithdrawal"] = Effect.fn(
      "Finance.approveWithdrawal"
    )(function*(ctx, id, input) {
      yield* authorize(audit, ctx, "finance.manage", {
        action: "finance.withdrawal_approve",
        objectType: "withdrawal",
        objectId: id,
        platformOnly: true
      })
      const found = yield* platformTx.run(withSql((sql) => findWithdrawalById(sql, id)))
      if (found === undefined) {
        return yield* new NotFoundError({ resource: "withdrawal", id })
      }
      const tenantId = found.tenantId
      return yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const withdrawal = yield* lockWithdrawal(sql, tenantId, id)
            if (withdrawal === undefined) {
              return yield* new NotFoundError({ resource: "withdrawal", id })
            }
            if (withdrawal.status === "paid") return withdrawal
            if (withdrawal.status === "rejected") {
              return yield* new PolicyRejectedError({
                code: "withdrawal_rejected",
                message: "rejected withdrawal cannot be paid"
              })
            }
            const balanceCents = yield* sumMerchantBalanceCents(sql, tenantId)
            if (balanceCents < withdrawal.amountCents) {
              return yield* new PolicyRejectedError({
                code: "insufficient_balance",
                message: `balance ${balanceCents}, requested ${withdrawal.amountCents}`
              })
            }
            const entries = withdrawalPosting(withdrawal.amountCents)
            if (entries === undefined) {
              return yield* new ValidationError({ message: "invalid withdrawal amount" })
            }
            const posted = yield* ledger.post({
              tenantId,
              kind: "withdrawal",
              orderId: "",
              paymentId: "",
              refundId: null,
              amountCents: withdrawal.amountCents,
              idempotencyKey: `withdrawal:${withdrawal.id}`,
              entries
            })
            const nowMs = yield* Clock.currentTimeMillis
            const payoutRef = `MOCK-PAYOUT-${withdrawal.id}`
            yield* sql`
              UPDATE withdrawals
              SET status = 'paid',
                  payout_ref = ${payoutRef},
                  decision_note = ${input.note},
                  decided_by = ${ctx.actor.userId},
                  decided_at_ms = ${nowMs},
                  ledger_transaction_id = ${posted.transaction.id},
                  updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
            const updated = yield* findWithdrawal(sql, tenantId, id)
            if (updated === undefined) {
              return yield* new NotFoundError({ resource: "withdrawal", id })
            }
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "finance.withdrawal_approve",
              objectType: "withdrawal",
              objectId: id,
              result: "success",
              details: {
                amountCents: withdrawal.amountCents,
                payoutRef,
                ledgerTransactionId: posted.transaction.id,
                note: input.note
              }
            })
            yield* outboxRepo.append(
              makeOutboxEvent({
                tenantId,
                eventId: `withdrawal.paid:${id}`,
                eventType: "withdrawal.paid",
                aggregateType: "withdrawal",
                aggregateId: id,
                payload: {
                  withdrawalId: id,
                  tenantId,
                  amountCents: withdrawal.amountCents,
                  payoutRef
                },
                nowMs
              })
            )
            return updated
          })
        )
      )
    })

    const rejectWithdrawal: FinanceService["Service"]["rejectWithdrawal"] = Effect.fn(
      "Finance.rejectWithdrawal"
    )(function*(ctx, id, input) {
      yield* authorize(audit, ctx, "finance.manage", {
        action: "finance.withdrawal_reject",
        objectType: "withdrawal",
        objectId: id,
        platformOnly: true
      })
      const note = input.note.trim()
      if (note.length === 0) {
        return yield* new ValidationError({ message: "note is required" })
      }
      const found = yield* platformTx.run(withSql((sql) => findWithdrawalById(sql, id)))
      if (found === undefined) {
        return yield* new NotFoundError({ resource: "withdrawal", id })
      }
      const tenantId = found.tenantId
      return yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            const withdrawal = yield* lockWithdrawal(sql, tenantId, id)
            if (withdrawal === undefined) {
              return yield* new NotFoundError({ resource: "withdrawal", id })
            }
            if (withdrawal.status === "rejected") return withdrawal
            if (withdrawal.status === "paid") {
              return yield* new PolicyRejectedError({
                code: "withdrawal_paid",
                message: "paid withdrawal cannot be rejected"
              })
            }
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE withdrawals
              SET status = 'rejected',
                  decision_note = ${note},
                  decided_by = ${ctx.actor.userId},
                  decided_at_ms = ${nowMs},
                  updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
            const updated = yield* findWithdrawal(sql, tenantId, id)
            if (updated === undefined) {
              return yield* new NotFoundError({ resource: "withdrawal", id })
            }
            yield* audit.recordFor(ctx, {
              tenantId,
              action: "finance.withdrawal_reject",
              objectType: "withdrawal",
              objectId: id,
              result: "success",
              details: { amountCents: withdrawal.amountCents, note }
            })
            yield* outboxRepo.append(
              makeOutboxEvent({
                tenantId,
                eventId: `withdrawal.rejected:${id}`,
                eventType: "withdrawal.rejected",
                aggregateType: "withdrawal",
                aggregateId: id,
                payload: {
                  withdrawalId: id,
                  tenantId,
                  amountCents: withdrawal.amountCents,
                  note
                },
                nowMs
              })
            )
            return updated
          })
        )
      )
    })

    const issueSettlementForRun: FinanceService["Service"]["issueSettlementForRun"] = Effect.fn(
      "Finance.issueSettlementForRun"
    )(function*(input) {
      return yield* withSql((sql) =>
        Effect.gen(function*() {
          const existing = yield* findSettlementByRun(sql, input.tenantId, input.runId)
          if (existing !== undefined) return existing
          const receivableCents = yield* sumMerchantReceivableCents(sql, input.tenantId)
          const pendingSettlementCents = yield* sumPendingSettlementCents(sql, input.tenantId)
          const amountCents = receivableCents - pendingSettlementCents
          if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return undefined
          const id = randomUUID()
          const insertedRows = yield* sql.unsafe<{ readonly id: string }>(
            `INSERT INTO settlement_statements (
               id, tenant_id, reconciliation_run_id, business_date, amount_cents, status,
               confirmed_by, confirmed_at_ms, ledger_transaction_id, created_at_ms
             ) VALUES ($1, $2, $3, $4, $5, 'pending', NULL, NULL, NULL, $6)
             ON CONFLICT DO NOTHING
             RETURNING id`,
            [id, input.tenantId, input.runId, input.businessDate, amountCents, input.nowMs]
          )
          if (insertedRows.length === 0) {
            const byRun = yield* findSettlementByRun(sql, input.tenantId, input.runId)
            if (byRun !== undefined) return byRun
            const byDate = yield* findSettlementByDate(sql, input.tenantId, input.businessDate)
            if (byDate !== undefined) return byDate
            return yield* new ConflictError({ message: "settlement statement already exists" })
          }
          yield* outboxRepo.append(
            makeOutboxEvent({
              tenantId: input.tenantId,
              eventId: `settlement.created:${input.runId}:${input.tenantId}`,
              eventType: "settlement.created",
              aggregateType: "settlement_statement",
              aggregateId: id,
              payload: {
                statementId: id,
                tenantId: input.tenantId,
                amountCents,
                businessDate: input.businessDate
              },
              nowMs: input.nowMs
            })
          )
          const created = yield* findSettlementStatement(sql, input.tenantId, id)
          if (created === undefined) {
            return yield* new PersistenceError({ message: "settlement statement insert did not persist" })
          }
          return created
        })
      )
    })

    const service: FinanceService["Service"] = {
      merchantBalance,
      listMerchantSettlements,
      listMerchantWithdrawals,
      requestWithdrawal,
      listPlatformSettlements,
      confirmSettlement,
      listPlatformWithdrawals,
      approveWithdrawal,
      rejectWithdrawal,
      issueSettlementForRun
    }
    return FinanceService.of(service)
  })
)
