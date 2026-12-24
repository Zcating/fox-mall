import { randomUUID } from "node:crypto"
import { Clock, Effect, Layer, Schema } from "effect"
import {
  IdempotencyConflictError,
  NotFoundError,
  PaymentError,
  PolicyRejectedError,
  ValidationError,
  type AppError
} from "../domain/errors.ts"
import { scopeOf, type TenantScope } from "../domain/identity.ts"
import {
  applyOrderEvent,
  isRefundableStatus,
  type Cart,
  type CartItem,
  type CartView,
  type Order,
  type OrderView,
  type Refund,
  type RefundResult
} from "../domain/orders.ts"
import { couponDiscount } from "../domain/config.ts"
import { paymentEntries, refundReversal } from "../domain/ledger.ts"
import {
  callbackStatusFor,
  callbackStatusRank,
  paymentStatusRank,
  type CallbackResult,
  type MockConfirmResult,
  type Payment,
  type PaymentStatus
} from "../domain/payments.ts"
import type { DeliverOrderInput } from "../domain/commerce.ts"
import { OUTBOX_MAX_ATTEMPTS, ORDER_PAID_EVENT, OrderPaidPayload, type OutboxEvent } from "../domain/outbox.ts"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import { CatalogQuery, InventoryService } from "../application/catalog.ts"
import { ConfigService } from "../application/configService.ts"
import { LedgerService } from "../application/ledgerService.ts"
import { OutboxConsumer } from "../application/outboxService.ts"
import {
  CartService,
  MockPaymentChannel,
  OrderService,
  PaymentGateway,
  PaymentService,
  RefundService
} from "../application/orders.ts"
import {
  CartRepo,
  ChannelRepo,
  OrdersRepo,
  OutboxRepo,
  PaymentsRepo,
  RefundsRepo,
  ShipmentsRepo,
  TenantTx
} from "../application/ports.ts"
import { OrdersReposLive } from "./repos/orders.ts"

const makeServices = Effect.gen(function*() {
  const tenantTx = yield* TenantTx
  const audit = yield* AuditService
  const configService = yield* ConfigService
  const ledger = yield* LedgerService
  const inventory = yield* InventoryService
  const catalog = yield* CatalogQuery
  const outboxRepo = yield* OutboxRepo
  const channelRepo = yield* ChannelRepo
  const gateway = yield* PaymentGateway
  const mockChannel = yield* MockPaymentChannel
  const cartRepo = yield* CartRepo
  const ordersRepo = yield* OrdersRepo
  const paymentsRepo = yield* PaymentsRepo
  const refundsRepo = yield* RefundsRepo
  const shipmentsRepo = yield* ShipmentsRepo

  const loadCartView = (tenantId: string, cart: Cart): Effect.Effect<CartView, AppError> =>
    Effect.gen(function*() {
      const items = yield* cartRepo.listCartItems(tenantId, cart.id)
      let subtotalCents = 0
      for (const item of items) subtotalCents += item.qty * item.unitPriceCents
      return { cart, items, subtotalCents }
    })

  const getOrCreateCart: CartService["Service"]["getOrCreateCart"] = Effect.fn("Cart.getOrCreateCart")(function*(ctx) {
    yield* authorize(audit, ctx, "cart.use", {
      action: "cart.get_or_create",
      objectType: "cart",
      objectId: ctx.actor.userId
    })
    return yield* tenantTx.run(
      ctx.tenant.id,
      Effect.gen(function*() {
        const nowMs = yield* Clock.currentTimeMillis
        const existing = yield* cartRepo.findOpenCart(ctx.tenant.id, ctx.actor.userId)
        if (existing !== undefined) return yield* loadCartView(ctx.tenant.id, existing)
        const cart: Cart = {
          id: randomUUID(),
          tenantId: ctx.tenant.id,
          customerId: ctx.actor.userId,
          status: "open",
          createdAtMs: nowMs,
          updatedAtMs: nowMs
        }
        yield* cartRepo.insertCart(cart)
        return yield* loadCartView(ctx.tenant.id, cart)
      })
    )
  })

  const getCart: CartService["Service"]["getCart"] = Effect.fn("Cart.getCart")(function*(ctx, cartId) {
    yield* authorize(audit, ctx, "cart.use", {
      action: "cart.get",
      objectType: "cart",
      objectId: cartId
    })
    return yield* tenantTx.run(
      ctx.tenant.id,
      Effect.gen(function*() {
        const cart = yield* cartRepo.findCart(ctx.tenant.id, cartId)
        if (cart === undefined || cart.customerId !== ctx.actor.userId) {
          return yield* new NotFoundError({ resource: "cart", id: cartId })
        }
        return yield* loadCartView(ctx.tenant.id, cart)
      })
    )
  })

  const addItem: CartService["Service"]["addItem"] = Effect.fn("Cart.addItem")(function*(ctx, cartId, input) {
    yield* authorize(audit, ctx, "cart.use", {
      action: "cart.add_item",
      objectType: "cart",
      objectId: cartId
    })
    if (!Number.isInteger(input.qty) || input.qty <= 0) {
      return yield* new ValidationError({ message: "qty must be a positive integer" })
    }
    return yield* tenantTx.run(
      ctx.tenant.id,
      Effect.gen(function*() {
        const nowMs = yield* Clock.currentTimeMillis
        const cart = yield* cartRepo.findCartForUpdate(ctx.tenant.id, cartId)
        if (cart === undefined || cart.customerId !== ctx.actor.userId) {
          return yield* new NotFoundError({ resource: "cart", id: cartId })
        }
        if (cart.status === "checked_out") {
          return yield* new PolicyRejectedError({
            code: "cart_checked_out",
            message: "cart has already been checked out"
          })
        }
        const found = yield* catalog.findSellableSku(scopeOf(ctx), input.skuId)
        if (found === undefined) {
          return yield* new NotFoundError({ resource: "sku", id: input.skuId })
        }
        const items = yield* cartRepo.listCartItems(ctx.tenant.id, cartId)
        const existing = items.find((item) => item.skuId === input.skuId)
        const next: CartItem = {
          id: existing === undefined ? randomUUID() : existing.id,
          tenantId: ctx.tenant.id,
          cartId,
          skuId: input.skuId,
          qty: input.qty,
          unitPriceCents: found.sku.priceCents,
          createdAtMs: existing === undefined ? nowMs : existing.createdAtMs,
          updatedAtMs: nowMs
        }
        yield* cartRepo.upsertCartItem(next)
        return yield* loadCartView(ctx.tenant.id, cart)
      })
    )
  })

  const checkout: CartService["Service"]["checkout"] = Effect.fn("Order.checkout")(function*(ctx, cartId, input) {
    yield* authorize(audit, ctx, "order.create", {
      action: "order.checkout",
      objectType: "cart",
      objectId: cartId
    })
    if (input.idempotencyKey.length === 0) {
      return yield* new ValidationError({ message: "idempotencyKey is required" })
    }
    const tenantId = ctx.tenant.id
    const order = yield* tenantTx.run(
      tenantId,
      Effect.gen(function*() {
        const existing = yield* ordersRepo.findOrderByIdempotency(tenantId, input.idempotencyKey)
        if (existing !== undefined) return existing
        const nowMs = yield* Clock.currentTimeMillis
        const effective = yield* configService.getEffective(tenantId)
        const cart = yield* cartRepo.findCartForUpdate(tenantId, cartId)
        if (cart === undefined || cart.customerId !== ctx.actor.userId) {
          return yield* new NotFoundError({ resource: "cart", id: cartId })
        }
        if (cart.status !== "open") {
          return yield* new PolicyRejectedError({
            code: "cart_checked_out",
            message: "cart has already been checked out"
          })
        }
        const cartItems = yield* cartRepo.listCartItems(tenantId, cartId)
        if (cartItems.length === 0) {
          return yield* new ValidationError({ message: "cart is empty" })
        }
        const resolved: Array<{
          readonly item: CartItem
          readonly skuId: string
          readonly priceCents: number
          readonly currency: string
          readonly productTitle: string
          readonly skuName: string
        }> = []
        for (const item of cartItems) {
          const found = yield* catalog.findSellableSku(scopeOf(ctx), item.skuId)
          if (found === undefined) {
            return yield* new ValidationError({ message: `sku not sellable: ${item.skuId}` })
          }
          resolved.push({
            item,
            skuId: item.skuId,
            priceCents: found.sku.priceCents,
            currency: found.sku.currency,
            productTitle: found.product.title,
            skuName: found.sku.name
          })
        }
        const firstCurrency = resolved[0]?.currency
        if (firstCurrency === undefined || resolved.some((line) => line.currency !== firstCurrency)) {
          return yield* new ValidationError({ message: "currency mismatch" })
        }
        let subtotalCents = 0
        for (const line of resolved) subtotalCents += line.item.qty * line.priceCents
        const coupon = couponDiscount(
          effective.couponRules,
          input.couponCode ?? undefined,
          subtotalCents,
          nowMs
        )
        if (!coupon.ok) {
          return yield* new ValidationError({ message: `coupon rejected: ${coupon.reason}` })
        }
        const discountCents = coupon.discountCents
        const payableCents = subtotalCents - discountCents
        if (payableCents <= 0) {
          return yield* new ValidationError({ message: "payable must be positive" })
        }
        const orderId = randomUUID()
        const newOrder: Order = {
          id: orderId,
          tenantId,
          orderNo: `ORD-${nowMs}-${randomUUID().slice(0, 8)}`,
          customerId: ctx.actor.userId,
          cartId,
          status: "created",
          currency: firstCurrency,
          subtotalCents,
          discountCents,
          payableCents,
          paidCents: 0,
          commissionCents: 0,
          refundedCents: 0,
          refundedCommissionCents: 0,
          refundedReceivableCents: 0,
          couponCode: coupon.code,
          preRefundStatus: null,
          cancelReason: null,
          idempotencyKey: input.idempotencyKey,
          createdAtMs: nowMs,
          updatedAtMs: nowMs,
          paidAtMs: null,
          shippingAddress: null
        }
        yield* ordersRepo.insertOrder(newOrder)
        const reservedLines = yield* inventory.reserve(
          scopeOf(ctx),
          orderId,
          resolved.map((line) => ({ skuId: line.skuId, qty: line.item.qty }))
        )
        const priceBySku = new Map(resolved.map((line) => [line.skuId, line]))
        for (const reserved of reservedLines) {
          const line = priceBySku.get(reserved.skuId)
          if (line === undefined) {
            return yield* new ValidationError({ message: `reserved sku not in cart: ${reserved.skuId}` })
          }
          yield* ordersRepo.insertOrderItem({
            id: randomUUID(),
            tenantId,
            orderId,
            skuId: reserved.skuId,
            warehouseId: reserved.warehouseId,
            qty: reserved.qty,
            unitPriceCents: line.priceCents,
            productTitle: line.productTitle,
            skuName: line.skuName,
            restocked: false,
            createdAtMs: nowMs
          })
        }
        const transition = yield* applyOrderEvent(newOrder, { type: "order.submitted" }, nowMs)
        yield* ordersRepo.saveOrder(transition.order)
        yield* ordersRepo.insertOrderEvent({
          id: randomUUID(),
          tenantId,
          orderId,
          eventType: "order.submitted",
          fromStatus: transition.from,
          toStatus: transition.to,
          createdAtMs: nowMs
        })
        yield* cartRepo.updateCartStatus(tenantId, cartId, "checked_out", nowMs)
        yield* audit.recordFor(ctx, {
          tenantId,
          action: "order.checkout",
          objectType: "order",
          objectId: orderId,
          result: "success",
          details: { payableCents, discountCents }
        })
        return transition.order
      })
    )
    yield* Effect.annotateLogs(Effect.void, { order_id: order.id, tenant_id: tenantId })
    return order
  })

  const cartService: CartService["Service"] = {
    getOrCreateCart,
    getCart,
    addItem,
    checkout
  }

  const loadOrderView = (tenantId: string, orderId: string): Effect.Effect<OrderView, AppError> =>
    Effect.gen(function*() {
      const order = yield* ordersRepo.findOrder(tenantId, orderId)
      if (order === undefined) {
        return yield* new NotFoundError({ resource: "order", id: orderId })
      }
      const items = yield* ordersRepo.listOrderItems(tenantId, orderId)
      const payment = yield* paymentsRepo.findPaymentByOrder(tenantId, orderId)
      const shipment = yield* shipmentsRepo.findShipmentByOrder(tenantId, orderId)
      const refunds = yield* refundsRepo.listRefunds(tenantId, orderId)
      return {
        order,
        items,
        payment:
          payment === undefined
            ? null
            : {
                id: payment.id,
                status: payment.status,
                provider: payment.provider,
                providerPaymentId: payment.providerPaymentId,
                amountCents: payment.amountCents
              },
        shipment: shipment ?? null,
        refunds
      }
    })

  const getOrder: OrderService["Service"]["getOrder"] = Effect.fn("Order.get")(function*(ctx, orderId) {
    const tenantId = ctx.tenant.id
    if (ctx.actor.roles.includes("customer")) {
      yield* authorize(audit, ctx, "order.read.own", {
        action: "order.read",
        objectType: "order",
        objectId: orderId
      })
      return yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const order = yield* ordersRepo.findOrder(tenantId, orderId)
          if (order === undefined || order.customerId !== ctx.actor.userId) {
            return yield* new NotFoundError({ resource: "order", id: orderId })
          }
          return yield* loadOrderView(tenantId, orderId)
        })
      )
    }
    yield* authorize(audit, ctx, "order.read.tenant", {
      action: "order.read",
      objectType: "order",
      objectId: orderId
    })
    return yield* tenantTx.run(tenantId, loadOrderView(tenantId, orderId))
  })

  const listMyOrders: OrderService["Service"]["listMyOrders"] = Effect.fn("Order.listMine")(function*(ctx, filter) {
    yield* authorize(audit, ctx, "order.read.own", {
      action: "order.list",
      objectType: "order",
      objectId: ctx.actor.userId
    })
    const limit = Math.min(Math.max(filter.limit, 1), 100)
    return yield* tenantTx.run(
      ctx.tenant.id,
      ordersRepo.listOrders(ctx.tenant.id, {
        customerId: ctx.actor.userId,
        status: filter.status,
        limit
      })
    )
  })

  const listTenantOrders: OrderService["Service"]["listTenantOrders"] = Effect.fn("Order.listTenant")(function*(
    ctx,
    filter
  ) {
    yield* authorize(audit, ctx, "order.read.tenant", {
      action: "order.list",
      objectType: "order",
      objectId: ctx.tenant.id
    })
    const limit = Math.min(Math.max(filter.limit, 1), 100)
    return yield* tenantTx.run(
      ctx.tenant.id,
      ordersRepo.listOrders(ctx.tenant.id, {
        customerId: undefined,
        status: filter.status,
        limit
      })
    )
  })

  const deliverOrder: OrderService["Service"]["deliverOrder"] = Effect.fn("Order.deliver")(function*(
    ctx,
    orderId,
    input: DeliverOrderInput
  ) {
    yield* authorize(audit, ctx, "order.manage", {
      action: "order.deliver",
      objectType: "order",
      objectId: orderId
    })
    const carrier = input.carrier.trim()
    const trackingNo = input.trackingNo.trim()
    if (carrier.length === 0 || trackingNo.length === 0) {
      return yield* new ValidationError({ message: "carrier and trackingNo are required" })
    }
    const tenantId = ctx.tenant.id
    return yield* tenantTx.run(
      tenantId,
      Effect.gen(function*() {
        const nowMs = yield* Clock.currentTimeMillis
        const order = yield* ordersRepo.findOrderForUpdate(tenantId, orderId)
        if (order === undefined) {
          return yield* new NotFoundError({ resource: "order", id: orderId })
        }
        const shipment = yield* shipmentsRepo.findShipmentByOrder(tenantId, orderId)
        if (shipment === undefined) {
          return yield* new PolicyRejectedError({
            code: "shipment_not_created",
            message: "order has no shipment yet"
          })
        }
        const transition = yield* applyOrderEvent(order, { type: "shipment.shipped" }, nowMs)
        yield* ordersRepo.saveOrder(transition.order)
        yield* ordersRepo.insertOrderEvent({
          id: randomUUID(),
          tenantId,
          orderId,
          eventType: "shipment.shipped",
          fromStatus: transition.from,
          toStatus: transition.to,
          createdAtMs: nowMs
        })
        yield* shipmentsRepo.updateShipmentDispatch(tenantId, orderId, carrier, trackingNo, nowMs)
        yield* audit.recordFor(ctx, {
          tenantId,
          action: "order.deliver",
          objectType: "order",
          objectId: orderId,
          result: "success",
          details: { carrier, trackingNo }
        })
        return yield* loadOrderView(tenantId, orderId)
      })
    )
  })

  const cancelOrder: OrderService["Service"]["cancelOrder"] = Effect.fn("Order.cancel")(function*(ctx, orderId) {
    yield* authorize(audit, ctx, "order.manage", {
      action: "order.cancel",
      objectType: "order",
      objectId: orderId
    })
    const tenantId = ctx.tenant.id
    return yield* tenantTx.run(
      tenantId,
      Effect.gen(function*() {
        const nowMs = yield* Clock.currentTimeMillis
        const order = yield* ordersRepo.findOrderForUpdate(tenantId, orderId)
        if (order === undefined) {
          return yield* new NotFoundError({ resource: "order", id: orderId })
        }
        const transition = yield* applyOrderEvent(
          order,
          { type: "order.cancelled", cancelReason: "cancelled_by_merchant" },
          nowMs
        )
        yield* inventory.release(scopeOf(ctx), orderId)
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
          details: {}
        })
        return yield* loadOrderView(tenantId, orderId)
      })
    )
  })

  const orderService: OrderService["Service"] = {
    getOrder,
    listMyOrders,
    listTenantOrders,
    deliverOrder,
    cancelOrder
  }

  const applyCapture = (
    scope: TenantScope,
    payment: Payment,
    nowMs: number
  ): Effect.Effect<Order, AppError> =>
    Effect.gen(function*() {
      const order = yield* ordersRepo.findOrderForUpdate(scope.tenantId, payment.orderId)
      if (order === undefined) {
        return yield* new NotFoundError({ resource: "order", id: payment.orderId })
      }
      const effective = yield* configService.getEffective(scope.tenantId)
      const split = paymentEntries(payment.amountCents, effective.commissionBps)
      if (split === undefined) {
        return yield* new ValidationError({ message: "invalid payment split" })
      }
      yield* ledger.post({
        tenantId: scope.tenantId,
        kind: "payment",
        orderId: order.id,
        paymentId: payment.id,
        refundId: null,
        amountCents: payment.amountCents,
        idempotencyKey: `payment:${payment.id}`,
        entries: split.entries
      })
      const transition = yield* applyOrderEvent(order, { type: "payment.captured" }, nowMs)
      const updatedOrder: Order = {
        ...transition.order,
        paidCents: payment.amountCents,
        commissionCents: split.commissionCents
      }
      yield* ordersRepo.saveOrder(updatedOrder)
      yield* ordersRepo.insertOrderEvent({
        id: randomUUID(),
        tenantId: scope.tenantId,
        orderId: order.id,
        eventType: "payment.captured",
        fromStatus: transition.from,
        toStatus: transition.to,
        createdAtMs: nowMs
      })
      yield* inventory.confirm(scope, order.id)
      const outboxEvent: OutboxEvent = {
        id: randomUUID(),
        tenantId: scope.tenantId,
        eventId: `order.paid:${order.id}`,
        eventType: ORDER_PAID_EVENT,
        aggregateType: "order",
        aggregateId: order.id,
        payload: { orderId: order.id, paymentId: payment.id, amountCents: payment.amountCents },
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
      yield* channelRepo.insertIfAbsent({
        id: randomUUID(),
        tenantId: scope.tenantId,
        provider: payment.provider,
        providerTxnId: `mock-pay:${payment.id}`,
        kind: "payment",
        orderId: order.id,
        paymentId: payment.id,
        refundId: null,
        amountCents: payment.amountCents,
        createdAtMs: nowMs
      })
      return updatedOrder
    })

  const initiatePayment: PaymentService["Service"]["initiatePayment"] = Effect.fn("Payment.initiate")(function*(
    ctx,
    orderId,
    input
  ) {
    yield* authorize(audit, ctx, "payment.initiate", {
      action: "payment.initiate",
      objectType: "order",
      objectId: orderId
    })
    if (input.idempotencyKey.length === 0) {
      return yield* new ValidationError({ message: "idempotencyKey is required" })
    }
    return yield* tenantTx.run(
      ctx.tenant.id,
      Effect.gen(function*() {
        const tenantId = ctx.tenant.id
        const nowMs = yield* Clock.currentTimeMillis
        const existingByKey = yield* paymentsRepo.findPaymentByIdempotency(tenantId, input.idempotencyKey)
        if (existingByKey !== undefined) {
          if (existingByKey.orderId === orderId) return existingByKey
          return yield* new IdempotencyConflictError({ key: input.idempotencyKey })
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

  const handleCallback: PaymentService["Service"]["handleCallback"] = Effect.fn("Payment.handleCallback")(function*(
    input
  ) {
    if (input.provider !== gateway.provider) {
      return yield* new PaymentError({ message: `unknown provider: ${input.provider}` })
    }
    yield* gateway.verifyCallback(input.payload, input.signature)
    const payload = input.payload
    const tenantId = payload.tenantId
    const provider = input.provider
    return yield* tenantTx.run(
      tenantId,
      Effect.gen(function*() {
        const nowMs = yield* Clock.currentTimeMillis
        const scope: TenantScope = { tenantId, requestId: `callback:${payload.eventId}` }
        const payment = yield* paymentsRepo.lockPayment(tenantId, payload.paymentId)
        if (payment === undefined) {
          return yield* new NotFoundError({ resource: "payment", id: payload.paymentId })
        }
        if (
          payment.providerPaymentId !== payload.providerPaymentId ||
          payment.amountCents !== payload.amountCents
        ) {
          return yield* new PaymentError({ message: "callback does not match payment" })
        }
        const existingEvent = yield* paymentsRepo.findCallbackByEventId(tenantId, provider, payload.eventId)
        if (existingEvent !== undefined) {
          return { outcome: "duplicate" as const, paymentStatus: payment.status, appliedEventIds: [] }
        }
        const existingKey = yield* paymentsRepo.findCallbackByIdempotencyKey(
          tenantId,
          provider,
          payload.idempotencyKey
        )
        if (existingKey !== undefined) {
          return yield* new IdempotencyConflictError({ key: payload.idempotencyKey })
        }
        const eventRank = callbackStatusRank[payload.type]
        const currentRank = paymentStatusRank[payment.status]
        if (eventRank <= currentRank) {
          const inserted = yield* paymentsRepo.insertCallback({
            id: randomUUID(),
            tenantId,
            provider,
            eventId: payload.eventId,
            idempotencyKey: payload.idempotencyKey,
            paymentId: payment.id,
            eventType: payload.type,
            payload,
            status: "stale_ignored",
            receivedAtMs: nowMs,
            appliedAtMs: null
          })
          if (!inserted) {
            return { outcome: "duplicate" as const, paymentStatus: payment.status, appliedEventIds: [] }
          }
          return { outcome: "stale" as const, paymentStatus: payment.status, appliedEventIds: [] }
        }
        const inserted = yield* paymentsRepo.insertCallback({
          id: randomUUID(),
          tenantId,
          provider,
          eventId: payload.eventId,
          idempotencyKey: payload.idempotencyKey,
          paymentId: payment.id,
          eventType: payload.type,
          payload,
          status: "buffered",
          receivedAtMs: nowMs,
          appliedAtMs: null
        })
        if (!inserted) {
          return { outcome: "duplicate" as const, paymentStatus: payment.status, appliedEventIds: [] }
        }
        let current: Payment = payment
        const applied: Array<string> = []
        for (let guard = 0; guard < 8; guard += 1) {
          const callbacks = yield* paymentsRepo.listCallbacksByPayment(tenantId, payment.id)
          const next = callbacks.find(
            (candidate) =>
              candidate.status === "buffered" &&
              callbackStatusRank[candidate.eventType] === paymentStatusRank[current.status] + 1
          )
          if (next === undefined) break
          const nextStatus: PaymentStatus = callbackStatusFor(next.eventType)
          yield* paymentsRepo.insertPaymentTransition({
            id: randomUUID(),
            tenantId,
            paymentId: payment.id,
            eventId: next.eventId,
            fromStatus: current.status,
            toStatus: nextStatus,
            createdAtMs: nowMs
          })
          const capturedAtMs = nextStatus === "captured" ? nowMs : current.capturedAtMs
          yield* paymentsRepo.updatePaymentStatus(tenantId, payment.id, nextStatus, nowMs, capturedAtMs)
          const updatedPayment: Payment = {
            ...current,
            status: nextStatus,
            updatedAtMs: nowMs,
            capturedAtMs
          }
          if (nextStatus === "captured") {
            yield* applyCapture(scope, updatedPayment, nowMs)
          }
          yield* paymentsRepo.updateCallback(tenantId, next.id, "applied", nowMs)
          applied.push(next.eventId)
          current = updatedPayment
        }
        const outcome = applied.length > 0 ? ("applied" as const) : ("buffered" as const)
        return { outcome, paymentStatus: current.status, appliedEventIds: applied }
      })
    )
  })

  const confirmMockPayment: PaymentService["Service"]["confirmMockPayment"] = Effect.fn("Payment.confirmMock")(
    function*(ctx, paymentId) {
      yield* authorize(audit, ctx, "payment.initiate", {
        action: "payment.confirm_mock",
        objectType: "payment",
        objectId: paymentId
      })
      const tenantId = ctx.tenant.id
      const prep = yield* tenantTx.run(
        tenantId,
        Effect.gen(function*() {
          const payment = yield* paymentsRepo.findPayment(tenantId, paymentId)
          if (payment === undefined) {
            return yield* new NotFoundError({ resource: "payment", id: paymentId })
          }
          const order = yield* ordersRepo.findOrder(tenantId, payment.orderId)
          if (order === undefined) {
            return yield* new NotFoundError({ resource: "order", id: payment.orderId })
          }
          if (ctx.actor.roles.includes("customer") && order.customerId !== ctx.actor.userId) {
            return yield* new NotFoundError({ resource: "order", id: order.id })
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
        const result = yield* handleCallback({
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
    }
  )

  const paymentService: PaymentService["Service"] = {
    initiatePayment,
    handleCallback,
    confirmMockPayment
  }

  const requestRefund: RefundService["Service"]["requestRefund"] = Effect.fn("Refund.request")(function*(
    ctx,
    orderId,
    input
  ) {
    yield* authorize(audit, ctx, "refund.request", {
      action: "refund.request",
      objectType: "order",
      objectId: orderId
    })
    if (input.idempotencyKey.length === 0) {
      return yield* new ValidationError({ message: "idempotencyKey is required" })
    }
    const tenantId = ctx.tenant.id
    const result: RefundResult = yield* tenantTx.run(
      tenantId,
      Effect.gen(function*() {
        const nowMs = yield* Clock.currentTimeMillis
        const existing = yield* refundsRepo.findRefundByIdempotency(tenantId, input.idempotencyKey)
        if (existing !== undefined) {
          const existingOrder = yield* ordersRepo.findOrder(tenantId, existing.orderId)
          if (existingOrder === undefined) {
            return yield* new NotFoundError({ resource: "order", id: existing.orderId })
          }
          const sameReason = existing.reason === input.reason
          const sameAmount = input.amountCents === null || existing.amountCents === input.amountCents
          if (existing.orderId === orderId && sameReason && sameAmount) {
            return { refund: existing, order: existingOrder }
          }
          return yield* new IdempotencyConflictError({ key: input.idempotencyKey })
        }
        const order = yield* ordersRepo.findOrderForUpdate(tenantId, orderId)
        if (order === undefined) {
          return yield* new NotFoundError({ resource: "order", id: orderId })
        }
        const payment = yield* paymentsRepo.findPaymentByOrder(tenantId, orderId)
        if (payment === undefined) {
          return yield* new PolicyRejectedError({ code: "no_payment", message: "order has no payment" })
        }
        if (payment.status !== "captured") {
          return yield* new PolicyRejectedError({
            code: "nothing_to_refund",
            message: `payment status is ${payment.status}`
          })
        }
        const effective = yield* configService.getEffective(tenantId)
        const policy = effective.refundPolicy
        const remaining = order.paidCents - order.refundedCents
        let amount: number
        if (input.reason === "full") {
          if (!isRefundableStatus(order.status)) {
            return yield* new PolicyRejectedError({
              code: "order_not_refundable",
              message: `order status is ${order.status}`
            })
          }
          if (remaining <= 0) {
            return yield* new PolicyRejectedError({ code: "nothing_to_refund", message: "nothing left to refund" })
          }
          amount = remaining
        } else if (input.reason === "partial") {
          if (!isRefundableStatus(order.status)) {
            return yield* new PolicyRejectedError({
              code: "order_not_refundable",
              message: `order status is ${order.status}`
            })
          }
          if (!policy.allowPartialRefund) {
            return yield* new PolicyRejectedError({
              code: "partial_refund_disabled",
              message: "partial refunds are disabled"
            })
          }
          const requested = input.amountCents
          if (requested === null) {
            return yield* new ValidationError({ message: "amountCents required for partial refund" })
          }
          if (!Number.isSafeInteger(requested) || requested <= 0) {
            return yield* new ValidationError({ message: "partial refund amount must be positive" })
          }
          if (requested > remaining) {
            return yield* new ValidationError({
              message: "partial refund must not exceed remaining refundable amount"
            })
          }
          amount = requested
        } else {
          if (order.status !== "paid" && order.status !== "fulfilling") {
            return yield* new PolicyRejectedError({
              code: "timeout_not_applicable",
              message: `order status is ${order.status}`
            })
          }
          if (order.paidAtMs === null) {
            return yield* new PolicyRejectedError({
              code: "timeout_not_applicable",
              message: "order has no paid timestamp"
            })
          }
          if (nowMs < order.paidAtMs + policy.fulfillmentTimeoutSeconds * 1000) {
            return yield* new PolicyRejectedError({
              code: "timeout_not_reached",
              message: "fulfillment timeout has not been reached"
            })
          }
          if (remaining <= 0) {
            return yield* new PolicyRejectedError({ code: "nothing_to_refund", message: "nothing left to refund" })
          }
          amount = remaining
        }
        const reversal = refundReversal({
          paidCents: order.paidCents,
          commissionCents: order.commissionCents,
          refundedCents: order.refundedCents,
          refundedCommissionCents: order.refundedCommissionCents,
          refundedReceivableCents: order.refundedReceivableCents,
          refundAmountCents: amount
        })
        if (reversal === undefined) {
          return yield* new PolicyRejectedError({
            code: "refund_reversal_invalid",
            message: "unable to compute refund reversal"
          })
        }
        const refundId = randomUUID()
        const providerResult = yield* gateway.refund({
          tenantId,
          paymentId: payment.id,
          providerPaymentId: payment.providerPaymentId,
          refundId,
          amountCents: amount,
          idempotencyKey: input.idempotencyKey
        })
        const t1 = yield* applyOrderEvent(order, { type: "refund.requested" }, nowMs)
        const refundRow: Refund = {
          id: refundId,
          tenantId,
          orderId,
          paymentId: payment.id,
          amountCents: amount,
          reason: input.reason,
          status: "requested",
          providerRefundId: providerResult.providerRefundId,
          commissionReversalCents: reversal.commissionReversalCents,
          receivableReversalCents: reversal.receivableReversalCents,
          idempotencyKey: input.idempotencyKey,
          createdAtMs: nowMs,
          updatedAtMs: nowMs
        }
        yield* refundsRepo.insertRefund(refundRow)
        yield* ordersRepo.insertOrderEvent({
          id: randomUUID(),
          tenantId,
          orderId,
          eventType: "refund.requested",
          fromStatus: t1.from,
          toStatus: t1.to,
          createdAtMs: nowMs
        })
        yield* ledger.post({
          tenantId,
          kind: "refund",
          orderId,
          paymentId: payment.id,
          refundId,
          amountCents: amount,
          idempotencyKey: `refund:${refundId}`,
          entries: reversal.entries
        })
        const shouldRestock =
          input.reason === "full" || input.reason === "timeout"
            ? policy.restockOnFullRefund
            : policy.restockOnPartialRefund
        if (shouldRestock) {
          const orderItems = yield* ordersRepo.listOrderItems(tenantId, orderId)
          const pending = orderItems.filter((item) => !item.restocked)
          if (pending.length > 0) {
            yield* inventory.restock(
              scopeOf(ctx),
              orderId,
              pending.map((item) => ({
                skuId: item.skuId,
                warehouseId: item.warehouseId,
                qty: item.qty
              }))
            )
            yield* ordersRepo.markOrderItemsRestocked(
              tenantId,
              pending.map((item) => item.id)
            )
          }
        }
        const newRefundedCents = order.refundedCents + amount
        const newRefundedCommission = order.refundedCommissionCents + reversal.commissionReversalCents
        const newRefundedReceivable = order.refundedReceivableCents + reversal.receivableReversalCents
        const isFull = newRefundedCents === order.paidCents
        const t2 = yield* applyOrderEvent(
          {
            ...t1.order,
            refundedCents: newRefundedCents,
            refundedCommissionCents: newRefundedCommission,
            refundedReceivableCents: newRefundedReceivable
          },
          { type: "refund.settled", fullRefund: isFull },
          nowMs
        )
        yield* ordersRepo.saveOrder(t2.order)
        yield* ordersRepo.insertOrderEvent({
          id: randomUUID(),
          tenantId,
          orderId,
          eventType: "refund.settled",
          fromStatus: t2.from,
          toStatus: t2.to,
          createdAtMs: nowMs
        })
        const succeededRefund: Refund = { ...refundRow, status: "succeeded", updatedAtMs: nowMs }
        yield* refundsRepo.updateRefund(succeededRefund)
        yield* outboxRepo.append({
          id: randomUUID(),
          tenantId,
          eventId: `refund.settled:${refundId}`,
          eventType: "refund.settled",
          aggregateType: "refund",
          aggregateId: refundId,
          payload: { orderId, refundId, amountCents: amount, full: isFull },
          status: "pending",
          attempts: 0,
          maxAttempts: OUTBOX_MAX_ATTEMPTS,
          nextAttemptAtMs: nowMs,
          lockedAtMs: null,
          lastError: null,
          createdAtMs: nowMs,
          deliveredAtMs: null
        })
        yield* channelRepo.insertIfAbsent({
          id: randomUUID(),
          tenantId,
          provider: payment.provider,
          providerTxnId: `mock-refund:${refundId}`,
          kind: "refund",
          orderId,
          paymentId: payment.id,
          refundId,
          amountCents: -amount,
          createdAtMs: nowMs
        })
        if (isFull) {
          yield* paymentsRepo.insertPaymentTransition({
            id: randomUUID(),
            tenantId,
            paymentId: payment.id,
            eventId: `refund:${refundId}`,
            fromStatus: payment.status,
            toStatus: "refunded",
            createdAtMs: nowMs
          })
          yield* paymentsRepo.updatePaymentStatus(
            tenantId,
            payment.id,
            "refunded",
            nowMs,
            payment.capturedAtMs
          )
        }
        yield* audit.recordFor(ctx, {
          tenantId,
          action: "refund.request",
          objectType: "refund",
          objectId: refundId,
          result: "success",
          details: { orderId, amountCents: amount, reason: input.reason, full: isFull }
        })
        return { refund: succeededRefund, order: t2.order }
      })
    )
    return result
  })

  const refundService: RefundService["Service"] = { requestRefund }

  const handleOutboxEvent: OutboxConsumer["Service"]["handle"] = Effect.fn("OutboxConsumer.handle")(function*(
    scope,
    event
  ) {
    const nowMs = yield* Clock.currentTimeMillis
    if (event.eventType !== ORDER_PAID_EVENT) {
      yield* outboxRepo.markProcessed(scope.tenantId, `notify:${event.eventType}`, event.eventId, nowMs)
      return
    }
    const first = yield* outboxRepo.markProcessed(scope.tenantId, "shipment", event.eventId, nowMs)
    if (!first) return
    const payload = yield* Schema.decodeUnknownEffect(OrderPaidPayload)(event.payload).pipe(
      Effect.mapError(() => new PaymentError({ message: "invalid order.paid payload" }))
    )
    const order = yield* ordersRepo.findOrder(scope.tenantId, payload.orderId)
    if (order === undefined) {
      return yield* new NotFoundError({ resource: "order", id: payload.orderId })
    }
    const transition = yield* applyOrderEvent(order, { type: "shipment.created" }, nowMs)
    yield* ordersRepo.saveOrder(transition.order)
    yield* ordersRepo.insertOrderEvent({
      id: randomUUID(),
      tenantId: scope.tenantId,
      orderId: order.id,
      eventType: "shipment.created",
      fromStatus: transition.from,
      toStatus: transition.to,
      createdAtMs: nowMs
    })
    yield* shipmentsRepo.insertShipmentIfAbsent({
      id: randomUUID(),
      tenantId: scope.tenantId,
      orderId: order.id,
      paymentId: payload.paymentId,
      status: "pending",
      carrier: null,
      trackingNo: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs
    })
  })

  const outboxConsumer: OutboxConsumer["Service"] = { handle: handleOutboxEvent }

  return {
    cartService,
    orderService,
    paymentService,
    refundService,
    outboxConsumer
  }
})

export const OrdersLive = Layer.unwrap(
  Effect.map(makeServices, (services) =>
    Layer.mergeAll(
      Layer.succeed(CartService, CartService.of(services.cartService)),
      Layer.succeed(OrderService, OrderService.of(services.orderService)),
      Layer.succeed(PaymentService, PaymentService.of(services.paymentService)),
      Layer.succeed(RefundService, RefundService.of(services.refundService)),
      Layer.succeed(OutboxConsumer, OutboxConsumer.of(services.outboxConsumer))
    )
  )
).pipe(Layer.provideMerge(OrdersReposLive))
