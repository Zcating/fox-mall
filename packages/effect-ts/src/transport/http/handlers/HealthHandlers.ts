import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Readiness } from "../../../application/Readiness.ts"
import { Api } from "../Api.ts"
import { ServiceUnavailable } from "../HealthApi.ts"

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
