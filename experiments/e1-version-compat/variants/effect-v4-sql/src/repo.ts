import { PgClient } from "@effect/sql-pg"
import { Context, Effect, Layer, Redacted } from "effect"
import { SqlClient } from "effect/sql"

export class OrderRepo extends Context.Service<OrderRepo, {
  create(input: {
    id: string
    tenantId: string
    amount: number
    items: ReadonlyArray<{ sku: string; qty: number }>
  }): Effect.Effect<void, unknown>
  findById(id: string): Effect.Effect<{
    id: string
    tenantId: string
    amount: number
    items: string
    createdAt: string
  } | undefined, unknown>
  listByTenant(tenantId: string): Effect.Effect<ReadonlyArray<{
    id: string
    tenantId: string
    amount: number
    items: string
    createdAt: string
  }>, unknown>
}>()("e1/effect-v4-sql/OrderRepo") {}

const PgLive = PgClient.layer({
  url: Redacted.make(process.env.DATABASE_URL ?? ""),
  applicationName: "e1-effect-v4-sql"
})

const InitLive = Layer.effectDiscard(
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    yield* sql`
      CREATE TABLE IF NOT EXISTS orders (
        id text PRIMARY KEY,
        tenant_id text NOT NULL,
        amount integer NOT NULL,
        items jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `
    yield* sql`CREATE INDEX IF NOT EXISTS orders_tenant_idx ON orders (tenant_id)`
  })
)

const ReadyLive = Layer.provideMerge(InitLive, PgLive)

export const OrderRepoLive = Layer.effect(
  OrderRepo,
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    const create: OrderRepo["Service"]["create"] = (input) =>
      sql`
        INSERT INTO orders (id, tenant_id, amount, items)
        VALUES (${input.id}, ${input.tenantId}, ${input.amount}, ${JSON.stringify(input.items)}::jsonb)
      `.pipe(Effect.asVoid)
    const findById: OrderRepo["Service"]["findById"] = (id) =>
      sql<{
        id: string
        tenantId: string
        amount: number
        items: string
        createdAt: string
      }>`
        SELECT id, tenant_id AS "tenantId", amount, items::text AS items, created_at::text AS "createdAt"
        FROM orders WHERE id = ${id}
      `.pipe(Effect.map((rows) => rows[0]))
    const listByTenant: OrderRepo["Service"]["listByTenant"] = (tenantId) =>
      sql<{
        id: string
        tenantId: string
        amount: number
        items: string
        createdAt: string
      }>`
        SELECT id, tenant_id AS "tenantId", amount, items::text AS items, created_at::text AS "createdAt"
        FROM orders WHERE tenant_id = ${tenantId} ORDER BY created_at, id
      `
    return OrderRepo.of({ create, findById, listByTenant })
  })
).pipe(Layer.provide(ReadyLive))
