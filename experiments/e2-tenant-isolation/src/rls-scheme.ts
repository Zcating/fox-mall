import { Effect, Layer } from "effect"
import type { Pool, PoolClient } from "pg"
import {
  ORDER_COLUMNS,
  OrdersService,
  TenantId,
  tryPg
} from "./domain.ts"
import type {
  AggregateResult,
  OrderListRow,
  OrderRow,
  OrdersServiceShape
} from "./domain.ts"

export const withTenantClient = async <A>(
  pool: Pool,
  tenantId: string,
  work: (client: PoolClient) => Promise<A>
): Promise<A> => {
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId])
    const value = await work(client)
    await client.query("COMMIT")
    return value
  } catch (error) {
    try {
      await client.query("ROLLBACK")
    } catch (rollbackError) {
      void rollbackError
    }
    throw error
  } finally {
    client.release()
  }
}

const toMutation = (result: {
  rowCount: number | null
  rows: ReadonlyArray<{ id: number; tenant_id: string }>
}): { rowCount: number; affected: ReadonlyArray<{ id: number; tenant_id: string }> } => ({
  rowCount: result.rowCount ?? result.rows.length,
  affected: result.rows.map((row) => ({ id: row.id, tenant_id: row.tenant_id }))
})

export const makeRlsOrdersService = (pool: Pool): OrdersServiceShape => ({
  findById: (id) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.findById", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const result = await client.query<OrderRow>(
            `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = $1`,
            [id]
          )
          return result.rows[0] ?? null
        })
      )
    }),
  list: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.list", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const params: Array<string | number> = []
          const conditions: Array<string> = []
          if (input.tenantIdFilter !== null) {
            params.push(input.tenantIdFilter)
            conditions.push(`tenant_id = $${params.length}`)
          }
          if (input.cursorId !== null) {
            params.push(input.cursorId)
            conditions.push(`id > $${params.length}`)
          }
          params.push(input.limit)
          const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : ""
          const sql = `
            SELECT id, tenant_id, order_no, status, amount_cents
            FROM orders
            ${where}
            ORDER BY id
            LIMIT $${params.length}
          `
          const result = await client.query<OrderListRow>(sql, params)
          return result.rows
        })
      )
    }),
  aggregate: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.aggregate", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const params: Array<string> = []
          const where = input.tenantIdFilter !== null ? "WHERE tenant_id = $1" : ""
          if (input.tenantIdFilter !== null) {
            params.push(input.tenantIdFilter)
          }
          const result = await client.query<{
            count: number
            sum_amount_cents: number | null
            min_tenant_id: string | null
            max_tenant_id: string | null
          }>(
            `
            SELECT
              count(*)::int AS count,
              sum(amount_cents)::bigint AS sum_amount_cents,
              min(tenant_id) AS min_tenant_id,
              max(tenant_id) AS max_tenant_id
            FROM orders
            ${where}
            `,
            params
          )
          const row = result.rows[0]
          if (row === undefined) {
            throw new Error("aggregate returned no rows")
          }
          const aggregate: AggregateResult = {
            count: row.count,
            sumAmountCents: row.sum_amount_cents,
            minTenantId: row.min_tenant_id,
            maxTenantId: row.max_tenant_id
          }
          return aggregate
        })
      )
    }),
  joinCustomers: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.joinCustomers", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const params: Array<string | number> = []
          let customerFilter = ""
          if (input.customerTenantFilter !== null) {
            params.push(input.customerTenantFilter)
            customerFilter = `WHERE c.tenant_id = $${params.length}`
          }
          params.push(input.limit)
          const result = await client.query<{
            order_id: number
            order_tenant: string
            customer_id: number
            customer_tenant: string
            email: string
          }>(
            `
            SELECT
              o.id AS order_id,
              o.tenant_id AS order_tenant,
              c.id AS customer_id,
              c.tenant_id AS customer_tenant,
              c.email
            FROM orders o
            JOIN customers c ON c.email = o.contact_email
            ${customerFilter}
            ORDER BY o.id
            LIMIT $${params.length}
            `,
            params
          )
          return result.rows.map((row) => ({
            order_id: row.order_id,
            order_tenant: row.order_tenant,
            customer_id: row.customer_id,
            customer_tenant: row.customer_tenant,
            email: row.email
          }))
        })
      )
    }),
  updateById: (id, patch) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.updateById", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const result = await client.query<{ id: number; tenant_id: string }>(
            "UPDATE orders SET status = $2, amount_cents = $3 WHERE id = $1 RETURNING id, tenant_id",
            [id, patch.status, patch.amountCents]
          )
          return toMutation(result)
        })
      )
    }),
  deleteById: (id) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.deleteById", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const result = await client.query<{ id: number; tenant_id: string }>(
            "DELETE FROM orders WHERE id = $1 RETURNING id, tenant_id",
            [id]
          )
          return toMutation(result)
        })
      )
    }),
  insert: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.insert", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const result = await client.query<OrderRow>(
            `
            INSERT INTO orders (tenant_id, customer_id, order_no, contact_email, status, amount_cents, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, now())
            RETURNING ${ORDER_COLUMNS}
            `,
            [
              input.tenantId,
              input.customerId,
              input.orderNo,
              input.contactEmail,
              input.status,
              input.amountCents
            ]
          )
          const row = result.rows[0]
          if (row === undefined) {
            throw new Error("insert returned no row")
          }
          return row
        })
      )
    }),
  updateOwnTenant: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.updateOwnTenant", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const result = await client.query<{ id: number; tenant_id: string }>(
            `
            UPDATE orders
            SET tenant_id = $2, status = $3, amount_cents = $4
            WHERE id = $1
            RETURNING id, tenant_id
            `,
            [input.id, input.newTenantId, input.patch.status, input.patch.amountCents]
          )
          return toMutation(result)
        })
      )
    }),
  upsert: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.upsert", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const result = await client.query<{ id: number; tenant_id: string }>(
            `
            INSERT INTO orders (id, tenant_id, customer_id, order_no, contact_email, status, amount_cents, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, now())
            ON CONFLICT (id) DO UPDATE
              SET amount_cents = EXCLUDED.amount_cents, status = EXCLUDED.status
            RETURNING id, tenant_id
            `,
            [
              input.id,
              input.tenantId,
              input.customerId,
              input.orderNo,
              input.contactEmail,
              input.status,
              input.amountCents
            ]
          )
          return toMutation(result)
        })
      )
    }),
  batchUpdate: (ids, status) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.batchUpdate", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const result = await client.query<{ id: number; tenant_id: string }>(
            "UPDATE orders SET status = $1 WHERE id = ANY($2::bigint[]) RETURNING id, tenant_id",
            [status, ids]
          )
          return toMutation(result)
        })
      )
    }),
  batchDelete: (ids) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("rls.batchDelete", () =>
        withTenantClient(pool, tenant.value, async (client) => {
          const result = await client.query<{ id: number; tenant_id: string }>(
            "DELETE FROM orders WHERE id = ANY($1::bigint[]) RETURNING id, tenant_id",
            [ids]
          )
          return toMutation(result)
        })
      )
    })
})

export const RlsOrdersServiceLive = (pool: Pool): Layer.Layer<OrdersService> =>
  Layer.succeed(OrdersService, makeRlsOrdersService(pool))

export const rlsListRecentUnfiltered = async (
  pool: Pool,
  tenantId: string,
  limit: number
): Promise<ReadonlyArray<OrderRow>> =>
  withTenantClient(pool, tenantId, async (client) => {
    const result = await client.query<OrderRow>(
      `SELECT ${ORDER_COLUMNS} FROM orders ORDER BY id DESC LIMIT $1`,
      [limit]
    )
    return result.rows
  })

export type RawProbeResult = {
  pid: number
  setting: string | null
  visibleRows: number
}

export const rlsRawProbe = async (pool: Pool): Promise<RawProbeResult> => {
  const pidResult = await pool.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")
  const settingResult = await pool.query<{ setting: string | null }>(
    "SELECT current_setting('app.tenant_id', true) AS setting"
  )
  const countResult = await pool.query<{ visible_rows: number }>(
    "SELECT count(*)::int AS visible_rows FROM orders"
  )
  const pidRow = pidResult.rows[0]
  const settingRow = settingResult.rows[0]
  const countRow = countResult.rows[0]
  if (pidRow === undefined || settingRow === undefined || countRow === undefined) {
    throw new Error("raw probe returned no rows")
  }
  return {
    pid: pidRow.pid,
    setting: settingRow.setting,
    visibleRows: countRow.visible_rows
  }
}
