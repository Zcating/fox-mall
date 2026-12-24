import { Layer } from "effect"
import { DatabaseLive } from "./db/Database.ts"
import { LedgerRepositoryLive } from "./repository/LedgerRepository.ts"
import { OutboxRepositoryLive } from "./repository/OutboxRepository.ts"
import { PaymentRepositoryLive } from "./repository/PaymentRepository.ts"
import { OutboxRelayLive } from "./service/OutboxRelay.ts"
import { PaymentServiceLive } from "./service/PaymentService.ts"
import { ShipmentProviderLive } from "./service/ShipmentProvider.ts"
import { SignatureVerifierLive } from "./service/SignatureVerifier.ts"

export interface AppOptions {
  readonly callbackSecret: string
  readonly commissionBps: number
}

const RepositoriesLive = Layer.mergeAll(
  PaymentRepositoryLive,
  LedgerRepositoryLive,
  OutboxRepositoryLive
).pipe(Layer.provide(DatabaseLive))

export const AppLive = (options: AppOptions) => {
  const BaseLive = Layer.mergeAll(RepositoriesLive, SignatureVerifierLive(options.callbackSecret))
  const ProviderStage = ShipmentProviderLive.pipe(Layer.provideMerge(BaseLive))
  const RelayStage = OutboxRelayLive.pipe(Layer.provideMerge(ProviderStage))
  return PaymentServiceLive({ commissionBps: options.commissionBps }).pipe(Layer.provideMerge(RelayStage))
}
