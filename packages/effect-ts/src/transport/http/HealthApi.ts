import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { LivenessReport, ReadinessReport } from "../../domain/Health.ts"

export class ServiceUnavailable extends Schema.TaggedError<ServiceUnavailable>()(
  "ServiceUnavailable",
  { message: Schema.String },
  { httpApiStatus: 503 }
) {}

export class HealthGroup extends HttpApiGroup.make("health")
  .add(
    HttpApiEndpoint.get("live", "/live", { success: LivenessReport }),
    HttpApiEndpoint.get("ready", "/ready", {
      success: ReadinessReport,
      error: ServiceUnavailable
    })
  )
  .prefix("/health")
  .annotateMerge(
    OpenApi.annotations({
      title: "Health",
      description: "Liveness and readiness probes"
    })
  )
  {}
