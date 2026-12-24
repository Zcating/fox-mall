import { Effect, Schema } from "effect"
import { SqlError, type SqlClient } from "effect/sql"
import type { CustomerReview, PublicShop, RefundRequest } from "../domain/commerce.ts"
import type { ShippingAddress } from "../domain/orders.ts"
import { PersistenceError, type AppError } from "../domain/errors.ts"
import { CurrentSql } from "./db/Database.ts"
import { mapUniqueViolation } from "./repos/util.ts"

export const withSql = <A>(
  fn: (sql: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError | AppError>
): Effect.Effect<A, AppError> =>
  Effect.gen(function*() {
    const sql = yield* CurrentSql
    if (sql === undefined) {
      return yield* Effect.die("no active database transaction")
    }
    return yield* fn(sql)
  }).pipe(
    Effect.mapError((error) =>
      error instanceof SqlError.SqlError ? new PersistenceError({ message: error.message }) : error
    )
  )

export const withPlatformSql = <A>(
  sql: SqlClient.SqlClient,
  fn: (client: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError | AppError>
): Effect.Effect<A, AppError> =>
  fn(sql).pipe(
    Effect.mapError((error) =>
      error instanceof SqlError.SqlError ? new PersistenceError({ message: error.message }) : error
    )
  )

export interface SellableSkuInfo {
  readonly skuId: string
  readonly tenantId: string
  readonly productId: string
  readonly skuCode: string
  readonly skuName: string
  readonly priceCents: number
  readonly currency: string
  readonly productTitle: string
  readonly available: number
  readonly sellable: boolean
}

const sellableSkuSelect = `
  SELECT s.id, s.tenant_id, s.product_id, s.code, s.name, s.price_cents, s.currency, s.status AS sku_status,
         p.title, p.status AS product_status,
         t.status AS tenant_status, t.kind AS tenant_kind,
         COALESCE((SELECT SUM(i.available) FROM inventory i WHERE i.tenant_id = s.tenant_id AND i.sku_id = s.id), 0)::double precision AS available
  FROM skus s
  JOIN products p ON p.id = s.product_id AND p.tenant_id = s.tenant_id
  JOIN tenants t ON t.id = s.tenant_id
`

const sellableSkuRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  product_id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  price_cents: Schema.Number,
  currency: Schema.String,
  sku_status: Schema.String,
  title: Schema.String,
  product_status: Schema.String,
  tenant_status: Schema.String,
  tenant_kind: Schema.String,
  available: Schema.Number
})

const decodeSellableSkuRow = (row: Record<string, unknown>): SellableSkuInfo => {
  const decoded = Schema.decodeUnknownSync(sellableSkuRowSchema)(row)
  return {
    skuId: decoded.id,
    tenantId: decoded.tenant_id,
    productId: decoded.product_id,
    skuCode: decoded.code,
    skuName: decoded.name,
    priceCents: decoded.price_cents,
    currency: decoded.currency,
    productTitle: decoded.title,
    available: decoded.available,
    sellable:
      decoded.sku_status === "active" &&
      decoded.product_status === "approved" &&
      decoded.tenant_kind === "merchant" &&
      decoded.tenant_status === "active"
  }
}

export const readSku = (
  sql: SqlClient.SqlClient,
  skuId: string
): Effect.Effect<SellableSkuInfo | undefined, AppError> =>
  withPlatformSql(sql, (client) =>
    client
      .unsafe<Record<string, unknown>>(`${sellableSkuSelect} WHERE s.id = $1`, [skuId])
      .pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeSellableSkuRow(rows[0]))))
  )

export const readSkus = (
  sql: SqlClient.SqlClient,
  skuIds: ReadonlyArray<string>
): Effect.Effect<ReadonlyMap<string, SellableSkuInfo>, AppError> =>
  Effect.gen(function*() {
    const result = new Map<string, SellableSkuInfo>()
    for (const skuId of skuIds) {
      const info = yield* readSku(sql, skuId)
      if (info !== undefined) result.set(skuId, info)
    }
    return result
  })

const shopRowSchema = Schema.Struct({
  tenant_id: Schema.String,
  slug: Schema.String,
  name: Schema.String,
  display_name: Schema.String,
  logo_url: Schema.NullOr(Schema.String),
  announcement: Schema.NullOr(Schema.String)
})

export const readShop = (
  sql: SqlClient.SqlClient,
  tenantId: string
): Effect.Effect<PublicShop | undefined, AppError> =>
  withPlatformSql(sql, (client) =>
    client
      .unsafe<Record<string, unknown>>(
        `SELECT t.id AS tenant_id, t.slug, t.name,
                COALESCE(sp.display_name, t.name) AS display_name,
                sp.logo_url, sp.announcement
         FROM tenants t
         LEFT JOIN shop_profiles sp ON sp.tenant_id = t.id
         WHERE t.id = $1`,
        [tenantId]
      )
      .pipe(
        Effect.map((rows) => {
          const row = rows[0]
          if (row === undefined) return undefined
          const decoded = Schema.decodeUnknownSync(shopRowSchema)(row)
          return {
            tenantId: decoded.tenant_id,
            slug: decoded.slug,
            name: decoded.name,
            displayName: decoded.display_name,
            logoUrl: decoded.logo_url,
            announcement: decoded.announcement
          }
        })
      )
  )

const shippingAddressRowSchema = Schema.Struct({
  recipient_name: Schema.String,
  phone: Schema.String,
  province: Schema.String,
  city: Schema.String,
  district: Schema.String,
  detail: Schema.String
})

export const findCheckoutAddress = (
  customerId: string,
  addressId: string
): Effect.Effect<ShippingAddress | undefined, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT recipient_name, phone, province, city, district, detail
         FROM customer_addresses
         WHERE tenant_id = 'platform' AND id = $1 AND customer_id = $2`,
        [addressId, customerId]
      )
      .pipe(
        Effect.map((rows) => {
          const row = rows[0]
          if (row === undefined) return undefined
          const decoded = Schema.decodeUnknownSync(shippingAddressRowSchema)(row)
          return {
            recipientName: decoded.recipient_name,
            phone: decoded.phone,
            province: decoded.province,
            city: decoded.city,
            district: decoded.district,
            detail: decoded.detail
          }
        })
      )
  )

export const deleteCartItem = (cartId: string, skuId: string): Effect.Effect<void, AppError> =>
  withSql((sql) =>
    sql`
      DELETE FROM cart_items
      WHERE tenant_id = 'platform' AND cart_id = ${cartId} AND sku_id = ${skuId}
    `.pipe(Effect.asVoid)
  )

export interface LatestCartRow {
  readonly id: string
  readonly status: "open" | "checked_out"
}

const latestCartRowSchema = Schema.Struct({
  id: Schema.String,
  status: Schema.Literals(["open", "checked_out"])
})

export const findLatestCart = (
  customerId: string
): Effect.Effect<LatestCartRow | undefined, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT id, status FROM carts
         WHERE tenant_id = 'platform' AND customer_id = $1
         ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at_ms DESC, id DESC
         LIMIT 1`,
        [customerId]
      )
      .pipe(
        Effect.map((rows) => {
          const row = rows[0]
          if (row === undefined) return undefined
          const decoded = Schema.decodeUnknownSync(latestCartRowSchema)(row)
          return { id: decoded.id, status: decoded.status }
        })
      )
  )

export interface OrderRef {
  readonly tenantId: string
  readonly orderId: string
}

const orderRefRowSchema = Schema.Struct({
  tenant_id: Schema.String,
  id: Schema.String
})

export const listOrderRefsByCheckoutPrefix = (
  sql: SqlClient.SqlClient,
  customerId: string,
  prefix: string
): Effect.Effect<ReadonlyArray<OrderRef>, AppError> =>
  withPlatformSql(sql, (client) =>
    client
      .unsafe<Record<string, unknown>>(
        `SELECT tenant_id, id FROM orders
         WHERE customer_id = $1 AND left(idempotency_key, length($2::text)) = $3
         ORDER BY created_at_ms ASC, id ASC`,
        [customerId, prefix, prefix]
      )
      .pipe(
        Effect.map((rows) =>
          rows.map((row) => {
            const decoded = Schema.decodeUnknownSync(orderRefRowSchema)(row)
            return { tenantId: decoded.tenant_id, orderId: decoded.id }
          })
        )
      )
  )

const refundRequestColumns = `
  id, tenant_id, order_id, customer_id, amount_cents, reason, status, decision_note, decided_by,
  decided_at_ms::double precision AS decided_at_ms, refund_id, idempotency_key,
  created_at_ms::double precision AS created_at_ms, updated_at_ms::double precision AS updated_at_ms
`

const refundRequestRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  customer_id: Schema.String,
  amount_cents: Schema.Number,
  reason: Schema.String,
  status: Schema.Literals(["pending", "approved", "rejected"]),
  decision_note: Schema.NullOr(Schema.String),
  decided_by: Schema.NullOr(Schema.String),
  decided_at_ms: Schema.NullOr(Schema.Number),
  refund_id: Schema.NullOr(Schema.String),
  idempotency_key: Schema.String,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const decodeRefundRequestRow = (row: Record<string, unknown>): RefundRequest => {
  const decoded = Schema.decodeUnknownSync(refundRequestRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    customerId: decoded.customer_id,
    amountCents: decoded.amount_cents,
    reason: decoded.reason,
    status: decoded.status,
    decisionNote: decoded.decision_note,
    decidedBy: decoded.decided_by,
    decidedAtMs: decoded.decided_at_ms,
    refundId: decoded.refund_id,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

export const findRefundRequestByIdempotency = (
  tenantId: string,
  idempotencyKey: string
): Effect.Effect<RefundRequest | undefined, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT ${refundRequestColumns} FROM refund_requests
         WHERE tenant_id = $1 AND idempotency_key = $2`,
        [tenantId, idempotencyKey]
      )
      .pipe(
        Effect.map((rows) => (rows[0] === undefined ? undefined : decodeRefundRequestRow(rows[0])))
      )
  )

export const listRefundRequestsByOrder = (
  tenantId: string,
  orderId: string
): Effect.Effect<ReadonlyArray<RefundRequest>, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT ${refundRequestColumns} FROM refund_requests
         WHERE tenant_id = $1 AND order_id = $2
         ORDER BY created_at_ms DESC, id DESC`,
        [tenantId, orderId]
      )
      .pipe(Effect.map((rows) => rows.map(decodeRefundRequestRow)))
  )

export const listRefundRequestsByCustomer = (
  tenantId: string,
  customerId: string,
  limit: number
): Effect.Effect<ReadonlyArray<RefundRequest>, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT ${refundRequestColumns} FROM refund_requests
         WHERE tenant_id = $1 AND customer_id = $2
         ORDER BY created_at_ms DESC, id DESC
         LIMIT $3`,
        [tenantId, customerId, limit]
      )
      .pipe(Effect.map((rows) => rows.map(decodeRefundRequestRow)))
  )

export const sumPendingRefundRequests = (
  tenantId: string,
  orderId: string
): Effect.Effect<number, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<{ readonly pending_sum: number }>(
        `SELECT COALESCE(SUM(amount_cents), 0)::double precision AS pending_sum
         FROM refund_requests
         WHERE tenant_id = $1 AND order_id = $2 AND status = 'pending'`,
        [tenantId, orderId]
      )
      .pipe(Effect.map((rows) => rows[0]?.pending_sum ?? 0))
  )

export const insertRefundRequest = (request: RefundRequest): Effect.Effect<void, AppError> =>
  withSql((sql) =>
    mapUniqueViolation(
      sql`
        INSERT INTO refund_requests (
          id, tenant_id, order_id, customer_id, amount_cents, reason, status, decision_note,
          decided_by, decided_at_ms, refund_id, idempotency_key, created_at_ms, updated_at_ms
        ) VALUES (
          ${request.id}, ${request.tenantId}, ${request.orderId}, ${request.customerId},
          ${request.amountCents}, ${request.reason}, ${request.status}, ${request.decisionNote},
          ${request.decidedBy}, ${request.decidedAtMs}, ${request.refundId}, ${request.idempotencyKey},
          ${request.createdAtMs}, ${request.updatedAtMs}
        )
      `.pipe(Effect.asVoid),
      "refund request idempotency key exists"
    )
  )

const customerReviewColumns = `
  id, tenant_id, customer_id, order_id, order_item_id, product_id, merchant_tenant_id,
  rating, content, created_at_ms::double precision AS created_at_ms
`

const customerReviewRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  customer_id: Schema.String,
  order_id: Schema.String,
  order_item_id: Schema.String,
  product_id: Schema.String,
  merchant_tenant_id: Schema.String,
  rating: Schema.Number,
  content: Schema.String,
  created_at_ms: Schema.Number
})

const decodeCustomerReviewRow = (row: Record<string, unknown>): CustomerReview => {
  const decoded = Schema.decodeUnknownSync(customerReviewRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    customerId: decoded.customer_id,
    orderId: decoded.order_id,
    orderItemId: decoded.order_item_id,
    productId: decoded.product_id,
    merchantTenantId: decoded.merchant_tenant_id,
    rating: decoded.rating,
    content: decoded.content,
    createdAtMs: decoded.created_at_ms
  }
}

export const listCustomerReviewsByCustomer = (
  customerId: string
): Effect.Effect<ReadonlyArray<CustomerReview>, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT ${customerReviewColumns} FROM customer_reviews
         WHERE tenant_id = 'platform' AND customer_id = $1
         ORDER BY created_at_ms ASC, id ASC`,
        [customerId]
      )
      .pipe(Effect.map((rows) => rows.map(decodeCustomerReviewRow)))
  )

export const listCustomerReviewsByOrder = (
  customerId: string,
  orderId: string
): Effect.Effect<ReadonlyArray<CustomerReview>, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT ${customerReviewColumns} FROM customer_reviews
         WHERE tenant_id = 'platform' AND customer_id = $1 AND order_id = $2
         ORDER BY created_at_ms ASC, id ASC`,
        [customerId, orderId]
      )
      .pipe(Effect.map((rows) => rows.map(decodeCustomerReviewRow)))
  )
