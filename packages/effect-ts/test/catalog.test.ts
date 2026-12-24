import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { CatalogQuery, CatalogService, InventoryService } from "../src/application/catalog.ts"
import { AuditServiceLive } from "../src/application/audit.ts"
import { TenantTx } from "../src/application/ports.ts"
import { DEFAULT_LEAF_CATEGORY_ID } from "../src/domain/commerce.ts"
import type { RequestContext, Role, TenantScope } from "../src/domain/identity.ts"
import { CatalogLive } from "../src/infra/catalog.ts"
import { CurrentSql } from "../src/infra/db/Database.ts"
import { TestCoreBaseLive } from "./support/testLayers.ts"

const TestAuditLive = AuditServiceLive.pipe(Layer.provideMerge(TestCoreBaseLive), Layer.orDie)
const CatalogLiveLayer = CatalogLive.pipe(Layer.provideMerge(TestAuditLive), Layer.orDie)

const scopeFor = (tenantId: string): TenantScope => ({ tenantId, requestId: `req-scope-${tenantId}` })

const ctxFor = (tenantId: string, roles: ReadonlyArray<Role>, userId: string): RequestContext => ({
  actor: {
    userId,
    tenantId,
    email: `${userId}@test.local`,
    name: userId,
    roles
  },
  tenant: {
    id: tenantId,
    slug: tenantId,
    name: tenantId,
    kind: tenantId === "platform" ? "platform" : "merchant",
    status: "active",
    createdAtMs: 1
  },
  requestId: `req-${userId}`
})

const merchantCtx = (tenantId: string): RequestContext => ctxFor(tenantId, ["merchant_admin"], `admin-${tenantId}`)
const platformCtx = (): RequestContext => ctxFor("platform", ["platform_admin"], "platform-admin")
const customerCtx = (tenantId: string): RequestContext => ctxFor(tenantId, ["customer"], `customer-${tenantId}`)
const supportCtx = (): RequestContext => ctxFor("platform", ["platform_support"], "platform-support")

interface SeedCategoryInput {
  readonly id: string
  readonly parentId: string | null
  readonly slug: string
  readonly name: string
  readonly sort: number
  readonly active: boolean
}

const seedCategory = (tenantId: string, category: SeedCategoryInput) =>
  Effect.gen(function*() {
    const tenantTx = yield* TenantTx
    yield* tenantTx.run(
      tenantId,
      Effect.gen(function*() {
        const sql = yield* CurrentSql
        if (sql === undefined) return yield* Effect.die("no active sql")
        yield* sql`
          INSERT INTO categories (id, parent_id, slug, name, sort, active, created_at_ms, updated_at_ms)
          VALUES (
            ${category.id}, ${category.parentId}, ${category.slug}, ${category.name},
            ${category.sort}, ${category.active}, 1, 1
          )
          ON CONFLICT (id) DO NOTHING
        `
      })
    )
  })

interface ApprovedCatalogEntry {
  readonly productId: string
  readonly skuId: string
  readonly skuCode: string
}

const createApprovedEntry = (
  catalog: CatalogService["Service"],
  tenantId: string,
  key: string
): Effect.Effect<ApprovedCatalogEntry, unknown> =>
  Effect.gen(function*() {
    const merchant = merchantCtx(tenantId)
    const platform = platformCtx()
    const skuCode = `SKU-${key}`
    const created = yield* catalog.createProduct(merchant, {
      title: `Product ${key}`,
      description: "description",
      categoryId: DEFAULT_LEAF_CATEGORY_ID,
      idempotencyKey: key
    })
    const withSku = yield* catalog.addSku(merchant, created.id, {
      code: skuCode,
      name: `Name ${key}`,
      priceCents: 1000
    })
    yield* catalog.submitProduct(merchant, created.id)
    yield* catalog.reviewProduct(platform, created.id, { decision: "approved", note: "ok" })
    const sku = withSku.skus[0]
    if (sku === undefined) {
      return yield* Effect.die("sku missing after addSku")
    }
    return { productId: created.id, skuId: sku.id, skuCode }
  })

layer(CatalogLiveLayer)("catalog domain and service", (it) => {
  it.effect("product create is idempotent and lifecycle enforces permissions and status rules", () =>
    Effect.gen(function*() {
      const catalog = yield* CatalogService
      const query = yield* CatalogQuery
      const tenantTx = yield* TenantTx
      const tenantId = "t-cat"
      const merchant = merchantCtx(tenantId)
      const customer = customerCtx(tenantId)
      const platform = platformCtx()
      const support = supportCtx()
      const scope = scopeFor(tenantId)

      const first = yield* catalog.createProduct(merchant, {
        title: "Widget",
        description: "desc",
        categoryId: DEFAULT_LEAF_CATEGORY_ID,
        idempotencyKey: "k1"
      })
      const replay = yield* catalog.createProduct(merchant, {
        title: "Widget",
        description: "desc",
        categoryId: DEFAULT_LEAF_CATEGORY_ID,
        idempotencyKey: "k1"
      })
      assert.strictEqual(first.id, replay.id)
      assert.strictEqual(first.status, "draft")
      assert.strictEqual(first.reviewNote, null)
      assert.strictEqual(first.categoryId, DEFAULT_LEAF_CATEGORY_ID)
      assert.deepStrictEqual(first.category, {
        id: DEFAULT_LEAF_CATEGORY_ID,
        slug: "general-default",
        name: "默认二级分类"
      })
      assert.deepStrictEqual(first.skus, [])

      const listed = yield* catalog.listMerchantProducts(merchant)
      assert.strictEqual(listed.length, 1)
      assert.strictEqual(listed[0]?.id, first.id)

      const missingCategoryError = yield* catalog
        .createProduct(merchant, { title: "No Category", description: "d", idempotencyKey: "k-no-cat" })
        .pipe(Effect.flip)
      assert.strictEqual(missingCategoryError._tag, "ValidationError")

      const invalidCategoryError = yield* catalog
        .createProduct(merchant, {
          title: "Invalid Category",
          description: "d",
          categoryId: "cat-missing",
          idempotencyKey: "k-invalid-cat"
        })
        .pipe(Effect.flip)
      assert.strictEqual(invalidCategoryError._tag, "ValidationError")

      const nonLeafCategoryError = yield* catalog
        .createProduct(merchant, {
          title: "Root Category",
          description: "d",
          categoryId: "cat-general",
          idempotencyKey: "k-root-cat"
        })
        .pipe(Effect.flip)
      assert.strictEqual(nonLeafCategoryError._tag, "ValidationError")

      yield* seedCategory(tenantId, {
        id: "cat-test-inactive",
        parentId: "cat-general",
        slug: "test-inactive",
        name: "停用分类",
        sort: 2,
        active: false
      })
      const inactiveCategoryError = yield* catalog
        .createProduct(merchant, {
          title: "Inactive Category",
          description: "d",
          categoryId: "cat-test-inactive",
          idempotencyKey: "k-inactive-cat"
        })
        .pipe(Effect.flip)
      assert.strictEqual(inactiveCategoryError._tag, "ValidationError")

      yield* seedCategory(tenantId, {
        id: "cat-test-leaf",
        parentId: "cat-general",
        slug: "test-leaf",
        name: "测试二级分类",
        sort: 1,
        active: true
      })
      const invalidUpdateCategory = yield* catalog
        .updateProduct(merchant, first.id, { categoryId: "cat-general" })
        .pipe(Effect.flip)
      assert.strictEqual(invalidUpdateCategory._tag, "ValidationError")
      const updatedCategory = yield* catalog.updateProduct(merchant, first.id, {
        categoryId: "cat-test-leaf"
      })
      assert.strictEqual(updatedCategory.status, "draft")
      assert.strictEqual(updatedCategory.categoryId, "cat-test-leaf")
      assert.deepStrictEqual(updatedCategory.category, {
        id: "cat-test-leaf",
        slug: "test-leaf",
        name: "测试二级分类"
      })

      const emptyTitleError = yield* catalog
        .createProduct(merchant, {
          title: "   ",
          description: "d",
          categoryId: DEFAULT_LEAF_CATEGORY_ID,
          idempotencyKey: "k-empty"
        })
        .pipe(Effect.flip)
      assert.strictEqual(emptyTitleError._tag, "ValidationError")

      const customerCreateError = yield* catalog
        .createProduct(customer, {
          title: "Nope",
          description: "d",
          categoryId: DEFAULT_LEAF_CATEGORY_ID,
          idempotencyKey: "k-cust"
        })
        .pipe(Effect.flip)
      assert.strictEqual(customerCreateError._tag, "ForbiddenError")

      const noSkuError = yield* catalog.submitProduct(merchant, first.id).pipe(Effect.flip)
      assert.strictEqual(noSkuError._tag, "ValidationError")

      const negativePriceError = yield* catalog
        .addSku(merchant, first.id, { code: "SKU-NEG", name: "Neg", priceCents: -1 })
        .pipe(Effect.flip)
      assert.strictEqual(negativePriceError._tag, "ValidationError")

      const withSku = yield* catalog.addSku(merchant, first.id, {
        code: "SKU-1",
        name: "Widget Small",
        priceCents: 1999
      })
      assert.strictEqual(withSku.skus.length, 1)
      const sku = withSku.skus[0]
      if (sku === undefined) return yield* Effect.die("sku missing")
      assert.strictEqual(sku.currency, "CNY")
      assert.strictEqual(sku.status, "active")
      assert.strictEqual(sku.priceCents, 1999)

      const second = yield* catalog.createProduct(merchant, {
        title: "Other",
        description: "desc",
        categoryId: DEFAULT_LEAF_CATEGORY_ID,
        idempotencyKey: "k2"
      })
      const duplicateSkuError = yield* catalog
        .addSku(merchant, second.id, { code: "SKU-1", name: "Dup", priceCents: 500 })
        .pipe(Effect.flip)
      assert.strictEqual(duplicateSkuError._tag, "ConflictError")

      const missingProductError = yield* catalog
        .addSku(merchant, "missing-product", { code: "SKU-X", name: "X", priceCents: 100 })
        .pipe(Effect.flip)
      assert.strictEqual(missingProductError._tag, "NotFoundError")

      const submitted = yield* catalog.submitProduct(merchant, first.id)
      assert.strictEqual(submitted.status, "pending_review")
      assert.strictEqual(submitted.reviewNote, null)

      const lockedError = yield* catalog
        .addSku(merchant, first.id, { code: "SKU-LOCKED", name: "Locked", priceCents: 100 })
        .pipe(Effect.flip)
      assert.strictEqual(lockedError._tag, "PolicyRejectedError")
      if (lockedError._tag === "PolicyRejectedError") {
        assert.strictEqual(lockedError.code, "product_locked")
      }

      const merchantReviewError = yield* catalog
        .reviewProduct(merchant, first.id, { decision: "approved", note: "self" })
        .pipe(Effect.flip)
      assert.strictEqual(merchantReviewError._tag, "ForbiddenError")

      const supportReviewError = yield* catalog
        .reviewProduct(support, first.id, { decision: "approved", note: "support" })
        .pipe(Effect.flip)
      assert.strictEqual(supportReviewError._tag, "ForbiddenError")

      const notFoundPublicError = yield* catalog.getPublicProduct(scope, first.id).pipe(Effect.flip)
      assert.strictEqual(notFoundPublicError._tag, "NotFoundError")
      const beforeApprove = yield* catalog.listPublicProducts(scope)
      assert.strictEqual(beforeApprove.length, 0)
      const draftSellable = yield* tenantTx.run(tenantId, query.findSellableSku(scope, sku.id))
      assert.strictEqual(draftSellable, undefined)

      const approved = yield* catalog.reviewProduct(platform, first.id, {
        decision: "approved",
        note: "looks good"
      })
      assert.strictEqual(approved.status, "approved")
      assert.strictEqual(approved.reviewNote, "looks good")
      assert.strictEqual(approved.skus.length, 1)

      const reviewAgainError = yield* catalog
        .reviewProduct(platform, first.id, { decision: "rejected", note: "again" })
        .pipe(Effect.flip)
      assert.strictEqual(reviewAgainError._tag, "PolicyRejectedError")
      if (reviewAgainError._tag === "PolicyRejectedError") {
        assert.strictEqual(reviewAgainError.code, "product_not_pending_review")
      }

      const publicList = yield* catalog.listPublicProducts(scope)
      assert.strictEqual(publicList.length, 1)
      assert.strictEqual(publicList[0]?.id, first.id)
      assert.strictEqual(publicList[0]?.skus.length, 1)
      assert.strictEqual(publicList[0]?.skus[0]?.status, "active")

      const publicProduct = yield* catalog.getPublicProduct(scope, first.id)
      assert.strictEqual(publicProduct.id, first.id)

      const sellable = yield* tenantTx.run(tenantId, query.findSellableSku(scope, sku.id))
      assert.isDefined(sellable)
      if (sellable !== undefined) {
        assert.strictEqual(sellable.sku.id, sku.id)
        assert.strictEqual(sellable.product.id, first.id)
      }

      const merchantFetched = yield* catalog.getMerchantProduct(merchant, first.id)
      assert.strictEqual(merchantFetched.skus.length, 1)

      const rejectTarget = yield* catalog.createProduct(merchant, {
        title: "Rejected Widget",
        description: "desc",
        categoryId: DEFAULT_LEAF_CATEGORY_ID,
        idempotencyKey: "k3"
      })
      const rejectSku = yield* catalog.addSku(merchant, rejectTarget.id, {
        code: "SKU-REJ",
        name: "Reject Sku",
        priceCents: 250
      })
      yield* catalog.submitProduct(merchant, rejectTarget.id)
      const rejected = yield* catalog.reviewProduct(platform, rejectTarget.id, {
        decision: "rejected",
        note: "missing photos"
      })
      assert.strictEqual(rejected.status, "rejected")
      assert.strictEqual(rejected.reviewNote, "missing photos")

      const hidden = yield* catalog.listPublicProducts(scope)
      assert.isFalse(hidden.some((product) => product.id === rejectTarget.id))
      const hiddenGetError = yield* catalog.getPublicProduct(scope, rejectTarget.id).pipe(Effect.flip)
      assert.strictEqual(hiddenGetError._tag, "NotFoundError")
      const rejectSkuId = rejectSku.skus[0]?.id
      if (rejectSkuId === undefined) return yield* Effect.die("reject sku missing")
      const hiddenSellable = yield* tenantTx.run(tenantId, query.findSellableSku(scope, rejectSkuId))
      assert.strictEqual(hiddenSellable, undefined)

      const resubmitted = yield* catalog.submitProduct(merchant, rejectTarget.id)
      assert.strictEqual(resubmitted.status, "pending_review")
      assert.strictEqual(resubmitted.reviewNote, null)
      const reapproved = yield* catalog.reviewProduct(platform, rejectTarget.id, {
        decision: "approved",
        note: "fixed"
      })
      assert.strictEqual(reapproved.status, "approved")
      const afterReapprove = yield* catalog.listPublicProducts(scope)
      assert.strictEqual(afterReapprove.length, 2)
    })
  )

  it.effect("warehouses enforce validation, permission and uniqueness", () =>
    Effect.gen(function*() {
      const catalog = yield* CatalogService
      const tenantId = "t-wh"
      const merchant = merchantCtx(tenantId)
      const customer = customerCtx(tenantId)

      const blankCode = yield* catalog
        .createWarehouse(merchant, { code: "  ", name: "Blank" })
        .pipe(Effect.flip)
      assert.strictEqual(blankCode._tag, "ValidationError")

      const customerError = yield* catalog
        .createWarehouse(customer, { code: "WH-C", name: "Customer" })
        .pipe(Effect.flip)
      assert.strictEqual(customerError._tag, "ForbiddenError")

      const warehouseB = yield* catalog.createWarehouse(merchant, { code: "WH-B", name: "Warehouse B" })
      const warehouseA = yield* catalog.createWarehouse(merchant, { code: "WH-A", name: "Warehouse A" })
      assert.strictEqual(warehouseA.tenantId, tenantId)
      assert.strictEqual(warehouseB.code, "WH-B")

      const duplicate = yield* catalog
        .createWarehouse(merchant, { code: "WH-A", name: "Dup" })
        .pipe(Effect.flip)
      assert.strictEqual(duplicate._tag, "ConflictError")

      const warehouses = yield* catalog.listWarehouses(merchant)
      assert.deepStrictEqual(
        warehouses.map((warehouse) => warehouse.code),
        ["WH-A", "WH-B"]
      )
    })
  )
})

layer(CatalogLiveLayer)("inventory service", (it) => {
  it.effect("receive, reserve, confirm, release, restock and movements keep levels consistent", () =>
    Effect.gen(function*() {
      const catalog = yield* CatalogService
      const inventory = yield* InventoryService
      const tenantTx = yield* TenantTx
      const tenantId = "t-inv"
      const merchant = merchantCtx(tenantId)
      const scope = scopeFor(tenantId)

      const customer = customerCtx(tenantId)
      const customerReceiveError = yield* inventory
        .receiveStock(customer, {
          skuId: "whatever",
          warehouseId: "whatever",
          quantity: 1,
          idempotencyKey: "cust"
        })
        .pipe(Effect.flip)
      assert.strictEqual(customerReceiveError._tag, "ForbiddenError")

      const entry = yield* createApprovedEntry(catalog, tenantId, "inv")
      const { skuId } = entry

      const warehouseB = yield* catalog.createWarehouse(merchant, { code: "WH-B", name: "Warehouse B" })
      const warehouseA = yield* catalog.createWarehouse(merchant, { code: "WH-A", name: "Warehouse A" })
      const lowWarehouse = warehouseA.id < warehouseB.id ? warehouseA : warehouseB
      const highWarehouse = warehouseA.id < warehouseB.id ? warehouseB : warehouseA

      const unknownSkuError = yield* inventory
        .receiveStock(merchant, {
          skuId: "missing-sku",
          warehouseId: warehouseA.id,
          quantity: 1,
          idempotencyKey: "recv-missing-sku"
        })
        .pipe(Effect.flip)
      assert.strictEqual(unknownSkuError._tag, "NotFoundError")

      const unknownWarehouseError = yield* inventory
        .receiveStock(merchant, {
          skuId,
          warehouseId: "missing-warehouse",
          quantity: 1,
          idempotencyKey: "recv-missing-wh"
        })
        .pipe(Effect.flip)
      assert.strictEqual(unknownWarehouseError._tag, "NotFoundError")

      const badQuantityError = yield* inventory
        .receiveStock(merchant, {
          skuId,
          warehouseId: warehouseA.id,
          quantity: 0,
          idempotencyKey: "recv-zero"
        })
        .pipe(Effect.flip)
      assert.strictEqual(badQuantityError._tag, "ValidationError")

      const receiveFirst = yield* inventory.receiveStock(merchant, {
        skuId,
        warehouseId: warehouseA.id,
        quantity: 5,
        idempotencyKey: "recv-a"
      })
      assert.strictEqual(receiveFirst.onHand, 5)
      assert.strictEqual(receiveFirst.available, 5)
      assert.strictEqual(receiveFirst.reserved, 0)

      const receiveReplay = yield* inventory.receiveStock(merchant, {
        skuId,
        warehouseId: warehouseA.id,
        quantity: 5,
        idempotencyKey: "recv-a"
      })
      assert.deepStrictEqual(receiveReplay, receiveFirst)

      yield* inventory.receiveStock(merchant, {
        skuId,
        warehouseId: warehouseB.id,
        quantity: 5,
        idempotencyKey: "recv-b"
      })

      const initialLevels = yield* inventory.listLevels(merchant)
      assert.strictEqual(initialLevels.length, 2)
      for (const level of initialLevels) {
        assert.strictEqual(level.onHand, 5)
        assert.strictEqual(level.reserved, 0)
        assert.strictEqual(level.available, 5)
        assert.strictEqual(level.onHand, level.reserved + level.available)
      }

      const initialMovements = yield* inventory.listMovements(merchant, skuId)
      assert.strictEqual(initialMovements.length, 2)
      assert.isTrue(initialMovements.every((movement) => movement.type === "receive"))

      const reserveO1 = yield* tenantTx.run(
        tenantId,
        inventory.reserve(scope, "o1", [{ skuId, qty: 7 }])
      )
      assert.deepStrictEqual(reserveO1, [
        { skuId, warehouseId: lowWarehouse.id, qty: 5 },
        { skuId, warehouseId: highWarehouse.id, qty: 2 }
      ])

      const afterReserveO1 = yield* inventory.listLevels(merchant)
      assert.strictEqual(afterReserveO1.length, 2)
      const lowAfterO1 = afterReserveO1.find((level) => level.warehouseId === lowWarehouse.id)
      const highAfterO1 = afterReserveO1.find((level) => level.warehouseId === highWarehouse.id)
      if (lowAfterO1 === undefined || highAfterO1 === undefined) return yield* Effect.die("levels missing")
      assert.deepStrictEqual(lowAfterO1, {
        tenantId,
        skuId,
        warehouseId: lowWarehouse.id,
        onHand: 5,
        reserved: 5,
        available: 0
      })
      assert.deepStrictEqual(highAfterO1, {
        tenantId,
        skuId,
        warehouseId: highWarehouse.id,
        onHand: 5,
        reserved: 2,
        available: 3
      })

      const outOfStock = yield* tenantTx
        .run(tenantId, inventory.reserve(scope, "o-over", [{ skuId, qty: 100 }]))
        .pipe(Effect.flip)
      assert.strictEqual(outOfStock._tag, "OutOfStockError")
      if (outOfStock._tag === "OutOfStockError") {
        assert.strictEqual(outOfStock.skuId, skuId)
        assert.strictEqual(outOfStock.requested, 100)
        assert.strictEqual(outOfStock.available, 3)
      }
      const afterFailedReserve = yield* inventory.listLevels(merchant)
      assert.deepStrictEqual(afterFailedReserve, afterReserveO1)

      const emptyItemsError = yield* tenantTx
        .run(tenantId, inventory.reserve(scope, "o-empty", []))
        .pipe(Effect.flip)
      assert.strictEqual(emptyItemsError._tag, "ValidationError")

      const duplicateItemsError = yield* tenantTx
        .run(
          tenantId,
          inventory.reserve(scope, "o-dup", [
            { skuId, qty: 1 },
            { skuId, qty: 1 }
          ])
        )
        .pipe(Effect.flip)
      assert.strictEqual(duplicateItemsError._tag, "ValidationError")

      const zeroQtyError = yield* tenantTx
        .run(tenantId, inventory.reserve(scope, "o-zero", [{ skuId, qty: 0 }]))
        .pipe(Effect.flip)
      assert.strictEqual(zeroQtyError._tag, "ValidationError")

      yield* tenantTx.run(tenantId, inventory.reserve(scope, "o2", [{ skuId, qty: 3 }]))
      const afterReserveO2 = yield* inventory.listLevels(merchant)
      const highAfterO2 = afterReserveO2.find((level) => level.warehouseId === highWarehouse.id)
      if (highAfterO2 === undefined) return yield* Effect.die("high level missing")
      assert.strictEqual(highAfterO2.onHand, 5)
      assert.strictEqual(highAfterO2.reserved, 5)
      assert.strictEqual(highAfterO2.available, 0)

      yield* tenantTx.run(tenantId, inventory.confirm(scope, "o1"))
      const afterConfirmO1 = yield* inventory.listLevels(merchant)
      const lowAfterConfirm = afterConfirmO1.find((level) => level.warehouseId === lowWarehouse.id)
      const highAfterConfirm = afterConfirmO1.find((level) => level.warehouseId === highWarehouse.id)
      if (lowAfterConfirm === undefined || highAfterConfirm === undefined) return yield* Effect.die("levels missing")
      assert.deepStrictEqual(lowAfterConfirm, {
        tenantId,
        skuId,
        warehouseId: lowWarehouse.id,
        onHand: 0,
        reserved: 0,
        available: 0
      })
      assert.deepStrictEqual(highAfterConfirm, {
        tenantId,
        skuId,
        warehouseId: highWarehouse.id,
        onHand: 3,
        reserved: 3,
        available: 0
      })

      const releaseConfirmed = yield* tenantTx
        .run(tenantId, inventory.release(scope, "o1"))
        .pipe(Effect.flip)
      assert.strictEqual(releaseConfirmed._tag, "PolicyRejectedError")
      if (releaseConfirmed._tag === "PolicyRejectedError") {
        assert.strictEqual(releaseConfirmed.code, "reservation_already_confirmed")
      }

      yield* tenantTx.run(tenantId, inventory.release(scope, "o2"))
      const afterReleaseO2 = yield* inventory.listLevels(merchant)
      const highAfterReleaseO2 = afterReleaseO2.find((level) => level.warehouseId === highWarehouse.id)
      if (highAfterReleaseO2 === undefined) return yield* Effect.die("high level missing")
      assert.deepStrictEqual(highAfterReleaseO2, {
        tenantId,
        skuId,
        warehouseId: highWarehouse.id,
        onHand: 3,
        reserved: 0,
        available: 3
      })

      yield* tenantTx.run(tenantId, inventory.reserve(scope, "o3", [{ skuId, qty: 2 }]))
      const afterReserveO3 = yield* inventory.listLevels(merchant)
      const highAfterO3 = afterReserveO3.find((level) => level.warehouseId === highWarehouse.id)
      if (highAfterO3 === undefined) return yield* Effect.die("high level missing")
      assert.strictEqual(highAfterO3.onHand, 3)
      assert.strictEqual(highAfterO3.reserved, 2)
      assert.strictEqual(highAfterO3.available, 1)

      yield* tenantTx.run(tenantId, inventory.release(scope, "o3"))
      const afterReleaseO3 = yield* inventory.listLevels(merchant)
      const highAfterReleaseO3 = afterReleaseO3.find((level) => level.warehouseId === highWarehouse.id)
      if (highAfterReleaseO3 === undefined) return yield* Effect.die("high level missing")
      assert.strictEqual(highAfterReleaseO3.onHand, 3)
      assert.strictEqual(highAfterReleaseO3.reserved, 0)
      assert.strictEqual(highAfterReleaseO3.available, 3)

      yield* tenantTx.run(
        tenantId,
        inventory.restock(scope, "o1", [{ skuId, warehouseId: lowWarehouse.id, qty: 4 }])
      )
      const afterRestock = yield* inventory.listLevels(merchant)
      const lowAfterRestock = afterRestock.find((level) => level.warehouseId === lowWarehouse.id)
      if (lowAfterRestock === undefined) return yield* Effect.die("low level missing")
      assert.deepStrictEqual(lowAfterRestock, {
        tenantId,
        skuId,
        warehouseId: lowWarehouse.id,
        onHand: 4,
        reserved: 0,
        available: 4
      })

      const confirmNothing = yield* tenantTx
        .run(tenantId, inventory.confirm(scope, "o-unknown"))
        .pipe(Effect.flip)
      assert.strictEqual(confirmNothing._tag, "PolicyRejectedError")
      if (confirmNothing._tag === "PolicyRejectedError") {
        assert.strictEqual(confirmNothing.code, "nothing_to_confirm")
      }

      const releaseNothing = yield* tenantTx
        .run(tenantId, inventory.release(scope, "o-unknown"))
        .pipe(Effect.flip)
      assert.strictEqual(releaseNothing._tag, "PolicyRejectedError")
      if (releaseNothing._tag === "PolicyRejectedError") {
        assert.strictEqual(releaseNothing.code, "nothing_to_release")
      }

      yield* tenantTx.run(tenantId, inventory.restock(scope, "o-empty", []))
      const restockMissing = yield* tenantTx
        .run(
          tenantId,
          inventory.restock(scope, "o-missing", [
            { skuId, warehouseId: "missing-warehouse", qty: 1 }
          ])
        )
        .pipe(Effect.flip)
      assert.strictEqual(restockMissing._tag, "NotFoundError")

      const movements = yield* inventory.listMovements(merchant, skuId)
      const counts: Record<string, number> = {}
      for (const movement of movements) {
        counts[movement.type] = (counts[movement.type] ?? 0) + 1
      }
      assert.deepStrictEqual(counts, {
        receive: 2,
        reserve: 4,
        confirm: 2,
        release: 2,
        restock: 1
      })

      const allMovements = yield* inventory.listMovements(merchant, undefined)
      assert.strictEqual(allMovements.length, movements.length)

      const finalLevels = yield* inventory.listLevels(merchant)
      for (const level of finalLevels) {
        assert.isTrue(level.onHand >= 0)
        assert.isTrue(level.reserved >= 0)
        assert.isTrue(level.available >= 0)
        assert.strictEqual(level.onHand, level.reserved + level.available)
      }
    })
  )

  it.effect("platform product listing spans tenants and enforces access", () =>
    Effect.gen(function*() {
      const catalog = yield* CatalogService
      const merchantA = merchantCtx("t-plat-a")
      const merchantB = merchantCtx("t-plat-b")
      const platform = platformCtx()
      const support = supportCtx()

      const a = yield* catalog.createProduct(merchantA, {
        title: "A",
        description: "d",
        categoryId: DEFAULT_LEAF_CATEGORY_ID,
        idempotencyKey: "plat-a"
      })
      const b = yield* catalog.createProduct(merchantB, {
        title: "B",
        description: "d",
        categoryId: DEFAULT_LEAF_CATEGORY_ID,
        idempotencyKey: "plat-b"
      })
      yield* catalog.addSku(merchantA, a.id, { code: "PLAT-A", name: "A", priceCents: 100 })
      yield* catalog.addSku(merchantB, b.id, { code: "PLAT-B", name: "B", priceCents: 100 })
      yield* catalog.submitProduct(merchantB, b.id)

      const all = yield* catalog.listPlatformProducts(platform, undefined)
      assert.isTrue(all.some((product) => product.id === a.id && product.tenantId === "t-plat-a"))
      assert.isTrue(all.some((product) => product.id === b.id && product.tenantId === "t-plat-b"))
      const withSkus = all.find((product) => product.id === b.id)
      assert.strictEqual(withSkus?.skus.length, 1)

      const pending = yield* catalog.listPlatformProducts(platform, "pending_review")
      assert.isTrue(pending.every((product) => product.status === "pending_review"))
      assert.isTrue(pending.some((product) => product.id === b.id))
      assert.isFalse(pending.some((product) => product.id === a.id))

      const supportList = yield* catalog.listPlatformProducts(support, undefined)
      assert.isTrue(supportList.some((product) => product.id === b.id))

      const merchantError = yield* catalog.listPlatformProducts(merchantA, undefined).pipe(Effect.flip)
      assert.strictEqual(merchantError._tag, "ForbiddenError")
    })
  )
})
