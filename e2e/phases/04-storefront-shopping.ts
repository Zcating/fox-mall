import { expect, test } from "@playwright/test"
import type { PhaseContext } from "../context"
import {
  decodeSession,
  expectRecord,
  fieldArray,
  fieldNumber,
  fieldRecord,
  fieldString,
  loginApi,
  platformAdminCredentials,
  recordsOf,
  urls
} from "../helpers"
import type { OrderState } from "../state"

const cny = (cents: number): string => `¥${(cents / 100).toFixed(2)}`

const findRecord = (
  records: ReadonlyArray<Record<string, unknown>>,
  key: string,
  value: string,
  label: string
): Record<string, unknown> => {
  const found = records.find((record) => record[key] === value)
  if (found === undefined) throw new Error(`${label}: no record found for ${key}=${value}`)
  return found
}

const firstItemId = (
  records: ReadonlyArray<Record<string, unknown>>,
  label: string
): string => {
  const first = records[0]
  if (first === undefined) throw new Error(`${label}: expected at least one record`)
  return fieldString(first, "id", label)
}

const pathPartsOf = (url: string): ReadonlyArray<string> =>
  new URL(url).pathname.split("/").filter((part) => part.length > 0)

const readOrderView = async (
  ctx: PhaseContext,
  token: string,
  tenantId: string,
  orderId: string
): Promise<Record<string, unknown>> =>
  expectRecord(
    await ctx.api({
      path: `/storefront/orders/${tenantId}/${orderId}`,
      token,
      expectStatus: 200
    }),
    `order view ${orderId}`
  )

const fillOrderFromView = (
  view: Record<string, unknown>,
  target: OrderState,
  expected: {
    readonly tenantId: string
    readonly skuId: string
    readonly subtotalCents: number
    readonly payableCents: number
  },
  label: string
): void => {
  const order = fieldRecord(view, "order", label)
  const items = recordsOf(view, "items", label)
  const item = items[0]
  if (item === undefined) throw new Error(`${label}: expected an order item`)
  expect(items.length, `${label}: order item count`).toBe(1)
  expect(fieldString(order, "tenantId", label)).toBe(expected.tenantId)
  expect(fieldString(order, "status", label)).toBe("pending_payment")
  expect(fieldString(order, "couponCode", label)).toBe("WELCOME")
  expect(fieldNumber(order, "subtotalCents", label)).toBe(expected.subtotalCents)
  expect(fieldNumber(order, "discountCents", label)).toBe(500)
  expect(fieldNumber(order, "payableCents", label)).toBe(expected.payableCents)
  expect(fieldNumber(order, "paidCents", label)).toBe(0)
  expect(fieldNumber(order, "commissionCents", label)).toBe(0)
  expect(fieldString(item, "skuId", label)).toBe(expected.skuId)
  target.tenantId = expected.tenantId
  target.orderId = fieldString(order, "id", label)
  target.orderNo = fieldString(order, "orderNo", label)
  target.itemId = fieldString(item, "id", label)
  target.skuId = expected.skuId
  target.subtotalCents = expected.subtotalCents
  target.discountCents = 500
  target.payableCents = expected.payableCents
}

export const runPhase04 = async (ctx: PhaseContext): Promise<void> => {
  const { page, state } = ctx
  const merchantA = state.merchants.a
  const merchantB = state.merchants.b
  const productA1 = state.products.a1
  const productA2 = state.products.a2
  const productB1 = state.products.b1

  const queryParam = (key: string): string | null => {
    const value = new URL(page.url()).searchParams.get(key)
    if (value === null) return null
    return value.length >= 2 && value.startsWith("\"") && value.endsWith("\"")
      ? value.slice(1, -1)
      : value
  }

  await test.step("消费者通过商城 UI 注册并登录", async () => {
    const email = `e2e-customer-${state.suffix}@foxmall.test`
    const password = "e2e-customer-pass"
    const name = "E2E 消费者"
    state.customer.email = email
    state.customer.password = password
    state.customer.name = name

    await page.goto(`${urls.storefront}/register`)
    await expect(page.getByTestId("register-submit-button")).toBeVisible()
    await ctx.shot("storefront-register")
    await page.getByTestId("register-email-input").fill(email)
    await page.getByTestId("register-name-input").fill(name)
    await page.getByTestId("register-password-input").fill(password)
    await page.getByTestId("register-submit-button").click()
    await page.waitForURL((url) => url.pathname === "/")
    await expect(page.getByTestId("storefront-user-name")).toContainText(name)

    const loginBody = await ctx.api({
      method: "POST",
      path: "/storefront/auth/login",
      body: { username: email, password },
      expectStatus: 200
    })
    const session = decodeSession(loginBody, "storefront login")
    expect(session.actor.email).toBe(email)
    state.customer.token = session.token
    state.customer.userId = session.actor.userId
    expect(state.customer.token.length).toBeGreaterThan(0)

    const me = expectRecord(
      await ctx.api({ path: "/auth/me", token: state.customer.token, expectStatus: 200 }),
      "auth me"
    )
    expect(fieldString(me, "userId", "auth me")).toBe(state.customer.userId)
    expect(fieldString(me, "email", "auth me")).toBe(email)
    expect(fieldArray(me, "roles", "auth me")).toContain("customer")
    ctx.log(`customer registered email=${email} userId=${state.customer.userId}`)
    ctx.persist()
  })

  await test.step("商城首页展示轮播、类目、推荐位与活动并核对后端", async () => {
    await page.goto(`${urls.storefront}/`)
    await expect(page.getByTestId("home-page")).toBeVisible()
    const banner = page.getByTestId("banner-carousel")
    await expect(banner).toBeVisible()
    await expect(banner).toContainText(state.content.bannerTitle)
    const categories = page.getByTestId("home-categories")
    await expect(categories).toBeVisible()
    await expect(categories).toContainText(state.categories.root.name)
    await expect(categories).toContainText("默认分类")
    const recommendations = page.getByTestId("home-recommendations")
    await expect(recommendations).toBeVisible()
    await expect(recommendations).toContainText(state.content.slotTitle)
    await expect(recommendations).toContainText(productA1.title)
    await expect(recommendations).toContainText(productA2.title)
    await expect(recommendations).toContainText(productB1.title)
    const activities = page.getByTestId("home-activities")
    await expect(activities).toBeVisible()
    await expect(activities).toContainText(state.content.activityTitle)
    await expect(activities).toContainText(state.content.activityTag)

    const home = expectRecord(
      await ctx.api({ path: "/storefront/home", expectStatus: 200 }),
      "storefront home"
    )
    const bannerRecord = findRecord(
      recordsOf(home, "banners", "storefront home"),
      "id",
      state.content.bannerId,
      "storefront home banners"
    )
    expect(fieldString(bannerRecord, "title", "storefront home banner")).toBe(state.content.bannerTitle)
    const homeCategories = recordsOf(home, "categories", "storefront home")
    const rootCategory = findRecord(
      homeCategories,
      "id",
      state.categories.root.id,
      "storefront home categories"
    )
    expect(fieldString(rootCategory, "name", "storefront home category")).toBe(state.categories.root.name)
    const childCategory = findRecord(
      recordsOf(rootCategory, "children", "storefront home category"),
      "id",
      state.categories.child.id,
      "storefront home children"
    )
    expect(fieldString(childCategory, "slug", "storefront home child")).toBe(state.categories.child.slug)
    expect(homeCategories.some((category) => category["name"] === "默认分类")).toBe(true)
    const slot = findRecord(
      recordsOf(home, "recommendations", "storefront home"),
      "key",
      state.content.slotKey,
      "storefront home recommendations"
    )
    expect(fieldString(slot, "title", "storefront home slot")).toBe(state.content.slotTitle)
    const slotProductIds = recordsOf(slot, "products", "storefront home slot").map((product) =>
      fieldString(product, "id", "storefront home slot product")
    )
    expect(slotProductIds).toContain(productA1.id)
    expect(slotProductIds).toContain(productA2.id)
    expect(slotProductIds).toContain(productB1.id)
    const activity = findRecord(
      recordsOf(home, "activities", "storefront home"),
      "id",
      state.content.activityId,
      "storefront home activities"
    )
    expect(fieldString(activity, "title", "storefront home activity")).toBe(state.content.activityTitle)
    expect(fieldString(activity, "tag", "storefront home activity")).toBe(state.content.activityTag)
    await ctx.shot("storefront-home")
  })

  await test.step("关键词搜索商品", async () => {
    await page.goto(`${urls.storefront}/products`)
    await expect(page.getByTestId("products-page")).toBeVisible()
    await expect(page.getByTestId("products-grid")).toBeVisible()
    await page.getByTestId("products-search-input").fill("香薰礼盒")
    await page.getByTestId("products-search-submit").click()
    await expect(page).toHaveURL(/q=/)
    await expect.poll(() => queryParam("q")).toBe("香薰礼盒")
    const grid = page.getByTestId("products-grid")
    await expect(grid).toContainText(productA1.title)
    await expect(grid).not.toContainText(productA2.title)
    await expect(grid).not.toContainText(productB1.title)

    const result = expectRecord(
      await ctx.api({
        path: `/storefront/products?q=${encodeURIComponent("香薰礼盒")}&page=1&pageSize=12`,
        expectStatus: 200
      }),
      "keyword search"
    )
    const ids = recordsOf(result, "items", "keyword search").map((item) =>
      fieldString(item, "id", "keyword search item")
    )
    expect(ids).toContain(productA1.id)
    expect(ids).not.toContain(productA2.id)
    expect(ids).not.toContain(productB1.id)
    await ctx.shot("storefront-search")
  })

  await test.step("按分类筛选商品", async () => {
    await page.goto(`${urls.storefront}/products`)
    await page.getByTestId("products-category-select").selectOption(state.categories.child.slug)
    await expect.poll(() => queryParam("category")).toBe(state.categories.child.slug)
    const grid = page.getByTestId("products-grid")
    await expect(grid).toContainText(productA1.title)
    await expect(grid).toContainText(productB1.title)
    await expect(grid).not.toContainText(productA2.title)

    const result = expectRecord(
      await ctx.api({
        path: `/storefront/products?category=${encodeURIComponent(state.categories.child.slug)}&page=1&pageSize=12`,
        expectStatus: 200
      }),
      "category filter"
    )
    const ids = recordsOf(result, "items", "category filter").map((item) =>
      fieldString(item, "id", "category filter item")
    )
    expect(ids).toContain(productA1.id)
    expect(ids).toContain(productB1.id)
    expect(ids).not.toContain(productA2.id)
  })

  await test.step("按价格区间筛选商品", async () => {
    await page.goto(`${urls.storefront}/products`)
    await page.getByTestId("products-min-price-input").fill("40")
    await page.getByTestId("products-max-price-input").fill("100")
    await page.getByTestId("products-search-submit").click()
    await expect.poll(() => queryParam("minPrice")).toBe("4000")
    await expect.poll(() => queryParam("maxPrice")).toBe("10000")
    const grid = page.getByTestId("products-grid")
    await expect(grid).toContainText(productA2.title)
    await expect(grid).toContainText(productB1.title)
    await expect(grid).not.toContainText(productA1.title)

    const result = expectRecord(
      await ctx.api({ path: "/storefront/products?minPrice=4000&maxPrice=10000&page=1&pageSize=12", expectStatus: 200 }),
      "price filter"
    )
    const ids = recordsOf(result, "items", "price filter").map((item) =>
      fieldString(item, "id", "price filter item")
    )
    expect(ids).toContain(productA2.id)
    expect(ids).toContain(productB1.id)
    expect(ids).not.toContain(productA1.id)
  })

  await test.step("按价格排序商品", async () => {
    await page.goto(`${urls.storefront}/products?category=${state.categories.child.slug}`)
    const grid = page.getByTestId("products-grid")
    await expect(grid).toContainText(productA1.title)
    await expect(grid).toContainText(productB1.title)
    const firstCard = grid.getByTestId("product-card").first()

    await page.getByTestId("products-sort-select").selectOption("price_asc")
    await expect(page).toHaveURL(/sort=price_asc/)
    await expect.poll(() => queryParam("sort")).toBe("price_asc")
    await expect(firstCard).toContainText(productB1.title)

    const ascending = expectRecord(
      await ctx.api({
        path: `/storefront/products?category=${encodeURIComponent(state.categories.child.slug)}&sort=price_asc&page=1&pageSize=12`,
        expectStatus: 200
      }),
      "sort price_asc"
    )
    expect(firstItemId(recordsOf(ascending, "items", "sort price_asc"), "sort price_asc")).toBe(productB1.id)

    await page.getByTestId("products-sort-select").selectOption("price_desc")
    await expect(page).toHaveURL(/sort=price_desc/)
    await expect.poll(() => queryParam("sort")).toBe("price_desc")
    await expect(firstCard).toContainText(productA1.title)

    const descending = expectRecord(
      await ctx.api({
        path: `/storefront/products?category=${encodeURIComponent(state.categories.child.slug)}&sort=price_desc&page=1&pageSize=12`,
        expectStatus: 200
      }),
      "sort price_desc"
    )
    expect(firstItemId(recordsOf(descending, "items", "sort price_desc"), "sort price_desc")).toBe(productA1.id)
  })

  await test.step("创建分页测试商品并验证分页", async () => {
    const platform = await loginApi(
      ctx.request,
      platformAdminCredentials.username,
      platformAdminCredentials.password
    )
    for (let indexValue = 1; indexValue <= 13; indexValue += 1) {
      const index = String(indexValue).padStart(2, "0")
      const title = `E2E 分页商品 ${index} ${state.suffix}`
      const skuCode = `E2E-PAGE-${state.suffix}-${index}`
      const created = expectRecord(
        await ctx.api({
          method: "POST",
          path: "/merchant/products",
          token: merchantA.adminToken,
          body: {
            title,
            description: `E2E 分页测试商品 ${index}`,
            categoryId: state.categories.child.id,
            idempotencyKey: `e2e-page-product-${state.suffix}-${index}`
          },
          expectStatus: 200
        }),
        `create page product ${index}`
      )
      const productId = fieldString(created, "id", `create page product ${index}`)
      const skuResponse = expectRecord(
        await ctx.api({
          method: "POST",
          path: `/merchant/products/${productId}/skus`,
          token: merchantA.adminToken,
          body: { code: skuCode, name: "标准款", priceCents: 1000, currency: "CNY" },
          expectStatus: 200
        }),
        `add page sku ${index}`
      )
      const sku = findRecord(
        recordsOf(skuResponse, "skus", `add page sku ${index}`),
        "code",
        skuCode,
        `add page sku ${index}`
      )
      const skuId = fieldString(sku, "id", `add page sku ${index}`)
      await ctx.api({
        method: "POST",
        path: `/merchant/products/${productId}/submit`,
        token: merchantA.adminToken,
        expectStatus: 200
      })
      await ctx.api({
        method: "POST",
        path: `/platform/products/${productId}/review`,
        token: platform.token,
        body: { decision: "approved", note: "E2E 分页商品审核" },
        expectStatus: 200
      })
      await ctx.api({
        method: "POST",
        path: "/merchant/inventory/receive",
        token: merchantA.adminToken,
        body: {
          skuId,
          warehouseId: merchantA.warehouseId,
          quantity: 5,
          idempotencyKey: `e2e-page-receive-${state.suffix}-${index}`
        },
        expectStatus: 200
      })
    }

    const pageOne = expectRecord(
      await ctx.api({
        path: `/storefront/products?q=${encodeURIComponent("分页商品")}&page=1&pageSize=12`,
        expectStatus: 200
      }),
      "pagination page 1"
    )
    expect(fieldNumber(pageOne, "total", "pagination page 1")).toBe(13)
    expect(recordsOf(pageOne, "items", "pagination page 1").length).toBe(12)
    const pageTwo = expectRecord(
      await ctx.api({
        path: `/storefront/products?q=${encodeURIComponent("分页商品")}&page=2&pageSize=12`,
        expectStatus: 200
      }),
      "pagination page 2"
    )
    expect(recordsOf(pageTwo, "items", "pagination page 2").length).toBe(1)

    await page.goto(`${urls.storefront}/products?q=${encodeURIComponent("分页商品")}`)
    await expect.poll(() => queryParam("q")).toBe("分页商品")
    const cards = page.getByTestId("products-grid").getByTestId("product-card")
    await expect(cards).toHaveCount(12)
    const nextButton = page.getByTestId("products-page-next")
    await expect(nextButton).toBeEnabled()
    await nextButton.click()
    await expect.poll(() => queryParam("page")).toBe("2")
    await expect(cards).toHaveCount(1)
    const prevButton = page.getByTestId("products-page-prev")
    await expect(prevButton).toBeEnabled()
    await prevButton.click()
    await expect.poll(() => queryParam("page")).toBeNull()
    await expect(cards).toHaveCount(12)
    await ctx.shot("storefront-products-pagination")
  })

  await test.step("商品详情收藏并加入购物车", async () => {
    await page.goto(`${urls.storefront}/products/${productA1.id}`)
    const detail = page.getByTestId("product-detail-page")
    await expect(detail).toBeVisible()
    await expect(page.getByTestId("product-detail-title")).toContainText(productA1.title)
    await expect(page.getByTestId("product-detail-price")).toContainText("¥199.00")
    await expect(page.getByTestId("product-sku-option").first()).toBeVisible()
    await expect(page.getByTestId("product-reviews")).toBeVisible()
    const shopHeader = page.getByTestId("shop-header")
    await expect(shopHeader).toBeVisible()
    await expect(shopHeader).toContainText(merchantA.shopDisplayName)
    await expect(shopHeader).toContainText(merchantA.companyName)
    await expect(detail).toContainText(`可售 ${productA1.stockQty} 件`)

    await page.getByTestId("product-favorite-toggle").click()
    await expect(page.getByTestId("product-favorite-feedback")).toContainText("已加入收藏")
    await page.getByTestId("product-add-to-cart").click()
    const addFeedback = page.getByTestId("product-add-feedback")
    await expect(addFeedback).toBeVisible()
    await expect(addFeedback).toContainText("已加入购物车")

    const favorites = expectRecord(
      await ctx.api({ path: "/storefront/favorites", token: state.customer.token, expectStatus: 200 }),
      "favorites"
    )
    expect(
      recordsOf(favorites, "favorites", "favorites").some(
        (favorite) => fieldString(favorite, "id", "favorite") === productA1.id
      )
    ).toBe(true)

    const cart = expectRecord(
      await ctx.api({ path: "/storefront/cart", token: state.customer.token, expectStatus: 200 }),
      "cart after A1"
    )
    const groupA = findRecord(
      recordsOf(cart, "groups", "cart after A1"),
      "tenantId",
      merchantA.tenantId,
      "cart after A1 groups"
    )
    const itemA1 = findRecord(
      recordsOf(groupA, "items", "cart group A"),
      "skuId",
      productA1.skuId,
      "cart group A items"
    )
    expect(fieldNumber(itemA1, "qty", "cart item A1")).toBe(1)
    expect(fieldNumber(groupA, "subtotalCents", "cart group A")).toBe(19900)
    expect(fieldNumber(cart, "totalItems", "cart after A1")).toBe(1)
    await ctx.shot("storefront-product-detail")
  })

  await test.step("收藏页展示已收藏商品", async () => {
    await page.goto(`${urls.storefront}/favorites`)
    await expect(page.getByTestId("favorites-page")).toBeVisible()
    const favoriteItems = page.getByTestId("favorite-item")
    await expect(favoriteItems).toHaveCount(1)
    await expect(favoriteItems.first()).toContainText(productA1.title)
    const favorites = expectRecord(
      await ctx.api({ path: "/storefront/favorites", token: state.customer.token, expectStatus: 200 }),
      "favorites page"
    )
    expect(
      recordsOf(favorites, "favorites", "favorites page").some(
        (favorite) => fieldString(favorite, "id", "favorite page") === productA1.id
      )
    ).toBe(true)
    await ctx.shot("storefront-favorites")
  })

  await test.step("地址簿新增默认收货地址", async () => {
    const addressDetail = "文三路 478 号 A 座 1201"
    await page.goto(`${urls.storefront}/addresses`)
    await expect(page.getByTestId("addresses-page")).toBeVisible()
    await page.getByTestId("address-add-button").click()
    await page.getByTestId("address-recipient-input").fill(state.customer.name)
    await page.getByTestId("address-phone-input").fill("13800001234")
    await page.getByTestId("address-province-input").fill("浙江省")
    await page.getByTestId("address-city-input").fill("杭州市")
    await page.getByTestId("address-district-input").fill("西湖区")
    await page.getByTestId("address-detail-input").fill(addressDetail)
    const defaultCheckbox = page.getByTestId("address-default-checkbox")
    await defaultCheckbox.check()
    await expect(defaultCheckbox).toBeChecked()
    await page.getByTestId("address-submit-button").click()
    const addressCard = page.getByTestId("address-card").filter({ hasText: state.customer.name })
    await expect(addressCard).toBeVisible()
    await expect(addressCard).toContainText(addressDetail)

    const addressResponse = expectRecord(
      await ctx.api({ path: "/storefront/addresses", token: state.customer.token, expectStatus: 200 }),
      "addresses"
    )
    const addressRecords = recordsOf(addressResponse, "addresses", "addresses")
    const address = addressRecords.find(
      (entry) =>
        fieldString(entry, "recipientName", "address") === state.customer.name &&
        fieldString(entry, "detail", "address") === addressDetail
    )
    if (address === undefined) throw new Error("created address not found in address book")
    state.customer.addressId = fieldString(address, "id", "address")
    state.customer.addressDetail = fieldString(address, "detail", "address")
    expect(address["isDefault"]).toBe(true)
    expect(fieldString(address, "phone", "address")).toBe("13800001234")
    ctx.log(`address created id=${state.customer.addressId} default=true`)
    ctx.persist()
    await ctx.shot("storefront-addresses")
  })

  await test.step("第二家商户商品详情加入购物车", async () => {
    await page.goto(`${urls.storefront}/products/${productB1.id}`)
    await expect(page.getByTestId("product-detail-title")).toContainText(productB1.title)
    const shopHeader = page.getByTestId("shop-header")
    await expect(shopHeader).toBeVisible()
    await expect(shopHeader).toContainText(merchantB.companyName)
    await page.getByTestId("product-add-to-cart").click()
    await expect(page.getByTestId("product-add-feedback")).toContainText("已加入购物车")

    const cart = expectRecord(
      await ctx.api({ path: "/storefront/cart", token: state.customer.token, expectStatus: 200 }),
      "cart after B1"
    )
    const groupB = findRecord(
      recordsOf(cart, "groups", "cart after B1"),
      "tenantId",
      merchantB.tenantId,
      "cart after B1 groups"
    )
    const itemB1 = findRecord(
      recordsOf(groupB, "items", "cart group B"),
      "skuId",
      productB1.skuId,
      "cart group B items"
    )
    expect(fieldNumber(itemB1, "qty", "cart item B1")).toBe(1)
    expect(fieldNumber(groupB, "subtotalCents", "cart group B")).toBe(6900)
    expect(fieldNumber(cart, "totalItems", "cart after B1")).toBe(2)
  })

  await test.step("购物车按商户分组并分别选择 WELCOME 优惠券", async () => {
    await page.goto(`${urls.storefront}/cart`)
    await expect(page.getByTestId("cart-page")).toBeVisible()
    const cartGroups = page.getByTestId("cart-group")
    await expect(cartGroups).toHaveCount(2)
    const cartGroupA = page.locator(
      `[data-testid="cart-group"][data-tenant-id="${merchantA.tenantId}"]`
    )
    const cartGroupB = page.locator(
      `[data-testid="cart-group"][data-tenant-id="${merchantB.tenantId}"]`
    )
    await expect(cartGroupA).toContainText(productA1.title)
    await expect(cartGroupA).toContainText(merchantA.companyName)
    await expect(cartGroupB).toContainText(productB1.title)
    await expect(cartGroupB).toContainText(merchantB.companyName)

    const cartCouponSelector =
      '[data-testid="cart-coupon-option"][data-code="WELCOME"]:not([disabled])'
    const cartCouponA = cartGroupA.locator(cartCouponSelector)
    const cartCouponB = cartGroupB.locator(cartCouponSelector)
    await expect(cartCouponA).toHaveCount(1)
    await expect(cartCouponB).toHaveCount(1)
    await cartCouponA.click()
    await expect(cartCouponA).toHaveAttribute("aria-checked", "true")
    await expect(cartGroupA).toContainText("-¥5.00")
    await expect(cartGroupA).toContainText("¥194.00")
    await cartCouponB.click()
    await expect(cartCouponB).toHaveAttribute("aria-checked", "true")
    await expect(cartGroupB).toContainText("-¥5.00")
    await expect(cartGroupB).toContainText("¥64.00")
    await expect(page.getByTestId("cart-page")).toContainText("¥258.00")
    await ctx.shot("storefront-cart")

    const cart = expectRecord(
      await ctx.api({ path: "/storefront/cart", token: state.customer.token, expectStatus: 200 }),
      "cart with coupons"
    )
    const groups = recordsOf(cart, "groups", "cart with coupons")
    expect(groups.length).toBe(2)
    const groupARecord = findRecord(groups, "tenantId", merchantA.tenantId, "cart with coupons")
    const groupBRecord = findRecord(groups, "tenantId", merchantB.tenantId, "cart with coupons")
    expect(fieldNumber(groupARecord, "subtotalCents", "cart group A")).toBe(19900)
    expect(fieldNumber(groupBRecord, "subtotalCents", "cart group B")).toBe(6900)
    expect(fieldNumber(cart, "totalSubtotalCents", "cart with coupons")).toBe(26800)
    const assertWelcome = (group: Record<string, unknown>, label: string): number => {
      const welcome = findRecord(
        recordsOf(group, "coupons", label),
        "code",
        "WELCOME",
        `${label} coupons`
      )
      expect(welcome["eligible"]).toBe(true)
      expect(fieldNumber(welcome, "discountCents", `${label} welcome`)).toBe(500)
      expect(fieldNumber(welcome, "applicableDiscountCents", `${label} welcome`)).toBe(500)
      expect(fieldNumber(welcome, "minSubtotalCents", `${label} welcome`)).toBe(5000)
      return fieldNumber(group, "subtotalCents", label) - fieldNumber(welcome, "applicableDiscountCents", `${label} welcome`)
    }
    expect(assertWelcome(groupARecord, "cart group A")).toBe(19400)
    expect(assertWelcome(groupBRecord, "cart group B")).toBe(6400)
    expect(assertWelcome(groupARecord, "cart group A") + assertWelcome(groupBRecord, "cart group B")).toBe(25800)
  })

  await test.step("结算页按商户拆单并提交订单", async () => {
    await page.getByTestId("cart-checkout-button").click()
    await page.waitForURL((url) => url.pathname === "/checkout")
    await expect(page.getByTestId("checkout-page")).toBeVisible()
    const addressOption = page
      .getByTestId("checkout-address-option")
      .filter({ hasText: state.customer.name })
    await expect(addressOption).toBeVisible()
    await expect(addressOption).toHaveAttribute("aria-checked", "true")
    await expect(addressOption).toContainText(state.customer.addressDetail)

    const checkoutGroups = page.getByTestId("checkout-group")
    await expect(checkoutGroups).toHaveCount(2)
    const checkoutGroupA = page.locator(
      `[data-testid="checkout-group"][data-tenant-id="${merchantA.tenantId}"]`
    )
    const checkoutGroupB = page.locator(
      `[data-testid="checkout-group"][data-tenant-id="${merchantB.tenantId}"]`
    )
    const checkoutCouponSelector =
      '[data-testid="checkout-coupon-option"][data-code="WELCOME"]:not([disabled])'
    const checkoutCouponA = checkoutGroupA.locator(checkoutCouponSelector)
    const checkoutCouponB = checkoutGroupB.locator(checkoutCouponSelector)
    await expect(checkoutCouponA).toHaveCount(1)
    await expect(checkoutCouponB).toHaveCount(1)
    await checkoutCouponA.click()
    await expect(checkoutCouponA).toHaveAttribute("aria-checked", "true")
    await expect(checkoutGroupA).toContainText("-¥5.00")
    await expect(checkoutGroupA).toContainText("¥194.00")
    await checkoutCouponB.click()
    await expect(checkoutCouponB).toHaveAttribute("aria-checked", "true")
    await expect(checkoutGroupB).toContainText("-¥5.00")
    await expect(checkoutGroupB).toContainText("¥64.00")
    await expect(page.getByTestId("checkout-page")).toContainText("¥258.00")
    await ctx.shot("storefront-checkout")

    await page.getByTestId("checkout-submit-button").click()
    await expect(page.getByTestId("checkout-success")).toBeVisible()
    await expect(page.getByTestId("checkout-success-order")).toHaveCount(2)
    await ctx.shot("storefront-checkout-success")

    const ordersResponse = expectRecord(
      await ctx.api({ path: "/storefront/orders?limit=50", token: state.customer.token, expectStatus: 200 }),
      "storefront orders after checkout"
    )
    const orderViews = recordsOf(ordersResponse, "orders", "storefront orders after checkout")
    expect(orderViews.length).toBe(2)
    const viewForTenant = (tenantId: string, label: string): Record<string, unknown> => {
      const found = orderViews.find(
        (view) => fieldString(fieldRecord(view, "order", label), "tenantId", label) === tenantId
      )
      if (found === undefined) throw new Error(`${label}: order for tenant ${tenantId} not found`)
      return found
    }
    fillOrderFromView(
      viewForTenant(merchantA.tenantId, "checkout order A"),
      state.orders.a1,
      { tenantId: merchantA.tenantId, skuId: productA1.skuId, subtotalCents: 19900, payableCents: 19400 },
      "checkout order A"
    )
    fillOrderFromView(
      viewForTenant(merchantB.tenantId, "checkout order B"),
      state.orders.b1,
      { tenantId: merchantB.tenantId, skuId: productB1.skuId, subtotalCents: 6900, payableCents: 6400 },
      "checkout order B"
    )
    ctx.log(
      `checkout split: A 19400 B 6400 total 25800; orderA=${state.orders.a1.orderNo} orderB=${state.orders.b1.orderNo}`
    )
    ctx.persist()
  })

  const orderSlot = (tenantId: string): "a1" | "b1" => {
    if (tenantId === merchantA.tenantId) return "a1"
    if (tenantId === merchantB.tenantId) return "b1"
    throw new Error(`unexpected merchant tenant for order: ${tenantId}`)
  }

  const apiOrderView = async (target: OrderState): Promise<Record<string, unknown>> =>
    readOrderView(ctx, state.customer.token, target.tenantId, target.orderId)

  const bindCashierPayment = (): OrderState => {
    const parts = pathPartsOf(page.url())
    const [kind, tenantId, orderId, paymentId] = parts
    if (
      kind !== "pay" ||
      parts.length !== 4 ||
      tenantId === undefined ||
      orderId === undefined ||
      paymentId === undefined
    ) {
      throw new Error(`unexpected cashier url: ${page.url()}`)
    }
    const target = state.orders[orderSlot(tenantId)]
    expect(tenantId).toBe(target.tenantId)
    expect(orderId).toBe(target.orderId)
    target.paymentId = paymentId
    return target
  }

  const confirmCashierAndOpenOrder = async (
    target: OrderState,
    withScreenshots: boolean
  ): Promise<void> => {
    await expect(page.getByTestId("cashier-page")).toBeVisible()
    const amount = page.getByTestId("cashier-amount")
    await expect(amount).toBeVisible()
    await expect(amount).toContainText(cny(target.payableCents))
    if (withScreenshots) await ctx.shot("storefront-cashier")
    await page.getByTestId("cashier-confirm-button").click()
    await expect(page.getByTestId("cashier-success")).toBeVisible()
    if (withScreenshots) await ctx.shot("storefront-cashier-success")
    await page.getByRole("link", { name: "查看订单" }).first().click()
    await page.waitForURL((url) => url.pathname === `/orders/${target.tenantId}/${target.orderId}`)
    await expect(page.getByTestId("order-detail-page")).toBeVisible()
  }

  const waitForFulfilling = async (target: OrderState): Promise<void> => {
    await expect
      .poll(
        async () => {
          try {
            const view = await apiOrderView(target)
            return fieldString(fieldRecord(view, "order", "order detail"), "status", "order detail")
          } catch (error) {
            return error instanceof Error ? `error:${error.message}` : "error"
          }
        },
        { timeout: 30_000 }
      )
      .toBe("fulfilling")
    await page.reload()
    await expect(page.getByTestId("order-detail-page")).toBeVisible()
    const status = page.getByTestId("order-detail-status")
    await expect(status).toHaveAttribute("data-status", "fulfilling")
    await expect(status).toContainText("待发货")
    const view = await apiOrderView(target)
    const order = fieldRecord(view, "order", "order detail")
    expect(fieldString(order, "status", "order detail")).toBe("fulfilling")
    expect(fieldNumber(order, "paidCents", "order detail")).toBe(target.payableCents)
    const shipment = fieldRecord(view, "shipment", "order detail")
    expect(fieldString(shipment, "status", "order detail")).toBe("pending")
  }

  await test.step("支付第一笔订单并确认进入待发货", async () => {
    const payButton = page.getByTestId("checkout-pay-button").first()
    await expect(payButton).toBeVisible()
    await payButton.click()
    await page.waitForURL((url) => url.pathname.startsWith("/pay/"))
    const target = bindCashierPayment()
    await confirmCashierAndOpenOrder(target, true)
    await waitForFulfilling(target)
    await ctx.shot("storefront-order-fulfilling")
    ctx.log(
      `first order paid tenant=${target.tenantId} order=${target.orderId} payment=${target.paymentId}`
    )
    ctx.persist()
  })

  await test.step("从订单列表支付第二笔订单并确认进入待发货", async () => {
    const other = state.orders.a1.paymentId.length > 0 ? state.orders.b1 : state.orders.a1
    await page.goto(`${urls.storefront}/orders`)
    await expect(page.getByTestId("orders-page")).toBeVisible()
    const row = page.getByTestId("order-row").filter({ hasText: other.orderNo })
    await expect(row).toBeVisible()
    const payButton = row.getByTestId("order-row-pay-button")
    await expect(payButton).toBeVisible()
    await payButton.click()
    await page.waitForURL((url) => url.pathname.startsWith("/pay/"))
    const target = bindCashierPayment()
    expect(target.orderId).toBe(other.orderId)
    await confirmCashierAndOpenOrder(target, false)
    await waitForFulfilling(target)
    ctx.log(
      `second order paid tenant=${target.tenantId} order=${target.orderId} payment=${target.paymentId}`
    )
    ctx.persist()
  })

  await test.step("核对两笔订单支付金额与平台佣金", async () => {
    const expectations = [
      { target: state.orders.a1, commissionCents: 970, label: "merchant A order" },
      { target: state.orders.b1, commissionCents: 320, label: "merchant B order" }
    ] as const
    for (const item of expectations) {
      const view = await apiOrderView(item.target)
      const order = fieldRecord(view, "order", item.label)
      expect(fieldString(order, "status", item.label)).toBe("fulfilling")
      expect(fieldNumber(order, "payableCents", item.label)).toBe(item.target.payableCents)
      expect(fieldNumber(order, "paidCents", item.label)).toBe(item.target.payableCents)
      expect(fieldNumber(order, "commissionCents", item.label)).toBe(item.commissionCents)
      const shipment = fieldRecord(view, "shipment", item.label)
      expect(fieldString(shipment, "status", item.label)).toBe("pending")
    }
    expect(state.orders.a1.subtotalCents).toBe(19900)
    expect(state.orders.a1.discountCents).toBe(500)
    expect(state.orders.a1.payableCents).toBe(19400)
    expect(state.orders.b1.subtotalCents).toBe(6900)
    expect(state.orders.b1.discountCents).toBe(500)
    expect(state.orders.b1.payableCents).toBe(6400)
    ctx.log(
      `checkout split: A 19400 B 6400 total 25800; orderA=${state.orders.a1.orderId} paymentA=${state.orders.a1.paymentId}; orderB=${state.orders.b1.orderId} paymentB=${state.orders.b1.paymentId}; commissionA=970 commissionB=320`
    )
    ctx.persist()
  })

  ctx.persist()
}
