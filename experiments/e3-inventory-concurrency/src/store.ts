import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import type { SqlError } from "effect/sql/SqlError"

export interface InventorySnapshot {
  readonly available: number
  readonly orderCount: number
  readonly orderUnits: number
  readonly confirmedReservations: number
  readonly activeReservations: number
}

export const createSchema: Effect.Effect<void, SqlError, SqlClient.SqlClient> = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    CREATE TABLE IF NOT EXISTS inventory (
      sku_id TEXT PRIMARY KEY,
      available INTEGER NOT NULL CHECK (available >= 0),
      version INTEGER NOT NULL DEFAULT 0
    )
  `
  yield* sql`
    CREATE TABLE IF NOT EXISTS orders (
      order_id BIGSERIAL PRIMARY KEY,
      sku_id TEXT NOT NULL,
      request_id TEXT NOT NULL UNIQUE,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `
  yield* sql`
    CREATE TABLE IF NOT EXISTS reservations (
      reservation_id BIGSERIAL PRIMARY KEY,
      sku_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'confirmed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `
  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS reservations_one_claim_per_sku
    ON reservations (sku_id)
    WHERE status IN ('active', 'confirmed')
  `
})

export const resetScenario = (
  skuId: string,
  initialStock: number
): Effect.Effect<void, SqlError, SqlClient.SqlClient> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    yield* sql`TRUNCATE TABLE orders, reservations RESTART IDENTITY`
    yield* sql`
      INSERT INTO inventory (sku_id, available, version)
      VALUES (${skuId}, ${initialStock}, 0)
      ON CONFLICT (sku_id) DO UPDATE
      SET available = EXCLUDED.available, version = 0
    `
  })

export const readSnapshot = (
  skuId: string
): Effect.Effect<InventorySnapshot, SqlError, SqlClient.SqlClient> =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const inventory = yield* sql<{ readonly available: number }>`
      SELECT available FROM inventory WHERE sku_id = ${skuId}
    `
    const orders = yield* sql<{ readonly order_count: number; readonly order_units: number }>`
      SELECT COUNT(*)::int AS order_count, COALESCE(SUM(quantity), 0)::int AS order_units
      FROM orders
      WHERE sku_id = ${skuId}
    `
    const reservations = yield* sql<{ readonly confirmed: number; readonly active: number }>`
      SELECT
        COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
        COUNT(*) FILTER (WHERE status = 'active')::int AS active
      FROM reservations
      WHERE sku_id = ${skuId}
    `
    const inventoryRow = inventory[0]
    const ordersRow = orders[0]
    const reservationsRow = reservations[0]
    return {
      available: inventoryRow?.available ?? Number.NaN,
      orderCount: ordersRow?.order_count ?? 0,
      orderUnits: ordersRow?.order_units ?? 0,
      confirmedReservations: reservationsRow?.confirmed ?? 0,
      activeReservations: reservationsRow?.active ?? 0
    }
  })
