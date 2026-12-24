import { Effect, Schema } from "effect"
import { InvalidTransitionError } from "./errors.ts"

export const ShippingAddress = Schema.Struct({
  recipientName: Schema.String,
  phone: Schema.String,
  province: Schema.String,
  city: Schema.String,
  district: Schema.String,
  detail: Schema.String
})
export type ShippingAddress = typeof ShippingAddress.Type

export const OrderStatus = Schema.Literals([
  "created",
  "pending_payment",
  "paid",
  "fulfilling",
  "shipped",
  "completed",
  "cancelled",
  "refunding",
  "refunded"
])
export type OrderStatus = typeof OrderStatus.Type

export const OrderEventType = Schema.Literals([
  "order.submitted",
  "payment.captured",
  "shipment.created",
  "shipment.shipped",
  "shipment.delivered",
  "refund.requested",
  "refund.settled",
  "order.cancelled"
])
export type OrderEventType = typeof OrderEventType.Type

export const Order = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  orderNo: Schema.String,
  customerId: Schema.String,
  cartId: Schema.NullOr(Schema.String),
  status: OrderStatus,
  currency: Schema.String,
  subtotalCents: Schema.Int,
  discountCents: Schema.Int,
  payableCents: Schema.Int,
  paidCents: Schema.Int,
  commissionCents: Schema.Int,
  refundedCents: Schema.Int,
  refundedCommissionCents: Schema.Int,
  refundedReceivableCents: Schema.Int,
  couponCode: Schema.NullOr(Schema.String),
  preRefundStatus: Schema.NullOr(OrderStatus),
  cancelReason: Schema.NullOr(Schema.String),
  idempotencyKey: Schema.String,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number,
  paidAtMs: Schema.NullOr(Schema.Number),
  shippingAddress: Schema.NullOr(ShippingAddress)
})
export type Order = typeof Order.Type

export const OrderItem = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  orderId: Schema.String,
  skuId: Schema.String,
  warehouseId: Schema.String,
  qty: Schema.Int,
  unitPriceCents: Schema.Int,
  productTitle: Schema.String,
  skuName: Schema.String,
  restocked: Schema.Boolean,
  createdAtMs: Schema.Number
})
export type OrderItem = typeof OrderItem.Type

export const OrderEventRecord = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  orderId: Schema.String,
  eventType: Schema.String,
  fromStatus: OrderStatus,
  toStatus: OrderStatus,
  createdAtMs: Schema.Number
})
export type OrderEventRecord = typeof OrderEventRecord.Type

export const RefundReason = Schema.Literals(["full", "partial", "timeout"])
export type RefundReason = typeof RefundReason.Type

export const RefundStatus = Schema.Literals(["requested", "succeeded", "failed"])
export type RefundStatus = typeof RefundStatus.Type

export const Refund = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  orderId: Schema.String,
  paymentId: Schema.String,
  amountCents: Schema.Int,
  reason: RefundReason,
  status: RefundStatus,
  providerRefundId: Schema.NullOr(Schema.String),
  commissionReversalCents: Schema.Int,
  receivableReversalCents: Schema.Int,
  idempotencyKey: Schema.String,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type Refund = typeof Refund.Type

export const RequestRefundInput = Schema.Struct({
  reason: RefundReason,
  amountCents: Schema.NullOr(Schema.Int),
  idempotencyKey: Schema.String
})
export type RequestRefundInput = typeof RequestRefundInput.Type

export const RefundResult = Schema.Struct({
  refund: Refund,
  order: Order
})
export type RefundResult = typeof RefundResult.Type

export const ShipmentStatus = Schema.Literals(["pending", "shipped", "delivered"])
export type ShipmentStatus = typeof ShipmentStatus.Type

export const Shipment = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  orderId: Schema.String,
  paymentId: Schema.String,
  status: ShipmentStatus,
  carrier: Schema.NullOr(Schema.String),
  trackingNo: Schema.NullOr(Schema.String),
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type Shipment = typeof Shipment.Type

export const OrderView = Schema.Struct({
  order: Order,
  items: Schema.Array(OrderItem),
  payment: Schema.NullOr(Schema.Struct({
    id: Schema.String,
    status: Schema.String,
    provider: Schema.String,
    providerPaymentId: Schema.String,
    amountCents: Schema.Int
  })),
  shipment: Schema.NullOr(Shipment),
  refunds: Schema.Array(Refund)
})
export type OrderView = typeof OrderView.Type

export const CartStatus = Schema.Literals(["open", "checked_out"])
export type CartStatus = typeof CartStatus.Type

export const Cart = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  customerId: Schema.String,
  status: CartStatus,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type Cart = typeof Cart.Type

export const CartItem = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  cartId: Schema.String,
  skuId: Schema.String,
  qty: Schema.Int,
  unitPriceCents: Schema.Int,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type CartItem = typeof CartItem.Type

export const CartView = Schema.Struct({
  cart: Cart,
  items: Schema.Array(CartItem),
  subtotalCents: Schema.Int
})
export type CartView = typeof CartView.Type

export const AddCartItemInput = Schema.Struct({
  skuId: Schema.String,
  qty: Schema.Int
})
export type AddCartItemInput = typeof AddCartItemInput.Type

export const CheckoutInput = Schema.Struct({
  idempotencyKey: Schema.String,
  couponCode: Schema.NullOr(Schema.String)
})
export type CheckoutInput = typeof CheckoutInput.Type

export const PayInput = Schema.Struct({
  idempotencyKey: Schema.String
})
export type PayInput = typeof PayInput.Type

export interface OrderEventInput {
  readonly type: OrderEventType
  readonly fullRefund?: boolean
  readonly cancelReason?: string
}

export interface OrderTransitionResult {
  readonly order: Order
  readonly from: OrderStatus
  readonly to: OrderStatus
}

const transition = (
  order: Order,
  event: OrderEventInput,
  nowMs: number
):
  | { readonly ok: true; readonly result: OrderTransitionResult }
  | { readonly ok: false; readonly from: OrderStatus } => {
  const from = order.status
  const next = (to: OrderStatus, patch?: Partial<Order>): { readonly ok: true; readonly result: OrderTransitionResult } => ({
    ok: true,
    result: {
      order: { ...order, ...patch, status: to, updatedAtMs: nowMs },
      from,
      to
    }
  })

  switch (event.type) {
    case "order.submitted":
      if (from === "created") return next("pending_payment")
      return { ok: false, from }
    case "payment.captured":
      if (from === "pending_payment") return next("paid", { paidAtMs: nowMs })
      return { ok: false, from }
    case "shipment.created":
      if (from === "paid") return next("fulfilling")
      return { ok: false, from }
    case "shipment.shipped":
      if (from === "fulfilling") return next("shipped")
      return { ok: false, from }
    case "shipment.delivered":
      if (from === "shipped") return next("completed")
      return { ok: false, from }
    case "refund.requested":
      if (from === "paid" || from === "fulfilling" || from === "shipped" || from === "completed") {
        return next("refunding", { preRefundStatus: from })
      }
      return { ok: false, from }
    case "refund.settled": {
      if (from !== "refunding") return { ok: false, from }
      if (event.fullRefund === true) return next("refunded", { preRefundStatus: null })
      const restore = order.preRefundStatus
      if (restore === "paid" || restore === "fulfilling" || restore === "shipped" || restore === "completed") {
        return next(restore, { preRefundStatus: null })
      }
      return { ok: false, from }
    }
    case "order.cancelled":
      if (from === "created" || from === "pending_payment") {
        return next("cancelled", { cancelReason: event.cancelReason ?? "cancelled_by_merchant" })
      }
      return { ok: false, from }
  }
}

export const applyOrderEvent = (
  order: Order,
  event: OrderEventInput,
  nowMs: number
): Effect.Effect<OrderTransitionResult, InvalidTransitionError> => {
  const outcome = transition(order, event, nowMs)
  if (outcome.ok) return Effect.succeed(outcome.result)
  return Effect.fail(
    new InvalidTransitionError({ entity: "order", from: outcome.from, event: event.type })
  )
}

export const isRefundableStatus = (status: OrderStatus): boolean =>
  status === "paid" || status === "fulfilling" || status === "shipped" || status === "completed"

export const remainingRefundableCents = (order: Order): number => order.paidCents - order.refundedCents
