import { NodeServices } from "@effect/platform-node"
import { PgClient } from "@effect/sql-pg"
import { assert, it } from "@effect/vitest"
import { Effect, Layer, Redacted } from "effect"
import { SqlClient } from "effect/sql"
import { GenericContainer, Wait } from "testcontainers"
import { runPgMigrations } from "../src/infra/db/Migrations.ts"

it.live("postgres: migrations apply on an empty database and are idempotent", () =>
  Effect.gen(function*() {
    const container = yield* Effect.acquireRelease(
      Effect.promise(() =>
        new GenericContainer("postgres:16.13-alpine")
          .withEnvironment({
            POSTGRES_USER: "postgres",
            POSTGRES_PASSWORD: "postgres",
            POSTGRES_DB: "fox_mall"
          })
          .withExposedPorts(5432)
          .withWaitStrategy(
            Wait.forLogMessage("database system is ready to accept connections", 2)
          )
          .start()
      ),
      (running) => Effect.promise(() => running.stop())
    )

    const url = `postgres://postgres:postgres@127.0.0.1:${container.getMappedPort(5432)}/fox_mall`
    const PostgresLive = Layer.mergeAll(
      PgClient.layer({ url: Redacted.make(url), applicationName: "fox-mall-test" }),
      NodeServices.layer
    )

    yield* Effect.gen(function*() {
      const first = yield* runPgMigrations
      assert.deepStrictEqual(first, [[1, "baseline"], [2, "phase1_schema"], [3, "closed_loop"], [4, "merchant_ui"]])

      const second = yield* runPgMigrations
      assert.deepStrictEqual(second, [])

      const sql = yield* SqlClient.SqlClient
      const rows = yield* sql<{ readonly value: string }>`
        SELECT value FROM app_meta WHERE key = 'baseline'
      `
      assert.deepStrictEqual(rows, [{ value: "0001" }])

      const recorded = yield* sql<{ readonly name: string }>`
        SELECT name FROM effect_sql_migrations ORDER BY migration_id
      `
      assert.deepStrictEqual(recorded, [
        { name: "baseline" },
        { name: "phase1_schema" },
        { name: "closed_loop" },
        { name: "merchant_ui" }
      ])
    }).pipe(Effect.provide(PostgresLive))
  })
)
