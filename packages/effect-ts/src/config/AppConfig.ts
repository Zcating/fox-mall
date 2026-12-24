import { Config, Context, Effect, Layer, Redacted } from "effect"

export type MerchantOfRecord = "platform" | "merchant"

export interface AppConfigService {
  readonly server: {
    readonly host: string
    readonly port: number
  }
  readonly databaseUrl: Redacted.Redacted<string>
  readonly appDatabaseUrl: Redacted.Redacted<string>
  readonly paymentProvider: string
  readonly paymentWebhookSecret: Redacted.Redacted<string>
  readonly sessionSecret: Redacted.Redacted<string>
  readonly sessionTtlSeconds: number
  readonly merchantOfRecord: MerchantOfRecord
  readonly outboxPollMs: number
  readonly otelEndpoint: string | undefined
  readonly logFormat: "json" | "pretty"
}

export class AppConfig extends Context.Service<AppConfig, AppConfigService>()(
  "effect-ts/config/AppConfig"
) {
  static readonly layer = Layer.effect(
    AppConfig,
    Effect.gen(function*() {
      const host = yield* Config.String("HOST").pipe(Config.withDefault("0.0.0.0"))
      const port = yield* Config.Port("PORT").pipe(Config.withDefault(8080))
      const databaseUrl = yield* Config.Redacted("DATABASE_URL")
      const appDatabaseUrl = yield* Config.Redacted("APP_DATABASE_URL").pipe(
        Config.withDefault(databaseUrl)
      )
      const paymentProvider = yield* Config.String("PAYMENT_PROVIDER").pipe(
        Config.withDefault("mock")
      )
      const paymentWebhookSecret = yield* Config.Redacted("PAYMENT_WEBHOOK_SECRET").pipe(
        Config.withDefault(Redacted.make("mock-webhook-secret"))
      )
      const sessionSecret = yield* Config.Redacted("SESSION_SECRET").pipe(
        Config.withDefault(Redacted.make("dev-session-secret-change-me"))
      )
      const sessionTtlSeconds = yield* Config.Number("SESSION_TTL_SECONDS").pipe(
        Config.withDefault(86400)
      )
      const merchantOfRecord = yield* Config.Literals(
        ["platform", "merchant"],
        "MERCHANT_OF_RECORD"
      ).pipe(Config.withDefault("platform"))
      const outboxPollMs = yield* Config.Number("OUTBOX_POLL_MS").pipe(
        Config.withDefault(50)
      )
      const otelEndpoint = yield* Config.String("OTEL_EXPORTER_OTLP_ENDPOINT").pipe(
        Config.withDefault("")
      )
      const logFormat = yield* Config.Literals(["json", "pretty"], "LOG_FORMAT").pipe(
        Config.withDefault("json")
      )

      return AppConfig.of({
        server: { host, port },
        databaseUrl,
        appDatabaseUrl,
        paymentProvider,
        paymentWebhookSecret,
        sessionSecret,
        sessionTtlSeconds,
        merchantOfRecord,
        outboxPollMs,
        otelEndpoint: otelEndpoint.length > 0 ? otelEndpoint : undefined,
        logFormat
      })
    })
  )
}
