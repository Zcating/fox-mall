import { Layer } from "effect"
import { ReconciliationServiceLive } from "../application/reconciliationService.ts"
import { ReconciliationReposLive } from "./repos/reconciliation.ts"

export const ReconciliationLive = ReconciliationServiceLive.pipe(
  Layer.provide(ReconciliationReposLive)
)
