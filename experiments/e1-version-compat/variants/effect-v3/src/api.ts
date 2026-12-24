import {
  HttpApi,
  HttpApiBuilder,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema,
  OpenApi
} from "@effect/platform"
import { SqlClient } from "@effect/sql"
import { Effect, Schema } from "effect"
import { randomUUID } from "node:crypto"
import {
  CreateOrderPayload,
  Order,
  OrderList,
  OrderItem,
  OrderNotFound
} from "./domain.ts"

const createEndpoint = HttpApiEndpoint.post("create", "/orders")
  .setPayload(CreateOrderPayload)
  .addSuccess(Order)

const getEndpoint = HttpApiEndpoint.get("get")`/orders/${HttpApiSchema.param("id", Schema.String)}`
  .addSuccess(Order)
  .addError(OrderNotFound, { status: 404 })

const listEndpoint = HttpApiEndpoint.get("listByTenant")`/tenants/${HttpApiSchema.param("tenantId", Schema.String)}/orders`
  .addSuccess(OrderList)

const OrdersGroup = HttpApiGroup.make("orders")
  .add(createEndpoint)
  .add(getEndpoint)
  .add(listEndpoint)
  .annotate(OpenApi.Title, "Orders")

export const Api = HttpApi.make("e1-orders-api")
  .add(OrdersGroup)
  .annotate(OpenApi.Title, "E1 Orders API (Effect v3)")
  .annotate(OpenApi.Version, "0.0.0")

interface OrderRow {
  id: string
  tenantId: string
  amount: number
  items: string
  createdAt: string
}

const selectColumns = `id, tenant_id AS "tenantId", amount, items::text AS items, created_at::text AS "createdAt"`
const decodeItems = Schema.decodeUnknown(Schema.parseJson(Schema.Array(OrderItem)))

const toOrder = (row: OrderRow) =>
  decodeItems(row.items).pipe(
    Effect.orDie,
    Effect.map((items) => ({
      id: row.id,
      tenantId: row.tenantId,
      amount: row.amount,
      items,
      createdAt: row.createdAt
    }))
  )

export const OrdersLive = HttpApiBuilder.group(
  Api,
  "orders",
  (handlers) =>
    handlers
      .handle("create", ({ payload }) =>
        Effect.gen(function*() {
          const sql = yield* SqlClient.SqlClient
          const id = randomUUID()
          yield* sql`
            INSERT INTO orders (id, tenant_id, amount, items)
            VALUES (${id}, ${payload.tenantId}, ${payload.amount}, ${JSON.stringify(payload.items)}::jsonb)
          `
          const rows = yield* sql<OrderRow>`SELECT ${sql.literal(selectColumns)} FROM orders WHERE id = ${id}`
          const row = rows[0]
          if (row === undefined) {
            return yield* Effect.dieMessage("inserted order missing")
          }
          return yield* toOrder(row)
        })
      )
      .handle("get", ({ path }) =>
        Effect.gen(function*() {
          const sql = yield* SqlClient.SqlClient
          const rows = yield* sql<OrderRow>`SELECT ${sql.literal(selectColumns)} FROM orders WHERE id = ${path.id}`
          const row = rows[0]
          if (row === undefined) {
            return yield* new OrderNotFound({ id: path.id })
          }
          return yield* toOrder(row)
        })
      )
      .handle("listByTenant", ({ path }) =>
        Effect.gen(function*() {
          const sql = yield* SqlClient.SqlClient
          const rows = yield* sql<OrderRow>`
            SELECT ${sql.literal(selectColumns)} FROM orders
            WHERE tenant_id = ${path.tenantId} ORDER BY created_at, id
          `
          const orders = yield* Effect.forEach(rows, toOrder)
          return { orders }
        })
      )
)
