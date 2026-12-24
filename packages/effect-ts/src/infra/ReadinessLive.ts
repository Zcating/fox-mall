import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { Readiness } from "../application/Readiness.ts"
import { DatabaseLive } from "./db/Database.ts"

export const ReadinessLive = Layer.effect(
  Readiness,
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient

    const check = Effect.fn("Readiness.check")(function*() {
      yield* Effect.annotateCurrentSpan({ "db.system": "postgresql" })
      return yield* sql<{ readonly ok: number }>`SELECT 1 AS ok`.pipe(
        Effect.match({
          onFailure: () => ({ status: "not_ready" as const, database: false }),
          onSuccess: () => ({ status: "ready" as const, database: true })
        })
      )
    })

    return Readiness.of({ check })
  })
).pipe(Layer.provide(DatabaseLive))
