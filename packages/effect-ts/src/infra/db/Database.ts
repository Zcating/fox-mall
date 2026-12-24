import { PgClient } from "@effect/sql-pg"
import { Effect, Layer } from "effect"
import { AppConfig } from "../../config/AppConfig.ts"
import { pgMigrationsLayer } from "./Migrations.ts"

export const PgSqlLive = Layer.unwrap(
  Effect.map(AppConfig, (config) =>
    PgClient.layer({
      url: config.databaseUrl,
      applicationName: "fox-mall"
    })
  )
)

export const DatabaseLive = pgMigrationsLayer.pipe(Layer.provideMerge(PgSqlLive))
