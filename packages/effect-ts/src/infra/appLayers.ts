import { Layer } from "effect"
import { AppConfig } from "../config/AppConfig.ts"
import { CatalogLive } from "./catalog.ts"
import { ShopProfileLive, StorefrontAdminLive } from "./commerce.ts"
import { CoreReposLive, CoreServicesLive, OutboxServiceLayer } from "./core.ts"
import { DbsFromConfigLive, type PlatformDb, type TenantDb } from "./db/Database.ts"
import { FinanceLive, RefundRequestLive } from "./finance.ts"
import { IdentityLive } from "./identity.ts"
import { MerchantOpsBizLive } from "./merchantOpsBiz.ts"
import { MerchantOpsCoreLive } from "./merchantOpsCore.ts"
import { OnboardingLive } from "./onboarding.ts"
import { OrdersLive } from "./orders.ts"
import { OutboxRelayLive } from "./OutboxRelayLive.ts"
import { MockPaymentsLive } from "./payments.ts"
import { ReadinessLive } from "./ReadinessLive.ts"
import { ReconciliationLive } from "./reconciliation.ts"
import { StorefrontPromoLive } from "./storefrontPromo.ts"
import { CustomerProfileLive, PublicStorefrontLive } from "./storefrontRead.ts"
import { StorefrontCartLive, StorefrontOrderLive } from "./storefrontOrders.ts"

export const appLayersFor = <R>(dbs: Layer.Layer<PlatformDb | TenantDb, never, R>) => {
  const Core = CoreServicesLive.pipe(
    Layer.provideMerge(CoreReposLive),
    Layer.provideMerge(dbs)
  )
  const Foundation = Layer.mergeAll(
    IdentityLive,
    CatalogLive,
    MockPaymentsLive,
    ReadinessLive,
    StorefrontAdminLive,
    ShopProfileLive,
    PublicStorefrontLive,
    CustomerProfileLive,
    FinanceLive
  ).pipe(Layer.provideMerge(Core))
  const TenantAdmin = Layer.mergeAll(
    OnboardingLive,
    ReconciliationLive
  ).pipe(Layer.provideMerge(Foundation))
  const Orders = OrdersLive.pipe(Layer.provideMerge(TenantAdmin))
  const ClosedLoop = Layer.mergeAll(
    StorefrontCartLive,
    StorefrontOrderLive,
    RefundRequestLive
  ).pipe(Layer.provideMerge(Orders))
  const MerchantUi = Layer.mergeAll(
    MerchantOpsCoreLive,
    MerchantOpsBizLive,
    StorefrontPromoLive
  ).pipe(Layer.provideMerge(ClosedLoop))
  return OutboxServiceLayer.pipe(Layer.provideMerge(MerchantUi))
}

export const AppLayersLive = appLayersFor(DbsFromConfigLive)

export const AppRuntimeLive = OutboxRelayLive.pipe(
  Layer.provideMerge(AppLayersLive),
  Layer.provide(AppConfig.layer),
  Layer.orDie
)
