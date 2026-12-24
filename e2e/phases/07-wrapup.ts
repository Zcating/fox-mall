import fs from "node:fs"
import path from "node:path"
import { expect, test, type Locator } from "@playwright/test"
import type { PhaseContext } from "../context"
import {
  ensureDir,
  evidenceDir,
  expectRecord,
  fieldNumber,
  fieldRecord,
  fieldString,
  loginApi,
  loginThroughUi,
  platformAdminCredentials,
  platformSupportCredentials,
  recordsOf,
  urls
} from "../helpers"

interface LedgerTxn {
  readonly id: string
  readonly kind: string
  readonly amountCents: number
}

interface LedgerEntryRecord {
  readonly transactionId: string
  readonly account: string
  readonly direction: string
  readonly amountCents: number
}

interface AccountTotals {
  user_payment: number
  platform_commission: number
  merchant_receivable: number
  merchant_balance: number
  merchant_payout: number
  refund: number
}

const parseLedgerTransactions = (
  bundle: Record<string, unknown>,
  label: string
): ReadonlyArray<LedgerTxn> =>
  recordsOf(bundle, "ledgerTransactions", label).map((record, index) => {
    const itemLabel = `${label}.ledgerTransactions[${index}]`
    return {
      id: fieldString(record, "id", itemLabel),
      kind: fieldString(record, "kind", itemLabel),
      amountCents: fieldNumber(record, "amountCents", itemLabel)
    }
  })

const parseLedgerEntries = (
  bundle: Record<string, unknown>,
  label: string
): ReadonlyArray<LedgerEntryRecord> =>
  recordsOf(bundle, "ledgerEntries", label).map((record, index) => {
    const itemLabel = `${label}.ledgerEntries[${index}]`
    return {
      transactionId: fieldString(record, "transactionId", itemLabel),
      account: fieldString(record, "account", itemLabel),
      direction: fieldString(record, "direction", itemLabel),
      amountCents: fieldNumber(record, "amountCents", itemLabel)
    }
  })

const assertLedgerInvariants = (
  transactions: ReadonlyArray<LedgerTxn>,
  entries: ReadonlyArray<LedgerEntryRecord>,
  label: string
): AccountTotals => {
  for (const transaction of transactions) {
    const txnEntries = entries.filter((entry) => entry.transactionId === transaction.id)
    expect(
      txnEntries.length,
      `${label}: transaction ${transaction.id} entry count`
    ).toBeGreaterThanOrEqual(2)
    const debit = txnEntries
      .filter((entry) => entry.direction === "debit")
      .reduce((total, entry) => total + entry.amountCents, 0)
    const credit = txnEntries
      .filter((entry) => entry.direction === "credit")
      .reduce((total, entry) => total + entry.amountCents, 0)
    expect(debit, `${label}: transaction ${transaction.id} debit equals credit`).toBe(credit)
    expect(debit, `${label}: transaction ${transaction.id} balanced with amount`).toBe(
      transaction.amountCents
    )
  }
  const totals: AccountTotals = {
    user_payment: 0,
    platform_commission: 0,
    merchant_receivable: 0,
    merchant_balance: 0,
    merchant_payout: 0,
    refund: 0
  }
  for (const entry of entries) {
    expect(["debit", "credit"], `${label}: entry direction`).toContain(entry.direction)
    expect(entry.amountCents, `${label}: entry amount positive`).toBeGreaterThan(0)
    const signed = entry.direction === "debit" ? entry.amountCents : -entry.amountCents
    switch (entry.account) {
      case "user_payment":
        totals.user_payment += signed
        break
      case "platform_commission":
        totals.platform_commission += signed
        break
      case "merchant_receivable":
        totals.merchant_receivable += signed
        break
      case "merchant_balance":
        totals.merchant_balance += signed
        break
      case "merchant_payout":
        totals.merchant_payout += signed
        break
      case "refund":
        totals.refund += signed
        break
      default:
        throw new Error(`${label}: unexpected ledger account ${entry.account}`)
    }
  }
  expect(totals.user_payment, `${label}: user_payment not credit`).toBeGreaterThanOrEqual(0)
  expect(totals.refund, `${label}: refund not debit`).toBeLessThanOrEqual(0)
  expect(totals.platform_commission, `${label}: platform_commission not debit`).toBeLessThanOrEqual(0)
  expect(totals.merchant_balance, `${label}: merchant_balance not debit`).toBeLessThanOrEqual(0)
  expect(totals.merchant_payout, `${label}: merchant_payout not debit`).toBeLessThanOrEqual(0)
  const signedSum =
    totals.user_payment +
    totals.platform_commission +
    totals.merchant_receivable +
    totals.merchant_balance +
    totals.merchant_payout +
    totals.refund
  expect(signedSum, `${label}: signed sum across accounts`).toBe(0)
  return totals
}

const accountSum = (
  entries: ReadonlyArray<LedgerEntryRecord>,
  account: string,
  direction: string
): number =>
  entries
    .filter((entry) => entry.account === account && entry.direction === direction)
    .reduce((total, entry) => total + entry.amountCents, 0)

const expectProductTitles = async (
  locator: Locator,
  titles: ReadonlyArray<string>,
  label: string
): Promise<void> => {
  for (const title of titles) {
    await expect(locator, `${label}: contains ${title}`).toContainText(title)
  }
}

const expectNoPrivateFields = (payload: unknown, label: string): void => {
  const serialized = JSON.stringify(payload)
  expect(serialized, `${label}: no adminEmail`).not.toContain("adminEmail")
  expect(serialized, `${label}: no idempotencyKey`).not.toContain("idempotencyKey")
  expect(serialized, `${label}: no password`).not.toContain("password")
}

export const runPhase07 = async (ctx: PhaseContext): Promise<void> => {
  const { page, state } = ctx
  const merchantA = state.merchants.a
  const platform = await loginApi(
    ctx.request,
    platformAdminCredentials.username,
    platformAdminCredentials.password
  )
  const platformToken = platform.token

  let exportOrderCount = 0
  let exportLedgerTxnCount = 0
  let exportLedgerEntryCount = 0

  await test.step("reconciliation final view and export download", async () => {
    await page.goto(`${urls.operator}/reconciliation`)
    const rowA = page
      .getByTestId("reconciliation-run-row")
      .filter({ hasText: merchantA.tenantId })
    const rowB = page
      .getByTestId("reconciliation-run-row")
      .filter({ hasText: state.merchants.b.tenantId })
    await expect(rowA).toBeVisible()
    await expect(rowA.getByTestId("reconciliation-run-status")).toContainText("已平账")
    await expect(rowB).toBeVisible()
    await expect(rowB.getByTestId("reconciliation-run-status")).toContainText("已平账")

    await rowA.getByTestId("reconciliation-run-detail-button").click()
    const detail = page.getByTestId("reconciliation-run-detail")
    await expect(detail).toBeVisible()
    await expect(detail).toContainText("已平账")
    await expect(detail).toContainText(/异常数\s*0/)
    await expect(detail).toContainText("无异常")
    await ctx.shot("operator-reconciliation-final")

    const runsBody = expectRecord(
      await ctx.api({
        path: `/platform/reconciliation/runs?date=${state.finance.businessDate}`,
        token: platformToken
      }),
      "reconciliation runs final"
    )
    const runs = recordsOf(runsBody, "runs", "reconciliation runs final")
    const runA = runs.find(
      (run) => fieldString(run, "tenantId", "reconciliation run") === merchantA.tenantId
    )
    const runB = runs.find(
      (run) => fieldString(run, "tenantId", "reconciliation run") === state.merchants.b.tenantId
    )
    if (runA === undefined || runB === undefined) {
      throw new Error("final reconciliation runs missing")
    }
    expect(fieldString(runA, "status", "run A final")).toBe("matched")
    expect(fieldNumber(runA, "exceptionCount", "run A final")).toBe(0)
    expect(fieldString(runB, "status", "run B final")).toBe("matched")
    expect(fieldNumber(runB, "exceptionCount", "run B final")).toBe(0)

    const tenantSelect = page.getByTestId("export-tenant-select")
    await expect(tenantSelect).toBeVisible()
    await expect(
      tenantSelect.locator(`option[value="${merchantA.tenantId}"]`)
    ).toBeAttached()
    await tenantSelect.selectOption(merchantA.tenantId)
    await page.getByTestId("export-run-button").click()
    const downloadButton = page.getByTestId("export-download-button")
    await expect(downloadButton).toBeVisible()
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      downloadButton.click()
    ])
    const exportPath = path.join(evidenceDir, "export", `export-${merchantA.tenantId}.json`)
    ensureDir(path.dirname(exportPath))
    await download.saveAs(exportPath)
    await ctx.shot("operator-export")

    const parsed: unknown = JSON.parse(fs.readFileSync(exportPath, "utf8"))
    const bundle = expectRecord(parsed, "export bundle")
    expect(fieldString(bundle, "tenantId", "export bundle")).toBe(merchantA.tenantId)

    const orders = recordsOf(bundle, "orders", "export bundle")
    exportOrderCount = orders.length
    const orderA = orders.find(
      (order) => fieldString(order, "id", "export order") === state.orders.a1.orderId
    )
    if (orderA === undefined) throw new Error("export bundle missing order a1")
    expect(fieldString(orderA, "status", "export order a1")).toBe("completed")
    const unpaidOrder = orders.find(
      (order) => fieldString(order, "id", "export order") === state.orders.unpaid.orderId
    )
    if (unpaidOrder === undefined) throw new Error("export bundle missing unpaid order")
    expect(fieldString(unpaidOrder, "status", "export unpaid order")).toBe("cancelled")
    expect(
      orders.some(
        (order) => fieldString(order, "id", "export order") === state.orders.b1.orderId
      ),
      "export bundle excludes merchant B order"
    ).toBe(false)

    const transactions = parseLedgerTransactions(bundle, "export bundle")
    const entries = parseLedgerEntries(bundle, "export bundle")
    exportLedgerTxnCount = transactions.length
    exportLedgerEntryCount = entries.length
    expect(entries.length, "export ledger entries non-empty").toBeGreaterThan(0)
    expect(entries.length, "export ledger entries count").toBe(7)
    expect(
      transactions.filter((txn) => txn.kind === "payment").length,
      "payment transaction count"
    ).toBe(1)
    expect(
      transactions.filter((txn) => txn.kind === "settlement").length,
      "settlement transaction count"
    ).toBe(1)
    expect(
      transactions.filter((txn) => txn.kind === "withdrawal").length,
      "withdrawal transaction count"
    ).toBe(1)
    expect(
      transactions.filter((txn) => txn.kind === "refund").length,
      "refund transaction count"
    ).toBe(0)

    const totals = assertLedgerInvariants(transactions, entries, "export bundle")
    expect(accountSum(entries, "user_payment", "debit"), "user_payment debit").toBe(19400)
    expect(accountSum(entries, "user_payment", "credit"), "user_payment credit").toBe(0)
    expect(accountSum(entries, "platform_commission", "credit"), "platform_commission credit").toBe(970)
    expect(accountSum(entries, "platform_commission", "debit"), "platform_commission debit").toBe(0)
    expect(accountSum(entries, "merchant_receivable", "credit"), "merchant_receivable credit").toBe(18430)
    expect(accountSum(entries, "merchant_receivable", "debit"), "merchant_receivable debit").toBe(18430)
    expect(accountSum(entries, "merchant_balance", "credit"), "merchant_balance credit").toBe(18430)
    expect(accountSum(entries, "merchant_balance", "debit"), "merchant_balance debit").toBe(10000)
    expect(accountSum(entries, "merchant_payout", "credit"), "merchant_payout credit").toBe(10000)
    expect(accountSum(entries, "merchant_payout", "debit"), "merchant_payout debit").toBe(0)
    expect(entries.filter((entry) => entry.account === "refund").length, "refund entries").toBe(0)
    expect(totals.merchant_balance, "merchant_balance signed").toBe(-8430)
    expect(totals.merchant_payout, "merchant_payout signed").toBe(-10000)
    expect(totals.user_payment, "user_payment signed").toBe(19400)
    expect(totals.platform_commission, "platform_commission signed").toBe(-970)
    expect(totals.refund, "refund signed").toBe(0)
    ctx.log(
      `export downloaded orders=${exportOrderCount} ledgerTxns=${exportLedgerTxnCount} ledgerEntries=${exportLedgerEntryCount} totals=${JSON.stringify(totals)}`
    )
  })

  await test.step("storefront UI displays platform content", async () => {
    await page.goto(`${urls.storefront}/`)
    await expect(page.getByTestId("home-page")).toBeVisible()
    await expect(page.getByTestId("banner-carousel")).toContainText(state.content.bannerTitle)
    const recommendations = page.getByTestId("home-recommendations")
    await expect(recommendations).toContainText(state.content.slotTitle)
    await expectProductTitles(
      recommendations,
      [state.products.a1.title, state.products.a2.title, state.products.b1.title],
      "home recommendations"
    )
    const activities = page.getByTestId("home-activities")
    await expect(activities).toContainText(state.content.activityTitle)
    await expect(activities).toContainText(state.content.activityTag)
    const categories = page.getByTestId("home-categories")
    await expect(categories).toContainText(state.categories.root.name)
    await expect(categories).toContainText("默认分类")
    await ctx.shot("storefront-home-final")

    await page.goto(`${urls.storefront}/products`)
    await expect(page.getByTestId("products-grid")).toBeVisible()
    await page.getByTestId("products-category-select").selectOption(state.categories.child.slug)
    await expect(page).toHaveURL(/category=/)
    await page.getByTestId("products-sort-select").selectOption("price_desc")
    await expect(page).toHaveURL(/sort=price_desc/)
    const grid = page.getByTestId("products-grid")
    await expect(grid).toContainText(state.products.a1.title)
    await expect(grid).toContainText(state.products.b1.title)
    await expect(grid).not.toContainText(state.products.a2.title)
    await ctx.shot("storefront-category-filter")

    await page.goto(`${urls.storefront}/activities/${state.content.activityId}`)
    const activityDetail = page.getByTestId("activity-detail-page")
    await expect(activityDetail).toBeVisible()
    await expect(activityDetail).toContainText(state.content.activityTitle)
    await expect(activityDetail).toContainText(state.content.activityTag)
    await expectProductTitles(
      page.getByTestId("activity-products"),
      [state.products.a1.title, state.products.a2.title, state.products.b1.title],
      "activity products"
    )
    await ctx.shot("storefront-activity")

    const announcement =
      merchantA.shopAnnouncement.trim().length > 0
        ? merchantA.shopAnnouncement
        : "满 99 包邮，7 天无理由退换。"
    await page.goto(`${urls.storefront}/shops/${merchantA.slug}`)
    const shopDetail = page.getByTestId("shop-detail-page")
    await expect(shopDetail).toBeVisible()
    await expect(shopDetail).toContainText(merchantA.shopDisplayName)
    await expect(shopDetail).toContainText(announcement)
    await expect(page.getByTestId("shop-products")).toContainText(state.products.a1.title)
    await ctx.shot("storefront-shop")
  })

  await test.step("storefront public API payloads and visibility", async () => {
    const homeBody = expectRecord(
      await ctx.api({ path: "/storefront/home" }),
      "storefront home"
    )
    const banners = recordsOf(homeBody, "banners", "storefront home")
    expect(
      banners.some((banner) => fieldString(banner, "id", "home banner") === state.content.bannerId),
      "home banners contain configured banner id"
    ).toBe(true)

    const recommendations = recordsOf(homeBody, "recommendations", "storefront home")
    const slot = recommendations.find(
      (entry) => fieldString(entry, "key", "home recommendation") === state.content.slotKey
    )
    if (slot === undefined) throw new Error("home recommendations missing configured slot")
    expect(fieldString(slot, "title", "home recommendation")).toBe(state.content.slotTitle)
    const slotProducts = recordsOf(slot, "products", "home recommendation")
    const slotProductIds = slotProducts
      .map((product) => fieldString(product, "id", "home recommendation product"))
      .slice()
      .sort()
    expect(slotProductIds, "recommendation slot product ids").toEqual(
      [state.products.a1.id, state.products.a2.id, state.products.b1.id].sort()
    )

    const activities = recordsOf(homeBody, "activities", "storefront home")
    const activity = activities.find(
      (entry) => fieldString(entry, "id", "home activity") === state.content.activityId
    )
    if (activity === undefined) throw new Error("home activities missing configured activity")
    expect(fieldString(activity, "title", "home activity")).toBe(state.content.activityTitle)
    expect(fieldString(activity, "tag", "home activity")).toBe(state.content.activityTag)

    const categories = recordsOf(homeBody, "categories", "storefront home")
    const rootCategory = categories.find(
      (category) =>
        fieldString(category, "id", "home category") === state.categories.root.id
    )
    if (rootCategory === undefined) throw new Error("home categories missing root category")
    expect(fieldString(rootCategory, "slug", "home root category")).toBe(state.categories.root.slug)
    expect(fieldString(rootCategory, "name", "home root category")).toBe(state.categories.root.name)
    const children = recordsOf(rootCategory, "children", "home root category")
    const childCategory = children.find(
      (category) =>
        fieldString(category, "id", "home child category") === state.categories.child.id
    )
    if (childCategory === undefined) throw new Error("home categories missing child category")
    expect(fieldString(childCategory, "slug", "home child category")).toBe(
      state.categories.child.slug
    )
    expect(fieldString(childCategory, "name", "home child category")).toBe(
      state.categories.child.name
    )

    const productsBody = expectRecord(
      await ctx.api({
        path: `/storefront/products?category=${encodeURIComponent(state.categories.child.slug)}&pageSize=50`
      }),
      "storefront products by category"
    )
    const productItems = recordsOf(productsBody, "items", "storefront products by category")
    const productIds = productItems.map((item) =>
      fieldString(item, "id", "storefront product item")
    )
    expect(productIds, "category list contains a1").toContain(state.products.a1.id)
    expect(productIds, "category list contains b1").toContain(state.products.b1.id)
    expect(productIds, "category list excludes a2").not.toContain(state.products.a2.id)

    const productDetailBody = expectRecord(
      await ctx.api({ path: `/storefront/products/${state.products.a1.id}` }),
      "storefront product detail"
    )
    expect(fieldString(productDetailBody, "id", "product detail")).toBe(state.products.a1.id)
    const reviews = fieldRecord(productDetailBody, "reviews", "product detail")
    const reviewItems = recordsOf(reviews, "items", "product detail reviews")
    expect(reviewItems.length, "product detail reviews non-empty").toBeGreaterThan(0)
    expect(
      reviewItems.some((review) => fieldNumber(review, "rating", "product review") === 5),
      "product detail includes five-star review"
    ).toBe(true)

    const shopBody = expectRecord(
      await ctx.api({ path: `/storefront/shops/${merchantA.slug}` }),
      "storefront shop detail"
    )
    const shopRecord = fieldRecord(shopBody, "shop", "storefront shop detail")
    expect(fieldString(shopRecord, "displayName", "storefront shop")).toBe(
      merchantA.shopDisplayName
    )
    const announcement =
      merchantA.shopAnnouncement.trim().length > 0
        ? merchantA.shopAnnouncement
        : "满 99 包邮，7 天无理由退换。"
    expect(shopRecord["announcement"], "storefront shop announcement").toBe(announcement)

    for (const [label, payload] of [
      ["home", homeBody],
      ["products", productsBody],
      ["product detail", productDetailBody],
      ["shop detail", shopBody]
    ] as const) {
      expectNoPrivateFields(payload, label)
    }
    ctx.log(
      `storefront API home banners=${banners.length} recommendations=${recommendations.length} activities=${activities.length} categoryProducts=${productItems.length} reviews=${reviewItems.length}`
    )
  })

  await test.step("API permission and RBAC smoke", async () => {
    const customer = state.customer
    const support = await loginApi(
      ctx.request,
      platformSupportCredentials.username,
      platformSupportCredentials.password
    )

    await ctx.api({
      path: "/merchant/finance/balance",
      token: customer.token,
      expectStatus: 403
    })
    await ctx.api({ path: "/merchant/orders", token: customer.token, expectStatus: 403 })
    await ctx.api({
      path: "/merchant/products",
      token: customer.token,
      tenantSlug: merchantA.slug,
      expectStatus: 403
    })
    const customerProductsBody = expectRecord(
      await ctx.api({ path: "/merchant/products", token: customer.token, expectStatus: 200 }),
      "customer merchant products"
    )
    const customerProducts = recordsOf(
      customerProductsBody,
      "products",
      "customer merchant products"
    )
    expect(
      customerProducts.some(
        (product) =>
          fieldString(product, "id", "customer merchant product") === state.products.b1.id
      ),
      "customer default tenant list excludes merchant B product"
    ).toBe(false)
    await ctx.api({ path: "/platform/tenants", token: customer.token, expectStatus: 403 })
    await ctx.api({
      method: "POST",
      path: `/platform/finance/settlements/${state.finance.settlementA}/confirm`,
      token: customer.token,
      expectStatus: 403
    })

    await ctx.api({ path: "/platform/tenants", token: merchantA.adminToken, expectStatus: 403 })
    await ctx.api({
      path: `/merchant/products/${state.products.b1.id}`,
      token: merchantA.adminToken,
      expectStatus: 404
    })
    await ctx.api({
      method: "POST",
      path: `/merchant/orders/${state.orders.b1.orderId}/deliver`,
      token: merchantA.adminToken,
      body: { carrier: "越权测试", trackingNo: "X-CROSS-1" },
      expectStatus: 404
    })

    const supportSettlementsBody = expectRecord(
      await ctx.api({
        path: "/platform/finance/settlements",
        token: support.token,
        expectStatus: 200
      }),
      "support settlements"
    )
    const supportSettlements = recordsOf(
      supportSettlementsBody,
      "settlements",
      "support settlements"
    )
    expect(
      supportSettlements.some(
        (settlement) =>
          fieldString(settlement, "id", "support settlement") === state.finance.settlementA
      ),
      "support can read settlements"
    ).toBe(true)
    await ctx.api({
      method: "POST",
      path: `/platform/finance/withdrawals/${state.finance.withdrawalPaid}/approve`,
      token: support.token,
      body: { note: "support denied" },
      expectStatus: 403
    })
    await ctx.api({
      method: "POST",
      path: "/platform/categories",
      token: support.token,
      body: {
        parentId: null,
        slug: `rbac-${state.suffix}`,
        name: "权限冒烟类目",
        sort: 99,
        active: true
      },
      expectStatus: 403
    })
    ctx.log("API RBAC checks passed for customer, merchant and support tokens")
  })

  await test.step("fresh browser context permission isolation", async () => {
    const browser = page.context().browser()
    if (browser === null) throw new Error("browser is unavailable")
    const viewport = page.viewportSize() ?? { width: 1440, height: 900 }
    const freshContext = await browser.newContext({ viewport, locale: "zh-CN" })
    try {
      const freshPage = await freshContext.newPage()
      await freshPage.goto(`${urls.storefront}/orders`)
      await expect(freshPage).toHaveURL(/\/login$/)

      await loginThroughUi(
        freshPage,
        urls.storefront,
        state.customer.email,
        state.customer.password,
        "/"
      )
      await expect(freshPage.getByTestId("storefront-user-name")).toContainText(
        state.customer.name
      )

      await freshPage.goto(`${urls.tenant}/products`)
      await expect(freshPage).toHaveURL(/\/login$/)
      expect(new URL(freshPage.url()).origin, "tenant redirect origin").toBe(urls.tenant)

      await freshPage.goto(`${urls.operator}/onboarding`)
      await expect(freshPage).toHaveURL(/\/login$/)
      expect(new URL(freshPage.url()).origin, "operator redirect origin").toBe(urls.operator)

      ensureDir(path.join(evidenceDir, "screenshots"))
      await freshPage.screenshot({
        path: path.join(evidenceDir, "screenshots", "permission-redirect.png"),
        fullPage: false
      })
      ctx.log("fresh context isolation: storefront login ok, tenant and operator redirect to login")
    } finally {
      await freshContext.close()
    }
  })

  await test.step("merchant isolation list and order access", async () => {
    const productsBody = expectRecord(
      await ctx.api({ path: "/merchant/products", token: merchantA.adminToken }),
      "merchant A products"
    )
    const products = recordsOf(productsBody, "products", "merchant A products")
    expect(products.length, "merchant A products non-empty").toBeGreaterThan(0)
    for (const product of products) {
      expect(fieldString(product, "tenantId", "merchant A product")).toBe(merchantA.tenantId)
    }
    const productIds = products.map((product) =>
      fieldString(product, "id", "merchant A product")
    )
    expect(productIds, "merchant A products exclude merchant B").not.toContain(
      state.products.b1.id
    )

    const ordersBody = expectRecord(
      await ctx.api({ path: "/merchant/orders", token: merchantA.adminToken }),
      "merchant A orders"
    )
    const orders = recordsOf(ordersBody, "orders", "merchant A orders")
    expect(orders.length, "merchant A orders non-empty").toBeGreaterThan(0)
    for (const order of orders) {
      expect(fieldString(order, "tenantId", "merchant A order")).toBe(merchantA.tenantId)
    }
    const orderIds = orders.map((order) => fieldString(order, "id", "merchant A order"))
    expect(orderIds, "merchant A orders exclude merchant B").not.toContain(
      state.orders.b1.orderId
    )

    await ctx.api({
      path: `/merchant/orders/${state.orders.b1.orderId}`,
      token: merchantA.adminToken,
      expectStatus: 404
    })
    await ctx.api({
      path: `/merchant/products/${state.products.b1.id}`,
      token: merchantA.adminToken,
      expectStatus: 404
    })
    ctx.log(
      `merchant isolation: products=${products.length} orders=${orders.length} cross-tenant reads denied`
    )
  })

  ctx.log(
    `final summary: suffix=${state.suffix} merchants A=${merchantA.tenantId} B=${state.merchants.b.tenantId}; orders a1=${state.orders.a1.orderId} b1=${state.orders.b1.orderId} unpaid=${state.orders.unpaid.orderId}; refunds approved=${state.refunds.approvedRefundId} rejected=${state.refunds.rejectedRequestId}; reconciliation date=${state.finance.businessDate} A=${state.finance.reconciliationRunA} B=${state.finance.reconciliationRunB}; settlement A=${state.finance.settlementA}; withdrawals paid=${state.finance.withdrawalPaid} (${state.finance.withdrawalPaidCents}) rejected=${state.finance.withdrawalRejected} (${state.finance.withdrawalRejectedCents}); balanceAfterSettlement=${state.finance.merchantABalanceAfterSettlementCents} balanceAfterPayout=${state.finance.merchantABalanceAfterPayoutCents}; export orders=${exportOrderCount} ledgerTxns=${exportLedgerTxnCount} entries=${exportLedgerEntryCount}`
  )
  ctx.persist()
}
