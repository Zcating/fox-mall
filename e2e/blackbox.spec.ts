import fs from "node:fs"
import path from "node:path"
import { expect, test, type Page } from "@playwright/test"
import {
  apiCall,
  businessDateOf,
  ensureDir,
  evidenceDir,
  expectRecord,
  fieldArray,
  fieldNumber,
  fieldRecord,
  fieldString,
  loginApi,
  takeShot,
  urls
} from "./helpers"

const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`
const slug = `e2e-shop-${suffix}`
const companyName = `E2E 商户 ${suffix}`
const adminEmail = `e2e-admin-${suffix}@foxmall.test`
const adminPassword = "e2e-admin-pass"
const customerEmail = `e2e-customer-${suffix}@foxmall.test`
const customerPassword = "e2e-customer-pass"
const productTitle = `E2E 商品 ${suffix}`
const skuCode = `E2E-SKU-${suffix}`.toUpperCase()
const warehouseCode = `WH-${suffix}`.toUpperCase()

const platformAdmin = { username: "platform-admin@foxmall.test", password: "platform-admin-pass" }

const svgTextNodeCount = async (page: Page): Promise<number> =>
  page.locator('[data-testid="login-page"] svg text').count()

test("黑盒闭环：双端登录 → 入驻审核 → 商品上架/审核 → 下单支付 → 发货退款 → 对账导出", async ({
  page,
  request
}, testInfo) => {
  const pageErrors: Array<string> = []
  page.on("pageerror", (error) => {
    pageErrors.push(error.message)
  })

  await test.step("租户端登录封面 + 提交商户入驻申请", async () => {
    await page.goto(`${urls.tenant}/login`)
    await expect(page.getByTestId("login-page")).toBeVisible()
    await expect(page.getByTestId("login-title")).toBeVisible()
    await expect(page.getByText("开店卖货，就这么简单")).toBeVisible()
    await expect(page.getByText("fox-mall · 多商户电商平台")).toBeVisible()
    await expect(page.getByText("商家入驻、商品上架、订单履约与结算，一站式完成。")).toBeVisible()
    expect(await svgTextNodeCount(page)).toBe(0)
    await takeShot(page, "01-tenant-login")

    await page.getByRole("link", { name: "提交入驻申请" }).click()
    await expect(page).toHaveURL(/\/apply$/)
    await page.getByTestId("apply-company-input").fill(companyName)
    await page.getByTestId("apply-slug-input").fill(slug)
    await page.getByTestId("apply-license-no-input").fill(`LIC-${suffix}`)
    await page.getByTestId("apply-admin-name-input").fill("E2E 商户管理员")
    await page.getByTestId("apply-admin-email-input").fill(adminEmail)
    await page.getByTestId("apply-admin-password-input").fill(adminPassword)
    await page.getByTestId("apply-submit-button").click()
    await expect(page.getByTestId("apply-success")).toBeVisible()
    await expect(page.getByTestId("apply-success")).toContainText("待审核")
    await takeShot(page, "02-tenant-apply-submitted")
  })

  let tenantId = ""
  let applicationId = ""

  await test.step("运营端登录并审核通过入驻申请（UI 与后端一致）", async () => {
    await page.goto(`${urls.operator}/login`)
    await expect(page.getByTestId("login-page")).toBeVisible()
    await expect(page.getByText("全局一屏，尽在掌握")).toBeVisible()
    await expect(page.getByText("fox-mall · 多商户电商平台")).toBeVisible()
    await expect(page.getByText("商户、商品、订单与经营数据，管理端统一掌控。")).toBeVisible()
    expect(await svgTextNodeCount(page)).toBe(0)
    await takeShot(page, "03-operator-login")

    await page.getByTestId("login-username-input").fill(platformAdmin.username)
    await page.getByTestId("login-password-input").fill(platformAdmin.password)
    await page.getByTestId("login-submit-button").click()
    await expect(page).toHaveURL(/\/onboarding$/)

    const row = page.getByTestId("application-row").filter({ hasText: companyName })
    await expect(row).toBeVisible()
    const attributeId = await row.getAttribute("data-application-id")
    expect(attributeId).toBeTruthy()
    applicationId = attributeId ?? ""
    await takeShot(page, "04-operator-onboarding-pending")

    await row.getByTestId("application-approve-button").click()
    await expect(row).toBeHidden()

    const platform = await loginApi(request, platformAdmin.username, platformAdmin.password)
    const approvedBody = await apiCall(request, {
      path: "/platform/onboarding/applications?status=approved",
      token: platform.token
    })
    const approvedApps = fieldArray(expectRecord(approvedBody, "applications"), "applications", "applications")
    const approved = approvedApps
      .map((entry) => expectRecord(entry, "application"))
      .find((entry) => entry["id"] === applicationId)
    expect(approved?.["status"]).toBe("approved")

    const tenantsBody = await apiCall(request, { path: "/platform/tenants", token: platform.token })
    const tenants = fieldArray(expectRecord(tenantsBody, "tenants"), "tenants", "tenants")
    const tenant = tenants
      .map((entry) => expectRecord(entry, "tenant"))
      .find((entry) => entry["slug"] === slug)
    expect(tenant?.["status"]).toBe("active")
    tenantId = fieldString(tenant ?? {}, "id", "tenant")
    await takeShot(page, "05-operator-onboarding-approved")
  })

  let stash = { merchantToken: "", productId: "", skuId: "", warehouseId: "" }
  const merchant = { token: "" }

  await test.step("租户端登录：建仓、建商品/SKU、送审、入库（UI 操作 + 后端状态断言）", async () => {
    await page.goto(`${urls.tenant}/login`)
    await page.getByTestId("login-username-input").fill(adminEmail)
    await page.getByTestId("login-password-input").fill(adminPassword)
    await page.getByTestId("login-submit-button").click()
    await expect(page).toHaveURL(/\/products$/)
    await expect(page.getByRole("heading", { name: "商品与库存" })).toBeVisible()

    await page.getByTestId("warehouse-create-button").click()
    await page.getByTestId("warehouse-code-input").fill(warehouseCode)
    await page.getByTestId("warehouse-name-input").fill("E2E 主仓")
    await page.getByTestId("warehouse-create-submit").click()
    await expect(page.getByText(warehouseCode).first()).toBeVisible()

    await page.getByTestId("product-create-button").click()
    await page.getByTestId("product-title-input").fill(productTitle)
    await page.getByTestId("product-description-input").fill("黑盒测试商品")
    await page.getByTestId("product-create-submit").click()
    const card = page.getByTestId("product-card").filter({ hasText: productTitle })
    await expect(card).toBeVisible()
    const productId = await card.getAttribute("data-product-id")
    expect(productId).toBeTruthy()
    stash = { ...stash, productId: productId ?? "" }

    await card.getByTestId("product-add-sku-button").click()
    await page.getByTestId("sku-code-input").fill(skuCode)
    await page.getByTestId("sku-name-input").fill("标准款")
    await page.getByTestId("sku-price-input").fill("199")
    await page.getByTestId("sku-add-submit").click()
    await expect(card.getByText(skuCode)).toBeVisible()

    await card.getByTestId("product-submit-button").click()
    await expect(card).toContainText("待平台审核")

    const session = await loginApi(request, adminEmail, adminPassword)
    merchant.token = session.token
    expect(session.tenant.id).toBe(tenantId)

    const productBody = await apiCall(request, {
      path: `/merchant/products/${stash.productId}`,
      token: session.token
    })
    const product = expectRecord(productBody, "product")
    expect(product["status"]).toBe("pending_review")
    expect(product["categoryId"]).toBe("cat-general-default")
    const category = fieldRecord(product, "category", "product")
    expect(category["slug"]).toBe("general-default")
    const skus = fieldArray(product, "skus", "product").map((entry) => expectRecord(entry, "sku"))
    const sku = skus.find((entry) => entry["code"] === skuCode)
    expect(sku?.["priceCents"]).toBe(19900)
    stash = { ...stash, skuId: fieldString(sku ?? {}, "id", "sku") }

    const warehousesBody = await apiCall(request, { path: "/merchant/warehouses", token: session.token })
    const warehouses = fieldArray(expectRecord(warehousesBody, "warehouses"), "warehouses", "warehouses")
    const warehouse = warehouses
      .map((entry) => expectRecord(entry, "warehouse"))
      .find((entry) => entry["code"] === warehouseCode)
    stash = { ...stash, warehouseId: fieldString(warehouse ?? {}, "id", "warehouse") }

    await page.getByTestId("stock-receive-button").click()
    await page.getByTestId("stock-sku-select").selectOption(stash.skuId)
    await page.getByTestId("stock-warehouse-select").selectOption(stash.warehouseId)
    await page.getByTestId("stock-quantity-input").fill("20")
    await page.getByTestId("stock-receive-submit").click()
    await expect(page.getByText("E2E 主仓").first()).toBeVisible()
    await takeShot(page, "06-tenant-products-and-inventory")

    const inventoryBody = await apiCall(request, { path: "/merchant/inventory", token: session.token })
    const levels = fieldArray(expectRecord(inventoryBody, "inventory"), "levels", "inventory")
      .map((entry) => expectRecord(entry, "level"))
      .filter((entry) => entry["skuId"] === stash.skuId && entry["warehouseId"] === stash.warehouseId)
    expect(levels).toHaveLength(1)
    expect(levels[0]?.["onHand"]).toBe(20)
    expect(levels[0]?.["available"]).toBe(20)
  })

  await test.step("运营端商品审核：通过后商品可售", async () => {
    await page.goto(`${urls.operator}/products`)
    await expect(page.getByRole("heading", { name: "商品审核" })).toBeVisible()
    const reviewCard = page.getByTestId("product-review-card").filter({ hasText: productTitle })
    await expect(reviewCard).toBeVisible()
    await takeShot(page, "07-operator-product-review")
    await reviewCard.getByTestId("review-note-input").fill("黑盒审核通过")
    await reviewCard.getByTestId("product-approve-button").click()
    await expect(reviewCard).toBeHidden()

    const productBody = await apiCall(request, {
      path: `/merchant/products/${stash.productId}`,
      token: merchant.token
    })
    expect(expectRecord(productBody, "product")["status"]).toBe("approved")
  })

  let orderId = ""
  let orderNo = ""
  let orderCreatedAtMs = 0
  let customerToken = ""

  await test.step("消费者下单 + mock 支付确认（API 模拟商城端，订单进入 fulfilling）", async () => {
    const registerBody = await apiCall(request, {
      method: "POST",
      path: "/auth/register-customer",
      tenantSlug: slug,
      body: { email: customerEmail, name: "E2E 消费者", password: customerPassword },
      expectStatus: 200
    })
    expect(fieldString(expectRecord(registerBody, "actor"), "email", "actor")).toBe(customerEmail)

    const customer = await loginApi(request, customerEmail, customerPassword)
    customerToken = customer.token

    const cartBody = await apiCall(request, { path: "/carts/current", token: customerToken })
    const cartId = fieldString(fieldRecord(expectRecord(cartBody, "cart view"), "cart", "cart view"), "id", "cart")

    await apiCall(request, {
      method: "POST",
      path: `/carts/${cartId}/items`,
      token: customerToken,
      body: { skuId: stash.skuId, qty: 2 },
      expectStatus: 200
    })

    const checkoutBody = await apiCall(request, {
      method: "POST",
      path: `/carts/${cartId}/checkout`,
      token: customerToken,
      body: { idempotencyKey: `e2e-checkout-${suffix}`, couponCode: "WELCOME" },
      expectStatus: 200
    })
    const order = expectRecord(checkoutBody, "order")
    orderId = fieldString(order, "id", "order")
    orderNo = fieldString(order, "orderNo", "order")
    orderCreatedAtMs = fieldNumber(order, "createdAtMs", "order")
    expect(order["subtotalCents"]).toBe(39800)
    expect(order["discountCents"]).toBe(500)
    expect(order["payableCents"]).toBe(39300)

    const payBody = await apiCall(request, {
      method: "POST",
      path: `/orders/${orderId}/pay`,
      token: customerToken,
      body: { idempotencyKey: `e2e-pay-${suffix}` },
      expectStatus: 200
    })
    const paymentId = fieldString(expectRecord(payBody, "payment"), "id", "payment")

    const confirmBody = await apiCall(request, {
      method: "POST",
      path: `/mock-payments/${paymentId}/confirm`,
      token: customerToken,
      expectStatus: 200
    })
    expect(expectRecord(fieldRecord(expectRecord(confirmBody, "confirm"), "payment", "confirm"), "payment")["status"]).toBe("captured")

    await expect
      .poll(
        async () => {
          const body = await apiCall(request, { path: `/orders/${orderId}`, token: customerToken })
          return fieldString(fieldRecord(expectRecord(body, "order view"), "order", "order view"), "status", "order")
        },
        { timeout: 15_000 }
      )
      .toBe("fulfilling")

    const paidViewBody = await apiCall(request, { path: `/orders/${orderId}`, token: customerToken })
    const paidView = expectRecord(paidViewBody, "order view")
    const paidOrder = fieldRecord(paidView, "order", "order view")
    expect(paidOrder["paidCents"]).toBe(39300)
    expect(paidOrder["commissionCents"]).toBe(1965)
    expect(fieldRecord(paidView, "shipment", "order view")["status"]).toBe("pending")
    await testInfo.attach("order-fulfilling.json", {
      body: JSON.stringify(paidView, null, 2),
      contentType: "application/json"
    })
  })

  await test.step("租户端订单详情：发货（fulfilling → shipped）", async () => {
    await page.goto(`${urls.tenant}/orders`)
    await expect(page.getByRole("heading", { name: "订单与履约" })).toBeVisible()
    const row = page.getByTestId("order-row").filter({ hasText: orderNo })
    await expect(row).toBeVisible()
    await takeShot(page, "08-tenant-orders")
    await row.getByTestId("order-detail-link").click()
    await expect(page).toHaveURL(new RegExp(`/orders/${orderId}$`))
    await expect(page.getByTestId("order-detail-page")).toBeVisible()
    const status = page.getByTestId("order-detail-status")
    await expect(status).toHaveAttribute("data-status", "fulfilling")
    await takeShot(page, "09-tenant-order-detail-fulfilling")

    const deliverCarrier = "SF Express"
    const deliverTrackingNo = `SF${suffix}`.toUpperCase()
    await page.getByTestId("order-deliver-carrier-input").fill(deliverCarrier)
    await page.getByTestId("order-deliver-tracking-input").fill(deliverTrackingNo)
    await page.getByTestId("order-deliver-button").click()
    await expect(status).toHaveAttribute("data-status", "shipped")

    const body = await apiCall(request, { path: `/orders/${orderId}`, token: customerToken })
    const view = expectRecord(body, "order view")
    expect(fieldRecord(view, "order", "order view")["status"]).toBe("shipped")
    const shipment = fieldRecord(view, "shipment", "order view")
    expect(shipment["status"]).toBe("shipped")
    expect(shipment["carrier"]).toBe(deliverCarrier)
    expect(shipment["trackingNo"]).toBe(deliverTrackingNo)
  })

  await test.step("租户端订单详情：全额退款（shipped → refunded，库存回补）", async () => {
    const status = page.getByTestId("order-detail-status")
    await page.getByTestId("refund-reason-select").selectOption("full")
    await page.getByTestId("refund-submit-button").click()
    await expect(status).toHaveAttribute("data-status", "refunded")
    await takeShot(page, "10-tenant-order-detail-refunded")

    const body = await apiCall(request, { path: `/orders/${orderId}`, token: customerToken })
    const view = expectRecord(body, "order view")
    const order = fieldRecord(view, "order", "order view")
    expect(order["status"]).toBe("refunded")
    expect(order["refundedCents"]).toBe(39300)
    const refunds = fieldArray(view, "refunds", "order view").map((entry) => expectRecord(entry, "refund"))
    expect(refunds).toHaveLength(1)
    expect(refunds[0]?.["status"]).toBe("succeeded")
    expect(refunds[0]?.["amountCents"]).toBe(39300)
    expect(refunds[0]?.["reason"]).toBe("full")

    const inventoryBody = await apiCall(request, { path: "/merchant/inventory", token: merchant.token })
    const level = fieldArray(expectRecord(inventoryBody, "inventory"), "levels", "inventory")
      .map((entry) => expectRecord(entry, "level"))
      .find((entry) => entry["skuId"] === stash.skuId && entry["warehouseId"] === stash.warehouseId)
    expect(level?.["onHand"]).toBe(20)
    expect(level?.["reserved"]).toBe(0)
    expect(level?.["available"]).toBe(20)
  })

  await test.step("运营端日终对账 + 异常队列 + 数据导出（UI 与后端一致）", async () => {
    await page.goto(`${urls.operator}/reconciliation`)
    await expect(page.getByRole("heading", { name: "对账与导出" })).toBeVisible()
    const businessDate = businessDateOf(orderCreatedAtMs)
    await page.getByTestId("reconciliation-date-input").fill(businessDate)
    await page.getByTestId("reconciliation-run-button").click()

    const runRow = page.getByTestId("reconciliation-run-row").filter({ hasText: tenantId })
    await expect(runRow).toBeVisible()
    await expect(runRow.getByTestId("reconciliation-run-status")).toContainText("已平账")
    await runRow.getByTestId("reconciliation-run-detail-button").click()
    const detail = page.getByTestId("reconciliation-run-detail")
    await expect(detail).toBeVisible()
    await expect(detail).toContainText("已平账")
    await expect(detail).toContainText("T+1")
    await takeShot(page, "11-operator-reconciliation")

    const platform = await loginApi(request, platformAdmin.username, platformAdmin.password)
    const runsBody = await apiCall(request, {
      path: `/platform/reconciliation/runs?date=${businessDate}`,
      token: platform.token
    })
    const runs = fieldArray(expectRecord(runsBody, "runs"), "runs", "runs")
      .map((entry) => expectRecord(entry, "run"))
      .filter((entry) => entry["tenantId"] === tenantId)
    expect(runs).toHaveLength(1)
    expect(runs[0]?.["status"]).toBe("matched")
    expect(runs[0]?.["exceptionCount"]).toBe(0)
    expect(runs[0]?.["channelNetCents"]).toBe(0)
    expect(runs[0]?.["ledgerNetCents"]).toBe(0)
    expect(runs[0]?.["ordersNetCents"]).toBe(0)

    await page.getByTestId("export-tenant-select").selectOption(tenantId)
    await page.getByTestId("export-run-button").click()
    const downloadButton = page.getByTestId("export-download-button")
    await expect(downloadButton).toBeVisible()
    const [download] = await Promise.all([page.waitForEvent("download"), downloadButton.click()])
    const exportDir = path.join(evidenceDir, "export")
    ensureDir(exportDir)
    const exportFile = path.join(exportDir, `export-${tenantId}.json`)
    await download.saveAs(exportFile)
    const bundle = expectRecord(JSON.parse(fs.readFileSync(exportFile, "utf8")), "export bundle")
    expect(fieldString(bundle, "tenantId", "export bundle")).toBe(tenantId)
    const exportedOrders = fieldArray(bundle, "orders", "export bundle")
      .map((entry) => expectRecord(entry, "exported order"))
    expect(exportedOrders.some((entry) => entry["id"] === orderId)).toBe(true)
    expect(fieldArray(bundle, "ledgerEntries", "export bundle").length).toBeGreaterThan(0)
    await takeShot(page, "12-operator-export")
  })

  expect(pageErrors, `页面运行时错误: ${pageErrors.join(" | ")}`).toEqual([])
})
