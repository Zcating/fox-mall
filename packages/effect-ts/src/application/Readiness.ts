import { Context, type Effect } from "effect"
import type { ReadinessReport } from "../domain/Health.ts"

export class Readiness extends Context.Service<Readiness, {
  check(): Effect.Effect<ReadinessReport>
}>()("effect-ts/application/Readiness") {}
