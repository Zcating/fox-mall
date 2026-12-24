import { Effect, Schema } from "effect"
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { Readiness } from "../../application/Readiness.ts"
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

export class Api extends HttpApi.make("fox-mall-api")
  .add(HealthGroup)
  .annotateMerge(
    OpenApi.annotations({
      title: "fox-mall API",
      version: "0.0.0"
    })
  )
{}

export const HealthHandlers = HttpApiBuilder.group(
  Api,
  "health",
  Effect.fn(function*(handlers) {
    const readiness = yield* Readiness

    return handlers.handleAll({
      live: () => Effect.succeed({ status: "ok" as const }),
      ready: () =>
        readiness.check().pipe(
          Effect.flatMap((report) =>
            report.status === "ready"
              ? Effect.succeed(report)
              : Effect.fail(new ServiceUnavailable({ message: "database is not ready" }))
          )
        )
    })
  })
)
