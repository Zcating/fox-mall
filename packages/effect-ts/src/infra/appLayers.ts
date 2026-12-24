import { Layer } from "effect"
import { AppConfig } from "../config/AppConfig.ts"
import { CatalogLive } from "./catalog.ts"
import { CoreReposLive, CoreServicesLive, OutboxServiceLayer } from "./core.ts"
import { PgDbsFromConfigLive, type PlatformDb, type TenantDb } from "./db/Database.ts"
import { IdentityLive } from "./identity.ts"
import { OnboardingLive } from "./onboarding.ts"
import { OrdersLive } from "./orders.ts"
import { OutboxRelayLive } from "./OutboxRelayLive.ts"
import { MockPaymentsLive } from "./payments.ts"
import { ReadinessLive } from "./ReadinessLive.ts"
import { ReconciliationLive } from "./reconciliation.ts"

export const appLayersFor = <R>(dbs: Layer.Layer<PlatformDb | TenantDb, never, R>) => {
  const Core = CoreServicesLive.pipe(
    Layer.provideMerge(CoreReposLive),
    Layer.provideMerge(dbs)
  )
  const Foundation = Layer.mergeAll(
    IdentityLive,
    CatalogLive,
    MockPaymentsLive,
    ReadinessLive
  ).pipe(Layer.provideMerge(Core))
  const TenantAdmin = Layer.mergeAll(
    OnboardingLive,
    ReconciliationLive
  ).pipe(Layer.provideMerge(Foundation))
  const Orders = OrdersLive.pipe(Layer.provideMerge(TenantAdmin))
  return OutboxServiceLayer.pipe(Layer.provideMerge(Orders))
}

export const AppLayersLive = appLayersFor(PgDbsFromConfigLive)

export const AppRuntimeLive = OutboxRelayLive.pipe(
  Layer.provideMerge(AppLayersLive),
  Layer.provide(AppConfig.layer),
  Layer.orDie
)
