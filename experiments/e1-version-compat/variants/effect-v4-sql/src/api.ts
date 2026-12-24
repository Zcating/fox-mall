import { randomUUID } from "node:crypto"
import { Effect, Schema } from "effect"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import {
  CreateOrderPayload,
  Order,
  OrderList,
  OrderNotFound,
  OrderParams,
  TenantParams
} from "./domain.ts"
import { OrderRepo } from "./repo.ts"

const OrdersGroup = HttpApiGroup.make("orders")
  .add(
    HttpApiEndpoint.post("create", "/orders", {
      payload: CreateOrderPayload,
      success: Order
    }),
    HttpApiEndpoint.get("get", "/orders/:id", {
      params: OrderParams,
      success: Order,
      error: OrderNotFound
    }),
    HttpApiEndpoint.get("listByTenant", "/tenants/:tenantId/orders", {
      params: TenantParams,
      success: OrderList
    })
  )

export const Api = HttpApi.make("e1-orders-api")
  .add(OrdersGroup)
  .annotateMerge(OpenApi.annotations({ title: "E1 Orders API", version: "0.0.0" }))

const decodeItems = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Schema.Struct({
  sku: Schema.String,
  qty: Schema.Int
}))))

const toOrder = (row: {
  id: string
  tenantId: string
  amount: number
  items: string
  createdAt: string
}) =>
  decodeItems(row.items).pipe(
    Effect.map((items) => ({
      id: row.id,
      tenantId: row.tenantId,
      amount: row.amount,
      items,
      createdAt: row.createdAt
    }))
  )

export const OrdersHandlers = HttpApiBuilder.group(
  Api,
  "orders",
  Effect.fn(function*(handlers) {
    const repo = yield* OrderRepo
    return handlers.handleAll({
      create: ({ payload }) =>
        Effect.gen(function*() {
          const id = randomUUID()
          yield* repo.create({ id, tenantId: payload.tenantId, amount: payload.amount, items: payload.items })
          return yield* repo.findById(id).pipe(
            Effect.flatMap((row) => row === undefined ? Effect.dieMessage("inserted order missing") : toOrder(row))
          )
        }),
      get: ({ params }) =>
        Effect.gen(function*() {
          const row = yield* repo.findById(params.id)
          if (row === undefined) {
            return yield* new OrderNotFound({ id: params.id })
          }
          return yield* toOrder(row)
        }),
      listByTenant: ({ params }) =>
        Effect.gen(function*() {
          const rows = yield* repo.listByTenant(params.tenantId)
          const orders = yield* Effect.forEach(rows, toOrder)
          return { orders }
        })
    })
  })
)
