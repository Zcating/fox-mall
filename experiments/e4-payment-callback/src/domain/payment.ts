import { Schema } from "effect"

export const PaymentStatus = Schema.Literals(["initiated", "created", "paid", "captured", "refunded"])
export type PaymentStatus = typeof PaymentStatus.Type

export const PaymentEventType = Schema.Literals(["created", "paid", "captured", "refunded"])
export type PaymentEventType = typeof PaymentEventType.Type

export const CallbackPayload = Schema.Struct({
  eventId: Schema.String,
  idempotencyKey: Schema.String,
  paymentId: Schema.String,
  type: PaymentEventType,
  amountMinor: Schema.Int
})

export type CallbackPayload = typeof CallbackPayload.Type

export const statusStageOf = (status: PaymentStatus): number => {
  switch (status) {
    case "initiated":
      return 0
    case "created":
      return 1
    case "paid":
      return 2
    case "captured":
      return 3
    case "refunded":
      return 4
  }
}

export const eventStageOf = (type: PaymentEventType): number => {
  switch (type) {
    case "created":
      return 1
    case "paid":
      return 2
    case "captured":
      return 3
    case "refunded":
      return 4
  }
}

export interface StageTransition {
  readonly eventType: PaymentEventType
  readonly toStatus: PaymentStatus
}

export const transitionAtStage = (stage: number): StageTransition | undefined => {
  switch (stage) {
    case 1:
      return { eventType: "created", toStatus: "created" }
    case 2:
      return { eventType: "paid", toStatus: "paid" }
    case 3:
      return { eventType: "captured", toStatus: "captured" }
    case 4:
      return { eventType: "refunded", toStatus: "refunded" }
    default:
      return undefined
  }
}

export const finalStage = 4

export type EventDecision =
  | { readonly _tag: "Accept"; readonly nextStatus: PaymentStatus }
  | { readonly _tag: "Buffer" }
  | { readonly _tag: "Stale" }

export const decideEvent = (status: PaymentStatus, type: PaymentEventType): EventDecision => {
  const next = statusStageOf(status) + 1
  const incoming = eventStageOf(type)
  if (incoming === next) {
    const transition = transitionAtStage(next)
    if (transition !== undefined) {
      return { _tag: "Accept", nextStatus: transition.toStatus }
    }
  }
  if (incoming > next) {
    return { _tag: "Buffer" }
  }
  return { _tag: "Stale" }
}

export interface PaymentRow {
  readonly paymentId: string
  readonly orderId: string
  readonly merchantId: string
  readonly amountMinor: number
  readonly commissionMinor: number
  readonly currency: string
  readonly status: PaymentStatus
  readonly createdAt: number
  readonly updatedAt: number
}

export interface OpenPaymentInput {
  readonly paymentId: string
  readonly orderId: string
  readonly merchantId: string
  readonly amountMinor: number
  readonly currency: string
}
