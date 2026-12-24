import { createHash } from "node:crypto"
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { PgClient } from "@effect/sql-pg"
import { Clock, Effect } from "effect"
import { SqlClient } from "effect/sql"
import { AppConfig, type AppConfigService } from "../src/config/AppConfig.ts"
import { defaultSettingEntries } from "../src/domain/config.ts"
import { runPgMigrations, runPgliteMigrations } from "../src/infra/db/Migrations.ts"
import { pgliteClientLayer } from "../src/infra/db/Database.ts"

const hashPassword = (password: string): string =>
  createHash("sha256").update(password).digest("hex")

interface SeedUser {
  readonly userId: string
  readonly identityId: string
  readonly subject: string
  readonly username: string
  readonly email: string
  readonly name: string
  readonly rolesJson: string
  readonly password: string
}

const seedUsers: ReadonlyArray<SeedUser> = [
  {
    userId: "platform-admin-user",
    identityId: "idp-platform-admin",
    subject: "sub_platform_admin",
    username: "platform-admin@foxmall.test",
    email: "platform-admin@foxmall.test",
    name: "Platform Admin",
    rolesJson: '["platform_admin"]',
    password: "platform-admin-pass"
  },
  {
    userId: "platform-support-user",
    identityId: "idp-platform-support",
    subject: "sub_platform_support",
    username: "platform-support@foxmall.test",
    email: "platform-support@foxmall.test",
    name: "Platform Support",
    rolesJson: '["platform_support"]',
    password: "platform-support-pass"
  }
]

const seedData = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  const nowMs = yield* Clock.currentTimeMillis

  yield* sql`
    INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
    VALUES ('platform', 'platform', 'fox-mall Platform', 'platform', 'active', NULL, ${nowMs}, ${nowMs})
    ON CONFLICT (id) DO NOTHING
  `

  for (const user of seedUsers) {
    yield* sql`
      INSERT INTO users (id, tenant_id, subject, email, name, roles, created_at_ms)
      VALUES (
        ${user.userId}, 'platform', ${user.subject}, ${user.email}, ${user.name},
        ${user.rolesJson}::jsonb, ${nowMs}
      )
      ON CONFLICT (id) DO NOTHING
    `
    yield* sql`
      INSERT INTO mock_idp_identities (
        id, tenant_id, username, password_hash, subject, email, name, roles, created_at_ms
      ) VALUES (
        ${user.identityId}, 'platform', ${user.username}, ${hashPassword(user.password)},
        ${user.subject}, ${user.email}, ${user.name}, ${user.rolesJson}::jsonb, ${nowMs}
      )
      ON CONFLICT (id) DO NOTHING
    `
  }

  const settings = defaultSettingEntries()
  for (const entry of settings) {
    yield* sql`
      INSERT INTO platform_settings (key, value, updated_at_ms, updated_by)
      VALUES (${entry.key}, ${JSON.stringify(entry.value)}::jsonb, ${nowMs}, 'seed')
      ON CONFLICT (key) DO NOTHING
    `
  }

  yield* sql`
    INSERT INTO shop_profiles (tenant_id, display_name, logo_url, announcement, updated_by, created_at_ms, updated_at_ms)
    SELECT id, name, NULL, NULL, 'seed', created_at_ms, updated_at_ms
    FROM tenants
    WHERE kind = 'merchant'
    ON CONFLICT (tenant_id) DO NOTHING
  `

  return settings.length
})

const logSeed = (settingsCount: number, appliedCount: number) =>
  Effect.log(
    `seed: platform tenant + admin + support + ${settingsCount} settings ready (migrations applied: ${appliedCount})`
  )

const seedPglite = (config: AppConfigService) =>
  Effect.gen(function*() {
    const applied = yield* runPgliteMigrations
    const settingsCount = yield* seedData
    yield* logSeed(settingsCount, applied.length)
  }).pipe(Effect.provide(pgliteClientLayer(config.pgliteDataDir)))

const seedPostgres = (config: AppConfigService) =>
  Effect.gen(function*() {
    const applied = yield* runPgMigrations
    const settingsCount = yield* seedData
    yield* logSeed(settingsCount, applied.length)
  }).pipe(
    Effect.provide(
      PgClient.layer({ url: config.databaseUrl, applicationName: "fox-mall-seed" })
    )
  )

const program = Effect.gen(function*() {
  const config = yield* AppConfig
  if (config.dbDriver === "pglite") {
    return yield* seedPglite(config)
  }
  return yield* seedPostgres(config)
}).pipe(
  Effect.provide(BunServices.layer),
  Effect.provide(AppConfig.layer)
)

program.pipe(BunRuntime.runMain)
