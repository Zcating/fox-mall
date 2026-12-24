import { Effect } from "effect"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { randomUUID } from "node:crypto"
import { Database } from "./db.ts"
import {
  CreateOrderPayload,
  DbError,
  Order,
  OrderList,
  OrderNotFound,
  OrderParams,
  TenantParams
} from "./domain.ts"

const OrdersGroup = HttpApiGroup.make("orders")
  .add(
    HttpApiEndpoint.post("create", "/orders", {
      payload: CreateOrderPayload,
      success: Order,
      error: DbError
    }),
    HttpApiEndpoint.get("get", "/orders/:id", {
      params: OrderParams,
      success: Order,
      error: [OrderNotFound, DbError]
    }),
    HttpApiEndpoint.get("listByTenant", "/tenants/:tenantId/orders", {
      params: TenantParams,
      success: OrderList,
      error: DbError
    })
  )

export const Api = HttpApi.make("e1-orders-api")
  .add(OrdersGroup)
  .annotateMerge(OpenApi.annotations({ title: "E1 Orders API", version: "0.0.0" }))

export const OrdersHandlers = HttpApiBuilder.group(
  Api,
  "orders",
  Effect.fn(function*(handlers) {
    const database = yield* Database
    return handlers.handleAll({
      create: ({ payload }) =>
        Effect.gen(function*() {
          const id = randomUUID()
          const createdAt = new Date().toISOString()
          yield* database.create({ id, ...payload, createdAt })
          return { id, ...payload, createdAt }
        }),
      get: ({ params }) =>
        Effect.gen(function*() {
          const order = yield* database.findById(params.id)
          if (order === undefined) {
            return yield* new OrderNotFound({ id: params.id })
          }
          return order
        }),
      listByTenant: ({ params }) =>
        Effect.gen(function*() {
          const orders = yield* database.listByTenant(params.tenantId)
          return { orders }
        })
    })
  })
)
