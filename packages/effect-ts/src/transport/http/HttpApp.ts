import { BunHttpServer } from "@effect/platform-bun"
import { Duration, Effect, Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Api, HealthHandlers } from "./HealthApi.ts"

export const HttpApiLive = HttpApiBuilder.layer(Api, {
  openapiPath: "/openapi.json"
}).pipe(Layer.provide(HealthHandlers))

export const ListeningLogLive = Layer.effectDiscard(
  Effect.gen(function*() {
    const server = yield* HttpServer.HttpServer
    yield* Effect.log(`fox-mall HTTP server listening on ${HttpServer.formatAddress(server.address)}`)
    yield* Effect.addFinalizer(() => Effect.log("fox-mall HTTP server stopped"))
  })
)

export const makeHttpServerLayer = (options: {
  readonly host: string
  readonly port: number
}) => {
  const serverLayer = BunHttpServer.layer({
    hostname: options.host,
    port: options.port,
    gracefulShutdownTimeout: Duration.seconds(10)
  })

  return Layer.mergeAll(HttpRouter.serve(HttpApiLive), ListeningLogLive).pipe(
    Layer.provide(serverLayer)
  )
}
