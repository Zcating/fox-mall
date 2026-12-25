import { createHash } from "node:crypto"
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { PgClient } from "@effect/sql-pg"
import { Clock, Effect } from "effect"
import { SqlClient } from "effect/sql"
import { AppConfig, type AppConfigService } from "../src/config/AppConfig.ts"
import { defaultSettingEntries } from "../src/domain/config.ts"
import { runPgMigrations, runPgliteMigrations } from "../src/infra/db/Migrations.ts"
import { pgliteClientLayer } from "../src/infra/db/Database.ts"
import { seedMerchantDemo } from "./seedMerchantDemo.ts"

const hashPassword = (password: string): string =>
  createHash("sha256").update(password).digest("hex")

const PLATFORM_TENANT_ID = "platform"
const TEST_MERCHANT_TENANT_ID = "tenant-test-merchant"

interface SeedTenant {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly kind: "platform" | "merchant"
  readonly status: "active"
}

interface SeedUser {
  readonly userId: string
  readonly identityId: string
  readonly tenantId: string
  readonly subject: string
  readonly username: string
  readonly email: string
  readonly name: string
  readonly rolesJson: string
  readonly password: string
}

const seedTenants: ReadonlyArray<SeedTenant> = [
  {
    id: PLATFORM_TENANT_ID,
    slug: "platform",
    name: "fox-mall Platform",
    kind: "platform",
    status: "active"
  },
  {
    id: TEST_MERCHANT_TENANT_ID,
    slug: "test-merchant",
    name: "测试商户",
    kind: "merchant",
    status: "active"
  }
]

const seedUsers: ReadonlyArray<SeedUser> = [
  {
    userId: "platform-admin-user",
    identityId: "idp-platform-admin",
    tenantId: PLATFORM_TENANT_ID,
    subject: "sub_platform_admin",
    username: "admin@fox.dev",
    email: "admin@fox.dev",
    name: "Platform Admin",
    rolesJson: '["platform_admin"]',
    password: "Abcd1234"
  },
  {
    userId: "platform-support-user",
    identityId: "idp-platform-support",
    tenantId: PLATFORM_TENANT_ID,
    subject: "sub_platform_support",
    username: "platform-support@foxmall.test",
    email: "platform-support@foxmall.test",
    name: "Platform Support",
    rolesJson: '["platform_support"]',
    password: "Abcd1234"
  },
  {
    userId: "test-customer-user",
    identityId: "idp-test-customer",
    tenantId: PLATFORM_TENANT_ID,
    subject: "sub_test_customer",
    username: "13800000000",
    email: "13800000000@foxmall.test",
    name: "测试消费者",
    rolesJson: '["customer"]',
    password: "Abcd1234"
  },
  {
    userId: "test-merchant-admin-user",
    identityId: "idp-test-merchant-admin",
    tenantId: TEST_MERCHANT_TENANT_ID,
    subject: "sub_test_merchant_admin",
    username: "13900000000",
    email: "13900000000@foxmall.test",
    name: "测试商户管理员",
    rolesJson: '["merchant_admin"]',
    password: "Abcd1234"
  }
]

const TEST_MERCHANT_QUALIFICATION = {
  licenseNo: "TEST-LIC-2026-0001",
  licenseType: "business",
  status: "verified",
  note: "预置测试商户资质"
} as const

const seedData = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  const nowMs = yield* Clock.currentTimeMillis

  for (const tenant of seedTenants) {
    yield* sql`
      INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
      VALUES (
        ${tenant.id}, ${tenant.slug}, ${tenant.name}, ${tenant.kind}, ${tenant.status},
        NULL, ${nowMs}, ${nowMs}
      )
      ON CONFLICT (id) DO UPDATE SET
        slug = EXCLUDED.slug,
        name = EXCLUDED.name,
        kind = EXCLUDED.kind,
        status = EXCLUDED.status,
        updated_at_ms = EXCLUDED.updated_at_ms
    `
  }

  for (const user of seedUsers) {
    yield* sql`
      INSERT INTO users (id, tenant_id, subject, email, name, roles, created_at_ms)
      VALUES (
        ${user.userId}, ${user.tenantId}, ${user.subject}, ${user.email}, ${user.name},
        ${user.rolesJson}::jsonb, ${nowMs}
      )
      ON CONFLICT (id) DO UPDATE SET
        tenant_id = EXCLUDED.tenant_id,
        subject = EXCLUDED.subject,
        email = EXCLUDED.email,
        name = EXCLUDED.name,
        roles = EXCLUDED.roles
    `
    yield* sql`
      INSERT INTO mock_idp_identities (
        id, tenant_id, username, password_hash, subject, email, name, roles, created_at_ms
      ) VALUES (
        ${user.identityId}, ${user.tenantId}, ${user.username}, ${hashPassword(user.password)},
        ${user.subject}, ${user.email}, ${user.name}, ${user.rolesJson}::jsonb, ${nowMs}
      )
      ON CONFLICT (id) DO UPDATE SET
        tenant_id = EXCLUDED.tenant_id,
        username = EXCLUDED.username,
        password_hash = EXCLUDED.password_hash,
        subject = EXCLUDED.subject,
        email = EXCLUDED.email,
        name = EXCLUDED.name,
        roles = EXCLUDED.roles
    `
  }

  yield* sql`
    INSERT INTO merchant_qualifications (
      tenant_id, license_no, license_type, status, note, updated_at_ms
    ) VALUES (
      ${TEST_MERCHANT_TENANT_ID}, ${TEST_MERCHANT_QUALIFICATION.licenseNo},
      ${TEST_MERCHANT_QUALIFICATION.licenseType}, ${TEST_MERCHANT_QUALIFICATION.status},
      ${TEST_MERCHANT_QUALIFICATION.note}, ${nowMs}
    )
    ON CONFLICT (tenant_id) DO UPDATE SET
      license_no = EXCLUDED.license_no,
      license_type = EXCLUDED.license_type,
      status = EXCLUDED.status,
      note = EXCLUDED.note,
      updated_at_ms = EXCLUDED.updated_at_ms
  `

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

  yield* sql`
    INSERT INTO shop_profiles (tenant_id, display_name, logo_url, announcement, updated_by, created_at_ms, updated_at_ms)
    VALUES (${TEST_MERCHANT_TENANT_ID}, '测试商户', NULL, NULL, 'seed', ${nowMs}, ${nowMs})
    ON CONFLICT (tenant_id) DO UPDATE SET
      display_name = EXCLUDED.display_name,
      updated_by = EXCLUDED.updated_by,
      updated_at_ms = EXCLUDED.updated_at_ms
  `

  yield* seedMerchantDemo(sql, nowMs)

  return settings.length
})

const logSeed = (settingsCount: number, appliedCount: number) =>
  Effect.log(
    `seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + ${settingsCount} settings ready (migrations applied: ${appliedCount})`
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
