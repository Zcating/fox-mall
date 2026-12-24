import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { OrderService, PaymentService, RefundService } from "../../../application/orders.ts"
import type { OrderStatus } from "../../../domain/orders.ts"
import { Api } from "../Api.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"
import { parseEnumFilter, parseLimit } from "../query.ts"

const orderStatuses: ReadonlyArray<OrderStatus> = [
  "created",
  "pending_payment",
  "paid",
  "fulfilling",
  "shipped",
  "completed",
  "cancelled",
  "refunding",
  "refunded"
]

export const OrdersHandlers = HttpApiBuilder.group(
  Api,
  "orders",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const orders = yield* OrderService
    const payments = yield* PaymentService
    const refunds = yield* RefundService

    const getMyOrder = handlers.handle("getMyOrder", ({ request, params }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        params.id,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            return yield* orders.getOrder(ctx, params.id)
          })
        )
      )
    })

    const listMyOrders = getMyOrder.handle("listMyOrders", ({ request, query }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        undefined,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            const status = yield* parseEnumFilter(query.status, orderStatuses, "status")
            const limit = parseLimit(query.limit, 50, 100)
            const result = yield* orders.listMyOrders(ctx, { status, limit })
            return { orders: [...result] }
          })
        )
      )
    })

    const payOrder = listMyOrders.handle("payOrder", ({ request, params, payload }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        params.id,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            return yield* payments.initiatePayment(ctx, params.id, payload)
          })
        )
      )
    })

    const getMerchantOrder = payOrder.handle("getMerchantOrder", ({ request, params }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        params.id,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            return yield* orders.getOrder(ctx, params.id)
          })
        )
      )
    })

    const listMerchantOrders = getMerchantOrder.handle("listMerchantOrders", ({ request, query }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        undefined,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            const status = yield* parseEnumFilter(query.status, orderStatuses, "status")
            const limit = parseLimit(query.limit, 50, 100)
            const result = yield* orders.listTenantOrders(ctx, { status, limit })
            return { orders: [...result] }
          })
        )
      )
    })

    const deliverOrder = listMerchantOrders.handle("deliverOrder", ({ request, params, payload }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        params.id,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            return yield* orders.deliverOrder(ctx, params.id, payload)
          })
        )
      )
    })

    const cancelOrder = deliverOrder.handle("cancelOrder", ({ request, params }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        params.id,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            return yield* orders.cancelOrder(ctx, params.id)
          })
        )
      )
    })

    return cancelOrder.handle("refundOrder", ({ request, params, payload }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        params.id,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            return yield* refunds.requestRefund(ctx, params.id, payload)
          })
        )
      )
    })
  })
)
