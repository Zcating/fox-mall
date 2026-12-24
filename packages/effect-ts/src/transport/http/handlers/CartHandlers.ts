import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { CartService } from "../../../application/orders.ts"
import { Api } from "../Api.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const CartHandlers = HttpApiBuilder.group(
  Api,
  "cart",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const cart = yield* CartService

    const current = handlers.handle("current", ({ request }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        undefined,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            return yield* cart.getOrCreateCart(ctx)
          })
        )
      )
    })

    const get = current.handle("get", ({ request, params }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        undefined,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            return yield* cart.getCart(ctx, params.cartId)
          })
        )
      )
    })

    const addItem = get.handle("addItem", ({ request, params, payload }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        undefined,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            return yield* cart.addItem(ctx, params.cartId, payload)
          })
        )
      )
    })

    return addItem.handle("checkout", ({ request, params, payload }) => {
      const meta = readRequestMeta(request)
      return annotateRequest(
        meta,
        undefined,
        undefined,
        handleApi(
          Effect.gen(function*() {
            const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
            const order = yield* cart.checkout(ctx, params.cartId, payload)
            yield* Effect.annotateLogs(Effect.void, { order_id: order.id, tenant_id: ctx.tenant.id })
            return order
          })
        )
      )
    })
  })
)
