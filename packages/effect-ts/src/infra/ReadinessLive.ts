import { Effect, Layer } from "effect"
import { Readiness } from "../application/Readiness.ts"
import { PlatformDb } from "./db/Database.ts"

export const ReadinessLive = Layer.effect(
  Readiness,
  Effect.gen(function*() {
    const db = yield* PlatformDb

    const check = Effect.fn("Readiness.check")(function*() {
      yield* Effect.annotateCurrentSpan({ "db.system": "postgresql" })
      return yield* db.sql`SELECT 1 AS ok`.pipe(
        Effect.match({
          onFailure: () => ({ status: "not_ready" as const, database: false }),
          onSuccess: () => ({ status: "ready" as const, database: true })
        })
      )
    })

    return Readiness.of({ check })
  })
)
