import { BunHttpServer } from "@effect/platform-bun"
import { Duration, Effect, Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "./Api.ts"
import { AuthHandlers } from "./handlers/AuthHandlers.ts"
import { CartHandlers } from "./handlers/CartHandlers.ts"
import { CatalogHandlers } from "./handlers/CatalogHandlers.ts"
import { ConfigHandlers } from "./handlers/ConfigHandlers.ts"
import { HealthHandlers } from "./handlers/HealthHandlers.ts"
import { MerchantCatalogHandlers } from "./handlers/MerchantCatalogHandlers.ts"
import { OnboardingHandlers } from "./handlers/OnboardingHandlers.ts"
import { OrdersHandlers } from "./handlers/OrdersHandlers.ts"
import { PaymentsHandlers } from "./handlers/PaymentsHandlers.ts"
import { PlatformMerchantsHandlers } from "./handlers/PlatformMerchantsHandlers.ts"
import { PlatformTenantsHandlers } from "./handlers/PlatformTenantsHandlers.ts"
import { ReconciliationHandlers } from "./handlers/ReconciliationHandlers.ts"

const AllHandlersLive = Layer.mergeAll(
  HealthHandlers,
  AuthHandlers,
  PlatformTenantsHandlers,
  OnboardingHandlers,
  PlatformMerchantsHandlers,
  ConfigHandlers,
  CatalogHandlers,
  MerchantCatalogHandlers,
  CartHandlers,
  OrdersHandlers,
  PaymentsHandlers,
  ReconciliationHandlers
)

export const HttpApiLive = HttpApiBuilder.layer(Api, {
  openapiPath: "/openapi.json"
}).pipe(Layer.provide(AllHandlersLive))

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
