import { randomUUID } from "node:crypto"
import { Clock, Effect, Layer, Schema } from "effect"
import type { SqlClient } from "effect/sql"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import { InventoryService } from "../application/catalog.ts"
import { ConfigService } from "../application/configService.ts"
import { TenantDirectory } from "../application/identity.ts"
import { MockPaymentChannel, PaymentGateway, PaymentService } from "../application/orders.ts"
import {
  CartRepo,
  OrdersRepo,
  OutboxRepo,
  PaymentsRepo,
  RefundsRepo,
  ShipmentsRepo,
  TenantTx
} from "../application/ports.ts"
import { StorefrontCartService, StorefrontOrderService } from "../application/storefront.ts"
import type {
  CreateRefundRequestInput,
  CustomerReview,
  MerchantCouponView,
  PublicShop,
  RefundRequest,
  StorefrontCart,
  StorefrontCartGroup,
  StorefrontCartLine,
  StorefrontCheckoutInput,
  StorefrontCheckoutResult,
  StorefrontOrderView
} from "../domain/commerce.ts"
import { couponDiscount } from "../domain/config.ts"
import {
  ForbiddenError,
  IdempotencyConflictError,
  NotFoundError,
  OutOfStockError,
  PolicyRejectedError,
  ValidationError,
  type AppError
} from "../domain/errors.ts"
import {
  PLATFORM_TENANT_ID,
  type Permission,
  type RequestContext,
  type TenantScope
} from "../domain/identity.ts"
import {
  applyOrderEvent,
  isRefundableStatus,
  type Cart,
  type CartItem,
  type Order,
  type OrderView
} from "../domain/orders.ts"
import { CampaignRule } from "../domain/merchantUi.ts"
import { OUTBOX_MAX_ATTEMPTS, type OutboxEvent } from "../domain/outbox.ts"
import type { CallbackResult, MockConfirmResult, Payment } from "../domain/payments.ts"
import { PlatformDb } from "./db/Database.ts"
import { parseJson } from "./repos/util.ts"
import { loadActiveCampaignsForTenant, type ActiveCampaign } from "./storefrontPromo.ts"
import {
  deleteCartItem,
  findCheckoutAddress,
  findLatestCart,
  findRefundRequestByIdempotency,
  insertRefundRequest,
  listCustomerReviewsByCustomer,
  listCustomerReviewsByOrder,
  listOrderRefsByCheckoutPrefix,
  listRefundRequestsByCustomer,
  listRefundRequestsByOrder,
  readShop,
  readSku,
  readSkus,
  sumPendingRefundRequests,
  withPlatformSql,
  withSql,
  type SellableSkuInfo
} from "./storefrontOrdersSql.ts"

const authorizeCustomer = (
  audit: AuditService["Service"],
  ctx: RequestContext,
  permission: Permission,
  action: string,
  objectType: string,
  objectId: string
): Effect.Effect<void, AppError> =>
  Effect.gen(function*() {
    yield* authorize(audit, ctx, permission, { action, objectType, objectId })
    if (!ctx.actor.roles.includes("customer")) {
      yield* audit.recordRejectedFor(ctx, {
        tenantId: ctx.tenant.id,
        action,
        objectType,
        objectId,
        result: "failure",
        details: { reason: "customer_role_required", permission }
      })
      return yield* new ForbiddenError({ message: `customer_role_required (${action})` })
    }
  })

const seckillUnitPrice = (
  campaigns: ReadonlyArray<ActiveCampaign>,
  sku: { readonly skuId: string; readonly productId: string },
  qty: number,
  basePriceCents: number
): number => {
  let best: number | undefined
  for (const campaign of campaigns) {
    if (campaign.type !== "seckill") continue
    const rule = campaign.rule
    if (rule.priceCents === undefined || rule.priceCents < 0) continue
    const matchesSku = rule.skuId !== undefined && rule.skuId === sku.skuId
    const matchesProduct = rule.productId !== undefined && rule.productId === sku.productId
    if (!matchesSku && !matchesProduct) continue
    if (rule.limitPerUser !== undefined && qty > rule.limitPerUser) continue
    if (best === undefined || rule.priceCents < best) best = rule.priceCents
  }
  if (best === undefined) return basePriceCents
  return Math.min(best, basePriceCents)
}

const fullreduceDiscountCentsFor = (
  campaigns: ReadonlyArray<ActiveCampaign>,
  subtotalCents: number
): number => {
  let best = 0
  for (const campaign of campaigns) {
    if (campaign.type !== "fullreduce") continue
    const rule = campaign.rule
    const tiers =
      rule.tiers !== undefined && rule.tiers.length > 0
        ? rule.tiers
        : rule.thresholdCents !== undefined && rule.discountCents !== undefined
          ? [{ thresholdCents: rule.thresholdCents, discountCents: rule.discountCents }]
          : []
    for (const tier of tiers) {
      if (subtotalCents >= tier.thresholdCents && tier.discountCents > best) {
        best = tier.discountCents
      }
    }
  }
  return Math.max(best, 0)
}

const couponGrantDiscountCents = (
  rule: CampaignRule,
  subtotalCents: number,
  fullreduceCents: number
): number => {
  const base = Math.max(subtotalCents - fullreduceCents, 0)
  if (base < (rule.thresholdCents ?? 0)) return 0
  if (rule.discountCents !== undefined) return Math.max(rule.discountCents, 0)
  if (rule.discountBps !== undefined) return Math.max(Math.floor((base * rule.discountBps) / 10000), 0)
  return 0
}

interface ClaimedCouponGrant {
  readonly id: string
  readonly code: string
  readonly campaignId: string
  readonly rule: CampaignRule
}

const grantRowSchema = Schema.Struct({
  grant_id: Schema.String,
  code: Schema.String,
  campaign_id: Schema.String,
  rule: Schema.String
})

const loadClaimedGrants = (
  sql: SqlClient.SqlClient,
  tenantId: string,
  customerId: string,
  nowMs: number
): Effect.Effect<ReadonlyArray<ClaimedCouponGrant>, AppError> =>
  withPlatformSql(sql, (client) =>
    client
      .unsafe<Record<string, unknown>>(
        `SELECT g.id AS grant_id, g.code, g.campaign_id, c.rule::text AS rule
         FROM merchant_coupon_grants g
         JOIN merchant_campaigns c ON c.id = g.campaign_id AND c.tenant_id = g.tenant_id
         WHERE g.tenant_id = $1 AND g.customer_id = $2 AND g.status = 'claimed'
           AND c.type = 'coupon' AND c.start_at_ms <= $3 AND c.end_at_ms >= $3
         ORDER BY g.claimed_at_ms ASC, g.id ASC`,
        [tenantId, customerId, nowMs]
      )
      .pipe(
        Effect.map((rows) =>
          rows.map((row) => {
            const decoded = Schema.decodeUnknownSync(grantRowSchema)(row)
            return {
              id: decoded.grant_id,
              code: decoded.code,
              campaignId: decoded.campaign_id,
              rule: Schema.decodeUnknownSync(CampaignRule)(parseJson(decoded.rule))
            }
          })
        )
      )
  )

const orderPaymentView = (payment: Payment | undefined): OrderView["payment"] =>
  payment === undefined
    ? null
    : {
        id: payment.id,
        status: payment.status,
        provider: payment.provider,
        providerPaymentId: payment.providerPaymentId,
        amountCents: payment.amountCents
      }

interface OrderViewLoaderDeps {
  readonly ordersRepo: OrdersRepo["Service"]
  readonly paymentsRepo: PaymentsRepo["Service"]
  readonly refundsRepo: RefundsRepo["Service"]
  readonly shipmentsRepo: ShipmentsRepo["Service"]
}

const makeOrderViewLoader = (deps: OrderViewLoaderDeps) => {
  const loadOrderView = (tenantId: string, orderId: string): Effect.Effect<OrderView, AppError> =>
    Effect.gen(function*() {
      const order = yield* deps.ordersRepo.findOrder(tenantId, orderId)
      if (order === undefined) {
        return yield* new NotFoundError({ resource: "order", id: orderId })
      }
      const items = yield* deps.ordersRepo.listOrderItems(tenantId, orderId)
      const payment = yield* deps.paymentsRepo.findPaymentByOrder(tenantId, orderId)
      const shipment = yield* deps.shipmentsRepo.findShipmentByOrder(tenantId, orderId)
      const refunds = yield* deps.refundsRepo.listRefunds(tenantId, orderId)
      return {
        order,
        items,
        payment: orderPaymentView(payment),
        shipment: shipment ?? null,
        refunds
      }
    })
  return loadOrderView
}

interface CartResolvedLine {
  readonly item: CartItem
  readonly sku: SellableSkuInfo
}

interface GroupDraft {
  readonly tenantId: string
  readonly currency: string
  readonly lines: ReadonlyArray<CartResolvedLine>
  readonly subtotalCents: number
  readonly effectiveUnitPriceBySku: ReadonlyMap<string, number>
  readonly fullreduceDiscountCents: number
}

interface GroupPlan extends GroupDraft {
  readonly discountCents: number
  readonly payableCents: number
  readonly couponCode: string | null
  readonly grantId: string | null
  readonly grantCampaignId: string | null
  readonly legacyDiscountCents: number
  readonly grantDiscountCents: number
}

interface LoadedOrderCore {
  readonly view: OrderView
  readonly refundRequests: ReadonlyArray<RefundRequest>
}

const toStorefrontOrderView = (
  core: LoadedOrderCore,
  reviews: ReadonlyArray<CustomerReview>
): StorefrontOrderView => {
  const reviewedItemIds = new Set(reviews.map((review) => review.orderItemId))
  const reviewableItemIds =
    core.view.order.status === "completed"
      ? core.view.items.map((item) => item.id).filter((itemId) => !reviewedItemIds.has(itemId))
      : []
  return {
    ...core.view,
    refundRequests: core.refundRequests,
    reviews,
    reviewableItemIds
  }
}

export const StorefrontCartLive = Layer.effect(
  StorefrontCartService,
  Effect.gen(function*() {
    const tenantTx = yield* TenantTx
    const platformDb = yield* PlatformDb
    const audit = yield* AuditService
    const configService = yield* ConfigService
    const inventory = yield* InventoryService
    const cartRepo = yield* CartRepo
    const ordersRepo = yield* OrdersRepo
    const paymentsRepo = yield* PaymentsRepo
    const refundsRepo = yield* RefundsRepo
    const shipmentsRepo = yield* ShipmentsRepo

    const loadOrderView = makeOrderViewLoader({ ordersRepo, paymentsRepo, refundsRepo, shipmentsRepo })

    const ensureOpenCart = (customerId: string, nowMs: number): Effect.Effect<Cart, AppError> =>
      Effect.gen(function*() {
        const existing = yield* cartRepo.findOpenCart(PLATFORM_TENANT_ID, customerId)
        if (existing !== undefined) return existing
        const created: Cart = {
          id: randomUUID(),
          tenantId: PLATFORM_TENANT_ID,
          customerId,
          status: "open",
          createdAtMs: nowMs,
          updatedAtMs: nowMs
        }
        yield* cartRepo.insertCart(created)
        return created
      })

    const buildCartView = (ctx: RequestContext): Effect.Effect<StorefrontCart, AppError> =>
      Effect.gen(function*() {
        const nowMs = yield* Clock.currentTimeMillis
        const snapshot = yield* tenantTx.run(
          PLATFORM_TENANT_ID,
          Effect.gen(function*() {
            const cart = yield* ensureOpenCart(ctx.actor.userId, nowMs)
            const items = yield* cartRepo.listCartItems(PLATFORM_TENANT_ID, cart.id)
            return { cart, items }
          })
        )
        if (snapshot.items.length === 0) {
          return { cartId: snapshot.cart.id, groups: [], totalSubtotalCents: 0, totalItems: 0 }
        }
        const skuIds = [...new Set(snapshot.items.map((item) => item.skuId))]
        const skuMap = yield* readSkus(platformDb.sql, skuIds)
        const linesByTenant = new Map<string, Array<CartResolvedLine>>()
        for (const item of snapshot.items) {
          const sku = skuMap.get(item.skuId)
          if (sku === undefined) continue
          const line: CartResolvedLine = { item, sku }
          const existing = linesByTenant.get(sku.tenantId)
          if (existing === undefined) linesByTenant.set(sku.tenantId, [line])
          else existing.push(line)
        }
        const tenantIds = [...linesByTenant.keys()].sort()
        const groups: Array<StorefrontCartGroup> = []
        let totalSubtotalCents = 0
        let totalItems = 0
        for (const tenantId of tenantIds) {
          const lines = linesByTenant.get(tenantId) ?? []
          const campaigns = yield* loadActiveCampaignsForTenant(platformDb.sql, tenantId, nowMs)
          let subtotalCents = 0
          const items: Array<StorefrontCartLine> = []
          for (const line of lines) {
            const baseUnitPriceCents = line.sku.sellable ? line.sku.priceCents : line.item.unitPriceCents
            const unitPriceCents = line.sku.sellable
              ? seckillUnitPrice(campaigns, line.sku, line.item.qty, baseUnitPriceCents)
              : baseUnitPriceCents
            const lineTotalCents = line.item.qty * unitPriceCents
            subtotalCents += lineTotalCents
            totalItems += line.item.qty
            items.push({
              tenantId,
              skuId: line.item.skuId,
              productId: line.sku.productId,
              productTitle: line.sku.productTitle,
              skuName: line.sku.skuName,
              unitPriceCents,
              qty: line.item.qty,
              lineTotalCents,
              available: line.sku.sellable ? line.sku.available : 0,
              inStock: line.sku.sellable && line.sku.available >= line.item.qty
            })
          }
          totalSubtotalCents += subtotalCents
          const effective = yield* tenantTx.run(tenantId, configService.getEffective(tenantId))
          const couponRules = effective.couponRules
          const coupons: Array<MerchantCouponView> = couponRules.enabled
            ? couponRules.coupons.map((rule) => {
                const thresholdMet = subtotalCents >= rule.minSubtotalCents
                const expired = nowMs >= rule.validUntilMs
                const eligible = thresholdMet && !expired
                return {
                  code: rule.code,
                  minSubtotalCents: rule.minSubtotalCents,
                  discountCents: rule.discountCents,
                  validUntilMs: rule.validUntilMs,
                  eligible,
                  applicableDiscountCents: eligible
                    ? Math.min(rule.discountCents, Math.max(subtotalCents - 1, 0))
                    : 0,
                  reason: !thresholdMet
                    ? "coupon_threshold_not_met"
                    : expired
                      ? "coupon_expired"
                      : null
                }
              })
            : []
          const shopInfo = yield* readShop(platformDb.sql, tenantId)
          const shop: PublicShop = shopInfo ?? {
            tenantId,
            slug: tenantId,
            name: tenantId,
            displayName: tenantId,
            logoUrl: null,
            announcement: null
          }
          groups.push({
            tenantId,
            shop,
            items,
            subtotalCents,
            couponsEnabled: couponRules.enabled,
            coupons
          })
        }
        return { cartId: snapshot.cart.id, groups, totalSubtotalCents, totalItems }
      })

    const getCart: StorefrontCartService["Service"]["getCart"] = Effect.fn("StorefrontCart.getCart")(
      function*(ctx) {
        yield* authorizeCustomer(audit, ctx, "cart.use", "cart.get", "cart", ctx.actor.userId)
        return yield* buildCartView(ctx)
      }
    )

    const addItem: StorefrontCartService["Service"]["addItem"] = Effect.fn("StorefrontCart.addItem")(
      function*(ctx, skuId, qty) {
        yield* authorizeCustomer(audit, ctx, "cart.use", "cart.add_item", "cart", ctx.actor.userId)
        if (!Number.isInteger(qty) || qty <= 0) {
          return yield* new ValidationError({ message: "qty must be a positive integer" })
        }
        const sku = yield* readSku(platformDb.sql, skuId)
        if (sku === undefined) {
          return yield* new NotFoundError({ resource: "sku", id: skuId })
        }
        if (!sku.sellable) {
          return yield* new ValidationError({ message: `sku not sellable: ${skuId}` })
        }
        yield* tenantTx.run(
          PLATFORM_TENANT_ID,
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            const cart = yield* ensureOpenCart(ctx.actor.userId, nowMs)
            const items = yield* cartRepo.listCartItems(PLATFORM_TENANT_ID, cart.id)
            const existing = items.find((item) => item.skuId === skuId)
            const nextQty = (existing?.qty ?? 0) + qty
            if (nextQty > sku.available) {
              return yield* new OutOfStockError({ skuId, requested: nextQty, available: sku.available })
            }
            const nextItem: CartItem = {
              id: existing?.id ?? randomUUID(),
              tenantId: PLATFORM_TENANT_ID,
              cartId: cart.id,
              skuId,
              qty: nextQty,
              unitPriceCents: sku.priceCents,
              createdAtMs: existing?.createdAtMs ?? nowMs,
              updatedAtMs: nowMs
            }
            yield* cartRepo.upsertCartItem(nextItem)
            yield* audit.recordFor(ctx, {
              tenantId: PLATFORM_TENANT_ID,
              action: "customer.cart_add",
              objectType: "cart_item",
              objectId: skuId,
              result: "success",
              details: { cartId: cart.id, skuId, qty: nextQty }
            })
          })
        )
        return yield* buildCartView(ctx)
      }
    )

    const updateItem: StorefrontCartService["Service"]["updateItem"] = Effect.fn(
      "StorefrontCart.updateItem"
    )(function*(ctx, skuId, qty) {
      yield* authorizeCustomer(audit, ctx, "cart.use", "cart.update_item", "cart_item", skuId)
      if (!Number.isInteger(qty) || qty <= 0) {
        return yield* new ValidationError({ message: "qty must be a positive integer" })
      }
      const sku = yield* readSku(platformDb.sql, skuId)
      if (sku === undefined) {
        return yield* new NotFoundError({ resource: "sku", id: skuId })
      }
      if (!sku.sellable) {
        return yield* new ValidationError({ message: `sku not sellable: ${skuId}` })
      }
      yield* tenantTx.run(
        PLATFORM_TENANT_ID,
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const cart = yield* cartRepo.findOpenCart(PLATFORM_TENANT_ID, ctx.actor.userId)
          if (cart === undefined) {
            return yield* new NotFoundError({ resource: "cart_item", id: skuId })
          }
          const items = yield* cartRepo.listCartItems(PLATFORM_TENANT_ID, cart.id)
          const existing = items.find((item) => item.skuId === skuId)
          if (existing === undefined) {
            return yield* new NotFoundError({ resource: "cart_item", id: skuId })
          }
          if (qty > sku.available) {
            return yield* new OutOfStockError({ skuId, requested: qty, available: sku.available })
          }
          yield* cartRepo.upsertCartItem({
            ...existing,
            qty,
            unitPriceCents: sku.priceCents,
            updatedAtMs: nowMs
          })
          yield* audit.recordFor(ctx, {
            tenantId: PLATFORM_TENANT_ID,
            action: "customer.cart_update",
            objectType: "cart_item",
            objectId: skuId,
            result: "success",
            details: { cartId: cart.id, skuId, qty }
          })
        })
      )
      return yield* buildCartView(ctx)
    })

    const removeItem: StorefrontCartService["Service"]["removeItem"] = Effect.fn(
      "StorefrontCart.removeItem"
    )(function*(ctx, skuId) {
      yield* authorizeCustomer(audit, ctx, "cart.use", "cart.remove_item", "cart_item", skuId)
      yield* tenantTx.run(
        PLATFORM_TENANT_ID,
        Effect.gen(function*() {
          const cart = yield* cartRepo.findOpenCart(PLATFORM_TENANT_ID, ctx.actor.userId)
          if (cart !== undefined) {
            yield* deleteCartItem(cart.id, skuId)
          }
          yield* audit.recordFor(ctx, {
            tenantId: PLATFORM_TENANT_ID,
            action: "customer.cart_remove",
            objectType: "cart_item",
            objectId: skuId,
            result: "success",
            details: { cartId: cart?.id ?? null, skuId }
          })
        })
      )
      return yield* buildCartView(ctx)
    })

    const checkout: StorefrontCartService["Service"]["checkout"] = Effect.fn(
      "StorefrontCart.checkout"
    )(function*(ctx, input: StorefrontCheckoutInput) {
      yield* authorizeCustomer(audit, ctx, "order.create", "order.checkout", "cart", ctx.actor.userId)
      if (input.idempotencyKey.trim().length === 0) {
        return yield* new ValidationError({ message: "idempotencyKey is required" })
      }
      if (input.addressId.trim().length === 0) {
        return yield* new ValidationError({ message: "addressId is required" })
      }
      const checkoutKey = input.idempotencyKey
      const orderRefs = yield* listOrderRefsByCheckoutPrefix(
        platformDb.sql,
        ctx.actor.userId,
        `${checkoutKey}:`
      )
      if (orderRefs.length > 0) {
        const orders: Array<OrderView> = []
        for (const ref of orderRefs) {
          const view = yield* tenantTx.run(ref.tenantId, loadOrderView(ref.tenantId, ref.orderId))
          orders.push(view)
        }
        const replay: StorefrontCheckoutResult = { orders }
        return replay
      }
      const shippingAddress = yield* tenantTx.run(
        PLATFORM_TENANT_ID,
        findCheckoutAddress(ctx.actor.userId, input.addressId)
      )
      if (shippingAddress === undefined) {
        return yield* new NotFoundError({ resource: "customer_address", id: input.addressId })
      }
      const cartSnapshot = yield* tenantTx.run(
        PLATFORM_TENANT_ID,
        Effect.gen(function*() {
          const cart = yield* cartRepo.findOpenCart(PLATFORM_TENANT_ID, ctx.actor.userId)
          if (cart === undefined) {
            const latest = yield* findLatestCart(ctx.actor.userId)
            if (latest !== undefined && latest.status === "checked_out") {
              return yield* new PolicyRejectedError({
                code: "cart_checked_out",
                message: "cart has already been checked out"
              })
            }
            return yield* new ValidationError({ message: "cart is empty" })
          }
          const items = yield* cartRepo.listCartItems(PLATFORM_TENANT_ID, cart.id)
          if (items.length === 0) {
            return yield* new ValidationError({ message: "cart is empty" })
          }
          return { cart, items }
        })
      )
      const skuMap = yield* readSkus(
        platformDb.sql,
        [...new Set(cartSnapshot.items.map((item) => item.skuId))]
      )
      const linesByTenant = new Map<string, Array<CartResolvedLine>>()
      for (const item of cartSnapshot.items) {
        const sku = skuMap.get(item.skuId)
        if (sku === undefined || !sku.sellable) {
          return yield* new ValidationError({ message: `sku not sellable: ${item.skuId}` })
        }
        const line: CartResolvedLine = { item, sku }
        const existing = linesByTenant.get(sku.tenantId)
        if (existing === undefined) linesByTenant.set(sku.tenantId, [line])
        else existing.push(line)
      }
      const nowMs = yield* Clock.currentTimeMillis
      const tenantIds = [...linesByTenant.keys()].sort()
      const drafts: Array<GroupDraft> = []
      for (const tenantId of tenantIds) {
        const lines = linesByTenant.get(tenantId) ?? []
        const firstCurrency = lines[0]?.sku.currency
        if (firstCurrency === undefined) continue
        const campaigns = yield* loadActiveCampaignsForTenant(platformDb.sql, tenantId, nowMs)
        let subtotalCents = 0
        const effectiveUnitPriceBySku = new Map<string, number>()
        for (const line of lines) {
          if (line.sku.currency !== firstCurrency) {
            return yield* new ValidationError({ message: "currency mismatch" })
          }
          if (line.sku.available < line.item.qty) {
            return yield* new OutOfStockError({
              skuId: line.item.skuId,
              requested: line.item.qty,
              available: line.sku.available
            })
          }
          const effectiveUnitPrice = seckillUnitPrice(
            campaigns,
            line.sku,
            line.item.qty,
            line.sku.priceCents
          )
          effectiveUnitPriceBySku.set(line.item.skuId, effectiveUnitPrice)
          subtotalCents += line.item.qty * effectiveUnitPrice
        }
        const fullreduceDiscountCents = fullreduceDiscountCentsFor(campaigns, subtotalCents)
        drafts.push({
          tenantId,
          currency: firstCurrency,
          lines,
          subtotalCents,
          effectiveUnitPriceBySku,
          fullreduceDiscountCents
        })
      }
      const plans: Array<GroupPlan> = []
      for (const draft of drafts) {
        const selection = input.coupons.find((coupon) => coupon.tenantId === draft.tenantId)
        const effective = yield* tenantTx.run(draft.tenantId, configService.getEffective(draft.tenantId))
        const coupon = couponDiscount(
          effective.couponRules,
          selection?.code,
          draft.subtotalCents,
          nowMs
        )
        if (!coupon.ok) {
          return yield* new ValidationError({ message: `coupon rejected: ${coupon.reason}` })
        }
        const maxDiscount = Math.max(draft.subtotalCents - 1, 0)
        const legacyDiscountCents = Math.min(coupon.discountCents, maxDiscount)
        const fullreduceDiscount = Math.min(
          draft.fullreduceDiscountCents,
          maxDiscount - legacyDiscountCents
        )
        let grant: ClaimedCouponGrant | undefined
        let grantDiscountCents = 0
        const remainingForGrant = maxDiscount - legacyDiscountCents - fullreduceDiscount
        if (coupon.code === null && remainingForGrant > 0) {
          const grants = yield* loadClaimedGrants(
            platformDb.sql,
            draft.tenantId,
            ctx.actor.userId,
            nowMs
          )
          for (const candidate of grants) {
            const rawDiscount = couponGrantDiscountCents(
              candidate.rule,
              draft.subtotalCents,
              fullreduceDiscount
            )
            const capped = Math.min(rawDiscount, remainingForGrant)
            if (capped > grantDiscountCents) {
              grantDiscountCents = capped
              grant = candidate
            }
          }
        }
        const discountCents = legacyDiscountCents + fullreduceDiscount + grantDiscountCents
        const payableCents = draft.subtotalCents - discountCents
        if (payableCents <= 0) {
          return yield* new ValidationError({ message: "payable must be positive" })
        }
        plans.push({
          ...draft,
          fullreduceDiscountCents: fullreduceDiscount,
          legacyDiscountCents,
          grantDiscountCents,
          discountCents,
          payableCents,
          couponCode: grant?.code ?? coupon.code,
          grantId: grant?.id ?? null,
          grantCampaignId: grant?.campaignId ?? null
        })
      }
      const createdOrders: Array<{ readonly tenantId: string; readonly orderId: string }> = []
      for (const plan of plans) {
        const orderId = yield* tenantTx.run(
          plan.tenantId,
          Effect.gen(function*() {
            const derivedKey = `${checkoutKey}:${plan.tenantId}`
            const existing = yield* ordersRepo.findOrderByIdempotency(plan.tenantId, derivedKey)
            if (existing !== undefined) return existing.id
            const orderNowMs = yield* Clock.currentTimeMillis
            const newOrderId = randomUUID()
            if (plan.grantId !== null) {
              const marked = yield* withSql((sql) =>
                sql.unsafe<Record<string, unknown>>(
                  `UPDATE merchant_coupon_grants
                   SET status = 'used', order_id = $2, used_at_ms = $3
                   WHERE tenant_id = $1 AND id = $4 AND status = 'claimed'
                   RETURNING id`,
                  [plan.tenantId, newOrderId, orderNowMs, plan.grantId]
                )
              )
              if (marked.length === 0) {
                return yield* new PolicyRejectedError({
                  code: "coupon_already_used",
                  message: "优惠券已被使用"
                })
              }
            }
            const newOrder: Order = {
              id: newOrderId,
              tenantId: plan.tenantId,
              orderNo: `ORD-${orderNowMs}-${randomUUID().slice(0, 8)}`,
              customerId: ctx.actor.userId,
              cartId: cartSnapshot.cart.id,
              status: "created",
              currency: plan.currency,
              subtotalCents: plan.subtotalCents,
              discountCents: plan.discountCents,
              payableCents: plan.payableCents,
              paidCents: 0,
              commissionCents: 0,
              refundedCents: 0,
              refundedCommissionCents: 0,
              refundedReceivableCents: 0,
              couponCode: plan.couponCode,
              preRefundStatus: null,
              cancelReason: null,
              idempotencyKey: derivedKey,
              createdAtMs: orderNowMs,
              updatedAtMs: orderNowMs,
              paidAtMs: null,
              shippingAddress
            }
            yield* ordersRepo.insertOrder(newOrder)
            const scope: TenantScope = { tenantId: plan.tenantId, requestId: ctx.requestId }
            const reservedLines = yield* inventory.reserve(
              scope,
              newOrderId,
              plan.lines.map((line) => ({ skuId: line.item.skuId, qty: line.item.qty }))
            )
            const lineBySku = new Map(plan.lines.map((line) => [line.item.skuId, line]))
            for (const reserved of reservedLines) {
              const line = lineBySku.get(reserved.skuId)
              if (line === undefined) {
                return yield* new ValidationError({
                  message: `reserved sku not in cart: ${reserved.skuId}`
                })
              }
              yield* ordersRepo.insertOrderItem({
                id: randomUUID(),
                tenantId: plan.tenantId,
                orderId: newOrderId,
                skuId: reserved.skuId,
                warehouseId: reserved.warehouseId,
                qty: reserved.qty,
                unitPriceCents: plan.effectiveUnitPriceBySku.get(reserved.skuId) ?? line.sku.priceCents,
                productTitle: line.sku.productTitle,
                skuName: line.sku.skuName,
                restocked: false,
                createdAtMs: orderNowMs
              })
            }
            const transition = yield* applyOrderEvent(newOrder, { type: "order.submitted" }, orderNowMs)
            yield* ordersRepo.saveOrder(transition.order)
            yield* ordersRepo.insertOrderEvent({
              id: randomUUID(),
              tenantId: plan.tenantId,
              orderId: newOrderId,
              eventType: "order.submitted",
              fromStatus: transition.from,
              toStatus: transition.to,
              createdAtMs: orderNowMs
            })
            yield* audit.recordFor(ctx, {
              tenantId: plan.tenantId,
              action: "order.checkout",
              objectType: "order",
              objectId: newOrderId,
              result: "success",
              details: {
                payableCents: plan.payableCents,
                discountCents: plan.discountCents,
                couponCode: plan.couponCode,
                subtotalCents: plan.subtotalCents,
                legacyDiscountCents: plan.legacyDiscountCents,
                fullreduceDiscountCents: plan.fullreduceDiscountCents,
                grantDiscountCents: plan.grantDiscountCents,
                grantId: plan.grantId,
                grantCampaignId: plan.grantCampaignId
              }
            })
            return newOrderId
          })
        )
        createdOrders.push({ tenantId: plan.tenantId, orderId })
      }
      yield* tenantTx.run(
        PLATFORM_TENANT_ID,
        Effect.gen(function*() {
          const completedAtMs = yield* Clock.currentTimeMillis
          const open = yield* cartRepo.findOpenCart(PLATFORM_TENANT_ID, ctx.actor.userId)
          if (open === undefined || open.id !== cartSnapshot.cart.id) {
            return yield* new PolicyRejectedError({
              code: "cart_checked_out",
              message: "cart has already been checked out"
            })
          }
          yield* cartRepo.updateCartStatus(
            PLATFORM_TENANT_ID,
            cartSnapshot.cart.id,
            "checked_out",
            completedAtMs
          )
          yield* audit.recordFor(ctx, {
            tenantId: PLATFORM_TENANT_ID,
            action: "cart.checkout",
            objectType: "cart",
            objectId: cartSnapshot.cart.id,
            result: "success",
            details: { cartId: cartSnapshot.cart.id, orderCount: createdOrders.length }
          })
        })
      )
      const orders: Array<OrderView> = []
      for (const entry of createdOrders) {
        const view = yield* tenantTx.run(entry.tenantId, loadOrderView(entry.tenantId, entry.orderId))
        orders.push(view)
      }
      return { orders }
    })

    return StorefrontCartService.of({
      getCart,
      addItem,
      updateItem,
      removeItem,
      checkout
    })
  })
)

export const StorefrontOrderLive = Layer.effect(
  StorefrontOrderService,
  Effect.gen(function*() {
    const tenantTx = yield* TenantTx
    const audit = yield* AuditService
    const inventory = yield* InventoryService
    const tenantDirectory = yield* TenantDirectory
    const ordersRepo = yield* OrdersRepo
    const paymentsRepo = yield* PaymentsRepo
    const refundsRepo = yield* RefundsRepo
    const shipmentsRepo = yield* ShipmentsRepo
    const outboxRepo = yield* OutboxRepo
    const gateway = yield* PaymentGateway
    const mockChannel = yield* MockPaymentChannel
    const paymentService = yield* PaymentService

    const loadOrderView = makeOrderViewLoader({ ordersRepo, paymentsRepo, refundsRepo, shipmentsRepo })

    const loadOrderCore = (tenantId: string, orderId: string): Effect.Effect<LoadedOrderCore, AppError> =>
      Effect.gen(function*() {
        const view = yield* loadOrderView(tenantId, orderId)
        const refundRequests = yield* listRefundRequestsByOrder(tenantId, orderId)
        return { view, refundRequests }
      })

    const listOrders: StorefrontOrderService["Service"]["listOrders"] = Effect.fn(
      "StorefrontOrder.listOrders"
    )(function*(ctx, filter) {
      yield* authorizeCustomer(audit, ctx, "order.read.own", "order.list", "order", ctx.actor.userId)
      const limit = Math.min(Math.max(filter.limit, 1), 100)
      const merchants = yield* tenantDirectory.listActiveMerchants()
      const allReviews = yield* tenantTx.run(
        PLATFORM_TENANT_ID,
        listCustomerReviewsByCustomer(ctx.actor.userId)
      )
      const reviewsByOrder = new Map<string, Array<CustomerReview>>()
      for (const review of allReviews) {
        const existing = reviewsByOrder.get(review.orderId)
        if (existing === undefined) reviewsByOrder.set(review.orderId, [review])
        else existing.push(review)
      }
      const combined: Array<{ readonly order: Order; readonly core: LoadedOrderCore }> = []
      for (const merchant of merchants) {
        const entries = yield* tenantTx.run(
          merchant.id,
          Effect.gen(function*() {
            const merchantOrders = yield* ordersRepo.listOrders(merchant.id, {
              customerId: ctx.actor.userId,
              status: filter.status,
              limit
            })
            const loaded: Array<{ readonly order: Order; readonly core: LoadedOrderCore }> = []
            for (const order of merchantOrders) {
              const core = yield* loadOrderCore(merchant.id, order.id)
              loaded.push({ order, core })
            }
            return loaded
          })
        )
        combined.push(...entries)
      }
      combined.sort((a, b) => {
        if (a.order.createdAtMs !== b.order.createdAtMs) return b.order.createdAtMs - a.order.createdAtMs
        if (a.order.id === b.order.id) return 0
        return a.order.id < b.order.id ? 1 : -1
      })
      return combined
        .slice(0, limit)
        .map((entry) =>
          toStorefrontOrderView(entry.core, reviewsByOrder.get(entry.order.id) ?? [])
        )
    })

    const getOrder: StorefrontOrderService["Service"]["getOrder"] = Effect.fn(
      "StorefrontOrder.getOrder"
    )(function*(ctx, tenantId, orderId) {
      yield* authorizeCustomer(audit, ctx, "order.read.own", "order.read", "order", orderId)
      if (tenantId === PLATFORM_TENANT_ID) {
        return yield* new NotFoundError({ resource: "order", id: orderId })
      }
      const core = yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const order = yield* ordersRepo.findOrder(tenantId, orderId)
          if (order === undefined || order.customerId !== ctx.actor.userId) {
            return yield* new NotFoundError({ resource: "order", id: orderId })
          }
          return yield* loadOrderCore(tenantId, orderId)
        })
      )
      const reviews = yield* tenantTx.run(
        PLATFORM_TENANT_ID,
        listCustomerReviewsByOrder(ctx.actor.userId, orderId)
      )
      return toStorefrontOrderView(core, reviews)
    })

    const cancelOrder: StorefrontOrderService["Service"]["cancelOrder"] = Effect.fn(
      "StorefrontOrder.cancelOrder"
    )(function*(ctx, tenantId, orderId) {
      yield* authorizeCustomer(audit, ctx, "order.read.own", "order.cancel", "order", orderId)
      if (tenantId === PLATFORM_TENANT_ID) {
        return yield* new NotFoundError({ resource: "order", id: orderId })
      }
      const core = yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const order = yield* ordersRepo.findOrderForUpdate(tenantId, orderId)
          if (order === undefined || order.customerId !== ctx.actor.userId) {
            return yield* new NotFoundError({ resource: "order", id: orderId })
          }
          if (order.status === "cancelled") {
            return yield* loadOrderCore(tenantId, orderId)
          }
          if (order.status !== "created" && order.status !== "pending_payment") {
            return yield* new PolicyRejectedError({
              code: "order_not_cancellable",
              message: `order status ${order.status}`
            })
          }
          const transition = yield* applyOrderEvent(
            order,
            { type: "order.cancelled", cancelReason: "cancelled_by_customer" },
            nowMs
          )
          if (order.status === "pending_payment") {
            const scope: TenantScope = { tenantId, requestId: ctx.requestId }
            yield* inventory.release(scope, orderId).pipe(
              Effect.catch((error) =>
                error._tag === "PolicyRejectedError" && error.code === "nothing_to_release"
                  ? Effect.void
                  : Effect.fail(error)
              )
            )
          }
          yield* ordersRepo.saveOrder(transition.order)
          yield* ordersRepo.insertOrderEvent({
            id: randomUUID(),
            tenantId,
            orderId,
            eventType: "order.cancelled",
            fromStatus: transition.from,
            toStatus: transition.to,
            createdAtMs: nowMs
          })
          yield* audit.recordFor(ctx, {
            tenantId,
            action: "order.cancel",
            objectType: "order",
            objectId: orderId,
            result: "success",
            details: { cancelReason: transition.order.cancelReason }
          })
          return yield* loadOrderCore(tenantId, orderId)
        })
      )
      const reviews = yield* tenantTx.run(
        PLATFORM_TENANT_ID,
        listCustomerReviewsByOrder(ctx.actor.userId, orderId)
      )
      return toStorefrontOrderView(core, reviews)
    })

    const confirmReceipt: StorefrontOrderService["Service"]["confirmReceipt"] = Effect.fn(
      "StorefrontOrder.confirmReceipt"
    )(function*(ctx, tenantId, orderId) {
      yield* authorizeCustomer(
        audit,
        ctx,
        "order.read.own",
        "order.confirm_receipt",
        "order",
        orderId
      )
      if (tenantId === PLATFORM_TENANT_ID) {
        return yield* new NotFoundError({ resource: "order", id: orderId })
      }
      const core = yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const order = yield* ordersRepo.findOrderForUpdate(tenantId, orderId)
          if (order === undefined || order.customerId !== ctx.actor.userId) {
            return yield* new NotFoundError({ resource: "order", id: orderId })
          }
          if (order.status === "completed") {
            return yield* loadOrderCore(tenantId, orderId)
          }
          if (order.status !== "shipped") {
            return yield* new PolicyRejectedError({
              code: "order_not_shipped",
              message: `order status ${order.status}`
            })
          }
          const transition = yield* applyOrderEvent(order, { type: "shipment.delivered" }, nowMs)
          yield* ordersRepo.saveOrder(transition.order)
          yield* ordersRepo.insertOrderEvent({
            id: randomUUID(),
            tenantId,
            orderId,
            eventType: "shipment.delivered",
            fromStatus: transition.from,
            toStatus: transition.to,
            createdAtMs: nowMs
          })
          yield* shipmentsRepo.updateShipmentStatus(tenantId, orderId, "delivered", nowMs)
          yield* audit.recordFor(ctx, {
            tenantId,
            action: "order.confirm_receipt",
            objectType: "order",
            objectId: orderId,
            result: "success",
            details: {}
          })
          return yield* loadOrderCore(tenantId, orderId)
        })
      )
      const reviews = yield* tenantTx.run(
        PLATFORM_TENANT_ID,
        listCustomerReviewsByOrder(ctx.actor.userId, orderId)
      )
      return toStorefrontOrderView(core, reviews)
    })

    const payOrder: StorefrontOrderService["Service"]["payOrder"] = Effect.fn(
      "StorefrontOrder.payOrder"
    )(function*(ctx, tenantId, orderId, input) {
      yield* authorizeCustomer(audit, ctx, "payment.initiate", "payment.initiate", "order", orderId)
      if (input.idempotencyKey.trim().length === 0) {
        return yield* new ValidationError({ message: "idempotencyKey is required" })
      }
      if (tenantId === PLATFORM_TENANT_ID) {
        return yield* new NotFoundError({ resource: "order", id: orderId })
      }
      return yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const existingByKey = yield* paymentsRepo.findPaymentByIdempotency(tenantId, input.idempotencyKey)
          if (existingByKey !== undefined) {
            if (existingByKey.orderId !== orderId) {
              return yield* new IdempotencyConflictError({ key: input.idempotencyKey })
            }
            const existingOrder = yield* ordersRepo.findOrder(tenantId, orderId)
            if (existingOrder === undefined || existingOrder.customerId !== ctx.actor.userId) {
              return yield* new NotFoundError({ resource: "order", id: orderId })
            }
            return existingByKey
          }
          const order = yield* ordersRepo.findOrder(tenantId, orderId)
          if (order === undefined || order.customerId !== ctx.actor.userId) {
            return yield* new NotFoundError({ resource: "order", id: orderId })
          }
          if (order.status !== "pending_payment") {
            return yield* new PolicyRejectedError({
              code: "order_not_payable",
              message: `order status ${order.status}`
            })
          }
          const existingByOrder = yield* paymentsRepo.findPaymentByOrder(tenantId, orderId)
          if (existingByOrder !== undefined) return existingByOrder
          const nowMs = yield* Clock.currentTimeMillis
          const paymentId = randomUUID()
          const created = yield* gateway.createPayment({
            tenantId,
            paymentId,
            orderId,
            amountCents: order.payableCents,
            currency: order.currency,
            idempotencyKey: input.idempotencyKey
          })
          const payment: Payment = {
            id: paymentId,
            tenantId,
            orderId,
            provider: gateway.provider,
            providerPaymentId: created.providerPaymentId,
            amountCents: order.payableCents,
            currency: order.currency,
            status: "initiated",
            idempotencyKey: input.idempotencyKey,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
            capturedAtMs: null
          }
          yield* paymentsRepo.insertPayment(payment)
          yield* audit.recordFor(ctx, {
            tenantId,
            action: "payment.initiate",
            objectType: "order",
            objectId: orderId,
            result: "success",
            details: { paymentId, amountCents: order.payableCents }
          })
          return payment
        })
      )
    })

    const confirmMockPayment: StorefrontOrderService["Service"]["confirmMockPayment"] = Effect.fn(
      "StorefrontOrder.confirmMockPayment"
    )(function*(ctx, tenantId, paymentId) {
      yield* authorizeCustomer(
        audit,
        ctx,
        "payment.initiate",
        "payment.confirm_mock",
        "payment",
        paymentId
      )
      if (tenantId === PLATFORM_TENANT_ID) {
        return yield* new NotFoundError({ resource: "payment", id: paymentId })
      }
      const prep = yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const payment = yield* paymentsRepo.findPayment(tenantId, paymentId)
          if (payment === undefined) {
            return yield* new NotFoundError({ resource: "payment", id: paymentId })
          }
          const order = yield* ordersRepo.findOrder(tenantId, payment.orderId)
          if (order === undefined || order.customerId !== ctx.actor.userId) {
            return yield* new NotFoundError({ resource: "payment", id: paymentId })
          }
          return payment
        })
      )
      const callbacks = yield* mockChannel.buildPaymentCallbacks({
        tenantId,
        paymentId: prep.id,
        providerPaymentId: prep.providerPaymentId,
        orderId: prep.orderId,
        amountCents: prep.amountCents,
        currency: prep.currency
      })
      const outcomes: Array<CallbackResult> = []
      for (const callback of callbacks) {
        const result = yield* paymentService.handleCallback({
          provider: gateway.provider,
          payload: callback.payload,
          signature: callback.signature
        })
        outcomes.push(result)
      }
      const latest = yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const payment = yield* paymentsRepo.findPayment(tenantId, paymentId)
          if (payment === undefined) {
            return yield* new NotFoundError({ resource: "payment", id: paymentId })
          }
          return payment
        })
      )
      const result: MockConfirmResult = { payment: latest, outcomes }
      return result
    })

    const createRefundRequest: StorefrontOrderService["Service"]["createRefundRequest"] = Effect.fn(
      "StorefrontOrder.createRefundRequest"
    )(function*(ctx, tenantId, orderId, input: CreateRefundRequestInput) {
      yield* authorizeCustomer(
        audit,
        ctx,
        "refund.request",
        "refund_request.create",
        "order",
        orderId
      )
      if (input.idempotencyKey.trim().length === 0) {
        return yield* new ValidationError({ message: "idempotencyKey is required" })
      }
      if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
        return yield* new ValidationError({ message: "amountCents must be a positive integer" })
      }
      const reason = input.reason.trim()
      if (reason.length === 0) {
        return yield* new ValidationError({ message: "reason is required" })
      }
      if (tenantId === PLATFORM_TENANT_ID) {
        return yield* new NotFoundError({ resource: "order", id: orderId })
      }
      return yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const existing = yield* findRefundRequestByIdempotency(tenantId, input.idempotencyKey)
          if (existing !== undefined) {
            if (
              existing.customerId === ctx.actor.userId &&
              existing.orderId === orderId &&
              existing.amountCents === input.amountCents &&
              existing.reason === reason
            ) {
              return existing
            }
            return yield* new IdempotencyConflictError({ key: input.idempotencyKey })
          }
          const order = yield* ordersRepo.findOrderForUpdate(tenantId, orderId)
          if (order === undefined || order.customerId !== ctx.actor.userId) {
            return yield* new NotFoundError({ resource: "order", id: orderId })
          }
          if (!isRefundableStatus(order.status)) {
            return yield* new PolicyRejectedError({
              code: "order_not_refundable",
              message: `order status ${order.status}`
            })
          }
          const remaining = order.paidCents - order.refundedCents
          const pendingSum = yield* sumPendingRefundRequests(tenantId, orderId)
          if (input.amountCents > remaining - pendingSum) {
            return yield* new PolicyRejectedError({
              code: "refund_exceeds_refundable",
              message: `requested ${input.amountCents}, refundable ${Math.max(remaining - pendingSum, 0)}`
            })
          }
          const request: RefundRequest = {
            id: randomUUID(),
            tenantId,
            orderId,
            customerId: ctx.actor.userId,
            amountCents: input.amountCents,
            reason,
            status: "pending",
            decisionNote: null,
            decidedBy: null,
            decidedAtMs: null,
            refundId: null,
            idempotencyKey: input.idempotencyKey,
            createdAtMs: nowMs,
            updatedAtMs: nowMs
          }
          yield* insertRefundRequest(request)
          yield* audit.recordFor(ctx, {
            tenantId,
            action: "refund_request.create",
            objectType: "refund_request",
            objectId: request.id,
            result: "success",
            details: { orderId, amountCents: input.amountCents }
          })
          const outboxEvent: OutboxEvent = {
            id: randomUUID(),
            tenantId,
            eventId: `refund_request.created:${request.id}`,
            eventType: "refund_request.created",
            aggregateType: "refund_request",
            aggregateId: request.id,
            payload: { orderId, requestId: request.id, amountCents: input.amountCents },
            status: "pending",
            attempts: 0,
            maxAttempts: OUTBOX_MAX_ATTEMPTS,
            nextAttemptAtMs: nowMs,
            lockedAtMs: null,
            lastError: null,
            createdAtMs: nowMs,
            deliveredAtMs: null
          }
          yield* outboxRepo.append(outboxEvent)
          return request
        })
      )
    })

    const listRefundRequests: StorefrontOrderService["Service"]["listRefundRequests"] = Effect.fn(
      "StorefrontOrder.listRefundRequests"
    )(function*(ctx) {
      yield* authorizeCustomer(
        audit,
        ctx,
        "order.read.own",
        "refund_request.list",
        "refund_request",
        ctx.actor.userId
      )
      const merchants = yield* tenantDirectory.listActiveMerchants()
      const all: Array<RefundRequest> = []
      for (const merchant of merchants) {
        const requests = yield* tenantTx.run(
          merchant.id,
          listRefundRequestsByCustomer(merchant.id, ctx.actor.userId, 200)
        )
        all.push(...requests)
      }
      all.sort((a, b) => {
        if (a.createdAtMs !== b.createdAtMs) return b.createdAtMs - a.createdAtMs
        if (a.id === b.id) return 0
        return a.id < b.id ? 1 : -1
      })
      return all.slice(0, 200)
    })

    const orderService: StorefrontOrderService["Service"] = {
      listOrders,
      getOrder,
      cancelOrder,
      confirmReceipt,
      payOrder,
      confirmMockPayment,
      createRefundRequest,
      listRefundRequests
    }

    return StorefrontOrderService.of(orderService)
  })
)
