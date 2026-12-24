import { Config, Context, Effect, Layer, type Redacted } from "effect"

export type MerchantOfRecord = "platform" | "merchant"

export interface AppConfigService {
  readonly server: {
    readonly host: string
    readonly port: number
  }
  readonly databaseUrl: Redacted.Redacted<string>
  readonly paymentProvider: string
  readonly merchantOfRecord: MerchantOfRecord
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
      const paymentProvider = yield* Config.String("PAYMENT_PROVIDER").pipe(
        Config.withDefault("mock")
      )
      const merchantOfRecord = yield* Config.Literals(
        ["platform", "merchant"],
        "MERCHANT_OF_RECORD"
      ).pipe(Config.withDefault("platform"))

      return AppConfig.of({
        server: { host, port },
        databaseUrl,
        paymentProvider,
        merchantOfRecord
      })
    })
  )
}
