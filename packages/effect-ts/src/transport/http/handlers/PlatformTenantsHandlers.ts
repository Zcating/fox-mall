import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuditService } from "../../../application/audit.ts"
import { AuthService, TenantService } from "../../../application/identity.ts"
import { Api } from "../Api.ts"
import { parseLimit } from "../query.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const PlatformTenantsHandlers = HttpApiBuilder.group(
  Api,
  "platformTenants",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const tenantService = yield* TenantService
    const audit = yield* AuditService

    return handlers.handleAll({
      createTenant: ({ request, payload }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              return yield* tenantService.provisionByPlatform(ctx, payload)
            })
          )
        )
      },
      listTenants: ({ request }) => {
        const meta = readRequestMeta(request)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              const tenants = yield* tenantService.listTenants(ctx)
              return { tenants }
            })
          )
        )
      },
      auditLogs: ({ request, query }) => {
        const meta = readRequestMeta(request)
        const limit = parseLimit(query.limit, 100, 500)
        return annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: true })
              const logs = yield* audit.listPlatform(ctx, {
                tenantId: query.tenantId ?? undefined,
                action: query.action ?? undefined,
                limit
              })
              return { logs }
            })
          )
        )
      }
    })
  })
)
