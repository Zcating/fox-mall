import { Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { Api } from "../src/api.ts"

const program = Effect.gen(function*() {
  const client = yield* HttpApiClient.make(Api, { baseUrl: process.env.BASE_URL })
  const created = yield* client.orders.create({
    payload: { tenantId: "typed-client", amount: 500, items: [{ sku: "sku-1", qty: 1 }] }
  })
  const got = yield* client.orders.get({ params: { id: created.id } })
  const list = yield* client.orders.listByTenant({ params: { tenantId: "typed-client" } })
  return {
    ok: got.id === created.id && got.amount === 500,
    listed: list.orders.some((order) => order.id === created.id),
    created
  }
})

program.pipe(Effect.provide(FetchHttpClient.layer), Effect.runPromise).then(
  (result) => {
    process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(0))
  },
  (error) => {
    process.stderr.write(`${String(error)}\n`, () => process.exit(1))
  }
)
