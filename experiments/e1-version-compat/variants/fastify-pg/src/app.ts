import swagger from "@fastify/swagger"
import Fastify, { type FastifyInstance } from "fastify"
import { randomUUID } from "node:crypto"
import type { Pool } from "pg"

export interface OrderItem {
  sku: string
  qty: number
}

export interface Order {
  id: string
  tenantId: string
  amount: number
  items: ReadonlyArray<OrderItem>
  createdAt: string
}

interface CreateOrderBody {
  tenantId: string
  amount: number
  items: OrderItem[]
}

interface OrderParams {
  id: string
}

interface TenantParams {
  tenantId: string
}

interface OrderRow {
  id: string
  tenantId: string
  amount: number
  items: ReadonlyArray<OrderItem>
  createdAt: string
}

export const orderItemSchema = {
  type: "object",
  additionalProperties: false,
  required: ["sku", "qty"],
  properties: {
    sku: { type: "string" },
    qty: { type: "integer" }
  }
} as const

const orderSchema = {
  type: "object",
  required: ["id", "tenantId", "amount", "items", "createdAt"],
  properties: {
    id: { type: "string" },
    tenantId: { type: "string" },
    amount: { type: "integer" },
    items: { type: "array", items: orderItemSchema },
    createdAt: { type: "string" }
  }
} as const

const selectColumns = `id, tenant_id AS "tenantId", amount, items, created_at::text AS "createdAt"`

export async function initDb(pool: Pool): Promise<void> {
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
}

export async function buildApp(pool: Pool): Promise<FastifyInstance> {
  const app = Fastify({ logger: false })
  await app.register(swagger, {
    openapi: {
      openapi: "3.0.3",
      info: { title: "E1 Orders API (Fastify)", version: "0.0.0" }
    }
  })

  app.get("/openapi.json", async () => app.swagger())

  app.post<{ Body: CreateOrderBody }>("/orders", {
    schema: {
      body: {
        type: "object",
        additionalProperties: false,
        required: ["tenantId", "amount", "items"],
        properties: {
          tenantId: { type: "string" },
          amount: { type: "integer" },
          items: { type: "array", items: orderItemSchema }
        }
      },
      response: { 200: orderSchema }
    }
  }, async (request) => {
    const id = randomUUID()
    const { tenantId, amount, items } = request.body
    const rows = await pool.query<OrderRow>(
      `INSERT INTO orders (id, tenant_id, amount, items)
       VALUES ($1, $2, $3, $4::jsonb)
       RETURNING ${selectColumns}`,
      [id, tenantId, amount, JSON.stringify(items)]
    )
    return rows.rows[0]
  })

  app.get<{ Params: OrderParams }>("/orders/:id", {
    schema: {
      params: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string" } }
      },
      response: { 200: orderSchema }
    }
  }, async (request, reply) => {
    const rows = await pool.query<OrderRow>(`SELECT ${selectColumns} FROM orders WHERE id = $1`, [request.params.id])
    const row = rows.rows[0]
    if (row === undefined) {
      return reply.code(404).send({ error: "OrderNotFound", id: request.params.id })
    }
    return row
  })

  app.get<{ Params: TenantParams }>("/tenants/:tenantId/orders", {
    schema: {
      params: {
        type: "object",
        required: ["tenantId"],
        properties: { tenantId: { type: "string" } }
      },
      response: {
        200: {
          type: "object",
          required: ["orders"],
          properties: { orders: { type: "array", items: orderSchema } }
        }
      }
    }
  }, async (request) => {
    const rows = await pool.query<OrderRow>(
      `SELECT ${selectColumns} FROM orders WHERE tenant_id = $1 ORDER BY created_at, id`,
      [request.params.tenantId]
    )
    return { orders: rows.rows }
  })

  return app
}
