import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { CreateOrderPayload } from "../src/domain.ts"

describe("effect-v4-drizzle schemas", () => {
  it.effect("decodes a valid create-order payload", () =>
    Effect.gen(function*() {
      const payload = yield* Schema.decodeUnknownEffect(CreateOrderPayload)({
        tenantId: "t1",
        amount: 1999,
        items: [{ sku: "sku-1", qty: 2 }]
      })
      assert.strictEqual(payload.amount, 1999)
    })
  )
})
