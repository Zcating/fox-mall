import { PgClient } from "@effect/sql-pg"
import { Context, Duration, Effect, Layer, Redacted } from "effect"
import { SqlClient, type SqlError } from "effect/sql"
import { PROVIDER_MAX_CONNECTIONS } from "./config.ts"
import { ProviderTimeout, ProviderUnavailable, type ProviderError } from "./errors.ts"
import { providerFault } from "./faults.ts"

export interface DeliverCall {
  readonly eventId: string
  readonly orderId: string
  readonly amountCents: number
  readonly faultIndex: number
  readonly callAttempt: number
  readonly idempotencyKey: string | null
  readonly faultsEnabled: boolean
}

export interface MockProviderShape {
  readonly deliver: (call: DeliverCall) => Effect.Effect<void, ProviderError | SqlError.SqlError>
}

export class MockProvider extends Context.Service<MockProvider, MockProviderShape>()(
  "e6-event-delivery/MockProvider"
) {}

const insertCall = (
  sql: SqlClient.SqlClient,
  call: DeliverCall,
  outcome: string
): Effect.Effect<void, SqlError.SqlError> =>
  sql`
    INSERT INTO provider_calls (
      event_id, order_id, amount_cents, call_attempt, idempotency_key, outcome
    ) VALUES (
      ${call.eventId}, ${call.orderId}, ${call.amountCents}, ${call.callAttempt}, ${call.idempotencyKey}, ${outcome}
    )
  `.pipe(Effect.asVoid)

export const makeMockProviderLayer = (url: Redacted.Redacted, latencyMs: number): Layer.Layer<MockProvider, SqlError.SqlError> =>
  Layer.effect(
    MockProvider,
    Effect.gen(function*() {
      const sql = yield* SqlClient.SqlClient

      const deliver = Effect.fn("MockProvider.deliver")(function*(call: DeliverCall) {
        if (latencyMs > 0) {
          yield* Effect.sleep(Duration.millis(latencyMs))
        }
        const fault = call.faultsEnabled ? providerFault(call.faultIndex, call.callAttempt) : "none"

        if (fault === "fail_before") {
          yield* insertCall(sql, call, "failed_before")
          return yield* new ProviderUnavailable({ eventId: call.eventId })
        }

        let applied = false
        if (call.idempotencyKey === null) {
          yield* sql`
            INSERT INTO provider_effects (event_id, order_id, amount_cents, idempotency_key)
            VALUES (${call.eventId}, ${call.orderId}, ${call.amountCents}, NULL)
          `
          applied = true
        } else {
          const rows = yield* sql<{ readonly id: number }>`
            INSERT INTO provider_effects (event_id, order_id, amount_cents, idempotency_key)
            VALUES (${call.eventId}, ${call.orderId}, ${call.amountCents}, ${call.idempotencyKey})
            ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
            RETURNING id
          `
          applied = rows.length > 0
        }

        const outcome =
          fault === "fail_after"
            ? applied
              ? "failed_after"
              : "failed_after_deduped"
            : applied
              ? "applied"
              : "deduped"
        yield* insertCall(sql, call, outcome)

        if (fault === "fail_after") {
          return yield* new ProviderTimeout({ eventId: call.eventId })
        }
      })

      return MockProvider.of({ deliver })
    })
  ).pipe(
    Layer.provide(
      PgClient.layer({
        url,
        applicationName: "e6-event-delivery-provider",
        maxConnections: PROVIDER_MAX_CONNECTIONS
      })
    )
  )
