import { Effect, Ref } from "effect"
import { SqlClient, type SqlError } from "effect/sql"
import { SimulatedDbFailure, type ProviderError } from "./errors.ts"
import { shouldFailDbWrite } from "./faults.ts"
import { MockProvider } from "./provider.ts"

export interface BaselineRunResult {
  readonly dbWriteFailures: number
}

interface NaiveCall {
  readonly eventId: string
  readonly orderId: string
  readonly amountCents: number
  readonly faultIndex: number
}

const amountFor = (index: number): number => 1000 + index
const orderIdFor = (index: number): string => `ord-${index}`
const eventIdFor = (index: number): string => `evt-${index}`

const deliverNaive = (
  provider: MockProvider["Service"],
  call: NaiveCall,
  maxCalls: number
): Effect.Effect<void, SqlError.SqlError> => {
  const attempt = (n: number): Effect.Effect<void, ProviderError | SqlError.SqlError> =>
    provider
      .deliver({
        ...call,
        callAttempt: n,
        idempotencyKey: null,
        faultsEnabled: true
      })
      .pipe(
        Effect.catchTag(["ProviderUnavailable", "ProviderTimeout"], (error) =>
          n < maxCalls ? attempt(n + 1) : Effect.fail(error)
        )
      )

  return attempt(1).pipe(
    Effect.catchTag(["ProviderUnavailable", "ProviderTimeout"], () => Effect.void)
  )
}

export const runBaselineAfterCommit = (options: {
  readonly sampleSize: number
  readonly concurrency: number
}): Effect.Effect<BaselineRunResult, SqlError.SqlError, SqlClient.SqlClient | MockProvider> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const provider = yield* MockProvider
    const dbFailures = yield* Ref.make(0)
    const indices = Array.from({ length: options.sampleSize }, (_, index) => index)

    const runOne = (index: number): Effect.Effect<void, SqlError.SqlError> =>
      Effect.gen(function*() {
        const orderId = orderIdFor(index)
        const eventId = eventIdFor(index)
        const amountCents = amountFor(index)

        const writeOrder = sql.withTransaction(
          Effect.gen(function*() {
            yield* sql`
              INSERT INTO orders (order_id, amount_cents, status)
              VALUES (${orderId}, ${amountCents}, 'paid')
            `
            if (shouldFailDbWrite(index)) {
              return yield* new SimulatedDbFailure({ orderId })
            }
          })
        )

        const wrote = yield* writeOrder.pipe(
          Effect.as(true),
          Effect.catchTag("SimulatedDbFailure", () =>
            Ref.update(dbFailures, (n) => n + 1).pipe(Effect.as(false))
          )
        )

        if (!wrote) return

        yield* deliverNaive(provider, { eventId, orderId, amountCents, faultIndex: index }, 2)
      })

    yield* Effect.forEach(indices, runOne, { concurrency: options.concurrency, discard: true })
    return { dbWriteFailures: yield* Ref.get(dbFailures) }
  })

export const runBaselineInTransaction = (options: {
  readonly sampleSize: number
  readonly concurrency: number
}): Effect.Effect<BaselineRunResult, SqlError.SqlError, SqlClient.SqlClient | MockProvider> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const provider = yield* MockProvider
    const dbFailures = yield* Ref.make(0)
    const indices = Array.from({ length: options.sampleSize }, (_, index) => index)

    const runOne = (index: number): Effect.Effect<void, SqlError.SqlError> =>
      Effect.gen(function*() {
        const orderId = orderIdFor(index)
        const eventId = eventIdFor(index)
        const amountCents = amountFor(index)
        let providerCallAttempt = 0

        const callProvider = (callsLeft: number): Effect.Effect<void, ProviderError | SqlError.SqlError> =>
          Effect.gen(function*() {
            providerCallAttempt += 1
            const callAttempt = providerCallAttempt
            yield* provider
              .deliver({
                eventId,
                orderId,
                amountCents,
                faultIndex: index,
                callAttempt,
                idempotencyKey: null,
                faultsEnabled: true
              })
              .pipe(
                Effect.catchTag(["ProviderUnavailable", "ProviderTimeout"], (error) =>
                  callsLeft > 1 ? callProvider(callsLeft - 1) : Effect.fail(error)
                )
              )
          })

        const tx = sql.withTransaction(
          Effect.gen(function*() {
            yield* sql`
              INSERT INTO orders (order_id, amount_cents, status)
              VALUES (${orderId}, ${amountCents}, 'paid')
            `
            yield* callProvider(2)
            if (shouldFailDbWrite(index)) {
              return yield* new SimulatedDbFailure({ orderId })
            }
          })
        )

        yield* tx.pipe(
          Effect.catchTag("SimulatedDbFailure", () => Ref.update(dbFailures, (n) => n + 1)),
          Effect.catchTag(["ProviderUnavailable", "ProviderTimeout"], () => Effect.void)
        )
      })

    yield* Effect.forEach(indices, runOne, { concurrency: options.concurrency, discard: true })
    return { dbWriteFailures: yield* Ref.get(dbFailures) }
  })
