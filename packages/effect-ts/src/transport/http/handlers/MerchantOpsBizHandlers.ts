import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { MerchantOpsBizService } from "../../../application/merchantOps.ts"
import type { AppError } from "../../../domain/errors.ts"
import type { RequestContext } from "../../../domain/identity.ts"
import { Api } from "../Api.ts"
import type { ApiError } from "../errors.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const MerchantOpsBizHandlers = HttpApiBuilder.group(
  Api,
  "merchantOpsBiz",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const biz = yield* MerchantOpsBizService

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
      getCrm: ({ request }) => run(request, (ctx) => biz.getCrm(ctx)),
      createCrmFollowup: ({ request, params, payload }) =>
        run(request, (ctx) => biz.createCrmFollowup(ctx, params.customerId, payload)),
      sendMemberCoupon: ({ request, params, payload }) =>
        run(request, (ctx) => biz.sendMemberCoupon(ctx, params.customerId, payload)),
      getReviews: ({ request }) => run(request, (ctx) => biz.getReviews(ctx)),
      replyReview: ({ request, params, payload }) =>
        run(request, (ctx) => biz.replyReview(ctx, params.id, payload)),
      updateReviewSettings: ({ request, payload }) =>
        run(request, (ctx) => biz.updateReviewSettings(ctx, payload)),
      getCampaigns: ({ request }) => run(request, (ctx) => biz.getCampaigns(ctx)),
      createCampaign: ({ request, payload }) => run(request, (ctx) => biz.createCampaign(ctx, payload)),
      updateCampaign: ({ request, params, payload }) =>
        run(request, (ctx) => biz.updateCampaign(ctx, params.id, payload)),
      updateCampaignStatus: ({ request, params, payload }) =>
        run(request, (ctx) => biz.updateCampaignStatus(ctx, params.id, payload)),
      getPurchases: ({ request }) => run(request, (ctx) => biz.getPurchases(ctx)),
      createPurchase: ({ request, payload }) => run(request, (ctx) => biz.createPurchase(ctx, payload)),
      updatePurchaseStatus: ({ request, params, payload }) =>
        run(request, (ctx) => biz.updatePurchaseStatus(ctx, params.id, payload)),
      createSupplier: ({ request, payload }) => run(request, (ctx) => biz.createSupplier(ctx, payload)),
      getContracts: ({ request }) => run(request, (ctx) => biz.getContracts(ctx)),
      createContract: ({ request, payload }) => run(request, (ctx) => biz.createContract(ctx, payload)),
      contractAction: ({ request, params, payload }) =>
        run(request, (ctx) => biz.contractAction(ctx, params.id, payload)),
      getSettings: ({ request }) => run(request, (ctx) => biz.getSettings(ctx)),
      updateSettingsProfile: ({ request, payload }) =>
        run(request, (ctx) => biz.updateSettingsProfile(ctx, payload)),
      updateNotificationSettings: ({ request, payload }) =>
        run(request, (ctx) => biz.updateNotificationSettings(ctx, payload))
    })
  })
)
