import { Effect, Layer, Schema } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import { CurrentSql } from "../db/Database.ts"
import type { AppError } from "../../domain/errors.ts"
import { PersistenceError } from "../../domain/errors.ts"
import {
  InventoryMovementType,
  ProductStatus,
  type InventoryLevel,
  type InventoryMovement,
  type InventoryReservation,
  type Product,
  type Sku
} from "../../domain/catalog.ts"
import { CatalogRepo, InventoryRepo } from "../../application/ports.ts"
import { mapUniqueViolation } from "./util.ts"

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

const productRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  title: Schema.String,
  description: Schema.String,
  status: ProductStatus,
  review_note: Schema.NullOr(Schema.String),
  category_id: Schema.NullOr(Schema.String),
  category_slug: Schema.NullOr(Schema.String),
  category_name: Schema.NullOr(Schema.String),
  idempotency_key: Schema.String,
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const decodeProductRow = (row: unknown): Product => {
  const decoded = Schema.decodeUnknownSync(productRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    title: decoded.title,
    description: decoded.description,
    status: decoded.status,
    reviewNote: decoded.review_note,
    categoryId: decoded.category_id,
    category:
      decoded.category_id === null ||
      decoded.category_slug === null ||
      decoded.category_name === null
        ? null
        : { id: decoded.category_id, slug: decoded.category_slug, name: decoded.category_name },
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const productColumns = `
  p.id, p.tenant_id, p.title, p.description, p.status, p.review_note, p.category_id,
  c.slug AS category_slug, c.name AS category_name,
  p.idempotency_key,
  p.created_at_ms::double precision AS created_at_ms,
  p.updated_at_ms::double precision AS updated_at_ms
`

const productFrom = `
  products p LEFT JOIN categories c ON c.id = p.category_id
`

const skuRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  product_id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  price_cents: Schema.Number,
  currency: Schema.String,
  status: Schema.Literals(["active", "inactive"]),
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const decodeSkuRow = (row: unknown): Sku => {
  const decoded = Schema.decodeUnknownSync(skuRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    productId: decoded.product_id,
    code: decoded.code,
    name: decoded.name,
    priceCents: decoded.price_cents,
    currency: decoded.currency,
    status: decoded.status,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const skuColumns = `
  id, tenant_id, product_id, code, name, price_cents, currency, status,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

export const CatalogRepoLive = Layer.effect(
  CatalogRepo,
  Effect.gen(function*() {
    const insertProduct: CatalogRepo["Service"]["insertProduct"] = (product) =>
      withSql((sql) =>
        sql`
          INSERT INTO products (
            id, tenant_id, title, description, status, review_note, category_id,
            idempotency_key, created_at_ms, updated_at_ms
          ) VALUES (
            ${product.id}, ${product.tenantId}, ${product.title}, ${product.description}, ${product.status},
            ${product.reviewNote}, ${product.categoryId}, ${product.idempotencyKey},
            ${product.createdAtMs}, ${product.updatedAtMs}
          )
        `.pipe(Effect.asVoid)
      )

    const findProduct: CatalogRepo["Service"]["findProduct"] = (tenantId, id) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${productColumns} FROM ${productFrom} WHERE p.tenant_id = $1 AND p.id = $2`,
          [tenantId, id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeProductRow(rows[0]))))
      )

    const findProductGlobal: CatalogRepo["Service"]["findProductGlobal"] = (id) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${productColumns} FROM ${productFrom} WHERE p.id = $1`,
          [id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeProductRow(rows[0]))))
      )

    const findProductByIdempotency: CatalogRepo["Service"]["findProductByIdempotency"] = (tenantId, key) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${productColumns} FROM ${productFrom} WHERE p.tenant_id = $1 AND p.idempotency_key = $2`,
          [tenantId, key]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeProductRow(rows[0]))))
      )

    const listProducts: CatalogRepo["Service"]["listProducts"] = (tenantId, status) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${productColumns} FROM ${productFrom}
           WHERE p.tenant_id = $1 AND ($2::text IS NULL OR p.status = $2)
           ORDER BY p.created_at_ms ASC, p.id ASC`,
          [tenantId, status ?? null]
        ).pipe(Effect.map((rows) => rows.map(decodeProductRow)))
      )

    const listAllProducts: CatalogRepo["Service"]["listAllProducts"] = (status) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${productColumns} FROM ${productFrom}
           WHERE ($1::text IS NULL OR p.status = $1)
           ORDER BY p.created_at_ms ASC, p.id ASC`,
          [status ?? null]
        ).pipe(Effect.map((rows) => rows.map(decodeProductRow)))
      )

    const updateProduct: CatalogRepo["Service"]["updateProduct"] = (tenantId, id, patch) =>
      withSql((sql) =>
        sql`
          UPDATE products
          SET status = ${patch.status}, review_note = ${patch.reviewNote}, updated_at_ms = ${patch.updatedAtMs}
          WHERE tenant_id = ${tenantId} AND id = ${id}
        `.pipe(Effect.asVoid)
      )

    const updateProductDetails: CatalogRepo["Service"]["updateProductDetails"] = (tenantId, id, patch) =>
      withSql((sql) =>
        sql`
          UPDATE products
          SET title = COALESCE(${patch.title ?? null}, title),
              description = COALESCE(${patch.description ?? null}, description),
              category_id = COALESCE(${patch.categoryId ?? null}, category_id),
              updated_at_ms = ${patch.updatedAtMs}
          WHERE tenant_id = ${tenantId} AND id = ${id}
        `.pipe(Effect.asVoid)
      )

    const insertSku: CatalogRepo["Service"]["insertSku"] = (sku) =>
      withSql((sql) =>
        mapUniqueViolation(
          sql`
            INSERT INTO skus (
              id, tenant_id, product_id, code, name, price_cents, currency, status, created_at_ms, updated_at_ms
            ) VALUES (
              ${sku.id}, ${sku.tenantId}, ${sku.productId}, ${sku.code}, ${sku.name}, ${sku.priceCents},
              ${sku.currency}, ${sku.status}, ${sku.createdAtMs}, ${sku.updatedAtMs}
            )
          `.pipe(Effect.asVoid),
          "sku code exists"
        )
      )

    const findSku: CatalogRepo["Service"]["findSku"] = (tenantId, id) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${skuColumns} FROM skus WHERE tenant_id = $1 AND id = $2`,
          [tenantId, id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeSkuRow(rows[0]))))
      )

    const findSkuByCode: CatalogRepo["Service"]["findSkuByCode"] = (tenantId, code) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${skuColumns} FROM skus WHERE tenant_id = $1 AND code = $2`,
          [tenantId, code]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeSkuRow(rows[0]))))
      )

    const listSkus: CatalogRepo["Service"]["listSkus"] = (tenantId, productId) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${skuColumns} FROM skus
           WHERE tenant_id = $1 AND ($2::text IS NULL OR product_id = $2)
           ORDER BY created_at_ms ASC, id ASC`,
          [tenantId, productId ?? null]
        ).pipe(Effect.map((rows) => rows.map(decodeSkuRow)))
      )

    const listAllSkus: CatalogRepo["Service"]["listAllSkus"] = () =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${skuColumns} FROM skus ORDER BY created_at_ms ASC, id ASC`
        ).pipe(Effect.map((rows) => rows.map(decodeSkuRow)))
      )

    const insertReview: CatalogRepo["Service"]["insertReview"] = (review) =>
      withSql((sql) =>
        sql`
          INSERT INTO product_reviews (
            id, tenant_id, product_id, decision, note, reviewer_id, created_at_ms
          ) VALUES (
            ${review.id}, ${review.tenantId}, ${review.productId}, ${review.decision}, ${review.note},
            ${review.reviewerId}, ${review.createdAtMs}
          )
        `.pipe(Effect.asVoid)
      )

    return CatalogRepo.of({
      insertProduct,
      findProduct,
      findProductGlobal,
      findProductByIdempotency,
      listProducts,
      listAllProducts,
      updateProduct,
      updateProductDetails,
      insertSku,
      findSku,
      findSkuByCode,
      listSkus,
      listAllSkus,
      insertReview
    })
  })
)

const levelRowSchema = Schema.Struct({
  tenant_id: Schema.String,
  sku_id: Schema.String,
  warehouse_id: Schema.String,
  on_hand: Schema.Number,
  reserved: Schema.Number,
  available: Schema.Number
})

const decodeLevelRow = (row: unknown): InventoryLevel => {
  const decoded = Schema.decodeUnknownSync(levelRowSchema)(row)
  return {
    tenantId: decoded.tenant_id,
    skuId: decoded.sku_id,
    warehouseId: decoded.warehouse_id,
    onHand: decoded.on_hand,
    reserved: decoded.reserved,
    available: decoded.available
  }
}

const levelColumns = "tenant_id, sku_id, warehouse_id, on_hand, reserved, available"

const movementRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  sku_id: Schema.String,
  warehouse_id: Schema.String,
  order_id: Schema.NullOr(Schema.String),
  type: InventoryMovementType,
  qty: Schema.Number,
  on_hand_after: Schema.Number,
  reserved_after: Schema.Number,
  available_after: Schema.Number,
  idempotency_key: Schema.NullOr(Schema.String),
  created_at_ms: Schema.Number
})

const decodeMovementRow = (row: unknown): InventoryMovement => {
  const decoded = Schema.decodeUnknownSync(movementRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    skuId: decoded.sku_id,
    warehouseId: decoded.warehouse_id,
    orderId: decoded.order_id,
    type: decoded.type,
    qty: decoded.qty,
    onHandAfter: decoded.on_hand_after,
    reservedAfter: decoded.reserved_after,
    availableAfter: decoded.available_after,
    idempotencyKey: decoded.idempotency_key,
    createdAtMs: decoded.created_at_ms
  }
}

const movementColumns = `
  id, tenant_id, sku_id, warehouse_id, order_id, type, qty,
  on_hand_after, reserved_after, available_after, idempotency_key,
  created_at_ms::double precision AS created_at_ms
`

const reservationRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  order_id: Schema.String,
  sku_id: Schema.String,
  warehouse_id: Schema.String,
  qty: Schema.Number,
  status: Schema.Literals(["active", "confirmed", "released"]),
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

const decodeReservationRow = (row: unknown): InventoryReservation => {
  const decoded = Schema.decodeUnknownSync(reservationRowSchema)(row)
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    orderId: decoded.order_id,
    skuId: decoded.sku_id,
    warehouseId: decoded.warehouse_id,
    qty: decoded.qty,
    status: decoded.status,
    createdAtMs: decoded.created_at_ms,
    updatedAtMs: decoded.updated_at_ms
  }
}

const reservationColumns = `
  id, tenant_id, order_id, sku_id, warehouse_id, qty, status,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

export const InventoryRepoLive = Layer.effect(
  InventoryRepo,
  Effect.gen(function*() {
    const listLevels: InventoryRepo["Service"]["listLevels"] = (tenantId, filter) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${levelColumns} FROM inventory
           WHERE tenant_id = $1
             AND ($2::text IS NULL OR sku_id = $2)
             AND ($3::text IS NULL OR warehouse_id = $3)
           ORDER BY sku_id ASC, warehouse_id ASC`,
          [tenantId, filter.skuId ?? null, filter.warehouseId ?? null]
        ).pipe(Effect.map((rows) => rows.map(decodeLevelRow)))
      )

    const findLevel: InventoryRepo["Service"]["findLevel"] = (tenantId, skuId, warehouseId) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${levelColumns} FROM inventory
           WHERE tenant_id = $1 AND sku_id = $2 AND warehouse_id = $3`,
          [tenantId, skuId, warehouseId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeLevelRow(rows[0]))))
      )

    const lockLevel: InventoryRepo["Service"]["lockLevel"] = (tenantId, skuId, warehouseId) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${levelColumns} FROM inventory
           WHERE tenant_id = $1 AND sku_id = $2 AND warehouse_id = $3
           FOR UPDATE`,
          [tenantId, skuId, warehouseId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeLevelRow(rows[0]))))
      )

    const lockLevelsForSku: InventoryRepo["Service"]["lockLevelsForSku"] = (tenantId, skuId) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${levelColumns} FROM inventory
           WHERE tenant_id = $1 AND sku_id = $2
           ORDER BY warehouse_id ASC
           FOR UPDATE`,
          [tenantId, skuId]
        ).pipe(Effect.map((rows) => rows.map(decodeLevelRow)))
      )

    const insertLevelIfAbsent: InventoryRepo["Service"]["insertLevelIfAbsent"] = (tenantId, skuId, warehouseId) =>
      withSql((sql) =>
        sql`
          INSERT INTO inventory (tenant_id, sku_id, warehouse_id, on_hand, reserved, available)
          VALUES (${tenantId}, ${skuId}, ${warehouseId}, 0, 0, 0)
          ON CONFLICT (tenant_id, sku_id, warehouse_id) DO NOTHING
        `.pipe(Effect.asVoid)
      )

    const updateLevel: InventoryRepo["Service"]["updateLevel"] = (level) =>
      withSql((sql) =>
        sql`
          UPDATE inventory
          SET on_hand = ${level.onHand}, reserved = ${level.reserved}, available = ${level.available}
          WHERE tenant_id = ${level.tenantId} AND sku_id = ${level.skuId} AND warehouse_id = ${level.warehouseId}
        `.pipe(Effect.asVoid)
      )

    const insertMovement: InventoryRepo["Service"]["insertMovement"] = (movement) =>
      withSql((sql) =>
        sql<{ readonly id: string }>`
          INSERT INTO inventory_movements (
            id, tenant_id, sku_id, warehouse_id, order_id, type, qty,
            on_hand_after, reserved_after, available_after, idempotency_key, created_at_ms
          ) VALUES (
            ${movement.id}, ${movement.tenantId}, ${movement.skuId}, ${movement.warehouseId}, ${movement.orderId},
            ${movement.type}, ${movement.qty}, ${movement.onHandAfter}, ${movement.reservedAfter},
            ${movement.availableAfter}, ${movement.idempotencyKey}, ${movement.createdAtMs}
          )
          ON CONFLICT DO NOTHING
          RETURNING id
        `.pipe(Effect.map((rows) => rows.length > 0))
      )

    const findMovementByIdempotency: InventoryRepo["Service"]["findMovementByIdempotency"] = (tenantId, key) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${movementColumns} FROM inventory_movements
           WHERE tenant_id = $1 AND idempotency_key = $2`,
          [tenantId, key]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeMovementRow(rows[0]))))
      )

    const listMovements: InventoryRepo["Service"]["listMovements"] = (tenantId, skuId, limit) =>
      withSql((sql) => {
        const safeLimit = Math.min(Math.max(limit, 1), 500)
        return sql.unsafe<Record<string, unknown>>(
          `SELECT ${movementColumns} FROM inventory_movements
           WHERE tenant_id = $1 AND ($2::text IS NULL OR sku_id = $2)
           ORDER BY created_at_ms DESC, id DESC
           LIMIT $3`,
          [tenantId, skuId ?? null, safeLimit]
        ).pipe(Effect.map((rows) => rows.map(decodeMovementRow)))
      })

    const insertReservation: InventoryRepo["Service"]["insertReservation"] = (reservation) =>
      withSql((sql) =>
        sql`
          INSERT INTO inventory_reservations (
            id, tenant_id, order_id, sku_id, warehouse_id, qty, status, created_at_ms, updated_at_ms
          ) VALUES (
            ${reservation.id}, ${reservation.tenantId}, ${reservation.orderId}, ${reservation.skuId},
            ${reservation.warehouseId}, ${reservation.qty}, ${reservation.status},
            ${reservation.createdAtMs}, ${reservation.updatedAtMs}
          )
        `.pipe(Effect.asVoid)
      )

    const listReservations: InventoryRepo["Service"]["listReservations"] = (tenantId, orderId) =>
      withSql((sql) =>
        sql.unsafe<Record<string, unknown>>(
          `SELECT ${reservationColumns} FROM inventory_reservations
           WHERE tenant_id = $1 AND order_id = $2
           ORDER BY sku_id ASC, warehouse_id ASC`,
          [tenantId, orderId]
        ).pipe(Effect.map((rows) => rows.map(decodeReservationRow)))
      )

    const updateReservationStatus: InventoryRepo["Service"]["updateReservationStatus"] = (
      tenantId,
      orderId,
      status,
      updatedAtMs
    ) =>
      withSql((sql) =>
        sql`
          UPDATE inventory_reservations
          SET status = ${status}, updated_at_ms = ${updatedAtMs}
          WHERE tenant_id = ${tenantId} AND order_id = ${orderId} AND status = 'active'
        `.pipe(Effect.asVoid)
      )

    return InventoryRepo.of({
      listLevels,
      findLevel,
      lockLevel,
      lockLevelsForSku,
      insertLevelIfAbsent,
      updateLevel,
      insertMovement,
      findMovementByIdempotency,
      listMovements,
      insertReservation,
      listReservations,
      updateReservationStatus
    })
  })
)

export const CatalogReposLive = Layer.mergeAll(CatalogRepoLive, InventoryRepoLive)
