import { NodeServices } from "@effect/platform-node"
import { PgliteClient } from "@effect/sql-pglite"
import { Layer, Redacted } from "effect"
import { AppConfig } from "../../src/config/AppConfig.ts"
import { DbsFromClientLive } from "../../src/infra/db/Database.ts"
import { pgliteMigrationsLayer } from "../../src/infra/db/Migrations.ts"
import { CoreReposLive, CoreServicesLive } from "../../src/infra/core.ts"

export const TestAppConfigLive = Layer.succeed(
  AppConfig,
  AppConfig.of({
    server: { host: "127.0.0.1", port: 0 },
    databaseUrl: Redacted.make("postgres://postgres:postgres@127.0.0.1:5432/fox_mall"),
    appDatabaseUrl: Redacted.make("postgres://app_user:app_user@127.0.0.1:5432/fox_mall"),
    dbDriver: "postgres",
    pgliteDataDir: ".data/test-pglite",
    paymentProvider: "mock",
    paymentWebhookSecret: Redacted.make("mock-webhook-secret"),
    sessionSecret: Redacted.make("test-session-secret"),
    sessionTtlSeconds: 3600,
    merchantOfRecord: "platform",
    outboxPollMs: 50,
    otelEndpoint: undefined,
    logFormat: "json"
  })
)

export const TestDbLive = DbsFromClientLive.pipe(
  Layer.provideMerge(
    pgliteMigrationsLayer.pipe(
      Layer.provideMerge(PgliteClient.layer()),
      Layer.provide(NodeServices.layer)
    )
  ),
  Layer.orDie
)

export const TestCoreBaseLive = CoreReposLive.pipe(
  Layer.provideMerge(TestDbLive),
  Layer.orDie
)

export const TestCoreLive = CoreServicesLive.pipe(
  Layer.provideMerge(TestCoreBaseLive),
  Layer.orDie
)
