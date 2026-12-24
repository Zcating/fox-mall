import { createApiClient, createSessionStore, type Role } from "@fox-mall/web-core"

export const sessionStore = createSessionStore({ storageKey: "fox-mall.session.storefront" })

const apiBaseUrl: string = import.meta.env["VITE_API_BASE_URL"] ?? "/api"

export const api = createApiClient({
  baseUrl: apiBaseUrl,
  getToken: () => sessionStore.getToken()
})

export const CUSTOMER_ROLES: ReadonlyArray<Role> = ["customer"]
