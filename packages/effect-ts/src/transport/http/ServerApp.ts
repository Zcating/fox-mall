import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { AppConfig } from "../../config/AppConfig.ts"
import { ReadinessLive } from "../../infra/ReadinessLive.ts"
import { makeHttpServerLayer } from "./HttpApp.ts"

export const AppLive = Layer.unwrap(
  Effect.gen(function*() {
    const config = yield* AppConfig
    return makeHttpServerLayer(config.server).pipe(Layer.provide(ReadinessLive))
  })
).pipe(
  Layer.provide(AppConfig.layer),
  Layer.provide(BunServices.layer)
)
