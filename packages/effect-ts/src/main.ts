import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { AppConfig } from "./config/AppConfig.ts"
import { makePgClientLayer } from "./infra/db/Database.ts"
import { runPgMigrations } from "./infra/db/Migrations.ts"
import { AppLive } from "./transport/http/ServerApp.ts"

const MigrationSqlLive = Layer.unwrap(
  Effect.map(AppConfig, (config) => makePgClientLayer(config.databaseUrl, "fox-mall-migrate"))
).pipe(Layer.provide(AppConfig.layer))

const program = Effect.gen(function*() {
  const applied = yield* runPgMigrations
  yield* Effect.log(`applied migrations: ${applied.length}`)
  return yield* Layer.launch(AppLive)
}).pipe(
  Effect.provide(MigrationSqlLive),
  Effect.provide(BunServices.layer)
)

program.pipe(BunRuntime.runMain)
