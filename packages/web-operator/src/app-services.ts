import { createApiClient, createSessionStore, type Role } from "@fox-mall/web-core"

export const sessionStore = createSessionStore({ storageKey: "fox-mall.session.operator" })

const apiBaseUrl: string = import.meta.env["VITE_API_BASE_URL"] ?? "/api"

export const api = createApiClient({
  baseUrl: apiBaseUrl,
  getToken: () => sessionStore.getToken()
})

export const OPERATOR_ROLES: ReadonlyArray<Role> = ["platform_admin", "platform_support"]
