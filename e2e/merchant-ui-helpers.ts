import fs from "node:fs"
import path from "node:path"
import { expect, type APIRequestContext, type Page } from "@playwright/test"
import {
  apiCall,
  decodeSession,
  expectRecord,
  fieldArray,
  fieldNumber,
  fieldRecord,
  fieldString,
  recordsOf,
  urls,
  type ApiSession
} from "./helpers"

export const SHOT_DIR = path.resolve("docs/adr/evidence/merchant-ui/screenshots")

export const shot = async (page: Page, name: string, fullPage = false): Promise<void> => {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), fullPage })
}

export const expectToast = async (page: Page, text: string | RegExp): Promise<void> => {
  const toast = page.locator('[data-slot="toast"]').filter({ hasText: text }).first()
  await expect(toast).toBeVisible()
}

export const loginMerchant = async (
  page: Page,
  username: string,
  password = "Abcd1234"
): Promise<void> => {
  await page.goto(`${urls.tenant}/login`)
  await expect(page.getByTestId("login-title")).toHaveText("商户登录")
  await page.getByTestId("login-username-input").fill(username)
  await page.getByTestId("login-password-input").fill(password)
  await page.getByTestId("login-submit-button").click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByTestId("page-dashboard")).toBeVisible()
}

export interface AccountSession extends ApiSession {
  readonly name: string
  readonly roles: ReadonlyArray<string>
}

export const loginAccountApi = async (
  request: APIRequestContext,
  username: string,
  password = "Abcd1234"
): Promise<AccountSession> => {
  const body = await apiCall(request, {
    method: "POST",
    path: "/auth/login",
    body: { username, password },
    expectStatus: 200
  })
  const session = decodeSession(body, `login ${username}`)
  const record = expectRecord(body, `login ${username}`)
  const actor = fieldRecord(record, "actor", `login ${username}`)
  const roles = fieldArray(actor, "roles", `login ${username}`).filter(
    (role): role is string => typeof role === "string"
  )
  return {
    ...session,
    name: fieldString(actor, "name", `login ${username}`),
    roles
  }
}

export const loginCustomerApi = async (
  request: APIRequestContext,
  username: string,
  password: string
): Promise<ApiSession> => {
  const body = await apiCall(request, {
    method: "POST",
    path: "/storefront/auth/login",
    body: { username, password },
    expectStatus: 200
  })
  return decodeSession(body, `storefront login ${username}`)
}

export interface ApiActionExpectation {
  readonly status: number
  readonly messageIncludes: string
  readonly tag?: string
}

export interface ApiActionOptions {
  readonly method?: string
  readonly path: string
  readonly token?: string
  readonly body?: unknown
}

export const expectApiFailure = async (
  request: APIRequestContext,
  options: ApiActionOptions,
  expected: ApiActionExpectation
): Promise<Record<string, unknown>> => {
  const result = await apiCall(request, { ...options, expectStatus: expected.status })
  const record = expectRecord(result, `${options.method ?? "POST"} ${options.path}`)
  expect(fieldString(record, "message", `${options.path} error`)).toContain(expected.messageIncludes)
  if (expected.tag !== undefined) {
    expect(fieldString(record, "_tag", `${options.path} error`)).toBe(expected.tag)
  }
  return record
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export const openPage = async (
  page: Page,
  key: string,
  label: string,
  searchHint: string
): Promise<void> => {
  await page.getByTestId(`nav-${key}`).click()
  await expect(page).toHaveURL(new RegExp(`/${escapeRegExp(key)}$`))
  await expect(page.getByTestId(`page-${key}`)).toBeVisible()
  await expect(page.getByTestId("topbar-title")).toHaveText(label)
  await expect(page.getByTestId("topbar-search")).toHaveAttribute("placeholder", searchHint)
}

export const clickPrint = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    const target = window as Window & { __e2ePrintCount?: number }
    target.__e2ePrintCount = 0
    target.print = () => {
      target.__e2ePrintCount = (target.__e2ePrintCount ?? 0) + 1
    }
  })
  await page.getByTestId("print-page").click()
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const target = window as Window & { __e2ePrintCount?: number }
        return target.__e2ePrintCount ?? 0
      })
    )
    .toBeGreaterThan(0)
}

export interface CsvExportExpectation {
  readonly base: string
  readonly header: string
  readonly includes?: ReadonlyArray<string>
  readonly toast: string | RegExp
}

export const exportCsv = async (
  page: Page,
  expectation: CsvExportExpectation
): Promise<string> => {
  const downloadPromise = page.waitForEvent("download")
  await page.getByTestId("export-csv").click()
  await expectToast(page, expectation.toast)
  const download = await downloadPromise
  const filename = download.suggestedFilename()
  expect(filename).toMatch(new RegExp(`^${escapeRegExp(expectation.base)}_\\d{8}\\.csv$`))
  const filePath = await download.path()
  if (filePath === null) throw new Error(`export ${expectation.base}: download path unavailable`)
  const buffer = fs.readFileSync(filePath)
  expect(buffer.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true)
  const content = buffer.subarray(3).toString("utf8")
  const lines = content.split("\r\n")
  expect(lines[0]).toBe(expectation.header)
  expect(lines.length).toBeGreaterThan(1)
  for (const needle of expectation.includes ?? []) {
    expect(content).toContain(needle)
  }
  return content
}

export const merchantGet = async (
  request: APIRequestContext,
  token: string,
  route: string,
  label: string
): Promise<Record<string, unknown>> => {
  const body = await apiCall(request, { method: "GET", path: route, token, expectStatus: 200 })
  return expectRecord(body, label)
}

export const storefrontGet = async (
  request: APIRequestContext,
  route: string,
  token: string | undefined,
  label: string
): Promise<Record<string, unknown>> => {
  const options =
    token === undefined
      ? { method: "GET", path: route, expectStatus: 200 }
      : { method: "GET", path: route, token, expectStatus: 200 }
  const body = await apiCall(request, options)
  return expectRecord(body, label)
}

export interface StorefrontOrderEntry {
  readonly order: Record<string, unknown>
  readonly items: ReadonlyArray<Record<string, unknown>>
}

export const fetchStorefrontOrders = async (
  request: APIRequestContext,
  token: string
): Promise<ReadonlyArray<StorefrontOrderEntry>> => {
  const response = await storefrontGet(request, "/storefront/orders?limit=50", token, "storefront orders")
  const entries = recordsOf(response, "orders", "storefront orders")
  return entries.map((entry) => ({
    order: fieldRecord(entry, "order", "storefront order entry"),
    items: recordsOf(entry, "items", "storefront order entry")
  }))
}

export const findStorefrontOrder = async (
  request: APIRequestContext,
  token: string,
  orderId: string
): Promise<StorefrontOrderEntry> => {
  const orders = await fetchStorefrontOrders(request, token)
  const found = orders.find((entry) => fieldString(entry.order, "id", "storefront order") === orderId)
  if (found === undefined) throw new Error(`storefront order ${orderId} not found`)
  return found
}

export const ensureCheckoutAddressSelected = async (page: Page): Promise<void> => {
  const options = page.getByTestId("checkout-address-option")
  await expect(options.first()).toBeVisible()
  const selected = page.locator('[data-testid="checkout-address-option"][aria-checked="true"]')
  if ((await selected.count()) === 0) {
    await options.first().click()
  }
  await expect(selected.first()).toBeVisible()
}

export const addProductSkuToCart = async (
  page: Page,
  productId: string,
  skuId: string,
  qty: number
): Promise<void> => {
  await page.goto(`${urls.storefront}/products/${productId}`)
  await expect(page.getByTestId("product-detail-title")).toBeVisible()
  const sku = page.locator(`[data-testid="product-sku-option"][data-sku-id="${skuId}"]`)
  await sku.click()
  await expect(sku).toHaveAttribute("aria-checked", "true")
  for (let index = 1; index < qty; index += 1) {
    await page.getByTestId("stepper-increment").click()
  }
  await expect(page.getByTestId("stepper-value")).toHaveText(String(qty))
  await page.getByTestId("product-add-to-cart").click()
  await expect(page.getByTestId("product-add-feedback")).toBeVisible()
}

const apiSuffix = (): string =>
  `${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`

export const registerCustomerAccount = async (
  request: APIRequestContext,
  unique: string
): Promise<ApiSession> => {
  const email = `e2e-mu-${unique}@foxmall.test`
  await apiCall(request, {
    method: "POST",
    path: "/storefront/auth/register",
    body: { email, name: `E2E买家-${unique}`, password: "Abcd1234" },
    expectStatus: 200
  })
  return loginCustomerApi(request, email, "Abcd1234")
}

export const createCustomerAddress = async (
  request: APIRequestContext,
  token: string,
  label: string
): Promise<string> => {
  const body = await apiCall(request, {
    method: "POST",
    path: "/storefront/addresses",
    token,
    body: {
      recipientName: `E2E收货人-${label}`,
      phone: "13800000000",
      province: "广东省",
      city: "中山市",
      district: "火炬开发区",
      detail: `E2E地址-${label}`,
      isDefault: true
    },
    expectStatus: 200
  })
  return fieldString(expectRecord(body, "create address"), "id", "create address")
}

export interface StorefrontCheckoutOrder {
  readonly orderId: string
  readonly tenantId: string
  readonly orderNo: string
  readonly payableCents: number
  readonly order: Record<string, unknown>
}

export const checkoutStorefrontOrder = async (
  request: APIRequestContext,
  token: string,
  addressId: string,
  skuId: string,
  qty: number
): Promise<StorefrontCheckoutOrder> => {
  await apiCall(request, {
    method: "POST",
    path: "/storefront/cart/items",
    token,
    body: { skuId, qty },
    expectStatus: 200
  })
  const body = await apiCall(request, {
    method: "POST",
    path: "/storefront/checkout",
    token,
    body: { idempotencyKey: `e2e-checkout-${apiSuffix()}`, addressId, coupons: [] },
    expectStatus: 200
  })
  const orders = recordsOf(expectRecord(body, "checkout"), "orders", "checkout")
  const first = orders[0]
  if (first === undefined) throw new Error("checkout returned no orders")
  const order = fieldRecord(first, "order", "checkout order")
  return {
    orderId: fieldString(order, "id", "checkout order"),
    tenantId: fieldString(order, "tenantId", "checkout order"),
    orderNo: fieldString(order, "orderNo", "checkout order"),
    payableCents: fieldNumber(order, "payableCents", "checkout order"),
    order
  }
}

export const payStorefrontOrder = async (
  request: APIRequestContext,
  token: string,
  tenantId: string,
  orderId: string
): Promise<void> => {
  const paymentBody = await apiCall(request, {
    method: "POST",
    path: `/storefront/orders/${tenantId}/${orderId}/pay`,
    token,
    body: { idempotencyKey: `e2e-pay-${apiSuffix()}` },
    expectStatus: 200
  })
  const paymentId = fieldString(expectRecord(paymentBody, "pay order"), "id", "pay order")
  await apiCall(request, {
    method: "POST",
    path: `/storefront/orders/${tenantId}/${orderId}/payments/${paymentId}/confirm`,
    token,
    expectStatus: 200
  })
}

export const createStorefrontRefundRequest = async (
  request: APIRequestContext,
  token: string,
  tenantId: string,
  orderId: string,
  amountCents: number,
  reason: string
): Promise<Record<string, unknown>> => {
  const body = await apiCall(request, {
    method: "POST",
    path: `/storefront/orders/${tenantId}/${orderId}/refund-requests`,
    token,
    body: { amountCents, reason, idempotencyKey: `e2e-refund-${apiSuffix()}` },
    expectStatus: 200
  })
  return expectRecord(body, "create refund request")
}
