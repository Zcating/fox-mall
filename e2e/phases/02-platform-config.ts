import { expect, test } from "@playwright/test"
import type { PhaseContext } from "../context"
import {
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

const toDateTimeLocal = (ms: number): string => new Date(ms).toISOString().slice(0, 16)

export const runPhase02 = async (ctx: PhaseContext): Promise<void> => {
  const { page, state } = ctx
  const suffix = state.suffix

  const platformSession = await loginApi(
    ctx.request,
    platformAdminCredentials.username,
    platformAdminCredentials.password
  )
  const platformToken = platformSession.token

  const rootName = `E2E 精选 ${suffix}`
  const rootSlug = `e2e-picks-${suffix}`
  const childName = `E2E 香氛 ${suffix}`
  const childSlug = `e2e-fragrance-${suffix}`

  const bannerTitle = `E2E 焕新季 ${suffix}`
  const bannerImage = "http://localhost:8013/banners/banner-home.svg"
  const bannerSearch = "香薰"
  const bannerStartValue = toDateTimeLocal(Date.now() - 86400000)
  const bannerEndValue = toDateTimeLocal(Date.now() + 30 * 86400000)
  const bannerStartAtMs = Date.parse(`${bannerStartValue}Z`)
  const bannerEndAtMs = Date.parse(`${bannerEndValue}Z`)

  await test.step("运营端类目管理：新增一级类目与二级类目", async () => {
    await page.goto(`${urls.operator}/categories`)
    await expect(page.getByTestId("categories-page")).toBeVisible()
    await expect(page.getByTestId("category-row").filter({ hasText: "默认分类" })).toBeVisible()
    await expect(page.getByTestId("category-row").filter({ hasText: "默认二级分类" })).toBeVisible()

    await page.getByTestId("category-add-root-button").click()
    await page.getByTestId("category-name-input").fill(rootName)
    await page.getByTestId("category-slug-input").fill(rootSlug)
    await page.getByTestId("category-sort-input").fill("1")
    await page.getByTestId("category-save-button").click()
    await expect(page.getByRole("dialog")).toBeHidden()

    const rootRow = page.getByTestId("category-row").filter({ hasText: rootName })
    await expect(rootRow).toBeVisible()
    const rootCategoryId = (await rootRow.getAttribute("data-category-id")) ?? ""
    expect(rootCategoryId).not.toBe("")

    await rootRow.getByTestId("category-add-child-button").click()
    await page.getByTestId("category-name-input").fill(childName)
    await page.getByTestId("category-slug-input").fill(childSlug)
    await page.getByTestId("category-sort-input").fill("1")
    await page.getByTestId("category-save-button").click()
    await expect(page.getByRole("dialog")).toBeHidden()

    const childRow = page.getByTestId("category-row").filter({ hasText: childName })
    await expect(childRow).toBeVisible()
    await expect(childRow).toHaveAttribute("data-parent-id", rootCategoryId)

    const categoriesBody = await ctx.api({ path: "/platform/categories", token: platformToken })
    const categories = recordsOf(
      expectRecord(categoriesBody, "categories response"),
      "categories",
      "categories response"
    )

    const rootRecord = expectRecord(
      categories.find((entry) => entry["slug"] === rootSlug),
      "category root"
    )
    const rootId = fieldString(rootRecord, "id", "category root")
    expect(rootId).toBe(rootCategoryId)
    expect(rootRecord["parentId"]).toBeNull()
    expect(fieldString(rootRecord, "name", "category root")).toBe(rootName)
    expect(fieldNumber(rootRecord, "sort", "category root")).toBe(1)
    expect(rootRecord["active"]).toBe(true)

    const childRecord = expectRecord(
      categories.find((entry) => entry["slug"] === childSlug),
      "category child"
    )
    const childId = fieldString(childRecord, "id", "category child")
    expect(fieldString(childRecord, "parentId", "category child")).toBe(rootId)
    expect(fieldString(childRecord, "name", "category child")).toBe(childName)
    expect(fieldNumber(childRecord, "sort", "category child")).toBe(1)
    expect(childRecord["active"]).toBe(true)

    state.categories.root = { id: rootId, slug: rootSlug, name: rootName }
    state.categories.child = { id: childId, slug: childSlug, name: childName }

    ctx.log(
      `phase02 categories: root=${rootId} (${rootSlug}) child=${childId} (${childSlug})`
    )
    await ctx.shot("operator-categories", { fullPage: true })
    ctx.persist()
  })

  await test.step("运营端内容管理：新增首页 Banner", async () => {
    await page.goto(`${urls.operator}/content`)
    await expect(page.getByTestId("content-page")).toBeVisible()
    await expect(page.getByTestId("content-tab-banners")).toHaveAttribute("aria-selected", "true")

    await page.getByTestId("banner-add-button").click()
    await page.getByTestId("banner-title-input").fill(bannerTitle)
    await page.getByTestId("banner-image-input").fill(bannerImage)
    await page.getByTestId("banner-link-type-select").selectOption("search")
    await page.getByTestId("banner-link-target-input").fill(bannerSearch)
    await page.getByTestId("banner-sort-input").fill("1")
    await expect(page.getByTestId("banner-active-checkbox")).toBeChecked()
    await page.getByTestId("banner-start-input").fill(bannerStartValue)
    await page.getByTestId("banner-end-input").fill(bannerEndValue)
    await page.getByTestId("banner-save-button").click()
    await expect(page.getByRole("dialog")).toBeHidden()

    const bannerRow = page.getByTestId("banner-row").filter({ hasText: bannerTitle })
    await expect(bannerRow).toBeVisible()
    const bannerRowId = (await bannerRow.getAttribute("data-banner-id")) ?? ""
    expect(bannerRowId).not.toBe("")

    const bannersBody = await ctx.api({ path: "/platform/banners", token: platformToken })
    const banners = recordsOf(
      expectRecord(bannersBody, "banners response"),
      "banners",
      "banners response"
    )
    const banner = expectRecord(
      banners.find((entry) => entry["title"] === bannerTitle),
      "banner"
    )
    const bannerId = fieldString(banner, "id", "banner")
    expect(bannerId).toBe(bannerRowId)
    expect(fieldString(banner, "imageUrl", "banner")).toBe(bannerImage)
    expect(fieldString(banner, "linkType", "banner")).toBe("search")
    expect(fieldString(banner, "linkTarget", "banner")).toBe(bannerSearch)
    expect(fieldNumber(banner, "sort", "banner")).toBe(1)
    expect(banner["active"]).toBe(true)
    expect(fieldNumber(banner, "startAtMs", "banner")).toBe(bannerStartAtMs)
    expect(fieldNumber(banner, "endAtMs", "banner")).toBe(bannerEndAtMs)

    state.content.bannerTitle = bannerTitle
    state.content.bannerId = bannerId

    ctx.log(`phase02 banner: id=${bannerId} title=${bannerTitle} link=search:${bannerSearch}`)
    await ctx.shot("operator-content-banner", { fullPage: true })
    ctx.persist()
  })

  await test.step("运营端商户与配置页核对（不修改默认配置）", async () => {
    await page.goto(`${urls.operator}/merchants`)
    await expect(page.getByRole("heading", { name: "商户与配置", exact: true })).toBeVisible()

    const merchantRow = page.getByTestId("merchant-row").filter({
      hasText: state.merchants.a.companyName
    })
    await expect(merchantRow).toBeVisible()
    await expect(merchantRow).toContainText(state.merchants.a.slug)
    await expect(merchantRow).toContainText("已激活")

    await expect(page.getByTestId("config-commission-input")).toBeVisible()
    await expect(page.getByTestId("config-commission-input")).toHaveValue("500")
    await expect(page.getByTestId("config-settlement-select")).toBeVisible()
    await expect(page.getByTestId("config-refund-policy-input")).toBeVisible()
    await expect(page.getByTestId("config-coupon-rules-input")).toHaveValue(/WELCOME/)
    await expect(page.getByTestId("config-commission-save")).toBeVisible()
    await expect(page.getByTestId("config-settlement-save")).toBeVisible()
    await expect(page.getByTestId("config-refund-policy-save")).toBeVisible()
    await expect(page.getByTestId("config-coupon-rules-save")).toBeVisible()

    const merchantsBody = await ctx.api({ path: "/platform/merchants", token: platformToken })
    const merchants = recordsOf(
      expectRecord(merchantsBody, "merchants response"),
      "merchants",
      "merchants response"
    )
    const merchant = expectRecord(
      merchants.find((entry) => {
        const tenant = fieldRecord(entry, "tenant", "merchant summary")
        return tenant["id"] === state.merchants.a.tenantId
      }),
      "merchant A summary"
    )
    const tenantRecord = fieldRecord(merchant, "tenant", "merchant A summary")
    expect(fieldString(tenantRecord, "slug", "merchant A summary.tenant")).toBe(state.merchants.a.slug)
    expect(fieldString(tenantRecord, "status", "merchant A summary.tenant")).toBe("active")
    expect(fieldNumber(merchant, "commissionBps", "merchant A summary")).toBe(500)

    const configBody = expectRecord(
      await ctx.api({ path: "/platform/config", token: platformToken }),
      "platform config"
    )
    const effective = fieldRecord(configBody, "effective", "platform config")
    expect(fieldNumber(effective, "commissionBps", "platform config.effective")).toBe(500)
    const couponRules = fieldRecord(effective, "couponRules", "platform config.effective")
    expect(couponRules["enabled"]).toBe(true)
    const coupons = fieldArray(couponRules, "coupons", "platform config.effective.couponRules").map(
      (entry) => expectRecord(entry, "coupon rule")
    )
    const welcome = expectRecord(
      coupons.find((coupon) => coupon["code"] === "WELCOME"),
      "WELCOME coupon rule"
    )
    expect(fieldNumber(welcome, "minSubtotalCents", "WELCOME coupon rule")).toBe(5000)
    expect(fieldNumber(welcome, "discountCents", "WELCOME coupon rule")).toBe(500)

    ctx.log(
      `phase02 merchant A summary: tenant=${state.merchants.a.tenantId} commissionBps=500 welcome=5000/500`
    )
    await ctx.shot("operator-merchants", { fullPage: true })
    ctx.persist()
  })

  ctx.persist()
}
