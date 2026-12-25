import { NodeServices } from "@effect/platform-node"
import { PgliteClient } from "@effect/sql-pglite"
import { assert, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { runPgliteMigrations } from "../src/infra/db/Migrations.ts"

const PgliteLive = Layer.mergeAll(PgliteClient.layer(), NodeServices.layer)

it.effect("pglite: migrations apply on an empty database and are idempotent", () =>
  Effect.gen(function*() {
    const first = yield* runPgliteMigrations
    assert.deepStrictEqual(first, [[1, "baseline"], [2, "phase1_schema"], [3, "closed_loop"], [4, "merchant_ui"]])

    const second = yield* runPgliteMigrations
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
  }).pipe(Effect.provide(PgliteLive))
)
