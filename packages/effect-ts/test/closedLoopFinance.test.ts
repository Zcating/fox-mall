import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import type { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { StorefrontAdminService, ShopProfileService } from "../src/application/commerce.ts"
import { FinanceService } from "../src/application/finance.ts"
import { RefundService } from "../src/application/orders.ts"
import { ReconciliationService } from "../src/application/reconciliation.ts"
import { parseBusinessDate } from "../src/domain/config.ts"
import type { AppError } from "../src/domain/errors.ts"
import type { RequestContext, Role, Tenant } from "../src/domain/identity.ts"
import {
  balancesFromEntries,
  creditBalance,
  entriesBalanced,
  ledgerInvariantsHold,
  type LedgerAccount,
  type LedgerDirection,
  type LedgerEntryDraft
} from "../src/domain/ledger.ts"
import { appLayersFor } from "../src/infra/appLayers.ts"
import { PlatformDb } from "../src/infra/db/Database.ts"
import { TestAppConfigLive, TestDbLive } from "./support/testLayers.ts"

const ClosedLoopLayer = appLayersFor(TestDbLive).pipe(
  Layer.provide(TestAppConfigLive),
  Layer.orDie
)

const platformTenant: Tenant = {
  id: "platform",
  slug: "platform",
  name: "Platform",
  kind: "platform",
  status: "active",
  createdAtMs: 1
}

const makeTenant = (
  id: string,
  name: string,
  status: Tenant["status"] = "active"
): Tenant => ({
  id,
  slug: id,
  name,
  kind: "merchant",
  status,
  createdAtMs: 1
})

const ctxFor = (
  tenant: Tenant,
  roles: ReadonlyArray<Role>,
  userId: string,
  actorTenantId: string = tenant.id
): RequestContext => ({
  actor: {
    userId,
    tenantId: actorTenantId,
    email: `${userId}@test.local`,
    name: userId,
    roles
  },
  tenant,
  requestId: `req-${userId}-${tenant.id}`
})

const platformAdmin = ctxFor(platformTenant, ["platform_admin"], "platform-admin")
const platformSupport = ctxFor(platformTenant, ["platform_support"], "platform-support")

const merchantContexts = (tenant: Tenant) => ({
  admin: ctxFor(tenant, ["merchant_admin"], `${tenant.id}-admin`),
  support: ctxFor(tenant, ["merchant_support"], `${tenant.id}-support`),
  customer: ctxFor(tenant, ["customer"], `${tenant.id}-customer`)
})

const dayStart = (date: string): number => {
  const range = parseBusinessDate(date)
  if (range === undefined) throw new Error(`invalid test date ${date}`)
  return range.startMs
}

const seedTenants = (sql: SqlClient.SqlClient, tenants: ReadonlyArray<Tenant>) =>
  Effect.forEach(tenants, (tenant) =>
    sql`
      INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
      VALUES (
        ${tenant.id}, ${tenant.slug}, ${tenant.name}, ${tenant.kind}, ${tenant.status},
        NULL, ${tenant.createdAtMs}, ${tenant.createdAtMs}
      )
    `
  ).pipe(Effect.asVoid)

interface PaidOrderSeed {
  readonly tenantId: string
  readonly orderId: string
  readonly paymentId: string
  readonly amountCents: number
  readonly commissionCents: number
  readonly atMs: number
  readonly ledgerAmountCents?: number
}

const seedPaidOrder = (sql: SqlClient.SqlClient, input: PaidOrderSeed) =>
  Effect.gen(function*() {
    const { tenantId, orderId, paymentId, amountCents, commissionCents, atMs } = input
    const ledgerAmount = input.ledgerAmountCents ?? amountCents
    const receivable = ledgerAmount - commissionCents
    const ledgerTransactionId = `lt-pay-${paymentId}`
    yield* sql`
      INSERT INTO orders (
        id, tenant_id, order_no, customer_id, status, currency, subtotal_cents,
        discount_cents, payable_cents, paid_cents, commission_cents, refunded_cents,
        refunded_commission_cents, refunded_receivable_cents, idempotency_key,
        created_at_ms, updated_at_ms, paid_at_ms
      ) VALUES (
        ${orderId}, ${tenantId}, ${`ON-${orderId}`}, 'cust-1', 'paid', 'USD', ${amountCents},
        0, ${amountCents}, ${amountCents}, ${commissionCents}, 0, 0, 0, ${`ik-order-${orderId}`},
        ${atMs}, ${atMs}, ${atMs}
      )
    `
    yield* sql`
      INSERT INTO payments (
        id, tenant_id, order_id, provider, provider_payment_id, amount_cents,
        currency, status, idempotency_key, created_at_ms, updated_at_ms, captured_at_ms
      ) VALUES (
        ${paymentId}, ${tenantId}, ${orderId}, 'mock', ${`pp-${paymentId}`}, ${amountCents},
        'USD', 'captured', ${`ik-pay-${paymentId}`}, ${atMs}, ${atMs}, ${atMs}
      )
    `
    yield* sql`
      INSERT INTO ledger_transactions (
        id, tenant_id, kind, order_id, payment_id, refund_id, amount_cents,
        idempotency_key, created_at_ms
      ) VALUES (
        ${ledgerTransactionId}, ${tenantId}, 'payment', ${orderId}, ${paymentId}, NULL,
        ${ledgerAmount}, ${`payment:${paymentId}`}, ${atMs}
      )
    `
    if (commissionCents > 0) {
      yield* sql`
        INSERT INTO ledger_entries (
          id, tenant_id, transaction_id, account, direction, amount_cents, created_at_ms
        ) VALUES
          (${`le-${paymentId}-1`}, ${tenantId}, ${ledgerTransactionId}, 'user_payment', 'debit', ${ledgerAmount}, ${atMs}),
          (${`le-${paymentId}-2`}, ${tenantId}, ${ledgerTransactionId}, 'merchant_receivable', 'credit', ${receivable}, ${atMs}),
          (${`le-${paymentId}-3`}, ${tenantId}, ${ledgerTransactionId}, 'platform_commission', 'credit', ${commissionCents}, ${atMs})
      `
    } else {
      yield* sql`
        INSERT INTO ledger_entries (
          id, tenant_id, transaction_id, account, direction, amount_cents, created_at_ms
        ) VALUES
          (${`le-${paymentId}-1`}, ${tenantId}, ${ledgerTransactionId}, 'user_payment', 'debit', ${ledgerAmount}, ${atMs}),
          (${`le-${paymentId}-2`}, ${tenantId}, ${ledgerTransactionId}, 'merchant_receivable', 'credit', ${receivable}, ${atMs})
      `
    }
    yield* sql`
      INSERT INTO channel_transactions (
        id, tenant_id, provider, provider_txn_id, kind, order_id, payment_id,
        refund_id, amount_cents, created_at_ms
      ) VALUES (
        ${`ct-pay-${paymentId}`}, ${tenantId}, 'mock', ${`ptx-pay-${paymentId}`}, 'payment',
        ${orderId}, ${paymentId}, NULL, ${amountCents}, ${atMs}
      )
    `
  })

interface LedgerTransactionRow {
  readonly id: string
  readonly tenant_id: string
  readonly kind: string
  readonly amount_cents: number
  readonly idempotency_key: string
}

interface LedgerEntryRow {
  readonly id: string
  readonly tenant_id: string
  readonly transaction_id: string
  readonly account: LedgerAccount
  readonly direction: LedgerDirection
  readonly amount_cents: number
}

interface OutboxRow {
  readonly id: string
  readonly tenant_id: string
  readonly event_type: string
  readonly aggregate_type: string
  readonly aggregate_id: string
  readonly status: string
}

interface AuditRow {
  readonly action: string
  readonly actor_id: string
  readonly object_type: string
  readonly object_id: string
  readonly result: string
  readonly tenant_id: string
}

const loadLedgerTransactions = (sql: SqlClient.SqlClient, tenantId: string) =>
  sql.unsafe<LedgerTransactionRow>(
    `SELECT id, tenant_id, kind, amount_cents, idempotency_key
     FROM ledger_transactions WHERE tenant_id = $1 ORDER BY created_at_ms ASC, id ASC`,
    [tenantId]
  )

const ledgerTransactionsByKey = (sql: SqlClient.SqlClient, tenantId: string, key: string) =>
  sql.unsafe<LedgerTransactionRow>(
    `SELECT id, tenant_id, kind, amount_cents, idempotency_key
     FROM ledger_transactions WHERE tenant_id = $1 AND idempotency_key = $2`,
    [tenantId, key]
  )

const loadLedgerEntries = (sql: SqlClient.SqlClient, tenantId: string) =>
  sql.unsafe<LedgerEntryRow>(
    `SELECT id, tenant_id, transaction_id, account, direction, amount_cents
     FROM ledger_entries WHERE tenant_id = $1 ORDER BY created_at_ms ASC, id ASC`,
    [tenantId]
  )

const ledgerEntriesForTransaction = (
  sql: SqlClient.SqlClient,
  tenantId: string,
  transactionId: string
) =>
  sql.unsafe<LedgerEntryRow>(
    `SELECT id, tenant_id, transaction_id, account, direction, amount_cents
     FROM ledger_entries WHERE tenant_id = $1 AND transaction_id = $2
     ORDER BY created_at_ms ASC, id ASC`,
    [tenantId, transactionId]
  )

const outboxEvents = (sql: SqlClient.SqlClient, tenantId: string, eventType: string) =>
  sql.unsafe<OutboxRow>(
    `SELECT id, tenant_id, event_type, aggregate_type, aggregate_id, status
     FROM outbox_events WHERE tenant_id = $1 AND event_type = $2
     ORDER BY created_at_ms ASC, id ASC`,
    [tenantId, eventType]
  )

const auditRows = (sql: SqlClient.SqlClient, tenantId: string, action: string) =>
  sql.unsafe<AuditRow>(
    `SELECT action, actor_id, object_type, object_id, result, tenant_id
     FROM audit_logs WHERE tenant_id = $1 AND action = $2
     ORDER BY created_at_ms ASC, id ASC`,
    [tenantId, action]
  )

const toDraft = (entry: LedgerEntryRow): LedgerEntryDraft => ({
  account: entry.account,
  direction: entry.direction,
  amountCents: entry.amount_cents
})

const assertLedgerInvariants = (sql: SqlClient.SqlClient, tenantId: string) =>
  Effect.gen(function*() {
    const transactions = yield* loadLedgerTransactions(sql, tenantId)
    const entries = yield* loadLedgerEntries(sql, tenantId)
    assert.isTrue(transactions.length > 0)
    for (const transaction of transactions) {
      const txEntries = entries.filter((entry) => entry.transaction_id === transaction.id)
      assert.isTrue(txEntries.length >= 2)
      assert.isTrue(entriesBalanced(txEntries.map(toDraft)))
    }
    const drafts = entries.map(toDraft)
    assert.isTrue(ledgerInvariantsHold(drafts))
    const balances = balancesFromEntries(drafts)
    const receivable = entries.reduce((total, entry) => {
      if (entry.account !== "merchant_receivable") return total
      return total + (entry.direction === "credit" ? entry.amount_cents : -entry.amount_cents)
    }, 0)
    const balance = entries.reduce((total, entry) => {
      if (entry.account !== "merchant_balance") return total
      return total + (entry.direction === "credit" ? entry.amount_cents : -entry.amount_cents)
    }, 0)
    const payout = entries.reduce((total, entry) => {
      if (entry.account !== "merchant_payout") return total
      return total + (entry.direction === "credit" ? entry.amount_cents : -entry.amount_cents)
    }, 0)
    assert.strictEqual(balances.merchantReceivable, -receivable)
    assert.strictEqual(balances.merchantBalance, -balance)
    assert.strictEqual(balances.merchantPayout, -payout)
    assert.strictEqual(creditBalance(balances.merchantBalance), balance)
    assert.strictEqual(creditBalance(balances.merchantPayout), payout)
  })

layer(ClosedLoopLayer, { buildPerTest: true })("closed-loop finance", (it) => {
  it.effect("issues pending settlement statements for matched runs and skips non-positive net", () =>
    Effect.gen(function*() {
      const dayA = dayStart("2026-12-24")
      yield* TestClock.setTime(dayA + 1000)
      const db = yield* PlatformDb
      const m1 = makeTenant("m1", "Merchant One")
      const m1Admin = ctxFor(m1, ["merchant_admin"], "m1-admin")
      yield* seedTenants(db.sql, [platformTenant, m1])
      yield* seedPaidOrder(db.sql, {
        tenantId: "m1",
        orderId: "order-a",
        paymentId: "pay-a",
        amountCents: 10000,
        commissionCents: 500,
        atMs: dayA + 1000
      })
      const recon = yield* ReconciliationService
      const finance = yield* FinanceService

      const runs = yield* recon.runDaily(platformAdmin, "2026-12-24")
      assert.strictEqual(runs.length, 1)
      const run = runs[0]
      if (run === undefined) throw new Error("expected run")
      assert.strictEqual(run.tenantId, "m1")
      assert.strictEqual(run.status, "matched")
      assert.strictEqual(run.exceptionCount, 0)
      assert.strictEqual(run.channelNetCents, 10000)
      assert.strictEqual(run.ledgerNetCents, 10000)
      assert.strictEqual(run.ordersNetCents, 10000)

      const statements = yield* finance.listPlatformSettlements(platformAdmin, {
        status: undefined,
        tenantId: "m1"
      })
      assert.strictEqual(statements.length, 1)
      const statement = statements[0]
      if (statement === undefined) throw new Error("expected statement")
      assert.strictEqual(statement.tenantId, "m1")
      assert.strictEqual(statement.reconciliationRunId, run.id)
      assert.strictEqual(statement.businessDate, "2026-12-24")
      assert.strictEqual(statement.amountCents, 9500)
      assert.strictEqual(statement.status, "pending")
      assert.isNull(statement.confirmedBy)
      assert.isNull(statement.confirmedAtMs)
      assert.isNull(statement.ledgerTransactionId)
      assert.strictEqual(statement.createdAtMs, dayA + 1000)

      const merchantStatements = yield* finance.listMerchantSettlements(m1Admin, {
        status: undefined
      })
      assert.strictEqual(merchantStatements.length, 1)
      assert.strictEqual(merchantStatements[0]?.id, statement.id)

      const rerun = yield* recon.runDaily(platformAdmin, "2026-12-24")
      assert.strictEqual(rerun.length, 1)
      assert.strictEqual(rerun[0]?.id, run.id)
      const afterRerun = yield* finance.listPlatformSettlements(platformAdmin, {
        status: undefined,
        tenantId: "m1"
      })
      assert.strictEqual(afterRerun.length, 1)
      assert.strictEqual(afterRerun[0]?.id, statement.id)

      const zeroRuns = yield* recon.runDaily(platformAdmin, "2026-12-25")
      assert.strictEqual(zeroRuns.length, 1)
      const zeroRun = zeroRuns[0]
      if (zeroRun === undefined) throw new Error("expected zero run")
      assert.strictEqual(zeroRun.status, "matched")
      assert.strictEqual(zeroRun.channelNetCents, 0)
      assert.strictEqual(zeroRun.ledgerNetCents, 0)
      assert.strictEqual(zeroRun.ordersNetCents, 0)
      const afterZero = yield* finance.listPlatformSettlements(platformAdmin, {
        status: undefined,
        tenantId: "m1"
      })
      assert.strictEqual(afterZero.length, 1)
      assert.strictEqual(afterZero[0]?.businessDate, "2026-12-24")

      const dayC = dayStart("2026-12-26") + 1000
      yield* seedPaidOrder(db.sql, {
        tenantId: "m1",
        orderId: "order-x",
        paymentId: "pay-x",
        amountCents: 700,
        commissionCents: 0,
        ledgerAmountCents: 600,
        atMs: dayC
      })
      yield* TestClock.setTime(dayC)
      const exceptionRuns = yield* recon.runDaily(platformAdmin, "2026-12-26")
      assert.strictEqual(exceptionRuns.length, 1)
      const exceptionRun = exceptionRuns[0]
      if (exceptionRun === undefined) throw new Error("expected exception run")
      assert.strictEqual(exceptionRun.status, "exceptions")
      assert.strictEqual(exceptionRun.exceptionCount, 1)
      assert.strictEqual(exceptionRun.channelNetCents, 700)
      assert.strictEqual(exceptionRun.ledgerNetCents, 600)
      assert.strictEqual(exceptionRun.ordersNetCents, 700)
      const afterExceptions = yield* finance.listPlatformSettlements(platformAdmin, {
        status: undefined,
        tenantId: "m1"
      })
      assert.strictEqual(afterExceptions.length, 1)
      assert.isTrue(afterExceptions.every((item) => item.reconciliationRunId !== exceptionRun.id))

      yield* assertLedgerInvariants(db.sql, "m1")
    })
  )

  it.effect("confirms settlements for platform admins only and posts the settlement ledger once", () =>
    Effect.gen(function*() {
      const dayA = dayStart("2026-12-24")
      yield* TestClock.setTime(dayA + 1000)
      const db = yield* PlatformDb
      const m1 = makeTenant("m1", "Merchant One")
      const contexts = merchantContexts(m1)
      yield* seedTenants(db.sql, [platformTenant, m1])
      yield* seedPaidOrder(db.sql, {
        tenantId: "m1",
        orderId: "order-a",
        paymentId: "pay-a",
        amountCents: 10000,
        commissionCents: 500,
        atMs: dayA + 1000
      })
      const recon = yield* ReconciliationService
      const finance = yield* FinanceService
      yield* recon.runDaily(platformAdmin, "2026-12-24")
      const statements = yield* finance.listPlatformSettlements(platformAdmin, {
        status: undefined,
        tenantId: "m1"
      })
      const statement = statements[0]
      if (statement === undefined) throw new Error("expected statement")

      const supportDenied = yield* finance.confirmSettlement(platformSupport, statement.id).pipe(Effect.flip)
      assert.strictEqual(supportDenied._tag, "ForbiddenError")
      const merchantDenied = yield* finance.confirmSettlement(contexts.admin, statement.id).pipe(Effect.flip)
      assert.strictEqual(merchantDenied._tag, "ForbiddenError")

      yield* TestClock.setTime(dayA + 5000)
      const confirmed = yield* finance.confirmSettlement(platformAdmin, statement.id)
      assert.strictEqual(confirmed.id, statement.id)
      assert.strictEqual(confirmed.status, "confirmed")
      assert.strictEqual(confirmed.confirmedBy, "platform-admin")
      assert.strictEqual(confirmed.confirmedAtMs, dayA + 5000)
      const ledgerTransactionId = confirmed.ledgerTransactionId
      if (ledgerTransactionId === null) throw new Error("expected ledger transaction id")

      const settlementTxs = yield* ledgerTransactionsByKey(
        db.sql,
        "m1",
        `settlement:${statement.id}`
      )
      assert.strictEqual(settlementTxs.length, 1)
      const settlementTx = settlementTxs[0]
      if (settlementTx === undefined) throw new Error("expected settlement transaction")
      assert.strictEqual(settlementTx.id, ledgerTransactionId)
      assert.strictEqual(settlementTx.kind, "settlement")
      assert.strictEqual(settlementTx.amount_cents, 9500)
      const entries = yield* ledgerEntriesForTransaction(db.sql, "m1", ledgerTransactionId)
      assert.strictEqual(entries.length, 2)
      const debit = entries.find((entry) => entry.direction === "debit")
      const credit = entries.find((entry) => entry.direction === "credit")
      assert.strictEqual(debit?.account, "merchant_receivable")
      assert.strictEqual(debit?.amount_cents, 9500)
      assert.strictEqual(credit?.account, "merchant_balance")
      assert.strictEqual(credit?.amount_cents, 9500)
      assert.isTrue(
        entriesBalanced(entries.map(toDraft))
      )

      const replay = yield* finance.confirmSettlement(platformAdmin, statement.id)
      assert.strictEqual(replay.status, "confirmed")
      assert.strictEqual(replay.ledgerTransactionId, ledgerTransactionId)
      const allSettlementTxs = (yield* loadLedgerTransactions(db.sql, "m1")).filter(
        (transaction) => transaction.kind === "settlement"
      )
      assert.strictEqual(allSettlementTxs.length, 1)

      const balance = yield* finance.merchantBalance(contexts.admin)
      assert.deepStrictEqual(balance, {
        tenantId: "m1",
        receivableCents: 0,
        balanceCents: 9500,
        pendingSettlementCents: 0,
        pendingWithdrawalCents: 0,
        availableCents: 9500
      })

      const audit = yield* auditRows(db.sql, "m1", "finance.settlement_confirm")
      const successAudit = audit.filter((row) => row.result === "success")
      assert.strictEqual(successAudit.length, 1)
      assert.strictEqual(successAudit[0]?.object_type, "settlement_statement")
      assert.strictEqual(successAudit[0]?.object_id, statement.id)
      assert.strictEqual(successAudit[0]?.actor_id, "platform-admin")
      assert.isTrue(audit.some((row) => row.result === "failure"))

      const confirmedOutbox = yield* outboxEvents(db.sql, "m1", "settlement.confirmed")
      assert.strictEqual(confirmedOutbox.length, 1)
      assert.strictEqual(confirmedOutbox[0]?.aggregate_type, "settlement_statement")
      assert.strictEqual(confirmedOutbox[0]?.aggregate_id, statement.id)
      assert.strictEqual(confirmedOutbox[0]?.status, "pending")
      const createdOutbox = yield* outboxEvents(db.sql, "m1", "settlement.created")
      assert.strictEqual(createdOutbox.length, 1)
      assert.strictEqual(createdOutbox[0]?.aggregate_id, statement.id)

      yield* assertLedgerInvariants(db.sql, "m1")
    })
  )

  it.effect("reports merchant balance fields with role-scoped visibility", () =>
    Effect.gen(function*() {
      const dayA = dayStart("2026-12-24")
      yield* TestClock.setTime(dayA + 1000)
      const db = yield* PlatformDb
      const m1 = makeTenant("m1", "Merchant One")
      const contexts = merchantContexts(m1)
      yield* seedTenants(db.sql, [platformTenant, m1])
      yield* seedPaidOrder(db.sql, {
        tenantId: "m1",
        orderId: "order-a",
        paymentId: "pay-a",
        amountCents: 10000,
        commissionCents: 500,
        atMs: dayA + 1000
      })
      const recon = yield* ReconciliationService
      const finance = yield* FinanceService

      const initial = yield* finance.merchantBalance(contexts.admin)
      assert.deepStrictEqual(initial, {
        tenantId: "m1",
        receivableCents: 9500,
        balanceCents: 0,
        pendingSettlementCents: 0,
        pendingWithdrawalCents: 0,
        availableCents: 0
      })
      const supportBalance = yield* finance.merchantBalance(contexts.support)
      assert.deepStrictEqual(supportBalance, initial)
      const customerDenied = yield* finance.merchantBalance(contexts.customer).pipe(Effect.flip)
      assert.strictEqual(customerDenied._tag, "ForbiddenError")
      const platformDenied = yield* finance.merchantBalance(platformAdmin).pipe(Effect.flip)
      assert.strictEqual(platformDenied._tag, "ForbiddenError")

      const runs = yield* recon.runDaily(platformAdmin, "2026-12-24")
      const run = runs[0]
      if (run === undefined) throw new Error("expected run")
      assert.strictEqual(run.status, "matched")
      const afterRun = yield* finance.merchantBalance(contexts.admin)
      assert.deepStrictEqual(afterRun, {
        tenantId: "m1",
        receivableCents: 9500,
        balanceCents: 0,
        pendingSettlementCents: 9500,
        pendingWithdrawalCents: 0,
        availableCents: 0
      })

      const statement = (
        yield* finance.listPlatformSettlements(platformAdmin, {
          status: undefined,
          tenantId: "m1"
        })
      )[0]
      if (statement === undefined) throw new Error("expected statement")
      yield* finance.confirmSettlement(platformAdmin, statement.id)
      const afterConfirm = yield* finance.merchantBalance(contexts.admin)
      assert.deepStrictEqual(afterConfirm, {
        tenantId: "m1",
        receivableCents: 0,
        balanceCents: 9500,
        pendingSettlementCents: 0,
        pendingWithdrawalCents: 0,
        availableCents: 9500
      })

      yield* finance.requestWithdrawal(contexts.admin, {
        amountCents: 3000,
        idempotencyKey: "balance-withdraw-1"
      })
      const afterWithdrawal = yield* finance.merchantBalance(contexts.admin)
      assert.deepStrictEqual(afterWithdrawal, {
        tenantId: "m1",
        receivableCents: 0,
        balanceCents: 9500,
        pendingSettlementCents: 0,
        pendingWithdrawalCents: 3000,
        availableCents: 6500
      })

      yield* assertLedgerInvariants(db.sql, "m1")
    })
  )

  it.effect("validates and deduplicates merchant withdrawal requests", () =>
    Effect.gen(function*() {
      const dayA = dayStart("2026-12-24")
      yield* TestClock.setTime(dayA + 1000)
      const db = yield* PlatformDb
      const m1 = makeTenant("m1", "Merchant One")
      const contexts = merchantContexts(m1)
      yield* seedTenants(db.sql, [platformTenant, m1])
      yield* seedPaidOrder(db.sql, {
        tenantId: "m1",
        orderId: "order-a",
        paymentId: "pay-a",
        amountCents: 10000,
        commissionCents: 500,
        atMs: dayA + 1000
      })
      const recon = yield* ReconciliationService
      const finance = yield* FinanceService
      yield* recon.runDaily(platformAdmin, "2026-12-24")
      const statement = (
        yield* finance.listPlatformSettlements(platformAdmin, {
          status: undefined,
          tenantId: "m1"
        })
      )[0]
      if (statement === undefined) throw new Error("expected statement")
      yield* finance.confirmSettlement(platformAdmin, statement.id)

      const supportDenied = yield* finance
        .requestWithdrawal(contexts.support, { amountCents: 100, idempotencyKey: "denied-support" })
        .pipe(Effect.flip)
      assert.strictEqual(supportDenied._tag, "ForbiddenError")
      const customerDenied = yield* finance
        .requestWithdrawal(contexts.customer, { amountCents: 100, idempotencyKey: "denied-customer" })
        .pipe(Effect.flip)
      assert.strictEqual(customerDenied._tag, "ForbiddenError")
      const platformDenied = yield* finance
        .requestWithdrawal(platformAdmin, { amountCents: 100, idempotencyKey: "denied-platform" })
        .pipe(Effect.flip)
      assert.strictEqual(platformDenied._tag, "ForbiddenError")
      const merchantSupportDenied = yield* finance
        .requestWithdrawal(contexts.support, { amountCents: 3000, idempotencyKey: "denied-support-2" })
        .pipe(Effect.flip)
      assert.strictEqual(merchantSupportDenied._tag, "ForbiddenError")

      const zeroAmount = yield* finance
        .requestWithdrawal(contexts.admin, { amountCents: 0, idempotencyKey: "zero" })
        .pipe(Effect.flip)
      assert.strictEqual(zeroAmount._tag, "ValidationError")
      const negativeAmount = yield* finance
        .requestWithdrawal(contexts.admin, { amountCents: -100, idempotencyKey: "negative" })
        .pipe(Effect.flip)
      assert.strictEqual(negativeAmount._tag, "ValidationError")
      const blankKey = yield* finance
        .requestWithdrawal(contexts.admin, { amountCents: 100, idempotencyKey: "   " })
        .pipe(Effect.flip)
      assert.strictEqual(blankKey._tag, "ValidationError")
      const overLimit = yield* finance
        .requestWithdrawal(contexts.admin, { amountCents: 9501, idempotencyKey: "over" })
        .pipe(Effect.flip)
      assert.strictEqual(overLimit._tag, "PolicyRejectedError")
      if (overLimit._tag === "PolicyRejectedError") {
        assert.strictEqual(overLimit.code, "insufficient_balance")
      }

      yield* TestClock.setTime(dayA + 7000)
      const first = yield* finance.requestWithdrawal(contexts.admin, {
        amountCents: 3000,
        idempotencyKey: "withdraw-1"
      })
      assert.strictEqual(first.tenantId, "m1")
      assert.strictEqual(first.amountCents, 3000)
      assert.strictEqual(first.status, "requested")
      assert.isNull(first.payoutRef)
      assert.isNull(first.decisionNote)
      assert.isNull(first.decidedBy)
      assert.isNull(first.decidedAtMs)
      assert.isNull(first.ledgerTransactionId)
      assert.strictEqual(first.idempotencyKey, "withdraw-1")
      assert.strictEqual(first.requestedBy, "m1-admin")
      assert.strictEqual(first.createdAtMs, dayA + 7000)
      assert.strictEqual(first.updatedAtMs, dayA + 7000)

      const replay = yield* finance.requestWithdrawal(contexts.admin, {
        amountCents: 3000,
        idempotencyKey: "withdraw-1"
      })
      assert.strictEqual(replay.id, first.id)
      assert.strictEqual(replay.createdAtMs, first.createdAtMs)
      const afterReplayList = yield* finance.listMerchantWithdrawals(contexts.admin, {
        status: undefined
      })
      assert.strictEqual(afterReplayList.length, 1)
      const afterReplayBalance = yield* finance.merchantBalance(contexts.admin)
      assert.strictEqual(afterReplayBalance.pendingWithdrawalCents, 3000)
      assert.strictEqual(afterReplayBalance.availableCents, 6500)

      const keyConflict = yield* finance
        .requestWithdrawal(contexts.admin, { amountCents: 2000, idempotencyKey: "withdraw-1" })
        .pipe(Effect.flip)
      assert.strictEqual(keyConflict._tag, "IdempotencyConflictError")

      const remainingOver = yield* finance
        .requestWithdrawal(contexts.admin, { amountCents: 6501, idempotencyKey: "withdraw-2" })
        .pipe(Effect.flip)
      assert.strictEqual(remainingOver._tag, "PolicyRejectedError")
      if (remainingOver._tag === "PolicyRejectedError") {
        assert.strictEqual(remainingOver.code, "insufficient_balance")
      }

      yield* TestClock.setTime(dayA + 8000)
      const second = yield* finance.requestWithdrawal(contexts.admin, {
        amountCents: 6500,
        idempotencyKey: "withdraw-2"
      })
      assert.strictEqual(second.amountCents, 6500)
      assert.strictEqual(second.createdAtMs, dayA + 8000)
      const afterSecondBalance = yield* finance.merchantBalance(contexts.admin)
      assert.strictEqual(afterSecondBalance.pendingWithdrawalCents, 9500)
      assert.strictEqual(afterSecondBalance.availableCents, 0)

      const thirdOver = yield* finance
        .requestWithdrawal(contexts.admin, { amountCents: 1, idempotencyKey: "withdraw-3" })
        .pipe(Effect.flip)
      assert.strictEqual(thirdOver._tag, "PolicyRejectedError")

      const listAll = yield* finance.listMerchantWithdrawals(contexts.admin, { status: undefined })
      assert.deepStrictEqual(
        listAll.map((item) => item.id),
        [second.id, first.id]
      )
      const listRequested = yield* finance.listMerchantWithdrawals(contexts.admin, {
        status: "requested"
      })
      assert.strictEqual(listRequested.length, 2)
      const listPaid = yield* finance.listMerchantWithdrawals(contexts.admin, { status: "paid" })
      assert.strictEqual(listPaid.length, 0)

      const outbox = yield* outboxEvents(db.sql, "m1", "withdrawal.requested")
      assert.strictEqual(outbox.length, 2)
      assert.deepStrictEqual(
        outbox.map((row) => row.aggregate_id).sort(),
        [first.id, second.id].sort()
      )
      const audit = (yield* auditRows(db.sql, "m1", "finance.withdrawal_request")).filter(
        (row) => row.result === "success"
      )
      assert.strictEqual(audit.length, 2)
      assert.deepStrictEqual(
        audit.map((row) => row.object_id).sort(),
        [first.id, second.id].sort()
      )

      yield* assertLedgerInvariants(db.sql, "m1")
    })
  )

  it.effect("approves and rejects withdrawals with ledger postings and audit records", () =>
    Effect.gen(function*() {
      const dayA = dayStart("2026-12-24")
      yield* TestClock.setTime(dayA + 1000)
      const db = yield* PlatformDb
      const m1 = makeTenant("m1", "Merchant One")
      const contexts = merchantContexts(m1)
      yield* seedTenants(db.sql, [platformTenant, m1])
      yield* seedPaidOrder(db.sql, {
        tenantId: "m1",
        orderId: "order-a",
        paymentId: "pay-a",
        amountCents: 10000,
        commissionCents: 500,
        atMs: dayA + 1000
      })
      const recon = yield* ReconciliationService
      const finance = yield* FinanceService
      yield* recon.runDaily(platformAdmin, "2026-12-24")
      const statement = (
        yield* finance.listPlatformSettlements(platformAdmin, {
          status: undefined,
          tenantId: "m1"
        })
      )[0]
      if (statement === undefined) throw new Error("expected statement")
      yield* finance.confirmSettlement(platformAdmin, statement.id)

      yield* TestClock.setTime(dayA + 7000)
      const first = yield* finance.requestWithdrawal(contexts.admin, {
        amountCents: 3000,
        idempotencyKey: "approve-1"
      })
      yield* TestClock.setTime(dayA + 8000)
      const second = yield* finance.requestWithdrawal(contexts.admin, {
        amountCents: 2000,
        idempotencyKey: "approve-2"
      })

      const supportApprove = yield* finance
        .approveWithdrawal(platformSupport, first.id, { note: "ok" })
        .pipe(Effect.flip)
      assert.strictEqual(supportApprove._tag, "ForbiddenError")
      const merchantApprove = yield* finance
        .approveWithdrawal(contexts.admin, first.id, { note: "ok" })
        .pipe(Effect.flip)
      assert.strictEqual(merchantApprove._tag, "ForbiddenError")

      yield* TestClock.setTime(dayA + 9000)
      const paid = yield* finance.approveWithdrawal(platformAdmin, first.id, { note: "sent" })
      assert.strictEqual(paid.id, first.id)
      assert.strictEqual(paid.status, "paid")
      assert.strictEqual(paid.payoutRef, `MOCK-PAYOUT-${first.id}`)
      assert.strictEqual(paid.decisionNote, "sent")
      assert.strictEqual(paid.decidedBy, "platform-admin")
      assert.strictEqual(paid.decidedAtMs, dayA + 9000)
      const ledgerTransactionId = paid.ledgerTransactionId
      if (ledgerTransactionId === null) throw new Error("expected withdrawal ledger transaction")

      const withdrawalTxs = yield* ledgerTransactionsByKey(
        db.sql,
        "m1",
        `withdrawal:${first.id}`
      )
      assert.strictEqual(withdrawalTxs.length, 1)
      const withdrawalTx = withdrawalTxs[0]
      if (withdrawalTx === undefined) throw new Error("expected withdrawal transaction")
      assert.strictEqual(withdrawalTx.id, ledgerTransactionId)
      assert.strictEqual(withdrawalTx.kind, "withdrawal")
      assert.strictEqual(withdrawalTx.amount_cents, 3000)
      const entries = yield* ledgerEntriesForTransaction(db.sql, "m1", ledgerTransactionId)
      assert.strictEqual(entries.length, 2)
      const debit = entries.find((entry) => entry.direction === "debit")
      const credit = entries.find((entry) => entry.direction === "credit")
      assert.strictEqual(debit?.account, "merchant_balance")
      assert.strictEqual(debit?.amount_cents, 3000)
      assert.strictEqual(credit?.account, "merchant_payout")
      assert.strictEqual(credit?.amount_cents, 3000)
      assert.isTrue(entriesBalanced(entries.map(toDraft)))

      const replay = yield* finance.approveWithdrawal(platformAdmin, first.id, { note: "again" })
      assert.strictEqual(replay.status, "paid")
      assert.strictEqual(replay.ledgerTransactionId, ledgerTransactionId)
      const allWithdrawalTxs = (yield* loadLedgerTransactions(db.sql, "m1")).filter(
        (transaction) => transaction.kind === "withdrawal"
      )
      assert.strictEqual(allWithdrawalTxs.length, 1)

      const afterPaidBalance = yield* finance.merchantBalance(contexts.admin)
      assert.deepStrictEqual(afterPaidBalance, {
        tenantId: "m1",
        receivableCents: 0,
        balanceCents: 6500,
        pendingSettlementCents: 0,
        pendingWithdrawalCents: 2000,
        availableCents: 4500
      })

      const paidOutbox = yield* outboxEvents(db.sql, "m1", "withdrawal.paid")
      assert.strictEqual(paidOutbox.length, 1)
      assert.strictEqual(paidOutbox[0]?.aggregate_id, first.id)
      assert.strictEqual(paidOutbox[0]?.status, "pending")
      const approveAudit = (
        yield* auditRows(db.sql, "m1", "finance.withdrawal_approve")
      ).filter((row) => row.result === "success")
      assert.strictEqual(approveAudit.length, 1)
      assert.strictEqual(approveAudit[0]?.object_id, first.id)

      const supportReject = yield* finance
        .rejectWithdrawal(platformSupport, second.id, { note: "no" })
        .pipe(Effect.flip)
      assert.strictEqual(supportReject._tag, "ForbiddenError")
      const merchantReject = yield* finance
        .rejectWithdrawal(contexts.admin, second.id, { note: "no" })
        .pipe(Effect.flip)
      assert.strictEqual(merchantReject._tag, "ForbiddenError")
      const emptyNote = yield* finance
        .rejectWithdrawal(platformAdmin, second.id, { note: "   " })
        .pipe(Effect.flip)
      assert.strictEqual(emptyNote._tag, "ValidationError")

      yield* TestClock.setTime(dayA + 10000)
      const rejected = yield* finance.rejectWithdrawal(platformAdmin, second.id, {
        note: "  bad bank  "
      })
      assert.strictEqual(rejected.id, second.id)
      assert.strictEqual(rejected.status, "rejected")
      assert.strictEqual(rejected.decisionNote, "bad bank")
      assert.strictEqual(rejected.decidedBy, "platform-admin")
      assert.strictEqual(rejected.decidedAtMs, dayA + 10000)
      assert.isNull(rejected.payoutRef)
      assert.isNull(rejected.ledgerTransactionId)

      const afterRejectBalance = yield* finance.merchantBalance(contexts.admin)
      assert.deepStrictEqual(afterRejectBalance, {
        tenantId: "m1",
        receivableCents: 0,
        balanceCents: 6500,
        pendingSettlementCents: 0,
        pendingWithdrawalCents: 0,
        availableCents: 6500
      })
      const stillOneWithdrawalTx = (yield* loadLedgerTransactions(db.sql, "m1")).filter(
        (transaction) => transaction.kind === "withdrawal"
      )
      assert.strictEqual(stillOneWithdrawalTx.length, 1)

      const rejectedOutbox = yield* outboxEvents(db.sql, "m1", "withdrawal.rejected")
      assert.strictEqual(rejectedOutbox.length, 1)
      assert.strictEqual(rejectedOutbox[0]?.aggregate_id, second.id)
      assert.strictEqual(rejectedOutbox[0]?.status, "pending")
      const rejectAudit = (
        yield* auditRows(db.sql, "m1", "finance.withdrawal_reject")
      ).filter((row) => row.result === "success")
      assert.strictEqual(rejectAudit.length, 1)
      assert.strictEqual(rejectAudit[0]?.object_id, second.id)

      const approveRejected = yield* finance
        .approveWithdrawal(platformAdmin, second.id, { note: null })
        .pipe(Effect.flip)
      assert.strictEqual(approveRejected._tag, "PolicyRejectedError")
      if (approveRejected._tag === "PolicyRejectedError") {
        assert.strictEqual(approveRejected.code, "withdrawal_rejected")
      }
      const rejectPaid = yield* finance
        .rejectWithdrawal(platformAdmin, first.id, { note: "late" })
        .pipe(Effect.flip)
      assert.strictEqual(rejectPaid._tag, "PolicyRejectedError")
      if (rejectPaid._tag === "PolicyRejectedError") {
        assert.strictEqual(rejectPaid.code, "withdrawal_paid")
      }

      yield* assertLedgerInvariants(db.sql, "m1")
    })
  )

  it.effect("keeps refunds outside merchant balance and defers settlements while receivable is negative", () =>
    Effect.gen(function*() {
      const dayA = dayStart("2026-12-24")
      const dayB = dayStart("2026-12-25")
      const dayC = dayStart("2026-12-26")
      yield* TestClock.setTime(dayA + 1000)
      const db = yield* PlatformDb
      const m1 = makeTenant("m1", "Merchant One")
      const contexts = merchantContexts(m1)
      yield* seedTenants(db.sql, [platformTenant, m1])
      yield* seedPaidOrder(db.sql, {
        tenantId: "m1",
        orderId: "order-refund",
        paymentId: "pay-refund",
        amountCents: 10000,
        commissionCents: 500,
        atMs: dayA + 1000
      })
      const recon = yield* ReconciliationService
      const finance = yield* FinanceService
      const refunds = yield* RefundService

      const dayARun = (yield* recon.runDaily(platformAdmin, "2026-12-24"))[0]
      if (dayARun === undefined) throw new Error("expected dayA run")
      assert.strictEqual(dayARun.status, "matched")
      const originalStatement = (
        yield* finance.listPlatformSettlements(platformAdmin, {
          status: undefined,
          tenantId: "m1"
        })
      )[0]
      if (originalStatement === undefined) throw new Error("expected statement")
      yield* finance.confirmSettlement(platformAdmin, originalStatement.id)
      const confirmedOriginal = (
        yield* finance.listPlatformSettlements(platformAdmin, {
          status: "confirmed",
          tenantId: "m1"
        })
      )[0]
      if (confirmedOriginal === undefined) throw new Error("expected confirmed statement")

      yield* TestClock.setTime(dayA + 7000)
      const withdrawal = yield* finance.requestWithdrawal(contexts.admin, {
        amountCents: 3000,
        idempotencyKey: "refund-withdraw-1"
      })
      yield* TestClock.setTime(dayA + 8000)
      yield* finance.approveWithdrawal(platformAdmin, withdrawal.id, { note: "paid" })

      yield* TestClock.setTime(dayB + 1000)
      const refundResult = yield* refunds.requestRefund(contexts.admin, "order-refund", {
        reason: "partial",
        amountCents: 2000,
        idempotencyKey: "refund-1"
      })
      assert.strictEqual(refundResult.refund.status, "succeeded")
      assert.strictEqual(refundResult.refund.amountCents, 2000)
      assert.strictEqual(refundResult.refund.commissionReversalCents, 100)
      assert.strictEqual(refundResult.refund.receivableReversalCents, 1900)
      assert.strictEqual(refundResult.order.refundedCents, 2000)
      assert.strictEqual(refundResult.order.refundedCommissionCents, 100)
      assert.strictEqual(refundResult.order.refundedReceivableCents, 1900)
      assert.strictEqual(refundResult.order.paidCents, 10000)

      const refundTxs = yield* ledgerTransactionsByKey(
        db.sql,
        "m1",
        `refund:${refundResult.refund.id}`
      )
      assert.strictEqual(refundTxs.length, 1)
      const refundTx = refundTxs[0]
      if (refundTx === undefined) throw new Error("expected refund transaction")
      assert.strictEqual(refundTx.kind, "refund")
      assert.strictEqual(refundTx.amount_cents, 2000)
      const refundEntries = yield* ledgerEntriesForTransaction(db.sql, "m1", refundTx.id)
      assert.strictEqual(refundEntries.length, 3)
      const commissionDebit = refundEntries.find(
        (entry) => entry.account === "platform_commission"
      )
      const receivableDebit = refundEntries.find(
        (entry) => entry.account === "merchant_receivable"
      )
      const refundCredit = refundEntries.find((entry) => entry.account === "refund")
      assert.strictEqual(commissionDebit?.direction, "debit")
      assert.strictEqual(commissionDebit?.amount_cents, 100)
      assert.strictEqual(receivableDebit?.direction, "debit")
      assert.strictEqual(receivableDebit?.amount_cents, 1900)
      assert.strictEqual(refundCredit?.direction, "credit")
      assert.strictEqual(refundCredit?.amount_cents, 2000)
      assert.isTrue(entriesBalanced(refundEntries.map(toDraft)))

      const afterRefundBalance = yield* finance.merchantBalance(contexts.admin)
      assert.deepStrictEqual(afterRefundBalance, {
        tenantId: "m1",
        receivableCents: -1900,
        balanceCents: 6500,
        pendingSettlementCents: 0,
        pendingWithdrawalCents: 0,
        availableCents: 6500
      })

      const statementsAfterRefund = yield* finance.listPlatformSettlements(platformAdmin, {
        status: undefined,
        tenantId: "m1"
      })
      assert.strictEqual(statementsAfterRefund.length, 1)
      assert.deepStrictEqual(statementsAfterRefund[0], confirmedOriginal)

      const dayBRuns = yield* recon.runDaily(platformAdmin, "2026-12-25")
      const dayBRun = dayBRuns[0]
      if (dayBRun === undefined) throw new Error("expected dayB run")
      assert.strictEqual(dayBRun.status, "matched")
      assert.strictEqual(dayBRun.exceptionCount, 0)
      assert.strictEqual(dayBRun.channelNetCents, -2000)
      assert.strictEqual(dayBRun.ledgerNetCents, -2000)
      assert.strictEqual(dayBRun.ordersNetCents, -2000)
      const statementsAfterDayB = yield* finance.listPlatformSettlements(platformAdmin, {
        status: undefined,
        tenantId: "m1"
      })
      assert.strictEqual(statementsAfterDayB.length, 1)
      assert.isTrue(
        statementsAfterDayB.every((item) => item.reconciliationRunId !== dayBRun.id)
      )
      assert.deepStrictEqual(statementsAfterDayB[0], confirmedOriginal)

      yield* TestClock.setTime(dayC + 1000)
      yield* seedPaidOrder(db.sql, {
        tenantId: "m1",
        orderId: "order-recovery",
        paymentId: "pay-recovery",
        amountCents: 5000,
        commissionCents: 250,
        atMs: dayC + 1000
      })
      const dayCRuns = yield* recon.runDaily(platformAdmin, "2026-12-26")
      const dayCRun = dayCRuns[0]
      if (dayCRun === undefined) throw new Error("expected dayC run")
      assert.strictEqual(dayCRun.status, "matched")
      const statementsAfterDayC = yield* finance.listPlatformSettlements(platformAdmin, {
        status: undefined,
        tenantId: "m1"
      })
      assert.strictEqual(statementsAfterDayC.length, 2)
      const recoveryStatement = statementsAfterDayC.find(
        (item) => item.reconciliationRunId === dayCRun.id
      )
      if (recoveryStatement === undefined) throw new Error("expected recovery statement")
      assert.strictEqual(recoveryStatement.businessDate, "2026-12-26")
      assert.strictEqual(recoveryStatement.amountCents, 2850)
      assert.strictEqual(recoveryStatement.status, "pending")
      const unchangedOriginal = statementsAfterDayC.find(
        (item) => item.id === originalStatement.id
      )
      assert.deepStrictEqual(unchangedOriginal, confirmedOriginal)

      const afterRecoveryBalance = yield* finance.merchantBalance(contexts.admin)
      assert.deepStrictEqual(afterRecoveryBalance, {
        tenantId: "m1",
        receivableCents: 2850,
        balanceCents: 6500,
        pendingSettlementCents: 2850,
        pendingWithdrawalCents: 0,
        availableCents: 6500
      })

      yield* assertLedgerInvariants(db.sql, "m1")
    })
  )

  it.effect("keeps ledger invariants across settlement, withdrawal and refund flows", () =>
    Effect.gen(function*() {
      const dayA = dayStart("2026-12-24")
      const dayB = dayStart("2026-12-25")
      const dayC = dayStart("2026-12-26")
      yield* TestClock.setTime(dayA + 1000)
      const db = yield* PlatformDb
      const m1 = makeTenant("m1", "Merchant One")
      const contexts = merchantContexts(m1)
      yield* seedTenants(db.sql, [platformTenant, m1])
      yield* seedPaidOrder(db.sql, {
        tenantId: "m1",
        orderId: "order-a",
        paymentId: "pay-a",
        amountCents: 10000,
        commissionCents: 500,
        atMs: dayA + 1000
      })
      const recon = yield* ReconciliationService
      const finance = yield* FinanceService
      const refunds = yield* RefundService
      yield* recon.runDaily(platformAdmin, "2026-12-24")
      const statement = (
        yield* finance.listPlatformSettlements(platformAdmin, {
          status: undefined,
          tenantId: "m1"
        })
      )[0]
      if (statement === undefined) throw new Error("expected statement")
      yield* finance.confirmSettlement(platformAdmin, statement.id)

      yield* TestClock.setTime(dayA + 7000)
      const paidWithdrawal = yield* finance.requestWithdrawal(contexts.admin, {
        amountCents: 3000,
        idempotencyKey: "inv-1"
      })
      yield* TestClock.setTime(dayA + 8000)
      yield* finance.approveWithdrawal(platformAdmin, paidWithdrawal.id, { note: "ok" })
      const rejectedWithdrawal = yield* finance.requestWithdrawal(contexts.admin, {
        amountCents: 1000,
        idempotencyKey: "inv-2"
      })
      yield* finance.rejectWithdrawal(platformAdmin, rejectedWithdrawal.id, { note: "no" })

      yield* TestClock.setTime(dayB + 1000)
      yield* refunds.requestRefund(contexts.admin, "order-a", {
        reason: "partial",
        amountCents: 2000,
        idempotencyKey: "inv-refund-1"
      })
      const dayBRun = (yield* recon.runDaily(platformAdmin, "2026-12-25"))[0]
      if (dayBRun === undefined) throw new Error("expected dayB run")
      assert.strictEqual(dayBRun.status, "matched")

      yield* TestClock.setTime(dayC + 1000)
      yield* seedPaidOrder(db.sql, {
        tenantId: "m1",
        orderId: "order-b",
        paymentId: "pay-b",
        amountCents: 5000,
        commissionCents: 250,
        atMs: dayC + 1000
      })
      const dayCRun = (yield* recon.runDaily(platformAdmin, "2026-12-26"))[0]
      if (dayCRun === undefined) throw new Error("expected dayC run")
      assert.strictEqual(dayCRun.status, "matched")

      const entries = yield* loadLedgerEntries(db.sql, "m1")
      const transactions = yield* loadLedgerTransactions(db.sql, "m1")
      assert.strictEqual(transactions.length, 5)
      assert.deepStrictEqual(
        transactions.map((transaction) => transaction.kind).sort(),
        ["payment", "payment", "refund", "settlement", "withdrawal"]
      )
      for (const transaction of transactions) {
        const txEntries = entries.filter((entry) => entry.transaction_id === transaction.id)
        assert.isTrue(entriesBalanced(txEntries.map(toDraft)))
      }
      const drafts = entries.map(toDraft)
      assert.isTrue(ledgerInvariantsHold(drafts))
      const balances = balancesFromEntries(drafts)
      assert.strictEqual(balances.userPayment, 15000)
      assert.strictEqual(balances.platformCommission, -650)
      assert.strictEqual(balances.merchantReceivable, -2850)
      assert.strictEqual(balances.merchantBalance, -6500)
      assert.strictEqual(balances.merchantPayout, -3000)
      assert.strictEqual(balances.refund, -2000)
      assert.strictEqual(creditBalance(balances.merchantBalance), 6500)
      assert.strictEqual(creditBalance(balances.merchantPayout), 3000)

      yield* assertLedgerInvariants(db.sql, "m1")
    })
  )

  it.effect("enforces content admin RBAC, validation and audit logging", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(dayStart("2026-12-24") + 1000)
      const db = yield* PlatformDb
      const m1 = makeTenant("m1", "Merchant One")
      const contexts = merchantContexts(m1)
      yield* seedTenants(db.sql, [platformTenant, m1])
      yield* db.sql`
        INSERT INTO products (
          id, tenant_id, title, description, status, review_note, category_id,
          idempotency_key, created_at_ms, updated_at_ms
        ) VALUES
          ('prod-approved-a', 'm1', 'Approved A', 'Desc A', 'approved', NULL, 'cat-general-default', 'ik-prod-a', 1, 1),
          ('prod-approved-b', 'm1', 'Approved B', 'Desc B', 'approved', NULL, 'cat-general-default', 'ik-prod-b', 1, 1),
          ('prod-draft-c', 'm1', 'Draft C', 'Desc C', 'draft', NULL, 'cat-general-default', 'ik-prod-c', 1, 1)
      `
      const admin = yield* StorefrontAdminService

      const supportCategories = yield* admin.listCategories(platformSupport)
      assert.isTrue(supportCategories.some((category) => category.id === "cat-general-default"))
      const supportBanners = yield* admin.listBanners(platformSupport)
      assert.strictEqual(supportBanners.length, 0)
      const supportSlots = yield* admin.listRecommendationSlots(platformSupport)
      assert.strictEqual(supportSlots.length, 0)
      const supportSections = yield* admin.listActivitySections(platformSupport)
      assert.strictEqual(supportSections.length, 0)

      const supportForbidden: ReadonlyArray<Effect.Effect<unknown, AppError>> = [
        admin.createCategory(platformSupport, {
          parentId: null,
          slug: "blocked-cat",
          name: "Blocked",
          sort: 0,
          active: true
        }),
        admin.updateCategory(platformSupport, "cat-general-default", { name: "Blocked" }),
        admin.deleteCategory(platformSupport, "cat-general-default"),
        admin.createBanner(platformSupport, {
          title: "Blocked",
          imageUrl: "/img/blocked.png",
          linkType: "none",
          linkTarget: null,
          sort: 0,
          active: true,
          startAtMs: null,
          endAtMs: null
        }),
        admin.updateBanner(platformSupport, "banner-missing", { title: "Blocked" }),
        admin.deleteBanner(platformSupport, "banner-missing"),
        admin.createRecommendationSlot(platformSupport, {
          key: "blocked",
          title: "Blocked",
          sort: 0,
          active: true,
          productIds: []
        }),
        admin.updateRecommendationSlot(platformSupport, "slot-missing", { title: "Blocked" }),
        admin.deleteRecommendationSlot(platformSupport, "slot-missing"),
        admin.createActivitySection(platformSupport, {
          title: "Blocked",
          tag: "blocked",
          description: "Blocked",
          sort: 0,
          active: true,
          startAtMs: null,
          endAtMs: null,
          productIds: []
        }),
        admin.updateActivitySection(platformSupport, "section-missing", { title: "Blocked" }),
        admin.deleteActivitySection(platformSupport, "section-missing")
      ]
      const supportErrors = yield* Effect.forEach(supportForbidden, (effect) => Effect.flip(effect))
      for (const error of supportErrors) {
        assert.strictEqual(error._tag, "ForbiddenError")
      }

      const merchantListDenied = yield* admin.listCategories(contexts.admin).pipe(Effect.flip)
      assert.strictEqual(merchantListDenied._tag, "ForbiddenError")
      const merchantCreateDenied = yield* admin
        .createCategory(contexts.admin, {
          parentId: null,
          slug: "merchant-cat",
          name: "Merchant",
          sort: 0,
          active: true
        })
        .pipe(Effect.flip)
      assert.strictEqual(merchantCreateDenied._tag, "ForbiddenError")
      const customerListDenied = yield* admin.listBanners(contexts.customer).pipe(Effect.flip)
      assert.strictEqual(customerListDenied._tag, "ForbiddenError")
      const customerCreateDenied = yield* admin
        .createRecommendationSlot(contexts.customer, {
          key: "customer-slot",
          title: "Customer",
          sort: 0,
          active: true,
          productIds: []
        })
        .pipe(Effect.flip)
      assert.strictEqual(customerCreateDenied._tag, "ForbiddenError")

      const root = yield* admin.createCategory(platformAdmin, {
        parentId: null,
        slug: "electronics",
        name: "  Electronics  ",
        sort: 1,
        active: true
      })
      assert.strictEqual(root.parentId, null)
      assert.strictEqual(root.slug, "electronics")
      assert.strictEqual(root.name, "Electronics")
      assert.strictEqual(root.sort, 1)
      assert.isTrue(root.active)
      const child = yield* admin.createCategory(platformAdmin, {
        parentId: root.id,
        slug: "phones",
        name: "Phones",
        sort: 2,
        active: true
      })
      assert.strictEqual(child.parentId, root.id)
      const home = yield* admin.createCategory(platformAdmin, {
        parentId: null,
        slug: "home",
        name: "Home",
        sort: 3,
        active: true
      })

      const grandChild = yield* admin
        .createCategory(platformAdmin, {
          parentId: child.id,
          slug: "smart",
          name: "Smart",
          sort: 0,
          active: true
        })
        .pipe(Effect.flip)
      assert.strictEqual(grandChild._tag, "ValidationError")
      const missingParent = yield* admin
        .createCategory(platformAdmin, {
          parentId: "cat-missing",
          slug: "orphan",
          name: "Orphan",
          sort: 0,
          active: true
        })
        .pipe(Effect.flip)
      assert.strictEqual(missingParent._tag, "ValidationError")
      const duplicateSlug = yield* admin
        .createCategory(platformAdmin, {
          parentId: null,
          slug: "electronics",
          name: "Duplicate",
          sort: 0,
          active: true
        })
        .pipe(Effect.flip)
      assert.strictEqual(duplicateSlug._tag, "ConflictError")
      const badSlug = yield* admin
        .createCategory(platformAdmin, {
          parentId: null,
          slug: "Bad Slug",
          name: "Bad",
          sort: 0,
          active: true
        })
        .pipe(Effect.flip)
      assert.strictEqual(badSlug._tag, "ValidationError")
      const blankName = yield* admin
        .createCategory(platformAdmin, {
          parentId: null,
          slug: "blank-name",
          name: "   ",
          sort: 0,
          active: true
        })
        .pipe(Effect.flip)
      assert.strictEqual(blankName._tag, "ValidationError")

      const updatedRoot = yield* admin.updateCategory(platformAdmin, root.id, {
        name: "Devices",
        sort: 5,
        active: false
      })
      assert.strictEqual(updatedRoot.name, "Devices")
      assert.strictEqual(updatedRoot.slug, "electronics")
      assert.strictEqual(updatedRoot.sort, 5)
      assert.isFalse(updatedRoot.active)
      const duplicateUpdate = yield* admin
        .updateCategory(platformAdmin, home.id, { slug: "electronics" })
        .pipe(Effect.flip)
      assert.strictEqual(duplicateUpdate._tag, "ConflictError")
      const missingUpdate = yield* admin
        .updateCategory(platformAdmin, "cat-missing", { name: "Missing" })
        .pipe(Effect.flip)
      assert.strictEqual(missingUpdate._tag, "NotFoundError")

      const listAfterUpdate = yield* admin.listCategories(platformAdmin)
      assert.strictEqual(listAfterUpdate.find((item) => item.id === root.id)?.name, "Devices")
      assert.strictEqual(listAfterUpdate.find((item) => item.id === child.id)?.slug, "phones")

      const deleteWithChild = yield* admin.deleteCategory(platformAdmin, root.id).pipe(Effect.flip)
      assert.strictEqual(deleteWithChild._tag, "ConflictError")
      const deleteWithProduct = yield* admin
        .deleteCategory(platformAdmin, "cat-general-default")
        .pipe(Effect.flip)
      assert.strictEqual(deleteWithProduct._tag, "ConflictError")
      yield* admin.deleteCategory(platformAdmin, child.id)
      const listAfterDelete = yield* admin.listCategories(platformAdmin)
      assert.isUndefined(listAfterDelete.find((item) => item.id === child.id))
      const deleteMissing = yield* admin.deleteCategory(platformAdmin, child.id).pipe(Effect.flip)
      assert.strictEqual(deleteMissing._tag, "NotFoundError")

      const categoryCreateAudit = (
        yield* auditRows(db.sql, "platform", "storefront.category_create")
      ).filter((row) => row.result === "success")
      assert.isTrue(categoryCreateAudit.some((row) => row.object_id === root.id))
      const categoryUpdateAudit = (
        yield* auditRows(db.sql, "platform", "storefront.category_update")
      ).filter((row) => row.result === "success")
      assert.isTrue(categoryUpdateAudit.some((row) => row.object_id === root.id))
      const categoryDeleteAudit = (
        yield* auditRows(db.sql, "platform", "storefront.category_delete")
      ).filter((row) => row.result === "success")
      assert.isTrue(categoryDeleteAudit.some((row) => row.object_id === child.id))

      const invalidBannerInputs: ReadonlyArray<{
        readonly title: string
        readonly imageUrl: string
        readonly linkType: "none" | "category" | "product" | "shop" | "search"
        readonly linkTarget: string | null
        readonly startAtMs: number | null
        readonly endAtMs: number | null
      }> = [
        { title: "   ", imageUrl: "/img/1.png", linkType: "none", linkTarget: null, startAtMs: null, endAtMs: null },
        { title: "Bad", imageUrl: "ftp://img/1.png", linkType: "none", linkTarget: null, startAtMs: null, endAtMs: null },
        { title: "Bad", imageUrl: "/img/1.png", linkType: "none", linkTarget: "electronics", startAtMs: null, endAtMs: null },
        { title: "Bad", imageUrl: "/img/1.png", linkType: "category", linkTarget: "   ", startAtMs: null, endAtMs: null },
        { title: "Bad", imageUrl: "/img/1.png", linkType: "none", linkTarget: null, startAtMs: 2000, endAtMs: 2000 },
        { title: "Bad", imageUrl: "/img/1.png", linkType: "none", linkTarget: null, startAtMs: -1, endAtMs: null }
      ]
      for (const input of invalidBannerInputs) {
        const error = yield* admin
          .createBanner(platformAdmin, { ...input, sort: 0, active: true })
          .pipe(Effect.flip)
        assert.strictEqual(error._tag, "ValidationError")
      }

      const banner = yield* admin.createBanner(platformAdmin, {
        title: "  Summer Sale  ",
        imageUrl: " https://cdn.example/banner.png ",
        linkType: "category",
        linkTarget: " electronics ",
        sort: 1,
        active: true,
        startAtMs: 1000,
        endAtMs: 2000
      })
      assert.strictEqual(banner.title, "Summer Sale")
      assert.strictEqual(banner.imageUrl, "https://cdn.example/banner.png")
      assert.strictEqual(banner.linkType, "category")
      assert.strictEqual(banner.linkTarget, "electronics")
      assert.strictEqual(banner.sort, 1)
      assert.isTrue(banner.active)
      assert.strictEqual(banner.startAtMs, 1000)
      assert.strictEqual(banner.endAtMs, 2000)
      const secondBanner = yield* admin.createBanner(platformAdmin, {
        title: "No Link",
        imageUrl: "/static/no-link.png",
        linkType: "none",
        linkTarget: null,
        sort: 0,
        active: false,
        startAtMs: null,
        endAtMs: null
      })
      assert.isNull(secondBanner.linkTarget)
      const banners = yield* admin.listBanners(platformAdmin)
      assert.deepStrictEqual(banners.map((item) => item.id), [secondBanner.id, banner.id])

      const updatedBanner = yield* admin.updateBanner(platformAdmin, banner.id, {
        title: "Winter Sale",
        active: false,
        endAtMs: 3000
      })
      assert.strictEqual(updatedBanner.title, "Winter Sale")
      assert.isFalse(updatedBanner.active)
      assert.strictEqual(updatedBanner.endAtMs, 3000)
      assert.strictEqual(updatedBanner.startAtMs, 1000)
      assert.strictEqual(updatedBanner.linkTarget, "electronics")
      const badBannerUpdate = yield* admin
        .updateBanner(platformAdmin, banner.id, { startAtMs: 5000, endAtMs: 4000 })
        .pipe(Effect.flip)
      assert.strictEqual(badBannerUpdate._tag, "ValidationError")
      const missingBannerUpdate = yield* admin
        .updateBanner(platformAdmin, "banner-missing", { title: "Missing" })
        .pipe(Effect.flip)
      assert.strictEqual(missingBannerUpdate._tag, "NotFoundError")
      yield* admin.deleteBanner(platformAdmin, secondBanner.id)
      const listAfterBannerDelete = yield* admin.listBanners(platformAdmin)
      assert.deepStrictEqual(listAfterBannerDelete.map((item) => item.id), [banner.id])
      const bannerDeleteMissing = yield* admin
        .deleteBanner(platformAdmin, secondBanner.id)
        .pipe(Effect.flip)
      assert.strictEqual(bannerDeleteMissing._tag, "NotFoundError")

      const bannerCreateAudit = (
        yield* auditRows(db.sql, "platform", "storefront.banner_create")
      ).filter((row) => row.result === "success")
      assert.isTrue(bannerCreateAudit.some((row) => row.object_id === banner.id))
      const bannerUpdateAudit = (
        yield* auditRows(db.sql, "platform", "storefront.banner_update")
      ).filter((row) => row.result === "success")
      assert.isTrue(bannerUpdateAudit.some((row) => row.object_id === banner.id))
      const bannerDeleteAudit = (
        yield* auditRows(db.sql, "platform", "storefront.banner_delete")
      ).filter((row) => row.result === "success")
      assert.isTrue(bannerDeleteAudit.some((row) => row.object_id === secondBanner.id))

      const invalidSlotKey = yield* admin
        .createRecommendationSlot(platformAdmin, {
          key: "Bad Key",
          title: "Bad",
          sort: 0,
          active: true,
          productIds: []
        })
        .pipe(Effect.flip)
      assert.strictEqual(invalidSlotKey._tag, "ValidationError")
      const invalidSlotTitle = yield* admin
        .createRecommendationSlot(platformAdmin, {
          key: "valid-key",
          title: "   ",
          sort: 0,
          active: true,
          productIds: []
        })
        .pipe(Effect.flip)
      assert.strictEqual(invalidSlotTitle._tag, "ValidationError")
      const invalidSlotProduct = yield* admin
        .createRecommendationSlot(platformAdmin, {
          key: "valid-key",
          title: "Valid",
          sort: 0,
          active: true,
          productIds: ["prod-draft-c"]
        })
        .pipe(Effect.flip)
      assert.strictEqual(invalidSlotProduct._tag, "ValidationError")
      const missingSlotProduct = yield* admin
        .createRecommendationSlot(platformAdmin, {
          key: "valid-key",
          title: "Valid",
          sort: 0,
          active: true,
          productIds: ["prod-missing"]
        })
        .pipe(Effect.flip)
      assert.strictEqual(missingSlotProduct._tag, "ValidationError")

      const slot = yield* admin.createRecommendationSlot(platformAdmin, {
        key: "featured",
        title: "  Featured  ",
        sort: 1,
        active: true,
        productIds: ["prod-approved-a", "prod-approved-b", "prod-approved-a"]
      })
      assert.strictEqual(slot.slot.key, "featured")
      assert.strictEqual(slot.slot.title, "Featured")
      assert.deepStrictEqual(
        slot.items.map((item) => ({ productId: item.productId, sort: item.sort })),
        [
          { productId: "prod-approved-a", sort: 0 },
          { productId: "prod-approved-b", sort: 1 }
        ]
      )
      const duplicateSlot = yield* admin
        .createRecommendationSlot(platformAdmin, {
          key: "featured",
          title: "Duplicate",
          sort: 0,
          active: true,
          productIds: []
        })
        .pipe(Effect.flip)
      assert.strictEqual(duplicateSlot._tag, "ConflictError")
      const secondSlot = yield* admin.createRecommendationSlot(platformAdmin, {
        key: "secondary",
        title: "Secondary",
        sort: 2,
        active: true,
        productIds: ["prod-approved-b"]
      })
      const listedSlots = yield* admin.listRecommendationSlots(platformAdmin)
      assert.strictEqual(listedSlots.length, 2)
      assert.deepStrictEqual(
        listedSlots.find((view) => view.slot.id === slot.slot.id)?.items.map(
          (item) => item.productId
        ),
        ["prod-approved-a", "prod-approved-b"]
      )

      const updatedSlot = yield* admin.updateRecommendationSlot(platformAdmin, slot.slot.id, {
        title: "Top Picks",
        sort: 3,
        productIds: ["prod-approved-b", "prod-approved-b"]
      })
      assert.strictEqual(updatedSlot.slot.title, "Top Picks")
      assert.strictEqual(updatedSlot.slot.sort, 3)
      assert.isTrue(updatedSlot.slot.active)
      assert.deepStrictEqual(
        updatedSlot.items.map((item) => item.productId),
        ["prod-approved-b"]
      )
      const duplicateKeyUpdate = yield* admin
        .updateRecommendationSlot(platformAdmin, secondSlot.slot.id, { key: "featured" })
        .pipe(Effect.flip)
      assert.strictEqual(duplicateKeyUpdate._tag, "ConflictError")
      const unapprovedSlotUpdate = yield* admin
        .updateRecommendationSlot(platformAdmin, slot.slot.id, { productIds: ["prod-draft-c"] })
        .pipe(Effect.flip)
      assert.strictEqual(unapprovedSlotUpdate._tag, "ValidationError")
      const missingSlotUpdate = yield* admin
        .updateRecommendationSlot(platformAdmin, "slot-missing", { title: "Missing" })
        .pipe(Effect.flip)
      assert.strictEqual(missingSlotUpdate._tag, "NotFoundError")
      yield* admin.deleteRecommendationSlot(platformAdmin, secondSlot.slot.id)
      const listAfterSlotDelete = yield* admin.listRecommendationSlots(platformAdmin)
      assert.deepStrictEqual(
        listAfterSlotDelete.map((view) => view.slot.id),
        [slot.slot.id]
      )
      const slotDeleteMissing = yield* admin
        .deleteRecommendationSlot(platformAdmin, secondSlot.slot.id)
        .pipe(Effect.flip)
      assert.strictEqual(slotDeleteMissing._tag, "NotFoundError")

      const slotCreateAudit = (
        yield* auditRows(db.sql, "platform", "storefront.recommendation_slot_create")
      ).filter((row) => row.result === "success")
      assert.isTrue(slotCreateAudit.some((row) => row.object_id === slot.slot.id))
      const slotUpdateAudit = (
        yield* auditRows(db.sql, "platform", "storefront.recommendation_slot_update")
      ).filter((row) => row.result === "success")
      assert.isTrue(slotUpdateAudit.some((row) => row.object_id === slot.slot.id))
      const slotDeleteAudit = (
        yield* auditRows(db.sql, "platform", "storefront.recommendation_slot_delete")
      ).filter((row) => row.result === "success")
      assert.isTrue(slotDeleteAudit.some((row) => row.object_id === secondSlot.slot.id))

      const invalidSectionTitle = yield* admin
        .createActivitySection(platformAdmin, {
          title: "   ",
          tag: "sale",
          description: "Desc",
          sort: 0,
          active: true,
          startAtMs: null,
          endAtMs: null,
          productIds: []
        })
        .pipe(Effect.flip)
      assert.strictEqual(invalidSectionTitle._tag, "ValidationError")
      const invalidSectionTag = yield* admin
        .createActivitySection(platformAdmin, {
          title: "Sale",
          tag: "   ",
          description: "Desc",
          sort: 0,
          active: true,
          startAtMs: null,
          endAtMs: null,
          productIds: []
        })
        .pipe(Effect.flip)
      assert.strictEqual(invalidSectionTag._tag, "ValidationError")
      const invalidSectionDescription = yield* admin
        .createActivitySection(platformAdmin, {
          title: "Sale",
          tag: "sale",
          description: "   ",
          sort: 0,
          active: true,
          startAtMs: null,
          endAtMs: null,
          productIds: []
        })
        .pipe(Effect.flip)
      assert.strictEqual(invalidSectionDescription._tag, "ValidationError")
      const invalidSectionWindow = yield* admin
        .createActivitySection(platformAdmin, {
          title: "Sale",
          tag: "sale",
          description: "Desc",
          sort: 0,
          active: true,
          startAtMs: 3000,
          endAtMs: 3000,
          productIds: []
        })
        .pipe(Effect.flip)
      assert.strictEqual(invalidSectionWindow._tag, "ValidationError")
      const invalidSectionProduct = yield* admin
        .createActivitySection(platformAdmin, {
          title: "Sale",
          tag: "sale",
          description: "Desc",
          sort: 0,
          active: true,
          startAtMs: null,
          endAtMs: null,
          productIds: ["prod-draft-c"]
        })
        .pipe(Effect.flip)
      assert.strictEqual(invalidSectionProduct._tag, "ValidationError")

      const section = yield* admin.createActivitySection(platformAdmin, {
        title: "  Flash Sale  ",
        tag: "  flash  ",
        description: "  Deals  ",
        sort: 1,
        active: true,
        startAtMs: 1000,
        endAtMs: 2000,
        productIds: ["prod-approved-a", "prod-approved-a", "prod-approved-b"]
      })
      assert.strictEqual(section.section.title, "Flash Sale")
      assert.strictEqual(section.section.tag, "flash")
      assert.strictEqual(section.section.description, "Deals")
      assert.strictEqual(section.section.sort, 1)
      assert.isTrue(section.section.active)
      assert.strictEqual(section.section.startAtMs, 1000)
      assert.strictEqual(section.section.endAtMs, 2000)
      assert.deepStrictEqual(
        section.items.map((item) => ({ productId: item.productId, sort: item.sort })),
        [
          { productId: "prod-approved-a", sort: 0 },
          { productId: "prod-approved-b", sort: 1 }
        ]
      )
      const listedSections = yield* admin.listActivitySections(platformAdmin)
      assert.strictEqual(listedSections.length, 1)
      assert.deepStrictEqual(
        listedSections[0]?.items.map((item) => item.productId),
        ["prod-approved-a", "prod-approved-b"]
      )

      const updatedSection = yield* admin.updateActivitySection(platformAdmin, section.section.id, {
        title: "Big Sale",
        sort: 3,
        active: false,
        productIds: ["prod-approved-b"]
      })
      assert.strictEqual(updatedSection.section.title, "Big Sale")
      assert.strictEqual(updatedSection.section.sort, 3)
      assert.isFalse(updatedSection.section.active)
      assert.strictEqual(updatedSection.section.startAtMs, 1000)
      assert.strictEqual(updatedSection.section.endAtMs, 2000)
      assert.deepStrictEqual(
        updatedSection.items.map((item) => item.productId),
        ["prod-approved-b"]
      )
      const badSectionUpdate = yield* admin
        .updateActivitySection(platformAdmin, section.section.id, {
          startAtMs: 4000,
          endAtMs: 3000
        })
        .pipe(Effect.flip)
      assert.strictEqual(badSectionUpdate._tag, "ValidationError")
      const badSectionProduct = yield* admin
        .updateActivitySection(platformAdmin, section.section.id, {
          productIds: ["prod-draft-c"]
        })
        .pipe(Effect.flip)
      assert.strictEqual(badSectionProduct._tag, "ValidationError")
      const missingSectionUpdate = yield* admin
        .updateActivitySection(platformAdmin, "section-missing", { title: "Missing" })
        .pipe(Effect.flip)
      assert.strictEqual(missingSectionUpdate._tag, "NotFoundError")
      yield* admin.deleteActivitySection(platformAdmin, section.section.id)
      const listAfterSectionDelete = yield* admin.listActivitySections(platformAdmin)
      assert.strictEqual(listAfterSectionDelete.length, 0)
      const sectionDeleteMissing = yield* admin
        .deleteActivitySection(platformAdmin, section.section.id)
        .pipe(Effect.flip)
      assert.strictEqual(sectionDeleteMissing._tag, "NotFoundError")

      const sectionCreateAudit = (
        yield* auditRows(db.sql, "platform", "storefront.activity_section_create")
      ).filter((row) => row.result === "success")
      assert.isTrue(sectionCreateAudit.some((row) => row.object_id === section.section.id))
      const sectionUpdateAudit = (
        yield* auditRows(db.sql, "platform", "storefront.activity_section_update")
      ).filter((row) => row.result === "success")
      assert.isTrue(sectionUpdateAudit.some((row) => row.object_id === section.section.id))
      const sectionDeleteAudit = (
        yield* auditRows(db.sql, "platform", "storefront.activity_section_delete")
      ).filter((row) => row.result === "success")
      assert.isTrue(sectionDeleteAudit.some((row) => row.object_id === section.section.id))
    })
  )

  it.effect("manages merchant shop profiles lazily with tenant isolation and role checks", () =>
    Effect.gen(function*() {
      const dayA = dayStart("2026-12-24")
      yield* TestClock.setTime(dayA + 1000)
      const db = yield* PlatformDb
      const m1 = makeTenant("m1", "Merchant One")
      const m2 = makeTenant("m2", "Merchant Two")
      const m3 = makeTenant("m3", "Suspended Merchant", "suspended")
      const m4 = makeTenant("m4", "Pending Merchant", "pending")
      const contexts1 = merchantContexts(m1)
      const contexts2 = merchantContexts(m2)
      const contexts3 = merchantContexts(m3)
      const contexts4 = merchantContexts(m4)
      yield* seedTenants(db.sql, [platformTenant, m1, m2, m3, m4])
      const profiles = yield* ShopProfileService

      const lazyProfile = yield* profiles.getMerchantProfile(contexts1.admin)
      assert.deepStrictEqual(lazyProfile, {
        tenantId: "m1",
        displayName: "Merchant One",
        logoUrl: null,
        announcement: null,
        updatedBy: "m1-admin",
        updatedAtMs: dayA + 1000
      })
      const supportRead = yield* profiles.getMerchantProfile(contexts1.support)
      assert.deepStrictEqual(supportRead, lazyProfile)
      const platformReadOnPlatform = yield* profiles
        .getMerchantProfile(platformAdmin)
        .pipe(Effect.flip)
      assert.strictEqual(platformReadOnPlatform._tag, "ForbiddenError")
      const platformReadOnMerchant = yield* profiles
        .getMerchantProfile(ctxFor(m1, ["platform_admin"], "platform-admin", "platform"))
        .pipe(Effect.flip)
      assert.strictEqual(platformReadOnMerchant._tag, "ForbiddenError")
      const crossTenantRead = yield* profiles
        .getMerchantProfile(ctxFor(m1, ["merchant_admin"], "m2-admin", "m2"))
        .pipe(Effect.flip)
      assert.strictEqual(crossTenantRead._tag, "ForbiddenError")

      const secondProfile = yield* profiles.getMerchantProfile(contexts2.admin)
      assert.strictEqual(secondProfile.tenantId, "m2")
      assert.strictEqual(secondProfile.displayName, "Merchant Two")
      assert.strictEqual(secondProfile.updatedBy, "m2-admin")
      const m1Still = yield* profiles.getMerchantProfile(contexts1.admin)
      assert.deepStrictEqual(m1Still, lazyProfile)

      const supportUpdate = yield* profiles
        .updateMerchantProfile(contexts1.support, {
          displayName: "Blocked",
          logoUrl: null,
          announcement: null
        })
        .pipe(Effect.flip)
      assert.strictEqual(supportUpdate._tag, "ForbiddenError")
      const customerUpdate = yield* profiles
        .updateMerchantProfile(contexts1.customer, {
          displayName: "Blocked",
          logoUrl: null,
          announcement: null
        })
        .pipe(Effect.flip)
      assert.strictEqual(customerUpdate._tag, "ForbiddenError")
      const platformUpdate = yield* profiles
        .updateMerchantProfile(ctxFor(m1, ["platform_admin"], "platform-admin", "platform"), {
          displayName: "Blocked",
          logoUrl: null,
          announcement: null
        })
        .pipe(Effect.flip)
      assert.strictEqual(platformUpdate._tag, "ForbiddenError")
      const crossTenantUpdate = yield* profiles
        .updateMerchantProfile(ctxFor(m1, ["merchant_admin"], "m2-admin", "m2"), {
          displayName: "Blocked",
          logoUrl: null,
          announcement: null
        })
        .pipe(Effect.flip)
      assert.strictEqual(crossTenantUpdate._tag, "ForbiddenError")

      const blankDisplay = yield* profiles
        .updateMerchantProfile(contexts1.admin, {
          displayName: "   ",
          logoUrl: null,
          announcement: null
        })
        .pipe(Effect.flip)
      assert.strictEqual(blankDisplay._tag, "ValidationError")
      const blankLogo = yield* profiles
        .updateMerchantProfile(contexts1.admin, {
          displayName: "Shop",
          logoUrl: "   ",
          announcement: null
        })
        .pipe(Effect.flip)
      assert.strictEqual(blankLogo._tag, "ValidationError")
      const badLogo = yield* profiles
        .updateMerchantProfile(contexts1.admin, {
          displayName: "Shop",
          logoUrl: "ftp://cdn.example/logo.png",
          announcement: null
        })
        .pipe(Effect.flip)
      assert.strictEqual(badLogo._tag, "ValidationError")

      yield* TestClock.setTime(dayA + 5000)
      const updated = yield* profiles.updateMerchantProfile(contexts1.admin, {
        displayName: "  My Shop  ",
        logoUrl: " https://cdn.example/logo.png ",
        announcement: "  Sale today  "
      })
      assert.deepStrictEqual(updated, {
        tenantId: "m1",
        displayName: "My Shop",
        logoUrl: "https://cdn.example/logo.png",
        announcement: "Sale today",
        updatedBy: "m1-admin",
        updatedAtMs: dayA + 5000
      })
      const reloaded = yield* profiles.getMerchantProfile(contexts1.admin)
      assert.deepStrictEqual(reloaded, updated)

      yield* TestClock.setTime(dayA + 6000)
      const cleared = yield* profiles.updateMerchantProfile(contexts1.admin, {
        displayName: "My Shop",
        logoUrl: null,
        announcement: "   "
      })
      assert.deepStrictEqual(cleared, {
        tenantId: "m1",
        displayName: "My Shop",
        logoUrl: null,
        announcement: null,
        updatedBy: "m1-admin",
        updatedAtMs: dayA + 6000
      })

      const suspendedRead = yield* profiles
        .getMerchantProfile(contexts3.admin)
        .pipe(Effect.flip)
      assert.strictEqual(suspendedRead._tag, "ForbiddenError")
      const suspendedUpdate = yield* profiles
        .updateMerchantProfile(contexts3.admin, {
          displayName: "Blocked",
          logoUrl: null,
          announcement: null
        })
        .pipe(Effect.flip)
      assert.strictEqual(suspendedUpdate._tag, "ForbiddenError")
      const pendingRead = yield* profiles.getMerchantProfile(contexts4.admin).pipe(Effect.flip)
      assert.strictEqual(pendingRead._tag, "ForbiddenError")

      const m2After = yield* profiles.getMerchantProfile(contexts2.admin)
      assert.strictEqual(m2After.tenantId, "m2")
      assert.strictEqual(m2After.displayName, "Merchant Two")
      assert.strictEqual(m2After.updatedBy, "m2-admin")
      assert.strictEqual(m2After.updatedAtMs, dayA + 1000)

      const audit = (
        yield* auditRows(db.sql, "m1", "shop.profile_update")
      ).filter((row) => row.result === "success")
      assert.strictEqual(audit.length, 2)
      assert.isTrue(audit.every((row) => row.object_type === "shop_profile"))
      assert.isTrue(audit.every((row) => row.object_id === "m1"))
      assert.isTrue(audit.every((row) => row.actor_id === "m1-admin"))
    })
  )
})
