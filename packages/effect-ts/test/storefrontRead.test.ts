import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { CustomerProfileService, PublicStorefrontService } from "../src/application/storefront.ts"
import type { CustomerAddressInput, ProductListQuery } from "../src/domain/commerce.ts"
import type { RequestContext, Role } from "../src/domain/identity.ts"
import { PlatformDb } from "../src/infra/db/Database.ts"
import { CustomerProfileLive, PublicStorefrontLive } from "../src/infra/storefrontRead.ts"
import { TestCoreLive } from "./support/testLayers.ts"

const StorefrontTestLive: Layer.Layer<
  PublicStorefrontService | CustomerProfileService | PlatformDb,
  never,
  never
> = Layer.mergeAll(PublicStorefrontLive, CustomerProfileLive).pipe(
  Layer.provideMerge(TestCoreLive),
  Layer.orDie
)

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

const customer = ctxFor("platform", ["customer"], "cust-1")
const otherCustomer = ctxFor("platform", ["customer"], "cust-2")

const seed = Effect.gen(function*() {
  const db = yield* PlatformDb
  const sql = db.sql

  yield* sql`
    INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
    VALUES
      ('platform', 'platform', 'Platform', 'platform', 'active', NULL, 0, 0),
      ('m-one', 'shop-one', 'Merchant One', 'merchant', 'active', NULL, 0, 0),
      ('m-two', 'shop-two', 'Merchant Two', 'merchant', 'active', NULL, 0, 0),
      ('m-three', 'shop-three', 'Merchant Three', 'merchant', 'suspended', NULL, 0, 0),
      ('m-four', 'shop-four', 'Merchant Four', 'merchant', 'pending', NULL, 0, 0)
  `

  yield* sql`
    INSERT INTO shop_profiles (tenant_id, display_name, logo_url, announcement, updated_by, created_at_ms, updated_at_ms)
    VALUES ('m-one', 'Shop One Display', 'https://logo.example/one.png', 'Hello', 'test', 0, 0)
  `

  yield* sql`
    INSERT INTO categories (id, parent_id, slug, name, sort, active, created_at_ms, updated_at_ms)
    VALUES
      ('cat-root-electronics', NULL, 'electronics', 'Electronics', 1, true, 0, 0),
      ('cat-root-inactive', NULL, 'hidden-root', 'Hidden Root', 0, false, 0, 0),
      ('cat-phones', 'cat-root-electronics', 'phones', 'Phones', 2, true, 0, 0),
      ('cat-laptops', 'cat-root-electronics', 'laptops', 'Laptops', 1, true, 0, 0),
      ('cat-child-inactive', 'cat-root-electronics', 'legacy', 'Legacy', 3, false, 0, 0)
  `

  yield* sql`
    INSERT INTO products (id, tenant_id, title, description, status, review_note, idempotency_key, created_at_ms, updated_at_ms, category_id)
    VALUES
      ('prod-a', 'm-one', 'Alpha Phone', 'Great device', 'approved', NULL, 'idem-a', 100, 100, 'cat-phones'),
      ('prod-b', 'm-one', 'Beta Laptop', 'Fast machine', 'approved', NULL, 'idem-b', 200, 200, 'cat-laptops'),
      ('prod-c', 'm-one', 'Gamma Phone', 'No active sku', 'approved', NULL, 'idem-c', 250, 250, 'cat-phones'),
      ('prod-d', 'm-one', 'Delta Legacy', 'Inactive category', 'approved', NULL, 'idem-d', 300, 300, 'cat-child-inactive'),
      ('prod-e', 'm-one', 'Epsilon Draft', 'Draft product', 'draft', NULL, 'idem-e', 350, 350, 'cat-phones'),
      ('prod-f', 'm-two', 'Zeta Laptop', 'Other merchant', 'approved', NULL, 'idem-f', 400, 400, 'cat-laptops'),
      ('prod-g', 'm-three', 'Suspended Product', 'Suspended merchant', 'approved', NULL, 'idem-g', 500, 500, 'cat-phones'),
      ('prod-h', 'm-four', 'Pending Product', 'Pending merchant', 'approved', NULL, 'idem-h', 600, 600, 'cat-phones')
  `

  yield* sql`
    INSERT INTO skus (id, tenant_id, product_id, code, name, price_cents, currency, status, created_at_ms, updated_at_ms)
    VALUES
      ('sku-a1', 'm-one', 'prod-a', 'CODE-A1', 'Alpha Small', 1000, 'CNY', 'active', 0, 0),
      ('sku-a2', 'm-one', 'prod-a', 'CODE-A2', 'Alpha Large', 1500, 'CNY', 'active', 0, 0),
      ('sku-b1', 'm-one', 'prod-b', 'CODE-B1', 'Beta Standard', 500, 'CNY', 'active', 0, 0),
      ('sku-c1', 'm-one', 'prod-c', 'CODE-C1', 'Gamma Standard', 100, 'CNY', 'inactive', 0, 0),
      ('sku-d1', 'm-one', 'prod-d', 'CODE-D1', 'Delta Standard', 700, 'CNY', 'active', 0, 0),
      ('sku-e1', 'm-one', 'prod-e', 'CODE-E1', 'Epsilon Standard', 100, 'CNY', 'active', 0, 0),
      ('sku-f1', 'm-two', 'prod-f', 'CODE-F1', 'Zeta Standard', 2000, 'CNY', 'active', 0, 0),
      ('sku-g1', 'm-three', 'prod-g', 'CODE-G1', 'Suspended Standard', 900, 'CNY', 'active', 0, 0),
      ('sku-h1', 'm-four', 'prod-h', 'CODE-H1', 'Pending Standard', 900, 'CNY', 'active', 0, 0)
  `

  yield* sql`
    INSERT INTO warehouses (id, tenant_id, code, name, created_at_ms)
    VALUES
      ('wh-one', 'm-one', 'WH1', 'Warehouse One', 0),
      ('wh-two', 'm-two', 'WH2', 'Warehouse Two', 0)
  `

  yield* sql`
    INSERT INTO inventory (tenant_id, sku_id, warehouse_id, on_hand, reserved, available)
    VALUES
      ('m-one', 'sku-a1', 'wh-one', 5, 0, 5),
      ('m-one', 'sku-b1', 'wh-one', 0, 0, 0),
      ('m-one', 'sku-d1', 'wh-one', 2, 0, 2),
      ('m-two', 'sku-f1', 'wh-two', 3, 0, 3)
  `

  yield* sql`
    INSERT INTO orders (
      id, tenant_id, order_no, customer_id, status, currency, subtotal_cents, discount_cents,
      payable_cents, idempotency_key, created_at_ms, updated_at_ms
    )
    VALUES
      ('ord-1', 'm-one', 'NO-1', 'cust-1', 'completed', 'CNY', 3000, 0, 3000, 'idem-o1', 10, 10),
      ('ord-2', 'm-one', 'NO-2', 'cust-2', 'paid', 'CNY', 3000, 0, 3000, 'idem-o2', 20, 20),
      ('ord-3', 'm-one', 'NO-3', 'cust-1', 'cancelled', 'CNY', 1000, 0, 1000, 'idem-o3', 30, 30),
      ('ord-4', 'm-one', 'NO-4', 'cust-1', 'paid', 'CNY', 1000, 0, 1000, 'idem-o4', 40, 40)
  `

  yield* sql`
    INSERT INTO order_items (
      id, tenant_id, order_id, sku_id, warehouse_id, qty, unit_price_cents,
      product_title, sku_name, restocked, created_at_ms
    )
    VALUES
      ('item-1', 'm-one', 'ord-1', 'sku-a1', 'wh-one', 3, 1000, 'Alpha Phone', 'Alpha Small', false, 10),
      ('item-2', 'm-one', 'ord-2', 'sku-a2', 'wh-one', 2, 1500, 'Alpha Phone', 'Alpha Large', false, 20),
      ('item-3', 'm-one', 'ord-3', 'sku-a1', 'wh-one', 10, 1000, 'Alpha Phone', 'Alpha Small', false, 30),
      ('item-4', 'm-one', 'ord-4', 'sku-a1', 'wh-one', 1, 1000, 'Alpha Phone', 'Alpha Small', false, 40)
  `

  yield* sql`
    INSERT INTO users (id, tenant_id, subject, email, name, roles, created_at_ms)
    VALUES
      ('cust-1', 'platform', 'sub-1', 'cust1@test.local', 'Alice', '["customer"]'::jsonb, 0),
      ('cust-2', 'platform', 'sub-2', 'cust2@test.local', 'Bob', '["customer"]'::jsonb, 0)
  `

  yield* sql`
    INSERT INTO customer_reviews (
      id, tenant_id, customer_id, order_id, order_item_id, product_id,
      merchant_tenant_id, rating, content, created_at_ms
    )
    VALUES
      ('seed-rev-1', 'platform', 'cust-1', 'seed-ord-1', 'seed-item-1', 'prod-a', 'm-one', 5, 'Great', 500),
      ('seed-rev-2', 'platform', 'cust-2', 'seed-ord-2', 'seed-item-2', 'prod-a', 'm-one', 3, 'Okay', 600),
      ('seed-rev-3', 'platform', 'cust-1', 'seed-ord-3', 'seed-item-3', 'prod-f', 'm-two', 1, 'Other product', 700),
      ('seed-rev-4', 'platform', 'ghost', 'seed-ord-4', 'seed-item-4', 'prod-d', 'm-one', 2, 'Mystery', 450)
  `

  yield* sql`
    INSERT INTO banners (id, title, image_url, link_type, link_target, sort, active, start_at_ms, end_at_ms, created_at_ms, updated_at_ms)
    VALUES
      ('banner-active-1', 'Second', 'https://img/1.png', 'none', NULL, 2, true, NULL, NULL, 0, 0),
      ('banner-active-2', 'First', 'https://img/2.png', 'search', NULL, 1, true, 1000000, 1000001, 0, 0),
      ('banner-expired', 'Expired', 'https://img/3.png', 'none', NULL, 0, true, NULL, 1000000, 0, 0),
      ('banner-future', 'Future', 'https://img/4.png', 'none', NULL, 0, true, 1000001, NULL, 0, 0),
      ('banner-inactive', 'Inactive', 'https://img/5.png', 'none', NULL, 0, false, NULL, NULL, 0, 0)
  `

  yield* sql`
    INSERT INTO recommendation_slots (id, key, title, sort, active, created_at_ms, updated_at_ms)
    VALUES
      ('slot-main', 'featured', 'Featured', 1, true, 0, 0),
      ('slot-empty', 'empty', 'Empty', 2, true, 0, 0),
      ('slot-off', 'hidden', 'Hidden', 0, false, 0, 0)
  `

  yield* sql`
    INSERT INTO recommendation_items (slot_id, product_id, sort, created_at_ms)
    VALUES
      ('slot-main', 'prod-a', 2, 0),
      ('slot-main', 'prod-b', 1, 0),
      ('slot-main', 'prod-f', 0, 0),
      ('slot-main', 'prod-c', 0, 0),
      ('slot-main', 'prod-g', 0, 0),
      ('slot-empty', 'prod-c', 0, 0),
      ('slot-off', 'prod-a', 0, 0)
  `

  yield* sql`
    INSERT INTO activity_sections (id, title, tag, description, sort, active, start_at_ms, end_at_ms, created_at_ms, updated_at_ms)
    VALUES
      ('act-main', 'Main Sale', 'sale', 'Main activity', 2, true, NULL, NULL, 0, 0),
      ('act-second', 'Second Sale', 'second', 'Second activity', 1, true, 1000000, 1000001, 0, 0),
      ('act-ended', 'Ended', 'ended', 'Ended activity', 0, true, 999999, 1000000, 0, 0),
      ('act-future', 'Future', 'future', 'Future activity', 0, true, 1000001, NULL, 0, 0),
      ('act-inactive', 'Inactive', 'hidden', 'Inactive activity', 0, false, NULL, NULL, 0, 0)
  `

  yield* sql`
    INSERT INTO activity_section_products (section_id, product_id, sort, created_at_ms)
    VALUES
      ('act-main', 'prod-a', 2, 0),
      ('act-main', 'prod-b', 1, 0),
      ('act-main', 'prod-c', 0, 0),
      ('act-second', 'prod-f', 0, 0),
      ('act-ended', 'prod-a', 0, 0)
  `
})

const addressInput = (overrides: Partial<CustomerAddressInput>): CustomerAddressInput => ({
  recipientName: "Alice",
  phone: "13800000000",
  province: "Province",
  city: "City",
  district: "District",
  detail: "Street 1",
  isDefault: false,
  ...overrides
})

const summaryFields = [
  "category",
  "categoryId",
  "createdAtMs",
  "currency",
  "description",
  "id",
  "inStock",
  "priceMaxCents",
  "priceMinCents",
  "rating",
  "salesCount",
  "shop",
  "tenantId",
  "title",
  "totalAvailable",
  "updatedAtMs"
]

layer(StorefrontTestLive)("storefront read and customer profile", (it) => {
  it.effect("public storefront reads enforce visibility, filtering, sorting and pagination", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(1_000_000)
      yield* seed
      const storefront = yield* PublicStorefrontService

      const tree = yield* storefront.categories()
      const root = tree.find((node) => node.id === "cat-root-electronics")
      assert.isDefined(root)
      assert.deepStrictEqual(root?.children.map((child) => child.id), ["cat-laptops", "cat-phones"])
      assert.isUndefined(tree.find((node) => node.id === "cat-root-inactive"))
      assert.isUndefined(root?.children.find((child) => child.id === "cat-child-inactive"))

      const list = (query: ProductListQuery) => storefront.listProducts(query)
      const newest = yield* list({ page: 1, pageSize: 12 })
      assert.strictEqual(newest.total, 4)
      assert.deepStrictEqual(newest.items.map((item) => item.id), ["prod-f", "prod-d", "prod-b", "prod-a"])
      assert.strictEqual(newest.page, 1)
      assert.strictEqual(newest.pageSize, 12)

      const prodA = newest.items.find((item) => item.id === "prod-a")
      assert.isDefined(prodA)
      if (prodA === undefined) return yield* Effect.die("missing prod-a")
      assert.deepStrictEqual(Object.keys(prodA).sort(), summaryFields)
      assert.strictEqual(prodA.priceMinCents, 1000)
      assert.strictEqual(prodA.priceMaxCents, 1500)
      assert.strictEqual(prodA.currency, "CNY")
      assert.strictEqual(prodA.totalAvailable, 5)
      assert.isTrue(prodA.inStock)
      assert.strictEqual(prodA.salesCount, 6)
      assert.deepStrictEqual(prodA.rating, { average: 4, count: 2 })
      assert.deepStrictEqual(prodA.category, { id: "cat-phones", slug: "phones", name: "Phones" })
      assert.deepStrictEqual(prodA.shop, {
        tenantId: "m-one",
        slug: "shop-one",
        name: "Merchant One",
        displayName: "Shop One Display",
        logoUrl: "https://logo.example/one.png",
        announcement: "Hello"
      })

      const prodB = newest.items.find((item) => item.id === "prod-b")
      assert.isDefined(prodB)
      assert.strictEqual(prodB?.totalAvailable, 0)
      assert.isFalse(prodB?.inStock)
      assert.strictEqual(prodB?.salesCount, 0)
      assert.deepStrictEqual(prodB?.rating, { average: null, count: 0 })

      const prodD = newest.items.find((item) => item.id === "prod-d")
      assert.strictEqual(prodD?.categoryId, "cat-child-inactive")
      assert.isNull(prodD?.category)
      assert.deepStrictEqual(prodD?.rating, { average: 2, count: 1 })

      const prodF = newest.items.find((item) => item.id === "prod-f")
      assert.deepStrictEqual(prodF?.shop, {
        tenantId: "m-two",
        slug: "shop-two",
        name: "Merchant Two",
        displayName: "Merchant Two",
        logoUrl: null,
        announcement: null
      })

      const priceAsc = yield* list({ sort: "price_asc", page: 1, pageSize: 12 })
      assert.deepStrictEqual(priceAsc.items.map((item) => item.id), ["prod-b", "prod-d", "prod-a", "prod-f"])
      const priceDesc = yield* list({ sort: "price_desc", page: 1, pageSize: 12 })
      assert.deepStrictEqual(priceDesc.items.map((item) => item.id), ["prod-f", "prod-a", "prod-d", "prod-b"])
      const sales = yield* list({ sort: "sales", page: 1, pageSize: 12 })
      assert.deepStrictEqual(sales.items.map((item) => item.id), ["prod-a", "prod-b", "prod-d", "prod-f"])

      const byTitle = yield* list({ q: "alpha", page: 1, pageSize: 12 })
      assert.deepStrictEqual(byTitle.items.map((item) => item.id), ["prod-a"])
      const byDescription = yield* list({ q: "FAST", page: 1, pageSize: 12 })
      assert.deepStrictEqual(byDescription.items.map((item) => item.id), ["prod-b"])
      const wildcard = yield* list({ q: "_", page: 1, pageSize: 12 })
      assert.strictEqual(wildcard.total, 0)

      const byChildId = yield* list({ category: "cat-phones", page: 1, pageSize: 12 })
      assert.deepStrictEqual(byChildId.items.map((item) => item.id), ["prod-a"])
      const byChildSlug = yield* list({ category: "phones", page: 1, pageSize: 12 })
      assert.deepStrictEqual(byChildSlug.items.map((item) => item.id), ["prod-a"])
      const byRootId = yield* list({ category: "cat-root-electronics", page: 1, pageSize: 12 })
      assert.deepStrictEqual(byRootId.items.map((item) => item.id), ["prod-f", "prod-b", "prod-a"])
      const byRootSlug = yield* list({ category: "electronics", page: 1, pageSize: 12 })
      assert.deepStrictEqual(byRootSlug.items.map((item) => item.id), ["prod-f", "prod-b", "prod-a"])
      const byInactiveCategory = yield* list({ category: "cat-root-inactive", page: 1, pageSize: 12 })
      assert.strictEqual(byInactiveCategory.total, 0)
      const byMissingCategory = yield* list({ category: "nope", page: 1, pageSize: 12 })
      assert.strictEqual(byMissingCategory.total, 0)

      const minPrice = yield* list({ minPrice: 600, page: 1, pageSize: 12 })
      assert.deepStrictEqual(minPrice.items.map((item) => item.id), ["prod-f", "prod-d", "prod-a"])
      const maxPrice = yield* list({ maxPrice: 800, page: 1, pageSize: 12 })
      assert.deepStrictEqual(maxPrice.items.map((item) => item.id), ["prod-d", "prod-b"])
      const priceRange = yield* list({ minPrice: 600, maxPrice: 800, page: 1, pageSize: 12 })
      assert.deepStrictEqual(priceRange.items.map((item) => item.id), ["prod-d"])

      const pageOne = yield* list({ page: 1, pageSize: 2 })
      assert.deepStrictEqual(pageOne.items.map((item) => item.id), ["prod-f", "prod-d"])
      assert.strictEqual(pageOne.total, 4)
      const pageTwo = yield* list({ page: 2, pageSize: 2 })
      assert.deepStrictEqual(pageTwo.items.map((item) => item.id), ["prod-b", "prod-a"])
      const pageBeyond = yield* list({ page: 5, pageSize: 2 })
      assert.strictEqual(pageBeyond.total, 4)
      assert.strictEqual(pageBeyond.items.length, 0)
      const clamped = yield* list({ page: 0, pageSize: 100 })
      assert.strictEqual(clamped.page, 1)
      assert.strictEqual(clamped.pageSize, 50)

      const detail = yield* storefront.getProduct("prod-a", 1, 1)
      assert.deepStrictEqual(Object.keys(detail).sort(), [
        ...summaryFields,
        "categoryPath",
        "reviews",
        "skus"
      ].sort())
      assert.deepStrictEqual(detail.skus, [
        { id: "sku-a1", name: "Alpha Small", priceCents: 1000, currency: "CNY", available: 5 },
        { id: "sku-a2", name: "Alpha Large", priceCents: 1500, currency: "CNY", available: 0 }
      ])
      assert.deepStrictEqual(detail.categoryPath, [
        { id: "cat-root-electronics", slug: "electronics", name: "Electronics" },
        { id: "cat-phones", slug: "phones", name: "Phones" }
      ])
      assert.strictEqual(detail.reviews.total, 2)
      assert.strictEqual(detail.reviews.page, 1)
      assert.strictEqual(detail.reviews.pageSize, 1)
      assert.deepStrictEqual(detail.reviews.items, [
        {
          id: "seed-rev-2",
          authorName: "B***",
          rating: 3,
          content: "Okay",
          createdAtMs: 600
        }
      ])
      assert.deepStrictEqual(Object.keys(detail.reviews.items[0] ?? {}).sort(), [
        "authorName",
        "content",
        "createdAtMs",
        "id",
        "rating"
      ])
      const detailPageTwo = yield* storefront.getProduct("prod-a", 2, 1)
      assert.deepStrictEqual(detailPageTwo.reviews.items.map((item) => item.authorName), ["A***"])

      const legacyDetail = yield* storefront.getProduct("prod-d", 1, 12)
      assert.deepStrictEqual(legacyDetail.categoryPath, [])
      assert.strictEqual(legacyDetail.reviews.total, 1)
      assert.strictEqual(legacyDetail.reviews.items[0]?.authorName, "匿名用户")

      const hiddenProduct = yield* storefront.getProduct("prod-c", 1, 12).pipe(Effect.flip)
      assert.strictEqual(hiddenProduct._tag, "NotFoundError")
      const draftProduct = yield* storefront.getProduct("prod-e", 1, 12).pipe(Effect.flip)
      assert.strictEqual(draftProduct._tag, "NotFoundError")
      const suspendedProduct = yield* storefront.getProduct("prod-g", 1, 12).pipe(Effect.flip)
      assert.strictEqual(suspendedProduct._tag, "NotFoundError")

      const shops = yield* storefront.listShops()
      assert.deepStrictEqual(shops.shops.map((shop) => shop.slug), ["shop-one", "shop-two"])
      assert.deepStrictEqual(shops.shops[0], {
        tenantId: "m-one",
        slug: "shop-one",
        name: "Merchant One",
        displayName: "Shop One Display",
        logoUrl: "https://logo.example/one.png",
        announcement: "Hello",
        productCount: 3
      })
      assert.deepStrictEqual(shops.shops[1], {
        tenantId: "m-two",
        slug: "shop-two",
        name: "Merchant Two",
        displayName: "Merchant Two",
        logoUrl: null,
        announcement: null,
        productCount: 1
      })

      const shopDetail = yield* storefront.getShop("shop-one")
      assert.strictEqual(shopDetail.shop.productCount, 3)
      assert.deepStrictEqual(shopDetail.products.map((item) => item.id), ["prod-d", "prod-b", "prod-a"])
      const hiddenShop = yield* storefront.getShop("shop-three").pipe(Effect.flip)
      assert.strictEqual(hiddenShop._tag, "NotFoundError")
      const missingShop = yield* storefront.getShop("no-such-shop").pipe(Effect.flip)
      assert.strictEqual(missingShop._tag, "NotFoundError")

      const activities = yield* storefront.listActivities()
      assert.deepStrictEqual(activities.sections.map((section) => section.id), ["act-second", "act-main"])
      assert.deepStrictEqual(Object.keys(activities.sections[0] ?? {}).sort(), [
        "description",
        "endAtMs",
        "id",
        "sort",
        "startAtMs",
        "tag",
        "title"
      ])

      const activityMain = yield* storefront.getActivity("act-main")
      assert.strictEqual(activityMain.section.id, "act-main")
      assert.deepStrictEqual(activityMain.products.map((item) => item.id), ["prod-b", "prod-a"])
      const activitySecond = yield* storefront.getActivity("act-second")
      assert.deepStrictEqual(activitySecond.products.map((item) => item.id), ["prod-f"])
      const endedActivity = yield* storefront.getActivity("act-ended").pipe(Effect.flip)
      assert.strictEqual(endedActivity._tag, "NotFoundError")
      const futureActivity = yield* storefront.getActivity("act-future").pipe(Effect.flip)
      assert.strictEqual(futureActivity._tag, "NotFoundError")
      const inactiveActivity = yield* storefront.getActivity("act-inactive").pipe(Effect.flip)
      assert.strictEqual(inactiveActivity._tag, "NotFoundError")

      const home = yield* storefront.home()
      assert.deepStrictEqual(home.banners.map((banner) => banner.id), ["banner-active-2", "banner-active-1"])
      assert.strictEqual(home.recommendations.length, 1)
      assert.strictEqual(home.recommendations[0]?.key, "featured")
      assert.deepStrictEqual(
        home.recommendations[0]?.products.map((item) => item.id),
        ["prod-f", "prod-b", "prod-a"]
      )
      assert.deepStrictEqual(home.activities.map((section) => section.id), ["act-second", "act-main"])
      const homeRoot = home.categories.find((node) => node.id === "cat-root-electronics")
      assert.deepStrictEqual(
        homeRoot?.children.map((child) => child.id),
        ["cat-laptops", "cat-phones"]
      )
    })
  )

  it.effect("customer profile manages addresses, favorites and completed-order reviews", () =>
    Effect.gen(function*() {
      yield* TestClock.setTime(2_000_000)
      const profile = yield* CustomerProfileService

      assert.deepStrictEqual(yield* profile.listAddresses(customer), [])

      const invalidAddress = yield* profile
        .createAddress(customer, addressInput({ recipientName: "   " }))
        .pipe(Effect.flip)
      assert.strictEqual(invalidAddress._tag, "ValidationError")

      yield* TestClock.setTime(2_001_000)
      const add1 = yield* profile.createAddress(
        customer,
        addressInput({ detail: "  First Road  ", isDefault: false })
      )
      assert.isTrue(add1.isDefault)
      assert.strictEqual(add1.detail, "First Road")
      assert.strictEqual(add1.tenantId, "platform")
      assert.strictEqual(add1.customerId, "cust-1")

      yield* TestClock.setTime(2_002_000)
      const add2 = yield* profile.createAddress(
        customer,
        addressInput({ recipientName: "Bob", detail: "Second Road", isDefault: false })
      )
      assert.isFalse(add2.isDefault)

      yield* TestClock.setTime(2_003_000)
      const add3 = yield* profile.createAddress(
        customer,
        addressInput({ recipientName: "Carol", detail: "Third Road", isDefault: true })
      )
      assert.isTrue(add3.isDefault)

      const afterCreate = yield* profile.listAddresses(customer)
      assert.deepStrictEqual(afterCreate.map((address) => address.id), [add3.id, add2.id, add1.id])

      yield* TestClock.setTime(2_004_000)
      const promoted = yield* profile.updateAddress(
        customer,
        add1.id,
        addressInput({ detail: "First Road Updated", isDefault: true })
      )
      assert.isTrue(promoted.isDefault)
      assert.strictEqual(promoted.detail, "First Road Updated")
      assert.strictEqual(promoted.updatedAtMs, 2_004_000)

      const unsetDefault = yield* profile
        .updateAddress(customer, add1.id, addressInput({ isDefault: false }))
        .pipe(Effect.flip)
      assert.strictEqual(unsetDefault._tag, "ValidationError")

      const afterPromote = yield* profile.listAddresses(customer)
      assert.deepStrictEqual(afterPromote.map((address) => address.id), [add1.id, add3.id, add2.id])
      assert.isFalse(afterPromote.find((address) => address.id === add3.id)?.isDefault ?? true)

      const missingUpdate = yield* profile
        .updateAddress(customer, "missing-address", addressInput({}))
        .pipe(Effect.flip)
      assert.strictEqual(missingUpdate._tag, "NotFoundError")

      const chosen = yield* profile.setDefaultAddress(customer, add2.id)
      assert.isTrue(chosen.isDefault)
      const afterSetDefault = yield* profile.listAddresses(customer)
      assert.deepStrictEqual(afterSetDefault.map((address) => address.id), [add2.id, add3.id, add1.id])
      assert.strictEqual(afterSetDefault.filter((address) => address.isDefault).length, 1)

      yield* profile.deleteAddress(customer, add2.id)
      const afterDeleteDefault = yield* profile.listAddresses(customer)
      assert.deepStrictEqual(afterDeleteDefault.map((address) => address.id), [add1.id, add3.id])
      assert.isTrue(afterDeleteDefault.find((address) => address.id === add1.id)?.isDefault ?? false)
      assert.strictEqual(afterDeleteDefault.filter((address) => address.isDefault).length, 1)

      yield* profile.deleteAddress(customer, add3.id)
      const afterDeleteNonDefault = yield* profile.listAddresses(customer)
      assert.deepStrictEqual(afterDeleteNonDefault.map((address) => address.id), [add1.id])
      assert.isTrue(afterDeleteNonDefault[0]?.isDefault ?? false)

      const missingDelete = yield* profile.deleteAddress(customer, "missing-address").pipe(Effect.flip)
      assert.strictEqual(missingDelete._tag, "NotFoundError")
      const missingDefault = yield* profile.setDefaultAddress(customer, "missing-address").pipe(Effect.flip)
      assert.strictEqual(missingDefault._tag, "NotFoundError")
      assert.deepStrictEqual(yield* profile.listAddresses(otherCustomer), [])

      yield* TestClock.setTime(2_010_000)
      const favoriteA = yield* profile.addFavorite(customer, "prod-a")
      assert.strictEqual(favoriteA.tenantId, "platform")
      assert.strictEqual(favoriteA.customerId, "cust-1")
      assert.strictEqual(favoriteA.productId, "prod-a")
      const favoriteAReplay = yield* profile.addFavorite(customer, "prod-a")
      assert.strictEqual(favoriteAReplay.id, favoriteA.id)
      assert.strictEqual(favoriteAReplay.createdAtMs, favoriteA.createdAtMs)

      yield* TestClock.setTime(2_011_000)
      const favoriteF = yield* profile.addFavorite(customer, "prod-f")
      assert.notStrictEqual(favoriteF.id, favoriteA.id)

      const invisibleFavorite = yield* profile.addFavorite(customer, "prod-c").pipe(Effect.flip)
      assert.strictEqual(invisibleFavorite._tag, "NotFoundError")
      const suspendedFavorite = yield* profile.addFavorite(customer, "prod-g").pipe(Effect.flip)
      assert.strictEqual(suspendedFavorite._tag, "NotFoundError")
      const emptyFavorite = yield* profile.addFavorite(customer, "  ").pipe(Effect.flip)
      assert.strictEqual(emptyFavorite._tag, "ValidationError")

      const favorites = yield* profile.listFavorites(customer)
      assert.deepStrictEqual(favorites.map((item) => item.id), ["prod-f", "prod-a"])
      assert.deepStrictEqual(yield* profile.listFavorites(otherCustomer), [])

      yield* profile.removeFavorite(customer, "prod-a")
      yield* profile.removeFavorite(customer, "prod-a")
      const favoritesAfterRemove = yield* profile.listFavorites(customer)
      assert.deepStrictEqual(favoritesAfterRemove.map((item) => item.id), ["prod-f"])

      const badRating = yield* profile
        .createReview(customer, "m-one", "ord-1", "item-1", { rating: 6, content: "Fine" })
        .pipe(Effect.flip)
      assert.strictEqual(badRating._tag, "ValidationError")
      const emptyContent = yield* profile
        .createReview(customer, "m-one", "ord-1", "item-1", { rating: 4, content: "  " })
        .pipe(Effect.flip)
      assert.strictEqual(emptyContent._tag, "ValidationError")
      const platformReview = yield* profile
        .createReview(customer, "platform", "ord-1", "item-1", { rating: 4, content: "Fine" })
        .pipe(Effect.flip)
      assert.strictEqual(platformReview._tag, "ValidationError")
      const foreignOrder = yield* profile
        .createReview(customer, "m-one", "ord-2", "item-2", { rating: 4, content: "Fine" })
        .pipe(Effect.flip)
      assert.strictEqual(foreignOrder._tag, "NotFoundError")
      const missingItem = yield* profile
        .createReview(customer, "m-one", "ord-1", "missing-item", { rating: 4, content: "Fine" })
        .pipe(Effect.flip)
      assert.strictEqual(missingItem._tag, "NotFoundError")
      const notCompleted = yield* profile
        .createReview(customer, "m-one", "ord-4", "item-4", { rating: 4, content: "Fine" })
        .pipe(Effect.flip)
      assert.strictEqual(notCompleted._tag, "PolicyRejectedError")
      if (notCompleted._tag === "PolicyRejectedError") {
        assert.strictEqual(notCompleted.code, "order_not_completed")
      }

      const review = yield* profile.createReview(customer, "m-one", "ord-1", "item-1", {
        rating: 4,
        content: "  Nice product  "
      })
      assert.strictEqual(review.tenantId, "platform")
      assert.strictEqual(review.customerId, "cust-1")
      assert.strictEqual(review.orderId, "ord-1")
      assert.strictEqual(review.orderItemId, "item-1")
      assert.strictEqual(review.productId, "prod-a")
      assert.strictEqual(review.merchantTenantId, "m-one")
      assert.strictEqual(review.rating, 4)
      assert.strictEqual(review.content, "Nice product")
      assert.strictEqual(review.createdAtMs, 2_011_000)

      const duplicateReview = yield* profile
        .createReview(customer, "m-one", "ord-1", "item-1", { rating: 5, content: "Again" })
        .pipe(Effect.flip)
      assert.strictEqual(duplicateReview._tag, "ConflictError")

      const storefront = yield* PublicStorefrontService
      const updatedDetail = yield* storefront.getProduct("prod-a", 1, 12)
      assert.strictEqual(updatedDetail.rating.count, 3)
      assert.strictEqual(updatedDetail.rating.average, 4)
      assert.strictEqual(updatedDetail.reviews.total, 3)
      assert.strictEqual(updatedDetail.reviews.items[0]?.content, "Nice product")
      assert.strictEqual(updatedDetail.reviews.items[0]?.authorName, "A***")
    })
  )
})
