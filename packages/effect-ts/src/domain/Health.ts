import { Schema } from "effect"

export const LivenessReport = Schema.Struct({
  status: Schema.Literal("ok")
})
export type LivenessReport = typeof LivenessReport.Type

export const ReadinessStatus = Schema.Literals(["ready", "not_ready"])
export type ReadinessStatus = typeof ReadinessStatus.Type

export const ReadinessReport = Schema.Struct({
  status: ReadinessStatus,
  database: Schema.Boolean
})
export type ReadinessReport = typeof ReadinessReport.Type
