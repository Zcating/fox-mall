import { assert, layer } from "@effect/vitest"
import { Clock, Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { AuditServiceLive } from "../src/application/audit.ts"
import { ConfigServiceLive } from "../src/application/configService.ts"
import { FinanceService } from "../src/application/finance.ts"
import { TenantDirectory } from "../src/application/identity.ts"
import { OutboxConsumer, OutboxService } from "../src/application/outboxService.ts"
import { OutboxServiceLayer } from "../src/infra/core.ts"
import { OutboxRepo, PlatformTx, TenantTx } from "../src/application/ports.ts"
import { ReconciliationService } from "../src/application/reconciliation.ts"
import { parseBusinessDate } from "../src/domain/config.ts"
import { PaymentError } from "../src/domain/errors.ts"
import type { RequestContext, Role, Tenant } from "../src/domain/identity.ts"
import { PlatformDb } from "../src/infra/db/Database.ts"
import { ReconciliationLive } from "../src/infra/reconciliation.ts"
import { TestCoreBaseLive } from "./support/testLayers.ts"

const merchantT1: Tenant = {
  id: "t1",
  slug: "t1",
  name: "Tenant One",
  kind: "merchant",
  status: "active",
  createdAtMs: 1
}

const merchantT2: Tenant = {
  id: "t2",
  slug: "t2",
  name: "Tenant Two",
  kind: "merchant",
  status: "active",
  createdAtMs: 1
}

const platformTenant: Tenant = {
  id: "platform",
  slug: "platform",
  name: "Platform",
  kind: "platform",
  status: "active",
  createdAtMs: 1
}

const ctxFor = (tenant: Tenant, roles: ReadonlyArray<Role>, userId: string): RequestContext => ({
  actor: {
    userId,
    tenantId: tenant.id,
    email: `${userId}@test.local`,
    name: userId,
    roles
  },
  tenant,
  requestId: `req-${userId}-${tenant.id}`
})

const platformAdmin = ctxFor(platformTenant, ["platform_admin"], "platform-admin")
const platformSupport = ctxFor(platformTenant, ["platform_support"], "platform-support")
const t1Admin = ctxFor(merchantT1, ["merchant_admin"], "t1-admin")
const t1Support = ctxFor(merchantT1, ["merchant_support"], "t1-support")
const t1Customer = ctxFor(merchantT1, ["customer"], "t1-customer")
const t2Admin = ctxFor(merchantT2, ["merchant_admin"], "t2-admin")

const TenantDirectoryMock = Layer.mock(TenantDirectory, {
  listActiveMerchants: () => Effect.succeed([merchantT1])
})

const FinanceServiceMock = Layer.mock(FinanceService, {
  issueSettlementForRun: () => Effect.succeed(undefined)
})

const TestCoreFixed = Layer.mergeAll(
  AuditServiceLive,
  ConfigServiceLive.pipe(Layer.provide(AuditServiceLive))
).pipe(Layer.provideMerge(TestCoreBaseLive), Layer.orDie)

const ReconciliationTestLayer = ReconciliationLive.pipe(
  Layer.provideMerge(TestCoreFixed),
  Layer.provideMerge(TenantDirectoryMock),
  Layer.provideMerge(FinanceServiceMock),
  Layer.orDie
)

const FailingConsumer = Layer.mock(OutboxConsumer, {
  handle: () => Effect.fail(new PaymentError({ message: "provider down" }))
})

const OutboxTestLayer = OutboxServiceLayer.pipe(
  Layer.provideMerge(FailingConsumer),
  Layer.provideMerge(ReconciliationTestLayer)
)

const dayStart = (date: string): number => {
  const range = parseBusinessDate(date)
  if (range === undefined) {
    throw new Error(`invalid test date ${date}`)
  }
  return range.startMs
}

const seedAll = (tenantId: string, atMs: number) =>
  Effect.gen(function*() {
    const platformTx = yield* PlatformTx
    const orderId = `order-${tenantId}`
    const paymentId = `pay-${tenantId}`
    const refundId = `refund-${tenantId}`
    yield* platformTx.run(
      Effect.gen(function*() {
        const db = yield* PlatformDb
        const sql = db.sql
        yield* sql`
          INSERT INTO orders (
            id, tenant_id, order_no, customer_id, status, currency, subtotal_cents,
            discount_cents, payable_cents, paid_cents, commission_cents, refunded_cents,
            refunded_commission_cents, refunded_receivable_cents, idempotency_key,
            created_at_ms, updated_at_ms, paid_at_ms
          ) VALUES (
            ${orderId}, ${tenantId}, ${`ON-${tenantId}`}, 'cust-1', 'paid', 'USD', 10000,
            0, 10000, 10000, 500, 0, 0, 0, ${`ik-order-${tenantId}`},
            ${atMs}, ${atMs}, ${atMs}
          )
        `
        yield* sql`
          INSERT INTO order_items (
            id, tenant_id, order_id, sku_id, warehouse_id, qty, unit_price_cents,
            product_title, sku_name, restocked, created_at_ms
          ) VALUES (
            ${`oi-${tenantId}`}, ${tenantId}, ${orderId}, 'sku-1', 'wh-1', 1, 10000,
            'Test Product', 'Default', false, ${atMs}
          )
        `
        yield* sql`
          INSERT INTO payments (
            id, tenant_id, order_id, provider, provider_payment_id, amount_cents,
            currency, status, idempotency_key, created_at_ms, updated_at_ms, captured_at_ms
          ) VALUES (
            ${paymentId}, ${tenantId}, ${orderId}, 'mock', ${`pp-${tenantId}`}, 10000,
            'USD', 'captured', ${`ik-pay-${tenantId}`}, ${atMs}, ${atMs}, ${atMs}
          )
        `
        yield* sql`
          INSERT INTO refunds (
            id, tenant_id, order_id, payment_id, amount_cents, reason, status,
            provider_refund_id, commission_reversal_cents, receivable_reversal_cents,
            idempotency_key, created_at_ms, updated_at_ms
          ) VALUES (
            ${refundId}, ${tenantId}, ${orderId}, ${paymentId}, 1000, 'partial', 'succeeded',
            ${`pr-${tenantId}`}, 50, 950, ${`ik-refund-${tenantId}`}, ${atMs}, ${atMs}
          )
        `
        yield* sql`
          INSERT INTO shipments (
            id, tenant_id, order_id, payment_id, status, created_at_ms, updated_at_ms
          ) VALUES (
            ${`ship-${tenantId}`}, ${tenantId}, ${orderId}, ${paymentId}, 'delivered', ${atMs}, ${atMs}
          )
        `
        const ltPayment = `lt-pay-${tenantId}`
        const ltRefund = `lt-refund-${tenantId}`
        yield* sql`
          INSERT INTO ledger_transactions (
            id, tenant_id, kind, order_id, payment_id, refund_id, amount_cents,
            idempotency_key, created_at_ms
          ) VALUES (
            ${ltPayment}, ${tenantId}, 'payment', ${orderId}, ${paymentId}, NULL, 10000,
            ${`ik-lt-pay-${tenantId}`}, ${atMs}
          )
        `
        yield* sql`
          INSERT INTO ledger_entries (
            id, tenant_id, transaction_id, account, direction, amount_cents, created_at_ms
          ) VALUES
            (${`le-${tenantId}-1`}, ${tenantId}, ${ltPayment}, 'user_payment', 'debit', 10000, ${atMs}),
            (${`le-${tenantId}-2`}, ${tenantId}, ${ltPayment}, 'merchant_receivable', 'credit', 9500, ${atMs}),
            (${`le-${tenantId}-3`}, ${tenantId}, ${ltPayment}, 'platform_commission', 'credit', 500, ${atMs})
        `
        yield* sql`
          INSERT INTO ledger_transactions (
            id, tenant_id, kind, order_id, payment_id, refund_id, amount_cents,
            idempotency_key, created_at_ms
          ) VALUES (
            ${ltRefund}, ${tenantId}, 'refund', ${orderId}, ${paymentId}, ${refundId}, 1000,
            ${`ik-lt-refund-${tenantId}`}, ${atMs}
          )
        `
        yield* sql`
          INSERT INTO ledger_entries (
            id, tenant_id, transaction_id, account, direction, amount_cents, created_at_ms
          ) VALUES
            (${`le-${tenantId}-4`}, ${tenantId}, ${ltRefund}, 'platform_commission', 'debit', 50, ${atMs}),
            (${`le-${tenantId}-5`}, ${tenantId}, ${ltRefund}, 'merchant_receivable', 'debit', 950, ${atMs}),
            (${`le-${tenantId}-6`}, ${tenantId}, ${ltRefund}, 'refund', 'credit', 1000, ${atMs})
        `
        yield* sql`
          INSERT INTO channel_transactions (
            id, tenant_id, provider, provider_txn_id, kind, order_id, payment_id,
            refund_id, amount_cents, created_at_ms
          ) VALUES
            (${`ct-pay-${tenantId}`}, ${tenantId}, 'mock', ${`ptx-pay-${tenantId}`}, 'payment',
              ${orderId}, ${paymentId}, NULL, 10000, ${atMs}),
            (${`ct-refund-${tenantId}`}, ${tenantId}, 'mock', ${`ptx-refund-${tenantId}`}, 'refund',
              ${orderId}, ${paymentId}, ${refundId}, -1000, ${atMs})
        `
        yield* sql`
          INSERT INTO inventory_movements (
            id, tenant_id, sku_id, warehouse_id, order_id, type, qty,
            on_hand_after, reserved_after, available_after, idempotency_key, created_at_ms
          ) VALUES (
            ${`im-${tenantId}`}, ${tenantId}, 'sku-1', 'wh-1', ${orderId}, 'receive', 1,
            1, 0, 1, ${`ik-im-${tenantId}`}, ${atMs}
          )
        `
      })
    )
  })

layer(ReconciliationTestLayer, { buildPerTest: true })("reconciliation service", (it) => {
  it.effect("matches channel, ledger, and orders for a clean day and is idempotent", () =>
    Effect.gen(function*() {
      const recon = yield* ReconciliationService
      const at = dayStart("2026-12-24") + 1000
      yield* seedAll("t1", at)

      const runs = yield* recon.runDaily(platformAdmin, "2026-12-24")
      assert.strictEqual(runs.length, 1)
      const run = runs[0]
      if (run === undefined) throw new Error("expected run")
      assert.strictEqual(run.tenantId, "t1")
      assert.strictEqual(run.status, "matched")
      assert.strictEqual(run.exceptionCount, 0)
      assert.strictEqual(run.channelNetCents, 9000)
      assert.strictEqual(run.ledgerNetCents, 9000)
      assert.strictEqual(run.ordersNetCents, 9000)

      const detail = yield* recon.getPlatformRun(platformAdmin, run.id)
      assert.strictEqual(detail.run.id, run.id)
      assert.strictEqual(detail.exceptions.length, 0)
      assert.deepStrictEqual(detail.settlement, {
        settlementCycle: "T+1",
        businessDate: "2026-12-24",
        nextSettlementDate: "2026-12-25",
        merchantNetCents: 8550,
        commissionCents: 450,
        refundCents: 1000
      })

      const rerun = yield* recon.runDaily(platformAdmin, "2026-12-24")
      assert.strictEqual(rerun.length, 1)
      assert.strictEqual(rerun[0]?.id, run.id)

      const allRuns = yield* recon.listPlatformRuns(platformAdmin, undefined)
      assert.strictEqual(allRuns.length, 1)
      assert.strictEqual(allRuns[0]?.id, run.id)

      const tenantRuns = yield* recon.listTenantRuns(t1Admin, undefined)
      assert.strictEqual(tenantRuns.length, 1)
      const tenantDetail = yield* recon.getTenantRun(t1Admin, run.id)
      assert.strictEqual(tenantDetail.run.id, run.id)

      const badDate = yield* recon.runDaily(platformAdmin, "2026-13-40").pipe(Effect.flip)
      assert.strictEqual(badDate._tag, "ValidationError")
    })
  )

  it.effect("records exceptions with kinds for mismatched days", () =>
    Effect.gen(function*() {
      const recon = yield* ReconciliationService
      const platformTx = yield* PlatformTx
      const at = dayStart("2026-12-24") + 1000
      yield* seedAll("t1", at)

      const day2 = dayStart("2026-12-25") + 1000
      yield* platformTx.run(
        Effect.gen(function*() {
          const db = yield* PlatformDb
          const sql = db.sql
          yield* sql`
            INSERT INTO channel_transactions (
              id, tenant_id, provider, provider_txn_id, kind, order_id, payment_id,
              refund_id, amount_cents, created_at_ms
            ) VALUES (
              'ct-ghost', 't1', 'mock', 'ptx-ghost', 'payment', 'order-ghost', 'pay-ghost',
              NULL, 500, ${day2}
            )
          `
          yield* sql`
            INSERT INTO orders (
              id, tenant_id, order_no, customer_id, status, currency, subtotal_cents,
              discount_cents, payable_cents, paid_cents, commission_cents, refunded_cents,
              refunded_commission_cents, refunded_receivable_cents, idempotency_key,
              created_at_ms, updated_at_ms, paid_at_ms
            ) VALUES (
              'order-mismatch', 't1', 'ON-MISMATCH', 'cust-1', 'paid', 'USD', 700,
              0, 700, 700, 0, 0, 0, 0, 'ik-order-mismatch', ${day2}, ${day2}, ${day2}
            )
          `
          yield* sql`
            INSERT INTO payments (
              id, tenant_id, order_id, provider, provider_payment_id, amount_cents,
              currency, status, idempotency_key, created_at_ms, updated_at_ms, captured_at_ms
            ) VALUES (
              'pay-mismatch', 't1', 'order-mismatch', 'mock', 'pp-mismatch', 700,
              'USD', 'captured', 'ik-pay-mismatch', ${day2}, ${day2}, ${day2}
            )
          `
          yield* sql`
            INSERT INTO ledger_transactions (
              id, tenant_id, kind, order_id, payment_id, refund_id, amount_cents,
              idempotency_key, created_at_ms
            ) VALUES (
              'lt-mismatch', 't1', 'payment', 'order-mismatch', 'pay-mismatch', NULL, 600,
              'ik-lt-mismatch', ${day2}
            )
          `
          yield* sql`
            INSERT INTO ledger_entries (
              id, tenant_id, transaction_id, account, direction, amount_cents, created_at_ms
            ) VALUES
              ('le-mismatch-1', 't1', 'lt-mismatch', 'user_payment', 'debit', 600, ${day2}),
              ('le-mismatch-2', 't1', 'lt-mismatch', 'merchant_receivable', 'credit', 600, ${day2})
          `
          yield* sql`
            INSERT INTO channel_transactions (
              id, tenant_id, provider, provider_txn_id, kind, order_id, payment_id,
              refund_id, amount_cents, created_at_ms
            ) VALUES (
              'ct-mismatch', 't1', 'mock', 'ptx-mismatch', 'payment', 'order-mismatch', 'pay-mismatch',
              NULL, 700, ${day2}
            )
          `
        })
      )

      const runs = yield* recon.runDaily(platformAdmin, "2026-12-25")
      assert.strictEqual(runs.length, 1)
      const run = runs[0]
      if (run === undefined) throw new Error("expected run")
      assert.strictEqual(run.status, "exceptions")
      assert.strictEqual(run.exceptionCount, 2)
      assert.strictEqual(run.channelNetCents, 1200)
      assert.strictEqual(run.ledgerNetCents, 600)
      assert.strictEqual(run.ordersNetCents, 700)

      const listed = yield* recon.listPlatformRuns(platformAdmin, "2026-12-25")
      assert.strictEqual(listed.length, 1)
      assert.strictEqual(listed[0]?.id, run.id)

      const detail = yield* recon.getPlatformRun(platformAdmin, run.id)
      assert.strictEqual(detail.exceptions.length, 2)
      const missing = detail.exceptions.find((exception) => exception.orderId === "order-ghost")
      assert.isDefined(missing)
      assert.strictEqual(missing?.kind, "missing_in_ledger")
      assert.strictEqual(missing?.channelNetCents, 500)
      assert.strictEqual(missing?.ledgerNetCents, null)
      assert.strictEqual(missing?.ordersNetCents, 0)

      const mismatch = detail.exceptions.find((exception) => exception.orderId === "order-mismatch")
      assert.isDefined(mismatch)
      assert.strictEqual(mismatch?.kind, "net_mismatch")
      assert.strictEqual(mismatch?.channelNetCents, 700)
      assert.strictEqual(mismatch?.ledgerNetCents, 600)
      assert.strictEqual(mismatch?.ordersNetCents, 700)
    })
  )

  it.effect("enforces tenant isolation and role permissions on run reads", () =>
    Effect.gen(function*() {
      const recon = yield* ReconciliationService
      const platformTx = yield* PlatformTx
      const t2RunId = "run-t2"
      yield* platformTx.run(
        Effect.gen(function*() {
          const db = yield* PlatformDb
          yield* db.sql`
            INSERT INTO reconciliation_runs (
              id, tenant_id, business_date, channel_net_cents, ledger_net_cents,
              orders_net_cents, exception_count, status, created_at_ms
            ) VALUES (
              ${t2RunId}, 't2', '2026-12-24', 0, 0, 0, 0, 'matched', 1
            )
          `
        })
      )

      const runs = yield* recon.runDaily(platformAdmin, "2026-12-24")
      const t1Run = runs[0]
      if (t1Run === undefined) throw new Error("expected run")

      const crossTenant = yield* recon.getTenantRun(t1Admin, t2RunId).pipe(Effect.flip)
      assert.strictEqual(crossTenant._tag, "NotFoundError")

      const t1Runs = yield* recon.listTenantRuns(t1Admin, undefined)
      assert.strictEqual(t1Runs.length, 1)
      assert.strictEqual(t1Runs[0]?.tenantId, "t1")

      const supportRuns = yield* recon.listTenantRuns(t1Support, undefined)
      assert.strictEqual(supportRuns.length, 1)
      const supportDetail = yield* recon.getTenantRun(t1Support, t1Run.id)
      assert.strictEqual(supportDetail.run.id, t1Run.id)

      const customerRead = yield* recon.getTenantRun(t1Customer, t1Run.id).pipe(Effect.flip)
      assert.strictEqual(customerRead._tag, "ForbiddenError")
      const customerList = yield* recon.listTenantRuns(t1Customer, undefined).pipe(Effect.flip)
      assert.strictEqual(customerList._tag, "ForbiddenError")
    })
  )

  it.effect("exports tenant bundles scoped to the tenant with validated ranges", () =>
    Effect.gen(function*() {
      const recon = yield* ReconciliationService
      const at = dayStart("2026-12-24") + 1000
      yield* seedAll("t1", at)
      yield* seedAll("t2", at)

      const fromMs = 0
      const toMs = 9_000_000_000_000

      const self = yield* recon.exportSelf(t1Admin, fromMs, toMs)
      assert.strictEqual(self.tenantId, "t1")
      assert.strictEqual(self.fromMs, fromMs)
      assert.strictEqual(self.toMs, toMs)
      assert.strictEqual(self.orders.length, 1)
      assert.isTrue(self.orders.every((order) => order.tenantId === "t1"))
      assert.strictEqual(self.orders[0]?.id, "order-t1")
      assert.strictEqual(self.orderItems.length, 1)
      assert.strictEqual(self.payments.length, 1)
      assert.strictEqual(self.refunds.length, 1)
      assert.strictEqual(self.shipments.length, 1)
      assert.strictEqual(self.ledgerTransactions.length, 2)
      assert.strictEqual(self.ledgerEntries.length, 6)
      assert.strictEqual(self.channelTransactions.length, 2)
      assert.strictEqual(self.inventoryMovements.length, 1)
      assert.isTrue(self.channelTransactions.every((txn) => txn.tenantId === "t1"))
      assert.isTrue(self.inventoryMovements.every((movement) => movement.tenantId === "t1"))

      const platformExport = yield* recon.exportTenant(platformAdmin, "t1", fromMs, toMs)
      assert.strictEqual(platformExport.tenantId, "t1")
      assert.strictEqual(platformExport.orders[0]?.id, "order-t1")
      assert.strictEqual(platformExport.ledgerEntries.length, 6)

      const tenantTwo = yield* recon.exportTenant(platformAdmin, "t2", fromMs, toMs)
      assert.strictEqual(tenantTwo.tenantId, "t2")
      assert.strictEqual(tenantTwo.orders.length, 1)
      assert.strictEqual(tenantTwo.orders[0]?.tenantId, "t2")

      const badSelf = yield* recon.exportSelf(t1Admin, 100, 100).pipe(Effect.flip)
      assert.strictEqual(badSelf._tag, "ValidationError")
      const badPlatform = yield* recon.exportTenant(platformAdmin, "t1", 500, 100).pipe(Effect.flip)
      assert.strictEqual(badPlatform._tag, "ValidationError")

      const self2 = yield* recon.exportSelf(t2Admin, fromMs, toMs)
      assert.strictEqual(self2.tenantId, "t2")
      assert.isTrue(self2.orders.every((order) => order.tenantId === "t2"))
    })
  )
})

layer(OutboxTestLayer, { buildPerTest: true })("outbox administration", (it) => {
  it.effect("dead letters failing events, redrives from platform admin, and scopes tenant lists", () =>
    Effect.gen(function*() {
      const outbox = yield* OutboxService
      const repo = yield* OutboxRepo
      const tenantTx = yield* TenantTx
      const t1EventId = "outbox-t1"
      const t2EventId = "outbox-t2"

      yield* tenantTx.run(
        "t1",
        repo.append({
          id: t1EventId,
          tenantId: "t1",
          eventId: "evt-t1",
          eventType: "order.paid",
          aggregateType: "order",
          aggregateId: "order-t1",
          payload: { orderId: "order-t1" },
          status: "pending",
          attempts: 0,
          maxAttempts: 2,
          nextAttemptAtMs: 0,
          lockedAtMs: null,
          lastError: null,
          createdAtMs: 0,
          deliveredAtMs: null
        })
      )
      yield* tenantTx.run(
        "t2",
        repo.append({
          id: t2EventId,
          tenantId: "t2",
          eventId: "evt-t2",
          eventType: "order.paid",
          aggregateType: "order",
          aggregateId: "order-t2",
          payload: { orderId: "order-t2" },
          status: "pending",
          attempts: 0,
          maxAttempts: 2,
          nextAttemptAtMs: 0,
          lockedAtMs: null,
          lastError: null,
          createdAtMs: 0,
          deliveredAtMs: null
        })
      )

      const nowBefore = yield* Clock.currentTimeMillis
      const first = yield* outbox.processDue("t1")
      assert.strictEqual(first.claimed, 1)
      assert.strictEqual(first.retried, 1)
      assert.strictEqual(first.deadLettered, 0)

      const afterFirst = yield* tenantTx.run("t1", repo.findById(t1EventId))
      assert.strictEqual(afterFirst?.status, "pending")
      assert.strictEqual(afterFirst?.attempts, 1)
      assert.strictEqual(afterFirst?.nextAttemptAtMs, nowBefore + 100)

      yield* TestClock.adjust("200 millis")
      const second = yield* outbox.processDue("t1")
      assert.strictEqual(second.claimed, 1)
      assert.strictEqual(second.retried, 0)
      assert.strictEqual(second.deadLettered, 1)

      const afterSecond = yield* tenantTx.run("t1", repo.findById(t1EventId))
      assert.strictEqual(afterSecond?.status, "dead_letter")
      assert.strictEqual(afterSecond?.attempts, 2)
      assert.isTrue((afterSecond?.lastError ?? "").includes("provider down"))

      const dead = yield* outbox.listPlatform(platformSupport, {
        status: "dead_letter",
        tenantId: undefined
      })
      assert.strictEqual(dead.length, 1)
      assert.strictEqual(dead[0]?.id, t1EventId)

      const merchantRedrive = yield* outbox.redrivePlatform(t1Admin, t1EventId).pipe(Effect.flip)
      assert.strictEqual(merchantRedrive._tag, "ForbiddenError")

      const redriven = yield* outbox.redrivePlatform(platformAdmin, t1EventId)
      assert.strictEqual(redriven.id, t1EventId)
      assert.strictEqual(redriven.status, "pending")
      assert.strictEqual(redriven.attempts, 0)

      const third = yield* outbox.processDue("t1")
      assert.strictEqual(third.claimed, 1)
      assert.strictEqual(third.retried, 1)
      assert.strictEqual(third.deadLettered, 0)
      const afterThird = yield* tenantTx.run("t1", repo.findById(t1EventId))
      assert.strictEqual(afterThird?.status, "pending")
      assert.strictEqual(afterThird?.attempts, 1)

      const t1Outbox = yield* outbox.listTenant(t1Admin, undefined)
      assert.strictEqual(t1Outbox.length, 1)
      assert.strictEqual(t1Outbox[0]?.id, t1EventId)
      assert.strictEqual(t1Outbox[0]?.tenantId, "t1")

      const t2Outbox = yield* outbox.listTenant(t2Admin, undefined)
      assert.strictEqual(t2Outbox.length, 1)
      assert.strictEqual(t2Outbox[0]?.id, t2EventId)
      assert.strictEqual(t2Outbox[0]?.tenantId, "t2")
    })
  )
})
