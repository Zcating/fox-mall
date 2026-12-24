import { randomUUID } from "node:crypto"
import { Clock, Effect, Layer, Schema } from "effect"
import { SqlError, type SqlClient } from "effect/sql"
import {
  CatalogQuery,
  CatalogService,
  InventoryService
} from "../application/catalog.ts"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import { CatalogRepo, InventoryRepo, PlatformTx, TenantTx } from "../application/ports.ts"
import type { AppError } from "../domain/errors.ts"
import {
  ConflictError,
  NotFoundError,
  OutOfStockError,
  PersistenceError,
  PolicyRejectedError,
  ValidationError
} from "../domain/errors.ts"
import {
  Warehouse,
  type AddSkuInput,
  type CreateProductInput,
  type CreateWarehouseInput,
  type InventoryLevel,
  type InventoryMovement,
  type Product,
  type ProductStatus,
  type ProductWithSkus,
  type ReceiveStockInput,
  type ReservedLine,
  type ReviewProductInput,
  type Sku,
  type UpdateProductInput
} from "../domain/catalog.ts"
import type { RequestContext, TenantScope } from "../domain/identity.ts"
import { CurrentSql } from "./db/Database.ts"
import { CatalogReposLive } from "./repos/catalog.ts"
import { mapUniqueViolation } from "./repos/util.ts"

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

const warehouseRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  created_at_ms: Schema.Number
})

const insertWarehouse = (warehouse: Warehouse): Effect.Effect<void, AppError> =>
  withSql((sql) =>
    mapUniqueViolation(
      sql`
        INSERT INTO warehouses (id, tenant_id, code, name, created_at_ms)
        VALUES (${warehouse.id}, ${warehouse.tenantId}, ${warehouse.code}, ${warehouse.name}, ${warehouse.createdAtMs})
      `.pipe(Effect.asVoid),
      "warehouse code exists"
    )
  )

const listWarehousesSql = (tenantId: string): Effect.Effect<ReadonlyArray<Warehouse>, AppError> =>
  withSql((sql) =>
    sql.unsafe<Record<string, unknown>>(
      `SELECT id, tenant_id, code, name, created_at_ms::double precision AS created_at_ms
       FROM warehouses
       WHERE tenant_id = $1
       ORDER BY code ASC, id ASC`,
      [tenantId]
    ).pipe(
      Effect.map((rows) =>
        rows.map((row) => {
          const decoded = Schema.decodeUnknownSync(warehouseRowSchema)(row)
          return {
            id: decoded.id,
            tenantId: decoded.tenant_id,
            code: decoded.code,
            name: decoded.name,
            createdAtMs: decoded.created_at_ms
          }
        })
      )
    )
  )

const warehouseExists = (tenantId: string, warehouseId: string): Effect.Effect<boolean, AppError> =>
  withSql((sql) =>
    sql.unsafe<{ readonly id: string }>(
      `SELECT id FROM warehouses WHERE tenant_id = $1 AND id = $2`,
      [tenantId, warehouseId]
    ).pipe(Effect.map((rows) => rows.length > 0))
  )

const attachSkus = (product: Product, skus: ReadonlyArray<Sku>): ProductWithSkus => ({
  ...product,
  skus: skus.filter((sku) => sku.productId === product.id)
})

const loadProductWithSkus = (
  repo: CatalogRepo["Service"],
  tenantId: string,
  productId: string
): Effect.Effect<ProductWithSkus | undefined, AppError> =>
  Effect.gen(function*() {
    const product = yield* repo.findProduct(tenantId, productId)
    if (product === undefined) return undefined
    const skus = yield* repo.listSkus(tenantId, productId)
    return attachSkus(product, skus)
  })

const groupProductsWithSkus = (
  products: ReadonlyArray<Product>,
  skus: ReadonlyArray<Sku>,
  onlyActiveSkus: boolean
): ReadonlyArray<ProductWithSkus> =>
  products.map((product) =>
    attachSkus(
      product,
      onlyActiveSkus ? skus.filter((sku) => sku.status === "active") : skus
    )
  )

const isNonEmpty = (value: string): boolean => value.trim().length > 0

const loadActiveLeafCategory = (
  categoryId: string
): Effect.Effect<{ readonly id: string; readonly slug: string; readonly name: string } | undefined, AppError> =>
  withSql((sql) =>
    sql
      .unsafe<{
        readonly id: string
        readonly slug: string
        readonly name: string
        readonly parent_id: string | null
        readonly active: boolean
      }>(
        `SELECT id, slug, name, parent_id, active FROM categories WHERE id = $1`,
        [categoryId]
      )
      .pipe(
        Effect.map((rows) => {
          const row = rows[0]
          if (row === undefined || !row.active || row.parent_id === null) return undefined
          return { id: row.id, slug: row.slug, name: row.name }
        })
      )
  )

export const CatalogServiceLive = Layer.effect(
  CatalogService,
  Effect.gen(function*() {
    const repo = yield* CatalogRepo
    const platformTx = yield* PlatformTx
    const tenantTx = yield* TenantTx
    const audit = yield* AuditService

    const listPublicProducts = (scope: TenantScope): Effect.Effect<ReadonlyArray<ProductWithSkus>, AppError> =>
      tenantTx.run(
        scope.tenantId,
        Effect.gen(function*() {
          const products = yield* repo.listProducts(scope.tenantId, "approved")
          const skus = yield* repo.listSkus(scope.tenantId, undefined)
          return groupProductsWithSkus(products, skus, true)
        })
      )

    const getPublicProduct = (scope: TenantScope, productId: string): Effect.Effect<ProductWithSkus, AppError> =>
      tenantTx.run(
        scope.tenantId,
        Effect.gen(function*() {
          const product = yield* repo.findProduct(scope.tenantId, productId)
          if (product === undefined || product.status !== "approved") {
            return yield* new NotFoundError({ resource: "product", id: productId })
          }
          const skus = yield* repo.listSkus(scope.tenantId, productId)
          return attachSkus(product, skus.filter((sku) => sku.status === "active"))
        })
      )

    const listMerchantProducts = (ctx: RequestContext): Effect.Effect<ReadonlyArray<ProductWithSkus>, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "catalog.read", {
          action: "catalog.list_products",
          objectType: "product",
          objectId: "list"
        })
        return yield* tenantTx.run(
          ctx.tenant.id,
          Effect.gen(function*() {
            const products = yield* repo.listProducts(ctx.tenant.id, undefined)
            const skus = yield* repo.listSkus(ctx.tenant.id, undefined)
            return groupProductsWithSkus(products, skus, false)
          })
        )
      })

    const listPlatformProducts = (
      ctx: RequestContext,
      status: ProductStatus | undefined
    ): Effect.Effect<ReadonlyArray<ProductWithSkus>, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "catalog.read", {
          action: "catalog.list_platform_products",
          objectType: "product",
          objectId: "platform",
          platformOnly: true
        })
        return yield* platformTx.run(
          Effect.gen(function*() {
            const products = yield* repo.listAllProducts(status)
            const skus = yield* repo.listAllSkus()
            return groupProductsWithSkus(products, skus, false)
          })
        )
      })

    const getMerchantProduct = (ctx: RequestContext, productId: string): Effect.Effect<ProductWithSkus, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "catalog.read", {
          action: "catalog.get_product",
          objectType: "product",
          objectId: productId
        })
        return yield* tenantTx.run(
          ctx.tenant.id,
          Effect.gen(function*() {
            const product = yield* loadProductWithSkus(repo, ctx.tenant.id, productId)
            if (product === undefined) {
              return yield* new NotFoundError({ resource: "product", id: productId })
            }
            return product
          })
        )
      })

    const createProduct = (ctx: RequestContext, input: CreateProductInput): Effect.Effect<ProductWithSkus, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "catalog.manage", {
          action: "catalog.create_product",
          objectType: "product",
          objectId: "new"
        })
        if (!isNonEmpty(input.title)) {
          return yield* new ValidationError({ message: "title is required" })
        }
        if (!isNonEmpty(input.idempotencyKey)) {
          return yield* new ValidationError({ message: "idempotencyKey is required" })
        }
        if (input.categoryId === undefined || input.categoryId.trim().length === 0) {
          return yield* new ValidationError({ message: "categoryId is required" })
        }
        const categoryId = input.categoryId.trim()
        return yield* tenantTx.run(
          ctx.tenant.id,
          Effect.gen(function*() {
            const existing = yield* repo.findProductByIdempotency(ctx.tenant.id, input.idempotencyKey)
            if (existing !== undefined) {
              const skus = yield* repo.listSkus(ctx.tenant.id, existing.id)
              return attachSkus(existing, skus)
            }
            const category = yield* loadActiveLeafCategory(categoryId)
            if (category === undefined) {
              return yield* new ValidationError({
                message: "categoryId must reference an active leaf category"
              })
            }
            const nowMs = yield* Clock.currentTimeMillis
            const product: Product = {
              id: randomUUID(),
              tenantId: ctx.tenant.id,
              title: input.title.trim(),
              description: input.description,
              status: "draft",
              reviewNote: null,
              categoryId: category.id,
              category,
              idempotencyKey: input.idempotencyKey,
              createdAtMs: nowMs,
              updatedAtMs: nowMs
            }
            yield* repo.insertProduct(product)
            yield* audit.recordFor(ctx, {
              tenantId: ctx.tenant.id,
              action: "catalog.create_product",
              objectType: "product",
              objectId: product.id,
              result: "success",
              details: { title: product.title, categoryId: category.id }
            })
            return attachSkus(product, [])
          })
        )
      })

    const updateProduct = (
      ctx: RequestContext,
      productId: string,
      input: UpdateProductInput
    ): Effect.Effect<ProductWithSkus, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "catalog.manage", {
          action: "catalog.update_product",
          objectType: "product",
          objectId: productId
        })
        if (input.title === undefined && input.description === undefined && input.categoryId === undefined) {
          return yield* new ValidationError({ message: "no fields to update" })
        }
        if (input.title !== undefined && !isNonEmpty(input.title)) {
          return yield* new ValidationError({ message: "title is required" })
        }
        const categoryId = input.categoryId === undefined ? undefined : input.categoryId.trim()
        if (categoryId !== undefined && categoryId.length === 0) {
          return yield* new ValidationError({ message: "categoryId must not be empty" })
        }
        return yield* tenantTx.run(
          ctx.tenant.id,
          Effect.gen(function*() {
            const product = yield* repo.findProduct(ctx.tenant.id, productId)
            if (product === undefined) {
              return yield* new NotFoundError({ resource: "product", id: productId })
            }
            if (categoryId !== undefined) {
              const category = yield* loadActiveLeafCategory(categoryId)
              if (category === undefined) {
                return yield* new ValidationError({
                  message: "categoryId must reference an active leaf category"
                })
              }
            }
            if (product.status === "approved" || product.status === "pending_review") {
              return yield* new PolicyRejectedError({
                code: "product_locked",
                message: `product cannot be edited while ${product.status}`
              })
            }
            const nowMs = yield* Clock.currentTimeMillis
            yield* repo.updateProductDetails(ctx.tenant.id, productId, {
              title: input.title === undefined ? undefined : input.title.trim(),
              description: input.description,
              categoryId,
              updatedAtMs: nowMs
            })
            yield* audit.recordFor(ctx, {
              tenantId: ctx.tenant.id,
              action: "catalog.update_product",
              objectType: "product",
              objectId: productId,
              result: "success",
              details: {
                title: input.title,
                description: input.description,
                categoryId
              }
            })
            const updated = yield* loadProductWithSkus(repo, ctx.tenant.id, productId)
            if (updated === undefined) {
              return yield* new NotFoundError({ resource: "product", id: productId })
            }
            return updated
          })
        )
      })

    const addSku = (
      ctx: RequestContext,
      productId: string,
      input: AddSkuInput
    ): Effect.Effect<ProductWithSkus, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "catalog.manage", {
          action: "catalog.add_sku",
          objectType: "product",
          objectId: productId
        })
        if (!isNonEmpty(input.code)) {
          return yield* new ValidationError({ message: "sku code is required" })
        }
        if (!isNonEmpty(input.name)) {
          return yield* new ValidationError({ message: "sku name is required" })
        }
        if (!Number.isInteger(input.priceCents) || input.priceCents < 0) {
          return yield* new ValidationError({ message: "priceCents must be a non-negative integer" })
        }
        const currency =
          input.currency === undefined || input.currency.trim().length === 0
            ? "CNY"
            : input.currency.trim().toUpperCase()
        const code = input.code.trim()
        const name = input.name.trim()
        return yield* tenantTx.run(
          ctx.tenant.id,
          Effect.gen(function*() {
            const product = yield* repo.findProduct(ctx.tenant.id, productId)
            if (product === undefined) {
              return yield* new NotFoundError({ resource: "product", id: productId })
            }
            if (product.status === "pending_review" || product.status === "approved") {
              return yield* new PolicyRejectedError({
                code: "product_locked",
                message: `sku cannot be added while product is ${product.status}`
              })
            }
            const existing = yield* repo.findSkuByCode(ctx.tenant.id, code)
            if (existing !== undefined) {
              return yield* new ConflictError({ message: "sku code exists" })
            }
            const nowMs = yield* Clock.currentTimeMillis
            const sku: Sku = {
              id: randomUUID(),
              tenantId: ctx.tenant.id,
              productId,
              code,
              name,
              priceCents: input.priceCents,
              currency,
              status: "active",
              createdAtMs: nowMs,
              updatedAtMs: nowMs
            }
            yield* repo.insertSku(sku)
            yield* audit.recordFor(ctx, {
              tenantId: ctx.tenant.id,
              action: "catalog.add_sku",
              objectType: "product",
              objectId: productId,
              result: "success",
              details: { skuId: sku.id, code }
            })
            const skus = yield* repo.listSkus(ctx.tenant.id, productId)
            return attachSkus(product, skus)
          })
        )
      })

    const submitProduct = (ctx: RequestContext, productId: string): Effect.Effect<ProductWithSkus, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "catalog.manage", {
          action: "catalog.submit_product",
          objectType: "product",
          objectId: productId
        })
        return yield* tenantTx.run(
          ctx.tenant.id,
          Effect.gen(function*() {
            const product = yield* repo.findProduct(ctx.tenant.id, productId)
            if (product === undefined) {
              return yield* new NotFoundError({ resource: "product", id: productId })
            }
            if (product.status !== "draft" && product.status !== "rejected") {
              return yield* new PolicyRejectedError({
                code: "invalid_product_status",
                message: `product cannot be submitted from status ${product.status}`
              })
            }
            const skus = yield* repo.listSkus(ctx.tenant.id, productId)
            if (skus.length === 0) {
              return yield* new ValidationError({ message: "product has no skus" })
            }
            const nowMs = yield* Clock.currentTimeMillis
            yield* repo.updateProduct(ctx.tenant.id, productId, {
              status: "pending_review",
              reviewNote: null,
              updatedAtMs: nowMs
            })
            yield* audit.recordFor(ctx, {
              tenantId: ctx.tenant.id,
              action: "catalog.submit_product",
              objectType: "product",
              objectId: productId,
              result: "success",
              details: {}
            })
            return attachSkus(
              { ...product, status: "pending_review", reviewNote: null, updatedAtMs: nowMs },
              skus
            )
          })
        )
      })

    const reviewProduct = (
      ctx: RequestContext,
      productId: string,
      input: ReviewProductInput
    ): Effect.Effect<ProductWithSkus, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "catalog.review", {
          action: "catalog.review_product",
          objectType: "product",
          objectId: productId,
          platformOnly: true
        })
        return yield* platformTx.run(
          Effect.gen(function*() {
            const product = yield* repo.findProductGlobal(productId)
            if (product === undefined) {
              return yield* new NotFoundError({ resource: "product", id: productId })
            }
            if (product.status !== "pending_review") {
              return yield* new PolicyRejectedError({
                code: "product_not_pending_review",
                message: `product is ${product.status}, not pending_review`
              })
            }
            const nowMs = yield* Clock.currentTimeMillis
            yield* repo.updateProduct(product.tenantId, productId, {
              status: input.decision,
              reviewNote: input.note,
              updatedAtMs: nowMs
            })
            yield* repo.insertReview({
              id: randomUUID(),
              tenantId: product.tenantId,
              productId,
              decision: input.decision,
              note: input.note,
              reviewerId: ctx.actor.userId,
              createdAtMs: nowMs
            })
            yield* audit.recordFor(ctx, {
              tenantId: product.tenantId,
              action: "catalog.review_product",
              objectType: "product",
              objectId: productId,
              result: "success",
              details: { decision: input.decision }
            })
            const skus = yield* repo.listSkus(product.tenantId, productId)
            return attachSkus(
              { ...product, status: input.decision, reviewNote: input.note, updatedAtMs: nowMs },
              skus
            )
          })
        )
      })

    const createWarehouse = (ctx: RequestContext, input: CreateWarehouseInput): Effect.Effect<Warehouse, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "catalog.manage", {
          action: "catalog.create_warehouse",
          objectType: "warehouse",
          objectId: input.code
        })
        if (!isNonEmpty(input.code)) {
          return yield* new ValidationError({ message: "warehouse code is required" })
        }
        if (!isNonEmpty(input.name)) {
          return yield* new ValidationError({ message: "warehouse name is required" })
        }
        const code = input.code.trim()
        const name = input.name.trim()
        return yield* tenantTx.run(
          ctx.tenant.id,
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            const warehouse: Warehouse = {
              id: randomUUID(),
              tenantId: ctx.tenant.id,
              code,
              name,
              createdAtMs: nowMs
            }
            yield* insertWarehouse(warehouse)
            yield* audit.recordFor(ctx, {
              tenantId: ctx.tenant.id,
              action: "catalog.create_warehouse",
              objectType: "warehouse",
              objectId: warehouse.id,
              result: "success",
              details: { code }
            })
            return warehouse
          })
        )
      })

    const listWarehouses = (ctx: RequestContext): Effect.Effect<ReadonlyArray<Warehouse>, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "catalog.read", {
          action: "catalog.list_warehouses",
          objectType: "warehouse",
          objectId: "list"
        })
        return yield* tenantTx.run(ctx.tenant.id, listWarehousesSql(ctx.tenant.id))
      })

    return CatalogService.of({
      listPublicProducts,
      getPublicProduct,
      listMerchantProducts,
      listPlatformProducts,
      getMerchantProduct,
      createProduct,
      updateProduct,
      addSku,
      submitProduct,
      reviewProduct,
      createWarehouse,
      listWarehouses
    })
  })
)

export const InventoryServiceLive = Layer.effect(
  InventoryService,
  Effect.gen(function*() {
    const catalogRepo = yield* CatalogRepo
    const repo = yield* InventoryRepo
    const tenantTx = yield* TenantTx
    const audit = yield* AuditService

    const receiveStock = (ctx: RequestContext, input: ReceiveStockInput): Effect.Effect<InventoryLevel, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "inventory.manage", {
          action: "inventory.receive_stock",
          objectType: "inventory_level",
          objectId: `${input.skuId}:${input.warehouseId}`
        })
        if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
          return yield* new ValidationError({ message: "quantity must be a positive integer" })
        }
        if (!isNonEmpty(input.idempotencyKey)) {
          return yield* new ValidationError({ message: "idempotencyKey is required" })
        }
        const key = input.idempotencyKey
        return yield* tenantTx.run(
          ctx.tenant.id,
          Effect.gen(function*() {
            const existing = yield* repo.findMovementByIdempotency(ctx.tenant.id, key)
            if (existing !== undefined) {
              const level = yield* repo.findLevel(ctx.tenant.id, input.skuId, input.warehouseId)
              if (level === undefined) {
                return yield* new PersistenceError({ message: "inventory level missing for existing movement" })
              }
              return level
            }
            const sku = yield* catalogRepo.findSku(ctx.tenant.id, input.skuId)
            if (sku === undefined) {
              return yield* new NotFoundError({ resource: "sku", id: input.skuId })
            }
            const hasWarehouse = yield* warehouseExists(ctx.tenant.id, input.warehouseId)
            if (!hasWarehouse) {
              return yield* new NotFoundError({ resource: "warehouse", id: input.warehouseId })
            }
            yield* repo.insertLevelIfAbsent(ctx.tenant.id, input.skuId, input.warehouseId)
            const level = yield* repo.lockLevel(ctx.tenant.id, input.skuId, input.warehouseId)
            if (level === undefined) {
              return yield* new PersistenceError({ message: "inventory level could not be created" })
            }
            const updated: InventoryLevel = {
              ...level,
              onHand: level.onHand + input.quantity,
              available: level.available + input.quantity
            }
            yield* repo.updateLevel(updated)
            const nowMs = yield* Clock.currentTimeMillis
            yield* repo.insertMovement({
              id: randomUUID(),
              tenantId: ctx.tenant.id,
              skuId: input.skuId,
              warehouseId: input.warehouseId,
              orderId: null,
              type: "receive",
              qty: input.quantity,
              onHandAfter: updated.onHand,
              reservedAfter: updated.reserved,
              availableAfter: updated.available,
              idempotencyKey: key,
              createdAtMs: nowMs
            })
            yield* audit.recordFor(ctx, {
              tenantId: ctx.tenant.id,
              action: "inventory.receive_stock",
              objectType: "inventory_level",
              objectId: `${input.skuId}:${input.warehouseId}`,
              result: "success",
              details: {
                skuId: input.skuId,
                warehouseId: input.warehouseId,
                quantity: input.quantity
              }
            })
            return updated
          })
        )
      })

    const listLevels = (ctx: RequestContext): Effect.Effect<ReadonlyArray<InventoryLevel>, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "inventory.read", {
          action: "inventory.list_levels",
          objectType: "inventory_level",
          objectId: "list"
        })
        return yield* tenantTx.run(
          ctx.tenant.id,
          repo.listLevels(ctx.tenant.id, { skuId: undefined, warehouseId: undefined })
        )
      })

    const listMovements = (
      ctx: RequestContext,
      skuId: string | undefined
    ): Effect.Effect<ReadonlyArray<InventoryMovement>, AppError> =>
      Effect.gen(function*() {
        yield* authorize(audit, ctx, "inventory.read", {
          action: "inventory.list_movements",
          objectType: "inventory_movement",
          objectId: skuId ?? "all"
        })
        return yield* tenantTx.run(ctx.tenant.id, repo.listMovements(ctx.tenant.id, skuId, 200))
      })

    const reserve = (
      scope: TenantScope,
      orderId: string,
      items: ReadonlyArray<{ readonly skuId: string; readonly qty: number }>
    ): Effect.Effect<ReadonlyArray<ReservedLine>, AppError> =>
      Effect.gen(function*() {
        if (items.length === 0) {
          return yield* new ValidationError({ message: "reserve requires at least one item" })
        }
        const sorted = [...items].sort((a, b) => (a.skuId < b.skuId ? -1 : a.skuId > b.skuId ? 1 : 0))
        const seen = new Set<string>()
        for (const item of sorted) {
          if (item.skuId.length === 0) {
            return yield* new ValidationError({ message: "skuId is required" })
          }
          if (!Number.isInteger(item.qty) || item.qty <= 0) {
            return yield* new ValidationError({ message: "reserve qty must be a positive integer" })
          }
          if (seen.has(item.skuId)) {
            return yield* new ValidationError({ message: `duplicate skuId in reserve: ${item.skuId}` })
          }
          seen.add(item.skuId)
        }
        const nowMs = yield* Clock.currentTimeMillis
        const lines: Array<ReservedLine> = []
        for (const item of sorted) {
          const levels = yield* repo.lockLevelsForSku(scope.tenantId, item.skuId)
          const totalAvailable = levels.reduce((sum, level) => sum + level.available, 0)
          if (totalAvailable < item.qty) {
            return yield* new OutOfStockError({
              skuId: item.skuId,
              requested: item.qty,
              available: totalAvailable
            })
          }
          let remaining = item.qty
          for (const level of levels) {
            if (remaining === 0) break
            const take = Math.min(remaining, level.available)
            if (take <= 0) continue
            const updated: InventoryLevel = {
              ...level,
              reserved: level.reserved + take,
              available: level.available - take
            }
            yield* repo.updateLevel(updated)
            yield* repo.insertReservation({
              id: randomUUID(),
              tenantId: scope.tenantId,
              orderId,
              skuId: item.skuId,
              warehouseId: level.warehouseId,
              qty: take,
              status: "active",
              createdAtMs: nowMs,
              updatedAtMs: nowMs
            })
            yield* repo.insertMovement({
              id: randomUUID(),
              tenantId: scope.tenantId,
              skuId: item.skuId,
              warehouseId: level.warehouseId,
              orderId,
              type: "reserve",
              qty: take,
              onHandAfter: updated.onHand,
              reservedAfter: updated.reserved,
              availableAfter: updated.available,
              idempotencyKey: null,
              createdAtMs: nowMs
            })
            lines.push({ skuId: item.skuId, warehouseId: level.warehouseId, qty: take })
            remaining -= take
          }
        }
        return lines
      })

    const confirm = (scope: TenantScope, orderId: string): Effect.Effect<void, AppError> =>
      Effect.gen(function*() {
        const reservations = yield* repo.listReservations(scope.tenantId, orderId)
        const active = reservations.filter((reservation) => reservation.status === "active")
        if (active.length === 0) {
          return yield* new PolicyRejectedError({
            code: "nothing_to_confirm",
            message: `no active reservations for order ${orderId}`
          })
        }
        const nowMs = yield* Clock.currentTimeMillis
        for (const reservation of active) {
          const level = yield* repo.lockLevel(scope.tenantId, reservation.skuId, reservation.warehouseId)
          if (level === undefined) {
            return yield* new PersistenceError({
              message: `inventory level missing for ${reservation.skuId}:${reservation.warehouseId}`
            })
          }
          const onHandAfter = level.onHand - reservation.qty
          const reservedAfter = level.reserved - reservation.qty
          if (onHandAfter < 0 || reservedAfter < 0) {
            return yield* new ValidationError({ message: "inventory invariant violated on confirm" })
          }
          const updated: InventoryLevel = {
            ...level,
            onHand: onHandAfter,
            reserved: reservedAfter,
            available: level.available
          }
          yield* repo.updateLevel(updated)
          yield* repo.insertMovement({
            id: randomUUID(),
            tenantId: scope.tenantId,
            skuId: reservation.skuId,
            warehouseId: reservation.warehouseId,
            orderId,
            type: "confirm",
            qty: reservation.qty,
            onHandAfter: updated.onHand,
            reservedAfter: updated.reserved,
            availableAfter: updated.available,
            idempotencyKey: null,
            createdAtMs: nowMs
          })
        }
        yield* repo.updateReservationStatus(scope.tenantId, orderId, "confirmed", nowMs)
      })

    const release = (scope: TenantScope, orderId: string): Effect.Effect<void, AppError> =>
      Effect.gen(function*() {
        const reservations = yield* repo.listReservations(scope.tenantId, orderId)
        const active = reservations.filter((reservation) => reservation.status === "active")
        if (active.length === 0) {
          const alreadyConfirmed = reservations.some((reservation) => reservation.status === "confirmed")
          return yield* new PolicyRejectedError({
            code: alreadyConfirmed ? "reservation_already_confirmed" : "nothing_to_release",
            message: alreadyConfirmed
              ? "reservations are already confirmed"
              : `no active reservations for order ${orderId}`
          })
        }
        const nowMs = yield* Clock.currentTimeMillis
        for (const reservation of active) {
          const level = yield* repo.lockLevel(scope.tenantId, reservation.skuId, reservation.warehouseId)
          if (level === undefined) {
            return yield* new PersistenceError({
              message: `inventory level missing for ${reservation.skuId}:${reservation.warehouseId}`
            })
          }
          const reservedAfter = level.reserved - reservation.qty
          if (reservedAfter < 0) {
            return yield* new ValidationError({ message: "inventory invariant violated on release" })
          }
          const updated: InventoryLevel = {
            ...level,
            reserved: reservedAfter,
            available: level.available + reservation.qty
          }
          yield* repo.updateLevel(updated)
          yield* repo.insertMovement({
            id: randomUUID(),
            tenantId: scope.tenantId,
            skuId: reservation.skuId,
            warehouseId: reservation.warehouseId,
            orderId,
            type: "release",
            qty: reservation.qty,
            onHandAfter: updated.onHand,
            reservedAfter: updated.reserved,
            availableAfter: updated.available,
            idempotencyKey: null,
            createdAtMs: nowMs
          })
        }
        yield* repo.updateReservationStatus(scope.tenantId, orderId, "released", nowMs)
      })

    const restock = (
      scope: TenantScope,
      orderId: string,
      items: ReadonlyArray<{ readonly skuId: string; readonly warehouseId: string; readonly qty: number }>
    ): Effect.Effect<void, AppError> =>
      Effect.gen(function*() {
        if (items.length === 0) return
        const sorted = [...items].sort((a, b) => {
          if (a.skuId !== b.skuId) return a.skuId < b.skuId ? -1 : 1
          return a.warehouseId < b.warehouseId ? -1 : a.warehouseId > b.warehouseId ? 1 : 0
        })
        for (const item of sorted) {
          if (!Number.isInteger(item.qty) || item.qty <= 0) {
            return yield* new ValidationError({ message: "restock qty must be a positive integer" })
          }
        }
        const nowMs = yield* Clock.currentTimeMillis
        for (const item of sorted) {
          const level = yield* repo.lockLevel(scope.tenantId, item.skuId, item.warehouseId)
          if (level === undefined) {
            return yield* new NotFoundError({
              resource: "inventory_level",
              id: `${item.skuId}:${item.warehouseId}`
            })
          }
          const updated: InventoryLevel = {
            ...level,
            onHand: level.onHand + item.qty,
            available: level.available + item.qty
          }
          yield* repo.updateLevel(updated)
          yield* repo.insertMovement({
            id: randomUUID(),
            tenantId: scope.tenantId,
            skuId: item.skuId,
            warehouseId: item.warehouseId,
            orderId,
            type: "restock",
            qty: item.qty,
            onHandAfter: updated.onHand,
            reservedAfter: updated.reserved,
            availableAfter: updated.available,
            idempotencyKey: null,
            createdAtMs: nowMs
          })
        }
      })

    return InventoryService.of({
      receiveStock,
      listLevels,
      listMovements,
      reserve,
      confirm,
      release,
      restock
    })
  })
)

export const CatalogQueryLive = Layer.effect(
  CatalogQuery,
  Effect.gen(function*() {
    const repo = yield* CatalogRepo

    const findSellableSku = (
      scope: TenantScope,
      skuId: string
    ): Effect.Effect<{ readonly sku: Sku; readonly product: Product } | undefined, AppError> =>
      Effect.gen(function*() {
        const sku = yield* repo.findSku(scope.tenantId, skuId)
        if (sku === undefined) return undefined
        const product = yield* repo.findProduct(scope.tenantId, sku.productId)
        if (product === undefined) return undefined
        if (product.status !== "approved" || sku.status !== "active") return undefined
        return { sku, product }
      })

    return CatalogQuery.of({ findSellableSku })
  })
)

export const CatalogLive: Layer.Layer<
  CatalogService | InventoryService | CatalogQuery,
  never,
  PlatformTx | TenantTx | AuditService
> = Layer.mergeAll(
  CatalogServiceLive,
  InventoryServiceLive,
  CatalogQueryLive
).pipe(Layer.provide(CatalogReposLive))
