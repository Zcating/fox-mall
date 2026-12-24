import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { AppConfig } from "../../config/AppConfig.ts"
import { PgSqlLive } from "./Database.ts"
import { runPgMigrations } from "./Migrations.ts"

const layer = PgSqlLive.pipe(
  Layer.provide(AppConfig.layer),
  Layer.provideMerge(BunServices.layer)
)

const program = Effect.gen(function*() {
  const applied = yield* runPgMigrations
  yield* Effect.log(`applied migrations: ${applied.length}`)
})

program.pipe(Effect.provide(layer), BunRuntime.runMain)
