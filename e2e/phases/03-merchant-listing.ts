import { expect, test, type Page } from "@playwright/test"
import type { PhaseContext } from "../context"
import {
  expectRecord,
  fieldNumber,
  fieldRecord,
  fieldString,
  loginApi,
  platformAdminCredentials,
  recordsOf,
  urls
} from "../helpers"

const utcDateTimeLocal = (ms: number): string => {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, "0")
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
}

interface ProductDraftInput {
  readonly title: string
  readonly description: string
  readonly parentLabel: string
  readonly childLabel: string
}

const createProductViaUi = async (page: Page, input: ProductDraftInput): Promise<string> => {
  await page.getByTestId("product-create-button").click()
  await page.getByTestId("product-title-input").fill(input.title)
  await page.getByTestId("product-description-input").fill(input.description)
  const parentSelect = page.getByTestId("product-parent-category-select")
  await expect(
    parentSelect.locator("option").filter({ hasText: input.parentLabel }).first()
  ).toBeAttached()
  await parentSelect.selectOption({ label: input.parentLabel })
  const childSelect = page.getByTestId("product-category-select")
  await expect(
    childSelect.locator("option").filter({ hasText: input.childLabel }).first()
  ).toBeAttached()
  await childSelect.selectOption({ label: input.childLabel })
  await page.getByTestId("product-create-submit").click()
  await expect(page.getByRole("dialog")).toBeHidden()
  const card = page.getByTestId("product-card").filter({ hasText: input.title })
  await expect(card).toBeVisible()
  const id = await card.getAttribute("data-product-id")
  if (id === null || id.length === 0) {
    throw new Error(`product card missing data-product-id for ${input.title}`)
  }
  return id
}

const addSkuViaUi = async (
  page: Page,
  title: string,
  input: { readonly code: string; readonly name: string; readonly priceYuan: string }
): Promise<void> => {
  const card = page.getByTestId("product-card").filter({ hasText: title })
  await expect(card).toBeVisible()
  await card.getByTestId("product-add-sku-button").click()
  await page.getByTestId("sku-code-input").fill(input.code)
  await page.getByTestId("sku-name-input").fill(input.name)
  await page.getByTestId("sku-price-input").fill(input.priceYuan)
  await page.getByTestId("sku-add-submit").click()
  await expect(page.getByRole("dialog")).toBeHidden()
  await expect(card.getByText(input.code)).toBeVisible()
}

const submitProductViaUi = async (page: Page, title: string): Promise<void> => {
  const card = page.getByTestId("product-card").filter({ hasText: title })
  await card.getByTestId("product-submit-button").click()
  await expect(card).toContainText("待平台审核")
}

const createWarehouseViaUi = async (
  page: Page,
  input: { readonly code: string; readonly name: string }
): Promise<void> => {
  await page.getByTestId("warehouse-create-button").click()
  await page.getByTestId("warehouse-code-input").fill(input.code)
  await page.getByTestId("warehouse-name-input").fill(input.name)
  await page.getByTestId("warehouse-create-submit").click()
  await expect(page.getByRole("dialog")).toBeHidden()
  await expect(page.getByTestId("products-warehouse-strip")).toContainText(input.code)
}

const receiveStockViaUi = async (
  page: Page,
  input: {
    readonly skuId: string
    readonly warehouseId: string
    readonly quantity: number
    readonly warehouseName: string
  }
): Promise<void> => {
  await page.getByTestId("stock-receive-button").click()
  const skuSelect = page.getByTestId("stock-sku-select")
  await expect(skuSelect.locator(`option[value="${input.skuId}"]`)).toBeAttached()
  await skuSelect.selectOption(input.skuId)
  const warehouseSelect = page.getByTestId("stock-warehouse-select")
  await expect(warehouseSelect.locator(`option[value="${input.warehouseId}"]`)).toBeAttached()
  await warehouseSelect.selectOption(input.warehouseId)
  await page.getByTestId("stock-quantity-input").fill(String(input.quantity))
  await page.getByTestId("stock-receive-submit").click()
  await expect(page.getByRole("dialog")).toBeHidden()
  await expect(page.getByTestId("products-notice")).toContainText(`已入库 ${input.quantity} 件`)
  await expect(page.getByText(input.warehouseName).first()).toBeVisible()
}

const fetchMerchantProduct = async (
  ctx: PhaseContext,
  token: string,
  id: string
): Promise<Record<string, unknown>> => {
  const raw = await ctx.api({ path: `/merchant/products/${id}`, token })
  return expectRecord(raw, `GET /merchant/products/${id}`)
}

const findSkuByCode = (
  product: Record<string, unknown>,
  code: string,
  label: string
): Record<string, unknown> => {
  const skus = recordsOf(product, "skus", label)
  const sku = skus.find((entry) => entry["code"] === code)
  if (sku === undefined) throw new Error(`${label}: SKU ${code} not found`)
  return sku
}

const expectSkuMatches = (
  product: Record<string, unknown>,
  label: string,
  expected: { readonly code: string; readonly name: string; readonly priceCents: number }
): Record<string, unknown> => {
  const sku = findSkuByCode(product, expected.code, label)
  expect(fieldString(sku, "name", `${label} sku`)).toBe(expected.name)
  expect(fieldNumber(sku, "priceCents", `${label} sku`)).toBe(expected.priceCents)
  return sku
}

const findWarehouse = async (
  ctx: PhaseContext,
  token: string,
  code: string,
  label: string
): Promise<{ readonly id: string; readonly code: string; readonly name: string }> => {
  const raw = await ctx.api({ path: "/merchant/warehouses", token })
  const warehouses = recordsOf(
    expectRecord(raw, `${label} warehouses`),
    "warehouses",
    `${label} warehouses`
  )
  const warehouse = warehouses.find((entry) => entry["code"] === code)
  if (warehouse === undefined) throw new Error(`${label}: warehouse ${code} not found`)
  return {
    id: fieldString(warehouse, "id", `${label} warehouse`),
    code: fieldString(warehouse, "code", `${label} warehouse`),
    name: fieldString(warehouse, "name", `${label} warehouse`)
  }
}

const findInventoryLevel = async (
  ctx: PhaseContext,
  token: string,
  skuId: string,
  warehouseId: string,
  label: string
): Promise<Record<string, unknown>> => {
  const raw = await ctx.api({ path: "/merchant/inventory", token })
  const levels = recordsOf(
    expectRecord(raw, `${label} inventory`),
    "levels",
    `${label} inventory`
  )
  const level = levels.find(
    (entry) => entry["skuId"] === skuId && entry["warehouseId"] === warehouseId
  )
  if (level === undefined) {
    throw new Error(`${label}: inventory level not found for ${skuId}/${warehouseId}`)
  }
  return level
}

export const runPhase03 = async (ctx: PhaseContext): Promise<void> => {
  const { page, state } = ctx
  const merchantA = state.merchants.a
  const merchantB = state.merchants.b

  await test.step("商户 A 保存店铺资料", async () => {
    const shopDisplayName = "星河优选旗舰店"
    const shopLogoUrl = `${urls.storefront}/banners/banner-home.svg`
    const shopAnnouncement = "满 99 包邮，7 天无理由退换。"
    await page.goto(`${urls.tenant}/shop-profile`)
    await page.getByTestId("shop-profile-tab-profile").click()
    await expect(page.getByTestId("shop-profile-page")).toBeVisible()
    await page.getByTestId("shop-profile-name-input").fill(shopDisplayName)
    await page.getByTestId("shop-profile-logo-input").fill(shopLogoUrl)
    await page.getByTestId("shop-profile-announcement-input").fill(shopAnnouncement)
    await page.getByTestId("shop-profile-submit").click()
    await expect(page.getByTestId("shop-profile-success")).toBeVisible()

    const raw = await ctx.api({ path: "/merchant/shop-profile", token: merchantA.adminToken })
    const profile = expectRecord(raw, "GET /merchant/shop-profile")
    expect(fieldString(profile, "displayName", "shop profile")).toBe(shopDisplayName)
    expect(fieldString(profile, "logoUrl", "shop profile")).toBe(shopLogoUrl)
    expect(fieldString(profile, "announcement", "shop profile")).toBe(shopAnnouncement)
    merchantA.shopDisplayName = fieldString(profile, "displayName", "shop profile")
    merchantA.shopAnnouncement = fieldString(profile, "announcement", "shop profile")
    ctx.log(
      `shop profile saved tenant=${merchantA.slug} displayName=${merchantA.shopDisplayName} announcement=${merchantA.shopAnnouncement}`
    )
    ctx.persist()
    await ctx.shot("tenant-shop-profile")
  })

  await test.step("商户 A 通过商品页创建仓库", async () => {
    await page.goto(`${urls.tenant}/products`)
    await expect(page.getByTestId("product-create-button")).toBeVisible()
    const warehouseCode = `WH-A-${state.suffix.toUpperCase()}`
    const warehouseName = "E2E 杭州中心仓"
    await createWarehouseViaUi(page, { code: warehouseCode, name: warehouseName })
    const warehouse = await findWarehouse(ctx, merchantA.adminToken, warehouseCode, "merchant A")
    expect(warehouse.name).toBe(warehouseName)
    merchantA.warehouseId = warehouse.id
    merchantA.warehouseCode = warehouse.code
    ctx.log(`merchant A warehouse id=${warehouse.id} code=${warehouse.code}`)
    ctx.persist()
  })

  await test.step("商户 A 创建商品 A1、SKU 并入库送审", async () => {
    const a1Title = `E2E 香薰礼盒 ${state.suffix}`
    const a1Description = "雪松与白茶香调，居家香氛礼盒。"
    const a1SkuCode = `SKU-A1-${state.suffix}`
    const a1SkuName = "120ml 礼盒装"
    const a1PriceCents = 19900
    const a1StockQty = 20
    const a1Id = await createProductViaUi(page, {
      title: a1Title,
      description: a1Description,
      parentLabel: state.categories.root.name,
      childLabel: state.categories.child.name
    })
    await addSkuViaUi(page, a1Title, {
      code: a1SkuCode,
      name: a1SkuName,
      priceYuan: "199"
    })
    await submitProductViaUi(page, a1Title)

    const submitted = await fetchMerchantProduct(ctx, merchantA.adminToken, a1Id)
    const submittedSku = findSkuByCode(submitted, a1SkuCode, "a1 submitted")
    const skuId = fieldString(submittedSku, "id", "a1 submitted sku")
    await receiveStockViaUi(page, {
      skuId,
      warehouseId: merchantA.warehouseId,
      quantity: a1StockQty,
      warehouseName: "E2E 杭州中心仓"
    })

    const product = await fetchMerchantProduct(ctx, merchantA.adminToken, a1Id)
    expect(fieldString(product, "status", "a1 product")).toBe("pending_review")
    expect(fieldString(product, "title", "a1 product")).toBe(a1Title)
    expect(fieldString(product, "description", "a1 product")).toBe(a1Description)
    expect(fieldString(product, "categoryId", "a1 product")).toBe(state.categories.child.id)
    const sku = expectSkuMatches(product, "a1 product", {
      code: a1SkuCode,
      name: a1SkuName,
      priceCents: a1PriceCents
    })
    const skuIdFromProduct = fieldString(sku, "id", "a1 sku")
    expect(skuIdFromProduct).toBe(skuId)
    const level = await findInventoryLevel(
      ctx,
      merchantA.adminToken,
      skuIdFromProduct,
      merchantA.warehouseId,
      "a1"
    )
    expect(fieldNumber(level, "onHand", "a1 inventory")).toBe(a1StockQty)
    expect(fieldNumber(level, "available", "a1 inventory")).toBe(a1StockQty)
    expect(fieldNumber(level, "reserved", "a1 inventory")).toBe(0)

    state.products.a1 = {
      id: a1Id,
      title: a1Title,
      skuId: skuIdFromProduct,
      skuCode: a1SkuCode,
      skuName: a1SkuName,
      priceCents: a1PriceCents,
      stockQty: a1StockQty
    }
    ctx.log(`product a1 id=${a1Id} skuId=${skuIdFromProduct} priceCents=${a1PriceCents}`)
    ctx.persist()
    await ctx.shot("tenant-products-inventory")
  })

  await test.step("商户 A 创建商品 A2、SKU 并入库送审", async () => {
    const a2Title = `E2E 原木收纳盒 ${state.suffix}`
    const a2Description = "白蜡木手工打磨，分区收纳文具与数码配件。"
    const a2SkuCode = `SKU-A2-${state.suffix}`
    const a2SkuName = "胡桃木色·三格"
    const a2PriceCents = 5900
    const a2StockQty = 30
    const a2Id = await createProductViaUi(page, {
      title: a2Title,
      description: a2Description,
      parentLabel: "默认分类",
      childLabel: "默认二级分类"
    })
    await addSkuViaUi(page, a2Title, {
      code: a2SkuCode,
      name: a2SkuName,
      priceYuan: "59"
    })
    await submitProductViaUi(page, a2Title)

    const submitted = await fetchMerchantProduct(ctx, merchantA.adminToken, a2Id)
    const submittedSku = findSkuByCode(submitted, a2SkuCode, "a2 submitted")
    const skuId = fieldString(submittedSku, "id", "a2 submitted sku")
    await receiveStockViaUi(page, {
      skuId,
      warehouseId: merchantA.warehouseId,
      quantity: a2StockQty,
      warehouseName: "E2E 杭州中心仓"
    })

    const product = await fetchMerchantProduct(ctx, merchantA.adminToken, a2Id)
    expect(fieldString(product, "status", "a2 product")).toBe("pending_review")
    expect(fieldString(product, "title", "a2 product")).toBe(a2Title)
    expect(fieldString(product, "categoryId", "a2 product")).toBe("cat-general-default")
    const sku = expectSkuMatches(product, "a2 product", {
      code: a2SkuCode,
      name: a2SkuName,
      priceCents: a2PriceCents
    })
    const skuIdFromProduct = fieldString(sku, "id", "a2 sku")
    expect(skuIdFromProduct).toBe(skuId)
    const level = await findInventoryLevel(
      ctx,
      merchantA.adminToken,
      skuIdFromProduct,
      merchantA.warehouseId,
      "a2"
    )
    expect(fieldNumber(level, "onHand", "a2 inventory")).toBe(a2StockQty)
    expect(fieldNumber(level, "available", "a2 inventory")).toBe(a2StockQty)
    expect(fieldNumber(level, "reserved", "a2 inventory")).toBe(0)

    state.products.a2 = {
      id: a2Id,
      title: a2Title,
      skuId: skuIdFromProduct,
      skuCode: a2SkuCode,
      skuName: a2SkuName,
      priceCents: a2PriceCents,
      stockQty: a2StockQty
    }
    ctx.log(`product a2 id=${a2Id} skuId=${skuIdFromProduct} priceCents=${a2PriceCents}`)
    ctx.persist()
    await ctx.shot("tenant-products-submitted")
  })

  await test.step("商户 B 通过入驻页提交申请", async () => {
    await page.goto(`${urls.tenant}/apply`)
    await expect(page.getByTestId("apply-form")).toBeVisible()
    await page.getByTestId("apply-company-input").fill(merchantB.companyName)
    await page.getByTestId("apply-slug-input").fill(merchantB.slug)
    await page.getByTestId("apply-license-no-input").fill(merchantB.licenseNo)
    await page.getByTestId("apply-admin-name-input").fill(merchantB.adminName)
    await page.getByTestId("apply-admin-email-input").fill(merchantB.adminEmail)
    await page.getByTestId("apply-admin-password-input").fill(merchantB.adminPassword)
    await page.getByTestId("apply-submit-button").click()
    await expect(page.getByTestId("apply-success")).toBeVisible()
    await expect(page.getByTestId("apply-success")).toContainText("待审核")
    await page.getByTestId("apply-success").scrollIntoViewIfNeeded()
    ctx.log(`merchant B application submitted slug=${merchantB.slug}`)
    await ctx.shot("tenant-apply-b")
  })

  await test.step("运营端审核入驻申请并激活商户 B", async () => {
    await page.goto(`${urls.operator}/onboarding`)
    await expect(page.getByTestId("application-row").first()).toBeVisible()
    const row = page.getByTestId("application-row").filter({ hasText: merchantB.companyName })
    await expect(row).toBeVisible()
    const applicationId = await row.getAttribute("data-application-id")
    if (applicationId === null || applicationId.length === 0) {
      throw new Error("merchant B application row missing data-application-id")
    }
    merchantB.applicationId = applicationId
    await row.getByTestId("application-note-input").fill("E2E 入驻审核通过")
    await row.getByTestId("application-approve-button").click()
    await expect(row).toBeHidden()
    await ctx.shot("operator-onboarding-b-approved")

    const platformSession = await loginApi(
      ctx.request,
      platformAdminCredentials.username,
      platformAdminCredentials.password
    )
    const platformToken = platformSession.token

    const applicationsRaw = await ctx.api({
      path: "/platform/onboarding/applications?status=approved",
      token: platformToken
    })
    const applications = recordsOf(
      expectRecord(applicationsRaw, "approved applications"),
      "applications",
      "approved applications"
    )
    const approved = applications.find((entry) => entry["id"] === merchantB.applicationId)
    if (approved === undefined) {
      throw new Error(`approved application ${merchantB.applicationId} not found`)
    }
    expect(fieldString(approved, "status", "merchant B application")).toBe("approved")
    expect(fieldString(approved, "companyName", "merchant B application")).toBe(
      merchantB.companyName
    )

    const tenantsRaw = await ctx.api({ path: "/platform/tenants", token: platformToken })
    const tenants = recordsOf(expectRecord(tenantsRaw, "tenants"), "tenants", "tenants")
    const tenantB = tenants.find((entry) => entry["slug"] === merchantB.slug)
    if (tenantB === undefined) throw new Error(`tenant ${merchantB.slug} not found`)
    expect(fieldString(tenantB, "status", "merchant B tenant")).toBe("active")
    merchantB.tenantId = fieldString(tenantB, "id", "merchant B tenant")

    const sessionB = await loginApi(ctx.request, merchantB.adminEmail, merchantB.adminPassword)
    expect(sessionB.tenant.id).toBe(merchantB.tenantId)
    expect(sessionB.tenant.slug).toBe(merchantB.slug)
    merchantB.adminToken = sessionB.token
    ctx.log(
      `merchant B approved applicationId=${merchantB.applicationId} tenantId=${merchantB.tenantId} slug=${merchantB.slug}`
    )
    ctx.persist()
  })

  await test.step("切换商户端会话到商户 B", async () => {
    await page.goto(`${urls.tenant}/login`)
    await page.evaluate(() => window.localStorage.clear())
    await ctx.loginUi(urls.tenant, merchantB.adminEmail, merchantB.adminPassword)
    await expect(page).toHaveURL(/\/dashboard$/)
    await page.goto(`${urls.tenant}/products`)
    await expect(page.getByTestId("product-create-button")).toBeVisible()
  })

  await test.step("商户 B 创建仓库、商品 B1 并入库送审", async () => {
    const warehouseCode = `WH-B-${state.suffix.toUpperCase()}`
    const warehouseName = "E2E 云南产地仓"
    await createWarehouseViaUi(page, { code: warehouseCode, name: warehouseName })
    const warehouse = await findWarehouse(ctx, merchantB.adminToken, warehouseCode, "merchant B")
    expect(warehouse.name).toBe(warehouseName)
    merchantB.warehouseId = warehouse.id
    merchantB.warehouseCode = warehouse.code

    const b1Title = `E2E 冷萃茶包 ${state.suffix}`
    const b1Description = "云南高山有机茶坯，冷泡即饮。"
    const b1SkuCode = `SKU-B1-${state.suffix}`
    const b1SkuName = "冷萃茶包 12 袋装"
    const b1PriceCents = 6900
    const b1StockQty = 40
    const b1Id = await createProductViaUi(page, {
      title: b1Title,
      description: b1Description,
      parentLabel: state.categories.root.name,
      childLabel: state.categories.child.name
    })
    await addSkuViaUi(page, b1Title, {
      code: b1SkuCode,
      name: b1SkuName,
      priceYuan: "69"
    })
    await submitProductViaUi(page, b1Title)

    const submitted = await fetchMerchantProduct(ctx, merchantB.adminToken, b1Id)
    const submittedSku = findSkuByCode(submitted, b1SkuCode, "b1 submitted")
    const skuId = fieldString(submittedSku, "id", "b1 submitted sku")
    await receiveStockViaUi(page, {
      skuId,
      warehouseId: merchantB.warehouseId,
      quantity: b1StockQty,
      warehouseName
    })

    const product = await fetchMerchantProduct(ctx, merchantB.adminToken, b1Id)
    expect(fieldString(product, "status", "b1 product")).toBe("pending_review")
    expect(fieldString(product, "title", "b1 product")).toBe(b1Title)
    expect(fieldString(product, "description", "b1 product")).toBe(b1Description)
    expect(fieldString(product, "categoryId", "b1 product")).toBe(state.categories.child.id)
    const sku = expectSkuMatches(product, "b1 product", {
      code: b1SkuCode,
      name: b1SkuName,
      priceCents: b1PriceCents
    })
    const skuIdFromProduct = fieldString(sku, "id", "b1 sku")
    expect(skuIdFromProduct).toBe(skuId)
    const level = await findInventoryLevel(
      ctx,
      merchantB.adminToken,
      skuIdFromProduct,
      merchantB.warehouseId,
      "b1"
    )
    expect(fieldNumber(level, "onHand", "b1 inventory")).toBe(b1StockQty)
    expect(fieldNumber(level, "available", "b1 inventory")).toBe(b1StockQty)
    expect(fieldNumber(level, "reserved", "b1 inventory")).toBe(0)

    state.products.b1 = {
      id: b1Id,
      title: b1Title,
      skuId: skuIdFromProduct,
      skuCode: b1SkuCode,
      skuName: b1SkuName,
      priceCents: b1PriceCents,
      stockQty: b1StockQty
    }
    ctx.log(
      `merchant B warehouse id=${warehouse.id} code=${warehouse.code} product b1 id=${b1Id} skuId=${skuIdFromProduct} priceCents=${b1PriceCents}`
    )
    ctx.persist()
  })

  await test.step("运营端审核通过 A1、A2、B1", async () => {
    const targets = [
      { id: state.products.a1.id, title: state.products.a1.title, token: merchantA.adminToken },
      { id: state.products.a2.id, title: state.products.a2.title, token: merchantA.adminToken },
      { id: state.products.b1.id, title: state.products.b1.title, token: merchantB.adminToken }
    ]
    await page.goto(`${urls.operator}/products`)
    await expect(page.getByTestId("product-review-card").first()).toBeVisible()
    for (const target of targets) {
      const card = page.getByTestId("product-review-card").filter({ hasText: target.title })
      await expect(card).toBeVisible()
      await expect(card).toHaveAttribute("data-product-id", target.id)
      await card.getByTestId("review-note-input").fill("E2E 审核通过")
      await card.getByTestId("product-approve-button").click()
      await expect(card).toBeHidden()
    }
    await ctx.shot("operator-product-review")

    for (const target of targets) {
      const product = await fetchMerchantProduct(ctx, target.token, target.id)
      expect(fieldString(product, "status", `${target.title} status`)).toBe("approved")
      ctx.log(`product approved id=${target.id} title=${target.title}`)
    }
    ctx.persist()
  })

  await test.step("运营端配置推荐位", async () => {
    const platformSession = await loginApi(
      ctx.request,
      platformAdminCredentials.username,
      platformAdminCredentials.password
    )
    const platformToken = platformSession.token
    const slotKey = `e2e-picks-${state.suffix}`
    const slotTitle = "E2E 为你精选"
    const productTitles = [state.products.a1.title, state.products.a2.title, state.products.b1.title]

    await page.goto(`${urls.operator}/content`)
    await expect(page.getByTestId("content-page")).toBeVisible()
    await page.getByTestId("content-tab-recommendations").click()
    await page.getByTestId("recommendation-add-button").click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await page.getByTestId("recommendation-key-input").fill(slotKey)
    await page.getByTestId("recommendation-title-input").fill(slotTitle)
    await page.getByTestId("recommendation-sort-input").fill("1")
    await expect(page.getByTestId("recommendation-active-checkbox")).toBeChecked()
    for (const title of productTitles) {
      const option = page
        .getByTestId("recommendation-product-option")
        .filter({ hasText: title })
      await expect(option).toBeVisible()
      await option.getByRole("checkbox").check()
      await expect(option.getByRole("checkbox")).toBeChecked()
    }
    await page.getByTestId("recommendation-save-button").click()
    await expect(dialog).toBeHidden()
    await expect(
      page.getByTestId("recommendation-row").filter({ hasText: slotTitle })
    ).toBeVisible()

    const slotsRaw = await ctx.api({
      path: "/platform/recommendation-slots",
      token: platformToken
    })
    const slots = recordsOf(
      expectRecord(slotsRaw, "recommendation slots"),
      "slots",
      "recommendation slots"
    )
    const slotEntry = slots.find((entry) => {
      const slot = fieldRecord(entry, "slot", "recommendation slot entry")
      return fieldString(slot, "key", "recommendation slot") === slotKey
    })
    if (slotEntry === undefined) throw new Error(`recommendation slot ${slotKey} not found`)
    const slot = fieldRecord(slotEntry, "slot", "recommendation slot entry")
    const slotId = fieldString(slot, "id", "recommendation slot")
    expect(fieldString(slot, "title", "recommendation slot")).toBe(slotTitle)
    expect(fieldNumber(slot, "sort", "recommendation slot")).toBe(1)
    expect(slot["active"]).toBe(true)
    const items = recordsOf(slotEntry, "items", "recommendation slot entry")
    const itemProductIds = items.map((item) => fieldString(item, "productId", "slot item"))
    expect(itemProductIds).toHaveLength(3)
    expect(itemProductIds).toContain(state.products.a1.id)
    expect(itemProductIds).toContain(state.products.a2.id)
    expect(itemProductIds).toContain(state.products.b1.id)

    state.content.slotKey = slotKey
    state.content.slotTitle = fieldString(slot, "title", "recommendation slot")
    state.content.slotId = slotId
    ctx.log(
      `recommendation slot id=${slotId} key=${slotKey} title=${state.content.slotTitle} products=${itemProductIds.join(",")}`
    )
    ctx.persist()
    await ctx.shot("operator-content-recommendations")
  })

  await test.step("运营端配置活动专区", async () => {
    const platformSession = await loginApi(
      ctx.request,
      platformAdminCredentials.username,
      platformAdminCredentials.password
    )
    const platformToken = platformSession.token
    const activityTitle = "E2E 冬日暖意节"
    const activityTag = "限时活动"
    const activityDescription = "精选香氛、收纳与山野茶饮。"
    const nowMs = Date.now()
    const startMs = nowMs - 86400000
    const endMs = nowMs + 30 * 86400000
    const productTitles = [state.products.a1.title, state.products.a2.title, state.products.b1.title]

    await page.getByTestId("content-tab-activities").click()
    await page.getByTestId("activity-add-button").click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await page.getByTestId("activity-title-input").fill(activityTitle)
    await page.getByTestId("activity-tag-input").fill(activityTag)
    await page.getByTestId("activity-description-input").fill(activityDescription)
    await page.getByTestId("activity-sort-input").fill("1")
    await expect(page.getByTestId("activity-active-checkbox")).toBeChecked()
    await page.getByTestId("activity-start-input").fill(utcDateTimeLocal(startMs))
    await page.getByTestId("activity-end-input").fill(utcDateTimeLocal(endMs))
    for (const title of productTitles) {
      const option = page.getByTestId("activity-product-option").filter({ hasText: title })
      await expect(option).toBeVisible()
      await option.getByRole("checkbox").check()
      await expect(option.getByRole("checkbox")).toBeChecked()
    }
    await page.getByTestId("activity-save-button").click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId("activity-row").filter({ hasText: activityTitle })).toBeVisible()

    const sectionsRaw = await ctx.api({
      path: "/platform/activity-sections",
      token: platformToken
    })
    const sections = recordsOf(
      expectRecord(sectionsRaw, "activity sections"),
      "sections",
      "activity sections"
    )
    const sectionEntry = sections.find((entry) => {
      const section = fieldRecord(entry, "section", "activity section entry")
      return fieldString(section, "title", "activity section") === activityTitle
    })
    if (sectionEntry === undefined) throw new Error(`activity section ${activityTitle} not found`)
    const section = fieldRecord(sectionEntry, "section", "activity section entry")
    const activityId = fieldString(section, "id", "activity section")
    expect(fieldString(section, "title", "activity section")).toBe(activityTitle)
    expect(fieldString(section, "tag", "activity section")).toBe(activityTag)
    expect(fieldString(section, "description", "activity section")).toBe(activityDescription)
    expect(fieldNumber(section, "sort", "activity section")).toBe(1)
    expect(section["active"]).toBe(true)
    const storedStart = fieldNumber(section, "startAtMs", "activity section")
    const storedEnd = fieldNumber(section, "endAtMs", "activity section")
    expect(storedStart).toBeLessThanOrEqual(nowMs)
    expect(storedEnd).toBeGreaterThanOrEqual(nowMs)
    const items = recordsOf(sectionEntry, "items", "activity section entry")
    const itemProductIds = items.map((item) => fieldString(item, "productId", "activity item"))
    expect(itemProductIds).toHaveLength(3)
    expect(itemProductIds).toContain(state.products.a1.id)
    expect(itemProductIds).toContain(state.products.a2.id)
    expect(itemProductIds).toContain(state.products.b1.id)

    state.content.activityTitle = fieldString(section, "title", "activity section")
    state.content.activityTag = fieldString(section, "tag", "activity section")
    state.content.activityId = activityId
    ctx.log(
      `activity section id=${activityId} title=${state.content.activityTitle} tag=${state.content.activityTag} window=${storedStart}-${storedEnd} products=${itemProductIds.join(",")}`
    )
    ctx.persist()
    await ctx.shot("operator-content-activities")
  })

  ctx.persist()
}
