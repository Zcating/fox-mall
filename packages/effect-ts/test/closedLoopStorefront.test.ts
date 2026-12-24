import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { ConfigService } from "../src/application/configService.ts"
import { RefundRequestService } from "../src/application/finance.ts"
import { OrderService } from "../src/application/orders.ts"
import { OutboxService } from "../src/application/outboxService.ts"
import { LedgerRepo, OutboxRepo, TenantTx } from "../src/application/ports.ts"
import {
  CustomerProfileService,
  PublicStorefrontService,
  StorefrontCartService,
  StorefrontOrderService
} from "../src/application/storefront.ts"
import {
  DEFAULT_LEAF_CATEGORY_ID,
  type CouponSelection,
  type CustomerAddressInput,
  type StorefrontCart
} from "../src/domain/commerce.ts"
import type { AppError } from "../src/domain/errors.ts"
import type { RequestContext, Role } from "../src/domain/identity.ts"
import { entriesBalanced, type LedgerEntry } from "../src/domain/ledger.ts"
import type { OrderView } from "../src/domain/orders.ts"
import { appLayersFor } from "../src/infra/appLayers.ts"
import { PlatformDb } from "../src/infra/db/Database.ts"
import { TestAppConfigLive, TestDbLive } from "./support/testLayers.ts"

const TestLive = appLayersFor(TestDbLive).pipe(Layer.provide(TestAppConfigLive), Layer.orDie)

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

const customerCtx = (userId: string): RequestContext => ctxFor("platform", ["customer"], userId)
const merchantAdminCtx = (tenantId: string): RequestContext =>
  ctxFor(tenantId, ["merchant_admin"], `admin-${tenantId}`)
const merchantSupportCtx = (tenantId: string): RequestContext =>
  ctxFor(tenantId, ["merchant_support"], `support-${tenantId}`)
const platformAdminCtx = ctxFor("platform", ["platform_admin"], "platform-admin")

const seedMerchant = (
  tenantId: string,
  options: {
    readonly status?: "active" | "suspended"
    readonly shop?: {
      readonly displayName: string
      readonly logoUrl: string | null
      readonly announcement: string | null
    }
  } = {}
) =>
  Effect.gen(function*() {
    const db = yield* PlatformDb
    const status = options.status ?? "active"
    yield* db.sql`
      INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
      VALUES (${tenantId}, ${tenantId}, ${`Merchant ${tenantId}`}, 'merchant', ${status}, NULL, 0, 0)
      ON CONFLICT (id) DO NOTHING
    `
    if (options.shop !== undefined) {
      yield* db.sql`
        INSERT INTO shop_profiles (tenant_id, display_name, logo_url, announcement, updated_by, created_at_ms, updated_at_ms)
        VALUES (
          ${tenantId}, ${options.shop.displayName}, ${options.shop.logoUrl},
          ${options.shop.announcement}, 'test', 0, 0
        )
        ON CONFLICT (tenant_id) DO NOTHING
      `
    }
  })

const seedCustomerUser = (userId: string, name: string) =>
  Effect.gen(function*() {
    const db = yield* PlatformDb
    yield* db.sql`
      INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
      VALUES ('platform', 'platform', 'Platform', 'platform', 'active', NULL, 0, 0)
      ON CONFLICT (id) DO NOTHING
    `
    yield* db.sql`
      INSERT INTO users (id, tenant_id, subject, email, name, roles, created_at_ms)
      VALUES (
        ${userId}, 'platform', ${`sub-${userId}`}, ${`${userId}@test.local`},
        ${name}, '["customer"]'::jsonb, 0
      )
      ON CONFLICT (id) DO NOTHING
    `
  })

const seedSku = (input: {
  readonly tenantId: string
  readonly productId: string
  readonly skuId: string
  readonly warehouseId: string
  readonly title: string
  readonly skuName: string
  readonly priceCents: number
  readonly available: number
  readonly productStatus?: "approved" | "draft"
  readonly skuStatus?: "active" | "inactive"
}) =>
  Effect.gen(function*() {
    const db = yield* PlatformDb
    const productStatus = input.productStatus ?? "approved"
    const skuStatus = input.skuStatus ?? "active"
    yield* db.sql`
      INSERT INTO warehouses (id, tenant_id, code, name, created_at_ms)
      VALUES (${input.warehouseId}, ${input.tenantId}, ${input.warehouseId}, ${input.warehouseId}, 0)
      ON CONFLICT (id) DO NOTHING
    `
    yield* db.sql`
      INSERT INTO products (
        id, tenant_id, title, description, status, review_note, idempotency_key,
        created_at_ms, updated_at_ms, category_id
      ) VALUES (
        ${input.productId}, ${input.tenantId}, ${input.title}, 'desc', ${productStatus}, NULL,
        ${`idem-${input.productId}`}, 0, 0, ${DEFAULT_LEAF_CATEGORY_ID}
      )
      ON CONFLICT (id) DO NOTHING
    `
    yield* db.sql`
      INSERT INTO skus (id, tenant_id, product_id, code, name, price_cents, currency, status, created_at_ms, updated_at_ms)
      VALUES (
        ${input.skuId}, ${input.tenantId}, ${input.productId}, ${`code-${input.skuId}`},
        ${input.skuName}, ${input.priceCents}, 'CNY', ${skuStatus}, 0, 0
      )
      ON CONFLICT (id) DO NOTHING
    `
    yield* db.sql`
      INSERT INTO inventory (tenant_id, sku_id, warehouse_id, on_hand, reserved, available)
      VALUES (
        ${input.tenantId}, ${input.skuId}, ${input.warehouseId},
        ${input.available}, 0, ${input.available}
      )
      ON CONFLICT (tenant_id, sku_id, warehouse_id) DO NOTHING
    `
  })

const addressInput = (overrides: Partial<CustomerAddressInput>): CustomerAddressInput => ({
  recipientName: "Alice",
  phone: "13800000000",
  province: "Province",
  city: "City",
  district: "District",
  detail: "Street 1",
  isDefault: true,
  ...overrides
})

const createAddress = (ctx: RequestContext, overrides: Partial<CustomerAddressInput> = {}) =>
  Effect.gen(function*() {
    const profile = yield* CustomerProfileService
    return yield* profile.createAddress(ctx, addressInput(overrides))
  })

const addAndCheckout = (input: {
  readonly customer: RequestContext
  readonly skuId: string
  readonly qty: number
  readonly addressId: string
  readonly checkoutKey: string
  readonly merchantTenantId: string
  readonly coupons?: ReadonlyArray<CouponSelection>
}) =>
  Effect.gen(function*() {
    const cart = yield* StorefrontCartService
    yield* cart.addItem(input.customer, input.skuId, input.qty)
    const result = yield* cart.checkout(input.customer, {
      idempotencyKey: input.checkoutKey,
      addressId: input.addressId,
      coupons: input.coupons ?? []
    })
    return yield* requireOrderView(result.orders, input.merchantTenantId)
  })

const requireOrderView = (views: ReadonlyArray<OrderView>, tenantId: string) =>
  Effect.gen(function*() {
    const view = views.find((entry) => entry.order.tenantId === tenantId)
    if (view === undefined) return yield* Effect.die(`missing order view for tenant ${tenantId}`)
    return view
  })

const requireCartGroup = (cart: StorefrontCart, tenantId: string) =>
  Effect.gen(function*() {
    const group = cart.groups.find((entry) => entry.tenantId === tenantId)
    if (group === undefined) return yield* Effect.die(`missing cart group for tenant ${tenantId}`)
    return group
  })

const payAndCapture = (customer: RequestContext, tenantId: string, orderId: string, key: string) =>
  Effect.gen(function*() {
    const orders = yield* StorefrontOrderService
    const payment = yield* orders.payOrder(customer, tenantId, orderId, { idempotencyKey: key })
    const confirmed = yield* orders.confirmMockPayment(customer, tenantId, payment.id)
    return { payment, confirmed }
  })

const deliver = (merchant: RequestContext, orderId: string, carrier: string, trackingNo: string) =>
  Effect.gen(function*() {
    const orders = yield* OrderService
    return yield* orders.deliverOrder(merchant, orderId, { carrier, trackingNo })
  })

const processOutbox = (tenantId: string) =>
  Effect.gen(function*() {
    const outbox = yield* OutboxService
    return yield* outbox.processDue(tenantId)
  })

const loadLedger = (tenantId: string) =>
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

const entriesFor = (
  entries: ReadonlyArray<LedgerEntry>,
  transactionIds: ReadonlyArray<string>
): ReadonlyArray<LedgerEntry> => entries.filter((entry) => transactionIds.includes(entry.transactionId))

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

const ledgerEntriesBalanced = (entries: ReadonlyArray<LedgerEntry>): boolean =>
  entriesBalanced(
    entries.map((entry) => ({
      account: entry.account,
      direction: entry.direction,
      amountCents: entry.amountCents
    }))
  )

const findOutboxEvent = (tenantId: string, eventId: string) =>
  Effect.gen(function*() {
    const tenantTx = yield* TenantTx
    const outboxRepo = yield* OutboxRepo
    return yield* tenantTx.run(tenantId, outboxRepo.findByEventId(tenantId, eventId))
  })

const countOutboxEvents = (tenantId: string, eventId: string) =>
  Effect.gen(function*() {
    const db = yield* PlatformDb
    const rows = yield* db.sql<{ readonly count: number }>`
      SELECT COUNT(*)::int AS count FROM outbox_events
      WHERE tenant_id = ${tenantId} AND event_id = ${eventId}
    `
    return rows[0]?.count ?? 0
  })

const readOrderCount = (filter: { readonly tenantId: string | null; readonly customerId: string | null }) =>
  Effect.gen(function*() {
    const db = yield* PlatformDb
    const rows = yield* db.sql<{ readonly count: number }>`
      SELECT COUNT(*)::int AS count FROM orders
      WHERE (${filter.tenantId}::text IS NULL OR tenant_id = ${filter.tenantId})
        AND (${filter.customerId}::text IS NULL OR customer_id = ${filter.customerId})
    `
    return rows[0]?.count ?? 0
  })

const readInventoryLevel = (tenantId: string, skuId: string, warehouseId: string) =>
  Effect.gen(function*() {
    const db = yield* PlatformDb
    const rows = yield* db.sql<{
      readonly on_hand: number
      readonly reserved: number
      readonly available: number
    }>`
      SELECT on_hand, reserved, available FROM inventory
      WHERE tenant_id = ${tenantId} AND sku_id = ${skuId} AND warehouse_id = ${warehouseId}
    `
    const row = rows[0]
    if (row === undefined) return yield* Effect.die(`inventory level missing: ${skuId}`)
    return row
  })

const readReservations = (tenantId: string, orderId: string) =>
  Effect.gen(function*() {
    const db = yield* PlatformDb
    return yield* db.sql<{
      readonly sku_id: string
      readonly qty: number
      readonly status: string
    }>`
      SELECT sku_id, qty, status FROM inventory_reservations
      WHERE tenant_id = ${tenantId} AND order_id = ${orderId}
      ORDER BY sku_id ASC
    `
  })

const readCartStatus = (cartId: string) =>
  Effect.gen(function*() {
    const db = yield* PlatformDb
    const rows = yield* db.sql<{ readonly status: string }>`
      SELECT status FROM carts WHERE id = ${cartId}
    `
    return rows[0]?.status
  })

const readOrderEvents = (tenantId: string, orderId: string) =>
  Effect.gen(function*() {
    const db = yield* PlatformDb
    return yield* db.sql<{
      readonly event_type: string
      readonly from_status: string
      readonly to_status: string
    }>`
      SELECT event_type, from_status, to_status FROM order_events
      WHERE tenant_id = ${tenantId} AND order_id = ${orderId}
      ORDER BY created_at_ms ASC, id ASC
    `
  })

const readRefundCount = (tenantId: string, orderId: string) =>
  Effect.gen(function*() {
    const db = yield* PlatformDb
    const rows = yield* db.sql<{ readonly count: number }>`
      SELECT COUNT(*)::int AS count FROM refunds
      WHERE tenant_id = ${tenantId} AND order_id = ${orderId}
    `
    return rows[0]?.count ?? 0
  })

const assertPolicyCode = (error: AppError, code: string): void => {
  assert.strictEqual(error._tag, "PolicyRejectedError")
  if (error._tag === "PolicyRejectedError") {
    assert.strictEqual(error.code, code)
  }
}

const expectValidationError = (error: AppError, message?: string): void => {
  assert.strictEqual(error._tag, "ValidationError")
  if (message !== undefined && error._tag === "ValidationError") {
    assert.strictEqual(error.message, message)
  }
}

layer(TestLive)("closed loop storefront", (it) => {
  it.effect("cart groups cross-merchant items with per-merchant coupon previews and rejects invalid items", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(1_000_000)
      yield* seedMerchant("m-cart-1", {
        shop: {
          displayName: "Cart One Display",
          logoUrl: "https://logo.example/cart1.png",
          announcement: "Welcome"
        }
      })
      yield* seedMerchant("m-cart-2")
      yield* seedMerchant("m-cart-susp", { status: "suspended" })
      yield* seedCustomerUser("cust-cart-1", "Cara")
      yield* seedSku({
        tenantId: "m-cart-1",
        productId: "prod-cart-1a",
        skuId: "sku-cart-1a",
        warehouseId: "wh-cart-1",
        title: "Cart Phone",
        skuName: "Cart Phone Small",
        priceCents: 3000,
        available: 5
      })
      yield* seedSku({
        tenantId: "m-cart-1",
        productId: "prod-cart-1b",
        skuId: "sku-cart-1b",
        warehouseId: "wh-cart-1",
        title: "Cart Cable",
        skuName: "Cart Cable Long",
        priceCents: 800,
        available: 2
      })
      yield* seedSku({
        tenantId: "m-cart-1",
        productId: "prod-cart-1c",
        skuId: "sku-cart-1c",
        warehouseId: "wh-cart-1",
        title: "Inactive Sku",
        skuName: "Inactive",
        priceCents: 100,
        available: 5,
        skuStatus: "inactive"
      })
      yield* seedSku({
        tenantId: "m-cart-1",
        productId: "prod-cart-1d",
        skuId: "sku-cart-1d",
        warehouseId: "wh-cart-1",
        title: "Draft Product",
        skuName: "Draft",
        priceCents: 100,
        available: 5,
        productStatus: "draft"
      })
      yield* seedSku({
        tenantId: "m-cart-1",
        productId: "prod-cart-1e",
        skuId: "sku-cart-1e",
        warehouseId: "wh-cart-1",
        title: "Empty Stock",
        skuName: "Empty",
        priceCents: 500,
        available: 0
      })
      yield* seedSku({
        tenantId: "m-cart-2",
        productId: "prod-cart-2a",
        skuId: "sku-cart-2a",
        warehouseId: "wh-cart-2",
        title: "Cart Tablet",
        skuName: "Cart Tablet Pro",
        priceCents: 4000,
        available: 3
      })
      yield* seedSku({
        tenantId: "m-cart-susp",
        productId: "prod-cart-sa",
        skuId: "sku-cart-sa",
        warehouseId: "wh-cart-s",
        title: "Suspended Item",
        skuName: "Suspended",
        priceCents: 900,
        available: 3
      })

      const config = yield* ConfigService
      const override = yield* config.setTenantOverride(merchantAdminCtx("m-cart-2"), "coupon_rules", {
        enabled: true,
        coupons: [
          { code: "M2", minSubtotalCents: 1000, discountCents: 300, validUntilMs: 1_500_000 },
          { code: "M2HIGH", minSubtotalCents: 999999, discountCents: 10, validUntilMs: 1_500_000 },
          { code: "M2EXP", minSubtotalCents: 1, discountCents: 50, validUntilMs: 500_000 }
        ]
      })
      assert.strictEqual(override.effective.couponRules.coupons.length, 3)

      const cart = yield* StorefrontCartService
      const buyer = customerCtx("cust-cart-1")

      const empty = yield* cart.getCart(buyer)
      assert.isTrue(empty.cartId.length > 0)
      assert.deepStrictEqual(empty.groups, [])
      assert.strictEqual(empty.totalSubtotalCents, 0)
      assert.strictEqual(empty.totalItems, 0)

      const zeroQty = yield* cart.addItem(buyer, "sku-cart-1a", 0).pipe(Effect.flip)
      expectValidationError(zeroQty, "qty must be a positive integer")
      const negativeQty = yield* cart.addItem(buyer, "sku-cart-1a", -1).pipe(Effect.flip)
      expectValidationError(negativeQty, "qty must be a positive integer")
      const fractionalQty = yield* cart.addItem(buyer, "sku-cart-1a", 1.5).pipe(Effect.flip)
      expectValidationError(fractionalQty, "qty must be a positive integer")
      const missingSku = yield* cart.addItem(buyer, "missing-sku", 1).pipe(Effect.flip)
      assert.strictEqual(missingSku._tag, "NotFoundError")
      const inactiveSku = yield* cart.addItem(buyer, "sku-cart-1c", 1).pipe(Effect.flip)
      expectValidationError(inactiveSku, "sku not sellable: sku-cart-1c")
      const draftSku = yield* cart.addItem(buyer, "sku-cart-1d", 1).pipe(Effect.flip)
      expectValidationError(draftSku, "sku not sellable: sku-cart-1d")
      const suspendedSku = yield* cart.addItem(buyer, "sku-cart-sa", 1).pipe(Effect.flip)
      expectValidationError(suspendedSku, "sku not sellable: sku-cart-sa")
      const emptyStock = yield* cart.addItem(buyer, "sku-cart-1e", 1).pipe(Effect.flip)
      assert.strictEqual(emptyStock._tag, "OutOfStockError")
      if (emptyStock._tag === "OutOfStockError") {
        assert.strictEqual(emptyStock.skuId, "sku-cart-1e")
        assert.strictEqual(emptyStock.requested, 1)
        assert.strictEqual(emptyStock.available, 0)
      }
      const overAvailable = yield* cart.addItem(buyer, "sku-cart-1b", 3).pipe(Effect.flip)
      assert.strictEqual(overAvailable._tag, "OutOfStockError")
      if (overAvailable._tag === "OutOfStockError") {
        assert.strictEqual(overAvailable.requested, 3)
        assert.strictEqual(overAvailable.available, 2)
      }
      const stillEmpty = yield* cart.getCart(buyer)
      assert.deepStrictEqual(stillEmpty.groups, [])

      const afterAdd2 = yield* cart.addItem(buyer, "sku-cart-1a", 2)
      assert.strictEqual(afterAdd2.totalItems, 2)
      assert.strictEqual(afterAdd2.totalSubtotalCents, 6000)
      const afterAdd1 = yield* cart.addItem(buyer, "sku-cart-1a", 1)
      assert.strictEqual(afterAdd1.totalItems, 3)
      assert.strictEqual(afterAdd1.totalSubtotalCents, 9000)

      const crossMerchant = yield* cart.addItem(buyer, "sku-cart-2a", 1)
      assert.strictEqual(crossMerchant.groups.length, 2)
      assert.deepStrictEqual(
        crossMerchant.groups.map((group) => group.tenantId),
        ["m-cart-1", "m-cart-2"]
      )
      assert.strictEqual(crossMerchant.totalItems, 4)
      assert.strictEqual(crossMerchant.totalSubtotalCents, 13000)

      const group1 = yield* requireCartGroup(crossMerchant, "m-cart-1")
      assert.deepStrictEqual(group1.shop, {
        tenantId: "m-cart-1",
        slug: "m-cart-1",
        name: "Merchant m-cart-1",
        displayName: "Cart One Display",
        logoUrl: "https://logo.example/cart1.png",
        announcement: "Welcome"
      })
      assert.strictEqual(group1.subtotalCents, 9000)
      assert.isTrue(group1.couponsEnabled)
      assert.deepStrictEqual(group1.coupons, [
        {
          code: "WELCOME",
          minSubtotalCents: 5000,
          discountCents: 500,
          validUntilMs: 4102444800000,
          eligible: true,
          applicableDiscountCents: 500,
          reason: null
        }
      ])
      assert.deepStrictEqual(group1.items, [
        {
          tenantId: "m-cart-1",
          skuId: "sku-cart-1a",
          productId: "prod-cart-1a",
          productTitle: "Cart Phone",
          skuName: "Cart Phone Small",
          unitPriceCents: 3000,
          qty: 3,
          lineTotalCents: 9000,
          available: 5,
          inStock: true
        }
      ])

      const group2 = yield* requireCartGroup(crossMerchant, "m-cart-2")
      assert.deepStrictEqual(group2.shop, {
        tenantId: "m-cart-2",
        slug: "m-cart-2",
        name: "Merchant m-cart-2",
        displayName: "Merchant m-cart-2",
        logoUrl: null,
        announcement: null
      })
      assert.strictEqual(group2.subtotalCents, 4000)
      assert.deepStrictEqual(group2.coupons, [
        {
          code: "M2",
          minSubtotalCents: 1000,
          discountCents: 300,
          validUntilMs: 1_500_000,
          eligible: true,
          applicableDiscountCents: 300,
          reason: null
        },
        {
          code: "M2HIGH",
          minSubtotalCents: 999999,
          discountCents: 10,
          validUntilMs: 1_500_000,
          eligible: false,
          applicableDiscountCents: 0,
          reason: "coupon_threshold_not_met"
        },
        {
          code: "M2EXP",
          minSubtotalCents: 1,
          discountCents: 50,
          validUntilMs: 500_000,
          eligible: false,
          applicableDiscountCents: 0,
          reason: "coupon_expired"
        }
      ])
      assert.deepStrictEqual(group2.items, [
        {
          tenantId: "m-cart-2",
          skuId: "sku-cart-2a",
          productId: "prod-cart-2a",
          productTitle: "Cart Tablet",
          skuName: "Cart Tablet Pro",
          unitPriceCents: 4000,
          qty: 1,
          lineTotalCents: 4000,
          available: 3,
          inStock: true
        }
      ])

      const updated = yield* cart.updateItem(buyer, "sku-cart-1a", 4)
      assert.strictEqual(updated.totalItems, 5)
      assert.strictEqual(updated.totalSubtotalCents, 16000)
      const updatedGroup1 = yield* requireCartGroup(updated, "m-cart-1")
      assert.strictEqual(updatedGroup1.subtotalCents, 12000)
      assert.strictEqual(updatedGroup1.items[0]?.qty, 4)
      assert.strictEqual(updatedGroup1.items[0]?.lineTotalCents, 12000)
      assert.isTrue(updatedGroup1.items[0]?.inStock ?? false)

      const updateMissingSku = yield* cart.updateItem(buyer, "missing-sku", 1).pipe(Effect.flip)
      assert.strictEqual(updateMissingSku._tag, "NotFoundError")
      const updateNotInCart = yield* cart.updateItem(buyer, "sku-cart-1e", 1).pipe(Effect.flip)
      assert.strictEqual(updateNotInCart._tag, "NotFoundError")
      if (updateNotInCart._tag === "NotFoundError") {
        assert.strictEqual(updateNotInCart.resource, "cart_item")
      }
      const updateTooMany = yield* cart.updateItem(buyer, "sku-cart-1a", 6).pipe(Effect.flip)
      assert.strictEqual(updateTooMany._tag, "OutOfStockError")
      if (updateTooMany._tag === "OutOfStockError") {
        assert.strictEqual(updateTooMany.requested, 6)
        assert.strictEqual(updateTooMany.available, 5)
      }
      const updateZero = yield* cart.updateItem(buyer, "sku-cart-1a", 0).pipe(Effect.flip)
      expectValidationError(updateZero, "qty must be a positive integer")
      const foreignUpdate = yield* cart
        .updateItem(customerCtx("cust-cart-other"), "sku-cart-1a", 1)
        .pipe(Effect.flip)
      assert.strictEqual(foreignUpdate._tag, "NotFoundError")
      if (foreignUpdate._tag === "NotFoundError") {
        assert.strictEqual(foreignUpdate.resource, "cart_item")
      }
      const notSellableUpdate = yield* cart.updateItem(buyer, "sku-cart-1c", 1).pipe(Effect.flip)
      expectValidationError(notSellableUpdate, "sku not sellable: sku-cart-1c")

      const withCable = yield* cart.addItem(buyer, "sku-cart-1b", 2)
      assert.strictEqual(withCable.totalItems, 7)
      assert.strictEqual(withCable.totalSubtotalCents, 17600)
      const withCableGroup1 = yield* requireCartGroup(withCable, "m-cart-1")
      const cableLine = withCableGroup1.items.find((item) => item.skuId === "sku-cart-1b")
      assert.isDefined(cableLine)
      assert.strictEqual(cableLine?.qty, 2)
      assert.strictEqual(cableLine?.lineTotalCents, 1600)
      assert.isTrue(cableLine?.inStock ?? false)

      const afterRemove = yield* cart.removeItem(buyer, "sku-cart-1b")
      assert.strictEqual(afterRemove.totalItems, 5)
      assert.strictEqual(afterRemove.totalSubtotalCents, 16000)
      const afterRemoveGroup1 = yield* requireCartGroup(afterRemove, "m-cart-1")
      assert.deepStrictEqual(
        afterRemoveGroup1.items.map((item) => item.skuId),
        ["sku-cart-1a"]
      )
      const removeAgain = yield* cart.removeItem(buyer, "sku-cart-1b")
      assert.deepStrictEqual(
        (yield* requireCartGroup(removeAgain, "m-cart-1")).items.map((item) => item.skuId),
        ["sku-cart-1a"]
      )

      yield* TestClock.setTime(2_000_000)
      const expired = yield* cart.getCart(buyer)
      const expiredGroup1 = yield* requireCartGroup(expired, "m-cart-1")
      assert.deepStrictEqual(
        expiredGroup1.coupons.map((coupon) => [
          coupon.code,
          coupon.eligible,
          coupon.applicableDiscountCents,
          coupon.reason
        ]),
        [["WELCOME", true, 500, null]]
      )
      const expiredGroup2 = yield* requireCartGroup(expired, "m-cart-2")
      assert.deepStrictEqual(
        expiredGroup2.coupons.map((coupon) => [
          coupon.code,
          coupon.eligible,
          coupon.applicableDiscountCents,
          coupon.reason
        ]),
        [
          ["M2", false, 0, "coupon_expired"],
          ["M2HIGH", false, 0, "coupon_threshold_not_met"],
          ["M2EXP", false, 0, "coupon_expired"]
        ]
      )
    })
  )

  it.effect("checkout splits orders per merchant, applies coupons and replays idempotently", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(3_000_000)
      yield* seedMerchant("m-chk-1")
      yield* seedMerchant("m-chk-2")
      yield* seedCustomerUser("cust-chk-1", "Chloe")
      yield* seedCustomerUser("cust-chk-2", "Chris")
      yield* seedSku({
        tenantId: "m-chk-1",
        productId: "prod-chk-1",
        skuId: "sku-chk-1",
        warehouseId: "wh-chk-1",
        title: "Checkout Phone",
        skuName: "Checkout Phone Small",
        priceCents: 3000,
        available: 10
      })
      yield* seedSku({
        tenantId: "m-chk-2",
        productId: "prod-chk-2",
        skuId: "sku-chk-2",
        warehouseId: "wh-chk-2",
        title: "Checkout Watch",
        skuName: "Checkout Watch Small",
        priceCents: 2000,
        available: 10
      })
      const config = yield* ConfigService
      yield* config.setTenantOverride(merchantAdminCtx("m-chk-2"), "coupon_rules", {
        enabled: true,
        coupons: [
          { code: "M2", minSubtotalCents: 1000, discountCents: 300, validUntilMs: 3_500_000 },
          { code: "M2HIGH", minSubtotalCents: 999999, discountCents: 10, validUntilMs: 3_500_000 },
          { code: "M2EXP", minSubtotalCents: 1, discountCents: 50, validUntilMs: 2_500_000 }
        ]
      })

      const cart = yield* StorefrontCartService
      const buyer = customerCtx("cust-chk-1")
      const other = customerCtx("cust-chk-2")
      const buyerAddress = yield* createAddress(buyer, {
        recipientName: "Buyer One",
        detail: "Checkout Road 1"
      })
      const otherAddress = yield* createAddress(other, {
        recipientName: "Other Two",
        detail: "Other Road 2"
      })
      const expectedShipping = {
        recipientName: "Buyer One",
        phone: "13800000000",
        province: "Province",
        city: "City",
        district: "District",
        detail: "Checkout Road 1"
      }

      const cartView = yield* cart.addItem(buyer, "sku-chk-1", 2)
      const cartId = cartView.cartId
      yield* cart.addItem(buyer, "sku-chk-2", 1)

      const badCoupon = yield* cart
        .checkout(buyer, {
          idempotencyKey: "chk-bad-1",
          addressId: buyerAddress.id,
          coupons: [{ tenantId: "m-chk-1", code: "BOGUS" }]
        })
        .pipe(Effect.flip)
      expectValidationError(badCoupon, "coupon rejected: coupon_not_found")
      const expiredCoupon = yield* cart
        .checkout(buyer, {
          idempotencyKey: "chk-bad-2",
          addressId: buyerAddress.id,
          coupons: [{ tenantId: "m-chk-2", code: "M2EXP" }]
        })
        .pipe(Effect.flip)
      expectValidationError(expiredCoupon, "coupon rejected: coupon_expired")
      const lowCoupon = yield* cart
        .checkout(buyer, {
          idempotencyKey: "chk-bad-3",
          addressId: buyerAddress.id,
          coupons: [{ tenantId: "m-chk-2", code: "M2HIGH" }]
        })
        .pipe(Effect.flip)
      expectValidationError(lowCoupon, "coupon rejected: coupon_threshold_not_met")
      const foreignAddress = yield* cart
        .checkout(buyer, {
          idempotencyKey: "chk-bad-4",
          addressId: otherAddress.id,
          coupons: []
        })
        .pipe(Effect.flip)
      assert.strictEqual(foreignAddress._tag, "NotFoundError")
      if (foreignAddress._tag === "NotFoundError") {
        assert.strictEqual(foreignAddress.resource, "customer_address")
        assert.strictEqual(foreignAddress.id, otherAddress.id)
      }
      const emptyKey = yield* cart
        .checkout(buyer, { idempotencyKey: "   ", addressId: buyerAddress.id, coupons: [] })
        .pipe(Effect.flip)
      expectValidationError(emptyKey, "idempotencyKey is required")
      const emptyAddress = yield* cart
        .checkout(buyer, { idempotencyKey: "chk-bad-5", addressId: "   ", coupons: [] })
        .pipe(Effect.flip)
      expectValidationError(emptyAddress, "addressId is required")

      assert.strictEqual(yield* readOrderCount({ tenantId: "m-chk-1", customerId: null }), 0)
      assert.strictEqual(yield* readOrderCount({ tenantId: "m-chk-2", customerId: null }), 0)
      assert.deepStrictEqual(yield* readInventoryLevel("m-chk-1", "sku-chk-1", "wh-chk-1"), {
        on_hand: 10,
        reserved: 0,
        available: 10
      })
      assert.deepStrictEqual(yield* readInventoryLevel("m-chk-2", "sku-chk-2", "wh-chk-2"), {
        on_hand: 10,
        reserved: 0,
        available: 10
      })
      const stillOpen = yield* cart.getCart(buyer)
      assert.strictEqual(stillOpen.cartId, cartId)
      assert.strictEqual(stillOpen.totalItems, 3)

      const couponSelections: ReadonlyArray<CouponSelection> = [
        { tenantId: "m-chk-1", code: "welcome" },
        { tenantId: "m-chk-2", code: "m2" }
      ]
      const checkout = yield* cart.checkout(buyer, {
        idempotencyKey: "chk-ok-1",
        addressId: buyerAddress.id,
        coupons: [...couponSelections]
      })
      assert.strictEqual(checkout.orders.length, 2)
      const view1 = yield* requireOrderView(checkout.orders, "m-chk-1")
      const view2 = yield* requireOrderView(checkout.orders, "m-chk-2")
      assert.notStrictEqual(view1.order.id, view2.order.id)

      assert.strictEqual(view1.order.status, "pending_payment")
      assert.strictEqual(view1.order.currency, "CNY")
      assert.strictEqual(view1.order.subtotalCents, 6000)
      assert.strictEqual(view1.order.discountCents, 500)
      assert.strictEqual(view1.order.payableCents, 5500)
      assert.strictEqual(view1.order.paidCents, 0)
      assert.strictEqual(view1.order.commissionCents, 0)
      assert.strictEqual(view1.order.couponCode, "WELCOME")
      assert.strictEqual(view1.order.customerId, "cust-chk-1")
      assert.strictEqual(view1.order.cartId, cartId)
      assert.strictEqual(view1.order.idempotencyKey, "chk-ok-1:m-chk-1")
      assert.isTrue(view1.order.orderNo.startsWith("ORD-"))
      assert.isNull(view1.order.paidAtMs)
      assert.isNull(view1.order.preRefundStatus)
      assert.isNull(view1.order.cancelReason)
      assert.deepStrictEqual(view1.order.shippingAddress, expectedShipping)
      assert.isNull(view1.payment)
      assert.isNull(view1.shipment)
      assert.deepStrictEqual(view1.refunds, [])
      assert.deepStrictEqual(
        view1.items.map((item) => ({
          skuId: item.skuId,
          warehouseId: item.warehouseId,
          qty: item.qty,
          unitPriceCents: item.unitPriceCents,
          productTitle: item.productTitle,
          skuName: item.skuName,
          restocked: item.restocked
        })),
        [
          {
            skuId: "sku-chk-1",
            warehouseId: "wh-chk-1",
            qty: 2,
            unitPriceCents: 3000,
            productTitle: "Checkout Phone",
            skuName: "Checkout Phone Small",
            restocked: false
          }
        ]
      )

      assert.strictEqual(view2.order.status, "pending_payment")
      assert.strictEqual(view2.order.subtotalCents, 2000)
      assert.strictEqual(view2.order.discountCents, 300)
      assert.strictEqual(view2.order.payableCents, 1700)
      assert.strictEqual(view2.order.couponCode, "M2")
      assert.strictEqual(view2.order.idempotencyKey, "chk-ok-1:m-chk-2")
      assert.strictEqual(view2.order.cartId, cartId)
      assert.deepStrictEqual(view2.order.shippingAddress, expectedShipping)
      assert.strictEqual(view2.items.length, 1)
      assert.strictEqual(view2.items[0]?.skuId, "sku-chk-2")
      assert.strictEqual(view2.items[0]?.qty, 1)
      assert.strictEqual(view2.items[0]?.unitPriceCents, 2000)

      assert.strictEqual(yield* readCartStatus(cartId), "checked_out")
      assert.deepStrictEqual(yield* readReservations("m-chk-1", view1.order.id), [
        { sku_id: "sku-chk-1", qty: 2, status: "active" }
      ])
      assert.deepStrictEqual(yield* readReservations("m-chk-2", view2.order.id), [
        { sku_id: "sku-chk-2", qty: 1, status: "active" }
      ])
      assert.deepStrictEqual(yield* readInventoryLevel("m-chk-1", "sku-chk-1", "wh-chk-1"), {
        on_hand: 10,
        reserved: 2,
        available: 8
      })
      assert.deepStrictEqual(yield* readInventoryLevel("m-chk-2", "sku-chk-2", "wh-chk-2"), {
        on_hand: 10,
        reserved: 1,
        available: 9
      })
      assert.deepStrictEqual(yield* readOrderEvents("m-chk-1", view1.order.id), [
        { event_type: "order.submitted", from_status: "created", to_status: "pending_payment" }
      ])
      assert.deepStrictEqual(yield* readOrderEvents("m-chk-2", view2.order.id), [
        { event_type: "order.submitted", from_status: "created", to_status: "pending_payment" }
      ])

      const replay = yield* cart.checkout(buyer, {
        idempotencyKey: "chk-ok-1",
        addressId: buyerAddress.id,
        coupons: [...couponSelections]
      })
      assert.strictEqual(replay.orders.length, 2)
      const replay1 = yield* requireOrderView(replay.orders, "m-chk-1")
      const replay2 = yield* requireOrderView(replay.orders, "m-chk-2")
      assert.strictEqual(replay1.order.id, view1.order.id)
      assert.strictEqual(replay2.order.id, view2.order.id)
      assert.strictEqual(replay1.order.status, "pending_payment")
      assert.strictEqual(replay2.order.status, "pending_payment")
      assert.strictEqual(yield* readOrderCount({ tenantId: "m-chk-1", customerId: null }), 1)
      assert.strictEqual(yield* readOrderCount({ tenantId: "m-chk-2", customerId: null }), 1)
      assert.strictEqual((yield* readReservations("m-chk-1", view1.order.id)).length, 1)
      assert.strictEqual((yield* readReservations("m-chk-2", view2.order.id)).length, 1)
      assert.deepStrictEqual(yield* readInventoryLevel("m-chk-1", "sku-chk-1", "wh-chk-1"), {
        on_hand: 10,
        reserved: 2,
        available: 8
      })
      assert.deepStrictEqual(yield* readInventoryLevel("m-chk-2", "sku-chk-2", "wh-chk-2"), {
        on_hand: 10,
        reserved: 1,
        available: 9
      })

      const replayedCart = yield* cart
        .checkout(buyer, { idempotencyKey: "chk-ok-2", addressId: buyerAddress.id, coupons: [] })
        .pipe(Effect.flip)
      assertPolicyCode(replayedCart, "cart_checked_out")

      const foreignAddressCheckout = yield* cart
        .checkout(other, { idempotencyKey: "chk-other-1", addressId: buyerAddress.id, coupons: [] })
        .pipe(Effect.flip)
      assert.strictEqual(foreignAddressCheckout._tag, "NotFoundError")
      if (foreignAddressCheckout._tag === "NotFoundError") {
        assert.strictEqual(foreignAddressCheckout.resource, "customer_address")
        assert.strictEqual(foreignAddressCheckout.id, buyerAddress.id)
      }
      const emptyCartCheckout = yield* cart
        .checkout(other, { idempotencyKey: "chk-other-2", addressId: otherAddress.id, coupons: [] })
        .pipe(Effect.flip)
      expectValidationError(emptyCartCheckout, "cart is empty")

      const orders = yield* StorefrontOrderService
      const hiddenOrder = yield* orders.getOrder(other, "m-chk-1", view1.order.id).pipe(Effect.flip)
      assert.strictEqual(hiddenOrder._tag, "NotFoundError")
      const hiddenCancel = yield* orders.cancelOrder(other, "m-chk-1", view1.order.id).pipe(Effect.flip)
      assert.strictEqual(hiddenCancel._tag, "NotFoundError")
      const hiddenPay = yield* orders
        .payOrder(other, "m-chk-1", view1.order.id, { idempotencyKey: "other-pay" })
        .pipe(Effect.flip)
      assert.strictEqual(hiddenPay._tag, "NotFoundError")
      const hiddenReceipt = yield* orders
        .confirmReceipt(other, "m-chk-1", view1.order.id)
        .pipe(Effect.flip)
      assert.strictEqual(hiddenReceipt._tag, "NotFoundError")
      const platformOrder = yield* orders
        .getOrder(buyer, "platform", view1.order.id)
        .pipe(Effect.flip)
      assert.strictEqual(platformOrder._tag, "NotFoundError")
      const ownView = yield* orders.getOrder(buyer, "m-chk-1", view1.order.id)
      assert.strictEqual(ownView.order.id, view1.order.id)
      assert.deepStrictEqual(ownView.order.shippingAddress, expectedShipping)
      assert.strictEqual(ownView.items.length, 1)

      const mine = yield* orders.listOrders(buyer, { status: undefined, limit: 10 })
      assert.deepStrictEqual(
        mine.map((entry) => entry.order.id).sort(),
        [view1.order.id, view2.order.id].sort()
      )
      const theirs = yield* orders.listOrders(other, { status: undefined, limit: 10 })
      assert.deepStrictEqual(theirs, [])
      const filtered = yield* orders.listOrders(buyer, { status: "paid", limit: 10 })
      assert.deepStrictEqual(filtered, [])
    })
  )

  it.effect("payment capture, outbox shipment, delivery and receipt confirmation follow the order state machine", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(4_000_000)
      yield* seedMerchant("m-pay-1")
      yield* seedCustomerUser("cust-pay-1", "Payer")
      yield* seedSku({
        tenantId: "m-pay-1",
        productId: "prod-pay-1",
        skuId: "sku-pay-1",
        warehouseId: "wh-pay-1",
        title: "Pay Device",
        skuName: "Pay Device Standard",
        priceCents: 10000,
        available: 5
      })
      const buyer = customerCtx("cust-pay-1")
      const other = customerCtx("cust-pay-other")
      const address = yield* createAddress(buyer)
      const orderView = yield* addAndCheckout({
        customer: buyer,
        skuId: "sku-pay-1",
        qty: 1,
        addressId: address.id,
        checkoutKey: "chk-pay-1",
        merchantTenantId: "m-pay-1"
      })
      const orderId = orderView.order.id
      const itemId = orderView.items[0]?.id
      assert.isDefined(itemId)
      if (itemId === undefined) return yield* Effect.die("missing order item")
      assert.strictEqual(orderView.order.status, "pending_payment")
      assert.strictEqual(orderView.order.payableCents, 10000)

      const orders = yield* StorefrontOrderService
      const emptyKey = yield* orders
        .payOrder(buyer, "m-pay-1", orderId, { idempotencyKey: "  " })
        .pipe(Effect.flip)
      expectValidationError(emptyKey, "idempotencyKey is required")

      const payment = yield* orders.payOrder(buyer, "m-pay-1", orderId, { idempotencyKey: "pay-key-1" })
      assert.strictEqual(payment.provider, "mock")
      assert.strictEqual(payment.providerPaymentId, `mockpay_${payment.id}`)
      assert.strictEqual(payment.orderId, orderId)
      assert.strictEqual(payment.amountCents, 10000)
      assert.strictEqual(payment.currency, "CNY")
      assert.strictEqual(payment.status, "initiated")
      assert.strictEqual(payment.idempotencyKey, "pay-key-1")
      assert.strictEqual(payment.createdAtMs, 4_000_000)
      assert.isNull(payment.capturedAtMs)
      const paymentReplay = yield* orders.payOrder(buyer, "m-pay-1", orderId, { idempotencyKey: "pay-key-1" })
      assert.strictEqual(paymentReplay.id, payment.id)

      const otherConfirm = yield* orders
        .confirmMockPayment(other, "m-pay-1", payment.id)
        .pipe(Effect.flip)
      assert.strictEqual(otherConfirm._tag, "NotFoundError")
      const platformConfirm = yield* orders
        .confirmMockPayment(buyer, "platform", payment.id)
        .pipe(Effect.flip)
      assert.strictEqual(platformConfirm._tag, "NotFoundError")

      const confirmed = yield* orders.confirmMockPayment(buyer, "m-pay-1", payment.id)
      assert.strictEqual(confirmed.payment.status, "captured")
      assert.strictEqual(confirmed.payment.capturedAtMs, 4_000_000)
      assert.strictEqual(confirmed.outcomes.length, 3)
      for (const outcome of confirmed.outcomes) {
        assert.strictEqual(outcome.outcome, "applied")
      }
      assert.strictEqual(confirmed.outcomes[2]?.paymentStatus, "captured")

      const paidView = yield* orders.getOrder(buyer, "m-pay-1", orderId)
      assert.strictEqual(paidView.order.status, "paid")
      assert.strictEqual(paidView.order.paidCents, 10000)
      assert.strictEqual(paidView.order.commissionCents, 500)
      assert.strictEqual(paidView.order.paidAtMs, 4_000_000)
      assert.strictEqual(paidView.order.shippingAddress?.detail, "Street 1")
      assert.strictEqual(paidView.payment?.status, "captured")
      assert.isNull(paidView.shipment)
      assert.deepStrictEqual(paidView.refunds, [])

      const payAgain = yield* orders
        .payOrder(buyer, "m-pay-1", orderId, { idempotencyKey: "pay-key-after" })
        .pipe(Effect.flip)
      assertPolicyCode(payAgain, "order_not_payable")

      const ledger = yield* loadLedger("m-pay-1")
      assert.strictEqual(ledger.transactions.length, 1)
      const paymentTx = ledger.transactions[0]
      assert.isDefined(paymentTx)
      if (paymentTx === undefined) return yield* Effect.die("missing payment transaction")
      assert.strictEqual(paymentTx.kind, "payment")
      assert.strictEqual(paymentTx.orderId, orderId)
      assert.strictEqual(paymentTx.amountCents, 10000)
      const paymentEntries = entriesFor(ledger.entries, [paymentTx.id])
      assert.strictEqual(paymentEntries.length, 3)
      assert.strictEqual(sumEntries(paymentEntries, "user_payment", "debit"), 10000)
      assert.strictEqual(sumEntries(paymentEntries, "merchant_receivable", "credit"), 9500)
      assert.strictEqual(sumEntries(paymentEntries, "platform_commission", "credit"), 500)
      assert.isTrue(ledgerEntriesBalanced(paymentEntries))

      const paidEvent = yield* findOutboxEvent("m-pay-1", `order.paid:${orderId}`)
      assert.isDefined(paidEvent)
      assert.strictEqual(paidEvent?.status, "pending")
      assert.strictEqual(paidEvent?.eventType, "order.paid")

      const receiptBeforeShip = yield* orders
        .confirmReceipt(buyer, "m-pay-1", orderId)
        .pipe(Effect.flip)
      assertPolicyCode(receiptBeforeShip, "order_not_shipped")

      const firstOutbox = yield* processOutbox("m-pay-1")
      assert.deepStrictEqual(firstOutbox, { claimed: 1, delivered: 1, retried: 0, deadLettered: 0 })
      const secondOutbox = yield* processOutbox("m-pay-1")
      assert.deepStrictEqual(secondOutbox, { claimed: 0, delivered: 0, retried: 0, deadLettered: 0 })

      const fulfillingView = yield* orders.getOrder(buyer, "m-pay-1", orderId)
      assert.strictEqual(fulfillingView.order.status, "fulfilling")
      assert.isDefined(fulfillingView.shipment)
      assert.strictEqual(fulfillingView.shipment?.status, "pending")
      assert.isNull(fulfillingView.shipment?.carrier)
      assert.isNull(fulfillingView.shipment?.trackingNo)
      const eventsAfterShipment = yield* readOrderEvents("m-pay-1", orderId)
      assert.deepStrictEqual(
        eventsAfterShipment.map((event) => event.event_type).sort(),
        ["order.submitted", "payment.captured", "shipment.created"]
      )
      const capturedEvent = eventsAfterShipment.find((event) => event.event_type === "payment.captured")
      assert.deepStrictEqual(capturedEvent, {
        event_type: "payment.captured",
        from_status: "pending_payment",
        to_status: "paid"
      })

      const merchant = merchantAdminCtx("m-pay-1")
      const missingCarrier = yield* deliver(merchant, orderId, "   ", "SF123").pipe(Effect.flip)
      expectValidationError(missingCarrier, "carrier and trackingNo are required")
      const missingTracking = yield* deliver(merchant, orderId, "SF Express", "   ").pipe(Effect.flip)
      expectValidationError(missingTracking, "carrier and trackingNo are required")

      const shipped = yield* deliver(merchant, orderId, "  SF Express  ", "  SF123456789  ")
      assert.strictEqual(shipped.order.status, "shipped")
      assert.strictEqual(shipped.shipment?.status, "shipped")
      assert.strictEqual(shipped.shipment?.carrier, "SF Express")
      assert.strictEqual(shipped.shipment?.trackingNo, "SF123456789")
      const eventsAfterDeliver = yield* readOrderEvents("m-pay-1", orderId)
      assert.isTrue(
        eventsAfterDeliver.some(
          (event) =>
            event.event_type === "shipment.shipped" &&
            event.from_status === "fulfilling" &&
            event.to_status === "shipped"
        )
      )
      assert.isFalse(eventsAfterDeliver.some((event) => event.event_type === "shipment.delivered"))

      const deliverAgain = yield* deliver(merchant, orderId, "SF Express", "SF123456790").pipe(Effect.flip)
      assert.strictEqual(deliverAgain._tag, "InvalidTransitionError")
      if (deliverAgain._tag === "InvalidTransitionError") {
        assert.strictEqual(deliverAgain.entity, "order")
        assert.strictEqual(deliverAgain.from, "shipped")
        assert.strictEqual(deliverAgain.event, "shipment.shipped")
      }

      const merchantReceipt = yield* orders
        .confirmReceipt(merchant, "m-pay-1", orderId)
        .pipe(Effect.flip)
      assert.strictEqual(merchantReceipt._tag, "ForbiddenError")
      const platformReceipt = yield* orders
        .confirmReceipt(buyer, "platform", orderId)
        .pipe(Effect.flip)
      assert.strictEqual(platformReceipt._tag, "NotFoundError")
      const otherReceipt = yield* orders
        .confirmReceipt(other, "m-pay-1", orderId)
        .pipe(Effect.flip)
      assert.strictEqual(otherReceipt._tag, "NotFoundError")

      const completed = yield* orders.confirmReceipt(buyer, "m-pay-1", orderId)
      assert.strictEqual(completed.order.status, "completed")
      assert.strictEqual(completed.shipment?.status, "delivered")
      assert.strictEqual(completed.shipment?.carrier, "SF Express")
      assert.strictEqual(completed.shipment?.trackingNo, "SF123456789")
      assert.deepStrictEqual(completed.reviewableItemIds, [itemId])
      assert.deepStrictEqual(completed.reviews, [])
      const eventsAfterReceipt = yield* readOrderEvents("m-pay-1", orderId)
      assert.isTrue(
        eventsAfterReceipt.some(
          (event) =>
            event.event_type === "shipment.delivered" &&
            event.from_status === "shipped" &&
            event.to_status === "completed"
        )
      )

      const completedAgain = yield* orders.confirmReceipt(buyer, "m-pay-1", orderId)
      assert.strictEqual(completedAgain.order.status, "completed")
      assert.strictEqual(completedAgain.shipment?.status, "delivered")
      const deliveredEvents = (yield* readOrderEvents("m-pay-1", orderId)).filter(
        (event) => event.event_type === "shipment.delivered"
      )
      assert.strictEqual(deliveredEvents.length, 1)
    })
  )

  it.effect("customers can cancel unpaid orders and cancellation is rejected after payment or shipment", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(5_000_000)
      yield* seedMerchant("m-cancel-1")
      yield* seedCustomerUser("cust-cancel-1", "Casey")
      yield* seedSku({
        tenantId: "m-cancel-1",
        productId: "prod-cancel-1",
        skuId: "sku-cancel-1",
        warehouseId: "wh-cancel-1",
        title: "Cancel Item",
        skuName: "Cancel Item Standard",
        priceCents: 1500,
        available: 2
      })
      const buyer = customerCtx("cust-cancel-1")
      const other = customerCtx("cust-cancel-other")
      const address = yield* createAddress(buyer)
      const view = yield* addAndCheckout({
        customer: buyer,
        skuId: "sku-cancel-1",
        qty: 1,
        addressId: address.id,
        checkoutKey: "chk-cancel-1",
        merchantTenantId: "m-cancel-1"
      })
      const orderId = view.order.id
      assert.strictEqual(view.order.status, "pending_payment")
      assert.deepStrictEqual(yield* readInventoryLevel("m-cancel-1", "sku-cancel-1", "wh-cancel-1"), {
        on_hand: 2,
        reserved: 1,
        available: 1
      })
      assert.deepStrictEqual(yield* readReservations("m-cancel-1", orderId), [
        { sku_id: "sku-cancel-1", qty: 1, status: "active" }
      ])

      const orders = yield* StorefrontOrderService
      const otherCancel = yield* orders.cancelOrder(other, "m-cancel-1", orderId).pipe(Effect.flip)
      assert.strictEqual(otherCancel._tag, "NotFoundError")
      const receiptPending = yield* orders.confirmReceipt(buyer, "m-cancel-1", orderId).pipe(Effect.flip)
      assertPolicyCode(receiptPending, "order_not_shipped")

      const cancelled = yield* orders.cancelOrder(buyer, "m-cancel-1", orderId)
      assert.strictEqual(cancelled.order.status, "cancelled")
      assert.strictEqual(cancelled.order.cancelReason, "cancelled_by_customer")
      assert.deepStrictEqual(yield* readInventoryLevel("m-cancel-1", "sku-cancel-1", "wh-cancel-1"), {
        on_hand: 2,
        reserved: 0,
        available: 2
      })
      assert.deepStrictEqual(yield* readReservations("m-cancel-1", orderId), [
        { sku_id: "sku-cancel-1", qty: 1, status: "released" }
      ])
      const cancelEvents = (yield* readOrderEvents("m-cancel-1", orderId)).filter(
        (event) => event.event_type === "order.cancelled"
      )
      assert.deepStrictEqual(cancelEvents, [
        { event_type: "order.cancelled", from_status: "pending_payment", to_status: "cancelled" }
      ])
      assert.strictEqual((yield* loadLedger("m-cancel-1")).transactions.length, 0)

      const cancelledAgain = yield* orders.cancelOrder(buyer, "m-cancel-1", orderId)
      assert.strictEqual(cancelledAgain.order.status, "cancelled")
      assert.strictEqual(
        (yield* readOrderEvents("m-cancel-1", orderId)).filter(
          (event) => event.event_type === "order.cancelled"
        ).length,
        1
      )

      const paidView = yield* addAndCheckout({
        customer: buyer,
        skuId: "sku-cancel-1",
        qty: 1,
        addressId: address.id,
        checkoutKey: "chk-cancel-2",
        merchantTenantId: "m-cancel-1"
      })
      const paidOrderId = paidView.order.id
      yield* payAndCapture(buyer, "m-cancel-1", paidOrderId, "pay-cancel-2")
      assert.deepStrictEqual(yield* readInventoryLevel("m-cancel-1", "sku-cancel-1", "wh-cancel-1"), {
        on_hand: 1,
        reserved: 0,
        available: 1
      })
      const paidCancel = yield* orders.cancelOrder(buyer, "m-cancel-1", paidOrderId).pipe(Effect.flip)
      assertPolicyCode(paidCancel, "order_not_cancellable")

      yield* processOutbox("m-cancel-1")
      const shipped = yield* deliver(merchantAdminCtx("m-cancel-1"), paidOrderId, "SF Express", "SF-CANCEL-2")
      assert.strictEqual(shipped.order.status, "shipped")
      const shippedCancel = yield* orders
        .cancelOrder(buyer, "m-cancel-1", paidOrderId)
        .pipe(Effect.flip)
      assertPolicyCode(shippedCancel, "order_not_cancellable")
      assert.deepStrictEqual(yield* readInventoryLevel("m-cancel-1", "sku-cancel-1", "wh-cancel-1"), {
        on_hand: 1,
        reserved: 0,
        available: 1
      })
      assert.strictEqual((yield* loadLedger("m-cancel-1")).transactions.length, 1)
      assert.isFalse(
        (yield* readOrderEvents("m-cancel-1", paidOrderId)).some(
          (event) => event.event_type === "order.cancelled"
        )
      )
    })
  )

  it.effect("completed orders accept one review per item and expose it on order and product views", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(6_000_000)
      yield* seedMerchant("m-rev-1")
      yield* seedCustomerUser("cust-rev-1", "Dana")
      yield* seedCustomerUser("cust-rev-2", "Evan")
      yield* seedSku({
        tenantId: "m-rev-1",
        productId: "prod-rev-1",
        skuId: "sku-rev-1",
        warehouseId: "wh-rev-1",
        title: "Review Lamp",
        skuName: "Review Lamp Standard",
        priceCents: 2500,
        available: 3
      })
      const buyer = customerCtx("cust-rev-1")
      const other = customerCtx("cust-rev-2")
      const address = yield* createAddress(buyer)
      const placed = yield* addAndCheckout({
        customer: buyer,
        skuId: "sku-rev-1",
        qty: 1,
        addressId: address.id,
        checkoutKey: "chk-rev-1",
        merchantTenantId: "m-rev-1"
      })
      const orderId = placed.order.id
      const itemId = placed.items[0]?.id
      assert.isDefined(itemId)
      if (itemId === undefined) return yield* Effect.die("missing order item")

      yield* payAndCapture(buyer, "m-rev-1", orderId, "pay-rev-1")
      yield* processOutbox("m-rev-1")
      const shipped = yield* deliver(merchantAdminCtx("m-rev-1"), orderId, "SF Express", "SF-REV-1")
      assert.strictEqual(shipped.order.status, "shipped")
      const orders = yield* StorefrontOrderService
      const completed = yield* orders.confirmReceipt(buyer, "m-rev-1", orderId)
      assert.strictEqual(completed.order.status, "completed")
      assert.deepStrictEqual(completed.reviewableItemIds, [itemId])
      assert.deepStrictEqual(completed.reviews, [])

      const profile = yield* CustomerProfileService
      const badRating0 = yield* profile
        .createReview(buyer, "m-rev-1", orderId, itemId, { rating: 0, content: "bad" })
        .pipe(Effect.flip)
      expectValidationError(badRating0, "rating must be an integer between 1 and 5")
      const badRating6 = yield* profile
        .createReview(buyer, "m-rev-1", orderId, itemId, { rating: 6, content: "bad" })
        .pipe(Effect.flip)
      expectValidationError(badRating6, "rating must be an integer between 1 and 5")
      const emptyContent = yield* profile
        .createReview(buyer, "m-rev-1", orderId, itemId, { rating: 4, content: "   " })
        .pipe(Effect.flip)
      expectValidationError(emptyContent, "content is required")
      const platformReview = yield* profile
        .createReview(buyer, "platform", orderId, itemId, { rating: 4, content: "fine" })
        .pipe(Effect.flip)
      expectValidationError(platformReview, "tenantId must reference a merchant tenant")
      const missingItem = yield* profile
        .createReview(buyer, "m-rev-1", orderId, "missing-item", { rating: 4, content: "fine" })
        .pipe(Effect.flip)
      assert.strictEqual(missingItem._tag, "NotFoundError")
      const foreignOrder = yield* profile
        .createReview(other, "m-rev-1", orderId, itemId, { rating: 4, content: "fine" })
        .pipe(Effect.flip)
      assert.strictEqual(foreignOrder._tag, "NotFoundError")
      const missingOrder = yield* profile
        .createReview(buyer, "m-rev-1", "missing-order", itemId, { rating: 4, content: "fine" })
        .pipe(Effect.flip)
      assert.strictEqual(missingOrder._tag, "NotFoundError")

      const pending = yield* addAndCheckout({
        customer: buyer,
        skuId: "sku-rev-1",
        qty: 1,
        addressId: address.id,
        checkoutKey: "chk-rev-2",
        merchantTenantId: "m-rev-1"
      })
      const pendingItemId = pending.items[0]?.id
      assert.isDefined(pendingItemId)
      if (pendingItemId === undefined) return yield* Effect.die("missing pending order item")
      const notCompleted = yield* profile
        .createReview(buyer, "m-rev-1", pending.order.id, pendingItemId, {
          rating: 4,
          content: "too early"
        })
        .pipe(Effect.flip)
      assertPolicyCode(notCompleted, "order_not_completed")

      const review = yield* profile.createReview(buyer, "m-rev-1", orderId, itemId, {
        rating: 5,
        content: "  Great product  "
      })
      assert.strictEqual(review.tenantId, "platform")
      assert.strictEqual(review.customerId, "cust-rev-1")
      assert.strictEqual(review.orderId, orderId)
      assert.strictEqual(review.orderItemId, itemId)
      assert.strictEqual(review.productId, "prod-rev-1")
      assert.strictEqual(review.merchantTenantId, "m-rev-1")
      assert.strictEqual(review.rating, 5)
      assert.strictEqual(review.content, "Great product")
      assert.strictEqual(review.createdAtMs, 6_000_000)

      const duplicate = yield* profile
        .createReview(buyer, "m-rev-1", orderId, itemId, { rating: 4, content: "again" })
        .pipe(Effect.flip)
      assert.strictEqual(duplicate._tag, "ConflictError")

      const ownView = yield* orders.getOrder(buyer, "m-rev-1", orderId)
      assert.deepStrictEqual(ownView.reviews, [review])
      assert.deepStrictEqual(ownView.reviewableItemIds, [])
      const listed = yield* orders.listOrders(buyer, { status: undefined, limit: 10 })
      const listedCompleted = listed.find((entry) => entry.order.id === orderId)
      assert.isDefined(listedCompleted)
      assert.deepStrictEqual(listedCompleted?.reviews, [review])
      assert.deepStrictEqual(listedCompleted?.reviewableItemIds, [])

      const storefront = yield* PublicStorefrontService
      const detail = yield* storefront.getProduct("prod-rev-1", 1, 12)
      assert.deepStrictEqual(detail.rating, { average: 5, count: 1 })
      assert.strictEqual(detail.reviews.total, 1)
      assert.deepStrictEqual(detail.reviews.items, [
        {
          id: review.id,
          authorName: "D***",
          rating: 5,
          content: "Great product",
          createdAtMs: 6_000_000
        }
      ])
    })
  )

  it.effect("refund requests validate amounts, replay idempotently and cap cumulative pending requests", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(7_000_000)
      yield* seedMerchant("m-refa-1")
      yield* seedCustomerUser("cust-refa-1", "Rita")
      yield* seedCustomerUser("cust-refa-2", "Rex")
      yield* seedSku({
        tenantId: "m-refa-1",
        productId: "prod-refa-1",
        skuId: "sku-refa-1",
        warehouseId: "wh-refa-1",
        title: "Refund Camera",
        skuName: "Refund Camera Pro",
        priceCents: 10000,
        available: 5
      })
      const buyer = customerCtx("cust-refa-1")
      const other = customerCtx("cust-refa-2")
      const address = yield* createAddress(buyer)
      const placed = yield* addAndCheckout({
        customer: buyer,
        skuId: "sku-refa-1",
        qty: 1,
        addressId: address.id,
        checkoutKey: "chk-refa-1",
        merchantTenantId: "m-refa-1"
      })
      const orderId = placed.order.id
      yield* payAndCapture(buyer, "m-refa-1", orderId, "pay-refa-1")
      const pending = yield* addAndCheckout({
        customer: buyer,
        skuId: "sku-refa-1",
        qty: 1,
        addressId: address.id,
        checkoutKey: "chk-refa-2",
        merchantTenantId: "m-refa-1"
      })
      const pendingOrderId = pending.order.id

      const orders = yield* StorefrontOrderService
      const emptyKey = yield* orders
        .createRefundRequest(buyer, "m-refa-1", orderId, {
          amountCents: 1000,
          reason: "damaged",
          idempotencyKey: "   "
        })
        .pipe(Effect.flip)
      expectValidationError(emptyKey, "idempotencyKey is required")
      const zeroAmount = yield* orders
        .createRefundRequest(buyer, "m-refa-1", orderId, {
          amountCents: 0,
          reason: "damaged",
          idempotencyKey: "rr-bad-zero"
        })
        .pipe(Effect.flip)
      expectValidationError(zeroAmount, "amountCents must be a positive integer")
      const negativeAmount = yield* orders
        .createRefundRequest(buyer, "m-refa-1", orderId, {
          amountCents: -5,
          reason: "damaged",
          idempotencyKey: "rr-bad-negative"
        })
        .pipe(Effect.flip)
      expectValidationError(negativeAmount, "amountCents must be a positive integer")
      const fractionalAmount = yield* orders
        .createRefundRequest(buyer, "m-refa-1", orderId, {
          amountCents: 1.5,
          reason: "damaged",
          idempotencyKey: "rr-bad-fraction"
        })
        .pipe(Effect.flip)
      expectValidationError(fractionalAmount, "amountCents must be a positive integer")
      const blankReason = yield* orders
        .createRefundRequest(buyer, "m-refa-1", orderId, {
          amountCents: 1000,
          reason: "   ",
          idempotencyKey: "rr-bad-reason"
        })
        .pipe(Effect.flip)
      expectValidationError(blankReason, "reason is required")
      const platformTenant = yield* orders
        .createRefundRequest(buyer, "platform", orderId, {
          amountCents: 1000,
          reason: "damaged",
          idempotencyKey: "rr-platform"
        })
        .pipe(Effect.flip)
      assert.strictEqual(platformTenant._tag, "NotFoundError")
      const missingOrder = yield* orders
        .createRefundRequest(buyer, "m-refa-1", "missing-order", {
          amountCents: 1000,
          reason: "damaged",
          idempotencyKey: "rr-missing-order"
        })
        .pipe(Effect.flip)
      assert.strictEqual(missingOrder._tag, "NotFoundError")
      const foreignOrder = yield* orders
        .createRefundRequest(other, "m-refa-1", orderId, {
          amountCents: 1000,
          reason: "mine",
          idempotencyKey: "rr-foreign"
        })
        .pipe(Effect.flip)
      assert.strictEqual(foreignOrder._tag, "NotFoundError")
      const exceeds = yield* orders
        .createRefundRequest(buyer, "m-refa-1", orderId, {
          amountCents: 10001,
          reason: "too much",
          idempotencyKey: "rr-exceeds-1"
        })
        .pipe(Effect.flip)
      assertPolicyCode(exceeds, "refund_exceeds_refundable")
      const notRefundable = yield* orders
        .createRefundRequest(buyer, "m-refa-1", pendingOrderId, {
          amountCents: 100,
          reason: "pending",
          idempotencyKey: "rr-pending"
        })
        .pipe(Effect.flip)
      assertPolicyCode(notRefundable, "order_not_refundable")

      const r1 = yield* orders.createRefundRequest(buyer, "m-refa-1", orderId, {
        amountCents: 4000,
        reason: "  damaged item  ",
        idempotencyKey: "rr-1"
      })
      assert.strictEqual(r1.tenantId, "m-refa-1")
      assert.strictEqual(r1.orderId, orderId)
      assert.strictEqual(r1.customerId, "cust-refa-1")
      assert.strictEqual(r1.amountCents, 4000)
      assert.strictEqual(r1.reason, "damaged item")
      assert.strictEqual(r1.status, "pending")
      assert.isNull(r1.decisionNote)
      assert.isNull(r1.decidedBy)
      assert.isNull(r1.decidedAtMs)
      assert.isNull(r1.refundId)
      assert.strictEqual(r1.idempotencyKey, "rr-1")
      assert.strictEqual(r1.createdAtMs, 7_000_000)
      assert.strictEqual(r1.updatedAtMs, 7_000_000)

      const r1Replay = yield* orders.createRefundRequest(buyer, "m-refa-1", orderId, {
        amountCents: 4000,
        reason: "  damaged item  ",
        idempotencyKey: "rr-1"
      })
      assert.strictEqual(r1Replay.id, r1.id)
      assert.strictEqual(r1Replay.createdAtMs, r1.createdAtMs)

      const conflictAmount = yield* orders
        .createRefundRequest(buyer, "m-refa-1", orderId, {
          amountCents: 4001,
          reason: "  damaged item  ",
          idempotencyKey: "rr-1"
        })
        .pipe(Effect.flip)
      assert.strictEqual(conflictAmount._tag, "IdempotencyConflictError")
      if (conflictAmount._tag === "IdempotencyConflictError") {
        assert.strictEqual(conflictAmount.key, "rr-1")
      }
      const conflictReason = yield* orders
        .createRefundRequest(buyer, "m-refa-1", orderId, {
          amountCents: 4000,
          reason: "other reason",
          idempotencyKey: "rr-1"
        })
        .pipe(Effect.flip)
      assert.strictEqual(conflictReason._tag, "IdempotencyConflictError")
      const conflictCustomer = yield* orders
        .createRefundRequest(other, "m-refa-1", orderId, {
          amountCents: 4000,
          reason: "damaged item",
          idempotencyKey: "rr-1"
        })
        .pipe(Effect.flip)
      assert.strictEqual(conflictCustomer._tag, "IdempotencyConflictError")

      yield* TestClock.setTime(7_001_000)
      const exceedsRemaining = yield* orders
        .createRefundRequest(buyer, "m-refa-1", orderId, {
          amountCents: 6001,
          reason: "rest",
          idempotencyKey: "rr-2-too-much"
        })
        .pipe(Effect.flip)
      assertPolicyCode(exceedsRemaining, "refund_exceeds_refundable")
      const r2 = yield* orders.createRefundRequest(buyer, "m-refa-1", orderId, {
        amountCents: 6000,
        reason: "rest",
        idempotencyKey: "rr-2"
      })
      assert.strictEqual(r2.status, "pending")
      assert.strictEqual(r2.createdAtMs, 7_001_000)

      yield* TestClock.setTime(7_002_000)
      const exceedsPending = yield* orders
        .createRefundRequest(buyer, "m-refa-1", orderId, {
          amountCents: 1,
          reason: "extra",
          idempotencyKey: "rr-3"
        })
        .pipe(Effect.flip)
      assertPolicyCode(exceedsPending, "refund_exceeds_refundable")

      const orderView = yield* orders.getOrder(buyer, "m-refa-1", orderId)
      assert.strictEqual(orderView.order.status, "paid")
      assert.strictEqual(orderView.order.paidCents, 10000)
      assert.strictEqual(orderView.order.refundedCents, 0)
      assert.strictEqual(orderView.order.refundedCommissionCents, 0)
      assert.strictEqual(orderView.order.refundedReceivableCents, 0)
      assert.deepStrictEqual(orderView.refunds, [])
      assert.deepStrictEqual(
        orderView.refundRequests.map((request) => request.id),
        [r2.id, r1.id]
      )
      assert.strictEqual(orderView.payment?.status, "captured")
      assert.strictEqual(yield* readRefundCount("m-refa-1", orderId), 0)

      const ledger = yield* loadLedger("m-refa-1")
      assert.strictEqual(ledger.transactions.length, 1)
      assert.strictEqual(ledger.transactions[0]?.kind, "payment")
      const allEntries = entriesFor(
        ledger.entries,
        ledger.transactions.map((tx) => tx.id)
      )
      assert.strictEqual(allEntries.length, 3)
      assert.isTrue(ledgerEntriesBalanced(allEntries))

      const createdEvent1 = yield* findOutboxEvent("m-refa-1", `refund_request.created:${r1.id}`)
      assert.isDefined(createdEvent1)
      assert.strictEqual(createdEvent1?.status, "pending")
      assert.strictEqual(createdEvent1?.eventType, "refund_request.created")
      assert.strictEqual(createdEvent1?.aggregateType, "refund_request")
      assert.strictEqual(createdEvent1?.aggregateId, r1.id)
      assert.deepStrictEqual(createdEvent1?.payload, {
        orderId,
        requestId: r1.id,
        amountCents: 4000
      })
      const createdEvent2 = yield* findOutboxEvent("m-refa-1", `refund_request.created:${r2.id}`)
      assert.isDefined(createdEvent2)
      assert.strictEqual(createdEvent2?.status, "pending")

      const listed = yield* orders.listRefundRequests(buyer)
      assert.deepStrictEqual(
        listed.map((request) => request.id),
        [r2.id, r1.id]
      )
      assert.deepStrictEqual(yield* orders.listRefundRequests(other), [])
    })
  )

  it.effect("merchant refund decisions approve through the refund service and reject with notes", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(8_000_000)
      yield* seedMerchant("m-refb-1")
      yield* seedCustomerUser("cust-refb-1", "Fiona")
      yield* seedCustomerUser("cust-refb-2", "Frank")
      yield* seedSku({
        tenantId: "m-refb-1",
        productId: "prod-refb-1",
        skuId: "sku-refb-1",
        warehouseId: "wh-refb-1",
        title: "Refund Speaker",
        skuName: "Refund Speaker Pro",
        priceCents: 10000,
        available: 10
      })
      const buyer = customerCtx("cust-refb-1")
      const other = customerCtx("cust-refb-2")
      const address = yield* createAddress(buyer)
      const orders = yield* StorefrontOrderService

      const placedA = yield* addAndCheckout({
        customer: buyer,
        skuId: "sku-refb-1",
        qty: 1,
        addressId: address.id,
        checkoutKey: "chk-refb-a",
        merchantTenantId: "m-refb-1"
      })
      const orderAId = placedA.order.id
      yield* payAndCapture(buyer, "m-refb-1", orderAId, "pay-refb-a")
      const placedB = yield* addAndCheckout({
        customer: buyer,
        skuId: "sku-refb-1",
        qty: 1,
        addressId: address.id,
        checkoutKey: "chk-refb-b",
        merchantTenantId: "m-refb-1"
      })
      const orderBId = placedB.order.id
      yield* payAndCapture(buyer, "m-refb-1", orderBId, "pay-refb-b")
      const placedC = yield* addAndCheckout({
        customer: buyer,
        skuId: "sku-refb-1",
        qty: 1,
        addressId: address.id,
        checkoutKey: "chk-refb-c",
        merchantTenantId: "m-refb-1"
      })
      const orderCId = placedC.order.id
      yield* payAndCapture(buyer, "m-refb-1", orderCId, "pay-refb-c")

      const reqA = yield* orders.createRefundRequest(buyer, "m-refb-1", orderAId, {
        amountCents: 10000,
        reason: "full refund",
        idempotencyKey: "refb-req-a"
      })
      yield* TestClock.setTime(8_001_000)
      const reqB = yield* orders.createRefundRequest(buyer, "m-refb-1", orderBId, {
        amountCents: 2000,
        reason: "minor issue",
        idempotencyKey: "refb-req-b"
      })
      yield* TestClock.setTime(8_002_000)
      const reqC1 = yield* orders.createRefundRequest(buyer, "m-refb-1", orderCId, {
        amountCents: 4000,
        reason: "partial request",
        idempotencyKey: "refb-req-c1"
      })

      const refunds = yield* RefundRequestService
      const admin = merchantAdminCtx("m-refb-1")
      const support = merchantSupportCtx("m-refb-1")

      const supportList = yield* refunds.listMerchant(support, { status: undefined, limit: 50 })
      assert.deepStrictEqual(
        supportList.map((request) => request.id),
        [reqC1.id, reqB.id, reqA.id]
      )
      const supportApprove = yield* refunds
        .approve(support, reqA.id, { note: "not allowed" })
        .pipe(Effect.flip)
      assert.strictEqual(supportApprove._tag, "ForbiddenError")
      const supportReject = yield* refunds
        .reject(support, reqA.id, { note: "not allowed" })
        .pipe(Effect.flip)
      assert.strictEqual(supportReject._tag, "ForbiddenError")
      const customerListMerchant = yield* refunds
        .listMerchant(buyer, { status: undefined, limit: 50 })
        .pipe(Effect.flip)
      assert.strictEqual(customerListMerchant._tag, "ForbiddenError")
      const customerApprove = yield* refunds
        .approve(buyer, reqA.id, { note: "nope" })
        .pipe(Effect.flip)
      assert.strictEqual(customerApprove._tag, "ForbiddenError")
      const customerReject = yield* refunds
        .reject(buyer, reqA.id, { note: "nope" })
        .pipe(Effect.flip)
      assert.strictEqual(customerReject._tag, "ForbiddenError")
      const platformListMerchant = yield* refunds
        .listMerchant(platformAdminCtx, { status: undefined, limit: 50 })
        .pipe(Effect.flip)
      assert.strictEqual(platformListMerchant._tag, "ForbiddenError")

      yield* TestClock.setTime(8_010_000)
      const approvedA = yield* refunds.approve(admin, reqA.id, { note: "approved full" })
      assert.strictEqual(approvedA.status, "approved")
      assert.strictEqual(approvedA.decisionNote, "approved full")
      assert.strictEqual(approvedA.decidedBy, "admin-m-refb-1")
      assert.strictEqual(approvedA.decidedAtMs, 8_010_000)
      const refundIdA = approvedA.refundId
      assert.isNotNull(refundIdA)
      if (refundIdA === null) return yield* Effect.die("missing refund id A")

      const viewA = yield* orders.getOrder(buyer, "m-refb-1", orderAId)
      assert.strictEqual(viewA.order.status, "refunded")
      assert.strictEqual(viewA.order.refundedCents, 10000)
      assert.strictEqual(viewA.order.refundedCommissionCents, 500)
      assert.strictEqual(viewA.order.refundedReceivableCents, 9500)
      assert.isNull(viewA.order.preRefundStatus)
      assert.strictEqual(viewA.refunds.length, 1)
      const refundA = viewA.refunds[0]
      assert.isDefined(refundA)
      if (refundA === undefined) return yield* Effect.die("missing refund A")
      assert.strictEqual(refundA.id, refundIdA)
      assert.strictEqual(refundA.status, "succeeded")
      assert.strictEqual(refundA.amountCents, 10000)
      assert.strictEqual(refundA.reason, "full")
      assert.strictEqual(refundA.providerRefundId, `mockref_${refundIdA}`)
      assert.strictEqual(refundA.commissionReversalCents, 500)
      assert.strictEqual(refundA.receivableReversalCents, 9500)
      assert.strictEqual(refundA.idempotencyKey, `refund_request:${reqA.id}`)
      assert.strictEqual(viewA.items[0]?.restocked, true)
      const approvedViewA = viewA.refundRequests.find((request) => request.id === reqA.id)
      assert.strictEqual(approvedViewA?.status, "approved")
      assert.strictEqual(approvedViewA?.refundId, refundIdA)

      const ledgerA = yield* loadLedger("m-refb-1")
      const txA = ledgerA.transactions.filter((tx) => tx.orderId === orderAId)
      assert.strictEqual(txA.length, 2)
      const refundTxA = txA.find((tx) => tx.kind === "refund")
      assert.isDefined(refundTxA)
      if (refundTxA === undefined) return yield* Effect.die("missing refund transaction A")
      assert.strictEqual(refundTxA.amountCents, 10000)
      assert.strictEqual(refundTxA.refundId, refundIdA)
      const refundEntriesA = entriesFor(ledgerA.entries, [refundTxA.id])
      assert.strictEqual(refundEntriesA.length, 3)
      assert.strictEqual(sumEntries(refundEntriesA, "platform_commission", "debit"), 500)
      assert.strictEqual(sumEntries(refundEntriesA, "merchant_receivable", "debit"), 9500)
      assert.strictEqual(sumEntries(refundEntriesA, "refund", "credit"), 10000)
      assert.isTrue(ledgerEntriesBalanced(refundEntriesA))

      assert.deepStrictEqual(yield* readInventoryLevel("m-refb-1", "sku-refb-1", "wh-refb-1"), {
        on_hand: 8,
        reserved: 0,
        available: 8
      })
      assert.strictEqual(yield* readRefundCount("m-refb-1", orderAId), 1)

      const approvedEventA = yield* findOutboxEvent("m-refb-1", `refund_request.approved:${reqA.id}`)
      assert.isDefined(approvedEventA)
      assert.strictEqual(approvedEventA?.status, "pending")
      assert.strictEqual(approvedEventA?.eventType, "refund_request.approved")
      assert.strictEqual(approvedEventA?.aggregateType, "refund_request")
      assert.strictEqual(approvedEventA?.aggregateId, reqA.id)
      assert.deepStrictEqual(approvedEventA?.payload, {
        orderId: orderAId,
        requestId: reqA.id,
        refundId: refundIdA,
        amountCents: 10000
      })
      const settledEventA = yield* findOutboxEvent("m-refb-1", `refund.settled:${refundIdA}`)
      assert.isDefined(settledEventA)
      assert.strictEqual(settledEventA?.eventType, "refund.settled")

      const approvedAAgain = yield* refunds.approve(admin, reqA.id, { note: "again" })
      assert.strictEqual(approvedAAgain.id, reqA.id)
      assert.strictEqual(approvedAAgain.status, "approved")
      assert.strictEqual(approvedAAgain.refundId, refundIdA)
      assert.strictEqual(approvedAAgain.decisionNote, "approved full")
      const ledgerAfterReplay = yield* loadLedger("m-refb-1")
      assert.strictEqual(
        ledgerAfterReplay.transactions.filter((tx) => tx.orderId === orderAId).length,
        2
      )
      assert.strictEqual(yield* readRefundCount("m-refb-1", orderAId), 1)
      assert.strictEqual(
        yield* countOutboxEvents("m-refb-1", `refund_request.approved:${reqA.id}`),
        1
      )

      const rejectApproved = yield* refunds
        .reject(admin, reqA.id, { note: "too late" })
        .pipe(Effect.flip)
      assertPolicyCode(rejectApproved, "refund_request_approved")

      const emptyNote = yield* refunds.reject(admin, reqB.id, { note: "   " }).pipe(Effect.flip)
      expectValidationError(emptyNote, "note is required")
      const rejectedB = yield* refunds.reject(admin, reqB.id, { note: "  invalid claim  " })
      assert.strictEqual(rejectedB.status, "rejected")
      assert.strictEqual(rejectedB.decisionNote, "invalid claim")
      assert.strictEqual(rejectedB.decidedBy, "admin-m-refb-1")
      assert.strictEqual(rejectedB.decidedAtMs, 8_010_000)
      assert.isNull(rejectedB.refundId)

      const viewB = yield* orders.getOrder(buyer, "m-refb-1", orderBId)
      assert.strictEqual(viewB.order.status, "paid")
      assert.strictEqual(viewB.order.refundedCents, 0)
      assert.deepStrictEqual(viewB.refunds, [])
      assert.strictEqual(viewB.items[0]?.restocked, false)
      const txB = (yield* loadLedger("m-refb-1")).transactions.filter((tx) => tx.orderId === orderBId)
      assert.strictEqual(txB.length, 1)
      assert.strictEqual(txB[0]?.kind, "payment")
      assert.deepStrictEqual(yield* readInventoryLevel("m-refb-1", "sku-refb-1", "wh-refb-1"), {
        on_hand: 8,
        reserved: 0,
        available: 8
      })
      const rejectedEventB = yield* findOutboxEvent("m-refb-1", `refund_request.rejected:${reqB.id}`)
      assert.isDefined(rejectedEventB)
      assert.strictEqual(rejectedEventB?.status, "pending")
      assert.strictEqual(rejectedEventB?.eventType, "refund_request.rejected")
      assert.deepStrictEqual(rejectedEventB?.payload, {
        orderId: orderBId,
        requestId: reqB.id,
        note: "invalid claim"
      })
      const rejectedBAgain = yield* refunds.reject(admin, reqB.id, { note: "another note" })
      assert.strictEqual(rejectedBAgain.status, "rejected")
      assert.strictEqual(rejectedBAgain.decisionNote, "invalid claim")
      assert.strictEqual(
        yield* countOutboxEvents("m-refb-1", `refund_request.rejected:${reqB.id}`),
        1
      )
      const approveRejected = yield* refunds
        .approve(admin, reqB.id, { note: "try" })
        .pipe(Effect.flip)
      assertPolicyCode(approveRejected, "refund_request_rejected")

      const approvedC1 = yield* refunds.approve(admin, reqC1.id, { note: "partial ok" })
      assert.strictEqual(approvedC1.status, "approved")
      const refundIdC1 = approvedC1.refundId
      assert.isNotNull(refundIdC1)
      if (refundIdC1 === null) return yield* Effect.die("missing refund id C1")
      const viewC1 = yield* orders.getOrder(buyer, "m-refb-1", orderCId)
      assert.strictEqual(viewC1.order.status, "paid")
      assert.strictEqual(viewC1.order.refundedCents, 4000)
      assert.strictEqual(viewC1.order.refundedCommissionCents, 200)
      assert.strictEqual(viewC1.order.refundedReceivableCents, 3800)
      assert.isNull(viewC1.order.preRefundStatus)
      assert.strictEqual(viewC1.refunds.length, 1)
      const refundC1 = viewC1.refunds[0]
      assert.isDefined(refundC1)
      assert.strictEqual(refundC1?.id, refundIdC1)
      assert.strictEqual(refundC1?.amountCents, 4000)
      assert.strictEqual(refundC1?.reason, "partial")
      assert.strictEqual(refundC1?.status, "succeeded")
      assert.strictEqual(refundC1?.commissionReversalCents, 200)
      assert.strictEqual(refundC1?.receivableReversalCents, 3800)
      assert.strictEqual(refundC1?.providerRefundId, `mockref_${refundIdC1}`)
      assert.strictEqual(viewC1.items[0]?.restocked, false)

      const ledgerC1 = yield* loadLedger("m-refb-1")
      const refundTxC1 = ledgerC1.transactions.find((tx) => tx.refundId === refundIdC1)
      assert.isDefined(refundTxC1)
      if (refundTxC1 === undefined) return yield* Effect.die("missing refund transaction C1")
      const entriesC1 = entriesFor(ledgerC1.entries, [refundTxC1.id])
      assert.strictEqual(sumEntries(entriesC1, "platform_commission", "debit"), 200)
      assert.strictEqual(sumEntries(entriesC1, "merchant_receivable", "debit"), 3800)
      assert.strictEqual(sumEntries(entriesC1, "refund", "credit"), 4000)
      assert.isTrue(ledgerEntriesBalanced(entriesC1))

      yield* TestClock.setTime(8_011_000)
      const exceedsC2 = yield* orders
        .createRefundRequest(buyer, "m-refb-1", orderCId, {
          amountCents: 6001,
          reason: "remaining",
          idempotencyKey: "refb-c2-too-much"
        })
        .pipe(Effect.flip)
      assertPolicyCode(exceedsC2, "refund_exceeds_refundable")
      const reqC2 = yield* orders.createRefundRequest(buyer, "m-refb-1", orderCId, {
        amountCents: 6000,
        reason: "remaining",
        idempotencyKey: "refb-req-c2"
      })
      assert.strictEqual(reqC2.status, "pending")

      yield* TestClock.setTime(8_012_000)
      const approvedC2 = yield* refunds.approve(admin, reqC2.id, { note: "rest refunded" })
      assert.strictEqual(approvedC2.status, "approved")
      const refundIdC2 = approvedC2.refundId
      assert.isNotNull(refundIdC2)
      if (refundIdC2 === null) return yield* Effect.die("missing refund id C2")
      const viewC2 = yield* orders.getOrder(buyer, "m-refb-1", orderCId)
      assert.strictEqual(viewC2.order.status, "refunded")
      assert.strictEqual(viewC2.order.refundedCents, 10000)
      assert.strictEqual(viewC2.order.refundedCommissionCents, 500)
      assert.strictEqual(viewC2.order.refundedReceivableCents, 9500)
      assert.strictEqual(viewC2.refunds.length, 2)
      const refundC2 = viewC2.refunds.find((refund) => refund.id === refundIdC2)
      assert.isDefined(refundC2)
      assert.strictEqual(refundC2?.amountCents, 6000)
      assert.strictEqual(refundC2?.reason, "full")
      assert.strictEqual(refundC2?.commissionReversalCents, 300)
      assert.strictEqual(refundC2?.receivableReversalCents, 5700)
      assert.strictEqual(viewC2.items[0]?.restocked, true)
      assert.deepStrictEqual(yield* readInventoryLevel("m-refb-1", "sku-refb-1", "wh-refb-1"), {
        on_hand: 9,
        reserved: 0,
        available: 9
      })

      const ledgerFinal = yield* loadLedger("m-refb-1")
      const refundTxsC = ledgerFinal.transactions.filter(
        (tx) => tx.orderId === orderCId && tx.kind === "refund"
      )
      assert.strictEqual(refundTxsC.length, 2)
      const allRefundEntriesC = entriesFor(
        ledgerFinal.entries,
        refundTxsC.map((tx) => tx.id)
      )
      assert.strictEqual(sumEntries(allRefundEntriesC, "platform_commission", "debit"), 500)
      assert.strictEqual(sumEntries(allRefundEntriesC, "merchant_receivable", "debit"), 9500)
      assert.strictEqual(sumEntries(allRefundEntriesC, "refund", "credit"), 10000)
      assert.isTrue(ledgerEntriesBalanced(allRefundEntriesC))

      const merchantRequests = yield* refunds.listMerchant(admin, { status: undefined, limit: 50 })
      assert.deepStrictEqual(
        merchantRequests.map((request) => request.id),
        [reqC2.id, reqC1.id, reqB.id, reqA.id]
      )
      const approvedRequests = yield* refunds.listMerchant(admin, { status: "approved", limit: 50 })
      assert.deepStrictEqual(
        approvedRequests.map((request) => request.id),
        [reqC2.id, reqC1.id, reqA.id]
      )
      const rejectedRequests = yield* refunds.listMerchant(admin, { status: "rejected", limit: 50 })
      assert.deepStrictEqual(
        rejectedRequests.map((request) => request.id),
        [reqB.id]
      )
      const fetched = yield* refunds.getMerchant(admin, reqA.id)
      assert.strictEqual(fetched.id, reqA.id)
      const missing = yield* refunds.getMerchant(admin, "missing-request").pipe(Effect.flip)
      assert.strictEqual(missing._tag, "NotFoundError")
      assert.deepStrictEqual(
        (yield* orders.listRefundRequests(other)).map((request) => request.id),
        []
      )
    })
  )

  it.effect("storefront and merchant endpoints enforce role and tenant boundaries", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(9_000_000)
      yield* seedMerchant("m-rbac-1")
      yield* seedCustomerUser("cust-rbac-1", "Rory")
      const cart = yield* StorefrontCartService
      const orders = yield* StorefrontOrderService
      const refunds = yield* RefundRequestService
      const merchant = merchantAdminCtx("m-rbac-1")
      const buyer = customerCtx("cust-rbac-1")

      const cartForbidden = yield* cart.getCart(merchant).pipe(Effect.flip)
      assert.strictEqual(cartForbidden._tag, "ForbiddenError")
      const addForbidden = yield* cart.addItem(merchant, "missing-sku", 1).pipe(Effect.flip)
      assert.strictEqual(addForbidden._tag, "ForbiddenError")
      const checkoutForbidden = yield* cart
        .checkout(merchant, { idempotencyKey: "k", addressId: "a", coupons: [] })
        .pipe(Effect.flip)
      assert.strictEqual(checkoutForbidden._tag, "ForbiddenError")
      const platformCartForbidden = yield* cart.getCart(platformAdminCtx).pipe(Effect.flip)
      assert.strictEqual(platformCartForbidden._tag, "ForbiddenError")

      const listOrdersForbidden = yield* orders
        .listOrders(merchant, { status: undefined, limit: 10 })
        .pipe(Effect.flip)
      assert.strictEqual(listOrdersForbidden._tag, "ForbiddenError")
      const getOrderForbidden = yield* orders
        .getOrder(merchant, "m-rbac-1", "missing-order")
        .pipe(Effect.flip)
      assert.strictEqual(getOrderForbidden._tag, "ForbiddenError")
      const confirmForbidden = yield* orders
        .confirmReceipt(merchant, "m-rbac-1", "missing-order")
        .pipe(Effect.flip)
      assert.strictEqual(confirmForbidden._tag, "ForbiddenError")
      const listRefundRequestsForbidden = yield* orders
        .listRefundRequests(merchant)
        .pipe(Effect.flip)
      assert.strictEqual(listRefundRequestsForbidden._tag, "ForbiddenError")

      const customerMerchantList = yield* refunds
        .listMerchant(buyer, { status: undefined, limit: 10 })
        .pipe(Effect.flip)
      assert.strictEqual(customerMerchantList._tag, "ForbiddenError")
      const customerMerchantGet = yield* refunds
        .getMerchant(buyer, "missing-request")
        .pipe(Effect.flip)
      assert.strictEqual(customerMerchantGet._tag, "ForbiddenError")
      const customerApprove = yield* refunds
        .approve(buyer, "missing-request", { note: "x" })
        .pipe(Effect.flip)
      assert.strictEqual(customerApprove._tag, "ForbiddenError")
      const customerReject = yield* refunds
        .reject(buyer, "missing-request", { note: "x" })
        .pipe(Effect.flip)
      assert.strictEqual(customerReject._tag, "ForbiddenError")
      const platformMerchantList = yield* refunds
        .listMerchant(platformAdminCtx, { status: undefined, limit: 10 })
        .pipe(Effect.flip)
      assert.strictEqual(platformMerchantList._tag, "ForbiddenError")
      const platformMerchantApprove = yield* refunds
        .approve(platformAdminCtx, "missing-request", { note: "x" })
        .pipe(Effect.flip)
      assert.strictEqual(platformMerchantApprove._tag, "ForbiddenError")
      assert.strictEqual(yield* readOrderCount({ tenantId: "m-rbac-1", customerId: null }), 0)
    })
  )
})
