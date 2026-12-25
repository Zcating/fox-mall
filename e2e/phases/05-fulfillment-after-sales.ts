import { expect, test } from "@playwright/test"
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

interface InventorySnapshot {
  readonly onHand: number
  readonly reserved: number
  readonly available: number
}

const fetchOrderView = async (
  ctx: PhaseContext,
  tenantId: string,
  orderId: string
): Promise<Record<string, unknown>> => {
  const body = await ctx.api({
    method: "GET",
    path: `/storefront/orders/${tenantId}/${orderId}`,
    token: ctx.state.customer.token
  })
  return expectRecord(body, `order view ${orderId}`)
}

const fetchProductDetail = async (
  ctx: PhaseContext,
  productId: string
): Promise<Record<string, unknown>> => {
  const body = await ctx.api({
    method: "GET",
    path: `/storefront/products/${productId}`,
    token: ctx.state.customer.token
  })
  return expectRecord(body, `product ${productId}`)
}

const fetchInventoryLevel = async (
  ctx: PhaseContext,
  token: string,
  skuId: string,
  label: string
): Promise<Record<string, unknown>> => {
  const body = await ctx.api({ method: "GET", path: "/merchant/inventory", token })
  const levels = recordsOf(expectRecord(body, label), "levels", label)
  const level = levels.find((entry) => entry["skuId"] === skuId)
  if (level === undefined) throw new Error(`${label}: missing inventory level for sku ${skuId}`)
  return level
}

const inventorySnapshot = (
  level: Record<string, unknown>,
  label: string
): InventorySnapshot => ({
  onHand: fieldNumber(level, "onHand", label),
  reserved: fieldNumber(level, "reserved", label),
  available: fieldNumber(level, "available", label)
})

const fetchExport = async (
  ctx: PhaseContext,
  token: string,
  tenantId: string,
  label: string
): Promise<Record<string, unknown>> => {
  const toMs = Date.now() + 86400000
  const body = await ctx.api({
    method: "GET",
    path: `/platform/tenants/${tenantId}/export?from=0&to=${toMs}`,
    token
  })
  return expectRecord(body, label)
}

const ledgerEntriesFor = (
  bundle: Record<string, unknown>,
  transactionId: string
): ReadonlyArray<Record<string, unknown>> =>
  recordsOf(bundle, "ledgerEntries", "export bundle").filter(
    (entry) => entry["transactionId"] === transactionId
  )

const entryAmount = (entry: Record<string, unknown>): number =>
  fieldNumber(entry, "amountCents", "ledger entry")

const directionTotal = (
  entries: ReadonlyArray<Record<string, unknown>>,
  direction: string
): number =>
  entries
    .filter((entry) => entry["direction"] === direction)
    .reduce((total, entry) => total + entryAmount(entry), 0)

const accountTotal = (
  entries: ReadonlyArray<Record<string, unknown>>,
  account: string,
  direction: string
): number =>
  entries
    .filter((entry) => entry["account"] === account && entry["direction"] === direction)
    .reduce((total, entry) => total + entryAmount(entry), 0)

const assertBalanced = (entries: ReadonlyArray<Record<string, unknown>>, label: string): void => {
  expect(entries.length, `${label}: ledger entries`).toBeGreaterThanOrEqual(2)
  expect(directionTotal(entries, "debit"), `${label}: debit total`).toBe(
    directionTotal(entries, "credit")
  )
}

const signedEntryTotal = (entries: ReadonlyArray<Record<string, unknown>>): number =>
  entries.reduce((total, entry) => {
    const amount = entryAmount(entry)
    const direction = fieldString(entry, "direction", "ledger entry")
    return total + (direction === "debit" ? amount : -amount)
  }, 0)

const accountNet = (
  entries: ReadonlyArray<Record<string, unknown>>,
  account: string
): number =>
  entries.reduce((total, entry) => {
    if (entry["account"] !== account) return total
    const amount = entryAmount(entry)
    const direction = fieldString(entry, "direction", "ledger entry")
    return total + (direction === "credit" ? amount : -amount)
  }, 0)

export const runPhase05 = async (ctx: PhaseContext): Promise<void> => {
  const page = ctx.page
  const { merchants, products, customer, refunds } = ctx.state
  const merchantA = merchants.a
  const merchantB = merchants.b
  const productA1 = products.a1
  const productA2 = products.a2
  const productB1 = products.b1
  const orderA1 = ctx.state.orders.a1
  const orderB1 = ctx.state.orders.b1
  const unpaid = ctx.state.orders.unpaid
  const platformSession = await loginApi(
    ctx.request,
    platformAdminCredentials.username,
    platformAdminCredentials.password
  )
  const platformToken = platformSession.token
  const rejectionReason = "包装盒边角轻微磕碰，申请部分补偿。"
  const fullRefundReason = "不想要了，申请全额退款。"
  const rejectNote = "请提供外箱磕碰照片，暂无法确认补偿金额。"
  const approveNote = "同意全额退款，款项原路退回。"
  let beforeExportA: Record<string, unknown> | undefined
  let beforeExportB: Record<string, unknown> | undefined
  let beforeInventoryA: InventorySnapshot | undefined
  let beforeInventoryB: InventorySnapshot | undefined

  await test.step("商户 A 发货订单 a1", async () => {
    await page.goto(`${urls.tenant}/login`)
    await page.evaluate(() => window.localStorage.clear())
    await ctx.loginUi(urls.tenant, merchantA.adminEmail, merchantA.adminPassword)
    await expect(page).toHaveURL(/\/dashboard$/)

    await page.goto(`${urls.tenant}/orders`)
    await expect(page.getByRole("heading", { name: "订单中心" })).toBeVisible()
    const orderRow = page.getByTestId("order-row").filter({ hasText: orderA1.orderNo })
    await expect(orderRow).toBeVisible()
    await ctx.shot("tenant-orders")
    await orderRow.getByTestId("order-detail-link").click()
    await expect(page).toHaveURL(new RegExp(`/orders/${orderA1.orderId}$`))
    await expect(page.getByTestId("order-detail-page")).toBeVisible()
    const status = page.getByTestId("order-detail-status")
    await expect(status).toHaveAttribute("data-status", "fulfilling")

    const carrier = "顺丰速运"
    const trackingNo = `SF${ctx.state.suffix}A1`
    await page.getByTestId("order-deliver-button").click()
    await expect(page.getByTestId("order-deliver-dialog")).toBeVisible()
    await page.getByTestId("order-deliver-carrier-input").selectOption(carrier)
    await page.getByTestId("order-deliver-tracking-input").fill(trackingNo)
    await page.getByTestId("order-deliver-confirm").click()
    await expect(page.getByTestId("order-deliver-dialog")).toBeHidden()
    await expect(status).toHaveAttribute("data-status", "shipped")
    await ctx.shot("tenant-order-shipped")

    orderA1.carrier = carrier
    orderA1.trackingNo = trackingNo
    ctx.persist()

    await expect
      .poll(
        async () => {
          const view = await fetchOrderView(ctx, orderA1.tenantId, orderA1.orderId)
          const order = fieldRecord(view, "order", "a1 view")
          const shipment = fieldRecord(view, "shipment", "a1 view")
          return `${fieldString(order, "status", "a1 order")}:${fieldString(shipment, "status", "a1 shipment")}`
        },
        { timeout: 15000 }
      )
      .toBe("shipped:shipped")

    const shippedView = await fetchOrderView(ctx, orderA1.tenantId, orderA1.orderId)
    const shippedOrder = fieldRecord(shippedView, "order", "a1 view")
    const shippedShipment = fieldRecord(shippedView, "shipment", "a1 view")
    expect(fieldString(shippedOrder, "status", "a1 order")).toBe("shipped")
    expect(fieldString(shippedShipment, "status", "a1 shipment")).toBe("shipped")
    expect(fieldString(shippedShipment, "carrier", "a1 shipment")).toBe(carrier)
    expect(fieldString(shippedShipment, "trackingNo", "a1 shipment")).toBe(trackingNo)
    ctx.log(`a1 shipped carrier=${carrier} trackingNo=${trackingNo}`)
  })

  await test.step("消费者查看物流并确认收货", async () => {
    await page.goto(`${urls.storefront}/orders/${orderA1.tenantId}/${orderA1.orderId}`)
    await expect(page.getByTestId("order-detail-page")).toBeVisible()
    await expect(page.getByTestId("order-detail-status")).toHaveAttribute("data-status", "shipped")
    await expect(page.getByTestId("order-shipment-carrier")).toContainText(orderA1.carrier)
    await expect(page.getByTestId("order-shipment-tracking")).toContainText(orderA1.trackingNo)
    await ctx.shot("storefront-order-shipped")
    await page.getByTestId("order-received-button").click()
    await expect(page.getByTestId("order-detail-status")).toHaveAttribute("data-status", "completed")
    await expect(page.getByTestId("order-detail-status")).toContainText("已完成")
    await ctx.shot("storefront-order-completed")

    await expect
      .poll(
        async () => {
          const view = await fetchOrderView(ctx, orderA1.tenantId, orderA1.orderId)
          const order = fieldRecord(view, "order", "a1 view")
          const shipment = fieldRecord(view, "shipment", "a1 view")
          return `${fieldString(order, "status", "a1 order")}:${fieldString(shipment, "status", "a1 shipment")}`
        },
        { timeout: 15000 }
      )
      .toBe("completed:delivered")
    ctx.log(`a1 completed trackingNo=${orderA1.trackingNo}`)
  })

  await test.step("消费者评价订单商品", async () => {
    const reviewContent = "包装精致，香气干净，物流很快。"
    await page.getByTestId("order-review-button").first().click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.getByTestId("rating-star-5").click()
    await page.getByTestId("review-content-input").fill(reviewContent)
    await page.getByTestId("review-submit-button").click()
    await expect(page.getByText("已评价").first()).toBeVisible()
    await ctx.shot("storefront-order-reviewed")

    await expect
      .poll(
        async () => {
          const detail = await fetchProductDetail(ctx, productA1.id)
          const rating = fieldRecord(detail, "rating", "a1 product")
          return fieldNumber(rating, "count", "a1 rating")
        },
        { timeout: 15000 }
      )
      .toBe(1)

    const detail = await fetchProductDetail(ctx, productA1.id)
    const rating = fieldRecord(detail, "rating", "a1 product")
    expect(fieldNumber(rating, "count", "a1 rating")).toBe(1)
    expect(fieldNumber(rating, "average", "a1 rating")).toBe(5)
    const reviews = fieldRecord(detail, "reviews", "a1 product")
    expect(fieldNumber(reviews, "total", "a1 reviews")).toBe(1)
    const reviewItems = recordsOf(reviews, "items", "a1 reviews")
    const review = reviewItems.find((entry) => entry["content"] === reviewContent)
    if (review === undefined) throw new Error("expected review on product a1")
    expect(fieldNumber(review, "rating", "review")).toBe(5)
    expect(fieldString(review, "content", "review")).toBe(reviewContent)
    const authorName = fieldString(review, "authorName", "review")
    expect(authorName.endsWith("***")).toBe(true)
    expect(authorName).not.toContain("@")
    expect(authorName).not.toContain(customer.email)
    expect(authorName).not.toBe(customer.userId)
    expect(Object.keys(review)).not.toContain("customerId")
    expect(Object.keys(review)).not.toContain("email")

    const orderView = await fetchOrderView(ctx, orderA1.tenantId, orderA1.orderId)
    const orderReviews = recordsOf(orderView, "reviews", "a1 view")
    expect(orderReviews).toHaveLength(1)
    const orderReview = orderReviews.find((entry) => entry["content"] === reviewContent)
    if (orderReview === undefined) throw new Error("expected review on order a1")
    expect(fieldNumber(orderReview, "rating", "order review")).toBe(5)
    expect(fieldString(orderReview, "content", "order review")).toBe(reviewContent)

    await page.goto(`${urls.storefront}/products/${productA1.id}`)
    await expect(page.getByTestId("product-detail-title")).toContainText(productA1.title)
    await expect(page.getByTestId("product-reviews")).toContainText(reviewContent)
    await expect(page.getByTestId("product-reviews")).toContainText("5.0")
    await expect(page.getByTestId("product-reviews")).toContainText("1 条评价")
    await ctx.shot("storefront-product-reviewed")
    ctx.log(`a1 reviewed rating=5 author=${authorName} content=${reviewContent}`)
  })

  await test.step("未支付订单取消并释放库存", async () => {
    await page.goto(`${urls.storefront}/products/${productA2.id}`)
    await expect(page.getByTestId("product-detail-title")).toContainText(productA2.title)
    await page.getByTestId("product-add-to-cart").click()
    await expect(page.getByTestId("product-add-feedback")).toBeVisible()

    await page.goto(`${urls.storefront}/cart`)
    await expect(page.getByTestId("cart-page")).toBeVisible()
    const cartGroup = page.locator(
      `[data-testid="cart-group"][data-tenant-id="${merchantA.tenantId}"]`
    )
    await expect(cartGroup).toBeVisible()
    await expect(
      cartGroup.locator(`[data-testid="cart-item"][data-sku-id="${productA2.skuId}"]`)
    ).toBeVisible()
    const cartCoupon = cartGroup.locator(
      '[data-testid="cart-coupon-option"][data-code="WELCOME"]:not([disabled])'
    )
    await expect(cartCoupon).toBeVisible()
    await cartCoupon.click()
    await expect(cartCoupon).toHaveAttribute("aria-checked", "true")
    await page.getByTestId("cart-checkout-button").click()
    await expect(page).toHaveURL(/\/checkout$/)
    await expect(page.getByTestId("checkout-page")).toBeVisible()

    const defaultAddress = page.locator(
      `[data-testid="checkout-address-option"][data-address-id="${customer.addressId}"]`
    )
    await expect(defaultAddress).toBeVisible()
    await expect(defaultAddress).toHaveAttribute("aria-checked", "true")

    const checkoutGroup = page.locator(
      `[data-testid="checkout-group"][data-tenant-id="${merchantA.tenantId}"]`
    )
    await expect(checkoutGroup).toBeVisible()
    const checkoutCoupon = checkoutGroup.locator(
      '[data-testid="checkout-coupon-option"][data-code="WELCOME"]:not([disabled])'
    )
    await expect(checkoutCoupon).toBeVisible()
    await checkoutCoupon.click()
    await expect(checkoutCoupon).toHaveAttribute("aria-checked", "true")
    await ctx.shot("storefront-checkout")

    await page.getByTestId("checkout-submit-button").click()
    await expect(page.getByTestId("checkout-success")).toBeVisible()
    await ctx.shot("storefront-checkout-2")

    const ordersBody = expectRecord(
      await ctx.api({
        method: "GET",
        path: "/storefront/orders?limit=50",
        token: customer.token
      }),
      "orders list"
    )
    const orderViews = recordsOf(ordersBody, "orders", "orders list")
    const candidates = orderViews.filter((view) => {
      const order = fieldRecord(view, "order", "order view")
      if (order["tenantId"] !== merchantA.tenantId) return false
      const items = recordsOf(view, "items", "order view")
      return items.some((item) => item["skuId"] === productA2.skuId)
    })
    const newest = candidates.reduce<Record<string, unknown> | undefined>((best, view) => {
      if (best === undefined) return view
      const bestOrder = fieldRecord(best, "order", "order view")
      const currentOrder = fieldRecord(view, "order", "order view")
      return fieldNumber(currentOrder, "createdAtMs", "order") >
        fieldNumber(bestOrder, "createdAtMs", "order")
        ? view
        : best
    }, undefined)
    if (newest === undefined) throw new Error("expected pending order for product A2")
    const unpaidOrder = fieldRecord(newest, "order", "unpaid view")
    const unpaidStatus = fieldString(unpaidOrder, "status", "unpaid order")
    expect(unpaidStatus).toBe("pending_payment")
    expect(unpaidStatus).not.toBe("paid")
    const expectedSubtotal = productA2.priceCents
    const expectedDiscount = 500
    const expectedPayable = expectedSubtotal - expectedDiscount
    expect(fieldNumber(unpaidOrder, "subtotalCents", "unpaid order")).toBe(expectedSubtotal)
    expect(fieldNumber(unpaidOrder, "discountCents", "unpaid order")).toBe(expectedDiscount)
    expect(fieldNumber(unpaidOrder, "payableCents", "unpaid order")).toBe(expectedPayable)
    expect(fieldNumber(unpaidOrder, "paidCents", "unpaid order")).toBe(0)
    expect(fieldNumber(unpaidOrder, "refundedCents", "unpaid order")).toBe(0)
    expect(fieldString(unpaidOrder, "couponCode", "unpaid order")).toBe("WELCOME")
    const unpaidItems = recordsOf(newest, "items", "unpaid view")
    const unpaidItem = unpaidItems.find((item) => item["skuId"] === productA2.skuId)
    if (unpaidItem === undefined) throw new Error("expected A2 item on pending order")
    expect(fieldNumber(unpaidItem, "qty", "unpaid item")).toBe(1)
    unpaid.tenantId = merchantA.tenantId
    unpaid.orderId = fieldString(unpaidOrder, "id", "unpaid order")
    unpaid.orderNo = fieldString(unpaidOrder, "orderNo", "unpaid order")
    unpaid.itemId = fieldString(unpaidItem, "id", "unpaid item")
    unpaid.skuId = productA2.skuId
    unpaid.subtotalCents = expectedSubtotal
    unpaid.discountCents = expectedDiscount
    unpaid.payableCents = expectedPayable
    unpaid.paymentId = ""
    unpaid.carrier = ""
    unpaid.trackingNo = ""
    unpaid.refundRequestId = ""
    ctx.persist()

    const reservedLevel = inventorySnapshot(
      await fetchInventoryLevel(ctx, merchantA.adminToken, productA2.skuId, "A2 inventory"),
      "A2 inventory"
    )
    expect(reservedLevel.onHand).toBe(productA2.stockQty)
    expect(reservedLevel.reserved).toBe(1)
    expect(reservedLevel.available).toBe(productA2.stockQty - 1)

    await page.goto(`${urls.storefront}/orders`)
    const unpaidRow = page.getByTestId("order-row").filter({ hasText: unpaid.orderNo })
    await expect(unpaidRow).toBeVisible()
    await expect(unpaidRow).toContainText("待支付")
    await unpaidRow.getByTestId("order-row-cancel-button").click()
    await expect(unpaidRow).toContainText("已取消")
    await ctx.shot("storefront-order-cancelled")

    await expect
      .poll(
        async () => {
          const view = await fetchOrderView(ctx, unpaid.tenantId, unpaid.orderId)
          const order = fieldRecord(view, "order", "unpaid view")
          return fieldString(order, "status", "unpaid order")
        },
        { timeout: 15000 }
      )
      .toBe("cancelled")

    const cancelledView = await fetchOrderView(ctx, unpaid.tenantId, unpaid.orderId)
    const cancelledOrder = fieldRecord(cancelledView, "order", "cancelled view")
    expect(fieldString(cancelledOrder, "status", "cancelled order")).toBe("cancelled")
    expect(fieldString(cancelledOrder, "cancelReason", "cancelled order")).toBe(
      "cancelled_by_customer"
    )
    expect(fieldNumber(cancelledOrder, "paidCents", "cancelled order")).toBe(0)
    expect(fieldNumber(cancelledOrder, "refundedCents", "cancelled order")).toBe(0)
    expect(recordsOf(cancelledView, "refunds", "cancelled view")).toHaveLength(0)
    expect(cancelledView["payment"]).toBeNull()

    const releasedLevel = inventorySnapshot(
      await fetchInventoryLevel(ctx, merchantA.adminToken, productA2.skuId, "A2 inventory"),
      "A2 inventory"
    )
    expect(releasedLevel).toEqual({
      onHand: productA2.stockQty,
      reserved: 0,
      available: productA2.stockQty
    })
    ctx.log(
      `unpaid order ${unpaid.orderNo} cancelled; A2 reserved=${reservedLevel.reserved} available=${reservedLevel.available} -> reserved=${releasedLevel.reserved} available=${releasedLevel.available}`
    )
  })

  await test.step("消费者申请部分与全额退款", async () => {
    beforeExportA = await fetchExport(ctx, platformToken, merchantA.tenantId, "export A before")
    beforeExportB = await fetchExport(ctx, platformToken, merchantB.tenantId, "export B before")
    beforeInventoryA = inventorySnapshot(
      await fetchInventoryLevel(ctx, merchantA.adminToken, productA1.skuId, "A1 inventory before"),
      "A1 inventory before"
    )
    beforeInventoryB = inventorySnapshot(
      await fetchInventoryLevel(ctx, merchantB.adminToken, productB1.skuId, "B1 inventory before"),
      "B1 inventory before"
    )

    await page.goto(`${urls.storefront}/orders/${orderA1.tenantId}/${orderA1.orderId}`)
    await expect(page.getByTestId("order-detail-page")).toBeVisible()
    await expect(page.getByTestId("order-detail-status")).toHaveAttribute("data-status", "completed")
    await page.getByTestId("order-refund-request-button").click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.getByTestId("refund-amount-input").fill("30")
    await page.getByTestId("refund-reason-input").fill(rejectionReason)
    await page.getByTestId("refund-request-submit").click()
    await expect(
      page.getByTestId("refund-request-item").filter({ hasText: "待商户审核" }).first()
    ).toBeVisible()
    await expect(page.getByRole("dialog")).toBeHidden()
    await ctx.shot("storefront-refund-requested")

    const a1RequestView = await fetchOrderView(ctx, orderA1.tenantId, orderA1.orderId)
    const a1RequestOrder = fieldRecord(a1RequestView, "order", "a1 view")
    expect(fieldString(a1RequestOrder, "status", "a1 order")).toBe("completed")
    expect(fieldNumber(a1RequestOrder, "refundedCents", "a1 order")).toBe(0)
    expect(recordsOf(a1RequestView, "refunds", "a1 view")).toHaveLength(0)
    const a1Requests = recordsOf(a1RequestView, "refundRequests", "a1 view")
    const a1Request = a1Requests.find((entry) => entry["reason"] === rejectionReason)
    if (a1Request === undefined) throw new Error("expected a1 pending refund request")
    expect(fieldString(a1Request, "status", "a1 request")).toBe("pending")
    expect(fieldNumber(a1Request, "amountCents", "a1 request")).toBe(3000)
    expect(fieldString(a1Request, "reason", "a1 request")).toBe(rejectionReason)
    expect(fieldString(a1Request, "orderId", "a1 request")).toBe(orderA1.orderId)
    const rejectedRequestId = fieldString(a1Request, "id", "a1 request")
    orderA1.refundRequestId = rejectedRequestId
    refunds.rejectedRequestId = rejectedRequestId
    refunds.rejectedAmountCents = 3000
    ctx.persist()

    await page.goto(`${urls.storefront}/orders/${orderB1.tenantId}/${orderB1.orderId}`)
    await expect(page.getByTestId("order-detail-page")).toBeVisible()
    await expect(page.getByTestId("order-detail-status")).toHaveAttribute(
      "data-status",
      "fulfilling"
    )
    await page.getByTestId("order-refund-request-button").click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.getByTestId("refund-amount-input").fill("64")
    await page.getByTestId("refund-reason-input").fill(fullRefundReason)
    await page.getByTestId("refund-request-submit").click()
    await expect(
      page.getByTestId("refund-request-item").filter({ hasText: "待商户审核" }).first()
    ).toBeVisible()
    await expect(page.getByRole("dialog")).toBeHidden()
    await ctx.shot("storefront-refund-requested-full")

    const b1RequestView = await fetchOrderView(ctx, orderB1.tenantId, orderB1.orderId)
    const b1RequestOrder = fieldRecord(b1RequestView, "order", "b1 view")
    expect(fieldString(b1RequestOrder, "status", "b1 order")).toBe("fulfilling")
    expect(fieldNumber(b1RequestOrder, "refundedCents", "b1 order")).toBe(0)
    expect(recordsOf(b1RequestView, "refunds", "b1 view")).toHaveLength(0)
    const b1Requests = recordsOf(b1RequestView, "refundRequests", "b1 view")
    const b1Request = b1Requests.find((entry) => entry["reason"] === fullRefundReason)
    if (b1Request === undefined) throw new Error("expected b1 pending refund request")
    expect(fieldString(b1Request, "status", "b1 request")).toBe("pending")
    expect(fieldNumber(b1Request, "amountCents", "b1 request")).toBe(orderB1.payableCents)
    expect(fieldNumber(b1Request, "amountCents", "b1 request")).toBe(6400)
    expect(fieldString(b1Request, "reason", "b1 request")).toBe(fullRefundReason)
    expect(fieldString(b1Request, "orderId", "b1 request")).toBe(orderB1.orderId)
    orderB1.refundRequestId = fieldString(b1Request, "id", "b1 request")
    refunds.approvedAmountCents = 6400
    ctx.persist()
    ctx.log(
      `refund requests created a1=${orderA1.refundRequestId} amountCents=3000; b1=${orderB1.refundRequestId} amountCents=${refunds.approvedAmountCents}`
    )
  })

  await test.step("商户 A 拒绝 a1 退款申请", async () => {
    const baselineExportA = beforeExportA
    const baselineInventoryA = beforeInventoryA
    if (baselineExportA === undefined || baselineInventoryA === undefined) {
      throw new Error("merchant A baseline snapshot missing")
    }
    await page.goto(`${urls.tenant}/refund-requests`)
    await expect(page.getByTestId("refund-requests-page")).toBeVisible()
    const rejectRow = page.getByTestId("refund-request-row").filter({ hasText: rejectionReason })
    await expect(rejectRow).toBeVisible()
    await rejectRow.getByTestId("refund-detail-button").click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await expect(page.getByRole("dialog")).toContainText("退款申请详情")
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toBeHidden()
    await rejectRow.getByTestId("refund-reject-button").click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.getByTestId("refund-decision-note-input").fill(rejectNote)
    await page.getByTestId("refund-decision-submit").click()
    await expect(rejectRow).toContainText("已拒绝")
    await ctx.shot("tenant-refund-rejected")

    await expect
      .poll(
        async () => {
          const view = await fetchOrderView(ctx, orderA1.tenantId, orderA1.orderId)
          const requests = recordsOf(view, "refundRequests", "a1 view")
          const matched = requests.find((entry) => entry["id"] === orderA1.refundRequestId)
          return matched === undefined ? "missing" : fieldString(matched, "status", "a1 request")
        },
        { timeout: 15000 }
      )
      .toBe("rejected")

    const rejectedView = await fetchOrderView(ctx, orderA1.tenantId, orderA1.orderId)
    const rejectedOrder = fieldRecord(rejectedView, "order", "a1 view")
    expect(fieldString(rejectedOrder, "status", "a1 order")).toBe("completed")
    expect(fieldNumber(rejectedOrder, "refundedCents", "a1 order")).toBe(0)
    expect(fieldNumber(rejectedOrder, "paidCents", "a1 order")).toBe(orderA1.payableCents)
    expect(recordsOf(rejectedView, "refunds", "a1 view")).toHaveLength(0)
    const rejectedRequests = recordsOf(rejectedView, "refundRequests", "a1 view")
    const rejectedRequest = rejectedRequests.find(
      (entry) => entry["id"] === orderA1.refundRequestId
    )
    if (rejectedRequest === undefined) throw new Error("expected a1 rejected refund request")
    expect(fieldString(rejectedRequest, "status", "a1 request")).toBe("rejected")
    expect(fieldString(rejectedRequest, "decisionNote", "a1 request")).toBe(rejectNote)
    expect(fieldNumber(rejectedRequest, "decidedAtMs", "a1 request")).toBeGreaterThan(0)
    expect(typeof rejectedRequest["decidedBy"]).toBe("string")
    expect(rejectedRequest["refundId"]).toBeNull()
    const a1Payment = fieldRecord(rejectedView, "payment", "a1 view")
    expect(fieldString(a1Payment, "status", "a1 payment")).toBe("captured")
    expect(fieldNumber(a1Payment, "amountCents", "a1 payment")).toBe(orderA1.payableCents)

    const afterRejectExportA = await fetchExport(
      ctx,
      platformToken,
      merchantA.tenantId,
      "export A after reject"
    )
    const beforeTxA = recordsOf(baselineExportA, "ledgerTransactions", "export A before")
    const afterTxA = recordsOf(afterRejectExportA, "ledgerTransactions", "export A after")
    expect(afterTxA).toHaveLength(beforeTxA.length)
    const beforeEntriesA = recordsOf(baselineExportA, "ledgerEntries", "export A before")
    const afterEntriesA = recordsOf(afterRejectExportA, "ledgerEntries", "export A after")
    expect(afterEntriesA).toHaveLength(beforeEntriesA.length)
    expect(afterTxA.map((entry) => fieldString(entry, "id", "ledger tx")).sort()).toEqual(
      beforeTxA.map((entry) => fieldString(entry, "id", "ledger tx")).sort()
    )
    expect(afterEntriesA.map((entry) => fieldString(entry, "id", "ledger entry")).sort()).toEqual(
      beforeEntriesA.map((entry) => fieldString(entry, "id", "ledger entry")).sort()
    )
    const a1RefundTxs = afterTxA.filter(
      (entry) => entry["orderId"] === orderA1.orderId && entry["kind"] === "refund"
    )
    expect(a1RefundTxs).toHaveLength(0)
    const afterRejectInventoryA = inventorySnapshot(
      await fetchInventoryLevel(
        ctx,
        merchantA.adminToken,
        productA1.skuId,
        "A1 inventory after reject"
      ),
      "A1 inventory after reject"
    )
    expect(afterRejectInventoryA).toEqual(baselineInventoryA)
    ctx.log(
      `a1 rejected requestId=${orderA1.refundRequestId} ledgerTxs=${afterTxA.length} ledgerEntries=${afterEntriesA.length} inventory=${JSON.stringify(afterRejectInventoryA)}`
    )
  })

  await test.step("商户 B 同意 b1 全额退款", async () => {
    const baselineExportB = beforeExportB
    const baselineInventoryB = beforeInventoryB
    if (baselineExportB === undefined || baselineInventoryB === undefined) {
      throw new Error("merchant B baseline snapshot missing")
    }
    await page.evaluate(() => window.localStorage.clear())
    await ctx.loginUi(urls.tenant, merchantB.adminEmail, merchantB.adminPassword)
    await expect(page).toHaveURL(/\/dashboard$/)
    await page.goto(`${urls.tenant}/refund-requests`)
    await expect(page.getByTestId("refund-requests-page")).toBeVisible()
    const approveRow = page.getByTestId("refund-request-row").filter({ hasText: fullRefundReason })
    await expect(approveRow).toBeVisible()
    await approveRow.getByTestId("refund-approve-button").click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.getByTestId("refund-decision-note-input").fill(approveNote)
    await page.getByTestId("refund-decision-submit").click()
    await expect(approveRow).toContainText("已同意")
    await ctx.shot("tenant-refund-approved")

    const expectedRefund = orderB1.payableCents
    await expect
      .poll(
        async () => {
          const view = await fetchOrderView(ctx, orderB1.tenantId, orderB1.orderId)
          const order = fieldRecord(view, "order", "b1 view")
          return `${fieldString(order, "status", "b1 order")}:${fieldNumber(order, "refundedCents", "b1 order")}:${recordsOf(view, "refunds", "b1 view").length}`
        },
        { timeout: 15000 }
      )
      .toBe(`refunded:${expectedRefund}:1`)

    const refundedView = await fetchOrderView(ctx, orderB1.tenantId, orderB1.orderId)
    const refundedOrder = fieldRecord(refundedView, "order", "b1 view")
    expect(fieldString(refundedOrder, "status", "b1 order")).toBe("refunded")
    expect(fieldNumber(refundedOrder, "refundedCents", "b1 order")).toBe(expectedRefund)
    const refundsList = recordsOf(refundedView, "refunds", "b1 view")
    expect(refundsList).toHaveLength(1)
    const refund = refundsList[0]
    if (refund === undefined) throw new Error("expected b1 refund record")
    expect(fieldString(refund, "status", "b1 refund")).toBe("succeeded")
    expect(fieldNumber(refund, "amountCents", "b1 refund")).toBe(expectedRefund)
    expect(fieldString(refund, "reason", "b1 refund")).toBe("full")
    expect(fieldString(refund, "orderId", "b1 refund")).toBe(orderB1.orderId)
    const approvedRefundId = fieldString(refund, "id", "b1 refund")
    refunds.approvedRefundId = approvedRefundId
    refunds.approvedAmountCents = expectedRefund
    const b1Requests = recordsOf(refundedView, "refundRequests", "b1 view")
    const approvedRequest = b1Requests.find((entry) => entry["id"] === orderB1.refundRequestId)
    if (approvedRequest === undefined) throw new Error("expected b1 approved refund request")
    expect(fieldString(approvedRequest, "status", "b1 request")).toBe("approved")
    expect(fieldString(approvedRequest, "refundId", "b1 request")).toBe(approvedRefundId)
    expect(fieldString(approvedRequest, "decisionNote", "b1 request")).toBe(approveNote)
    expect(fieldNumber(approvedRequest, "amountCents", "b1 request")).toBe(expectedRefund)
    const b1Payment = fieldRecord(refundedView, "payment", "b1 view")
    expect(fieldString(b1Payment, "status", "b1 payment")).toBe("refunded")
    expect(fieldNumber(b1Payment, "amountCents", "b1 payment")).toBe(expectedRefund)
    ctx.persist()

    await expect
      .poll(
        async () => {
          const bundle = await fetchExport(
            ctx,
            platformToken,
            merchantB.tenantId,
            "export B poll"
          )
          const transactions = recordsOf(bundle, "ledgerTransactions", "export B poll")
          return transactions.filter(
            (entry) => entry["kind"] === "refund" && entry["orderId"] === orderB1.orderId
          ).length
        },
        { timeout: 15000 }
      )
      .toBe(1)

    const afterExportB = await fetchExport(
      ctx,
      platformToken,
      merchantB.tenantId,
      "export B after"
    )
    const afterTxB = recordsOf(afterExportB, "ledgerTransactions", "export B after")
    const afterEntriesB = recordsOf(afterExportB, "ledgerEntries", "export B after")
    const refundTxs = afterTxB.filter(
      (entry) => entry["kind"] === "refund" && entry["orderId"] === orderB1.orderId
    )
    expect(refundTxs).toHaveLength(1)
    const refundTx = refundTxs[0]
    if (refundTx === undefined) throw new Error("expected b1 refund ledger transaction")
    expect(fieldNumber(refundTx, "amountCents", "refund tx")).toBe(expectedRefund)
    expect(fieldString(refundTx, "refundId", "refund tx")).toBe(approvedRefundId)
    const refundTxEntries = ledgerEntriesFor(
      afterExportB,
      fieldString(refundTx, "id", "refund tx")
    )
    assertBalanced(refundTxEntries, "refund transaction")
    expect(accountTotal(refundTxEntries, "platform_commission", "debit")).toBe(320)
    expect(accountTotal(refundTxEntries, "merchant_receivable", "debit")).toBe(6080)
    expect(accountTotal(refundTxEntries, "refund", "credit")).toBe(expectedRefund)
    expect(accountTotal(refundTxEntries, "user_payment", "debit")).toBe(0)
    expect(directionTotal(refundTxEntries, "debit")).toBe(expectedRefund)

    const paymentTxs = afterTxB.filter(
      (entry) => entry["kind"] === "payment" && entry["orderId"] === orderB1.orderId
    )
    expect(paymentTxs).toHaveLength(1)
    const paymentTx = paymentTxs[0]
    if (paymentTx === undefined) throw new Error("expected b1 payment ledger transaction")
    expect(fieldNumber(paymentTx, "amountCents", "payment tx")).toBe(expectedRefund)
    const paymentTxEntries = ledgerEntriesFor(
      afterExportB,
      fieldString(paymentTx, "id", "payment tx")
    )
    assertBalanced(paymentTxEntries, "payment transaction")
    expect(accountTotal(paymentTxEntries, "user_payment", "debit")).toBe(expectedRefund)
    expect(accountTotal(paymentTxEntries, "platform_commission", "credit")).toBe(320)
    expect(accountTotal(paymentTxEntries, "merchant_receivable", "credit")).toBe(6080)

    for (const transaction of afterTxB) {
      const transactionId = fieldString(transaction, "id", "ledger tx")
      assertBalanced(ledgerEntriesFor(afterExportB, transactionId), `transaction ${transactionId}`)
    }
    const receivableNet = accountNet(afterEntriesB, "merchant_receivable")
    const signedTotal = signedEntryTotal(afterEntriesB)
    expect(signedTotal).toBe(0)
    expect(receivableNet).toBe(0)

    const beforeTxB = recordsOf(baselineExportB, "ledgerTransactions", "export B before")
    expect(afterTxB).toHaveLength(beforeTxB.length + 1)
    const beforeRefundTxs = beforeTxB.filter((entry) => entry["kind"] === "refund")
    expect(beforeRefundTxs).toHaveLength(0)

    const exportedRefunds = recordsOf(afterExportB, "refunds", "export B after")
    const exportedRefund = exportedRefunds.find((entry) => entry["id"] === approvedRefundId)
    if (exportedRefund === undefined) throw new Error("expected exported b1 refund")
    expect(fieldString(exportedRefund, "status", "exported refund")).toBe("succeeded")
    expect(fieldString(exportedRefund, "reason", "exported refund")).toBe("full")
    expect(fieldNumber(exportedRefund, "amountCents", "exported refund")).toBe(expectedRefund)

    const afterInventoryB = inventorySnapshot(
      await fetchInventoryLevel(ctx, merchantB.adminToken, productB1.skuId, "B1 inventory after"),
      "B1 inventory after"
    )
    expect(afterInventoryB.reserved).toBe(0)
    expect(afterInventoryB.onHand).toBe(productB1.stockQty)
    expect(afterInventoryB.available).toBe(productB1.stockQty)
    expect(afterInventoryB.onHand).toBe(baselineInventoryB.onHand + 1)
    expect(afterInventoryB.available).toBe(baselineInventoryB.available + 1)
    ctx.log(
      `b1 refund approved refundId=${approvedRefundId} amountCents=${expectedRefund} ledgerTxs=${afterTxB.length} ledgerEntries=${afterEntriesB.length} commissionDebit=320 receivableDebit=6080 refundCredit=${expectedRefund} receivableNet=${receivableNet} signedTotal=${signedTotal}`
    )
    ctx.log(
      `B1 inventory before=${JSON.stringify(baselineInventoryB)} after=${JSON.stringify(afterInventoryB)}`
    )
  })

  ctx.log(
    `phase05 done trackingNo=${orderA1.trackingNo} rejectedRequestId=${refunds.rejectedRequestId} rejectedAmountCents=${refunds.rejectedAmountCents} approvedRefundId=${refunds.approvedRefundId} approvedAmountCents=${refunds.approvedAmountCents}`
  )
  ctx.persist()
}
