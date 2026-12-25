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
import { MerchantFinanceHandlers } from "./handlers/MerchantFinanceHandlers.ts"
import { MerchantOpsBizHandlers } from "./handlers/MerchantOpsBizHandlers.ts"
import { MerchantOpsCoreHandlers } from "./handlers/MerchantOpsCoreHandlers.ts"
import { MerchantStorefrontHandlers } from "./handlers/MerchantStorefrontHandlers.ts"
import { OnboardingHandlers } from "./handlers/OnboardingHandlers.ts"
import { OrdersHandlers } from "./handlers/OrdersHandlers.ts"
import { PaymentsHandlers } from "./handlers/PaymentsHandlers.ts"
import { PlatformContentHandlers } from "./handlers/PlatformContentHandlers.ts"
import { PlatformFinanceHandlers } from "./handlers/PlatformFinanceHandlers.ts"
import { PlatformMerchantsHandlers } from "./handlers/PlatformMerchantsHandlers.ts"
import { PlatformTenantsHandlers } from "./handlers/PlatformTenantsHandlers.ts"
import { ReconciliationHandlers } from "./handlers/ReconciliationHandlers.ts"
import {
  CustomerHandlers,
  StorefrontAuthHandlers,
  StorefrontHandlers,
  StorefrontPromoHandlers
} from "./handlers/StorefrontHandlers.ts"

const AllHandlersLive = Layer.mergeAll(
  HealthHandlers,
  AuthHandlers,
  StorefrontAuthHandlers,
  StorefrontHandlers,
  CustomerHandlers,
  StorefrontPromoHandlers,
  PlatformTenantsHandlers,
  OnboardingHandlers,
  PlatformMerchantsHandlers,
  ConfigHandlers,
  CatalogHandlers,
  MerchantCatalogHandlers,
  MerchantStorefrontHandlers,
  MerchantFinanceHandlers,
  CartHandlers,
  OrdersHandlers,
  PaymentsHandlers,
  ReconciliationHandlers,
  PlatformContentHandlers,
  PlatformFinanceHandlers,
  MerchantOpsCoreHandlers,
  MerchantOpsBizHandlers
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
