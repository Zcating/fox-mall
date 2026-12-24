import { BunRuntime, BunServices } from "@effect/platform-bun"
import { PgClient } from "@effect/sql-pg"
import { Effect, Layer } from "effect"
import { AppConfig } from "../../config/AppConfig.ts"
import { runPgMigrations } from "./Migrations.ts"

const layer = Layer.unwrap(
  Effect.map(AppConfig, (config) =>
    PgClient.layer({ url: config.databaseUrl, applicationName: "fox-mall-migrate" })
  )
).pipe(
  Layer.orDie,
  Layer.provide(AppConfig.layer),
  Layer.provideMerge(BunServices.layer)
)

const program = Effect.gen(function*() {
  const applied = yield* runPgMigrations
  yield* Effect.log(`applied migrations: ${applied.length}`)
})

program.pipe(Effect.provide(layer), BunRuntime.runMain)
