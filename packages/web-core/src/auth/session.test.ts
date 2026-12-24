import { expect, test } from "bun:test"
import type { LoginResponse } from "../api/types"
import { createSessionStore, parseSession, sessionFromLogin, type Session } from "./session"

const fakeStorage = () => {
  const data = new Map<string, string>()
  return {
    data,
    storage: {
      getItem: (key: string): string | null => data.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        data.set(key, value)
      },
      removeItem: (key: string): void => {
        data.delete(key)
      }
    }
  }
}

const loginResponse: LoginResponse = {
  token: "token-abc",
  expiresAtMs: 2_000_000,
  actor: {
    userId: "u1",
    tenantId: "t1",
    email: "merchant@example.test",
    name: "Merchant Admin",
    roles: ["merchant_admin"]
  },
  tenant: {
    id: "t1",
    slug: "shop-one",
    name: "Shop One",
    kind: "merchant",
    status: "active",
    createdAtMs: 1000
  }
}

const makeSession = (): Session => ({
  token: "token-abc",
  expiresAtMs: 2_000_000,
  actor: loginResponse.actor,
  tenant: loginResponse.tenant
})

test("sessionFromLogin accepts a complete login response", () => {
  const session = sessionFromLogin(loginResponse)
  expect(session?.token).toBe("token-abc")
  expect(session?.tenant.slug).toBe("shop-one")
})

test("sessionFromLogin rejects non-finite expiry values", () => {
  const broken: LoginResponse = { ...loginResponse, expiresAtMs: "Infinity" }
  expect(sessionFromLogin(broken)).toBeUndefined()
})

test("parseSession rejects malformed payloads", () => {
  expect(parseSession(undefined)).toBeUndefined()
  expect(parseSession({ token: "t" })).toBeUndefined()
  expect(parseSession({ ...makeSession(), actor: { ...makeSession().actor, roles: ["root"] } })).toBeUndefined()
  expect(parseSession({ ...makeSession(), tenant: { ...makeSession().tenant, kind: "other" } })).toBeUndefined()
  expect(parseSession(makeSession())?.token).toBe("token-abc")
})

test("session store round-trips, enforces expiry and clears invalid data", () => {
  const fake = fakeStorage()
  let now = 1_000
  const store = createSessionStore({ storageKey: "fox-mall.test", storage: fake.storage, now: () => now })

  expect(store.load()).toBeUndefined()
  store.save(makeSession())
  expect(store.getToken()).toBe("token-abc")
  expect(store.load()?.actor.email).toBe("merchant@example.test")

  now = 2_000_001
  expect(store.load()).toBeUndefined()
  expect(fake.data.has("fox-mall.test")).toBeFalse()

  fake.data.set("fox-mall.test", "{not-json")
  expect(store.load()).toBeUndefined()
  expect(fake.data.has("fox-mall.test")).toBeFalse()
})

test("store clear removes the stored session", () => {
  const fake = fakeStorage()
  const store = createSessionStore({ storageKey: "fox-mall.test", storage: fake.storage, now: () => 1 })
  store.save(makeSession())
  store.clear()
  expect(store.load()).toBeUndefined()
})
