import { Clock, Context, Effect, Layer, Ref } from "effect"
import type { SqlError } from "effect/sql"
import { AckLost, ProviderUnavailable } from "../errors.ts"
import { shipmentIdFor } from "../domain/outbox.ts"
import type { ShipmentRequestedPayload } from "../domain/outbox.ts"
import { OutboxRepository } from "../repository/OutboxRepository.ts"

export interface ShipmentRequest {
  readonly outboxId: number
  readonly eventKey: string
  readonly payload: ShipmentRequestedPayload
}

export interface ShipmentReceipt {
  readonly shipmentId: string
  readonly deduped: boolean
}

export interface ProviderStats {
  readonly calls: number
  readonly accepted: number
  readonly deduped: number
  readonly rejectedUnavailable: number
  readonly ackLost: number
}

export class ShipmentProvider extends Context.Service<
  ShipmentProvider,
  {
    readonly deliver: (
      request: ShipmentRequest
    ) => Effect.Effect<ShipmentReceipt, ProviderUnavailable | AckLost | SqlError.SqlError>
    readonly failUntil: (timestamp: number) => Effect.Effect<void>
    readonly dropNextAck: Effect.Effect<void>
    readonly stats: Effect.Effect<ProviderStats>
  }
>()("e4-payment-callback/ShipmentProvider") {}

export const ShipmentProviderLive = Layer.effect(
  ShipmentProvider,
  Effect.gen(function*() {
    const outbox = yield* OutboxRepository
    const unavailableUntil = yield* Ref.make(0)
    const dropAck = yield* Ref.make(false)
    const calls = yield* Ref.make(0)
    const accepted = yield* Ref.make(0)
    const deduped = yield* Ref.make(0)
    const rejectedUnavailable = yield* Ref.make(0)
    const ackLost = yield* Ref.make(0)

    const deliver = Effect.fn("ShipmentProvider.deliver")(function*(request: ShipmentRequest) {
      const now = yield* Clock.currentTimeMillis
      yield* Ref.update(calls, (count) => count + 1)
      const failUntil = yield* Ref.get(unavailableUntil)
      if (now < failUntil) {
        yield* Ref.update(rejectedUnavailable, (count) => count + 1)
        return yield* new ProviderUnavailable({ retryAt: failUntil })
      }
      const { paymentId, orderId } = request.payload
      const shipmentId = shipmentIdFor(paymentId)
      const outcome = yield* outbox.createShipmentIfAbsent({
        shipmentId,
        paymentId,
        orderId,
        outboxId: request.outboxId,
        now
      })
      if (outcome === "existing") {
        yield* Ref.update(deduped, (count) => count + 1)
        return { shipmentId, deduped: true }
      }
      yield* Ref.update(accepted, (count) => count + 1)
      const shouldDropAck = yield* Ref.getAndSet(dropAck, false)
      if (shouldDropAck) {
        yield* Ref.update(ackLost, (count) => count + 1)
        return yield* new AckLost({ shipmentId })
      }
      return { shipmentId, deduped: false }
    })

    return ShipmentProvider.of({
      deliver,
      failUntil: (timestamp) => Ref.set(unavailableUntil, timestamp),
      dropNextAck: Ref.set(dropAck, true),
      stats: Effect.gen(function*() {
        return {
          calls: yield* Ref.get(calls),
          accepted: yield* Ref.get(accepted),
          deduped: yield* Ref.get(deduped),
          rejectedUnavailable: yield* Ref.get(rejectedUnavailable),
          ackLost: yield* Ref.get(ackLost)
        }
      })
    })
  })
)
