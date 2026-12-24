import { createHmac } from "node:crypto"
import { assert, layer } from "@effect/vitest"
import { Context, Effect, Layer, Ref } from "effect"
import { TestClock } from "effect/testing"
import { AuditService } from "../src/application/audit.ts"
import { AuditRepo, CartRepo, ChannelRepo, LedgerRepo, OrdersRepo, OutboxRepo, PaymentsRepo, PlatformTx, RefundsRepo, SettingsRepo, ShipmentsRepo, TenantTx } from "../src/application/ports.ts"
import { ConfigService } from "../src/application/configService.ts"
import { LedgerService } from "../src/application/ledgerService.ts"
import { CatalogQuery, InventoryService } from "../src/application/catalog.ts"
import { OutboxConsumer, OutboxService } from "../src/application/outboxService.ts"
import { CartService, MockPaymentChannel, OrderService, PaymentGateway, PaymentService, RefundService } from "../src/application/orders.ts"
import { AppConfig } from "../src/config/AppConfig.ts"
import type { Product, Sku } from "../src/domain/catalog.ts"
import { DEFAULT_CONFIG, type RefundPolicy } from "../src/domain/config.ts"
import { OutOfStockError } from "../src/domain/errors.ts"
import type { RequestContext, Role } from "../src/domain/identity.ts"
import { entriesBalanced, type LedgerEntry } from "../src/domain/ledger.ts"
import { DEFAULT_LEAF_CATEGORY_ID } from "../src/domain/commerce.ts"
import { applyOrderEvent, type Order } from "../src/domain/orders.ts"
import {
  canonicalCallbackJson,
  type CallbackPayload,
  type Payment,
  type PaymentCallbackRecord
} from "../src/domain/payments.ts"
import { CurrentSql } from "../src/infra/db/Database.ts"
import { OutboxServiceLayer } from "../src/infra/core.ts"
import { OrdersLive } from "../src/infra/orders.ts"
import { MockPaymentsLive } from "../src/infra/payments.ts"
import { TestAppConfigLive, TestCoreLive } from "./support/testLayers.ts"

const webhookSecret = "mock-webhook-secret"

const signPayload = (payload: CallbackPayload): string =>
  createHmac("sha256", webhookSecret).update(canonicalCallbackJson(payload), "utf8").digest("hex")

const ctxFor = (tenantId: string, roles: ReadonlyArray<Role>, userId: string): RequestContext => ({
  actor: {
    userId,
    tenantId,
    email: `${userId}@test.local`,
    name: userId,
    roles
  },
  tenant: {
    id: tenantId,
    slug: tenantId,
    name: tenantId,
    kind: tenantId === "platform" ? "platform" : "merchant",
    status: "active",
    createdAtMs: 1
  },
  requestId: `req-${userId}`
})

const customerCtx = (tenantId: string, userId: string): RequestContext => ctxFor(tenantId, ["customer"], userId)
const merchantCtx = (tenantId: string): RequestContext => ctxFor(tenantId, ["merchant_admin"], `merchant-${tenantId}`)

type SkuKey = "one" | "two" | "three"

const skuKeys: ReadonlyArray<SkuKey> = ["one", "two", "three"]

const skuTable: Record<SkuKey, { readonly priceCents: number; readonly title: string; readonly name: string }> = {
  one: { priceCents: 10000, title: "Widget", name: "Widget Standard" },
  two: { priceCents: 333, title: "Gadget", name: "Gadget Small" },
  three: { priceCents: 20000, title: "Thing", name: "Thing Large" }
}

const skuIdFor = (tenantId: string, key: SkuKey): string => `${tenantId}:${key}`

const lookupSku = (
  tenantId: string,
  skuId: string
): { readonly sku: Sku; readonly product: Product } | undefined => {
  for (const key of skuKeys) {
    if (skuId !== skuIdFor(tenantId, key)) continue
    const entry = skuTable[key]
    const product: Product = {
      id: `${tenantId}:prod-${key}`,
      tenantId,
      title: entry.title,
      description: "test product",
      status: "approved",
      reviewNote: null,
      categoryId: DEFAULT_LEAF_CATEGORY_ID,
      category: { id: DEFAULT_LEAF_CATEGORY_ID, slug: "general-default", name: "默认二级分类" },
      idempotencyKey: `p-${tenantId}-${key}`,
      createdAtMs: 1,
      updatedAtMs: 1
    }
    const sku: Sku = {
      id: skuId,
      tenantId,
      productId: product.id,
      code: `CODE-${tenantId}-${key}`,
      name: entry.name,
      priceCents: entry.priceCents,
      currency: "CNY",
      status: "active",
      createdAtMs: 1,
      updatedAtMs: 1
    }
    return { sku, product }
  }
  return undefined
}

const seedCatalog = (tenantId: string) =>
  Effect.gen(function*() {
    const tenantTx = yield* TenantTx
    yield* tenantTx.run(
      tenantId,
      Effect.gen(function*() {
        const sql = yield* CurrentSql
        if (sql === undefined) return yield* Effect.die("no active sql")
        for (const key of skuKeys) {
          const entry = skuTable[key]
          const productId = `${tenantId}:prod-${key}`
          const sku = skuIdFor(tenantId, key)
          yield* sql`
            INSERT INTO products (
              id, tenant_id, title, description, status, review_note, category_id,
              idempotency_key, created_at_ms, updated_at_ms
            ) VALUES (
              ${productId}, ${tenantId}, ${entry.title}, 'test', 'approved', NULL,
              ${DEFAULT_LEAF_CATEGORY_ID}, ${`p-${tenantId}-${key}`}, 1, 1
            )
            ON CONFLICT (id) DO NOTHING
          `
          yield* sql`
            INSERT INTO skus (
              id, tenant_id, product_id, code, name, price_cents, currency, status, created_at_ms, updated_at_ms
            ) VALUES (
              ${sku}, ${tenantId}, ${productId}, ${`CODE-${tenantId}-${key}`}, ${entry.name},
              ${entry.priceCents}, 'CNY', 'active', 1, 1
            )
            ON CONFLICT (id) DO NOTHING
          `
        }
      })
    )
  })

const CatalogMock = Layer.mock(CatalogQuery, {
  findSellableSku: (scope, skuId) => Effect.succeed(lookupSku(scope.tenantId, skuId))
})

class InventoryProbe extends Context.Service<
  InventoryProbe,
  {
    calls: Effect.Effect<ReadonlyArray<string>>
    clearCalls: Effect.Effect<void>
    stockOf(skuId: string): Effect.Effect<number>
  }
>()("test/InventoryProbe") {}

interface ReservedRecord {
  readonly lines: ReadonlyArray<{ readonly skuId: string; readonly qty: number }>
}

const InventoryTestLive = Layer.unwrap(
  Effect.gen(function*() {
    const stock = yield* Ref.make<Record<string, number>>({})
    const reservations = yield* Ref.make<Record<string, ReservedRecord>>({})
    const calls = yield* Ref.make<ReadonlyArray<string>>([])

    const record = (entry: string) => Ref.update(calls, (list) => [...list, entry])

    const service: InventoryService["Service"] = {
      receiveStock: () => Effect.die("receiveStock not used in orders tests"),
      listLevels: () => Effect.die("listLevels not used in orders tests"),
      listMovements: () => Effect.die("listMovements not used in orders tests"),
      reserve: (_scope, orderId, items) =>
        Effect.gen(function*() {
          yield* record(`reserve:${orderId}`)
          const current = yield* Ref.get(stock)
          for (const item of items) {
            const available = current[item.skuId] ?? 100
            if (item.qty > available) {
              return yield* new OutOfStockError({
                skuId: item.skuId,
                requested: item.qty,
                available
              })
            }
          }
          yield* Ref.update(stock, (state) => {
            const next: Record<string, number> = { ...state }
            for (const item of items) {
              next[item.skuId] = (next[item.skuId] ?? 100) - item.qty
            }
            return next
          })
          yield* Ref.update(reservations, (all) => ({
            ...all,
            [orderId]: { lines: items.map((item) => ({ skuId: item.skuId, qty: item.qty })) }
          }))
          return items.map((item) => ({ skuId: item.skuId, warehouseId: "wh1", qty: item.qty }))
        }),
      confirm: (_scope, orderId) =>
        Effect.gen(function*() {
          yield* record(`confirm:${orderId}`)
          yield* Ref.update(reservations, (all) => {
            const next: Record<string, ReservedRecord> = { ...all }
            delete next[orderId]
            return next
          })
        }),
      release: (_scope, orderId) =>
        Effect.gen(function*() {
          yield* record(`release:${orderId}`)
          const all = yield* Ref.get(reservations)
          const existing = all[orderId]
          if (existing === undefined) return
          yield* Ref.update(stock, (state) => {
            const next: Record<string, number> = { ...state }
            for (const line of existing.lines) {
              next[line.skuId] = (next[line.skuId] ?? 100) + line.qty
            }
            return next
          })
          yield* Ref.update(reservations, (state) => {
            const next: Record<string, ReservedRecord> = { ...state }
            delete next[orderId]
            return next
          })
        }),
      restock: (_scope, orderId, items) =>
        Effect.gen(function*() {
          yield* record(`restock:${orderId}`)
          yield* Ref.update(stock, (state) => {
            const next: Record<string, number> = { ...state }
            for (const item of items) {
              next[item.skuId] = (next[item.skuId] ?? 100) + item.qty
            }
            return next
          })
        })
    }

    const probe: InventoryProbe["Service"] = {
      calls: Ref.get(calls),
      clearCalls: Ref.set(calls, []),
      stockOf: (skuId) => Effect.map(Ref.get(stock), (state) => state[skuId] ?? 100)
    }

    return Layer.mergeAll(
      Layer.succeed(InventoryService, InventoryService.of(service)),
      Layer.succeed(InventoryProbe, InventoryProbe.of(probe))
    )
  })
)

const AppAndCoreLive = Layer.mergeAll(
  TestCoreLive,
  MockPaymentsLive.pipe(Layer.provideMerge(TestAppConfigLive)),
  InventoryTestLive,
  CatalogMock
)

type TestServices =
  | AppConfig
  | AuditRepo
  | AuditService
  | CartRepo
  | CartService
  | CatalogQuery
  | ChannelRepo
  | ConfigService
  | InventoryProbe
  | InventoryService
  | LedgerRepo
  | LedgerService
  | MockPaymentChannel
  | OrderService
  | OrdersRepo
  | OutboxConsumer
  | OutboxRepo
  | OutboxService
  | PaymentGateway
  | PaymentService
  | PaymentsRepo
  | PlatformTx
  | RefundService
  | RefundsRepo
  | SettingsRepo
  | ShipmentsRepo
  | TenantTx

const OrdersTestLive: Layer.Layer<TestServices, never, never> = OutboxServiceLayer.pipe(
  Layer.provideMerge(OrdersLive),
  Layer.provideMerge(AppAndCoreLive),
  Layer.orDie
)

interface PaidSetup {
  readonly customer: RequestContext
  readonly merchant: RequestContext
  readonly order: Order
  readonly payment: Payment
  readonly orderId: string
  readonly paymentId: string
  readonly cartId: string
}

const setupPaidOrder = (
  tenantId: string,
  customerId: string,
  skuId: string,
  qty: number,
  suffix: string
): Effect.Effect<PaidSetup, unknown, CartService | OrderService | PaymentService | TenantTx> =>
  Effect.gen(function*() {
    yield* seedCatalog(tenantId)
    const carts = yield* CartService
    const orders = yield* OrderService
    const payments = yield* PaymentService
    const customer = customerCtx(tenantId, customerId)
    const merchant = merchantCtx(tenantId)
    const cart = yield* carts.getOrCreateCart(customer)
    yield* carts.addItem(customer, cart.cart.id, { skuId, qty })
    const order = yield* carts.checkout(customer, cart.cart.id, {
      idempotencyKey: `chk-${suffix}`,
      couponCode: null
    })
    const payment = yield* payments.initiatePayment(customer, order.id, {
      idempotencyKey: `pay-${suffix}`
    })
    const confirmed = yield* payments.confirmMockPayment(customer, payment.id)
    const view = yield* orders.getOrder(customer, order.id)
    return {
      customer,
      merchant,
      order: view.order,
      payment: confirmed.payment,
      orderId: order.id,
      paymentId: payment.id,
      cartId: cart.cart.id
    }
  })

const setupPendingPayment = (
  tenantId: string,
  customerId: string,
  skuId: string,
  suffix: string
): Effect.Effect<PaidSetup, unknown, CartService | OrderService | PaymentService | TenantTx> =>
  Effect.gen(function*() {
    yield* seedCatalog(tenantId)
    const carts = yield* CartService
    const orders = yield* OrderService
    const payments = yield* PaymentService
    const customer = customerCtx(tenantId, customerId)
    const merchant = merchantCtx(tenantId)
    const cart = yield* carts.getOrCreateCart(customer)
    yield* carts.addItem(customer, cart.cart.id, { skuId, qty: 1 })
    const order = yield* carts.checkout(customer, cart.cart.id, {
      idempotencyKey: `chk-${suffix}`,
      couponCode: null
    })
    const payment = yield* payments.initiatePayment(customer, order.id, {
      idempotencyKey: `pay-${suffix}`
    })
    const view = yield* orders.getOrder(customer, order.id)
    return {
      customer,
      merchant,
      order: view.order,
      payment,
      orderId: order.id,
      paymentId: payment.id,
      cartId: cart.cart.id
    }
  })

const ledgerForTenant = (tenantId: string) =>
  Effect.gen(function*() {
    const tenantTx = yield* TenantTx
    const ledgerRepo = yield* LedgerRepo
    const transactions = yield* tenantTx.run(
      tenantId,
      ledgerRepo.listTransactions(tenantId, { orderId: undefined, fromMs: undefined, toMs: undefined })
    )
    const entries = yield* tenantTx.run(tenantId, ledgerRepo.listEntries(tenantId, undefined))
    return { transactions, entries }
  })

const entriesFor = (entries: ReadonlyArray<LedgerEntry>, transactionIds: ReadonlyArray<string>): ReadonlyArray<LedgerEntry> =>
  entries.filter((entry) => transactionIds.includes(entry.transactionId))

const sumEntries = (
  entries: ReadonlyArray<LedgerEntry>,
  account: LedgerEntry["account"],
  direction: LedgerEntry["direction"]
): number => {
  let total = 0
  for (const entry of entries) {
    if (entry.account === account && entry.direction === direction) total += entry.amountCents
  }
  return total
}

layer(OrdersTestLive)("orders, payments, outbox, refunds", (it) => {
  it.effect("happy path: cart -> checkout -> pay -> capture -> outbox shipment -> deliver", () =>
    Effect.gen(function*() {
      const tenantId = "t-happy"
      const carts = yield* CartService
      const orders = yield* OrderService
      const payments = yield* PaymentService
      const outboxService = yield* OutboxService
      const channelRepo = yield* ChannelRepo
      const outboxRepo = yield* OutboxRepo
      const ordersRepo = yield* OrdersRepo
      const paymentsRepo = yield* PaymentsRepo
      const shipmentsRepo = yield* ShipmentsRepo
      const tenantTx = yield* TenantTx
      const customer = customerCtx(tenantId, "cust-happy")
      const merchant = merchantCtx(tenantId)
      const skuOne = skuIdFor(tenantId, "one")
      yield* seedCatalog(tenantId)

      const cart = yield* carts.getOrCreateCart(customer)
      assert.strictEqual(cart.cart.status, "open")
      assert.strictEqual(cart.items.length, 0)
      assert.strictEqual(cart.subtotalCents, 0)

      const withItem = yield* carts.addItem(customer, cart.cart.id, { skuId: skuOne, qty: 2 })
      assert.strictEqual(withItem.items.length, 1)
      assert.strictEqual(withItem.subtotalCents, 20000)

      const badQty = yield* carts.addItem(customer, cart.cart.id, { skuId: skuOne, qty: 0 }).pipe(Effect.flip)
      assert.strictEqual(badQty._tag, "ValidationError")

      const order = yield* carts.checkout(customer, cart.cart.id, {
        idempotencyKey: "chk-happy",
        couponCode: null
      })
      assert.strictEqual(order.status, "pending_payment")
      assert.strictEqual(order.payableCents, 20000)
      assert.strictEqual(order.discountCents, 0)
      assert.strictEqual(order.paidCents, 0)

      const checkoutReplay = yield* carts.checkout(customer, cart.cart.id, {
        idempotencyKey: "chk-happy",
        couponCode: null
      })
      assert.strictEqual(checkoutReplay.id, order.id)

      const payment = yield* payments.initiatePayment(customer, order.id, { idempotencyKey: "pay-happy" })
      assert.strictEqual(payment.status, "initiated")
      assert.strictEqual(payment.provider, "mock")
      assert.strictEqual(payment.providerPaymentId, `mockpay_${payment.id}`)
      assert.strictEqual(payment.amountCents, 20000)

      const paymentReplay = yield* payments.initiatePayment(customer, order.id, { idempotencyKey: "pay-happy" })
      assert.strictEqual(paymentReplay.id, payment.id)

      const confirmed = yield* payments.confirmMockPayment(customer, payment.id)
      assert.strictEqual(confirmed.payment.status, "captured")
      assert.strictEqual(confirmed.outcomes.length, 3)
      for (const outcome of confirmed.outcomes) {
        assert.strictEqual(outcome.outcome, "applied")
      }

      const view = yield* orders.getOrder(customer, order.id)
      assert.strictEqual(view.order.status, "paid")
      assert.strictEqual(view.order.paidCents, 20000)
      assert.strictEqual(view.order.commissionCents, 1000)
      assert.isNotNull(view.order.paidAtMs)
      assert.strictEqual(view.items.length, 1)
      assert.isNotNull(view.payment)
      assert.strictEqual(view.payment?.status, "captured")
      assert.isNull(view.shipment)
      assert.strictEqual(view.refunds.length, 0)

      const ledger = yield* ledgerForTenant(tenantId)
      assert.strictEqual(ledger.transactions.length, 1)
      const paymentTx = ledger.transactions[0]
      assert.isDefined(paymentTx)
      if (paymentTx === undefined) return yield* Effect.die("missing payment ledger transaction")
      assert.strictEqual(paymentTx.kind, "payment")
      assert.strictEqual(paymentTx.amountCents, 20000)
      const paymentEntriesList = entriesFor(ledger.entries, [paymentTx.id])
      assert.strictEqual(paymentEntriesList.length, 3)
      assert.strictEqual(sumEntries(paymentEntriesList, "user_payment", "debit"), 20000)
      assert.strictEqual(sumEntries(paymentEntriesList, "merchant_receivable", "credit"), 19000)
      assert.strictEqual(sumEntries(paymentEntriesList, "platform_commission", "credit"), 1000)
      assert.isTrue(
        entriesBalanced(
          paymentEntriesList.map((entry) => ({
            account: entry.account,
            direction: entry.direction,
            amountCents: entry.amountCents
          }))
        )
      )

      const channelTxns = yield* tenantTx.run(
        tenantId,
        channelRepo.list(tenantId, { fromMs: undefined, toMs: undefined, orderId: order.id })
      )
      assert.strictEqual(channelTxns.length, 1)
      assert.strictEqual(channelTxns[0]?.kind, "payment")
      assert.strictEqual(channelTxns[0]?.amountCents, 20000)

      const outboxBefore = yield* tenantTx.run(
        tenantId,
        outboxRepo.findByEventId(tenantId, `order.paid:${order.id}`)
      )
      assert.isDefined(outboxBefore)
      assert.strictEqual(outboxBefore?.status, "pending")
      assert.strictEqual(outboxBefore?.eventType, "order.paid")

      const firstRun = yield* outboxService.processDue(tenantId)
      assert.deepStrictEqual(firstRun, { claimed: 1, delivered: 1, retried: 0, deadLettered: 0 })

      const afterOutbox = yield* orders.getOrder(merchant, order.id)
      assert.strictEqual(afterOutbox.order.status, "fulfilling")
      assert.isNotNull(afterOutbox.shipment)
      assert.strictEqual(afterOutbox.shipment?.status, "pending")

      const events = yield* tenantTx.run(tenantId, ordersRepo.listOrderEvents(tenantId, order.id))
      const eventTypes = events.map((event) => event.eventType)
      assert.strictEqual(eventTypes.length, 3)
      assert.isTrue(eventTypes.includes("order.submitted"))
      assert.isTrue(eventTypes.includes("payment.captured"))
      assert.isTrue(eventTypes.includes("shipment.created"))

      const secondRun = yield* outboxService.processDue(tenantId)
      assert.strictEqual(secondRun.claimed, 0)
      assert.strictEqual(secondRun.delivered, 0)
      const shipment = yield* tenantTx.run(tenantId, shipmentsRepo.findShipmentByOrder(tenantId, order.id))
      assert.isDefined(shipment)
      assert.strictEqual(shipment?.status, "pending")
      assert.isNull(shipment?.carrier)
      assert.isNull(shipment?.trackingNo)

      const outboxAfter = yield* tenantTx.run(
        tenantId,
        outboxRepo.findByEventId(tenantId, `order.paid:${order.id}`)
      )
      assert.strictEqual(outboxAfter?.status, "delivered")

      const missingCarrier = yield* orders
        .deliverOrder(merchant, order.id, { carrier: "   ", trackingNo: "SF123456789" })
        .pipe(Effect.flip)
      assert.strictEqual(missingCarrier._tag, "ValidationError")
      const missingTrackingNo = yield* orders
        .deliverOrder(merchant, order.id, { carrier: "SF Express", trackingNo: "   " })
        .pipe(Effect.flip)
      assert.strictEqual(missingTrackingNo._tag, "ValidationError")

      const delivered = yield* orders.deliverOrder(merchant, order.id, {
        carrier: "SF Express",
        trackingNo: "SF123456789"
      })
      assert.strictEqual(delivered.order.status, "shipped")
      assert.strictEqual(delivered.shipment?.status, "shipped")
      assert.strictEqual(delivered.shipment?.carrier, "SF Express")
      assert.strictEqual(delivered.shipment?.trackingNo, "SF123456789")

      const eventsAfterShip = yield* tenantTx.run(tenantId, ordersRepo.listOrderEvents(tenantId, order.id))
      const eventTypesAfterShip = eventsAfterShip.map((event) => event.eventType)
      assert.isTrue(eventTypesAfterShip.includes("shipment.shipped"))
      assert.isFalse(eventTypesAfterShip.includes("shipment.delivered"))

      const deliverAgain = yield* orders
        .deliverOrder(merchant, order.id, { carrier: "SF Express", trackingNo: "SF123456790" })
        .pipe(Effect.flip)
      assert.strictEqual(deliverAgain._tag, "InvalidTransitionError")

      const completed = yield* applyOrderEvent(delivered.order, { type: "shipment.delivered" }, 10)
      assert.strictEqual(completed.order.status, "completed")
      assert.strictEqual(completed.from, "shipped")
      assert.strictEqual(completed.to, "completed")

      const paymentsInDb = yield* tenantTx.run(tenantId, paymentsRepo.findPayment(tenantId, payment.id))
      assert.strictEqual(paymentsInDb?.status, "captured")
    })
  )

  it.effect("duplicate callbacks are deduplicated without extra ledger or outbox writes", () =>
    Effect.gen(function*() {
      const tenantId = "t-dup"
      const payments = yield* PaymentService
      const channel = yield* MockPaymentChannel
      const outboxRepo = yield* OutboxRepo
      const tenantTx = yield* TenantTx
      const paymentsRepo = yield* PaymentsRepo

      const setup = yield* setupPaidOrder(tenantId, "cust-dup", skuIdFor(tenantId, "one"), 1, "dup")
      const callbacks = yield* channel.buildPaymentCallbacks({
        tenantId,
        paymentId: setup.paymentId,
        providerPaymentId: setup.payment.providerPaymentId,
        orderId: setup.orderId,
        amountCents: setup.payment.amountCents,
        currency: setup.payment.currency
      })
      assert.strictEqual(callbacks.length, 3)
      const captured = callbacks[2]
      assert.isDefined(captured)
      if (captured === undefined) return yield* Effect.die("missing captured callback")

      for (let i = 0; i < 20; i += 1) {
        const result = yield* payments.handleCallback({
          provider: "mock",
          payload: captured.payload,
          signature: captured.signature
        })
        assert.strictEqual(result.outcome, "duplicate")
        assert.strictEqual(result.paymentStatus, "captured")
        assert.deepStrictEqual(result.appliedEventIds, [])
      }

      const ledger = yield* ledgerForTenant(tenantId)
      assert.strictEqual(ledger.transactions.length, 1)

      const outboxEvents = yield* tenantTx.run(
        tenantId,
        outboxRepo.list(tenantId, { status: undefined, limit: 50 })
      )
      assert.strictEqual(outboxEvents.length, 1)

      const callbacksInDb = yield* tenantTx.run(tenantId, paymentsRepo.listCallbacksByPayment(tenantId, setup.paymentId))
      assert.strictEqual(callbacksInDb.length, 3)
      assert.isTrue(callbacksInDb.every((cb) => cb.status === "applied"))
    })
  )

  it.effect("out-of-order callbacks buffer and cascade, stale and invalid callbacks are rejected", () =>
    Effect.gen(function*() {
      const tenantId = "t-ooo"
      const payments = yield* PaymentService
      const channel = yield* MockPaymentChannel
      const tenantTx = yield* TenantTx
      const paymentsRepo = yield* PaymentsRepo
      const orders = yield* OrderService

      const setup = yield* setupPendingPayment(tenantId, "cust-ooo", skuIdFor(tenantId, "one"), "ooo")
      const callbacks = yield* channel.buildPaymentCallbacks({
        tenantId,
        paymentId: setup.paymentId,
        providerPaymentId: setup.payment.providerPaymentId,
        orderId: setup.orderId,
        amountCents: setup.payment.amountCents,
        currency: setup.payment.currency
      })
      const created = callbacks[0]
      const paid = callbacks[1]
      const captured = callbacks[2]
      if (created === undefined || paid === undefined || captured === undefined) {
        return yield* Effect.die("missing callbacks")
      }

      const firstCaptured = yield* payments.handleCallback({
        provider: "mock",
        payload: captured.payload,
        signature: captured.signature
      })
      assert.strictEqual(firstCaptured.outcome, "buffered")
      assert.strictEqual(firstCaptured.paymentStatus, "initiated")
      assert.deepStrictEqual(firstCaptured.appliedEventIds, [])

      const firstPaid = yield* payments.handleCallback({
        provider: "mock",
        payload: paid.payload,
        signature: paid.signature
      })
      assert.strictEqual(firstPaid.outcome, "buffered")
      assert.strictEqual(firstPaid.paymentStatus, "initiated")
      assert.deepStrictEqual(firstPaid.appliedEventIds, [])

      const firstCreated = yield* payments.handleCallback({
        provider: "mock",
        payload: created.payload,
        signature: created.signature
      })
      assert.strictEqual(firstCreated.outcome, "applied")
      assert.strictEqual(firstCreated.paymentStatus, "captured")
      assert.deepStrictEqual(firstCreated.appliedEventIds, [
        created.payload.eventId,
        paid.payload.eventId,
        captured.payload.eventId
      ])

      const viewAfterCascade = yield* orders.getOrder(setup.customer, setup.orderId)
      assert.strictEqual(viewAfterCascade.order.status, "paid")
      assert.strictEqual(viewAfterCascade.order.paidCents, 10000)
      assert.strictEqual(viewAfterCascade.order.commissionCents, 500)

      const ledgerAfterCascade = yield* ledgerForTenant(tenantId)
      assert.strictEqual(ledgerAfterCascade.transactions.length, 1)

      const stalePayload: CallbackPayload = {
        ...captured.payload,
        eventId: "evt-stale-1",
        idempotencyKey: "idem-stale-1",
        type: "payment.created",
        occurredAtMs: 999
      }
      const staleResult = yield* payments.handleCallback({
        provider: "mock",
        payload: stalePayload,
        signature: signPayload(stalePayload)
      })
      assert.strictEqual(staleResult.outcome, "stale")
      assert.strictEqual(staleResult.paymentStatus, "captured")
      assert.deepStrictEqual(staleResult.appliedEventIds, [])

      const reusedKeyPayload: CallbackPayload = {
        ...captured.payload,
        eventId: "evt-reused-key-1",
        idempotencyKey: created.payload.idempotencyKey,
        type: "payment.created",
        occurredAtMs: 1000
      }
      const reusedKeyError = yield* payments
        .handleCallback({
          provider: "mock",
          payload: reusedKeyPayload,
          signature: signPayload(reusedKeyPayload)
        })
        .pipe(Effect.flip)
      assert.strictEqual(reusedKeyError._tag, "IdempotencyConflictError")
      if (reusedKeyError._tag === "IdempotencyConflictError") {
        assert.strictEqual(reusedKeyError.key, created.payload.idempotencyKey)
      }

      const badSigPayload: CallbackPayload = {
        ...captured.payload,
        eventId: "evt-bad-sig-1",
        idempotencyKey: "idem-bad-sig-1",
        type: "payment.created",
        occurredAtMs: 1001
      }
      const badSigError = yield* payments
        .handleCallback({
          provider: "mock",
          payload: badSigPayload,
          signature: "deadbeef"
        })
        .pipe(Effect.flip)
      assert.strictEqual(badSigError._tag, "InvalidSignatureError")

      const missingSigError = yield* payments
        .handleCallback({
          provider: "mock",
          payload: badSigPayload,
          signature: undefined
        })
        .pipe(Effect.flip)
      assert.strictEqual(missingSigError._tag, "InvalidSignatureError")

      const unknownProviderError = yield* payments
        .handleCallback({
          provider: "other",
          payload: badSigPayload,
          signature: signPayload(badSigPayload)
        })
        .pipe(Effect.flip)
      assert.strictEqual(unknownProviderError._tag, "PaymentError")

      const callbackRows: ReadonlyArray<PaymentCallbackRecord> = yield* tenantTx.run(
        tenantId,
        paymentsRepo.listCallbacksByPayment(tenantId, setup.paymentId)
      )
      assert.strictEqual(callbackRows.length, 4)
      assert.strictEqual(callbackRows.filter((row) => row.status === "stale_ignored").length, 1)

      const paymentInDb = yield* tenantTx.run(tenantId, paymentsRepo.findPayment(tenantId, setup.paymentId))
      assert.strictEqual(paymentInDb?.status, "captured")

      const ledgerAfterRejects = yield* ledgerForTenant(tenantId)
      assert.strictEqual(ledgerAfterRejects.transactions.length, 1)
    })
  )

  it.effect("full refund after delivery reverses commission and receivable and restocks inventory", () =>
    Effect.gen(function*() {
      const tenantId = "t-ref-full"
      const payments = yield* PaymentService
      const orders = yield* OrderService
      const refunds = yield* RefundService
      const outboxService = yield* OutboxService
      const probe = yield* InventoryProbe
      const tenantTx = yield* TenantTx
      const ordersRepo = yield* OrdersRepo
      const paymentsRepo = yield* PaymentsRepo

      const setup = yield* setupPaidOrder(tenantId, "cust-ref-full", skuIdFor(tenantId, "one"), 1, "ref-full")
      const skuOne = skuIdFor(tenantId, "one")
      yield* outboxService.processDue(tenantId)
      const shipped = yield* orders.deliverOrder(setup.merchant, setup.orderId, {
        carrier: "SF Express",
        trackingNo: "SF-REF-FULL-1"
      })
      assert.strictEqual(shipped.order.status, "shipped")
      assert.strictEqual(shipped.shipment?.status, "shipped")

      yield* probe.clearCalls
      const stockBefore = yield* probe.stockOf(skuOne)

      const result = yield* refunds.requestRefund(setup.merchant, setup.orderId, {
        reason: "full",
        amountCents: null,
        idempotencyKey: "refund-full-1"
      })
      assert.strictEqual(result.refund.status, "succeeded")
      assert.strictEqual(result.refund.amountCents, 10000)
      assert.strictEqual(result.refund.reason, "full")
      assert.strictEqual(result.refund.providerRefundId, `mockref_${result.refund.id}`)
      assert.strictEqual(result.refund.commissionReversalCents, 500)
      assert.strictEqual(result.refund.receivableReversalCents, 9500)
      assert.strictEqual(result.order.status, "refunded")
      assert.strictEqual(result.order.refundedCents, 10000)
      assert.strictEqual(result.order.refundedCommissionCents, 500)
      assert.strictEqual(result.order.refundedReceivableCents, 9500)

      const replay = yield* refunds.requestRefund(setup.merchant, setup.orderId, {
        reason: "full",
        amountCents: null,
        idempotencyKey: "refund-full-1"
      })
      assert.strictEqual(replay.refund.id, result.refund.id)
      assert.strictEqual(replay.order.status, "refunded")

      const conflicting = yield* refunds
        .requestRefund(setup.merchant, setup.orderId, {
          reason: "partial",
          amountCents: 100,
          idempotencyKey: "refund-full-1"
        })
        .pipe(Effect.flip)
      assert.strictEqual(conflicting._tag, "IdempotencyConflictError")

      const ledger = yield* ledgerForTenant(tenantId)
      assert.strictEqual(ledger.transactions.length, 2)
      const refundTx = ledger.transactions.find((tx) => tx.kind === "refund")
      assert.isDefined(refundTx)
      if (refundTx === undefined) return yield* Effect.die("missing refund ledger transaction")
      const refundEntries = entriesFor(ledger.entries, [refundTx.id])
      assert.strictEqual(refundEntries.length, 3)
      assert.strictEqual(sumEntries(refundEntries, "platform_commission", "debit"), 500)
      assert.strictEqual(sumEntries(refundEntries, "merchant_receivable", "debit"), 9500)
      assert.strictEqual(sumEntries(refundEntries, "refund", "credit"), 10000)
      assert.isTrue(
        entriesBalanced(
          refundEntries.map((entry) => ({
            account: entry.account,
            direction: entry.direction,
            amountCents: entry.amountCents
          }))
        )
      )

      const calls = yield* probe.calls
      assert.strictEqual(calls.filter((call) => call === `restock:${setup.orderId}`).length, 1)
      assert.strictEqual((yield* probe.stockOf(skuOne)), stockBefore + 1)

      const items = yield* tenantTx.run(tenantId, ordersRepo.listOrderItems(tenantId, setup.orderId))
      assert.isTrue(items.every((item) => item.restocked))

      const paymentAfter = yield* tenantTx.run(tenantId, paymentsRepo.findPayment(tenantId, setup.paymentId))
      assert.strictEqual(paymentAfter?.status, "refunded")

      const secondRefund = yield* refunds
        .requestRefund(setup.merchant, setup.orderId, {
          reason: "full",
          amountCents: null,
          idempotencyKey: "refund-full-2"
        })
        .pipe(Effect.flip)
      assert.strictEqual(secondRefund._tag, "PolicyRejectedError")
      if (secondRefund._tag === "PolicyRejectedError") {
        assert.strictEqual(secondRefund.code, "nothing_to_refund")
      }

      const paymentStillCaptured = yield* payments.confirmMockPayment(setup.customer, setup.paymentId)
      assert.strictEqual(paymentStillCaptured.payment.status, "refunded")
    })
  )

  it.effect("partial refunds reverse commission proportionally and restore previous status until fully refunded", () =>
    Effect.gen(function*() {
      const tenantId = "t-ref-partial"
      const refunds = yield* RefundService
      const tenantTx = yield* TenantTx
      const paymentsRepo = yield* PaymentsRepo

      const two = skuIdFor(tenantId, "two")
      const setup = yield* setupPaidOrder(tenantId, "cust-ref-partial", two, 1, "ref-partial")
      assert.strictEqual(setup.order.payableCents, 333)
      assert.strictEqual(setup.order.paidCents, 333)
      assert.strictEqual(setup.order.commissionCents, 16)
      assert.strictEqual(setup.order.status, "paid")

      const missingAmount = yield* refunds
        .requestRefund(setup.merchant, setup.orderId, {
          reason: "partial",
          amountCents: null,
          idempotencyKey: "partial-missing-1"
        })
        .pipe(Effect.flip)
      assert.strictEqual(missingAmount._tag, "ValidationError")

      const tooLarge = yield* refunds
        .requestRefund(setup.merchant, setup.orderId, {
          reason: "partial",
          amountCents: 334,
          idempotencyKey: "partial-large-1"
        })
        .pipe(Effect.flip)
      assert.strictEqual(tooLarge._tag, "ValidationError")

      const first = yield* refunds.requestRefund(setup.merchant, setup.orderId, {
        reason: "partial",
        amountCents: 111,
        idempotencyKey: "partial-1"
      })
      assert.strictEqual(first.order.status, "paid")
      assert.strictEqual(first.order.refundedCents, 111)
      assert.strictEqual(first.order.refundedCommissionCents, 5)
      assert.strictEqual(first.order.refundedReceivableCents, 106)
      assert.strictEqual(first.refund.commissionReversalCents, 5)
      assert.strictEqual(first.refund.receivableReversalCents, 106)

      const second = yield* refunds.requestRefund(setup.merchant, setup.orderId, {
        reason: "partial",
        amountCents: 111,
        idempotencyKey: "partial-2"
      })
      assert.strictEqual(second.order.status, "paid")
      assert.strictEqual(second.order.refundedCents, 222)
      assert.strictEqual(second.order.refundedCommissionCents, 10)
      assert.strictEqual(second.order.refundedReceivableCents, 212)
      assert.strictEqual(second.refund.commissionReversalCents, 5)
      assert.strictEqual(second.refund.receivableReversalCents, 106)

      const paymentMidway = yield* tenantTx.run(tenantId, paymentsRepo.findPayment(tenantId, setup.paymentId))
      assert.strictEqual(paymentMidway?.status, "captured")

      const third = yield* refunds.requestRefund(setup.merchant, setup.orderId, {
        reason: "partial",
        amountCents: 111,
        idempotencyKey: "partial-3"
      })
      assert.strictEqual(third.order.status, "refunded")
      assert.strictEqual(third.order.refundedCents, 333)
      assert.strictEqual(third.order.refundedCommissionCents, 16)
      assert.strictEqual(third.order.refundedReceivableCents, 317)
      assert.strictEqual(third.refund.commissionReversalCents, 6)
      assert.strictEqual(third.refund.receivableReversalCents, 105)

      const ledger = yield* ledgerForTenant(tenantId)
      const refundTxs = ledger.transactions.filter((tx) => tx.kind === "refund")
      assert.strictEqual(refundTxs.length, 3)
      const allRefundEntries = entriesFor(
        ledger.entries,
        refundTxs.map((tx) => tx.id)
      )
      assert.strictEqual(sumEntries(allRefundEntries, "platform_commission", "debit"), 16)
      assert.strictEqual(sumEntries(allRefundEntries, "merchant_receivable", "debit"), 317)
      assert.strictEqual(sumEntries(allRefundEntries, "refund", "credit"), 333)

      const paymentAfter = yield* tenantTx.run(tenantId, paymentsRepo.findPayment(tenantId, setup.paymentId))
      assert.strictEqual(paymentAfter?.status, "refunded")

      const fourth = yield* refunds
        .requestRefund(setup.merchant, setup.orderId, {
          reason: "partial",
          amountCents: 1,
          idempotencyKey: "partial-4"
        })
        .pipe(Effect.flip)
      assert.strictEqual(fourth._tag, "PolicyRejectedError")
    })
  )

  it.effect("timeout refund is rejected before the deadline and succeeds after it", () =>
    Effect.gen(function*() {
      const tenantId = "t-ref-timeout"
      const refunds = yield* RefundService
      const probe = yield* InventoryProbe

      const setup = yield* setupPaidOrder(tenantId, "cust-ref-timeout", skuIdFor(tenantId, "one"), 1, "ref-timeout")
      assert.strictEqual(setup.order.status, "paid")
      const paidAtMs = setup.order.paidAtMs
      assert.isNotNull(paidAtMs)
      if (paidAtMs === null) return yield* Effect.die("missing paidAtMs")

      const early = yield* refunds
        .requestRefund(setup.merchant, setup.orderId, {
          reason: "timeout",
          amountCents: null,
          idempotencyKey: "timeout-early"
        })
        .pipe(Effect.flip)
      assert.strictEqual(early._tag, "PolicyRejectedError")
      if (early._tag === "PolicyRejectedError") {
        assert.strictEqual(early.code, "timeout_not_reached")
      }

      const ledgerBefore = yield* ledgerForTenant(tenantId)
      assert.strictEqual(ledgerBefore.transactions.length, 1)

      yield* probe.clearCalls
      yield* TestClock.setTime(paidAtMs + 86400 * 1000 + 1)

      const late = yield* refunds.requestRefund(setup.merchant, setup.orderId, {
        reason: "timeout",
        amountCents: null,
        idempotencyKey: "timeout-late"
      })
      assert.strictEqual(late.refund.status, "succeeded")
      assert.strictEqual(late.refund.reason, "timeout")
      assert.strictEqual(late.refund.amountCents, 10000)
      assert.strictEqual(late.order.status, "refunded")
      assert.strictEqual(late.order.refundedCents, 10000)

      const calls = yield* probe.calls
      assert.strictEqual(calls.filter((call) => call === `restock:${setup.orderId}`).length, 1)
    })
  )

  it.effect("config overrides change commission and disable partial refunds", () =>
    Effect.gen(function*() {
      const tenantId = "t-ref-config"
      const refunds = yield* RefundService
      const tenantTx = yield* TenantTx

      const policy: RefundPolicy = { ...DEFAULT_CONFIG.refundPolicy, allowPartialRefund: false }
      yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const settings = yield* SettingsRepo
          yield* settings.upsertTenant(tenantId, "refund_policy", policy, 1, "test")
          yield* settings.upsertTenant(tenantId, "commission_bps", 1000, 1, "test")
        })
      )

      const setup = yield* setupPaidOrder(tenantId, "cust-ref-config", skuIdFor(tenantId, "one"), 1, "ref-config")
      assert.strictEqual(setup.order.paidCents, 10000)
      assert.strictEqual(setup.order.commissionCents, 1000)

      const rejected = yield* refunds
        .requestRefund(setup.merchant, setup.orderId, {
          reason: "partial",
          amountCents: 111,
          idempotencyKey: "config-partial-1"
        })
        .pipe(Effect.flip)
      assert.strictEqual(rejected._tag, "PolicyRejectedError")
      if (rejected._tag === "PolicyRejectedError") {
        assert.strictEqual(rejected.code, "partial_refund_disabled")
      }

      const full = yield* refunds.requestRefund(setup.merchant, setup.orderId, {
        reason: "full",
        amountCents: null,
        idempotencyKey: "config-full-1"
      })
      assert.strictEqual(full.refund.commissionReversalCents, 1000)
      assert.strictEqual(full.refund.receivableReversalCents, 9000)
      assert.strictEqual(full.order.status, "refunded")
      assert.strictEqual(full.order.refundedCommissionCents, 1000)
      assert.strictEqual(full.order.refundedReceivableCents, 9000)
    })
  )

  it.effect("cancel order releases inventory and checkout rejects an empty cart", () =>
    Effect.gen(function*() {
      const tenantId = "t-cancel"
      const carts = yield* CartService
      const orders = yield* OrderService
      const probe = yield* InventoryProbe
      const customer = customerCtx(tenantId, "cust-cancel")
      const merchant = merchantCtx(tenantId)
      const skuOne = skuIdFor(tenantId, "one")
      yield* seedCatalog(tenantId)

      const cart = yield* carts.getOrCreateCart(customer)
      const emptyCheckout = yield* carts
        .checkout(customer, cart.cart.id, { idempotencyKey: "chk-empty", couponCode: null })
        .pipe(Effect.flip)
      assert.strictEqual(emptyCheckout._tag, "ValidationError")

      const withItem = yield* carts.addItem(customer, cart.cart.id, { skuId: skuOne, qty: 1 })
      assert.strictEqual(withItem.items.length, 1)

      const order = yield* carts.checkout(customer, cart.cart.id, {
        idempotencyKey: "chk-cancel",
        couponCode: null
      })
      assert.strictEqual(order.status, "pending_payment")

      const notDeliverable = yield* orders
        .deliverOrder(merchant, order.id, { carrier: "SF Express", trackingNo: "SF-CANCEL-1" })
        .pipe(Effect.flip)
      assert.strictEqual(notDeliverable._tag, "PolicyRejectedError")
      if (notDeliverable._tag === "PolicyRejectedError") {
        assert.strictEqual(notDeliverable.code, "shipment_not_created")
      }

      yield* probe.clearCalls
      const cancelled = yield* orders.cancelOrder(merchant, order.id)
      assert.strictEqual(cancelled.order.status, "cancelled")
      assert.strictEqual(cancelled.order.cancelReason, "cancelled_by_merchant")

      const calls = yield* probe.calls
      assert.isTrue(calls.includes(`release:${order.id}`))

      const cancelledAgain = yield* orders.cancelOrder(merchant, order.id).pipe(Effect.flip)
      assert.strictEqual(cancelledAgain._tag, "InvalidTransitionError")

      const myOrders = yield* orders.listMyOrders(customer, { status: undefined, limit: 10 })
      assert.strictEqual(myOrders.length, 1)
      assert.strictEqual(myOrders[0]?.id, order.id)
      assert.strictEqual(myOrders[0]?.status, "cancelled")

      const tenantOrders = yield* orders.listTenantOrders(merchant, { status: "cancelled", limit: 10 })
      assert.strictEqual(tenantOrders.length, 1)

      const otherCustomer = customerCtx(tenantId, "cust-other")
      const hidden = yield* orders.getOrder(otherCustomer, order.id).pipe(Effect.flip)
      assert.strictEqual(hidden._tag, "NotFoundError")

      const checkedCart = yield* carts.getCart(customer, cart.cart.id)
      assert.strictEqual(checkedCart.cart.status, "checked_out")
      const addAfterCheckout = yield* carts
        .addItem(customer, cart.cart.id, { skuId: skuOne, qty: 1 })
        .pipe(Effect.flip)
      assert.strictEqual(addAfterCheckout._tag, "PolicyRejectedError")
    })
  )
})
