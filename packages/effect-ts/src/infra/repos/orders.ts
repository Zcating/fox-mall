import { Effect, Layer, Schema } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import { CurrentSql } from "../db/Database.ts"
import { ConflictError, PersistenceError, type AppError } from "../../domain/errors.ts"
import type { Cart, CartItem, Order, OrderEventRecord, OrderItem, Refund, Shipment } from "../../domain/orders.ts"
import { CallbackPayload } from "../../domain/payments.ts"
import type { Payment, PaymentCallbackRecord, PaymentTransition } from "../../domain/payments.ts"
import { CartRepo, OrdersRepo, PaymentsRepo, RefundsRepo, ShipmentsRepo } from "../../application/ports.ts"
import { isUniqueViolation, parseJson, toJsonText } from "./util.ts"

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

const cartRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  customer_id: Schema.String,
  status: Schema.Literals(["open", "checked_out"]),
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

type CartRow = {
  readonly id: string
  readonly tenant_id: string
  readonly customer_id: string
  readonly status: "open" | "checked_out"
  readonly created_at_ms: number
  readonly updated_at_ms: number
}

const decodeCartRow = (row: unknown): Cart => {
  const decoded = Schema.decodeUnknownSync(cartRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    customerId: decoded.customer_id,
    status: decoded.status,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const cartColumns = `
  id, tenant_id, customer_id, status,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

const cartItemRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  cart_id: Schema.String,
  sku_id: Schema.String,
  qty: Schema.Number,
  unit_price_cents: Schema.Number,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

type CartItemRow = {
  readonly id: string
  readonly tenant_id: string
  readonly cart_id: string
  readonly sku_id: string
  readonly qty: number
  readonly unit_price_cents: number
  readonly created_at_ms: number
  readonly updated_at_ms: number
}

const decodeCartItemRow = (row: unknown): CartItem => {
  const decoded = Schema.decodeUnknownSync(cartItemRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    cartId: decoded.cart_id,
    skuId: decoded.sku_id,
    qty: decoded.qty,
    unitPriceCents: decoded.unit_price_cents,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const cartItemColumns = `
  id, tenant_id, cart_id, sku_id, qty, unit_price_cents,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

export const CartRepoLive = Layer.effect(
  CartRepo,
  Effect.gen(function*() {
    const findOpenCart: CartRepo["Service"]["findOpenCart"] = (tenantId, customerId) =>
      withSql((sql) =>
        sql.unsafe<CartRow>(
          `SELECT ${cartColumns} FROM carts WHERE tenant_id = $1 AND customer_id = $2 AND status = 'open' LIMIT 1`,
          [tenantId, customerId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeCartRow(rows[0]))))
      )

    const findCart: CartRepo["Service"]["findCart"] = (tenantId, cartId) =>
      withSql((sql) =>
        sql.unsafe<CartRow>(
          `SELECT ${cartColumns} FROM carts WHERE tenant_id = $1 AND id = $2`,
          [tenantId, cartId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeCartRow(rows[0]))))
      )

    const findCartForUpdate: CartRepo["Service"]["findCartForUpdate"] = (tenantId, cartId) =>
      withSql((sql) =>
        sql.unsafe<CartRow>(
          `SELECT ${cartColumns} FROM carts WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
          [tenantId, cartId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeCartRow(rows[0]))))
      )

    const insertCart: CartRepo["Service"]["insertCart"] = (cart) =>
      withSql((sql) =>
        sql`
          INSERT INTO carts (id, tenant_id, customer_id, status, created_at_ms, updated_at_ms)
          VALUES (${cart.id}, ${cart.tenantId}, ${cart.customerId}, ${cart.status}, ${cart.createdAtMs}, ${cart.updatedAtMs})
        `.pipe(
          Effect.asVoid,
          Effect.mapError((error) =>
            isUniqueViolation(error)
              ? new ConflictError({ message: "an open cart already exists for this customer" })
              : error
          )
        )
      )

    const updateCartStatus: CartRepo["Service"]["updateCartStatus"] = (tenantId, cartId, status, updatedAtMs) =>
      withSql((sql) =>
        sql`
          UPDATE carts SET status = ${status}, updated_at_ms = ${updatedAtMs}
          WHERE tenant_id = ${tenantId} AND id = ${cartId}
        `.pipe(Effect.asVoid)
      )

    const listCartItems: CartRepo["Service"]["listCartItems"] = (tenantId, cartId) =>
      withSql((sql) =>
        sql.unsafe<CartItemRow>(
          `SELECT ${cartItemColumns} FROM cart_items
           WHERE tenant_id = $1 AND cart_id = $2
           ORDER BY created_at_ms ASC, id ASC`,
          [tenantId, cartId]
        ).pipe(Effect.map((rows) => rows.map(decodeCartItemRow)))
      )

    const upsertCartItem: CartRepo["Service"]["upsertCartItem"] = (item) =>
      withSql((sql) =>
        sql`
          INSERT INTO cart_items (
            id, tenant_id, cart_id, sku_id, qty, unit_price_cents, created_at_ms, updated_at_ms
          ) VALUES (
            ${item.id}, ${item.tenantId}, ${item.cartId}, ${item.skuId}, ${item.qty},
            ${item.unitPriceCents}, ${item.createdAtMs}, ${item.updatedAtMs}
          )
          ON CONFLICT (tenant_id, cart_id, sku_id) DO UPDATE SET
            qty = EXCLUDED.qty,
            unit_price_cents = EXCLUDED.unit_price_cents,
            updated_at_ms = EXCLUDED.updated_at_ms
        `.pipe(Effect.asVoid)
      )

    return CartRepo.of({
      findOpenCart,
      findCart,
      findCartForUpdate,
      insertCart,
      updateCartStatus,
      listCartItems,
      upsertCartItem
    })
  })
)

const orderRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_no: Schema.String,
  customer_id: Schema.String,
  cart_id: Schema.NullOr(Schema.String),
  status: Schema.Literals([
    "created",
    "pending_payment",
    "paid",
    "fulfilling",
    "shipped",
    "completed",
    "cancelled",
    "refunding",
    "refunded"
  ]),
  currency: Schema.String,
  subtotal_cents: Schema.Number,
  discount_cents: Schema.Number,
  payable_cents: Schema.Number,
  paid_cents: Schema.Number,
  commission_cents: Schema.Number,
  refunded_cents: Schema.Number,
  refunded_commission_cents: Schema.Number,
  refunded_receivable_cents: Schema.Number,
  coupon_code: Schema.NullOr(Schema.String),
  pre_refund_status: Schema.NullOr(Schema.String),
  cancel_reason: Schema.NullOr(Schema.String),
  idempotency_key: Schema.String,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number,
  paid_at_ms: Schema.NullOr(Schema.Number),
  address_recipient: Schema.NullOr(Schema.String),
  address_phone: Schema.NullOr(Schema.String),
  address_province: Schema.NullOr(Schema.String),
  address_city: Schema.NullOr(Schema.String),
  address_district: Schema.NullOr(Schema.String),
  address_detail: Schema.NullOr(Schema.String)
})

type OrderRow = {
  readonly id: string
  readonly tenant_id: string
  readonly order_no: string
  readonly customer_id: string
  readonly cart_id: string | null
  readonly status: string
  readonly currency: string
  readonly subtotal_cents: number
  readonly discount_cents: number
  readonly payable_cents: number
  readonly paid_cents: number
  readonly commission_cents: number
  readonly refunded_cents: number
  readonly refunded_commission_cents: number
  readonly refunded_receivable_cents: number
  readonly coupon_code: string | null
  readonly pre_refund_status: string | null
  readonly cancel_reason: string | null
  readonly idempotency_key: string
  readonly created_at_ms: number
  readonly updated_at_ms: number
  readonly paid_at_ms: number | null
  readonly address_recipient: string | null
  readonly address_phone: string | null
  readonly address_province: string | null
  readonly address_city: string | null
  readonly address_district: string | null
  readonly address_detail: string | null
}

const preRefundStatusSchema = Schema.NullOr(
  Schema.Literals(["paid", "fulfilling", "shipped", "completed"])
)

const decodeOrderRow = (row: unknown): Order => {
  const decoded = Schema.decodeUnknownSync(orderRowSchema)(row)
  const preRefundStatus = Schema.decodeUnknownSync(preRefundStatusSchema)(decoded.pre_refund_status)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderNo: decoded.order_no,
    customerId: decoded.customer_id,
    cartId: decoded.cart_id,
    status: decoded.status,
    currency: decoded.currency,
    subtotalCents: decoded.subtotal_cents,
    discountCents: decoded.discount_cents,
    payableCents: decoded.payable_cents,
    paidCents: decoded.paid_cents,
    commissionCents: decoded.commission_cents,
    refundedCents: decoded.refunded_cents,
    refundedCommissionCents: decoded.refunded_commission_cents,
    refundedReceivableCents: decoded.refunded_receivable_cents,
    couponCode: decoded.coupon_code,
    preRefundStatus,
    cancelReason: decoded.cancel_reason,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms,
    paidAtMs: decoded.paid_at_ms,
    shippingAddress:
      decoded.address_recipient === null ||
      decoded.address_phone === null ||
      decoded.address_province === null ||
      decoded.address_city === null ||
      decoded.address_district === null ||
      decoded.address_detail === null
        ? null
        : {
            recipientName: decoded.address_recipient,
            phone: decoded.address_phone,
            province: decoded.address_province,
            city: decoded.address_city,
            district: decoded.address_district,
            detail: decoded.address_detail
          }
  }
}

const orderColumns = `
  id, tenant_id, order_no, customer_id, cart_id, status, currency,
  subtotal_cents, discount_cents, payable_cents, paid_cents, commission_cents,
  refunded_cents, refunded_commission_cents, refunded_receivable_cents,
  coupon_code, pre_refund_status, cancel_reason, idempotency_key,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms,
  paid_at_ms::double precision AS paid_at_ms,
  address_recipient, address_phone, address_province, address_city, address_district, address_detail
`

const orderEventRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  event_type: Schema.String,
  from_status: Schema.String,
  to_status: Schema.String,
  created_at_ms: Schema.Number
})

type OrderEventRow = {
  readonly id: string
  readonly tenant_id: string
  readonly order_id: string
  readonly event_type: string
  readonly from_status: string
  readonly to_status: string
  readonly created_at_ms: number
}

const decodeOrderEventRow = (row: unknown): OrderEventRecord => {
  const decoded = Schema.decodeUnknownSync(orderEventRowSchema)(row)
  const fromStatus = Schema.decodeUnknownSync(Schema.Literals([
    "created",
    "pending_payment",
    "paid",
    "fulfilling",
    "shipped",
    "completed",
    "cancelled",
    "refunding",
    "refunded"
  ]))(decoded.from_status)
  const toStatus = Schema.decodeUnknownSync(Schema.Literals([
    "created",
    "pending_payment",
    "paid",
    "fulfilling",
    "shipped",
    "completed",
    "cancelled",
    "refunding",
    "refunded"
  ]))(decoded.to_status)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    eventType: decoded.event_type,
    fromStatus,
    toStatus,
    createdAtMs: decoded.created_at_ms
  }
}

const orderEventColumns = `
  id, tenant_id, order_id, event_type, from_status, to_status,
  created_at_ms::double precision AS created_at_ms
`

const orderItemRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  sku_id: Schema.String,
  warehouse_id: Schema.String,
  qty: Schema.Number,
  unit_price_cents: Schema.Number,
  product_title: Schema.String,
  sku_name: Schema.String,
  restocked: Schema.Boolean,
  created_at_ms: Schema.Number
})

type OrderItemRow = {
  readonly id: string
  readonly tenant_id: string
  readonly order_id: string
  readonly sku_id: string
  readonly warehouse_id: string
  readonly qty: number
  readonly unit_price_cents: number
  readonly product_title: string
  readonly sku_name: string
  readonly restocked: boolean
  readonly created_at_ms: number
}

const decodeOrderItemRow = (row: unknown): OrderItem => {
  const decoded = Schema.decodeUnknownSync(orderItemRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    skuId: decoded.sku_id,
    warehouseId: decoded.warehouse_id,
    qty: decoded.qty,
    unitPriceCents: decoded.unit_price_cents,
    productTitle: decoded.product_title,
    skuName: decoded.sku_name,
    restocked: decoded.restocked,
    createdAtMs: decoded.created_at_ms
  }
}

const orderItemColumns = `
  id, tenant_id, order_id, sku_id, warehouse_id, qty, unit_price_cents,
  product_title, sku_name, restocked,
  created_at_ms::double precision AS created_at_ms
`

export const OrdersRepoLive = Layer.effect(
  OrdersRepo,
  Effect.gen(function*() {
    const insertOrder: OrdersRepo["Service"]["insertOrder"] = (order) =>
      withSql((sql) =>
        sql`
          INSERT INTO orders (
            id, tenant_id, order_no, customer_id, cart_id, status, currency,
            subtotal_cents, discount_cents, payable_cents, paid_cents, commission_cents,
            refunded_cents, refunded_commission_cents, refunded_receivable_cents,
            coupon_code, pre_refund_status, cancel_reason, idempotency_key,
            created_at_ms, updated_at_ms, paid_at_ms,
            address_recipient, address_phone, address_province, address_city, address_district, address_detail
          ) VALUES (
            ${order.id}, ${order.tenantId}, ${order.orderNo}, ${order.customerId}, ${order.cartId},
            ${order.status}, ${order.currency}, ${order.subtotalCents}, ${order.discountCents},
            ${order.payableCents}, ${order.paidCents}, ${order.commissionCents},
            ${order.refundedCents}, ${order.refundedCommissionCents}, ${order.refundedReceivableCents},
            ${order.couponCode}, ${order.preRefundStatus}, ${order.cancelReason},
            ${order.idempotencyKey}, ${order.createdAtMs}, ${order.updatedAtMs}, ${order.paidAtMs},
            ${order.shippingAddress?.recipientName ?? null},
            ${order.shippingAddress?.phone ?? null},
            ${order.shippingAddress?.province ?? null},
            ${order.shippingAddress?.city ?? null},
            ${order.shippingAddress?.district ?? null},
            ${order.shippingAddress?.detail ?? null}
          )
        `.pipe(Effect.asVoid)
      )

    const findOrder: OrdersRepo["Service"]["findOrder"] = (tenantId, id) =>
      withSql((sql) =>
        sql.unsafe<OrderRow>(
          `SELECT ${orderColumns} FROM orders WHERE tenant_id = $1 AND id = $2`,
          [tenantId, id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeOrderRow(rows[0]))))
      )

    const findOrderForUpdate: OrdersRepo["Service"]["findOrderForUpdate"] = (tenantId, id) =>
      withSql((sql) =>
        sql.unsafe<OrderRow>(
          `SELECT ${orderColumns} FROM orders WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
          [tenantId, id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeOrderRow(rows[0]))))
      )

    const findOrderByIdempotency: OrdersRepo["Service"]["findOrderByIdempotency"] = (tenantId, key) =>
      withSql((sql) =>
        sql.unsafe<OrderRow>(
          `SELECT ${orderColumns} FROM orders WHERE tenant_id = $1 AND idempotency_key = $2`,
          [tenantId, key]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeOrderRow(rows[0]))))
      )

    const listOrders: OrdersRepo["Service"]["listOrders"] = (tenantId, filter) =>
      withSql((sql) =>
        Effect.gen(function*() {
          const limit = Math.min(Math.max(filter.limit, 1), 100)
          const rows = yield* sql.unsafe<OrderRow>(
            `SELECT ${orderColumns} FROM orders
             WHERE tenant_id = $1
               AND ($2::text IS NULL OR customer_id = $2)
               AND ($3::text IS NULL OR status = $3)
             ORDER BY created_at_ms DESC, id DESC
             LIMIT $4`,
            [tenantId, filter.customerId ?? null, filter.status ?? null, limit]
          )
          return rows.map(decodeOrderRow)
        })
      )

    const saveOrder: OrdersRepo["Service"]["saveOrder"] = (order) =>
      withSql((sql) =>
        sql`
          UPDATE orders SET
            status = ${order.status},
            paid_cents = ${order.paidCents},
            commission_cents = ${order.commissionCents},
            refunded_cents = ${order.refundedCents},
            refunded_commission_cents = ${order.refundedCommissionCents},
            refunded_receivable_cents = ${order.refundedReceivableCents},
            pre_refund_status = ${order.preRefundStatus},
            cancel_reason = ${order.cancelReason},
            updated_at_ms = ${order.updatedAtMs},
            paid_at_ms = ${order.paidAtMs}
          WHERE tenant_id = ${order.tenantId} AND id = ${order.id}
        `.pipe(Effect.asVoid)
      )

    const insertOrderEvent: OrdersRepo["Service"]["insertOrderEvent"] = (event) =>
      withSql((sql) =>
        sql`
          INSERT INTO order_events (id, tenant_id, order_id, event_type, from_status, to_status, created_at_ms)
          VALUES (
            ${event.id}, ${event.tenantId}, ${event.orderId}, ${event.eventType},
            ${event.fromStatus}, ${event.toStatus}, ${event.createdAtMs}
          )
        `.pipe(Effect.asVoid)
      )

    const listOrderEvents: OrdersRepo["Service"]["listOrderEvents"] = (tenantId, orderId) =>
      withSql((sql) =>
        sql.unsafe<OrderEventRow>(
          `SELECT ${orderEventColumns} FROM order_events
           WHERE tenant_id = $1 AND order_id = $2
           ORDER BY created_at_ms ASC, id ASC`,
          [tenantId, orderId]
        ).pipe(Effect.map((rows) => rows.map(decodeOrderEventRow)))
      )

    const insertOrderItem: OrdersRepo["Service"]["insertOrderItem"] = (item) =>
      withSql((sql) =>
        sql`
          INSERT INTO order_items (
            id, tenant_id, order_id, sku_id, warehouse_id, qty, unit_price_cents,
            product_title, sku_name, restocked, created_at_ms
          ) VALUES (
            ${item.id}, ${item.tenantId}, ${item.orderId}, ${item.skuId}, ${item.warehouseId},
            ${item.qty}, ${item.unitPriceCents}, ${item.productTitle}, ${item.skuName},
            ${item.restocked}, ${item.createdAtMs}
          )
        `.pipe(Effect.asVoid)
      )

    const listOrderItems: OrdersRepo["Service"]["listOrderItems"] = (tenantId, orderId) =>
      withSql((sql) =>
        sql.unsafe<OrderItemRow>(
          `SELECT ${orderItemColumns} FROM order_items
           WHERE tenant_id = $1 AND order_id = $2
           ORDER BY created_at_ms ASC, id ASC`,
          [tenantId, orderId]
        ).pipe(Effect.map((rows) => rows.map(decodeOrderItemRow)))
      )

    const markOrderItemsRestocked: OrdersRepo["Service"]["markOrderItemsRestocked"] = (tenantId, itemIds) =>
      withSql((sql) =>
        Effect.forEach(itemIds, (id) =>
          sql`
            UPDATE order_items SET restocked = true
            WHERE tenant_id = ${tenantId} AND id = ${id}
          `
        ).pipe(Effect.asVoid)
      )

    return OrdersRepo.of({
      insertOrder,
      findOrder,
      findOrderForUpdate,
      findOrderByIdempotency,
      listOrders,
      saveOrder,
      insertOrderEvent,
      listOrderEvents,
      insertOrderItem,
      listOrderItems,
      markOrderItemsRestocked
    })
  })
)

const paymentRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  provider: Schema.String,
  provider_payment_id: Schema.String,
  amount_cents: Schema.Number,
  currency: Schema.String,
  status: Schema.Literals(["initiated", "created", "paid", "captured", "refunded"]),
  idempotency_key: Schema.String,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number,
  captured_at_ms: Schema.NullOr(Schema.Number)
})

type PaymentRow = {
  readonly id: string
  readonly tenant_id: string
  readonly order_id: string
  readonly provider: string
  readonly provider_payment_id: string
  readonly amount_cents: number
  readonly currency: string
  readonly status: string
  readonly idempotency_key: string
  readonly created_at_ms: number
  readonly updated_at_ms: number
  readonly captured_at_ms: number | null
}

const decodePaymentRow = (row: unknown): Payment => {
  const decoded = Schema.decodeUnknownSync(paymentRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    provider: decoded.provider,
    providerPaymentId: decoded.provider_payment_id,
    amountCents: decoded.amount_cents,
    currency: decoded.currency,
    status: decoded.status,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms,
    capturedAtMs: decoded.captured_at_ms
  }
}

const paymentColumns = `
  id, tenant_id, order_id, provider, provider_payment_id, amount_cents, currency, status,
  idempotency_key,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms,
  captured_at_ms::double precision AS captured_at_ms
`

const paymentTransitionRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  payment_id: Schema.String,
  event_id: Schema.String,
  from_status: Schema.String,
  to_status: Schema.String,
  created_at_ms: Schema.Number
})

type PaymentTransitionRow = {
  readonly id: string
  readonly tenant_id: string
  readonly payment_id: string
  readonly event_id: string
  readonly from_status: string
  readonly to_status: string
  readonly created_at_ms: number
}

const paymentStatusSchema = Schema.Literals(["initiated", "created", "paid", "captured", "refunded"])

const decodePaymentTransitionRow = (row: unknown): PaymentTransition => {
  const decoded = Schema.decodeUnknownSync(paymentTransitionRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    paymentId: decoded.payment_id,
    eventId: decoded.event_id,
    fromStatus: Schema.decodeUnknownSync(paymentStatusSchema)(decoded.from_status),
    toStatus: Schema.decodeUnknownSync(paymentStatusSchema)(decoded.to_status),
    createdAtMs: decoded.created_at_ms
  }
}

const paymentTransitionColumns = `
  id, tenant_id, payment_id, event_id, from_status, to_status,
  created_at_ms::double precision AS created_at_ms
`

const callbackRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  provider: Schema.String,
  event_id: Schema.String,
  idempotency_key: Schema.String,
  payment_id: Schema.String,
  event_type: Schema.Literals(["payment.created", "payment.paid", "payment.captured"]),
  payload: Schema.String,
  status: Schema.Literals(["buffered", "applied", "stale_ignored"]),
  received_at_ms: Schema.Number,
  applied_at_ms: Schema.NullOr(Schema.Number)
})

type CallbackRow = {
  readonly id: string
  readonly tenant_id: string
  readonly provider: string
  readonly event_id: string
  readonly idempotency_key: string
  readonly payment_id: string
  readonly event_type: string
  readonly payload: string
  readonly status: string
  readonly received_at_ms: number
  readonly applied_at_ms: number | null
}

const decodeCallbackRow = (row: unknown): PaymentCallbackRecord => {
  const decoded = Schema.decodeUnknownSync(callbackRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    provider: decoded.provider,
    eventId: decoded.event_id,
    idempotencyKey: decoded.idempotency_key,
    paymentId: decoded.payment_id,
    eventType: decoded.event_type,
    payload: Schema.decodeUnknownSync(CallbackPayload)(parseJson(decoded.payload)),
    status: decoded.status,
    receivedAtMs: decoded.received_at_ms,
    appliedAtMs: decoded.applied_at_ms
  }
}

const callbackColumns = `
  id, tenant_id, provider, event_id, idempotency_key, payment_id, event_type,
  payload::text AS payload, status,
  received_at_ms::double precision AS received_at_ms,
  applied_at_ms::double precision AS applied_at_ms
`

export const PaymentsRepoLive = Layer.effect(
  PaymentsRepo,
  Effect.gen(function*() {
    const insertPayment: PaymentsRepo["Service"]["insertPayment"] = (payment) =>
      withSql((sql) =>
        sql`
          INSERT INTO payments (
            id, tenant_id, order_id, provider, provider_payment_id, amount_cents, currency,
            status, idempotency_key, created_at_ms, updated_at_ms, captured_at_ms
          ) VALUES (
            ${payment.id}, ${payment.tenantId}, ${payment.orderId}, ${payment.provider},
            ${payment.providerPaymentId}, ${payment.amountCents}, ${payment.currency}, ${payment.status},
            ${payment.idempotencyKey}, ${payment.createdAtMs}, ${payment.updatedAtMs}, ${payment.capturedAtMs}
          )
        `.pipe(Effect.asVoid)
      )

    const findPayment: PaymentsRepo["Service"]["findPayment"] = (tenantId, id) =>
      withSql((sql) =>
        sql.unsafe<PaymentRow>(
          `SELECT ${paymentColumns} FROM payments WHERE tenant_id = $1 AND id = $2`,
          [tenantId, id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodePaymentRow(rows[0]))))
      )

    const findPaymentByOrder: PaymentsRepo["Service"]["findPaymentByOrder"] = (tenantId, orderId) =>
      withSql((sql) =>
        sql.unsafe<PaymentRow>(
          `SELECT ${paymentColumns} FROM payments WHERE tenant_id = $1 AND order_id = $2`,
          [tenantId, orderId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodePaymentRow(rows[0]))))
      )

    const findPaymentByIdempotency: PaymentsRepo["Service"]["findPaymentByIdempotency"] = (tenantId, key) =>
      withSql((sql) =>
        sql.unsafe<PaymentRow>(
          `SELECT ${paymentColumns} FROM payments WHERE tenant_id = $1 AND idempotency_key = $2`,
          [tenantId, key]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodePaymentRow(rows[0]))))
      )

    const lockPayment: PaymentsRepo["Service"]["lockPayment"] = (tenantId, id) =>
      withSql((sql) =>
        sql.unsafe<PaymentRow>(
          `SELECT ${paymentColumns} FROM payments WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
          [tenantId, id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodePaymentRow(rows[0]))))
      )

    const updatePaymentStatus: PaymentsRepo["Service"]["updatePaymentStatus"] = (
      tenantId,
      id,
      status,
      updatedAtMs,
      capturedAtMs
    ) =>
      withSql((sql) =>
        sql`
          UPDATE payments SET status = ${status}, updated_at_ms = ${updatedAtMs}, captured_at_ms = ${capturedAtMs}
          WHERE tenant_id = ${tenantId} AND id = ${id}
        `.pipe(Effect.asVoid)
      )

    const insertPaymentTransition: PaymentsRepo["Service"]["insertPaymentTransition"] = (transition) =>
      withSql((sql) =>
        sql<{ readonly id: string }>`
          INSERT INTO payment_transitions (
            id, tenant_id, payment_id, event_id, from_status, to_status, created_at_ms
          ) VALUES (
            ${transition.id}, ${transition.tenantId}, ${transition.paymentId}, ${transition.eventId},
            ${transition.fromStatus}, ${transition.toStatus}, ${transition.createdAtMs}
          )
          ON CONFLICT (tenant_id, payment_id, to_status) DO NOTHING
          RETURNING id
        `.pipe(Effect.map((rows) => rows.length > 0))
      )

    const listPaymentTransitions: PaymentsRepo["Service"]["listPaymentTransitions"] = (tenantId, paymentId) =>
      withSql((sql) =>
        sql.unsafe<PaymentTransitionRow>(
          `SELECT ${paymentTransitionColumns} FROM payment_transitions
           WHERE tenant_id = $1 AND payment_id = $2
           ORDER BY created_at_ms ASC, id ASC`,
          [tenantId, paymentId]
        ).pipe(Effect.map((rows) => rows.map(decodePaymentTransitionRow)))
      )

    const insertCallback: PaymentsRepo["Service"]["insertCallback"] = (callback) =>
      withSql((sql) =>
        sql<{ readonly id: string }>`
          INSERT INTO payment_callbacks (
            id, tenant_id, provider, event_id, idempotency_key, payment_id, event_type,
            payload, status, received_at_ms, applied_at_ms
          ) VALUES (
            ${callback.id}, ${callback.tenantId}, ${callback.provider}, ${callback.eventId},
            ${callback.idempotencyKey}, ${callback.paymentId}, ${callback.eventType},
            ${toJsonText(callback.payload)}::jsonb, ${callback.status}, ${callback.receivedAtMs},
            ${callback.appliedAtMs}
          )
          ON CONFLICT DO NOTHING
          RETURNING id
        `.pipe(Effect.map((rows) => rows.length > 0))
      )

    const findCallbackByEventId: PaymentsRepo["Service"]["findCallbackByEventId"] = (tenantId, provider, eventId) =>
      withSql((sql) =>
        sql.unsafe<CallbackRow>(
          `SELECT ${callbackColumns} FROM payment_callbacks
           WHERE tenant_id = $1 AND provider = $2 AND event_id = $3`,
          [tenantId, provider, eventId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeCallbackRow(rows[0]))))
      )

    const findCallbackByIdempotencyKey: PaymentsRepo["Service"]["findCallbackByIdempotencyKey"] = (
      tenantId,
      provider,
      key
    ) =>
      withSql((sql) =>
        sql.unsafe<CallbackRow>(
          `SELECT ${callbackColumns} FROM payment_callbacks
           WHERE tenant_id = $1 AND provider = $2 AND idempotency_key = $3`,
          [tenantId, provider, key]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeCallbackRow(rows[0]))))
      )

    const listCallbacksByPayment: PaymentsRepo["Service"]["listCallbacksByPayment"] = (tenantId, paymentId) =>
      withSql((sql) =>
        sql.unsafe<CallbackRow>(
          `SELECT ${callbackColumns} FROM payment_callbacks
           WHERE tenant_id = $1 AND payment_id = $2
           ORDER BY received_at_ms ASC, id ASC`,
          [tenantId, paymentId]
        ).pipe(Effect.map((rows) => rows.map(decodeCallbackRow)))
      )

    const updateCallback: PaymentsRepo["Service"]["updateCallback"] = (tenantId, id, status, appliedAtMs) =>
      withSql((sql) =>
        sql`
          UPDATE payment_callbacks SET status = ${status}, applied_at_ms = ${appliedAtMs}
          WHERE tenant_id = ${tenantId} AND id = ${id}
        `.pipe(Effect.asVoid)
      )

    return PaymentsRepo.of({
      insertPayment,
      findPayment,
      findPaymentByOrder,
      findPaymentByIdempotency,
      lockPayment,
      updatePaymentStatus,
      insertPaymentTransition,
      listPaymentTransitions,
      insertCallback,
      findCallbackByEventId,
      findCallbackByIdempotencyKey,
      listCallbacksByPayment,
      updateCallback
    })
  })
)

const refundRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  payment_id: Schema.String,
  amount_cents: Schema.Number,
  reason: Schema.Literals(["full", "partial", "timeout"]),
  status: Schema.Literals(["requested", "succeeded", "failed"]),
  provider_refund_id: Schema.NullOr(Schema.String),
  commission_reversal_cents: Schema.Number,
  receivable_reversal_cents: Schema.Number,
  idempotency_key: Schema.String,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

type RefundRow = {
  readonly id: string
  readonly tenant_id: string
  readonly order_id: string
  readonly payment_id: string
  readonly amount_cents: number
  readonly reason: string
  readonly status: string
  readonly provider_refund_id: string | null
  readonly commission_reversal_cents: number
  readonly receivable_reversal_cents: number
  readonly idempotency_key: string
  readonly created_at_ms: number
  readonly updated_at_ms: number
}

const decodeRefundRow = (row: unknown): Refund => {
  const decoded = Schema.decodeUnknownSync(refundRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    paymentId: decoded.payment_id,
    amountCents: decoded.amount_cents,
    reason: decoded.reason,
    status: decoded.status,
    providerRefundId: decoded.provider_refund_id,
    commissionReversalCents: decoded.commission_reversal_cents,
    receivableReversalCents: decoded.receivable_reversal_cents,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const refundColumns = `
  id, tenant_id, order_id, payment_id, amount_cents, reason, status, provider_refund_id,
  commission_reversal_cents, receivable_reversal_cents, idempotency_key,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

export const RefundsRepoLive = Layer.effect(
  RefundsRepo,
  Effect.gen(function*() {
    const insertRefund: RefundsRepo["Service"]["insertRefund"] = (refund) =>
      withSql((sql) =>
        sql`
          INSERT INTO refunds (
            id, tenant_id, order_id, payment_id, amount_cents, reason, status, provider_refund_id,
            commission_reversal_cents, receivable_reversal_cents, idempotency_key,
            created_at_ms, updated_at_ms
          ) VALUES (
            ${refund.id}, ${refund.tenantId}, ${refund.orderId}, ${refund.paymentId},
            ${refund.amountCents}, ${refund.reason}, ${refund.status}, ${refund.providerRefundId},
            ${refund.commissionReversalCents}, ${refund.receivableReversalCents},
            ${refund.idempotencyKey}, ${refund.createdAtMs}, ${refund.updatedAtMs}
          )
        `.pipe(Effect.asVoid)
      )

    const updateRefund: RefundsRepo["Service"]["updateRefund"] = (refund) =>
      withSql((sql) =>
        sql`
          UPDATE refunds SET
            status = ${refund.status},
            provider_refund_id = ${refund.providerRefundId},
            updated_at_ms = ${refund.updatedAtMs}
          WHERE tenant_id = ${refund.tenantId} AND id = ${refund.id}
        `.pipe(Effect.asVoid)
      )

    const findRefund: RefundsRepo["Service"]["findRefund"] = (tenantId, id) =>
      withSql((sql) =>
        sql.unsafe<RefundRow>(
          `SELECT ${refundColumns} FROM refunds WHERE tenant_id = $1 AND id = $2`,
          [tenantId, id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeRefundRow(rows[0]))))
      )

    const findRefundByIdempotency: RefundsRepo["Service"]["findRefundByIdempotency"] = (tenantId, key) =>
      withSql((sql) =>
        sql.unsafe<RefundRow>(
          `SELECT ${refundColumns} FROM refunds WHERE tenant_id = $1 AND idempotency_key = $2`,
          [tenantId, key]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeRefundRow(rows[0]))))
      )

    const listRefunds: RefundsRepo["Service"]["listRefunds"] = (tenantId, orderId) =>
      withSql((sql) =>
        sql.unsafe<RefundRow>(
          `SELECT ${refundColumns} FROM refunds
           WHERE tenant_id = $1 AND ($2::text IS NULL OR order_id = $2)
           ORDER BY created_at_ms ASC, id ASC`,
          [tenantId, orderId ?? null]
        ).pipe(Effect.map((rows) => rows.map(decodeRefundRow)))
      )

    return RefundsRepo.of({
      insertRefund,
      updateRefund,
      findRefund,
      findRefundByIdempotency,
      listRefunds
    })
  })
)

const shipmentRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  payment_id: Schema.String,
  status: Schema.Literals(["pending", "shipped", "delivered"]),
  carrier: Schema.NullOr(Schema.String),
  tracking_no: Schema.NullOr(Schema.String),
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

type ShipmentRow = {
  readonly id: string
  readonly tenant_id: string
  readonly order_id: string
  readonly payment_id: string
  readonly status: "pending" | "shipped" | "delivered"
  readonly carrier: string | null
  readonly tracking_no: string | null
  readonly created_at_ms: number
  readonly updated_at_ms: number
}

const decodeShipmentRow = (row: unknown): Shipment => {
  const decoded = Schema.decodeUnknownSync(shipmentRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    paymentId: decoded.payment_id,
    status: decoded.status,
    carrier: decoded.carrier,
    trackingNo: decoded.tracking_no,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const shipmentColumns = `
  id, tenant_id, order_id, payment_id, status, carrier, tracking_no,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

export const ShipmentsRepoLive = Layer.effect(
  ShipmentsRepo,
  Effect.gen(function*() {
    const insertShipmentIfAbsent: ShipmentsRepo["Service"]["insertShipmentIfAbsent"] = (shipment) =>
      withSql((sql) =>
        sql<{ readonly id: string }>`
          INSERT INTO shipments (
            id, tenant_id, order_id, payment_id, status, carrier, tracking_no, created_at_ms, updated_at_ms
          )
          VALUES (
            ${shipment.id}, ${shipment.tenantId}, ${shipment.orderId}, ${shipment.paymentId},
            ${shipment.status}, ${shipment.carrier}, ${shipment.trackingNo},
            ${shipment.createdAtMs}, ${shipment.updatedAtMs}
          )
          ON CONFLICT (tenant_id, order_id) DO NOTHING
          RETURNING id
        `.pipe(Effect.map((rows) => rows.length > 0))
      )

    const findShipmentByOrder: ShipmentsRepo["Service"]["findShipmentByOrder"] = (tenantId, orderId) =>
      withSql((sql) =>
        sql.unsafe<ShipmentRow>(
          `SELECT ${shipmentColumns} FROM shipments WHERE tenant_id = $1 AND order_id = $2`,
          [tenantId, orderId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeShipmentRow(rows[0]))))
      )

    const updateShipmentStatus: ShipmentsRepo["Service"]["updateShipmentStatus"] = (
      tenantId,
      orderId,
      status,
      updatedAtMs
    ) =>
      withSql((sql) =>
        sql`
          UPDATE shipments SET status = ${status}, updated_at_ms = ${updatedAtMs}
          WHERE tenant_id = ${tenantId} AND order_id = ${orderId}
        `.pipe(Effect.asVoid)
      )

    const updateShipmentDispatch: ShipmentsRepo["Service"]["updateShipmentDispatch"] = (
      tenantId,
      orderId,
      carrier,
      trackingNo,
      updatedAtMs
    ) =>
      withSql((sql) =>
        sql`
          UPDATE shipments
          SET status = 'shipped', carrier = ${carrier}, tracking_no = ${trackingNo}, updated_at_ms = ${updatedAtMs}
          WHERE tenant_id = ${tenantId} AND order_id = ${orderId}
        `.pipe(Effect.asVoid)
      )

    return ShipmentsRepo.of({
      insertShipmentIfAbsent,
      findShipmentByOrder,
      updateShipmentStatus,
      updateShipmentDispatch
    })
  })
)

export const OrdersReposLive = Layer.mergeAll(
  CartRepoLive,
  OrdersRepoLive,
  PaymentsRepoLive,
  RefundsRepoLive,
  ShipmentsRepoLive
)
