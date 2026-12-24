import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { ShopProfileService } from "../../../application/commerce.ts"
import { RefundRequestService } from "../../../application/finance.ts"
import type { RefundRequestStatus } from "../../../domain/commerce.ts"
import type { AppError } from "../../../domain/errors.ts"
import type { RequestContext } from "../../../domain/identity.ts"
import { Api } from "../Api.ts"
import type { ApiError } from "../errors.ts"
import { parseEnumFilter } from "../query.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

const refundStatuses: ReadonlyArray<RefundRequestStatus> = ["pending", "approved", "rejected"]

export const MerchantStorefrontHandlers = HttpApiBuilder.group(
  Api,
  "merchantStorefront",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const shop = yield* ShopProfileService
    const refundRequests = yield* RefundRequestService

    const run = <A, E extends AppError | ApiError>(
      request: Parameters<typeof readRequestMeta>[0],
      effect: (ctx: RequestContext) => Effect.Effect<A, E>
    ) =>
      Effect.gen(function*() {
        const meta = readRequestMeta(request)
        return yield* annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              return yield* effect(ctx)
            })
          )
        )
      })

    return handlers.handleAll({
      getShopProfile: ({ request }) => run(request, (ctx) => shop.getMerchantProfile(ctx)),
      updateShopProfile: ({ request, payload }) =>
        run(request, (ctx) => shop.updateMerchantProfile(ctx, payload)),
      listRefundRequests: ({ request, query }) =>
        run(request, (ctx) =>
          Effect.gen(function*() {
            const status = yield* parseEnumFilter(query.status, refundStatuses, "status")
            const limit = Math.min(Math.max(Number(query.limit ?? "50") || 50, 1), 100)
            const items = yield* refundRequests.listMerchant(ctx, { status, limit })
            return { refundRequests: [...items] }
          })
        ),
      getRefundRequest: ({ request, params }) =>
        run(request, (ctx) => refundRequests.getMerchant(ctx, params.id)),
      approveRefundRequest: ({ request, params, payload }) =>
        run(request, (ctx) => refundRequests.approve(ctx, params.id, payload)),
      rejectRefundRequest: ({ request, params, payload }) =>
        run(request, (ctx) => refundRequests.reject(ctx, params.id, payload))
    })
  })
)
