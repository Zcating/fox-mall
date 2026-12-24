import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { CatalogService, InventoryService } from "../../../application/catalog.ts"
import { AuthService } from "../../../application/identity.ts"
import { Api } from "../Api.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const MerchantCatalogHandlers = HttpApiBuilder.group(
  Api,
  "merchantCatalog",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const catalog = yield* CatalogService
    const inventory = yield* InventoryService

    return handlers.handleAll({
      createWarehouse: ({ request, payload }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                return yield* catalog.createWarehouse(ctx, payload)
              })
            )
          )
        }),
      listWarehouses: ({ request }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                const warehouses = yield* catalog.listWarehouses(ctx)
                return { warehouses }
              })
            )
          )
        }),
      createProduct: ({ request, payload }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                return yield* catalog.createProduct(ctx, payload)
              })
            )
          )
        }),
      listProducts: ({ request }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                const products = yield* catalog.listMerchantProducts(ctx)
                return { products }
              })
            )
          )
        }),
      updateProduct: ({ request, params, payload }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            params.id,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                return yield* catalog.updateProduct(ctx, params.id, payload)
              })
            )
          )
        }),
      getProduct: ({ request, params }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                return yield* catalog.getMerchantProduct(ctx, params.id)
              })
            )
          )
        }),
      addSku: ({ request, params, payload }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                return yield* catalog.addSku(ctx, params.id, payload)
              })
            )
          )
        }),
      submitProduct: ({ request, params }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                return yield* catalog.submitProduct(ctx, params.id)
              })
            )
          )
        }),
      receiveStock: ({ request, payload }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                return yield* inventory.receiveStock(ctx, payload)
              })
            )
          )
        }),
      listInventory: ({ request }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                const levels = yield* inventory.listLevels(ctx)
                return { levels }
              })
            )
          )
        }),
      listMovements: ({ request, query }) =>
        Effect.gen(function*() {
          const meta = readRequestMeta(request)
          return yield* annotateRequest(
            meta,
            undefined,
            undefined,
            handleApi(
              Effect.gen(function*() {
                const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
                const movements = yield* inventory.listMovements(ctx, query.skuId)
                return { movements }
              })
            )
          )
        })
    })
  })
)
