import { Schema } from "effect"

export const OrderItem = Schema.Struct({
  sku: Schema.String,
  qty: Schema.Int
})
export type OrderItem = typeof OrderItem.Type

export const CreateOrderPayload = Schema.Struct({
  tenantId: Schema.String,
  amount: Schema.Int,
  items: Schema.Array(OrderItem)
})
export type CreateOrderPayload = typeof CreateOrderPayload.Type

export const Order = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  amount: Schema.Int,
  items: Schema.Array(OrderItem),
  createdAt: Schema.String
})
export type Order = typeof Order.Type

export const OrderList = Schema.Struct({
  orders: Schema.Array(Order)
})
export type OrderList = typeof OrderList.Type

export const OrderParams = Schema.Struct({
  id: Schema.String
})

export const TenantParams = Schema.Struct({
  tenantId: Schema.String
})

export class OrderNotFound extends Schema.TaggedError<OrderNotFound>()(
  "OrderNotFound",
  { id: Schema.String },
  { httpApiStatus: 404 }
) {}

export class DbError extends Schema.TaggedError<DbError>()(
  "DbError",
  { message: Schema.String },
  { httpApiStatus: 500 }
) {}
