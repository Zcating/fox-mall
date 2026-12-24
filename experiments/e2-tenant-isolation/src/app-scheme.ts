import { Context, Effect, Layer } from "effect"
import type { Pool } from "pg"
import {
  ORDER_COLUMNS,
  OrdersService,
  TenantId,
  tryPg
} from "./domain.ts"
import type {
  AggregateResult,
  DbError,
  OrderListRow,
  OrderRow,
  OrdersServiceShape
} from "./domain.ts"

const toMutation = (result: {
  rowCount: number | null
  rows: ReadonlyArray<{ id: number; tenant_id: string }>
}): { rowCount: number; affected: ReadonlyArray<{ id: number; tenant_id: string }> } => ({
  rowCount: result.rowCount ?? result.rows.length,
  affected: result.rows.map((row) => ({ id: row.id, tenant_id: row.tenant_id }))
})

export const makeAppOrdersService = (pool: Pool): OrdersServiceShape => ({
  findById: (id) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.findById", async () => {
        const result = await pool.query<OrderRow>(
          `SELECT ${ORDER_COLUMNS} FROM orders WHERE tenant_id = $1 AND id = $2`,
          [tenant.value, id]
        )
        return result.rows[0] ?? null
      })
    }),
  list: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.list", async () => {
        const params: Array<string | number> = [tenant.value]
        let cursorCondition = ""
        if (input.cursorId !== null) {
          params.push(input.cursorId)
          cursorCondition = `AND id > $${params.length}`
        }
        params.push(input.limit)
        const result = await pool.query<OrderListRow>(
          `
          SELECT id, tenant_id, order_no, status, amount_cents
          FROM orders
          WHERE tenant_id = $1
          ${cursorCondition}
          ORDER BY id
          LIMIT $${params.length}
          `,
          params
        )
        return result.rows
      })
    }),
  aggregate: (_input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.aggregate", async () => {
        const result = await pool.query<{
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
          WHERE tenant_id = $1
          `,
          [tenant.value]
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
    }),
  joinCustomers: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.joinCustomers", async () => {
        const result = await pool.query<{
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
          WHERE o.tenant_id = $1 AND c.tenant_id = $1
          ORDER BY o.id
          LIMIT $2
          `,
          [tenant.value, input.limit]
        )
        return result.rows.map((row) => ({
          order_id: row.order_id,
          order_tenant: row.order_tenant,
          customer_id: row.customer_id,
          customer_tenant: row.customer_tenant,
          email: row.email
        }))
      })
    }),
  updateById: (id, patch) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.updateById", async () => {
        const result = await pool.query<{ id: number; tenant_id: string }>(
          `
          UPDATE orders
          SET status = $3, amount_cents = $4
          WHERE id = $1 AND tenant_id = $2
          RETURNING id, tenant_id
          `,
          [id, tenant.value, patch.status, patch.amountCents]
        )
        return toMutation(result)
      })
    }),
  deleteById: (id) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.deleteById", async () => {
        const result = await pool.query<{ id: number; tenant_id: string }>(
          "DELETE FROM orders WHERE id = $1 AND tenant_id = $2 RETURNING id, tenant_id",
          [id, tenant.value]
        )
        return toMutation(result)
      })
    }),
  insert: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.insert", async () => {
        const result = await pool.query<OrderRow>(
          `
          INSERT INTO orders (tenant_id, customer_id, order_no, contact_email, status, amount_cents, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, now())
          RETURNING ${ORDER_COLUMNS}
          `,
          [
            tenant.value,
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
    }),
  updateOwnTenant: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.updateOwnTenant", async () => {
        const result = await pool.query<{ id: number; tenant_id: string }>(
          `
          UPDATE orders
          SET status = $3, amount_cents = $4
          WHERE id = $1 AND tenant_id = $2
          RETURNING id, tenant_id
          `,
          [input.id, tenant.value, input.patch.status, input.patch.amountCents]
        )
        return toMutation(result)
      })
    }),
  upsert: (input) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.upsert", async () => {
        const result = await pool.query<{ id: number; tenant_id: string }>(
          `
          INSERT INTO orders (id, tenant_id, customer_id, order_no, contact_email, status, amount_cents, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, now())
          ON CONFLICT (id) DO UPDATE
            SET amount_cents = EXCLUDED.amount_cents, status = EXCLUDED.status
            WHERE orders.tenant_id = $2
          RETURNING id, tenant_id
          `,
          [
            input.id,
            tenant.value,
            input.customerId,
            input.orderNo,
            input.contactEmail,
            input.status,
            input.amountCents
          ]
        )
        return toMutation(result)
      })
    }),
  batchUpdate: (ids, status) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.batchUpdate", async () => {
        const result = await pool.query<{ id: number; tenant_id: string }>(
          `
          UPDATE orders
          SET status = $3
          WHERE id = ANY($2::bigint[]) AND tenant_id = $1
          RETURNING id, tenant_id
          `,
          [tenant.value, ids, status]
        )
        return toMutation(result)
      })
    }),
  batchDelete: (ids) =>
    Effect.gen(function* () {
      const tenant = yield* TenantId
      return yield* tryPg("app.batchDelete", async () => {
        const result = await pool.query<{ id: number; tenant_id: string }>(
          `
          DELETE FROM orders
          WHERE id = ANY($2::bigint[]) AND tenant_id = $1
          RETURNING id, tenant_id
          `,
          [tenant.value, ids]
        )
        return toMutation(result)
      })
    })
})

export const AppOrdersServiceLive = (pool: Pool): Layer.Layer<OrdersService> =>
  Layer.succeed(OrdersService, makeAppOrdersService(pool))

export type OmissionServiceShape = {
  readonly listRecentWithoutTenantFilter: (
    limit: number
  ) => Effect.Effect<ReadonlyArray<OrderRow>, DbError>
}

export class OmissionService extends Context.Service<OmissionService, OmissionServiceShape>()(
  "e2-tenant-isolation/OmissionService"
) {}

export const AppOmissionServiceLive = (pool: Pool): Layer.Layer<OmissionService> =>
  Layer.succeed(OmissionService, {
    listRecentWithoutTenantFilter: (limit) =>
      tryPg("app.omission.listRecentWithoutTenantFilter", async () => {
        const result = await pool.query<OrderRow>(
          `SELECT ${ORDER_COLUMNS} FROM orders ORDER BY id DESC LIMIT $1`,
          [limit]
        )
        return result.rows
      })
  })
