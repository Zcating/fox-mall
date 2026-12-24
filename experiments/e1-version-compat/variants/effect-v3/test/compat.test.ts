import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { CreateOrderPayload } from "../src/domain.ts"

describe("effect-v3 schemas", () => {
  it.effect("decodes a valid create-order payload", () =>
    Effect.gen(function*() {
      const payload = yield* Schema.decodeUnknown(CreateOrderPayload)({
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
      const result = yield* Schema.decodeUnknown(CreateOrderPayload)({
        tenantId: "t1",
        amount: 1.5,
        items: []
      }).pipe(Effect.match({ onFailure: () => "invalid", onSuccess: () => "valid" }))
      assert.strictEqual(result, "invalid")
    })
  )
})
