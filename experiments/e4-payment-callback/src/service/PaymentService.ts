import { Clock, Context, Effect, Layer, Schema } from "effect"
import type { SqlError } from "effect/sql"
import { createHash } from "node:crypto"
import {
  AmountMismatch,
  IdempotencyConflict,
  InvalidPaymentInput,
  InvalidSignature,
  MalformedPayload,
  PaymentNotFound,
  StateConflict
} from "../errors.ts"
import { ledgerEntriesFor } from "../domain/ledger.ts"
import {
  CallbackPayload,
  decideEvent,
  eventStageOf,
  finalStage,
  statusStageOf,
  transitionAtStage
} from "../domain/payment.ts"
import type { OpenPaymentInput, PaymentRow, PaymentStatus } from "../domain/payment.ts"
import { shipmentEventKey } from "../domain/outbox.ts"
import type { ShipmentRequestedPayload } from "../domain/outbox.ts"
import { LedgerRepository } from "../repository/LedgerRepository.ts"
import { OutboxRepository } from "../repository/OutboxRepository.ts"
import { PaymentRepository } from "../repository/PaymentRepository.ts"
import type { CallbackApplyState, CallbackRow } from "../repository/PaymentRepository.ts"
import { SignatureVerifier } from "./SignatureVerifier.ts"

export type CallbackOutcome = "applied" | "buffered" | "stale_ignored"

export type CallbackResult =
  | {
      readonly kind: "accepted"
      readonly outcome: CallbackOutcome
      readonly eventId: string
      readonly paymentId: string
      readonly paymentState: PaymentStatus
      readonly appliedEventIds: ReadonlyArray<string>
    }
  | {
      readonly kind: "duplicate"
      readonly eventId: string
      readonly paymentId: string
      readonly paymentState: PaymentStatus
      readonly originalApplyState: CallbackApplyState
    }

export interface PaymentServiceOptions {
  readonly commissionBps: number
}

export class PaymentService extends Context.Service<
  PaymentService,
  {
    readonly openPayment: (input: OpenPaymentInput) => Effect.Effect<
      PaymentRow,
      InvalidPaymentInput | SqlError.SqlError
    >
    readonly handleCallback: (
      rawBody: string,
      signature: string
    ) => Effect.Effect<
      CallbackResult,
      | InvalidSignature
      | MalformedPayload
      | PaymentNotFound
      | IdempotencyConflict
      | AmountMismatch
      | StateConflict
      | SqlError.SqlError
    >
  }
>()("e4-payment-callback/PaymentService") {}

const parseCallbackPayload = Effect.fnUntraced(function*(rawBody: string) {
  const parsed: unknown = yield* Effect.try({
    try: () => JSON.parse(rawBody),
    catch: (error) => new MalformedPayload({ message: String(error) })
  })
  return yield* Schema.decodeUnknownEffect(CallbackPayload)(parsed).pipe(
    Effect.mapError((error) => new MalformedPayload({ message: String(error) }))
  )
})

const sha256Hex = (rawBody: string): string => createHash("sha256").update(rawBody).digest("hex")

export const PaymentServiceLive = (options: PaymentServiceOptions) =>
  Layer.effect(
    PaymentService,
    Effect.gen(function*() {
      const paymentRepo = yield* PaymentRepository
      const ledger = yield* LedgerRepository
      const outbox = yield* OutboxRepository
      const verifier = yield* SignatureVerifier

      if (options.commissionBps < 0 || options.commissionBps > 10_000) {
        return yield* Effect.die(`commissionBps out of range: ${options.commissionBps}`)
      }

      const openPayment = Effect.fn("PaymentService.openPayment")(function*(input: OpenPaymentInput) {
        if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
          return yield* new InvalidPaymentInput({ reason: "amountMinor must be a positive integer" })
        }
        const now = yield* Clock.currentTimeMillis
        const commissionMinor = Math.floor((input.amountMinor * options.commissionBps) / 10_000)
        yield* paymentRepo.createPayment({
          paymentId: input.paymentId,
          orderId: input.orderId,
          merchantId: input.merchantId,
          amountMinor: input.amountMinor,
          commissionMinor,
          currency: input.currency,
          now
        })
        return {
          paymentId: input.paymentId,
          orderId: input.orderId,
          merchantId: input.merchantId,
          amountMinor: input.amountMinor,
          commissionMinor,
          currency: input.currency,
          status: "initiated" as const,
          createdAt: now,
          updatedAt: now
        }
      })

      const recordCaptureEffects = Effect.fnUntraced(function*(payment: PaymentRow, now: number) {
        yield* ledger.recordTransaction({
          paymentId: payment.paymentId,
          kind: "capture",
          idempotencyKey: `payment:${payment.paymentId}:capture`,
          amountMinor: payment.amountMinor,
          entries: ledgerEntriesFor("capture", payment.amountMinor, payment.commissionMinor),
          occurredAt: now
        })
        const payload: ShipmentRequestedPayload = {
          paymentId: payment.paymentId,
          orderId: payment.orderId,
          merchantId: payment.merchantId,
          amountMinor: payment.amountMinor,
          currency: payment.currency
        }
        yield* outbox.insertOutbox({
          eventKey: shipmentEventKey(payment.paymentId),
          topic: "shipment.requested",
          aggregateId: payment.paymentId,
          payload: JSON.stringify(payload),
          now,
          availableAt: now
        })
      })

      const recordRefundEffects = Effect.fnUntraced(function*(payment: PaymentRow, now: number) {
        yield* ledger.recordTransaction({
          paymentId: payment.paymentId,
          kind: "refund",
          idempotencyKey: `payment:${payment.paymentId}:refund`,
          amountMinor: payment.amountMinor,
          entries: ledgerEntriesFor("refund", payment.amountMinor, payment.commissionMinor),
          occurredAt: now
        })
      })

      const duplicateResult = (payment: PaymentRow, existing: CallbackRow): CallbackResult => ({
        kind: "duplicate",
        eventId: existing.eventId,
        paymentId: payment.paymentId,
        paymentState: payment.status,
        originalApplyState: existing.applyState
      })

      const handleCallback = Effect.fn("PaymentService.handleCallback")(function*(
        rawBody: string,
        signature: string
      ) {
        if (!verifier.verify(rawBody, signature)) {
          return yield* new InvalidSignature({})
        }
        const payload = yield* parseCallbackPayload(rawBody)

        return yield* paymentRepo.withTransaction(
          Effect.gen(function*() {
            const now = yield* Clock.currentTimeMillis
            const payment = yield* paymentRepo.findPaymentForUpdate(payload.paymentId)
            if (payment === undefined) {
              return yield* new PaymentNotFound({ paymentId: payload.paymentId })
            }
            if (payload.amountMinor !== payment.amountMinor) {
              return yield* new AmountMismatch({
                paymentId: payment.paymentId,
                expectedMinor: payment.amountMinor,
                receivedMinor: payload.amountMinor
              })
            }
            const existingById = yield* paymentRepo.findCallback(payload.eventId)
            if (existingById !== undefined) {
              return duplicateResult(payment, existingById)
            }
            const existingByKey = yield* paymentRepo.findCallbackByIdempotencyKey(payload.idempotencyKey)
            if (existingByKey !== undefined) {
              return yield* new IdempotencyConflict({
                idempotencyKey: payload.idempotencyKey,
                existingEventId: existingByKey.eventId,
                incomingEventId: payload.eventId
              })
            }

            const payloadHash = sha256Hex(rawBody)
            const incomingStage = eventStageOf(payload.type)
            const settlement = decideEvent(payment.status, payload.type)
            if (settlement._tag === "Stale") {
              const inserted = yield* paymentRepo.insertCallback({
                eventId: payload.eventId,
                idempotencyKey: payload.idempotencyKey,
                paymentId: payment.paymentId,
                eventType: payload.type,
                amountMinor: payload.amountMinor,
                payloadHash,
                applyState: "stale",
                receivedAt: now,
                settledAt: now
              })
              if (!inserted) {
                const raced = yield* paymentRepo.findCallback(payload.eventId)
                if (raced !== undefined) {
                  return duplicateResult(payment, raced)
                }
                return yield* new IdempotencyConflict({
                  idempotencyKey: payload.idempotencyKey,
                  existingEventId: payload.eventId,
                  incomingEventId: payload.eventId
                })
              }
              return {
                kind: "accepted",
                outcome: "stale_ignored",
                eventId: payload.eventId,
                paymentId: payment.paymentId,
                paymentState: payment.status,
                appliedEventIds: []
              } satisfies CallbackResult
            }

            const inserted = yield* paymentRepo.insertCallback({
              eventId: payload.eventId,
              idempotencyKey: payload.idempotencyKey,
              paymentId: payment.paymentId,
              eventType: payload.type,
              amountMinor: payload.amountMinor,
              payloadHash,
              applyState: "buffered",
              receivedAt: now,
              settledAt: null
            })
            if (!inserted) {
              const racedById = yield* paymentRepo.findCallback(payload.eventId)
              if (racedById !== undefined) {
                return duplicateResult(payment, racedById)
              }
              const racedByKey = yield* paymentRepo.findCallbackByIdempotencyKey(payload.idempotencyKey)
              if (racedByKey !== undefined) {
                return yield* new IdempotencyConflict({
                  idempotencyKey: payload.idempotencyKey,
                  existingEventId: racedByKey.eventId,
                  incomingEventId: payload.eventId
                })
              }
              return yield* new StateConflict({
                paymentId: payment.paymentId,
                from: payment.status,
                to: payload.type
              })
            }

            let status: PaymentStatus = payment.status
            let nextStage = statusStageOf(status) + 1
            let appliedOwnEvent = false
            const appliedEventIds: Array<string> = []
            while (nextStage <= finalStage) {
              const transition = transitionAtStage(nextStage)
              if (transition === undefined) {
                break
              }
              const buffered = yield* paymentRepo.findBufferedCallback(
                payment.paymentId,
                transition.eventType
              )
              if (buffered === undefined) {
                break
              }
              const toStatus = transition.toStatus
              const transitioned = yield* paymentRepo.transitionPayment({
                paymentId: payment.paymentId,
                from: status,
                to: toStatus,
                triggerEventId: buffered.eventId,
                now
              })
              if (!transitioned) {
                return yield* new StateConflict({
                  paymentId: payment.paymentId,
                  from: status,
                  to: toStatus
                })
              }
              yield* paymentRepo.markCallbackApplied(buffered.eventId, now)
              if (toStatus === "captured") {
                yield* recordCaptureEffects({ ...payment, status: toStatus }, now)
              }
              if (toStatus === "refunded") {
                yield* recordRefundEffects({ ...payment, status: toStatus }, now)
              }
              appliedEventIds.push(buffered.eventId)
              if (buffered.eventId === payload.eventId) {
                appliedOwnEvent = true
              }
              status = toStatus
              nextStage = statusStageOf(status) + 1
            }

            const outcome: CallbackOutcome = appliedOwnEvent
              ? "applied"
              : incomingStage > statusStageOf(status)
                ? "buffered"
                : "stale_ignored"
            return {
              kind: "accepted",
              outcome,
              eventId: payload.eventId,
              paymentId: payment.paymentId,
              paymentState: status,
              appliedEventIds
            } satisfies CallbackResult
          })
        )
      })

      return PaymentService.of({ openPayment, handleCallback })
    })
  )
