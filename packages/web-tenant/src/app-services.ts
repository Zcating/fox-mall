import { createApiClient, createSessionStore, type Role } from "@fox-mall/web-core"

export const sessionStore = createSessionStore({ storageKey: "fox-mall.session.tenant" })

const apiBaseUrl: string = import.meta.env["VITE_API_BASE_URL"] ?? "/api"

export const api = createApiClient({
  baseUrl: apiBaseUrl,
  getToken: () => sessionStore.getToken()
})

export const TENANT_ROLES: ReadonlyArray<Role> = [
  "merchant_admin",
  "merchant_support",
  "merchant_order",
  "merchant_goods",
  "merchant_finance"
]
