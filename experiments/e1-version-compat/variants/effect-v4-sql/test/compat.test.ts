import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { CreateOrderPayload, Order } from "../src/domain.ts"

describe("effect-v4-sql schemas", () => {
  it.effect("decodes a valid create-order payload", () =>
    Effect.gen(function*() {
      const payload = yield* Schema.decodeUnknownEffect(CreateOrderPayload)({
        tenantId: "t1",
        amount: 1999,
        items: [{ sku: "sku-1", qty: 2 }]
      })
      assert.strictEqual(payload.amount, 1999)
      assert.strictEqual(payload.items[0]?.sku, "sku-1")
    })
  )

  it.effect("rejects a non-integer amount", () =>
    Effect.gen(function*() {
      const result = yield* Schema.decodeUnknownEffect(CreateOrderPayload)({
        tenantId: "t1",
        amount: 1.5,
        items: []
      }).pipe(Effect.match({ onFailure: () => "invalid", onSuccess: () => "valid" }))
      assert.strictEqual(result, "invalid")
    })
  )

  it.effect("decodes an order response", () =>
    Effect.gen(function*() {
      const order = yield* Schema.decodeUnknownEffect(Order)({
        id: "o1",
        tenantId: "t1",
        amount: 100,
        items: [],
        createdAt: "2026-12-24 00:00:00+00"
      })
      assert.strictEqual(order.id, "o1")
    })
  )
})
