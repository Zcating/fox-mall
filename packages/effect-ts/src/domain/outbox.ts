import { Schema } from "effect"

export const OutboxStatus = Schema.Literals(["pending", "processing", "delivered", "dead_letter"])
export type OutboxStatus = typeof OutboxStatus.Type

export const OutboxEvent = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  eventId: Schema.String,
  eventType: Schema.String,
  aggregateType: Schema.String,
  aggregateId: Schema.String,
  payload: Schema.Record(Schema.String, Schema.Unknown),
  status: OutboxStatus,
  attempts: Schema.Int,
  maxAttempts: Schema.Int,
  nextAttemptAtMs: Schema.Number,
  lockedAtMs: Schema.NullOr(Schema.Number),
  lastError: Schema.NullOr(Schema.String),
  createdAtMs: Schema.Number,
  deliveredAtMs: Schema.NullOr(Schema.Number)
})
export type OutboxEvent = typeof OutboxEvent.Type

export const OutboxListFilter = Schema.Struct({
  status: Schema.optional(OutboxStatus),
  tenantId: Schema.optional(Schema.String)
})
export type OutboxListFilter = typeof OutboxListFilter.Type

export const OUTBOX_MAX_ATTEMPTS = 5
export const OUTBOX_CLAIM_BATCH = 20
export const OUTBOX_LEASE_MS = 30_000
export const OUTBOX_BACKOFF_MS: ReadonlyArray<number> = [100, 200, 400, 800, 1600]

export const outboxBackoffMs = (attempts: number): number => {
  const index = Math.min(Math.max(attempts - 1, 0), OUTBOX_BACKOFF_MS.length - 1)
  return OUTBOX_BACKOFF_MS[index] ?? 1600
}

export const ORDER_PAID_EVENT = "order.paid"

export const OrderPaidPayload = Schema.Struct({
  orderId: Schema.String,
  paymentId: Schema.String,
  amountCents: Schema.Int
})
export type OrderPaidPayload = typeof OrderPaidPayload.Type
