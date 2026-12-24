import fs from "node:fs"
import path from "node:path"
import { expect, type APIRequestContext, type Page } from "@playwright/test"

export const urls = {
  api: process.env["E2E_API_URL"] ?? "http://127.0.0.1:8010",
  operator: process.env["E2E_OPERATOR_URL"] ?? "http://localhost:8011",
  tenant: process.env["E2E_TENANT_URL"] ?? "http://localhost:8012",
  storefront: process.env["E2E_STOREFRONT_URL"] ?? "http://localhost:8013"
}

export const evidenceDir = path.resolve("docs/adr/evidence/closed-loop")

export const platformAdminCredentials = {
  username: "admin@fox.dev",
  password: "Abcd1234"
} as const

export const platformSupportCredentials = {
  username: "platform-support@foxmall.test",
  password: "Abcd1234"
} as const

export const testCustomerCredentials = {
  username: "13800000000",
  password: "Abcd1234"
} as const

export const testMerchantAdminCredentials = {
  username: "13900000000",
  password: "Abcd1234"
} as const

export const ensureDir = (dir: string): void => {
  fs.mkdirSync(dir, { recursive: true })
}

export const takeShot = async (page: Page, name: string): Promise<void> => {
  const dir = path.join(evidenceDir, "screenshots")
  ensureDir(dir)
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: false })
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

export const expectRecord = (value: unknown, label: string): Record<string, unknown> => {
  if (!isRecord(value)) throw new Error(`${label}: expected a JSON object`)
  return value
}

export const fieldString = (record: Record<string, unknown>, key: string, label: string): string => {
  const value = record[key]
  if (typeof value !== "string") throw new Error(`${label}: expected string field "${key}"`)
  return value
}

export const fieldNumber = (record: Record<string, unknown>, key: string, label: string): number => {
  const value = record[key]
  if (typeof value !== "number") throw new Error(`${label}: expected number field "${key}"`)
  return value
}

export const fieldRecord = (
  record: Record<string, unknown>,
  key: string,
  label: string
): Record<string, unknown> => expectRecord(record[key], `${label}.${key}`)

export const fieldArray = (
  record: Record<string, unknown>,
  key: string,
  label: string
): ReadonlyArray<unknown> => {
  const value = record[key]
  if (!Array.isArray(value)) throw new Error(`${label}: expected array field "${key}"`)
  return value
}

export const recordsOf = (
  record: Record<string, unknown>,
  key: string,
  label: string
): ReadonlyArray<Record<string, unknown>> =>
  fieldArray(record, key, label).map((entry) => expectRecord(entry, `${label}.${key}`))

export interface ApiSession {
  readonly token: string
  readonly actor: {
    readonly userId: string
    readonly email: string
  }
  readonly tenant: {
    readonly id: string
    readonly slug: string
  }
}

export const decodeSession = (value: unknown, label: string): ApiSession => {
  const record = expectRecord(value, label)
  const actor = fieldRecord(record, "actor", label)
  const tenant = fieldRecord(record, "tenant", label)
  return {
    token: fieldString(record, "token", label),
    actor: {
      userId: fieldString(actor, "userId", `${label}.actor`),
      email: fieldString(actor, "email", `${label}.actor`)
    },
    tenant: {
      id: fieldString(tenant, "id", `${label}.tenant`),
      slug: fieldString(tenant, "slug", `${label}.tenant`)
    }
  }
}

export interface ApiCallOptions {
  readonly method?: string
  readonly path: string
  readonly token?: string
  readonly tenantSlug?: string
  readonly body?: unknown
  readonly expectStatus?: number
}

export const apiCall = async (
  request: APIRequestContext,
  options: ApiCallOptions
): Promise<unknown> => {
  const method = options.method ?? (options.body === undefined ? "GET" : "POST")
  const headers: Record<string, string> = { accept: "application/json" }
  if (options.token !== undefined) headers["authorization"] = `Bearer ${options.token}`
  if (options.tenantSlug !== undefined) headers["x-tenant"] = options.tenantSlug
  if (options.body !== undefined) headers["content-type"] = "application/json"
  const response = await request.fetch(`${urls.api}${options.path}`, {
    method,
    headers,
    ...(options.body === undefined ? {} : { data: JSON.stringify(options.body) })
  })
  const status = response.status()
  const text = await response.text()
  if (options.expectStatus !== undefined) {
    expect(status, `${method} ${options.path} -> ${text}`).toBe(options.expectStatus)
  } else {
    expect(status, `${method} ${options.path} -> ${text}`).toBeLessThan(400)
  }
  if (text.length === 0) return undefined
  const parsed: unknown = JSON.parse(text)
  return parsed
}

export const loginApi = async (
  request: APIRequestContext,
  username: string,
  password: string
): Promise<ApiSession> => {
  const body = await apiCall(request, {
    method: "POST",
    path: "/auth/login",
    body: { username, password },
    expectStatus: 200
  })
  return decodeSession(body, `login ${username}`)
}

export const businessDateOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

export const loginThroughUi = async (
  page: Page,
  baseUrl: string,
  username: string,
  password: string,
  expectedPath: string
): Promise<void> => {
  await page.goto(`${baseUrl}/login`)
  await page.getByTestId("login-username-input").fill(username)
  await page.getByTestId("login-password-input").fill(password)
  await page.getByTestId("login-submit-button").click()
  await expect(page).toHaveURL(new RegExp(`${expectedPath.replace(/\//g, "\\/")}$`))
}
