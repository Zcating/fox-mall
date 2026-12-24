import { Context, Effect, Layer } from "effect"
import { asc, eq } from "drizzle-orm"
import { jsonb, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"
import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import { DbError, type Order } from "./domain.ts"

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  amount: integer("amount").notNull(),
  items: jsonb("items").$type<Order["items"]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
})

type OrderRow = typeof orders.$inferSelect

const toOrder = (row: OrderRow): Order => ({
  id: row.id,
  tenantId: row.tenantId,
  amount: row.amount,
  items: row.items,
  createdAt: row.createdAt.toISOString()
})

const tryDb = <A>(message: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => new DbError({ message: `${message}: ${String(cause)}` })
  })

export class Database extends Context.Service<Database, {
  create(input: Order): Effect.Effect<void, DbError>
  findById(id: string): Effect.Effect<Order | undefined, DbError>
  listByTenant(tenantId: string): Effect.Effect<ReadonlyArray<Order>, DbError>
}>()("e1/effect-v4-drizzle/Database") {}

const makePool = () =>
  Effect.tryPromise({
    try: async () => {
      const pool = new Pool({ connectionString: process.env.DATABASE_URL })
      await pool.query(`
        CREATE TABLE IF NOT EXISTS orders (
          id text PRIMARY KEY,
          tenant_id text NOT NULL,
          amount integer NOT NULL,
          items jsonb NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        )
      `)
      await pool.query("CREATE INDEX IF NOT EXISTS orders_tenant_idx ON orders (tenant_id)")
      return pool
    },
    catch: (cause) => new DbError({ message: `init: ${String(cause)}` })
  })

export const DatabaseLive = Layer.effect(Database, Effect.gen(function*() {
  const pool = yield* makePool()
  const db = drizzle(pool)
  const create = (input: Order) =>
    tryDb("insert", async () => {
      await db.insert(orders).values({
        id: input.id,
        tenantId: input.tenantId,
        amount: input.amount,
        items: input.items,
        createdAt: new Date(input.createdAt)
      })
    })
  const findById = (id: string) =>
    tryDb("findById", async () => {
      const rows = await db.select().from(orders).where(eq(orders.id, id)).limit(1)
      const row = rows[0]
      return row === undefined ? undefined : toOrder(row)
    })
  const listByTenant = (tenantId: string) =>
    tryDb("listByTenant", async () => {
      const rows = await db.select().from(orders).where(eq(orders.tenantId, tenantId)).orderBy(asc(orders.createdAt), asc(orders.id))
      return rows.map(toOrder)
    })
  return Database.of({ create, findById, listByTenant })
}))
