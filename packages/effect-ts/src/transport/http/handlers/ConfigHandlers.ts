import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { ConfigService } from "../../../application/configService.ts"
import { AuthService } from "../../../application/identity.ts"
import { Api } from "../Api.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const ConfigHandlers = HttpApiBuilder.group(
  Api,
  "configAdmin",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const config = yield* ConfigService

    return handlers.handleAll({
      platformConfig: ({ request, query }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              const tenantId = query.tenantId ?? "platform"
              return yield* config.getConfigView(ctx, tenantId)
            })
          )
        )
      },
      setPlatformConfig: ({ request, params, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              return yield* config.setPlatformDefault(ctx, params.key, payload.value)
            })
          )
        )
      },
      merchantConfig: ({ request }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              return yield* config.getConfigView(ctx, ctx.tenant.id)
            })
          )
        )
      },
      setMerchantConfig: ({ request, params, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              return yield* config.setTenantOverride(ctx, params.key, payload.value)
            })
          )
        )
      },
      clearMerchantConfig: ({ request, params }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              return yield* config.clearTenantOverride(ctx, params.key)
            })
          )
        )
      }
    })
  })
)
