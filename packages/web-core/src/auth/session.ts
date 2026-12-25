import type { Actor, LoginResponse, Role, Tenant } from "../api/types"
import { isRecord } from "../lib/utils"

export interface Session {
  readonly token: string
  readonly expiresAtMs: number
  readonly actor: Actor
  readonly tenant: Tenant
}

export const ALL_ROLES: ReadonlyArray<Role> = [
  "platform_admin",
  "platform_support",
  "merchant_admin",
  "merchant_support",
  "merchant_order",
  "merchant_goods",
  "merchant_finance",
  "customer"
]

const isRole = (value: unknown): value is Role =>
  typeof value === "string" && ALL_ROLES.some((role) => role === value)

const isTenantKind = (value: unknown): value is Tenant["kind"] =>
  value === "platform" || value === "merchant"

const isTenantStatus = (value: unknown): value is Tenant["status"] =>
  value === "pending" ||
  value === "active" ||
  value === "suspended" ||
  value === "rejected"

const isActor = (value: unknown): value is Actor => {
  if (!isRecord(value)) return false
  return (
    typeof value["userId"] === "string" &&
    typeof value["tenantId"] === "string" &&
    typeof value["email"] === "string" &&
    typeof value["name"] === "string" &&
    Array.isArray(value["roles"]) &&
    value["roles"].every(isRole)
  )
}

const isTenant = (value: unknown): value is Tenant => {
  if (!isRecord(value)) return false
  return (
    typeof value["id"] === "string" &&
    typeof value["slug"] === "string" &&
    typeof value["name"] === "string" &&
    isTenantKind(value["kind"]) &&
    isTenantStatus(value["status"]) &&
    typeof value["createdAtMs"] === "number"
  )
}

export const parseSession = (value: unknown): Session | undefined => {
  if (!isRecord(value)) return undefined
  const token = value["token"]
  const expiresAtMs = value["expiresAtMs"]
  const actor = value["actor"]
  const tenant = value["tenant"]
  if (typeof token !== "string" || token.length === 0) return undefined
  if (typeof expiresAtMs !== "number" || !Number.isFinite(expiresAtMs)) return undefined
  if (!isActor(actor) || !isTenant(tenant)) return undefined
  return { token, expiresAtMs, actor, tenant }
}

export const sessionFromLogin = (response: LoginResponse): Session | undefined => {
  if (typeof response.expiresAtMs !== "number" || !Number.isFinite(response.expiresAtMs)) {
    return undefined
  }
  if (!isActor(response.actor) || !isTenant(response.tenant)) return undefined
  return {
    token: response.token,
    expiresAtMs: response.expiresAtMs,
    actor: response.actor,
    tenant: response.tenant
  }
}

type SessionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">

export interface SessionStoreOptions {
  readonly storageKey: string
  readonly storage?: SessionStorage
  readonly now?: () => number
}

export interface SessionStore {
  readonly storageKey: string
  load(): Session | undefined
  save(session: Session): void
  clear(): void
  getToken(): string | undefined
}

const browserStorage = (): SessionStorage | undefined => {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

const safeRemove = (storage: SessionStorage, key: string): void => {
  try {
    storage.removeItem(key)
  } catch {
    return
  }
}

export const createSessionStore = (options: SessionStoreOptions): SessionStore => {
  const now = options.now ?? Date.now
  const resolveStorage = (): SessionStorage | undefined => options.storage ?? browserStorage()

  const load = (): Session | undefined => {
    const storage = resolveStorage()
    if (storage === undefined) return undefined
    let raw: string | null
    try {
      raw = storage.getItem(options.storageKey)
    } catch {
      return undefined
    }
    if (raw === null || raw.length === 0) return undefined
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      safeRemove(storage, options.storageKey)
      return undefined
    }
    const session = parseSession(parsed)
    if (session === undefined) {
      safeRemove(storage, options.storageKey)
      return undefined
    }
    if (session.expiresAtMs <= now()) {
      safeRemove(storage, options.storageKey)
      return undefined
    }
    return session
  }

  const save = (session: Session): void => {
    const storage = resolveStorage()
    if (storage === undefined) return
    try {
      storage.setItem(options.storageKey, JSON.stringify(session))
    } catch {
      return
    }
  }

  const clear = (): void => {
    const storage = resolveStorage()
    if (storage === undefined) return
    safeRemove(storage, options.storageKey)
  }

  return {
    storageKey: options.storageKey,
    load,
    save,
    clear,
    getToken: () => load()?.token
  }
}
