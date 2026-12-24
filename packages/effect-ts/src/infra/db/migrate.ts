import { BunRuntime, BunServices } from "@effect/platform-bun"
import { PgClient } from "@effect/sql-pg"
import { Effect } from "effect"
import { AppConfig } from "../../config/AppConfig.ts"
import { runPgMigrations, runPgliteMigrations } from "./Migrations.ts"
import { pgliteClientLayer } from "./Database.ts"

const program = Effect.gen(function*() {
  const config = yield* AppConfig
  if (config.dbDriver === "pglite") {
    const applied = yield* runPgliteMigrations.pipe(
      Effect.provide(pgliteClientLayer(config.pgliteDataDir))
    )
    yield* Effect.log(`applied pglite migrations: ${applied.length}`)
    return
  }
  const applied = yield* runPgMigrations.pipe(
    Effect.provide(
      PgClient.layer({ url: config.databaseUrl, applicationName: "fox-mall-migrate" })
    )
  )
  yield* Effect.log(`applied migrations: ${applied.length}`)
})

program.pipe(
  Effect.provide(BunServices.layer),
  Effect.provide(AppConfig.layer),
  BunRuntime.runMain
)
