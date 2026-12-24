import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import type { SqlError } from "effect/sql/SqlError"

export type StrategyName = "A" | "B" | "C"

export const strategyNames: ReadonlyArray<StrategyName> = ["A", "B", "C"]

export interface PurchaseOutcome {
  readonly kind: "success" | "sold_out" | "conflict" | "error"
  readonly attempts: number
  readonly conflicts: number
  readonly message: string | null
}

const outcome = (
  kind: PurchaseOutcome["kind"],
  attempts: number,
  conflicts: number,
  message: string | null = null
): PurchaseOutcome => ({ kind, attempts, conflicts, message })

const purchasePessimistic = (
  skuId: string,
  requestId: string
): Effect.Effect<PurchaseOutcome, SqlError, SqlClient.SqlClient> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    return yield* sql.withTransaction(
      Effect.gen(function*() {
        const rows = yield* sql<{ readonly available: number }>`
          SELECT available FROM inventory WHERE sku_id = ${skuId} FOR UPDATE
        `
        const row = rows[0]
        if (row === undefined || row.available <= 0) {
          return outcome("sold_out", 1, 0)
        }
        yield* sql`
          UPDATE inventory SET available = available - 1 WHERE sku_id = ${skuId}
        `
        yield* sql`
          INSERT INTO orders (sku_id, request_id, quantity, status)
          VALUES (${skuId}, ${requestId}, 1, 'created')
        `
        return outcome("success", 1, 0)
      })
    )
  })

type AttemptTag = "success" | "sold_out" | "conflict"

const optimisticAttempt = (
  skuId: string,
  requestId: string
): Effect.Effect<AttemptTag, SqlError, SqlClient.SqlClient> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    return yield* sql.withTransaction(
      Effect.gen(function*() {
        const rows = yield* sql<{ readonly available: number; readonly version: number }>`
          SELECT available, version FROM inventory WHERE sku_id = ${skuId}
        `
        const row = rows[0]
        if (row === undefined || row.available <= 0) {
          const tag: AttemptTag = "sold_out"
          return tag
        }
        const updated = yield* sql<{ readonly available: number }>`
          UPDATE inventory
          SET available = available - 1, version = version + 1
          WHERE sku_id = ${skuId} AND version = ${row.version} AND available > 0
          RETURNING available
        `
        if (updated.length !== 1) {
          const tag: AttemptTag = "conflict"
          return tag
        }
        yield* sql`
          INSERT INTO orders (sku_id, request_id, quantity, status)
          VALUES (${skuId}, ${requestId}, 1, 'created')
        `
        const tag: AttemptTag = "success"
        return tag
      })
    )
  })

const purchaseOptimistic = (
  skuId: string,
  requestId: string,
  maxAttempts: number
): Effect.Effect<PurchaseOutcome, SqlError, SqlClient.SqlClient> =>
  Effect.gen(function*() {
    let conflicts = 0
    let attempt = 0
    while (attempt < maxAttempts) {
      attempt += 1
      const tag = yield* optimisticAttempt(skuId, requestId)
      if (tag === "success") return outcome("success", attempt, conflicts)
      if (tag === "sold_out") return outcome("sold_out", attempt, conflicts)
      conflicts += 1
    }
    return outcome("conflict", maxAttempts, conflicts, `version_conflict_exhausted:${maxAttempts}`)
  })

const purchaseReservation = (
  skuId: string,
  requestId: string
): Effect.Effect<PurchaseOutcome, SqlError, SqlClient.SqlClient> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    return yield* sql.withTransaction(
      Effect.gen(function*() {
        const claimed = yield* sql<{ readonly sku_id: string }>`
          INSERT INTO reservations (sku_id, request_id, status)
          VALUES (${skuId}, ${requestId}, 'active')
          ON CONFLICT DO NOTHING
          RETURNING sku_id
        `
        if (claimed.length === 0) {
          return outcome("conflict", 1, 1, "active_reservation_unique_conflict")
        }
        const updated = yield* sql<{ readonly available: number }>`
          UPDATE inventory SET available = available - 1
          WHERE sku_id = ${skuId} AND available > 0
          RETURNING available
        `
        if (updated.length !== 1) {
          yield* sql`
            DELETE FROM reservations
            WHERE sku_id = ${skuId} AND request_id = ${requestId} AND status = 'active'
          `
          return outcome("sold_out", 1, 0)
        }
        yield* sql`
          INSERT INTO orders (sku_id, request_id, quantity, status)
          VALUES (${skuId}, ${requestId}, 1, 'created')
        `
        yield* sql`
          UPDATE reservations SET status = 'confirmed'
          WHERE sku_id = ${skuId} AND request_id = ${requestId} AND status = 'active'
        `
        return outcome("success", 1, 0)
      })
    )
  })

const outcomeError = (error: SqlError): PurchaseOutcome => ({
  kind: "error",
  attempts: 0,
  conflicts: 0,
  message: `${error._tag}:${error.message}`
})

export const executeStrategy = (
  strategy: StrategyName,
  skuId: string,
  requestId: string,
  maxAttempts: number
): Effect.Effect<PurchaseOutcome, never, SqlClient.SqlClient> => {
  const raw = strategy === "A"
    ? purchasePessimistic(skuId, requestId)
    : strategy === "B"
      ? purchaseOptimistic(skuId, requestId, maxAttempts)
      : purchaseReservation(skuId, requestId)
  return raw.pipe(Effect.catch((error) => Effect.succeed(outcomeError(error))))
}
