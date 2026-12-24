import { afterAll, assert, describe, it, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { HttpApiTest } from "effect/http-api"
import { Readiness } from "../src/application/Readiness.ts"
import { appLayersFor } from "../src/infra/appLayers.ts"
import { Api } from "../src/transport/http/Api.ts"
import { HttpApiLive } from "../src/transport/http/HttpApp.ts"
import { HealthHandlers } from "../src/transport/http/handlers/HealthHandlers.ts"
import { TestAppConfigLive, TestDbLive } from "./support/testLayers.ts"

const makeClient = HttpApiTest.groups(Api, ["health"])

const ReadinessReady = Layer.mock(Readiness, {
  check: () => Effect.succeed({ status: "ready" as const, database: true })
})

const ReadinessDown = Layer.mock(Readiness, {
  check: () => Effect.succeed({ status: "not_ready" as const, database: false })
})

layer(
  Layer.mergeAll(HealthHandlers.pipe(Layer.provide(ReadinessReady)), HttpServer.layerServices)
)("health api (ready)", (it) => {
  it.effect("live reports ok", () =>
    Effect.gen(function*() {
      const client = yield* makeClient
      const response = yield* client.health.live()
      assert.deepStrictEqual(response, { status: "ok" })
    })
  )

  it.effect("ready reports ready when the database probe succeeds", () =>
    Effect.gen(function*() {
      const client = yield* makeClient
      const response = yield* client.health.ready()
      assert.deepStrictEqual(response, { status: "ready", database: true })
    })
  )
})

layer(
  Layer.mergeAll(HealthHandlers.pipe(Layer.provide(ReadinessDown)), HttpServer.layerServices)
)("health api (not ready)", (it) => {
  it.effect("ready fails with ServiceUnavailable when the database probe fails", () =>
    Effect.gen(function*() {
      const client = yield* makeClient
      const error = yield* client.health.ready().pipe(Effect.flip)
      assert.strictEqual(error._tag, "ServiceUnavailable")
    })
  )
})

describe("http routes via web handler", () => {
  const web = HttpRouter.toWebHandler(
    HttpApiLive.pipe(
      Layer.provideMerge(appLayersFor(TestDbLive)),
      Layer.provide(TestAppConfigLive),
      Layer.provide(HttpServer.layerServices)
    ),
    { disableLogger: true }
  )

  afterAll(async () => {
    await web.dispose()
  })

  it("serves /health/live and /openapi.json", async () => {
    const live = await web.handler(new Request("http://localhost/health/live"))
    assert.strictEqual(live.status, 200)
    assert.deepStrictEqual(await live.json(), { status: "ok" })

    const ready = await web.handler(new Request("http://localhost/health/ready"))
    assert.strictEqual(ready.status, 200)
    assert.deepStrictEqual(await ready.json(), { status: "ready", database: true })

    const openapi = await web.handler(new Request("http://localhost/openapi.json"))
    assert.strictEqual(openapi.status, 200)
    const spec: unknown = await openapi.json()
    if (typeof spec !== "object" || spec === null) {
      throw new Error("openapi response is not an object")
    }
    assert.isTrue("openapi" in spec)
  })
})
