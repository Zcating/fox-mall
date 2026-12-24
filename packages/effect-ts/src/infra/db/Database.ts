import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { PgliteClient } from "@effect/sql-pglite"
import { PgClient } from "@effect/sql-pg"
import { Context, Effect, Layer } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import { AppConfig, type AppConfigService } from "../../config/AppConfig.ts"
import { PersistenceError, appErrorTags, type AppError } from "../../domain/errors.ts"
import { PlatformTx, TenantTx, type TxRunnerShape } from "../../application/ports.ts"

export const CurrentSql = Context.Reference<SqlClient.SqlClient | undefined>(
  "effect-ts/infra/CurrentSql",
  { defaultValue: () => undefined }
)

export const requireSql: Effect.Effect<SqlClient.SqlClient> = Effect.gen(function*() {
  const sql = yield* CurrentSql
  if (sql === undefined) {
    return yield* Effect.die("no active database transaction; wrap the effect in PlatformTx or TenantTx")
  }
  return sql
})

export class PlatformDb extends Context.Service<PlatformDb, { readonly sql: SqlClient.SqlClient }>()(
  "effect-ts/infra/PlatformDb"
) {}

export class TenantDb extends Context.Service<TenantDb, { readonly sql: SqlClient.SqlClient }>()(
  "effect-ts/infra/TenantDb"
) {}

const isAppError = (value: unknown): value is AppError =>
  typeof value === "object" &&
  value !== null &&
  "_tag" in value &&
  typeof value._tag === "string" &&
  appErrorTags.includes(value._tag)

const normalizeError = (error: unknown): AppError => {
  if (isAppError(error)) return error
  if (error instanceof SqlError.SqlError) return new PersistenceError({ message: error.message })
  return new PersistenceError({ message: error instanceof Error ? error.message : String(error) })
}

const mapSqlErrors = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, AppError, R> =>
  effect.pipe(Effect.catch((error) => Effect.fail(normalizeError(error))))

export const PlatformTxLive = Layer.effect(
  PlatformTx,
  Effect.gen(function*() {
    const db = yield* PlatformDb
    const run = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      db.sql
        .withTransaction(Effect.provideService(effect, CurrentSql, db.sql))
        .pipe(mapSqlErrors)
    const service: TxRunnerShape = { run }
    return PlatformTx.of(service)
  })
)

export const TenantTxLive = Layer.effect(
  TenantTx,
  Effect.gen(function*() {
    const db = yield* TenantDb
    const run = <A, E, R>(tenantId: string, effect: Effect.Effect<A, E, R>) =>
      db.sql
        .withTransaction(
          Effect.gen(function*() {
            yield* db.sql`SELECT set_config('app.tenant_id', ${tenantId}, true)`
            return yield* Effect.provideService(effect, CurrentSql, db.sql)
          })
        )
        .pipe(mapSqlErrors)
    return TenantTx.of({ run })
  })
)

const platformDbFromClient = Layer.effect(
  PlatformDb,
  Effect.map(SqlClient.SqlClient, (sql) => PlatformDb.of({ sql }))
)

const tenantDbFromClient = Layer.effect(
  TenantDb,
  Effect.map(SqlClient.SqlClient, (sql) => TenantDb.of({ sql }))
)

export const DbsFromClientLive: Layer.Layer<PlatformDb | TenantDb, never, SqlClient.SqlClient> =
  Layer.mergeAll(platformDbFromClient, tenantDbFromClient).pipe(Layer.orDie)

export const makePgDbsLive = (config: AppConfigService): Layer.Layer<PlatformDb | TenantDb> =>
  Layer.mergeAll(
    platformDbFromClient.pipe(
      Layer.provide(PgClient.layer({ url: config.databaseUrl, applicationName: "fox-mall-platform" }))
    ),
    tenantDbFromClient.pipe(
      Layer.provide(PgClient.layer({ url: config.appDatabaseUrl, applicationName: "fox-mall-tenant" }))
    )
  ).pipe(Layer.orDie)

export const PgliteDbsLive: Layer.Layer<PlatformDb | TenantDb> = Layer.mergeAll(
  platformDbFromClient,
  tenantDbFromClient
).pipe(Layer.provide(PgliteClient.layer()), Layer.orDie)

export const pgliteClientLayer = (dataDir: string) =>
  Layer.unwrap(
    Effect.sync(() => {
      mkdirSync(dirname(dataDir), { recursive: true })
      return PgliteClient.layer({ dataDir })
    })
  )

export const makePgliteDbsLive = (config: AppConfigService): Layer.Layer<PlatformDb | TenantDb> =>
  Layer.mergeAll(
    platformDbFromClient,
    tenantDbFromClient
  ).pipe(Layer.provide(pgliteClientLayer(config.pgliteDataDir)), Layer.orDie)

export const TxLive: Layer.Layer<PlatformTx | TenantTx, never, PlatformDb | TenantDb> = Layer.mergeAll(
  PlatformTxLive,
  TenantTxLive
).pipe(Layer.orDie)

export const PgDbsFromConfigLive: Layer.Layer<PlatformDb | TenantDb, never, AppConfig> = Layer.unwrap(
  Effect.map(AppConfig, (config) => makePgDbsLive(config))
)

export const PgliteDbsFromConfigLive: Layer.Layer<PlatformDb | TenantDb, never, AppConfig> =
  Layer.unwrap(
    Effect.map(AppConfig, (config) => makePgliteDbsLive(config))
  )

export const DbsFromConfigLive: Layer.Layer<PlatformDb | TenantDb, never, AppConfig> = Layer.unwrap(
  Effect.map(AppConfig, (config) =>
    config.dbDriver === "pglite" ? makePgliteDbsLive(config) : makePgDbsLive(config)
  )
)

export const makePgClientLayer = (url: AppConfigService["databaseUrl"], applicationName: string) =>
  PgClient.layer({ url, applicationName }).pipe(Layer.orDie)
