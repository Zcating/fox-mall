import { Clock, Duration, Effect, Fiber, Ref } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import { backoffDelayMs } from "./backoff.ts"
import { SimulatedDbFailure } from "./errors.ts"
import { benchmarkIndex, shouldFailDbWrite } from "./faults.ts"
import { MockProvider } from "./provider.ts"

export interface BusinessEventInput {
  readonly index: number
  readonly orderId: string
  readonly eventId: string
  readonly amountCents: number
  readonly maxAttempts: number
}

export interface BusinessWriteResult {
  readonly dbRetried: boolean
}

export const insertPaidOrderWithOutbox = (
  input: BusinessEventInput
): Effect.Effect<BusinessWriteResult, SqlError.SqlError, SqlClient.SqlClient> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    let dbRetried = false

    const attemptWrite = (writeAttempt: number): Effect.Effect<void, SqlError.SqlError | SimulatedDbFailure> =>
      sql.withTransaction(
        Effect.gen(function*() {
          yield* sql`
            INSERT INTO orders (order_id, amount_cents, status)
            VALUES (${input.orderId}, ${input.amountCents}, 'paid')
          `
          yield* sql`
            INSERT INTO outbox (
              event_id, order_id, event_type, amount_cents, max_attempts
            ) VALUES (
              ${input.eventId}, ${input.orderId}, 'order.paid', ${input.amountCents}, ${input.maxAttempts}
            )
          `
          if (shouldFailDbWrite(input.index) && writeAttempt === 1) {
            return yield* new SimulatedDbFailure({ orderId: input.orderId })
          }
        })
      )

    yield* attemptWrite(1).pipe(
      Effect.catchTag("SimulatedDbFailure", () => {
        dbRetried = true
        return attemptWrite(2).pipe(Effect.orDie)
      })
    )

    return { dbRetried }
  })

interface ClaimedRow {
  readonly id: number
  readonly eventid: string
  readonly orderid: string
  readonly amountcents: number
  readonly attempt: number
  readonly maxattempts: number
}

const claimBatch = (
  sql: SqlClient.SqlClient,
  batchSize: number
): Effect.Effect<ReadonlyArray<ClaimedRow>, SqlError.SqlError> =>
  Effect.gen(function*() {
    const nowMs = yield* Clock.currentTimeMillis
    const nowIso = new Date(nowMs).toISOString()
    return yield* sql<ClaimedRow>`
      WITH candidates AS (
        SELECT id
        FROM outbox
        WHERE status = 'pending' AND next_attempt_at <= ${nowIso}::timestamptz
        ORDER BY next_attempt_at, id
        FOR UPDATE SKIP LOCKED
        LIMIT ${batchSize}
      )
      UPDATE outbox o
      SET status = 'processing', attempt = o.attempt + 1, locked_at = clock_timestamp(), last_error = NULL
      FROM candidates c
      WHERE o.id = c.id
      RETURNING
        o.id AS id,
        o.event_id AS eventid,
        o.order_id AS orderid,
        o.amount_cents AS amountcents,
        o.attempt AS attempt,
        o.max_attempts AS maxattempts
    `
  })

const logAttempt = (
  sql: SqlClient.SqlClient,
  eventId: string,
  attempt: number,
  worker: string,
  outcome: string
): Effect.Effect<void, SqlError.SqlError> =>
  sql`
    INSERT INTO outbox_attempts (event_id, attempt, worker, outcome)
    VALUES (${eventId}, ${attempt}, ${worker}, ${outcome})
  `.pipe(Effect.asVoid)

const deliverRow = (
  sql: SqlClient.SqlClient,
  provider: MockProvider["Service"],
  worker: string,
  row: ClaimedRow,
  options: { readonly backoffBaseMs: number; readonly faultsEnabled: boolean }
): Effect.Effect<void, SqlError.SqlError> =>
  Effect.gen(function*() {
    const result = yield* provider
      .deliver({
        eventId: row.eventid,
        orderId: row.orderid,
        amountCents: row.amountcents,
        faultIndex: benchmarkIndex(row.eventid),
        callAttempt: row.attempt,
        idempotencyKey: row.eventid,
        faultsEnabled: options.faultsEnabled
      })
      .pipe(
        Effect.as({ ok: true as const }),
        Effect.catchTag(["ProviderUnavailable", "ProviderTimeout"], (error) =>
          Effect.succeed({ ok: false as const, error: error._tag })
        )
      )

    if (result.ok) {
      yield* sql.withTransaction(
        Effect.gen(function*() {
          yield* sql`
            UPDATE outbox
            SET status = 'delivered', delivered_at = clock_timestamp(), locked_at = NULL, last_error = NULL
            WHERE id = ${row.id} AND status = 'processing'
          `
          yield* logAttempt(sql, row.eventid, row.attempt, worker, "delivered")
        })
      )
      return
    }

    if (row.attempt >= row.maxattempts) {
      yield* sql.withTransaction(
        Effect.gen(function*() {
          yield* sql`
            UPDATE outbox
            SET status = 'dead_letter', locked_at = NULL, last_error = ${result.error}
            WHERE id = ${row.id} AND status = 'processing'
          `
          yield* logAttempt(sql, row.eventid, row.attempt, worker, "dead_lettered")
        })
      )
      return
    }

    const delayMs = backoffDelayMs(row.attempt, options.backoffBaseMs)
    yield* sql.withTransaction(
      Effect.gen(function*() {
        yield* sql`
          UPDATE outbox
          SET status = 'pending',
              next_attempt_at = clock_timestamp() + (${delayMs}::int * interval '1 millisecond'),
              locked_at = NULL,
              last_error = ${result.error}
          WHERE id = ${row.id} AND status = 'processing'
        `
        yield* logAttempt(sql, row.eventid, row.attempt, worker, "retry_scheduled")
      })
    )
  })

export interface DispatchOptions {
  readonly workers: number
  readonly batchSize: number
  readonly pollMs: number
  readonly drainPollMs: number
  readonly backoffBaseMs: number
  readonly faultsEnabled: boolean
}

export interface DispatcherHandle {
  readonly stopWhenIdle: Effect.Effect<void, SqlError.SqlError>
}

export const startDispatcher = (
  options: DispatchOptions
): Effect.Effect<DispatcherHandle, SqlError.SqlError, SqlClient.SqlClient | MockProvider> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const provider = yield* MockProvider
    const stop = yield* Ref.make(false)

    const workerLoop = (workerId: number): Effect.Effect<void, SqlError.SqlError> =>
      Effect.gen(function*() {
        const worker = `worker-${workerId}`
        while (!(yield* Ref.get(stop))) {
          const batch = yield* claimBatch(sql, options.batchSize)
          if (batch.length === 0) {
            yield* Effect.sleep(Duration.millis(options.pollMs))
            continue
          }
          yield* Effect.forEach(batch, (row) => deliverRow(sql, provider, worker, row, options), {
            concurrency: options.batchSize,
            discard: true
          })
        }
      })

    const workerIds = Array.from({ length: options.workers }, (_, index) => index + 1)
    const fibers: Array<Fiber.Fiber<void, SqlError.SqlError>> = []
    for (const id of workerIds) {
      const fiber = yield* Effect.forkChild(workerLoop(id), { startImmediately: true })
      fibers.push(fiber)
    }

    const stopWhenIdle: Effect.Effect<void, SqlError.SqlError> = Effect.gen(function*() {
      while (true) {
        const rows = yield* sql<{ readonly active: number }>`
          SELECT count(*)::int AS active FROM outbox WHERE status IN ('pending', 'processing')
        `
        const active = rows[0]?.active ?? 0
        if (active === 0) break
        yield* Effect.sleep(Duration.millis(options.drainPollMs))
      }

      yield* Ref.set(stop, true)
      yield* Effect.forEach(fibers, (fiber) => Fiber.join(fiber), { concurrency: "unbounded", discard: true })
    })

    return { stopWhenIdle }
  })

export const dispatchUntilIdle = (
  options: DispatchOptions
): Effect.Effect<void, SqlError.SqlError, SqlClient.SqlClient | MockProvider> =>
  Effect.gen(function*() {
    const handle = yield* startDispatcher(options)
    yield* handle.stopWhenIdle
  })

export const redriveDeadLetters: Effect.Effect<number, SqlError.SqlError, SqlClient.SqlClient> = Effect.gen(
  function*() {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{ readonly id: number }>`
      WITH target AS (
        UPDATE outbox
        SET status = 'pending',
            attempt = 0,
            next_attempt_at = clock_timestamp(),
            locked_at = NULL,
            last_error = NULL,
            replay_count = replay_count + 1
        WHERE status = 'dead_letter'
        RETURNING event_id
      )
      INSERT INTO outbox_attempts (event_id, attempt, worker, outcome)
      SELECT event_id, 0, 'replay', 'redriven' FROM target
      RETURNING id
    `
    return rows.length
  }
)

export const replayAllDelivered: Effect.Effect<number, SqlError.SqlError, SqlClient.SqlClient> = Effect.gen(
  function*() {
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{ readonly id: number }>`
      WITH target AS (
        UPDATE outbox
        SET status = 'pending',
            attempt = 0,
            next_attempt_at = clock_timestamp(),
            locked_at = NULL,
            last_error = NULL,
            delivered_at = NULL,
            replay_count = replay_count + 1
        WHERE status = 'delivered'
        RETURNING event_id
      )
      INSERT INTO outbox_attempts (event_id, attempt, worker, outcome)
      SELECT event_id, 0, 'full-replay', 'replayed' FROM target
      RETURNING id
    `
    return rows.length
  }
)
