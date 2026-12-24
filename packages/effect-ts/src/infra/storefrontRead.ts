import { randomUUID } from "node:crypto"
import { Clock, Effect, Layer, Schema } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import { TenantTx } from "../application/ports.ts"
import { CustomerProfileService, PublicStorefrontService } from "../application/storefront.ts"
import type {
  CustomerAddress,
  CustomerAddressInput,
  CustomerFavorite,
  CustomerReview,
  CreateReviewInput,
  ProductListQuery,
  StorefrontProductSummary
} from "../domain/commerce.ts"
import type { RequestContext } from "../domain/identity.ts"
import {
  ConflictError,
  NotFoundError,
  PersistenceError,
  PolicyRejectedError,
  ValidationError,
  type AppError
} from "../domain/errors.ts"
import { CurrentSql, PlatformDb } from "./db/Database.ts"
import { mapUniqueViolation } from "./repos/util.ts"
import {
  loadActivityDetail,
  loadActivityList,
  loadCategories,
  loadProductDetail,
  loadProductList,
  loadShopDetail,
  loadShopList,
  loadStorefrontHome,
  loadVisibleProductSummariesByIds
} from "./storefrontReadSql.ts"

const withSql = <A>(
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
      error instanceof SqlError.SqlError
        ? new PersistenceError({ message: error.message })
        : error
    )
  )

const makeRunRead = (sql: SqlClient.SqlClient) => {
  return <A>(effect: Effect.Effect<A, AppError>): Effect.Effect<A, AppError> =>
    sql
      .withTransaction(
        Effect.gen(function*() {
          yield* sql.unsafe("SET TRANSACTION READ ONLY")
          return yield* Effect.provideService(effect, CurrentSql, sql)
        })
      )
      .pipe(
        Effect.mapError((error) =>
          error instanceof SqlError.SqlError
            ? new PersistenceError({ message: error.message })
            : error
        )
      )
}

export const PublicStorefrontLive: Layer.Layer<PublicStorefrontService, never, PlatformDb> = Layer.effect(
  PublicStorefrontService,
  Effect.gen(function*() {
    const db = yield* PlatformDb
    const runRead = makeRunRead(db.sql)

    const home = Effect.fn("PublicStorefront.home")(function*() {
      const nowMs = yield* Clock.currentTimeMillis
      return yield* runRead(loadStorefrontHome(nowMs))
    })

    const categories = Effect.fn("PublicStorefront.categories")(function*() {
      return yield* runRead(loadCategories())
    })

    const listProducts = Effect.fn("PublicStorefront.listProducts")(function*(query: ProductListQuery) {
      return yield* runRead(loadProductList(query))
    })

    const getProduct = Effect.fn("PublicStorefront.getProduct")(function*(
      productId: string,
      page: number,
      pageSize: number
    ) {
      return yield* runRead(loadProductDetail(productId, page, pageSize))
    })

    const listShops = Effect.fn("PublicStorefront.listShops")(function*() {
      return yield* runRead(loadShopList())
    })

    const getShop = Effect.fn("PublicStorefront.getShop")(function*(slug: string) {
      return yield* runRead(loadShopDetail(slug))
    })

    const listActivities = Effect.fn("PublicStorefront.listActivities")(function*() {
      const nowMs = yield* Clock.currentTimeMillis
      return yield* runRead(loadActivityList(nowMs))
    })

    const getActivity = Effect.fn("PublicStorefront.getActivity")(function*(id: string) {
      const nowMs = yield* Clock.currentTimeMillis
      return yield* runRead(loadActivityDetail(id, nowMs))
    })

    return PublicStorefrontService.of({
      home,
      categories,
      listProducts,
      getProduct,
      listShops,
      getShop,
      listActivities,
      getActivity
    })
  })
)

const ADDRESS_COLUMNS = `
  id, tenant_id, customer_id, recipient_name, phone, province, city, district, detail, is_default,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

const addressRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  customer_id: Schema.String,
  recipient_name: Schema.String,
  phone: Schema.String,
  province: Schema.String,
  city: Schema.String,
  district: Schema.String,
  detail: Schema.String,
  is_default: Schema.Boolean,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const decodeAddressRow = (row: unknown): CustomerAddress => {
  const decoded = Schema.decodeUnknownSync(addressRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    customerId: decoded.customer_id,
    recipientName: decoded.recipient_name,
    phone: decoded.phone,
    province: decoded.province,
    city: decoded.city,
    district: decoded.district,
    detail: decoded.detail,
    isDefault: decoded.is_default,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const findAddress = (
  customerId: string,
  id: string,
  lock: boolean
): Effect.Effect<CustomerAddress | undefined, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT ${ADDRESS_COLUMNS}
         FROM customer_addresses
         WHERE tenant_id = 'platform' AND customer_id = $1 AND id = $2${lock ? " FOR UPDATE" : ""}`,
        [customerId, id]
      )
      .pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeAddressRow(rows[0]))))
  )

const listAddressRows = (customerId: string): Effect.Effect<ReadonlyArray<CustomerAddress>, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<Record<string, unknown>>(
        `SELECT ${ADDRESS_COLUMNS}
         FROM customer_addresses
         WHERE tenant_id = 'platform' AND customer_id = $1
         ORDER BY is_default DESC, created_at_ms DESC, id ASC`,
        [customerId]
      )
      .pipe(Effect.map((rows) => rows.map(decodeAddressRow)))
  )

const FAVORITE_COLUMNS = `
  id, tenant_id, customer_id, product_id,
  created_at_ms::double precision AS created_at_ms
`

const favoriteRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  customer_id: Schema.String,
  product_id: Schema.String,
  created_at_ms: Schema.Number
})

const decodeFavoriteRow = (row: unknown): CustomerFavorite => {
  const decoded = Schema.decodeUnknownSync(favoriteRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    customerId: decoded.customer_id,
    productId: decoded.product_id,
    createdAtMs: decoded.created_at_ms
  }
}

interface ValidatedAddressInput {
  readonly recipientName: string
  readonly phone: string
  readonly province: string
  readonly city: string
  readonly district: string
  readonly detail: string
  readonly isDefault: boolean
}

const trimmedRequired = (value: string, field: string): Effect.Effect<string, ValidationError> => {
  const trimmed = value.trim()
  return trimmed.length === 0
    ? Effect.fail(new ValidationError({ message: `${field} is required` }))
    : Effect.succeed(trimmed)
}

const validateAddressInput = (
  input: CustomerAddressInput
): Effect.Effect<ValidatedAddressInput, ValidationError> =>
  Effect.gen(function*() {
    const recipientName = yield* trimmedRequired(input.recipientName, "recipientName")
    const phone = yield* trimmedRequired(input.phone, "phone")
    const province = yield* trimmedRequired(input.province, "province")
    const city = yield* trimmedRequired(input.city, "city")
    const district = yield* trimmedRequired(input.district, "district")
    const detail = yield* trimmedRequired(input.detail, "detail")
    return { recipientName, phone, province, city, district, detail, isDefault: input.isDefault }
  })

export const CustomerProfileLive: Layer.Layer<
  CustomerProfileService,
  never,
  PlatformDb | TenantTx | AuditService
> = Layer.effect(
  CustomerProfileService,
  Effect.gen(function*() {
    const db = yield* PlatformDb
    const tenantTx = yield* TenantTx
    const audit = yield* AuditService
    const runRead = makeRunRead(db.sql)

    const listAddresses: CustomerProfileService["Service"]["listAddresses"] = Effect.fn(
      "CustomerProfile.listAddresses"
    )(function*(ctx: RequestContext) {
      yield* authorize(audit, ctx, "customer.profile", {
        action: "customer.address_list",
        objectType: "customer_address",
        objectId: "list"
      })
      return yield* tenantTx.run("platform", listAddressRows(ctx.actor.userId))
    })

    const createAddress: CustomerProfileService["Service"]["createAddress"] = Effect.fn(
      "CustomerProfile.createAddress"
    )(function*(ctx: RequestContext, input: CustomerAddressInput) {
      yield* authorize(audit, ctx, "customer.profile", {
        action: "customer.address_create",
        objectType: "customer_address",
        objectId: "new"
      })
      const valid = yield* validateAddressInput(input)
      return yield* tenantTx.run(
        "platform",
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const id = randomUUID()
          const customerId = ctx.actor.userId
          const existingCount = yield* withSql((sql) =>
            sql
              .unsafe<{ readonly count: number }>(
                `SELECT COUNT(*)::int AS count
                 FROM customer_addresses
                 WHERE tenant_id = 'platform' AND customer_id = $1`,
                [customerId]
              )
              .pipe(Effect.map((rows) => rows[0]?.count ?? 0))
          )
          const isDefault = valid.isDefault || existingCount === 0
          if (isDefault) {
            yield* withSql((sql) =>
              sql`
                UPDATE customer_addresses
                SET is_default = false, updated_at_ms = ${nowMs}
                WHERE tenant_id = 'platform' AND customer_id = ${customerId} AND is_default = true
              `.pipe(Effect.asVoid)
            )
          }
          yield* withSql((sql) =>
            sql`
              INSERT INTO customer_addresses (
                id, tenant_id, customer_id, recipient_name, phone, province, city, district, detail,
                is_default, created_at_ms, updated_at_ms
              ) VALUES (
                ${id}, 'platform', ${customerId}, ${valid.recipientName}, ${valid.phone},
                ${valid.province}, ${valid.city}, ${valid.district}, ${valid.detail},
                ${isDefault}, ${nowMs}, ${nowMs}
              )
            `.pipe(Effect.asVoid)
          )
          yield* audit.recordFor(ctx, {
            tenantId: "platform",
            action: "customer.address_create",
            objectType: "customer_address",
            objectId: id,
            result: "success",
            details: { isDefault }
          })
          return {
            id,
            tenantId: "platform",
            customerId,
            recipientName: valid.recipientName,
            phone: valid.phone,
            province: valid.province,
            city: valid.city,
            district: valid.district,
            detail: valid.detail,
            isDefault,
            createdAtMs: nowMs,
            updatedAtMs: nowMs
          }
        })
      )
    })

    const updateAddress: CustomerProfileService["Service"]["updateAddress"] = Effect.fn(
      "CustomerProfile.updateAddress"
    )(function*(ctx: RequestContext, id: string, input: CustomerAddressInput) {
      yield* authorize(audit, ctx, "customer.profile", {
        action: "customer.address_update",
        objectType: "customer_address",
        objectId: id
      })
      const valid = yield* validateAddressInput(input)
      return yield* tenantTx.run(
        "platform",
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const customerId = ctx.actor.userId
          const current = yield* findAddress(customerId, id, true)
          if (current === undefined) {
            return yield* new NotFoundError({ resource: "customer_address", id })
          }
          if (current.isDefault && !valid.isDefault) {
            return yield* new ValidationError({
              message: "default address cannot be unset; set another address as default"
            })
          }
          if (valid.isDefault && !current.isDefault) {
            yield* withSql((sql) =>
              sql`
                UPDATE customer_addresses
                SET is_default = false, updated_at_ms = ${nowMs}
                WHERE tenant_id = 'platform' AND customer_id = ${customerId}
                  AND is_default = true AND id <> ${id}
              `.pipe(Effect.asVoid)
            )
          }
          yield* withSql((sql) =>
            sql`
              UPDATE customer_addresses
              SET recipient_name = ${valid.recipientName}, phone = ${valid.phone},
                  province = ${valid.province}, city = ${valid.city}, district = ${valid.district},
                  detail = ${valid.detail}, is_default = ${valid.isDefault}, updated_at_ms = ${nowMs}
              WHERE tenant_id = 'platform' AND customer_id = ${customerId} AND id = ${id}
            `.pipe(Effect.asVoid)
          )
          yield* audit.recordFor(ctx, {
            tenantId: "platform",
            action: "customer.address_update",
            objectType: "customer_address",
            objectId: id,
            result: "success",
            details: { isDefault: valid.isDefault }
          })
          return {
            ...current,
            recipientName: valid.recipientName,
            phone: valid.phone,
            province: valid.province,
            city: valid.city,
            district: valid.district,
            detail: valid.detail,
            isDefault: valid.isDefault,
            updatedAtMs: nowMs
          }
        })
      )
    })

    const deleteAddress: CustomerProfileService["Service"]["deleteAddress"] = Effect.fn(
      "CustomerProfile.deleteAddress"
    )(function*(ctx: RequestContext, id: string) {
      yield* authorize(audit, ctx, "customer.profile", {
        action: "customer.address_delete",
        objectType: "customer_address",
        objectId: id
      })
      return yield* tenantTx.run(
        "platform",
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const customerId = ctx.actor.userId
          const current = yield* findAddress(customerId, id, true)
          if (current === undefined) {
            return yield* new NotFoundError({ resource: "customer_address", id })
          }
          yield* withSql((sql) =>
            sql`
              DELETE FROM customer_addresses
              WHERE tenant_id = 'platform' AND customer_id = ${customerId} AND id = ${id}
            `.pipe(Effect.asVoid)
          )
          let promotedId: string | null = null
          if (current.isDefault) {
            const nextRows = yield* withSql((sql) =>
              sql.unsafe<{ readonly id: string }>(
                `SELECT id
                 FROM customer_addresses
                 WHERE tenant_id = 'platform' AND customer_id = $1
                 ORDER BY created_at_ms ASC, id ASC
                 LIMIT 1
                 FOR UPDATE`,
                [customerId]
              )
            )
            const next = nextRows[0]
            if (next !== undefined) {
              promotedId = next.id
              yield* withSql((sql) =>
                sql`
                  UPDATE customer_addresses
                  SET is_default = true, updated_at_ms = ${nowMs}
                  WHERE tenant_id = 'platform' AND customer_id = ${customerId} AND id = ${next.id}
                `.pipe(Effect.asVoid)
              )
            }
          }
          yield* audit.recordFor(ctx, {
            tenantId: "platform",
            action: "customer.address_delete",
            objectType: "customer_address",
            objectId: id,
            result: "success",
            details: { wasDefault: current.isDefault, promotedId }
          })
          return
        })
      )
    })

    const setDefaultAddress: CustomerProfileService["Service"]["setDefaultAddress"] = Effect.fn(
      "CustomerProfile.setDefaultAddress"
    )(function*(ctx: RequestContext, id: string) {
      yield* authorize(audit, ctx, "customer.profile", {
        action: "customer.address_set_default",
        objectType: "customer_address",
        objectId: id
      })
      return yield* tenantTx.run(
        "platform",
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const customerId = ctx.actor.userId
          const current = yield* findAddress(customerId, id, true)
          if (current === undefined) {
            return yield* new NotFoundError({ resource: "customer_address", id })
          }
          yield* withSql((sql) =>
            sql`
              UPDATE customer_addresses
              SET is_default = false, updated_at_ms = ${nowMs}
              WHERE tenant_id = 'platform' AND customer_id = ${customerId}
                AND is_default = true AND id <> ${id}
            `.pipe(Effect.asVoid)
          )
          yield* withSql((sql) =>
            sql`
              UPDATE customer_addresses
              SET is_default = true, updated_at_ms = ${nowMs}
              WHERE tenant_id = 'platform' AND customer_id = ${customerId} AND id = ${id}
            `.pipe(Effect.asVoid)
          )
          yield* audit.recordFor(ctx, {
            tenantId: "platform",
            action: "customer.address_set_default",
            objectType: "customer_address",
            objectId: id,
            result: "success",
            details: {}
          })
          return { ...current, isDefault: true, updatedAtMs: nowMs }
        })
      )
    })

    const listFavorites: CustomerProfileService["Service"]["listFavorites"] = Effect.fn(
      "CustomerProfile.listFavorites"
    )(function*(ctx: RequestContext) {
      yield* authorize(audit, ctx, "customer.profile", {
        action: "customer.favorite_list",
        objectType: "customer_favorite",
        objectId: "list"
      })
      const productIds = yield* tenantTx.run(
        "platform",
        withSql((sql) =>
          sql
            .unsafe<{ readonly product_id: string }>(
              `SELECT product_id
               FROM customer_favorites
               WHERE tenant_id = 'platform' AND customer_id = $1
               ORDER BY created_at_ms DESC, id ASC`,
              [ctx.actor.userId]
            )
            .pipe(Effect.map((rows) => rows.map((row) => row.product_id)))
        )
      )
      if (productIds.length === 0) return []
      const summaries = yield* runRead(loadVisibleProductSummariesByIds(productIds))
      const favorites: Array<StorefrontProductSummary> = []
      for (const productId of productIds) {
        const summary = summaries.get(productId)
        if (summary !== undefined) favorites.push(summary)
      }
      return favorites
    })

    const addFavorite: CustomerProfileService["Service"]["addFavorite"] = Effect.fn(
      "CustomerProfile.addFavorite"
    )(function*(ctx: RequestContext, productId: string) {
      yield* authorize(audit, ctx, "customer.profile", {
        action: "customer.favorite_add",
        objectType: "customer_favorite",
        objectId: productId
      })
      const trimmedProductId = productId.trim()
      if (trimmedProductId.length === 0) {
        return yield* new ValidationError({ message: "productId is required" })
      }
      const visible = yield* runRead(loadVisibleProductSummariesByIds([trimmedProductId]))
      if (!visible.has(trimmedProductId)) {
        return yield* new NotFoundError({ resource: "product", id: trimmedProductId })
      }
      return yield* tenantTx.run(
        "platform",
        Effect.gen(function*() {
          const nowMs = yield* Clock.currentTimeMillis
          const id = randomUUID()
          const customerId = ctx.actor.userId
          const inserted = yield* withSql((sql) =>
            sql<{ readonly id: string }>`
              INSERT INTO customer_favorites (id, tenant_id, customer_id, product_id, created_at_ms)
              VALUES (${id}, 'platform', ${customerId}, ${trimmedProductId}, ${nowMs})
              ON CONFLICT (tenant_id, customer_id, product_id) DO NOTHING
              RETURNING id
            `
          )
          const favorite = yield* withSql((sql) =>
            sql
              .unsafe<Record<string, unknown>>(
                `SELECT ${FAVORITE_COLUMNS}
                 FROM customer_favorites
                 WHERE tenant_id = 'platform' AND customer_id = $1 AND product_id = $2`,
                [customerId, trimmedProductId]
              )
              .pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeFavoriteRow(rows[0]))))
          )
          if (favorite === undefined) {
            return yield* new PersistenceError({ message: "favorite could not be loaded after insert" })
          }
          if (inserted.length > 0) {
            yield* audit.recordFor(ctx, {
              tenantId: "platform",
              action: "customer.favorite_add",
              objectType: "customer_favorite",
              objectId: favorite.id,
              result: "success",
              details: { productId: trimmedProductId }
            })
          }
          return favorite
        })
      )
    })

    const removeFavorite: CustomerProfileService["Service"]["removeFavorite"] = Effect.fn(
      "CustomerProfile.removeFavorite"
    )(function*(ctx: RequestContext, productId: string) {
      yield* authorize(audit, ctx, "customer.profile", {
        action: "customer.favorite_remove",
        objectType: "customer_favorite",
        objectId: productId
      })
      const trimmedProductId = productId.trim()
      if (trimmedProductId.length === 0) {
        return yield* new ValidationError({ message: "productId is required" })
      }
      return yield* tenantTx.run(
        "platform",
        Effect.gen(function*() {
          const removed = yield* withSql((sql) =>
            sql<{ readonly id: string }>`
              DELETE FROM customer_favorites
              WHERE tenant_id = 'platform' AND customer_id = ${ctx.actor.userId}
                AND product_id = ${trimmedProductId}
              RETURNING id
            `
          )
          yield* audit.recordFor(ctx, {
            tenantId: "platform",
            action: "customer.favorite_remove",
            objectType: "customer_favorite",
            objectId: removed[0]?.id ?? trimmedProductId,
            result: "success",
            details: { productId: trimmedProductId, removed: removed.length > 0 }
          })
          return
        })
      )
    })

    const createReview: CustomerProfileService["Service"]["createReview"] = Effect.fn(
      "CustomerProfile.createReview"
    )(function*(
      ctx: RequestContext,
      tenantId: string,
      orderId: string,
      itemId: string,
      input: CreateReviewInput
    ) {
      yield* authorize(audit, ctx, "customer.profile", {
        action: "customer.review_create",
        objectType: "order_item",
        objectId: itemId
      })
      if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
        return yield* new ValidationError({ message: "rating must be an integer between 1 and 5" })
      }
      const content = input.content.trim()
      if (content.length === 0) {
        return yield* new ValidationError({ message: "content is required" })
      }
      const merchantTenantId = tenantId.trim()
      if (merchantTenantId.length === 0 || merchantTenantId === "platform") {
        return yield* new ValidationError({ message: "tenantId must reference a merchant tenant" })
      }

      const orderContext = yield* tenantTx.run(
        merchantTenantId,
        Effect.gen(function*() {
          const orderRows = yield* withSql((sql) =>
            sql.unsafe<{ readonly customer_id: string; readonly status: string }>(
              `SELECT customer_id, status
               FROM orders
               WHERE tenant_id = $1 AND id = $2`,
              [merchantTenantId, orderId]
            )
          )
          const order = orderRows[0]
          if (order === undefined || order.customer_id !== ctx.actor.userId) {
            return yield* new NotFoundError({ resource: "order", id: orderId })
          }
          const itemRows = yield* withSql((sql) =>
            sql.unsafe<{ readonly sku_id: string }>(
              `SELECT sku_id
               FROM order_items
               WHERE tenant_id = $1 AND order_id = $2 AND id = $3`,
              [merchantTenantId, orderId, itemId]
            )
          )
          const item = itemRows[0]
          if (item === undefined) {
            return yield* new NotFoundError({ resource: "order_item", id: itemId })
          }
          if (order.status !== "completed") {
            return yield* new PolicyRejectedError({
              code: "order_not_completed",
              message: `order must be completed before a review can be created (status: ${order.status})`
            })
          }
          const skuRows = yield* withSql((sql) =>
            sql.unsafe<{ readonly product_id: string }>(
              `SELECT product_id
               FROM skus
               WHERE tenant_id = $1 AND id = $2`,
              [merchantTenantId, item.sku_id]
            )
          )
          const sku = skuRows[0]
          if (sku === undefined) {
            return yield* new PersistenceError({
              message: `order item ${itemId} references missing sku ${item.sku_id}`
            })
          }
          return { productId: sku.product_id }
        })
      )

      const nowMs = yield* Clock.currentTimeMillis
      const reviewId = randomUUID()
      const review: CustomerReview = {
        id: reviewId,
        tenantId: "platform",
        customerId: ctx.actor.userId,
        orderId,
        orderItemId: itemId,
        productId: orderContext.productId,
        merchantTenantId,
        rating: input.rating,
        content,
        createdAtMs: nowMs
      }

      return yield* tenantTx.run(
        "platform",
        Effect.gen(function*() {
          const existingRows = yield* withSql((sql) =>
            sql.unsafe<{ readonly id: string }>(
              `SELECT id
               FROM customer_reviews
               WHERE tenant_id = 'platform' AND order_item_id = $1`,
              [itemId]
            )
          )
          if (existingRows.length > 0) {
            return yield* new ConflictError({ message: "review already exists for this order item" })
          }
          yield* withSql((sql) =>
            mapUniqueViolation(
              sql`
                INSERT INTO customer_reviews (
                  id, tenant_id, customer_id, order_id, order_item_id, product_id,
                  merchant_tenant_id, rating, content, created_at_ms
                ) VALUES (
                  ${reviewId}, 'platform', ${ctx.actor.userId}, ${orderId}, ${itemId},
                  ${orderContext.productId}, ${merchantTenantId}, ${input.rating}, ${content}, ${nowMs}
                )
              `.pipe(Effect.asVoid),
              "review already exists for this order item"
            )
          )
          yield* audit.recordFor(ctx, {
            tenantId: "platform",
            action: "customer.review_create",
            objectType: "customer_review",
            objectId: reviewId,
            result: "success",
            details: {
              orderId,
              orderItemId: itemId,
              productId: orderContext.productId,
              merchantTenantId,
              rating: input.rating
            }
          })
          return review
        })
      )
    })

    return CustomerProfileService.of({
      listAddresses,
      createAddress,
      updateAddress,
      deleteAddress,
      setDefaultAddress,
      listFavorites,
      addFavorite,
      removeFavorite,
      createReview
    })
  })
)
