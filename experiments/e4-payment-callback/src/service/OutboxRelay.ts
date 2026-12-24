import { Clock, Context, Effect, Layer, Schema } from "effect"
import type { SqlError } from "effect/sql"
import { backoffMillis, ShipmentRequestedPayload } from "../domain/outbox.ts"
import { OutboxRepository } from "../repository/OutboxRepository.ts"
import type { DeliveryResult } from "../repository/OutboxRepository.ts"
import { ShipmentProvider } from "./ShipmentProvider.ts"

export interface RelayAttemptResult {
  readonly outboxId: number
  readonly eventKey: string
  readonly attemptNo: number
  readonly attemptedAt: number
  readonly result: DeliveryResult
  readonly errorTag: string | null
  readonly nextAvailableAt: number | null
}

export interface RelayTickResult {
  readonly now: number
  readonly dueCount: number
  readonly deliveredCount: number
  readonly failedCount: number
  readonly results: ReadonlyArray<RelayAttemptResult>
}

export class OutboxRelay extends Context.Service<
  OutboxRelay,
  {
    readonly tick: () => Effect.Effect<RelayTickResult, SqlError.SqlError>
  }
>()("e4-payment-callback/OutboxRelay") {}

const decodeStoredPayload = (raw: string): ShipmentRequestedPayload => {
  const parsed: unknown = JSON.parse(raw)
  return Schema.decodeUnknownSync(ShipmentRequestedPayload)(parsed)
}

export const OutboxRelayLive = Layer.effect(
  OutboxRelay,
  Effect.gen(function*() {
    const outbox = yield* OutboxRepository
    const provider = yield* ShipmentProvider

    const tick = Effect.fn("OutboxRelay.tick")(function*() {
      const now = yield* Clock.currentTimeMillis
      const due = yield* outbox.listDue(now)
      const results: Array<RelayAttemptResult> = []
      for (const row of due) {
        const payload = decodeStoredPayload(row.payload)
        const attemptNo = row.attempts + 1
        const outcome = yield* provider
          .deliver({ outboxId: row.id, eventKey: row.eventKey, payload })
          .pipe(
            Effect.matchEffect({
              onFailure: (error) =>
                Effect.gen(function*() {
                  const errorTag = error._tag
                  yield* outbox.recordAttempt({
                    outboxId: row.id,
                    attemptNo,
                    attemptedAt: now,
                    result: "failed",
                    error: errorTag
                  })
                  const nextAvailableAt = now + backoffMillis(attemptNo)
                  yield* outbox.markFailed(row.id, nextAvailableAt, errorTag)
                  const summary: RelayAttemptResult = {
                    outboxId: row.id,
                    eventKey: row.eventKey,
                    attemptNo,
                    attemptedAt: now,
                    result: "failed",
                    errorTag,
                    nextAvailableAt
                  }
                  return summary
                }),
              onSuccess: (receipt) =>
                Effect.gen(function*() {
                  const result: DeliveryResult = receipt.deduped ? "duplicate_ignored" : "delivered"
                  yield* outbox.recordAttempt({
                    outboxId: row.id,
                    attemptNo,
                    attemptedAt: now,
                    result,
                    error: null
                  })
                  yield* outbox.markDelivered(row.id, now)
                  const summary: RelayAttemptResult = {
                    outboxId: row.id,
                    eventKey: row.eventKey,
                    attemptNo,
                    attemptedAt: now,
                    result,
                    errorTag: null,
                    nextAvailableAt: null
                  }
                  return summary
                })
            })
          )
        results.push(outcome)
      }
      const deliveredCount = results.filter((result) => result.result !== "failed").length
      const failedCount = results.length - deliveredCount
      return {
        now,
        dueCount: due.length,
        deliveredCount,
        failedCount,
        results
      }
    })

    return OutboxRelay.of({ tick })
  })
)
