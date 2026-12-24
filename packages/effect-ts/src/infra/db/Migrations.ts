import { PgMigrator } from "@effect/sql-pg"
import { PgliteMigrator } from "@effect/sql-pglite"
import { fileURLToPath } from "node:url"

export const migrationsDirectory = fileURLToPath(
  new URL("../../../migrations", import.meta.url)
)

export const pgLoader = PgMigrator.fromFileSystem(migrationsDirectory)
export const pgliteLoader = PgliteMigrator.fromFileSystem(migrationsDirectory)

export const pgMigrationsLayer = PgMigrator.layer({ loader: pgLoader })
export const pgliteMigrationsLayer = PgliteMigrator.layer({ loader: pgliteLoader })
export const runPgMigrations = PgMigrator.run({ loader: pgLoader })
export const runPgliteMigrations = PgliteMigrator.run({ loader: pgliteLoader })
