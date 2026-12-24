import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { AppConfig, type AppConfigService } from "./config/AppConfig.ts"
import { appLayersFor } from "./infra/appLayers.ts"
import { DbsFromClientLive, makePgClientLayer, pgliteClientLayer } from "./infra/db/Database.ts"
import { pgliteMigrationsLayer, runPgMigrations } from "./infra/db/Migrations.ts"
import { OutboxRelayLive } from "./infra/OutboxRelayLive.ts"
import { makeHttpServerLayer } from "./transport/http/HttpApp.ts"
import { AppLive } from "./transport/http/ServerApp.ts"

const makePgliteAppLive = (config: AppConfigService) => {
  const clientLive = pgliteClientLayer(config.pgliteDataDir)
  const dbWithMigrations = Layer.mergeAll(
    DbsFromClientLive,
    pgliteMigrationsLayer
  ).pipe(
    Layer.provide(clientLive),
    Layer.orDie
  )
  const appRuntimeLive = OutboxRelayLive.pipe(
    Layer.provideMerge(appLayersFor(dbWithMigrations)),
    Layer.provide(AppConfig.layer),
    Layer.orDie
  )
  return makeHttpServerLayer(config.server).pipe(
    Layer.provideMerge(appRuntimeLive),
    Layer.provide(BunServices.layer)
  )
}

const program = Effect.gen(function*() {
  const config = yield* AppConfig
  if (config.dbDriver === "pglite") {
    yield* Effect.log(`database: pglite at ${config.pgliteDataDir}`)
    return yield* Layer.launch(makePgliteAppLive(config))
  }
  const applied = yield* runPgMigrations.pipe(
    Effect.provide(makePgClientLayer(config.databaseUrl, "fox-mall-migrate"))
  )
  yield* Effect.log(`applied migrations: ${applied.length}`)
  return yield* Layer.launch(AppLive)
}).pipe(
  Effect.provide(BunServices.layer),
  Effect.provide(AppConfig.layer)
)

program.pipe(BunRuntime.runMain)
