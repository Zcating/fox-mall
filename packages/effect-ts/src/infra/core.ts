import { Layer } from "effect"
import { AuditServiceLive } from "../application/audit.ts"
import { ConfigServiceLive } from "../application/configService.ts"
import { LedgerServiceLive } from "../application/ledgerService.ts"
import { OutboxServiceLive } from "../application/outboxService.ts"
import { TxLive } from "./db/Database.ts"
import {
  AuditRepoLive,
  ChannelRepoLive,
  LedgerRepoLive,
  OutboxRepoLive,
  SettingsRepoLive
} from "./repos/core.ts"

export const CoreReposLive = Layer.mergeAll(
  SettingsRepoLive,
  AuditRepoLive,
  OutboxRepoLive,
  LedgerRepoLive,
  ChannelRepoLive,
  TxLive
)

export const CoreServicesLive = Layer.mergeAll(
  AuditServiceLive,
  ConfigServiceLive.pipe(Layer.provide(AuditServiceLive)),
  LedgerServiceLive
)

export const OutboxServiceLayer = OutboxServiceLive.pipe(Layer.provide(AuditServiceLive))
