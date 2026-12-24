import { Schema } from "effect"

export const PaymentStatus = Schema.Literals(["initiated", "created", "paid", "captured", "refunded"])
export type PaymentStatus = typeof PaymentStatus.Type

export const Payment = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  orderId: Schema.String,
  provider: Schema.String,
  providerPaymentId: Schema.String,
  amountCents: Schema.Int,
  currency: Schema.String,
  status: PaymentStatus,
  idempotencyKey: Schema.String,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number,
  capturedAtMs: Schema.NullOr(Schema.Number)
})
export type Payment = typeof Payment.Type

export const CallbackEventType = Schema.Literals([
  "payment.created",
  "payment.paid",
  "payment.captured"
])
export type CallbackEventType = typeof CallbackEventType.Type

export const CallbackPayload = Schema.Struct({
  eventId: Schema.String,
  idempotencyKey: Schema.String,
  tenantId: Schema.String,
  paymentId: Schema.String,
  providerPaymentId: Schema.String,
  type: CallbackEventType,
  amountCents: Schema.Int,
  occurredAtMs: Schema.Number
})
export type CallbackPayload = typeof CallbackPayload.Type

export const CallbackOutcome = Schema.Literals(["applied", "buffered", "stale", "duplicate"])
export type CallbackOutcome = typeof CallbackOutcome.Type

export const CallbackResult = Schema.Struct({
  outcome: CallbackOutcome,
  paymentStatus: PaymentStatus,
  appliedEventIds: Schema.Array(Schema.String)
})
export type CallbackResult = typeof CallbackResult.Type

export const MockConfirmResult = Schema.Struct({
  payment: Payment,
  outcomes: Schema.Array(CallbackResult)
})
export type MockConfirmResult = typeof MockConfirmResult.Type

export const PaymentTransition = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  paymentId: Schema.String,
  eventId: Schema.String,
  fromStatus: PaymentStatus,
  toStatus: PaymentStatus,
  createdAtMs: Schema.Number
})
export type PaymentTransition = typeof PaymentTransition.Type

export const PaymentCallbackStatus = Schema.Literals(["buffered", "applied", "stale_ignored"])
export type PaymentCallbackStatus = typeof PaymentCallbackStatus.Type

export const PaymentCallbackRecord = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  provider: Schema.String,
  eventId: Schema.String,
  idempotencyKey: Schema.String,
  paymentId: Schema.String,
  eventType: CallbackEventType,
  payload: CallbackPayload,
  status: PaymentCallbackStatus,
  receivedAtMs: Schema.Number,
  appliedAtMs: Schema.NullOr(Schema.Number)
})
export type PaymentCallbackRecord = typeof PaymentCallbackRecord.Type

export const ChannelTransaction = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  provider: Schema.String,
  providerTxnId: Schema.String,
  kind: Schema.Literals(["payment", "refund"]),
  orderId: Schema.String,
  paymentId: Schema.String,
  refundId: Schema.NullOr(Schema.String),
  amountCents: Schema.Int,
  createdAtMs: Schema.Number
})
export type ChannelTransaction = typeof ChannelTransaction.Type

export const paymentStatusRank: Readonly<Record<PaymentStatus, number>> = {
  initiated: 0,
  created: 1,
  paid: 2,
  captured: 3,
  refunded: 4
}

export const callbackStatusRank: Readonly<Record<CallbackEventType, number>> = {
  "payment.created": 1,
  "payment.paid": 2,
  "payment.captured": 3
}

export const statusForRank = (rank: number): PaymentStatus => {
  switch (rank) {
    case 0:
      return "initiated"
    case 1:
      return "created"
    case 2:
      return "paid"
    case 3:
      return "captured"
    default:
      return "refunded"
  }
}

export const callbackStatusFor = (type: CallbackEventType): PaymentStatus => {
  switch (type) {
    case "payment.created":
      return "created"
    case "payment.paid":
      return "paid"
    case "payment.captured":
      return "captured"
  }
}

export const canonicalCallbackJson = (payload: CallbackPayload): string =>
  JSON.stringify({
    eventId: payload.eventId,
    idempotencyKey: payload.idempotencyKey,
    tenantId: payload.tenantId,
    paymentId: payload.paymentId,
    providerPaymentId: payload.providerPaymentId,
    type: payload.type,
    amountCents: payload.amountCents,
    occurredAtMs: payload.occurredAtMs
  })
