import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { CatalogService } from "../../../application/catalog.ts"
import { TenantResolver } from "../../../application/identity.ts"
import { Api } from "../Api.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const CatalogHandlers = HttpApiBuilder.group(
  Api,
  "catalog",
  Effect.fn(function*(handlers) {
    const catalog = yield* CatalogService
    const resolver = yield* TenantResolver

    return handlers.handleAll({
      listPublicProducts: ({ request }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const tenant = yield* resolver.resolveActive(meta.tenantSlug, meta.host)
                const products = yield* Effect.annotateLogs(
                  catalog.listPublicProducts({ tenantId: tenant.id, requestId: meta.requestId }),
                  { tenant_id: tenant.id }
                )
                return { products }
              })
            )
          )
        }),
      getPublicProduct: ({ request, params }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const tenant = yield* resolver.resolveActive(meta.tenantSlug, meta.host)
                return yield* Effect.annotateLogs(
                  catalog.getPublicProduct(
                    { tenantId: tenant.id, requestId: meta.requestId },
                    params.id
                  ),
                  { tenant_id: tenant.id }
                )
              })
            )
          )
        })
    })
  })
)
